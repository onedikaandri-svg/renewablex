"""Unit dan integration test untuk mode zero-export, degradasi 25 tahun, dan emisi grid ESDM."""

from fastapi.testclient import TestClient
import numpy as np
import pytest

from app.hybrid.bess import BESSConfig
from app.hybrid.components import PVWattsConfig
from app.hybrid.diesel import DieselConfig
from app.hybrid.dispatch import DispatchConfig
from app.hybrid.finance import (
    ESDM_GRID_EMISSION_FACTORS_KG_PER_KWH,
    FinanceConfig,
    run_financial_analysis,
)
from app.hybrid.lifetime import (
    LifetimeConfig,
    run_degraded_lifetime_from_year_1,
    run_lifetime_simulation,
)
from app.hybrid.load import LoadProfile
from app.hybrid.simulator import SimulationConfig, run_simulation
from app.hybrid.time_grid import TimeConfig
from app.hybrid.weather import WeatherDataset, WeatherMetadata
from app.main import app


def _make_weather(tc: TimeConfig) -> WeatherDataset:
    n = tc.steps_per_year
    hod = np.floor(tc.hour_of_day()).astype(np.int64)
    ghi = np.where((hod >= 7) & (hod <= 16), 750.0, 0.0)
    dni = np.where((hod >= 7) & (hod <= 16), 600.0, 0.0)
    dhi = np.where((hod >= 7) & (hod <= 16), 150.0, 0.0)
    return WeatherDataset(
        time_config=tc,
        metadata=WeatherMetadata(
            provider="test",
            dataset="synthetic",
            dataset_version="1.0",
            period="test",
            latitude=-6.2,
            longitude=106.8,
            elevation_m=10.0,
            timezone="Asia/Jakarta",
            timezone_offset_hours=7.0,
            retrieved_at="2026-01-01T00:00:00Z",
        ),
        ghi_w_m2=ghi,
        dni_w_m2=dni,
        dhi_w_m2=dhi,
        temp_air_c=np.full(n, 29.0, dtype=np.float64),
        wind_speed_m_s=np.full(n, 2.0, dtype=np.float64),
    )


def _make_load(tc: TimeConfig, kw: float = 100.0) -> LoadProfile:
    return LoadProfile(
        time_config=tc,
        load_kw=np.full(tc.steps_per_year, kw, dtype=np.float64),
        source="test_flat",
    )


def test_zero_export_blocks_export_enforces_min_import_and_tracks_curtailment() -> None:
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    weather = _make_weather(tc)
    load = _make_load(tc, kw=100.0)

    # PV besar (300 kWp) > beban 100 kW pada siang hari
    sim_cfg = SimulationConfig(
        project_name="Zero Export Test",
        time_config=tc,
        pv=PVWattsConfig(capacity_kwp=300.0, inverter_ac_kw=300.0, system_loss_fraction=0.14),
        dispatch=DispatchConfig(
            strategy="self_consumption",
            allow_grid_import=True,
            allow_grid_export=True,  # Meskipun True, zero_export wajib menolaknya
            export_policy="zero_export",
            zero_export_min_import_pct=3.0,  # minimal 3% dari 100 kW = 3 kW
        ),
    )

    res = run_simulation(sim_cfg, weather, load)
    assert np.all(res.balance.grid_export_kw == 0.0)
    assert np.all(res.balance.grid_import_kw >= 3.0 - 1e-9)
    assert res.summary.pv_curtailed_kwh > 0.0
    assert res.summary.curtailment_pct > 0.0
    assert res.summary.curtailment_hours > 0
    assert len(res.summary.monthly_curtailment_kwh) == 12
    assert res.summary.pv_potential_kwh == pytest.approx(res.summary.pv_generation_kwh)
    assert res.summary.pv_utilized_kwh == pytest.approx(
        res.summary.pv_potential_kwh - res.summary.pv_curtailed_kwh
    )
    assert res.summary.max_balance_error_kw < 1e-6


def test_zero_credit_export_allows_physical_export_with_zero_revenue() -> None:
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    weather = _make_weather(tc)
    load = _make_load(tc, kw=100.0)

    sim_cfg = SimulationConfig(
        project_name="Zero Credit Export Test",
        time_config=tc,
        pv=PVWattsConfig(capacity_kwp=300.0, inverter_ac_kw=300.0, system_loss_fraction=0.14),
        dispatch=DispatchConfig(
            strategy="self_consumption",
            allow_grid_import=True,
            allow_grid_export=False,
            export_policy="zero_credit_export",
        ),
    )
    res = run_simulation(sim_cfg, weather, load)
    assert float(np.sum(res.balance.grid_export_kw)) > 0.0
    assert res.summary.curtailment_kwh == pytest.approx(0.0)


def test_multi_year_degradation_and_bess_replacement_year_12() -> None:
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    weather = _make_weather(tc)
    load = _make_load(tc, kw=100.0)

    sim_cfg = SimulationConfig(
        project_name="Multi-Year Degradation Test",
        time_config=tc,
        pv=PVWattsConfig(capacity_kwp=250.0, inverter_ac_kw=250.0, system_loss_fraction=0.14),
        bess=BESSConfig(nominal_capacity_kwh=200.0, max_charge_kw=100.0, max_discharge_kw=100.0),
        dispatch=DispatchConfig(
            strategy="self_consumption",
            allow_grid_import=True,
            export_policy="zero_export",
        ),
    )
    y1 = run_simulation(sim_cfg, weather, load)
    lt_cfg = LifetimeConfig(project_lifetime_years=25, multi_year_mode="scaled_year_1")
    bess_capex = 200.0 * 3_500_000.0
    repl_cost = bess_capex * 0.60

    lt_res = run_degraded_lifetime_from_year_1(
        sim_cfg,
        y1,
        lt_cfg,
        pv_degradation_pct_per_year=0.5,
        bess_degradation_pct_per_year=2.0,
        bess_replacement_year=12,
        bess_replacement_cost_amount=repl_cost,
    )

    assert len(lt_res.yearly) == 25
    row1 = lt_res.yearly[0]
    row11 = lt_res.yearly[10]
    row12 = lt_res.yearly[11]
    row25 = lt_res.yearly[24]

    expected_y25_pv = row1.pv_generation_kwh * ((1.0 - 0.005) ** 24)
    assert row25.pv_generation_kwh == pytest.approx(expected_y25_pv, rel=1e-6)
    assert row11.bess_soh_pct == pytest.approx(80.0)
    assert row12.bess_soh_pct == pytest.approx(100.0)
    assert row12.bess_replacement_count == 1

    fin_cfg = FinanceConfig(
        currency_code="IDR",
        discount_rate=0.10,
        electricity_tariff_per_kwh=1445.0,
        grid_import_tariff_per_kwh=1445.0,
        pv_capex_per_kwp=11_500_000.0,
        bess_capex_per_kwh=3_500_000.0,
        enable_multi_year_degradation=True,
        pv_degradation_pct_per_year=0.5,
        bess_degradation_pct_per_year=2.0,
        bess_replacement_year=12,
        bess_replacement_cost_pct=60.0,
        tariff_escalation_pct_per_year=2.5,
        om_escalation_pct_per_year=2.0,
        bess_design_life_years=None,
    )
    fin_res = run_financial_analysis(lt_res, fin_cfg)
    assert len(fin_res.schedule) == 26  # Tahun 0..25
    assert fin_res.schedule[12].replacement_and_overhaul_cost == pytest.approx(repl_cost)
    assert fin_res.summary.npv != 0.0


def test_esdm_regional_emission_factors_and_diesel_override() -> None:
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    weather = _make_weather(tc)
    load = _make_load(tc, kw=100.0)

    sim_cfg = SimulationConfig(
        project_name="ESDM Emissions Test",
        time_config=tc,
        pv=PVWattsConfig(capacity_kwp=150.0, inverter_ac_kw=150.0, system_loss_fraction=0.14),
        diesel=DieselConfig(
            rated_capacity_kw=100.0,
            min_load_fraction=0.25,
            fuel_price_per_liter=15_000.0,
        ),
        dispatch=DispatchConfig(
            strategy="load_following",
            allow_grid_import=True,
            export_policy="zero_export",
        ),
    )
    lt_cfg = LifetimeConfig(project_lifetime_years=25, multi_year_mode="scaled_year_1")
    lt_res = run_lifetime_simulation(sim_cfg, weather, load, lt_cfg)

    fin_kalimantan = FinanceConfig(
        electricity_tariff_per_kwh=1445.0,
        grid_import_tariff_per_kwh=1445.0,
        pv_capex_per_kwp=11_500_000.0,
        grid_emission_region="kalimantan",
    )
    fin_sulawesi = FinanceConfig(
        electricity_tariff_per_kwh=1445.0,
        grid_import_tariff_per_kwh=1445.0,
        pv_capex_per_kwp=11_500_000.0,
        grid_emission_region="sulawesi",
    )
    fin_custom = FinanceConfig(
        electricity_tariff_per_kwh=1445.0,
        grid_import_tariff_per_kwh=1445.0,
        pv_capex_per_kwp=11_500_000.0,
        grid_emission_region="kalimantan",
        custom_grid_emission_factor_kg_per_kwh=1.10,
    )

    res_kal = run_financial_analysis(lt_res, fin_kalimantan)
    res_sul = run_financial_analysis(lt_res, fin_sulawesi)
    res_cus = run_financial_analysis(lt_res, fin_custom)

    assert res_kal.emissions.grid_emission_factor_kg_co2e_per_kwh == pytest.approx(
        ESDM_GRID_EMISSION_FACTORS_KG_PER_KWH["kalimantan"]
    )
    assert res_sul.emissions.grid_emission_factor_kg_co2e_per_kwh == pytest.approx(
        ESDM_GRID_EMISSION_FACTORS_KG_PER_KWH["sulawesi"]
    )
    assert res_kal.emissions.lifetime_co2_avoided_tco2 > res_sul.emissions.lifetime_co2_avoided_tco2
    assert res_cus.emissions.grid_emission_factor_kg_co2e_per_kwh == pytest.approx(1.10)
    assert res_kal.emissions.annual_co2_avoided_tco2_yr1 > 0.0
    assert res_kal.emissions.equivalent_trees_per_year > 0.0


def test_api_simulate_zero_export_yearly_projection_and_emissions() -> None:
    client = TestClient(app)
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    n = tc.steps_per_year
    hod = np.floor(tc.hour_of_day()).astype(np.int64)
    ghi = [700.0 if 7 <= int(h) <= 16 else 0.0 for h in hod]

    payload = {
        "contract_version": "0.8",
        "project": {
            "project_name": "API Zero Export & ESDM",
            "latitude": -6.2,
            "longitude": 106.8,
            "timezone": "Asia/Jakarta",
            "currency_code": "IDR",
        },
        "simulation": {
            "step_minutes": 60,
            "weather_source": "custom_json",
            "weather_data": {
                "hourly": {
                    "ghi_w_m2": ghi,
                    "dni_w_m2": ghi,
                    "dhi_w_m2": [0.0] * n,
                    "temp_air_c": [29.0] * n,
                    "wind_speed_m_s": [2.0] * n,
                }
            },
            "dispatch_strategy": "self_consumption",
            "dispatch_params": {
                "allow_grid_import": True,
                "allow_grid_export": False,
                "export_policy": "zero_export",
                "zero_export_min_import_pct": 3.0,
            },
            "project_lifetime_years": 25,
            "multi_year_mode": "scaled_year_1",
        },
        "load_profile": {
            "mode": "synthetic",
            "base_load_kw": 100.0,
            "peak_load_kw": 100.0,
            "noise_fraction": 0.0,
        },
        "components": {
            "pv": {
                "enabled": True,
                "model": "pvwatts_v1",
                "capacity_kwp": 300.0,
            },
            "bess": {
                "enabled": True,
                "nominal_capacity_kwh": 200.0,
                "max_charge_kw": 100.0,
                "max_discharge_kw": 100.0,
            },
        },
        "finance": {
            "electricity_tariff_per_kwh": 1445.0,
            "grid_import_tariff_per_kwh": 1445.0,
            "enable_multi_year_degradation": True,
            "pv_degradation_pct_per_year": 0.5,
            "bess_degradation_pct_per_year": 2.0,
            "bess_replacement_year": 12,
            "bess_replacement_cost_pct": 60.0,
            "tariff_escalation_pct_per_year": 2.5,
            "om_escalation_pct_per_year": 2.0,
            "grid_emission_region": "sumatera",
        },
        "output_options": {
            "include_hourly": False,
            "include_daily": False,
            "include_trace_reasons": False,
        },
    }

    resp = client.post("/v1/hybrid/simulate", json=payload)
    assert resp.status_code == 200, resp.text
    data = resp.json()

    assert data["summary"]["pv_curtailed_kwh"] > 0.0
    assert data["summary"]["curtailment_hours"] > 0
    assert len(data["summary"]["monthly_curtailment_kwh"]) == 12
    assert len(data["yearly_projection"]) == 25
    assert data["yearly_projection"][11]["year"] == 12
    assert data["yearly_projection"][11]["bess_soh_pct"] == 100.0
    assert data["yearly_projection"][11]["replacement_capex_idr"] > 0.0
    assert data["emissions_summary"]["grid_emission_region"] == "sumatera"
    assert data["emissions_summary"]["grid_emission_factor_kg_co2e_per_kwh"] == pytest.approx(0.77)
    assert data["emissions_summary"]["lifetime_co2_avoided_tco2"] > 0.0
