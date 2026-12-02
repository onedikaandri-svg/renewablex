import { describe, expect, it } from "vitest";
import {
  autoSizeElectricalNetworkClient,
  buildEquipmentScheduleCsv,
  computeCablePreview,
  computeNetworkPreviewMap,
  computeTransformerPreview,
  DEFAULT_HYBRID_20KV_PRESET,
  DEFAULT_LV_SIMPLE_PRESET,
  deriveTransformerLossesPreview,
  IEC_CABLE_CATALOG,
  syncProjectCapacitiesToSld,
} from "./electrical-preview";
import { buildSampleProject } from "./hybrid-storage";
import type { CableFeederConfig, ElectricalNetworkConfig, TransformerNodeConfig } from "./hybrid-types";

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

  it("maps DEFAULT_HYBRID_20KV_PRESET and DEFAULT_LV_SIMPLE_PRESET and builds BoQ CSV", () => {
    expect(DEFAULT_HYBRID_20KV_PRESET.panels).toHaveLength(7);
    expect(DEFAULT_HYBRID_20KV_PRESET.transformers).toHaveLength(4);
    expect(DEFAULT_HYBRID_20KV_PRESET.cables).toHaveLength(15);
    expect(DEFAULT_HYBRID_20KV_PRESET.source_nodes).toHaveLength(5);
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

    expect(DEFAULT_LV_SIMPLE_PRESET.panels).toHaveLength(1);
    expect(DEFAULT_LV_SIMPLE_PRESET.transformers).toHaveLength(0);
    expect(DEFAULT_LV_SIMPLE_PRESET.cables).toHaveLength(3);
    const lvPreview = computeNetworkPreviewMap(DEFAULT_LV_SIMPLE_PRESET, { pv: 250, bess: 150 });
    expect(lvPreview.cables["cbl-pv-lv"]?.peakPowerKw).toBeCloseTo(250, 4);
  });

  it("distributes power proportionally across multi-unit source_nodes of the same kind", () => {
    const multiPvNet: ElectricalNetworkConfig = {
      main_outgoing_node_id: "lv-main",
      component_node_map: { pv: "pv-1", load: "load-1" },
      source_nodes: [
        { id: "pv-1", name: "PV Unit 1", kind: "pv", voltage_v: 400, rated_kw: 400 },
        { id: "pv-2", name: "PV Unit 2", kind: "pv", voltage_v: 400, rated_kw: 200 },
        { id: "load-1", name: "Load", kind: "load", voltage_v: 400, rated_kw: 500 },
      ],
      panels: [
        {
          id: "lv-main",
          name: "LV Main",
          category: "lv_panel",
          voltage_v: 400,
          busbar_rating_a: 1600,
          phases: "3P4W",
        },
      ],
      transformers: [],
      cables: [
        {
          id: "cbl-pv1",
          name: "C1",
          source_id: "pv-1",
          target_id: "lv-main",
          conductor: "Cu",
          insulation: "XLPE/PVC",
          voltage_class: "0.6/1kV",
          cross_section_mm2: 240,
          parallel_runs: 2,
          length_m: 30,
        },
        {
          id: "cbl-pv2",
          name: "C2",
          source_id: "pv-2",
          target_id: "lv-main",
          conductor: "Cu",
          insulation: "XLPE/PVC",
          voltage_class: "0.6/1kV",
          cross_section_mm2: 185,
          parallel_runs: 1,
          length_m: 30,
        },
      ],
    };

    const map = computeNetworkPreviewMap(multiPvNet, { pv: 600 });
    expect(map.cables["cbl-pv1"]?.peakPowerKw).toBeCloseTo(400, 4);
    expect(map.cables["cbl-pv2"]?.peakPowerKw).toBeCloseTo(200, 4);
  });

  it("syncs project capacities and auto-sizes 15 MW hybrid project to 0 errors", () => {
    const project = buildSampleProject();
    project.components.pv.enabled = true;
    project.components.pv.capacity_kwp = 4500;
    project.components.pv.inverter_ac_kw = 4000;
    project.components.bess.enabled = true;
    project.components.bess.max_discharge_kw = 2000;
    project.components.biomass.enabled = true;
    project.components.biomass.rated_capacity_kw = 10000;
    project.load_profile.peak_load_kw = 15000;

    const synced = syncProjectCapacitiesToSld(DEFAULT_HYBRID_20KV_PRESET, project);
    expect(synced.source_nodes?.find((s) => s.kind === "pv")?.rated_kw).toBe(4000);
    expect(synced.source_nodes?.find((s) => s.kind === "biomass")?.rated_kw).toBe(10000);

    const peaks = { pv: 4000, bess: 2000, biomass: 10000, diesel: 0, load: 15000 };
    const sized = autoSizeElectricalNetworkClient(synced, peaks);
    const preview = computeNetworkPreviewMap(sized, peaks);

    expect(sized.source_nodes?.find((s) => s.kind === "pv")?.voltage_v).toBe(800);
    expect(sized.source_nodes?.find((s) => s.kind === "biomass")?.voltage_v).toBe(11000);

    for (const tr of Object.values(preview.transformers)) {
      expect(tr.loadingPct).toBeLessThanOrEqual(80);
      expect(tr.status).toBe("ok");
    }
    for (const c of Object.values(preview.cables)) {
      expect(c.voltageDropPct).toBeLessThanOrEqual(2.5);
      expect(c.status).toBe("ok");
    }
  });
});
