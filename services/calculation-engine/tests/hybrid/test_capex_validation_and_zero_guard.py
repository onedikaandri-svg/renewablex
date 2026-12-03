"""Uji unit dan API untuk validasi CAPEX 0 (brownfield), sanitasi komponen non-aktif, dan soft warnings."""

import copy
import json
import math
from unittest.mock import patch

import numpy as np
from fastapi.testclient import TestClient

from app.hybrid.time_grid import TimeConfig
from app.hybrid.weather import WeatherDataset, WeatherMetadata
from app.main import app

client = TestClient(app)


def _make_synthetic_weather(lat: float = -6.28, lon: float = 107.15) -> WeatherDataset:
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    n = tc.steps_per_year
    hours = tc.hour_of_day()
    solar_mask = np.maximum(np.sin(np.pi * (hours - 6.0) / 12.0), 0.0)
    return WeatherDataset(
        ghi_w_m2=750.0 * solar_mask,
        dni_w_m2=620.0 * solar_mask,
        dhi_w_m2=180.0 * solar_mask,
        temp_air_c=26.0 + 6.0 * solar_mask,
        wind_speed_m_s=np.full(n, 2.2, dtype=np.float64),
        time_config=tc,
        metadata=WeatherMetadata(
            provider="pvgis_tmy",
            dataset="PVGIS-ERA5",
            dataset_version="v5_3",
            period="2005-2023 TMY",
            latitude=lat,
            longitude=lon,
            elevation_m=25.0,
            timezone="Asia/Jakarta",
            timezone_offset_hours=7.0,
            retrieved_at="2026-11-26T00:00:00+00:00",
        ),
    )


def _base_biomass_only_payload(biomass_kw: float = 7000.0, biomass_rate: float = 40_250_000.0) -> dict:
    res = client.get("/v1/hybrid/presets")
    assert res.status_code == 200, res.text
    cfg = copy.deepcopy(res.json()["sample_config"])
    cfg["load_profile"] = {
        "mode": "synthetic",
        "base_load_kw": biomass_kw * 0.4,
        "peak_load_kw": biomass_kw * 0.8,
    }
    cfg["components"]["pv"] = {
        "enabled": False,
        "model": "pvwatts_v1",
        "capacity_kwp": 0.0,
        "inverter_ac_kw": 0.0,
    }
    cfg["components"]["bess"] = {
        "enabled": False,
        "nominal_capacity_kwh": 0.0,
    }
    cfg["components"]["biomass"]["enabled"] = True
    cfg["components"]["biomass"]["rated_capacity_kw"] = biomass_kw
    cfg["components"]["biomass"]["fuel_preset"] = "pks"
    cfg["components"]["biomass"]["min_load_fraction"] = 0.4
    cfg["components"]["diesel"] = {
        "enabled": False,
        "rated_capacity_kw": 0.0,
    }
    cfg["finance"] = {
        "pv_capex": 0.0,
        "pv_capex_per_kwp": 0.0,
        "bess_capex": 0.0,
        "bess_capex_per_kwh": 0.0,
        "biomass_capex_per_kw": biomass_rate,
        "diesel_capex": 0.0,
        "diesel_capex_per_kw": 0.0,
        "electricity_tariff_per_kwh": 1445.0,
    }
    return cfg


def test_biomass_only_7mw_with_inactive_pv_bess_zero_capex():
    preview_payload = {
        "pv_kwp": 0.0,
        "bess_kwh": 0.0,
        "bess_kw": 0.0,
        "biomass_kwe": 7000.0,
        "diesel_kwe": 0.0,
        "capex_input_mode": "unit_rate",
        "pv_capex": 0.0,
        "pv_capex_per_kwp": 0.0,
        "bess_capex": 0.0,
        "bess_capex_per_kwh": 0.0,
        "biomass_capex_per_kw": 40_250_000.0,
    }
    prev_res = client.post("/v1/hybrid/capex/preview", json=preview_payload)
    assert prev_res.status_code == 200, prev_res.text
    prev_data = prev_res.json()
    assert prev_data["category_totals_idr"]["pv"] == 0.0
    assert prev_data["category_totals_idr"]["bess"] == 0.0
    assert prev_data["category_totals_idr"]["biomass"] == 7000.0 * 40_250_000.0
    assert prev_data["warnings"] == []

    sim_payload = _base_biomass_only_payload(biomass_kw=7000.0, biomass_rate=40_250_000.0)
    # Uji juga jika ada kapasitas/capex sisa pada komponen non-aktif (harus dipaksa 0)
    sim_payload["components"]["pv"]["capacity_kwp"] = 500.0
    sim_payload["finance"]["pv_capex"] = 5_000_000_000.0
    sim_payload["simulation"]["project_lifetime_years"] = 5

    with patch("app.api.hybrid._resolve_weather", return_value=_make_synthetic_weather()):
        sim_res = client.post("/v1/hybrid/simulate", json=sim_payload)
    assert sim_res.status_code == 200, sim_res.text
    sim_data = sim_res.json()
    assert sim_data["summary"]["pv_generation_kwh"] == 0.0
    assert sim_data["summary"]["biomass_generation_kwh"] > 0.0
    assert sim_data["finance_summary"]["gross_capex"] == 7000.0 * 40_250_000.0


def test_brownfield_active_component_zero_capex_simple_and_project_finance():
    preview_payload = {
        "pv_kwp": 300.0,
        "bess_kwh": 0.0,
        "bess_kw": 0.0,
        "biomass_kwe": 0.0,
        "diesel_kwe": 0.0,
        "capex_input_mode": "unit_rate",
        "pv_capex": 0.0,
        "pv_capex_per_kwp": 0.0,
    }
    prev_res = client.post("/v1/hybrid/capex/preview", json=preview_payload)
    assert prev_res.status_code == 200, prev_res.text
    prev_data = prev_res.json()
    assert len(prev_data["warnings"]) == 1
    w = prev_data["warnings"][0]
    assert w["code"] == "zero_capex_active_component"
    assert w["severity"] == "warning"
    assert w["component"] == "pv"
    assert w["current_value_idr"] == 0.0

    # Simulasi brownfield total CAPEX = 0 pada mode simple dan project_finance (300 kW dan 15 MW)
    for cap_kw in (300.0, 15_000.0):
        for fin_mode in ("simple", "project_finance"):
            sim_payload = _base_biomass_only_payload(biomass_kw=cap_kw, biomass_rate=0.0)
            sim_payload["simulation"]["project_lifetime_years"] = 5
            sim_payload["finance"]["finance_mode"] = fin_mode
            sim_payload["finance"]["tax_model"] = "after_tax"
            sim_payload["finance"]["vat_rate"] = 0.11

            with patch("app.api.hybrid._resolve_weather", return_value=_make_synthetic_weather()):
                sim_res = client.post("/v1/hybrid/simulate", json=sim_payload)
            assert sim_res.status_code == 200, sim_res.text
            raw_text = sim_res.text
            assert "NaN" not in raw_text
            assert "Infinity" not in raw_text
            data = json.loads(raw_text)
            fin_sum = data["finance_summary"]
            assert fin_sum["gross_capex"] == 0.0
            assert fin_sum["irr"] is None
            assert math.isfinite(fin_sum["npv"])
            assert math.isfinite(fin_sum["lcoe"])
            if fin_mode == "project_finance":
                pf_sum = data["project_finance_summary"]
                assert pf_sum["project_irr"] is None
                assert pf_sum["equity_irr"] is None
                assert math.isfinite(pf_sum["project_npv_at_wacc"])
                assert math.isfinite(pf_sum["equity_npv_at_coe"])


def test_low_unit_rate_warning_scale_100_and_hard_errors():
    # Kasus salah skala 402_500 IDR/kWe Biomass -> soft warning non-blocking dengan multiplier 100
    preview_payload = {
        "pv_kwp": 0.0,
        "bess_kwh": 0.0,
        "bess_kw": 0.0,
        "biomass_kwe": 7000.0,
        "diesel_kwe": 0.0,
        "capex_input_mode": "unit_rate",
        "biomass_capex_per_kw": 402_500.0,
    }
    prev_res = client.post("/v1/hybrid/capex/preview", json=preview_payload)
    assert prev_res.status_code == 200, prev_res.text
    warnings = prev_res.json()["warnings"]
    assert len(warnings) == 1
    assert warnings[0]["code"] == "low_unit_rate_warning"
    assert warnings[0]["component"] == "biomass"
    assert warnings[0]["suggested_multiplier"] == 100

    # Hard error 1: CAPEX negatif -> 422
    neg_preview = dict(preview_payload, biomass_capex_per_kw=-100.0)
    neg_prev_res = client.post("/v1/hybrid/capex/preview", json=neg_preview)
    assert neg_prev_res.status_code == 422
    assert neg_prev_res.json()["detail"][0]["code"] == "greater_than_equal"

    sim_neg = _base_biomass_only_payload(biomass_kw=300.0, biomass_rate=-500.0)
    with patch("app.api.hybrid._resolve_weather", return_value=_make_synthetic_weather()):
        sim_neg_res = client.post("/v1/hybrid/simulate", json=sim_neg)
    assert sim_neg_res.status_code == 422
    assert sim_neg_res.json()["detail"][0]["code"] == "invalid_finance_config"

    # Hard error 2: 0 komponen pembangkit aktif -> 422 dengan code stabil
    sim_empty = _base_biomass_only_payload(biomass_kw=300.0, biomass_rate=18_000_000.0)
    sim_empty["components"]["biomass"]["enabled"] = False
    sim_empty["components"]["biomass"]["rated_capacity_kw"] = 0.0
    with patch("app.api.hybrid._resolve_weather", return_value=_make_synthetic_weather()):
        sim_empty_res = client.post("/v1/hybrid/simulate", json=sim_empty)
    assert sim_empty_res.status_code == 422
    assert sim_empty_res.json()["detail"][0]["code"] == "no_active_component"
