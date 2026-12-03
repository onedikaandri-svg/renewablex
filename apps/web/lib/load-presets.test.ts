import { describe, expect, it } from "vitest";
import {
  computeAutoBaseLoadKw,
  detectLoadShapePreset,
  detectTropicalSeasonalPreset,
  INDONESIA_LOAD_PRESETS,
  INDONESIA_LOAD_PRESET_LIST,
  resolveLoadPresetId,
  TROPICAL_SEASONAL_PRESETS,
} from "./load-presets";

describe("load-presets", () => {
  it("memiliki 6 preset standar Indonesia dengan vektor 24 jam valid", () => {
    expect(INDONESIA_LOAD_PRESET_LIST).toHaveLength(6);
    for (const preset of INDONESIA_LOAD_PRESET_LIST) {
      expect(preset.daily_profile).toHaveLength(24);
      expect(preset.default_base_ratio).toBeGreaterThan(0);
      expect(preset.default_base_ratio).toBeLessThan(1);
      expect(preset.weekend_factor).toBeGreaterThan(0);
      expect(preset.weekend_factor).toBeLessThanOrEqual(1);
    }
  });

  it("menghitung beban dasar otomatis sesuai rasio preset", () => {
    expect(computeAutoBaseLoadKw(2500, INDONESIA_LOAD_PRESETS.residential_id)).toBe(300);
    expect(computeAutoBaseLoadKw(1000, INDONESIA_LOAD_PRESETS.industrial_24h_id)).toBe(780);
  });

  it("memetakan alias preset lama ke ID standar Indonesia", () => {
    expect(resolveLoadPresetId("industrial_24h")).toBe("industrial_24h_id");
    expect(resolveLoadPresetId("commercial_day")).toBe("commercial_office_id");
    expect(resolveLoadPresetId("residential_evening")).toBe("residential_id");
  });

  it("mendeteksi preset harian dan musiman tropis dengan benar", () => {
    const office = INDONESIA_LOAD_PRESETS.commercial_office_id;
    expect(detectLoadShapePreset(office.daily_profile, office.id, office.weekend_factor)).toBe("commercial_office_id");
    expect(detectTropicalSeasonalPreset(TROPICAL_SEASONAL_PRESETS.puncak_kemarau.monthly_factors)).toBe("puncak_kemarau");
    expect(detectTropicalSeasonalPreset([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.3])).toBe("custom");
  });
});
