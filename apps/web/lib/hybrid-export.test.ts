import { describe, expect, it } from "vitest";
import {
  buildCashflowCsv,
  buildCsvDocument,
  buildElectricalBoqCsv,
  buildExportFilenameSlug,
  buildHourlyCsv,
  buildProjectSummaryCsv,
  buildSweepCsv,
  escapeCsvCell,
} from "./hybrid-export";
import type { HybridSimulateResponse, HybridSweepResult } from "./hybrid-types";

describe("hybrid-export", () => {
  it("melakukan escaping sel CSV dengan aman dan menambahkan UTF-8 BOM", () => {
    expect(escapeCsvCell('Pabrik "Cikarang", Jawa Barat')).toBe('"Pabrik ""Cikarang"", Jawa Barat"');
    expect(escapeCsvCell(null)).toBe("");
    const csv = buildCsvDocument(["nama", "nilai"], [["PV, 500 kWp", 1234]], true);
    expect(csv.startsWith("\uFEFFnama,nilai\n")).toBe(true);
    expect(csv).toContain('"PV, 500 kWp",1234');
  });

  it("membuat slug nama berkas dan CSV deret waktu 8.760 jam, arus kas, serta sapuan", () => {
    expect(buildExportFilenameSlug("Pabrik Hybrid Cikarang [REAL DATA]")).toBe("pabrik-hybrid-cikarang-real-data");

    const fakeHours = 8760;
    const zeros = Array.from({ length: fakeHours }, (_, i) => i * 0.1);
    const times = Array.from({ length: fakeHours }, (_, i) => `step-${i}`);

    const sim = {
      cashflow_schedule: [
        {
          year: 0,
          served_load_kwh: 0,
          pv_generation_kwh: 0,
          biomass_generation_kwh: 0,
          grid_import_kwh: 0,
          capex_outflow: 1000,
          gross_revenue_or_savings: 0,
          export_revenue: 0,
          om_cost: 0,
          fuel_and_logistics_cost: 0,
          grid_import_cost: 0,
          replacement_and_overhaul_cost: 0,
          salvage_inflow: 0,
          tax_outflow: 0,
          net_cash_flow: -1000,
          discounted_cash_flow: -1000,
          cumulative_cash_flow: -1000,
          cumulative_discounted_cash_flow: -1000,
        },
      ],
      hourly_year_1: {
        steps_count: fakeHours,
        step_minutes: 60,
        local_time: times,
        load_kw: zeros,
        pv_generation_kw: zeros,
        biomass_generation_kw: zeros,
        bess_charge_kw: zeros,
        bess_discharge_kw: zeros,
        grid_import_kw: zeros,
        grid_export_kw: zeros,
        served_load_kw: zeros,
        unmet_load_kw: zeros,
        curtailment_kw: zeros,
        losses_kw: zeros,
        bess_soc_fraction: zeros,
        biomass_status: Array.from({ length: fakeHours }, () => "off"),
        trace_reason: null,
      },
    } as unknown as HybridSimulateResponse;

    const hourlyCsv = buildHourlyCsv(sim);
    expect(hourlyCsv).not.toBeNull();
    expect(hourlyCsv!.split("\n")).toHaveLength(8761);

    const cfCsv = buildCashflowCsv(sim);
    expect(cfCsv.split("\n")).toHaveLength(2);
    expect(cfCsv).toContain("capex_outflow");
    expect(cfCsv).toContain("diesel_generation_kwh");

    const sweep = {
      sort_by: "lcoe_asc",
      feasible_count: 1,
      total_combinations: 1,
      best_combination_id: "pv500-bess400-bio0",
      combinations: [
        {
          rank: 1,
          combination_id: "pv500-bess400-bio0",
          feasible: true,
          infeasible_reasons: [],
          sizing: {
            pv_capacity_kwp: 500,
            pv_inverter_ac_kw: 420,
            bess_enabled: true,
            bess_nominal_capacity_kwh: 400,
            bess_max_charge_kw: 200,
            bess_max_discharge_kw: 200,
            biomass_enabled: false,
            biomass_rated_capacity_kw: 0,
          },
          technical: {
            pv_generation_kwh: 725000,
            biomass_generation_kwh: 0,
            served_load_kwh: 1500000,
            unmet_load_kwh: 0,
            unmet_load_fraction: 0,
            curtailment_kwh: 1000,
            renewable_fraction: 0.9,
            bess_equivalent_full_cycles: 200,
            biomass_fuel_tons: 0,
            avoided_emissions_tons_co2e: 10000,
          },
          finance: {
            currency_code: "IDR",
            gross_capex: 7e9,
            net_capex: 7e9,
            total_npc: 1e10,
            lcoe: 1200,
            npv: 3e9,
            irr: 0.14,
            irr_status: "ok",
            simple_payback_years: 6,
            discounted_payback_years: 9,
            viability_status: "viable",
          },
        },
      ],
    } as unknown as HybridSweepResult;

    const swCsv = buildSweepCsv(sweep);
    expect(swCsv).toContain("pv500-bess400-bio0");
    expect(swCsv).toContain("Ya");
  });

  it("menghasilkan BoQ Kelistrikan CSV dan ringkasan proyek dengan data SLD secara kondisional", () => {
    const simpleSim = {
      project_name: "Proyek Ringkas",
      dispatch_strategy: "load_following",
      summary: {
        total_load_kwh: 100000,
        pv_generation_kwh: 80000,
        biomass_generation_kwh: 0,
        diesel_generation_kwh: 0,
        served_load_kwh: 95000,
        unmet_load_kwh: 5000,
        curtailment_kwh: 1000,
        renewable_fraction: 0.85,
      },
      finance_summary: {
        currency_code: "IDR",
        gross_capex: 1_000_000_000,
        net_capex: 1_000_000_000,
        total_npc: 1_200_000_000,
        npv: 300_000_000,
        irr: 0.14,
        lcoe: 1200,
        simple_payback_years: 6.2,
        discounted_payback_years: 8.1,
        viability_status: "viable",
      },
      electrical_summary: null,
    } as unknown as HybridSimulateResponse;

    expect(buildElectricalBoqCsv(simpleSim, "id")).toBeNull();
    const summarySimple = buildProjectSummaryCsv(simpleSim, "id");
    expect(summarySimple).toContain("Proyek Ringkas");
    expect(summarySimple).not.toContain("Total Rugi Distribusi");
    expect(summarySimple).not.toContain("Total CAPEX Kelistrikan");

    const sldSim = {
      ...simpleSim,
      project_name: "Proyek SLD 20kV",
      finance_summary: {
        ...simpleSim.finance_summary,
        electrical_capex_panel: 120_000_000,
        electrical_capex_transformer: 310_000_000,
        electrical_capex_cable: 74_000_000,
        total_electrical_capex: 504_000_000,
        total_electrical_om_annual: 5_000_000,
      },
      electrical_summary: {
        total_transformer_loss_kwh: 12500,
        total_transformer_p0_loss_kwh: 4200,
        total_transformer_pk_loss_kwh: 8300,
        total_cable_loss_kwh: 3400,
        total_distribution_loss_kwh: 15900,
        distribution_loss_pct: 2.15,
        transformers: [],
        cables: [],
        validation: { valid: true, errors: [], warnings: [] },
        equipment_schedule: {
          panels: [
            {
              id: "lv-1",
              name: "LV Panel 1",
              category: "lv_panel",
              voltage_v: 400,
              busbar_rating_a: 1000,
              phases: "3P4W",
              capex: 120_000_000,
            },
          ],
          transformers: [
            {
              id: "tr-1",
              name: "Trafo Step-Up",
              role: "step_up",
              rating_kva: 630,
              primary_voltage_v: 400,
              secondary_voltage_v: 20000,
              capex: 310_000_000,
              om_annual: 5_000_000,
            },
          ],
          cables: [
            {
              id: "cbl-1",
              name: "Feeder PV ke LV",
              conductor: "Cu",
              insulation: "XLPE/PVC",
              voltage_class: "0.6/1kV",
              cross_section_mm2: 240,
              parallel_runs: 2,
              length_m: 20,
              total_cable_m: 40,
              capex: 74_000_000,
            },
          ],
          electrical_capex_panel: 120_000_000,
          electrical_capex_transformer: 310_000_000,
          electrical_capex_cable: 74_000_000,
          total_electrical_capex: 504_000_000,
          total_electrical_om_annual: 5_000_000,
        },
      },
    } as unknown as HybridSimulateResponse;

    const boqCsv = buildElectricalBoqCsv(sldSim, "id");
    expect(boqCsv).not.toBeNull();
    expect(boqCsv).toContain("LV Panel 1");
    expect(boqCsv).toContain("Trafo Step-Up");
    expect(boqCsv).toContain("Feeder PV ke LV");
    expect(boqCsv).toContain("504000000");

    const summarySld = buildProjectSummaryCsv(sldSim, "id");
    expect(summarySld).toContain("Total Rugi Distribusi");
    expect(summarySld).toContain("15900");
    expect(summarySld).toContain("Total CAPEX Kelistrikan");
    expect(summarySld).toContain("504000000");
  });
});
