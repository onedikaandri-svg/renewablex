import { getChartThemeColors, type EChartsOption } from "@/components/hybrid/EChart";
import { getActiveComponents } from "@/lib/active-components";
import { formatCompactCurrency, formatCurrency, formatNumber } from "@/lib/format";
import {
  buildDegradationSeries,
  buildDurationCurveSeries,
  buildMonthlyDiurnalProfile,
  buildMonthlyGeneratorOperations,
} from "@/lib/hybrid-charts";
import type {
  HybridProjectConfig,
  HybridSensitivityResponse,
  HybridSimulateResponse,
  HybridSweepResult,
} from "@/lib/hybrid-types";
import { tr, type LangCode } from "@/lib/preferences";

export type ReportEdition = "client" | "internal";

export interface ReportCapabilities {
  hasPv: boolean;
  hasBess: boolean;
  hasBiomass: boolean;
  hasDiesel: boolean;
  hasHourly: boolean;
  hasAudit: boolean;
  hasElectrical: boolean;
  hasTariffBreakdown: boolean;
  hasProjectFinance: boolean;
  hasSweep: boolean;
  hasSensitivity: boolean;
  hasLifetimeYearly: boolean;
}

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

const SENSITIVITY_VAR_LABELS: Record<string, { id: string; en: string }> = {
  capex: { id: "Total CAPEX", en: "Total CAPEX" },
  discount_rate: { id: "WACC / Diskonto", en: "Discount Rate (WACC)" },
  electricity_tariff: { id: "Tarif Listrik", en: "Electricity Tariff" },
  biomass_fuel_price: { id: "Harga Bahan Bakar Biomass", en: "Biomass Fuel Price" },
  diesel_fuel_price: { id: "Harga Solar (Diesel)", en: "Diesel Fuel Price" },
  load_growth: { id: "Pertumbuhan Beban", en: "Load Growth" },
};

const LCOE_COMPONENT_LABELS: Record<string, { id: string; en: string }> = {
  pv_capex: { id: "CAPEX PV", en: "PV CAPEX" },
  bess_capex_and_replacement: { id: "CAPEX & Ganti BESS", en: "BESS CAPEX & Repl." },
  biomass_capex: { id: "CAPEX Biomass", en: "Biomass CAPEX" },
  diesel_capex: { id: "CAPEX Diesel", en: "Diesel CAPEX" },
  electrical_capex: { id: "CAPEX Kelistrikan", en: "Electrical CAPEX" },
  om_and_fuel: { id: "O&M + Bahan Bakar", en: "O&M & Fuel" },
  grid_import: { id: "Impor Grid", en: "Grid Import" },
  replacement: { id: "Penggantian Aset", en: "Replacements" },
  tax_and_other: { id: "Pajak & Lainnya", en: "Tax & Other" },
};

export function getReportCapabilities(
  project: HybridProjectConfig,
  result: HybridSimulateResponse,
  sweepResult: HybridSweepResult | null,
  sensitivityResult: HybridSensitivityResponse | null,
): ReportCapabilities {
  const active = getActiveComponents(project);
  return {
    hasPv: active.pvSimActive && result.summary.pv_generation_kwh > 0,
    hasBess: active.bessSimActive && result.bess_summary !== null,
    hasBiomass: active.biomassSimActive && result.biomass_summary !== null,
    hasDiesel: active.dieselSimActive && (result.diesel_summary?.total_generation_kwh ?? 0) > 0,
    hasHourly: Boolean(result.hourly_year_1 && result.hourly_year_1.steps_count > 0),
    hasAudit: Boolean(result.energy_audit && result.energy_audit.sankey?.links?.length > 0),
    hasElectrical: Boolean(result.electrical_summary && result.electrical_summary.equipment_schedule),
    hasTariffBreakdown: Boolean(result.tariff_breakdown),
    hasProjectFinance: Boolean(result.project_finance_summary),
    hasSweep: Boolean(sweepResult && sweepResult.combinations.length > 0),
    hasSensitivity: Boolean(sensitivityResult && sensitivityResult.variables.length > 0),
    hasLifetimeYearly: Boolean(result.lifetime_summary?.yearly && result.lifetime_summary.yearly.length > 0),
  };
}

export function buildMonthlyEnergyBarOption(
  result: HybridSimulateResponse,
  lang: LangCode,
): EChartsOption {
  const colors = getChartThemeColors("light");
  const months = result.monthly.map((m) => MONTH_LABELS[m.month - 1] ?? `B${m.month}`);
  const toMwh = (v: number) => Math.round((v / 1000) * 10) / 10;

  const pvData = result.monthly.map((m) => toMwh(m.pv_generation_kwh));
  const bioData = result.monthly.map((m) => toMwh(m.biomass_generation_kwh));
  const dieselData = result.monthly.map((m) => toMwh(m.diesel_generation_kwh ?? 0));
  const bessData = result.monthly.map((m) => toMwh(m.bess_discharge_kwh));
  const gridData = result.monthly.map((m) => toMwh(m.grid_import_kwh));
  const loadData = result.monthly.map((m) => toMwh(m.load_kwh));

  const series: Array<Record<string, unknown>> = [];
  if (pvData.some((v) => v > 0)) {
    series.push({ name: "Solar PV", type: "bar", stack: "supply", color: colors.pv, data: pvData });
  }
  if (bioData.some((v) => v > 0)) {
    series.push({ name: "Biomass", type: "bar", stack: "supply", color: colors.biomass, data: bioData });
  }
  if (dieselData.some((v) => v > 0)) {
    series.push({ name: "Diesel", type: "bar", stack: "supply", color: colors.diesel, data: dieselData });
  }
  if (bessData.some((v) => v > 0)) {
    series.push({ name: tr(lang, "BESS Discharge", "Discharge BESS", "BESS放電"), type: "bar", stack: "supply", color: colors.bess, data: bessData });
  }
  if (gridData.some((v) => v > 0)) {
    series.push({ name: tr(lang, "Grid Import", "Impor Grid", "系統買電"), type: "bar", stack: "supply", color: colors.grid, data: gridData });
  }
  series.push({
    name: tr(lang, "Load Demand", "Kebutuhan Beban", "負荷需要"),
    type: "line",
    symbol: "circle",
    symbolSize: 5,
    color: colors.load,
    lineStyle: { width: 2 },
    data: loadData,
  });

  return {
    animation: false,
    backgroundColor: "#FFFFFF",
    legend: { top: 4, textStyle: { color: colors.text, fontSize: 11 } },
    grid: { left: 52, right: 18, top: 42, bottom: 28 },
    xAxis: {
      type: "category",
      data: months,
      axisLabel: { color: colors.muted, fontSize: 11 },
      axisLine: { lineStyle: { color: colors.border } },
    },
    yAxis: {
      type: "value",
      name: "MWh",
      nameTextStyle: { color: colors.muted, fontSize: 11 },
      axisLabel: { color: colors.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: colors.border } },
    },
    series,
  };
}

export function buildPvLossWaterfallOption(
  result: HybridSimulateResponse,
  lang: LangCode,
): EChartsOption | null {
  if (result.summary.pv_generation_kwh <= 0) return null;
  const losses = result.pv_loss_breakdown_kwh || {};
  const poa = losses.poa_nominal_kwh ?? 0;
  if (poa <= 0) return null;

  const colors = getChartThemeColors("light");
  const steps = [
    { key: "iam_loss_kwh", label: "IAM", value: losses.iam_loss_kwh ?? 0 },
    { key: "soiling_loss_kwh", label: "Soiling", value: losses.soiling_loss_kwh ?? 0 },
    { key: "temperature_loss_kwh", label: tr(lang, "Cell Temp", "Suhu Sel", "温度損失"), value: losses.temperature_loss_kwh ?? 0 },
    {
      key: "dc_system_loss_kwh",
      label: tr(lang, "DC Losses", "Rugi DC", "DC損失"),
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
  ].filter((s) => s.value > 0.01);

  const categories: string[] = [tr(lang, "Nominal POA", "POA Nominal", "公称POA")];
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

  categories.push(tr(lang, "Net PV AC", "PV AC Bersih", "正味PV AC"));
  baseData.push(0);
  positiveData.push(Math.round(result.summary.pv_generation_kwh / 1000));
  lossData.push("-");

  return {
    animation: false,
    backgroundColor: "#FFFFFF",
    legend: { top: 4, data: [tr(lang, "Energy (MWh)", "Energi (MWh)", "電力量 (MWh)"), tr(lang, "Loss (MWh)", "Rugi (MWh)", "損失 (MWh)")], textStyle: { color: colors.text, fontSize: 11 } },
    grid: { left: 52, right: 18, top: 38, bottom: 38 },
    xAxis: {
      type: "category",
      data: categories,
      axisLabel: { color: colors.muted, interval: 0, rotate: 15, fontSize: 10 },
      axisLine: { lineStyle: { color: colors.border } },
    },
    yAxis: {
      type: "value",
      name: "MWh",
      nameTextStyle: { color: colors.muted, fontSize: 11 },
      axisLabel: { color: colors.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: colors.border } },
    },
    series: [
      {
        name: "Base",
        type: "bar",
        stack: "wf",
        itemStyle: { borderColor: "transparent", color: "transparent" },
        data: baseData,
      },
      {
        name: tr(lang, "Energy (MWh)", "Energi (MWh)", "電力量 (MWh)"),
        type: "bar",
        stack: "wf",
        color: colors.pv,
        data: positiveData,
      },
      {
        name: tr(lang, "Loss (MWh)", "Rugi (MWh)", "損失 (MWh)"),
        type: "bar",
        stack: "wf",
        color: colors.unmet,
        data: lossData,
      },
    ],
  };
}

export function buildDiurnalProfileOption(
  result: HybridSimulateResponse,
  lang: LangCode,
): EChartsOption | null {
  if (!result.hourly_year_1) return null;
  const diurnal = buildMonthlyDiurnalProfile(result.hourly_year_1, 0);
  const colors = getChartThemeColors("light");
  const bessNetKw = diurnal.bessDischargeKw.map((dis, i) => Math.round((dis - (diurnal.bessChargeKw[i] ?? 0)) * 10) / 10);

  const series: Array<Record<string, unknown>> = [
    { name: tr(lang, "Load", "Beban", "負荷"), type: "line", symbol: "none", color: colors.load, lineStyle: { width: 2.2 }, data: diurnal.loadKw },
  ];
  if (diurnal.pvKw.some((v) => v > 0)) {
    series.push({ name: "PV", type: "line", symbol: "none", color: colors.pv, lineStyle: { width: 2 }, data: diurnal.pvKw });
  }
  if (diurnal.biomassKw.some((v) => v > 0)) {
    series.push({ name: "Biomass", type: "line", symbol: "none", color: colors.biomass, lineStyle: { width: 2 }, data: diurnal.biomassKw });
  }
  if (diurnal.dieselKw.some((v) => v > 0)) {
    series.push({ name: "Diesel", type: "line", symbol: "none", color: colors.diesel, lineStyle: { width: 2 }, data: diurnal.dieselKw });
  }
  if (bessNetKw.some((v) => Math.abs(v) > 0.1)) {
    series.push({ name: tr(lang, "BESS Net", "BESS Netto", "BESS正味"), type: "line", symbol: "none", color: colors.bess, lineStyle: { width: 1.8, type: "dashed" }, data: bessNetKw });
  }
  if (diurnal.gridImportKw.some((v) => v > 0)) {
    series.push({ name: tr(lang, "Grid Import", "Impor Grid", "系統買電"), type: "line", symbol: "none", color: colors.grid, lineStyle: { width: 1.8 }, data: diurnal.gridImportKw });
  }

  return {
    animation: false,
    backgroundColor: "#FFFFFF",
    legend: { top: 4, textStyle: { color: colors.text, fontSize: 11 } },
    grid: { left: 54, right: 18, top: 42, bottom: 32 },
    xAxis: {
      type: "category",
      data: diurnal.hours,
      axisLabel: { color: colors.muted, interval: 2, fontSize: 10 },
      axisLine: { lineStyle: { color: colors.border } },
    },
    yAxis: {
      type: "value",
      name: "kW",
      nameTextStyle: { color: colors.muted, fontSize: 11 },
      axisLabel: { color: colors.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: colors.border } },
    },
    series,
  };
}

export function buildDurationCurveOption(
  result: HybridSimulateResponse,
  lang: LangCode,
): EChartsOption | null {
  if (!result.hourly_year_1) return null;
  const dur = buildDurationCurveSeries(result.hourly_year_1, 200);
  const colors = getChartThemeColors("light");

  const series: Array<Record<string, unknown>> = [
    { name: tr(lang, "Load (kW)", "Beban (kW)", "負荷 (kW)"), type: "line", symbol: "none", color: colors.load, lineStyle: { width: 2, type: "dashed" }, data: dur.loadKw },
    { name: tr(lang, "Served Load", "Beban Terpenuhi", "供給済負荷"), type: "line", symbol: "none", color: colors.grid, lineStyle: { width: 2 }, data: dur.servedKw },
  ];
  if (dur.pvKw.some((v) => v > 0)) {
    series.push({ name: "PV", type: "line", symbol: "none", color: colors.pv, lineStyle: { width: 2 }, data: dur.pvKw });
  }
  if (dur.biomassKw.some((v) => v > 0)) {
    series.push({ name: "Biomass", type: "line", symbol: "none", color: colors.biomass, lineStyle: { width: 2 }, data: dur.biomassKw });
  }
  if (dur.dieselKw.some((v) => v > 0)) {
    series.push({ name: "Diesel", type: "line", symbol: "none", color: colors.diesel, lineStyle: { width: 2 }, data: dur.dieselKw });
  }

  return {
    animation: false,
    backgroundColor: "#FFFFFF",
    legend: { top: 4, textStyle: { color: colors.text, fontSize: 11 } },
    grid: { left: 54, right: 18, top: 42, bottom: 36 },
    xAxis: {
      type: "category",
      data: dur.percentLabels,
      name: tr(lang, "Time Exceeded (%)", "Durasi Terlampaui (% jam/thn)", "超過時間率 (%)"),
      nameLocation: "middle",
      nameGap: 22,
      nameTextStyle: { color: colors.muted, fontSize: 10 },
      axisLabel: { color: colors.muted, interval: Math.max(1, Math.floor(dur.percentLabels.length / 6)), fontSize: 10 },
      axisLine: { lineStyle: { color: colors.border } },
    },
    yAxis: {
      type: "value",
      name: "kW",
      nameTextStyle: { color: colors.muted, fontSize: 11 },
      axisLabel: { color: colors.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: colors.border } },
    },
    series,
  };
}

export function buildSampleDispatchOption(
  result: HybridSimulateResponse,
  lang: LangCode,
): EChartsOption | null {
  const hourly = result.hourly_year_1;
  if (!hourly || hourly.steps_count === 0) return null;
  const colors = getChartThemeColors("light");

  // Ambil sampel 7 hari (168 jam) mulai hari ke-15 agar mewakili operasi khas.
  const startIdx = hourly.steps_count >= 504 ? 14 * 24 : 0;
  const endIdx = Math.min(hourly.steps_count, startIdx + 168);
  const labels: string[] = [];
  const load: number[] = [];
  const pv: number[] = [];
  const bio: number[] = [];
  const diesel: number[] = [];
  const bessDis: number[] = [];
  const gridImp: number[] = [];

  for (let i = startIdx; i < endIdx; i++) {
    const dayNum = Math.floor(i / 24) + 1;
    const hr = i % 24;
    labels.push(`H${dayNum} ${String(hr).padStart(2, "0")}:00`);
    load.push(Math.round(hourly.load_kw[i] * 10) / 10);
    pv.push(Math.round(hourly.pv_generation_kw[i] * 10) / 10);
    bio.push(Math.round(hourly.biomass_generation_kw[i] * 10) / 10);
    diesel.push(Math.round((hourly.diesel_generation_kw?.[i] ?? 0) * 10) / 10);
    bessDis.push(Math.round(hourly.bess_discharge_kw[i] * 10) / 10);
    gridImp.push(Math.round(hourly.grid_import_kw[i] * 10) / 10);
  }

  const series: Array<Record<string, unknown>> = [];
  if (pv.some((v) => v > 0)) {
    series.push({ name: "PV", type: "line", stack: "gen", areaStyle: { opacity: 0.45 }, symbol: "none", color: colors.pv, data: pv });
  }
  if (bio.some((v) => v > 0)) {
    series.push({ name: "Biomass", type: "line", stack: "gen", areaStyle: { opacity: 0.45 }, symbol: "none", color: colors.biomass, data: bio });
  }
  if (diesel.some((v) => v > 0)) {
    series.push({ name: "Diesel", type: "line", stack: "gen", areaStyle: { opacity: 0.45 }, symbol: "none", color: colors.diesel, data: diesel });
  }
  if (bessDis.some((v) => v > 0)) {
    series.push({ name: tr(lang, "BESS Discharge", "Discharge BESS", "BESS放電"), type: "line", stack: "gen", areaStyle: { opacity: 0.45 }, symbol: "none", color: colors.bess, data: bessDis });
  }
  if (gridImp.some((v) => v > 0)) {
    series.push({ name: tr(lang, "Grid Import", "Impor Grid", "系統買電"), type: "line", stack: "gen", areaStyle: { opacity: 0.35 }, symbol: "none", color: colors.grid, data: gridImp });
  }
  series.push({ name: tr(lang, "Load", "Beban", "負荷"), type: "line", symbol: "none", color: colors.load, lineStyle: { width: 2 }, data: load });

  return {
    animation: false,
    backgroundColor: "#FFFFFF",
    legend: { top: 4, textStyle: { color: colors.text, fontSize: 11 } },
    grid: { left: 54, right: 18, top: 42, bottom: 28 },
    xAxis: {
      type: "category",
      data: labels,
      axisLabel: { color: colors.muted, interval: 23, fontSize: 10 },
      axisLine: { lineStyle: { color: colors.border } },
    },
    yAxis: {
      type: "value",
      name: "kW",
      nameTextStyle: { color: colors.muted, fontSize: 11 },
      axisLabel: { color: colors.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: colors.border } },
    },
    series,
  };
}

export function buildSampleSocOption(
  result: HybridSimulateResponse,
  lang: LangCode,
): EChartsOption | null {
  const hourly = result.hourly_year_1;
  if (!hourly?.bess_soc_fraction || result.bess_summary === null) return null;
  const colors = getChartThemeColors("light");

  const startIdx = hourly.steps_count >= 504 ? 14 * 24 : 0;
  const endIdx = Math.min(hourly.steps_count, startIdx + 168);
  const labels: string[] = [];
  const socPct: number[] = [];

  for (let i = startIdx; i < endIdx; i++) {
    const dayNum = Math.floor(i / 24) + 1;
    const hr = i % 24;
    labels.push(`H${dayNum} ${String(hr).padStart(2, "0")}:00`);
    socPct.push(Math.round((hourly.bess_soc_fraction[i] ?? 0) * 1000) / 10);
  }

  return {
    animation: false,
    backgroundColor: "#FFFFFF",
    grid: { left: 50, right: 18, top: 26, bottom: 28 },
    xAxis: {
      type: "category",
      data: labels,
      axisLabel: { color: colors.muted, interval: 23, fontSize: 10 },
      axisLine: { lineStyle: { color: colors.border } },
    },
    yAxis: {
      type: "value",
      name: "SOC (%)",
      min: 0,
      max: 100,
      nameTextStyle: { color: colors.muted, fontSize: 11 },
      axisLabel: { color: colors.muted, fontSize: 11 },
      splitLine: { lineStyle: { color: colors.border } },
    },
    series: [
      {
        name: tr(lang, "Battery SOC (%)", "SOC Baterai (%)", "蓄電池SOC (%)"),
        type: "line",
        symbol: "none",
        color: colors.bess,
        lineStyle: { width: 2 },
        areaStyle: { opacity: 0.16 },
        data: socPct,
      },
    ],
  };
}

export function buildGeneratorOpsOption(
  result: HybridSimulateResponse,
  lang: LangCode,
): EChartsOption | null {
  const hasBio = result.biomass_summary !== null && result.summary.biomass_generation_kwh > 0;
  const hasDiesel = result.diesel_summary !== null && (result.summary.diesel_generation_kwh ?? 0) > 0;
  if (!hasBio && !hasDiesel) return null;

  const ops = buildMonthlyGeneratorOperations(result);
  const colors = getChartThemeColors("light");
  const series: Array<Record<string, unknown>> = [];

  if (hasBio) {
    series.push({
      name: tr(lang, "Biomass Fuel (tons)", "Bahan Bakar Biomass (ton)", "バイオマス燃料 (t)"),
      type: "bar",
      color: colors.biomass,
      data: ops.biomassFuelTons,
    });
    series.push({
      name: tr(lang, "Biomass Hours", "Jam Operasi Biomass", "バイオマス運転時間"),
      type: "line",
      yAxisIndex: 1,
      color: "#92400E",
      lineStyle: { width: 2 },
      data: ops.biomassHours,
    });
  }
  if (hasDiesel) {
    series.push({
      name: tr(lang, "Diesel Fuel (L)", "Solar Diesel (L)", "ディーゼル燃料 (L)"),
      type: "bar",
      color: colors.diesel,
      data: ops.dieselFuelLiters,
    });
    series.push({
      name: tr(lang, "Diesel Hours", "Jam Operasi Diesel", "ディーゼル運転時間"),
      type: "line",
      yAxisIndex: 1,
      color: "#1E293B",
      lineStyle: { width: 2, type: "dashed" },
      data: ops.dieselHours,
    });
  }

  return {
    animation: false,
    backgroundColor: "#FFFFFF",
    legend: { top: 4, textStyle: { color: colors.text, fontSize: 10 } },
    grid: { left: 52, right: 52, top: 44, bottom: 28 },
    xAxis: {
      type: "category",
      data: ops.months,
      axisLabel: { color: colors.muted, fontSize: 11 },
      axisLine: { lineStyle: { color: colors.border } },
    },
    yAxis: [
      {
        type: "value",
        name: tr(lang, "Fuel", "Bahan Bakar", "燃料"),
        nameTextStyle: { color: colors.muted, fontSize: 10 },
        axisLabel: { color: colors.muted, fontSize: 10 },
        splitLine: { lineStyle: { color: colors.border } },
      },
      {
        type: "value",
        name: tr(lang, "Hours", "Jam", "時間"),
        nameTextStyle: { color: colors.muted, fontSize: 10 },
        axisLabel: { color: colors.muted, fontSize: 10 },
        splitLine: { show: false },
      },
    ],
    series,
  };
}

export function buildHeatmapOption(
  result: HybridSimulateResponse,
  lang: LangCode,
): EChartsOption | null {
  const hourly = result.hourly_year_1;
  if (!hourly || hourly.steps_count === 0) return null;
  const colors = getChartThemeColors("light");

  const points: Array<[number, number, number]> = [];
  let maxVal = 0;
  for (let i = 0; i < hourly.steps_count; i++) {
    const day = Math.floor(i / 24);
    const hr = i % 24;
    const val = Math.round(hourly.load_kw[i] * 10) / 10;
    if (val > maxVal) maxVal = val;
    points.push([day, hr, val]);
  }
  const daysCount = Math.max(1, Math.ceil(hourly.steps_count / 24));
  const days = Array.from({ length: daysCount }, (_, d) => `${d + 1}`);
  const hours = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);

  return {
    animation: false,
    backgroundColor: "#FFFFFF",
    grid: { left: 48, right: 64, top: 18, bottom: 32 },
    xAxis: {
      type: "category",
      data: days,
      name: tr(lang, "Day of Year", "Hari ke-", "日"),
      nameLocation: "middle",
      nameGap: 20,
      nameTextStyle: { color: colors.muted, fontSize: 10 },
      axisLabel: { color: colors.muted, interval: 29, fontSize: 10 },
    },
    yAxis: {
      type: "category",
      data: hours,
      axisLabel: { color: colors.muted, interval: 3, fontSize: 10 },
    },
    visualMap: {
      min: 0,
      max: Math.max(1, maxVal),
      calculable: false,
      orient: "vertical",
      right: 6,
      top: "middle",
      textStyle: { color: colors.muted, fontSize: 10 },
      inRange: {
        color: ["#EEF2FF", "#A5B4FC", "#6366F1", "#312E81"],
      },
    },
    series: [
      {
        name: tr(lang, "Load (kW)", "Beban (kW)", "負荷 (kW)"),
        type: "heatmap",
        data: points,
      },
    ],
  };
}

export function buildLifetimeTrendOption(
  result: HybridSimulateResponse,
  lang: LangCode,
): EChartsOption | null {
  const yearly = result.lifetime_summary?.yearly;
  if (!yearly || yearly.length === 0) return null;
  const colors = getChartThemeColors("light");

  const years = yearly.map((y) => `Th${y.year}`);
  const pvMwh = yearly.map((y) => Math.round((y.pv_generation_kwh / 1000) * 10) / 10);
  const renPct = yearly.map((y) => Math.round(y.renewable_fraction * 1000) / 10);

  return {
    animation: false,
    backgroundColor: "#FFFFFF",
    legend: { top: 4, textStyle: { color: colors.text, fontSize: 11 } },
    grid: { left: 52, right: 52, top: 40, bottom: 28 },
    xAxis: {
      type: "category",
      data: years,
      axisLabel: { color: colors.muted, interval: Math.max(0, Math.floor(years.length / 8)), fontSize: 10 },
      axisLine: { lineStyle: { color: colors.border } },
    },
    yAxis: [
      {
        type: "value",
        name: "MWh",
        nameTextStyle: { color: colors.muted, fontSize: 10 },
        axisLabel: { color: colors.muted, fontSize: 10 },
        splitLine: { lineStyle: { color: colors.border } },
      },
      {
        type: "value",
        name: "%",
        min: 0,
        max: 100,
        nameTextStyle: { color: colors.muted, fontSize: 10 },
        axisLabel: { color: colors.muted, fontSize: 10 },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: tr(lang, "PV Generation (MWh)", "Produksi PV (MWh)", "PV発電量 (MWh)"),
        type: "bar",
        color: colors.pv,
        data: pvMwh,
      },
      {
        name: tr(lang, "Renewable Share (%)", "Porsi Terbarukan (%)", "再エネ比率 (%)"),
        type: "line",
        yAxisIndex: 1,
        color: colors.grid,
        lineStyle: { width: 2 },
        data: renPct,
      },
    ],
  };
}

export function buildDegradationOption(
  result: HybridSimulateResponse,
  lang: LangCode,
  project?: HybridProjectConfig,
): EChartsOption | null {
  const yearly = result.lifetime_summary?.yearly;
  if (!yearly || yearly.length === 0) return null;
  const colors = getChartThemeColors("light");

  let years: string[];
  let pvCapacityPct: number[];
  let bessCapacityPct: number[] | null = null;

  if (project) {
    const deg = buildDegradationSeries(result, project);
    years = deg.years;
    pvCapacityPct = deg.pvCapacityPct;
    bessCapacityPct = deg.bessCapacityPct;
  } else {
    years = yearly.map((y) => `${y.year}`);
    pvCapacityPct = yearly.map((y) => Math.round(y.pv_degradation_factor * 1000) / 10);
    const baseBess = yearly[0]?.bess_final_effective_capacity_kwh ?? 0;
    if (result.bess_summary && baseBess > 0) {
      bessCapacityPct = yearly.map((y) => Math.round((y.bess_final_effective_capacity_kwh / baseBess) * 1000) / 10);
    }
  }

  const series: Array<Record<string, unknown>> = [
    {
      name: tr(lang, "PV Relative Capacity (%)", "Kapasitas Efektif PV (%)", "PV実効容量 (%)"),
      type: "line",
      symbol: "none",
      color: colors.pv,
      lineStyle: { width: 2.2 },
      data: pvCapacityPct,
    },
  ];

  if (bessCapacityPct && bessCapacityPct.some((v) => v > 0)) {
    series.push({
      name: tr(lang, "BESS State of Health (%)", "SOH Baterai BESS (%)", "BESS健全度 SOH (%)"),
      type: "line",
      symbol: "none",
      color: colors.bess,
      lineStyle: { width: 2.2 },
      data: bessCapacityPct,
    });
  }

  return {
    animation: false,
    backgroundColor: "#FFFFFF",
    legend: { top: 4, textStyle: { color: colors.text, fontSize: 11 } },
    grid: { left: 50, right: 18, top: 40, bottom: 28 },
    xAxis: {
      type: "category",
      data: years.map((y) => `Th${y}`),
      axisLabel: { color: colors.muted, interval: Math.max(0, Math.floor(years.length / 8)), fontSize: 10 },
      axisLine: { lineStyle: { color: colors.border } },
    },
    yAxis: {
      type: "value",
      name: "%",
      min: 60,
      max: 105,
      nameTextStyle: { color: colors.muted, fontSize: 10 },
      axisLabel: { color: colors.muted, fontSize: 10 },
      splitLine: { lineStyle: { color: colors.border } },
    },
    series,
  };
}

export function buildCashflowOption(
  result: HybridSimulateResponse,
  lang: LangCode,
): EChartsOption | null {
  if (!result.cashflow_schedule || result.cashflow_schedule.length === 0) return null;
  const colors = getChartThemeColors("light");
  const curr = result.finance_summary?.currency_code ?? "IDR";
  const divisor = curr === "IDR" ? 1e9 : 1e6;
  const unitLabel = curr === "IDR" ? "Miliar IDR" : `Juta ${curr}`;

  const years = result.cashflow_schedule.map((r) => `Th${r.year}`);
  const net = result.cashflow_schedule.map((r) => Math.round((r.net_cash_flow / divisor) * 100) / 100);
  const cum = result.cashflow_schedule.map((r) => Math.round((r.cumulative_cash_flow / divisor) * 100) / 100);

  return {
    animation: false,
    backgroundColor: "#FFFFFF",
    legend: { top: 4, textStyle: { color: colors.text, fontSize: 11 } },
    grid: { left: 56, right: 18, top: 40, bottom: 28 },
    xAxis: {
      type: "category",
      data: years,
      axisLabel: { color: colors.muted, interval: Math.max(0, Math.floor(years.length / 8)), fontSize: 10 },
      axisLine: { lineStyle: { color: colors.border } },
    },
    yAxis: {
      type: "value",
      name: unitLabel,
      nameTextStyle: { color: colors.muted, fontSize: 10 },
      axisLabel: { color: colors.muted, fontSize: 10 },
      splitLine: { lineStyle: { color: colors.border } },
    },
    series: [
      {
        name: tr(lang, "Annual Net Cash Flow", "Arus Kas Bersih Tahunan", "年間純キャッシュフロー"),
        type: "bar",
        color: colors.pv,
        data: net,
      },
      {
        name: tr(lang, "Cumulative Cash Flow", "Arus Kas Kumulatif", "累積キャッシュフロー"),
        type: "line",
        color: colors.grid,
        lineStyle: { width: 2.2 },
        data: cum,
      },
    ],
  };
}

export function buildLcoeBreakdownOption(
  result: HybridSimulateResponse,
  lang: LangCode,
): EChartsOption | null {
  const breakdown = result.lcoe_breakdown;
  if (!breakdown) return null;
  const entries = Object.entries(breakdown).filter(([, val]) => Math.abs(val) > 0.001);
  if (entries.length === 0) return null;

  const colors = getChartThemeColors("light");
  const curr = result.finance_summary?.currency_code ?? "IDR";
  const labels = entries.map(([k]) => {
    const mapped = LCOE_COMPONENT_LABELS[k];
    if (!mapped) return k;
    return lang === "en" ? mapped.en : mapped.id;
  });
  const values = entries.map(([, v]) => Math.round(v));

  return {
    animation: false,
    backgroundColor: "#FFFFFF",
    grid: { left: 130, right: 24, top: 18, bottom: 32 },
    xAxis: {
      type: "value",
      name: `${curr}/kWh`,
      nameLocation: "middle",
      nameGap: 20,
      nameTextStyle: { color: colors.muted, fontSize: 10 },
      axisLabel: { color: colors.muted, fontSize: 10 },
      splitLine: { lineStyle: { color: colors.border } },
    },
    yAxis: {
      type: "category",
      data: labels,
      axisLabel: { color: colors.text, fontSize: 10 },
    },
    series: [
      {
        name: "LCOE",
        type: "bar",
        color: colors.accent,
        data: values,
        label: {
          show: true,
          position: "right",
          color: colors.text,
          fontSize: 10,
        },
      },
    ],
  };
}

export function buildTornadoOption(
  sensitivity: HybridSensitivityResponse,
  lang: LangCode,
): EChartsOption | null {
  if (!sensitivity.variables || sensitivity.variables.length === 0) return null;
  const colors = getChartThemeColors("light");
  const curr = sensitivity.currency_code;
  const ordered = [...sensitivity.variables].reverse();
  const categories = ordered.map((v) => {
    const lbl = SENSITIVITY_VAR_LABELS[v.variable];
    return lbl ? (lang === "en" ? lbl.en : lbl.id) : v.variable;
  });

  const minDeltas = ordered.map((v) => {
    const deltas = v.cases.map((c) => c.npv_delta / 1e6);
    return Math.round(Math.min(...deltas, 0) * 100) / 100;
  });
  const maxDeltas = ordered.map((v) => {
    const deltas = v.cases.map((c) => c.npv_delta / 1e6);
    return Math.round(Math.max(...deltas, 0) * 100) / 100;
  });

  return {
    animation: false,
    backgroundColor: "#FFFFFF",
    legend: { top: 4, textStyle: { color: colors.text, fontSize: 11 } },
    grid: { left: 155, right: 22, top: 38, bottom: 34 },
    xAxis: {
      type: "value",
      name: tr(lang, `NPV Delta (Million ${curr})`, `Selisih NPV (Juta ${curr})`, `NPV変動 (百万${curr})`),
      nameLocation: "middle",
      nameGap: 22,
      nameTextStyle: { color: colors.muted, fontSize: 10 },
      axisLabel: { color: colors.muted, fontSize: 10 },
      splitLine: { lineStyle: { color: colors.border } },
    },
    yAxis: {
      type: "category",
      data: categories,
      axisLabel: { color: colors.text, fontSize: 10 },
    },
    series: [
      {
        name: tr(lang, "Downside Impact", "Dampak Penurunan NPV", "NPV減少側"),
        type: "bar",
        stack: "tornado",
        color: colors.unmet,
        data: minDeltas,
      },
      {
        name: tr(lang, "Upside Impact", "Dampak Kenaikan NPV", "NPV増加側"),
        type: "bar",
        stack: "tornado",
        color: colors.grid,
        data: maxDeltas,
      },
    ],
  };
}

export function buildSweepParetoOption(
  sweep: HybridSweepResult,
  lang: LangCode,
): EChartsOption | null {
  if (!sweep.combinations || sweep.combinations.length === 0) return null;
  const colors = getChartThemeColors("light");
  const curr = sweep.combinations[0].finance.currency_code;

  const feasiblePts = sweep.combinations
    .filter((c) => c.feasible)
    .map((c) => [Math.round(c.technical.renewable_fraction * 1000) / 10, Math.round(c.finance.lcoe)]);
  const infeasiblePts = sweep.combinations
    .filter((c) => !c.feasible)
    .map((c) => [Math.round(c.technical.renewable_fraction * 1000) / 10, Math.round(c.finance.lcoe)]);

  return {
    animation: false,
    backgroundColor: "#FFFFFF",
    legend: { top: 4, textStyle: { color: colors.text, fontSize: 11 } },
    grid: { left: 66, right: 20, top: 38, bottom: 36 },
    xAxis: {
      type: "value",
      name: tr(lang, "Renewable Share (%)", "Porsi Terbarukan (%)", "再エネ比率 (%)"),
      nameLocation: "middle",
      nameGap: 22,
      min: 0,
      max: 100,
      nameTextStyle: { color: colors.muted, fontSize: 10 },
      axisLabel: { color: colors.muted, fontSize: 10 },
      splitLine: { lineStyle: { color: colors.border } },
    },
    yAxis: {
      type: "value",
      name: `LCOE (${curr}/kWh)`,
      nameTextStyle: { color: colors.muted, fontSize: 10 },
      axisLabel: { color: colors.muted, fontSize: 10 },
      splitLine: { lineStyle: { color: colors.border } },
    },
    series: [
      {
        name: tr(lang, "Feasible", "Layak (Feasible)", "実行可能"),
        type: "scatter",
        symbolSize: 9,
        color: colors.pv,
        data: feasiblePts,
      },
      {
        name: tr(lang, "Infeasible", "Tidak Memenuhi Syarat", "制約外"),
        type: "scatter",
        symbolSize: 7,
        color: colors.muted,
        data: infeasiblePts,
      },
    ],
  };
}

export function formatReportCurrencyBrief(value: number, curr: string, lang: LangCode): string {
  return formatCompactCurrency(value, curr, lang);
}

export function formatReportTariff(value: number, curr: string, lang: LangCode): string {
  return `${formatCurrency(value, curr, lang, 0)}/kWh`;
}

export function formatReportMwh(kwh: number, lang: LangCode): string {
  return `${formatNumber(kwh / 1000, lang, 1)} MWh`;
}
