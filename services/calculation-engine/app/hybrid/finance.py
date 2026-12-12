"""Mesin analisis keuangan proyek hybrid, arus kas tahunan, LCOE, nilai sisa, dan emisi."""

from dataclasses import asdict, dataclass
import math
from typing import Any, Literal

import numpy as np

from app.errors import EngineError
from app.hybrid.capex_boq import (
    BoqLineItemData,
    BoqPackageData,
    CapexInputMode,
    ComponentCapexBreakdownData,
    calculate_capex,
)
from app.hybrid.components import PVWattsConfig
from app.hybrid.lifetime import (
    LifetimeConfig,
    LifetimeSimulationResult,
    YearlyTechnicalResult,
    validate_lifetime_config,
)
from app.hybrid.project_finance import (
    CapexSensitivityMode,
    GrantConfig,
    ProjectFinanceResult,
    run_project_finance_analysis,
)
from app.hybrid.time_grid import TimeConfig

FinanceMode = Literal["simple", "project_finance"]
TaxModel = Literal["pre_tax", "after_tax"]
RevenueMode = Literal["avoided_cost", "ppa_generation"]
TariffMode = Literal["flat", "pln_tou"]
IRRStatus = Literal["ok", "no_sign_change", "ambiguous", "not_found"]
PaybackStatus = Literal["recovered", "not_recovered"]
ViabilityStatus = Literal["viable", "marginal", "unviable"]

ESDM_GRID_EMISSION_FACTORS_KG_PER_KWH: dict[str, float] = {
    "jamali": 0.80,
    "sumatera": 0.77,
    "kalimantan": 0.95,
    "sulawesi": 0.68,
    "nusa_tenggara": 0.84,
    "maluku_papua": 0.73,
    "nasional": 0.82,
    "isolated_pltd": 0.72,
}


def compute_npv(discount_rate: float, cash_flows: list[float] | tuple[float, ...]) -> float:
    """Menghitung Net Present Value (NPV) dari vektor arus kas Tahun 0..N."""
    return float(sum(cf / ((1.0 + discount_rate) ** t) for t, cf in enumerate(cash_flows)))


def _sign_changes(flows: list[float] | tuple[float, ...]) -> int:
    signs = [cf > 0.0 for cf in flows if abs(cf) > 0.0]
    return sum(1 for a, b in zip(signs, signs[1:]) if a != b)


def compute_irr(cash_flows: list[float] | tuple[float, ...]) -> tuple[float | None, IRRStatus]:
    """Menghitung IRR dengan bisection terkurung [-0.99, 100.0] tanpa mengembalikan NaN."""
    if not cash_flows or any(not math.isfinite(cf) for cf in cash_flows):
        return None, "not_found"
    changes = _sign_changes(cash_flows)
    if changes == 0:
        return None, "no_sign_change"
    if changes > 1:
        return None, "ambiguous"

    lo, hi = -0.99, 100.0
    f_lo = compute_npv(lo, cash_flows)
    f_hi = compute_npv(hi, cash_flows)
    if f_lo * f_hi > 0.0:
        return None, "not_found"

    for _ in range(300):
        mid = 0.5 * (lo + hi)
        f_mid = compute_npv(mid, cash_flows)
        if f_lo * f_mid <= 0.0:
            hi = mid
        else:
            lo = mid
            f_lo = f_mid
        if hi - lo < 1e-13:
            break
    return 0.5 * (lo + hi), "ok"


def compute_simple_payback(cash_flows: list[float] | tuple[float, ...]) -> tuple[float | None, PaybackStatus]:
    """Tahun pertama arus kas kumulatif tak terdiskonto >= 0 dengan interpolasi linear."""
    if not cash_flows:
        return None, "not_recovered"
    cum = float(cash_flows[0])
    if cum >= 0.0:
        return 0.0, "recovered"
    for t in range(1, len(cash_flows)):
        cf = float(cash_flows[t])
        if cum + cf >= 0.0 and cf > 0.0:
            return (t - 1) + (-cum / cf), "recovered"
        cum += cf
    return None, "not_recovered"


def compute_discounted_payback(
    discounted_cash_flows: list[float] | tuple[float, ...],
) -> tuple[float | None, PaybackStatus]:
    """Tahun pertama arus kas kumulatif terdiskonto >= 0 dengan interpolasi linear."""
    return compute_simple_payback(discounted_cash_flows)


@dataclass(frozen=True)
class FinanceConfig:
    """Parameter masukan analisis keuangan dan emisi untuk simulasi umur proyek."""

    currency_code: str = "IDR"
    tax_model: TaxModel = "pre_tax"
    revenue_mode: RevenueMode = "avoided_cost"

    discount_rate: float = 0.10  # [REAL DATA] WACC nominal pre-tax
    general_inflation_rate: float = 0.0
    tariff_escalation_rate: float = 0.0
    om_escalation_rate: float = 0.0
    fuel_escalation_rate: float = 0.0
    replacement_escalation_rate: float = 0.0

    electricity_tariff_per_kwh: float = 0.0
    grid_import_tariff_per_kwh: float = 0.0
    grid_export_tariff_per_kwh: float = 0.0
    unmet_load_penalty_per_kwh: float = 0.0

    pv_capex: float | None = None
    pv_capex_per_kwp: float = 0.0
    bess_capex: float | None = None
    bess_capex_per_kwh: float = 0.0
    biomass_capex: float | None = None
    biomass_capex_per_kw: float = 0.0
    diesel_capex: float | None = None
    diesel_capex_per_kw: float = 0.0
    bos_and_other_capex: float = 0.0

    capital_grant_amount: float = 0.0
    capital_grant_fraction: float = 0.0
    tax_credit_fraction: float = 0.0

    pv_fixed_om_per_kwp_year: float = 0.0
    pv_om_fraction_of_capex: float | None = None
    bess_fixed_om_per_kwh_year: float = 0.0
    bess_om_fraction_of_capex: float | None = None
    biomass_fixed_om_override: float | None = None
    diesel_fixed_om_override: float | None = None

    bess_design_life_years: float | None = None
    inverter_design_life_years: float | None = None
    biomass_overhaul_life_years: float | None = None
    diesel_overhaul_life_years: float | None = None
    residual_salvage_fraction_of_capex: float = 0.0

    corporate_tax_rate: float = 0.22  # [REAL DATA] tarif umum PPh Badan Indonesia jika after_tax dipilih
    depreciation_years: int | None = None

    grid_emission_factor_kg_co2e_per_kwh: float = 0.78  # [REAL DATA] dari docs/assumptions.md
    viability_irr_margin: float = 0.02

    # Parameter Proyeksi Degradasi Multi-Tahun & Emisi Grid Regional ESDM (opsional)
    enable_multi_year_degradation: bool = False
    pv_degradation_pct_per_year: float = 0.0
    bess_degradation_pct_per_year: float = 0.0
    bess_replacement_year: int | None = None
    bess_replacement_cost_pct: float = 60.0
    tariff_escalation_pct_per_year: float = 0.0
    fuel_escalation_pct_per_year: float = 0.0
    om_escalation_pct_per_year: float = 0.0

    grid_emission_region: str | None = None
    custom_grid_emission_factor_kg_per_kwh: float | None = None
    diesel_emission_factor_kg_per_liter: float = 2.68
    biomass_emission_factor_kg_per_kwh: float = 0.0
    carbon_price_idr_per_tco2: float = 0.0

    # Parameter Project Finance Tahap 9 (opsional, default mode ringkas agar 100% backward-compatible)
    finance_mode: FinanceMode = "simple"
    fx_idr_per_usd: float = 17500.0
    fx_jpy_per_usd: float = 155.0
    construction_years: int = 0
    operation_years: int | None = None
    year_1_ramp_up_fraction: float = 1.0

    land_and_site_capex: float = 0.0
    development_and_consultancy_capex: float = 0.0
    contingency_fraction_of_epc: float = 0.0
    vat_rate: float = 0.0
    capex_vat_creditable_fraction: float = 1.0
    working_capital_months_of_yr1_opex: float = 0.0

    jcm_grant_ratio: float = 0.0
    grant: GrantConfig | None = None
    equity_ratio: float = 1.0
    debt_ratio: float | None = None
    debt_interest_rate: float = 0.0
    loan_tenor_years: int = 0
    grace_period_years: int | None = None
    cost_of_equity: float | None = None
    wacc_override: float | None = None

    fuel_escalation_step_years: int = 1
    insurance_fraction_of_capex_incl_idc: float = 0.0
    om_vat_creditable_fraction: float = 1.0

    main_equipment_capex_share: float = 1.0
    main_equipment_useful_life_years: int = 20
    other_assets_useful_life_years: int = 15

    tax_exempt_years: int = 0
    reduced_tax_years: int = 0
    reduced_tax_rate: float = 0.0

    # Konfigurasi tarif PLN (Flat vs WBP/LWBP) dan Rekening Minimum (opsional, default flat)
    tariff_mode: TariffMode = "flat"
    lwbp_tariff_idr_per_kwh: float | None = None
    wbp_multiplier_k: float = 1.4
    wbp_tariff_idr_per_kwh: float | None = None
    wbp_start_hour: int = 18
    wbp_end_hour: int = 22
    apply_minimum_charge: bool = False
    contracted_power_kva: float | None = None
    minimum_charge_hours: float = 40.0

    # Konfigurasi CAPEX multi-mode (opsional, default unit_rate agar 100% backward-compatible)
    capex_input_mode: CapexInputMode = "unit_rate"
    fx_jpy_to_idr: float = 107.58
    component_capex_breakdown: ComponentCapexBreakdownData | None = None
    boq_packages: tuple[BoqPackageData, ...] | None = None


def validate_finance_config(config: FinanceConfig) -> None:
    """Memvalidasi seluruh parameter masukan FinanceConfig."""
    if not isinstance(config.currency_code, str) or not config.currency_code.strip():
        raise EngineError("invalid_finance_config", "currency_code tidak boleh kosong.")
    if config.tax_model not in ("pre_tax", "after_tax"):
        raise EngineError("invalid_finance_config", f"tax_model tidak dikenal: {config.tax_model}.")
    if config.revenue_mode not in ("avoided_cost", "ppa_generation"):
        raise EngineError("invalid_finance_config", f"revenue_mode tidak dikenal: {config.revenue_mode}.")
    if not math.isfinite(config.discount_rate) or config.discount_rate <= -1.0:
        raise EngineError("invalid_finance_config", "discount_rate harus lebih besar dari -1.0.")

    for name, val in (
        ("general_inflation_rate", config.general_inflation_rate),
        ("tariff_escalation_rate", config.tariff_escalation_rate),
        ("om_escalation_rate", config.om_escalation_rate),
        ("fuel_escalation_rate", config.fuel_escalation_rate),
        ("replacement_escalation_rate", config.replacement_escalation_rate),
    ):
        if not math.isfinite(val) or val <= -1.0:
            raise EngineError("invalid_finance_config", f"{name} harus lebih besar dari -1.0.")

    for name, val in (
        ("electricity_tariff_per_kwh", config.electricity_tariff_per_kwh),
        ("grid_import_tariff_per_kwh", config.grid_import_tariff_per_kwh),
        ("grid_export_tariff_per_kwh", config.grid_export_tariff_per_kwh),
        ("unmet_load_penalty_per_kwh", config.unmet_load_penalty_per_kwh),
        ("pv_capex_per_kwp", config.pv_capex_per_kwp),
        ("bess_capex_per_kwh", config.bess_capex_per_kwh),
        ("biomass_capex_per_kw", config.biomass_capex_per_kw),
        ("diesel_capex_per_kw", config.diesel_capex_per_kw),
        ("bos_and_other_capex", config.bos_and_other_capex),
        ("capital_grant_amount", config.capital_grant_amount),
        ("pv_fixed_om_per_kwp_year", config.pv_fixed_om_per_kwp_year),
        ("bess_fixed_om_per_kwh_year", config.bess_fixed_om_per_kwh_year),
        ("grid_emission_factor_kg_co2e_per_kwh", config.grid_emission_factor_kg_co2e_per_kwh),
        ("viability_irr_margin", config.viability_irr_margin),
    ):
        if not math.isfinite(val) or val < 0.0:
            raise EngineError("invalid_finance_config", f"{name} harus >= 0 dan hingga.")

    for name, opt_val in (
        ("pv_capex", config.pv_capex),
        ("bess_capex", config.bess_capex),
        ("biomass_capex", config.biomass_capex),
        ("diesel_capex", config.diesel_capex),
        ("biomass_fixed_om_override", config.biomass_fixed_om_override),
        ("diesel_fixed_om_override", config.diesel_fixed_om_override),
        ("custom_grid_emission_factor_kg_per_kwh", config.custom_grid_emission_factor_kg_per_kwh),
    ):
        if opt_val is not None and (not math.isfinite(opt_val) or opt_val < 0.0):
            raise EngineError("invalid_finance_config", f"{name} tidak boleh negatif.")

    if config.grid_emission_region is not None and config.grid_emission_region not in ESDM_GRID_EMISSION_FACTORS_KG_PER_KWH:
        raise EngineError(
            "invalid_finance_config",
            f"grid_emission_region tidak dikenal: {config.grid_emission_region}.",
        )
    if not math.isfinite(config.diesel_emission_factor_kg_per_liter) or config.diesel_emission_factor_kg_per_liter < 0.0:
        raise EngineError("invalid_finance_config", "diesel_emission_factor_kg_per_liter tidak boleh negatif.")
    if not math.isfinite(config.biomass_emission_factor_kg_per_kwh) or config.biomass_emission_factor_kg_per_kwh < 0.0:
        raise EngineError("invalid_finance_config", "biomass_emission_factor_kg_per_kwh tidak boleh negatif.")
    if not math.isfinite(config.carbon_price_idr_per_tco2) or config.carbon_price_idr_per_tco2 < 0.0:
        raise EngineError("invalid_finance_config", "carbon_price_idr_per_tco2 tidak boleh negatif.")

    for name, frac in (
        ("capital_grant_fraction", config.capital_grant_fraction),
        ("tax_credit_fraction", config.tax_credit_fraction),
        ("residual_salvage_fraction_of_capex", config.residual_salvage_fraction_of_capex),
        ("corporate_tax_rate", config.corporate_tax_rate),
    ):
        if not math.isfinite(frac) or not (0.0 <= frac < 1.0):
            raise EngineError("invalid_finance_config", f"{name} harus di rentang [0, 1).")

    for name, opt_frac in (
        ("pv_om_fraction_of_capex", config.pv_om_fraction_of_capex),
        ("bess_om_fraction_of_capex", config.bess_om_fraction_of_capex),
    ):
        if opt_frac is not None and (not math.isfinite(opt_frac) or opt_frac < 0.0):
            raise EngineError("invalid_finance_config", f"{name} tidak boleh negatif.")

    for name, life, enabled_flag in (
        ("bess_design_life_years", config.bess_design_life_years, True),
        ("inverter_design_life_years", config.inverter_design_life_years, True),
        ("biomass_overhaul_life_years", config.biomass_overhaul_life_years, True),
        ("diesel_overhaul_life_years", config.diesel_overhaul_life_years, True),
    ):
        if enabled_flag and life is not None and (not math.isfinite(life) or life <= 0.0):
            raise EngineError("invalid_finance_config", f"{name} harus lebih besar dari 0.")

    if config.depreciation_years is not None and (
        isinstance(config.depreciation_years, bool)
        or not isinstance(config.depreciation_years, int)
        or config.depreciation_years <= 0
    ):
        raise EngineError("invalid_finance_config", "depreciation_years harus berupa bilangan bulat positif.")

    if config.finance_mode not in ("simple", "project_finance"):
        raise EngineError("invalid_finance_config", f"finance_mode tidak dikenal: {config.finance_mode}.")
    if not math.isfinite(config.fx_idr_per_usd) or config.fx_idr_per_usd <= 0.0:
        raise EngineError("invalid_finance_config", "fx_idr_per_usd harus > 0.")
    if not math.isfinite(config.fx_jpy_per_usd) or config.fx_jpy_per_usd <= 0.0:
        raise EngineError("invalid_finance_config", "fx_jpy_per_usd harus > 0.")
    if isinstance(config.construction_years, bool) or not (0 <= config.construction_years <= 10):
        raise EngineError("invalid_finance_config", "construction_years harus di rentang 0..10.")
    if config.operation_years is not None and (
        isinstance(config.operation_years, bool) or not (1 <= config.operation_years <= 40)
    ):
        raise EngineError("invalid_finance_config", "operation_years harus di rentang 1..40.")
    if not math.isfinite(config.year_1_ramp_up_fraction) or not (0.0 < config.year_1_ramp_up_fraction <= 1.0):
        raise EngineError("invalid_finance_config", "year_1_ramp_up_fraction harus di rentang (0, 1].")
    for name, val in (
        ("land_and_site_capex", config.land_and_site_capex),
        ("development_and_consultancy_capex", config.development_and_consultancy_capex),
        ("working_capital_months_of_yr1_opex", config.working_capital_months_of_yr1_opex),
        ("debt_interest_rate", config.debt_interest_rate),
    ):
        if not math.isfinite(val) or val < 0.0:
            raise EngineError("invalid_finance_config", f"{name} harus >= 0.")
    for name, frac in (
        ("contingency_fraction_of_epc", config.contingency_fraction_of_epc),
        ("vat_rate", config.vat_rate),
        ("insurance_fraction_of_capex_incl_idc", config.insurance_fraction_of_capex_incl_idc),
        ("reduced_tax_rate", config.reduced_tax_rate),
    ):
        if not math.isfinite(frac) or not (0.0 <= frac < 1.0):
            raise EngineError("invalid_finance_config", f"{name} harus di rentang [0, 1).")
    for name, frac in (
        ("capex_vat_creditable_fraction", config.capex_vat_creditable_fraction),
        ("om_vat_creditable_fraction", config.om_vat_creditable_fraction),
        ("main_equipment_capex_share", config.main_equipment_capex_share),
    ):
        if not math.isfinite(frac) or not (0.0 <= frac <= 1.0):
            raise EngineError("invalid_finance_config", f"{name} harus di rentang [0, 1].")
    if config.fuel_escalation_step_years < 1:
        raise EngineError("invalid_finance_config", "fuel_escalation_step_years harus >= 1.")
    if config.main_equipment_useful_life_years < 1 or config.other_assets_useful_life_years < 1:
        raise EngineError("invalid_finance_config", "Masa manfaat depresiasi harus >= 1 tahun.")

    if config.grant is not None:
        g = config.grant
        if g.program not in ("jcm", "global_south", "nedo", "custom"):
            raise EngineError("invalid_finance_config", f"grant.program tidak dikenal: {g.program}.")
        if g.timing not in ("construction", "reimbursement"):
            raise EngineError("invalid_finance_config", f"grant.timing tidak dikenal: {g.timing}.")
        if g.accounting_mode not in (
            "none",
            "reduce_depreciable_base",
            "deferred_income",
            "income_at_receipt",
        ):
            raise EngineError("invalid_finance_config", f"grant.accounting_mode tidak dikenal: {g.accounting_mode}.")
        for fname, fval in (
            ("grant.target_ratio", g.target_ratio),
            ("grant.eligible_share", g.eligible_share),
            ("grant.max_rate", g.max_rate),
            ("grant.advance_fraction", g.advance_fraction),
        ):
            if not math.isfinite(fval) or not (0.0 <= fval <= 1.0):
                raise EngineError("invalid_finance_config", f"{fname} harus di rentang [0, 1].")
        for fname, fval in (
            ("grant.cap_amount", g.cap_amount),
            ("grant.bridge_loan_interest_rate", g.bridge_loan_interest_rate),
        ):
            if not math.isfinite(fval) or fval < 0.0:
                raise EngineError("invalid_finance_config", f"{fname} harus >= 0.")
        if isinstance(g.reimbursement_years_after_cod, bool) or g.reimbursement_years_after_cod < 0:
            raise EngineError("invalid_finance_config", "grant.reimbursement_years_after_cod harus >= 0.")

    if config.tariff_mode not in ("flat", "pln_tou"):
        raise EngineError("invalid_finance_config", f"tariff_mode tidak dikenal: {config.tariff_mode}.")
    if not math.isfinite(config.wbp_multiplier_k) or config.wbp_multiplier_k <= 0.0:
        raise EngineError("invalid_finance_config", "wbp_multiplier_k harus > 0 dan hingga.")
    for name, opt_val in (
        ("lwbp_tariff_idr_per_kwh", config.lwbp_tariff_idr_per_kwh),
        ("wbp_tariff_idr_per_kwh", config.wbp_tariff_idr_per_kwh),
        ("contracted_power_kva", config.contracted_power_kva),
    ):
        if opt_val is not None and (not math.isfinite(opt_val) or opt_val < 0.0):
            raise EngineError("invalid_finance_config", f"{name} harus >= 0 dan hingga.")
    if not math.isfinite(config.minimum_charge_hours) or config.minimum_charge_hours < 0.0:
        raise EngineError("invalid_finance_config", "minimum_charge_hours harus >= 0 dan hingga.")
    if (
        isinstance(config.wbp_start_hour, bool)
        or isinstance(config.wbp_end_hour, bool)
        or not (0 <= config.wbp_start_hour < config.wbp_end_hour <= 24)
    ):
        raise EngineError(
            "invalid_finance_config",
            "Rentang jam WBP harus memenuhi 0 <= wbp_start_hour < wbp_end_hour <= 24.",
        )


@dataclass(frozen=True)
class YearlyCashFlowRow:
    """Satu baris arus kas tahunan dari Tahun 0 hingga Tahun N."""

    year: int
    served_load_kwh: float
    pv_generation_kwh: float
    biomass_generation_kwh: float
    grid_import_kwh: float
    capex_outflow: float
    gross_revenue_or_savings: float
    export_revenue: float
    om_cost: float
    fuel_and_logistics_cost: float
    grid_import_cost: float
    unmet_load_penalty: float
    replacement_and_overhaul_cost: float
    salvage_inflow: float
    tax_outflow: float
    net_cash_flow: float
    discounted_cash_flow: float
    cumulative_cash_flow: float
    cumulative_discounted_cash_flow: float
    diesel_generation_kwh: float = 0.0
    co2_avoided_tco2: float = 0.0


@dataclass(frozen=True)
class LCOEBreakdown:
    """Rincian kontribusi biaya terhadap LCOE total (dalam mata uang/kWh)."""

    capex_pv: float
    capex_bess: float
    capex_biomass: float
    capex_bos: float
    om: float
    fuel_and_logistics: float
    replacement_and_overhaul: float
    grid_import: float
    unmet_load_penalty: float
    tax_net_credit: float
    salvage_credit: float
    export_credit: float
    capex_diesel: float = 0.0
    capex_electrical: float = 0.0

    @property
    def total(self) -> float:
        """Jumlah seluruh pos rincian LCOE."""
        return (
            self.capex_pv
            + self.capex_bess
            + self.capex_biomass
            + self.capex_diesel
            + self.capex_electrical
            + self.capex_bos
            + self.om
            + self.fuel_and_logistics
            + self.replacement_and_overhaul
            + self.grid_import
            + self.unmet_load_penalty
            + self.tax_net_credit
            + self.salvage_credit
            + self.export_credit
        )


@dataclass(frozen=True)
class EmissionsSummary:
    """Ringkasan emisi CO2e sepanjang umur proyek dibandingkan jaringan listrik baseline."""

    grid_emission_factor_kg_co2e_per_kwh: float
    baseline_grid_emissions_kg_co2e: float
    project_emissions_kg_co2e: float
    avoided_emissions_kg_co2e: float
    avoided_emissions_tons_co2e: float
    grid_emission_region: str = "custom"
    baseline_emissions_tco2: float = 0.0
    project_emissions_tco2: float = 0.0
    annual_co2_avoided_tco2_yr1: float = 0.0
    lifetime_co2_avoided_tco2: float = 0.0
    emissions_reduction_pct: float = 0.0
    equivalent_trees_per_year: float = 0.0
    carbon_value_idr: float = 0.0


@dataclass(frozen=True)
class FinanceSummary:
    """Ringkasan metrik keuangan dan kelayakan proyek."""

    currency_code: str
    tax_model: TaxModel
    revenue_mode: RevenueMode
    project_lifetime_years: int
    discount_rate: float
    gross_capex: float
    capital_grant: float
    net_capex: float
    total_npc: float
    lcoe: float
    npv: float
    irr: float | None
    irr_status: IRRStatus
    simple_payback_years: float | None
    simple_payback_status: PaybackStatus
    discounted_payback_years: float | None
    discounted_payback_status: PaybackStatus
    viability_status: ViabilityStatus
    total_discounted_energy_kwh: float
    total_undiscounted_revenue: float
    total_undiscounted_opex_and_fuel: float
    total_undiscounted_replacements: float
    total_salvage_value: float
    electrical_capex_panel: float = 0.0
    electrical_capex_transformer: float = 0.0
    electrical_capex_cable: float = 0.0
    total_electrical_capex: float = 0.0
    total_electrical_om_annual: float = 0.0


@dataclass(frozen=True)
class TariffBreakdown:
    """Rincian biaya listrik PLN (WBP vs LWBP) dan Rekening Minimum pada Tahun 1."""

    tariff_mode: TariffMode
    lwbp_tariff_idr_per_kwh: float
    wbp_tariff_idr_per_kwh: float
    wbp_multiplier_k: float
    wbp_start_hour: int
    wbp_end_hour: int
    apply_minimum_charge: bool
    contracted_power_kva: float | None
    minimum_charge_hours: float
    baseline_wbp_cost_idr: float
    baseline_lwbp_cost_idr: float
    baseline_total_cost_idr: float
    hybrid_wbp_cost_idr: float
    hybrid_lwbp_cost_idr: float
    hybrid_rm_penalty_idr: float
    hybrid_total_cost_idr: float
    wbp_savings_idr: float
    lwbp_savings_idr: float
    total_annual_savings_idr: float
    wbp_import_reduction_pct: float


def _resolve_pln_tariff_rates(fc: FinanceConfig) -> tuple[float, float]:
    lwbp = (
        float(fc.lwbp_tariff_idr_per_kwh)
        if fc.lwbp_tariff_idr_per_kwh is not None
        else float(fc.grid_import_tariff_per_kwh)
    )
    wbp = (
        float(fc.wbp_tariff_idr_per_kwh)
        if fc.wbp_tariff_idr_per_kwh is not None
        else lwbp * float(fc.wbp_multiplier_k)
    )
    return lwbp, wbp


def _compute_pln_monthly_and_breakdown(
    load_kw: np.ndarray,
    grid_import_kw: np.ndarray,
    time_config: TimeConfig,
    finance_config: FinanceConfig,
) -> tuple[TariffBreakdown, tuple[float, ...], float]:
    validate_finance_config(finance_config)
    fc = finance_config
    h = time_config.step_hours
    hod = np.floor(time_config.hour_of_day()).astype(np.int64)
    month_idx = time_config.month_indices()

    if fc.tariff_mode == "flat":
        lwbp = float(fc.grid_import_tariff_per_kwh)
        wbp = lwbp
        is_wbp = np.zeros_like(hod, dtype=bool)
    else:
        lwbp, wbp = _resolve_pln_tariff_rates(fc)
        is_wbp = (hod >= fc.wbp_start_hour) & (hod < fc.wbp_end_hour)

    grid_price = np.where(is_wbp, wbp, lwbp)
    load_arr = np.asarray(load_kw, dtype=np.float64)
    imp_arr = np.asarray(grid_import_kw, dtype=np.float64)

    rm_active = bool(
        fc.apply_minimum_charge
        and fc.contracted_power_kva is not None
        and fc.contracted_power_kva > 0.0
    )
    rm_monthly = (
        float(fc.minimum_charge_hours) * float(fc.contracted_power_kva or 0.0) * lwbp
        if rm_active
        else 0.0
    )

    base_wbp_cost = 0.0
    base_lwbp_cost = 0.0
    base_total_cost = 0.0
    hyb_wbp_cost = 0.0
    hyb_lwbp_cost = 0.0
    hyb_rm_penalty = 0.0
    hyb_total_cost = 0.0
    monthly_hyb_energy: list[float] = []

    for m in range(1, 13):
        m_mask = month_idx == m
        m_wbp = m_mask & is_wbp
        m_lwbp = m_mask & (~is_wbp)

        b_wbp_m = float(np.sum(load_arr[m_wbp] * h * grid_price[m_wbp]))
        b_lwbp_m = float(np.sum(load_arr[m_lwbp] * h * grid_price[m_lwbp]))
        b_energy_m = b_wbp_m + b_lwbp_m
        b_bill_m = max(b_energy_m, rm_monthly) if rm_active else b_energy_m

        h_wbp_m = float(np.sum(imp_arr[m_wbp] * h * grid_price[m_wbp]))
        h_lwbp_m = float(np.sum(imp_arr[m_lwbp] * h * grid_price[m_lwbp]))
        h_energy_m = h_wbp_m + h_lwbp_m
        rm_pen_m = max(rm_monthly - h_energy_m, 0.0) if rm_active else 0.0
        h_bill_m = h_energy_m + rm_pen_m

        base_wbp_cost += b_wbp_m
        base_lwbp_cost += b_lwbp_m
        base_total_cost += b_bill_m
        hyb_wbp_cost += h_wbp_m
        hyb_lwbp_cost += h_lwbp_m
        hyb_rm_penalty += rm_pen_m
        hyb_total_cost += h_bill_m
        monthly_hyb_energy.append(h_energy_m)

    base_wbp_kwh = float(np.sum(load_arr[is_wbp]) * h)
    hyb_wbp_kwh = float(np.sum(imp_arr[is_wbp]) * h)
    wbp_reduction_pct = (
        ((base_wbp_kwh - hyb_wbp_kwh) / base_wbp_kwh) * 100.0
        if base_wbp_kwh > 1e-12
        else 0.0
    )

    breakdown = TariffBreakdown(
        tariff_mode=fc.tariff_mode,
        lwbp_tariff_idr_per_kwh=lwbp,
        wbp_tariff_idr_per_kwh=wbp,
        wbp_multiplier_k=float(fc.wbp_multiplier_k),
        wbp_start_hour=int(fc.wbp_start_hour),
        wbp_end_hour=int(fc.wbp_end_hour),
        apply_minimum_charge=rm_active,
        contracted_power_kva=fc.contracted_power_kva,
        minimum_charge_hours=float(fc.minimum_charge_hours),
        baseline_wbp_cost_idr=base_wbp_cost,
        baseline_lwbp_cost_idr=base_lwbp_cost,
        baseline_total_cost_idr=base_total_cost,
        hybrid_wbp_cost_idr=hyb_wbp_cost,
        hybrid_lwbp_cost_idr=hyb_lwbp_cost,
        hybrid_rm_penalty_idr=hyb_rm_penalty,
        hybrid_total_cost_idr=hyb_total_cost,
        wbp_savings_idr=base_wbp_cost - hyb_wbp_cost,
        lwbp_savings_idr=base_lwbp_cost - hyb_lwbp_cost,
        total_annual_savings_idr=base_total_cost - hyb_total_cost,
        wbp_import_reduction_pct=wbp_reduction_pct,
    )
    return breakdown, tuple(monthly_hyb_energy), rm_monthly


def compute_pln_tariff_breakdown(
    load_kw: np.ndarray,
    grid_import_kw: np.ndarray,
    time_config: TimeConfig,
    finance_config: FinanceConfig,
) -> TariffBreakdown:
    """Menghitung rincian biaya listrik PLN (WBP vs LWBP) dan Rekening Minimum dari profil 8760 jam."""
    breakdown, _, _ = _compute_pln_monthly_and_breakdown(
        load_kw=load_kw,
        grid_import_kw=grid_import_kw,
        time_config=time_config,
        finance_config=finance_config,
    )
    return breakdown


@dataclass(frozen=True)
class FinanceResult:
    """Keluaran lengkap analisis keuangan, LCOE breakdown, emisi, dan jadwal arus kas."""

    summary: FinanceSummary
    lcoe_breakdown: LCOEBreakdown
    emissions: EmissionsSummary
    schedule: tuple[YearlyCashFlowRow, ...]
    project_finance: ProjectFinanceResult | None = None
    tariff_breakdown: TariffBreakdown | None = None

    def to_summary_dict(self) -> dict[str, Any]:
        """Mengembalikan ringkasan keuangan, LCOE breakdown, dan emisi siap JSON."""
        out: dict[str, Any] = {
            "finance_summary": asdict(self.summary),
            "lcoe_breakdown": asdict(self.lcoe_breakdown),
            "emissions_summary": asdict(self.emissions),
            "cashflow_schedule": [asdict(row) for row in self.schedule],
        }
        if self.tariff_breakdown is not None:
            out["tariff_breakdown"] = asdict(self.tariff_breakdown)
        if self.project_finance is not None:
            out["project_finance_summary"] = asdict(self.project_finance.summary)
            out["income_statement_schedule"] = [asdict(r) for r in self.project_finance.income_statement_schedule]
            out["debt_schedule"] = [asdict(r) for r in self.project_finance.debt_schedule]
            out["equity_cashflow_schedule"] = [asdict(r) for r in self.project_finance.equity_cashflow_schedule]
            out["subsidy_sensitivity"] = [asdict(s) for s in self.project_finance.subsidy_sensitivity]
            out["driver_sensitivity"] = [asdict(d) for d in self.project_finance.driver_sensitivity]
        return out


def _resolve_component_capex(
    finance_config: FinanceConfig,
    pv_capacity_kwp: float,
    bess_capacity_kwh: float,
    biomass_capacity_kw: float,
    diesel_capacity_kw: float,
) -> tuple[float, float, float, float, float]:
    pv_cap = (
        (
            float(finance_config.pv_capex)
            if finance_config.pv_capex is not None
            else pv_capacity_kwp * finance_config.pv_capex_per_kwp
        )
        if pv_capacity_kwp > 0.0
        else 0.0
    )
    bess_cap = (
        (
            float(finance_config.bess_capex)
            if finance_config.bess_capex is not None
            else bess_capacity_kwh * finance_config.bess_capex_per_kwh
        )
        if bess_capacity_kwh > 0.0
        else 0.0
    )
    bio_cap = (
        (
            float(finance_config.biomass_capex)
            if finance_config.biomass_capex is not None
            else biomass_capacity_kw * finance_config.biomass_capex_per_kw
        )
        if biomass_capacity_kw > 0.0
        else 0.0
    )
    diesel_cap = (
        (
            float(finance_config.diesel_capex)
            if finance_config.diesel_capex is not None
            else diesel_capacity_kw * finance_config.diesel_capex_per_kw
        )
        if diesel_capacity_kw > 0.0
        else 0.0
    )
    bos_cap = float(finance_config.bos_and_other_capex)
    return pv_cap, bess_cap, bio_cap, diesel_cap, bos_cap


def _event_design_life(event_type: str, fc: FinanceConfig) -> float | None:
    if event_type == "bess_replacement":
        return fc.bess_design_life_years
    if event_type == "inverter_replacement":
        return fc.inverter_design_life_years
    if event_type == "biomass_overhaul":
        return fc.biomass_overhaul_life_years
    if event_type == "diesel_overhaul":
        return fc.diesel_overhaul_life_years
    return None


def run_financial_analysis_from_yearly(
    yearly: tuple[YearlyTechnicalResult, ...] | list[YearlyTechnicalResult],
    finance_config: FinanceConfig,
    pv_capacity_kwp: float = 0.0,
    bess_capacity_kwh: float = 0.0,
    biomass_capacity_kw: float = 0.0,
    diesel_capacity_kw: float = 0.0,
    electrical_capex_panel: float = 0.0,
    electrical_capex_transformer: float = 0.0,
    electrical_capex_cable: float = 0.0,
    electrical_om_annual: float = 0.0,
    tariff_breakdown: TariffBreakdown | None = None,
    monthly_hybrid_energy_costs: tuple[float, ...] | None = None,
    rm_monthly: float = 0.0,
    bess_power_kw: float = 0.0,
    capex_sensitivity_mode: CapexSensitivityMode = "scale_with_capex",
) -> FinanceResult:
    """Menjalankan analisis arus kas, NPC, LCOE, IRR, payback, dan emisi dari hasil tahunan."""
    validate_finance_config(finance_config)
    if not yearly:
        raise EngineError("invalid_finance_config", "Daftar hasil tahunan tidak boleh kosong.")
    for ename, eval_num in (
        ("electrical_capex_panel", electrical_capex_panel),
        ("electrical_capex_transformer", electrical_capex_transformer),
        ("electrical_capex_cable", electrical_capex_cable),
        ("electrical_om_annual", electrical_om_annual),
    ):
        if not math.isfinite(eval_num) or eval_num < 0.0:
            raise EngineError("invalid_finance_config", f"{ename} harus >= 0 dan hingga.")

    fc = finance_config
    n_years = len(yearly)
    sld_electrical_capex = electrical_capex_panel + electrical_capex_transformer + electrical_capex_cable
    epc_other_capex = 0.0
    non_epc_override: float | None = None
    if fc.capex_input_mode in ("component_breakdown", "boq_upload"):
        capex_res = calculate_capex(
            capex_input_mode=fc.capex_input_mode,
            pv_kwp=pv_capacity_kwp,
            bess_kwh=bess_capacity_kwh,
            bess_kw=bess_power_kw,
            biomass_kwe=biomass_capacity_kw,
            diesel_kwe=diesel_capacity_kw,
            electrical_bos_capex=sld_electrical_capex,
            bos_and_other_capex=fc.bos_and_other_capex,
            land_and_site_capex=fc.land_and_site_capex,
            development_and_consultancy_capex=fc.development_and_consultancy_capex,
            fx_idr_per_usd=fc.fx_idr_per_usd,
            fx_jpy_to_idr=fc.fx_jpy_to_idr,
            contingency_fraction_of_epc=fc.contingency_fraction_of_epc,
            vat_rate=fc.vat_rate,
            capex_vat_creditable_fraction=fc.capex_vat_creditable_fraction,
            component_breakdown=fc.component_capex_breakdown,
            boq_packages=fc.boq_packages,
        )
        pv_capex = capex_res.category_totals_idr["pv"]
        bess_capex = capex_res.category_totals_idr["bess"]
        bio_capex = capex_res.category_totals_idr["biomass"]
        diesel_capex = capex_res.category_totals_idr["diesel"]
        total_electrical_capex = capex_res.category_totals_idr["electrical_bos"]
        epc_other_capex = (
            capex_res.category_totals_idr["ems_scada"]
            + capex_res.category_totals_idr["civil_work"]
            + capex_res.category_totals_idr["indirect_epc"]
        )
        non_epc_override = capex_res.non_epc_subtotal_idr
        gross_capex = capex_res.total_capex_pre_idc_idr
        bos_capex = (
            epc_other_capex
            + capex_res.non_epc_subtotal_idr
            + capex_res.contingency_idr
            + capex_res.non_recoverable_vat_idr
        )
    else:
        pv_capex, bess_capex, bio_capex, diesel_capex, bos_capex = _resolve_component_capex(
            fc,
            pv_capacity_kwp,
            bess_capacity_kwh,
            biomass_capacity_kw,
            diesel_capacity_kw,
        )
        total_electrical_capex = sld_electrical_capex
        gross_capex = pv_capex + bess_capex + bio_capex + diesel_capex + total_electrical_capex + bos_capex
    grant_total = min(
        fc.capital_grant_amount + gross_capex * fc.capital_grant_fraction,
        gross_capex,
    )
    net_capex = gross_capex - grant_total
    net_capex_factor = (net_capex / gross_capex) if gross_capex > 0.0 else 1.0

    pv_base_om = (
        (
            pv_capex * fc.pv_om_fraction_of_capex
            if fc.pv_om_fraction_of_capex is not None
            else pv_capacity_kwp * fc.pv_fixed_om_per_kwp_year
        )
        if pv_capacity_kwp > 0.0
        else 0.0
    )
    bess_base_om = (
        (
            bess_capex * fc.bess_om_fraction_of_capex
            if fc.bess_om_fraction_of_capex is not None
            else bess_capacity_kwh * fc.bess_fixed_om_per_kwh_year
        )
        if bess_capacity_kwh > 0.0
        else 0.0
    )

    dep_years = fc.depreciation_years if fc.depreciation_years is not None else min(n_years, 10)
    annual_dep = (net_capex / dep_years) if (fc.tax_model == "after_tax" and dep_years > 0) else 0.0

    schedule: list[YearlyCashFlowRow] = []
    cash_flows: list[float] = [-net_capex]
    discounted_cfs: list[float] = [-net_capex]

    cum_cf = -net_capex
    cum_dcf = -net_capex
    schedule.append(
        YearlyCashFlowRow(
            year=0,
            served_load_kwh=0.0,
            pv_generation_kwh=0.0,
            biomass_generation_kwh=0.0,
            grid_import_kwh=0.0,
            capex_outflow=net_capex,
            gross_revenue_or_savings=0.0,
            export_revenue=0.0,
            om_cost=0.0,
            fuel_and_logistics_cost=0.0,
            grid_import_cost=0.0,
            unmet_load_penalty=0.0,
            replacement_and_overhaul_cost=0.0,
            salvage_inflow=0.0,
            tax_outflow=0.0,
            net_cash_flow=-net_capex,
            discounted_cash_flow=-net_capex,
            cumulative_cash_flow=cum_cf,
            cumulative_discounted_cash_flow=cum_dcf,
            diesel_generation_kwh=0.0,
        )
    )

    pv_om_total = 0.0
    pv_fuel_total = 0.0
    pv_repl_total = 0.0
    pv_grid_imp_total = 0.0
    pv_unmet_total = 0.0
    pv_tax_total = 0.0
    pv_export_total = 0.0
    pv_salvage_total = 0.0
    pv_energy_denom = 0.0

    undiscounted_rev = 0.0
    undiscounted_opex_fuel = 0.0
    undiscounted_repl = 0.0
    total_salvage_value = 0.0

    baseline_emissions_kg = 0.0
    project_emissions_kg = 0.0

    salvage_from_replacements = 0.0
    for row in yearly:
        y = row.year
        repl_esc = (1.0 + fc.replacement_escalation_rate) ** (y - 1)
        for ev in row.lifecycle_events:
            life = _event_design_life(ev.event_type, fc)
            if life is not None:
                remaining = life - (n_years - y)
                if remaining > 0.0:
                    salvage_from_replacements += (ev.cost_amount * repl_esc) * (remaining / life)

    residual_salvage = fc.residual_salvage_fraction_of_capex * gross_capex

    y1_imp_kwh = max(yearly[0].grid_import_kwh, 0.0)
    y1_self_kwh = max(yearly[0].served_load_kwh - yearly[0].grid_import_kwh, 0.0)
    tou_active = fc.tariff_mode == "pln_tou" and tariff_breakdown is not None

    eff_tariff_esc_rate = (
        fc.tariff_escalation_pct_per_year / 100.0 if fc.enable_multi_year_degradation else fc.tariff_escalation_rate
    )
    eff_om_esc_rate = (
        fc.om_escalation_pct_per_year / 100.0 if fc.enable_multi_year_degradation else fc.om_escalation_rate
    )
    eff_fuel_esc_rate = (
        fc.fuel_escalation_pct_per_year / 100.0 if fc.enable_multi_year_degradation else fc.fuel_escalation_rate
    )

    if fc.custom_grid_emission_factor_kg_per_kwh is not None:
        ef_grid = fc.custom_grid_emission_factor_kg_per_kwh
        resolved_region = fc.grid_emission_region or "custom"
    elif fc.grid_emission_region is not None:
        ef_grid = ESDM_GRID_EMISSION_FACTORS_KG_PER_KWH[fc.grid_emission_region]
        resolved_region = fc.grid_emission_region
    else:
        ef_grid = fc.grid_emission_factor_kg_co2e_per_kwh
        resolved_region = "custom"

    yr1_avoided_tco2 = 0.0

    for row in yearly:
        y = row.year
        tariff_esc = (1.0 + eff_tariff_esc_rate) ** (y - 1)
        om_esc = (1.0 + eff_om_esc_rate) ** (y - 1)
        fuel_esc = (1.0 + eff_fuel_esc_rate) ** (y - 1)
        repl_esc = (1.0 + fc.replacement_escalation_rate) ** (y - 1)
        disc_factor = 1.0 / ((1.0 + fc.discount_rate) ** y)

        if tou_active and tariff_breakdown is not None:
            self_served_kwh = max(row.served_load_kwh - row.grid_import_kwh, 0.0)
            self_ratio = (self_served_kwh / y1_self_kwh) if y1_self_kwh > 1e-9 else 0.0
            imp_ratio = (row.grid_import_kwh / y1_imp_kwh) if y1_imp_kwh > 1e-9 else 0.0
            if fc.revenue_mode == "avoided_cost":
                base_energy_y1 = tariff_breakdown.baseline_wbp_cost_idr + tariff_breakdown.baseline_lwbp_cost_idr
                hyb_energy_y1 = tariff_breakdown.hybrid_wbp_cost_idr + tariff_breakdown.hybrid_lwbp_cost_idr
                avoided_y1 = max(base_energy_y1 - hyb_energy_y1, 0.0)
                gross_rev = avoided_y1 * self_ratio * tariff_esc
            else:
                gross_rev = row.served_load_kwh * fc.electricity_tariff_per_kwh * tariff_esc

            if monthly_hybrid_energy_costs is not None and rm_monthly > 0.0:
                hyb_bill_y = sum(max(m_cost * imp_ratio, rm_monthly) for m_cost in monthly_hybrid_energy_costs)
            else:
                hyb_bill_y = (
                    (tariff_breakdown.hybrid_wbp_cost_idr + tariff_breakdown.hybrid_lwbp_cost_idr) * imp_ratio
                )
            grid_imp_cost = hyb_bill_y * tariff_esc
        else:
            if fc.revenue_mode == "avoided_cost":
                self_served_kwh = max(row.served_load_kwh - row.grid_import_kwh, 0.0)
                gross_rev = self_served_kwh * fc.electricity_tariff_per_kwh * tariff_esc
            else:
                gross_rev = row.served_load_kwh * fc.electricity_tariff_per_kwh * tariff_esc
            grid_imp_cost = row.grid_import_kwh * fc.grid_import_tariff_per_kwh * tariff_esc

        export_rev = row.grid_export_kwh * fc.grid_export_tariff_per_kwh * tariff_esc
        unmet_pen = row.unmet_load_kwh * fc.unmet_load_penalty_per_kwh * tariff_esc

        bio_fix = (
            (
                fc.biomass_fixed_om_override
                if fc.biomass_fixed_om_override is not None
                else row.biomass_fixed_om_cost
            )
            if biomass_capacity_kw > 0.0
            else 0.0
        )
        diesel_fix = (
            (
                fc.diesel_fixed_om_override
                if fc.diesel_fixed_om_override is not None
                else row.diesel_fixed_om_cost
            )
            if diesel_capacity_kw > 0.0
            else 0.0
        )
        om_cost = (
            pv_base_om
            + bess_base_om
            + bio_fix
            + row.biomass_variable_om_cost
            + row.biomass_startup_cost
            + diesel_fix
            + row.diesel_variable_om_cost
            + row.diesel_startup_cost
            + electrical_om_annual
        ) * om_esc
        fuel_cost = (row.biomass_fuel_cost + row.biomass_logistics_cost + row.diesel_fuel_cost) * fuel_esc
        repl_cost = sum(ev.cost_amount for ev in row.lifecycle_events) * repl_esc

        salvage_inflow = (salvage_from_replacements + residual_salvage) if y == n_years else 0.0

        tax_out = 0.0
        if fc.tax_model == "after_tax":
            dep_y = annual_dep if y <= dep_years else 0.0
            ebitda_y = gross_rev + export_rev - om_cost - fuel_cost - grid_imp_cost - unmet_pen
            taxable_y = max(ebitda_y - dep_y, 0.0)
            tax_out = taxable_y * fc.corporate_tax_rate
            if y == 1 and fc.tax_credit_fraction > 0.0:
                tax_out -= net_capex * fc.tax_credit_fraction

        net_cf = (
            gross_rev
            + export_rev
            + salvage_inflow
            - om_cost
            - fuel_cost
            - grid_imp_cost
            - unmet_pen
            - repl_cost
            - tax_out
        )
        dcf = net_cf * disc_factor
        cum_cf += net_cf
        cum_dcf += dcf

        cash_flows.append(net_cf)
        discounted_cfs.append(dcf)

        pv_om_total += om_cost * disc_factor
        pv_fuel_total += fuel_cost * disc_factor
        pv_repl_total += repl_cost * disc_factor
        pv_grid_imp_total += grid_imp_cost * disc_factor
        pv_unmet_total += unmet_pen * disc_factor
        pv_tax_total += tax_out * disc_factor
        pv_export_total += export_rev * disc_factor
        pv_salvage_total += salvage_inflow * disc_factor
        pv_energy_denom += row.served_load_kwh * disc_factor

        undiscounted_rev += gross_rev + export_rev
        undiscounted_opex_fuel += om_cost + fuel_cost + grid_imp_cost
        undiscounted_repl += repl_cost
        total_salvage_value += salvage_inflow

        base_y_kg = row.served_load_kwh * ef_grid
        diesel_y_kg = (
            row.diesel_fuel_liters * fc.diesel_emission_factor_kg_per_liter
            if row.diesel_fuel_liters > 0.0
            else row.diesel_co2e_kg
        )
        bio_y_kg = (
            row.biomass_generation_kwh * fc.biomass_emission_factor_kg_per_kwh
            if fc.biomass_emission_factor_kg_per_kwh > 0.0
            else row.biomass_co2e_kg
        )
        proj_y_kg = row.grid_import_kwh * ef_grid + bio_y_kg + diesel_y_kg
        avoided_y_tco2 = (base_y_kg - proj_y_kg) / 1000.0
        if y == 1:
            yr1_avoided_tco2 = avoided_y_tco2
        baseline_emissions_kg += base_y_kg
        project_emissions_kg += proj_y_kg

        schedule.append(
            YearlyCashFlowRow(
                year=y,
                served_load_kwh=row.served_load_kwh,
                pv_generation_kwh=row.pv_generation_kwh,
                biomass_generation_kwh=row.biomass_generation_kwh,
                grid_import_kwh=row.grid_import_kwh,
                capex_outflow=0.0,
                gross_revenue_or_savings=gross_rev,
                export_revenue=export_rev,
                om_cost=om_cost,
                fuel_and_logistics_cost=fuel_cost,
                grid_import_cost=grid_imp_cost,
                unmet_load_penalty=unmet_pen,
                replacement_and_overhaul_cost=repl_cost,
                salvage_inflow=salvage_inflow,
                tax_outflow=tax_out,
                net_cash_flow=net_cf,
                discounted_cash_flow=dcf,
                cumulative_cash_flow=cum_cf,
                cumulative_discounted_cash_flow=cum_dcf,
                diesel_generation_kwh=row.diesel_generation_kwh,
                co2_avoided_tco2=avoided_y_tco2,
            )
        )

    total_npc = (
        net_capex
        + pv_om_total
        + pv_fuel_total
        + pv_repl_total
        + pv_grid_imp_total
        + pv_unmet_total
        + pv_tax_total
        - pv_salvage_total
        - pv_export_total
    )

    if pv_energy_denom > 0.0:
        lcoe = total_npc / pv_energy_denom
        breakdown = LCOEBreakdown(
            capex_pv=(pv_capex * net_capex_factor) / pv_energy_denom,
            capex_bess=(bess_capex * net_capex_factor) / pv_energy_denom,
            capex_biomass=(bio_capex * net_capex_factor) / pv_energy_denom,
            capex_bos=(bos_capex * net_capex_factor) / pv_energy_denom,
            om=pv_om_total / pv_energy_denom,
            fuel_and_logistics=pv_fuel_total / pv_energy_denom,
            replacement_and_overhaul=pv_repl_total / pv_energy_denom,
            grid_import=pv_grid_imp_total / pv_energy_denom,
            unmet_load_penalty=pv_unmet_total / pv_energy_denom,
            tax_net_credit=pv_tax_total / pv_energy_denom,
            salvage_credit=-pv_salvage_total / pv_energy_denom,
            export_credit=-pv_export_total / pv_energy_denom,
            capex_diesel=(diesel_capex * net_capex_factor) / pv_energy_denom,
            capex_electrical=(total_electrical_capex * net_capex_factor) / pv_energy_denom,
        )
    else:
        lcoe = 0.0
        breakdown = LCOEBreakdown(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0)

    npv_val = cum_dcf
    irr_val, irr_status = (None, "no_sign_change") if net_capex <= 0.0 else compute_irr(cash_flows)
    spb_val, spb_status = compute_simple_payback(cash_flows)
    dpb_val, dpb_status = compute_discounted_payback(discounted_cfs)

    if npv_val > 0.0 and irr_val is not None and irr_val >= fc.discount_rate + fc.viability_irr_margin:
        viability: ViabilityStatus = "viable"
    elif npv_val >= 0.0 and (irr_val is None or irr_val >= fc.discount_rate):
        viability = "marginal"
    else:
        viability = "unviable"

    avoided_kg = baseline_emissions_kg - project_emissions_kg
    avoided_tco2 = avoided_kg / 1000.0
    red_pct = (avoided_kg / baseline_emissions_kg * 100.0) if baseline_emissions_kg > 0.0 else 0.0
    trees_yr = round((yr1_avoided_tco2 * 1000.0) / 21.0, 1)
    emissions = EmissionsSummary(
        grid_emission_factor_kg_co2e_per_kwh=ef_grid,
        baseline_grid_emissions_kg_co2e=baseline_emissions_kg,
        project_emissions_kg_co2e=project_emissions_kg,
        avoided_emissions_kg_co2e=avoided_kg,
        avoided_emissions_tons_co2e=avoided_tco2,
        grid_emission_region=resolved_region,
        baseline_emissions_tco2=baseline_emissions_kg / 1000.0,
        project_emissions_tco2=project_emissions_kg / 1000.0,
        annual_co2_avoided_tco2_yr1=yr1_avoided_tco2,
        lifetime_co2_avoided_tco2=avoided_tco2,
        emissions_reduction_pct=red_pct,
        equivalent_trees_per_year=trees_yr,
        carbon_value_idr=avoided_tco2 * fc.carbon_price_idr_per_tco2,
    )

    summary = FinanceSummary(
        currency_code=fc.currency_code,
        tax_model=fc.tax_model,
        revenue_mode=fc.revenue_mode,
        project_lifetime_years=n_years,
        discount_rate=fc.discount_rate,
        gross_capex=gross_capex,
        capital_grant=grant_total,
        net_capex=net_capex,
        total_npc=total_npc,
        lcoe=lcoe,
        npv=npv_val,
        irr=irr_val,
        irr_status=irr_status,
        simple_payback_years=spb_val,
        simple_payback_status=spb_status,
        discounted_payback_years=dpb_val,
        discounted_payback_status=dpb_status,
        viability_status=viability,
        total_discounted_energy_kwh=pv_energy_denom,
        total_undiscounted_revenue=undiscounted_rev,
        total_undiscounted_opex_and_fuel=undiscounted_opex_fuel,
        total_undiscounted_replacements=undiscounted_repl,
        total_salvage_value=total_salvage_value,
        electrical_capex_panel=electrical_capex_panel,
        electrical_capex_transformer=electrical_capex_transformer,
        electrical_capex_cable=electrical_capex_cable,
        total_electrical_capex=total_electrical_capex,
        total_electrical_om_annual=electrical_om_annual,
    )

    project_finance_res: ProjectFinanceResult | None = None
    if fc.finance_mode == "project_finance":
        project_finance_res = run_project_finance_analysis(
            yearly=yearly,
            finance_config=fc,
            pv_capex=pv_capex,
            bess_capex=bess_capex,
            biomass_capex=bio_capex,
            diesel_capex=diesel_capex,
            pv_base_om=pv_base_om,
            bess_base_om=bess_base_om,
            electrical_capex=total_electrical_capex,
            electrical_om_annual=electrical_om_annual,
            epc_other_capex=epc_other_capex,
            land_and_site_capex_override=non_epc_override,
            development_and_consultancy_capex_override=(0.0 if non_epc_override is not None else None),
            bos_and_other_capex_override=(0.0 if non_epc_override is not None else None),
            capex_sensitivity_mode=capex_sensitivity_mode,
        )

    return FinanceResult(
        summary=summary,
        lcoe_breakdown=breakdown,
        emissions=emissions,
        schedule=tuple(schedule),
        project_finance=project_finance_res,
        tariff_breakdown=tariff_breakdown if fc.tariff_mode == "pln_tou" else None,
    )


def _extract_electrical_financials(sim_result: Any) -> tuple[float, float, float, float]:
    """Mengambil CAPEX dan O&M kelistrikan dari SimulationResult jika mode sld_detail aktif."""
    if getattr(sim_result.config, "topology_mode", "simple") != "sld_detail":
        return 0.0, 0.0, 0.0, 0.0
    elec_sum = getattr(sim_result, "electrical_summary", None)
    if not isinstance(elec_sum, dict):
        return 0.0, 0.0, 0.0, 0.0
    sched = elec_sum.get("equipment_schedule") or {}
    return (
        float(sched.get("electrical_capex_panel", 0.0)),
        float(sched.get("electrical_capex_transformer", 0.0)),
        float(sched.get("electrical_capex_cable", 0.0)),
        float(sched.get("total_electrical_om_annual", 0.0)),
    )


def run_financial_analysis(
    lifetime_result: LifetimeSimulationResult,
    finance_config: FinanceConfig,
    capex_sensitivity_mode: CapexSensitivityMode = "scale_with_capex",
) -> FinanceResult:
    """Menjalankan analisis keuangan dan emisi langsung dari hasil simulasi multi-tahun."""
    sim_cfg = lifetime_result.year_1_result.config
    pv_kwp = (
        sim_cfg.pv.capacity_kwp
        if isinstance(sim_cfg.pv, PVWattsConfig)
        else sim_cfg.pv.effective_dc_capacity_kwp
    )
    bess_kwh = sim_cfg.bess.nominal_capacity_kwh if sim_cfg.bess is not None else 0.0
    bess_kw = (
        max(sim_cfg.bess.rated_max_charge_kw, sim_cfg.bess.rated_max_discharge_kw)
        if sim_cfg.bess is not None
        else 0.0
    )
    bio_kw = sim_cfg.biomass.rated_capacity_kw if sim_cfg.biomass is not None else 0.0
    diesel_kw = sim_cfg.diesel.rated_capacity_kw if sim_cfg.diesel is not None else 0.0
    e_panel, e_trafo, e_cable, e_om = _extract_electrical_financials(lifetime_result.year_1_result)
    tariff_breakdown: TariffBreakdown | None = None
    monthly_hyb_energy: tuple[float, ...] | None = None
    rm_monthly = 0.0
    if finance_config.tariff_mode == "pln_tou":
        y1 = lifetime_result.year_1_result
        tariff_breakdown, monthly_hyb_energy, rm_monthly = _compute_pln_monthly_and_breakdown(
            load_kw=y1.balance.load_kw,
            grid_import_kw=y1.balance.grid_import_kw,
            time_config=y1.config.time_config,
            finance_config=finance_config,
        )
    return run_financial_analysis_from_yearly(
        yearly=lifetime_result.yearly,
        finance_config=finance_config,
        pv_capacity_kwp=pv_kwp,
        bess_capacity_kwh=bess_kwh,
        biomass_capacity_kw=bio_kw,
        diesel_capacity_kw=diesel_kw,
        electrical_capex_panel=e_panel,
        electrical_capex_transformer=e_trafo,
        electrical_capex_cable=e_cable,
        electrical_om_annual=e_om,
        tariff_breakdown=tariff_breakdown,
        monthly_hybrid_energy_costs=monthly_hyb_energy,
        rm_monthly=rm_monthly,
        bess_power_kw=bess_kw,
        capex_sensitivity_mode=capex_sensitivity_mode,
    )


def resolve_lifetime_config(
    sim_raw: dict[str, Any],
    finance_raw: dict[str, Any] | None = None,
) -> LifetimeConfig:
    """Mem-parsing konfigurasi simulasi multi-tahun dari JSON konfigurasi CLI."""
    fin = finance_raw or {}
    bio_raw = sim_raw.get("biomass")
    scaled_bio_oh = sim_raw.get("scaled_biomass_overhaul_interval_years")
    if (
        scaled_bio_oh is None
        and isinstance(bio_raw, dict)
        and bio_raw.get("overhaul_schedule_mode") == "fixed_years"
        and bio_raw.get("overhaul_interval_years") is not None
    ):
        scaled_bio_oh = bio_raw["overhaul_interval_years"]
    cfg = LifetimeConfig(
        project_lifetime_years=int(sim_raw.get("project_lifetime_years", 25)),
        multi_year_mode=str(sim_raw.get("multi_year_mode", "full_hourly")),  # type: ignore[arg-type]
        pv_annual_degradation_fraction=(
            None
            if sim_raw.get("pv_annual_degradation_fraction") is None
            else float(sim_raw["pv_annual_degradation_fraction"])
        ),
        inverter_replacement_year=(
            None if fin.get("inverter_replacement_year") is None else int(fin["inverter_replacement_year"])
        ),
        inverter_replacement_cost=float(fin.get("inverter_replacement_cost", 0.0)),
        scaled_bess_replacement_interval_years=(
            None
            if sim_raw.get("scaled_bess_replacement_interval_years") is None
            else int(sim_raw["scaled_bess_replacement_interval_years"])
        ),
        scaled_biomass_overhaul_interval_years=(
            None
            if scaled_bio_oh is None
            else int(scaled_bio_oh)
        ),
        scaled_diesel_overhaul_interval_years=(
            None
            if sim_raw.get("scaled_diesel_overhaul_interval_years") is None
            else int(sim_raw["scaled_diesel_overhaul_interval_years"])
        ),
    )
    validate_lifetime_config(cfg)
    return cfg


def resolve_finance_config(raw: dict[str, Any], currency_code: str = "IDR") -> FinanceConfig:
    """Mem-parsing blok JSON `finance` menjadi FinanceConfig yang tervalidasi."""
    data = dict(raw)
    data.pop("inverter_replacement_year", None)
    data.pop("inverter_replacement_cost", None)
    data.setdefault("currency_code", currency_code)

    bd_raw = data.get("component_capex_breakdown")
    if isinstance(bd_raw, dict):
        data["component_capex_breakdown"] = ComponentCapexBreakdownData(**bd_raw)

    grant_raw = data.get("grant")
    if isinstance(grant_raw, dict):
        try:
            data["grant"] = GrantConfig(**grant_raw)
        except TypeError as exc:
            raise EngineError("invalid_finance_config", f"Konfigurasi hibah tidak valid: {exc}.") from exc

    pkgs_raw = data.get("boq_packages")
    if isinstance(pkgs_raw, list):
        parsed_pkgs: list[BoqPackageData] = []
        for pkg in pkgs_raw:
            if isinstance(pkg, dict):
                items_raw = pkg.get("items") or []
                items_tuple = tuple(
                    BoqLineItemData(**it) if isinstance(it, dict) else it
                    for it in items_raw
                )
                pkg_copy = dict(pkg)
                pkg_copy["items"] = items_tuple
                parsed_pkgs.append(BoqPackageData(**pkg_copy))
            else:
                parsed_pkgs.append(pkg)
        data["boq_packages"] = tuple(parsed_pkgs)

    try:
        cfg = FinanceConfig(**data)
    except TypeError as exc:
        raise EngineError("invalid_finance_config", f"Konfigurasi keuangan tidak valid: {exc}.") from exc
    validate_finance_config(cfg)
    return cfg
