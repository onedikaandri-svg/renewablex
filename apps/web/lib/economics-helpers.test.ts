import { describe, expect, it } from "vitest";
import {
  computeActiveCapexBreakdown,
  computeCapexPreIdcPreview,
  deriveDebtRatio,
  fundingRatioError,
  hasProjectFinanceResult,
  parseNumberDraft,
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
});
