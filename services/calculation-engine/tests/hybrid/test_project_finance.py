"""Pengujian unit modul Project Finance termasuk benchmark Sei Mangkei dan CAPEX terpisah."""

import pytest

from app.errors import EngineError
from app.hybrid.finance import (
    FinanceConfig,
    run_financial_analysis_from_yearly,
)
from app.hybrid.lifetime import YearlyTechnicalResult


def _build_sei_mangkei_yearly(years: int = 25) -> tuple[YearlyTechnicalResult, ...]:
    """Membentuk deret hasil teknis tahunan acuan Sei Mangkei (10,8 MW net, 85.052,592 MWh/thn)."""
    rows: list[YearlyTechnicalResult] = []
    for yr in range(1, years + 1):
        rows.append(
            YearlyTechnicalResult(
                year=yr,
                pv_degradation_factor=1.0,
                total_load_kwh=85_052_592.0,
                pv_generation_kwh=0.0,
                biomass_generation_kwh=85_052_592.0,
                served_load_kwh=85_052_592.0,
                unmet_load_kwh=0.0,
                curtailment_kwh=0.0,
                grid_import_kwh=0.0,
                grid_export_kwh=0.0,
                renewable_fraction=1.0,
                max_balance_error_kw=0.0,
                biomass_operating_hours=7875.24,
                biomass_fuel_tons=204_202.20301507539,
                biomass_fuel_cost=89_338_463_819.09547,
                biomass_logistics_cost=0.0,
                biomass_variable_om_cost=5_953_681_440.0,
                biomass_fixed_om_cost=7_560_000_000.0,
                biomass_startup_cost=0.0,
                biomass_co2e_kg=0.0,
            )
        )
    return tuple(rows)


def _sei_mangkei_finance_config() -> FinanceConfig:
    return FinanceConfig(
        currency_code="IDR",
        finance_mode="project_finance",
        tax_model="after_tax",
        revenue_mode="ppa_generation",
        discount_rate=0.077,
        general_inflation_rate=0.03,
        tariff_escalation_rate=0.01,
        om_escalation_rate=0.015,
        fuel_escalation_rate=0.01,
        fuel_escalation_step_years=5,
        electricity_tariff_per_kwh=2050.7822344714423,
        biomass_capex=402_500_000_000.0,
        land_and_site_capex=14_000_000_000.0,
        development_and_consultancy_capex=8_750_000_000.0,
        contingency_fraction_of_epc=0.05,
        vat_rate=0.11,
        capex_vat_creditable_fraction=1.0,
        working_capital_months_of_yr1_opex=1.0,
        construction_years=2,
        operation_years=25,
        year_1_ramp_up_fraction=0.90,
        jcm_grant_ratio=0.20,
        equity_ratio=0.30,
        debt_ratio=None,
        debt_interest_rate=0.07,
        loan_tenor_years=12,
        grace_period_years=None,
        cost_of_equity=0.14,
        wacc_override=None,
        insurance_fraction_of_capex_incl_idc=0.005,
        om_vat_creditable_fraction=1.0,
        main_equipment_capex_share=1.0,
        main_equipment_useful_life_years=20,
        other_assets_useful_life_years=15,
        tax_exempt_years=0,
        reduced_tax_years=10,
        reduced_tax_rate=0.10,
        corporate_tax_rate=0.22,
    )


def test_sei_mangkei_project_finance_benchmark() -> None:
    yearly = _build_sei_mangkei_yearly(25)
    fc = _sei_mangkei_finance_config()
    res = run_financial_analysis_from_yearly(
        yearly=yearly,
        finance_config=fc,
        biomass_capacity_kw=12_000.0,
    )

    assert res.project_finance is not None
    pf = res.project_finance
    s = pf.summary

    assert s.total_project_years == 27
    assert s.total_capex_excl_idc == pytest.approx(445_375_000_000.0, rel=1e-9)
    assert s.total_idc == pytest.approx(23_382_187_500.0, rel=1e-9)
    assert s.total_capex_incl_idc == pytest.approx(468_757_187_500.0, rel=1e-9)
    assert s.jcm_grant_amount == pytest.approx(89_075_000_000.0, rel=1e-9)
    assert s.debt_amount == pytest.approx(222_687_500_000.0, rel=1e-9)
    assert s.equity_capex_amount == pytest.approx(133_612_500_000.0, rel=1e-9)
    assert s.total_equity_commitment == pytest.approx(156_994_687_500.0, rel=1e-9)
    assert s.working_capital_amount == pytest.approx(7_972_226_389.22, rel=1e-5)

    assert s.wacc_nominal == pytest.approx(0.077, rel=1e-9)
    assert s.wacc_real == pytest.approx(0.045631068, rel=1e-5)
    assert s.cost_of_equity_real == pytest.approx(0.106796117, rel=1e-5)

    assert s.project_irr == pytest.approx(0.1399981, rel=1e-4)
    assert s.project_npv_at_wacc == pytest.approx(299_795_120_692.25, rel=1e-5)
    assert s.project_payback_years == pytest.approx(8.700938, rel=1e-4)

    assert s.equity_irr == pytest.approx(0.2298715, rel=1e-4)
    assert s.equity_npv_at_coe == pytest.approx(132_658_686_698.20, rel=1e-5)
    assert s.equity_payback_years == pytest.approx(6.654861, rel=1e-4)

    assert s.average_roe_operation_years == pytest.approx(0.3378767, rel=1e-4)
    assert s.min_dscr == pytest.approx(1.795708, rel=1e-4)
    assert s.avg_dscr == pytest.approx(2.980884, rel=1e-4)
    assert s.lcoe_project_finance == pytest.approx(1772.77109, rel=1e-5)

    # Jadwal tahunan lengkap 27 tahun
    assert len(pf.income_statement_schedule) == 27
    assert len(pf.debt_schedule) == 27
    assert len(pf.equity_cashflow_schedule) == 27

    # Tahun 1 operasi (index 2) memiliki ramp-up 90%
    op1 = pf.income_statement_schedule[2]
    assert op1.period_type == "operation"
    assert op1.operation_year == 1
    assert op1.net_generation_kwh == pytest.approx(76_547_332.8, rel=1e-6)
    assert op1.revenue == pytest.approx(156_981_910_202.41, rel=1e-5)
    assert op1.ebitda == pytest.approx(61_315_193_531.73, rel=1e-5)

    # Skenario sensitivitas subsidi (5 skenario standar)
    assert len(pf.subsidy_sensitivity) == 5
    no_sub = pf.subsidy_sensitivity[0]
    high_sub = pf.subsidy_sensitivity[4]
    assert no_sub.subsidy_ratio == pytest.approx(0.0)
    assert no_sub.debt_ratio == pytest.approx(0.70)
    assert no_sub.equity_irr == pytest.approx(0.181308, rel=1e-4)
    assert no_sub.min_dscr == pytest.approx(1.282648, rel=1e-4)
    assert high_sub.subsidy_ratio == pytest.approx(0.40)
    assert high_sub.debt_ratio == pytest.approx(0.30)
    assert high_sub.equity_irr == pytest.approx(0.289137, rel=1e-4)
    assert high_sub.min_dscr == pytest.approx(2.992846, rel=1e-4)


def test_capex_remains_separate_per_active_component() -> None:
    yearly = _build_sei_mangkei_yearly(10)
    fc = FinanceConfig(
        currency_code="IDR",
        finance_mode="project_finance",
        tax_model="pre_tax",
        revenue_mode="avoided_cost",
        discount_rate=0.10,
        electricity_tariff_per_kwh=1445.0,
        pv_capex_per_kwp=10_000_000.0,
        bess_capex_per_kwh=3_000_000.0,
        biomass_capex_per_kw=15_000_000.0,
        diesel_capex_per_kw=4_000_000.0,
        land_and_site_capex=500_000_000.0,
        development_and_consultancy_capex=250_000_000.0,
        bos_and_other_capex=150_000_000.0,
        contingency_fraction_of_epc=0.05,
        construction_years=1,
        operation_years=10,
        jcm_grant_ratio=0.0,
        equity_ratio=0.40,
        debt_interest_rate=0.08,
        loan_tenor_years=8,
        cost_of_equity=0.12,
    )
    res = run_financial_analysis_from_yearly(
        yearly=yearly,
        finance_config=fc,
        pv_capacity_kwp=500.0,
        bess_capacity_kwh=400.0,
        biomass_capacity_kw=250.0,
        diesel_capacity_kw=100.0,
    )
    assert res.project_finance is not None
    bd = res.project_finance.summary.capex_breakdown
    assert bd.pv == pytest.approx(5_000_000_000.0)
    assert bd.bess == pytest.approx(1_200_000_000.0)
    assert bd.biomass == pytest.approx(3_750_000_000.0)
    assert bd.diesel == pytest.approx(400_000_000.0)
    epc_sum = bd.pv + bd.bess + bd.biomass + bd.diesel
    assert epc_sum == pytest.approx(10_350_000_000.0)
    assert bd.contingency == pytest.approx(epc_sum * 0.05)


def test_project_finance_validation_and_simple_backward_compat() -> None:
    yearly = _build_sei_mangkei_yearly(5)

    # Mode simple harus menjaga project_finance = None
    simple_res = run_financial_analysis_from_yearly(
        yearly=yearly,
        finance_config=FinanceConfig(
            currency_code="IDR",
            electricity_tariff_per_kwh=1445.0,
            pv_capex_per_kwp=11_500_000.0,
        ),
        pv_capacity_kwp=500.0,
    )
    assert simple_res.project_finance is None

    # JCM + Equity > 100% ditolak
    with pytest.raises(EngineError, match="100%"):
        run_financial_analysis_from_yearly(
            yearly=yearly,
            finance_config=FinanceConfig(
                finance_mode="project_finance",
                jcm_grant_ratio=0.6,
                equity_ratio=0.5,
                loan_tenor_years=5,
            ),
            pv_capacity_kwp=500.0,
        )

    # Debt > 0 tanpa tenor pinjaman di mode project_finance ditolak
    with pytest.raises(EngineError, match="loan_tenor_years"):
        run_financial_analysis_from_yearly(
            yearly=yearly,
            finance_config=FinanceConfig(
                finance_mode="project_finance",
                jcm_grant_ratio=0.0,
                equity_ratio=0.3,
                loan_tenor_years=0,
            ),
            pv_capacity_kwp=500.0,
        )
