"""Tes routing output PV (SLD/split), ems_summary, dan trace_reasons untuk backend EMS."""

from __future__ import annotations

import copy
from unittest.mock import patch

from fastapi.testclient import TestClient
import numpy as np
import pytest

from app.errors import EngineError
from app.hybrid.bess import BESSConfig
from app.hybrid.components import PVWattsConfig
from app.hybrid.dispatch import DispatchConfig, PvRoutingGroupRule, create_dispatch_strategy
from app.hybrid.load import generate_synthetic_load
from app.hybrid.simulator import SimulationConfig, run_simulation
from app.hybrid.time_grid import TimeConfig
from app.hybrid.weather import WeatherDataset, WeatherMetadata
from app.main import app

client = TestClient(app)


def _make_weather(tc: TimeConfig) -> WeatherDataset:
    n = tc.steps_per_year
    hours = tc.hour_of_day()
    daytime = (hours >= 6.0) & (hours <= 18.0)
    angle = np.where(daytime, np.sin(np.pi * (hours - 6.0) / 12.0), 0.0)
    meta = WeatherMetadata(
        "test",
        "clear",
        "1.0",
        "test",
        -6.28,
        107.15,
        25.0,
        tc.timezone,
        tc.utc_offset_hours,
        "2026-12-06T00:00:00+00:00",
    )
    return WeatherDataset(
        ghi_w_m2=850.0 * angle,
        dni_w_m2=700.0 * angle,
        dhi_w_m2=170.0 * angle,
        temp_air_c=np.full(n, 28.0),
        wind_speed_m_s=np.full(n, 2.2),
        time_config=tc,
        metadata=meta,
    )


def test_backward_compatibility_and_ems_summary_pv_allocation_sums_exact():
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    weather = _make_weather(tc)
    lp = generate_synthetic_load(base_load_kw=80.0, peak_load_kw=220.0, time_config=tc, seed=11)

    cfg_base = SimulationConfig(
        project_name="Uji Backward Compat EMS Summary",
        time_config=tc,
        contract_version="0.8",
        pv=PVWattsConfig(capacity_kwp=300.0, inverter_ac_kw=260.0),
        bess=BESSConfig(nominal_capacity_kwh=400.0, max_charge_kw=200.0, max_discharge_kw=200.0),
        dispatch=DispatchConfig(
            strategy="self_consumption",
            allow_grid_import=True,
            allow_grid_export=True,
            pv_routing_rules=None,
        ),
    )
    res = run_simulation(cfg_base, weather, lp)
    assert res.summary.max_balance_error_kw <= 1e-6
    assert res.ems_summary is not None

    alloc = res.ems_summary["pv_allocation_kwh"]
    alloc_sum = (
        alloc["to_load_kwh"]
        + alloc["to_bess_kwh"]
        + alloc["to_grid_direct_kwh"]
        + alloc["curtailed_kwh"]
    )
    assert alloc_sum == pytest.approx(res.summary.pv_generation_kwh, abs=1e-2)
    assert res.ems_summary["pv_group_breakdown"] == []
    assert len(res.ems_summary["decision_hours"]) >= 1
    assert sum(item["hours"] for item in res.ems_summary["decision_hours"]) == pytest.approx(8760.0, abs=0.5)


def test_split_pv_routing_bess_priority_and_grid_direct_simultaneously():
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    weather = _make_weather(tc)
    # Beban siang cukup besar agar tanpa routing seluruh PV terserap beban,
    # sehingga dengan 50% grid_direct dan 50% bess_priority terlihat jelas ekspor langsung & charge bersamaan.
    lp = generate_synthetic_load(base_load_kw=180.0, peak_load_kw=260.0, time_config=tc, seed=7)

    rules = (
        PvRoutingGroupRule(
            group_id="pv_group_bess",
            label="PV Array 1 (BESS)",
            share_fraction=0.5,
            target="bess_priority",
        ),
        PvRoutingGroupRule(
            group_id="pv_group_grid",
            label="PV Array 2 (Grid)",
            share_fraction=0.5,
            target="grid_direct",
        ),
    )

    cfg_split = SimulationConfig(
        project_name="Uji Split PV Routing",
        time_config=tc,
        contract_version="0.8",
        pv=PVWattsConfig(capacity_kwp=400.0, inverter_ac_kw=360.0),
        bess=BESSConfig(
            nominal_capacity_kwh=800.0,
            max_charge_kw=300.0,
            max_discharge_kw=300.0,
            initial_soc_fraction=0.20,
        ),
        dispatch=DispatchConfig(
            strategy="self_consumption",
            allow_grid_import=True,
            allow_grid_export=True,
            export_policy="allow_export",
            pv_routing_rules=rules,
        ),
    )
    res = run_simulation(cfg_split, weather, lp)
    assert res.summary.max_balance_error_kw <= 1e-6
    assert res.ems_summary is not None
    assert len(res.ems_summary["pv_group_breakdown"]) == 2
    grid_export_kwh = float(np.sum(res.balance.grid_export_kw) * tc.step_hours)
    assert grid_export_kwh > 0.0

    # Harus ada jam siang di mana BESS mengisi dan Grid mengekspor secara bersamaan
    simultaneous = np.where((res.balance.charge_kw > 1.0) & (res.balance.grid_export_kw > 1.0))[0]
    assert len(simultaneous) > 0
    assert any("pv_routing(" in r for r in res.trace_reasons)


def test_zero_export_overrides_grid_direct_routing():
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    weather = _make_weather(tc)
    lp = generate_synthetic_load(base_load_kw=100.0, peak_load_kw=160.0, time_config=tc, seed=3)

    rules = (
        PvRoutingGroupRule(
            group_id="pv_all_grid",
            label="PV Direct Grid",
            share_fraction=1.0,
            target="grid_direct",
        ),
    )

    cfg_zero = SimulationConfig(
        project_name="Uji Zero Export Override Routing",
        time_config=tc,
        contract_version="0.8",
        pv=PVWattsConfig(capacity_kwp=300.0, inverter_ac_kw=250.0),
        bess=BESSConfig(nominal_capacity_kwh=300.0, max_charge_kw=150.0, max_discharge_kw=150.0),
        dispatch=DispatchConfig(
            strategy="load_following",
            allow_grid_import=True,
            allow_grid_export=True,
            export_policy="zero_export",
            pv_routing_rules=rules,
        ),
    )
    res = run_simulation(cfg_zero, weather, lp)
    assert res.summary.max_balance_error_kw <= 1e-6
    grid_export_kwh = float(np.sum(res.balance.grid_export_kw) * tc.step_hours)
    assert grid_export_kwh == pytest.approx(0.0, abs=1e-6)
    assert res.summary.curtailment_kwh > 0.0
    assert res.ems_summary is not None
    assert res.ems_summary["pv_allocation_kwh"]["curtailed_kwh"] > 0.0


@pytest.mark.parametrize(
    ("label", "pv_kwp", "bess_kwh", "base_kw", "peak_kw"),
    [
        ("skala_kecil_300kw", 300.0, 400.0, 80.0, 200.0),
        ("skala_besar_15mw", 15000.0, 20000.0, 4000.0, 10000.0),
    ],
)
def test_cross_scale_pv_routing_and_ems_summary(label, pv_kwp, bess_kwh, base_kw, peak_kw):
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    weather = _make_weather(tc)
    lp = generate_synthetic_load(base_load_kw=base_kw, peak_load_kw=peak_kw, time_config=tc, seed=19)

    rules = (
        PvRoutingGroupRule(group_id="g1", label="Array 1", share_fraction=0.6, target="bess_priority"),
        PvRoutingGroupRule(group_id="g2", label="Array 2", share_fraction=0.4, target="grid_direct"),
    )
    cfg = SimulationConfig(
        project_name=f"Uji {label}",
        time_config=tc,
        contract_version="0.8",
        pv=PVWattsConfig(capacity_kwp=pv_kwp, inverter_ac_kw=pv_kwp * 0.9),
        bess=BESSConfig(
            nominal_capacity_kwh=bess_kwh,
            max_charge_kw=bess_kwh * 0.5,
            max_discharge_kw=bess_kwh * 0.5,
        ),
        dispatch=DispatchConfig(
            strategy="self_consumption",
            allow_grid_import=True,
            allow_grid_export=True,
            pv_routing_rules=rules,
        ),
    )
    res = run_simulation(cfg, weather, lp)
    assert res.summary.max_balance_error_kw <= 1e-6
    assert res.ems_summary is not None
    alloc = res.ems_summary["pv_allocation_kwh"]
    assert sum(alloc.values()) == pytest.approx(res.summary.pv_generation_kwh, rel=1e-4, abs=1e-1)
    assert len(res.ems_summary["pv_group_breakdown"]) == 2


def test_invalid_pv_routing_rules_raises_engine_error():
    bad_rules = (
        PvRoutingGroupRule(group_id="g1", label="Array 1", share_fraction=0.4, target="bess_priority"),
        PvRoutingGroupRule(group_id="g2", label="Array 2", share_fraction=0.4, target="grid_direct"),
    )
    with pytest.raises(EngineError) as exc:
        create_dispatch_strategy(DispatchConfig(strategy="self_consumption", pv_routing_rules=bad_rules))
    assert exc.value.code == "invalid_pv_routing_rules"


@patch("app.api.hybrid._weather_provider.get_weather")
def test_api_simulate_returns_ems_summary_and_trace_reasons(mock_get_weather):
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    mock_get_weather.return_value = _make_weather(tc)

    res_presets = client.get("/v1/hybrid/presets")
    assert res_presets.status_code == 200
    payload = copy.deepcopy(res_presets.json()["sample_config"])
    payload["contract_version"] = "0.8"
    payload["simulation"]["dispatch_strategy"] = "self_consumption"
    payload["simulation"]["dispatch_params"]["allow_grid_export"] = True
    payload["simulation"]["dispatch_params"]["pv_routing_rules"] = [
        {
            "group_id": "pv_1",
            "label": "PV Blok A",
            "share_fraction": 0.5,
            "target": "bess_priority",
        },
        {
            "group_id": "pv_2",
            "label": "PV Blok B",
            "share_fraction": 0.5,
            "target": "grid_direct",
        },
    ]
    payload["output_options"] = {"include_hourly": True, "include_daily": False, "include_trace_reasons": True}

    res_sim = client.post("/v1/hybrid/simulate", json=payload)
    assert res_sim.status_code == 200
    data = res_sim.json()
    assert "ems_summary" in data
    assert data["ems_summary"] is not None
    assert len(data["ems_summary"]["pv_group_breakdown"]) == 2
    assert len(data["hourly_year_1"]["trace_reasons"]) == 8760
    assert len(data["hourly_year_1"]["trace_reason"]) == 8760

    # Uji validasi error share_fraction != 1.0 pada API
    bad_payload = copy.deepcopy(payload)
    bad_payload["simulation"]["dispatch_params"]["pv_routing_rules"][1]["share_fraction"] = 0.2
    res_bad = client.post("/v1/hybrid/simulate", json=bad_payload)
    assert res_bad.status_code == 422
    assert res_bad.json()["detail"][0]["code"] == "invalid_pv_routing_rules"
