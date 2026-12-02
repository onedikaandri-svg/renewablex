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
from app.hybrid.finance import FinanceConfig, run_financial_analysis
from app.hybrid.lifetime import LifetimeConfig, run_lifetime_simulation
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


def test_presets_endpoint_returns_hybrid_20kv_and_lv_simple_with_source_nodes_and_coords() -> None:
    client = TestClient(app)
    resp_presets = client.get("/v1/hybrid/electrical/presets")
    assert resp_presets.status_code == 200
    presets = resp_presets.json()["presets"]
    preset_ids = [p["id"] for p in presets]
    assert "hybrid_20kv_full" in preset_ids
    assert "lv_simple" in preset_ids

    for p in presets:
        assert len(p.get("source_nodes", [])) > 0
        assert len(p.get("panels", [])) > 0
        assert len(p.get("cables", [])) > 0
        for node in [*p["source_nodes"], *p["panels"], *p.get("transformers", [])]:
            assert node.get("x") is not None
            assert node.get("y") is not None

        peak_payload = (
            {"pv": 250.0, "bess": 150.0}
            if p["id"] == "lv_simple"
            else {"pv": 250.0, "bess": 150.0, "biomass": 250.0, "diesel": 250.0}
        )
        val_resp = client.post(
            "/v1/hybrid/electrical/validate",
            json={
                "electrical_network": p,
                "component_peak_kw": peak_payload,
            },
        )
        assert val_resp.status_code == 200
        assert val_resp.json()["validation"]["valid"] is True

    empty_resp = client.post(
        "/v1/hybrid/electrical/validate",
        json={
            "electrical_network": {
                "main_outgoing_node_id": "",
                "source_nodes": [],
                "panels": [],
                "transformers": [],
                "cables": [],
            },
            "component_peak_kw": {"pv": 100.0},
        },
    )
    assert empty_resp.status_code == 200
    empty_val = empty_resp.json()["validation"]
    assert empty_val["valid"] is False
    assert any(e["code"] == "missing_main_outgoing_node" for e in empty_val["errors"])


def test_custom_minimal_topology_pv_lv_panel_load() -> None:
    net = {
        "main_outgoing_node_id": "lv-custom",
        "source_nodes": [
            {
                "id": "pv-custom",
                "name": "PV Custom",
                "kind": "pv",
                "voltage_v": 400.0,
                "rated_kw": 200.0,
                "x": 100.0,
                "y": 400.0,
            },
            {
                "id": "load-custom",
                "name": "Load Custom",
                "kind": "load",
                "voltage_v": 400.0,
                "rated_kw": 200.0,
                "x": 500.0,
                "y": 400.0,
            },
        ],
        "panels": [
            {
                "id": "lv-custom",
                "name": "LV Panel Custom",
                "category": "lv_panel",
                "voltage_v": 400.0,
                "busbar_rating_a": 630.0,
                "phases": "3P4W",
                "x": 300.0,
                "y": 400.0,
            }
        ],
        "transformers": [],
        "cables": [
            {
                "id": "cbl-pv-lv-custom",
                "name": "Kabel PV Custom",
                "source_id": "pv-custom",
                "target_id": "lv-custom",
                "conductor": "Cu",
                "voltage_class": "0.6/1kV",
                "cross_section_mm2": 240.0,
                "parallel_runs": 1,
                "length_m": 60.0,
                "power_factor": 0.95,
            },
            {
                "id": "cbl-lv-load-custom",
                "name": "Kabel Load Custom",
                "source_id": "lv-custom",
                "target_id": "load-custom",
                "conductor": "Cu",
                "voltage_class": "0.6/1kV",
                "cross_section_mm2": 240.0,
                "parallel_runs": 1,
                "length_m": 40.0,
                "power_factor": 0.95,
            },
        ],
    }

    p_kw = 200.0
    spec = IEC_CABLE_CATALOG[("Cu", "0.6/1kV", 240.0)]
    i_exp = (p_kw * 1000.0) / (math.sqrt(3.0) * 400.0 * 0.95)
    sin_phi = math.sqrt(1.0 - 0.95 ** 2)

    res = evaluate_electrical_network(net, component_peak_kw={"pv": p_kw, "load": p_kw})
    s = res["summary"]
    assert s["validation"]["valid"] is True
    assert len(s["cables"]) == 2
    by_id = {c["id"]: c for c in s["cables"]}

    for cid, length_m in (("cbl-pv-lv-custom", 60.0), ("cbl-lv-load-custom", 40.0)):
        r_eff = spec.r_ohm_per_km * (length_m / 1000.0)
        x_eff = spec.x_ohm_per_km * (length_m / 1000.0)
        loss_exp = (3.0 * (i_exp ** 2) * r_eff) / 1000.0
        vdrop_exp = (math.sqrt(3.0) * i_exp * (r_eff * 0.95 + x_eff * sin_phi) / 400.0) * 100.0
        assert by_id[cid]["peak_current_a"] == pytest.approx(i_exp, rel=1e-4)
        assert by_id[cid]["annual_loss_kwh"] == pytest.approx(loss_exp, abs=1e-3)
        assert by_id[cid]["peak_voltage_drop_pct"] == pytest.approx(vdrop_exp, rel=1e-3)

    # Uji simulasi 8760 jam dengan topologi minimal kustom
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    weather = _make_synthetic_weather(tc)
    load = generate_synthetic_load(base_load_kw=80.0, peak_load_kw=180.0, time_config=tc, seed=7)
    cfg = SimulationConfig(
        project_name="Custom Minimal",
        time_config=tc,
        pv=PVDetailedConfig(capacity_kwp=220.0, inverter_ac_kw=200.0),
        contract_version="0.7",
        topology_mode="sld_detail",
        electrical_network=net,
    )
    sim_res = run_simulation(cfg, weather, load)
    assert sim_res.summary.max_balance_error_kw <= 1e-6
    assert sim_res.electrical_summary is not None
    assert sim_res.electrical_summary["total_cable_loss_kwh"] > 0.0

    # Uji mismatch tegangan SourceNode (400 V) langsung ke Panel (20000 V)
    bad_net = {
        **net,
        "panels": [{**net["panels"][0], "voltage_v": 20000.0, "category": "mv_switchgear"}],
    }
    bad_res = evaluate_electrical_network(bad_net, component_peak_kw={"pv": 100.0, "load": 100.0})
    assert bad_res["summary"]["validation"]["valid"] is False
    vm_errs = [e for e in bad_res["summary"]["validation"]["errors"] if e["code"] == "voltage_mismatch"]
    assert len(vm_errs) >= 1
    assert all(e["target_type"] == "edge" for e in vm_errs)


def test_multi_unit_pv_proportional_power_distribution() -> None:
    net = {
        "main_outgoing_node_id": "mv-main",
        "source_nodes": [
            {"id": "pv-u1", "name": "PV Unit 1", "kind": "pv", "voltage_v": 400.0, "rated_kw": 400.0},
            {"id": "pv-u2", "name": "PV Unit 2", "kind": "pv", "voltage_v": 400.0, "rated_kw": 200.0},
        ],
        "panels": [
            {"id": "lv-1", "name": "LV Panel 1", "category": "lv_panel", "voltage_v": 400.0, "busbar_rating_a": 1000.0},
            {"id": "lv-2", "name": "LV Panel 2", "category": "lv_panel", "voltage_v": 400.0, "busbar_rating_a": 1000.0},
            {"id": "mv-main", "name": "MV Panel", "category": "mv_switchgear", "voltage_v": 20000.0, "busbar_rating_a": 630.0},
        ],
        "transformers": [
            {
                "id": "tr-step",
                "name": "Trafo Step-Up Bersama",
                "role": "step_up",
                "rating_kva": 1000.0,
                "primary_voltage_v": 400.0,
                "secondary_voltage_v": 20000.0,
                "p0_kw": 1.2,
                "pk_kw": 7.5,
            }
        ],
        "cables": [
            {
                "id": "cbl-u1-lv1",
                "name": "Feeder PV U1",
                "source_id": "pv-u1",
                "target_id": "lv-1",
                "conductor": "Cu",
                "voltage_class": "0.6/1kV",
                "cross_section_mm2": 240.0,
                "parallel_runs": 2,
                "length_m": 40.0,
            },
            {
                "id": "cbl-u2-lv2",
                "name": "Feeder PV U2",
                "source_id": "pv-u2",
                "target_id": "lv-2",
                "conductor": "Cu",
                "voltage_class": "0.6/1kV",
                "cross_section_mm2": 240.0,
                "parallel_runs": 2,
                "length_m": 40.0,
            },
            {
                "id": "cbl-lv1-tr",
                "name": "LV1 ke Trafo",
                "source_id": "lv-1",
                "target_id": "tr-step",
                "conductor": "Cu",
                "voltage_class": "0.6/1kV",
                "cross_section_mm2": 240.0,
                "parallel_runs": 2,
                "length_m": 20.0,
            },
            {
                "id": "cbl-lv2-tr",
                "name": "LV2 ke Trafo",
                "source_id": "lv-2",
                "target_id": "tr-step",
                "conductor": "Cu",
                "voltage_class": "0.6/1kV",
                "cross_section_mm2": 240.0,
                "parallel_runs": 2,
                "length_m": 20.0,
            },
            {
                "id": "cbl-tr-mv",
                "name": "Trafo ke MV",
                "source_id": "tr-step",
                "target_id": "mv-main",
                "conductor": "Cu",
                "voltage_class": "12/20kV",
                "cross_section_mm2": 95.0,
                "parallel_runs": 1,
                "length_m": 30.0,
            },
        ],
    }

    res_peak = evaluate_electrical_network(net, component_peak_kw={"pv": 600.0})
    sum_peak = res_peak["summary"]
    assert sum_peak["validation"]["valid"] is True
    for item in [*sum_peak["validation"]["errors"], *sum_peak["validation"]["warnings"]]:
        assert item["target_type"] in ("node", "edge")

    cables_peak = {c["id"]: c for c in sum_peak["cables"]}
    i_400 = (400.0 * 1000.0) / (math.sqrt(3.0) * 400.0 * 0.95)
    i_200 = (200.0 * 1000.0) / (math.sqrt(3.0) * 400.0 * 0.95)
    i_600_mv = (600.0 * 1000.0) / (math.sqrt(3.0) * 20000.0 * 0.95)
    assert cables_peak["cbl-u1-lv1"]["peak_current_a"] == pytest.approx(i_400, rel=1e-3)
    assert cables_peak["cbl-u2-lv2"]["peak_current_a"] == pytest.approx(i_200, rel=1e-3)
    assert cables_peak["cbl-tr-mv"]["peak_current_a"] == pytest.approx(i_600_mv, rel=1e-3)
    assert sum_peak["transformers"][0]["peak_kva"] == pytest.approx(600.0 / 0.95, rel=1e-3)

    # Uji distribusi 8760 jam identik proporsional
    res_8760 = evaluate_electrical_network(net, component_hourly_kw={"pv": np.full(8760, 600.0)})
    cables_8760 = {c["id"]: c for c in res_8760["summary"]["cables"]}
    assert cables_8760["cbl-u1-lv1"]["annual_loss_kwh"] == pytest.approx(
        4.0 * cables_8760["cbl-u2-lv2"]["annual_loss_kwh"], rel=1e-4
    )
    assert res_8760["summary"]["transformers"][0]["peak_kva"] == pytest.approx(600.0 / 0.95, rel=1e-3)


def test_electrical_capex_and_om_integrated_into_finance_and_zero_in_simple_mode() -> None:
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    weather = _make_synthetic_weather(tc)
    load = generate_synthetic_load(base_load_kw=120.0, peak_load_kw=300.0, time_config=tc, seed=11)
    pv_cfg = PVDetailedConfig(capacity_kwp=450.0, inverter_ac_kw=400.0)

    net = {
        "main_outgoing_node_id": "mv-out",
        "source_nodes": [
            {"id": "pv-1", "name": "PV 1", "kind": "pv", "voltage_v": 400.0, "rated_kw": 400.0},
            {"id": "load-1", "name": "Beban", "kind": "load", "voltage_v": 20000.0, "rated_kw": 300.0},
        ],
        "panels": [
            {
                "id": "lv-1",
                "name": "LV Panel",
                "category": "lv_panel",
                "voltage_v": 400.0,
                "busbar_rating_a": 1000.0,
                "capex": 100_000_000.0,
            },
            {
                "id": "mv-out",
                "name": "MV Outgoing",
                "category": "mv_switchgear",
                "voltage_v": 20000.0,
                "busbar_rating_a": 630.0,
                "capex": 250_000_000.0,
            },
        ],
        "transformers": [
            {
                "id": "tr-1",
                "name": "Trafo Step-Up",
                "role": "step_up",
                "rating_kva": 800.0,
                "primary_voltage_v": 400.0,
                "secondary_voltage_v": 20000.0,
                "capex": 300_000_000.0,
                "om_annual": 12_000_000.0,
            }
        ],
        "cables": [
            {
                "id": "cbl-1",
                "name": "PV to LV",
                "source_id": "pv-1",
                "target_id": "lv-1",
                "conductor": "Cu",
                "voltage_class": "0.6/1kV",
                "cross_section_mm2": 240.0,
                "parallel_runs": 2,
                "length_m": 40.0,
                "capex_per_m": 1_000_000.0,
            },
            {
                "id": "cbl-2",
                "name": "LV to Trafo",
                "source_id": "lv-1",
                "target_id": "tr-1",
                "conductor": "Cu",
                "voltage_class": "0.6/1kV",
                "cross_section_mm2": 240.0,
                "parallel_runs": 2,
                "length_m": 20.0,
                "capex_per_m": 1_000_000.0,
            },
            {
                "id": "cbl-3",
                "name": "Trafo to MV",
                "source_id": "tr-1",
                "target_id": "mv-out",
                "conductor": "Cu",
                "voltage_class": "12/20kV",
                "cross_section_mm2": 95.0,
                "parallel_runs": 1,
                "length_m": 30.0,
                "capex_per_m": 500_000.0,
            },
            {
                "id": "cbl-4",
                "name": "MV to Load",
                "source_id": "mv-out",
                "target_id": "load-1",
                "conductor": "Cu",
                "voltage_class": "12/20kV",
                "cross_section_mm2": 95.0,
                "parallel_runs": 1,
                "length_m": 20.0,
                "capex_per_m": 500_000.0,
            },
        ],
    }

    expected_panel_capex = 350_000_000.0
    expected_trafo_capex = 300_000_000.0
    expected_cable_capex = 2 * 40 * 1_000_000.0 + 2 * 20 * 1_000_000.0 + 30 * 500_000.0 + 20 * 500_000.0
    expected_total_capex = expected_panel_capex + expected_trafo_capex + expected_cable_capex
    expected_om = 12_000_000.0

    lt_cfg = LifetimeConfig(project_lifetime_years=10, multi_year_mode="scaled_year_1")
    fin_cfg = FinanceConfig(
        currency_code="IDR",
        discount_rate=0.10,
        om_escalation_rate=0.0,
        tariff_escalation_rate=0.0,
        electricity_tariff_per_kwh=1445.0,
        pv_capex_per_kwp=11_500_000.0,
        pv_om_fraction_of_capex=0.015,
    )

    cfg_simple = SimulationConfig(
        project_name="Finance Simple",
        time_config=tc,
        pv=pv_cfg,
        contract_version="0.7",
        topology_mode="simple",
    )
    lt_simple = run_lifetime_simulation(cfg_simple, weather, load, lt_cfg)
    fin_simple = run_financial_analysis(lt_simple, fin_cfg)
    assert fin_simple.summary.electrical_capex_panel == 0.0
    assert fin_simple.summary.electrical_capex_transformer == 0.0
    assert fin_simple.summary.electrical_capex_cable == 0.0
    assert fin_simple.summary.total_electrical_capex == 0.0
    assert fin_simple.summary.total_electrical_om_annual == 0.0
    assert fin_simple.lcoe_breakdown.capex_electrical == 0.0

    cfg_sld = SimulationConfig(
        project_name="Finance SLD",
        time_config=tc,
        pv=pv_cfg,
        contract_version="0.7",
        topology_mode="sld_detail",
        electrical_network=net,
    )
    lt_sld = run_lifetime_simulation(cfg_sld, weather, load, lt_cfg)
    fin_sld = run_financial_analysis(lt_sld, fin_cfg)

    sched = lt_sld.year_1_result.electrical_summary["equipment_schedule"]  # type: ignore[index]
    assert sched["electrical_capex_panel"] == pytest.approx(expected_panel_capex)
    assert sched["electrical_capex_transformer"] == pytest.approx(expected_trafo_capex)
    assert sched["electrical_capex_cable"] == pytest.approx(expected_cable_capex)
    assert sched["total_electrical_capex"] == pytest.approx(expected_total_capex)
    assert sched["total_electrical_om_annual"] == pytest.approx(expected_om)

    assert fin_sld.summary.electrical_capex_panel == pytest.approx(expected_panel_capex)
    assert fin_sld.summary.electrical_capex_transformer == pytest.approx(expected_trafo_capex)
    assert fin_sld.summary.electrical_capex_cable == pytest.approx(expected_cable_capex)
    assert fin_sld.summary.total_electrical_capex == pytest.approx(expected_total_capex)
    assert fin_sld.summary.total_electrical_om_annual == pytest.approx(expected_om)
    assert fin_sld.summary.gross_capex == pytest.approx(fin_simple.summary.gross_capex + expected_total_capex)
    assert fin_sld.schedule[0].capex_outflow == pytest.approx(fin_simple.schedule[0].capex_outflow + expected_total_capex)
    assert fin_sld.schedule[1].om_cost == pytest.approx(fin_simple.schedule[1].om_cost + expected_om)
    assert fin_sld.lcoe_breakdown.capex_electrical > 0.0
    assert fin_sld.lcoe_breakdown.total == pytest.approx(fin_sld.summary.lcoe, rel=1e-9)
    assert fin_sld.summary.lcoe > fin_simple.summary.lcoe
    assert fin_sld.summary.npv < fin_simple.summary.npv

    # Mode project_finance harus memasukkan CAPEX & O&M kelistrikan
    pf_cfg = FinanceConfig(
        currency_code="IDR",
        finance_mode="project_finance",
        discount_rate=0.10,
        om_escalation_rate=0.0,
        tariff_escalation_rate=0.0,
        electricity_tariff_per_kwh=1445.0,
        pv_capex_per_kwp=11_500_000.0,
        pv_om_fraction_of_capex=0.015,
        construction_years=1,
        operation_years=10,
        equity_ratio=1.0,
        debt_ratio=0.0,
    )
    pf_simple = run_financial_analysis(lt_simple, pf_cfg)
    pf_sld = run_financial_analysis(lt_sld, pf_cfg)
    assert pf_simple.project_finance is not None
    assert pf_sld.project_finance is not None
    assert pf_simple.project_finance.summary.capex_breakdown.electrical == 0.0
    assert pf_sld.project_finance.summary.capex_breakdown.electrical == pytest.approx(expected_total_capex)
    assert pf_sld.project_finance.summary.total_capex_incl_idc == pytest.approx(
        pf_simple.project_finance.summary.total_capex_incl_idc + expected_total_capex
    )

    # Uji via API POST /v1/hybrid/simulate (PV + load sesuai topologi net)
    client = TestClient(app)
    sample = client.get("/v1/hybrid/presets").json()["sample_config"]
    sample["components"]["bess"]["enabled"] = False
    sample["components"]["biomass"]["enabled"] = False
    sample["output_options"] = {"include_hourly": False, "include_daily": False, "include_trace_reasons": False}
    with patch("app.api.hybrid._weather_provider.get_weather", return_value=weather):
        r_simple = client.post("/v1/hybrid/simulate", json=sample).json()
        r_sld = client.post(
            "/v1/hybrid/simulate",
            json={
                **sample,
                "contract_version": "0.7",
                "simulation": {
                    **sample["simulation"],
                    "topology_mode": "sld_detail",
                    "electrical_network": net,
                },
            },
        ).json()
        assert r_sld["finance_summary"]["total_electrical_capex"] == pytest.approx(expected_total_capex)
        assert r_sld["finance_summary"]["gross_capex"] == pytest.approx(
            r_simple["finance_summary"]["gross_capex"] + expected_total_capex
        )
        assert r_sld["lcoe_breakdown"]["capex_electrical"] > 0.0
        assert r_simple["lcoe_breakdown"]["capex_electrical"] == 0.0


def test_auto_size_iec_small_medium_large_scales() -> None:
    from app.hybrid.electrical_catalog import build_lv_simple_preset
    from app.hybrid.electrical_network import auto_size_electrical_network

    # 1. Proyek kecil: 300 kW PV + 200 kW BESS -> LV 400 V, 0 errors
    small_peaks = {"pv": 300.0, "bess": 200.0, "biomass": 0.0, "diesel": 0.0, "load": 350.0}
    small_net = auto_size_electrical_network(build_lv_simple_preset(), component_peak_kw=small_peaks)
    small_pv = next(s for s in small_net["source_nodes"] if s["kind"] == "pv")
    small_bess = next(s for s in small_net["source_nodes"] if s["kind"] == "bess")
    assert small_pv["voltage_v"] == 400.0
    assert small_pv["rated_kw"] == 300.0
    assert small_bess["rated_kw"] == 200.0
    res_small = evaluate_electrical_network(small_net, component_peak_kw=small_peaks)
    assert res_small["summary"]["validation"]["valid"] is True
    assert len(res_small["summary"]["validation"]["errors"]) == 0
    for c in res_small["summary"]["cables"]:
        assert c["peak_voltage_drop_pct"] <= 2.5

    # 2. Proyek menengah: 2 MW PV + 1 MW BESS -> LV 630 V / 800 V, 0 errors
    med_peaks = {"pv": 2000.0, "bess": 1000.0, "biomass": 0.0, "diesel": 0.0, "load": 2500.0}
    med_net = auto_size_electrical_network(build_hybrid_20kv_full_preset(), component_peak_kw=med_peaks)
    med_pv = next(s for s in med_net["source_nodes"] if s["kind"] == "pv")
    assert med_pv["voltage_v"] in (630.0, 800.0)
    res_med = evaluate_electrical_network(med_net, component_peak_kw=med_peaks)
    assert res_med["summary"]["validation"]["valid"] is True
    assert len(res_med["summary"]["validation"]["errors"]) == 0
    for tr in res_med["summary"]["transformers"]:
        assert tr["peak_loading_pct"] <= 80.0

    # 3. Proyek besar 15 MW: 4 MW PV + 2 MW BESS + 10 MW Biomass -> Biomass MV, trafo <= 80%, dV <= 2.5%, 0 errors
    large_peaks = {"pv": 4000.0, "bess": 2000.0, "biomass": 10000.0, "diesel": 500.0, "load": 15000.0}
    large_net = auto_size_electrical_network(build_hybrid_20kv_full_preset(), component_peak_kw=large_peaks)
    large_pv = next(s for s in large_net["source_nodes"] if s["kind"] == "pv")
    large_bio = next(s for s in large_net["source_nodes"] if s["kind"] == "biomass")
    assert large_pv["voltage_v"] == 800.0
    assert large_pv["rated_kw"] == 4000.0
    assert large_bio["voltage_v"] in (6300.0, 11000.0, 20000.0)
    assert large_bio["rated_kw"] == 10000.0

    res_large = evaluate_electrical_network(large_net, component_peak_kw=large_peaks)
    assert res_large["summary"]["validation"]["valid"] is True
    assert len(res_large["summary"]["validation"]["errors"]) == 0
    for tr in res_large["summary"]["transformers"]:
        assert tr["peak_loading_pct"] <= 80.0
    for c in res_large["summary"]["cables"]:
        assert c["ampacity_utilization_pct"] <= 80.05  # <= 1/1.25 = 80%
        assert c["peak_voltage_drop_pct"] <= 2.5


def test_electrical_auto_size_and_presets_endpoints() -> None:
    client = TestClient(app)

    # GET presets dengan parameter kapasitas 15 MW langsung menghasilkan 0 errors
    resp_presets = client.get(
        "/v1/hybrid/electrical/presets",
        params={"pv_kw": 4000, "bess_kw": 2000, "biomass_kw": 10000, "load_kw": 15000},
    )
    assert resp_presets.status_code == 200
    presets = resp_presets.json()["presets"]
    assert len(presets) == 2

    # POST auto-size untuk 1 komponen spesifik (target_id)
    net_15mw = presets[0]
    net_broken = {
        **net_15mw,
        "cables": [
            {**c, "cross_section_mm2": 16.0, "parallel_runs": 1} if c["id"] == "cbl-pv-lv1" else c
            for c in net_15mw["cables"]
        ],
    }
    resp_val = client.post(
        "/v1/hybrid/electrical/validate",
        json={
            "electrical_network": net_broken,
            "component_peak_kw": {"pv": 4000, "bess": 2000, "biomass": 10000, "load": 15000},
        },
    )
    assert resp_val.status_code == 200
    assert resp_val.json()["validation"]["valid"] is False

    resp_fix = client.post(
        "/v1/hybrid/electrical/auto-size",
        json={
            "electrical_network": net_broken,
            "component_peak_kw": {"pv": 4000, "bess": 2000, "biomass": 10000, "load": 15000},
            "target_id": "cbl-pv-lv1",
        },
    )
    assert resp_fix.status_code == 200
    fix_data = resp_fix.json()
    assert fix_data["validation"]["valid"] is True
    assert len(fix_data["validation"]["errors"]) == 0
