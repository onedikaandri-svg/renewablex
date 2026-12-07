"""Tes unit dan API untuk modul analisis ketidakpastian cuaca & risiko produksi (P50/P75/P90)."""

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


def _make_synthetic_weather(time_cfg: TimeConfig) -> WeatherDataset:
    n_steps = time_cfg.steps_per_year
    hours = np.arange(n_steps, dtype=float)
    hour_of_day = hours % 24.0
    solar_curve = np.maximum(0.0, np.sin((hour_of_day - 6.0) * np.pi / 12.0))
    solar_curve[(hour_of_day < 6.0) | (hour_of_day > 18.0)] = 0.0
    ghi = 820.0 * solar_curve
    dni = 680.0 * solar_curve
    dhi = 180.0 * solar_curve
    temp = 27.0 + 4.0 * solar_curve
    wind = np.full(n_steps, 2.2, dtype=float)
    return WeatherDataset(
        ghi_w_m2=ghi,
        dni_w_m2=dni,
        dhi_w_m2=dhi,
        temp_air_c=temp,
        wind_speed_m_s=wind,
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
    weather = _make_synthetic_weather(time_cfg)
    load_profile = LoadProfile(
        load_kw=np.full(n_steps, load_kw, dtype=float),
        time_config=time_cfg,
        source="synthetic",
        metadata={"peak_kw": load_kw},
    )
    sim_cfg = SimulationConfig(
        project_name="Uji P50 P90",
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


def test_uncertainty_deterministic_and_percentile_ordering():
    from app.hybrid.uncertainty import run_hybrid_uncertainty

    sim_cfg, weather, load_profile, lifetime_cfg, finance_cfg = _make_inputs(500.0, 600.0, 220.0)
    res1 = run_hybrid_uncertainty(
        base_sim_config=sim_cfg,
        weather=weather,
        load_profile=load_profile,
        base_lifetime_config=lifetime_cfg,
        base_finance_config=finance_cfg,
        interannual_irradiance_cv=0.04,
        model_uncertainty_cv=0.03,
        availability_uncertainty_cv=0.015,
        n_samples=200,
        seed=42,
    )
    res2 = run_hybrid_uncertainty(
        base_sim_config=sim_cfg,
        weather=weather,
        load_profile=load_profile,
        base_lifetime_config=lifetime_cfg,
        base_finance_config=finance_cfg,
        interannual_irradiance_cv=0.04,
        model_uncertainty_cv=0.03,
        availability_uncertainty_cv=0.015,
        n_samples=200,
        seed=42,
    )

    assert res1 == res2
    pv = res1["summary_percentiles"]["pv_energy_year_1_kwh"]
    assert pv["p50"] >= pv["p75"] >= pv["p90"] >= pv["p99"] > 0.0

    npv = res1["summary_percentiles"]["npv"]
    assert npv["p50"] >= npv["p75"] >= npv["p90"] >= npv["p99"]

    lcoe = res1["summary_percentiles"]["lcoe"]
    assert lcoe["p50"] <= lcoe["p75"] <= lcoe["p90"] <= lcoe["p99"]

    assert len(res1["histograms"]["pv_energy_year_1_kwh"]) == 10
    assert len(res1["anchor_scenarios"]) == 7


def test_uncertainty_zero_cv_collapses_percentiles():
    from app.hybrid.uncertainty import run_hybrid_uncertainty

    sim_cfg, weather, load_profile, lifetime_cfg, finance_cfg = _make_inputs(300.0, 300.0, 150.0)
    res = run_hybrid_uncertainty(
        base_sim_config=sim_cfg,
        weather=weather,
        load_profile=load_profile,
        base_lifetime_config=lifetime_cfg,
        base_finance_config=finance_cfg,
        interannual_irradiance_cv=0.0,
        model_uncertainty_cv=0.0,
        availability_uncertainty_cv=0.0,
        n_samples=50,
        seed=7,
    )
    pv = res["summary_percentiles"]["pv_energy_year_1_kwh"]
    assert pv["p50"] == pytest.approx(pv["p90"], rel=1e-9)
    assert pv["std_dev"] == pytest.approx(0.0, abs=1e-9)


@pytest.mark.parametrize("pv_kwp,bess_kwh,load_kw", [(300.0, 300.0, 150.0), (15_000.0, 18_000.0, 7_500.0)])
def test_uncertainty_cross_scale_small_and_large(pv_kwp: float, bess_kwh: float, load_kw: float):
    from app.hybrid.uncertainty import run_hybrid_uncertainty

    sim_cfg, weather, load_profile, lifetime_cfg, finance_cfg = _make_inputs(pv_kwp, bess_kwh, load_kw)
    res = run_hybrid_uncertainty(
        base_sim_config=sim_cfg,
        weather=weather,
        load_profile=load_profile,
        base_lifetime_config=lifetime_cfg,
        base_finance_config=finance_cfg,
        n_samples=100,
        seed=42,
    )
    pv = res["summary_percentiles"]["pv_energy_year_1_kwh"]
    assert pv["p90"] > 0.0
    assert pv["p50"] > pv["p90"]


def test_uncertainty_api_endpoint():
    client = TestClient(app)
    payload = {
        "contract_version": "0.8",
        "interannual_irradiance_cv": 0.04,
        "model_uncertainty_cv": 0.03,
        "availability_uncertainty_cv": 0.015,
        "n_samples": 120,
        "seed": 42,
        "base_request": {
            "contract_version": "0.8",
            "project": {
                "project_name": "Uji P50 P90",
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
                        "ghi_w_m2": ([0.0] * 6 + [500.0] * 12 + [0.0] * 6) * 365,
                        "dni_w_m2": ([0.0] * 6 + [400.0] * 12 + [0.0] * 6) * 365,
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
    resp = client.post("/v1/hybrid/uncertainty", json=payload)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["summary_percentiles"]["pv_energy_year_1_kwh"]["p50"] >= body["summary_percentiles"]["pv_energy_year_1_kwh"]["p90"]
    assert "methodology" in body
