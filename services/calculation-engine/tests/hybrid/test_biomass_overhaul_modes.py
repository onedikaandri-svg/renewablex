"""Tes 2 mode overhaul Biomass (operating_hours vs fixed_years), pelacakan audit operasi, dan uji lintas skala."""

import numpy as np
import pytest

from app.errors import EngineError
from app.hybrid.biomass import (
    BiomassComponent,
    BiomassConfig,
    ScheduledOutageWindow,
    build_sample_biomass_config,
    wrap_day_window,
)
from app.hybrid.components import PVWattsConfig
from app.hybrid.dispatch import DispatchConfig
from app.hybrid.finance import FinanceConfig, GrantConfig, run_financial_analysis
from app.hybrid.lifetime import (
    LifetimeConfig,
    run_degraded_lifetime_from_year_1,
    run_lifetime_simulation,
    run_scaled_lifetime_from_year_1,
)
from app.hybrid.load import LoadProfile
from app.hybrid.simulator import SimulationConfig, run_simulation
from app.hybrid.time_grid import TimeConfig
from app.hybrid.weather import WeatherDataset, WeatherMetadata


def _make_weather(tc: TimeConfig) -> WeatherDataset:
    n = tc.steps_per_year
    meta = WeatherMetadata("test", "clear", "1.0", "test", -6.2, 106.8, 16.0, tc.timezone, tc.utc_offset_hours, "now")
    return WeatherDataset(
        ghi_w_m2=np.zeros(n, dtype=np.float64),
        dni_w_m2=np.zeros(n, dtype=np.float64),
        dhi_w_m2=np.zeros(n, dtype=np.float64),
        temp_air_c=np.full(n, 28.0, dtype=np.float64),
        wind_speed_m_s=np.full(n, 2.0, dtype=np.float64),
        time_config=tc,
        metadata=meta,
    )


def _make_baseload_sim_config(
    rated_capacity_kw: float,
    auxiliary_consumption_fraction: float = 0.0,
    plant_heat_rate_kj_per_kwh: float | None = 17991.2,
    lhv_mj_per_kg: float = 1791.0 * 4.184 / 1000.0,
    **biomass_overrides,
) -> tuple[SimulationConfig, WeatherDataset, LoadProfile]:
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    weather = _make_weather(tc)
    net_kw = rated_capacity_kw * (1.0 - auxiliary_consumption_fraction)
    load_profile = LoadProfile(
        load_kw=np.full(tc.steps_per_year, net_kw, dtype=np.float64),
        time_config=tc,
        source="synthetic_baseload",
    )
    bio_cfg = BiomassConfig(
        rated_capacity_kw=rated_capacity_kw,
        min_load_fraction=0.40,
        ramp_up_kw_per_hour=rated_capacity_kw,
        ramp_down_kw_per_hour=rated_capacity_kw,
        startup_time_hours=0.0,
        shutdown_time_hours=0.0,
        min_up_time_hours=0.0,
        min_down_time_hours=0.0,
        fuel_curve_model="piecewise_heat_rate",
        plant_heat_rate_kj_per_kwh=plant_heat_rate_kj_per_kwh,
        fuel_preset="custom",
        fuel_name="EFB Test",
        moisture_fraction=0.0,
        lhv_mj_per_kg=lhv_mj_per_kg,
        lhv_basis="as_received",
        fuel_price_per_ton=350_000.0,
        logistics_cost_per_ton=150_000.0,
        auxiliary_consumption_fraction=auxiliary_consumption_fraction,
        **biomass_overrides,
    )
    sim_cfg = SimulationConfig(
        project_name=f"Biomass Test {rated_capacity_kw} kW",
        time_config=tc,
        pv=PVWattsConfig(capacity_kwp=0.0, inverter_ac_kw=0.0),
        biomass=bio_cfg,
        dispatch=DispatchConfig(
            strategy="self_consumption",
            allow_grid_import=True,
            allow_grid_export=False,
        ),
    )
    return sim_cfg, weather, load_profile


class TestBiomassOverhaulModes:
    def test_wrap_day_window_and_validation(self):
        single = wrap_day_window(10, 5.0)
        assert single == (ScheduledOutageWindow(start_day=10, end_day=14),)

        wrapped = wrap_day_window(355, 20.0)
        assert wrapped == (
            ScheduledOutageWindow(start_day=355, end_day=365),
            ScheduledOutageWindow(start_day=1, end_day=9),
        )

        bad_cfg = build_sample_biomass_config(
            "sample_gasifier_250kw",
            fuel_preset="efb",
            overhaul_schedule_mode="fixed_years",
            overhaul_interval_years=None,
        )
        with pytest.raises(EngineError) as exc_info:
            BiomassComponent(bad_cfg).validate()
        assert exc_info.value.code == "invalid_biomass_config"

    def test_operating_hours_default_backward_compatible(self):
        sim_cfg, weather, load_profile = _make_baseload_sim_config(
            rated_capacity_kw=1000.0,
            overhaul_interval_operating_hours=4000.0,
            overhaul_cost=100_000_000.0,
        )
        res = run_simulation(sim_cfg, weather, load_profile)
        assert res.biomass_summary is not None
        assert res.biomass_summary.total_generation_kwh == pytest.approx(1000.0 * 8760.0)
        assert res.biomass_summary.total_operating_hours == pytest.approx(8760.0)
        assert res.biomass_summary.overhaul_count == 2
        assert res.biomass_summary.overhaul_downtime_hours == pytest.approx(0.0)
        expected_tons = (1000.0 * 8760.0 * 17991.2) / ((1791.0 * 4.184 / 1000.0) * 1_000_000.0)
        assert res.biomass_summary.total_fuel_tons == pytest.approx(expected_tons, rel=1e-9)

    def test_fixed_years_overhaul_downtime_and_cross_year_wrap(self):
        sim_cfg, weather, load_profile = _make_baseload_sim_config(
            rated_capacity_kw=1000.0,
            overhaul_schedule_mode="fixed_years",
            overhaul_interval_years=5,
            overhaul_first_year=5,
            overhaul_start_day=355,
            overhaul_downtime_days=20.0,
            overhaul_cost=500_000_000.0,
        )
        lt = run_lifetime_simulation(
            sim_cfg,
            weather,
            load_profile,
            LifetimeConfig(project_lifetime_years=6, multi_year_mode="full_hourly"),
        )
        y1, y5, y6 = lt.yearly[0], lt.yearly[4], lt.yearly[5]
        assert y1.overhaul_downtime_hours == pytest.approx(0.0)
        assert y1.biomass_generation_kwh == pytest.approx(1000.0 * 8760.0)

        # Tahun 5: hari 355..365 = 11 hari = 264 jam henti.
        assert y5.overhaul_downtime_hours == pytest.approx(264.0)
        assert y5.biomass_operating_hours == pytest.approx(8760.0 - 264.0)
        assert y5.biomass_generation_kwh == pytest.approx(1000.0 * (8760.0 - 264.0))
        y5_oh_events = [ev for ev in y5.lifecycle_events if ev.event_type == "biomass_overhaul"]
        assert len(y5_oh_events) == 1
        assert y5_oh_events[0].year == 5
        assert y5_oh_events[0].cost_amount == pytest.approx(500_000_000.0)

        # Tahun 6: sisa carryover hari 1..9 = 9 hari = 216 jam henti, tanpa event overhaul baru.
        assert y6.overhaul_downtime_hours == pytest.approx(216.0)
        assert y6.biomass_operating_hours == pytest.approx(8760.0 - 216.0)
        assert y6.biomass_generation_kwh == pytest.approx(1000.0 * (8760.0 - 216.0))
        y6_oh_events = [ev for ev in y6.lifecycle_events if ev.event_type == "biomass_overhaul"]
        assert len(y6_oh_events) == 0

    def test_operating_hours_overhaul_downtime_carryover(self):
        # Interval 8700 jam, downtime 10 hari (240 jam): terpicu di jam ke-8700 Tahun 1 -> 60 jam henti di Thn 1, 180 jam carryover di awal Thn 2.
        sim_cfg, weather, load_profile = _make_baseload_sim_config(
            rated_capacity_kw=1000.0,
            overhaul_schedule_mode="operating_hours",
            overhaul_interval_operating_hours=8700.0,
            overhaul_downtime_days=10.0,
            overhaul_cost=250_000_000.0,
        )
        lt = run_lifetime_simulation(
            sim_cfg,
            weather,
            load_profile,
            LifetimeConfig(project_lifetime_years=2, multi_year_mode="full_hourly"),
        )
        y1, y2 = lt.yearly[0], lt.yearly[1]
        assert y1.overhaul_downtime_hours == pytest.approx(60.0)
        assert y1.biomass_operating_hours == pytest.approx(8700.0)
        assert y2.overhaul_downtime_hours == pytest.approx(180.0)
        assert y2.biomass_operating_hours == pytest.approx(8760.0 - 180.0)
        assert len([ev for ev in y1.lifecycle_events if ev.event_type == "biomass_overhaul"]) == 1
        assert len([ev for ev in y2.lifecycle_events if ev.event_type == "biomass_overhaul"]) == 0

    def test_scaled_and_degraded_proportional_overhaul_scaling(self):
        sim_cfg, weather, load_profile = _make_baseload_sim_config(
            rated_capacity_kw=1000.0,
            auxiliary_consumption_fraction=0.10,
            overhaul_schedule_mode="fixed_years",
            overhaul_interval_years=5,
            overhaul_first_year=5,
            overhaul_start_day=180,
            overhaul_downtime_days=20.0,
            overhaul_cost=400_000_000.0,
            variable_om_per_kwh=50.0,
            supply_chain_emission_kg_co2e_per_ton=35.0,
        )
        res1 = run_simulation(sim_cfg, weather, load_profile)
        lc = LifetimeConfig(project_lifetime_years=5, multi_year_mode="scaled_year_1")
        expected_factor = (8760.0 - 480.0) / 8760.0

        for lt in (
            run_scaled_lifetime_from_year_1(sim_cfg, res1, lc),
            run_degraded_lifetime_from_year_1(sim_cfg, res1, lc),
        ):
            y1 = lt.yearly[0]
            y5 = lt.yearly[4]
            assert y5.overhaul_downtime_hours == pytest.approx(480.0)
            assert y5.biomass_generation_kwh == pytest.approx(y1.biomass_generation_kwh * expected_factor)
            assert y5.biomass_fuel_tons == pytest.approx(y1.biomass_fuel_tons * expected_factor)
            assert y5.biomass_fuel_cost == pytest.approx(y1.biomass_fuel_cost * expected_factor)
            assert y5.biomass_logistics_cost == pytest.approx(y1.biomass_logistics_cost * expected_factor)
            assert y5.biomass_variable_om_cost == pytest.approx(y1.biomass_variable_om_cost * expected_factor)
            assert y5.biomass_co2e_kg == pytest.approx(y1.biomass_co2e_kg * expected_factor)
            assert y5.biomass_operating_hours == pytest.approx(y1.biomass_operating_hours * expected_factor)
            assert y5.biomass_gross_generation_kwh == pytest.approx(y1.biomass_gross_generation_kwh * expected_factor)
            oh_events = [ev for ev in y5.lifecycle_events if ev.event_type == "biomass_overhaul"]
            assert len(oh_events) == 1
            assert oh_events[0].cost_amount == pytest.approx(400_000_000.0)

    def test_biomass_energy_bridge_and_cross_scale_300kw_15mw(self):
        lhv = 1791.0 * 4.184 / 1000.0
        sim_cfg, weather, load_profile = _make_baseload_sim_config(
            rated_capacity_kw=12_000.0,
            auxiliary_consumption_fraction=0.10,
            plant_heat_rate_kj_per_kwh=17991.2,
            lhv_mj_per_kg=lhv,
            scheduled_outage_windows=(ScheduledOutageWindow(start_day=10, end_day=19),),
        )
        lt = run_lifetime_simulation(
            sim_cfg,
            weather,
            load_profile,
            LifetimeConfig(project_lifetime_years=2, multi_year_mode="scaled_year_1"),
        )
        y1 = lt.yearly[0]
        assert y1.scheduled_outage_hours == pytest.approx(240.0)
        assert y1.biomass_operating_hours == pytest.approx(8760.0 - 240.0)
        assert y1.biomass_generation_kwh == pytest.approx(12_000.0 * 0.90 * y1.biomass_operating_hours)
        assert y1.biomass_gross_generation_kwh == pytest.approx(y1.biomass_generation_kwh / 0.90)
        assert y1.effective_heat_rate_kj_per_kwh == pytest.approx(17991.2, rel=1e-6)
        assert y1.effective_lhv_mj_per_kg == pytest.approx(lhv, rel=1e-9)
        expected_tons = (y1.biomass_generation_kwh * y1.effective_heat_rate_kj_per_kwh) / (
            y1.effective_lhv_mj_per_kg * 1_000_000.0
        )
        assert y1.biomass_fuel_tons == pytest.approx(expected_tons, rel=1e-6)
        summary_dict = lt.to_summary_dict()
        assert summary_dict["yearly"][0]["scheduled_outage_hours"] == pytest.approx(240.0)
        assert summary_dict["yearly"][0]["biomass_gross_generation_kwh"] == pytest.approx(y1.biomass_gross_generation_kwh)

        # Uji lintas skala: 300 kW dan 15_000 kW (15 MW) + Project Finance
        for cap_kw in (300.0, 15_000.0):
            cfg_s, w_s, lp_s = _make_baseload_sim_config(
                rated_capacity_kw=cap_kw,
                auxiliary_consumption_fraction=0.10,
                overhaul_schedule_mode="fixed_years",
                overhaul_interval_years=5,
                overhaul_first_year=5,
                overhaul_start_day=100,
                overhaul_downtime_days=15.0,
                overhaul_cost=cap_kw * 40_000.0,
                variable_om_per_kwh=60.0,
                fixed_om_per_kw_year=350_000.0,
            )
            lt_s = run_lifetime_simulation(
                cfg_s,
                w_s,
                lp_s,
                LifetimeConfig(project_lifetime_years=10, multi_year_mode="scaled_year_1"),
            )
            fin_cfg = FinanceConfig(
                finance_mode="project_finance",
                currency_code="IDR",
                construction_years=1,
                electricity_tariff_per_kwh=1450.0,
                biomass_capex_per_kw=35_000_000.0,
                equity_ratio=0.30,
                debt_ratio=None,
                debt_interest_rate=0.09,
                loan_tenor_years=8,
                grant=GrantConfig(program="jcm", target_ratio=0.20),
            )
            fin_res = run_financial_analysis(lt_s, fin_cfg)
            assert fin_res.project_finance is not None
            assert fin_res.project_finance.summary.total_capex_excl_idc > 0.0
            assert fin_res.project_finance.summary.lcoe_project_finance > 0.0
            assert lt_s.yearly[4].overhaul_downtime_hours == pytest.approx(15.0 * 24.0)
