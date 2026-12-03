"use client";

import {
  formatAuditEnergyValue,
  getAuditMonthName,
  getCriticalMomentTitle,
  representativeDayOfMonth,
  type AuditDisplayUnit,
} from "@/lib/energy-audit-utils";
import { formatNumber } from "@/lib/format";
import type {
  EnergyAuditCriticalMoment,
  EnergyAuditMonthlyRow,
} from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";

export default function MonthlyMatrixAndMoments({
  monthlyMatrix,
  criticalMoments,
  busTotals,
  unit,
  selectedMomentId,
  onSelectMonth,
  onSelectMoment,
}: {
  monthlyMatrix: EnergyAuditMonthlyRow[];
  criticalMoments: EnergyAuditCriticalMoment[];
  busTotals: {
    totalInKwh: number;
    pvAcKwh: number;
    biomassKwh: number;
    dieselKwh: number;
    bessDisKwh: number;
    gridImpKwh: number;
    loadServedKwh: number;
    bessChgKwh: number;
    gridExpKwh: number;
    lossesKwh: number;
    curtailedKwh: number;
    unmetKwh: number;
  };
  unit: AuditDisplayUnit;
  selectedMomentId: string | null;
  onSelectMonth: (month: number, dayOfYear: number) => void;
  onSelectMoment: (moment: EnergyAuditCriticalMoment) => void;
}) {
  const { lang } = usePreferences();
  const numLang = lang === "id" ? "id" : "en";
  const fmtCell = (val: number) =>
    formatAuditEnergyValue(val, unit, Math.max(busTotals.totalInKwh, 1), lang);

  return (
    <section
      aria-label={tr(lang, "Monthly Matrix and Critical Moments", "Matriks 12 Bulan dan Momen Kritis", "月別収支・重要時点")}
      style={{ display: "flex", flexDirection: "column", gap: "16px" }}
    >
      {/* 6 Tombol Momen Kritis (Proof Jumps) */}
      <div className="chart-card">
        <div className="chart-head" style={{ marginBottom: "10px" }}>
          <div>
            <h3 style={{ margin: 0 }}>
              {tr(lang, "Critical Moments (Proof Jumps)", "Momen Kritis (Lompatan Bukti)", "重要時点 (検証ジャンプ)")}
            </h3>
            <p style={{ margin: "2px 0 0", fontSize: "0.8rem", color: "var(--muted)" }}>
              {tr(
                lang,
                "Click any extreme hour to inspect its 24h profile and EMS decision trail below.",
                "Klik jam ekstrem untuk melompat ke profil 24 jam dan jejak keputusan EMS di bawah.",
                "極値時点をクリックすると下の24時間プロファイルとEMS理由へ移動します。",
              )}
            </p>
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: "10px",
          }}
        >
          {criticalMoments.map((m) => {
            const active = selectedMomentId === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelectMoment(m)}
                style={{
                  textAlign: "left",
                  padding: "10px 12px",
                  borderRadius: "6px",
                  minHeight: "64px",
                  cursor: "pointer",
                  background: active ? "var(--surface-subtle)" : "var(--surface)",
                  border: active ? "2px solid var(--accent)" : "1px solid var(--border)",
                  color: "var(--text)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "4px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                  <span style={{ fontWeight: 600, fontSize: "0.85rem", color: "var(--navytext)" }}>
                    {getCriticalMomentTitle(m.id, lang)}
                  </span>
                  <span
                    style={{
                      fontSize: "0.72rem",
                      fontWeight: 700,
                      padding: "1px 6px",
                      borderRadius: "4px",
                      background: m.tariff_period === "WBP" ? "var(--warnbg)" : "var(--surface-subtle)",
                      color: m.tariff_period === "WBP" ? "var(--warntext)" : "var(--muted)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    {m.tariff_period}
                  </span>
                </div>
                <div style={{ fontWeight: 700, fontSize: "0.95rem", color: "var(--accent)", fontVariantNumeric: "tabular-nums" }}>
                  {formatNumber(m.metric_value, numLang, 2)} {m.metric_unit}
                </div>
                <div style={{ fontSize: "0.76rem", color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
                  {m.timestamp}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Matriks 12 Bulan */}
      <div className="chart-card">
        <div className="chart-head" style={{ marginBottom: "10px" }}>
          <div>
            <h3 style={{ margin: 0 }}>
              {tr(lang, "12-Month Energy Matrix", "Matriks Neraca Energi 12 Bulan", "12ヶ月エネルギー収支表")}
            </h3>
            <p style={{ margin: "2px 0 0", fontSize: "0.8rem", color: "var(--muted)" }}>
              {tr(
                lang,
                "Select a month row to inspect a representative 24-hour day in the forensic inspector.",
                "Klik baris bulan untuk memuat hari representatif pada inspektor forensik di bawah.",
                "月行をクリックすると代表日の24時間プロファイルを読み込みます。",
              )}
            </p>
          </div>
        </div>

        <div style={{ width: "100%", overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: "960px", borderCollapse: "collapse", fontSize: "0.8rem" }}>
            <thead>
              <tr style={{ background: "var(--surface-subtle)", borderBottom: "1px solid var(--border)" }}>
                <th style={{ textAlign: "left", padding: "7px 8px" }}>{tr(lang, "Month", "Bulan", "月")}</th>
                <th style={{ textAlign: "right", padding: "7px 8px" }}>PV AC</th>
                <th style={{ textAlign: "right", padding: "7px 8px" }}>{tr(lang, "Biomass", "Biomassa", "バイオ")}</th>
                <th style={{ textAlign: "right", padding: "7px 8px" }}>Diesel</th>
                <th style={{ textAlign: "right", padding: "7px 8px" }}>BESS Dis</th>
                <th style={{ textAlign: "right", padding: "7px 8px" }}>Grid Imp</th>
                <th style={{ textAlign: "right", padding: "7px 8px" }}>{tr(lang, "Load Served", "Beban", "供給負荷")}</th>
                <th style={{ textAlign: "right", padding: "7px 8px" }}>BESS Chg</th>
                <th style={{ textAlign: "right", padding: "7px 8px" }}>Grid Exp</th>
                <th style={{ textAlign: "right", padding: "7px 8px" }}>Curtail</th>
                <th style={{ textAlign: "right", padding: "7px 8px" }}>{tr(lang, "Losses", "Rugi", "損失")}</th>
                <th style={{ textAlign: "right", padding: "7px 8px" }}>Unmet</th>
              </tr>
            </thead>
            <tbody style={{ fontVariantNumeric: "tabular-nums" }}>
              {monthlyMatrix.map((row) => (
                <tr
                  key={row.month}
                  onClick={() => onSelectMonth(row.month, representativeDayOfMonth(row.month))}
                  style={{ borderBottom: "1px solid var(--border)", cursor: "pointer" }}
                >
                  <td style={{ padding: "6px 8px", fontWeight: 600, color: "var(--navytext)" }}>
                    {getAuditMonthName(row.month, lang)}
                  </td>
                  <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmtCell(row.pv_ac_kwh)}</td>
                  <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmtCell(row.biomass_kwh)}</td>
                  <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmtCell(row.diesel_kwh)}</td>
                  <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmtCell(row.bess_discharge_kwh)}</td>
                  <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmtCell(row.grid_import_kwh)}</td>
                  <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmtCell(row.load_served_kwh)}</td>
                  <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmtCell(row.bess_charge_kwh)}</td>
                  <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmtCell(row.grid_export_kwh)}</td>
                  <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmtCell(row.pv_curtailed_kwh)}</td>
                  <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmtCell(row.system_losses_kwh)}</td>
                  <td
                    style={{
                      padding: "6px 8px",
                      textAlign: "right",
                      color: row.unmet_load_kwh > 0 ? "var(--errtext)" : "inherit",
                    }}
                  >
                    {fmtCell(row.unmet_load_kwh)}
                  </td>
                </tr>
              ))}
              <tr style={{ background: "var(--surface-subtle)", fontWeight: 700, color: "var(--navytext)" }}>
                <td style={{ padding: "7px 8px" }}>{tr(lang, "Total", "Total", "合計")}</td>
                <td style={{ padding: "7px 8px", textAlign: "right" }}>{fmtCell(busTotals.pvAcKwh)}</td>
                <td style={{ padding: "7px 8px", textAlign: "right" }}>{fmtCell(busTotals.biomassKwh)}</td>
                <td style={{ padding: "7px 8px", textAlign: "right" }}>{fmtCell(busTotals.dieselKwh)}</td>
                <td style={{ padding: "7px 8px", textAlign: "right" }}>{fmtCell(busTotals.bessDisKwh)}</td>
                <td style={{ padding: "7px 8px", textAlign: "right" }}>{fmtCell(busTotals.gridImpKwh)}</td>
                <td style={{ padding: "7px 8px", textAlign: "right" }}>{fmtCell(busTotals.loadServedKwh)}</td>
                <td style={{ padding: "7px 8px", textAlign: "right" }}>{fmtCell(busTotals.bessChgKwh)}</td>
                <td style={{ padding: "7px 8px", textAlign: "right" }}>{fmtCell(busTotals.gridExpKwh)}</td>
                <td style={{ padding: "7px 8px", textAlign: "right" }}>{fmtCell(busTotals.curtailedKwh)}</td>
                <td style={{ padding: "7px 8px", textAlign: "right" }}>{fmtCell(busTotals.lossesKwh)}</td>
                <td style={{ padding: "7px 8px", textAlign: "right" }}>{fmtCell(busTotals.unmetKwh)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
