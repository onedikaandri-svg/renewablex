import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { buildBlankProject, buildSampleProject } from "./hybrid-storage";
import { addTopologyNode, disconnectNodeFromBus, validateSystemTopology } from "./hybrid-topology";
import {
  computeBessLivePreview,
  computeBiomassLivePreview,
  computeDieselLivePreview,
  computePvLivePreview,
  computeSystemSummaryMetrics,
  countModifiedAdvancedParams,
  formatDispatchStrategyLabel,
  formatEnergyKwhOrMwh,
  formatPowerKwOrMw,
  resetComponentToDefaults,
  stripRealDataTag,
} from "./system-design-helpers";

describe("system-design-helpers", () => {
  it("menghapus tag [REAL DATA] dari nama tampilan tanpa mengubah input lain", () => {
    expect(stripRealDataTag("Pabrik Hybrid Cikarang [REAL DATA]")).toBe("Pabrik Hybrid Cikarang");
    expect(stripRealDataTag("Empty Fruit Bunch (Tandan Kosong Kelapa Sawit) [REAL DATA]")).toBe(
      "Empty Fruit Bunch (Tandan Kosong Kelapa Sawit)",
    );
    expect(stripRealDataTag("PLTS Industri")).toBe("PLTS Industri");
  });

  it("memetakan seluruh strategi EMS ke label manusiawi tanpa snake_case", () => {
    const strategies = [
      "self_consumption",
      "load_following",
      "cycle_charging",
      "peak_shaving",
      "time_of_use_arbitrage",
      "custom_ems",
    ] as const;

    for (const s of strategies) {
      const labelId = formatDispatchStrategyLabel(s, "id");
      const labelEn = formatDispatchStrategyLabel(s, "en");
      const shortId = formatDispatchStrategyLabel(s, "id", true);
      expect(labelId).not.toContain("_");
      expect(labelEn).not.toContain("_");
      expect(shortId).not.toContain("_");
      expect(labelId.startsWith("EMS:")).toBe(true);
    }
    expect(formatDispatchStrategyLabel("time_of_use_arbitrage", "id")).toBe("EMS: Arbitrase TOU");
  });

  it("memformat daya dan energi otomatis antara kW/MW dan kWh/MWh", () => {
    expect(formatPowerKwOrMw(750, "id")).toBe("750 kW");
    expect(formatPowerKwOrMw(10120, "id")).toBe("10,12 MW");
    expect(formatEnergyKwhOrMwh(600, "id")).toBe("600 kWh");
    expect(formatEnergyKwhOrMwh(2860, "id")).toBe("2,86 MWh");
  });

  it("menghitung ringkasan System Summary Strip secara akurat termasuk target isu", () => {
    const project = buildSampleProject("summary-test");
    project.components.pv.capacity_kwp = 655;
    project.components.pv.inverter_ac_kw = 600;
    project.components.biomass.rated_capacity_kw = 9465;
    project.components.bess.nominal_capacity_kwh = 2860;
    project.components.bess.max_discharge_kw = 300;
    project.load_profile.peak_load_kw = 18000;

    const valOk = validateSystemTopology(project);
    const summaryOk = computeSystemSummaryMetrics(project, valOk, "id");
    expect(summaryOk.totalGenerationKw).toBeCloseTo(10120, 4);
    expect(summaryOk.bessActive).toBe(true);
    expect(summaryOk.bessNominalKwh).toBe(2860);
    expect(summaryOk.bessDischargeKw).toBe(300);
    expect(summaryOk.peakLoadKw).toBe(18000);
    expect(summaryOk.generationBreakdown).toContain("PV 655 kWp");
    expect(summaryOk.generationBreakdown).toContain("Biomass 9,47 MW");

    // Uji BESS terputus & rasio DC/AC memicu warning pada node PV
    let warnProject = disconnectNodeFromBus(project, "node-bess");
    warnProject.components.pv.inverter_ac_kw = 200; // rasio 3.275 > 1.6
    const valWarn = validateSystemTopology(warnProject);
    const summaryWarn = computeSystemSummaryMetrics(warnProject, valWarn, "id");
    expect(summaryWarn.bessActive).toBe(false);
    expect(summaryWarn.totalGenerationKw).toBeCloseTo(10120, 4);
    expect(summaryWarn.firstIssueNodeId).toBe("node-pv");

    // Uji mode beban CSV tanpa loadPreview membaca nilai puncak CSV
    const csvProject = buildBlankProject("CSV Peak");
    csvProject.load_profile.mode = "csv";
    csvProject.load_profile.csv_text = "hour,load_kw\n0,120\n1,480.5\n2,210\n";
    const csvSummary = computeSystemSummaryMetrics(csvProject, validateSystemTopology(csvProject), "id");
    expect(csvSummary.peakLoadKw).toBeCloseTo(480.5, 4);
  });

  it("menghitung pratinjau input PV, BESS, Biomass, dan Diesel dengan aman", () => {
    const p = buildSampleProject("preview-test");

    const pvPrev = computePvLivePreview(p.components.pv);
    expect(pvPrev.dcAcRatio).toBeCloseTo(500 / 420, 4);
    expect(pvPrev.isNormalRange).toBe(true);

    const bessPrev = computeBessLivePreview(p.components.bess);
    // 600 kWh * (0.95 - 0.20) = 450 kWh / 300 kW = 1.5 jam; C-rate = 300 / 600 = 0.5 C
    expect(bessPrev.usableCapacityKwh).toBeCloseTo(450, 4);
    expect(bessPrev.dischargeDurationHours).toBeCloseTo(1.5, 4);
    expect(bessPrev.effectiveCRate).toBeCloseTo(0.5, 4);

    // Biomass tanpa override kadar air menghitung SFC dan cek batas pasokan
    const bioPrev = computeBiomassLivePreview(p.components.biomass, null);
    expect(bioPrev.moistureOverridden).toBe(false);
    expect(bioPrev.sfcKgPerKwh).toBeCloseTo(13.5 / 8.5, 4);
    expect(bioPrev.fullLoadTonsPerHour).toBeCloseTo((250 * (13.5 / 8.5)) / 1000, 4);
    expect(bioPrev.fullLoadTonsPerMonth).toBeCloseTo(bioPrev.fullLoadTonsPerHour! * 730, 4);
    // 250 kW * 1.588 kg/kWh * 730 jam = ~289.85 ton/bulan > supply_limit_tons 220
    expect(bioPrev.supplyWarning).toBe(true);

    // Biomass dengan override kadar air menyembunyikan SFC
    const bioOverride = computeBiomassLivePreview({ ...p.components.biomass, moisture_fraction: 0.35 }, null);
    expect(bioOverride.moistureOverridden).toBe(true);
    expect(bioOverride.sfcKgPerKwh).toBeNull();
    expect(bioOverride.fullLoadTonsPerHour).toBeNull();

    // Diesel: no_load default 0.08 * 250 = 20 L/h + 0.25 * 250 = 82.5 L/h
    const dieselPrev = computeDieselLivePreview(p.components.diesel);
    expect(dieselPrev.fullLoadLitersPerHour).toBeCloseTo(82.5, 4);
  });

  it("mereset parameter komponen ke default tanpa mengubah status koneksi dan menghitung parameter lanjutan yang diubah", () => {
    let p = buildSampleProject("reset-test");
    p = addTopologyNode(p, "diesel", { autoConnect: false });
    expect(p.components.diesel.enabled).toBe(false);

    p.components.pv.annual_degradation_fraction = 0.01;
    p.components.pv.albedo = 0.35;
    expect(countModifiedAdvancedParams(p, "pv")).toBe(2);

    const resetPv = resetComponentToDefaults(p, "pv");
    expect(resetPv.components.pv.enabled).toBe(true);
    expect(resetPv.components.pv.annual_degradation_fraction).toBe(0.005);
    expect(countModifiedAdvancedParams(resetPv, "pv")).toBe(0);

    // Diesel yang terputus tetap terputus setelah direset
    p.components.diesel.rated_capacity_kw = 500;
    p.components.diesel.slope_liters_per_kwh = 0.32;
    expect(countModifiedAdvancedParams(p, "diesel")).toBe(1);
    const resetDiesel = resetComponentToDefaults(p, "diesel");
    expect(resetDiesel.components.diesel.enabled).toBe(false);
    expect(resetDiesel.components.diesel.rated_capacity_kw).toBe(250);
  });

  it("memastikan halaman system, kanvas, dan inspektor bersih dari em dash, en dash, dan istilah terlarang", () => {
    const files = [
      path.resolve(__dirname, "../app/hybrid/[projectId]/system/page.tsx"),
      path.resolve(__dirname, "../components/hybrid/SchematicCanvas.tsx"),
      path.resolve(__dirname, "../components/hybrid/ComponentInspector.tsx"),
      path.resolve(__dirname, "../components/hybrid/BiomassConservativeFields.tsx"),
      path.resolve(__dirname, "./system-design-helpers.ts"),
    ];
    const forbiddenLiterals = [
      "\u2014",
      "\u2013",
      "Setara SAM",
      "PVWatts",
      "[REAL DATA]",
      "docs/assumptions.md",
      "IPCC/DEFRA",
      "Excel",
      "Posisi kanvas",
    ];
    for (const filePath of files) {
      const content = fs.readFileSync(filePath, "utf-8");
      for (const literal of forbiddenLiterals) {
        expect(content, `${path.basename(filePath)} masih mengandung "${literal}"`).not.toContain(literal);
      }
    }
  });
});
