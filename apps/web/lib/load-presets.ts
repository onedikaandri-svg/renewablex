export type IndonesiaLoadPresetId =
  | "residential_id"
  | "microgrid_3t_id"
  | "commercial_office_id"
  | "commercial_retail_id"
  | "industrial_shift_id"
  | "industrial_24h_id";

export type LoadShapePresetId = IndonesiaLoadPresetId | "engine_default" | "custom";

export type TropicalSeasonalPresetId =
  | "tropis_datar"
  | "puncak_kemarau"
  | "musim_panen_agro"
  | "custom";

export type LoadScalingMode = "peak_kw" | "monthly_kwh";

export interface IndonesiaLoadPreset {
  id: IndonesiaLoadPresetId;
  label: string;
  shortNote: string;
  default_base_ratio: number;
  weekend_factor: number;
  daily_profile: number[];
}

export const ENGINE_DEFAULT_DAILY_24: number[] = [
  0.10, 0.08, 0.06, 0.06, 0.08, 0.15,
  0.35, 0.58, 0.78, 0.90, 0.96, 1.00,
  0.95, 0.97, 0.94, 0.88, 0.76, 0.65,
  0.58, 0.50, 0.42, 0.30, 0.20, 0.14,
];

export const DEFAULT_MONTHLY_12: number[] = [
  1.0, 1.0, 1.0, 1.0, 1.0, 1.0,
  1.0, 1.0, 1.0, 1.0, 1.0, 1.0,
];

export const INDONESIA_LOAD_PRESETS: Record<IndonesiaLoadPresetId, IndonesiaLoadPreset> = {
  residential_id: {
    id: "residential_id",
    label: "Rumah Tangga (Golongan R-1 / R-2 / R-3, Puncak WBP 18:00-22:00)",
    shortNote: "Load factor ~42,7%, puncak malam WBP ~35,6%.",
    default_base_ratio: 0.12,
    weekend_factor: 1.00,
    daily_profile: [
      0.14, 0.12, 0.12, 0.12, 0.16, 0.30,
      0.38, 0.34, 0.30, 0.32, 0.35, 0.38,
      0.42, 0.40, 0.38, 0.42, 0.50, 0.70,
      0.95, 1.00, 0.92, 0.78, 0.48, 0.26,
    ],
  },
  microgrid_3t_id: {
    id: "microgrid_3t_id",
    label: "Komunitas / Mikrogrid 3T (Sistem Isolated / Desa)",
    shortNote: "Load factor ~52,3%, porsi WBP ~29,5%.",
    default_base_ratio: 0.15,
    weekend_factor: 0.96,
    daily_profile: [
      0.18, 0.16, 0.15, 0.15, 0.20, 0.36,
      0.48, 0.52, 0.54, 0.56, 0.58, 0.58,
      0.54, 0.54, 0.55, 0.58, 0.66, 0.80,
      0.98, 1.00, 0.95, 0.82, 0.52, 0.30,
    ],
  },
  commercial_office_id: {
    id: "commercial_office_id",
    label: "Komersial / Gedung Kantor (Golongan B-2 / B-3, 5 Hari Kerja)",
    shortNote: "Dominan AC siang, lekukan ISHOMA 12:00, akhir pekan turun 35%.",
    default_base_ratio: 0.14,
    weekend_factor: 0.35,
    daily_profile: [
      0.15, 0.14, 0.14, 0.14, 0.15, 0.18,
      0.30, 0.62, 0.88, 0.96, 1.00, 0.98,
      0.86, 0.96, 1.00, 0.98, 0.90, 0.62,
      0.35, 0.26, 0.22, 0.18, 0.16, 0.15,
    ],
  },
  commercial_retail_id: {
    id: "commercial_retail_id",
    label: "Komersial Ritel / Mal & Hotel (Golongan B-3, 7 Hari)",
    shortNote: "Operasi 7 hari, load factor ~67,5%, porsi WBP ~21,6%.",
    default_base_ratio: 0.26,
    weekend_factor: 1.00,
    daily_profile: [
      0.30, 0.28, 0.26, 0.26, 0.28, 0.32,
      0.40, 0.52, 0.68, 0.84, 0.94, 0.98,
      1.00, 1.00, 0.98, 0.96, 0.95, 0.96,
      0.98, 0.96, 0.88, 0.68, 0.44, 0.34,
    ],
  },
  industrial_shift_id: {
    id: "industrial_shift_id",
    label: "Industri 1-2 Shift (Golongan I-2 / I-3, Manufaktur)",
    shortNote: "Shift 1-2 dengan jeda 12:00, akhir pekan 45%.",
    default_base_ratio: 0.20,
    weekend_factor: 0.45,
    daily_profile: [
      0.22, 0.20, 0.20, 0.20, 0.22, 0.28,
      0.58, 0.88, 0.96, 1.00, 1.00, 0.96,
      0.78, 0.96, 1.00, 0.98, 0.95, 0.90,
      0.86, 0.82, 0.76, 0.62, 0.36, 0.25,
    ],
  },
  industrial_24h_id: {
    id: "industrial_24h_id",
    label: "Industri 24 Jam / Kontinu (Golongan I-3 / I-4, Kawasan Industri / PKS)",
    shortNote: "Operasi kontinu, load factor ~88,2%, akhir pekan 95%.",
    default_base_ratio: 0.78,
    weekend_factor: 0.95,
    daily_profile: [
      0.80, 0.79, 0.78, 0.78, 0.79, 0.82,
      0.86, 0.92, 0.96, 1.00, 1.00, 0.98,
      0.93, 0.97, 1.00, 0.98, 0.96, 0.94,
      0.92, 0.90, 0.88, 0.86, 0.84, 0.82,
    ],
  },
};

export const INDONESIA_LOAD_PRESET_LIST: IndonesiaLoadPreset[] = [
  INDONESIA_LOAD_PRESETS.residential_id,
  INDONESIA_LOAD_PRESETS.microgrid_3t_id,
  INDONESIA_LOAD_PRESETS.commercial_office_id,
  INDONESIA_LOAD_PRESETS.commercial_retail_id,
  INDONESIA_LOAD_PRESETS.industrial_shift_id,
  INDONESIA_LOAD_PRESETS.industrial_24h_id,
];

export const OLD_LOAD_PRESET_ALIASES: Record<string, IndonesiaLoadPresetId> = {
  industrial_24h: "industrial_24h_id",
  commercial_day: "commercial_office_id",
  residential_evening: "residential_id",
};

export interface TropicalSeasonalPreset {
  id: Exclude<TropicalSeasonalPresetId, "custom">;
  label: string;
  monthly_factors: number[];
}

export const TROPICAL_SEASONAL_PRESETS: Record<Exclude<TropicalSeasonalPresetId, "custom">, TropicalSeasonalPreset> = {
  tropis_datar: {
    id: "tropis_datar",
    label: "Datar Sepanjang Tahun",
    monthly_factors: [...DEFAULT_MONTHLY_12],
  },
  puncak_kemarau: {
    id: "puncak_kemarau",
    label: "Puncak Kemarau Agu-Okt",
    monthly_factors: [0.98, 0.98, 0.99, 1.00, 1.01, 1.02, 1.04, 1.07, 1.08, 1.06, 1.01, 0.99],
  },
  musim_panen_agro: {
    id: "musim_panen_agro",
    label: "Musim Panen Agroindustri",
    monthly_factors: [0.88, 0.88, 0.92, 0.95, 0.98, 1.02, 1.06, 1.10, 1.12, 1.10, 1.04, 0.95],
  },
};

export function arraysNearlyEqual(a: number[] | null | undefined, b: number[]): boolean {
  if (!Array.isArray(a) || a.length !== b.length) return false;
  return a.every((v, i) => Math.abs(v - b[i]) < 1e-6);
}

export function resolveLoadPresetId(presetId: string | null | undefined): LoadShapePresetId | null {
  if (!presetId) return null;
  if (presetId in OLD_LOAD_PRESET_ALIASES) {
    return OLD_LOAD_PRESET_ALIASES[presetId];
  }
  if (presetId in INDONESIA_LOAD_PRESETS) {
    return presetId as IndonesiaLoadPresetId;
  }
  if (presetId === "engine_default" || presetId === "custom") {
    return presetId;
  }
  return null;
}

export function detectLoadShapePreset(
  daily: number[] | null | undefined,
  explicitPresetId?: string | null,
  weekendFactor?: number | null,
): LoadShapePresetId {
  const resolvedExplicit = resolveLoadPresetId(explicitPresetId);
  if (resolvedExplicit && resolvedExplicit !== "custom") {
    if (resolvedExplicit === "engine_default" && !daily) return "engine_default";
    if (resolvedExplicit in INDONESIA_LOAD_PRESETS) {
      const p = INDONESIA_LOAD_PRESETS[resolvedExplicit as IndonesiaLoadPresetId];
      const wfMatch = weekendFactor === undefined || weekendFactor === null || Math.abs(weekendFactor - p.weekend_factor) < 1e-6;
      if (arraysNearlyEqual(daily, p.daily_profile) && wfMatch) {
        return p.id;
      }
    }
  }
  if (!daily) return "engine_default";
  for (const preset of INDONESIA_LOAD_PRESET_LIST) {
    const wfMatch = weekendFactor === undefined || weekendFactor === null || Math.abs(weekendFactor - preset.weekend_factor) < 1e-6;
    if (arraysNearlyEqual(daily, preset.daily_profile) && wfMatch) {
      return preset.id;
    }
  }
  return "custom";
}

export function detectTropicalSeasonalPreset(monthly: number[] | null | undefined): TropicalSeasonalPresetId {
  if (!monthly) return "tropis_datar";
  for (const preset of Object.values(TROPICAL_SEASONAL_PRESETS)) {
    if (arraysNearlyEqual(monthly, preset.monthly_factors)) {
      return preset.id;
    }
  }
  return "custom";
}

export function computeAutoBaseLoadKw(peakLoadKw: number, preset: IndonesiaLoadPreset): number {
  return Math.round(Math.max(0, peakLoadKw) * preset.default_base_ratio);
}
