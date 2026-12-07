import { afterEach, describe, expect, it, vi } from "vitest";
import { runHybridAutoSize } from "./hybrid-api";
import { buildSampleProject } from "./hybrid-storage";

describe("runHybridAutoSize API client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts contract 0.8 payload to /v1/hybrid/autosize and returns recommendation", async () => {
    const sample = buildSampleProject("autosize-test-1");
    const mockResp = {
      engine_version: "0.8.0",
      contract_version: "0.8",
      calculated_at: "2026-12-07T00:00:00Z",
      status: "optimal_found",
      objective: "max_npv",
      constraints: {
        min_renewable_fraction_pct: 20,
        max_unmet_load_pct: 100,
        max_capex_budget: null,
      },
      search_grid: {
        pv_candidates_kwp: [300, 500, 700],
        bess_candidates_kwh: [0, 300, 600],
        total_evaluated: 9,
        feasible_count: 9,
      },
      recommended: {
        combination_id: "pv500-bess300",
        pv_kwp: 500,
        bess_kwh: 300,
        gross_capex: 7100000000,
        total_npc: 12000000000,
        npv: 1850000000,
        lcoe: 1050,
        irr: 0.145,
        simple_payback_years: 6.2,
        viability_status: "viable",
        renewable_fraction_pct: 52.4,
        unmet_load_pct: 0,
        pv_generation_kwh: 720000,
        feasible: true,
        infeasible_reasons: [],
        is_pareto: true,
      },
      pareto_frontier: [],
      all_candidates: [],
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockResp,
    });
    vi.stubGlobal("fetch", fetchMock);

    const out = await runHybridAutoSize(sample, {
      objective: "max_npv",
      grid_steps: 3,
      min_renewable_fraction_pct: 20,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/v1/hybrid/autosize");
    const parsedBody = JSON.parse(String(init.body));
    expect(parsedBody.contract_version).toBe("0.8");
    expect(parsedBody.objective).toBe("max_npv");
    expect(parsedBody.grid_steps).toBe(3);
    expect(out.recommended?.pv_kwp).toBe(500);
  });
});
