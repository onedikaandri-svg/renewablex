"use client";

import { useMemo, useState } from "react";
import EChart, { getChartThemeColors, type EChartsOption } from "@/components/hybrid/EChart";
import { downloadFile, formatCurrency, formatNumber } from "@/lib/format";
import {
  buildElectricalBoqCsv,
  buildExportFilenameSlug,
  buildProjectSummaryCsv,
} from "@/lib/hybrid-export";
import type { HybridSimulateResponse } from "@/lib/hybrid-types";
import { tr, usePreferences, type LangCode } from "@/lib/preferences";

type BoqTabKey = "panels" | "transformers" | "cables";

function statusBadge(status: "ok" | "warning" | "error", lang: LangCode) {
  if (status === "error") {
    return (
      <span className="chip chip-unviable">
        {tr(lang, "Overload / Error", "Overload / Galat", "過負荷 / エラー")}
      </span>
    );
  }
  if (status === "warning") {
    return (
      <span className="chip chip-marginal">
        {tr(lang, "Warning", "Peringatan", "警告")}
      </span>
    );
  }
  return (
    <span className="chip chip-viable">
      {tr(lang, "Safe", "Aman", "正常")}
    </span>
  );
}

export default function ElectricalResultsSection({
  result,
  curr,
  projectName,
}: {
  result: HybridSimulateResponse;
  curr: string;
  projectName: string;
}) {
  const { theme, lang } = usePreferences();
  const colors = useMemo(() => getChartThemeColors(theme), [theme]);
  const [boqTab, setBoqTab] = useState<BoqTabKey>("panels");

  const elec = result.electrical_summary;

  const lossBreakdown = useMemo(() => {
    const p0 = Math.max(0, elec?.total_transformer_p0_loss_kwh ?? 0);
    const pk = Math.max(0, elec?.total_transformer_pk_loss_kwh ?? 0);
    const cable = Math.max(0, elec?.total_cable_loss_kwh ?? 0);
    const total = p0 + pk + cable;
    return {
      total,
      items: [
        {
          name: tr(
            lang,
            "Transformer Core Loss (P0)",
            "Rugi Besi Trafo (P0)",
            "変圧器無負荷損 (P0)",
          ),
          value: Math.round(p0 * 100) / 100,
          color: colors.biomass,
        },
        {
          name: tr(
            lang,
            "Transformer Copper Loss (Pk)",
            "Rugi Tembaga Trafo (Pk)",
            "変圧器銅損 (Pk)",
          ),
          value: Math.round(pk * 100) / 100,
          color: colors.pv,
        },
        {
          name: tr(
            lang,
            "Feeder Cable Loss (I2R)",
            "Rugi Kabel Feeder (I2R)",
            "ケーブル線路損失 (I2R)",
          ),
          value: Math.round(cable * 100) / 100,
          color: colors.bess,
        },
      ],
    };
  }, [
    elec?.total_transformer_p0_loss_kwh,
    elec?.total_transformer_pk_loss_kwh,
    elec?.total_cable_loss_kwh,
    colors.biomass,
    colors.pv,
    colors.bess,
    lang,
  ]);

  const lossChartOption = useMemo<EChartsOption>(() => {
    if (lossBreakdown.total <= 0) return {};
    return {
      tooltip: {
        trigger: "item",
        formatter: (params: unknown) => {
          const p = params as { name?: string; value?: number; percent?: number };
          return `${p.name ?? ""}<br/><b>${formatNumber(p.value ?? 0, lang, 1)} kWh/thn</b> (${formatNumber(p.percent ?? 0, lang, 1)}%)`;
        },
      },
      legend: {
        bottom: 0,
        textStyle: { color: colors.text },
      },
      series: [
        {
          name: tr(lang, "Distribution Loss", "Rugi Distribusi", "配電損失"),
          type: "pie",
          radius: ["45%", "72%"],
          center: ["50%", "44%"],
          avoidLabelOverlap: true,
          itemStyle: {
            borderColor: colors.surface,
            borderWidth: 2,
          },
          label: {
            color: colors.text,
            formatter: "{d}%",
          },
          data: lossBreakdown.items.map((item) => ({
            name: item.name,
            value: item.value,
            itemStyle: { color: item.color },
          })),
        },
      ],
    };
  }, [lossBreakdown, colors, lang]);

  if (!elec) return null;

  const maxTrafoLoading = elec.transformers.reduce(
    (max, t) => Math.max(max, t.peak_loading_pct),
    0,
  );
  const maxCableVdrop = elec.cables.reduce(
    (max, c) => Math.max(max, c.peak_voltage_drop_pct),
    0,
  );

  const hasError =
    elec.validation.errors.length > 0 ||
    elec.transformers.some((t) => t.status === "error") ||
    elec.cables.some((c) => c.status === "error");
  const hasWarning =
    elec.validation.warnings.length > 0 ||
    elec.transformers.some((t) => t.status === "warning") ||
    elec.cables.some((c) => c.status === "warning");

  const worstStatus: "ok" | "warning" | "error" = hasError
    ? "error"
    : hasWarning
      ? "warning"
      : "ok";

  const sched = elec.equipment_schedule;
  const totalElectricalCapex =
    sched.total_electrical_capex ??
    result.finance_summary?.total_electrical_capex ??
    0;
  const totalElectricalOm =
    sched.total_electrical_om_annual ??
    result.finance_summary?.total_electrical_om_annual ??
    0;

  const slug = buildExportFilenameSlug(projectName);

  function handleExportBoqCsv() {
    const csv = buildElectricalBoqCsv(result, lang);
    if (!csv) return;
    downloadFile(`${slug}-boq-kelistrikan.csv`, csv, "text/csv;charset=utf-8");
  }

  function handleExportSummaryCsv() {
    const csv = buildProjectSummaryCsv(result, lang);
    downloadFile(`${slug}-ringkasan-proyek.csv`, csv, "text/csv;charset=utf-8");
  }

  return (
    <section
      className="sec"
      aria-label={tr(
        lang,
        "Distribution Losses & Electrical Performance",
        "Rugi Distribusi & Performa Kelistrikan",
        "配電損失・電気系統パフォーマンス",
      )}
    >
      <div className="card">
        <div className="card-header">
          <div>
            <h2>
              {tr(
                lang,
                "Distribution Losses & Electrical Performance (SLD)",
                "Rugi Distribusi & Performa Kelistrikan (SLD)",
                "配電損失・電気系統パフォーマンス (SLD)",
              )}
            </h2>
            <p className="note" style={{ margin: "0.25rem 0 0" }}>
              {tr(
                lang,
                "8,760-hour transformer no-load/load losses, cable I2R losses, peak voltage drop, and final BoQ from the backend engine.",
                "Perhitungan 8.760 jam rugi besi/tembaga transformator, rugi kabel I2R, jatuh tegangan puncak, dan BoQ final dari mesin simulasi.",
                "バックエンドエンジンによる8,760時間変圧器損失・ケーブルI2R損失・最大電圧降下・最終BoQ集計です。",
              )}
            </p>
          </div>
          {statusBadge(worstStatus, lang)}
        </div>

        {(elec.validation.errors.length > 0 || elec.validation.warnings.length > 0) && (
          <div
            className={`state ${elec.validation.errors.length > 0 ? "bad" : "warn"}`}
            role="status"
            style={{ marginBottom: "1rem" }}
          >
            <ul style={{ margin: 0, paddingLeft: "1.25rem" }}>
              {elec.validation.errors.map((err, i) => (
                <li key={`elec-err-${i}`}>
                  <strong>{tr(lang, "Error: ", "Galat: ", "エラー: ")}</strong>
                  {err.message}
                </li>
              ))}
              {elec.validation.warnings.map((warn, i) => (
                <li key={`elec-warn-${i}`}>
                  <strong>{tr(lang, "Warning: ", "Peringatan: ", "警告: ")}</strong>
                  {warn.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* 4 Kartu KPI Rugi Distribusi */}
        <div className="kpis" style={{ marginBottom: "1.25rem" }}>
          <div className="kpi">
            <span>
              {tr(lang, "Total Distribution Loss", "Total Rugi Distribusi", "総配電損失")}
            </span>
            <b className="tabular-nums">
              {`${formatNumber(elec.total_distribution_loss_kwh, lang, 0)} kWh`}
            </b>
            <span className="tabular-nums">
              {`${formatNumber(elec.total_distribution_loss_kwh / 1000, lang, 2)} MWh/thn (${formatNumber(elec.distribution_loss_pct, lang, 2)}%)`}
            </span>
          </div>

          <div className="kpi">
            <span>
              {tr(lang, "Transformer Loss (P0 vs Pk)", "Rugi Transformator (P0 vs Pk)", "変圧器損失 (P0 / Pk)")}
            </span>
            <b className="tabular-nums">
              {`${formatNumber(elec.total_transformer_loss_kwh, lang, 0)} kWh`}
            </b>
            <span className="tabular-nums">
              {`P0 ${formatNumber(elec.total_transformer_p0_loss_kwh, lang, 0)} kWh | Pk ${formatNumber(elec.total_transformer_pk_loss_kwh, lang, 0)} kWh`}
            </span>
          </div>

          <div className="kpi">
            <span>
              {tr(lang, "Feeder Cable Loss (I2R)", "Rugi Kabel Feeder (I2R)", "ケーブル線路損失 (I2R)")}
            </span>
            <b className="tabular-nums">
              {`${formatNumber(elec.total_cable_loss_kwh, lang, 0)} kWh`}
            </b>
            <span className="tabular-nums">
              {tr(
                lang,
                `${elec.cables.length} active feeders`,
                `${elec.cables.length} kabel feeder aktif`,
                `${elec.cables.length}本のフィーダ`,
              )}
            </span>
          </div>

          <div className="kpi">
            <span>
              {tr(
                lang,
                "Peak Loading & Max dV%",
                "Pembebanan Trafo & dV% Tertinggi",
                "最大負荷率・最大電圧降下",
              )}
            </span>
            <b className="tabular-nums">
              {`${formatNumber(maxTrafoLoading, lang, 1)}% | dV ${formatNumber(maxCableVdrop, lang, 2)}%`}
            </b>
            <span>{statusBadge(worstStatus, lang)}</span>
          </div>
        </div>

        {/* Grafik Proporsi Rugi Distribusi & Tabel Ringkas */}
        <div className="grid-2" style={{ alignItems: "start" }}>
          <div className="chart-card">
            <div className="chart-head">
              <h3>
                {tr(
                  lang,
                  "Distribution Loss Share (Year 1)",
                  "Proporsi Rugi Distribusi (Tahun 1)",
                  "配電損失の内訳 (1年目)",
                )}
              </h3>
              <span className="chip">kWh/thn</span>
            </div>
            {lossBreakdown.total <= 0 ? (
              <div className="state">
                <p>
                  {tr(
                    lang,
                    "No distribution losses recorded (zero current flow or zero cable/transformer loss).",
                    "Belum ada rugi distribusi tercatat pada simulasi ini.",
                    "このシミュレーションでは配電損失が計上されませんでした。",
                  )}
                </p>
              </div>
            ) : (
              <>
                <EChart
                  option={lossChartOption}
                  height={280}
                  ariaLabel={tr(
                    lang,
                    "Donut chart showing share of transformer core loss P0, transformer copper loss Pk, and cable I2R loss.",
                    "Grafik proporsi rugi besi trafo P0, rugi tembaga trafo Pk, dan rugi kabel feeder I2R.",
                    "変圧器無負荷損P0、銅損Pk、ケーブルI2R損失の割合を示すドーナツグラフ。",
                  )}
                />
                <details className="more">
                  <summary>
                    {tr(
                      lang,
                      "Distribution loss breakdown table",
                      "Tabel proporsi rugi distribusi (alternatif teks)",
                      "配電損失内訳テーブル",
                    )}
                  </summary>
                  <div className="tw tw-auto" tabIndex={0} role="region" aria-label="Tabel proporsi rugi distribusi">
                    <table className="sens-main">
                      <thead>
                        <tr>
                          <th scope="col">{tr(lang, "Component", "Komponen Rugi", "損失項目")}</th>
                          <th scope="col">kWh/thn</th>
                          <th scope="col">%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lossBreakdown.items.map((item) => (
                          <tr key={item.name}>
                            <th scope="row">{item.name}</th>
                            <td className="tabular-nums">{formatNumber(item.value, lang, 1)}</td>
                            <td className="tabular-nums">
                              {formatNumber((item.value / lossBreakdown.total) * 100, lang, 1)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </>
            )}
          </div>

          {/* Tabel Performa Transformator */}
          <div className="chart-card">
            <div className="chart-head">
              <h3>
                {tr(
                  lang,
                  "Transformer Performance",
                  "Performa Transformator",
                  "変圧器パフォーマンス",
                )}
              </h3>
              <span className="chip tabular-nums">{elec.transformers.length} unit</span>
            </div>
            {elec.transformers.length === 0 ? (
              <div className="state">
                <p>
                  {tr(
                    lang,
                    "No transformers in this network topology (direct LV coupling).",
                    "Tidak ada transformator pada topologi jaringan ini (koneksi langsung LV).",
                    "この系統トポロジーには変圧器が含まれていません。",
                  )}
                </p>
              </div>
            ) : (
              <div className="tw" tabIndex={0} role="region" aria-label={tr(lang, "Transformer performance table", "Tabel performa transformator", "変圧器パフォーマンス表")}>
                <table className="sens-main">
                  <thead>
                    <tr>
                      <th scope="col">{tr(lang, "Transformer", "Transformator", "変圧器")}</th>
                      <th scope="col">{tr(lang, "Peak (kVA)", "Puncak (kVA)", "最大 (kVA)")}</th>
                      <th scope="col">{tr(lang, "Loading", "Beban %", "負荷率")}</th>
                      <th scope="col">P0 / Pk (kWh)</th>
                      <th scope="col">{tr(lang, "Total Loss", "Total Rugi", "総損失")}</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {elec.transformers.map((t) => (
                      <tr key={t.id}>
                        <th scope="row">{t.name}</th>
                        <td className="tabular-nums">{formatNumber(t.peak_kva, lang, 1)}</td>
                        <td className="tabular-nums">{formatNumber(t.peak_loading_pct, lang, 1)}%</td>
                        <td className="tabular-nums">
                          {`${formatNumber(t.p0_loss_kwh, lang, 0)} / ${formatNumber(t.pk_loss_kwh, lang, 0)}`}
                        </td>
                        <td className="tabular-nums">{`${formatNumber(t.annual_loss_kwh, lang, 0)} kWh`}</td>
                        <td>{statusBadge(t.status, lang)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Tabel Performa Kabel Feeder */}
        <div className="sec">
          <div className="card-header">
            <h3>
              {tr(
                lang,
                "Feeder Cable Performance",
                "Performa Kabel Feeder",
                "ケーブルフィーダパフォーマンス",
              )}
            </h3>
            <span className="chip tabular-nums">{elec.cables.length} feeder</span>
          </div>
          {elec.cables.length === 0 ? (
            <div className="state">
              <p>
                {tr(
                  lang,
                  "No feeder cables evaluated.",
                  "Belum ada kabel feeder yang dievaluasi.",
                  "評価対象のケーブルフィーダがありません。",
                )}
              </p>
            </div>
          ) : (
            <div className="tw" tabIndex={0} role="region" aria-label={tr(lang, "Feeder cable performance table", "Tabel performa kabel feeder", "ケーブルフィーダ表")}>
              <table className="sens-main">
                <thead>
                  <tr>
                    <th scope="col">{tr(lang, "Feeder", "Kabel Feeder", "フィーダ")}</th>
                    <th scope="col">{tr(lang, "Peak (A)", "Arus Puncak (A)", "最大電流 (A)")}</th>
                    <th scope="col">{tr(lang, "Eff. Ampacity (A)", "Ampacity Efektif (A)", "許容電流 (A)")}</th>
                    <th scope="col">{tr(lang, "Util (%)", "Utilisasi (%)", "利用率 (%)")}</th>
                    <th scope="col">dV (%)</th>
                    <th scope="col">{tr(lang, "Annual Loss (kWh)", "Rugi Tahunan (kWh)", "年間損失 (kWh)")}</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {elec.cables.map((c) => (
                    <tr key={c.id}>
                      <th scope="row">{c.name}</th>
                      <td className="tabular-nums">{formatNumber(c.peak_current_a, lang, 1)}</td>
                      <td className="tabular-nums">{formatNumber(c.effective_ampacity_a, lang, 1)}</td>
                      <td className="tabular-nums">{formatNumber(c.ampacity_utilization_pct, lang, 1)}%</td>
                      <td className="tabular-nums">{formatNumber(c.peak_voltage_drop_pct, lang, 2)}%</td>
                      <td className="tabular-nums">{formatNumber(c.annual_loss_kwh, lang, 0)}</td>
                      <td>{statusBadge(c.status, lang)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Bagian BoQ Final & Ekspor */}
        <div className="sec">
          <div className="card-header">
            <div>
              <h3>
                {tr(
                  lang,
                  "Final Electrical Bill of Quantities (BoQ)",
                  "Jadwal BoQ Kelistrikan Final",
                  "最終電気設備数量表 (BoQ)",
                )}
              </h3>
              <p className="note" style={{ margin: "0.25rem 0 0" }}>
                {tr(
                  lang,
                  `Total Electrical CAPEX: ${formatCurrency(totalElectricalCapex, curr, lang)} | Annual O&M: ${formatCurrency(totalElectricalOm, curr, lang)}`,
                  `Total CAPEX Kelistrikan: ${formatCurrency(totalElectricalCapex, curr, lang)} | O&M Tahunan: ${formatCurrency(totalElectricalOm, curr, lang)}`,
                  `電気設備CAPEX合計: ${formatCurrency(totalElectricalCapex, curr, lang)} | 年間O&M: ${formatCurrency(totalElectricalOm, curr, lang)}`,
                )}
              </p>
            </div>
            <div className="actions-inline">
              <button type="button" className="btn btn-sm primary" onClick={handleExportBoqCsv}>
                {tr(
                  lang,
                  "Export Electrical BoQ (CSV)",
                  "Ekspor BoQ Kelistrikan (CSV)",
                  "電気設備BoQをCSV出力",
                )}
              </button>
              <button type="button" className="btn btn-sm ghost" onClick={handleExportSummaryCsv}>
                {tr(
                  lang,
                  "Export Project Summary (CSV)",
                  "Ekspor Ringkasan Proyek (CSV)",
                  "プロジェクト概要をCSV出力",
                )}
              </button>
            </div>
          </div>

          <div
            className="tabs boq-tabs"
            role="tablist"
            aria-label={tr(lang, "Final BoQ categories", "Kategori BoQ final", "最終BoQカテゴリ")}
            style={{ marginBottom: "0.75rem" }}
          >
            <button
              type="button"
              role="tab"
              id="res-boq-tab-panels"
              aria-selected={boqTab === "panels"}
              aria-controls="res-boq-panel-panels"
              className={`tab ${boqTab === "panels" ? "active" : ""}`}
              onClick={() => setBoqTab("panels")}
            >
              {tr(
                lang,
                `Panels & Switchgear (${sched.panels.length})`,
                `Panel & Switchgear (${sched.panels.length})`,
                `盤・スイッチギア (${sched.panels.length})`,
              )}
            </button>
            <button
              type="button"
              role="tab"
              id="res-boq-tab-transformers"
              aria-selected={boqTab === "transformers"}
              aria-controls="res-boq-panel-transformers"
              className={`tab ${boqTab === "transformers" ? "active" : ""}`}
              onClick={() => setBoqTab("transformers")}
            >
              {tr(
                lang,
                `Transformers (${sched.transformers.length})`,
                `Transformator (${sched.transformers.length})`,
                `変圧器 (${sched.transformers.length})`,
              )}
            </button>
            <button
              type="button"
              role="tab"
              id="res-boq-tab-cables"
              aria-selected={boqTab === "cables"}
              aria-controls="res-boq-panel-cables"
              className={`tab ${boqTab === "cables" ? "active" : ""}`}
              onClick={() => setBoqTab("cables")}
            >
              {tr(
                lang,
                `Cables & Feeder Protection (${sched.cables.length})`,
                `Kabel & Proteksi Feeder (${sched.cables.length})`,
                `ケーブル・保護設定 (${sched.cables.length})`,
              )}
            </button>
          </div>

          {boqTab === "panels" && (
            <div role="tabpanel" id="res-boq-panel-panels" aria-labelledby="res-boq-tab-panels">
              <div className="tw" tabIndex={0}>
                <table className="boq-table">
                  <thead>
                    <tr>
                      <th>{tr(lang, "Name", "Nama Panel", "名称")}</th>
                      <th className="num">{tr(lang, "Voltage (V)", "Tegangan (V)", "電圧 (V)")}</th>
                      <th className="num">{tr(lang, "Busbar (A)", "Busbar (A)", "母線 (A)")}</th>
                      <th>{tr(lang, "Protection / CT / VT", "Proteksi / CT / VT", "保護 / CT / VT")}</th>
                      <th className="num">CAPEX ({curr})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sched.panels.map((p) => {
                      const brk = p.incomer_breaker
                        ? `${p.incomer_breaker.breaker_type} ${p.incomer_breaker.frame_af}/${p.incomer_breaker.trip_at} A`
                        : "-";
                      const ct = p.ct_primary_a ? `CT ${p.ct_primary_a}/${p.ct_secondary_a ?? 5}A` : "";
                      const vt = p.vt_ratio ? `VT ${p.vt_ratio}` : "";
                      return (
                        <tr key={p.id}>
                          <td>
                            <strong>{p.name}</strong>
                            <div className="muted-inline">{`${p.category} | ${p.phases}`}</div>
                          </td>
                          <td className="num">{formatNumber(p.voltage_v, lang, 0)}</td>
                          <td className="num">{formatNumber(p.busbar_rating_a, lang, 0)}</td>
                          <td>{[brk, ct, vt].filter(Boolean).join(" | ")}</td>
                          <td className="num">{formatCurrency(p.capex ?? 0, curr, lang)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {boqTab === "transformers" && (
            <div role="tabpanel" id="res-boq-panel-transformers" aria-labelledby="res-boq-tab-transformers">
              {sched.transformers.length === 0 ? (
                <div className="state">
                  <p>{tr(lang, "No transformers in BoQ.", "Tidak ada transformator dalam BoQ.", "BoQに変圧器はありません。")}</p>
                </div>
              ) : (
                <div className="tw" tabIndex={0}>
                  <table className="boq-table">
                    <thead>
                      <tr>
                        <th>{tr(lang, "Name", "Nama Transformator", "名称")}</th>
                        <th>{tr(lang, "Role", "Fungsi", "用途")}</th>
                        <th className="num">{tr(lang, "Rating (kVA)", "Rating (kVA)", "容量 (kVA)")}</th>
                        <th>{tr(lang, "Ratio", "Rasio Tegangan", "変圧比")}</th>
                        <th className="num">O&amp;M ({curr}/thn)</th>
                        <th className="num">CAPEX ({curr})</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sched.transformers.map((t) => (
                        <tr key={t.id}>
                          <td><strong>{t.name}</strong></td>
                          <td>{t.role}</td>
                          <td className="num">{formatNumber(t.rating_kva, lang, 0)}</td>
                          <td>{`${formatNumber(t.primary_voltage_v, lang, 0)} V / ${formatNumber(t.secondary_voltage_v, lang, 0)} V`}</td>
                          <td className="num">{formatCurrency(t.om_annual ?? 0, curr, lang)}</td>
                          <td className="num">{formatCurrency(t.capex ?? 0, curr, lang)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {boqTab === "cables" && (
            <div role="tabpanel" id="res-boq-panel-cables" aria-labelledby="res-boq-tab-cables">
              <div className="tw" tabIndex={0}>
                <table className="boq-table">
                  <thead>
                    <tr>
                      <th>{tr(lang, "Code", "Kode", "記号")}</th>
                      <th>{tr(lang, "Name", "Nama Kabel", "名称")}</th>
                      <th>{tr(lang, "Type & Size", "Tipe & Penampang", "種類・サイズ")}</th>
                      <th className="num">{tr(lang, "Total (m)", "Total (m)", "総延長 (m)")}</th>
                      <th>{tr(lang, "Breaker (AF/AT)", "Breaker (AF/AT)", "遮断器 (AF/AT)")}</th>
                      <th className="num">CAPEX ({curr})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sched.cables.map((c, idx) => (
                      <tr key={c.id}>
                        <td><strong>{`C${idx + 1}`}</strong></td>
                        <td>{c.name}</td>
                        <td>{`${c.conductor} ${c.insulation} (${c.parallel_runs}x${c.cross_section_mm2} mm2)`}</td>
                        <td className="num">{formatNumber(c.total_cable_m, lang, 0)}</td>
                        <td>
                          {c.protection
                            ? `${c.protection.breaker_type} ${c.protection.frame_af}/${c.protection.trip_at} A`
                            : "-"}
                        </td>
                        <td className="num">{formatCurrency(c.capex ?? 0, curr, lang)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
