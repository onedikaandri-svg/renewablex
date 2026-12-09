"use client";

import { useMemo } from "react";
import EChart, { getChartThemeColors, type EChartsOption } from "@/components/hybrid/EChart";
import type { HeatmapMetric } from "@/components/hybrid/dashboard/constants";
import { formatNumber } from "@/lib/format";
import type { HybridSimulateResponse } from "@/lib/hybrid-types";
import type { usePreferences } from "@/lib/preferences";

type DashboardLang = ReturnType<typeof usePreferences>["lang"];
type ChartThemeColors = ReturnType<typeof getChartThemeColors>;

interface HeatmapTabPanelProps {
  result: HybridSimulateResponse;
  lang: DashboardLang;
  colors: ChartThemeColors;
  heatmapMetric: HeatmapMetric;
  onHeatmapMetricChange: (metric: HeatmapMetric) => void;
}

export default function HeatmapTabPanel({
  result,
  lang,
  colors,
  heatmapMetric,
  onHeatmapMetricChange,
}: HeatmapTabPanelProps) {
  const hourly = result.hourly_year_1;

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

  return (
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
                  onClick={() => onHeatmapMetricChange(m)}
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
  );
}
