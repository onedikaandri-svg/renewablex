import { getActiveComponents } from "@/lib/active-components";
import type {
  CapexWarning,
  FinanceMode,
  GrantConfigInput,
  HybridProjectConfig,
  YearlyProjectionRow,
} from "@/lib/hybrid-types";

export const DEFAULT_GRANT_CONFIG: GrantConfigInput = {
  program: "jcm",
  program_label: null,
  target_ratio: 0,
  eligible_share: 1,
  max_rate: 1,
  cap_amount: 0,
  timing: "construction",
  reimbursement_years_after_cod: 1,
  advance_fraction: 0,
  bridge_loan_interest_rate: 0,
  accounting_mode: "none",
};

export const FINANCE_CURRENCIES = ["IDR", "USD", "JPY"] as const;

export type Stage9FinanceDefaults = Pick<
  HybridProjectConfig["finance"],
  | "finance_mode"
  | "currency_code"
  | "fx_idr_per_usd"
  | "fx_jpy_per_usd"
  | "construction_years"
  | "operation_years"
  | "year_1_ramp_up_fraction"
  | "land_and_site_capex"
  | "development_and_consultancy_capex"
  | "contingency_fraction_of_epc"
  | "vat_rate"
  | "capex_vat_creditable_fraction"
  | "working_capital_months_of_yr1_opex"
  | "jcm_grant_ratio"
  | "equity_ratio"
  | "debt_ratio"
  | "debt_interest_rate"
  | "loan_tenor_years"
  | "grace_period_years"
  | "cost_of_equity"
  | "wacc_override"
  | "fuel_escalation_step_years"
  | "insurance_fraction_of_capex_incl_idc"
  | "om_vat_creditable_fraction"
  | "main_equipment_capex_share"
  | "main_equipment_useful_life_years"
  | "other_assets_useful_life_years"
  | "tax_exempt_years"
  | "reduced_tax_years"
  | "reduced_tax_rate"
  | "general_inflation_rate"
>;

// Nilai bawaan aman dari kontrak Tahap 9, supaya proyek lama tetap berjalan identik pada mode ringkas.
export const STAGE9_FINANCE_DEFAULTS: Stage9FinanceDefaults = {
  finance_mode: "simple",
  currency_code: null,
  fx_idr_per_usd: 17500,
  fx_jpy_per_usd: 155,
  construction_years: 0,
  operation_years: null,
  year_1_ramp_up_fraction: 1,
  land_and_site_capex: 0,
  development_and_consultancy_capex: 0,
  contingency_fraction_of_epc: 0,
  vat_rate: 0,
  capex_vat_creditable_fraction: 1,
  working_capital_months_of_yr1_opex: 0,
  jcm_grant_ratio: 0,
  equity_ratio: 1,
  debt_ratio: null,
  debt_interest_rate: 0,
  loan_tenor_years: 0,
  grace_period_years: null,
  cost_of_equity: null,
  wacc_override: null,
  fuel_escalation_step_years: 1,
  insurance_fraction_of_capex_incl_idc: 0,
  om_vat_creditable_fraction: 1,
  main_equipment_capex_share: 1,
  main_equipment_useful_life_years: 20,
  other_assets_useful_life_years: 15,
  tax_exempt_years: 0,
  reduced_tax_years: 0,
  reduced_tax_rate: 0,
  general_inflation_rate: 0,
};

export function withStage9FinanceDefaults(
  finance: Partial<HybridProjectConfig["finance"]> | undefined,
): HybridProjectConfig["finance"] {
  return {
    ...STAGE9_FINANCE_DEFAULTS,
    ...(finance ?? {}),
  } as HybridProjectConfig["finance"];
}

export interface ActiveCapexBreakdown {
  pv: number;
  bess: number;
  biomass: number;
  diesel: number;
  epc: number;
}

// Pratinjau tampilan saja. Angka resmi CAPEX, IDC, dan PPN dihitung backend saat simulasi.
export function computeActiveCapexBreakdown(project: HybridProjectConfig): ActiveCapexBreakdown {
  const { components, finance } = project;
  const pv =
    components.pv.enabled && components.pv.capacity_kwp > 0
      ? finance.pv_capex ?? components.pv.capacity_kwp * finance.pv_capex_per_kwp
      : 0;
  const bess =
    components.bess.enabled && components.bess.nominal_capacity_kwh > 0
      ? finance.bess_capex ?? components.bess.nominal_capacity_kwh * finance.bess_capex_per_kwh
      : 0;
  const biomass =
    components.biomass.enabled && components.biomass.rated_capacity_kw > 0
      ? finance.biomass_capex ?? components.biomass.rated_capacity_kw * finance.biomass_capex_per_kw
      : 0;
  const diesel =
    components.diesel?.enabled && components.diesel.rated_capacity_kw > 0
      ? finance.diesel_capex ?? components.diesel.rated_capacity_kw * finance.diesel_capex_per_kw
      : 0;
  return { pv, bess, biomass, diesel, epc: pv + bess + biomass + diesel };
}

export interface ActiveComponentInfo {
  key: "pv" | "bess" | "biomass" | "diesel";
  label: string;
  capacity: number;
  unit: "kWp" | "kWh" | "kWe";
  mwUnit?: "MWp" | "MWh" | "MWe";
}

export function getActiveSystemComponents(project: HybridProjectConfig): ActiveComponentInfo[] {
  const { pv, bess, biomass, diesel } = project.components;
  const items: ActiveComponentInfo[] = [];
  if (pv.enabled && pv.capacity_kwp > 0) {
    items.push({ key: "pv", label: "PV", capacity: pv.capacity_kwp, unit: "kWp", mwUnit: "MWp" });
  }
  if (bess.enabled && bess.nominal_capacity_kwh > 0) {
    items.push({ key: "bess", label: "BESS", capacity: bess.nominal_capacity_kwh, unit: "kWh", mwUnit: "MWh" });
  }
  if (biomass.enabled && biomass.rated_capacity_kw > 0) {
    items.push({ key: "biomass", label: "Biomass", capacity: biomass.rated_capacity_kw, unit: "kWe", mwUnit: "MWe" });
  }
  if (diesel?.enabled && diesel.rated_capacity_kw > 0) {
    items.push({ key: "diesel", label: "Diesel", capacity: diesel.rated_capacity_kw, unit: "kWe", mwUnit: "MWe" });
  }
  return items;
}

export function hasActiveGeneratingComponent(project: HybridProjectConfig): boolean {
  return getActiveComponents(project).hasActiveSource;
}

export function hasNegativeCapexInput(project: HybridProjectConfig): boolean {
  const f = project.finance;
  const nums = [
    f.pv_capex_per_kwp,
    f.bess_capex_per_kwh,
    f.biomass_capex_per_kw,
    f.diesel_capex_per_kw ?? 0,
    f.pv_capex ?? 0,
    f.bess_capex ?? 0,
    f.biomass_capex ?? 0,
    f.diesel_capex ?? 0,
    f.bos_and_other_capex,
    f.land_and_site_capex,
    f.development_and_consultancy_capex,
  ];
  return nums.some((n) => n < 0);
}

const CAPEX_WARNING_THRESHOLDS: Record<"pv" | "bess" | "biomass" | "diesel", number> = {
  pv: 3_000_000,
  bess: 1_000_000,
  biomass: 10_000_000,
  diesel: 1_000_000,
};

export function getEffectiveCapexWarnings(
  project: HybridProjectConfig,
  backendWarnings?: CapexWarning[],
): CapexWarning[] {
  if (backendWarnings && backendWarnings.length > 0) {
    return backendWarnings;
  }
  const { pv, bess, biomass, diesel } = project.components;
  const f = project.finance;
  const mode = f.capex_input_mode ?? "unit_rate";
  if (mode !== "unit_rate") return [];

  const checks: Array<{
    comp: "pv" | "bess" | "biomass" | "diesel";
    active: boolean;
    rate: number;
  }> = [
    { comp: "pv", active: pv.enabled && pv.capacity_kwp > 0, rate: f.pv_capex_per_kwp },
    { comp: "bess", active: bess.enabled && bess.nominal_capacity_kwh > 0, rate: f.bess_capex_per_kwh },
    { comp: "biomass", active: biomass.enabled && biomass.rated_capacity_kw > 0, rate: f.biomass_capex_per_kw },
    { comp: "diesel", active: Boolean(diesel?.enabled && diesel.rated_capacity_kw > 0), rate: f.diesel_capex_per_kw ?? 0 },
  ];

  const out: CapexWarning[] = [];
  for (const item of checks) {
    if (!item.active) continue;
    const minThresh = CAPEX_WARNING_THRESHOLDS[item.comp];
    if (item.rate === 0) {
      out.push({
        code: "zero_capex_active_component",
        severity: "warning",
        component: item.comp,
        current_value_idr: 0,
        suggested_min_idr: minThresh,
        suggested_multiplier: null,
      });
    } else if (item.rate > 0 && item.rate < minThresh) {
      const mult = item.rate * 100 >= minThresh && item.rate < minThresh / 10 ? 100 : null;
      out.push({
        code: "low_unit_rate_warning",
        severity: "warning",
        component: item.comp,
        current_value_idr: item.rate,
        suggested_min_idr: minThresh,
        suggested_multiplier: mult,
      });
    }
  }
  return out;
}

export function computeCapexPreIdcPreview(project: HybridProjectConfig): number {
  const { finance } = project;
  const { epc } = computeActiveCapexBreakdown(project);
  const contingency = epc * finance.contingency_fraction_of_epc;
  return (
    epc +
    finance.land_and_site_capex +
    finance.development_and_consultancy_capex +
    finance.bos_and_other_capex +
    contingency
  );
}

export function computeEffectiveGrantRatio(
  finance: HybridProjectConfig["finance"],
  capexExclIdc?: number,
): number {
  if (finance.grant) {
    const target = Math.max(0, finance.grant.target_ratio);
    const eligibleMax = Math.max(0, finance.grant.eligible_share * finance.grant.max_rate);
    if (capexExclIdc && capexExclIdc > 0 && finance.grant.cap_amount > 0) {
      return Math.min(target, eligibleMax, finance.grant.cap_amount / capexExclIdc);
    }
    return Math.min(target, eligibleMax);
  }
  return finance.jcm_grant_ratio ?? 0;
}

export function deriveDebtRatio(
  finance: HybridProjectConfig["finance"],
  capexExclIdc?: number,
): number {
  if (finance.debt_ratio != null) return finance.debt_ratio;
  return 1 - computeEffectiveGrantRatio(finance, capexExclIdc) - finance.equity_ratio;
}

export function fundingRatioError(
  finance: HybridProjectConfig["finance"],
  capexExclIdc?: number,
): string | null {
  const effectiveGrant = computeEffectiveGrantRatio(finance, capexExclIdc);
  const debt = deriveDebtRatio(finance, capexExclIdc);
  if (effectiveGrant < 0 || effectiveGrant > 1) {
    return "Rasio hibah harus berada pada rentang 0 sampai 100 persen.";
  }
  if (finance.equity_ratio < 0 || finance.equity_ratio > 1) {
    return "Rasio ekuitas harus berada pada rentang 0 sampai 100 persen.";
  }
  if (debt < -1e-6) {
    return "Total hibah dan ekuitas melebihi 100 persen, sehingga sisa utang menjadi negatif.";
  }
  if (debt > 1 + 1e-6) {
    return "Sisa utang melebihi 100 persen. Periksa rasio hibah dan ekuitas.";
  }
  if (finance.finance_mode === "project_finance" && debt > 1e-6 && finance.loan_tenor_years < 1) {
    return "Tenor utang wajib diisi minimal 1 tahun bila proyek memakai utang.";
  }
  return null;
}

export function resolveFinanceCurrency(project: HybridProjectConfig): string {
  return project.finance.currency_code ?? project.project.currency_code;
}

export function resolveOperationYears(project: HybridProjectConfig): number {
  return project.finance.operation_years ?? project.simulation.project_lifetime_years;
}

// Teks kosong atau belum lengkap (misal "-") berarti belum ada angka, bukan angka 0.
export function parseNumberDraft(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

// Saat selesai diedit, teks kosong atau tidak valid kembali ke nilai tersimpan terakhir.
export function resolveNumberDraftOnBlur(text: string, fallback: number): string {
  const parsed = parseNumberDraft(text);
  return parsed === null ? String(fallback) : String(parsed);
}

export function hasProjectFinanceResult(result: {
  project_finance_summary?: unknown;
}): boolean {
  return result.project_finance_summary != null;
}

export interface EsdmGridRegionOption {
  id: string;
  labelId: string;
  labelEn: string;
  factorKgPerKwh: number;
}

export const ESDM_GRID_REGIONS: readonly EsdmGridRegionOption[] = [
  { id: "jamali", labelId: "Jawa-Madura-Bali (Jamali)", labelEn: "Java-Madura-Bali (Jamali)", factorKgPerKwh: 0.80 },
  { id: "sumatera", labelId: "Sumatera", labelEn: "Sumatra", factorKgPerKwh: 0.77 },
  { id: "kalimantan", labelId: "Kalimantan", labelEn: "Kalimantan", factorKgPerKwh: 0.95 },
  { id: "sulawesi", labelId: "Sulawesi", labelEn: "Sulawesi", factorKgPerKwh: 0.68 },
  { id: "nusa_tenggara", labelId: "Nusa Tenggara", labelEn: "Nusa Tenggara", factorKgPerKwh: 0.84 },
  { id: "maluku_papua", labelId: "Maluku & Papua", labelEn: "Maluku & Papua", factorKgPerKwh: 0.73 },
  { id: "nasional", labelId: "Rata-rata Nasional Indonesia", labelEn: "Indonesia National Average", factorKgPerKwh: 0.82 },
  { id: "isolated_pltd", labelId: "Sistem Isolated PLTD", labelEn: "Isolated Diesel Grid (PLTD)", factorKgPerKwh: 0.72 },
];

export function getEsdmGridEmissionFactor(
  region: string | null | undefined,
  customFactor?: number | null,
): number {
  if (customFactor != null && Number.isFinite(customFactor) && customFactor >= 0) {
    return customFactor;
  }
  const found = ESDM_GRID_REGIONS.find((r) => r.id === region);
  return found ? found.factorKgPerKwh : 0.80;
}

export function getEsdmRegionLabel(
  region: string | null | undefined,
  lang: "id" | "en" = "id",
): string {
  if (!region || region === "custom") {
    return lang === "en" ? "Custom Factor" : "Input Manual";
  }
  const found = ESDM_GRID_REGIONS.find((r) => r.id === region);
  if (!found) return region;
  return lang === "en" ? found.labelEn : found.labelId;
}

export interface FormattedYearlyProjectionRow {
  year: number;
  pvFactorLabel: string;
  bessSohLabel: string;
  pvMwhLabel: string;
  curtailedMwhLabel: string;
  gridImportMwhLabel: string;
  rfPctLabel: string;
  netCashflowLabel: string;
  cumulativeCashflowLabel: string;
  co2AvoidedLabel: string;
}

export function formatYearlyProjectionRow(
  row: YearlyProjectionRow,
  currencyCode: string = "IDR",
): FormattedYearlyProjectionRow {
  const numFmt = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });
  const curFmt = new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: currencyCode || "IDR",
    maximumFractionDigits: 0,
  });
  return {
    year: row.year,
    pvFactorLabel: `${row.pv_factor_pct.toFixed(1)}%`,
    bessSohLabel: `${row.bess_soh_pct.toFixed(1)}%`,
    pvMwhLabel: numFmt.format(row.pv_generation_kwh / 1000),
    curtailedMwhLabel: numFmt.format(row.curtailed_kwh / 1000),
    gridImportMwhLabel: numFmt.format(row.grid_import_kwh / 1000),
    rfPctLabel: `${row.renewable_fraction_pct.toFixed(1)}%`,
    netCashflowLabel: curFmt.format(row.net_cashflow_idr),
    cumulativeCashflowLabel: curFmt.format(row.cumulative_cashflow_idr),
    co2AvoidedLabel: numFmt.format(row.co2_avoided_tco2),
  };
}

export type EconomicsTab = "general" | "capex" | "financing" | "tariffs" | "tax";

const SIMPLE_ECONOMICS_TABS: EconomicsTab[] = ["general", "capex", "tariffs"];
const PROJECT_FINANCE_ECONOMICS_TABS: EconomicsTab[] = ["general", "capex", "financing", "tariffs", "tax"];

export function getVisibleEconomicsTabs(financeMode: FinanceMode): EconomicsTab[] {
  return financeMode === "project_finance"
    ? [...PROJECT_FINANCE_ECONOMICS_TABS]
    : [...SIMPLE_ECONOMICS_TABS];
}

export function resolveActiveEconomicsTab(
  currentTab: EconomicsTab,
  financeMode: FinanceMode,
): EconomicsTab {
  const visible = getVisibleEconomicsTabs(financeMode);
  return visible.includes(currentTab) ? currentTab : "general";
}

export type FundingPresetId =
  | "equity_only"
  | "debt_70_equity_30"
  | "jcm_30_debt_50_equity_20";

export function buildFundingPresetPatch(
  presetId: FundingPresetId,
  currentFinance: Pick<
    HybridProjectConfig["finance"],
    "loan_tenor_years" | "debt_interest_rate" | "grant"
  >,
): Partial<HybridProjectConfig["finance"]> {
  const withGrantTarget = (targetRatio: number): Partial<HybridProjectConfig["finance"]> =>
    currentFinance.grant
      ? {
          jcm_grant_ratio: targetRatio,
          grant: { ...currentFinance.grant, target_ratio: targetRatio },
        }
      : { jcm_grant_ratio: targetRatio };

  if (presetId === "equity_only") {
    return {
      ...withGrantTarget(0),
      equity_ratio: 1,
      debt_ratio: null,
    };
  }
  const safeTenor = currentFinance.loan_tenor_years > 0 ? currentFinance.loan_tenor_years : 10;
  const safeRate = currentFinance.debt_interest_rate > 0 ? currentFinance.debt_interest_rate : 0.085;
  if (presetId === "debt_70_equity_30") {
    return {
      ...withGrantTarget(0),
      equity_ratio: 0.3,
      debt_ratio: null,
      loan_tenor_years: safeTenor,
      debt_interest_rate: safeRate,
    };
  }
  return {
    ...withGrantTarget(0.3),
    equity_ratio: 0.2,
    debt_ratio: null,
    loan_tenor_years: safeTenor,
    debt_interest_rate: safeRate,
  };
}
