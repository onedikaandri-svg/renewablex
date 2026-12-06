import { describe, expect, it } from "vitest";
import { buildSampleProject } from "./hybrid-storage";
import type { HybridProjectConfig, HybridSimulateResponse } from "./hybrid-types";
import {
  extractProjectFolders,
  extractProjectTags,
  filterAndSortProjects,
  type ProjectFilterState,
} from "./project-organization";

function makeProject(
  id: string,
  name: string,
  updatedAt: string,
  extra?: {
    tags?: string[];
    client_name?: string;
    folder_label?: string;
  },
): HybridProjectConfig {
  const base = buildSampleProject();
  return {
    ...base,
    id,
    updatedAt,
    project: {
      ...base.project,
      project_name: name,
      ...(extra ?? {}),
    },
  };
}

function makeResult(status: "viable" | "marginal" | "unviable"): HybridSimulateResponse {
  return {
    engine_version: "0.8.0",
    contract_version: "0.8",
    config_hash: "abc123",
    calculated_at: "2026-12-06T00:00:00Z",
    project_name: "Test",
    dispatch_strategy: "load_following",
    weather_source: "pvgis_tmy",
    summary: {
      steps_count: 8760,
      step_minutes: 60,
      total_load_kwh: 1000,
      pv_generation_kwh: 800,
      biomass_generation_kwh: 0,
      served_load_kwh: 1000,
      unmet_load_kwh: 0,
      curtailment_kwh: 0,
      renewable_fraction: 0.8,
      peak_load_kw: 100,
      peak_pv_kw: 100,
      bess_throughput_kwh: 0,
      bess_cycles_equivalent: 0,
      biomass_fuel_tons: 0,
      grid_import_kwh: 200,
      grid_export_kwh: 0,
      co2_emissions_kg: 100,
    },
    finance_summary: {
      currency_code: "IDR",
      tax_model: "pre_tax",
      revenue_mode: "avoided_cost",
      project_lifetime_years: 25,
      discount_rate: 0.08,
      gross_capex: 1_000_000_000,
      capital_grant: 0,
      net_capex: 1_000_000_000,
      total_npc: 1_200_000_000,
      lcoe: 1200,
      npv: 500_000_000,
      irr: 0.14,
      irr_status: "ok",
      simple_payback_years: 6.5,
      simple_payback_status: "recovered",
      viability_status: status,
    },
  } as unknown as HybridSimulateResponse;
}

const DEFAULT_FILTER: ProjectFilterState = {
  query: "",
  viability: "all",
  folder: "all",
  tag: "all",
  sortBy: "updated_desc",
};

describe("project-organization", () => {
  it("handles legacy projects without tags, client_name, or folder_label", () => {
    const legacy = makeProject("p-legacy", "Proyek Lama", "2026-12-01T10:00:00Z");
    delete legacy.project.tags;
    delete legacy.project.client_name;
    delete legacy.project.folder_label;

    expect(extractProjectFolders([legacy])).toEqual([]);
    expect(extractProjectTags([legacy])).toEqual([]);
    expect(filterAndSortProjects([legacy], {}, DEFAULT_FILTER)).toHaveLength(1);
  });

  it("extracts unique sorted folders and tags", () => {
    const projects = [
      makeProject("p1", "A", "2026-12-01T10:00:00Z", {
        folder_label: "Sumatra",
        tags: ["BESS", "PV"],
      }),
      makeProject("p2", "B", "2026-12-02T10:00:00Z", {
        folder_label: "Jawa",
        tags: ["pv", "Industri"],
      }),
      makeProject("p3", "C", "2026-12-03T10:00:00Z", {
        folder_label: "  Sumatra  ",
        tags: ["  ", "Biomass"],
      }),
    ];

    expect(extractProjectFolders(projects)).toEqual(["Jawa", "Sumatra"]);
    expect(extractProjectTags(projects)).toEqual(["BESS", "Biomass", "Industri", "PV"]);
  });

  it("filters by search query across project_name, client_name, folder_label, and tags", () => {
    const p1 = makeProject("p1", "Pabrik Sawit Riau", "2026-12-01T10:00:00Z", {
      client_name: "PT Agro Nusantara",
      folder_label: "Sumatra",
      tags: ["biomass", "off-grid"],
    });
    const p2 = makeProject("p2", "Gudang Cikarang", "2026-12-02T10:00:00Z", {
      client_name: "PT Logistik Jaya",
      folder_label: "Jawa Barat",
      tags: ["rooftop"],
    });

    expect(
      filterAndSortProjects([p1, p2], {}, { ...DEFAULT_FILTER, query: "agro" }).map((p) => p.id),
    ).toEqual(["p1"]);
    expect(
      filterAndSortProjects([p1, p2], {}, { ...DEFAULT_FILTER, query: "jawa barat" }).map((p) => p.id),
    ).toEqual(["p2"]);
    expect(
      filterAndSortProjects([p1, p2], {}, { ...DEFAULT_FILTER, query: "off-grid" }).map((p) => p.id),
    ).toEqual(["p1"]);
  });

  it("filters by viability status including not_simulated", () => {
    const p1 = makeProject("p1", "Viable", "2026-12-01T10:00:00Z");
    const p2 = makeProject("p2", "Marginal", "2026-12-02T10:00:00Z");
    const p3 = makeProject("p3", "Belum Simulasi", "2026-12-03T10:00:00Z");
    const resultsMap = {
      p1: makeResult("viable"),
      p2: makeResult("marginal"),
      p3: null,
    };

    expect(
      filterAndSortProjects([p1, p2, p3], resultsMap, { ...DEFAULT_FILTER, viability: "viable" }).map((p) => p.id),
    ).toEqual(["p1"]);
    expect(
      filterAndSortProjects([p1, p2, p3], resultsMap, { ...DEFAULT_FILTER, viability: "not_simulated" }).map(
        (p) => p.id,
      ),
    ).toEqual(["p3"]);
  });

  it("filters by folder and tag and sorts by updatedAt or name", () => {
    const p1 = makeProject("p1", "Beta Plant", "2026-12-01T10:00:00Z", {
      folder_label: "Kalimantan",
      tags: ["3T"],
    });
    const p2 = makeProject("p2", "Alpha Plant", "2026-12-03T10:00:00Z", {
      folder_label: "Kalimantan",
      tags: ["3T", "PV"],
    });
    const p3 = makeProject("p3", "Gamma Plant", "2026-12-02T10:00:00Z", {
      folder_label: "Papua",
      tags: ["PV"],
    });

    const filtered = filterAndSortProjects(
      [p1, p2, p3],
      {},
      { query: "", viability: "all", folder: "Kalimantan", tag: "3T", sortBy: "name_asc" },
    );
    expect(filtered.map((p) => p.id)).toEqual(["p2", "p1"]);

    const byNewest = filterAndSortProjects(
      [p1, p2, p3],
      {},
      { ...DEFAULT_FILTER, sortBy: "updated_desc" },
    );
    expect(byNewest.map((p) => p.id)).toEqual(["p2", "p3", "p1"]);
  });
});
