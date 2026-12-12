"""Mesin analisis Project Finance lengkap (konstruksi, IDC, Debt Schedule, DSCR, Income Statement, dan Equity IRR)."""

from dataclasses import dataclass, replace
import math
from typing import Any, Literal

from app.errors import EngineError
from app.hybrid.lifetime import YearlyTechnicalResult

PeriodType = Literal["construction", "operation"]
IRRStatus = Literal["ok", "no_sign_change", "ambiguous", "not_found"]
PaybackStatus = Literal["recovered", "not_recovered"]
GrantProgram = Literal["jcm", "global_south", "nedo", "custom"]
GrantTiming = Literal["construction", "reimbursement"]
GrantAccountingMode = Literal[
    "none",
    "reduce_depreciable_base",
    "deferred_income",
    "income_at_receipt",
]
CapexSensitivityMode = Literal["scale_with_capex", "hold_financing_constant"]


@dataclass(frozen=True)
class GrantConfig:
    """Konfigurasi instrumen hibah generik (JCM, Global South, NEDO, atau custom)."""

    program: GrantProgram = "jcm"
    program_label: str | None = None
    target_ratio: float = 0.0
    eligible_share: float = 1.0
    max_rate: float = 1.0
    cap_amount: float = 0.0
    timing: GrantTiming = "construction"
    reimbursement_years_after_cod: int = 1
    advance_fraction: float = 0.0
    bridge_loan_interest_rate: float = 0.0
    accounting_mode: GrantAccountingMode = "none"


def compute_grant_amount(
    total_capex_excl_idc: float,
    grant_cfg: GrantConfig,
) -> tuple[float, float]:
    """Menghitung nominal hibah efektif dan rasio efektifnya terhadap CAPEX pre-IDC."""
    if total_capex_excl_idc <= 0.0:
        return 0.0, 0.0
    candidates = [
        total_capex_excl_idc * float(grant_cfg.target_ratio),
        total_capex_excl_idc * float(grant_cfg.eligible_share) * float(grant_cfg.max_rate),
    ]
    if float(grant_cfg.cap_amount) > 0.0:
        candidates.append(float(grant_cfg.cap_amount))
    grant_amount = max(min(candidates), 0.0)
    effective_ratio = grant_amount / total_capex_excl_idc
    return grant_amount, effective_ratio


def _compute_npv_t0(discount_rate: float, flows: list[float]) -> float:
    return float(sum(cf / ((1.0 + discount_rate) ** t) for t, cf in enumerate(flows)))


def _sign_changes(flows: list[float]) -> int:
    signs = [cf > 0.0 for cf in flows if abs(cf) > 1e-12]
    return sum(1 for a, b in zip(signs, signs[1:]) if a != b)


def _compute_irr(flows: list[float]) -> tuple[float | None, IRRStatus]:
    if not flows or any(not math.isfinite(cf) for cf in flows):
        return None, "not_found"
    changes = _sign_changes(flows)
    if changes == 0:
        return None, "no_sign_change"
    if changes > 1:
        return None, "ambiguous"

    lo, hi = -0.99, 100.0
    f_lo = _compute_npv_t0(lo, flows)
    f_hi = _compute_npv_t0(hi, flows)
    if f_lo * f_hi > 0.0:
        return None, "not_found"

    for _ in range(300):
        mid = 0.5 * (lo + hi)
        f_mid = _compute_npv_t0(mid, flows)
        if f_lo * f_mid <= 0.0:
            hi = mid
        else:
            lo = mid
            f_lo = f_mid
        if hi - lo < 1e-13:
            break
    return 0.5 * (lo + hi), "ok"


def _compute_payback_from_start(flows: list[float]) -> tuple[float | None, PaybackStatus]:
    """Menghitung payback period (tahun dari awal proyek) dari vektor arus kas Tahun 1..N."""
    if not flows:
        return None, "not_recovered"
    cum = 0.0
    for idx, cf in enumerate(flows):
        prev_cum = cum
        cum += float(cf)
        if idx == 0 and cum >= 0.0:
            return 0.0, "recovered"
        if prev_cum < 0.0 and cum >= 0.0 and cf > 0.0:
            return float(idx) + (-prev_cum / float(cf)), "recovered"
    return None, "not_recovered"


@dataclass(frozen=True)
class ProjectFinanceCapexBreakdown:
    """Rincian CAPEX terpisah per komponen aktif beserta pos pendukung proyek."""

    pv: float
    bess: float
    biomass: float
    diesel: float
    land_and_site: float
    development_and_consultancy: float
    bos_and_other: float
    contingency: float
    non_recoverable_vat: float
    idc: float
    electrical: float = 0.0


@dataclass(frozen=True)
class ProjectFinanceSummary:
    """Ringkasan metrik Project Finance dan return ekuitas."""

    finance_mode: str
    currency_code: str
    construction_years: int
    operation_years: int
    total_project_years: int
    total_capex_excl_idc: float
    total_idc: float
    total_capex_incl_idc: float
    working_capital_amount: float
    jcm_grant_amount: float
    debt_amount: float
    equity_capex_amount: float
    total_equity_commitment: float
    wacc_nominal: float
    wacc_real: float
    cost_of_equity_nominal: float
    cost_of_equity_real: float
    project_irr: float | None
    project_irr_status: IRRStatus
    project_npv_at_wacc: float
    project_payback_years: float | None
    equity_irr: float | None
    equity_irr_status: IRRStatus
    equity_npv_at_coe: float
    equity_payback_years: float | None
    average_roe_operation_years: float
    min_dscr: float | None
    avg_dscr: float | None
    lcoe_project_finance: float
    capex_breakdown: ProjectFinanceCapexBreakdown
    grant_program: str = "jcm"
    grant_program_label: str | None = None
    grant_effective_ratio: float = 0.0
    grant_amount: float = 0.0
    grant_cash_during_construction: float = 0.0
    grant_reimbursement_at_receipt: float = 0.0
    grant_receipt_year: int | None = None
    bridge_loan_facility: float = 0.0
    senior_idc: float = 0.0
    bridge_idc: float = 0.0
    depreciable_base: float = 0.0
    project_irr_net_of_grant: float | None = None
    project_irr_net_of_grant_status: IRRStatus = "no_sign_change"
    project_npv_at_wacc_net_of_grant: float = 0.0
    project_payback_years_net_of_grant: float | None = None
    project_irr_uplift_from_grant: float | None = None


@dataclass(frozen=True)
class IncomeStatementRow:
    """Satu baris laporan laba rugi tahunan (Income Statement)."""

    year: int
    period_type: PeriodType
    operation_year: int | None
    net_generation_kwh: float
    revenue: float
    fuel_expense: float
    fixed_om_expense: float
    variable_om_expense: float
    insurance_expense: float
    non_recoverable_om_vat: float
    total_opex: float
    ebitda: float
    depreciation_main: float
    depreciation_other: float
    total_depreciation: float
    ebit: float
    interest_expense: float
    ebt: float
    effective_tax_rate: float
    income_tax: float
    net_income_eat: float
    roe: float
    bridge_interest_expense: float = 0.0
    grant_income_recognized: float = 0.0


@dataclass(frozen=True)
class DebtScheduleRow:
    """Satu baris jadwal penarikan, bunga, angsuran pokok utang, dan DSCR."""

    year: int
    period_type: PeriodType
    operation_year: int | None
    drawdown: float
    opening_balance: float
    idc: float
    interest_expense: float
    principal_repayment: float
    closing_balance: float
    debt_service: float
    dscr: float | None
    bridge_drawdown: float = 0.0
    bridge_opening_balance: float = 0.0
    bridge_idc: float = 0.0
    bridge_interest_expense: float = 0.0
    bridge_principal_repayment: float = 0.0
    bridge_closing_balance: float = 0.0


@dataclass(frozen=True)
class EquityCashFlowRow:
    """Satu baris arus kas proyek unlevered (FCFF) dan ekuitas levered (FCFE)."""

    year: int
    period_type: PeriodType
    operation_year: int | None
    capex_excl_idc_outflow: float
    nopat: float
    depreciation_addback: float
    working_capital_outflow: float
    fcff: float
    cumulative_fcff: float
    equity_capex_and_idc: float
    net_income_eat: float
    principal_repayment: float
    fcfe: float
    cumulative_fcfe: float
    grant_cash_received: float = 0.0
    grant_tax_outflow: float = 0.0
    fcff_net_of_grant: float = 0.0
    cumulative_fcff_net_of_grant: float = 0.0
    bridge_principal_repayment: float = 0.0
    grant_income_non_cash_deduction: float = 0.0


@dataclass(frozen=True)
class SubsidySensitivityScenario:
    """Satu skenario uji sensitivitas struktur subsidi (JCM) dengan rasio ekuitas tetap."""

    label: str
    subsidy_ratio: float
    debt_ratio: float
    equity_ratio: float
    project_irr: float | None
    project_npv_at_wacc: float
    equity_irr: float | None
    equity_npv_at_coe: float
    min_dscr: float | None
    avg_dscr: float | None
    equity_payback_years: float | None
    project_irr_net_of_grant: float | None = None
    project_npv_at_wacc_net_of_grant: float = 0.0


@dataclass(frozen=True)
class DriverSensitivityPoint:
    """Satu titik hasil analisis sensitivitas driver Project Finance (Tarif, Bahan Bakar, CAPEX)."""

    variable: str
    shift: float
    input_value: float
    project_irr: float | None
    project_npv_at_wacc: float
    project_irr_net_of_grant: float | None
    project_npv_at_wacc_net_of_grant: float
    equity_irr: float | None
    equity_npv_at_coe: float
    min_dscr: float | None
    avg_dscr: float | None
    lcoe_project_finance: float


@dataclass(frozen=True)
class ProjectFinanceResult:
    """Keluaran lengkap Project Finance untuk respons API dan ekspor."""

    summary: ProjectFinanceSummary
    income_statement_schedule: tuple[IncomeStatementRow, ...]
    debt_schedule: tuple[DebtScheduleRow, ...]
    equity_cashflow_schedule: tuple[EquityCashFlowRow, ...]
    subsidy_sensitivity: tuple[SubsidySensitivityScenario, ...]
    driver_sensitivity: tuple[DriverSensitivityPoint, ...] = ()


def _effective_tax_rate(
    op_year: int,
    tax_model: str,
    tax_exempt_years: int,
    reduced_tax_years: int,
    reduced_tax_rate: float,
    corporate_tax_rate: float,
) -> float:
    if tax_model == "pre_tax":
        return 0.0
    if op_year <= tax_exempt_years:
        return 0.0
    if op_year <= tax_exempt_years + reduced_tax_years:
        return reduced_tax_rate
    return corporate_tax_rate


def _simulate_project_finance_scenario(
    *,
    yearly: tuple[YearlyTechnicalResult, ...] | list[YearlyTechnicalResult],
    currency_code: str,
    tax_model: str,
    revenue_mode: str,
    construction_years: int,
    operation_years: int,
    year_1_ramp_up_fraction: float,
    general_inflation_rate: float,
    tariff_escalation_rate: float,
    om_escalation_rate: float,
    fuel_escalation_rate: float,
    fuel_escalation_step_years: int,
    replacement_escalation_rate: float,
    electricity_tariff_per_kwh: float,
    grid_import_tariff_per_kwh: float,
    grid_export_tariff_per_kwh: float,
    unmet_load_penalty_per_kwh: float,
    pv_capex: float,
    bess_capex: float,
    biomass_capex: float,
    diesel_capex: float,
    land_and_site_capex: float,
    development_and_consultancy_capex: float,
    bos_and_other_capex: float,
    contingency_amount: float,
    non_recoverable_capex_vat: float,
    total_capex_excl_idc: float,
    working_capital_months_of_yr1_opex: float,
    jcm_grant_ratio: float,
    debt_ratio: float,
    equity_ratio: float,
    debt_interest_rate: float,
    loan_tenor_years: int,
    grace_period_years: int,
    wacc_nominal: float,
    cost_of_equity_nominal: float,
    pv_base_om: float,
    bess_base_om: float,
    biomass_fixed_om_override: float | None,
    diesel_fixed_om_override: float | None,
    insurance_fraction_of_capex_incl_idc: float,
    vat_rate: float,
    om_vat_creditable_fraction: float,
    main_equipment_capex_share: float,
    main_equipment_useful_life_years: int,
    other_assets_useful_life_years: int,
    tax_exempt_years: int,
    reduced_tax_years: int,
    reduced_tax_rate: float,
    corporate_tax_rate: float,
    electrical_capex: float = 0.0,
    electrical_om_annual: float = 0.0,
    operating_capex_incl_idc_override: float | None = None,
    grant_config: GrantConfig | None = None,
    depreciable_base_override: float | None = None,
    grant_amount_override: float | None = None,
    working_capital_amount_override: float | None = None,
) -> tuple[
    ProjectFinanceSummary,
    tuple[IncomeStatementRow, ...],
    tuple[DebtScheduleRow, ...],
    tuple[EquityCashFlowRow, ...],
]:
    total_years = construction_years + operation_years
    active_grant = (
        grant_config
        if grant_config is not None
        else GrantConfig(
            program="jcm",
            target_ratio=jcm_grant_ratio,
            eligible_share=1.0,
            max_rate=1.0,
            cap_amount=0.0,
            timing="construction",
            reimbursement_years_after_cod=0,
            advance_fraction=0.0,
            bridge_loan_interest_rate=0.0,
            accounting_mode="none",
        )
    )
    if grant_amount_override is not None:
        grant_amount = max(float(grant_amount_override), 0.0)
        grant_effective_ratio = (grant_amount / total_capex_excl_idc) if total_capex_excl_idc > 0.0 else 0.0
    else:
        grant_amount, grant_effective_ratio = compute_grant_amount(total_capex_excl_idc, active_grant)
    jcm_grant_amount = grant_amount
    debt_amount = total_capex_excl_idc * debt_ratio
    equity_capex_amount = total_capex_excl_idc * equity_ratio

    if active_grant.timing == "reimbursement":
        grant_cash_during_construction = grant_amount * float(active_grant.advance_fraction)
        grant_reimbursement_at_receipt = grant_amount * (1.0 - float(active_grant.advance_fraction))
        if construction_years == 0 and int(active_grant.reimbursement_years_after_cod) == 0:
            bridge_facility = 0.0
            receipt_year: int | None = 1 if total_years > 0 else None
        else:
            bridge_facility = grant_reimbursement_at_receipt
            receipt_year = (
                min(construction_years + int(active_grant.reimbursement_years_after_cod), total_years)
                if total_years > 0
                else None
            )
    else:
        grant_cash_during_construction = grant_amount
        grant_reimbursement_at_receipt = 0.0
        bridge_facility = 0.0
        receipt_year = None

    # Tahap 1: Penarikan utang konstruksi, IDC (senior + bridge), dan jadwal pembayaran pokok.
    debt_drawdowns: list[float] = []
    debt_openings: list[float] = []
    debt_idcs: list[float] = []
    debt_interests: list[float] = []
    debt_principals: list[float] = []
    debt_closings: list[float] = []

    bridge_drawdowns: list[float] = []
    bridge_openings: list[float] = []
    bridge_idcs: list[float] = []
    bridge_interests: list[float] = []
    bridge_principals: list[float] = []
    bridge_closings: list[float] = []

    principal_per_year = (debt_amount / loan_tenor_years) if (debt_amount > 0.0 and loan_tenor_years > 0) else 0.0
    repay_start_year = max(grace_period_years, construction_years) + 1

    balance = 0.0
    senior_idc_total = 0.0
    bridge_balance = 0.0
    bridge_idc_total = 0.0
    for y in range(1, total_years + 1):
        opening = balance
        if y <= construction_years and construction_years > 0:
            drawdown = debt_amount / construction_years
            bal_after_draw = opening + drawdown
            idc = bal_after_draw * debt_interest_rate
            senior_idc_total += idc
            interest = 0.0
            principal = 0.0
            closing = bal_after_draw
        else:
            if construction_years == 0 and y == 1:
                drawdown = debt_amount
                bal_after_draw = opening + drawdown
            else:
                drawdown = 0.0
                bal_after_draw = opening
            idc = 0.0
            interest = bal_after_draw * debt_interest_rate
            if principal_per_year > 0.0 and y >= repay_start_year and y < repay_start_year + loan_tenor_years:
                if y == repay_start_year + loan_tenor_years - 1:
                    principal = bal_after_draw
                else:
                    principal = min(principal_per_year, bal_after_draw)
            else:
                principal = 0.0
            closing = max(bal_after_draw - principal, 0.0)
            if closing <= 1e-6 * max(debt_amount, 1.0):
                closing = 0.0

        balance = closing
        debt_drawdowns.append(drawdown)
        debt_openings.append(opening)
        debt_idcs.append(idc)
        debt_interests.append(interest)
        debt_principals.append(principal)
        debt_closings.append(closing)

        b_opening = bridge_balance
        if y <= construction_years and construction_years > 0:
            b_draw = bridge_facility / construction_years
            b_after_draw = b_opening + b_draw
            b_idc = b_after_draw * float(active_grant.bridge_loan_interest_rate)
            bridge_idc_total += b_idc
            b_interest = 0.0
        else:
            if construction_years == 0 and y == 1:
                b_draw = bridge_facility
                b_after_draw = b_opening + b_draw
            else:
                b_draw = 0.0
                b_after_draw = b_opening
            b_idc = 0.0
            b_interest = b_after_draw * float(active_grant.bridge_loan_interest_rate)
        if receipt_year is not None and y == receipt_year and bridge_facility > 0.0:
            b_principal = b_after_draw
        else:
            b_principal = 0.0
        b_closing = max(b_after_draw - b_principal, 0.0)
        if b_closing <= 1e-6 * max(bridge_facility, 1.0):
            b_closing = 0.0

        bridge_balance = b_closing
        bridge_drawdowns.append(b_draw)
        bridge_openings.append(b_opening)
        bridge_idcs.append(b_idc)
        bridge_interests.append(b_interest)
        bridge_principals.append(b_principal)
        bridge_closings.append(b_closing)

    total_idc = senior_idc_total + bridge_idc_total
    total_capex_incl_idc = total_capex_excl_idc + total_idc
    total_equity_commitment = equity_capex_amount + total_idc

    insurance_base = (
        operating_capex_incl_idc_override
        if operating_capex_incl_idc_override is not None
        else total_capex_incl_idc
    )
    default_depreciable_base = (
        max(total_capex_incl_idc - grant_amount, 0.0)
        if active_grant.accounting_mode == "reduce_depreciable_base"
        else total_capex_incl_idc
    )
    depreciable_base = (
        depreciable_base_override
        if depreciable_base_override is not None
        else default_depreciable_base
    )
    main_capex_base = depreciable_base * main_equipment_capex_share
    other_capex_base = depreciable_base * (1.0 - main_equipment_capex_share)
    annual_dep_main = main_capex_base / main_equipment_useful_life_years
    annual_dep_other = other_capex_base / other_assets_useful_life_years

    # Tahap 2: Income Statement, FCFF, FCFE, dan LCOE tahunan.
    income_rows: list[IncomeStatementRow] = []
    debt_rows: list[DebtScheduleRow] = []
    eq_rows: list[EquityCashFlowRow] = []

    fcff_list: list[float] = []
    fcff_net_list: list[float] = []
    fcfe_list: list[float] = []
    lcoe_cost_pv = 0.0
    lcoe_energy_pv = 0.0
    working_capital_amount = 0.0
    cum_fcff = 0.0
    cum_fcff_net = 0.0
    cum_fcfe = 0.0
    op_roes: list[float] = []
    dscrs: list[float] = []

    for y in range(1, total_years + 1):
        idx = y - 1
        disc_wacc = 1.0 / ((1.0 + wacc_nominal) ** idx)

        if y <= construction_years:
            capex_out = (total_capex_excl_idc / construction_years) if construction_years > 0 else 0.0
            eq_capex_out = (equity_capex_amount / construction_years) + debt_idcs[idx] + bridge_idcs[idx]
            grant_reimb_in_fcfe = bridge_facility if (receipt_year is not None and y == receipt_year and bridge_facility > 0.0) else 0.0
            b_prin = bridge_principals[idx]
            grant_cash_rec = (
                (grant_cash_during_construction / construction_years)
                + (grant_reimbursement_at_receipt if (receipt_year is not None and y == receipt_year) else 0.0)
            )
            fcff = -capex_out
            fcff_net = fcff + grant_cash_rec
            fcfe = -eq_capex_out + grant_reimb_in_fcfe - b_prin
            cum_fcff += fcff
            cum_fcff_net += fcff_net
            cum_fcfe += fcfe
            fcff_list.append(fcff)
            fcff_net_list.append(fcff_net)
            fcfe_list.append(fcfe)

            lcoe_cost_pv += capex_out * disc_wacc

            income_rows.append(
                IncomeStatementRow(
                    year=y,
                    period_type="construction",
                    operation_year=None,
                    net_generation_kwh=0.0,
                    revenue=0.0,
                    fuel_expense=0.0,
                    fixed_om_expense=0.0,
                    variable_om_expense=0.0,
                    insurance_expense=0.0,
                    non_recoverable_om_vat=0.0,
                    total_opex=0.0,
                    ebitda=0.0,
                    depreciation_main=0.0,
                    depreciation_other=0.0,
                    total_depreciation=0.0,
                    ebit=0.0,
                    interest_expense=0.0,
                    ebt=0.0,
                    effective_tax_rate=0.0,
                    income_tax=0.0,
                    net_income_eat=0.0,
                    roe=0.0,
                    bridge_interest_expense=0.0,
                    grant_income_recognized=0.0,
                )
            )
            debt_rows.append(
                DebtScheduleRow(
                    year=y,
                    period_type="construction",
                    operation_year=None,
                    drawdown=debt_drawdowns[idx],
                    opening_balance=debt_openings[idx],
                    idc=debt_idcs[idx],
                    interest_expense=0.0,
                    principal_repayment=0.0,
                    closing_balance=debt_closings[idx],
                    debt_service=0.0,
                    dscr=None,
                    bridge_drawdown=bridge_drawdowns[idx],
                    bridge_opening_balance=bridge_openings[idx],
                    bridge_idc=bridge_idcs[idx],
                    bridge_interest_expense=0.0,
                    bridge_principal_repayment=b_prin,
                    bridge_closing_balance=bridge_closings[idx],
                )
            )
            eq_rows.append(
                EquityCashFlowRow(
                    year=y,
                    period_type="construction",
                    operation_year=None,
                    capex_excl_idc_outflow=capex_out,
                    nopat=0.0,
                    depreciation_addback=0.0,
                    working_capital_outflow=0.0,
                    fcff=fcff,
                    cumulative_fcff=cum_fcff,
                    equity_capex_and_idc=eq_capex_out,
                    net_income_eat=0.0,
                    principal_repayment=0.0,
                    fcfe=fcfe,
                    cumulative_fcfe=cum_fcfe,
                    grant_cash_received=grant_cash_rec,
                    grant_tax_outflow=0.0,
                    fcff_net_of_grant=fcff_net,
                    cumulative_fcff_net_of_grant=cum_fcff_net,
                    bridge_principal_repayment=b_prin,
                    grant_income_non_cash_deduction=0.0,
                )
            )
            continue

        op_y = y - construction_years
        tech = yearly[min(op_y - 1, len(yearly) - 1)]
        ramp = year_1_ramp_up_fraction if op_y == 1 else 1.0

        tariff_esc = (1.0 + tariff_escalation_rate) ** (op_y - 1)
        om_esc = (1.0 + om_escalation_rate) ** (op_y - 1)
        fuel_step_idx = (op_y - 1) // max(fuel_escalation_step_years, 1)
        fuel_esc = (1.0 + fuel_escalation_rate) ** fuel_step_idx
        repl_esc = (1.0 + replacement_escalation_rate) ** (op_y - 1)

        if revenue_mode == "avoided_cost":
            saleable_kwh = max(tech.served_load_kwh - tech.grid_import_kwh, 0.0) * ramp
        else:
            saleable_kwh = tech.served_load_kwh * ramp

        export_rev = tech.grid_export_kwh * ramp * grid_export_tariff_per_kwh * tariff_esc
        revenue = saleable_kwh * electricity_tariff_per_kwh * tariff_esc + export_rev

        fuel_exp = (tech.biomass_fuel_cost + tech.biomass_logistics_cost + tech.diesel_fuel_cost) * ramp * fuel_esc

        bio_fix = (
            biomass_fixed_om_override
            if biomass_fixed_om_override is not None
            else tech.biomass_fixed_om_cost
        )
        diesel_fix = (
            diesel_fixed_om_override
            if diesel_fixed_om_override is not None
            else tech.diesel_fixed_om_cost
        )
        fixed_om_exp = (pv_base_om + bess_base_om + bio_fix + diesel_fix + electrical_om_annual) * om_esc
        var_om_exp = (
            tech.biomass_variable_om_cost
            + tech.biomass_startup_cost
            + tech.diesel_variable_om_cost
            + tech.diesel_startup_cost
        ) * ramp
        grid_imp_exp = tech.grid_import_kwh * ramp * grid_import_tariff_per_kwh * tariff_esc
        unmet_pen_exp = tech.unmet_load_kwh * ramp * unmet_load_penalty_per_kwh * tariff_esc
        repl_exp = sum(ev.cost_amount for ev in tech.lifecycle_events) * repl_esc
        insurance_exp = insurance_base * insurance_fraction_of_capex_incl_idc

        vatable_om_base = fuel_exp + fixed_om_exp + var_om_exp + insurance_exp
        non_rec_om_vat = vatable_om_base * vat_rate * (1.0 - om_vat_creditable_fraction)
        total_opex = vatable_om_base + non_rec_om_vat + grid_imp_exp + unmet_pen_exp + repl_exp

        ebitda = revenue - total_opex

        dep_main = annual_dep_main if op_y <= main_equipment_useful_life_years else 0.0
        dep_other = annual_dep_other if op_y <= other_assets_useful_life_years else 0.0
        total_dep = dep_main + dep_other
        ebit = ebitda - total_dep

        interest_exp = debt_interests[idx]
        principal_rep = debt_principals[idx]
        bridge_int_exp = bridge_interests[idx]
        b_prin = bridge_principals[idx]

        if active_grant.accounting_mode == "deferred_income":
            grant_income_pnl = (
                (grant_amount / main_equipment_useful_life_years)
                if op_y <= main_equipment_useful_life_years
                else 0.0
            )
        elif active_grant.accounting_mode == "income_at_receipt":
            rec_yr = max(receipt_year if receipt_year is not None else 1, construction_years + 1)
            grant_income_pnl = grant_amount if y == rec_yr else 0.0
        else:
            grant_income_pnl = 0.0

        ebt = ebit - interest_exp - bridge_int_exp + grant_income_pnl

        eff_tax_rate = _effective_tax_rate(
            op_year=op_y,
            tax_model=tax_model,
            tax_exempt_years=tax_exempt_years,
            reduced_tax_years=reduced_tax_years,
            reduced_tax_rate=reduced_tax_rate,
            corporate_tax_rate=corporate_tax_rate,
        )
        income_tax = max(ebt, 0.0) * eff_tax_rate
        eat = ebt - income_tax
        roe = (eat / total_equity_commitment) if total_equity_commitment > 0.0 else 0.0
        op_roes.append(roe)

        debt_service = interest_exp + principal_rep
        dscr = (ebitda / debt_service) if debt_service > 1e-6 * max(debt_amount, 1.0) else None
        if dscr is not None:
            dscrs.append(dscr)

        if op_y == 1:
            working_capital_amount = (
                float(working_capital_amount_override)
                if working_capital_amount_override is not None
                else ((fuel_exp + fixed_om_exp + var_om_exp + insurance_exp) / 12.0) * working_capital_months_of_yr1_opex
            )
            wc_outflow = working_capital_amount
        else:
            wc_outflow = 0.0

        capex_year0 = total_capex_excl_idc if (construction_years == 0 and op_y == 1) else 0.0
        eq_year0 = (
            (equity_capex_amount + debt_idcs[idx] + bridge_idcs[idx])
            if (construction_years == 0 and op_y == 1)
            else 0.0
        )

        notional_tax = max(ebit, 0.0) * eff_tax_rate
        nopat = ebit - notional_tax
        fcff = nopat + total_dep - wc_outflow - capex_year0

        grant_cash_rec = (
            (grant_cash_during_construction if (construction_years == 0 and op_y == 1) else 0.0)
            + (
                grant_reimbursement_at_receipt
                if (
                    (receipt_year is not None and y == receipt_year)
                    or (
                        active_grant.timing == "reimbursement"
                        and construction_years == 0
                        and int(active_grant.reimbursement_years_after_cod) == 0
                        and op_y == 1
                    )
                )
                else 0.0
            )
        )
        grant_tax_out = grant_income_pnl * eff_tax_rate
        fcff_net = fcff + grant_cash_rec - grant_tax_out

        grant_reimb_in_fcfe = bridge_facility if (receipt_year is not None and y == receipt_year and bridge_facility > 0.0) else 0.0
        fcfe = (
            eat
            + total_dep
            - principal_rep
            - wc_outflow
            - eq_year0
            + grant_reimb_in_fcfe
            - b_prin
            - grant_income_pnl
        )

        cum_fcff += fcff
        cum_fcff_net += fcff_net
        cum_fcfe += fcfe
        fcff_list.append(fcff)
        fcff_net_list.append(fcff_net)
        fcfe_list.append(fcfe)

        lcoe_cost_pv += (capex_year0 + total_opex + wc_outflow) * disc_wacc
        lcoe_energy_pv += saleable_kwh * disc_wacc

        income_rows.append(
            IncomeStatementRow(
                year=y,
                period_type="operation",
                operation_year=op_y,
                net_generation_kwh=saleable_kwh,
                revenue=revenue,
                fuel_expense=fuel_exp,
                fixed_om_expense=fixed_om_exp,
                variable_om_expense=var_om_exp,
                insurance_expense=insurance_exp,
                non_recoverable_om_vat=non_rec_om_vat,
                total_opex=total_opex,
                ebitda=ebitda,
                depreciation_main=dep_main,
                depreciation_other=dep_other,
                total_depreciation=total_dep,
                ebit=ebit,
                interest_expense=interest_exp,
                ebt=ebt,
                effective_tax_rate=eff_tax_rate,
                income_tax=income_tax,
                net_income_eat=eat,
                roe=roe,
                bridge_interest_expense=bridge_int_exp,
                grant_income_recognized=grant_income_pnl,
            )
        )
        debt_rows.append(
            DebtScheduleRow(
                year=y,
                period_type="operation",
                operation_year=op_y,
                drawdown=debt_drawdowns[idx],
                opening_balance=debt_openings[idx],
                idc=0.0,
                interest_expense=interest_exp,
                principal_repayment=principal_rep,
                closing_balance=debt_closings[idx],
                debt_service=debt_service,
                dscr=dscr,
                bridge_drawdown=bridge_drawdowns[idx],
                bridge_opening_balance=bridge_openings[idx],
                bridge_idc=0.0,
                bridge_interest_expense=bridge_int_exp,
                bridge_principal_repayment=b_prin,
                bridge_closing_balance=bridge_closings[idx],
            )
        )
        eq_rows.append(
            EquityCashFlowRow(
                year=y,
                period_type="operation",
                operation_year=op_y,
                capex_excl_idc_outflow=capex_year0,
                nopat=nopat,
                depreciation_addback=total_dep,
                working_capital_outflow=wc_outflow,
                fcff=fcff,
                cumulative_fcff=cum_fcff,
                equity_capex_and_idc=eq_year0,
                net_income_eat=eat,
                principal_repayment=principal_rep,
                fcfe=fcfe,
                cumulative_fcfe=cum_fcfe,
                grant_cash_received=grant_cash_rec,
                grant_tax_outflow=grant_tax_out,
                fcff_net_of_grant=fcff_net,
                cumulative_fcff_net_of_grant=cum_fcff_net,
                bridge_principal_repayment=b_prin,
                grant_income_non_cash_deduction=grant_income_pnl,
            )
        )

    if total_capex_excl_idc <= 0.0:
        project_irr, project_irr_status = None, "no_sign_change"
        project_irr_net, project_irr_net_status = None, "no_sign_change"
    else:
        project_irr, project_irr_status = _compute_irr(fcff_list)
        project_irr_net, project_irr_net_status = _compute_irr(fcff_net_list)
    project_npv = _compute_npv_t0(wacc_nominal, fcff_list)
    project_payback, _ = _compute_payback_from_start(fcff_list)
    project_npv_net = _compute_npv_t0(wacc_nominal, fcff_net_list)
    project_payback_net, _ = _compute_payback_from_start(fcff_net_list)
    project_irr_uplift = (
        (project_irr_net - project_irr)
        if (project_irr_net is not None and project_irr is not None)
        else None
    )

    if total_equity_commitment <= 0.0:
        equity_irr, equity_irr_status = None, "no_sign_change"
    else:
        equity_irr, equity_irr_status = _compute_irr(fcfe_list)
    equity_npv = _compute_npv_t0(cost_of_equity_nominal, fcfe_list)
    equity_payback, _ = _compute_payback_from_start(fcfe_list)

    avg_roe = (sum(op_roes) / len(op_roes)) if op_roes else 0.0
    min_dscr = min(dscrs) if dscrs else None
    avg_dscr = (sum(dscrs) / len(dscrs)) if dscrs else None
    lcoe_pf = (lcoe_cost_pv / lcoe_energy_pv) if lcoe_energy_pv > 0.0 else 0.0

    wacc_real = ((1.0 + wacc_nominal) / (1.0 + general_inflation_rate)) - 1.0
    coe_real = ((1.0 + cost_of_equity_nominal) / (1.0 + general_inflation_rate)) - 1.0

    summary = ProjectFinanceSummary(
        finance_mode="project_finance",
        currency_code=currency_code,
        construction_years=construction_years,
        operation_years=operation_years,
        total_project_years=total_years,
        total_capex_excl_idc=total_capex_excl_idc,
        total_idc=total_idc,
        total_capex_incl_idc=total_capex_incl_idc,
        working_capital_amount=working_capital_amount,
        jcm_grant_amount=jcm_grant_amount,
        debt_amount=debt_amount,
        equity_capex_amount=equity_capex_amount,
        total_equity_commitment=total_equity_commitment,
        wacc_nominal=wacc_nominal,
        wacc_real=wacc_real,
        cost_of_equity_nominal=cost_of_equity_nominal,
        cost_of_equity_real=coe_real,
        project_irr=project_irr,
        project_irr_status=project_irr_status,
        project_npv_at_wacc=project_npv,
        project_payback_years=project_payback,
        equity_irr=equity_irr,
        equity_irr_status=equity_irr_status,
        equity_npv_at_coe=equity_npv,
        equity_payback_years=equity_payback,
        average_roe_operation_years=avg_roe,
        min_dscr=min_dscr,
        avg_dscr=avg_dscr,
        lcoe_project_finance=lcoe_pf,
        capex_breakdown=ProjectFinanceCapexBreakdown(
            pv=pv_capex,
            bess=bess_capex,
            biomass=biomass_capex,
            diesel=diesel_capex,
            land_and_site=land_and_site_capex,
            development_and_consultancy=development_and_consultancy_capex,
            bos_and_other=bos_and_other_capex,
            contingency=contingency_amount,
            non_recoverable_vat=non_recoverable_capex_vat,
            idc=total_idc,
            electrical=electrical_capex,
        ),
        grant_program=active_grant.program,
        grant_program_label=active_grant.program_label,
        grant_effective_ratio=grant_effective_ratio,
        grant_amount=grant_amount,
        grant_cash_during_construction=grant_cash_during_construction,
        grant_reimbursement_at_receipt=grant_reimbursement_at_receipt,
        grant_receipt_year=receipt_year,
        bridge_loan_facility=bridge_facility,
        senior_idc=senior_idc_total,
        bridge_idc=bridge_idc_total,
        depreciable_base=depreciable_base,
        project_irr_net_of_grant=project_irr_net,
        project_irr_net_of_grant_status=project_irr_net_status,
        project_npv_at_wacc_net_of_grant=project_npv_net,
        project_payback_years_net_of_grant=project_payback_net,
        project_irr_uplift_from_grant=project_irr_uplift,
    )
    return summary, tuple(income_rows), tuple(debt_rows), tuple(eq_rows)


def compute_pf_driver_sensitivity(
    *,
    common_kwargs: dict[str, Any],
    base_summary: ProjectFinanceSummary,
    active_grant: GrantConfig,
    eff_grant_ratio: float,
    debt_ratio: float,
    eq_ratio: float,
    debt_ratio_is_residual: bool,
    capex_sensitivity_mode: CapexSensitivityMode = "scale_with_capex",
    shifts: tuple[float, ...] = (-0.10, -0.05, 0.0, 0.05, 0.10),
) -> tuple[DriverSensitivityPoint, ...]:
    """Menghitung sensitivitas 1-arah Project Finance untuk tarif, bahan bakar, dan CAPEX."""
    yearly_list = list(common_kwargs["yearly"])
    points: list[DriverSensitivityPoint] = []

    def _append_point(variable: str, sh: float, input_val: float, scen_sum: ProjectFinanceSummary) -> None:
        points.append(
            DriverSensitivityPoint(
                variable=variable,
                shift=sh,
                input_value=input_val,
                project_irr=scen_sum.project_irr,
                project_npv_at_wacc=scen_sum.project_npv_at_wacc,
                project_irr_net_of_grant=scen_sum.project_irr_net_of_grant,
                project_npv_at_wacc_net_of_grant=scen_sum.project_npv_at_wacc_net_of_grant,
                equity_irr=scen_sum.equity_irr,
                equity_npv_at_coe=scen_sum.equity_npv_at_coe,
                min_dscr=scen_sum.min_dscr,
                avg_dscr=scen_sum.avg_dscr,
                lcoe_project_finance=scen_sum.lcoe_project_finance,
            )
        )

    # 1. Tarif listrik PPA
    base_tariff = float(common_kwargs["electricity_tariff_per_kwh"])
    for sh in shifts:
        factor = 1.0 + sh
        scen_kwargs = {**common_kwargs, "electricity_tariff_per_kwh": base_tariff * factor}
        scen_sum, _, _, _ = _simulate_project_finance_scenario(
            **scen_kwargs,
            jcm_grant_ratio=eff_grant_ratio,
            debt_ratio=debt_ratio,
            equity_ratio=eq_ratio,
            grant_config=active_grant,
        )
        _append_point("electricity_tariff", sh, base_tariff * factor, scen_sum)

    # 2. Harga bahan bakar biomass (fuel + logistics) bila aktif
    bio_rows = [r for r in yearly_list if (r.biomass_fuel_cost + r.biomass_logistics_cost) > 0.0]
    if bio_rows:
        r0 = bio_rows[0]
        base_bio_fuel_price = (
            (r0.biomass_fuel_cost + r0.biomass_logistics_cost) / r0.biomass_fuel_tons
            if r0.biomass_fuel_tons > 0.0
            else (r0.biomass_fuel_cost + r0.biomass_logistics_cost)
        )
        for sh in shifts:
            factor = 1.0 + sh
            shifted_yearly = tuple(
                replace(
                    row,
                    biomass_fuel_cost=row.biomass_fuel_cost * factor,
                    biomass_logistics_cost=row.biomass_logistics_cost * factor,
                )
                for row in yearly_list
            )
            scen_kwargs = {**common_kwargs, "yearly": shifted_yearly}
            scen_sum, _, _, _ = _simulate_project_finance_scenario(
                **scen_kwargs,
                jcm_grant_ratio=eff_grant_ratio,
                debt_ratio=debt_ratio,
                equity_ratio=eq_ratio,
                grant_config=active_grant,
                working_capital_amount_override=base_summary.working_capital_amount,
            )
            _append_point("biomass_fuel_price", sh, base_bio_fuel_price * factor, scen_sum)

    # 3. Harga bahan bakar diesel bila aktif
    diesel_rows = [r for r in yearly_list if r.diesel_fuel_cost > 0.0]
    if diesel_rows:
        d0 = diesel_rows[0]
        liters = getattr(d0, "diesel_fuel_liters", 0.0)
        base_diesel_price = (d0.diesel_fuel_cost / liters) if liters > 0.0 else d0.diesel_fuel_cost
        for sh in shifts:
            factor = 1.0 + sh
            shifted_yearly = tuple(
                replace(row, diesel_fuel_cost=row.diesel_fuel_cost * factor)
                for row in yearly_list
            )
            scen_kwargs = {**common_kwargs, "yearly": shifted_yearly}
            scen_sum, _, _, _ = _simulate_project_finance_scenario(
                **scen_kwargs,
                jcm_grant_ratio=eff_grant_ratio,
                debt_ratio=debt_ratio,
                equity_ratio=eq_ratio,
                grant_config=active_grant,
                working_capital_amount_override=base_summary.working_capital_amount,
            )
            _append_point("diesel_fuel_price", sh, base_diesel_price * factor, scen_sum)

    # 4. Total CAPEX pre-IDC
    base_capex = float(common_kwargs["total_capex_excl_idc"])
    capex_keys = (
        "pv_capex",
        "bess_capex",
        "biomass_capex",
        "diesel_capex",
        "electrical_capex",
        "land_and_site_capex",
        "development_and_consultancy_capex",
        "bos_and_other_capex",
        "contingency_amount",
        "non_recoverable_capex_vat",
        "total_capex_excl_idc",
    )
    for sh in shifts:
        factor = 1.0 + sh
        scaled_capex = base_capex * factor
        scen_kwargs = dict(common_kwargs)
        for k in capex_keys:
            scen_kwargs[k] = float(common_kwargs[k]) * factor

        if capex_sensitivity_mode == "hold_financing_constant" and scaled_capex > 0.0:
            scen_grant_amt = base_summary.grant_amount
            scen_debt_amt = base_summary.debt_amount
            scen_eq_amt = scaled_capex - scen_debt_amt - scen_grant_amt
            scen_eff_grant = scen_grant_amt / scaled_capex
            scen_debt_r = scen_debt_amt / scaled_capex
            scen_eq_r = scen_eq_amt / scaled_capex
            scen_sum, _, _, _ = _simulate_project_finance_scenario(
                **scen_kwargs,
                jcm_grant_ratio=scen_eff_grant,
                debt_ratio=scen_debt_r,
                equity_ratio=scen_eq_r,
                grant_config=active_grant,
                grant_amount_override=scen_grant_amt,
                operating_capex_incl_idc_override=base_summary.total_capex_incl_idc,
                depreciable_base_override=base_summary.depreciable_base,
                working_capital_amount_override=base_summary.working_capital_amount,
            )
        else:
            if scaled_capex > 0.0:
                _, scen_eff_grant = compute_grant_amount(scaled_capex, active_grant)
            else:
                scen_eff_grant = eff_grant_ratio
            scen_debt_r = max(1.0 - scen_eff_grant - eq_ratio, 0.0) if debt_ratio_is_residual else debt_ratio
            scen_sum, _, _, _ = _simulate_project_finance_scenario(
                **scen_kwargs,
                jcm_grant_ratio=scen_eff_grant,
                debt_ratio=scen_debt_r,
                equity_ratio=eq_ratio,
                grant_config=active_grant,
                working_capital_amount_override=base_summary.working_capital_amount,
            )
        _append_point("capex_total", sh, scaled_capex, scen_sum)

    return tuple(points)


def run_project_finance_analysis(
    *,
    yearly: tuple[YearlyTechnicalResult, ...] | list[YearlyTechnicalResult],
    finance_config: Any,
    pv_capex: float,
    bess_capex: float,
    biomass_capex: float,
    diesel_capex: float,
    pv_base_om: float,
    bess_base_om: float,
    electrical_capex: float = 0.0,
    electrical_om_annual: float = 0.0,
    epc_other_capex: float = 0.0,
    land_and_site_capex_override: float | None = None,
    development_and_consultancy_capex_override: float | None = None,
    bos_and_other_capex_override: float | None = None,
    capex_sensitivity_mode: CapexSensitivityMode = "scale_with_capex",
) -> ProjectFinanceResult:
    """Menjalankan analisis Project Finance lengkap beserta 5 skenario sensitivitas subsidi."""
    fc = finance_config
    op_years = fc.operation_years if fc.operation_years is not None else len(yearly)
    total_years = fc.construction_years + op_years
    if total_years > 40 or op_years <= 0:
        raise EngineError(
            "invalid_finance_config",
            "Total umur proyek (construction_years + operation_years) harus antara 1 sampai 40 tahun.",
        )

    effective_electrical_capex = float(electrical_capex) + float(epc_other_capex)
    effective_land_capex = (
        float(land_and_site_capex_override)
        if land_and_site_capex_override is not None
        else float(fc.land_and_site_capex)
    )
    effective_dev_capex = (
        float(development_and_consultancy_capex_override)
        if development_and_consultancy_capex_override is not None
        else float(fc.development_and_consultancy_capex)
    )
    effective_bos_capex = (
        float(bos_and_other_capex_override)
        if bos_and_other_capex_override is not None
        else float(fc.bos_and_other_capex)
    )

    epc_capex = pv_capex + bess_capex + biomass_capex + diesel_capex + effective_electrical_capex
    contingency_amount = epc_capex * float(fc.contingency_fraction_of_epc)
    subtotal_pre_vat = (
        epc_capex
        + effective_land_capex
        + effective_dev_capex
        + effective_bos_capex
        + contingency_amount
    )
    non_recoverable_capex_vat = subtotal_pre_vat * float(fc.vat_rate) * (1.0 - float(fc.capex_vat_creditable_fraction))
    total_capex_excl_idc = subtotal_pre_vat + non_recoverable_capex_vat

    fc_grant: GrantConfig | None = getattr(fc, "grant", None)
    if fc_grant is not None:
        active_grant = fc_grant
    else:
        active_grant = GrantConfig(
            program="jcm",
            target_ratio=float(fc.jcm_grant_ratio),
            eligible_share=1.0,
            max_rate=1.0,
            cap_amount=0.0,
            timing="construction",
            reimbursement_years_after_cod=0,
            advance_fraction=0.0,
            bridge_loan_interest_rate=0.0,
            accounting_mode="none",
        )

    if total_capex_excl_idc > 0.0:
        _, eff_grant_ratio = compute_grant_amount(total_capex_excl_idc, active_grant)
    else:
        eff_grant_ratio = min(
            float(active_grant.target_ratio),
            float(active_grant.eligible_share) * float(active_grant.max_rate),
        )

    eq_ratio = float(fc.equity_ratio)
    debt_ratio = (1.0 - eff_grant_ratio - eq_ratio) if fc.debt_ratio is None else float(fc.debt_ratio)
    if fc.debt_ratio is None and -1e-6 <= debt_ratio < 0.0:
        debt_ratio = 0.0
    if (
        not (0.0 <= eff_grant_ratio <= 1.0)
        or not (0.0 <= eq_ratio <= 1.0)
        or not (0.0 <= debt_ratio <= 1.0)
        or abs((eff_grant_ratio + eq_ratio + debt_ratio) - 1.0) > 1e-6
    ):
        raise EngineError(
            "invalid_finance_config",
            "Total rasio pendanaan (JCM/Grant + Debt + Equity) harus tepat 100% (1.0).",
        )
    if debt_ratio > 1e-9 and fc.loan_tenor_years <= 0:
        raise EngineError(
            "invalid_finance_config",
            "loan_tenor_years wajib >= 1 jika porsi utang (debt_ratio) lebih besar dari 0.",
        )

    coe = float(fc.cost_of_equity) if fc.cost_of_equity is not None else float(fc.discount_rate)
    wacc = (
        float(fc.wacc_override)
        if fc.wacc_override is not None
        else (debt_ratio * float(fc.debt_interest_rate) + eq_ratio * coe)
    )
    grace = fc.grace_period_years if fc.grace_period_years is not None else fc.construction_years

    common_kwargs: dict[str, Any] = {
        "yearly": yearly,
        "currency_code": fc.currency_code,
        "tax_model": fc.tax_model,
        "revenue_mode": fc.revenue_mode,
        "construction_years": fc.construction_years,
        "operation_years": op_years,
        "year_1_ramp_up_fraction": fc.year_1_ramp_up_fraction,
        "general_inflation_rate": fc.general_inflation_rate,
        "tariff_escalation_rate": fc.tariff_escalation_rate,
        "om_escalation_rate": fc.om_escalation_rate,
        "fuel_escalation_rate": fc.fuel_escalation_rate,
        "fuel_escalation_step_years": fc.fuel_escalation_step_years,
        "replacement_escalation_rate": fc.replacement_escalation_rate,
        "electricity_tariff_per_kwh": fc.electricity_tariff_per_kwh,
        "grid_import_tariff_per_kwh": fc.grid_import_tariff_per_kwh,
        "grid_export_tariff_per_kwh": fc.grid_export_tariff_per_kwh,
        "unmet_load_penalty_per_kwh": fc.unmet_load_penalty_per_kwh,
        "pv_capex": pv_capex,
        "bess_capex": bess_capex,
        "biomass_capex": biomass_capex,
        "diesel_capex": diesel_capex,
        "electrical_capex": effective_electrical_capex,
        "electrical_om_annual": electrical_om_annual,
        "land_and_site_capex": effective_land_capex,
        "development_and_consultancy_capex": effective_dev_capex,
        "bos_and_other_capex": effective_bos_capex,
        "contingency_amount": contingency_amount,
        "non_recoverable_capex_vat": non_recoverable_capex_vat,
        "total_capex_excl_idc": total_capex_excl_idc,
        "working_capital_months_of_yr1_opex": float(fc.working_capital_months_of_yr1_opex),
        "debt_interest_rate": float(fc.debt_interest_rate),
        "loan_tenor_years": int(fc.loan_tenor_years),
        "grace_period_years": int(grace),
        "wacc_nominal": wacc,
        "cost_of_equity_nominal": coe,
        "pv_base_om": pv_base_om,
        "bess_base_om": bess_base_om,
        "biomass_fixed_om_override": fc.biomass_fixed_om_override,
        "diesel_fixed_om_override": fc.diesel_fixed_om_override,
        "insurance_fraction_of_capex_incl_idc": float(fc.insurance_fraction_of_capex_incl_idc),
        "vat_rate": float(fc.vat_rate),
        "om_vat_creditable_fraction": float(fc.om_vat_creditable_fraction),
        "main_equipment_capex_share": float(fc.main_equipment_capex_share),
        "main_equipment_useful_life_years": int(fc.main_equipment_useful_life_years),
        "other_assets_useful_life_years": int(fc.other_assets_useful_life_years),
        "tax_exempt_years": int(fc.tax_exempt_years),
        "reduced_tax_years": int(fc.reduced_tax_years),
        "reduced_tax_rate": float(fc.reduced_tax_rate),
        "corporate_tax_rate": float(fc.corporate_tax_rate),
    }

    summary, income_rows, debt_rows, eq_rows = _simulate_project_finance_scenario(
        **common_kwargs,
        jcm_grant_ratio=eff_grant_ratio,
        debt_ratio=debt_ratio,
        equity_ratio=eq_ratio,
        grant_config=active_grant,
    )

    # Skenario sensitivitas subsidi (Ekuitas tetap, Utang sebagai residual, WACC/CoE baseline).
    subsidy_scenarios: list[SubsidySensitivityScenario] = []
    candidate_ratios = (
        ("No Subsidy (0%)", 0.0),
        ("Subsidi 10%", 0.10),
        ("Subsidi 20%", 0.20),
        ("Subsidi 30%", 0.30),
        ("Subsidi 40%", 0.40),
    )
    use_v14_depreciable_per_scenario = (
        fc_grant is not None
        or active_grant.accounting_mode != "none"
        or active_grant.timing != "construction"
    )
    for label, sub_r in candidate_ratios:
        scen_grant = GrantConfig(
            program=active_grant.program,
            program_label=active_grant.program_label,
            target_ratio=sub_r,
            eligible_share=active_grant.eligible_share,
            max_rate=active_grant.max_rate,
            cap_amount=active_grant.cap_amount,
            timing=active_grant.timing,
            reimbursement_years_after_cod=active_grant.reimbursement_years_after_cod,
            advance_fraction=active_grant.advance_fraction,
            bridge_loan_interest_rate=active_grant.bridge_loan_interest_rate,
            accounting_mode=active_grant.accounting_mode,
        )
        if total_capex_excl_idc > 0.0:
            _, scen_eff_r = compute_grant_amount(total_capex_excl_idc, scen_grant)
        else:
            scen_eff_r = min(sub_r, float(scen_grant.eligible_share) * float(scen_grant.max_rate))
        if scen_eff_r + eq_ratio > 1.0 + 1e-9:
            continue
        scen_debt_r = max(1.0 - scen_eff_r - eq_ratio, 0.0)
        scen_sum, _, _, _ = _simulate_project_finance_scenario(
            **common_kwargs,
            jcm_grant_ratio=scen_eff_r,
            debt_ratio=scen_debt_r,
            equity_ratio=eq_ratio,
            operating_capex_incl_idc_override=summary.total_capex_incl_idc,
            grant_config=scen_grant,
            depreciable_base_override=(
                None if use_v14_depreciable_per_scenario else summary.total_capex_incl_idc
            ),
        )
        subsidy_scenarios.append(
            SubsidySensitivityScenario(
                label=label,
                subsidy_ratio=scen_eff_r,
                debt_ratio=scen_debt_r,
                equity_ratio=eq_ratio,
                project_irr=scen_sum.project_irr,
                project_npv_at_wacc=scen_sum.project_npv_at_wacc,
                equity_irr=scen_sum.equity_irr,
                equity_npv_at_coe=scen_sum.equity_npv_at_coe,
                min_dscr=scen_sum.min_dscr,
                avg_dscr=scen_sum.avg_dscr,
                equity_payback_years=scen_sum.equity_payback_years,
                project_irr_net_of_grant=scen_sum.project_irr_net_of_grant,
                project_npv_at_wacc_net_of_grant=scen_sum.project_npv_at_wacc_net_of_grant,
            )
        )

    driver_sensitivity = compute_pf_driver_sensitivity(
        common_kwargs=common_kwargs,
        base_summary=summary,
        active_grant=active_grant,
        eff_grant_ratio=eff_grant_ratio,
        debt_ratio=debt_ratio,
        eq_ratio=eq_ratio,
        debt_ratio_is_residual=(fc.debt_ratio is None),
        capex_sensitivity_mode=capex_sensitivity_mode,
    )

    return ProjectFinanceResult(
        summary=summary,
        income_statement_schedule=income_rows,
        debt_schedule=debt_rows,
        equity_cashflow_schedule=eq_rows,
        subsidy_sensitivity=tuple(subsidy_scenarios),
        driver_sensitivity=driver_sensitivity,
    )
