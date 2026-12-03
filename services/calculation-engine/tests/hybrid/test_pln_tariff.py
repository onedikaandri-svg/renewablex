"""Unit dan integration test untuk tarif listrik PLN (Flat vs WBP/LWBP), Rekening Minimum, dan dispatch wbp_peak_shaving."""

import numpy as np
import pytest

from app.hybrid.bess import BESSConfig
from app.hybrid.components import PVWattsConfig
from app.hybrid.dispatch import DispatchConfig
from app.hybrid.finance import (
    FinanceConfig,
    TariffBreakdown,
    compute_pln_tariff_breakdown,
    run_financial_analysis,
)
from app.hybrid.lifetime import LifetimeConfig, run_lifetime_simulation
from app.hybrid.load import LoadProfile
from app.hybrid.simulator import SimulationConfig, run_simulation
from app.hybrid.time_grid import TimeConfig
from app.hybrid.weather import WeatherDataset, WeatherMetadata


def _make_dummy_weather(tc: TimeConfig) -> WeatherDataset:
    n = tc.steps_per_year
    hod = np.floor(tc.hour_of_day()).astype(np.int64)
    # Kurva irradiansi sederhana siang hari 07:00-16:59
    ghi = np.where((hod >= 7) & (hod <= 16), 650.0, 0.0)
    dni = np.where((hod >= 7) & (hod <= 16), 550.0, 0.0)
    dhi = np.where((hod >= 7) & (hod <= 16), 150.0, 0.0)
    temp = np.full(n, 29.0, dtype=np.float64)
    wind = np.full(n, 2.0, dtype=np.float64)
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
        temp_air_c=temp,
        wind_speed_m_s=wind,
    )


def _make_evening_peak_load(tc: TimeConfig, day_kw: float = 100.0, wbp_kw: float = 250.0) -> LoadProfile:
    hod = np.floor(tc.hour_of_day()).astype(np.int64)
    load_kw = np.where((hod >= 18) & (hod < 22), wbp_kw, day_kw).astype(np.float64)
    return LoadProfile(
        time_config=tc,
        load_kw=load_kw,
        source="test_evening_peak",
    )


def test_pln_tou_wbp_vs_lwbp_cost_accuracy_k_1_4_and_1_5() -> None:
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    n = tc.steps_per_year
    hod = np.floor(tc.hour_of_day()).astype(np.int64)
    # Beban konstan 100 kW, impor konstan 50 kW di seluruh jam
    load_kw = np.full(n, 100.0, dtype=np.float64)
    grid_import_kw = np.full(n, 50.0, dtype=np.float64)

    lwbp = 1000.0
    for k in (1.4, 1.5):
        fc = FinanceConfig(
            currency_code="IDR",
            tariff_mode="pln_tou",
            lwbp_tariff_idr_per_kwh=lwbp,
            wbp_multiplier_k=k,
            wbp_start_hour=18,
            wbp_end_hour=22,
            apply_minimum_charge=False,
        )
        tb: TariffBreakdown = compute_pln_tariff_breakdown(
            load_kw=load_kw,
            grid_import_kw=grid_import_kw,
            time_config=tc,
            finance_config=fc,
        )
        # 4 jam WBP per hari * 365 hari = 1460 jam; 20 jam LWBP per hari * 365 hari = 7300 jam
        wbp_hours = int(np.sum((hod >= 18) & (hod < 22)))
        lwbp_hours = n - wbp_hours
        assert wbp_hours == 1460
        assert lwbp_hours == 7300

        expected_base_wbp = 100.0 * wbp_hours * (lwbp * k)
        expected_base_lwbp = 100.0 * lwbp_hours * lwbp
        expected_hyb_wbp = 50.0 * wbp_hours * (lwbp * k)
        expected_hyb_lwbp = 50.0 * lwbp_hours * lwbp

        assert tb.baseline_wbp_cost_idr == pytest.approx(expected_base_wbp, rel=1e-9)
        assert tb.baseline_lwbp_cost_idr == pytest.approx(expected_base_lwbp, rel=1e-9)
        assert tb.baseline_total_cost_idr == pytest.approx(expected_base_wbp + expected_base_lwbp, rel=1e-9)
        assert tb.hybrid_wbp_cost_idr == pytest.approx(expected_hyb_wbp, rel=1e-9)
        assert tb.hybrid_lwbp_cost_idr == pytest.approx(expected_hyb_lwbp, rel=1e-9)
        assert tb.hybrid_rm_penalty_idr == pytest.approx(0.0, abs=1e-9)
        assert tb.hybrid_total_cost_idr == pytest.approx(expected_hyb_wbp + expected_hyb_lwbp, rel=1e-9)
        assert tb.wbp_savings_idr == pytest.approx(expected_base_wbp - expected_hyb_wbp, rel=1e-9)
        assert tb.lwbp_savings_idr == pytest.approx(expected_base_lwbp - expected_hyb_lwbp, rel=1e-9)
        assert tb.wbp_import_reduction_pct == pytest.approx(50.0, rel=1e-9)


def test_pln_rekening_minimum_40_jam_nyala_applied_when_below_floor() -> None:
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    n = tc.steps_per_year
    load_kw = np.full(n, 200.0, dtype=np.float64)
    # Impor sangat kecil (5 kW * 730 jam/bulan ~ 3.650 kWh/bulan), di bawah RM 40 * 500 kVA = 20.000 kWh/bulan
    grid_import_kw = np.full(n, 5.0, dtype=np.float64)

    lwbp = 1035.78
    kva = 500.0
    fc = FinanceConfig(
        currency_code="IDR",
        tariff_mode="pln_tou",
        lwbp_tariff_idr_per_kwh=lwbp,
        wbp_multiplier_k=1.5,
        wbp_start_hour=18,
        wbp_end_hour=22,
        apply_minimum_charge=True,
        contracted_power_kva=kva,
        minimum_charge_hours=40.0,
    )
    tb = compute_pln_tariff_breakdown(
        load_kw=load_kw,
        grid_import_kw=grid_import_kw,
        time_config=tc,
        finance_config=fc,
    )
    rm_monthly = 40.0 * kva * lwbp
    rm_annual = 12.0 * rm_monthly
    assert tb.hybrid_total_cost_idr == pytest.approx(rm_annual, rel=1e-9)
    assert tb.hybrid_rm_penalty_idr == pytest.approx(
        rm_annual - (tb.hybrid_wbp_cost_idr + tb.hybrid_lwbp_cost_idr),
        rel=1e-9,
    )
    assert tb.hybrid_rm_penalty_idr > 0.0


def test_wbp_peak_shaving_reduces_annual_grid_cost_vs_load_following() -> None:
    tc = TimeConfig(step_minutes=60, timezone="Asia/Jakarta")
    weather = _make_dummy_weather(tc)
    load = _make_evening_peak_load(tc, day_kw=80.0, wbp_kw=280.0)

    pv = PVWattsConfig(capacity_kwp=250.0, inverter_ac_kw=220.0, system_loss_fraction=0.14)
    bess = BESSConfig(
        nominal_capacity_kwh=500.0,
        max_charge_kw=200.0,
        max_discharge_kw=200.0,
        soc_min_fraction=0.15,
        soc_max_fraction=0.95,
        initial_soc_fraction=0.50,
    )
    fin_tou = FinanceConfig(
        currency_code="IDR",
        tariff_mode="pln_tou",
        electricity_tariff_per_kwh=1035.78,
        grid_import_tariff_per_kwh=1035.78,
        lwbp_tariff_idr_per_kwh=1035.78,
        wbp_multiplier_k=1.8,
        wbp_start_hour=18,
        wbp_end_hour=22,
        pv_capex_per_kwp=11_500_000.0,
        bess_capex_per_kwh=3_500_000.0,
    )

    sim_lf = SimulationConfig(
        project_name="Test LF",
        time_config=tc,
        pv=pv,
        bess=bess,
        dispatch=DispatchConfig(strategy="load_following", allow_grid_import=True, allow_grid_export=False),
    )
    sim_wbp = SimulationConfig(
        project_name="Test WBP",
        time_config=tc,
        pv=pv,
        bess=bess,
        dispatch=DispatchConfig(
            strategy="wbp_peak_shaving",
            allow_grid_import=True,
            allow_grid_export=False,
            wbp_start_hour=18,
            wbp_end_hour=22,
        ),
    )

    lt_lf = run_lifetime_simulation(
        sim_lf, weather, load, LifetimeConfig(project_lifetime_years=5, multi_year_mode="scaled_year_1")
    )
    lt_wbp = run_lifetime_simulation(
        sim_wbp, weather, load, LifetimeConfig(project_lifetime_years=5, multi_year_mode="scaled_year_1")
    )

    fin_lf = run_financial_analysis(lt_lf, fin_tou)
    fin_wbp = run_financial_analysis(lt_wbp, fin_tou)

    assert fin_lf.tariff_breakdown is not None
    assert fin_wbp.tariff_breakdown is not None
    assert fin_wbp.tariff_breakdown.hybrid_wbp_cost_idr < fin_lf.tariff_breakdown.hybrid_wbp_cost_idr
    assert fin_wbp.tariff_breakdown.hybrid_total_cost_idr < fin_lf.tariff_breakdown.hybrid_total_cost_idr
    assert fin_wbp.tariff_breakdown.wbp_import_reduction_pct > fin_lf.tariff_breakdown.wbp_import_reduction_pct
