"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { IconActivity, IconBarChart, IconClipboard, IconGrid, IconWallet } from "@/components/Icons";
import EChart, { getChartThemeColors, type EChartsOption } from "@/components/hybrid/EChart";
import ElectricalResultsSection from "@/components/hybrid/ElectricalResultsSection";
import EnergyAuditTab from "@/components/hybrid/energy-audit/EnergyAuditTab";
import { InfoPopoverButton } from "@/components/hybrid/InfoPopoverButton";
import { ProjectFinanceKpiStrip, ProjectFinancePanel } from "@/components/hybrid/ProjectFinancePanel";
import SystemSchematicSvg from "@/components/hybrid/SystemSchematicSvg";
import { getActiveComponents } from "@/lib/active-components";
import { translateDetailText, translateWarning } from "@/lib/errors-id";
import { formatYearlyProjectionRow, getEsdmRegionLabel } from "@/lib/economics-helpers";
import { downloadFile, formatCompactCurrency, formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import {
  buildDegradationSeries,
  buildDurationCurveSeries,
  buildMonthlyDiurnalProfile,
  buildMonthlyGeneratorOperations,
  buildSankeyEnergyData,
} from "@/lib/hybrid-charts";
import {
  formatEmsDecisionCategoryLabel,
  formatEmsTraceReason,
  formatPvRoutingTargetLabel,
  summarizeActiveEmsRuleSet,
} from "@/lib/hybrid-ems-utils";
import {
  buildElectricalBoqCsv,
  buildExportFilenameSlug,
  buildProjectSummaryCsv,
} from "@/lib/hybrid-export";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";

type DashboardTab = "overview" | "dispatch" | "heatmap" | "finance" | "audit";
type HeatmapMetric = "load" | "pv" | "soc" | "unmet";

const DASHBOARD_TABS: DashboardTab[] = ["overview", "dispatch", "heatmap", "finance", "audit"];
const MONTH_NAMES_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const MONTH_NAMES_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES_JA = ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"];

export default function HybridDashboard({
  config,
  result,
}: {
  config: HybridProjectConfig;
  result: HybridSimulateResponse;
}) {
  const { theme, lang } = usePreferences();
  const colors = useMemo(() => getChartThemeColors(theme), [theme]);
  const active = useMemo(() => getActiveComponents(config), [config]);
  const [activeTab, setActiveTab] = useState<DashboardTab>("overview");
  const [startDay, setStartDay] = useState(1);
  const [windowDays, setWindowDays] = useState<1 | 3 | 7>(3);
  const [diurnalMonth, setDiurnalMonth] = useState<number>(0);
  const [heatmapMetric, setHeatmapMetric] = useState<HeatmapMetric>("load");
  const [inspectHourOffset, setInspectHourOffset] = useState(12);
  const [activeInfoId, setActiveInfoId] = useState<string | null>(null);
  const tabRefs = useRef<Partial<Record<DashboardTab, HTMLButtonElement | null>>>({});

  function toggleInfo(id: string) {
    setActiveInfoId((prev) => (prev === id ? null : id));
  }

  function openFinanceTab() {
    setActiveTab("finance");
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        document.getElementById("tab-finance")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }

  useEffect(() => {
    if (!activeInfoId) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setActiveInfoId(null);
    }
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Element | null;
      if (!target?.closest(".kpi-info-wrap")) {
        setActiveInfoId(null);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [activeInfoId]);

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, current: DashboardTab) {
    const idx = DASHBOARD_TABS.indexOf(current);
    if (idx < 0) return;
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % DASHBOARD_TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + DASHBOARD_TABS.length) % DASHBOARD_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = DASHBOARD_TABS.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      const target = DASHBOARD_TABS[nextIdx];
      setActiveTab(target);
      tabRefs.current[target]?.focus();
    }
  }

  const fin = result.finance_summary;
  const pfSummary = result.project_finance_summary ?? null;
  const em = result.emissions_summary;
  const curr = fin?.currency_code ?? config.project.currency_code;
  const monthLabels = tr(lang, MONTH_NAMES_EN, MONTH_NAMES_ID, MONTH_NAMES_JA);

  const displayWarnings = useMemo(() => {
    if (result.warning_codes && result.warning_codes.length > 0) {
      return result.warning_codes.map((code) => translateWarning(code));
    }
    return result.warnings.map((msg) => translateDetailText(msg));
  }, [result.warning_codes, result.warnings]);

  // 1. Grafik Energi Bulanan Bertumpuk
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
  }, [result.monthly, monthLabels, colors, lang]);

  // 2. Diagram Waterfall Rugi PV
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

  // 3. Dispatch & SOC untuk jendela hari terpilih
  const hourly = result.hourly_year_1;
  const maxStartDay = Math.max(1, 366 - windowDays);
  const clampedStartDay = Math.min(startDay, maxStartDay);
  const startStep = (clampedStartDay - 1) * 24;
  const endStep = Math.min(startStep + windowDays * 24, hourly?.steps_count ?? 8760);

  const dispatchOption = useMemo<EChartsOption>(() => {
    if (!hourly) return {};
    const labels = hourly.local_time.slice(startStep, endStep);
    const pv = hourly.pv_generation_kw.slice(startStep, endStep);
    const bio = hourly.biomass_generation_kw.slice(startStep, endStep);
    const diesel = (hourly.diesel_generation_kw ?? new Array(hourly.steps_count).fill(0)).slice(startStep, endStep);
    const dis = hourly.bess_discharge_kw.slice(startStep, endStep);
    const imp = hourly.grid_import_kw.slice(startStep, endStep);
    const unmet = hourly.unmet_load_kw.slice(startStep, endStep);
    const load = hourly.load_kw.slice(startStep, endStep);
    const traceSource = hourly.trace_reasons ?? hourly.trace_reason;
    const traces = traceSource ? traceSource.slice(startStep, endStep) : [];
    const escapeHtml = (txt: string) =>
      txt
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    return {
      tooltip: {
        trigger: "axis",
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [params];
          const first = items[0] as { axisValueLabel?: string; dataIndex?: number } | undefined;
          const header = escapeHtml(String(first?.axisValueLabel ?? ""));
          const lines = items.map((rawItem) => {
            const it = rawItem as { marker?: string; seriesName?: string; value?: unknown };
            const valNum = typeof it.value === "number" ? it.value : Number(it.value ?? 0);
            const valFmt = Number.isFinite(valNum) ? formatNumber(valNum, lang, 1) : "0";
            return `${it.marker ?? ""}${escapeHtml(String(it.seriesName ?? ""))}: <strong>${valFmt} kW</strong>`;
          });
          const idx = typeof first?.dataIndex === "number" ? first.dataIndex : -1;
          const rawTrace = idx >= 0 ? traces[idx] : undefined;
          if (rawTrace) {
            const friendly = escapeHtml(formatEmsTraceReason(rawTrace, lang));
            const emsLabel = escapeHtml(tr(lang, "EMS Decision", "Keputusan EMS", "EMS判断"));
            lines.push(`<div style="margin-top:4px;max-width:300px;white-space:normal;"><strong>${emsLabel}:</strong> ${friendly}</div>`);
          }
          return `<div><strong>${header}</strong><br/>${lines.join("<br/>")}</div>`;
        },
      },
      legend: { top: 0, textStyle: { color: colors.text } },
      grid: { left: 50, right: 20, top: 88, bottom: 52 },
      dataZoom: [{ type: "inside" }, { type: "slider", height: 20, bottom: 6 }],
      xAxis: {
        type: "category",
        data: labels,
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
          ? [{ name: "PV", type: "line" as const, stack: "gen", areaStyle: { opacity: 0.7 }, symbol: "none", color: colors.pv, data: pv }]
          : []),
        ...(active.biomassSimActive
          ? [{ name: "Biomass", type: "line" as const, stack: "gen", areaStyle: { opacity: 0.7 }, symbol: "none", color: colors.biomass, data: bio }]
          : []),
        ...(active.dieselSimActive
          ? [{ name: "Diesel", type: "line" as const, stack: "gen", areaStyle: { opacity: 0.7 }, symbol: "none", color: colors.diesel, data: diesel }]
          : []),
        ...(active.bessSimActive
          ? [{ name: "BESS Discharge", type: "line" as const, stack: "gen", areaStyle: { opacity: 0.65 }, symbol: "none", color: colors.bess, data: dis }]
          : []),
        ...(active.gridImport || imp.some((v) => v > 0)
          ? [{ name: "Grid Import", type: "line" as const, stack: "gen", areaStyle: { opacity: 0.55 }, symbol: "none", color: colors.grid, data: imp }]
          : []),
        ...(unmet.some((v) => v > 0)
          ? [{ name: "Unmet Load", type: "line" as const, stack: "gen", areaStyle: { opacity: 0.5 }, symbol: "none", color: colors.unmet, data: unmet }]
          : []),
        {
          name: lang === "en" ? "Load" : "Beban",
          type: "line",
          symbol: "none",
          color: colors.load,
          lineStyle: { width: 2, type: "dashed" },
          data: load,
        },
      ],
    };
  }, [hourly, startStep, endStep, colors, lang]);

  const socOption = useMemo<EChartsOption>(() => {
    if (!hourly || !hourly.bess_soc_fraction) return {};
    const labels = hourly.local_time.slice(startStep, endStep);
    const socPct = hourly.bess_soc_fraction.slice(startStep, endStep).map((v) => Math.round(v * 1000) / 10);
    return {
      tooltip: { trigger: "axis" },
      grid: { left: 50, right: 20, top: 24, bottom: 32 },
      xAxis: {
        type: "category",
        data: labels,
        axisLabel: { color: colors.muted },
        axisLine: { lineStyle: { color: colors.border } },
      },
      yAxis: {
        type: "value",
        min: 0,
        max: 100,
        name: "SOC (%)",
        nameTextStyle: { color: colors.muted },
        axisLabel: { color: colors.muted },
        splitLine: { lineStyle: { color: colors.border } },
      },
      series: [
        {
          name: "SOC (%)",
          type: "line",
          symbol: "none",
          color: colors.bess,
          areaStyle: { opacity: 0.2 },
          data: socPct,
        },
      ],
    };
  }, [hourly, startStep, endStep, colors]);

  // 4. Peta Panas 8.760 Jam (Hari 1..365 x Jam 0..23)
  const heatmapData = useMemo(() => {
    if (!hourly) return { points: [] as Array<[number, number, number]>, min: 0, max: 1, avg: 0, unit: "kW" };
    let source: number[];
    let scale = 1;
    let unit = "kW";
    if (heatmapMetric === "pv") {
      source = hourly.pv_generation_kw;
    } else if (heatmapMetric === "soc" && hourly.bess_soc_fraction) {
      source = hourly.bess_soc_fraction;
      scale = 100;
      unit = "%";
    } else if (heatmapMetric === "unmet") {
      source = hourly.unmet_load_kw;
    } else {
      source = hourly.load_kw;
    }

    const points: Array<[number, number, number]> = [];
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    const len = Math.min(source.length, 8760);
    for (let i = 0; i < len; i++) {
      const dayIdx = Math.floor(i / 24);
      const hrIdx = i % 24;
      const val = Math.round(source[i] * scale * 100) / 100;
      points.push([dayIdx, hrIdx, val]);
      if (val < min) min = val;
      if (val > max) max = val;
      sum += val;
    }
    return {
      points,
      min: Number.isFinite(min) ? min : 0,
      max: Number.isFinite(max) && max > min ? max : (min || 0) + 1,
      avg: len > 0 ? sum / len : 0,
      unit,
    };
  }, [hourly, heatmapMetric]);

  const heatmapOption = useMemo<EChartsOption>(() => {
    const days = Array.from({ length: 365 }, (_, i) => `${i + 1}`);
    const hours = Array.from({ length: 24 }, (_, i) => `${String(i).padStart(2, "0")}:00`);
    const palette =
      heatmapMetric === "unmet"
        ? ["#F8FAFC", "#FDE68A", "#F97316", "#B42318"]
        : heatmapMetric === "soc"
          ? ["#E0F2FE", "#38BDF8", "#0284C7", "#0369A1"]
          : ["#F1F5F9", "#B9B9F9", "#8E5CFF", "#533AFD"];

    return {
      tooltip: {
        position: "top",
        formatter: (params: unknown) => {
          const p = params as { value: [number, number, number] };
          return `${lang === "en" ? "Day" : "Hari"} ${p.value[0] + 1}, ${String(p.value[1]).padStart(2, "0")}:00<br/><b>${formatNumber(p.value[2], lang, 2)} ${heatmapData.unit}</b>`;
        },
      },
      grid: { left: 48, right: 20, top: 18, bottom: 56 },
      xAxis: {
        type: "category",
        data: days,
        name: lang === "en" ? "Day of Year" : "Hari ke-",
        nameLocation: "middle",
        nameGap: 26,
        axisLabel: { color: colors.muted, interval: 29 },
      },
      yAxis: {
        type: "category",
        data: hours,
        axisLabel: { color: colors.muted, interval: 3 },
      },
      visualMap: {
        min: heatmapData.min,
        max: heatmapData.max,
        calculable: true,
        orient: "horizontal",
        left: "center",
        bottom: 0,
        textStyle: { color: colors.muted },
        inRange: { color: palette },
      },
      series: [
        {
          type: "heatmap",
          data: heatmapData.points,
          animation: false,
          progressive: 2000,
        },
      ],
    };
  }, [heatmapData, heatmapMetric, colors, lang]);

  // 4b. Diagram Aliran Energi (Sankey Tahun 1)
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

  // 4c. Kurva Durasi Beban & Pembangkitan (Tahun 1, decimated untuk tampilan mulus)
  const durationData = useMemo(() => (hourly ? buildDurationCurveSeries(hourly, 240) : null), [hourly]);
  const durationOption = useMemo<EChartsOption>(() => {
    if (!durationData) return {};
    return {
      tooltip: { trigger: "axis" },
      legend: { top: 0, textStyle: { color: colors.text } },
      grid: { left: 52, right: 20, top: 54, bottom: 38 },
      xAxis: {
        type: "category",
        data: durationData.percentLabels,
        name: lang === "en" ? "Time Exceeded (%)" : "Durasi Terlampaui (% jam/thn)",
        nameLocation: "middle",
        nameGap: 24,
        axisLabel: { color: colors.muted, interval: Math.max(1, Math.floor(durationData.percentLabels.length / 6)) },
        axisLine: { lineStyle: { color: colors.border } },
      },
      yAxis: {
        type: "value",
        name: "kW",
        nameGap: 10,
        nameTextStyle: { color: colors.muted },
        axisLabel: { color: colors.muted },
        splitLine: { lineStyle: { color: colors.border } },
      },
      series: [
        {
          name: lang === "en" ? "Load (kW)" : "Beban (kW)",
          type: "line",
          symbol: "none",
          color: colors.load,
          lineStyle: { width: 2, type: "dashed" },
          data: durationData.loadKw,
        },
        {
          name: lang === "en" ? "Served Load (kW)" : "Beban Terpenuhi (kW)",
          type: "line",
          symbol: "none",
          color: colors.grid,
          lineStyle: { width: 2 },
          data: durationData.servedKw,
        },
        {
          name: "PV (kW)",
          type: "line",
          symbol: "none",
          color: colors.pv,
          lineStyle: { width: 2 },
          data: durationData.pvKw,
        },
        ...(durationData.biomassKw.some((v) => v > 0)
          ? [
              {
                name: "Biomass (kW)",
                type: "line" as const,
                symbol: "none",
                color: colors.biomass,
                lineStyle: { width: 2 },
                data: durationData.biomassKw,
              },
            ]
          : []),
        ...(durationData.dieselKw.some((v) => v > 0)
          ? [
              {
                name: "Diesel (kW)",
                type: "line" as const,
                symbol: "none",
                color: colors.diesel,
                lineStyle: { width: 2 },
                data: durationData.dieselKw,
              },
            ]
          : []),
      ],
    };
  }, [durationData, colors, lang]);

  // 4d. Grafik Degradasi Kapasitas PV & BESS Sepanjang Umur Proyek
  const degradationData = useMemo(() => buildDegradationSeries(result, config), [result, config]);

  // 4e. Grafik Profil Harian Rata-rata per Bulan (24 Jam)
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
  }, [diurnalData, colors, lang]);

  // 4f. Grafik Konsumsi Bahan Bakar & Jam Operasi Generator Bulanan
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

  // 5. Arus Kas Tahunan + Kumulatif & Rincian LCOE
  const yearlyProjection = result.yearly_projection ?? [];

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

  function handleExportElectricalBoqCsv() {
    const csv = buildElectricalBoqCsv(result, lang);
    if (!csv) return;
    downloadFile(`${slug}-boq-kelistrikan.csv`, csv, "text/csv;charset=utf-8");
  }

  function handleExportProjectSummaryCsv() {
    const csv = buildProjectSummaryCsv(result, lang);
    downloadFile(`${slug}-ringkasan-proyek.csv`, csv, "text/csv;charset=utf-8");
  }

  const inspectStepIdx = Math.min(startStep + inspectHourOffset, (hourly?.steps_count ?? 1) - 1);
  const customEmsSummary = useMemo(
    () =>
      (result.dispatch_strategy === "custom_ems" || config.simulation.dispatch_strategy === "custom_ems") &&
      config.simulation.dispatch_params.ems_rules
        ? summarizeActiveEmsRuleSet(config.simulation.dispatch_params.ems_rules, lang)
        : null,
    [result.dispatch_strategy, config.simulation.dispatch_strategy, config.simulation.dispatch_params.ems_rules, lang],
  );

  return (
    <>
      {displayWarnings.length > 0 && (
        <div className="warn" role="note">
          <h3>{tr(lang, "Simulation Notes", "Catatan Simulasi", "シミュレーション注記")}</h3>
          <ul>{displayWarnings.map((w, idx) => <li key={idx}>{w}</li>)}</ul>
        </div>
      )}

      {/* Strip KPI Utama */}
      {pfSummary ? (
        <section className="card" aria-labelledby="h-executive-summary">
          <div className="card-header">
            <div>
              <h2 id="h-executive-summary">
                {tr(lang, "Executive Summary", "Ringkasan Eksekutif", "エグゼクティブサマリー")}
              </h2>
              <p className="note" style={{ margin: "0.2rem 0 0" }}>
                {tr(
                  lang,
                  "Primary investment decision metrics after construction period, tax, and project costs.",
                  "Acuan utama keputusan investasi setelah masa konstruksi, pajak, dan biaya proyek.",
                  "建設期間・税金・諸費用を反映した投資判断の主要指標。",
                )}
              </p>
            </div>
            <span className="chip">
              {tr(
                lang,
                "Basis: Project Finance (After-Tax & Construction)",
                "Basis: Project Finance (Setelah Pajak & Konstruksi)",
                "基準: プロジェクトファイナンス（税引後・建設期込）",
              )}
            </span>
          </div>

          <div className="kpis">
            <div className="kpi">
              <div className="kpi-head-row">
                <span>{tr(lang, "Total Investment (CAPEX + IDC)", "Total Investasi (CAPEX + IDC)", "総投資額（CAPEX + IDC）")}</span>
                <InfoPopoverButton
                  id="exec-capex"
                  label={tr(
                    lang,
                    "Explanation of Total Investment CAPEX and IDC",
                    "Penjelasan metrik Total Investasi CAPEX dan IDC",
                    "総投資額（CAPEX + IDC）の説明",
                  )}
                  title="CAPEX + IDC & WACC"
                  description={tr(
                    lang,
                    "Total capital cost including Interest During Construction (IDC) accrued before operation starts. WACC is the blended cost of debt and equity.",
                    "Total kebutuhan modal termasuk bunga pinjaman selama masa konstruksi (IDC) sebelum pembangkit beroperasi. WACC adalah biaya modal rata-rata tertimbang antara utang dan ekuitas.",
                    "運転開始前の建設中利息（IDC）を含む総資本コストです。WACCは負債と自己資本の加重平均資本コストです。",
                  )}
                  isOpen={activeInfoId === "exec-capex"}
                  onToggle={toggleInfo}
                />
              </div>
              <b className="tabular-nums">{formatCompactCurrency(pfSummary.total_capex_incl_idc, curr, lang)}</b>
              <span className="tabular-nums">
                IDC {formatCompactCurrency(pfSummary.total_idc, curr, lang)}, WACC {formatPercent(pfSummary.wacc_nominal, lang, 1)}
              </span>
            </div>

            <div className="kpi">
              <div className="kpi-head-row">
                <span>{tr(lang, "Project IRR & NPV", "Project IRR & NPV", "プロジェクトIRR・NPV")}</span>
                <InfoPopoverButton
                  id="exec-project-irr"
                  label={tr(
                    lang,
                    "Explanation of Project IRR and NPV",
                    "Penjelasan metrik Project IRR dan NPV",
                    "プロジェクトIRR・NPVの説明",
                  )}
                  title="Project IRR & NPV (FCFF)"
                  description={tr(
                    lang,
                    "Whole-project return after corporate tax and before debt service (Free Cash Flow to Firm), discounted at WACC across construction and operation years.",
                    "Imbal hasil proyek secara utuh setelah pajak badan tetapi sebelum cicilan utang (FCFF), didiskontokan dengan WACC sepanjang masa konstruksi dan operasi.",
                    "法人税控除後・債務返済前（FCFF）のプロジェクト全体の収益性で、建設期と運転期を通じてWACCで割り引かれます。",
                  )}
                  isOpen={activeInfoId === "exec-project-irr"}
                  onToggle={toggleInfo}
                />
              </div>
              <b className="accent tabular-nums">
                {pfSummary.project_irr !== null
                  ? formatPercent(pfSummary.project_irr, lang, 2)
                  : tr(lang, "N/A", "Tidak tersedia", "該当なし")}
              </b>
              <span className="tabular-nums">
                NPV {formatCompactCurrency(pfSummary.project_npv_at_wacc, curr, lang)}
              </span>
              <span className="tabular-nums">
                Payback:{" "}
                {pfSummary.project_payback_years !== null
                  ? `${formatNumber(pfSummary.project_payback_years, lang, 2)} ${tr(lang, "yrs", "thn", "年")}`
                  : tr(lang, "Not recovered", "Belum balik modal", "期間内未回収")}
              </span>
            </div>

            <div className="kpi">
              <div className="kpi-head-row">
                <span>{tr(lang, "Equity IRR & NPV", "Equity IRR & NPV", "エクイティIRR・NPV")}</span>
                <InfoPopoverButton
                  id="exec-equity-irr"
                  label={tr(
                    lang,
                    "Explanation of Equity IRR and NPV",
                    "Penjelasan metrik Equity IRR dan NPV",
                    "エクイティIRR・NPVの説明",
                  )}
                  title="Equity IRR & NPV (FCFE)"
                  description={tr(
                    lang,
                    "Shareholder return after loan principal and interest payments (FCFE), compared against Cost of Equity (CoE). Equity NPV is negative when Equity IRR is below CoE.",
                    "Imbal hasil khusus pemegang saham sesudah membayar pokok dan bunga utang (FCFE), dibandingkan terhadap target Cost of Equity (CoE). Equity NPV bernilai negatif bila Equity IRR di bawah CoE.",
                    "元利返済後（FCFE）の株主利回りで、株主資本コスト（CoE）と比較されます。IRRがCoEを下回るとNPVは負になります。",
                  )}
                  isOpen={activeInfoId === "exec-equity-irr"}
                  onToggle={toggleInfo}
                />
              </div>
              <b className={`${pfSummary.equity_npv_at_coe < 0 ? "neg" : "pos"} tabular-nums`}>
                {pfSummary.equity_irr !== null
                  ? formatPercent(pfSummary.equity_irr, lang, 2)
                  : tr(lang, "N/A", "Tidak tersedia", "該当なし")}
              </b>
              <span className="tabular-nums">
                NPV {formatCompactCurrency(pfSummary.equity_npv_at_coe, curr, lang)} (
                {pfSummary.equity_npv_at_coe < 0
                  ? tr(lang, "Below CoE", "Di bawah CoE", "CoE未満")
                  : tr(lang, "Meets CoE", "Memenuhi CoE", "CoE以上")}
                )
              </span>
              <span className="tabular-nums">
                {tr(lang, "Target CoE", "Target CoE", "目標CoE")} {formatPercent(pfSummary.cost_of_equity_nominal, lang, 1)}, Payback{" "}
                {pfSummary.equity_payback_years !== null
                  ? `${formatNumber(pfSummary.equity_payback_years, lang, 2)} ${tr(lang, "yrs", "thn", "年")}`
                  : tr(lang, "Not recovered", "Belum balik modal", "期間内未回収")}
              </span>
            </div>

            <div className="kpi">
              <div className="kpi-head-row">
                <span>LCOE</span>
                <InfoPopoverButton
                  id="exec-lcoe"
                  label={tr(
                    lang,
                    "Explanation of LCOE",
                    "Penjelasan metrik LCOE",
                    "LCOEの説明",
                  )}
                  title="LCOE (Levelized Cost of Energy)"
                  description={tr(
                    lang,
                    "Average discounted lifetime cost per kWh generated, used as a direct benchmark against PLN electricity tariffs.",
                    "Biaya pokok rata-rata per kWh energi yang dihasilkan sepanjang umur proyek (terdiskonto), sebagai pembanding langsung terhadap tarif listrik PLN.",
                    "プロジェクト寿命全体の発電量1kWhあたりの割引平均コストで、電力料金との比較基準になります。",
                  )}
                  isOpen={activeInfoId === "exec-lcoe"}
                  onToggle={toggleInfo}
                />
              </div>
              <b className="tabular-nums">{fin ? `${formatCurrency(fin.lcoe, curr, lang, 0)}/kWh` : "-"}</b>
              <span className="tabular-nums">NPC: {fin ? formatCompactCurrency(fin.total_npc, curr, lang) : "-"}</span>
            </div>

            <div className="kpi">
              <span>{tr(lang, "Renewable Share", "Porsi Energi Terbarukan", "再エネ比率")}</span>
              <b className="pos tabular-nums">{formatPercent(result.summary.renewable_fraction, lang, 1)}</b>
              <span className="tabular-nums">
                Unmet: {formatNumber(result.summary.unmet_load_kwh / 1000, lang, 1)} {tr(lang, "MWh/yr", "MWh/thn", "MWh/年")}
              </span>
              {((result.summary.pv_curtailed_kwh ?? result.summary.curtailment_kwh) > 0 ||
                config.simulation.dispatch_params.export_policy === "zero_export") && (
                <span className="tabular-nums">
                  Curtailment: {formatNumber((result.summary.pv_curtailed_kwh ?? result.summary.curtailment_kwh) / 1000, lang, 1)} MWh ({formatNumber(result.summary.curtailment_pct ?? 0, lang, 1)}%)
                </span>
              )}
            </div>

            {!em && (
              <div className="kpi">
                <span>{tr(lang, "Avoided Emissions", "Emisi CO2e Dihindari", "CO2削減量")}</span>
                <b className="pos tabular-nums">-</b>
                <span>{tr(lang, "Not calculated", "Belum dihitung", "未計算")}</span>
              </div>
            )}
          </div>
        </section>
      ) : (
        <div className="kpis">
          <div className="kpi">
            <span>NPV ({fin ? `${fin.project_lifetime_years} ${tr(lang, "yrs", "thn", "年")}` : "-"})</span>
            <b className={fin && fin.npv >= 0 ? "pos" : "neg"}>
              {fin ? formatCompactCurrency(fin.npv, curr, lang) : tr(lang, "Not calculated", "Belum dihitung", "未計算")}
            </b>
            <span>{fin ? `WACC ${formatPercent(fin.discount_rate, lang, 1)}` : ""}</span>
          </div>

          <div className="kpi">
            <span>{tr(lang, "Project IRR", "IRR Proyek", "プロジェクトIRR")}</span>
            <b className="accent">
              {fin && fin.irr !== null ? formatPercent(fin.irr, lang, 2) : tr(lang, "N/A", "Tidak tersedia", "該当なし")}
            </b>
            <span>{fin ? fin.irr_status : ""}</span>
          </div>

          <div className="kpi">
            <span>LCOE</span>
            <b>{fin ? `${formatCurrency(fin.lcoe, curr, lang, 0)}/kWh` : "-"}</b>
            <span>NPC: {fin ? formatCompactCurrency(fin.total_npc, curr, lang) : "-"}</span>
          </div>

          <div className="kpi">
            <span>{tr(lang, "Simple / Disc. Payback", "Balik Modal (Payback)", "投資回収期間（単純／割引）")}</span>
            <b>
              {fin && fin.simple_payback_years !== null
                ? `${formatNumber(fin.simple_payback_years, lang, 1)} ${tr(lang, "yrs", "thn", "年")}`
                : tr(lang, "Not recovered", "Belum balik modal", "期間内未回収")}
            </b>
            <span>
              {fin && fin.discounted_payback_years !== null
                ? `${tr(lang, "Discounted", "Terdiskonto", "割引後")}: ${formatNumber(fin.discounted_payback_years, lang, 1)} ${tr(lang, "yrs", "thn", "年")}`
                : `${tr(lang, "Discounted: not recovered", "Terdiskonto: belum balik", "割引後: 未回収")}`}
            </span>
          </div>

          <div className="kpi">
            <span>{tr(lang, "Renewable Share", "Porsi Energi Terbarukan", "再エネ比率")}</span>
            <b className="pos">{formatPercent(result.summary.renewable_fraction, lang, 1)}</b>
            <span>
              Unmet: {formatNumber(result.summary.unmet_load_kwh / 1000, lang, 1)} {tr(lang, "MWh/yr", "MWh/thn", "MWh/年")}
            </span>
          </div>

          {!em && (
            <div className="kpi">
              <span>{tr(lang, "Avoided Emissions", "Emisi CO2e Dihindari", "CO2削減量")}</span>
              <b className="pos">-</b>
              <span></span>
            </div>
          )}

          {((result.summary.pv_curtailed_kwh ?? result.summary.curtailment_kwh) > 0 ||
            config.simulation.dispatch_params.export_policy === "zero_export") && (
            <div className="kpi">
              <span>Energi PV Terbuang (Curtailed)</span>
              <b className="tabular-nums">
                {formatNumber((result.summary.pv_curtailed_kwh ?? result.summary.curtailment_kwh) / 1000, lang, 2)} MWh/thn
              </b>
              <span className="tabular-nums">
                {formatNumber(result.summary.curtailment_pct ?? 0, lang, 1)}% ({result.summary.curtailment_hours ?? 0} jam)
              </span>
            </div>
          )}
        </div>
      )}

      {(result.summary.curtailment_pct ?? 0) > 10 && (
        <div className="state warn" role="note" style={{ marginTop: "0.75rem" }}>
          <p>
            Curtailment cukup tinggi; pertimbangkan penambahan BESS atau penyesuaian kapasitas PV agar pemanfaatan energi optimal.
          </p>
        </div>
      )}

      {em && (
        <section className="card" style={{ marginTop: "1rem" }} aria-labelledby="h-esdm-emissions">
          <div className="card-header">
            <h2 id="h-esdm-emissions">Dampak Lingkungan &amp; Emisi Karbon (Grid ESDM)</h2>
            <span className="chip tabular-nums">
              {getEsdmRegionLabel(em.grid_emission_region, lang === "en" ? "en" : "id")} ({formatNumber(em.grid_emission_factor_kg_co2e_per_kwh, lang, 2)} kg CO2e/kWh)
            </span>
          </div>
          <div className="kpis" style={{ marginTop: "0.5rem" }}>
            <div className="kpi">
              <span>Reduksi Emisi Tahun 1</span>
              <b className="pos tabular-nums">
                {formatNumber(em.annual_co2_avoided_tco2_yr1 ?? em.avoided_emissions_tons_co2e / Math.max(config.simulation.project_lifetime_years, 1), lang, 1)} tCO2e/thn
              </b>
              <span className="tabular-nums">
                Estimasi setara {formatNumber(em.equivalent_trees_per_year ?? 0, lang, 0)} pohon/thn
              </span>
            </div>
            <div className="kpi">
              <span>Total Reduksi {config.simulation.project_lifetime_years} Tahun</span>
              <b className="pos tabular-nums">
                {formatNumber(em.lifetime_co2_avoided_tco2 ?? em.avoided_emissions_tons_co2e, lang, 1)} tCO2e
              </b>
              <span className="tabular-nums">
                Penurunan {formatNumber(em.emissions_reduction_pct ?? 0, lang, 1)}% dari baseline
              </span>
            </div>
            <div className="kpi">
              <span>Perbandingan Baseline vs Hybrid</span>
              <b className="tabular-nums">
                {formatNumber(em.baseline_emissions_tco2 ?? em.baseline_grid_emissions_kg_co2e / 1000, lang, 0)} vs {formatNumber(em.project_emissions_tco2 ?? em.project_emissions_kg_co2e / 1000, lang, 0)} tCO2e
              </b>
              <span>Total umur proyek</span>
            </div>
          </div>
          {(() => {
            const baseT = em.baseline_emissions_tco2 ?? em.baseline_grid_emissions_kg_co2e / 1000;
            const projT = em.project_emissions_tco2 ?? em.project_emissions_kg_co2e / 1000;
            const hybridWidthPct = baseT > 0 ? Math.max(0, Math.min(100, (projT / baseT) * 100)) : 0;
            return (
              <div style={{ marginTop: "0.75rem", display: "grid", gap: "0.45rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
                  <span className="muted" style={{ width: "86px", fontSize: "0.82rem" }}>Baseline</span>
                  <div style={{ flex: 1, height: "10px", background: "var(--surface-subtle)", borderRadius: "4px", overflow: "hidden", border: "1px solid var(--border)" }}>
                    <div style={{ width: "100%", height: "100%", background: "var(--muted)" }} />
                  </div>
                  <span className="tabular-nums" style={{ width: "92px", textAlign: "right", fontSize: "0.82rem" }}>
                    {formatNumber(baseT, lang, 0)} tCO2e
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
                  <span className="muted" style={{ width: "86px", fontSize: "0.82rem" }}>Hybrid</span>
                  <div style={{ flex: 1, height: "10px", background: "var(--surface-subtle)", borderRadius: "4px", overflow: "hidden", border: "1px solid var(--border)" }}>
                    <div style={{ width: `${hybridWidthPct}%`, height: "100%", background: "var(--success)" }} />
                  </div>
                  <span className="tabular-nums" style={{ width: "92px", textAlign: "right", fontSize: "0.82rem" }}>
                    {formatNumber(projT, lang, 0)} tCO2e
                  </span>
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {pfSummary && (
        <ProjectFinanceKpiStrip
          summary={pfSummary}
          screeningFinance={fin}
          curr={curr}
          lang={lang}
          activeInfoId={activeInfoId}
          onToggleInfo={toggleInfo}
          onOpenFinanceTab={openFinanceTab}
        />
      )}

      {result.tariff_breakdown && (
        <section className="card" style={{ marginTop: "1rem" }} aria-labelledby="h-pln-tariff-breakdown">
          <div className="card-header">
            <h2 id="h-pln-tariff-breakdown">
              {tr(
                lang,
                "PLN TOU Bill & Savings Breakdown (Year 1)",
                "Rincian Penghematan Tarif PLN WBP vs LWBP (Tahun 1)",
                "PLN時間帯別料金・削減内訳（1年目）",
              )}
            </h2>
            <span className="chip tabular-nums">
              {`WBP ${String(result.tariff_breakdown.wbp_start_hour).padStart(2, "0")}:00-${String(result.tariff_breakdown.wbp_end_hour).padStart(2, "0")}:00 (K=${formatNumber(result.tariff_breakdown.wbp_multiplier_k, lang, 2)})`}
            </span>
          </div>
          <div className="kpis" style={{ marginTop: "0.5rem" }}>
            <div className="kpi">
              <span>{tr(lang, "WBP Hours Savings", "Penghematan Jam WBP", "WBP時間帯削減額")}</span>
              <b className="pos tabular-nums">
                {formatCompactCurrency(result.tariff_breakdown.wbp_savings_idr, curr, lang)}
              </b>
              <span className="tabular-nums">
                {`${tr(lang, "Baseline", "Baseline", "基準")}: ${formatCompactCurrency(result.tariff_breakdown.baseline_wbp_cost_idr, curr, lang)}`}
              </span>
            </div>
            <div className="kpi">
              <span>{tr(lang, "LWBP Hours Savings", "Penghematan Jam LWBP", "LWBP時間帯削減額")}</span>
              <b className="pos tabular-nums">
                {formatCompactCurrency(result.tariff_breakdown.lwbp_savings_idr, curr, lang)}
              </b>
              <span className="tabular-nums">
                {`${tr(lang, "Baseline", "Baseline", "基準")}: ${formatCompactCurrency(result.tariff_breakdown.baseline_lwbp_cost_idr, curr, lang)}`}
              </span>
            </div>
            <div className="kpi">
              <span>{tr(lang, "WBP Import Reduction", "Pengurangan Impor WBP", "WBP買電削減率")}</span>
              <b className="accent tabular-nums">
                {`${formatNumber(result.tariff_breakdown.wbp_import_reduction_pct, lang, 1)}%`}
              </b>
              <span className="tabular-nums">
                {`${tr(lang, "Total Savings", "Total Hemat", "年間削減合計")}: ${formatCompactCurrency(result.tariff_breakdown.total_annual_savings_idr, curr, lang)}/thn`}
              </span>
            </div>
            <div className="kpi">
              <span>{tr(lang, "Annual PLN Bill (Hybrid vs Baseline)", "Tagihan PLN Tahunan (Hybrid vs Baseline)", "年間PLN電気料金（導入後 vs 基準）")}</span>
              <b className="tabular-nums">
                {formatCompactCurrency(result.tariff_breakdown.hybrid_total_cost_idr, curr, lang)}
              </b>
              <span className="tabular-nums">
                {`${tr(lang, "Without RE", "Tanpa EBT", "再エネなし")}: ${formatCompactCurrency(result.tariff_breakdown.baseline_total_cost_idr, curr, lang)}`}
              </span>
            </div>
          </div>
          {result.tariff_breakdown.hybrid_rm_penalty_idr > 0 && (
            <div className="warn" role="note" style={{ marginTop: "0.75rem" }}>
              <p className="tabular-nums">
                {tr(
                  lang,
                  `Note: Some months hit the PLN Minimum Charge (RM ${formatNumber(result.tariff_breakdown.minimum_charge_hours, lang, 0)} hrs), adding ${formatCompactCurrency(result.tariff_breakdown.hybrid_rm_penalty_idr, curr, lang)}/yr. Consider re-optimizing PV or Biomass capacity.`,
                  `Catatan: Beberapa bulan terkena batas Rekening Minimum (RM ${formatNumber(result.tariff_breakdown.minimum_charge_hours, lang, 0)} jam nyala) sebesar ${formatCompactCurrency(result.tariff_breakdown.hybrid_rm_penalty_idr, curr, lang)}/thn. Kapasitas PV atau Biomass dapat dioptimasi ulang.`,
                  `注記: 一部の月でPLN最低料金下限に達し、年間 ${formatCompactCurrency(result.tariff_breakdown.hybrid_rm_penalty_idr, curr, lang)} が加算されました。PVまたはバイオマス容量の再最適化をご検討ください。`,
                )}
              </p>
            </div>
          )}
        </section>
      )}

      {/* Tab Navigasi Hasil */}
      <div className="sec">
        <div className="tabs" role="tablist" aria-label={tr(lang, "Dashboard sections", "Bagian dasbor hasil", "ダッシュボード表示切替")}>
          <button
            ref={(el) => { tabRefs.current.overview = el; }}
            type="button"
            role="tab"
            id="tab-overview"
            tabIndex={activeTab === "overview" ? 0 : -1}
            aria-selected={activeTab === "overview"}
            aria-controls="panel-overview"
            className="tab-btn"
            onClick={() => setActiveTab("overview")}
            onKeyDown={(e) => handleTabKeyDown(e, "overview")}
          >
            <IconBarChart size={15} />
            {tr(lang, "Overview & Monthly", "Ringkasan & Bulanan", "概要・月別エネルギー")}
          </button>
          <button
            ref={(el) => { tabRefs.current.dispatch = el; }}
            type="button"
            role="tab"
            id="tab-dispatch"
            tabIndex={activeTab === "dispatch" ? 0 : -1}
            aria-selected={activeTab === "dispatch"}
            aria-controls="panel-dispatch"
            className="tab-btn"
            onClick={() => setActiveTab("dispatch")}
            onKeyDown={(e) => handleTabKeyDown(e, "dispatch")}
          >
            <IconActivity size={15} />
            {tr(lang, "Dispatch & SOC", "Dispatch & SOC Baterai", "時間別運用・SOC")}
          </button>
          <button
            ref={(el) => { tabRefs.current.heatmap = el; }}
            type="button"
            role="tab"
            id="tab-heatmap"
            tabIndex={activeTab === "heatmap" ? 0 : -1}
            aria-selected={activeTab === "heatmap"}
            aria-controls="panel-heatmap"
            className="tab-btn"
            onClick={() => setActiveTab("heatmap")}
            onKeyDown={(e) => handleTabKeyDown(e, "heatmap")}
          >
            <IconGrid size={15} />
            {tr(lang, "8,760h Heatmaps", "Heatmap 8.760 Jam", "8,760時間ヒートマップ")}
          </button>
          <button
            ref={(el) => { tabRefs.current.finance = el; }}
            type="button"
            role="tab"
            id="tab-finance"
            tabIndex={activeTab === "finance" ? 0 : -1}
            aria-selected={activeTab === "finance"}
            aria-controls="panel-finance"
            className="tab-btn"
            onClick={() => setActiveTab("finance")}
            onKeyDown={(e) => handleTabKeyDown(e, "finance")}
          >
            <IconWallet size={15} />
            {tr(lang, "Finance & Cash Flow", "Keuangan & Arus Kas", "財務・キャッシュフロー")}
          </button>
          <button
            ref={(el) => { tabRefs.current.audit = el; }}
            type="button"
            role="tab"
            id="tab-audit"
            tabIndex={activeTab === "audit" ? 0 : -1}
            aria-selected={activeTab === "audit"}
            aria-controls="panel-audit"
            className="tab-btn"
            onClick={() => setActiveTab("audit")}
            onKeyDown={(e) => handleTabKeyDown(e, "audit")}
          >
            <IconClipboard size={15} />
            {tr(lang, "Energy Balance & Audit", "Neraca & Audit Energi", "エネルギー収支・監査")}
          </button>
        </div>

        {/* Panel 1: Ringkasan & Bulanan */}
        {activeTab === "overview" && (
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
                      onChange={(e) => setDiurnalMonth(Number(e.target.value))}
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
        )}

        {/* Panel 2: Dispatch & SOC */}
        {activeTab === "dispatch" && (
          <div id="panel-dispatch" role="tabpanel" aria-labelledby="tab-dispatch">
            {!hourly ? (
              <div className="state">
                <h3>Data deret waktu per jam tidak tersedia</h3>
                <p>Jalankan simulasi ulang dari Halaman 7 agar data dispatch 8.760 jam tersimpan.</p>
              </div>
            ) : (
              <>
                <div className="card">
                  <div className="grid-2">
                    <div className="fld" style={{ marginTop: 0 }}>
                      <div className="label-row">
                        <label htmlFor="dispatch-day">Pilih Hari Awal</label>
                        <span className="unit tabular-nums">Hari {clampedStartDay} dari 365</span>
                      </div>
                      <input
                        id="dispatch-day"
                        type="range"
                        className="range-slider"
                        min={1}
                        max={maxStartDay}
                        value={clampedStartDay}
                        onChange={(e) => setStartDay(Number(e.target.value))}
                      />
                    </div>
                    <div className="fld" style={{ marginTop: 0 }}>
                      <label>Rentang Tampilan</label>
                      <div className="actions-inline">
                        {([1, 3, 7] as const).map((d) => (
                          <button
                            key={d}
                            type="button"
                            className={`btn btn-sm ${windowDays === d ? "primary" : "ghost"}`}
                            onClick={() => setWindowDays(d)}
                          >
                            {d === 1 ? "24 Jam" : `${d} Hari`}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="sec chart-card">
                  <div className="chart-head">
                    <h3>{lang === "en" ? "Hourly Dispatch Stack" : "Dispatch Daya Per Jam"}</h3>
                    <span className="chip">{hourly.local_time[startStep]} sampai {hourly.local_time[endStep - 1]}</span>
                  </div>
                  <EChart
                    option={dispatchOption}
                    height={330}
                    ariaLabel="Grafik area bertumpuk dispatch pembangkit, baterai, dan beban per jam."
                  />
                </div>

                {hourly.bess_soc_fraction && (
                  <div className="sec chart-card">
                    <div className="chart-head">
                      <h3>{lang === "en" ? "Battery State of Charge (SOC)" : "Kurva State of Charge (SOC) Baterai"}</h3>
                      <span className="chip">% kapasitas efektif</span>
                    </div>
                    <EChart
                      option={socOption}
                      height={220}
                      ariaLabel="Grafik kurva State of Charge baterai dalam persen pada rentang hari terpilih."
                    />
                  </div>
                )}

                {(result.ems_summary || (hourly.trace_reasons ?? hourly.trace_reason)) && (
                  <div className="sec card">
                    <div className="card-header">
                      <h3>
                        {tr(
                          lang,
                          "EMS Energy Allocation & Decision Summary",
                          "Ringkasan Alokasi & Keputusan EMS",
                          "EMSエネルギー配分・運転判断サマリー",
                        )}
                      </h3>
                      <span className="chip">{result.dispatch_strategy ?? config.simulation.dispatch_strategy}</span>
                    </div>

                    {result.ems_summary && (() => {
                      const alloc = result.ems_summary.pv_allocation_kwh;
                      const totalPvAlloc =
                        alloc.to_load_kwh +
                        alloc.to_bess_kwh +
                        alloc.to_grid_direct_kwh +
                        alloc.curtailed_kwh;
                      const pct = (v: number) =>
                        totalPvAlloc > 0 ? Math.round((v / totalPvAlloc) * 1000) / 10 : 0;
                      const segments = [
                        {
                          key: "load",
                          label: tr(lang, "To Load", "Ke Beban", "負荷へ"),
                          kwh: alloc.to_load_kwh,
                          color: "var(--series-pv)",
                        },
                        {
                          key: "bess",
                          label: tr(lang, "To Battery", "Ke Baterai", "蓄電池へ"),
                          kwh: alloc.to_bess_kwh,
                          color: "var(--series-bess)",
                        },
                        {
                          key: "grid",
                          label: tr(lang, "To Grid", "Ke Grid", "系統へ"),
                          kwh: alloc.to_grid_direct_kwh,
                          color: "var(--series-grid)",
                        },
                        {
                          key: "curtail",
                          label: tr(lang, "Curtailed", "Terpangkas (Curtail)", "出力抑制"),
                          kwh: alloc.curtailed_kwh,
                          color: "var(--series-unmet)",
                        },
                      ];
                      return (
                        <>
                          {totalPvAlloc > 0 && (
                            <div style={{ marginBottom: "0.875rem" }}>
                              <div className="note" style={{ marginBottom: "0.375rem" }}>
                                {tr(
                                  lang,
                                  "Annual PV Energy Destination (Year 1)",
                                  "Arah Penyaluran Energi PV Tahunan (Tahun 1)",
                                  "年間PV発電エネルギー配分（1年目）",
                                )}
                              </div>
                              <div
                                role="img"
                                aria-label={tr(
                                  lang,
                                  "PV energy allocation bar",
                                  "Batang proporsi penyaluran energi PV",
                                  "PVエネルギー配分バー",
                                )}
                                style={{
                                  display: "flex",
                                  height: "14px",
                                  borderRadius: "var(--radius-sm)",
                                  overflow: "hidden",
                                  border: "1px solid var(--border)",
                                  background: "var(--surface-subtle)",
                                }}
                              >
                                {segments.map((seg) =>
                                  seg.kwh > 0 ? (
                                    <div
                                      key={seg.key}
                                      style={{
                                        width: `${pct(seg.kwh)}%`,
                                        background: seg.color,
                                      }}
                                    />
                                  ) : null,
                                )}
                              </div>
                              <div
                                style={{
                                  display: "grid",
                                  gridTemplateColumns: "repeat(auto-fit, minmax(10.5rem, 1fr))",
                                  gap: "0.5rem",
                                  marginTop: "0.5rem",
                                }}
                              >
                                {segments.map((seg) => (
                                  <div
                                    key={seg.key}
                                    style={{
                                      padding: "0.5rem 0.625rem",
                                      borderRadius: "var(--radius-sm)",
                                      border: "1px solid var(--border)",
                                      background: "var(--surface-subtle)",
                                    }}
                                  >
                                    <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", fontSize: "0.78rem", color: "var(--muted)" }}>
                                      <span style={{ width: 9, height: 9, borderRadius: 2, background: seg.color, display: "inline-block" }} />
                                      <span>{seg.label}</span>
                                    </div>
                                    <div className="tabular-nums" style={{ fontWeight: 700, color: "var(--navytext)", marginTop: "0.15rem" }}>
                                      {formatNumber(seg.kwh, lang, 0)} kWh ({pct(seg.kwh)}%)
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {result.ems_summary.pv_group_breakdown.length > 0 && (
                            <div className="tw tw-auto" tabIndex={0} role="region" aria-label={tr(lang, "PV group routing breakdown", "Rincian routing grup PV", "PVグループ別配分")} style={{ marginBottom: "0.875rem" }}>
                              <table className="sens-main">
                                <caption>
                                  {tr(lang, "PV Group Routing Breakdown (Year 1)", "Rincian Penyaluran per Grup PV (Tahun 1)", "PVグループ別送電実績（1年目）")}
                                </caption>
                                <thead>
                                  <tr>
                                    <th scope="col">{tr(lang, "PV Group", "Grup PV", "PVグループ")}</th>
                                    <th scope="col">{tr(lang, "Target", "Tujuan", "送電先")}</th>
                                    <th scope="col">{tr(lang, "Share", "Porsi", "割合")}</th>
                                    <th scope="col">{tr(lang, "Energy (kWh)", "Energi (kWh)", "電力量 (kWh)")}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {result.ems_summary.pv_group_breakdown.map((grp) => (
                                    <tr key={grp.group_id}>
                                      <th scope="row" style={{ textAlign: "left" }}>{grp.label}</th>
                                      <td style={{ textAlign: "left" }}>{formatPvRoutingTargetLabel(grp.target, lang)}</td>
                                      <td className="tabular-nums">{Math.round(grp.share_fraction * 1000) / 10}%</td>
                                      <td className="tabular-nums">{formatNumber(grp.energy_kwh, lang, 0)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {result.ems_summary.decision_hours.length > 0 && (
                            <div style={{ marginBottom: "0.75rem" }}>
                              <div className="note" style={{ marginBottom: "0.375rem" }}>
                                {tr(lang, "Active EMS Operating Hours (Year 1)", "Distribusi Jam Keputusan EMS (Tahun 1)", "EMS動作モード別年間時間")}
                              </div>
                              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                                {result.ems_summary.decision_hours.map((item) => (
                                  <span key={item.category} className="chip tabular-nums">
                                    {formatEmsDecisionCategoryLabel(item.category, lang)}: {formatNumber(item.hours, lang, 0)} j ({item.share_pct}%)
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}

                    {(hourly.trace_reasons ?? hourly.trace_reason) && (() => {
                      const traceList = (hourly.trace_reasons ?? hourly.trace_reason)!;
                      const rawTrace = traceList[inspectStepIdx] ?? "";
                      return (
                        <div style={{ borderTop: "1px solid var(--border)", paddingTop: "0.75rem" }}>
                          <div className="actions-inline" style={{ justifyContent: "space-between", marginBottom: "0.375rem" }}>
                            <strong>{tr(lang, "Hourly EMS Decision Inspector", "Inspeksi Jejak Keputusan EMS Per Jam", "時間別EMS判断インスペクタ")}</strong>
                            <span className="chip">{hourly.local_time[inspectStepIdx]}</span>
                          </div>
                          <div className="fld" style={{ marginTop: 0 }}>
                            <div className="label-row">
                              <label htmlFor="inspect-hour">
                                {tr(lang, "Slide to inspect hour in selected window", "Geser Jam Inspeksi pada Jendela Terpilih", "選択期間内の時間帯を検査")}
                              </label>
                              <span className="unit tabular-nums">
                                {tr(lang, "Step", "Langkah", "ステップ")} #{inspectStepIdx}
                              </span>
                            </div>
                            <input
                              id="inspect-hour"
                              type="range"
                              className="range-slider"
                              min={0}
                              max={Math.max(0, endStep - startStep - 1)}
                              value={Math.min(inspectHourOffset, Math.max(0, endStep - startStep - 1))}
                              onChange={(e) => setInspectHourOffset(Number(e.target.value))}
                            />
                          </div>
                          <p className="note sec" style={{ color: "var(--text)" }}>
                            <strong>{tr(lang, "EMS Decision:", "Keputusan EMS:", "EMS判断:")}</strong>{" "}
                            {formatEmsTraceReason(rawTrace, lang)}
                          </p>
                          <p className="note tabular-nums">
                            {tr(lang, "Load", "Beban", "負荷")}: {hourly.load_kw[inspectStepIdx]} kW | PV: {hourly.pv_generation_kw[inspectStepIdx]} kW | Biomass: {hourly.biomass_generation_kw[inspectStepIdx]} kW | Diesel: {hourly.diesel_generation_kw?.[inspectStepIdx] ?? 0} kW | Charge: {hourly.bess_charge_kw[inspectStepIdx]} kW | Discharge: {hourly.bess_discharge_kw[inspectStepIdx]} kW
                          </p>
                          <p className="note" style={{ fontSize: "0.75rem", marginTop: "0.25rem" }}>
                            <small><code>{rawTrace}</code></small>
                          </p>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {durationData && (
                  <div className="sec chart-card">
                    <div className="chart-head">
                      <h3>{lang === "en" ? "Load & Generation Duration Curve (Year 1)" : "Kurva Durasi Beban & Pembangkitan (Tahun 1)"}</h3>
                      <span className="chip">{durationData.percentLabels.length} titik sampel dari 8.760 jam</span>
                    </div>
                    <EChart
                      option={durationOption}
                      height={300}
                      ariaLabel="Kurva durasi beban, beban terpenuhi, PV, dan Biomass sepanjang 8.760 jam Tahun 1."
                    />
                    <details className="more">
                      <summary>{lang === "en" ? "Duration curve statistics table" : "Ringkasan statistik kurva durasi (alternatif teks)"}</summary>
                      <div className="tw tw-auto" tabIndex={0} role="region" aria-label="Ringkasan statistik kurva durasi">
                        <table className="sens-main">
                          <caption>Nilai puncak, median, dan minimum deret 8.760 jam (kW)</caption>
                          <thead>
                            <tr>
                              <th scope="col">Seri</th>
                              <th scope="col">Puncak (kW)</th>
                              <th scope="col">Median (kW)</th>
                              <th scope="col">Minimum (kW)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {durationData.stats.map((st) => (
                              <tr key={st.key}>
                                <th scope="row">{st.key}</th>
                                <td>{formatNumber(st.peakKw, lang, 2)}</td>
                                <td>{formatNumber(st.medianKw, lang, 2)}</td>
                                <td>{formatNumber(st.minKw, lang, 2)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Panel 3: Peta Panas 8.760 Jam */}
        {activeTab === "heatmap" && (
          <div id="panel-heatmap" role="tabpanel" aria-labelledby="tab-heatmap">
            {!hourly ? (
              <div className="state">
                <h3>Data per jam 8.760 langkah tidak tersedia</h3>
                <p>Jalankan simulasi ulang untuk menampilkan peta panas tahunan.</p>
              </div>
            ) : (
              <div className="chart-card">
                <div className="chart-head">
                  <h3>{lang === "en" ? "Annual 8760-Hour Heatmap (365 Days x 24 Hours)" : "Peta Panas Tahunan 8.760 Jam (365 Hari x 24 Jam)"}</h3>
                  <div className="actions-inline">
                    {([
                      ["load", lang === "en" ? "Load (kW)" : "Beban (kW)"],
                      ["pv", "PV (kW)"],
                      ...(hourly.bess_soc_fraction ? [["soc", "SOC BESS (%)"]] : []),
                      ["unmet", "Unmet Load (kW)"],
                    ] as Array<[HeatmapMetric, string]>).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        className={`btn btn-sm ${heatmapMetric === m ? "primary" : "ghost"}`}
                        onClick={() => setHeatmapMetric(m)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <EChart
                  option={heatmapOption}
                  height={380}
                  ariaLabel={`Peta panas 8760 jam untuk metrik ${heatmapMetric}. Minimum ${heatmapData.min}, rata-rata ${heatmapData.avg.toFixed(1)}, maksimum ${heatmapData.max} ${heatmapData.unit}.`}
                />

                <p className="note sec tabular-nums">
                  Ringkasan statistik ({heatmapData.unit}): Minimum = {formatNumber(heatmapData.min, lang, 2)}, Rata-rata = {formatNumber(heatmapData.avg, lang, 2)}, Maksimum = {formatNumber(heatmapData.max, lang, 2)}.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Panel 4: Keuangan & Arus Kas */}
        {activeTab === "finance" && (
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
        )}

        {/* Panel 5: Neraca & Audit Energi */}
        {activeTab === "audit" && (
          <div id="panel-audit" role="tabpanel" aria-labelledby="tab-audit">
            <EnergyAuditTab
              config={config}
              audit={result.energy_audit}
              projectName={result.project_name}
            />
          </div>
        )}
      </div>

      <p className="note sec">
        Sumber cuaca: {result.weather_source.dataset ?? result.weather_source.provider} ({result.weather_source.period ?? "TMY"}), zona waktu {result.weather_source.timezone}. Mesin v{result.engine_version}, kontrak v{result.contract_version}, hash konfigurasi <code>{result.config_hash.slice(0, 18)}...</code>, dihitung {result.calculated_at}.
      </p>
    </>
  );
}
