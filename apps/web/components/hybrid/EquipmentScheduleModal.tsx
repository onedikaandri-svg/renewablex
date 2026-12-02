"use client";

import { useEffect, useMemo, useState } from "react";
import {
  buildEquipmentScheduleCsv,
  type NetworkPreviewMap,
} from "@/lib/electrical-preview";
import { downloadFile, formatCurrency, formatNumber } from "@/lib/format";
import type {
  ElectricalNetworkConfig,
  ElectricalValidateResponse,
} from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";
import { getAllSldNodes } from "@/lib/sld-graph-utils";

type BoqTab = "panels" | "transformers" | "cables";

export default function EquipmentScheduleModal({
  open,
  network,
  previewMap,
  validationResult,
  currencyCode,
  onClose,
}: {
  open: boolean;
  network: ElectricalNetworkConfig;
  previewMap: NetworkPreviewMap;
  validationResult: ElectricalValidateResponse | null;
  currencyCode: string;
  onClose: () => void;
}) {
  const { lang } = usePreferences();
  const [activeTab, setActiveTab] = useState<BoqTab>("panels");

  const nodeNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of getAllSldNodes(network)) {
      map.set(n.id, n.name);
    }
    return map;
  }, [network]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const totalCapex =
    validationResult?.equipment_schedule.total_electrical_capex ??
    previewMap.totalElectricalCapex;

  function handleExportCsv() {
    const csv = buildEquipmentScheduleCsv(network, previewMap, lang);
    downloadFile("jadwal-peralatan-kabel-boq.csv", csv, "text/csv;charset=utf-8");
  }

  return (
    <div
      className="boq-modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="boq-modal-dialog card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="boq-modal-title"
      >
        <div className="boq-modal-header">
          <div>
            <h2 id="boq-modal-title">
              {tr(
                lang,
                "Equipment & Cable Schedule (BoQ)",
                "Jadwal Peralatan & Kabel (BoQ)",
                "機器・ケーブル仕様表 (BoQ)",
              )}
            </h2>
            <p className="boq-modal-sub">
              {tr(
                lang,
                "Synchronized in real time with the active multi-voltage SLD graph.",
                "Tersinkron real-time dengan graf SLD multi-tegangan aktif.",
                "有効なマルチ電圧SLDグラフとリアルタイム同期されています。",
              )}
            </p>
          </div>
          <div className="boq-modal-actions">
            <button type="button" className="btn-secondary btn-compact" onClick={handleExportCsv}>
              {tr(lang, "Export CSV", "Ekspor CSV", "CSV出力")}
            </button>
            <button
              type="button"
              className="btn-primary btn-compact"
              onClick={onClose}
              aria-label={tr(lang, "Close schedule", "Tutup jadwal", "閉じる")}
            >
              {tr(lang, "Close", "Tutup", "閉じる")}
            </button>
          </div>
        </div>

        <div
          className="tabs boq-tabs"
          role="tablist"
          aria-label={tr(lang, "BoQ categories", "Kategori BoQ", "BoQカテゴリ")}
        >
          <button
            type="button"
            role="tab"
            id="boq-tab-panels"
            aria-selected={activeTab === "panels"}
            aria-controls="boq-panel-panels"
            className={`tab ${activeTab === "panels" ? "active" : ""}`}
            onClick={() => setActiveTab("panels")}
          >
            {tr(
              lang,
              `Panels & Switchgear (${network.panels.length})`,
              `Panel & Switchgear (${network.panels.length})`,
              `盤・スイッチギア (${network.panels.length})`,
            )}
          </button>
          <button
            type="button"
            role="tab"
            id="boq-tab-transformers"
            aria-selected={activeTab === "transformers"}
            aria-controls="boq-panel-transformers"
            className={`tab ${activeTab === "transformers" ? "active" : ""}`}
            onClick={() => setActiveTab("transformers")}
          >
            {tr(
              lang,
              `Transformers (${network.transformers.length})`,
              `Transformator (${network.transformers.length})`,
              `変圧器 (${network.transformers.length})`,
            )}
          </button>
          <button
            type="button"
            role="tab"
            id="boq-tab-cables"
            aria-selected={activeTab === "cables"}
            aria-controls="boq-panel-cables"
            className={`tab ${activeTab === "cables" ? "active" : ""}`}
            onClick={() => setActiveTab("cables")}
          >
            {tr(
              lang,
              `Cables & Feeder Protection (${network.cables.length})`,
              `Kabel & Proteksi Feeder (${network.cables.length})`,
              `ケーブル・保護設定 (${network.cables.length})`,
            )}
          </button>
        </div>

        <div className="boq-table-scroll">
          {activeTab === "panels" && (
            <div role="tabpanel" id="boq-panel-panels" aria-labelledby="boq-tab-panels">
              {network.panels.length === 0 ? (
                <div style={{ padding: "1.5rem", textAlign: "center", color: "var(--muted)" }}>
                  {tr(
                    lang,
                    "No panels or switchgear on the canvas yet. Add one via + Add Component.",
                    "Belum ada panel atau switchgear di kanvas. Tambahkan lewat tombol Tambah Komponen.",
                    "盤・スイッチギアがまだ配置されていません。",
                  )}
                </div>
              ) : (
                <table className="boq-table">
                  <caption className="sr-only">
                    {tr(lang, "Panels and switchgear schedule", "Tabel daftar panel dan switchgear", "盤・スイッチギア一覧")}
                  </caption>
                  <thead>
                    <tr>
                      <th>{tr(lang, "Name", "Nama Panel", "名称")}</th>
                      <th className="num">{tr(lang, "Voltage (V)", "Tegangan (V)", "電圧 (V)")}</th>
                      <th className="num">{tr(lang, "Busbar (A)", "Busbar (A)", "母線 (A)")}</th>
                      <th className="num">{tr(lang, "Fault Level (kA)", "Fault Level (kA)", "短絡電流 (kA)")}</th>
                      <th>{tr(lang, "Protection / CT / VT", "Proteksi / CT / VT", "保護 / CT / VT")}</th>
                      <th className="num">{tr(lang, "Est. CAPEX", "Estimasi CAPEX", "概算CAPEX")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {network.panels.map((p) => {
                      const brk = p.incomer_breaker
                        ? `${p.incomer_breaker.breaker_type} ${p.incomer_breaker.frame_af}/${p.incomer_breaker.trip_at} A`
                        : "-";
                      const ct = p.ct_primary_a ? `CT ${p.ct_primary_a}/${p.ct_secondary_a ?? 5}A` : "";
                      const vt = p.vt_ratio ? `VT ${p.vt_ratio}` : "";
                      return (
                        <tr key={p.id}>
                          <td>
                            <div><strong>{p.name}</strong></div>
                            <small className="muted-inline">{`${p.category} | ${p.phases}`}</small>
                          </td>
                          <td className="num">{formatNumber(p.voltage_v, lang, 0)}</td>
                          <td className="num">{formatNumber(p.busbar_rating_a, lang, 0)}</td>
                          <td className="num">{formatNumber(p.short_circuit_ka ?? 25, lang, 1)}</td>
                          <td>{[brk, ct, vt].filter(Boolean).join(" | ")}</td>
                          <td className="num">{formatCurrency(p.capex ?? 0, currencyCode, lang)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeTab === "transformers" && (
            <div role="tabpanel" id="boq-panel-transformers" aria-labelledby="boq-tab-transformers">
              {network.transformers.length === 0 ? (
                <div style={{ padding: "1.5rem", textAlign: "center", color: "var(--muted)" }}>
                  {tr(
                    lang,
                    "No transformers on the canvas yet. Add one via + Add Component.",
                    "Belum ada transformator di kanvas. Tambahkan lewat tombol Tambah Komponen.",
                    "変圧器がまだ配置されていません。",
                  )}
                </div>
              ) : (
                <table className="boq-table">
                  <caption className="sr-only">
                    {tr(lang, "Transformers schedule", "Tabel daftar transformator", "変圧器一覧")}
                  </caption>
                  <thead>
                    <tr>
                      <th>{tr(lang, "Name", "Nama Transformator", "名称")}</th>
                      <th>{tr(lang, "Function", "Fungsi", "用途")}</th>
                      <th className="num">{tr(lang, "Rating (kVA)", "Rating (kVA)", "容量 (kVA)")}</th>
                      <th>{tr(lang, "Voltage Ratio", "Rasio Tegangan", "変圧比")}</th>
                      <th>{tr(lang, "Vector Group", "Vektor Grup", "結線")}</th>
                      <th>{tr(lang, "NGR", "NGR", "接地抵抗")}</th>
                      <th className="num">{tr(lang, "Est. CAPEX", "Estimasi CAPEX", "概算CAPEX")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {network.transformers.map((t) => (
                      <tr key={t.id}>
                        <td><strong>{t.name}</strong></td>
                        <td>{t.role}</td>
                        <td className="num">{formatNumber(t.rating_kva, lang, 0)}</td>
                        <td>{`${formatNumber(t.primary_voltage_v, lang, 0)} V / ${formatNumber(t.secondary_voltage_v, lang, 0)} V`}</td>
                        <td>{`${t.vector_group ?? "Dyn11"} (${t.cooling ?? "ONAN"})`}</td>
                        <td>
                          {t.ngr_ohm != null
                            ? `${t.ngr_ohm} ohm / ${t.ngr_ampere ?? "-"} A`
                            : "-"}
                        </td>
                        <td className="num">{formatCurrency(t.capex ?? 0, currencyCode, lang)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeTab === "cables" && (
            <div role="tabpanel" id="boq-panel-cables" aria-labelledby="boq-tab-cables">
              {network.cables.length === 0 ? (
                <div style={{ padding: "1.5rem", textAlign: "center", color: "var(--muted)" }}>
                  {tr(
                    lang,
                    "No feeder cables connected yet. Use Connect Cable on the canvas to link components.",
                    "Belum ada kabel feeder terhubung. Gunakan mode Sambung Kabel di kanvas untuk menghubungkan komponen.",
                    "ケーブルフィーダがまだ接続されていません。",
                  )}
                </div>
              ) : (
                <table className="boq-table">
                  <caption className="sr-only">
                    {tr(lang, "Cable and feeder protection schedule", "Tabel jadwal kabel dan proteksi feeder", "ケーブル・保護仕様表")}
                  </caption>
                  <thead>
                    <tr>
                      <th>{tr(lang, "Code", "Kode", "記号")}</th>
                      <th>{tr(lang, "Route (From -> To)", "Dari -> Ke", "経路")}</th>
                      <th>{tr(lang, "Type & Size", "Tipe & Penampang", "種類・サイズ")}</th>
                      <th className="num">{tr(lang, "Length (m)", "Panjang (m)", "亘長 (m)")}</th>
                      <th className="num">{tr(lang, "Total (m)", "Total (run x m)", "総延長 (m)")}</th>
                      <th>{tr(lang, "Breaker (AF/AT)", "Breaker (AF/AT)", "遮断器 (AF/AT)")}</th>
                      <th className="num">{tr(lang, "Status dV% & Ampacity", "Status dV% & Ampacity", "電圧降下・許容電流")}</th>
                      <th className="num">{tr(lang, "Est. CAPEX", "Estimasi CAPEX", "概算CAPEX")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {network.cables.map((c, idx) => {
                      const prev = previewMap.cables[c.id];
                      const totalM = c.length_m * c.parallel_runs;
                      const capex = (c.capex_per_m ?? 0) * totalM;
                      const srcLabel = nodeNameById.get(c.source_id) ?? c.source_id;
                      const dstLabel = nodeNameById.get(c.target_id) ?? c.target_id;
                      const statusClass =
                        prev?.status === "error"
                          ? "chip chip-unviable"
                          : prev?.status === "warning"
                            ? "chip chip-marginal"
                            : "chip chip-viable";
                      return (
                        <tr key={c.id}>
                          <td><strong>{`C${idx + 1}`}</strong></td>
                          <td>
                            <div>{c.name}</div>
                            <small className="muted-inline">{`${srcLabel} -> ${dstLabel}`}</small>
                          </td>
                          <td>{`${c.conductor} ${c.insulation} (${c.parallel_runs}x${c.cross_section_mm2} mm2)`}</td>
                          <td className="num">{formatNumber(c.length_m, lang, 0)}</td>
                          <td className="num">{formatNumber(totalM, lang, 0)}</td>
                          <td>
                            {c.protection
                              ? `${c.protection.breaker_type} ${c.protection.frame_af}/${c.protection.trip_at} A`
                              : tr(lang, "Not set", "Belum diatur", "未設定")}
                          </td>
                          <td className="num">
                            {prev ? (
                              <span className={statusClass}>
                                {`dV ${formatNumber(prev.voltageDropPct, lang, 2)}% | ${formatNumber(prev.utilizationPct, lang, 0)}%`}
                              </span>
                            ) : (
                              "-"
                            )}
                          </td>
                          <td className="num">{formatCurrency(capex, currencyCode, lang)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>

        <div className="boq-modal-footer">
          <span className="boq-total-label">
            {tr(
              lang,
              "Total Estimated Electrical CAPEX",
              "Total Estimasi CAPEX Kelistrikan",
              "電気設備CAPEX合計概算",
            )}
          </span>
          <strong className="boq-total-value">
            {formatCurrency(totalCapex, currencyCode, lang)}
          </strong>
        </div>
      </div>
    </div>
  );
}
