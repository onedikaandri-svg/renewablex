import { describe, expect, it } from "vitest";
import {
  formatDispatchStrategyLabel,
  formatFuelPresetLabel,
  formatMultiYearModeLabel,
} from "./hybrid-display-labels";

describe("hybrid-display-labels", () => {
  it("memetakan strategi EMS ke label manusiawi 3 bahasa tanpa slug garis bawah", () => {
    expect(formatDispatchStrategyLabel("load_following", "id")).toBe("Mengikuti Beban (Load Following)");
    expect(formatDispatchStrategyLabel("load_following", "en")).toBe("Load Following");
    expect(formatDispatchStrategyLabel("peak_shaving", "id")).toBe("Pemangkasan Beban Puncak (Peak Shaving)");
    expect(formatDispatchStrategyLabel("self_consumption", "id")).toContain("Konsumsi Sendiri");
    expect(formatDispatchStrategyLabel("wbp_peak_shaving", "en")).toContain("WBP");
    for (const id of ["self_consumption", "load_following", "peak_shaving", "custom_ems"] as const) {
      for (const lang of ["id", "en", "ja"] as const) {
        expect(formatDispatchStrategyLabel(id, lang)).not.toContain("_");
      }
    }
  });

  it("mengembalikan id mentah bila strategi tidak dikenal agar UI tidak kosong", () => {
    expect(formatDispatchStrategyLabel("strategi_baru", "id")).toBe("strategi_baru");
  });

  it("melabeli mode multi-tahun tanpa kode mentah dan menyertakan umur proyek", () => {
    expect(formatMultiYearModeLabel("scaled_year_1", "id", 25)).toBe(
      "Mode Cepat Proyeksi Tahun 1 (Rekomendasi)",
    );
    expect(formatMultiYearModeLabel("full_hourly", "id", 25)).toContain("25 Tahun");
    expect(formatMultiYearModeLabel("full_hourly", "en", 25)).not.toContain("full_hourly");
    expect(formatMultiYearModeLabel("mode_baru", "id", 25)).toBe("mode_baru");
  });

  it("melabeli preset bahan bakar biomass tanpa slug mentah", () => {
    expect(formatFuelPresetLabel("efb")).toBe("EFB / Tandan Kosong Sawit");
    expect(formatFuelPresetLabel("pks")).toBe("PKS / Cangkang Sawit");
    expect(formatFuelPresetLabel("preset_baru")).toBe("preset_baru");
  });
});
