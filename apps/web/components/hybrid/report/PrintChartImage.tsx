"use client";

import { useEffect, useState } from "react";
import * as echarts from "echarts/core";
import { BarChart, HeatmapChart, LineChart, ScatterChart } from "echarts/charts";
import { GridComponent, LegendComponent, VisualMapComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import type { EChartsOption } from "@/components/hybrid/EChart";

echarts.use([
  BarChart,
  LineChart,
  HeatmapChart,
  ScatterChart,
  GridComponent,
  LegendComponent,
  VisualMapComponent,
  CanvasRenderer,
]);

/**
 * Merender EChartsOption secara offscreen pada tema cetak terang (#FFFFFF)
 * dan mengonversinya menjadi gambar PNG beresolusi tinggi (pixelRatio: 2)
 * agar stabil dan tidak kosong saat dicetak lewat dialog print browser.
 */
export default function PrintChartImage({
  option,
  width = 760,
  height = 260,
  title,
  caption,
  alt,
}: {
  option: EChartsOption | null;
  width?: number;
  height?: number;
  title: string;
  caption?: string;
  alt?: string;
}) {
  const [dataUrl, setDataUrl] = useState<string>("");

  useEffect(() => {
    if (!option || typeof document === "undefined") {
      setDataUrl("");
      return;
    }

    const host = document.createElement("div");
    host.style.position = "fixed";
    host.style.left = "-99999px";
    host.style.top = "0";
    host.style.width = `${width}px`;
    host.style.height = `${height}px`;
    host.style.pointerEvents = "none";
    document.body.appendChild(host);

    let chart: echarts.ECharts | null = null;
    try {
      chart = echarts.init(host, undefined, {
        renderer: "canvas",
        width,
        height,
      });
      chart.setOption({
        ...option,
        animation: false,
        backgroundColor: "#FFFFFF",
      });
      const url = chart.getDataURL({
        type: "png",
        pixelRatio: 2,
        backgroundColor: "#FFFFFF",
      });
      setDataUrl(url);
    } catch {
      setDataUrl("");
    } finally {
      if (chart) chart.dispose();
      host.remove();
    }
  }, [option, width, height]);

  if (!option) return null;

  return (
    <figure className="print-chart-figure">
      <div className="print-chart-head">
        <strong>{title}</strong>
        {caption ? <span className="print-chart-caption">{caption}</span> : null}
      </div>
      {dataUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={dataUrl}
          alt={alt ?? title}
          className="print-chart-img"
          width={width}
          height={height}
        />
      ) : (
        <div className="print-chart-placeholder" style={{ height: `${height}px` }}>
          Memuat grafik cetak...
        </div>
      )}
    </figure>
  );
}
