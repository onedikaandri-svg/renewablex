"""Tes unit dan API untuk Auto-Sizing & Pareto Optimizer (Tahap 14A)."""

from fastapi.testclient import TestClient
import numpy as np
import pytest

from app.hybrid.bess import BESSConfig
from app.hybrid.components import PVWattsConfig
from app.hybrid.finance import FinanceConfig
from app.hybrid.lifetime import LifetimeConfig
from app.hybrid.load import LoadProfile
from app.hybrid.simulator import DispatchConfig, SimulationConfig
from app.hybrid.time_grid import TimeConfig
from app.hybrid.weather import WeatherDataset, WeatherMetadata
from app.main import app


def _make_weather(time_cfg: TimeConfig) -> WeatherDataset:
    n_steps = time_cfg.steps_per_year
    hours = np.arange(n_steps, dtype=float)
    hod = hours % 24.0
    curve = np.maximum(0.0, np.sin((hod - 6.0) * np.pi / 12.0))
    curve[(hod < 6.0) | (hod > 18.0)] = 0.0
    return WeatherDataset(
        ghi_w_m2=820.0 * curve,
        dni_w_m2=680.0 * curve,
        dhi_w_m2=180.0 * curve,
        temp_air_c=27.0 + 4.0 * curve,
        wind_speed_m_s=np.full(n_steps, 2.2, dtype=float),
        time_config=time_cfg,
        metadata=WeatherMetadata(
            provider="manual",
            dataset="synthetic_test",
            dataset_version="1.0",
            period="test",
            latitude=-6.28,
            longitude=107.15,
            elevation_m=25.0,
            timezone="Asia/Jakarta",
            timezone_offset_hours=7.0,
            retrieved_at="2026-12-07T00:00:00Z",
        ),
    )


def _make_inputs(pv_kwp: float, bess_kwh: float, load_kw: float):
    time_cfg = TimeConfig(step_minutes=60, leap_day_policy="ignore_feb_29")
    n_steps = time_cfg.steps_per_year
    weather = _make_weather(time_cfg)
    load_profile = LoadProfile(
        load_kw=np.full(n_steps, load_kw, dtype=float),
        time_config=time_cfg,
        source="synthetic",
        metadata={"peak_kw": load_kw},
    )
    sim_cfg = SimulationConfig(
        project_name="Uji AutoSize",
        time_config=time_cfg,
        pv=PVWattsConfig(capacity_kwp=pv_kwp, inverter_ac_kw=pv_kwp * 0.85),
        bess=BESSConfig(
            nominal_capacity_kwh=bess_kwh,
            max_charge_kw=bess_kwh * 0.5,
            max_discharge_kw=bess_kwh * 0.5,
        ),
        dispatch=DispatchConfig(
            strategy="load_following",
            allow_grid_import=True,
            allow_grid_export=False,
        ),
    )
    lifetime_cfg = LifetimeConfig(project_lifetime_years=25, multi_year_mode="scaled_year_1")
    finance_cfg = FinanceConfig(
        currency_code="IDR",
        pv_capex_per_kwp=11_500_000.0,
        bess_capex_per_kwh=4_500_000.0,
        electricity_tariff_per_kwh=1_450.0,
        grid_import_tariff_per_kwh=1_450.0,
        discount_rate=0.08,
    )
    return sim_cfg, weather, load_profile, lifetime_cfg, finance_cfg


def test_autosize_pareto_non_dominated_and_deterministic():
    from app.hybrid.autosize import run_hybrid_autosize

    sim_cfg, weather, load_profile, lifetime_cfg, finance_cfg = _make_inputs(300.0, 300.0, 180.0)
    res1 = run_hybrid_autosize(
        base_sim_config=sim_cfg,
        weather=weather,
        load_profile=load_profile,
        base_lifetime_config=lifetime_cfg,
        base_finance_config=finance_cfg,
        objective="max_npv",
        pv_min_kwp=150.0,
        pv_max_kwp=600.0,
        bess_min_kwh=0.0,
        bess_max_kwh=600.0,
        grid_steps=4,
    )
    res2 = run_hybrid_autosize(
        base_sim_config=sim_cfg,
        weather=weather,
        load_profile=load_profile,
        base_lifetime_config=lifetime_cfg,
        base_finance_config=finance_cfg,
        objective="max_npv",
        pv_min_kwp=150.0,
        pv_max_kwp=600.0,
        bess_min_kwh=0.0,
        bess_max_kwh=600.0,
        grid_steps=4,
    )

    assert res1 == res2
    assert res1["status"] == "optimal_found"
    assert res1["search_grid"]["total_evaluated"] == 16
    assert res1["recommended"] is not None

    pareto = res1["pareto_frontier"]
    assert len(pareto) >= 1
    # Pada frontier Pareto (terurut total_npc menaik), renewable_fraction_pct harus ikut naik/non-decreasing.
    for i in range(1, len(pareto)):
        assert pareto[i]["total_npc"] >= pareto[i - 1]["total_npc"]
        assert pareto[i]["renewable_fraction_pct"] >= pareto[i - 1]["renewable_fraction_pct"]


def test_autosize_constraints_and_infeasible_handling():
    from app.hybrid.autosize import run_hybrid_autosize

    sim_cfg, weather, load_profile, lifetime_cfg, finance_cfg = _make_inputs(300.0, 300.0, 200.0)
    infeasible = run_hybrid_autosize(
        base_sim_config=sim_cfg,
        weather=weather,
        load_profile=load_profile,
        base_lifetime_config=lifetime_cfg,
        base_finance_config=finance_cfg,
        objective="min_lcoe",
        pv_min_kwp=100.0,
        pv_max_kwp=300.0,
        bess_min_kwh=0.0,
        bess_max_kwh=200.0,
        grid_steps=3,
        min_renewable_fraction_pct=99.9,
    )
    assert infeasible["status"] == "no_feasible_solution"
    assert infeasible["recommended"] is None
    assert infeasible["search_grid"]["feasible_count"] == 0


@pytest.mark.parametrize("pv_kwp,bess_kwh,load_kw", [(300.0, 300.0, 150.0), (15_000.0, 18_000.0, 7_500.0)])
def test_autosize_cross_scale_small_and_large(pv_kwp: float, bess_kwh: float, load_kw: float):
    from app.hybrid.autosize import run_hybrid_autosize

    sim_cfg, weather, load_profile, lifetime_cfg, finance_cfg = _make_inputs(pv_kwp, bess_kwh, load_kw)
    res = run_hybrid_autosize(
        base_sim_config=sim_cfg,
        weather=weather,
        load_profile=load_profile,
        base_lifetime_config=lifetime_cfg,
        base_finance_config=finance_cfg,
        objective="min_lcoe",
        grid_steps=3,
    )
    assert res["status"] == "optimal_found"
    assert res["recommended"]["pv_kwp"] > 0.0


def test_autosize_api_endpoint():
    client = TestClient(app)
    payload = {
        "contract_version": "0.8",
        "objective": "max_npv",
        "grid_steps": 3,
        "min_renewable_fraction_pct": 10.0,
        "base_request": {
            "contract_version": "0.8",
            "project": {
                "project_name": "Uji AutoSize API",
                "latitude": -6.28,
                "longitude": 107.15,
                "timezone": "Asia/Jakarta",
                "currency_code": "IDR",
            },
            "simulation": {
                "step_minutes": 60,
                "leap_day_policy": "ignore_feb_29",
                "weather_source": "custom_json",
                "weather_data": {
                    "hourly": {
                        "ghi_w_m2": ([0.0] * 6 + [600.0] * 12 + [0.0] * 6) * 365,
                        "dni_w_m2": ([0.0] * 6 + [500.0] * 12 + [0.0] * 6) * 365,
                        "dhi_w_m2": ([0.0] * 6 + [120.0] * 12 + [0.0] * 6) * 365,
                        "temp_air_c": [27.0] * 8760,
                        "wind_speed_m_s": [2.0] * 8760,
                    },
                },
                "dispatch_strategy": "load_following",
                "dispatch_params": {
                    "allow_grid_import": True,
                    "allow_grid_export": False,
                },
                "project_lifetime_years": 25,
                "multi_year_mode": "scaled_year_1",
            },
            "load_profile": {
                "mode": "synthetic",
                "base_load_kw": 120.0,
                "peak_load_kw": 250.0,
                "seed": 42,
            },
            "components": {
                "pv": {
                    "enabled": True,
                    "model": "pvwatts_v1",
                    "capacity_kwp": 300.0,
                },
                "bess": {
                    "enabled": True,
                    "nominal_capacity_kwh": 300.0,
                    "max_charge_kw": 150.0,
                    "max_discharge_kw": 150.0,
                },
            },
            "finance": {
                "pv_capex_per_kwp": 11500000.0,
                "bess_capex_per_kwh": 4500000.0,
                "electricity_tariff_per_kwh": 1450.0,
                "grid_import_tariff_per_kwh": 1450.0,
                "discount_rate": 0.08,
            },
        },
    }

    resp = client.post("/v1/hybrid/autosize", json=payload)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["status"] == "optimal_found"
    assert body["search_grid"]["total_evaluated"] == 9
    assert len(body["pareto_frontier"]) >= 1


def _iter_routes(routes):
    for route in routes:
        nested = getattr(getattr(route, "original_router", None), "routes", None)
        if nested is not None:
            yield from _iter_routes(nested)
            continue
        sub_routes = getattr(route, "routes", None)
        if sub_routes is not None:
            yield from _iter_routes(sub_routes)
            continue
        yield route


def test_no_duplicate_http_routes_registered():
    seen: set[tuple[str, str]] = set()
    duplicates: list[tuple[str, str]] = []
    for route in _iter_routes(app.routes):
        methods = getattr(route, "methods", None)
        path = getattr(route, "path", None)
        if not methods or not path:
            continue
        for method in sorted(methods):
            if method in {"HEAD", "OPTIONS"}:
                continue
            key = (method, path)
            if key in seen:
                duplicates.append(key)
            seen.add(key)
    assert duplicates == [], f"Ditemukan route FastAPI duplikat: {duplicates}"

