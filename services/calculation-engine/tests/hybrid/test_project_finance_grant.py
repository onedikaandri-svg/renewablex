"""Pengujian unit Project Finance untuk instrumen hibah generik, bridge loan, dan paritas Excel v14."""

import pytest

from app.errors import EngineError
from app.hybrid.finance import (
    FinanceConfig,
    resolve_finance_config,
    run_financial_analysis_from_yearly,
)
from app.hybrid.lifetime import YearlyTechnicalResult
from app.hybrid.project_finance import GrantConfig


def _build_v14_sei_mangkei_yearly(years: int = 25) -> tuple[YearlyTechnicalResult, ...]:
    """Membentuk deret hasil teknis tahunan sintetis sesuai Excel v14 (Op Yr 1 90% ramp-up)."""
    rows: list[YearlyTechnicalResult] = []
    fuel_price = 241_857.488044088
    for yr in range(1, years + 1):
        if yr == 1:
            gen_kwh = 76_547_332.8
            fuel_tons = 183_781.982713568
            var_om = 76_547.3328 * 70_000.0
        else:
            gen_kwh = 85_052_592.0
            fuel_tons = 204_202.203015075
            var_om = 85_052.592 * 70_000.0

        rows.append(
            YearlyTechnicalResult(
                year=yr,
                pv_degradation_factor=1.0,
                total_load_kwh=gen_kwh,
                pv_generation_kwh=0.0,
                biomass_generation_kwh=gen_kwh,
                served_load_kwh=gen_kwh,
                unmet_load_kwh=0.0,
                curtailment_kwh=0.0,
                grid_import_kwh=0.0,
                grid_export_kwh=0.0,
                renewable_fraction=1.0,
                max_balance_error_kw=0.0,
                biomass_operating_hours=7875.24 * (0.9 if yr == 1 else 1.0),
                biomass_fuel_tons=fuel_tons,
                biomass_fuel_cost=fuel_tons * fuel_price,
                biomass_logistics_cost=0.0,
                biomass_variable_om_cost=var_om,
                biomass_fixed_om_cost=10.8 * 700_000_000.0,
                biomass_startup_cost=0.0,
                biomass_co2e_kg=0.0,
            )
        )
    return tuple(rows)


def _v14_base_finance_config(grant: GrantConfig | None = None) -> FinanceConfig:
    if grant is None:
        grant = GrantConfig(
            program="jcm",
            target_ratio=0.20,
            eligible_share=1.0,
            max_rate=0.50,
            cap_amount=0.0,
            timing="reimbursement",
            reimbursement_years_after_cod=1,
            advance_fraction=0.0,
            bridge_loan_interest_rate=0.08,
            accounting_mode="reduce_depreciable_base",
        )
    return FinanceConfig(
        currency_code="IDR",
        finance_mode="project_finance",
        tax_model="after_tax",
        revenue_mode="ppa_generation",
        electricity_tariff_per_kwh=1600.0,
        tariff_escalation_rate=0.01,
        om_escalation_rate=0.015,
        fuel_escalation_rate=0.01,
        fuel_escalation_step_years=5,
        biomass_capex=402_500_000_000.0,
        land_and_site_capex=14_000_000_000.0,
        development_and_consultancy_capex=8_750_000_000.0,
        contingency_fraction_of_epc=0.05,
        vat_rate=0.11,
        capex_vat_creditable_fraction=1.0,
        om_vat_creditable_fraction=1.0,
        working_capital_months_of_yr1_opex=1.0,
        construction_years=2,
        operation_years=25,
        year_1_ramp_up_fraction=1.0,
        equity_ratio=0.30,
        debt_interest_rate=0.07,
        loan_tenor_years=12,
        grace_period_years=2,
        cost_of_equity=0.14,
        insurance_fraction_of_capex_incl_idc=0.005,
        main_equipment_capex_share=1.0,
        main_equipment_useful_life_years=20,
        other_assets_useful_life_years=15,
        tax_exempt_years=0,
        reduced_tax_years=10,
        reduced_tax_rate=0.10,
        corporate_tax_rate=0.22,
        general_inflation_rate=0.03,
        grant=grant,
    )


def test_excel_v14_sei_mangkei_parity() -> None:
    yearly = _build_v14_sei_mangkei_yearly(25)
    fc = _v14_base_finance_config()
    res = run_financial_analysis_from_yearly(
        yearly=yearly,
        finance_config=fc,
        biomass_capacity_kw=12_000.0,
    )

    assert res.project_finance is not None
    pf = res.project_finance
    s = pf.summary

    assert s.total_capex_excl_idc == pytest.approx(445_375_000_000.0, rel=1e-6)
    assert s.senior_idc == pytest.approx(23_382_187_500.0, rel=1e-6)
    assert s.bridge_idc == pytest.approx(10_689_000_000.0, rel=1e-6)
    assert s.total_idc == pytest.approx(34_071_187_500.0, rel=1e-6)
    assert s.total_capex_incl_idc == pytest.approx(479_446_187_500.0, rel=1e-6)
    assert s.grant_amount == pytest.approx(89_075_000_000.0, rel=1e-6)
    assert s.jcm_grant_amount == pytest.approx(89_075_000_000.0, rel=1e-6)
    assert s.bridge_loan_facility == pytest.approx(89_075_000_000.0, rel=1e-6)
    assert s.depreciable_base == pytest.approx(390_371_187_500.0, rel=1e-6)
    assert s.working_capital_amount == pytest.approx(4_980_382_743.3638, rel=1e-5)

    assert s.min_dscr == pytest.approx(1.8365902567, rel=1e-5)
    assert s.avg_dscr == pytest.approx(2.9609117853, rel=1e-5)
    assert s.project_irr == pytest.approx(0.1389157404, rel=1e-5)
    assert s.project_npv_at_wacc == pytest.approx(286_751_422_656.775, rel=1e-5)
    assert s.project_payback_years == pytest.approx(8.6525591687, rel=1e-4)
    assert s.project_irr_net_of_grant == pytest.approx(0.1645784428, rel=1e-5)
    assert s.project_npv_at_wacc_net_of_grant == pytest.approx(363_544_916_051.63, rel=1e-5)
    assert s.equity_irr == pytest.approx(0.2152860085, rel=1e-5)
    assert s.equity_npv_at_coe == pytest.approx(114_708_083_566.315, rel=1e-5)
    assert s.equity_payback_years == pytest.approx(6.9517304496, rel=1e-4)
    assert s.average_roe_operation_years == pytest.approx(0.3183370020, rel=1e-5)
    assert s.lcoe_project_finance == pytest.approx(1294.4773359, rel=1e-5)


def test_grant_accounting_modes_deferred_and_receipt() -> None:
    yearly = _build_v14_sei_mangkei_yearly(25)

    # Mode deferred_income: amortisasi grant_amount / main_equipment_useful_life_years di Op Yr 1..20
    fc_def = _v14_base_finance_config(
        grant=GrantConfig(
            program="global_south",
            target_ratio=0.20,
            eligible_share=1.0,
            max_rate=0.50,
            cap_amount=0.0,
            timing="reimbursement",
            reimbursement_years_after_cod=1,
            advance_fraction=0.0,
            bridge_loan_interest_rate=0.08,
            accounting_mode="deferred_income",
        )
    )
    res_def = run_financial_analysis_from_yearly(
        yearly=yearly,
        finance_config=fc_def,
        biomass_capacity_kw=12_000.0,
    )
    pf_def = res_def.project_finance
    assert pf_def is not None
    assert pf_def.summary.depreciable_base == pytest.approx(pf_def.summary.total_capex_incl_idc, rel=1e-9)

    expected_annual_grant_inc = pf_def.summary.grant_amount / 20.0
    op1_inc = pf_def.income_statement_schedule[2]
    op20_inc = pf_def.income_statement_schedule[21]
    op21_inc = pf_def.income_statement_schedule[22]
    assert op1_inc.grant_income_recognized == pytest.approx(expected_annual_grant_inc, rel=1e-9)
    assert op20_inc.grant_income_recognized == pytest.approx(expected_annual_grant_inc, rel=1e-9)
    assert op21_inc.grant_income_recognized == pytest.approx(0.0)
    assert op1_inc.ebt == pytest.approx(
        op1_inc.ebit - op1_inc.interest_expense - op1_inc.bridge_interest_expense + op1_inc.grant_income_recognized,
        rel=1e-9,
    )

    op1_eq = pf_def.equity_cashflow_schedule[2]
    assert op1_eq.grant_income_non_cash_deduction == pytest.approx(expected_annual_grant_inc, rel=1e-9)
    assert op1_eq.grant_tax_outflow == pytest.approx(expected_annual_grant_inc * op1_inc.effective_tax_rate, rel=1e-9)
    assert op1_eq.fcff_net_of_grant == pytest.approx(
        op1_eq.fcff + op1_eq.grant_cash_received - op1_eq.grant_tax_outflow,
        rel=1e-9,
    )

    # Mode income_at_receipt: seluruh grant_amount diakui pada max(receipt_year, construction_years + 1)
    fc_rec = _v14_base_finance_config(
        grant=GrantConfig(
            program="nedo",
            target_ratio=0.20,
            eligible_share=1.0,
            max_rate=0.50,
            cap_amount=0.0,
            timing="reimbursement",
            reimbursement_years_after_cod=1,
            advance_fraction=0.0,
            bridge_loan_interest_rate=0.08,
            accounting_mode="income_at_receipt",
        )
    )
    res_rec = run_financial_analysis_from_yearly(
        yearly=yearly,
        finance_config=fc_rec,
        biomass_capacity_kw=12_000.0,
    )
    pf_rec = res_rec.project_finance
    assert pf_rec is not None
    assert pf_rec.summary.grant_receipt_year == 3
    for row in pf_rec.income_statement_schedule:
        if row.year == 3:
            assert row.grant_income_recognized == pytest.approx(pf_rec.summary.grant_amount, rel=1e-9)
        else:
            assert row.grant_income_recognized == pytest.approx(0.0)


def test_grant_reimbursement_year_zero_and_cap_amount() -> None:
    yearly = _build_v14_sei_mangkei_yearly(10)

    # reimbursement_years_after_cod=0 dengan construction_years=2: cair di tahun 2, bridge lunas akhir tahun 2
    fc_yr0 = _v14_base_finance_config(
        grant=GrantConfig(
            program="jcm",
            target_ratio=0.20,
            eligible_share=1.0,
            max_rate=1.0,
            cap_amount=0.0,
            timing="reimbursement",
            reimbursement_years_after_cod=0,
            advance_fraction=0.0,
            bridge_loan_interest_rate=0.08,
            accounting_mode="none",
        )
    )
    fc_yr0 = FinanceConfig(**{**fc_yr0.__dict__, "operation_years": 10})
    res_yr0 = run_financial_analysis_from_yearly(
        yearly=yearly,
        finance_config=fc_yr0,
        biomass_capacity_kw=12_000.0,
    )
    pf_yr0 = res_yr0.project_finance
    assert pf_yr0 is not None
    assert pf_yr0.summary.grant_receipt_year == 2
    assert pf_yr0.debt_schedule[0].bridge_idc > 0.0
    assert pf_yr0.debt_schedule[1].bridge_idc > 0.0
    assert pf_yr0.debt_schedule[1].bridge_principal_repayment == pytest.approx(
        pf_yr0.summary.bridge_loan_facility,
        rel=1e-9,
    )
    assert pf_yr0.debt_schedule[1].bridge_closing_balance == pytest.approx(0.0)
    assert pf_yr0.income_statement_schedule[2].bridge_interest_expense == pytest.approx(0.0)

    # construction_years=0 dengan reimbursement_years_after_cod=0 -> bridge_loan_facility == 0.0
    fc_c0 = FinanceConfig(
        **{
            **fc_yr0.__dict__,
            "construction_years": 0,
            "grace_period_years": 0,
        }
    )
    res_c0 = run_financial_analysis_from_yearly(
        yearly=yearly,
        finance_config=fc_c0,
        biomass_capacity_kw=12_000.0,
    )
    assert res_c0.project_finance is not None
    assert res_c0.project_finance.summary.bridge_loan_facility == pytest.approx(0.0)

    # advance_fraction=0.25 -> bridge_loan_facility == 0.75 * grant_amount
    fc_adv = FinanceConfig(
        **{
            **fc_yr0.__dict__,
            "grant": GrantConfig(
                program="jcm",
                target_ratio=0.20,
                eligible_share=1.0,
                max_rate=1.0,
                cap_amount=0.0,
                timing="reimbursement",
                reimbursement_years_after_cod=1,
                advance_fraction=0.25,
                bridge_loan_interest_rate=0.08,
                accounting_mode="none",
            ),
        }
    )
    res_adv = run_financial_analysis_from_yearly(
        yearly=yearly,
        finance_config=fc_adv,
        biomass_capacity_kw=12_000.0,
    )
    assert res_adv.project_finance is not None
    s_adv = res_adv.project_finance.summary
    assert s_adv.grant_cash_during_construction == pytest.approx(0.25 * s_adv.grant_amount, rel=1e-9)
    assert s_adv.grant_reimbursement_at_receipt == pytest.approx(0.75 * s_adv.grant_amount, rel=1e-9)
    assert s_adv.bridge_loan_facility == pytest.approx(0.75 * s_adv.grant_amount, rel=1e-9)

    # cap_amount > 0 membatasi nominal hibah dan menyesuaikan debt_ratio residual
    cap_idr = 50_000_000_000.0
    fc_cap = FinanceConfig(
        **{
            **fc_yr0.__dict__,
            "grant": GrantConfig(
                program="custom",
                program_label="Hibah Uji Cap",
                target_ratio=0.30,
                eligible_share=1.0,
                max_rate=1.0,
                cap_amount=cap_idr,
                timing="construction",
                accounting_mode="none",
            ),
        }
    )
    res_cap = run_financial_analysis_from_yearly(
        yearly=yearly,
        finance_config=fc_cap,
        biomass_capacity_kw=12_000.0,
    )
    assert res_cap.project_finance is not None
    s_cap = res_cap.project_finance.summary
    assert s_cap.grant_amount == pytest.approx(cap_idr, rel=1e-9)
    expected_eff_ratio = cap_idr / s_cap.total_capex_excl_idc
    assert s_cap.grant_effective_ratio == pytest.approx(expected_eff_ratio, rel=1e-9)
    assert s_cap.debt_amount == pytest.approx(
        s_cap.total_capex_excl_idc * (1.0 - expected_eff_ratio - 0.30),
        rel=1e-9,
    )


def test_grant_conflict_and_overfunding_validation() -> None:
    yearly = _build_v14_sei_mangkei_yearly(10)

    # Konflik: grant dan jcm_grant_ratio sama-sama dikirim -> grant menang tanpa error
    cfg = resolve_finance_config(
        {
            "finance_mode": "project_finance",
            "construction_years": 2,
            "operation_years": 10,
            "biomass_capex": 402_500_000_000.0,
            "jcm_grant_ratio": 0.15,
            "equity_ratio": 0.30,
            "debt_interest_rate": 0.07,
            "loan_tenor_years": 8,
            "grant": {
                "program": "nedo",
                "target_ratio": 0.25,
                "eligible_share": 1.0,
                "max_rate": 1.0,
                "cap_amount": 0.0,
                "timing": "construction",
                "accounting_mode": "none",
            },
        }
    )
    res = run_financial_analysis_from_yearly(
        yearly=yearly,
        finance_config=cfg,
        biomass_capacity_kw=12_000.0,
    )
    assert res.project_finance is not None
    assert res.project_finance.summary.grant_program == "nedo"
    assert res.project_finance.summary.grant_effective_ratio == pytest.approx(0.25, rel=1e-9)

    # Overfunding: effective_grant_ratio + equity_ratio > 1.0 -> EngineError("invalid_finance_config", ...)
    fc_over = FinanceConfig(
        finance_mode="project_finance",
        construction_years=1,
        operation_years=10,
        biomass_capex=100_000_000_000.0,
        equity_ratio=0.70,
        loan_tenor_years=5,
        grant=GrantConfig(
            program="jcm",
            target_ratio=0.40,
            eligible_share=1.0,
            max_rate=1.0,
            cap_amount=0.0,
        ),
    )
    with pytest.raises(EngineError) as exc_info:
        run_financial_analysis_from_yearly(
            yearly=yearly,
            finance_config=fc_over,
            biomass_capacity_kw=12_000.0,
        )
    assert exc_info.value.code == "invalid_finance_config"
