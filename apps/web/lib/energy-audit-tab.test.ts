import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import EnergyAuditTab from "@/components/hybrid/energy-audit/EnergyAuditTab";
import { buildSampleProject } from "@/lib/hybrid-storage";
import type { EnergyAuditReport } from "@/lib/hybrid-types";
import { PreferencesProvider } from "@/lib/preferences";

function makeSampleAudit(): EnergyAuditReport {
  const sampleRow = {
    hour_index: 12,
    day_of_year: 1,
    month: 1,
    timestamp: "2026-01-01 12:00",
    tariff_period: "LWBP" as const,
    pv_potential_kw: 250,
    pv_output_kw: 200,
    biomass_kw: 0,
    diesel_kw: 0,
    bess_discharge_kw: 0,
    grid_import_kw: 5,
    load_demand_kw: 150,
    load_served_kw: 150,
    bess_charge_kw: 50,
    grid_export_kw: 0,
    pv_curtailed_kw: 50,
    system_losses_kw: 5,
    unmet_load_kw: 0,
    bess_soc_pct: 80,
    bus_in_kw: 205,
    bus_out_kw: 205,
    balance_check_kw: 0,
    ems_reason: "PV melayani beban dan mengisi BESS; surplus PV di-curtail (Zero-Export)",
  };

  return {
    integrity: {
      closure_status: "pass",
      max_hourly_error_kw: 0.0001,
      annual_balance_error_kwh: 0.0,
      zero_export_policy: true,
      zero_export_verified: true,
      grid_export_kwh: 0,
      soc_min_pct: 20,
      soc_max_pct: 95,
      unmet_load_kwh: 0,
      unmet_hours: 0,
      engine_version: "0.8.0",
      config_hash: "abc123def456",
      weather_source: "pvgis (tmy)",
    },
    bus_balance: {
      inputs: {
        pv_ac_kwh: 400_000,
        biomass_kwh: 0,
        diesel_kwh: 0,
        bess_discharge_kwh: 80_000,
        grid_import_kwh: 120_000,
        total_in_kwh: 600_000,
      },
      outputs: {
        load_served_kwh: 500_000,
        bess_charge_kwh: 90_000,
        grid_export_kwh: 0,
        system_losses_kwh: 10_000,
        total_out_kwh: 600_000,
      },
      balance_diff_kwh: 0,
    },
    primary_audit: {
      pv_potential_kwh: 440_000,
      pv_output_kwh: 400_000,
      pv_curtailed_kwh: 40_000,
      pv_utilization_pct: 90.91,
      renewable_fraction_pct: 76.0,
      bess_charge_kwh: 90_000,
      bess_discharge_kwh: 80_000,
      bess_roundtrip_loss_kwh: 10_000,
      bess_roundtrip_efficiency_pct: 88.89,
      bess_equivalent_cycles: 160,
      wbp_load_kwh: 120_000,
      wbp_re_served_kwh: 96_000,
      wbp_re_share_pct: 80.0,
      wbp_grid_import_kwh: 24_000,
      lwbp_load_kwh: 380_000,
      lwbp_re_served_kwh: 284_000,
      lwbp_re_share_pct: 74.74,
      lwbp_grid_import_kwh: 96_000,
      load_demand_kwh: 500_000,
      load_served_kwh: 500_000,
      unmet_load_kwh: 0,
      unmet_pct: 0,
    },
    lifetime_totals: null,
    sankey: {
      nodes: [
        { id: "pv_potential", label_key: "pv_potential", group: "primary", total_kwh: 440_000 },
        { id: "ac_bus", label_key: "ac_bus", group: "bus", total_kwh: 600_000 },
        { id: "load_served", label_key: "load_served", group: "sink", total_kwh: 500_000 },
        { id: "pv_curtailed", label_key: "pv_curtailed", group: "loss", total_kwh: 40_000 },
      ],
      links: [
        { source: "pv_potential", target: "ac_bus", value_kwh: 400_000, share_pct: 90.91 },
        { source: "pv_potential", target: "pv_curtailed", value_kwh: 40_000, share_pct: 9.09 },
        { source: "ac_bus", target: "load_served", value_kwh: 500_000, share_pct: 83.33 },
      ],
    },
    monthly_matrix: Array.from({ length: 12 }, (_, idx) => ({
      month: idx + 1,
      pv_ac_kwh: 33_333.33,
      biomass_kwh: 0,
      diesel_kwh: 0,
      bess_discharge_kwh: 6_666.67,
      grid_import_kwh: 10_000,
      total_in_kwh: 50_000,
      load_served_kwh: 41_666.67,
      bess_charge_kwh: 7_500,
      grid_export_kwh: 0,
      system_losses_kwh: 833.33,
      total_out_kwh: 50_000,
      pv_curtailed_kwh: 3_333.33,
      unmet_load_kwh: 0,
      wbp_re_share_pct: 80.0,
      balance_diff_kwh: 0,
    })),
    critical_moments: [
      {
        id: "peak_load",
        hour_index: 19,
        day_of_year: 1,
        month: 1,
        timestamp: "2026-01-01 19:00",
        tariff_period: "WBP",
        metric_value: 185.4,
        metric_unit: "kW",
        ems_reason: "Beban puncak WBP dilayani BESS dan Grid",
        hourly_proof: { ...sampleRow, hour_index: 19, timestamp: "2026-01-01 19:00", tariff_period: "WBP" },
      },
      {
        id: "max_curtailment",
        hour_index: 12,
        day_of_year: 1,
        month: 1,
        timestamp: "2026-01-01 12:00",
        tariff_period: "LWBP",
        metric_value: 50.0,
        metric_unit: "kW",
        ems_reason: sampleRow.ems_reason,
        hourly_proof: sampleRow,
      },
    ],
  };
}

describe("EnergyAuditTab 4-layer SSR render & hygiene", () => {
  it("renders all 4 layers cleanly without banned strings or em/en dashes", () => {
    const cfg = buildSampleProject("test-audit");
    const audit = makeSampleAudit();

    const html = renderToStaticMarkup(
      React.createElement(
        PreferencesProvider,
        null,
        React.createElement(EnergyAuditTab, {
          config: cfg,
          audit,
          projectName: "Pabrik Cikarang",
        }),
      ),
    );

    // Lapisan 1
    expect(html).toContain("PASS");
    expect(html).toContain("Zero-Export Verified");
    expect(html).toContain("Download Audit Pack (.xlsx)");
    expect(html).toContain("Download 8,760h Data (.csv)");

    // Lapisan 2
    expect(html).toContain("Save SVG");
    expect(html).toContain("Block A: Closed AC Bus Balance");
    expect(html).toContain("Block B: Primary Efficiency");

    // Lapisan 3
    expect(html).toContain("Critical Moments");
    expect(html).toContain("Peak Load");
    expect(html).toContain("12-Month Energy Matrix");

    // Lapisan 4
    expect(html).toContain("24-Hour Day Profile");
    expect(html).toContain("EMS Decision Reason");
    expect(html).toContain("8,760-Hour Time Series Inspector");

    // Kebersihan aturan keras AGENTS.md
    for (const banned of ["[REAL DATA]", "TODO", "HOMER", "SAM", "Kiyo", "\u2014", "\u2013"]) {
      expect(html).not.toContain(banned);
    }
  });

  it("renders helpful empty state when energy_audit is missing", () => {
    const cfg = buildSampleProject("test-audit");
    const html = renderToStaticMarkup(
      React.createElement(
        PreferencesProvider,
        null,
        React.createElement(EnergyAuditTab, {
          config: cfg,
          audit: null,
          projectName: "Proyek Lama",
        }),
      ),
    );
    expect(html).toContain("8,760-hour audit");
  });
});
