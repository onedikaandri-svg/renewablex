import { describe, expect, it } from "vitest";
import {
  buildFundingPresetPatch,
  computeActiveCapexBreakdown,
  computeCapexPreIdcPreview,
  computeEffectiveGrantRatio,
  deriveDebtRatio,
  ESDM_GRID_REGIONS,
  formatYearlyProjectionRow,
  fundingRatioError,
  getEsdmGridEmissionFactor,
  getEsdmRegionLabel,
  getVisibleEconomicsTabs,
  hasProjectFinanceResult,
  parseNumberDraft,
  resolveActiveEconomicsTab,
  resolveFinanceCurrency,
  resolveNumberDraftOnBlur,
  resolveOperationYears,
  STAGE9_FINANCE_DEFAULTS,
  withStage9FinanceDefaults,
} from "./economics-helpers";
import { buildBlankProject, buildSampleProject } from "./hybrid-storage";

describe("economics-helpers", () => {
  it("memberi nilai bawaan aman Tahap 9 untuk proyek lama", () => {
    const merged = withStage9FinanceDefaults({ discount_rate: 0.1 } as never);
    expect(merged.finance_mode).toBe("simple");
    expect(merged.equity_ratio).toBe(1);
    expect(merged.debt_ratio).toBeNull();
    expect(merged.fx_jpy_per_usd).toBe(155);
    expect(STAGE9_FINANCE_DEFAULTS.construction_years).toBe(0);
  });

  it("menghitung CAPEX terpisah hanya dari komponen aktif", () => {
    const project = buildSampleProject("capex-id");
    project.components.diesel.enabled = false;
    const breakdown = computeActiveCapexBreakdown(project);
    expect(breakdown.pv).toBe(500 * 11_500_000);
    expect(breakdown.bess).toBe(600 * 3_500_000);
    expect(breakdown.biomass).toBe(250 * 18_000_000);
    expect(breakdown.diesel).toBe(0);
    expect(breakdown.epc).toBe(breakdown.pv + breakdown.bess + breakdown.biomass);

    project.components.biomass.enabled = false;
    expect(computeActiveCapexBreakdown(project).biomass).toBe(0);
  });

  it("menghitung pratinjau CAPEX pre IDC dari EPC, lahan, development, BOS, dan contingency", () => {
    const project = buildBlankProject("Preview", "preview-id");
    project.finance.land_and_site_capex = 100;
    project.finance.development_and_consultancy_capex = 50;
    project.finance.bos_and_other_capex = 25;
    project.finance.contingency_fraction_of_epc = 0.1;
    const { epc } = computeActiveCapexBreakdown(project);
    expect(computeCapexPreIdcPreview(project)).toBeCloseTo(epc * 1.1 + 175);
  });

  it("menurunkan rasio utang sebagai sisa dan memvalidasi campuran pendanaan", () => {
    const project = buildSampleProject("funding-id");
    project.finance.finance_mode = "project_finance";
    project.finance.jcm_grant_ratio = 0.2;
    project.finance.equity_ratio = 0.3;
    project.finance.loan_tenor_years = 12;
    expect(deriveDebtRatio(project.finance)).toBeCloseTo(0.5);
    expect(fundingRatioError(project.finance)).toBeNull();

    project.finance.equity_ratio = 0.9;
    expect(deriveDebtRatio(project.finance)).toBeCloseTo(-0.1);
    expect(fundingRatioError(project.finance)).toContain("negatif");

    project.finance.jcm_grant_ratio = 0.2;
    project.finance.equity_ratio = 0.3;
    project.finance.loan_tenor_years = 0;
    expect(fundingRatioError(project.finance)).toContain("Tenor");
  });

  it("menyelesaikan mata uang dan tahun operasi dengan fallback proyek", () => {
    const project = buildSampleProject("currency-id");
    expect(resolveFinanceCurrency(project)).toBe("IDR");
    project.finance.currency_code = "JPY";
    expect(resolveFinanceCurrency(project)).toBe("JPY");
    expect(resolveOperationYears(project)).toBe(project.simulation.project_lifetime_years);
    project.finance.operation_years = 20;
    expect(resolveOperationYears(project)).toBe(20);
  });

  it("memungkinkan input angka dikosongkan saat diedit tanpa menjadi 0 paksa", () => {
    expect(parseNumberDraft("")).toBeNull();
    expect(parseNumberDraft("   ")).toBeNull();
    expect(parseNumberDraft("-")).toBeNull();
    expect(parseNumberDraft("abc")).toBeNull();
    expect(parseNumberDraft("0")).toBe(0);
    expect(parseNumberDraft("05")).toBe(5);
    expect(parseNumberDraft("12.5")).toBe(12.5);
    // Saat fokus hilang, teks kosong atau tidak valid kembali ke nilai tersimpan terakhir.
    expect(resolveNumberDraftOnBlur("", 0)).toBe("0");
    expect(resolveNumberDraftOnBlur("", 1445)).toBe("1445");
    expect(resolveNumberDraftOnBlur("-", 10)).toBe("10");
    // Angka 0 di depan dibuang saat selesai diedit.
    expect(resolveNumberDraftOnBlur("05", 5)).toBe("5");
    expect(resolveNumberDraftOnBlur("0", 0)).toBe("0");
    expect(resolveNumberDraftOnBlur("0.50", 0.5)).toBe("0.5");
  });

  it("mendeteksi hasil Project Finance hanya bila ringkasannya ada", () => {
    expect(hasProjectFinanceResult({ project_finance_summary: null })).toBe(false);
    expect(hasProjectFinanceResult({})).toBe(false);
    expect(hasProjectFinanceResult({ project_finance_summary: { finance_mode: "project_finance" } })).toBe(true);
  });

  it("memetakan faktor emisi grid regional ESDM dan override manual dengan akurat", () => {
    expect(ESDM_GRID_REGIONS.length).toBeGreaterThanOrEqual(8);
    expect(getEsdmGridEmissionFactor("jamali")).toBe(0.8);
    expect(getEsdmGridEmissionFactor("sumatera")).toBe(0.77);
    expect(getEsdmGridEmissionFactor("kalimantan")).toBe(0.95);
    expect(getEsdmGridEmissionFactor("sulawesi")).toBe(0.68);
    expect(getEsdmGridEmissionFactor("kalimantan", 1.12)).toBe(1.12);
    expect(getEsdmRegionLabel("sumatera", "id")).toBe("Sumatera");
    expect(getEsdmRegionLabel("custom", "id")).toBe("Input Manual");
  });

  it("memformat baris tabel proyeksi 25 tahun dengan satuan yang rapi", () => {
    const formatted = formatYearlyProjectionRow(
      {
        year: 12,
        pv_factor_pct: 94.6,
        bess_soh_pct: 100.0,
        pv_generation_kwh: 185_500,
        curtailed_kwh: 12_400,
        grid_import_kwh: 45_000,
        renewable_fraction_pct: 82.5,
        electricity_savings_idr: 300_000_000,
        om_cost_idr: 35_000_000,
        fuel_cost_idr: 0,
        replacement_capex_idr: 420_000_000,
        net_cashflow_idr: -155_000_000,
        cumulative_cashflow_idr: 1_250_000_000,
        co2_avoided_tco2: 142.3,
      },
      "IDR",
    );
    expect(formatted.year).toBe(12);
    expect(formatted.pvFactorLabel).toBe("94.6%");
    expect(formatted.bessSohLabel).toBe("100.0%");
    expect(formatted.rfPctLabel).toBe("82.5%");
    expect(formatted.pvMwhLabel).toContain("185");
    expect(formatted.co2AvoidedLabel).toContain("142");
  });

  it("memfilter sub-tab halaman ekonomi sesuai mode keuangan dan menjaga fallback tab aktif", () => {
    expect(getVisibleEconomicsTabs("simple")).toEqual(["general", "capex", "tariffs"]);
    expect(getVisibleEconomicsTabs("project_finance")).toEqual([
      "general",
      "capex",
      "financing",
      "tariffs",
      "tax",
    ]);
    expect(resolveActiveEconomicsTab("financing", "simple")).toBe("general");
    expect(resolveActiveEconomicsTab("tax", "simple")).toBe("general");
    expect(resolveActiveEconomicsTab("capex", "simple")).toBe("capex");
    expect(resolveActiveEconomicsTab("financing", "project_finance")).toBe("financing");
  });

  it("menghasilkan patch preset pendanaan yang valid beserta tenor utang minimal", () => {
    const project = buildSampleProject("preset-id");
    project.finance.finance_mode = "project_finance";
    project.finance.loan_tenor_years = 0;
    project.finance.debt_interest_rate = 0;

    const debtPreset = buildFundingPresetPatch("debt_70_equity_30", project.finance);
    const mergedDebt = { ...project.finance, ...debtPreset };
    expect(deriveDebtRatio(mergedDebt)).toBeCloseTo(0.7);
    expect(mergedDebt.loan_tenor_years).toBeGreaterThanOrEqual(1);
    expect(mergedDebt.debt_interest_rate).toBeGreaterThan(0);
    expect(fundingRatioError(mergedDebt)).toBeNull();

    const jcmPreset = buildFundingPresetPatch("jcm_30_debt_50_equity_20", project.finance);
    const mergedJcm = { ...project.finance, ...jcmPreset };
    expect(mergedJcm.jcm_grant_ratio).toBeCloseTo(0.3);
    expect(mergedJcm.equity_ratio).toBeCloseTo(0.2);
    expect(deriveDebtRatio(mergedJcm)).toBeCloseTo(0.5);
    expect(fundingRatioError(mergedJcm)).toBeNull();

    const eqPreset = buildFundingPresetPatch("equity_only", mergedDebt);
    const mergedEq = { ...mergedDebt, ...eqPreset };
    expect(deriveDebtRatio(mergedEq)).toBeCloseTo(0);
    expect(fundingRatioError(mergedEq)).toBeNull();
  });

  it("menghitung rasio hibah efektif dengan eligible_share, max_rate, dan cap_amount", () => {
    const project = buildSampleProject("grant-ratio-id");
    project.finance.finance_mode = "project_finance";
    project.finance.grant = {
      program: "jcm",
      program_label: null,
      target_ratio: 0.5,
      eligible_share: 0.8,
      max_rate: 0.5,
      cap_amount: 0,
      timing: "construction",
      reimbursement_years_after_cod: 1,
      advance_fraction: 0,
      bridge_loan_interest_rate: 0,
      accounting_mode: "none",
    };
    expect(computeEffectiveGrantRatio(project.finance)).toBeCloseTo(0.4);

    project.finance.grant.cap_amount = 50_000_000_000;
    expect(computeEffectiveGrantRatio(project.finance, 400_000_000_000)).toBeCloseTo(0.125);
  });

  it("menolak campuran pendanaan ketika effectiveGrant + equity_ratio > 1", () => {
    const project = buildSampleProject("grant-err-id");
    project.finance.finance_mode = "project_finance";
    project.finance.equity_ratio = 0.7;
    project.finance.loan_tenor_years = 10;
    project.finance.grant = {
      program: "nedo",
      program_label: null,
      target_ratio: 0.5,
      eligible_share: 0.8,
      max_rate: 0.5,
      cap_amount: 0,
      timing: "reimbursement",
      reimbursement_years_after_cod: 1,
      advance_fraction: 0,
      bridge_loan_interest_rate: 0.08,
      accounting_mode: "reduce_depreciable_base",
    };
    expect(deriveDebtRatio(project.finance)).toBeCloseTo(-0.1);
    const err = fundingRatioError(project.finance);
    expect(err).not.toBeNull();
    expect(err).toContain("negatif");
  });

  it("menjaga kompatibilitas mundur proyek lama tanpa objek grant (hanya jcm_grant_ratio)", () => {
    const project = buildSampleProject("legacy-grant-id");
    project.finance.finance_mode = "project_finance";
    delete (project.finance as Record<string, unknown>).grant;
    project.finance.jcm_grant_ratio = 0.2;
    project.finance.equity_ratio = 0.3;
    project.finance.loan_tenor_years = 10;
    expect(computeEffectiveGrantRatio(project.finance)).toBeCloseTo(0.2);
    expect(deriveDebtRatio(project.finance)).toBeCloseTo(0.5);
    expect(fundingRatioError(project.finance)).toBeNull();
  });
});
