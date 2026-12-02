import type { HybridSimulateResponse, HybridSweepResult } from "@/lib/hybrid-types";
import type { LangCode } from "@/lib/preferences";

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvDocument(headers: string[], rows: unknown[][], withBom = true): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map(escapeCsvCell).join(",")),
  ];
  return (withBom ? "\uFEFF" : "") + lines.join("\n");
}

export function buildExportFilenameSlug(projectName: string): string {
  const clean = projectName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return clean || "proyek-hybrid";
}

export function buildCashflowCsv(result: HybridSimulateResponse): string {
  const headers = [
    "year",
    "served_load_kwh",
    "pv_generation_kwh",
    "biomass_generation_kwh",
    "diesel_generation_kwh",
    "grid_import_kwh",
    "capex_outflow",
    "gross_revenue_or_savings",
    "export_revenue",
    "om_cost",
    "fuel_and_logistics_cost",
    "grid_import_cost",
    "replacement_and_overhaul_cost",
    "salvage_inflow",
    "tax_outflow",
    "net_cash_flow",
    "discounted_cash_flow",
    "cumulative_cash_flow",
    "cumulative_discounted_cash_flow",
  ];
  const rows = result.cashflow_schedule.map((r) => [
    r.year,
    r.served_load_kwh,
    r.pv_generation_kwh,
    r.biomass_generation_kwh,
    r.diesel_generation_kwh ?? 0,
    r.grid_import_kwh,
    r.capex_outflow,
    r.gross_revenue_or_savings,
    r.export_revenue,
    r.om_cost,
    r.fuel_and_logistics_cost,
    r.grid_import_cost,
    r.replacement_and_overhaul_cost,
    r.salvage_inflow,
    r.tax_outflow,
    r.net_cash_flow,
    r.discounted_cash_flow,
    r.cumulative_cash_flow,
    r.cumulative_discounted_cash_flow,
  ]);
  return buildCsvDocument(headers, rows, true);
}

export function buildHourlyCsv(result: HybridSimulateResponse): string | null {
  const hourly = result.hourly_year_1;
  if (!hourly) return null;
  const headers = [
    "local_time",
    "load_kw",
    "pv_generation_kw",
    "biomass_generation_kw",
    "diesel_generation_kw",
    "diesel_fuel_liters",
    "bess_charge_kw",
    "bess_discharge_kw",
    "grid_import_kw",
    "grid_export_kw",
    "served_load_kw",
    "unmet_load_kw",
    "curtailment_kw",
    "losses_kw",
    "bess_soc_fraction",
    "biomass_status",
    "diesel_status",
  ];
  const rows: unknown[][] = [];
  for (let i = 0; i < hourly.steps_count; i++) {
    rows.push([
      hourly.local_time[i],
      hourly.load_kw[i],
      hourly.pv_generation_kw[i],
      hourly.biomass_generation_kw[i],
      hourly.diesel_generation_kw ? hourly.diesel_generation_kw[i] : 0,
      hourly.diesel_fuel_liters ? hourly.diesel_fuel_liters[i] : 0,
      hourly.bess_charge_kw[i],
      hourly.bess_discharge_kw[i],
      hourly.grid_import_kw[i],
      hourly.grid_export_kw[i],
      hourly.served_load_kw[i],
      hourly.unmet_load_kw[i],
      hourly.curtailment_kw[i],
      hourly.losses_kw[i],
      hourly.bess_soc_fraction ? hourly.bess_soc_fraction[i] : "",
      hourly.biomass_status ? hourly.biomass_status[i] : "",
      hourly.diesel_status ? hourly.diesel_status[i] : "",
    ]);
  }
  return buildCsvDocument(headers, rows, true);
}

export function buildSweepCsv(sweep: HybridSweepResult): string {
  const headers = [
    "rank",
    "combination_id",
    "feasible",
    "pv_capacity_kwp",
    "pv_inverter_ac_kw",
    "bess_nominal_capacity_kwh",
    "biomass_rated_capacity_kw",
    "diesel_rated_capacity_kw",
    "lcoe",
    "total_npc",
    "npv",
    "irr",
    "simple_payback_years",
    "discounted_payback_years",
    "renewable_fraction",
    "unmet_load_fraction",
    "avoided_emissions_tons_co2e",
    "viability_status",
  ];
  const rows = sweep.combinations.map((c) => [
    c.rank,
    c.combination_id,
    c.feasible ? "Ya" : "Tidak",
    c.sizing.pv_capacity_kwp,
    c.sizing.pv_inverter_ac_kw,
    c.sizing.bess_nominal_capacity_kwh,
    c.sizing.biomass_rated_capacity_kw,
    c.sizing.diesel_rated_capacity_kw ?? 0,
    c.finance.lcoe,
    c.finance.total_npc,
    c.finance.npv,
    c.finance.irr ?? "",
    c.finance.simple_payback_years ?? "",
    c.finance.discounted_payback_years ?? "",
    c.technical.renewable_fraction,
    c.technical.unmet_load_fraction,
    c.technical.avoided_emissions_tons_co2e,
    c.finance.viability_status,
  ]);
  return buildCsvDocument(headers, rows, true);
}

export function buildElectricalBoqCsv(
  result: HybridSimulateResponse,
  lang: LangCode = "id",
): string | null {
  const elec = result.electrical_summary;
  if (!elec) return null;
  const sched = elec.equipment_schedule;
  const curr = result.finance_summary?.currency_code ?? "IDR";

  const headers =
    lang === "en"
      ? [
          "Category",
          "Code/ID",
          "Name",
          "Main Specification",
          "Capacity/Length",
          "Protection/Vector",
          `Estimated CAPEX (${curr})`,
          `Annual O&M (${curr}/yr)`,
        ]
      : [
          "Kategori",
          "Kode/ID",
          "Nama",
          "Spesifikasi Utama",
          "Kapasitas/Panjang",
          "Proteksi/Vektor",
          `Estimasi CAPEX (${curr})`,
          `O&M Tahunan (${curr}/thn)`,
        ];

  const rows: unknown[][] = [];

  for (const p of sched.panels) {
    const prot = p.incomer_breaker
      ? `${p.incomer_breaker.breaker_type} ${p.incomer_breaker.frame_af}/${p.incomer_breaker.trip_at} A`
      : "-";
    rows.push([
      "Panel & Switchgear",
      p.id,
      p.name,
      `${p.category} | ${p.voltage_v} V | ${p.phases} | Busbar ${p.busbar_rating_a} A`,
      `Isc ${p.short_circuit_ka ?? 25} kA`,
      prot,
      p.capex ?? 0,
      0,
    ]);
  }

  for (const t of sched.transformers) {
    rows.push([
      "Transformator",
      t.id,
      t.name,
      `${t.role} | ${t.primary_voltage_v}/${t.secondary_voltage_v} V`,
      `${t.rating_kva} kVA`,
      `${t.vector_group ?? "Dyn11"} (${t.cooling ?? "ONAN"})`,
      t.capex ?? 0,
      t.om_annual ?? 0,
    ]);
  }

  sched.cables.forEach((c, idx) => {
    const prot = c.protection
      ? `${c.protection.breaker_type} ${c.protection.frame_af}/${c.protection.trip_at} A`
      : "-";
    rows.push([
      "Kabel Feeder",
      `C${idx + 1} (${c.id})`,
      c.name,
      `${c.conductor} ${c.insulation} ${c.voltage_class} ${c.parallel_runs}x${c.cross_section_mm2} mm2`,
      `${c.length_m} m (total ${c.total_cable_m} m)`,
      prot,
      c.capex ?? 0,
      0,
    ]);
  });

  const totalCapex =
    sched.total_electrical_capex ??
    result.finance_summary?.total_electrical_capex ??
    0;
  const totalOm =
    sched.total_electrical_om_annual ??
    result.finance_summary?.total_electrical_om_annual ??
    0;

  rows.push([
    "TOTAL",
    "",
    lang === "en" ? "Total Electrical System" : "Total Sistem Kelistrikan",
    "",
    "",
    "",
    totalCapex,
    totalOm,
  ]);

  return buildCsvDocument(headers, rows, true);
}

export function buildProjectSummaryCsv(
  result: HybridSimulateResponse,
  lang: LangCode = "id",
): string {
  const fin = result.finance_summary;
  const curr = fin?.currency_code ?? "IDR";
  const elec = result.electrical_summary;
  const em = result.emissions_summary;

  const headers =
    lang === "en"
      ? ["Category", "Metric", "Value", "Unit"]
      : ["Kategori", "Metrik", "Nilai", "Satuan"];

  const rows: unknown[][] = [
    ["Proyek", "Nama Proyek", result.project_name, "-"],
    ["Proyek", "Strategi Dispatch", result.dispatch_strategy ?? "-", "-"],
    ["Energi Tahun 1", "Total Beban", result.summary.total_load_kwh, "kWh/thn"],
    ["Energi Tahun 1", "Produksi PV", result.summary.pv_generation_kwh, "kWh/thn"],
    ["Energi Tahun 1", "Produksi Biomass", result.summary.biomass_generation_kwh, "kWh/thn"],
    ["Energi Tahun 1", "Produksi Diesel", result.summary.diesel_generation_kwh ?? 0, "kWh/thn"],
    ["Energi Tahun 1", "Beban Terpasok", result.summary.served_load_kwh, "kWh/thn"],
    ["Energi Tahun 1", "Unmet Load", result.summary.unmet_load_kwh, "kWh/thn"],
    ["Energi Tahun 1", "Curtailment", result.summary.curtailment_kwh, "kWh/thn"],
    ["Energi Tahun 1", "Porsi Energi Terbarukan", result.summary.renewable_fraction * 100, "%"],
  ];

  if (em) {
    rows.push(["Emisi", "Emisi Dihindari", em.avoided_emissions_tons_co2e, "tCO2e/thn"]);
  }

  if (fin) {
    rows.push(
      ["Keuangan", "Gross CAPEX", fin.gross_capex, curr],
      ["Keuangan", "Net CAPEX", fin.net_capex, curr],
      ["Keuangan", "Total NPC", fin.total_npc, curr],
      ["Keuangan", "NPV", fin.npv, curr],
      ["Keuangan", "IRR", fin.irr != null ? fin.irr * 100 : "", "%"],
      ["Keuangan", "LCOE", fin.lcoe, `${curr}/kWh`],
      ["Keuangan", "Payback Sederhana", fin.simple_payback_years ?? "", "tahun"],
      ["Keuangan", "Payback Terdiskonto", fin.discounted_payback_years ?? "", "tahun"],
      ["Keuangan", "Status Kelayakan", fin.viability_status, "-"],
    );
  }

  const totalElecCapex =
    fin?.total_electrical_capex ??
    elec?.equipment_schedule.total_electrical_capex ??
    0;

  if (elec || totalElecCapex > 0) {
    if (elec) {
      rows.push(
        ["Distribusi SLD", "Total Rugi Distribusi", elec.total_distribution_loss_kwh, "kWh/thn"],
        ["Distribusi SLD", "Persentase Rugi Distribusi", elec.distribution_loss_pct, "%"],
        ["Distribusi SLD", "Rugi Besi Transformator (P0)", elec.total_transformer_p0_loss_kwh, "kWh/thn"],
        ["Distribusi SLD", "Rugi Tembaga Transformator (Pk)", elec.total_transformer_pk_loss_kwh, "kWh/thn"],
        ["Distribusi SLD", "Rugi Kabel Feeder (I2R)", elec.total_cable_loss_kwh, "kWh/thn"],
      );
    }
    const panelCapex = fin?.electrical_capex_panel ?? elec?.equipment_schedule.electrical_capex_panel ?? 0;
    const trafoCapex =
      fin?.electrical_capex_transformer ?? elec?.equipment_schedule.electrical_capex_transformer ?? 0;
    const cableCapex = fin?.electrical_capex_cable ?? elec?.equipment_schedule.electrical_capex_cable ?? 0;
    const elecOm = fin?.total_electrical_om_annual ?? elec?.equipment_schedule.total_electrical_om_annual ?? 0;

    rows.push(
      ["CAPEX Kelistrikan", "Panel & Switchgear", panelCapex, curr],
      ["CAPEX Kelistrikan", "Transformator", trafoCapex, curr],
      ["CAPEX Kelistrikan", "Kabel Feeder", cableCapex, curr],
      ["CAPEX Kelistrikan", "Total CAPEX Kelistrikan", totalElecCapex, curr],
      ["CAPEX Kelistrikan", "O&M Kelistrikan Tahunan", elecOm, `${curr}/thn`],
    );
  }

  return buildCsvDocument(headers, rows, true);
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
