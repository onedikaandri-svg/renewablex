"use client";

import { useEffect, useRef } from "react";
import * as echarts from "echarts/core";
import { BarChart, HeatmapChart, LineChart, SankeyChart, ScatterChart } from "echarts/charts";
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  TooltipComponent,
  VisualMapComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { usePreferences } from "@/lib/preferences";

echarts.use([
  BarChart,
  LineChart,
  HeatmapChart,
  SankeyChart,
  ScatterChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  VisualMapComponent,
  MarkAreaComponent,
  MarkLineComponent,
  MarkPointComponent,
  CanvasRenderer,
]);

export type EChartsOption = echarts.EChartsCoreOption;

export interface ChartThemeColors {
  text: string;
  muted: string;
  border: string;
  surface: string;
  pv: string;
  bess: string;
  biomass: string;
  diesel: string;
  load: string;
  grid: string;
  unmet: string;
  accent: string;
}

export function getChartThemeColors(theme: "light" | "dark"): ChartThemeColors {
  if (theme === "dark") {
    return {
      text: "#F8FAFC",
      muted: "#94A3B8",
      border: "#273549",
      surface: "#111827",
      pv: "#2DD4BF",
      bess: "#38BDF8",
      biomass: "#FBBF24",
      diesel: "#94A3B8",
      load: "#F8FAFC",
      grid: "#4ADE80",
      unmet: "#F87171",
      accent: "#2DD4BF",
    };
  }
  return {
    text: "#0F172A",
    muted: "#475569",
    border: "#E2E8F0",
    surface: "#FFFFFF",
    pv: "#0F766E",
    bess: "#0369A1",
    biomass: "#9A4307",
    diesel: "#475569",
    load: "#0F172A",
    grid: "#166534",
    unmet: "#B42318",
    accent: "#0F766E",
  };
}

export default function EChart({
  option,
  height = 320,
  ariaLabel,
}: {
  option: EChartsOption;
  height?: number;
  ariaLabel: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const { theme } = usePreferences();

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const instance = echarts.init(el, undefined, { renderer: "canvas" });
    chartRef.current = instance;

    const ro = new ResizeObserver(() => {
      instance.resize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      instance.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!chartRef.current) return;
    chartRef.current.setOption(option, { notMerge: true });
  }, [option, theme]);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={ariaLabel}
      style={{ width: "100%", height: `${height}px` }}
    />
  );
}
