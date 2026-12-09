"use client";

import { useMemo } from "react";
import EChart, { getChartThemeColors, type EChartsOption } from "@/components/hybrid/EChart";
import { ProjectFinancePanel } from "@/components/hybrid/ProjectFinancePanel";
import { formatYearlyProjectionRow } from "@/lib/economics-helpers";
import { downloadFile, formatCurrency, formatNumber } from "@/lib/format";
import { buildDegradationSeries } from "@/lib/hybrid-charts";
import {
  buildElectricalBoqCsv,
  buildExportFilenameSlug,
  buildProjectSummaryCsv,
} from "@/lib/hybrid-export";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";
import { tr, type usePreferences } from "@/lib/preferences";

type DashboardLang = ReturnType<typeof usePreferences>["lang"];
type ChartThemeColors = ReturnType<typeof getChartThemeColors>;

interface FinanceTabPanelProps {
  config: HybridProjectConfig;
  result: HybridSimulateResponse;
  curr: string;
  lang: DashboardLang;
  colors: ChartThemeColors;
}

export default function FinanceTabPanel({
  config,
  result,
  curr,
  lang,
  colors,
}: FinanceTabPanelProps) {
  const fin = result.finance_summary;
  const pfSummary = result.project_finance_summary ?? null;
  const hourly = result.hourly_year_1;
  const yearlyProjection = result.yearly_projection ?? [];

  const degradationData = useMemo(() => buildDegradationSeries(result, config), [result, config]);

  const degradationOption = useMemo<EChartsOption>(() => {
    if (degradationData.years.length === 0) return {};
    const eventLines = degradationData.events.map((ev) => ({
      xAxis: `${ev.year}`,
      name: ev.eventType,
    }));
    const minPv = Math.min(...degradationData.pvCapacityPct, 75);
    const minBess = degradationData.bessCapacityPct ? Math.min(...degradationData.bessCapacityPct, 75) : 75;
    const yMin = Math.max(0, Math.floor(Math.min(minPv, minBess) / 5) * 5 - 5);

    return {
      tooltip: { trigger: "axis" },
      legend: { top: 0, textStyle: { color: colors.text } },
      grid: { left: 52, right: 20, top: 54, bottom: 32 },
      xAxis: {
        type: "category",
        data: degradationData.years,
        name: lang === "en" ? "Year" : "Tahun",
        axisLabel: { color: colors.muted },
        axisLine: { lineStyle: { color: colors.border } },
      },
      yAxis: {
        type: "value",
        min: yMin,
        max: 102,
        name: "%",
        nameGap: 10,
        nameTextStyle: { color: colors.muted },
        axisLabel: { color: colors.muted },
        splitLine: { lineStyle: { color: colors.border } },
      },
      series: [
        {
          name: lang === "en" ? "PV Capacity Factor (%)" : "Kapasitas Efektif PV (%)",
          type: "line",
          color: colors.pv,
          lineStyle: { width: 2.5 },
          symbol: "circle",
          symbolSize: 5,
          data: degradationData.pvCapacityPct,
          markLine:
            eventLines.length > 0
              ? {
                  symbol: ["none", "none"],
                  silent: true,
                  label: { formatter: "{b}", color: colors.muted, fontSize: 10 },
                  lineStyle: { color: colors.biomass, type: "dashed" },
                  data: eventLines,
                }
              : undefined,
        },
        ...(degradationData.bessCapacityPct
          ? [
              {
                name: lang === "en" ? "BESS Effective Capacity (%)" : "Kapasitas Efektif BESS (%)",
                type: "line" as const,
                color: colors.bess,
                lineStyle: { width: 2.5 },
                symbol: "triangle",
                symbolSize: 6,
                data: degradationData.bessCapacityPct,
              },
            ]
          : []),
      ],
    };
  }, [degradationData, colors, lang]);

  const yearlyPvBessOption = useMemo<EChartsOption>(() => {
    if (yearlyProjection.length === 0) return {};
    const years = yearlyProjection.map((r) => `Thn ${r.year}`);
    const pvMwh = yearlyProjection.map((r) => Number((r.pv_generation_kwh / 1000).toFixed(2)));
    const sohPct = yearlyProjection.map((r) => Number(r.bess_soh_pct.toFixed(1)));
    return {
      tooltip: {
        trigger: "axis",
        backgroundColor: colors.surface,
        borderColor: colors.border,
        textStyle: { color: colors.text },
      },
      legend: {
        data: ["Produksi PV (MWh)", "SOH BESS (%)"],
        bottom: 0,
        textStyle: { color: colors.muted },
      },
      grid: { left: 56, right: 56, top: 28, bottom: 44 },
      xAxis: {
        type: "category",
        data: years,
        axisLabel: { color: colors.muted },
      },
      yAxis: [
        {
          type: "value",
          name: "MWh",
          axisLabel: { color: colors.muted },
          splitLine: { lineStyle: { color: colors.border } },
        },
        {
          type: "value",
          name: "SOH %",
          min: 0,
          max: 105,
          axisLabel: { color: colors.muted, formatter: "{value}%" },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: "Produksi PV (MWh)",
          type: "bar",
          data: pvMwh,
          itemStyle: { color: colors.pv, borderRadius: [3, 3, 0, 0] },
        },
        {
          name: "SOH BESS (%)",
          type: "line",
          yAxisIndex: 1,
          data: sohPct,
          smooth: false,
          symbol: "circle",
          symbolSize: 6,
          lineStyle: { width: 2.5, color: colors.bess },
          itemStyle: { color: colors.bess },
        },
      ],
    };
  }, [yearlyProjection, colors]);

  const cashflowOption = useMemo<EChartsOption>(() => {
    const years = result.cashflow_schedule.map((r) => `${r.year}`);
    const net = result.cashflow_schedule.map((r) => Math.round(r.net_cash_flow / 1e6));
    const cum = result.cashflow_schedule.map((r) => Math.round(r.cumulative_cash_flow / 1e6));
    const unitScale = "Juta " + curr;

    return {
      tooltip: { trigger: "axis" },
      legend: { top: 0, textStyle: { color: colors.text } },
      grid: { left: 60, right: 20, top: 54, bottom: 32 },
      xAxis: {
        type: "category",
        data: years,
        axisLabel: { color: colors.muted },
        axisLine: { lineStyle: { color: colors.border } },
      },
      yAxis: {
        type: "value",
        name: unitScale,
        nameGap: 10,
        nameTextStyle: { color: colors.muted },
        axisLabel: { color: colors.muted },
        splitLine: { lineStyle: { color: colors.border } },
      },
      series: [
        {
          name: lang === "en" ? "Annual Net Cash Flow" : "Arus Kas Bersih Tahunan",
          type: "bar",
          color: colors.bess,
          data: net,
        },
        {
          name: lang === "en" ? "Cumulative Cash Flow" : "Arus Kas Kumulatif",
          type: "line",
          color: colors.pv,
          lineStyle: { width: 2.5 },
          markLine: { silent: true, symbol: "none", data: [{ yAxis: 0 }], lineStyle: { color: colors.muted, type: "dashed" } },
          data: cum,
        },
      ],
    };
  }, [result.cashflow_schedule, curr, colors, lang]);

  const lcoeOption = useMemo<EChartsOption>(() => {
    if (!result.lcoe_breakdown) return {};
    const rawEntries: Array<[string, number]> = [
      ["CAPEX PV", result.lcoe_breakdown.capex_pv ?? 0],
      ["CAPEX BESS", result.lcoe_breakdown.capex_bess ?? 0],
      ["CAPEX Biomass", result.lcoe_breakdown.capex_biomass ?? 0],
      ["CAPEX Diesel", result.lcoe_breakdown.capex_diesel ?? 0],
      [
        tr(lang, "Electrical CAPEX", "CAPEX Kelistrikan", "電気設備CAPEX"),
        result.lcoe_breakdown.capex_electrical ?? 0,
      ],
      ["CAPEX BOS", result.lcoe_breakdown.capex_bos ?? 0],
      ["O&M", result.lcoe_breakdown.om ?? 0],
      [lang === "en" ? "Fuel & Logistics" : "Bahan Bakar", result.lcoe_breakdown.fuel_and_logistics ?? 0],
      [lang === "en" ? "Replacement" : "Penggantian", result.lcoe_breakdown.replacement_and_overhaul ?? 0],
      ["Grid Import", result.lcoe_breakdown.grid_import ?? 0],
      [lang === "en" ? "Tax Net" : "Pajak Neto", result.lcoe_breakdown.tax_net_credit ?? 0],
      [lang === "en" ? "Salvage Credit" : "Kredit Nilai Sisa", result.lcoe_breakdown.salvage_credit ?? 0],
      [lang === "en" ? "Export Credit" : "Kredit Ekspor", result.lcoe_breakdown.export_credit ?? 0],
    ];
    const entries = rawEntries.filter(([, val]) => Math.abs(val) > 0.001);

    return {
      tooltip: { trigger: "axis" },
      grid: { left: 130, right: 24, top: 16, bottom: 28 },
      xAxis: {
        type: "value",
        name: `${curr}/kWh`,
        nameTextStyle: { color: colors.muted },
        axisLabel: { color: colors.muted },
        splitLine: { lineStyle: { color: colors.border } },
      },
      yAxis: {
        type: "category",
        data: entries.map(([name]) => name),
        axisLabel: { color: colors.text },
      },
      series: [
        {
          type: "bar",
          data: entries.map(([, val]) => ({
            value: Math.round(val * 100) / 100,
            itemStyle: { color: val >= 0 ? colors.pv : colors.grid },
          })),
        },
      ],
    };
  }, [result.lcoe_breakdown, curr, colors, lang]);

  const totalRow = useMemo(() => {
    return result.cashflow_schedule.reduce(
      (acc, r) => ({
        served: acc.served + r.served_load_kwh,
        rev: acc.rev + r.gross_revenue_or_savings + r.export_revenue,
        opex: acc.opex + r.om_cost + r.fuel_and_logistics_cost + r.grid_import_cost,
        repl: acc.repl + r.replacement_and_overhaul_cost,
        net: acc.net + r.net_cash_flow,
      }),
      { served: 0, rev: 0, opex: 0, repl: 0, net: 0 },
    );
  }, [result.cashflow_schedule]);

  const elecSchedule = result.electrical_summary?.equipment_schedule;
  const elecCapexPanel =
    fin?.electrical_capex_panel ?? elecSchedule?.electrical_capex_panel ?? 0;
  const elecCapexTrafo =
    fin?.electrical_capex_transformer ?? elecSchedule?.electrical_capex_transformer ?? 0;
  const elecCapexCable =
    fin?.electrical_capex_cable ?? elecSchedule?.electrical_capex_cable ?? 0;
  const totalElecCapex =
    fin?.total_electrical_capex ?? elecSchedule?.total_electrical_capex ?? 0;
  const totalElecOm =
    fin?.total_electrical_om_annual ?? elecSchedule?.total_electrical_om_annual ?? 0;
  const showElectricalFinance = totalElecCapex > 0 || totalElecOm > 0;
  const slug = buildExportFilenameSlug(config.project.project_name);

  function handleExportJson() {
    downloadFile(
      `${config.project.project_name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-hybrid-result.json`,
      JSON.stringify(result, null, 2),
      "application/json",
    );
  }

  function handleExportCashflowCsv() {
    const header = [
      "year",
      "served_load_kwh",
      "pv_generation_kwh",
      "biomass_generation_kwh",
      "diesel_generation_kwh",
      "capex_outflow",
      "gross_revenue_or_savings",
      "om_cost",
      "fuel_and_logistics_cost",
      "replacement_and_overhaul_cost",
      "salvage_inflow",
      "tax_outflow",
      "net_cash_flow",
      "cumulative_cash_flow",
      "pv_factor_pct",
      "bess_soh_pct",
      "curtailed_kwh",
      "co2_avoided_tco2",
    ];
    const projByYear = new Map(yearlyProjection.map((p) => [p.year, p]));
    const rows = result.cashflow_schedule.map((r) => {
      const yp = projByYear.get(r.year);
      return [
        r.year,
        r.served_load_kwh,
        r.pv_generation_kwh,
        r.biomass_generation_kwh,
        r.diesel_generation_kwh ?? 0,
        r.capex_outflow,
        r.gross_revenue_or_savings,
        r.om_cost,
        r.fuel_and_logistics_cost,
        r.replacement_and_overhaul_cost,
        r.salvage_inflow,
        r.tax_outflow,
        r.net_cash_flow,
        r.cumulative_cash_flow,
        yp ? yp.pv_factor_pct : "",
        yp ? yp.bess_soh_pct : "",
        yp ? yp.curtailed_kwh : "",
        yp ? yp.co2_avoided_tco2 : "",
      ].join(",");
    });
    downloadFile("cashflow_schedule.csv", [header.join(","), ...rows].join("\n"), "text/csv;charset=utf-8");
  }

  function handleExportHourlyCsv() {
    if (!hourly) return;
    const header = [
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
      "bess_soc_fraction",
    ];
    const lines = [header.join(",")];
    for (let i = 0; i < hourly.steps_count; i++) {
      lines.push(
        [
          hourly.local_time[i],
          hourly.load_kw[i],
          hourly.pv_generation_kw[i],
          hourly.biomass_generation_kw[i],
          hourly.diesel_generation_kw?.[i] ?? 0,
          hourly.diesel_fuel_liters?.[i] ?? 0,
          hourly.bess_charge_kw[i],
          hourly.bess_discharge_kw[i],
          hourly.grid_import_kw[i],
          hourly.grid_export_kw[i],
          hourly.served_load_kw[i],
          hourly.unmet_load_kw[i],
          hourly.curtailment_kw[i],
          hourly.bess_soc_fraction ? hourly.bess_soc_fraction[i] : "",
        ].join(","),
      );
    }
    downloadFile("hourly_year_1.csv", lines.join("\n"), "text/csv;charset=utf-8");
  }

  function handleExportElectricalBoqCsv() {
    const csv = buildElectricalBoqCsv(result, lang);
    if (!csv) return;
    downloadFile(`${slug}-boq-kelistrikan.csv`, csv, "text/csv;charset=utf-8");
  }

  function handleExportProjectSummaryCsv() {
    const csv = buildProjectSummaryCsv(result, lang);
    downloadFile(`${slug}-ringkasan-proyek.csv`, csv, "text/csv;charset=utf-8");
  }

  return (
    <div id="panel-finance" role="tabpanel" aria-labelledby="tab-finance">
      {pfSummary && <ProjectFinancePanel result={result} curr={curr} lang={lang} />}

      {yearlyProjection.length > 0 && (
        <section className="card" style={{ marginBottom: "1rem" }} aria-labelledby="h-yearly-projection">
          <div className="card-header">
            <div>
              <h2 id="h-yearly-projection">Proyeksi {yearlyProjection.length} Tahun &amp; Degradasi Aset</h2>
              <p className="note">
                Tren produksi PV tahunan, pemulihan SOH BESS pada tahun penggantian, serta ringkasan arus kas dan emisi.
              </p>
            </div>
            <span className="chip tabular-nums">Tahun 1 - {yearlyProjection.length}</span>
          </div>
          <EChart
            option={yearlyPvBessOption}
            height={300}
            ariaLabel="Grafik tren produksi PV dalam MWh dan SOH BESS dalam persen dari Tahun 1 sampai akhir umur proyek."
          />
          <details className="more" style={{ marginTop: "0.75rem" }}>
            <summary>Tabel Proyeksi {yearlyProjection.length} Tahun (Ringkas per Tahun)</summary>
            <div className="tw" tabIndex={0} role="region" aria-label="Tabel proyeksi degradasi dan arus kas 25 tahun">
              <table className="sens-main">
                <caption>Proyeksi teknis, arus kas, dan reduksi emisi tahunan</caption>
                <thead>
                  <tr>
                    <th scope="col">Tahun</th>
                    <th scope="col">Faktor PV</th>
                    <th scope="col">SOH BESS</th>
                    <th scope="col">PV (MWh)</th>
                    <th scope="col">Curtailed (MWh)</th>
                    <th scope="col">Impor Grid (MWh)</th>
                    <th scope="col">RF</th>
                    <th scope="col">Arus Kas Bersih</th>
                    <th scope="col">Kumulatif</th>
                    <th scope="col">CO2 Dihindari (tCO2e)</th>
                  </tr>
                </thead>
                <tbody>
                  {yearlyProjection.map((yrRow) => {
                    const fmt = formatYearlyProjectionRow(yrRow, curr);
                    return (
                      <tr key={yrRow.year}>
                        <th scope="row">{fmt.year}</th>
                        <td className="tabular-nums">{fmt.pvFactorLabel}</td>
                        <td className="tabular-nums">{fmt.bessSohLabel}</td>
                        <td className="tabular-nums">{fmt.pvMwhLabel}</td>
                        <td className="tabular-nums">{fmt.curtailedMwhLabel}</td>
                        <td className="tabular-nums">{fmt.gridImportMwhLabel}</td>
                        <td className="tabular-nums">{fmt.rfPctLabel}</td>
                        <td className="tabular-nums">{fmt.netCashflowLabel}</td>
                        <td className="tabular-nums">{fmt.cumulativeCashflowLabel}</td>
                        <td className="tabular-nums">{fmt.co2AvoidedLabel}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </details>
        </section>
      )}

      <div className="grid-2">
        <div className="chart-card">
          <div className="chart-head">
            <h3>{lang === "en" ? "Annual & Cumulative Cash Flow" : "Arus Kas Tahunan & Kumulatif"}</h3>
            <span className="chip">Juta {curr}</span>
          </div>
          <EChart
            option={cashflowOption}
            height={320}
            ariaLabel="Grafik kombinasi arus kas bersih tahunan dan arus kas kumulatif."
          />
        </div>

        <div className="chart-card">
          <div className="chart-head">
            <h3>{lang === "en" ? "LCOE Cost Breakdown" : "Rincian Biaya LCOE"}</h3>
            <span className="chip">{curr}/kWh</span>
          </div>
          <EChart
            option={lcoeOption}
            height={320}
            ariaLabel="Grafik batang rincian komponen biaya LCOE."
          />
          {result.lcoe_breakdown && (
            <details className="more">
              <summary>{lang === "en" ? "LCOE breakdown table" : "Tabel rincian komponen LCOE (alternatif teks)"}</summary>
              <div className="tw tw-auto" tabIndex={0} role="region" aria-label="Tabel rincian LCOE">
                <table className="sens-main">
                  <caption>Kontribusi biaya LCOE ({curr}/kWh)</caption>
                  <thead>
                    <tr>
                      <th scope="col">Komponen Biaya</th>
                      <th scope="col">Nilai ({curr}/kWh)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(result.lcoe_breakdown).map(([k, v]) => (
                      <tr key={k}>
                        <th scope="row">{k}</th>
                        <td>{formatNumber(v, lang, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </div>
      </div>

      {degradationData.years.length > 0 && (
        <div className="sec chart-card">
          <div className="chart-head">
            <div>
              <h3>{lang === "en" ? "PV & BESS Capacity Degradation Over Project Lifetime" : "Degradasi Kapasitas PV & BESS Sepanjang Umur Proyek"}</h3>
              <p className="note">
                {result.lifetime_summary.multi_year_mode === "scaled_year_1"
                  ? "Catatan jujur: pada mode cepat scaled_year_1, kapasitas BESS Tahun 2 ke atas mengikuti hasil Tahun 1. Jalankan full_hourly di Halaman 7 untuk degradasi BESS tiap jam selama umur proyek."
                  : "Menampilkan penurunan kapasitas efektif tahunan PV dan BESS beserta penanda tahun penggantian."}
              </p>
            </div>
            <span className="chip">% kapasitas awal</span>
          </div>
          <EChart
            option={degradationOption}
            height={280}
            ariaLabel="Grafik degradasi kapasitas efektif PV dan BESS dari Tahun 1 sampai akhir umur proyek."
          />
          <details className="more">
            <summary>{lang === "en" ? "Capacity degradation table" : "Tabel degradasi kapasitas tahunan (alternatif teks)"}</summary>
            <div className="tw" tabIndex={0} role="region" aria-label="Tabel degradasi kapasitas PV dan BESS">
              <table className="sens-main">
                <caption>Kapasitas efektif PV dan BESS per tahun (%)</caption>
                <thead>
                  <tr>
                    <th scope="col">Tahun</th>
                    <th scope="col">PV (%)</th>
                    <th scope="col">BESS (%)</th>
                    <th scope="col">Kejadian Umur</th>
                  </tr>
                </thead>
                <tbody>
                  {degradationData.rows.map((row) => (
                    <tr key={row.year}>
                      <th scope="row">{row.year}</th>
                      <td>{formatNumber(row.pvPct, lang, 1)}</td>
                      <td>{row.bessPct !== null ? formatNumber(row.bessPct, lang, 1) : "-"}</td>
                      <td>{row.eventsLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      )}

      {showElectricalFinance && (
        <div className="sec card">
          <div className="card-header">
            <div>
              <h3>
                {tr(
                  lang,
                  "Electrical System Cost Breakdown (Panels, Transformers, Cables)",
                  "Rincian Biaya Sistem Kelistrikan (Panel, Trafo, Kabel)",
                  "電気設備コスト内訳（盤・変圧器・ケーブル）",
                )}
              </h3>
              <p className="note" style={{ margin: "0.25rem 0 0" }}>
                {tr(
                  lang,
                  "Included in Year 0 CAPEX, annual OPEX, NPV, IRR, payback, and LCOE calculations.",
                  "Sudah terintegrasi ke CAPEX Tahun 0, OPEX tahunan, NPV, IRR, payback, dan LCOE oleh mesin backend.",
                  "0年目CAPEX、年間OPEX、NPV、IRR、回収期間、LCOEに反映済みです。",
                )}
              </p>
            </div>
            <span className="chip tabular-nums">
              {formatCurrency(totalElecCapex, curr, lang)}
            </span>
          </div>
          <div className="kpis">
            <div className="kpi">
              <span>{tr(lang, "Panels & Switchgear", "Panel & Switchgear", "盤・スイッチギア")}</span>
              <b className="tabular-nums">{formatCurrency(elecCapexPanel, curr, lang)}</b>
            </div>
            <div className="kpi">
              <span>{tr(lang, "Transformers", "Transformator", "変圧器")}</span>
              <b className="tabular-nums">{formatCurrency(elecCapexTrafo, curr, lang)}</b>
            </div>
            <div className="kpi">
              <span>{tr(lang, "Feeder Cables", "Kabel Feeder", "ケーブルフィーダ")}</span>
              <b className="tabular-nums">{formatCurrency(elecCapexCable, curr, lang)}</b>
            </div>
            <div className="kpi">
              <span>{tr(lang, "Total Electrical CAPEX", "Total CAPEX Kelistrikan", "電気設備CAPEX合計")}</span>
              <b className="accent tabular-nums">{formatCurrency(totalElecCapex, curr, lang)}</b>
              {fin && fin.gross_capex > 0 && (
                <span className="tabular-nums">
                  {`${formatNumber((totalElecCapex / fin.gross_capex) * 100, lang, 1)}% Gross CAPEX`}
                </span>
              )}
            </div>
            {totalElecOm > 0 && (
              <div className="kpi">
                <span>{tr(lang, "Annual Electrical O&M", "O&M Kelistrikan Tahunan", "年間電気設備O&M")}</span>
                <b className="tabular-nums">{formatCurrency(totalElecOm, curr, lang)}</b>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="sec actions-inline">
        <button type="button" className="btn ghost" onClick={handleExportJson}>
          Ekspor Hasil JSON
        </button>
        <button type="button" className="btn ghost" onClick={handleExportCashflowCsv}>
          Ekspor CSV Arus Kas
        </button>
        {hourly && (
          <button type="button" className="btn ghost" onClick={handleExportHourlyCsv}>
            Ekspor CSV 8.760 Jam
          </button>
        )}
        {result.electrical_summary && (
          <button type="button" className="btn ghost" onClick={handleExportElectricalBoqCsv}>
            {tr(lang, "Export Electrical BoQ (CSV)", "Ekspor BoQ Kelistrikan (CSV)", "電気設備BoQ (CSV)")}
          </button>
        )}
        <button type="button" className="btn ghost" onClick={handleExportProjectSummaryCsv}>
          {tr(lang, "Export Project Summary (CSV)", "Ekspor Ringkasan Proyek (CSV)", "プロジェクト概要 (CSV)")}
        </button>
      </div>

      <div className="sec tw" tabIndex={0} role="region" aria-label="Jadwal arus kas proyek multi-tahun">
        <table>
          <caption>Jadwal arus kas tahunan Tahun 0 sampai {result.lifetime_summary.project_lifetime_years} ({curr})</caption>
          <thead>
            <tr>
              <th scope="col">Tahun</th>
              <th scope="col">Beban Terpasok (kWh)</th>
              <th scope="col">CAPEX ({curr})</th>
              <th scope="col">Pendapatan / Penghematan</th>
              <th scope="col">O&amp;M + Bahan Bakar</th>
              <th scope="col">Penggantian / Overhaul</th>
              <th scope="col">Nilai Sisa</th>
              <th scope="col">Arus Kas Bersih</th>
              <th scope="col">Kumulatif</th>
            </tr>
          </thead>
          <tbody>
            {result.cashflow_schedule.map((r) => {
              const opexFuel = r.om_cost + r.fuel_and_logistics_cost + r.grid_import_cost;
              return (
                <tr key={r.year}>
                  <th scope="row">{r.year}</th>
                  <td>{formatNumber(r.served_load_kwh, lang, 0)}</td>
                  <td>{formatNumber(r.capex_outflow, lang, 0)}</td>
                  <td>{formatNumber(r.gross_revenue_or_savings + r.export_revenue, lang, 0)}</td>
                  <td>{formatNumber(opexFuel, lang, 0)}</td>
                  <td>{formatNumber(r.replacement_and_overhaul_cost, lang, 0)}</td>
                  <td>{formatNumber(r.salvage_inflow, lang, 0)}</td>
                  <td className={r.net_cash_flow >= 0 ? "num-pos" : "num-neg"}>{formatNumber(r.net_cash_flow, lang, 0)}</td>
                  <td className={r.cumulative_cash_flow >= 0 ? "num-pos" : "num-neg"}>{formatNumber(r.cumulative_cash_flow, lang, 0)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              <td>{formatNumber(totalRow.served, lang, 0)}</td>
              <td>{fin ? formatNumber(fin.net_capex, lang, 0) : "-"}</td>
              <td>{formatNumber(totalRow.rev, lang, 0)}</td>
              <td>{formatNumber(totalRow.opex, lang, 0)}</td>
              <td>{formatNumber(totalRow.repl, lang, 0)}</td>
              <td>{fin ? formatNumber(fin.total_salvage_value, lang, 0) : "-"}</td>
              <td className={totalRow.net >= 0 ? "num-pos" : "num-neg"}>{formatNumber(totalRow.net, lang, 0)}</td>
              <td>-</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
