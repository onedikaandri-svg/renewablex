"use client";

import { useMemo } from "react";
import EChart, { getChartThemeColors, type EChartsOption } from "@/components/hybrid/EChart";
import { formatAuditPowerValue, getAuditMonthName } from "@/lib/energy-audit-utils";
import { formatNumber } from "@/lib/format";
import type {
  AuditFilterMode,
  EnergyAuditHourlyRow,
  HybridAuditHourlyResponse,
} from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";

export default function HourlyForensicInspector({
  inspectorData,
  loading,
  error,
  selectedDayOfYear,
  selectedMonth,
  filterMode,
  offset,
  limit,
  selectedHourProof,
  onChangeDay,
  onChangeMonth,
  onChangeFilter,
  onChangeOffset,
  onSelectHourRow,
}: {
  inspectorData: HybridAuditHourlyResponse | null;
  loading: boolean;
  error: string | null;
  selectedDayOfYear: number;
  selectedMonth: number | null;
  filterMode: AuditFilterMode;
  offset: number;
  limit: number;
  selectedHourProof: EnergyAuditHourlyRow | null;
  onChangeDay: (day: number) => void;
  onChangeMonth: (month: number | null) => void;
  onChangeFilter: (mode: AuditFilterMode) => void;
  onChangeOffset: (nextOffset: number) => void;
  onSelectHourRow: (row: EnergyAuditHourlyRow) => void;
}) {
  const { theme, lang } = usePreferences();
  const colors = useMemo(() => getChartThemeColors(theme), [theme]);
  const numLang = lang === "id" ? "id" : "en";

  const dayRows = inspectorData?.day_profile_24h ?? [];
  const activeProof = selectedHourProof ?? dayRows[12] ?? dayRows[0] ?? null;

  const chartOption = useMemo<EChartsOption>(() => {
    const labels = dayRows.map((r) => r.timestamp.split(" ")[1] ?? String(r.hour_index % 24));
    return {
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      legend: { top: 0, textStyle: { color: colors.text } },
      grid: { left: 50, right: 48, top: 68, bottom: 28 },
      xAxis: {
        type: "category",
        data: labels,
        axisLabel: { color: colors.muted },
        axisLine: { lineStyle: { color: colors.border } },
      },
      yAxis: [
        {
          type: "value",
          name: "kW",
          nameTextStyle: { color: colors.muted },
          axisLabel: { color: colors.muted },
          splitLine: { lineStyle: { color: colors.border } },
        },
        {
          type: "value",
          name: "SOC %",
          min: 0,
          max: 100,
          nameTextStyle: { color: colors.muted },
          axisLabel: { color: colors.muted },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: "PV",
          type: "bar",
          stack: "supply",
          color: colors.pv,
          data: dayRows.map((r) => r.pv_output_kw),
          markArea: {
            silent: true,
            itemStyle: { color: "rgba(217, 119, 6, 0.12)" },
            data: [[{ xAxis: "18:00" }, { xAxis: "21:00" }]],
          },
        },
        {
          name: tr(lang, "Biomass", "Biomassa", "バイオ"),
          type: "bar",
          stack: "supply",
          color: colors.biomass,
          data: dayRows.map((r) => r.biomass_kw),
        },
        {
          name: "Diesel",
          type: "bar",
          stack: "supply",
          color: colors.diesel,
          data: dayRows.map((r) => r.diesel_kw),
        },
        {
          name: "BESS Dis",
          type: "bar",
          stack: "supply",
          color: colors.bess,
          data: dayRows.map((r) => r.bess_discharge_kw),
        },
        {
          name: "Grid Imp",
          type: "bar",
          stack: "supply",
          color: colors.grid,
          data: dayRows.map((r) => r.grid_import_kw),
        },
        {
          name: tr(lang, "Load", "Beban", "負荷"),
          type: "line",
          smooth: false,
          color: colors.load,
          lineStyle: { width: 2, type: "dashed" },
          data: dayRows.map((r) => r.load_demand_kw),
        },
        {
          name: "SOC (%)",
          type: "line",
          yAxisIndex: 1,
          smooth: true,
          color: colors.bess,
          lineStyle: { width: 2 },
          data: dayRows.map((r) => r.bess_soc_pct),
        },
      ],
    };
  }, [dayRows, colors, lang]);

  const totalMatching = inspectorData?.total_matching_hours ?? 0;
  const canPrev = offset > 0;
  const canNext = offset + limit < totalMatching;

  const filterChips: Array<{ id: AuditFilterMode; label: string }> = [
    { id: "all", label: tr(lang, "All", "Semua", "すべて") },
    { id: "wbp", label: tr(lang, "WBP Hours", "Jam WBP", "WBP時間帯") },
    { id: "curtailment", label: tr(lang, "Has Curtailment", "Ada Curtailment", "出力抑制あり") },
    { id: "diesel_active", label: tr(lang, "Diesel Active", "Diesel Aktif", "ディーゼル稼働") },
    { id: "unmet", label: "Unmet Load" },
  ];

  return (
    <section
      aria-label={tr(lang, "Hourly Forensic Inspector", "Inspektor Forensik 8.760 Jam", "時間別フォレンジック検査")}
      style={{ display: "flex", flexDirection: "column", gap: "16px" }}
    >
      {/* Grafik 24 Jam + Kartu Bukti 1 Jam */}
      <div className="grid-2">
        <div className="chart-card" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div className="chart-head" style={{ flexWrap: "wrap", gap: "8px" }}>
            <div>
              <h3 style={{ margin: 0 }}>
                {tr(lang, "24-Hour Day Profile", "Profil Daya 24 Jam", "24時間電力プロファイル")}
              </h3>
              <p style={{ margin: "2px 0 0", fontSize: "0.8rem", color: "var(--muted)" }}>
                {tr(
                  lang,
                  "Shaded band marks WBP peak tariff (18:00-22:00).",
                  "Arsiran halus menandai zona WBP (18:00-22:00).",
                  "網掛けはWBPピーク時間帯 (18:00-22:00)。",
                )}
              </p>
            </div>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.82rem" }}>
              <span>{tr(lang, "Day", "Hari ke-", "日")}</span>
              <input
                type="number"
                min={1}
                max={365}
                value={selectedDayOfYear}
                onChange={(e) => {
                  const val = Math.max(1, Math.min(365, Number(e.target.value) || 1));
                  onChangeDay(val);
                }}
                style={{
                  width: "70px",
                  minHeight: "34px",
                  padding: "4px 8px",
                  borderRadius: "4px",
                  border: "1px solid var(--field-border)",
                  background: "var(--surface)",
                  color: "var(--text)",
                  fontVariantNumeric: "tabular-nums",
                }}
              />
            </label>
          </div>

          {loading && dayRows.length === 0 ? (
            <div style={{ padding: "40px 16px", textAlign: "center", color: "var(--muted)" }}>
              {tr(lang, "Loading 24h profile...", "Memuat profil 24 jam...", "24時間データ読込中...")}
            </div>
          ) : error ? (
            <div role="alert" style={{ padding: "12px", borderRadius: "4px", background: "var(--errbg)", color: "var(--errtext)" }}>
              {error}
            </div>
          ) : (
            <>
              <EChart
                option={chartOption}
                height={300}
                ariaLabel={tr(lang, "24-hour energy dispatch and SOC profile", "Grafik profil daya 24 jam dan SOC", "24時間需給・SOCグラフ")}
              />
              {dayRows.length > 0 && (
                <div>
                  <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginBottom: "4px" }}>
                    {tr(lang, "Select hour to inspect proof:", "Pilih jam untuk periksa bukti:", "検証時刻を選択:")}
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
                    {dayRows.map((r) => {
                      const hr = r.hour_index % 24;
                      const isSel = activeProof?.hour_index === r.hour_index;
                      return (
                        <button
                          key={r.hour_index}
                          type="button"
                          aria-pressed={isSel}
                          onClick={() => onSelectHourRow(r)}
                          style={{
                            minWidth: "34px",
                            minHeight: "30px",
                            padding: "2px 6px",
                            fontSize: "0.75rem",
                            fontVariantNumeric: "tabular-nums",
                            borderRadius: "4px",
                            cursor: "pointer",
                            border: isSel ? "1px solid var(--accent)" : "1px solid var(--border)",
                            background: isSel ? "var(--accent)" : "var(--surface-subtle)",
                            color: isSel ? "var(--btntext)" : "var(--text)",
                          }}
                        >
                          {String(hr).padStart(2, "0")}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Kartu Bukti Persamaan & Jejak Keputusan EMS (1 Jam Terpilih) */}
        <div className="chart-card" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <div className="chart-head" style={{ flexWrap: "wrap", gap: "8px" }}>
            <h3 style={{ margin: 0 }}>
              {tr(lang, "Hourly Equation Proof & EMS Trail", "Kartu Bukti Persamaan & Jejak EMS", "時間別収支証明・EMS判断")}
            </h3>
            {activeProof && (
              <span
                style={{
                  fontSize: "0.75rem",
                  fontWeight: 700,
                  padding: "2px 8px",
                  borderRadius: "4px",
                  background: activeProof.tariff_period === "WBP" ? "var(--warnbg)" : "var(--surface-subtle)",
                  color: activeProof.tariff_period === "WBP" ? "var(--warntext)" : "var(--navytext)",
                  border: "1px solid var(--border)",
                }}
              >
                {activeProof.timestamp} ({activeProof.tariff_period})
              </span>
            )}
          </div>

          {activeProof ? (
            <>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                  gap: "8px",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                <div style={{ padding: "8px 10px", borderRadius: "4px", background: "var(--surface-subtle)", border: "1px solid var(--border)" }}>
                  <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>{tr(lang, "Bus In", "Total Masuk", "総入力")}</div>
                  <div style={{ fontWeight: 700, color: "var(--navytext)" }}>{formatAuditPowerValue(activeProof.bus_in_kw, lang, 2)}</div>
                </div>
                <div style={{ padding: "8px 10px", borderRadius: "4px", background: "var(--surface-subtle)", border: "1px solid var(--border)" }}>
                  <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>{tr(lang, "Bus Out", "Total Keluar", "総出力")}</div>
                  <div style={{ fontWeight: 700, color: "var(--navytext)" }}>{formatAuditPowerValue(activeProof.bus_out_kw, lang, 2)}</div>
                </div>
                <div style={{ padding: "8px 10px", borderRadius: "4px", background: "var(--successbg)", border: "1px solid var(--success)" }}>
                  <div style={{ fontSize: "0.75rem", color: "var(--success)" }}>{tr(lang, "Balance Diff", "Selisih", "収支差")}</div>
                  <div style={{ fontWeight: 700, color: "var(--success)" }}>{formatAuditPowerValue(activeProof.balance_check_kw, lang, 3)}</div>
                </div>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "6px 12px",
                  fontSize: "0.82rem",
                  fontVariantNumeric: "tabular-nums",
                  padding: "8px 10px",
                  borderRadius: "4px",
                  border: "1px solid var(--border)",
                }}
              >
                <div>PV Output: <strong>{formatAuditPowerValue(activeProof.pv_output_kw, lang)}</strong></div>
                <div>Load Served: <strong>{formatAuditPowerValue(activeProof.load_served_kw, lang)}</strong></div>
                <div>{tr(lang, "Biomass", "Biomassa", "バイオ")}: <strong>{formatAuditPowerValue(activeProof.biomass_kw, lang)}</strong></div>
                <div>BESS Chg: <strong>{formatAuditPowerValue(activeProof.bess_charge_kw, lang)}</strong></div>
                <div>Diesel: <strong>{formatAuditPowerValue(activeProof.diesel_kw, lang)}</strong></div>
                <div>Grid Exp: <strong>{formatAuditPowerValue(activeProof.grid_export_kw, lang)}</strong></div>
                <div>BESS Dis: <strong>{formatAuditPowerValue(activeProof.bess_discharge_kw, lang)}</strong></div>
                <div>{tr(lang, "Losses", "Rugi", "損失")}: <strong>{formatAuditPowerValue(activeProof.system_losses_kw, lang)}</strong></div>
                <div>Grid Imp: <strong>{formatAuditPowerValue(activeProof.grid_import_kw, lang)}</strong></div>
                <div>Curtail / Unmet: <strong>{formatNumber(activeProof.pv_curtailed_kw, numLang, 1)} / {formatNumber(activeProof.unmet_load_kw, numLang, 1)} kW</strong></div>
              </div>

              <div
                style={{
                  padding: "10px 12px",
                  borderRadius: "6px",
                  background: "var(--surface-subtle)",
                  border: "1px solid var(--border)",
                }}
              >
                <div style={{ fontSize: "0.76rem", fontWeight: 700, color: "var(--navytext)", marginBottom: "4px" }}>
                  {tr(lang, "EMS Decision Reason", "Alasan Keputusan EMS", "EMS制御理由")}
                </div>
                <div style={{ fontSize: "0.84rem", color: "var(--text)" }}>{activeProof.ems_reason}</div>
              </div>
            </>
          ) : (
            <div style={{ color: "var(--muted)", fontSize: "0.85rem" }}>
              {tr(lang, "No hour selected.", "Belum ada jam yang dipilih.", "時刻が選択されていません。")}
            </div>
          )}
        </div>
      </div>

      {/* Tabel Deret Waktu 8.760 Jam (Paginated & Terfilter via Backend) */}
      <div className="chart-card" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        <div
          className="chart-head"
          style={{ flexWrap: "wrap", gap: "10px", justifyContent: "space-between", alignItems: "center" }}
        >
          <div>
            <h3 style={{ margin: 0 }}>
              {tr(lang, "8,760-Hour Time Series Inspector", "Tabel Deret Waktu 8.760 Jam", "8,760時間データ検査テーブル")}
            </h3>
            <p style={{ margin: "2px 0 0", fontSize: "0.8rem", color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
              {tr(lang, "Matching hours:", "Jam cocok:", "該当時間数:")} {formatNumber(totalMatching, numLang, 0)}
            </p>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
            {filterChips.map((chip) => {
              const active = filterMode === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChangeFilter(chip.id)}
                  style={{
                    minHeight: "34px",
                    padding: "4px 10px",
                    borderRadius: "4px",
                    fontSize: "0.78rem",
                    fontWeight: active ? 700 : 500,
                    cursor: "pointer",
                    border: active ? "1px solid var(--accent)" : "1px solid var(--border)",
                    background: active ? "var(--accent)" : "var(--surface)",
                    color: active ? "var(--btntext)" : "var(--text)",
                  }}
                >
                  {chip.label}
                </button>
              );
            })}

            <select
              aria-label={tr(lang, "Filter by month", "Filter bulan", "月で絞り込み")}
              value={selectedMonth ?? ""}
              onChange={(e) => onChangeMonth(e.target.value ? Number(e.target.value) : null)}
              style={{
                minHeight: "34px",
                padding: "4px 8px",
                borderRadius: "4px",
                border: "1px solid var(--field-border)",
                background: "var(--surface)",
                color: "var(--text)",
                fontSize: "0.8rem",
              }}
            >
              <option value="">{tr(lang, "All Months", "Semua Bulan", "全月")}</option>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  {getAuditMonthName(m, lang)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ width: "100%", overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: "960px", borderCollapse: "collapse", fontSize: "0.79rem" }}>
            <thead>
              <tr style={{ background: "var(--surface-subtle)", borderBottom: "1px solid var(--border)" }}>
                <th style={{ textAlign: "left", padding: "6px 8px" }}>Timestamp</th>
                <th style={{ textAlign: "left", padding: "6px 8px" }}>{tr(lang, "Zone", "Zona", "区分")}</th>
                <th style={{ textAlign: "right", padding: "6px 8px" }}>PV Out (kW)</th>
                <th style={{ textAlign: "right", padding: "6px 8px" }}>Bio/Dsl (kW)</th>
                <th style={{ textAlign: "right", padding: "6px 8px" }}>BESS Dis/Chg</th>
                <th style={{ textAlign: "right", padding: "6px 8px" }}>Grid Imp/Exp</th>
                <th style={{ textAlign: "right", padding: "6px 8px" }}>Load (kW)</th>
                <th style={{ textAlign: "right", padding: "6px 8px" }}>Curtail (kW)</th>
                <th style={{ textAlign: "right", padding: "6px 8px" }}>SOC (%)</th>
                <th style={{ textAlign: "right", padding: "6px 8px" }}>Check (kW)</th>
              </tr>
            </thead>
            <tbody style={{ fontVariantNumeric: "tabular-nums" }}>
              {(inspectorData?.rows ?? []).map((row) => {
                const isSelected = activeProof?.hour_index === row.hour_index;
                return (
                  <tr
                    key={row.hour_index}
                    onClick={() => onSelectHourRow(row)}
                    style={{
                      borderBottom: "1px solid var(--border)",
                      cursor: "pointer",
                      background: isSelected ? "var(--surface-subtle)" : "transparent",
                    }}
                  >
                    <td style={{ padding: "5px 8px", fontWeight: isSelected ? 700 : 400 }}>{row.timestamp}</td>
                    <td style={{ padding: "5px 8px" }}>{row.tariff_period}</td>
                    <td style={{ padding: "5px 8px", textAlign: "right" }}>{formatNumber(row.pv_output_kw, numLang, 1)}</td>
                    <td style={{ padding: "5px 8px", textAlign: "right" }}>
                      {formatNumber(row.biomass_kw + row.diesel_kw, numLang, 1)}
                    </td>
                    <td style={{ padding: "5px 8px", textAlign: "right" }}>
                      {formatNumber(row.bess_discharge_kw, numLang, 1)} / {formatNumber(row.bess_charge_kw, numLang, 1)}
                    </td>
                    <td style={{ padding: "5px 8px", textAlign: "right" }}>
                      {formatNumber(row.grid_import_kw, numLang, 1)} / {formatNumber(row.grid_export_kw, numLang, 1)}
                    </td>
                    <td style={{ padding: "5px 8px", textAlign: "right" }}>{formatNumber(row.load_served_kw, numLang, 1)}</td>
                    <td style={{ padding: "5px 8px", textAlign: "right" }}>{formatNumber(row.pv_curtailed_kw, numLang, 1)}</td>
                    <td style={{ padding: "5px 8px", textAlign: "right" }}>{formatNumber(row.bess_soc_pct, numLang, 1)}</td>
                    <td style={{ padding: "5px 8px", textAlign: "right" }}>{formatNumber(row.balance_check_kw, numLang, 3)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <span style={{ fontSize: "0.8rem", color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
            {totalMatching === 0
              ? tr(lang, "0 rows", "0 baris", "0件")
              : `${offset + 1}..${Math.min(offset + limit, totalMatching)} / ${totalMatching}`}
          </span>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              className="btn-secondary"
              disabled={!canPrev || loading}
              onClick={() => onChangeOffset(Math.max(0, offset - limit))}
              style={{ minHeight: "36px" }}
            >
              {tr(lang, "Previous", "Sebelumnya", "前へ")}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={!canNext || loading}
              onClick={() => onChangeOffset(offset + limit)}
              style={{ minHeight: "36px" }}
            >
              {tr(lang, "Next", "Berikutnya", "次へ")}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
