import { describe, expect, it } from "vitest";
import {
  KCAL_PER_KWH_TO_KJ_PER_KWH,
  KCAL_PER_KG_TO_MJ_PER_KG,
  computeBiomassPreview,
} from "./biomass-preview";

const BENCH = {
  grossKw: 2200,
  auxFraction: 0.1,
  heatRateKjPerKwh: 4300 * KCAL_PER_KWH_TO_KJ_PER_KWH,
  lhvMjPerKg: 1791 * KCAL_PER_KG_TO_MJ_PER_KG,
  supplyPeriod: "unlimited" as const,
  supplyLimitTons: 0,
};

describe("computeBiomassPreview", () => {
  it("mengonversi kcal ke kJ sesuai benchmark Excel", () => {
    expect(4300 * KCAL_PER_KWH_TO_KJ_PER_KWH).toBeCloseTo(17991.2, 6);
    expect(1791 * KCAL_PER_KG_TO_MJ_PER_KG).toBeCloseTo(7.493544, 6);
  });

  it("menghitung kapasitas neto, aux, efisiensi, SFC, dan ton/jam", () => {
    const r = computeBiomassPreview(BENCH);
    expect(r.auxKw).toBeCloseTo(220, 6);
    expect(r.netKw).toBeCloseTo(1980, 6);
    expect(r.netEfficiency).toBeCloseTo(0.2, 3);
    expect(r.sfcKgPerKwh).toBeCloseTo(2.4009, 3);
    expect(r.tonsPerHour).toBeCloseTo(4.7538, 3);
    expect(r.tonsPerMonth).toBeCloseTo(4.7538 * 730, 0);
    expect(r.quotaShortfall).toBe(false);
  });

  it("aux 0 membuat neto sama dengan gross", () => {
    const r = computeBiomassPreview({ ...BENCH, auxFraction: 0 });
    expect(r.netKw).toBe(2200);
    expect(r.auxKw).toBe(0);
  });

  it("mengembalikan null untuk SFC bila heat rate atau LHV kosong", () => {
    expect(computeBiomassPreview({ ...BENCH, heatRateKjPerKwh: null }).sfcKgPerKwh).toBeNull();
    expect(computeBiomassPreview({ ...BENCH, lhvMjPerKg: null }).tonsPerHour).toBeNull();
    expect(computeBiomassPreview({ ...BENCH, lhvMjPerKg: 0 }).sfcKgPerKwh).toBeNull();
  });

  it("menandai kuota bulanan yang lebih kecil dari kebutuhan beban penuh", () => {
    const small = computeBiomassPreview({ ...BENCH, supplyPeriod: "monthly", supplyLimitTons: 220 });
    expect(small.quotaShortfall).toBe(true);
    expect(small.requiredTonsPerPeriod).toBeCloseTo(4.7538 * 730, 0);
    const big = computeBiomassPreview({ ...BENCH, supplyPeriod: "monthly", supplyLimitTons: 5000 });
    expect(big.quotaShortfall).toBe(false);
  });
});
