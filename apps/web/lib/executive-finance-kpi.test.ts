import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import HybridDashboard from "@/components/hybrid/HybridDashboard";
import { InfoPopoverButton } from "@/components/hybrid/InfoPopoverButton";
import { ProjectFinanceKpiStrip } from "@/components/hybrid/ProjectFinancePanel";
import { buildSampleProject } from "@/lib/hybrid-storage";
import type { HybridSimulateResponse, ProjectFinanceSummary } from "@/lib/hybrid-types";
import { PreferencesProvider } from "@/lib/preferences";

function makeScreeningFinance(): NonNullable<HybridSimulateResponse["finance_summary"]> {
  return {
    currency_code: "IDR",
    tax_model: "pre_tax",
    revenue_mode: "avoided_cost",
    project_lifetime_years: 25,
    discount_rate: 0.077,
    gross_capex: 493_400_000_000,
    capital_grant: 0,
    net_capex: 493_400_000_000,
    total_npc: 1_620_000_000_000,
    lcoe: 1912,
    npv: 544_080_000_000,
    irr: 0.1792,
    irr_status: "ok",
    simple_payback_years: 6.0,
    simple_payback_status: "recovered",
    discounted_payback_years: 8.1,
    discounted_payback_status: "recovered",
    viability_status: "viable",
    total_discounted_energy_kwh: 800_000_000,
    total_undiscounted_revenue: 2_500_000_000_000,
    total_undiscounted_opex_and_fuel: 400_000_000_000,
    total_undiscounted_replacements: 50_000_000_000,
    total_salvage_value: 10_000_000_000,
  };
}

function makeProjectFinanceSummary(): ProjectFinanceSummary {
  return {
    finance_mode: "project_finance",
    currency_code: "IDR",
    construction_years: 1,
    operation_years: 25,
    total_project_years: 26,
    total_capex_excl_idc: 494_920_000_000,
    total_idc: 36_380_000_000,
    total_capex_incl_idc: 531_300_000_000,
    working_capital_amount: 4_000_000_000,
    jcm_grant_amount: 0,
    debt_amount: 346_440_000_000,
    equity_capex_amount: 148_470_000_000,
    total_equity_commitment: 184_850_000_000,
    wacc_nominal: 0.077,
    wacc_real: 0.045,
    cost_of_equity_nominal: 0.14,
    cost_of_equity_real: 0.105,
    project_irr: 0.1184,
    project_irr_status: "ok",
    project_npv_at_wacc: 230_760_000_000,
    project_payback_years: 9.95,
    equity_irr: 0.1362,
    equity_irr_status: "ok",
    equity_npv_at_coe: -8_250_000_000,
    equity_payback_years: 11.38,
    average_roe_operation_years: 0.2789,
    min_dscr: 1.16,
    avg_dscr: 1.81,
    lcoe_project_finance: 1912,
    capex_breakdown: {
      pv: 250_000_000_000,
      bess: 150_000_000_000,
      biomass: 0,
      diesel: 0,
      electrical: 1_520_000_000,
      land_and_site: 50_000_000_000,
      development_and_consultancy: 20_000_000_000,
      bos_and_other: 23_400_000_000,
      contingency: 0,
      non_recoverable_vat: 0,
      idc: 36_380_000_000,
    },
  };
}

function makeSampleSimResponse(withProjectFinance: boolean): HybridSimulateResponse {
  const fin = makeScreeningFinance();
  const pf = withProjectFinance ? makeProjectFinanceSummary() : null;
  const monthly = Array.from({ length: 12 }, (_, idx) => ({
    month: idx + 1,
    load_kwh: 100_000,
    served_load_kwh: 100_000,
    pv_generation_kwh: 80_000,
    biomass_generation_kwh: 0,
    diesel_generation_kwh: 0,
    bess_charge_kwh: 15_000,
    bess_discharge_kwh: 14_000,
    grid_import_kwh: 10_000,
    grid_export_kwh: 0,
    unmet_load_kwh: 0,
    curtailment_kwh: 0,
  }));

  return {
    engine_version: "0.8.0",
    contract_version: "0.8",
    config_hash: "test-hash",
    calculated_at: "2026-12-05T00:00:00Z",
    project_name: "Test Hybrid",
    dispatch_strategy: "load_following",
    weather_source: {
      provider: "manual",
      dataset: "tmy",
      dataset_version: null,
      period: null,
      latitude: 3.13,
      longitude: 99.35,
      elevation_m: null,
      timezone: "Asia/Jakarta",
      timezone_offset_hours: 7,
      retrieved_at: "2026-12-05T00:00:00Z",
    },
    summary: {
      steps_count: 8760,
      step_minutes: 60,
      total_load_kwh: 1_200_000,
      pv_generation_kwh: 960_000,
      biomass_generation_kwh: 0,
      diesel_generation_kwh: 0,
      served_load_kwh: 1_200_000,
      unmet_load_kwh: 0,
      curtailment_kwh: 0,
      renewable_fraction: 0.901,
      pv_capacity_factor: 0.19,
      pv_specific_yield_kwh_per_kwp: 1500,
      max_balance_error_kw: 0,
      pv_curtailed_kwh: 0,
      curtailment_pct: 0,
      curtailment_hours: 0,
    },
    pv_loss_breakdown_kwh: {},
    monthly,
    bess_summary: null,
    biomass_summary: null,
    lifetime_summary: {
      project_lifetime_years: 25,
      multi_year_mode: "scaled_year_1",
      total_load_kwh: 30_000_000,
      total_pv_generation_kwh: 24_000_000,
      total_biomass_generation_kwh: 0,
      total_served_load_kwh: 30_000_000,
      total_unmet_load_kwh: 0,
      total_curtailment_kwh: 0,
      total_grid_import_kwh: 3_000_000,
      total_grid_export_kwh: 0,
      total_bess_replacements: 1,
      total_biomass_overhauls: 0,
      max_balance_error_kw: 0,
      lifecycle_events: [],
    },
    warnings: [],
    warning_codes: [],
    finance_summary: fin,
    lcoe_breakdown: null,
    emissions_summary: {
      grid_emission_factor_kg_co2e_per_kwh: 0.77,
      grid_emission_region: "sumatera",
      baseline_grid_emissions_kg_co2e: 1_488_334_000,
      project_emissions_kg_co2e: 259_714_000,
      avoided_emissions_kg_co2e: 1_228_620_000,
      avoided_emissions_tons_co2e: 1_228_620,
      annual_co2_avoided_tco2_yr1: 49_144.8,
      lifetime_co2_avoided_tco2: 1_228_620.3,
      emissions_reduction_pct: 82.6,
      equivalent_trees_per_year: 2_340_229,
    },
    cashflow_schedule: [],
    project_finance_summary: pf,
  };
}

describe("executive and finance KPI hierarchy", () => {
  it("renders Executive Summary + Financing Structure + collapsed screening comparison in project_finance mode", () => {
    const project = buildSampleProject("exec-pf");
    const result = makeSampleSimResponse(true);

    const html = renderToStaticMarkup(
      React.createElement(
        PreferencesProvider,
        null,
        React.createElement(HybridDashboard, { config: project, result }),
      ),
    );

    expect(html).toContain("Executive Summary");
    expect(html).toContain("Basis: Project Finance (After-Tax &amp; Construction)");
    expect(html).toContain("Financing Structure &amp; Debt Service");
    expect(html).toContain("View Cash Flow &amp; Debt Tables");
    expect(html).toContain("Compare Initial Technical Screening (Pre-Construction &amp; Unlevered)");
    expect(html).toContain('<details class="more screening-compare-details">');
    expect(html).toContain("Below CoE");
    const infoBtnCount = (html.match(/class="kpi-info-btn"/g) ?? []).length;
    expect(infoBtnCount).toBe(6);
  });

  it("keeps standard KPI strip backward-compatible when project_finance_summary is null", () => {
    const project = buildSampleProject("simple-mode");
    const result = makeSampleSimResponse(false);

    const html = renderToStaticMarkup(
      React.createElement(
        PreferencesProvider,
        null,
        React.createElement(HybridDashboard, { config: project, result }),
      ),
    );

    expect(html).not.toContain("Executive Summary");
    expect(html).not.toContain("Financing Structure &amp; Debt Service");
    expect(html).toContain("Simple / Disc. Payback");
    expect(html).toContain("Project IRR");
  });

  it("renders InfoPopoverButton closed by default and open with region role when active", () => {
    const closedHtml = renderToStaticMarkup(
      React.createElement(InfoPopoverButton, {
        id: "exec-lcoe",
        label: "Penjelasan metrik LCOE",
        title: "LCOE",
        description: "Biaya pokok per kWh.",
        isOpen: false,
        onToggle: () => {},
      }),
    );
    expect(closedHtml).toContain('aria-expanded="false"');
    expect(closedHtml).not.toContain('role="region"');

    const openHtml = renderToStaticMarkup(
      React.createElement(InfoPopoverButton, {
        id: "exec-lcoe",
        label: "Penjelasan metrik LCOE",
        title: "LCOE",
        description: "Biaya pokok per kWh.",
        isOpen: true,
        onToggle: () => {},
      }),
    );
    expect(openHtml).toContain('aria-expanded="true"');
    expect(openHtml).toContain('role="region"');
    expect(openHtml).toContain("Biaya pokok per kWh.");
  });

  it("renders ProjectFinanceKpiStrip with screening comparison values when provided", () => {
    const html = renderToStaticMarkup(
      React.createElement(ProjectFinanceKpiStrip, {
        summary: makeProjectFinanceSummary(),
        screeningFinance: makeScreeningFinance(),
        curr: "IDR",
        lang: "id",
        activeInfoId: "pf-dscr",
        onToggleInfo: () => {},
      }),
    );

    expect(html).toContain("DSCR (Debt Service Coverage Ratio)");
    expect(html).toContain("NPV Skrining");
    expect(html).toContain("17,92%");
  });
});
