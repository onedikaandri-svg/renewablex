"use client";

import { useMemo } from "react";
import EChart, { getChartThemeColors, type EChartsOption } from "@/components/hybrid/EChart";
import ElectricalResultsSection from "@/components/hybrid/ElectricalResultsSection";
import SystemSchematicSvg from "@/components/hybrid/SystemSchematicSvg";
import type { getActiveComponents } from "@/lib/active-components";
import { formatNumber } from "@/lib/format";
import {
  buildMonthlyDiurnalProfile,
  buildMonthlyGeneratorOperations,
  buildSankeyEnergyData,
} from "@/lib/hybrid-charts";
import { summarizeActiveEmsRuleSet } from "@/lib/hybrid-ems-utils";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";
import { tr, type usePreferences } from "@/lib/preferences";

type DashboardLang = ReturnType<typeof usePreferences>["lang"];
type ChartThemeColors = ReturnType<typeof getChartThemeColors>;
type ActiveComponents = ReturnType<typeof getActiveComponents>;

interface OverviewTabPanelProps {
  config: HybridProjectConfig;
  result: HybridSimulateResponse;
  curr: string;
  lang: DashboardLang;
  colors: ChartThemeColors;
  active: ActiveComponents;
  monthLabels: string[];
  diurnalMonth: number;
  onDiurnalMonthChange: (month: number) => void;
}

export default function OverviewTabPanel({
  config,
  result,
  curr,
  lang,
  colors,
  active,
  monthLabels,
  diurnalMonth,
  onDiurnalMonthChange,
}: OverviewTabPanelProps) {
  const hourly = result.hourly_year_1;

  const monthlyOption = useMemo<EChartsOption>(() => {
    const pv = result.monthly.map((m) => Math.round(m.pv_generation_kwh / 1000));
    const bio = result.monthly.map((m) => Math.round(m.biomass_generation_kwh / 1000));
    const diesel = result.monthly.map((m) => Math.round((m.diesel_generation_kwh ?? 0) / 1000));
    const dis = result.monthly.map((m) => Math.round(m.bess_discharge_kwh / 1000));
    const imp = result.monthly.map((m) => Math.round(m.grid_import_kwh / 1000));
    const load = result.monthly.map((m) => Math.round(m.load_kwh / 1000));

    return {
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      legend: {
        top: 0,
        textStyle: { color: colors.text },
      },
      grid: { left: 48, right: 20, top: 88, bottom: 28 },
      xAxis: {
        type: "category",
        data: monthLabels,
        axisLabel: { color: colors.muted },
        axisLine: { lineStyle: { color: colors.border } },
      },
      yAxis: {
        type: "value",
        name: "MWh",
        nameGap: 8,
        nameTextStyle: { color: colors.muted },
        axisLabel: { color: colors.muted },
        splitLine: { lineStyle: { color: colors.border } },
      },
      series: [
        ...(active.pvSimActive ? [{ name: "PV", type: "bar" as const, stack: "supply", color: colors.pv, data: pv }] : []),
        ...(active.biomassSimActive ? [{ name: "Biomass", type: "bar" as const, stack: "supply", color: colors.biomass, data: bio }] : []),
        ...(active.dieselSimActive ? [{ name: "Diesel", type: "bar" as const, stack: "supply", color: colors.diesel, data: diesel }] : []),
        ...(active.bessSimActive ? [{ name: "BESS Discharge", type: "bar" as const, stack: "supply", color: colors.bess, data: dis }] : []),
        ...(active.gridImport || imp.some((v) => v > 0)
          ? [{ name: "Grid Import", type: "bar" as const, stack: "supply", color: colors.grid, data: imp }]
          : []),
        {
          name: lang === "en" ? "Load" : "Beban",
          type: "line",
          color: colors.load,
          lineStyle: { width: 2.5, type: "dashed" },
          symbol: "circle",
          symbolSize: 5,
          data: load,
        },
      ],
    };
  }, [result.monthly, monthLabels, colors, lang, active]);

  const waterfallOption = useMemo<EChartsOption>(() => {
    const losses = result.pv_loss_breakdown_kwh || {};
    const poa = losses.poa_nominal_kwh ?? result.summary.pv_generation_kwh;
    const steps: Array<{ key: string; label: string; value: number }> = [
      { key: "iam_loss_kwh", label: "IAM", value: losses.iam_loss_kwh ?? 0 },
      { key: "soiling_loss_kwh", label: "Soiling", value: losses.soiling_loss_kwh ?? 0 },
      { key: "snow_loss_kwh", label: "Salju", value: losses.snow_loss_kwh ?? 0 },
      { key: "temperature_loss_kwh", label: lang === "en" ? "Cell Temp" : "Suhu Sel", value: losses.temperature_loss_kwh ?? 0 },
      {
        key: "dc_system_loss_kwh",
        label: lang === "en" ? "DC Losses" : "Rugi DC",
        value:
          losses.dc_system_loss_kwh ??
          (losses.mismatch_loss_kwh ?? 0) +
            (losses.dc_wiring_loss_kwh ?? 0) +
            (losses.shading_loss_kwh ?? 0) +
            (losses.availability_loss_kwh ?? 0) +
            (losses.lid_loss_kwh ?? 0) +
            (losses.degradation_loss_kwh ?? 0),
      },
      { key: "inverter_loss_kwh", label: "Inverter", value: losses.inverter_loss_kwh ?? 0 },
      { key: "clipping_loss_kwh", label: "Clipping", value: losses.clipping_loss_kwh ?? 0 },
    ].filter((s) => s.value > 0.01 || s.key === "temperature_loss_kwh" || s.key === "inverter_loss_kwh");

    const categories: string[] = [lang === "en" ? "Nominal POA" : "POA Nominal"];
    const baseData: number[] = [0];
    const positiveData: Array<number | "-"> = [Math.round(poa / 1000)];
    const lossData: Array<number | "-"> = ["-"];

    let running = poa;
    for (const s of steps) {
      running = Math.max(running - s.value, 0);
      categories.push(s.label);
      baseData.push(Math.round(running / 1000));
      positiveData.push("-");
      lossData.push(Math.round(s.value / 1000));
    }

    categories.push(lang === "en" ? "Net PV AC" : "PV AC Bersih");
    baseData.push(0);
    positiveData.push(Math.round(result.summary.pv_generation_kwh / 1000));
    lossData.push("-");

    return {
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      grid: { left: 48, right: 20, top: 24, bottom: 36 },
      xAxis: {
        type: "category",
        data: categories,
        axisLabel: { color: colors.muted, interval: 0, rotate: 18 },
        axisLine: { lineStyle: { color: colors.border } },
      },
      yAxis: {
        type: "value",
        name: "MWh",
        nameTextStyle: { color: colors.muted },
        axisLabel: { color: colors.muted },
        splitLine: { lineStyle: { color: colors.border } },
      },
      series: [
        {
          name: "Base",
          type: "bar",
          stack: "wf",
          itemStyle: { borderColor: "transparent", color: "transparent" },
          emphasis: { itemStyle: { borderColor: "transparent", color: "transparent" } },
          data: baseData,
        },
        {
          name: lang === "en" ? "Energy (MWh)" : "Energi (MWh)",
          type: "bar",
          stack: "wf",
          color: colors.pv,
          data: positiveData,
        },
        {
          name: lang === "en" ? "Loss (MWh)" : "Rugi (MWh)",
          type: "bar",
          stack: "wf",
          color: colors.unmet,
          data: lossData,
        },
      ],
    };
  }, [result.pv_loss_breakdown_kwh, result.summary.pv_generation_kwh, colors, lang]);

  const sankeyData = useMemo(() => buildSankeyEnergyData(result, lang), [result, lang]);
  const sankeyOption = useMemo<EChartsOption>(() => {
    if (sankeyData.links.length === 0) return {};
    const nodeColorMap: Record<string, string> = {
      "Solar PV": colors.pv,
      Biomass: colors.biomass,
      "Diesel Generator": colors.diesel,
      "Impor Grid": colors.grid,
      "Grid Import": colors.grid,
      "Penyimpanan BESS": colors.bess,
      "BESS Storage": colors.bess,
      "Beban Terpenuhi": colors.load,
      "Served Load": colors.load,
      Curtailment: colors.unmet,
      "Rugi Konversi BESS": colors.muted,
      "BESS Losses": colors.muted,
      "Beban Parasitik": colors.muted,
      "Aux & Parasitic": colors.muted,
      "Ekspor Grid": colors.grid,
      "Grid Export": colors.grid,
      "Bus Pasokan AC": colors.accent,
      "Supply Bus": colors.accent,
      "Distribusi AC": colors.accent,
      "AC Distribution": colors.accent,
    };
    return {
      tooltip: {
        trigger: "item",
        triggerOn: "mousemove",
        formatter: (params: unknown) => {
          const p = params as { dataType?: string; name?: string; value?: number; data?: { source?: string; target?: string; value?: number } };
          if (p.dataType === "edge" && p.data) {
            return `${p.data.source} -> ${p.data.target}<br/><b>${formatNumber(p.data.value ?? 0, lang, 2)} MWh/thn</b>`;
          }
          return `${p.name ?? ""}: <b>${formatNumber(p.value ?? 0, lang, 2)} MWh/thn</b>`;
        },
      },
      series: [
        {
          type: "sankey",
          left: 16,
          right: 120,
          top: 16,
          bottom: 16,
          nodeAlign: "justify",
          emphasis: { focus: "adjacency" },
          lineStyle: { color: "gradient", curveness: 0.45, opacity: 0.45 },
          label: { color: colors.text, fontSize: 11 },
          data: sankeyData.nodes.map((n) => ({
            name: n.name,
            itemStyle: { color: nodeColorMap[n.name] ?? colors.accent },
          })),
          links: sankeyData.links,
        },
      ],
    };
  }, [sankeyData, colors, lang]);

  const diurnalData = useMemo(
    () => (hourly ? buildMonthlyDiurnalProfile(hourly, diurnalMonth) : null),
    [hourly, diurnalMonth],
  );
  const diurnalOption = useMemo<EChartsOption>(() => {
    if (!diurnalData) return {};
    return {
      tooltip: { trigger: "axis" },
      legend: { top: 0, textStyle: { color: colors.text } },
      grid: { left: 52, right: 20, top: 82, bottom: 32 },
      xAxis: {
        type: "category",
        data: diurnalData.hours,
        axisLabel: { color: colors.muted },
        axisLine: { lineStyle: { color: colors.border } },
      },
      yAxis: {
        type: "value",
        name: "kW",
        nameGap: 8,
        nameTextStyle: { color: colors.muted },
        axisLabel: { color: colors.muted },
        splitLine: { lineStyle: { color: colors.border } },
      },
      series: [
        ...(active.pvSimActive
          ? [{
              name: "PV",
              type: "line" as const,
              symbol: "none",
              color: colors.pv,
              areaStyle: { opacity: 0.25 },
              lineStyle: { width: 2 },
              data: diurnalData.pvKw,
            }]
          : []),
        ...(active.biomassSimActive
          ? [{
              name: "Biomass",
              type: "line" as const,
              symbol: "none",
              color: colors.biomass,
              areaStyle: { opacity: 0.2 },
              lineStyle: { width: 2 },
              data: diurnalData.biomassKw,
            }]
          : []),
        ...(active.dieselSimActive
          ? [{
              name: "Diesel",
              type: "line" as const,
              symbol: "none",
              color: colors.diesel,
              areaStyle: { opacity: 0.2 },
              lineStyle: { width: 2 },
              data: diurnalData.dieselKw,
            }]
          : []),
        ...(active.bessSimActive
          ? [
              {
                name: "BESS Discharge",
                type: "line" as const,
                symbol: "none",
                color: colors.bess,
                lineStyle: { width: 2 },
                data: diurnalData.bessDischargeKw,
              },
              {
                name: "BESS Charge",
                type: "line" as const,
                symbol: "none",
                color: colors.bess,
                lineStyle: { width: 1.75, type: "dotted" as const },
                data: diurnalData.bessChargeKw,
              },
            ]
          : []),
        {
          name: "Grid Import",
          type: "line",
          symbol: "none",
          color: colors.grid,
          lineStyle: { width: 1.75 },
          data: diurnalData.gridImportKw,
        },
        {
          name: lang === "en" ? "Load" : "Beban",
          type: "line",
          symbol: "circle",
          symbolSize: 4,
          color: colors.load,
          lineStyle: { width: 2.5, type: "dashed" },
          data: diurnalData.loadKw,
        },
      ],
    };
  }, [diurnalData, colors, lang, active]);

  const generatorOpsData = useMemo(() => buildMonthlyGeneratorOperations(result), [result]);
  const generatorOpsOption = useMemo<EChartsOption>(() => {
    if (!generatorOpsData.hasBiomass && !generatorOpsData.hasDiesel) return {};
    const fuelAxisName =
      generatorOpsData.hasBiomass && generatorOpsData.hasDiesel
        ? lang === "en"
          ? "Fuel (t / L)"
          : "Bahan Bakar (t / L)"
        : generatorOpsData.hasBiomass
          ? lang === "en"
            ? "Biomass (tons)"
            : "Biomassa (ton)"
          : lang === "en"
            ? "Diesel (L)"
            : "Solar (liter)";

    return {
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      legend: { top: 0, textStyle: { color: colors.text } },
      grid: { left: 56, right: 56, top: 82, bottom: 30 },
      xAxis: {
        type: "category",
        data: monthLabels,
        axisLabel: { color: colors.muted },
        axisLine: { lineStyle: { color: colors.border } },
      },
      yAxis: [
        {
          type: "value",
          name: fuelAxisName,
          nameGap: 10,
          nameTextStyle: { color: colors.muted },
          axisLabel: { color: colors.muted },
          splitLine: { lineStyle: { color: colors.border } },
        },
        {
          type: "value",
          name: lang === "en" ? "Operating Hours" : "Jam Operasi",
          nameGap: 10,
          nameTextStyle: { color: colors.muted },
          axisLabel: { color: colors.muted },
          splitLine: { show: false },
        },
      ],
      series: [
        ...(generatorOpsData.hasBiomass
          ? [
              {
                name: lang === "en" ? "Biomass Fuel (tons)" : "Bahan Bakar Biomassa (ton)",
                type: "bar" as const,
                yAxisIndex: 0,
                color: colors.biomass,
                data: generatorOpsData.biomassFuelTons,
              },
            ]
          : []),
        ...(generatorOpsData.hasDiesel
          ? [
              {
                name: lang === "en" ? "Diesel Fuel (liters)" : "Bahan Bakar Solar (liter)",
                type: "bar" as const,
                yAxisIndex: 0,
                color: colors.diesel,
                data: generatorOpsData.dieselFuelLiters,
              },
            ]
          : []),
        ...(generatorOpsData.hasBiomass
          ? [
              {
                name: lang === "en" ? "Biomass Hours (h)" : "Jam Operasi Biomass (jam)",
                type: "line" as const,
                yAxisIndex: 1,
                color: colors.pv,
                lineStyle: { width: 2.5 },
                symbol: "circle",
                symbolSize: 6,
                data: generatorOpsData.biomassHours,
              },
            ]
          : []),
        ...(generatorOpsData.hasDiesel
          ? [
              {
                name: lang === "en" ? "Diesel Hours (h)" : "Jam Operasi Diesel (jam)",
                type: "line" as const,
                yAxisIndex: 1,
                color: colors.bess,
                lineStyle: { width: 2.5, type: "dashed" },
                symbol: "diamond",
                symbolSize: 6,
                data: generatorOpsData.dieselHours,
              },
            ]
          : []),
      ],
    };
  }, [generatorOpsData, monthLabels, colors, lang]);

  const customEmsSummary = useMemo(
    () =>
      (result.dispatch_strategy === "custom_ems" || config.simulation.dispatch_strategy === "custom_ems") &&
      config.simulation.dispatch_params.ems_rules
        ? summarizeActiveEmsRuleSet(config.simulation.dispatch_params.ems_rules, lang)
        : null,
    [result.dispatch_strategy, config.simulation.dispatch_strategy, config.simulation.dispatch_params.ems_rules, lang],
  );

  return (
    <div id="panel-overview" role="tabpanel" aria-labelledby="tab-overview">
      <div className="grid-2">
        <div className="chart-card">
          <div className="chart-head">
            <h3>{lang === "en" ? "Monthly Energy Supply vs Load" : "Energi Bulanan per Sumber vs Beban"}</h3>
            <span className="chip">MWh / {lang === "en" ? "mo" : "bulan"}</span>
          </div>
          <EChart
            option={monthlyOption}
            height={320}
            ariaLabel="Grafik batang bertumpuk energi bulanan PV, Biomass, BESS, dan Grid terhadap beban."
          />
          <details className="more">
            <summary>{lang === "en" ? "Monthly energy table (accessible alternative)" : "Tabel energi bulanan (alternatif teks)"}</summary>
            <div className="tw" tabIndex={0} role="region" aria-label="Tabel ringkasan energi bulanan">
              <table className="sens-main">
                <caption>Energi bulanan Tahun 1 (MWh)</caption>
                <thead>
                  <tr>
                    <th scope="col">Bulan</th>
                    <th scope="col">Beban</th>
                    <th scope="col">PV</th>
                    <th scope="col">Biomass</th>
                    <th scope="col">Diesel</th>
                    <th scope="col">BESS Dis.</th>
                    <th scope="col">Grid Imp.</th>
                    <th scope="col">Unmet</th>
                  </tr>
                </thead>
                <tbody>
                  {result.monthly.map((m) => (
                    <tr key={m.month}>
                      <th scope="row">{monthLabels[m.month - 1] ?? m.month}</th>
                      <td>{formatNumber(m.load_kwh / 1000, lang, 1)}</td>
                      <td>{formatNumber(m.pv_generation_kwh / 1000, lang, 1)}</td>
                      <td>{formatNumber(m.biomass_generation_kwh / 1000, lang, 1)}</td>
                      <td>{formatNumber((m.diesel_generation_kwh ?? 0) / 1000, lang, 1)}</td>
                      <td>{formatNumber(m.bess_discharge_kwh / 1000, lang, 1)}</td>
                      <td>{formatNumber(m.grid_import_kwh / 1000, lang, 1)}</td>
                      <td>{formatNumber(m.unmet_load_kwh / 1000, lang, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>

        <div className="chart-card">
          <div className="chart-head">
            <h3>{lang === "en" ? "PV Loss Waterfall (Year 1)" : "Diagram Rugi PV (Waterfall Tahun 1)"}</h3>
            <span className="chip">MWh</span>
          </div>
          <EChart
            option={waterfallOption}
            height={320}
            ariaLabel="Diagram waterfall rugi PV dari irradiansi POA nominal hingga keluaran AC bersih."
          />
          <details className="more">
            <summary>{lang === "en" ? "PV loss breakdown table" : "Tabel rincian rugi PV (alternatif teks)"}</summary>
            <div className="tw tw-auto" tabIndex={0} role="region" aria-label="Tabel rincian rugi PV">
              <table className="sens-main">
                <caption>Rincian konversi energi PV Tahun 1 (MWh)</caption>
                <thead>
                  <tr>
                    <th scope="col">Tahap</th>
                    <th scope="col">Energi (MWh)</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(result.pv_loss_breakdown_kwh || {}).map(([k, v]) => (
                    <tr key={k}>
                      <th scope="row">{k}</th>
                      <td>{formatNumber(v / 1000, lang, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      </div>

      <div className="sec chart-card">
        <div className="chart-head">
          <h3>{lang === "en" ? "Annual Energy Flow Diagram (Sankey, Year 1)" : "Diagram Aliran Energi Tahunan (Sankey Tahun 1)"}</h3>
          <span className="chip">{lang === "en" ? "MWh/yr" : "MWh/thn"}</span>
        </div>
        {sankeyData.links.length === 0 ? (
          <div className="state">
            <p>{lang === "en" ? "No energy flow data available." : "Belum ada data aliran energi untuk ditampilkan."}</p>
          </div>
        ) : (
          <>
            <EChart
              option={sankeyOption}
              height={300}
              ariaLabel="Diagram Sankey aliran energi Tahun 1 dari pembangkit menuju BESS, beban terpenuhi, ekspor, dan rugi konversi."
            />
            <details className="more">
              <summary>{lang === "en" ? "Energy flow table (accessible alternative)" : "Tabel aliran energi Sankey (alternatif teks)"}</summary>
              <div className="tw tw-auto" tabIndex={0} role="region" aria-label="Tabel aliran energi Sankey">
                <table className="sens-main">
                  <caption>Aliran energi tahunan antar simpul sistem (MWh/thn)</caption>
                  <thead>
                    <tr>
                      <th scope="col">Dari</th>
                      <th scope="col">Menuju</th>
                      <th scope="col">Energi (MWh/thn)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sankeyData.rows.map((r, i) => (
                      <tr key={`${r.source}-${r.target}-${i}`}>
                        <th scope="row">{r.source}</th>
                        <td>{r.target}</td>
                        <td>{formatNumber(r.mwh, lang, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </div>

      <div className="sec grid-2">
        <div className="chart-card">
          <div className="chart-head">
            <div>
              <h3>{lang === "en" ? "Average Daily Profile by Month (24 Hours)" : "Profil Harian Rata-rata per Bulan (24 Jam)"}</h3>
              <p className="note">
                {diurnalMonth === 0
                  ? lang === "en"
                    ? "24-hour mean power profile across all 365 days (kW)"
                    : "Rata-rata daya per jam sepanjang 365 hari Tahun 1 (kW)"
                  : `${lang === "en" ? "24-hour mean power profile for" : "Rata-rata daya per jam untuk bulan"} ${monthLabels[diurnalMonth - 1]} (kW)`}
              </p>
            </div>
            <div className="actions-inline">
              <label htmlFor="diurnal-month-select" className="note" style={{ margin: 0 }}>
                {lang === "en" ? "Period:" : "Periode:"}
              </label>
              <select
                id="diurnal-month-select"
                value={diurnalMonth}
                onChange={(e) => onDiurnalMonthChange(Number(e.target.value))}
                aria-label={lang === "en" ? "Select month for daily average profile" : "Pilih bulan untuk profil harian rata-rata"}
                style={{ width: "auto", minWidth: "140px", padding: "0.35rem 0.6rem" }}
              >
                <option value={0}>{lang === "en" ? "Full Year" : "Setahun Penuh"}</option>
                {monthLabels.map((mName, idx) => (
                  <option key={mName} value={idx + 1}>
                    {mName}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {!hourly || !diurnalData ? (
            <div className="state">
              <p>
                {lang === "en"
                  ? "Hourly time series is not cached in this browser. Re-run simulation on Step 7 to view the 24-hour diurnal profile."
                  : "Deret waktu per jam tidak tersimpan di cache browser ini. Jalankan ulang simulasi di Halaman 7 untuk melihat profil harian rata-rata 24 jam."}
              </p>
            </div>
          ) : (
            <>
              <EChart
                option={diurnalOption}
                height={310}
                ariaLabel="Grafik profil harian rata-rata 24 jam untuk beban, PV, Biomass, Diesel, BESS, dan Grid."
              />
              <details className="more">
                <summary>
                  {lang === "en"
                    ? "24-hour diurnal profile table (accessible alternative)"
                    : "Tabel profil harian rata-rata 24 jam (alternatif teks)"}
                </summary>
                <div className="tw" tabIndex={0} role="region" aria-label="Tabel profil harian rata-rata 24 jam">
                  <table className="sens-main">
                    <caption>
                      Profil daya rata-rata 24 jam ({diurnalMonth === 0 ? "Setahun Penuh" : monthLabels[diurnalMonth - 1]}, kW)
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Jam</th>
                        <th scope="col">Beban</th>
                        <th scope="col">PV</th>
                        <th scope="col">Biomass</th>
                        <th scope="col">Diesel</th>
                        <th scope="col">BESS Chg.</th>
                        <th scope="col">BESS Dis.</th>
                        <th scope="col">Grid Imp.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {diurnalData.rows.map((r) => (
                        <tr key={r.hourLabel}>
                          <th scope="row" className="tabular-nums">{r.hourLabel}</th>
                          <td className="tabular-nums">{formatNumber(r.loadKw, lang, 2)}</td>
                          <td className="tabular-nums">{formatNumber(r.pvKw, lang, 2)}</td>
                          <td className="tabular-nums">{formatNumber(r.biomassKw, lang, 2)}</td>
                          <td className="tabular-nums">{formatNumber(r.dieselKw, lang, 2)}</td>
                          <td className="tabular-nums">{formatNumber(r.bessChargeKw, lang, 2)}</td>
                          <td className="tabular-nums">{formatNumber(r.bessDischargeKw, lang, 2)}</td>
                          <td className="tabular-nums">{formatNumber(r.gridImportKw, lang, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
        </div>

        <div className="chart-card">
          <div className="chart-head">
            <div>
              <h3>
                {lang === "en"
                  ? "Monthly Generator Fuel Consumption & Operating Hours"
                  : "Konsumsi Bahan Bakar & Jam Operasi Generator Bulanan"}
              </h3>
              <p className="note">
                {lang === "en"
                  ? "Monthly fuel usage (bars) and operating hours (lines) for Biomass and Diesel generators"
                  : "Pemakaian bahan bakar bulanan (batang) dan jam operasi aktif (garis) untuk Biomass serta Diesel"}
              </p>
            </div>
            <span className="chip">{lang === "en" ? "Fuel & Hours" : "Bahan Bakar & Jam"}</span>
          </div>
          {!generatorOpsData.hasBiomass && !generatorOpsData.hasDiesel ? (
            <div className="state">
              <p>
                {lang === "en"
                  ? "Biomass and Diesel Generator components are not enabled in this configuration."
                  : "Komponen Biomass dan Diesel Generator tidak diaktifkan pada konfigurasi ini."}
              </p>
            </div>
          ) : (
            <>
              <EChart
                option={generatorOpsOption}
                height={310}
                ariaLabel="Grafik sumbu ganda konsumsi bahan bakar bulanan dan jam operasi generator Biomass serta Diesel."
              />
              <details className="more">
                <summary>
                  {lang === "en"
                    ? "Monthly generator operations table (accessible alternative)"
                    : "Tabel operasi & bahan bakar generator bulanan (alternatif teks)"}
                </summary>
                <div className="tw" tabIndex={0} role="region" aria-label="Tabel operasi dan bahan bakar generator bulanan">
                  <table className="sens-main">
                    <caption>Rincian jam operasi dan konsumsi bahan bakar generator Tahun 1</caption>
                    <thead>
                      <tr>
                        <th scope="col">Bulan</th>
                        <th scope="col">Jam Biomass</th>
                        <th scope="col">Biomassa (ton)</th>
                        <th scope="col">Prod. Biomass (MWh)</th>
                        <th scope="col">Jam Diesel</th>
                        <th scope="col">Solar (liter)</th>
                        <th scope="col">Prod. Diesel (MWh)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {generatorOpsData.rows.map((r) => (
                        <tr key={r.month}>
                          <th scope="row">{monthLabels[r.month - 1] ?? r.month}</th>
                          <td className="tabular-nums">{formatNumber(r.biomassHours, lang, 1)}</td>
                          <td className="tabular-nums">{formatNumber(r.biomassFuelTons, lang, 2)}</td>
                          <td className="tabular-nums">{formatNumber(r.biomassGenerationMwh, lang, 2)}</td>
                          <td className="tabular-nums">{formatNumber(r.dieselHours, lang, 1)}</td>
                          <td className="tabular-nums">{formatNumber(r.dieselFuelLiters, lang, 1)}</td>
                          <td className="tabular-nums">{formatNumber(r.dieselGenerationMwh, lang, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th scope="row">Total</th>
                        <td className="tabular-nums">{formatNumber(generatorOpsData.totals.biomassHours, lang, 1)}</td>
                        <td className="tabular-nums">{formatNumber(generatorOpsData.totals.biomassFuelTons, lang, 2)}</td>
                        <td className="tabular-nums">{formatNumber(generatorOpsData.totals.biomassGenerationMwh, lang, 2)}</td>
                        <td className="tabular-nums">{formatNumber(generatorOpsData.totals.dieselHours, lang, 1)}</td>
                        <td className="tabular-nums">{formatNumber(generatorOpsData.totals.dieselFuelLiters, lang, 1)}</td>
                        <td className="tabular-nums">{formatNumber(generatorOpsData.totals.dieselGenerationMwh, lang, 2)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </details>
            </>
          )}
        </div>
      </div>

      <div className="sec grid-2">
        <SystemSchematicSvg config={config} result={result} />

        <div className="card">
          <div className="card-header">
            <h3>{lang === "en" ? "Technical & Component Summary (Year 1)" : "Ringkasan Teknis & Komponen (Tahun 1)"}</h3>
            <span className="chip">{result.lifetime_summary.multi_year_mode}</span>
          </div>
          <div className="grid-2">
            <div>
              <p className="note"><strong>Total Beban:</strong> <span className="tabular-nums">{formatNumber(result.summary.total_load_kwh / 1000, lang, 1)} MWh</span></p>
              <p className="note"><strong>Produksi PV:</strong> <span className="tabular-nums">{formatNumber(result.summary.pv_generation_kwh / 1000, lang, 1)} MWh</span></p>
              <p className="note"><strong>Yield Spesifik PV:</strong> <span className="tabular-nums">{formatNumber(result.summary.pv_specific_yield_kwh_per_kwp, lang, 0)} kWh/kWp</span></p>
              <p className="note"><strong>Curtailment:</strong> <span className="tabular-nums">{formatNumber(result.summary.curtailment_kwh / 1000, lang, 1)} MWh</span></p>
              <p className="note"><strong>Galat Neraca Maks:</strong> <span className="tabular-nums">{result.summary.max_balance_error_kw.toExponential(2)} kW</span></p>
            </div>
            <div>
              {result.bess_summary ? (
                <>
                  <p className="note"><strong>BESS Charge / Discharge:</strong> <span className="tabular-nums">{formatNumber(result.bess_summary.total_charge_kwh / 1000, lang, 1)} / {formatNumber(result.bess_summary.total_discharge_kwh / 1000, lang, 1)} MWh</span></p>
                  <p className="note"><strong>Siklus BESS (EFC):</strong> <span className="tabular-nums">{formatNumber(result.bess_summary.equivalent_full_cycles, lang, 1)} siklus</span></p>
                </>
              ) : (
                <p className="note"><strong>BESS:</strong> Tidak diaktifkan</p>
              )}
              {result.biomass_summary ? (
                <>
                  <p className="note"><strong>Produksi Biomass:</strong> <span className="tabular-nums">{formatNumber(result.biomass_summary.total_generation_kwh / 1000, lang, 1)} MWh</span></p>
                  <p className="note"><strong>Jam Operasi / Start:</strong> <span className="tabular-nums">{formatNumber(result.biomass_summary.total_operating_hours, lang, 0)} jam / {result.biomass_summary.startup_count}x</span></p>
                  <p className="note"><strong>Konsumsi Bahan Bakar:</strong> <span className="tabular-nums">{formatNumber(result.biomass_summary.total_fuel_tons, lang, 1)} ton</span></p>
                </>
              ) : (
                <p className="note"><strong>Biomass:</strong> Tidak diaktifkan</p>
              )}
              {result.diesel_summary ? (
                <>
                  <p className="note"><strong>Produksi Diesel (Non-Terbarukan):</strong> <span className="tabular-nums">{formatNumber(result.diesel_summary.total_generation_kwh / 1000, lang, 1)} MWh</span></p>
                  <p className="note"><strong>Jam Operasi / Start Diesel:</strong> <span className="tabular-nums">{formatNumber(result.diesel_summary.total_operating_hours, lang, 0)} jam / {result.diesel_summary.startup_count}x</span></p>
                  <p className="note"><strong>Konsumsi Solar / Emisi:</strong> <span className="tabular-nums">{formatNumber(result.diesel_summary.total_fuel_liters, lang, 0)} L / {formatNumber(result.diesel_summary.total_co2e_kg / 1000, lang, 1)} tCO2e</span></p>
                </>
              ) : (
                <p className="note"><strong>Diesel Generator:</strong> Tidak diaktifkan</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {customEmsSummary && (
        <div className="sec card">
          <div className="card-header">
            <h3>
              {tr(
                lang,
                `Active Custom Supervisory EMS Rules (${customEmsSummary.name})`,
                `Ringkasan Aturan Supervisory EMS Kustom Aktif (${customEmsSummary.name})`,
                `有効なカスタム監視EMSルール (${customEmsSummary.name})`,
              )}
            </h3>
            <span className="chip tabular-nums">
              v{customEmsSummary.schemaVersion} ({customEmsSummary.enabledCount}/{customEmsSummary.totalCount}{" "}
              {tr(lang, "active", "aktif", "有効")})
            </span>
          </div>
          {customEmsSummary.paramsSummary.length > 0 && (
            <p className="note tabular-nums" style={{ marginBottom: "0.5rem" }}>
              <strong>{tr(lang, "Thresholds:", "Ambang Parameter:", "設定閾値:")}</strong>{" "}
              {customEmsSummary.paramsSummary.map((p) => `${p.label} = ${p.valueText}`).join(" | ")}
            </p>
          )}
          <div className="tw" tabIndex={0} role="region" aria-label={tr(lang, "Active Custom EMS Rules Summary", "Ringkasan aturan EMS kustom aktif", "有効なカスタムEMSルール一覧")}>
            <table className="sens-main">
              <thead>
                <tr>
                  <th scope="col">{tr(lang, "Priority", "Prioritas", "優先度")}</th>
                  <th scope="col">{tr(lang, "Rule ID", "ID Aturan", "ルールID")}</th>
                  <th scope="col">{tr(lang, "Status", "Status", "状態")}</th>
                  <th scope="col">{tr(lang, "Condition", "Syarat Kondisi", "発動条件")}</th>
                  <th scope="col">{tr(lang, "Action", "Keputusan Aksi", "アクション")}</th>
                </tr>
              </thead>
              <tbody>
                {customEmsSummary.rows.map((row) => (
                  <tr key={row.id}>
                    <td className="tabular-nums">{row.priority}</td>
                    <th scope="row"><code>{row.id}</code></th>
                    <td>
                      {row.enabled
                        ? tr(lang, "Enabled", "Aktif", "有効")
                        : tr(lang, "Disabled", "Nonaktif", "無効")}
                    </td>
                    <td style={{ textAlign: "left" }}>{row.conditionText}</td>
                    <td style={{ textAlign: "left" }}><strong>{row.actionText}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {result.electrical_summary && (
        <ElectricalResultsSection
          result={result}
          curr={curr}
          projectName={config.project.project_name}
        />
      )}
    </div>
  );
}
