"""Unit test, property test, dan API test untuk jaringan SLD multi-tegangan."""

import math
from typing import Any
from unittest.mock import patch

from fastapi.testclient import TestClient
import numpy as np
import pytest

from app.errors import EngineError
from app.hybrid.electrical_catalog import (
    IEC_CABLE_CATALOG,
    build_hybrid_20kv_full_preset,
    derive_transformer_losses,
)
from app.hybrid.electrical_network import evaluate_electrical_network
from app.hybrid.load import generate_synthetic_load
from app.hybrid.pv_detailed import PVDetailedConfig
from app.hybrid.simulator import SimulationConfig, run_simulation
from app.hybrid.time_grid import TimeConfig
from app.hybrid.weather import WeatherDataset, WeatherMetadata
from app.main import app


def _make_synthetic_weather(time_config: TimeConfig) -> WeatherDataset:
    n = time_config.steps_per_year
    hours = time_config.hour_of_day()
    solar_curve = np.maximum(np.sin((hours - 6.0) * math.pi / 12.0), 0.0)
    ghi = 850.0 * solar_curve
    dni = 700.0 * solar_curve
    dhi = 150.0 * solar_curve
    temp = 27.0 + 5.0 * solar_curve
    wind = np.full(n, 2.5, dtype=np.float64)
    return WeatherDataset(
        time_config=time_config,
        metadata=WeatherMetadata(
            provider="synthetic_test",
            dataset="test_tmy",
            dataset_version="1.0",
            period="2025",
            latitude=-6.28,
            longitude=107.15,
            elevation_m=25.0,
            timezone=time_config.timezone,
            timezone_offset_hours=7.0,
            retrieved_at="2026-01-01T00:00:00Z",
        ),
        ghi_w_m2=ghi,
        dni_w_m2=dni,
        dhi_w_m2=dhi,
        temp_air_c=temp,
        wind_speed_m_s=wind,
    )


def _minimal_valid_network() -> dict[str, Any]:
    return {
        "main_outgoing_node_id": "mv-outgoing",
        "component_node_map": {"pv": "pv"},
        "panels": [
            {
                "id": "lv-panel",
                "name": "LV Panel",
                "category": "lv_panel",
                "voltage_v": 400.0,
                "busbar_rating_a": 1000.0,
                "phases": "3P4W",
                "short_circuit_ka": 25.0,
            },
            {
                "id": "mv-outgoing",
                "name": "MV Outgoing",
                "category": "mv_switchgear",
                "voltage_v": 20000.0,
                "busbar_rating_a": 630.0,
                "phases": "3P3W",
                "short_circuit_ka": 20.0,
            },
        ],
        "transformers": [
            {
                "id": "trafo-1",
                "name": "Trafo Step-Up",
                "role": "step_up",
                "rating_kva": 1000.0,
                "primary_voltage_v": 400.0,
                "secondary_voltage_v": 20000.0,
                "p0_kw": 1.5,
                "pk_kw": 8.5,
            }
        ],
        "cables": [
            {
                "id": "cbl-pv-lv",
                "name": "Feeder PV ke LV",
                "source_id": "pv",
                "target_id": "lv-panel",
                "conductor": "Cu",
                "voltage_class": "0.6/1kV",
                "cross_section_mm2": 240.0,
                "parallel_runs": 2,
                "length_m": 50.0,
            },
            {
                "id": "cbl-lv-tr",
                "name": "Feeder LV ke Trafo",
                "source_id": "lv-panel",
                "target_id": "trafo-1",
                "conductor": "Cu",
                "voltage_class": "0.6/1kV",
                "cross_section_mm2": 240.0,
                "parallel_runs": 2,
                "length_m": 20.0,
            },
            {
                "id": "cbl-tr-mv",
                "name": "Feeder Trafo ke MV",
                "source_id": "trafo-1",
                "target_id": "mv-outgoing",
                "conductor": "Cu",
                "voltage_class": "12/20kV",
                "cross_section_mm2": 95.0,
                "parallel_runs": 1,
                "length_m": 30.0,
            },
        ],
    }


def test_transformer_loss_formula_zero_load_and_loaded_8760() -> None:
    net = _minimal_valid_network()
    # 1. Beban nol selama 8760 jam -> loss = P0 * 8760
    zero_pv = np.zeros(8760, dtype=np.float64)
    res_zero = evaluate_electrical_network(net, component_hourly_kw={"pv": zero_pv})
    s_zero = res_zero["summary"]
    assert s_zero["validation"]["valid"] is True
    assert s_zero["total_transformer_p0_loss_kwh"] == pytest.approx(1.5 * 8760.0, rel=1e-6)
    assert s_zero["total_transformer_pk_loss_kwh"] == pytest.approx(0.0, abs=1e-9)
    assert s_zero["total_cable_loss_kwh"] == pytest.approx(0.0, abs=1e-9)

    # 2. Beban konstan P = 475 kW, PF = 0.95 -> S = 500 kVA, beta = 0.5
    # P_loss(t) = P0 + Pk * beta^2 = 1.5 + 8.5 * 0.25 = 3.625 kW
    const_pv = np.full(8760, 475.0, dtype=np.float64)
    res_load = evaluate_electrical_network(net, component_hourly_kw={"pv": const_pv})
    s_load = res_load["summary"]
    assert s_load["total_transformer_p0_loss_kwh"] == pytest.approx(1.5 * 8760.0, rel=1e-6)
    assert s_load["total_transformer_pk_loss_kwh"] == pytest.approx(8.5 * 0.25 * 8760.0, rel=1e-6)
    assert s_load["total_transformer_loss_kwh"] == pytest.approx(3.625 * 8760.0, rel=1e-6)


def test_transformer_auto_loss_derivation() -> None:
    p0, pk = derive_transformer_losses(rating_kva=1000.0, nominal_efficiency_pct=98.0)
    total = 1000.0 * ((1.0 / 0.98) - 1.0)
    assert p0 == pytest.approx(total * 0.18, rel=1e-6)
    assert pk == pytest.approx(total * 0.82, rel=1e-6)


def test_cable_loss_formula_parallel_runs_and_voltage_drop() -> None:
    net_1 = {
        "main_outgoing_node_id": "lv-panel",
        "component_node_map": {"pv": "pv"},
        "panels": [
            {
                "id": "lv-panel",
                "name": "LV Panel",
                "category": "lv_panel",
                "voltage_v": 400.0,
                "busbar_rating_a": 1000.0,
            }
        ],
        "transformers": [],
        "cables": [
            {
                "id": "cbl-1",
                "name": "Feeder Uji",
                "source_id": "pv",
                "target_id": "lv-panel",
                "conductor": "Cu",
                "voltage_class": "0.6/1kV",
                "cross_section_mm2": 240.0,
                "parallel_runs": 1,
                "length_m": 100.0,
                "power_factor": 0.95,
            }
        ],
    }
    p_kw = 200.0
    spec = IEC_CABLE_CATALOG[("Cu", "0.6/1kV", 240.0)]
    i_expected = (p_kw * 1000.0) / (math.sqrt(3.0) * 400.0 * 0.95)
    r_eff_1 = spec.r_ohm_per_km * 0.1 / 1.0
    x_eff_1 = spec.x_ohm_per_km * 0.1 / 1.0
    loss_1_expected = (3.0 * (i_expected ** 2) * r_eff_1) / 1000.0
    sin_phi = math.sqrt(1.0 - 0.95 ** 2)
    vdrop_1_expected = (math.sqrt(3.0) * i_expected * (r_eff_1 * 0.95 + x_eff_1 * sin_phi) / 400.0) * 100.0

    res_1 = evaluate_electrical_network(net_1, component_peak_kw={"pv": p_kw})
    c1 = res_1["summary"]["cables"][0]
    assert c1["peak_current_a"] == pytest.approx(i_expected, rel=1e-4)
    assert c1["annual_loss_kwh"] == pytest.approx(loss_1_expected, abs=1e-3)
    assert c1["peak_voltage_drop_pct"] == pytest.approx(vdrop_1_expected, rel=1e-3)

    # Efek parallel_runs = 2 harus membelah rugi dan jatuh tegangan menjadi setengahnya
    net_2 = {**net_1, "cables": [{**net_1["cables"][0], "parallel_runs": 2}]}
    res_2 = evaluate_electrical_network(net_2, component_peak_kw={"pv": p_kw})
    c2 = res_2["summary"]["cables"][0]
    assert c2["annual_loss_kwh"] == pytest.approx(c1["annual_loss_kwh"] / 2.0, abs=2e-3)
    assert c2["peak_voltage_drop_pct"] == pytest.approx(c1["peak_voltage_drop_pct"] / 2.0, rel=1e-3)


def test_validator_catches_voltage_mismatch_disconnected_and_cycle() -> None:
    # 1. Voltage mismatch langsung antar-panel
    net_vm = _minimal_valid_network()
    net_vm["cables"].append({
        "id": "cbl-bad",
        "name": "Bad Direct Link",
        "source_id": "lv-panel",
        "target_id": "mv-outgoing",
        "conductor": "Cu",
        "voltage_class": "0.6/1kV",
        "cross_section_mm2": 95.0,
        "length_m": 10.0,
    })
    res_vm = evaluate_electrical_network(net_vm, component_peak_kw={"pv": 100.0})
    codes_vm = {e["code"] for e in res_vm["summary"]["validation"]["errors"]}
    assert "voltage_mismatch" in codes_vm

    # 2. Cycle & disconnected node
    net_cyc = _minimal_valid_network()
    net_cyc["panels"].append({
        "id": "orphan-panel",
        "name": "Orphan",
        "category": "lv_panel",
        "voltage_v": 400.0,
        "busbar_rating_a": 400.0,
    })
    net_cyc["cables"].append({
        "id": "cbl-loop",
        "name": "Loop",
        "source_id": "trafo-1",
        "target_id": "lv-panel",
        "conductor": "Cu",
        "voltage_class": "0.6/1kV",
        "cross_section_mm2": 95.0,
        "length_m": 10.0,
    })
    res_cyc = evaluate_electrical_network(net_cyc, component_peak_kw={"pv": 100.0})
    codes_cyc = {e["code"] for e in res_cyc["summary"]["validation"]["errors"]}
    assert "disconnected_node" in codes_cyc
    assert "network_cycle_detected" in codes_cyc


def test_validator_transformer_overload_warning_and_error() -> None:
    # Trafo rating 1000 kVA, PF = 0.95 -> 850 kVA = 807.5 kW; 900 kVA = 855 kW; 1050 kVA = 997.5 kW
    net_warn = _minimal_valid_network()
    net_warn["cables"][0]["parallel_runs"] = 4
    net_warn["cables"][1]["parallel_runs"] = 4
    res_warn = evaluate_electrical_network(net_warn, component_peak_kw={"pv": 855.0})
    assert res_warn["summary"]["validation"]["valid"] is True
    warn_codes = {w["code"] for w in res_warn["summary"]["validation"]["warnings"]}
    assert "transformer_overload_warning" in warn_codes

    res_err = evaluate_electrical_network(net_warn, component_peak_kw={"pv": 1000.0})
    assert res_err["summary"]["validation"]["valid"] is False
    err_codes = {e["code"] for e in res_err["summary"]["validation"]["errors"]}
    assert "transformer_overload" in err_codes


def test_validator_cable_overcurrent_vdrop_and_protection_checks() -> None:
    net = {
        "main_outgoing_node_id": "lv-panel",
        "component_node_map": {"pv": "pv"},
        "panels": [
            {
                "id": "lv-panel",
                "name": "LV Panel",
                "category": "lv_panel",
                "voltage_v": 400.0,
                "busbar_rating_a": 400.0,
                "short_circuit_ka": 50.0,
            }
        ],
        "transformers": [],
        "cables": [
            {
                "id": "cbl-seg1",
                "name": "Feeder Panjang & Kecil",
                "source_id": "pv",
                "target_id": "lv-panel",
                "conductor": "Cu",
                "voltage_class": "0.6/1kV",
                "cross_section_mm2": 16.0,
                "parallel_runs": 1,
                "length_m": 250.0,
                "protection": {
                    "breaker_type": "MCCB",
                    "frame_af": 100.0,
                    "trip_at": 125.0,  # AT > AF
                    "icu_ka": 25.0,    # < 50 kA busbar
                    "ct_primary_a": 100.0,  # < 1.25 * I_peak
                },
            }
        ],
    }
    # 120 kW at 400V -> ~182 A (> 96*0.85=81.6 A ampacity, > 125 A trip, vdrop >> 5%)
    res = evaluate_electrical_network(net, component_peak_kw={"pv": 120.0})
    err_codes = {e["code"] for e in res["summary"]["validation"]["errors"]}
    warn_codes = {w["code"] for w in res["summary"]["validation"]["warnings"]}

    assert "cable_overcurrent" in err_codes
    assert "cable_voltage_drop_exceeded" in warn_codes
    assert "cumulative_voltage_drop_exceeded" in warn_codes
    assert "breaker_trip_above_frame" in warn_codes
    assert "breaker_trip_exceeded" in warn_codes
    assert "breaker_icu_insufficient" in warn_codes
    assert "ct_undersized" in warn_codes


def test_end_to_end_8760_hybrid_20kv_full_conservation_and_determinism() -> None:
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    weather = _make_synthetic_weather(tc)
    load = generate_synthetic_load(base_load_kw=120.0, peak_load_kw=350.0, time_config=tc, seed=42)
    pv_cfg = PVDetailedConfig(capacity_kwp=500.0, inverter_ac_kw=420.0)
    preset = build_hybrid_20kv_full_preset()

    cfg_sld = SimulationConfig(
        project_name="Uji SLD 20kV",
        time_config=tc,
        pv=pv_cfg,
        contract_version="0.7",
        topology_mode="sld_detail",
        electrical_network=preset,
    )
    res1 = run_simulation(cfg_sld, weather, load)
    res2 = run_simulation(cfg_sld, weather, load)

    assert res1.summary.max_balance_error_kw <= 1e-6
    assert res1.electrical_summary is not None
    assert res1.electrical_summary["validation"]["valid"] is True
    assert res1.electrical_summary["total_distribution_loss_kwh"] > 0.0
    assert res1.electrical_summary["equipment_schedule"]["total_electrical_capex"] > 0.0

    # Deterministik
    assert res1.summary.served_load_kwh == pytest.approx(res2.summary.served_load_kwh, rel=1e-12)
    assert res1.electrical_summary["total_distribution_loss_kwh"] == pytest.approx(
        res2.electrical_summary["total_distribution_loss_kwh"], rel=1e-12
    )

    # Mode simple harus memiliki energi terkirim lebih tinggi (karena tanpa rugi SLD)
    cfg_simple = SimulationConfig(
        project_name="Uji Simple",
        time_config=tc,
        pv=pv_cfg,
        contract_version="0.7",
        topology_mode="simple",
    )
    res_simple = run_simulation(cfg_simple, weather, load)
    assert res_simple.electrical_summary is None
    assert res_simple.summary.served_load_kwh > res1.summary.served_load_kwh

    # Invalid network harus memblokir simulasi
    bad_preset = {**preset, "main_outgoing_node_id": "tidak-ada"}
    cfg_bad = SimulationConfig(
        project_name="Uji Bad SLD",
        time_config=tc,
        pv=pv_cfg,
        contract_version="0.7",
        topology_mode="sld_detail",
        electrical_network=bad_preset,
    )
    with pytest.raises(EngineError) as exc_info:
        run_simulation(cfg_bad, weather, load)
    assert exc_info.value.code == "invalid_electrical_network"


def test_electrical_api_endpoints_and_backward_compatibility() -> None:
    client = TestClient(app)

    # 1. GET /v1/hybrid/electrical/presets
    resp_presets = client.get("/v1/hybrid/electrical/presets")
    assert resp_presets.status_code == 200
    data_presets = resp_presets.json()
    assert len(data_presets["presets"]) >= 1
    preset = data_presets["presets"][0]
    assert preset["id"] == "hybrid_20kv_full"

    # 2. POST /v1/hybrid/electrical/validate
    resp_val = client.post(
        "/v1/hybrid/electrical/validate",
        json={
            "electrical_network": preset,
            "component_peak_kw": {"pv": 420.0, "bess": 300.0, "biomass": 250.0, "diesel": 250.0},
        },
    )
    assert resp_val.status_code == 200
    val_json = resp_val.json()
    assert val_json["validation"]["valid"] is True
    assert val_json["equipment_schedule"]["total_electrical_capex"] > 0.0

    # 3. POST /v1/hybrid/simulate dengan topology_mode = sld_detail vs simple
    base_presets = client.get("/v1/hybrid/presets").json()
    sample = base_presets["sample_config"]
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    weather = _make_synthetic_weather(tc)
    sample["output_options"] = {"include_hourly": False, "include_daily": False, "include_trace_reasons": False}

    with patch("app.api.hybrid._weather_provider.get_weather", return_value=weather):
        resp_simple = client.post("/v1/hybrid/simulate", json=sample)
        assert resp_simple.status_code == 200
        assert "electrical_summary" not in resp_simple.json()

        sample_sld = {
            **sample,
            "contract_version": "0.7",
            "simulation": {
                **sample["simulation"],
                "topology_mode": "sld_detail",
                "electrical_network": preset,
            },
        }
        resp_sld = client.post("/v1/hybrid/simulate", json=sample_sld)
        assert resp_sld.status_code == 200
        sld_json = resp_sld.json()
        assert "electrical_summary" in sld_json
        assert sld_json["electrical_summary"]["validation"]["valid"] is True
        assert sld_json["electrical_summary"]["total_distribution_loss_kwh"] > 0.0
