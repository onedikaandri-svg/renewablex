"use client";

import {
  formatAuditEnergyValue,
  type AuditDisplayUnit,
  type AuditTimeScope,
} from "@/lib/energy-audit-utils";
import { formatNumber } from "@/lib/format";
import type { EnergyAuditReport } from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";

export default function EnergyBalanceTable({
  audit,
  unit,
  onUnitChange,
  scope,
  onScopeChange,
}: {
  audit: EnergyAuditReport;
  unit: AuditDisplayUnit;
  onUnitChange: (next: AuditDisplayUnit) => void;
  scope: AuditTimeScope;
  onScopeChange: (next: AuditTimeScope) => void;
}) {
  const { lang } = usePreferences();
  const numLang = lang === "id" ? "id" : "en";
  const hasLifetime = Boolean(audit.lifetime_totals);
  const lt = audit.lifetime_totals;
  const useLifetime = scope === "lifetime" && hasLifetime && lt != null;

  const bb = audit.bus_balance;
  const pa = audit.primary_audit;

  const busIn = useLifetime
    ? {
        pv_ac: Math.max(lt.total_pv_generation_kwh - lt.total_curtailment_kwh, 0),
        biomass: lt.total_biomass_generation_kwh,
        diesel: lt.total_diesel_generation_kwh,
        bess_discharge: lt.total_bess_discharge_kwh,
        grid_import: lt.total_grid_import_kwh,
        total_in:
          Math.max(lt.total_pv_generation_kwh - lt.total_curtailment_kwh, 0) +
          lt.total_biomass_generation_kwh +
          lt.total_diesel_generation_kwh +
          lt.total_bess_discharge_kwh +
          lt.total_grid_import_kwh,
      }
    : {
        pv_ac: bb.inputs.pv_ac_kwh,
        biomass: bb.inputs.biomass_kwh,
        diesel: bb.inputs.diesel_kwh,
        bess_discharge: bb.inputs.bess_discharge_kwh,
        grid_import: bb.inputs.grid_import_kwh,
        total_in: bb.inputs.total_in_kwh,
      };

  const busOut = useLifetime
    ? {
        load_served: lt.total_served_load_kwh,
        bess_charge: lt.total_bess_charge_kwh,
        grid_export: lt.total_grid_export_kwh,
        system_losses: lt.total_system_losses_kwh,
        total_out:
          lt.total_served_load_kwh +
          lt.total_bess_charge_kwh +
          lt.total_grid_export_kwh +
          lt.total_system_losses_kwh,
      }
    : {
        load_served: bb.outputs.load_served_kwh,
        bess_charge: bb.outputs.bess_charge_kwh,
        grid_export: bb.outputs.grid_export_kwh,
        system_losses: bb.outputs.system_losses_kwh,
        total_out: bb.outputs.total_out_kwh,
      };

  const denom = Math.max(busIn.total_in, 1e-9);
  const diffKwh = useLifetime ? busIn.total_in - busOut.total_out : bb.balance_diff_kwh;

  const fmt = (val: number) => formatAuditEnergyValue(val, unit, denom, lang);

  return (
    <div className="chart-card" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <div
        className="chart-head"
        style={{ flexWrap: "wrap", gap: "8px", alignItems: "center", justifyContent: "space-between" }}
      >
        <h3 style={{ margin: 0 }}>
          {tr(lang, "Accounting Energy Balance", "Tabel Neraca Akuntansi Energi", "エネルギー会計収支表")}
        </h3>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
          <div
            role="group"
            aria-label={tr(lang, "Display unit", "Satuan tampilan", "表示単位")}
            style={{
              display: "inline-flex",
              border: "1px solid var(--border)",
              borderRadius: "4px",
              overflow: "hidden",
            }}
          >
            {(["kwh", "mwh", "pct"] as const).map((u) => {
              const active = unit === u;
              const label = u === "kwh" ? "kWh" : u === "mwh" ? "MWh" : "%";
              return (
                <button
                  key={u}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUnitChange(u)}
                  style={{
                    minHeight: "32px",
                    padding: "4px 10px",
                    border: "none",
                    cursor: "pointer",
                    fontSize: "0.78rem",
                    fontWeight: active ? 700 : 500,
                    background: active ? "var(--accent)" : "var(--surface)",
                    color: active ? "var(--btntext)" : "var(--text)",
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {hasLifetime && (
            <div
              role="group"
              aria-label={tr(lang, "Time scope", "Cakupan waktu", "対象期間")}
              style={{
                display: "inline-flex",
                border: "1px solid var(--border)",
                borderRadius: "4px",
                overflow: "hidden",
              }}
            >
              {(["year1", "lifetime"] as const).map((sc) => {
                const active = scope === sc;
                const label =
                  sc === "year1"
                    ? tr(lang, "Year 1", "Tahun 1", "1年目")
                    : tr(
                        lang,
                        `Total ${lt?.project_lifetime_years ?? 25}y`,
                        `Total ${lt?.project_lifetime_years ?? 25} Tahun`,
                        `${lt?.project_lifetime_years ?? 25}年累計`,
                      );
                return (
                  <button
                    key={sc}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onScopeChange(sc)}
                    style={{
                      minHeight: "32px",
                      padding: "4px 10px",
                      border: "none",
                      cursor: "pointer",
                      fontSize: "0.78rem",
                      fontWeight: active ? 700 : 500,
                      background: active ? "var(--accent)" : "var(--surface)",
                      color: active ? "var(--btntext)" : "var(--text)",
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Blok A: Neraca Bus Tertutup */}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.84rem" }}>
          <caption
            style={{
              textAlign: "left",
              fontWeight: 600,
              color: "var(--navytext)",
              marginBottom: "6px",
              fontSize: "0.85rem",
            }}
          >
            {tr(lang, "Block A: Closed AC Bus Balance", "Blok A: Neraca Bus AC Tertutup", "ブロックA: ACバス閉合収支")}
          </caption>
          <thead>
            <tr style={{ background: "var(--surface-subtle)", borderBottom: "1px solid var(--border)" }}>
              <th style={{ textAlign: "left", padding: "6px 8px", color: "var(--navytext)" }}>
                {tr(lang, "Energy In", "Energi Masuk", "入力エネルギー")}
              </th>
              <th style={{ textAlign: "right", padding: "6px 8px", color: "var(--navytext)" }}>
                {tr(lang, "Value", "Nilai", "値")}
              </th>
              <th style={{ textAlign: "left", padding: "6px 8px", color: "var(--navytext)" }}>
                {tr(lang, "Energy Out", "Energi Keluar", "出力エネルギー")}
              </th>
              <th style={{ textAlign: "right", padding: "6px 8px", color: "var(--navytext)" }}>
                {tr(lang, "Value", "Nilai", "値")}
              </th>
            </tr>
          </thead>
          <tbody style={{ fontVariantNumeric: "tabular-nums" }}>
            <tr style={{ borderBottom: "1px solid var(--border)" }}>
              <td style={{ padding: "6px 8px" }}>PV AC Output</td>
              <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmt(busIn.pv_ac)}</td>
              <td style={{ padding: "6px 8px" }}>{tr(lang, "Load Served", "Beban Terlayani", "供給負荷")}</td>
              <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmt(busOut.load_served)}</td>
            </tr>
            <tr style={{ borderBottom: "1px solid var(--border)" }}>
              <td style={{ padding: "6px 8px" }}>{tr(lang, "Biomass", "Biomassa", "バイオマス")}</td>
              <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmt(busIn.biomass)}</td>
              <td style={{ padding: "6px 8px" }}>BESS Charge</td>
              <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmt(busOut.bess_charge)}</td>
            </tr>
            <tr style={{ borderBottom: "1px solid var(--border)" }}>
              <td style={{ padding: "6px 8px" }}>Diesel</td>
              <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmt(busIn.diesel)}</td>
              <td style={{ padding: "6px 8px" }}>{tr(lang, "Grid Export", "Ekspor Grid", "系統売電")}</td>
              <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmt(busOut.grid_export)}</td>
            </tr>
            <tr style={{ borderBottom: "1px solid var(--border)" }}>
              <td style={{ padding: "6px 8px" }}>BESS Discharge</td>
              <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmt(busIn.bess_discharge)}</td>
              <td style={{ padding: "6px 8px" }}>{tr(lang, "System Losses", "Rugi Sistem", "システム損失")}</td>
              <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmt(busOut.system_losses)}</td>
            </tr>
            <tr style={{ borderBottom: "1px solid var(--border)" }}>
              <td style={{ padding: "6px 8px" }}>{tr(lang, "Grid Import", "Grid Impor", "系統買電")}</td>
              <td style={{ padding: "6px 8px", textAlign: "right" }}>{fmt(busIn.grid_import)}</td>
              <td style={{ padding: "6px 8px", color: "var(--muted)" }}>&nbsp;</td>
              <td style={{ padding: "6px 8px", textAlign: "right" }}>&nbsp;</td>
            </tr>
            <tr style={{ background: "var(--surface-subtle)", fontWeight: 700 }}>
              <td style={{ padding: "7px 8px", color: "var(--navytext)" }}>
                {tr(lang, "Total In", "Total Masuk", "総入力")}
              </td>
              <td style={{ padding: "7px 8px", textAlign: "right", color: "var(--navytext)" }}>
                {fmt(busIn.total_in)}
              </td>
              <td style={{ padding: "7px 8px", color: "var(--navytext)" }}>
                {tr(lang, "Total Out", "Total Keluar", "総出力")}
              </td>
              <td style={{ padding: "7px 8px", textAlign: "right", color: "var(--navytext)" }}>
                {fmt(busOut.total_out)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div
        style={{
          padding: "6px 10px",
          borderRadius: "4px",
          background: "var(--successbg)",
          color: "var(--success)",
          border: "1px solid var(--success)",
          fontSize: "0.82rem",
          fontWeight: 600,
          display: "flex",
          justifyContent: "space-between",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        <span>{tr(lang, "Balance Difference (In - Out)", "Selisih Neraca (Masuk - Keluar)", "収支差 (入力 - 出力)")}</span>
        <span>{formatNumber(diffKwh, numLang, 2)} kWh</span>
      </div>

      {/* Blok B: Audit Efisiensi & Konteks PLN */}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem" }}>
          <caption
            style={{
              textAlign: "left",
              fontWeight: 600,
              color: "var(--navytext)",
              marginBottom: "6px",
              fontSize: "0.85rem",
            }}
          >
            {tr(
              lang,
              "Block B: Primary Efficiency & PLN TOU Context (Year 1)",
              "Blok B: Audit Efisiensi & Konteks Zona Tarif PLN (Tahun 1)",
              "ブロックB: 一次効率・時間帯別系統割合 (1年目)",
            )}
          </caption>
          <tbody style={{ fontVariantNumeric: "tabular-nums" }}>
            <tr style={{ borderBottom: "1px solid var(--border)" }}>
              <td style={{ padding: "5px 8px" }}>
                {tr(lang, "PV Utilization / Curtailment", "Utilisasi PV / Curtailment", "PV利用率 / 抑制量")}
              </td>
              <td style={{ padding: "5px 8px", textAlign: "right" }}>
                {formatNumber(pa.pv_utilization_pct, numLang, 2)}% ({formatAuditEnergyValue(pa.pv_curtailed_kwh, unit === "pct" ? "kwh" : unit, denom, lang)})
              </td>
            </tr>
            <tr style={{ borderBottom: "1px solid var(--border)" }}>
              <td style={{ padding: "5px 8px" }}>
                {tr(lang, "BESS Round-Trip Loss / Cycles", "Rugi Round-Trip BESS / Siklus", "蓄電池往復損失 / サイクル")}
              </td>
              <td style={{ padding: "5px 8px", textAlign: "right" }}>
                {formatAuditEnergyValue(pa.bess_roundtrip_loss_kwh, unit === "pct" ? "kwh" : unit, denom, lang)} ({formatNumber(pa.bess_roundtrip_efficiency_pct, numLang, 1)}%,{" "}
                {formatNumber(pa.bess_equivalent_cycles, numLang, 1)} EFC)
              </td>
            </tr>
            <tr style={{ borderBottom: "1px solid var(--border)" }}>
              <td style={{ padding: "5px 8px" }}>
                {tr(lang, "WBP (18:00-22:00) RE Share", "Porsi EBT Jam WBP (18:00-22:00)", "WBP (18:00-22:00) 再エネ比率")}
              </td>
              <td style={{ padding: "5px 8px", textAlign: "right", fontWeight: 600 }}>
                {formatNumber(pa.wbp_re_share_pct, numLang, 2)}% (Load {formatAuditEnergyValue(pa.wbp_load_kwh, unit === "pct" ? "kwh" : unit, denom, lang)})
              </td>
            </tr>
            <tr>
              <td style={{ padding: "5px 8px" }}>
                {tr(lang, "LWBP (22:00-18:00) RE Share", "Porsi EBT Jam LWBP (22:00-18:00)", "LWBP (22:00-18:00) 再エネ比率")}
              </td>
              <td style={{ padding: "5px 8px", textAlign: "right", fontWeight: 600 }}>
                {formatNumber(pa.lwbp_re_share_pct, numLang, 2)}% (Load {formatAuditEnergyValue(pa.lwbp_load_kwh, unit === "pct" ? "kwh" : unit, denom, lang)})
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
