import type { LangCode } from "./preferences";
import { tr } from "./preferences";

// Peta label manusiawi untuk nilai enum mentah yang tampil di UI.
// Nilai state dan payload API tidak berubah, hanya teks yang dibaca pengguna.
// Bila id tidak dikenal, id mentah dikembalikan agar UI tidak pernah kosong.
const DISPATCH_STRATEGY_LABELS: Record<string, { en: string; id: string; ja: string }> = {
  self_consumption: {
    en: "Self-Consumption",
    id: "Konsumsi Sendiri (Self-Consumption)",
    ja: "自家消費優先 (Self-Consumption)",
  },
  load_following: {
    en: "Load Following",
    id: "Mengikuti Beban (Load Following)",
    ja: "負荷追従 (Load Following)",
  },
  cycle_charging: {
    en: "Cycle Charging",
    id: "Pengisian Siklus (Cycle Charging)",
    ja: "サイクル充電 (Cycle Charging)",
  },
  peak_shaving: {
    en: "Peak Shaving",
    id: "Pemangkasan Beban Puncak (Peak Shaving)",
    ja: "ピークカット (Peak Shaving)",
  },
  time_of_use_arbitrage: {
    en: "Time-of-Use Arbitrage",
    id: "Arbitrase Tarif Waktu (Time-of-Use)",
    ja: "時間帯別料金裁定 (Time-of-Use)",
  },
  wbp_peak_shaving: {
    en: "PLN WBP Peak Shaving (18:00-22:00)",
    id: "Prioritas Pangkas WBP (18:00-22:00)",
    ja: "WBPピークカット優先 (18:00-22:00)",
  },
  custom_ems: {
    en: "Custom Supervisory EMS Rules",
    id: "Aturan EMS Kustom (Supervisory Controller)",
    ja: "カスタム監視EMSルール (Supervisory Controller)",
  },
};

export function formatDispatchStrategyLabel(strategyId: string, lang: LangCode): string {
  const entry = DISPATCH_STRATEGY_LABELS[strategyId];
  if (!entry) return strategyId;
  return tr(lang, entry.en, entry.id, entry.ja);
}

export function formatMultiYearModeLabel(mode: string, lang: LangCode, lifetimeYears: number): string {
  if (mode === "full_hourly") {
    return tr(
      lang,
      `Full ${lifetimeYears}-Year Hourly Simulation via Async Job`,
      `Simulasi Penuh ${lifetimeYears} Tahun per Jam via Job Asinkron`,
      `全${lifetimeYears}年間・時間別フルシミュレーション`,
    );
  }
  if (mode === "scaled_year_1") {
    return tr(
      lang,
      "Fast Scaled Year 1 Mode (Recommended)",
      "Mode Cepat Proyeksi Tahun 1 (Rekomendasi)",
      "高速1年目スケールモード（推奨）",
    );
  }
  return mode;
}

const FUEL_PRESET_LABELS: Record<string, string> = {
  efb: "EFB / Tandan Kosong Sawit",
  pks: "PKS / Cangkang Sawit",
  wood_pellet: "Wood Pellet",
  woodchip: "Woodchip / Serpihan Kayu",
  rice_husk: "Rice Husk / Sekam Padi",
};

export function formatFuelPresetLabel(preset: string): string {
  return FUEL_PRESET_LABELS[preset] ?? preset;
}
