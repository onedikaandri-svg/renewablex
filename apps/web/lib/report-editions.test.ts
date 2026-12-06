import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ClientDesktopStudyReport from "@/components/hybrid/report/ClientDesktopStudyReport";
import InternalDesktopStudyReport from "@/components/hybrid/report/InternalDesktopStudyReport";
import { buildSampleProject } from "./hybrid-storage";
import type { HybridSimulateResponse } from "./hybrid-types";
import { getDefaultProposalMeta } from "./report-narrative";

function makeSampleResult(): HybridSimulateResponse {
  const n = 8760;
  const load = Array.from({ length: n }, (_, i) => 120 + (i % 24) * 10);
  const pv = Array.from({ length: n }, (_, i) => ((i % 24) >= 6 && (i % 24) <= 17 ? 350 : 0));
  const bio = Array.from({ length: n }, () => 80);

  return {
    engine_version: "0.8.0",
    contract_version: "0.8",
    config_hash: "sha256:abcdef123456",
    calculated_at: "2026-12-06T00:00:00+00:00",
    project_name: "Pabrik Nusantara",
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
      total_load_kwh: 1800000,
      pv_generation_kwh: 720000,
      biomass_generation_kwh: 600000,
      diesel_generation_kwh: 0,
      served_load_kwh: 1782000,
      unmet_load_kwh: 18000,
      curtailment_kwh: 5000,
      renewable_fraction: 0.74,
      pv_capacity_factor: 0.165,
      pv_specific_yield_kwh_per_kwp: 1440,
      max_balance_error_kw: 0,
    },
    pv_loss_breakdown_kwh: { poa_nominal_kwh: 900000, temperature_loss_kwh: 60000 },
    monthly: Array.from({ length: 12 }, (_, idx) => ({
      month: idx + 1,
      load_kwh: 150000,
      pv_generation_kwh: 60000,
      biomass_generation_kwh: 50000,
      diesel_generation_kwh: 0,
      bess_charge_kwh: 12000,
      bess_discharge_kwh: 10000,
      grid_import_kwh: 28000,
      grid_export_kwh: 0,
      served_load_kwh: 148500,
      unmet_load_kwh: 1500,
      curtailment_kwh: 400,
      biomass_fuel_tons: 42,
      diesel_fuel_liters: 0,
      biomass_operating_hours: 180,
      diesel_operating_hours: 0,
    })),
    bess_summary: {
      total_charge_kwh: 144000,
      total_discharge_kwh: 120000,
      conversion_losses_kwh: 24000,
      aux_load_kwh: 0,
      equivalent_full_cycles: 210,
      final_soc_fraction: 0.5,
      final_effective_capacity_kwh: 580,
      replacement_count: 1,
    },
    biomass_summary: {
      fuel_name: "Cangkang Sawit",
      fuel_preset: "palm_kernel_shell",
      total_generation_kwh: 600000,
      total_operating_hours: 2160,
      startup_count: 100,
      overhaul_count: 0,
      total_fuel_tons: 500,
      total_fuel_cost: 120000000,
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
      total_load_kwh: 45000000,
      total_pv_generation_kwh: 17000000,
      total_biomass_generation_kwh: 15000000,
      total_diesel_generation_kwh: 0,
      total_served_load_kwh: 44550000,
      total_unmet_load_kwh: 450000,
      total_curtailment_kwh: 125000,
      total_grid_import_kwh: 8400000,
      total_grid_export_kwh: 0,
      total_bess_replacements: 1,
      total_biomass_overhauls: 0,
      total_diesel_overhauls: 0,
      max_balance_error_kw: 0,
      lifecycle_events: [{ year: 12, event_type: "bess_replacement", description: "Penggantian Baterai BESS", cost_amount: 1500000000 }],
      yearly: Array.from({ length: 25 }, (_, idx) => ({
        year: idx + 1,
        pv_degradation_factor: 1 - idx * 0.005,
        total_load_kwh: 1800000,
        pv_generation_kwh: 720000 * (1 - idx * 0.005),
        biomass_generation_kwh: 600000,
        diesel_generation_kwh: 0,
        served_load_kwh: 1782000,
        unmet_load_kwh: 18000,
        curtailment_kwh: 5000,
        grid_import_kwh: 336000,
        grid_export_kwh: 0,
        renewable_fraction: 0.74,
        bess_yearly_efc: 210,
        bess_final_effective_capacity_kwh: 580,
        bess_replacement_count: idx === 11 ? 1 : 0,
        biomass_fuel_tons: 500,
        biomass_overhaul_count: 0,
      })),
    },
    finance_summary: {
      currency_code: "IDR",
      tax_model: "pre_tax",
      revenue_mode: "avoided_cost",
      project_lifetime_years: 25,
      discount_rate: 0.08,
      gross_capex: 12500000000,
      capital_grant: 0,
      net_capex: 12500000000,
      total_npc: 18000000000,
      lcoe: 1350,
      npv: 4500000000,
      irr: 0.145,
      irr_status: "ok",
      simple_payback_years: 7.5,
      simple_payback_status: "recovered",
      discounted_payback_years: 10.2,
      discounted_payback_status: "recovered",
      viability_status: "viable",
      total_discounted_energy_kwh: 20000000,
      total_undiscounted_revenue: 52500000000,
      total_undiscounted_opex_and_fuel: 16000000000,
      total_undiscounted_replacements: 1500000000,
      total_salvage_value: 500000000,
    },
    lcoe_breakdown: { pv_capex: 550, om_and_fuel: 420 },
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
      baseline_wbp_cost_idr: 800000000,
      baseline_lwbp_cost_idr: 1400000000,
      baseline_total_cost_idr: 2200000000,
      hybrid_wbp_cost_idr: 150000000,
      hybrid_lwbp_cost_idr: 300000000,
      hybrid_rm_penalty_idr: 0,
      hybrid_total_cost_idr: 450000000,
      wbp_savings_idr: 650000000,
      lwbp_savings_idr: 1100000000,
      total_annual_savings_idr: 1750000000,
      wbp_import_reduction_pct: 81.2,
    },
    emissions_summary: {
      grid_emission_factor_kg_co2e_per_kwh: 0.85,
      baseline_grid_emissions_kg_co2e: 1530000,
      project_emissions_kg_co2e: 285600,
      avoided_emissions_kg_co2e: 1244400,
      avoided_emissions_tons_co2e: 1244.4,
      equivalent_trees_per_year: 56563,
    },
    cashflow_schedule: [
      {
        year: 0,
        served_load_kwh: 0,
        pv_generation_kwh: 0,
        biomass_generation_kwh: 0,
        grid_import_kwh: 0,
        capex_outflow: 12500000000,
        gross_revenue_or_savings: 0,
        export_revenue: 0,
        om_cost: 0,
        fuel_and_logistics_cost: 0,
        grid_import_cost: 0,
        unmet_load_penalty: 0,
        replacement_and_overhaul_cost: 0,
        salvage_inflow: 0,
        tax_outflow: 0,
        net_cash_flow: -12500000000,
        discounted_cash_flow: -12500000000,
        cumulative_cash_flow: -12500000000,
        cumulative_discounted_cash_flow: -12500000000,
      },
    ],
    hourly_year_1: {
      steps_count: n,
      step_minutes: 60,
      local_time: Array.from({ length: n }, (_, i) => `2026-01-01T${String(i % 24).padStart(2, "0")}:00:00`),
      load_kw: load,
      pv_generation_kw: pv,
      biomass_generation_kw: bio,
      bess_charge_kw: Array.from({ length: n }, () => 10),
      bess_discharge_kw: Array.from({ length: n }, () => 8),
      grid_import_kw: Array.from({ length: n }, () => 20),
      grid_export_kw: Array.from({ length: n }, () => 0),
      served_load_kw: load,
      unmet_load_kw: Array.from({ length: n }, () => 0),
      curtailment_kw: Array.from({ length: n }, () => 0),
      losses_kw: Array.from({ length: n }, () => 1),
      bess_soc_fraction: Array.from({ length: n }, () => 0.6),
      biomass_status: null,
      trace_reason: null,
    },
    warnings: ["Pengujian peringatan risiko."],
    warning_codes: ["TEST_WARN"],
  };
}

describe("report editions", () => {
  const project = buildSampleProject();
  const result = makeSampleResult();
  const meta = getDefaultProposalMeta(project, "id");

  it("Client edition renders comprehensive narrative sections and never exposes IRR, NPV, WACC, DSCR, LLCR, NPC, Payback, or [REAL DATA]", () => {
    const html = renderToStaticMarkup(
      createElement(ClientDesktopStudyReport, {
        project,
        result,
        meta,
        sections: {
          abbreviations: true,
          executive: true,
          locationAndSystem: true,
          energyAndOperations: true,
          lifetimeAndEsg: true,
          clientEconomics: true,
          conclusion: true,
        },
        includeClientCapex: false,
        lightSchematicSvg: "<svg></svg>",
        lightSankeySvg: "<svg></svg>",
        lang: "id",
      }),
    );

    expect(html).toContain("Daftar Singkatan");
    expect(html).toContain("Sistem Eksisting (Baseline)");
    expect(html).toContain("Kesimpulan &amp; Langkah Lanjutan");
    expect(html).not.toMatch(/\b(IRR|NPV|WACC|DSCR|LLCR|IDC)\b/i);
    expect(html).not.toMatch(/Total NPC/i);
    expect(html).not.toMatch(/Payback/i);
    expect(html).not.toContain("[REAL DATA]");
    expect(html).not.toContain("Estimasi Indikatif Total CAPEX");
  });

  it("Client edition shows indicative CAPEX only when includeClientCapex is true", () => {
    const html = renderToStaticMarkup(
      createElement(ClientDesktopStudyReport, {
        project,
        result,
        meta,
        sections: {
          abbreviations: false,
          executive: true,
          locationAndSystem: false,
          energyAndOperations: false,
          lifetimeAndEsg: false,
          clientEconomics: true,
          conclusion: false,
        },
        includeClientCapex: true,
        lightSchematicSvg: "",
        lightSankeySvg: "",
        lang: "id",
      }),
    );

    expect(html).toContain("Estimasi Indikatif Total CAPEX");
    expect(html).toContain("Rp");
  });

  it("Internal edition includes 4-block narrative, Commercial Overview, conclusion, cashflow, warnings, and zero [REAL DATA]", () => {
    const html = renderToStaticMarkup(
      createElement(InternalDesktopStudyReport, {
        project,
        result,
        meta,
        sweepResult: null,
        sensitivityResult: null,
        sections: {
          abbreviations: true,
          executive: true,
          systemAndElectrical: true,
          energyAndAudit: true,
          financeAndCashflow: true,
          sensitivityAndSweep: true,
          conclusion: true,
          appendix: true,
        },
        lightSchematicSvg: "<svg></svg>",
        lightSankeySvg: "<svg></svg>",
        lang: "id",
      }),
    );

    expect(html).toContain("Daftar Singkatan");
    expect(html).toContain("IRR Proyek");
    expect(html).toContain("NPV");
    expect(html).toContain("LCOE");
    expect(html).toContain("Ringkasan Struktur Komersial &amp; Finansial");
    expect(html).toContain("Kesimpulan &amp; Rekomendasi Manajemen");
    expect(html).toContain("Pengujian peringatan risiko.");
    expect(html).not.toContain("[REAL DATA]");
  });
});
