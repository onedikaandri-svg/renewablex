import { describe, expect, it } from "vitest";
import { buildSampleProject } from "./hybrid-storage";
import type {
  HybridProjectConfig,
  HybridSensitivityResponse,
  HybridSimulateResponse,
} from "./hybrid-types";
import {
  buildAbbreviationsList,
  buildClientConclusion,
  buildClientExecutiveNarrative,
  buildCommercialRoadmapSteps,
  buildEngineeringDetailsRows,
  buildExistingVsProposedNarrative,
  buildInternalConclusion,
  buildInternalExecutiveNarrative,
  buildMainComponentsSpec,
  getDefaultProposalMeta,
} from "./report-narrative";

function makeResult(): HybridSimulateResponse {
  return {
    engine_version: "0.8.0",
    contract_version: "0.8",
    config_hash: "sha256:test12345678",
    calculated_at: "2026-12-06T00:00:00Z",
    project_name: "Kawasan Industri Hijau",
    dispatch_strategy: "load_following",
    weather_source: {
      provider: "pvgis",
      dataset: "PVGIS-ERA5",
      dataset_version: "v5_3",
      period: "2005-2023",
      latitude: -6.28,
      longitude: 107.15,
      elevation_m: 25,
      timezone: "Asia/Jakarta",
      timezone_offset_hours: 7,
      retrieved_at: "2026-12-06T00:00:00Z",
    },
    summary: {
      steps_count: 8760,
      step_minutes: 60,
      total_load_kwh: 2400000,
      pv_generation_kwh: 900000,
      biomass_generation_kwh: 800000,
      diesel_generation_kwh: 0,
      served_load_kwh: 2376000,
      unmet_load_kwh: 24000,
      curtailment_kwh: 15000,
      renewable_fraction: 0.71,
      pv_capacity_factor: 0.171,
      pv_specific_yield_kwh_per_kwp: 1500,
      max_balance_error_kw: 0,
    },
    pv_loss_breakdown_kwh: {},
    monthly: [],
    bess_summary: {
      total_charge_kwh: 180000,
      total_discharge_kwh: 155000,
      conversion_losses_kwh: 25000,
      aux_load_kwh: 0,
      equivalent_full_cycles: 220,
      final_soc_fraction: 0.5,
      final_effective_capacity_kwh: 560,
      replacement_count: 1,
    },
    biomass_summary: {
      fuel_name: "Cangkang Sawit",
      fuel_preset: "palm_kernel_shell",
      total_generation_kwh: 800000,
      total_operating_hours: 2900,
      startup_count: 80,
      overhaul_count: 0,
      total_fuel_tons: 650,
      total_fuel_cost: 150000000,
      total_logistics_cost: 30000000,
      total_variable_om_cost: 20000000,
      total_fixed_om_cost: 40000000,
      total_startup_cost: 0,
      total_co2e_kg: 0,
      total_thermal_output_kwh_th: 0,
      is_renewable: true,
    },
    diesel_summary: null,
    lifetime_summary: {
      project_lifetime_years: 25,
      multi_year_mode: "full_hourly",
      total_load_kwh: 60000000,
      total_pv_generation_kwh: 21000000,
      total_biomass_generation_kwh: 20000000,
      total_diesel_generation_kwh: 0,
      total_served_load_kwh: 59400000,
      total_unmet_load_kwh: 600000,
      total_curtailment_kwh: 375000,
      total_grid_import_kwh: 18400000,
      total_grid_export_kwh: 0,
      total_bess_replacements: 1,
      total_biomass_overhauls: 0,
      total_diesel_overhauls: 0,
      max_balance_error_kw: 0,
      lifecycle_events: [],
    },
    finance_summary: {
      currency_code: "IDR",
      tax_model: "pre_tax",
      revenue_mode: "avoided_cost",
      project_lifetime_years: 25,
      discount_rate: 0.08,
      gross_capex: 18000000000,
      capital_grant: 0,
      net_capex: 18000000000,
      total_npc: 24000000000,
      lcoe: 1320,
      npv: 5200000000,
      irr: 0.148,
      irr_status: "ok",
      simple_payback_years: 7.4,
      simple_payback_status: "recovered",
      discounted_payback_years: 10.1,
      discounted_payback_status: "recovered",
      viability_status: "viable",
      total_discounted_energy_kwh: 25000000,
      total_undiscounted_revenue: 68000000000,
      total_undiscounted_opex_and_fuel: 22000000000,
      total_undiscounted_replacements: 1800000000,
      total_salvage_value: 500000000,
    },
    lcoe_breakdown: null,
    tariff_breakdown: {
      tariff_mode: "pln_tou",
      lwbp_tariff_idr_per_kwh: 1035,
      wbp_tariff_idr_per_kwh: 1553,
      wbp_multiplier_k: 1.5,
      wbp_start_hour: 18,
      wbp_end_hour: 22,
      apply_minimum_charge: true,
      contracted_power_kva: 1000,
      minimum_charge_hours: 40,
      baseline_wbp_cost_idr: 900000000,
      baseline_lwbp_cost_idr: 1700000000,
      baseline_total_cost_idr: 2600000000,
      hybrid_wbp_cost_idr: 180000000,
      hybrid_lwbp_cost_idr: 420000000,
      hybrid_rm_penalty_idr: 0,
      hybrid_total_cost_idr: 600000000,
      wbp_savings_idr: 720000000,
      lwbp_savings_idr: 1280000000,
      total_annual_savings_idr: 2000000000,
      wbp_import_reduction_pct: 80.0,
    },
    emissions_summary: {
      grid_emission_factor_kg_co2e_per_kwh: 0.85,
      baseline_grid_emissions_kg_co2e: 2040000,
      project_emissions_kg_co2e: 571200,
      avoided_emissions_kg_co2e: 1468800,
      avoided_emissions_tons_co2e: 1468.8,
      equivalent_trees_per_year: 66763,
    },
    cashflow_schedule: [],
    warnings: [],
    warning_codes: [],
  };
}

describe("report-narrative", () => {
  const project = buildSampleProject();
  const result = makeResult();
  const meta = getDefaultProposalMeta(project, "id");

  it("Client narrative and abbreviations exclude all forbidden investment terms and dashes", () => {
    const abbrs = buildAbbreviationsList(project, result, "client", "id", false);
    const exec = buildClientExecutiveNarrative(project, result, meta, false, "id");
    const comp = buildExistingVsProposedNarrative(project, result, "id");
    const roadmap = buildCommercialRoadmapSteps("id");
    const conclusion = buildClientConclusion(project, result, meta, "id");

    const combined = [
      ...abbrs.map((a) => `${a.abbr} ${a.fullTerm} ${a.description}`),
      exec.projectAndValue,
      exec.tariffAndEconomics,
      exec.schemeAndConditions,
      comp.existingSystem,
      comp.proposedSystem,
      comp.energyContribution,
      ...roadmap,
      ...conclusion,
    ].join("\n");

    expect(combined).not.toMatch(/\b(IRR|NPV|WACC|DSCR|LLCR|NPC|IDC)\b/i);
    expect(combined).not.toMatch(/Payback/i);
    expect(combined).not.toContain("[REAL DATA]");
    expect(combined).not.toContain("\u2014");
    expect(combined).not.toContain("\u2013");
  });

  it("Internal executive narrative includes CAPEX, IRR/NPV, and sensitivity highlights when available", () => {
    const sens = {
      engine_version: "0.8.0",
      contract_version: "0.8",
      calculated_at: "2026-12-06T00:00:00Z",
      currency_code: "IDR",
      base: {
        npv: 5.2e9,
        lcoe: 1320,
        total_npc: 24e9,
        irr: 0.148,
        irr_status: "ok",
        simple_payback_years: 7.4,
        discounted_payback_years: 10.1,
        viability_status: "viable",
      },
      variables: [
        {
          variable: "capex",
          category: "finance_only",
          base_value: 18e9,
          unit: "IDR",
          skipped: false,
          skip_reason: null,
          zero_base: false,
          max_abs_npv_delta: 2e9,
          max_abs_lcoe_delta: 180,
          cases: [
            {
              shift_fraction: -0.1,
              input_value: 16.2e9,
              npv: 7.0e9,
              npv_delta: 1.8e9,
              lcoe: 1180,
              lcoe_delta: -140,
              irr: 0.172,
              irr_status: "ok",
              simple_payback_years: 6.5,
              discounted_payback_years: 8.8,
              viability_status: "viable",
            },
            {
              shift_fraction: 0.1,
              input_value: 19.8e9,
              npv: 3.4e9,
              npv_delta: -1.8e9,
              lcoe: 1460,
              lcoe_delta: 140,
              irr: 0.125,
              irr_status: "ok",
              simple_payback_years: 8.3,
              discounted_payback_years: 11.4,
              viability_status: "viable",
            },
          ],
        },
      ],
      matrix_result: {
        x_variable: "capex",
        x_shifts: [-0.1, 0.1],
        y_variable: "electricity_tariff",
        y_shifts: [-0.1, 0.1],
        cells: [],
      },
    } as unknown as HybridSensitivityResponse;

    const internalExec = buildInternalExecutiveNarrative(project, result, meta, sens, "id");
    const internalConclusion = buildInternalConclusion(project, result, meta, "id");

    expect(internalExec.investmentAndReturn).toContain("IRR");
    expect(internalExec.investmentAndReturn).toContain("NPV");
    expect(internalExec.sensitivitySummaryRows.length).toBe(1);
    expect(internalConclusion.join(" ")).toContain("IRR");
    expect(internalExec.projectOpportunity).not.toContain("\u2014");
    expect(internalExec.projectOpportunity).not.toContain("\u2013");
  });

  it("Adapts component specs, engineering details, and abbreviations when components are disabled", () => {
    const minimalProject: HybridProjectConfig = {
      ...project,
      components: {
        ...project.components,
        pv: { ...project.components.pv, enabled: false },
        bess: { ...project.components.bess, enabled: false },
        biomass: { ...project.components.biomass, enabled: false },
        diesel: { ...project.components.diesel!, enabled: false },
      },
    };
    const minimalResult: HybridSimulateResponse = {
      ...result,
      summary: {
        ...result.summary,
        pv_generation_kwh: 0,
        biomass_generation_kwh: 0,
        diesel_generation_kwh: 0,
        renewable_fraction: 0,
      },
      bess_summary: null,
      biomass_summary: null,
      diesel_summary: null,
    };

    const specs = buildMainComponentsSpec(minimalProject, minimalResult, "id");
    const eng = buildEngineeringDetailsRows(minimalProject, minimalResult, "id");
    const abbrs = buildAbbreviationsList(minimalProject, minimalResult, "internal", "id", false);

    expect(specs.some((s) => s.component.includes("Solar PV"))).toBe(false);
    expect(specs.some((s) => s.component.includes("BESS"))).toBe(false);
    expect(eng.some((r) => r.label.includes("Specific Yield"))).toBe(false);
    expect(abbrs.some((a) => a.abbr === "SOC")).toBe(false);
  });
});
