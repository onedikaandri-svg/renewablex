import { describe, expect, it } from "vitest";
import {
  buildEquipmentScheduleCsv,
  computeCablePreview,
  computeNetworkPreviewMap,
  computeTransformerPreview,
  DEFAULT_HYBRID_20KV_PRESET,
  deriveTransformerLossesPreview,
  IEC_CABLE_CATALOG,
} from "./electrical-preview";
import type { CableFeederConfig, TransformerNodeConfig } from "./hybrid-types";

describe("electrical-preview", () => {
  it("computes cable ampacity, deltaV%, and halves losses when parallel_runs doubles", () => {
    const baseCable: CableFeederConfig = {
      id: "cbl-test",
      name: "Feeder Uji",
      source_id: "pv",
      target_id: "lv-panel-1",
      conductor: "Cu",
      insulation: "XLPE/PVC",
      voltage_class: "0.6/1kV",
      cross_section_mm2: 240,
      parallel_runs: 1,
      length_m: 100,
      derating_factor: 0.85,
      power_factor: 0.95,
      max_voltage_drop_pct: 3.0,
    };

    const spec = IEC_CABLE_CATALOG["Cu|0.6/1kV|240"];
    const pKw = 200;
    const vLl = 400;
    const iExpected = (pKw * 1000) / (Math.sqrt(3) * vLl * 0.95);
    const effAmpExpected = 1 * spec.base_ampacity_a * 0.85;

    const m1 = computeCablePreview(baseCable, vLl, pKw);
    expect(m1.peakCurrentA).toBeCloseTo(iExpected, 4);
    expect(m1.effectiveAmpacityA).toBeCloseTo(effAmpExpected, 4);
    expect(m1.status).toBe("ok");

    const m2 = computeCablePreview({ ...baseCable, parallel_runs: 2 }, vLl, pKw);
    expect(m2.effectiveAmpacityA).toBeCloseTo(m1.effectiveAmpacityA * 2, 4);
    expect(m2.voltageDropPct).toBeCloseTo(m1.voltageDropPct / 2, 4);
    expect(m2.peakLossKw).toBeCloseTo(m1.peakLossKw / 2, 4);
  });

  it("derives transformer P0/Pk (18%/82%) and flags loading thresholds", () => {
    const { p0Kw, pkKw } = deriveTransformerLossesPreview(1000, 98.0);
    const total = 1000 * (1 / 0.98 - 1);
    expect(p0Kw).toBeCloseTo(total * 0.18, 6);
    expect(pkKw).toBeCloseTo(total * 0.82, 6);

    const trafo: TransformerNodeConfig = {
      id: "tr-test",
      name: "Trafo Uji",
      role: "step_up",
      rating_kva: 1000,
      primary_voltage_v: 400,
      secondary_voltage_v: 20000,
      nominal_efficiency_pct: 98.5,
    };

    expect(computeTransformerPreview(trafo, 500).status).toBe("ok");
    expect(computeTransformerPreview(trafo, 855).status).toBe("warning");
    expect(computeTransformerPreview(trafo, 1000).status).toBe("error");
  });

  it("maps DEFAULT_HYBRID_20KV_PRESET completely and builds BoQ CSV", () => {
    expect(DEFAULT_HYBRID_20KV_PRESET.panels).toHaveLength(7);
    expect(DEFAULT_HYBRID_20KV_PRESET.transformers).toHaveLength(4);
    expect(DEFAULT_HYBRID_20KV_PRESET.cables).toHaveLength(14);
    expect(DEFAULT_HYBRID_20KV_PRESET.main_outgoing_node_id).toBe("mv-outgoing");

    const previewMap = computeNetworkPreviewMap(DEFAULT_HYBRID_20KV_PRESET, {
      pv: 420,
      bess: 300,
      biomass: 250,
      diesel: 250,
    });

    expect(previewMap.totalPeakLossKw).toBeGreaterThan(0);
    expect(previewMap.totalElectricalCapex).toBeGreaterThan(0);
    expect(previewMap.cables["cbl-pv-lv1"]?.status).toBe("ok");

    const csv = buildEquipmentScheduleCsv(DEFAULT_HYBRID_20KV_PRESET, previewMap, "id");
    expect(csv).toContain("Total Estimasi CAPEX Kelistrikan");
    expect(csv).toContain('"C1"');
    expect(csv).toContain("Feeder PV ke LV AC Panel 1");
  });
});
