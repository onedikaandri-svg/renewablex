"use client";

import { useMemo } from "react";
import EChart, { getChartThemeColors, type EChartsOption } from "@/components/hybrid/EChart";
import type { getActiveComponents } from "@/lib/active-components";
import { formatNumber } from "@/lib/format";
import { buildDurationCurveSeries } from "@/lib/hybrid-charts";
import {
  formatEmsDecisionCategoryLabel,
  formatEmsTraceReason,
  formatPvRoutingTargetLabel,
} from "@/lib/hybrid-ems-utils";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";
import { tr, type usePreferences } from "@/lib/preferences";

type DashboardLang = ReturnType<typeof usePreferences>["lang"];
type ChartThemeColors = ReturnType<typeof getChartThemeColors>;
type ActiveComponents = ReturnType<typeof getActiveComponents>;

interface DispatchTabPanelProps {
  config: HybridProjectConfig;
  result: HybridSimulateResponse;
  lang: DashboardLang;
  colors: ChartThemeColors;
  active: ActiveComponents;
  startDay: number;
  windowDays: 1 | 3 | 7;
  inspectHourOffset: number;
  onStartDayChange: (day: number) => void;
  onWindowDaysChange: (days: 1 | 3 | 7) => void;
  onInspectHourOffsetChange: (offset: number) => void;
}

export default function DispatchTabPanel({
  config,
  result,
  lang,
  colors,
  active,
  startDay,
  windowDays,
  inspectHourOffset,
  onStartDayChange,
  onWindowDaysChange,
  onInspectHourOffsetChange,
}: DispatchTabPanelProps) {
  const hourly = result.hourly_year_1;
  const maxStartDay = Math.max(1, 366 - windowDays);
  const clampedStartDay = Math.min(startDay, maxStartDay);
  const startStep = (clampedStartDay - 1) * 24;
  const endStep = Math.min(startStep + windowDays * 24, hourly?.steps_count ?? 8760);
  const inspectStepIdx = Math.min(startStep + inspectHourOffset, (hourly?.steps_count ?? 1) - 1);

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
  }, [hourly, startStep, endStep, colors, lang, active]);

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

  return (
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
                  onChange={(e) => onStartDayChange(Number(e.target.value))}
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
                      onClick={() => onWindowDaysChange(d)}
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
                        onChange={(e) => onInspectHourOffsetChange(Number(e.target.value))}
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
  );
}
