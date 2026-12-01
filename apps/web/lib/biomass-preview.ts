/**
 * Pratinjau aritmetika dasar untuk Biomass Inspector (bukan hasil simulasi).
 * Hasil resmi tetap dari engine; ini hanya membantu pengguna memeriksa input.
 */

export const KJ_PER_KCAL = 4.184;
export const KCAL_PER_KWH_TO_KJ_PER_KWH = KJ_PER_KCAL;
export const KCAL_PER_KG_TO_MJ_PER_KG = KJ_PER_KCAL / 1000;

// 8760 jam per tahun dibagi 12 bulan.
export const HOURS_PER_MONTH = 8760 / 12;

const HOURS_PER_PERIOD = { daily: 24, monthly: HOURS_PER_MONTH, annual: 8760 } as const;

export type BiomassPreviewInput = {
  grossKw: number;
  auxFraction: number;
  heatRateKjPerKwh: number | null;
  lhvMjPerKg: number | null;
  supplyPeriod: "unlimited" | "daily" | "monthly" | "annual";
  supplyLimitTons: number;
};

export type BiomassPreview = {
  auxKw: number;
  netKw: number;
  netEfficiency: number | null;
  sfcKgPerKwh: number | null;
  tonsPerHour: number | null;
  tonsPerMonth: number | null;
  requiredTonsPerPeriod: number | null;
  quotaShortfall: boolean;
};

const positive = (v: number | null): v is number => v !== null && Number.isFinite(v) && v > 0;

export function computeBiomassPreview(input: BiomassPreviewInput): BiomassPreview {
  const auxKw = input.grossKw * input.auxFraction;
  const netKw = input.grossKw - auxKw;
  const netEfficiency = positive(input.heatRateKjPerKwh) ? 3600 / input.heatRateKjPerKwh : null;
  // kJ/kWh dibagi MJ/kg memberi g/kWh, lalu dibagi 1000 menjadi kg/kWh.
  const sfcKgPerKwh =
    positive(input.heatRateKjPerKwh) && positive(input.lhvMjPerKg)
      ? input.heatRateKjPerKwh / input.lhvMjPerKg / 1000
      : null;
  const tonsPerHour = sfcKgPerKwh === null ? null : (sfcKgPerKwh * netKw) / 1000;
  const tonsPerMonth = tonsPerHour === null ? null : tonsPerHour * HOURS_PER_MONTH;

  let requiredTonsPerPeriod: number | null = null;
  let quotaShortfall = false;
  if (input.supplyPeriod !== "unlimited" && tonsPerHour !== null) {
    requiredTonsPerPeriod = tonsPerHour * HOURS_PER_PERIOD[input.supplyPeriod];
    quotaShortfall = input.supplyLimitTons < requiredTonsPerPeriod;
  }

  return { auxKw, netKw, netEfficiency, sfcKgPerKwh, tonsPerHour, tonsPerMonth, requiredTonsPerPeriod, quotaShortfall };
}
