import { describe, expect, it, beforeEach } from "vitest";
import { getActiveComponents } from "@/lib/active-components";
import { buildHybridSimulatePayload } from "@/lib/hybrid-api";
import { buildSampleProject } from "@/lib/hybrid-storage";
import {
  discardTabChanges,
  getDirtyEconomicsSubTabs,
  isTabDirty,
  projectStorageAdapter,
  saveProjectSnapshot,
} from "@/lib/project-persistence";

describe("active-components & payload sanitization", () => {
  it("mengenali Biomass-only 12 MW EFB dan mensanitasi komponen non-aktif", () => {
    const p = buildSampleProject("bio-only");
    p.components.pv.enabled = false;
    p.components.bess.enabled = false;
    p.components.diesel.enabled = false;
    p.components.biomass.enabled = true;
    p.components.biomass.rated_capacity_kw = 12000;
    p.simulation.dispatch_params.allow_grid_import = false;

    const active = getActiveComponents(p);
    expect(active.pv).toBe(false);
    expect(active.bess).toBe(false);
    expect(active.biomass).toBe(true);
    expect(active.diesel).toBe(false);
    expect(active.hasActiveSource).toBe(true);
    expect(active.activeSources).toEqual(["biomass"]);

    // Preserved draft tetap ada di objek project
    expect(p.components.pv.capacity_kwp).toBeGreaterThan(0);

    // Payload simulasi memaksa komponen non-aktif ke 0 / false
    const payload = buildHybridSimulatePayload(p) as Record<string, Record<string, unknown>>;
    expect((payload.components as Record<string, Record<string, unknown>>).pv.enabled).toBe(false);
    expect((payload.components as Record<string, Record<string, unknown>>).pv.capacity_kwp).toBe(0);
    expect((payload.components as Record<string, Record<string, unknown>>).bess.enabled).toBe(false);
    expect(payload.finance.pv_capex_per_kwp).toBe(0);
    expect(payload.finance.bess_capex_per_kwh).toBe(0);
    expect(payload.finance.inverter_replacement_year).toBeNull();
    expect(payload.finance.pv_om_fraction_of_capex).toBe(0);
    expect(payload.finance.bess_fixed_om_per_kwh_year).toBe(0);
  });

  it("menolak 0 sumber aktif dan mengakui Grid Import sebagai sumber aktif", () => {
    const p = buildSampleProject("empty-sources");
    p.components.pv.enabled = false;
    p.components.bess.enabled = true;
    p.components.biomass.enabled = false;
    p.components.diesel.enabled = false;
    p.simulation.dispatch_params.allow_grid_import = false;

    expect(getActiveComponents(p).hasActiveSource).toBe(false);

    p.simulation.dispatch_params.allow_grid_import = true;
    const withGrid = getActiveComponents(p);
    expect(withGrid.hasActiveSource).toBe(true);
    expect(withGrid.activeSources).toEqual(["grid"]);
  });
});

describe("project-persistence: draft vs saved snapshot & dirty state", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "window", {
      value: {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => { store.set(k, v); },
          removeItem: (k: string) => { store.delete(k); },
        },
        dispatchEvent: () => true,
      },
      configurable: true,
    });
  });

  it("melacak dirty state per tab, membatalkan perubahan, dan menyimpan snapshot ke localStorage", () => {
    const saved = buildSampleProject("persist-1");
    saveProjectSnapshot(saved.id, saved);

    const draft = structuredClone(saved);
    expect(isTabDirty(draft, saved, "economics")).toBe(false);

    draft.finance.discount_rate = 0.12;
    expect(isTabDirty(draft, saved, "economics")).toBe(true);
    expect(isTabDirty(draft, saved, "location")).toBe(false);

    // Batalkan mengembalikan slice tab ke saved
    const discarded = discardTabChanges(draft, saved, "economics");
    expect(discarded.finance.discount_rate).toBe(saved.finance.discount_rate);
    expect(isTabDirty(discarded, saved, "economics")).toBe(false);

    // Simpan perubahan
    draft.finance.discount_rate = 0.14;
    const res = saveProjectSnapshot(draft.id, draft);
    expect(res.project.finance.discount_rate).toBe(0.14);
    expect(res.lastSavedAt).toBeTruthy();
    expect(isTabDirty(draft, res.project, "economics")).toBe(false);
  });

  it("projectStorageAdapter menyimpan dan memuat proyek dari localStorage serta getDirtyEconomicsSubTabs melacak 5 sub-tab Ekonomi", () => {
    const base = buildSampleProject("persist-econ");
    const savedRes = projectStorageAdapter.save(base.id, base);
    const loaded = projectStorageAdapter.load(base.id);
    expect(loaded?.id).toBe(base.id);
    expect(savedRes.lastSavedAt).toBeTruthy();

    const draft = structuredClone(savedRes.project);
    expect(getDirtyEconomicsSubTabs(draft, savedRes.project).size).toBe(0);

    draft.finance.pv_capex_per_kwp = (draft.finance.pv_capex_per_kwp ?? 0) + 500000;
    const dirtyAfterCapex = getDirtyEconomicsSubTabs(draft, savedRes.project);
    expect(dirtyAfterCapex.has("capex")).toBe(true);
    expect(dirtyAfterCapex.has("tariffs")).toBe(false);

    draft.finance.grid_import_tariff_per_kwh = 1699;
    const dirtyAfterTariff = getDirtyEconomicsSubTabs(draft, savedRes.project);
    expect(dirtyAfterTariff.has("capex")).toBe(true);
    expect(dirtyAfterTariff.has("tariffs")).toBe(true);
    expect(dirtyAfterTariff.has("general")).toBe(false);
  });
});
