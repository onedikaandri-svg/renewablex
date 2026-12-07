import { afterEach, describe, expect, it, vi } from "vitest";
import { runHybridUncertainty } from "./hybrid-api";
import { buildSampleProject } from "./hybrid-storage";

describe("runHybridUncertainty API client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts contract 0.8 payload to /v1/hybrid/uncertainty and returns response", async () => {
    const sample = buildSampleProject("unc-test-1");
    const mockResp = {
      engine_version: "0.8.0",
      contract_version: "0.8",
      calculated_at: "2026-12-07T00:00:00Z",
      methodology: "rss_7_anchor_deterministic_monte_carlo_v1",
      uncertainty_params: {
        interannual_irradiance_cv: 0.04,
        model_uncertainty_cv: 0.03,
        availability_uncertainty_cv: 0.015,
        combined_sigma_total: 0.052202,
        n_samples: 250,
        seed: 42,
      },
      summary_percentiles: {
        pv_energy_year_1_kwh: {
          p50: 720000,
          p75: 695000,
          p90: 672000,
          p99: 635000,
          mean: 720000,
          std_dev: 37500,
        },
        renewable_fraction_pct: {
          p50: 55,
          p75: 53,
          p90: 51,
          p99: 48,
          mean: 55,
          std_dev: 2.5,
        },
        npv: {
          p50: 1500000000,
          p75: 1300000000,
          p90: 1100000000,
          p99: 800000000,
          mean: 1500000000,
          std_dev: 250000000,
        },
        lcoe: {
          p50: 1100,
          p75: 1140,
          p90: 1180,
          p99: 1240,
          mean: 1100,
          std_dev: 55,
        },
        irr_pct: {
          p50: 14.2,
          p75: 13.4,
          p90: 12.6,
          p99: 11.5,
          mean: 14.2,
          std_dev: 1.1,
        },
        prob_positive_npv_pct: 99.6,
      },
      histograms: {
        pv_energy_year_1_kwh: [{ bin_start: 635000, bin_end: 805000, count: 250 }],
        npv: [{ bin_start: 800000000, bin_end: 2100000000, count: 250 }],
      },
      anchor_scenarios: [],
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockResp,
    });
    vi.stubGlobal("fetch", fetchMock);

    const out = await runHybridUncertainty(sample, {
      interannual_irradiance_cv: 0.04,
      model_uncertainty_cv: 0.03,
      availability_uncertainty_cv: 0.015,
      n_samples: 250,
      seed: 42,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/v1/hybrid/uncertainty");
    const parsedBody = JSON.parse(String(init.body));
    expect(parsedBody.contract_version).toBe("0.8");
    expect(parsedBody.n_samples).toBe(250);
    expect(out.summary_percentiles.pv_energy_year_1_kwh.p90).toBe(672000);
  });
});
