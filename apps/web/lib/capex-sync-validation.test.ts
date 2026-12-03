import { describe, expect, it } from "vitest";
import { formatEditableNumber, parseFormattedNumberInput } from "@/components/hybrid/NumberField";
import {
  computeActiveCapexBreakdown,
  getActiveSystemComponents,
  getEffectiveCapexWarnings,
  hasActiveGeneratingComponent,
  hasNegativeCapexInput,
} from "@/lib/economics-helpers";
import { buildHybridSimulatePayload } from "@/lib/hybrid-api";
import { buildSampleProject } from "@/lib/hybrid-storage";
import { connectTopologyNodes, disconnectNodeFromBus, getNodeIdForKind } from "@/lib/hybrid-topology";

describe("Sinkronisasi Desain Sistem -> CAPEX, Skala Angka, & Validasi 2-Tingkat", () => {
  it("mensanitasi payload simulasi saat hanya Biomass 7.000 kWe aktif dan PV/BESS non-aktif menyimpan draf lama", () => {
    const project = buildSampleProject("bio-only-7mw");
    project.components.pv.enabled = false;
    project.components.pv.capacity_kwp = 5000;
    project.components.pv.inverter_ac_kw = 4500;
    project.components.bess.enabled = false;
    project.components.bess.nominal_capacity_kwh = 5000;
    project.components.biomass.enabled = true;
    project.components.biomass.rated_capacity_kw = 7000;
    project.finance.biomass_capex_per_kw = 40_250_000;
    project.finance.pv_capex = 5_000_000_000;
    project.finance.bess_capex = 2_000_000_000;

    const active = getActiveSystemComponents(project);
    expect(active.map((a) => a.key)).toEqual(["biomass"]);
    expect(active[0].capacity).toBe(7000);

    const capex = computeActiveCapexBreakdown(project);
    expect(capex.pv).toBe(0);
    expect(capex.bess).toBe(0);
    expect(capex.biomass).toBe(7000 * 40_250_000);

    const payload = buildHybridSimulatePayload(project) as {
      components: {
        pv: { enabled: boolean; capacity_kwp: number; inverter_ac_kw: number };
        bess: { enabled: boolean };
        biomass: { enabled: boolean; rated_capacity_kw: number };
      };
      finance: {
        pv_capex_per_kwp: number;
        bess_capex_per_kwh: number;
        pv_capex?: number;
        bess_capex?: number;
      };
    };

    expect(payload.components.pv.enabled).toBe(false);
    expect(payload.components.pv.capacity_kwp).toBe(0);
    expect(payload.components.pv.inverter_ac_kw).toBe(0);
    expect(payload.components.bess.enabled).toBe(false);
    expect(payload.components.biomass.enabled).toBe(true);
    expect(payload.components.biomass.rated_capacity_kw).toBe(7000);
    expect(payload.finance.pv_capex_per_kwp).toBe(0);
    expect(payload.finance.bess_capex_per_kwh).toBe(0);
    expect(payload.finance.pv_capex).toBeUndefined();
    expect(payload.finance.bess_capex).toBeUndefined();
  });

  it("mempertahankan draf kapasitas dan CAPEX PV saat dimatikan lalu diaktifkan kembali di topologi", () => {
    let project = buildSampleProject("draft-keep");
    project.components.pv.capacity_kwp = 1250;
    project.finance.pv_capex_per_kwp = 11_500_000;

    project = disconnectNodeFromBus(project, getNodeIdForKind("pv"));
    expect(project.components.pv.enabled).toBe(false);
    expect(project.components.pv.capacity_kwp).toBe(1250);
    expect(project.finance.pv_capex_per_kwp).toBe(11_500_000);

    const reconnected = connectTopologyNodes(project, getNodeIdForKind("pv"), getNodeIdForKind("ac_bus"));
    expect(reconnected.error).toBeUndefined();
    expect(reconnected.project.components.pv.enabled).toBe(true);
    expect(reconnected.project.components.pv.capacity_kwp).toBe(1250);
    expect(reconnected.project.finance.pv_capex_per_kwp).toBe(11_500_000);
  });

  it("tidak memotong skala angka 40.250.000 di locale ID dan memberi multiplier 100x untuk 402.500", () => {
    expect(parseFormattedNumberInput("40250000", "id")).toBe(40_250_000);
    expect(parseFormattedNumberInput("40.250.000", "id")).toBe(40_250_000);
    expect(parseFormattedNumberInput("40,250,000", "en")).toBe(40_250_000);

    const editable = formatEditableNumber(40_250_000.5, "id");
    expect(editable).toBe("40250000,5");
    expect(parseFormattedNumberInput(editable, "id")).toBe(40_250_000.5);

    const project = buildSampleProject("scale-warn");
    project.components.pv.enabled = false;
    project.components.bess.enabled = false;
    project.components.biomass.enabled = true;
    project.components.biomass.rated_capacity_kw = 7000;
    project.finance.biomass_capex_per_kw = 402_500;

    const warnings = getEffectiveCapexWarnings(project);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].code).toBe("low_unit_rate_warning");
    expect(warnings[0].component).toBe("biomass");
    expect(warnings[0].suggested_multiplier).toBe(100);
  });

  it("menerapkan validasi 2-tingkat: CAPEX 0 memicu soft warning tanpa memblokir simulasi", () => {
    const project = buildSampleProject("brownfield-zero");
    project.components.pv.enabled = true;
    project.components.pv.capacity_kwp = 300;
    project.components.bess.enabled = false;
    project.components.biomass.enabled = false;
    project.finance.pv_capex_per_kwp = 0;

    expect(hasActiveGeneratingComponent(project)).toBe(true);
    expect(hasNegativeCapexInput(project)).toBe(false);

    const warnings = getEffectiveCapexWarnings(project);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].code).toBe("zero_capex_active_component");
    expect(warnings[0].severity).toBe("warning");

    // Hard error jika 0 pembangkit aktif atau nilai negatif
    project.components.pv.enabled = false;
    expect(hasActiveGeneratingComponent(project)).toBe(false);
    project.components.pv.enabled = true;
    project.finance.pv_capex_per_kwp = -1;
    expect(hasNegativeCapexInput(project)).toBe(true);
  });
});
