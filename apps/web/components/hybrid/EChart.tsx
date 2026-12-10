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
      text: "#F5F3EF",
      muted: "#A8A29E",
      border: "#3A3531",
      surface: "#24211E",
      pv: "#A78BFA",
      bess: "#38BDF8",
      biomass: "#FBBF24",
      diesel: "#94A3B8",
      load: "#E2E8F0",
      grid: "#4ADE80",
      unmet: "#F87171",
      accent: "#F5F3EF",
    };
  }
  return {
    text: "#1C1917",
    muted: "#57534E",
    border: "#E8E5DE",
    surface: "#FFFFFF",
    pv: "#533AFD",
    bess: "#0369A1",
    biomass: "#9A4307",
    diesel: "#475569",
    load: "#1C1917",
    grid: "#166534",
    unmet: "#B42318",
    accent: "#1C1917",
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
