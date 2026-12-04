"""Matriks uji Otoritas Mode Tunggal, validasi bersyarat komponen aktif, dan POST /v1/hybrid/validate."""

import copy
import io
import json
import math
from unittest.mock import patch

from fastapi.testclient import TestClient
import numpy as np
from openpyxl import load_workbook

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


def _base_sample_config() -> dict:
    res = client.get("/v1/hybrid/presets")
    assert res.status_code == 200, res.text
    return copy.deepcopy(res.json()["sample_config"])


def _assert_no_nan(text: str) -> dict:
    assert "NaN" not in text
    assert "Infinity" not in text
    return json.loads(text)


def test_biomass_only_ongrid_with_zeroed_inactive_design_life_and_capex():
    """Skenario 2: Biomass-Only On-Grid 12.000 kWe EFB dengan field umur & CAPEX nonaktif = 0."""
    cfg = _base_sample_config()
    cfg["simulation"]["weather_source"] = "custom_json"
    cfg["simulation"]["weather_data"] = None
    cfg["simulation"]["project_lifetime_years"] = 25
    cfg["simulation"]["dispatch_params"]["allow_grid_import"] = True
    cfg["load_profile"] = {"mode": "synthetic", "base_load_kw": 7_000.0, "peak_load_kw": 10_000.0}
    cfg["components"]["pv"] = {"enabled": False, "model": "pvwatts_v1", "capacity_kwp": 0.0, "inverter_ac_kw": 0.0}
    cfg["components"]["bess"] = {"enabled": False, "nominal_capacity_kwh": 0.0}
    cfg["components"]["biomass"]["enabled"] = True
    cfg["components"]["biomass"]["rated_capacity_kw"] = 12_000.0
    cfg["components"]["biomass"]["fuel_preset"] = "efb"
    cfg["components"]["diesel"] = {"enabled": False, "rated_capacity_kw": 0.0}
    cfg["finance"] = {
        "pv_capex": 0.0,
        "pv_capex_per_kwp": 0.0,
        "bess_capex": 0.0,
        "bess_capex_per_kwh": 0.0,
        "bess_design_life_years": 0.0,
        "inverter_design_life_years": 0.0,
        "diesel_overhaul_life_years": 0.0,
        "biomass_capex_per_kw": 28_000_000.0,
        "diesel_capex": 0.0,
        "diesel_capex_per_kw": 0.0,
        "electricity_tariff_per_kwh": 1445.0,
        "grid_import_tariff_per_kwh": 1445.0,
    }

    val_res = client.post("/v1/hybrid/validate", json=cfg)
    assert val_res.status_code == 200, val_res.text
    val_data = val_res.json()
    assert val_data["status"] == "ready"
    assert val_data["errors"] == []
    assert {c["id"] for c in val_data["active_components"]} == {"biomass", "grid"}

    sim_res = client.post("/v1/hybrid/simulate", json=cfg)
    assert sim_res.status_code == 200, sim_res.text
    sim_data = _assert_no_nan(sim_res.text)
    assert sim_data["summary"]["biomass_generation_kwh"] > 0.0
    assert sim_data["energy_audit"]["integrity"]["closure_status"] == "pass"

    exp_res = client.post("/v1/hybrid/audit/export?format=xlsx", json=cfg)
    assert exp_res.status_code == 200, exp_res.text
    wb = load_workbook(io.BytesIO(exp_res.content), data_only=False)
    for ws in wb.worksheets:
        for row in ws.iter_rows(values_only=True):
            for cell in row:
                if isinstance(cell, str):
                    assert "#DIV/0!" not in cell


def test_biomass_only_offgrid_ppa_tariff_required_and_valid():
    """Skenario 3: Off-Grid tanpa Tarif PPA ditolak; dengan Tarif PPA > 0 lulus."""
    cfg = _base_sample_config()
    cfg["simulation"]["weather_source"] = "custom_json"
    cfg["simulation"]["weather_data"] = None
    cfg["simulation"]["project_lifetime_years"] = 10
    cfg["simulation"]["dispatch_params"]["allow_grid_import"] = False
    cfg["load_profile"] = {"mode": "synthetic", "base_load_kw": 7_000.0, "peak_load_kw": 10_000.0}
    cfg["components"]["pv"] = {"enabled": False, "model": "pvwatts_v1", "capacity_kwp": 0.0, "inverter_ac_kw": 0.0}
    cfg["components"]["bess"] = {"enabled": False, "nominal_capacity_kwh": 0.0}
    cfg["components"]["biomass"]["enabled"] = True
    cfg["components"]["biomass"]["rated_capacity_kw"] = 12_000.0
    cfg["components"]["biomass"]["fuel_preset"] = "efb"
    cfg["components"]["diesel"] = {"enabled": False, "rated_capacity_kw": 0.0}
    cfg["finance"] = {
        "biomass_capex_per_kw": 28_000_000.0,
        "electricity_tariff_per_kwh": 0.0,
        "ppa_tariff_idr_per_kwh": 0.0,
    }

    val_blocked = client.post("/v1/hybrid/validate", json=cfg)
    assert val_blocked.status_code == 200, val_blocked.text
    vb = val_blocked.json()
    assert vb["status"] == "blocked"
    assert vb["errors"][0]["code"] == "offgrid_ppa_tariff_required"
    assert vb["errors"][0]["step"] == 6
    assert vb["errors"][0]["sub_tab"] == "tarif_om"
    assert vb["errors"][0]["field"] == "ppa_tariff_idr_per_kwh"

    sim_blocked = client.post("/v1/hybrid/simulate", json=cfg)
    assert sim_blocked.status_code == 422
    assert sim_blocked.json()["detail"][0]["code"] == "offgrid_ppa_tariff_required"

    # Isi PPA > 0 -> lolos
    cfg["finance"]["ppa_tariff_idr_per_kwh"] = 1445.0
    val_ok = client.post("/v1/hybrid/validate", json=cfg)
    assert val_ok.status_code == 200
    assert val_ok.json()["status"] == "ready"

    sim_ok = client.post("/v1/hybrid/simulate", json=cfg)
    assert sim_ok.status_code == 200, sim_ok.text
    sim_data = _assert_no_nan(sim_ok.text)
    assert math.isfinite(sim_data["finance_summary"]["npv"])
    assert math.isfinite(sim_data["finance_summary"]["lcoe"])


def test_exclusive_mode_authority_sld_detail_vs_simple():
    """Skenario 4: topology_mode = sld_detail mengabaikan sisa simple pv_kwp=5000, dan sebaliknya."""
    preset_res = client.get("/v1/hybrid/electrical/presets?biomass_kw=12000&load_kw=10000")
    assert preset_res.status_code == 200
    presets = preset_res.json()["presets"]
    full_sld = copy.deepcopy(next(item for item in presets if item["id"] == "hybrid_20kv_full"))

    # Hapus node PV, BESS, Diesel, Grid dari SLD sehingga hanya Biomass + Load di SLD
    remove_ids = {sn["id"] for sn in full_sld["source_nodes"] if sn["kind"] in ("pv", "bess", "diesel", "grid")}
    full_sld["source_nodes"] = [sn for sn in full_sld["source_nodes"] if sn["id"] not in remove_ids]
    full_sld["cables"] = [
        c for c in full_sld["cables"] if c["source_id"] not in remove_ids and c["target_id"] not in remove_ids
    ]

    cfg = _base_sample_config()
    cfg["simulation"]["weather_source"] = "custom_json"
    cfg["simulation"]["weather_data"] = None
    cfg["simulation"]["project_lifetime_years"] = 2
    cfg["simulation"]["topology_mode"] = "sld_detail"
    cfg["simulation"]["electrical_network"] = full_sld
    cfg["simulation"]["dispatch_params"]["allow_grid_import"] = False
    cfg["load_profile"] = {"mode": "synthetic", "base_load_kw": 7_000.0, "peak_load_kw": 10_000.0}
    # Sisa field simple yang masih aktif (harus diabaikan saat topology_mode == sld_detail)
    cfg["components"]["pv"] = {"enabled": True, "model": "pvwatts_v1", "capacity_kwp": 5_000.0, "inverter_ac_kw": 4_500.0}
    cfg["components"]["biomass"]["enabled"] = True
    cfg["components"]["biomass"]["rated_capacity_kw"] = 12_000.0
    cfg["finance"] = {
        "biomass_capex_per_kw": 28_000_000.0,
        "ppa_tariff_idr_per_kwh": 1445.0,
    }

    val_res = client.post("/v1/hybrid/validate", json=cfg)
    assert val_res.status_code == 200, val_res.text
    assert val_res.json()["status"] == "ready"
    assert [c["id"] for c in val_res.json()["active_components"]] == ["biomass"]

    sim_res = client.post("/v1/hybrid/simulate", json=cfg)
    assert sim_res.status_code == 200, sim_res.text
    assert sim_res.json()["summary"]["pv_generation_kwh"] == 0.0
    assert sim_res.json()["summary"]["biomass_generation_kwh"] > 0.0

    # Kebalikannya: topology_mode = "simple" (hanya Biomass di simple) mengabaikan sisa SLD
    cfg_simple = copy.deepcopy(cfg)
    cfg_simple["simulation"]["topology_mode"] = "simple"
    cfg_simple["components"]["pv"] = {"enabled": False, "model": "pvwatts_v1", "capacity_kwp": 0.0, "inverter_ac_kw": 0.0}
    cfg_simple["components"]["bess"] = {"enabled": False, "nominal_capacity_kwh": 0.0}
    cfg_simple["components"]["diesel"] = {"enabled": False, "rated_capacity_kw": 0.0}

    val_simple = client.post("/v1/hybrid/validate", json=cfg_simple)
    assert val_simple.status_code == 200
    assert val_simple.json()["status"] == "ready"
    assert [c["id"] for c in val_simple.json()["active_components"]] == ["biomass"]


def test_diesel_only_offgrid_and_pv_only_grid_smoke():
    """Skenario 5: Diesel-Only Off-Grid (dengan PPA) dan PV-Only + Grid (tanpa BESS)."""
    # Diesel-Only Off-Grid
    cfg_d = _base_sample_config()
    cfg_d["simulation"]["weather_source"] = "custom_json"
    cfg_d["simulation"]["weather_data"] = None
    cfg_d["simulation"]["project_lifetime_years"] = 5
    cfg_d["simulation"]["dispatch_params"]["allow_grid_import"] = False
    cfg_d["load_profile"] = {"mode": "synthetic", "base_load_kw": 150.0, "peak_load_kw": 300.0}
    cfg_d["components"]["pv"] = {"enabled": False, "model": "pvwatts_v1", "capacity_kwp": 0.0, "inverter_ac_kw": 0.0}
    cfg_d["components"]["bess"] = {"enabled": False, "nominal_capacity_kwh": 0.0}
    cfg_d["components"]["biomass"] = {"enabled": False, "rated_capacity_kw": 0.0}
    cfg_d["components"]["diesel"] = {"enabled": True, "rated_capacity_kw": 400.0}
    cfg_d["finance"] = {"diesel_capex_per_kw": 4_500_000.0, "ppa_tariff_idr_per_kwh": 2200.0}

    res_d = client.post("/v1/hybrid/simulate", json=cfg_d)
    assert res_d.status_code == 200, res_d.text
    assert res_d.json()["energy_audit"]["integrity"]["closure_status"] == "pass"

    # PV-Only + Grid (tanpa BESS)
    cfg_pv = _base_sample_config()
    cfg_pv["simulation"]["project_lifetime_years"] = 5
    cfg_pv["simulation"]["dispatch_params"]["allow_grid_import"] = True
    cfg_pv["components"]["pv"] = {"enabled": True, "model": "pvwatts_v1", "capacity_kwp": 300.0, "inverter_ac_kw": 270.0}
    cfg_pv["components"]["bess"] = {"enabled": False, "nominal_capacity_kwh": 0.0}
    cfg_pv["components"]["biomass"] = {"enabled": False, "rated_capacity_kw": 0.0}
    cfg_pv["components"]["diesel"] = {"enabled": False, "rated_capacity_kw": 0.0}
    cfg_pv["finance"] = {
        "pv_capex_per_kwp": 11_500_000.0,
        "inverter_replacement_year": None,
        "electricity_tariff_per_kwh": 1445.0,
        "grid_import_tariff_per_kwh": 1445.0,
    }

    with patch("app.api.hybrid._resolve_weather", return_value=_make_synthetic_weather()):
        res_pv = client.post("/v1/hybrid/simulate", json=cfg_pv)
    assert res_pv.status_code == 200, res_pv.text
    assert res_pv.json()["energy_audit"]["integrity"]["closure_status"] == "pass"


def test_brownfield_zero_capex_zero_debt_project_finance_and_low_unit_rate_warning():
    """Skenario 6: Brownfield CAPEX=0 + debt_ratio=0% lulus warning & simulate tanpa NaN/dscr."""
    cfg = _base_sample_config()
    cfg["simulation"]["weather_source"] = "custom_json"
    cfg["simulation"]["weather_data"] = None
    cfg["simulation"]["project_lifetime_years"] = 5
    cfg["simulation"]["dispatch_params"]["allow_grid_import"] = True
    cfg["load_profile"] = {"mode": "synthetic", "base_load_kw": 200.0, "peak_load_kw": 300.0}
    cfg["components"]["pv"] = {"enabled": False, "model": "pvwatts_v1", "capacity_kwp": 0.0, "inverter_ac_kw": 0.0}
    cfg["components"]["bess"] = {"enabled": False, "nominal_capacity_kwh": 0.0}
    cfg["components"]["biomass"]["enabled"] = True
    cfg["components"]["biomass"]["rated_capacity_kw"] = 400.0
    cfg["components"]["diesel"] = {"enabled": False, "rated_capacity_kw": 0.0}
    cfg["finance"] = {
        "finance_mode": "project_finance",
        "equity_ratio": 1.0,
        "debt_ratio": 0.0,
        "loan_tenor_years": 0,
        "biomass_capex": 0.0,
        "biomass_capex_per_kw": 0.0,
        "electricity_tariff_per_kwh": 1445.0,
    }

    val_res = client.post("/v1/hybrid/validate", json=cfg)
    assert val_res.status_code == 200, val_res.text
    val_data = val_res.json()
    assert val_data["status"] == "warning"
    assert any(w["code"] == "zero_capex_active_component" for w in val_data["warnings"])

    sim_res = client.post("/v1/hybrid/simulate", json=cfg)
    assert sim_res.status_code == 200, sim_res.text
    sim_data = _assert_no_nan(sim_res.text)
    pf = sim_data["project_finance_summary"]
    assert pf["min_dscr"] is None
    assert pf["avg_dscr"] is None
    assert pf["project_irr"] is None

    # Uji low_unit_rate_warning (402.500 -> suggested_multiplier=100)
    cfg["finance"]["biomass_capex"] = None
    cfg["finance"]["biomass_capex_per_kw"] = 402_500.0
    val_low = client.post("/v1/hybrid/validate", json=cfg)
    assert val_low.status_code == 200
    assert val_low.json()["status"] == "warning"
    low_w = next(w for w in val_low.json()["warnings"] if w["code"] == "low_unit_rate_warning")
    assert low_w["suggested_multiplier"] == 100


def test_hard_errors_zero_sources_and_sld_voltage_mismatch():
    """Skenario 7: 0 sumber aktif dan kabel SLD beda tegangan (20 kV -> 11 kV) ditolak."""
    cfg = _base_sample_config()
    cfg["simulation"]["weather_source"] = "custom_json"
    cfg["simulation"]["weather_data"] = None
    cfg["simulation"]["dispatch_params"]["allow_grid_import"] = False
    cfg["components"]["pv"] = {"enabled": False, "model": "pvwatts_v1", "capacity_kwp": 0.0, "inverter_ac_kw": 0.0}
    cfg["components"]["bess"] = {"enabled": False, "nominal_capacity_kwh": 0.0}
    cfg["components"]["biomass"] = {"enabled": False, "rated_capacity_kw": 0.0}
    cfg["components"]["diesel"] = {"enabled": False, "rated_capacity_kw": 0.0}

    val_zero = client.post("/v1/hybrid/validate", json=cfg)
    assert val_zero.status_code == 200
    assert val_zero.json()["status"] == "blocked"
    assert val_zero.json()["errors"][0]["code"] == "no_active_component"

    # Kabel SLD beda tegangan 20 kV -> 11 kV langsung tanpa trafo
    preset_res = client.get("/v1/hybrid/electrical/presets?biomass_kw=5000&load_kw=4000")
    assert preset_res.status_code == 200
    sld = copy.deepcopy(next(item for item in preset_res.json()["presets"] if item["id"] == "hybrid_20kv_full"))
    # Paksa salah satu panel atau node memiliki tegangan 11.000 V terhubung ke panel 20.000 V
    for sn in sld["source_nodes"]:
        if sn["kind"] == "biomass":
            sn["voltage_v"] = 11000.0
    cfg_v = _base_sample_config()
    cfg_v["simulation"]["weather_source"] = "custom_json"
    cfg_v["simulation"]["weather_data"] = None
    cfg_v["simulation"]["topology_mode"] = "sld_detail"
    cfg_v["simulation"]["electrical_network"] = sld
    cfg_v["finance"] = {"biomass_capex_per_kw": 28_000_000.0, "electricity_tariff_per_kwh": 1445.0}

    val_v = client.post("/v1/hybrid/validate", json=cfg_v)
    assert val_v.status_code == 200
    assert val_v.json()["status"] == "blocked"
    assert any(e["code"] == "voltage_mismatch" for e in val_v.json()["errors"])

    sim_v = client.post("/v1/hybrid/simulate", json=cfg_v)
    assert sim_v.status_code == 422
    assert sim_v.json()["detail"][0]["code"] == "voltage_mismatch"
