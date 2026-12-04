"""Matriks uji arsitektur bebas pilih komponen (tanpa ketergantungan wajib PV/BESS)."""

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


def _assert_clean_json_no_nan(res_text: str) -> dict:
    assert "NaN" not in res_text
    assert "Infinity" not in res_text
    return json.loads(res_text)


def test_biomass_only_12mw_efb_end_to_end_and_audit_export():
    """Biomass-only 12.000 kWe EFB (beban 7.000-10.000 kW), PV/BESS/Diesel non-aktif."""
    # 1. CAPEX preview
    preview_res = client.post(
        "/v1/hybrid/capex/preview",
        json={
            "pv_kwp": 0.0,
            "bess_kwh": 0.0,
            "bess_kw": 0.0,
            "biomass_kwe": 12_000.0,
            "diesel_kwe": 0.0,
            "capex_input_mode": "unit_rate",
            "biomass_capex_per_kw": 28_000_000.0,
        },
    )
    assert preview_res.status_code == 200, preview_res.text
    prev_data = _assert_clean_json_no_nan(preview_res.text)
    assert prev_data["category_totals_idr"]["pv"] == 0.0
    assert prev_data["category_totals_idr"]["bess"] == 0.0
    assert prev_data["category_totals_idr"]["biomass"] == 12_000.0 * 28_000_000.0

    # 2. Simulate 25 tahun dengan sisa draf komponen non-aktif & tanpa weather_data
    cfg = _base_sample_config()
    cfg["simulation"]["weather_source"] = "custom_json"
    cfg["simulation"]["weather_data"] = None
    cfg["simulation"]["project_lifetime_years"] = 25
    cfg["simulation"]["dispatch_strategy"] = "load_following"
    cfg["simulation"]["dispatch_params"]["allow_grid_import"] = False
    cfg["load_profile"] = {
        "mode": "synthetic",
        "base_load_kw": 7_000.0,
        "peak_load_kw": 10_000.0,
    }
    cfg["components"]["pv"] = {"enabled": False, "model": "pvwatts_v1", "capacity_kwp": 500.0, "inverter_ac_kw": 450.0}
    cfg["components"]["bess"] = {"enabled": False, "nominal_capacity_kwh": 1_000.0}
    cfg["components"]["biomass"]["enabled"] = True
    cfg["components"]["biomass"]["rated_capacity_kw"] = 12_000.0
    cfg["components"]["biomass"]["fuel_preset"] = "efb"
    cfg["components"]["biomass"]["min_load_fraction"] = 0.4
    cfg["components"]["diesel"] = {"enabled": False, "rated_capacity_kw": 500.0}
    cfg["finance"] = {
        "pv_capex": 5_000_000_000.0,
        "pv_capex_per_kwp": 11_500_000.0,
        "bess_capex": 3_500_000_000.0,
        "bess_capex_per_kwh": 3_500_000.0,
        "bess_replacement_year": 10,
        "bess_replacement_cost_pct": 60.0,
        "inverter_replacement_year": 13,
        "inverter_replacement_cost": 420_000_000.0,
        "biomass_capex_per_kw": 28_000_000.0,
        "diesel_capex": 1_000_000_000.0,
        "diesel_fixed_om_override": 250_000_000.0,
        "electricity_tariff_per_kwh": 1445.0,
        "enable_multi_year_degradation": True,
        "pv_degradation_pct_per_year": 0.5,
        "bess_degradation_pct_per_year": 2.0,
    }

    sim_res = client.post("/v1/hybrid/simulate", json=cfg)
    assert sim_res.status_code == 200, sim_res.text
    sim_data = _assert_clean_json_no_nan(sim_res.text)

    assert sim_data["summary"]["pv_generation_kwh"] == 0.0
    assert sim_data["summary"]["biomass_generation_kwh"] > 0.0
    assert sim_data["bess_summary"] is None
    assert sim_data["diesel_summary"] is None
    assert sim_data["finance_summary"]["gross_capex"] == 12_000.0 * 28_000_000.0
    assert math.isfinite(sim_data["finance_summary"]["npv"])
    assert math.isfinite(sim_data["finance_summary"]["lcoe"])

    audit = sim_data["energy_audit"]
    assert audit["integrity"]["closure_status"] == "pass"
    assert audit["primary_audit"]["pv_utilization_pct"] == 0.0
    assert audit["primary_audit"]["bess_roundtrip_efficiency_pct"] == 0.0
    assert audit["primary_audit"]["bess_equivalent_cycles"] == 0.0

    cm_ids = {item["id"] for item in audit["critical_moments"]}
    assert "min_soc" not in cm_ids
    assert "lowest_pv_day" not in cm_ids
    assert "max_curtailment" not in cm_ids
    assert "peak_load" in cm_ids

    sankey_node_ids = {node["id"] for node in audit["sankey"]["nodes"]}
    assert "biomass" in sankey_node_ids
    assert "pv_potential" not in sankey_node_ids
    assert "bess_discharge" not in sankey_node_ids
    assert "bess_charge" not in sankey_node_ids

    # 3. Hourly audit inspector
    hourly_res = client.post("/v1/hybrid/audit/hourly", json={**cfg, "limit": 24, "offset": 0})
    assert hourly_res.status_code == 200, hourly_res.text
    hourly_data = _assert_clean_json_no_nan(hourly_res.text)
    assert len(hourly_data["rows"]) == 24

    # 4. Audit Excel export (.xlsx)
    export_res = client.post("/v1/hybrid/audit/export?format=xlsx", json=cfg)
    assert export_res.status_code == 200, export_res.text
    wb = load_workbook(io.BytesIO(export_res.content), data_only=False)
    assert "Audit_Cover" in wb.sheetnames
    for sheet in wb.worksheets:
        for row in sheet.iter_rows(values_only=True):
            for val in row:
                if isinstance(val, str):
                    assert "#DIV/0!" not in val


def test_diesel_only_offgrid_smoke_small_and_large():
    """Diesel-only (off-grid) pada skala kecil (300 kW) dan besar (15 MW)."""
    for cap_kw in (300.0, 15_000.0):
        cfg = _base_sample_config()
        cfg["simulation"]["weather_source"] = "custom_json"
        cfg["simulation"]["weather_data"] = None
        cfg["simulation"]["project_lifetime_years"] = 5
        cfg["simulation"]["dispatch_params"]["allow_grid_import"] = False
        cfg["load_profile"] = {
            "mode": "synthetic",
            "base_load_kw": cap_kw * 0.3,
            "peak_load_kw": cap_kw * 0.7,
        }
        cfg["components"] = {
            "pv": {"enabled": False, "model": "pvwatts_v1", "capacity_kwp": 0.0, "inverter_ac_kw": 0.0},
            "bess": {"enabled": False, "nominal_capacity_kwh": 0.0},
            "biomass": {"enabled": False, "rated_capacity_kw": 0.0},
            "diesel": {"enabled": True, "rated_capacity_kw": cap_kw},
        }
        cfg["finance"] = {
            "diesel_capex_per_kw": 4_500_000.0,
            "electricity_tariff_per_kwh": 1445.0,
        }

        res = client.post("/v1/hybrid/simulate", json=cfg)
        assert res.status_code == 200, res.text
        data = _assert_clean_json_no_nan(res.text)
        assert data["summary"]["diesel_generation_kwh"] > 0.0
        assert data["summary"]["pv_generation_kwh"] == 0.0
        assert data["energy_audit"]["integrity"]["closure_status"] == "pass"
        cm_ids = {item["id"] for item in data["energy_audit"]["critical_moments"]}
        assert "min_soc" not in cm_ids
        assert "lowest_pv_day" not in cm_ids


def test_pv_only_plus_grid_without_bess():
    """PV-only + Grid (tanpa BESS)."""
    cfg = _base_sample_config()
    cfg["simulation"]["project_lifetime_years"] = 5
    cfg["simulation"]["dispatch_params"]["allow_grid_import"] = True
    cfg["components"] = {
        "pv": {"enabled": True, "model": "pvwatts_v1", "capacity_kwp": 300.0, "inverter_ac_kw": 270.0},
        "bess": {"enabled": False, "nominal_capacity_kwh": 0.0},
        "biomass": {"enabled": False, "rated_capacity_kw": 0.0},
        "diesel": {"enabled": False, "rated_capacity_kw": 0.0},
    }
    cfg["finance"] = {
        "pv_capex_per_kwp": 11_500_000.0,
        "inverter_replacement_year": None,
        "electricity_tariff_per_kwh": 1445.0,
        "grid_import_tariff_per_kwh": 1445.0,
    }

    with patch("app.api.hybrid._resolve_weather", return_value=_make_synthetic_weather()):
        res = client.post("/v1/hybrid/simulate", json=cfg)
    assert res.status_code == 200, res.text
    data = _assert_clean_json_no_nan(res.text)
    assert data["summary"]["pv_generation_kwh"] > 0.0
    assert data["bess_summary"] is None
    assert data["energy_audit"]["integrity"]["closure_status"] == "pass"
    cm_ids = {item["id"] for item in data["energy_audit"]["critical_moments"]}
    assert "min_soc" not in cm_ids
    assert "lowest_pv_day" in cm_ids


def test_biomass_plus_bess_without_pv():
    """Biomass + BESS (tanpa PV)."""
    cfg = _base_sample_config()
    cfg["simulation"]["weather_source"] = "custom_json"
    cfg["simulation"]["weather_data"] = None
    cfg["simulation"]["project_lifetime_years"] = 5
    cfg["simulation"]["dispatch_params"]["allow_grid_import"] = False
    cfg["load_profile"] = {"mode": "synthetic", "base_load_kw": 400.0, "peak_load_kw": 900.0}
    cfg["components"]["pv"] = {"enabled": False, "model": "pvwatts_v1", "capacity_kwp": 0.0, "inverter_ac_kw": 0.0}
    cfg["components"]["bess"] = {
        "enabled": True,
        "nominal_capacity_kwh": 500.0,
        "max_charge_kw": 250.0,
        "max_discharge_kw": 250.0,
    }
    cfg["components"]["biomass"]["enabled"] = True
    cfg["components"]["biomass"]["rated_capacity_kw"] = 1_000.0
    cfg["components"]["biomass"]["fuel_preset"] = "pks"
    cfg["components"]["diesel"] = {"enabled": False, "rated_capacity_kw": 0.0}
    cfg["finance"] = {
        "bess_capex_per_kwh": 3_500_000.0,
        "biomass_capex_per_kw": 18_000_000.0,
        "electricity_tariff_per_kwh": 1445.0,
    }

    res = client.post("/v1/hybrid/simulate", json=cfg)
    assert res.status_code == 200, res.text
    data = _assert_clean_json_no_nan(res.text)
    assert data["summary"]["biomass_generation_kwh"] > 0.0
    assert data["summary"]["pv_generation_kwh"] == 0.0
    assert data["bess_summary"] is not None
    assert data["energy_audit"]["integrity"]["closure_status"] == "pass"
    cm_ids = {item["id"] for item in data["energy_audit"]["critical_moments"]}
    assert "min_soc" in cm_ids
    assert "lowest_pv_day" not in cm_ids


def test_zero_active_sources_rejected_422_and_grid_only_allowed():
    """0 sumber aktif wajib ditolak 422; Grid-only (allow_grid_import=True) diizinkan."""
    cfg = _base_sample_config()
    cfg["simulation"]["weather_source"] = "custom_json"
    cfg["simulation"]["weather_data"] = None
    cfg["simulation"]["project_lifetime_years"] = 2
    cfg["simulation"]["dispatch_params"]["allow_grid_import"] = False
    cfg["components"] = {
        "pv": {"enabled": False, "model": "pvwatts_v1", "capacity_kwp": 0.0, "inverter_ac_kw": 0.0},
        "bess": {"enabled": False, "nominal_capacity_kwh": 0.0},
        "biomass": {"enabled": False, "rated_capacity_kw": 0.0},
        "diesel": {"enabled": False, "rated_capacity_kw": 0.0},
    }

    res_empty = client.post("/v1/hybrid/simulate", json=cfg)
    assert res_empty.status_code == 422
    assert res_empty.json()["detail"][0]["code"] == "no_active_component"

    # BESS saja tanpa sumber energi primer juga harus ditolak 422
    cfg_bess_only = copy.deepcopy(cfg)
    cfg_bess_only["components"]["bess"] = {"enabled": True, "nominal_capacity_kwh": 200.0}
    res_bess_only = client.post("/v1/hybrid/simulate", json=cfg_bess_only)
    assert res_bess_only.status_code == 422
    assert res_bess_only.json()["detail"][0]["code"] == "no_active_component"

    # Grid-only (allow_grid_import=True) harus lulus 200 OK
    cfg_grid = copy.deepcopy(cfg)
    cfg_grid["simulation"]["dispatch_params"]["allow_grid_import"] = True
    res_grid = client.post("/v1/hybrid/simulate", json=cfg_grid)
    assert res_grid.status_code == 200, res_grid.text
    grid_data = _assert_clean_json_no_nan(res_grid.text)
    assert grid_data["energy_audit"]["integrity"]["closure_status"] == "pass"


def test_sld_detail_biomass_only_ignores_disconnected_inactive_pv_bess():
    """SLD detail pada Biomass-only lulus validasi meski node PV/BESS non-aktif ada di skema."""
    preset_res = client.get("/v1/hybrid/electrical/presets?biomass_kw=400&load_kw=300")
    assert preset_res.status_code == 200
    presets = preset_res.json()["presets"]
    lv_item = next(item for item in presets if item["id"] == "hybrid_20kv_full")
    sld = copy.deepcopy(lv_item)
    # Putuskan kabel PV/BESS/Diesel non-aktif dari graf untuk memastikan node non-aktif tidak memicu disconnected_node
    inactive_node_ids = {sn["id"] for sn in sld["source_nodes"] if sn["kind"] in ("pv", "bess", "diesel")}
    sld["cables"] = [
        c for c in sld["cables"] if c["source_id"] not in inactive_node_ids and c["target_id"] not in inactive_node_ids
    ]

    cfg = _base_sample_config()
    cfg["simulation"]["weather_source"] = "custom_json"
    cfg["simulation"]["weather_data"] = None
    cfg["simulation"]["project_lifetime_years"] = 2
    cfg["simulation"]["topology_mode"] = "sld_detail"
    cfg["simulation"]["electrical_network"] = sld
    cfg["simulation"]["dispatch_params"]["allow_grid_import"] = False
    cfg["load_profile"] = {"mode": "synthetic", "base_load_kw": 200.0, "peak_load_kw": 300.0}
    cfg["components"]["pv"] = {"enabled": False, "model": "pvwatts_v1", "capacity_kwp": 0.0, "inverter_ac_kw": 0.0}
    cfg["components"]["bess"] = {"enabled": False, "nominal_capacity_kwh": 0.0}
    cfg["components"]["biomass"]["enabled"] = True
    cfg["components"]["biomass"]["rated_capacity_kw"] = 400.0
    cfg["components"]["biomass"]["fuel_preset"] = "pks"
    cfg["components"]["diesel"] = {"enabled": False, "rated_capacity_kw": 0.0}

    res = client.post("/v1/hybrid/simulate", json=cfg)
    assert res.status_code == 200, res.text
    data = _assert_clean_json_no_nan(res.text)
    assert data["energy_audit"]["integrity"]["closure_status"] == "pass"
