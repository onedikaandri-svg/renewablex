import { describe, expect, it } from "vitest";
import { buildSampleProject } from "./hybrid-storage";
import type {
  HybridProjectConfig,
  HybridSensitivityResponse,
  HybridSimulateResponse,
  HybridSweepResult,
} from "./hybrid-types";
import {
  buildCashflowOption,
  buildDegradationOption,
  buildDiurnalProfileOption,
  buildDurationCurveOption,
  buildGeneratorOpsOption,
  buildHeatmapOption,
  buildLcoeBreakdownOption,
  buildLifetimeTrendOption,
  buildMonthlyEnergyBarOption,
  buildPvLossWaterfallOption,
  buildSampleDispatchOption,
  buildSampleSocOption,
  buildSweepParetoOption,
  buildTornadoOption,
  getReportCapabilities,
} from "./report-charts";

function makeFullResponse(scaleMw = 0.5): HybridSimulateResponse {
  const n = 8760;
  const factor = scaleMw / 0.5;
  const load = Array.from({ length: n }, (_, i) => (120 + (i % 24) * 12) * factor);
  const pv = Array.from({ length: n }, (_, i) =>
    (i % 24) >= 6 && (i % 24) <= 17 ? (420 - Math.abs((i % 24) - 12) * 35) * factor : 0,
  );
  const bio = Array.from({ length: n }, (_, i) => ((i % 24) < 6 ? 120 * factor : 0));
  const diesel = Array.from({ length: n }, (_, i) => ((i % 24) === 20 ? 60 * factor : 0));
  const bessChg = Array.from({ length: n }, (_, i) => ((i % 24) === 12 ? 80 * factor : 0));
  const bessDis = Array.from({ length: n }, (_, i) => ((i % 24) === 19 ? 70 * factor : 0));
  const soc = Array.from({ length: n }, (_, i) => 0.25 + 0.55 * ((i % 24) / 23));

  const monthly = Array.from({ length: 12 }, (_, idx) => ({
    month: idx + 1,
    load_kwh: 150000 * factor,
    pv_generation_kwh: 60000 * factor,
    biomass_generation_kwh: 50000 * factor,
    diesel_generation_kwh: 5000 * factor,
    bess_charge_kwh: 14000 * factor,
    bess_discharge_kwh: 12000 * factor,
    grid_import_kwh: 20000 * factor,
    grid_export_kwh: 0,
    served_load_kwh: 148000 * factor,
    unmet_load_kwh: 2000 * factor,
    curtailment_kwh: 1000 * factor,
    biomass_fuel_tons: 42 * factor,
    diesel_fuel_liters: 1500 * factor,
    biomass_operating_hours: 180,
    diesel_operating_hours: 30,
  }));

  const yearly = Array.from({ length: 25 }, (_, idx) => ({
    year: idx + 1,
    pv_degradation_factor: Math.max(0.8, 1 - idx * 0.005),
    total_load_kwh: 1800000 * factor,
    pv_generation_kwh: 720000 * factor * (1 - idx * 0.005),
    biomass_generation_kwh: 600000 * factor,
    diesel_generation_kwh: 60000 * factor,
    served_load_kwh: 1776000 * factor,
    unmet_load_kwh: 24000 * factor,
    curtailment_kwh: 12000 * factor,
    grid_import_kwh: 240000 * factor,
    grid_export_kwh: 0,
    renewable_fraction: 0.74,
    bess_yearly_efc: 220,
    bess_final_effective_capacity_kwh: 600 * factor * Math.max(0.7, 1 - idx * 0.015),
    bess_replacement_count: idx === 12 ? 1 : 0,
    biomass_fuel_tons: 500 * factor,
    biomass_overhaul_count: 0,
    diesel_fuel_liters: 18000 * factor,
    diesel_overhaul_count: 0,
  }));

  const cashflow_schedule = Array.from({ length: 26 }, (_, yr) => ({
    year: yr,
    served_load_kwh: yr === 0 ? 0 : 1776000 * factor,
    pv_generation_kwh: yr === 0 ? 0 : 720000 * factor,
    biomass_generation_kwh: yr === 0 ? 0 : 600000 * factor,
    diesel_generation_kwh: yr === 0 ? 0 : 60000 * factor,
    grid_import_kwh: yr === 0 ? 0 : 240000 * factor,
    capex_outflow: yr === 0 ? 12000000000 * factor : 0,
    gross_revenue_or_savings: yr === 0 ? 0 : 2100000000 * factor,
    export_revenue: 0,
    om_cost: yr === 0 ? 0 : 240000000 * factor,
    fuel_and_logistics_cost: yr === 0 ? 0 : 180000000 * factor,
    grid_import_cost: yr === 0 ? 0 : 250000000 * factor,
    unmet_load_penalty: 0,
    replacement_and_overhaul_cost: yr === 12 ? 1500000000 * factor : 0,
    salvage_inflow: 0,
    tax_outflow: 0,
    net_cash_flow: yr === 0 ? -12000000000 * factor : 1430000000 * factor,
    discounted_cash_flow: yr === 0 ? -12000000000 * factor : (1430000000 * factor) / Math.pow(1.08, yr),
    cumulative_cash_flow: (-12000000000 + yr * 1430000000) * factor,
    cumulative_discounted_cash_flow: (-12000000000 + yr * 900000000) * factor,
  }));

  return {
    engine_version: "0.8.0",
    contract_version: "0.8",
    config_hash: "sha256:test123",
    calculated_at: "2026-12-06T00:00:00+00:00",
    project_name: "Proyek Uji Laporan",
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
      retrieved_at: "2026-12-06T00:00:00+00:00",
    },
    summary: {
      steps_count: n,
      step_minutes: 60,
      total_load_kwh: 1800000 * factor,
      pv_generation_kwh: 720000 * factor,
      biomass_generation_kwh: 600000 * factor,
      diesel_generation_kwh: 60000 * factor,
      served_load_kwh: 1776000 * factor,
      unmet_load_kwh: 24000 * factor,
      curtailment_kwh: 12000 * factor,
      renewable_fraction: 0.74,
      pv_capacity_factor: 0.165,
      pv_specific_yield_kwh_per_kwp: 1440,
      max_balance_error_kw: 0,
    },
    pv_loss_breakdown_kwh: {
      poa_nominal_kwh: 900000 * factor,
      temperature_loss_kwh: 65000 * factor,
      inverter_loss_kwh: 28000 * factor,
    },
    monthly,
    bess_summary: {
      total_charge_kwh: 168000 * factor,
      total_discharge_kwh: 144000 * factor,
      conversion_losses_kwh: 24000 * factor,
      aux_load_kwh: 0,
      equivalent_full_cycles: 220,
      final_soc_fraction: 0.5,
      final_effective_capacity_kwh: 580 * factor,
      replacement_count: 1,
    },
    biomass_summary: {
      fuel_name: "Cangkang Sawit",
      fuel_preset: "palm_kernel_shell",
      total_generation_kwh: 600000 * factor,
      total_operating_hours: 2160,
      startup_count: 120,
      overhaul_count: 0,
      total_fuel_tons: 500 * factor,
      total_fuel_cost: 120000000 * factor,
      total_logistics_cost: 30000000 * factor,
      total_variable_om_cost: 20000000 * factor,
      total_fixed_om_cost: 40000000 * factor,
      total_startup_cost: 0,
      total_co2e_kg: 0,
      total_thermal_output_kwh_th: 0,
      is_renewable: true,
    },
    diesel_summary: {
      total_generation_kwh: 60000 * factor,
      total_operating_hours: 360,
      startup_count: 60,
      overhaul_count: 0,
      total_fuel_liters: 18000 * factor,
      total_fuel_cost: 270000000 * factor,
      total_variable_om_cost: 15000000 * factor,
      total_fixed_om_cost: 10000000 * factor,
      total_startup_cost: 0,
      total_co2e_kg: 48240 * factor,
      is_renewable: false,
    },
    lifetime_summary: {
      project_lifetime_years: 25,
      multi_year_mode: "full_hourly",
      total_load_kwh: 45000000 * factor,
      total_pv_generation_kwh: 17000000 * factor,
      total_biomass_generation_kwh: 15000000 * factor,
      total_diesel_generation_kwh: 1500000 * factor,
      total_served_load_kwh: 44400000 * factor,
      total_unmet_load_kwh: 600000 * factor,
      total_curtailment_kwh: 300000 * factor,
      total_grid_import_kwh: 6000000 * factor,
      total_grid_export_kwh: 0,
      total_bess_replacements: 1,
      total_biomass_overhauls: 0,
      total_diesel_overhauls: 0,
      max_balance_error_kw: 0,
      lifecycle_events: [],
      yearly,
    },
    finance_summary: {
      currency_code: "IDR",
      tax_model: "pre_tax",
      revenue_mode: "avoided_cost",
      project_lifetime_years: 25,
      discount_rate: 0.08,
      gross_capex: 12000000000 * factor,
      capital_grant: 0,
      net_capex: 12000000000 * factor,
      total_npc: 18000000000 * factor,
      lcoe: 1350,
      npv: 4500000000 * factor,
      irr: 0.145,
      irr_status: "ok",
      simple_payback_years: 7.5,
      simple_payback_status: "recovered",
      discounted_payback_years: 10.2,
      discounted_payback_status: "recovered",
      viability_status: "viable",
      total_discounted_energy_kwh: 20000000 * factor,
      total_undiscounted_revenue: 52500000000 * factor,
      total_undiscounted_opex_and_fuel: 16000000000 * factor,
      total_undiscounted_replacements: 1500000000 * factor,
      total_salvage_value: 500000000 * factor,
    },
    lcoe_breakdown: {
      pv_capex: 550,
      bess_capex_and_replacement: 320,
      om_and_fuel: 380,
      grid_import: 100,
    },
    emissions_summary: {
      grid_emission_factor_kg_co2e_per_kwh: 0.85,
      baseline_grid_emissions_kg_co2e: 1530000 * factor,
      project_emissions_kg_co2e: 252240 * factor,
      avoided_emissions_kg_co2e: 1277760 * factor,
      avoided_emissions_tons_co2e: 1277.76 * factor,
    },
    cashflow_schedule,
    hourly_year_1: {
      steps_count: n,
      step_minutes: 60,
      local_time: Array.from({ length: n }, (_, i) => `2026-01-01T${String(i % 24).padStart(2, "0")}:00:00`),
      load_kw: load,
      pv_generation_kw: pv,
      biomass_generation_kw: bio,
      diesel_generation_kw: diesel,
      bess_charge_kw: bessChg,
      bess_discharge_kw: bessDis,
      grid_import_kw: Array.from({ length: n }, () => 25 * factor),
      grid_export_kw: Array.from({ length: n }, () => 0),
      served_load_kw: load.map((v) => v * 0.99),
      unmet_load_kw: load.map((v) => v * 0.01),
      curtailment_kw: Array.from({ length: n }, () => 1 * factor),
      losses_kw: Array.from({ length: n }, () => 2 * factor),
      bess_soc_fraction: soc,
      biomass_status: null,
      trace_reason: null,
    },
    warnings: [],
    warning_codes: [],
  };
}

describe("report-charts", () => {
  it("detects capabilities for active vs inactive components and optional fields", () => {
    const baseProject = buildSampleProject();
    const project: HybridProjectConfig = {
      ...baseProject,
      components: {
        ...baseProject.components,
        pv: { ...baseProject.components.pv, enabled: false },
        bess: { ...baseProject.components.bess, enabled: false },
        biomass: { ...baseProject.components.biomass, enabled: false },
        diesel: { ...baseProject.components.diesel!, enabled: false },
      },
    };
    const res = makeFullResponse(0.3);
    delete res.hourly_year_1;
    delete res.energy_audit;
    delete res.electrical_summary;

    const caps = getReportCapabilities(project, res, null, null);
    expect(caps.hasPv).toBe(false);
    expect(caps.hasBess).toBe(false);
    expect(caps.hasBiomass).toBe(false);
    expect(caps.hasDiesel).toBe(false);
    expect(caps.hasHourly).toBe(false);
    expect(caps.hasAudit).toBe(false);
    expect(caps.hasElectrical).toBe(false);
    expect(caps.hasSweep).toBe(false);
    expect(caps.hasSensitivity).toBe(false);
  });

  it("builds all light-theme chart options with animation disabled for 300 kW and 15 MW scales", () => {
    for (const scaleMw of [0.3, 15]) {
      const res = makeFullResponse(scaleMw);
      const opts = [
        buildMonthlyEnergyBarOption(res, "id"),
        buildPvLossWaterfallOption(res, "id"),
        buildDiurnalProfileOption(res, "id"),
        buildDurationCurveOption(res, "id"),
        buildSampleDispatchOption(res, "id"),
        buildSampleSocOption(res, "id"),
        buildGeneratorOpsOption(res, "id"),
        buildHeatmapOption(res, "id"),
        buildLifetimeTrendOption(res, "id"),
        buildDegradationOption(res, "id"),
        buildCashflowOption(res, "id"),
        buildLcoeBreakdownOption(res, "id"),
      ];

      for (const opt of opts) {
        expect(opt).not.toBeNull();
        expect(opt?.animation).toBe(false);
        expect(opt?.backgroundColor).toBe("#FFFFFF");
      }
    }
  });

  it("returns null for conditional charts when component is inactive or data is missing", () => {
    const res = makeFullResponse(0.5);
    res.summary.pv_generation_kwh = 0;
    res.pv_loss_breakdown_kwh = {};
    res.bess_summary = null;
    res.biomass_summary = null;
    res.diesel_summary = null;
    delete res.hourly_year_1;
    res.lcoe_breakdown = null;
    res.cashflow_schedule = [];
    if (res.lifetime_summary) {
      res.lifetime_summary.yearly = [];
    }

    expect(buildPvLossWaterfallOption(res, "id")).toBeNull();
    expect(buildDiurnalProfileOption(res, "id")).toBeNull();
    expect(buildDurationCurveOption(res, "id")).toBeNull();
    expect(buildSampleDispatchOption(res, "id")).toBeNull();
    expect(buildSampleSocOption(res, "id")).toBeNull();
    expect(buildGeneratorOpsOption(res, "id")).toBeNull();
    expect(buildHeatmapOption(res, "id")).toBeNull();
    expect(buildLifetimeTrendOption(res, "id")).toBeNull();
    expect(buildDegradationOption(res, "id")).toBeNull();
    expect(buildCashflowOption(res, "id")).toBeNull();
    expect(buildLcoeBreakdownOption(res, "id")).toBeNull();
  });

  it("builds tornado and sweep pareto options when data is provided", () => {
    const sens = {
      engine_version: "0.8.0",
      contract_version: "0.8",
      calculated_at: "2026-12-06T00:00:00Z",
      currency_code: "IDR",
      base: {
        npv: 1e9,
        lcoe: 1300,
        total_npc: 10e9,
        irr: 0.14,
        irr_status: "ok",
        simple_payback_years: 7,
        discounted_payback_years: 9,
        viability_status: "viable",
      },
      variables: [
        {
          variable: "capex",
          base_value: 10e9,
          cases: [
            {
              shift_pct: -0.2,
              shifted_value: 8e9,
              npv: 2e9,
              npv_delta: 1e9,
              lcoe: 1150,
              lcoe_delta: -150,
              irr: 0.18,
              total_npc: 9e9,
              viability_status: "viable",
            },
            {
              shift_pct: 0.2,
              shifted_value: 12e9,
              npv: 0,
              npv_delta: -1e9,
              lcoe: 1450,
              lcoe_delta: 150,
              irr: 0.1,
              total_npc: 11e9,
              viability_status: "marginal",
            },
          ],
        },
      ],
      matrix_result: null,
    } as unknown as HybridSensitivityResponse;

    const sweep = {
      sort_by: "lcoe_asc",
      feasible_count: 1,
      total_combinations: 2,
      best_combination_id: "c1",
      weather_source: makeFullResponse().weather_source,
      combinations: [
        {
          rank: 1,
          combination_id: "PV500-BESS400",
          feasible: true,
          sizing: {
            pv_capacity_kwp: 500,
            pv_inverter_ac_kw: 450,
            bess_nominal_capacity_kwh: 400,
            biomass_rated_capacity_kw: 0,
          },
          technical: { renewable_fraction: 0.72, unmet_load_fraction: 0.01 },
          finance: { currency_code: "IDR", lcoe: 1280, total_npc: 15e9, npv: 3e9, irr: 0.14 },
        },
        {
          rank: 2,
          combination_id: "PV300-BESS0",
          feasible: false,
          sizing: {
            pv_capacity_kwp: 300,
            pv_inverter_ac_kw: 270,
            bess_nominal_capacity_kwh: 0,
            biomass_rated_capacity_kw: 0,
          },
          technical: { renewable_fraction: 0.42, unmet_load_fraction: 0.12 },
          finance: { currency_code: "IDR", lcoe: 1520, total_npc: 17e9, npv: 1e9, irr: 0.09 },
        },
      ],
    } as unknown as HybridSweepResult;

    const tornadoOpt = buildTornadoOption(sens, "id");
    const paretoOpt = buildSweepParetoOption(sweep, "id");

    expect(tornadoOpt).not.toBeNull();
    expect(tornadoOpt?.animation).toBe(false);
    expect(paretoOpt).not.toBeNull();
    expect(paretoOpt?.animation).toBe(false);
  });
});
