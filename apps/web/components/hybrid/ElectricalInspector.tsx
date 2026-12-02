"use client";

import { useMemo } from "react";
import { IconCopy, IconLink, IconSliders, IconTrash } from "@/components/Icons";
import {
  computeCablePreview,
  computeComponentPeakKw,
  computeTransformerPreview,
  inferCableVoltageV,
  resolveCableSpecPreview,
  STANDARD_CROSS_SECTIONS_MM2,
  type NetworkPreviewMap,
} from "@/lib/electrical-preview";
import { formatNumber } from "@/lib/format";
import type {
  BreakerType,
  CableFeederConfig,
  ElectricalNetworkConfig,
  ElectricalValidateResponse,
  ElectricalValidationIssue,
  HybridProjectConfig,
  PanelNodeConfig,
  TerminalNodeConfig,
  TerminalNodeKind,
  TransformerNodeConfig,
} from "@/lib/hybrid-types";
import { tr, usePreferences, type LangCode } from "@/lib/preferences";
import {
  deleteSldElement,
  duplicateSldNode,
  getAllSldNodes,
  type SldSelection,
} from "@/lib/sld-graph-utils";

function statusChipInfo(
  status: "ok" | "warning" | "error",
  lang: LangCode,
): { className: string; label: string } {
  if (status === "error") {
    return {
      className: "chip chip-unviable",
      label: tr(lang, "Overload / Error", "Overload / Galat", "過負荷 / エラー"),
    };
  }
  if (status === "warning") {
    return {
      className: "chip chip-marginal",
      label: tr(lang, "Warning", "Peringatan", "警告"),
    };
  }
  return {
    className: "chip chip-viable",
    label: tr(lang, "Safe", "Aman", "正常"),
  };
}

function parseOptionalNumber(val: string): number | null {
  if (val.trim() === "") return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function parseCommaList(val: string): string[] {
  return val
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export default function ElectricalInspector({
  project,
  network,
  selection,
  validationResult,
  previewMap,
  onChangeNetwork,
  onSelect,
  onStartConnectFrom,
  onOpenComponentSettings,
  onAutoSizeAll,
  onAutoSizeTarget,
  onNotify,
}: {
  project: HybridProjectConfig;
  network: ElectricalNetworkConfig;
  selection: SldSelection | null;
  validationResult: ElectricalValidateResponse | null;
  previewMap: NetworkPreviewMap;
  onChangeNetwork: (next: ElectricalNetworkConfig) => void;
  onSelect: (sel: SldSelection | null) => void;
  onStartConnectFrom: (nodeId: string) => void;
  onOpenComponentSettings: (kind: TerminalNodeKind) => void;
  onAutoSizeAll?: () => void;
  onAutoSizeTarget?: (targetId: string) => void;
  onNotify?: (message: string, tone: "info" | "success" | "error") => void;
}) {
  const { lang } = usePreferences();

  const allNodes = useMemo(() => getAllSldNodes(network), [network]);

  const matchingIssues = useMemo<{
    errors: ElectricalValidationIssue[];
    warnings: ElectricalValidationIssue[];
  }>(() => {
    if (!selection) return { errors: [], warnings: [] };
    const errors = (validationResult?.validation.errors ?? []).filter(
      (i) => i.target_id === selection.id,
    );
    const warnings = (validationResult?.validation.warnings ?? []).filter(
      (i) => i.target_id === selection.id,
    );
    return { errors, warnings };
  }, [validationResult, selection]);

  const previewNote = tr(
    lang,
    "Input preview estimate, official results are calculated by the simulation engine.",
    "Estimasi pratinjau input, hasil resmi dihitung mesin simulasi.",
    "入力プレビューの概算値です。公式結果はシミュレーションエンジンが計算します。",
  );

  function handleDuplicate() {
    if (!selection) return;
    const res = duplicateSldNode(network, selection);
    onChangeNetwork(res.network);
    onSelect(res.selection);
    onNotify?.(
      tr(lang, "Element duplicated.", "Komponen berhasil diduplikasi.", "機器を複製しました。"),
      "success",
    );
  }

  function handleDelete() {
    if (!selection) return;
    const next = deleteSldElement(network, selection);
    onChangeNetwork(next);
    onSelect(null);
    onNotify?.(
      tr(
        lang,
        "Element and connected cables removed.",
        "Komponen dan kabel terkait dihapus.",
        "機器と接続ケーブルを削除しました。",
      ),
      "info",
    );
  }

  function renderActionStrip(nodeId?: string) {
    return (
      <div className="inspector-action-strip">
        {nodeId && (
          <button
            type="button"
            className="sld-pill-btn"
            onClick={() => onStartConnectFrom(nodeId)}
          >
            <IconLink size={14} />
            <span>{tr(lang, "Connect Cable", "Sambungkan Kabel", "ケーブル接続")}</span>
          </button>
        )}
        <button type="button" className="sld-pill-btn" onClick={handleDuplicate}>
          <IconCopy size={14} />
          <span>{tr(lang, "Duplicate", "Duplikasi", "複製")}</span>
        </button>
        <button type="button" className="sld-pill-btn is-danger" onClick={handleDelete}>
          <IconTrash size={14} />
          <span>{tr(lang, "Delete", "Hapus", "削除")}</span>
        </button>
      </div>
    );
  }

  function renderValidationBanner() {
    if (matchingIssues.errors.length === 0 && matchingIssues.warnings.length === 0) {
      return null;
    }
    return (
      <div
        className={`state ${matchingIssues.errors.length > 0 ? "bad" : "warn"}`}
        role="alert"
        style={{ marginBottom: "0.875rem" }}
      >
        <ul>
          {matchingIssues.errors.map((err, idx) => (
            <li key={`err-${idx}`}>
              <strong>{tr(lang, "Error: ", "Galat: ", "エラー: ")}</strong>
              {err.message}
            </li>
          ))}
          {matchingIssues.warnings.map((warn, idx) => (
            <li key={`warn-${idx}`}>
              <strong>{tr(lang, "Warning: ", "Peringatan: ", "警告: ")}</strong>
              {warn.message}
            </li>
          ))}
        </ul>
        {(onAutoSizeTarget || onAutoSizeAll) && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.375rem", marginTop: "0.5rem" }}>
            {onAutoSizeTarget && selection && (
              <button
                type="button"
                className="sld-pill-btn is-primary"
                style={{ minHeight: "32px", padding: "0.25rem 0.625rem", fontSize: "0.75rem" }}
                onClick={() => onAutoSizeTarget(selection.id)}
              >
                {tr(lang, "Fix This Item", "Perbaiki Komponen Ini", "この機器を自動調整")}
              </button>
            )}
            {onAutoSizeAll && (
              <button
                type="button"
                className="sld-pill-btn"
                style={{ minHeight: "32px", padding: "0.25rem 0.625rem", fontSize: "0.75rem" }}
                onClick={onAutoSizeAll}
              >
                {tr(
                  lang,
                  "Fix All to IEC Standard",
                  "Perbaiki Semua Sesuai Standar IEC",
                  "IEC規格で一括最適化",
                )}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  if (!selection) {
    return (
      <section
        id="component-inspector-panel"
        tabIndex={-1}
        className="inspector-card-clean"
        aria-label={tr(lang, "SLD Inspector", "Inspector SLD", "SLDインスペクタ")}
      >
        <div className="inspector-header">
          <div>
            <span className="inspector-eyebrow">
              {tr(lang, "SLD Inspector", "Inspector SLD", "SLDインスペクタ")}
            </span>
            <h2>
              {tr(
                lang,
                "Select a component or cable",
                "Pilih komponen atau kabel",
                "機器またはケーブルを選択",
              )}
            </h2>
          </div>
        </div>
        <p className="note" style={{ margin: 0 }}>
          {tr(
            lang,
            "Click any panel, transformer, generator, or cable on the canvas to inspect parameters, rename, duplicate, or delete it. Use + Add Component to build your custom electrical topology.",
            "Klik panel, transformator, unit pembangkit, atau kabel di kanvas untuk melihat parameter, mengubah nama, duplikasi, atau menghapus. Gunakan tombol Tambah Komponen untuk menyusun jaringan listrik kustom.",
            "キャンバス上の盤、変圧器、発電設備、またはケーブルをクリックしてパラメータ設定や複製・削除を行います。",
          )}
        </p>
      </section>
    );
  }

  if (selection.kind === "cable") {
    const idx = network.cables.findIndex((c) => c.id === selection.id);
    const cable = idx >= 0 ? network.cables[idx] : undefined;
    if (!cable) return null;

    const cableCode = `C${idx + 1}`;
    const vLl = inferCableVoltageV(cable, network);
    const backendCable = validationResult?.cables.find((c) => c.id === cable.id);
    const preview =
      previewMap.cables[cable.id] ?? computeCablePreview(cable, vLl, 0);
    const iecSpec = resolveCableSpecPreview(cable);

    const status: "ok" | "warning" | "error" =
      matchingIssues.errors.length > 0
        ? "error"
        : matchingIssues.warnings.length > 0
          ? "warning"
          : backendCable?.status ?? preview.status;
    const chip = statusChipInfo(status, lang);

    const updateCable = (patch: Partial<CableFeederConfig>) => {
      const nextCables = network.cables.map((c) =>
        c.id === cable.id ? { ...c, ...patch } : c,
      );
      onChangeNetwork({ ...network, cables: nextCables });
    };

    const prot = cable.protection ?? {
      breaker_type: "MCCB" as BreakerType,
      frame_af: 400,
      trip_at: 320,
      icu_ka: 36,
      ct_primary_a: null,
      relay_codes: [],
    };

    const updateProtection = (patch: Partial<typeof prot>) => {
      updateCable({ protection: { ...prot, ...patch } });
    };

    const advOverrideCount = [
      cable.r_ohm_per_km != null,
      cable.x_ohm_per_km != null,
      cable.base_ampacity_a != null,
      cable.derating_factor != null && cable.derating_factor !== 0.85,
      cable.operating_temp_c != null && cable.operating_temp_c !== 90,
      cable.power_factor != null && cable.power_factor !== 0.95,
      cable.max_voltage_drop_pct != null && cable.max_voltage_drop_pct !== 3.0,
      (cable.capex_per_m ?? 0) > 0,
      Boolean(cable.protection?.ct_primary_a),
      Boolean(cable.protection?.relay_codes?.length),
    ].filter(Boolean).length;

    return (
      <section
        id="component-inspector-panel"
        tabIndex={-1}
        className="inspector-card-clean"
        aria-label={tr(lang, "Cable feeder inspector", "Inspector kabel feeder", "ケーブルインスペクタ")}
      >
        {/* Zona 1: Header Editable */}
        <div className="inspector-header">
          <div style={{ flex: "1 1 200px", minWidth: 0 }}>
            <span className="inspector-eyebrow">
              {`${cableCode} | ${cable.voltage_class} (${cable.source_id} -> ${cable.target_id})`}
            </span>
            <input
              type="text"
              className="inspector-name-input"
              aria-label={tr(lang, "Cable name", "Nama kabel", "ケーブル名")}
              value={cable.name}
              onChange={(e) => updateCable({ name: e.target.value })}
            />
          </div>
          <span className={chip.className}>{chip.label}</span>
        </div>

        {renderActionStrip()}

        {/* Zona 2: Banner Validasi */}
        {renderValidationBanner()}

        {/* Zona 3: Mode Simple + Live Preview */}
        <div className="inspector-section-grid">
          <div className="field-row">
            <label htmlFor="cable-source">{tr(lang, "From Node", "Dari Node", "始点ノード")}</label>
            <select
              id="cable-source"
              value={cable.source_id}
              onChange={(e) => {
                const nextSrc = e.target.value;
                if (nextSrc !== cable.target_id) updateCable({ source_id: nextSrc });
              }}
            >
              {allNodes.map((n) => (
                <option key={n.id} value={n.id} disabled={n.id === cable.target_id}>
                  {n.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field-row">
            <label htmlFor="cable-target">{tr(lang, "To Node", "Ke Node", "終点ノード")}</label>
            <select
              id="cable-target"
              value={cable.target_id}
              onChange={(e) => {
                const nextDst = e.target.value;
                if (nextDst !== cable.source_id) updateCable({ target_id: nextDst });
              }}
            >
              {allNodes.map((n) => (
                <option key={n.id} value={n.id} disabled={n.id === cable.source_id}>
                  {n.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field-row">
            <label htmlFor="cable-vclass">{tr(lang, "Voltage Class", "Kelas Tegangan", "定格電圧クラス")}</label>
            <select
              id="cable-vclass"
              value={cable.voltage_class}
              onChange={(e) =>
                updateCable({ voltage_class: e.target.value as "0.6/1kV" | "12/20kV" })
              }
            >
              <option value="0.6/1kV">0.6/1kV (LV)</option>
              <option value="12/20kV">12/20kV (MV)</option>
            </select>
          </div>

          <div className="field-row">
            <label htmlFor="cable-conductor">{tr(lang, "Conductor", "Konduktor", "導体")}</label>
            <select
              id="cable-conductor"
              value={cable.conductor}
              onChange={(e) => updateCable({ conductor: e.target.value as "Cu" | "Al" })}
            >
              <option value="Cu">Cu (Tembaga)</option>
              <option value="Al">Al (Aluminium)</option>
            </select>
          </div>

          <div className="field-row">
            <label htmlFor="cable-insulation">{tr(lang, "Insulation", "Isolasi", "絶縁体")}</label>
            <select
              id="cable-insulation"
              value={cable.insulation}
              onChange={(e) => updateCable({ insulation: e.target.value })}
            >
              <option value="XLPE/PVC">XLPE/PVC</option>
              <option value="N2XSY">N2XSY</option>
              <option value="N2XSEBY">N2XSEBY</option>
              <option value="NYA/NYY">NYA/NYY</option>
            </select>
          </div>

          <div className="field-row">
            <label htmlFor="cable-section">{tr(lang, "Cross Section (mm2)", "Penampang (mm2)", "断面積 (mm2)")}</label>
            <select
              id="cable-section"
              value={cable.cross_section_mm2}
              onChange={(e) => updateCable({ cross_section_mm2: Number(e.target.value) })}
            >
              {STANDARD_CROSS_SECTIONS_MM2.map((sz) => (
                <option key={sz} value={sz}>
                  {sz} mm2
                </option>
              ))}
            </select>
          </div>

          <div className="field-row">
            <label htmlFor="cable-runs">{tr(lang, "Parallel Runs", "Jalur Paralel (run)", "並列条数 (run)")}</label>
            <input
              id="cable-runs"
              type="number"
              min={1}
              max={20}
              step={1}
              value={cable.parallel_runs}
              onChange={(e) =>
                updateCable({ parallel_runs: Math.max(1, Math.round(Number(e.target.value) || 1)) })
              }
            />
          </div>

          <div className="field-row">
            <label htmlFor="cable-length">{tr(lang, "Length (m)", "Panjang Kabel (m)", "ケーブル長 (m)")}</label>
            <input
              id="cable-length"
              type="number"
              min={0}
              step={1}
              value={cable.length_m}
              onChange={(e) => updateCable({ length_m: Math.max(0, Number(e.target.value) || 0) })}
            />
          </div>

          <div className="field-row">
            <label htmlFor="cable-brk-type">{tr(lang, "Feeder Breaker", "Pemutus Feeder", "遮断器")}</label>
            <select
              id="cable-brk-type"
              value={prot.breaker_type}
              onChange={(e) => updateProtection({ breaker_type: e.target.value as BreakerType })}
            >
              <option value="MCCB">MCCB</option>
              <option value="ACB">ACB</option>
              <option value="VCB">VCB</option>
              <option value="LBS">LBS</option>
            </select>
          </div>

          <div className="field-row">
            <label htmlFor="cable-brk-af">{tr(lang, "Frame (AF)", "Frame (AF)", "フレーム (AF)")}</label>
            <input
              id="cable-brk-af"
              type="number"
              min={10}
              step={10}
              value={prot.frame_af}
              onChange={(e) => updateProtection({ frame_af: Math.max(10, Number(e.target.value) || 100) })}
            />
          </div>

          <div className="field-row">
            <label htmlFor="cable-brk-at">{tr(lang, "Trip Rating (AT)", "Trip Rating (AT)", "トリップ (AT)")}</label>
            <input
              id="cable-brk-at"
              type="number"
              min={10}
              step={10}
              value={prot.trip_at}
              onChange={(e) => updateProtection({ trip_at: Math.max(10, Number(e.target.value) || 100) })}
            />
          </div>

          <div className="field-row">
            <label className="checkbox-row" htmlFor="cable-bidir">
              <input
                id="cable-bidir"
                type="checkbox"
                checked={Boolean(cable.bidirectional)}
                onChange={(e) => updateCable({ bidirectional: e.target.checked })}
              />
              <span>{tr(lang, "Bidirectional flow", "Aliran dua arah", "双方向潮流")}</span>
            </label>
          </div>
        </div>

        <div className="inspector-preview-box">
          <div className="elec-preview-grid">
            <div className="elec-preview-item">
              <span className="elec-preview-label">
                {tr(lang, "Peak Current / Effective Ampacity", "Arus Puncak / Ampacity Efektif", "ピーク電流 / 許容電流")}
              </span>
              <strong className="elec-preview-val">
                {`${formatNumber(preview.peakCurrentA, lang, 1)} A / ${formatNumber(preview.effectiveAmpacityA, lang, 1)} A (${formatNumber(preview.utilizationPct, lang, 1)}%)`}
              </strong>
            </div>
            <div className="elec-preview-item">
              <span className="elec-preview-label">
                {tr(lang, "Voltage Drop (dV%)", "Jatuh Tegangan (dV%)", "電圧降下 (dV%)")}
              </span>
              <strong
                className="elec-preview-val"
                style={{
                  color:
                    preview.voltageDropPct > (cable.max_voltage_drop_pct ?? 3.0)
                      ? "var(--warntext)"
                      : "var(--success)",
                }}
              >
                {`${formatNumber(preview.voltageDropPct, lang, 2)}% (<= ${formatNumber(cable.max_voltage_drop_pct ?? 3.0, lang, 1)}%)`}
              </strong>
            </div>
            <div className="elec-preview-item">
              <span className="elec-preview-label">
                {tr(lang, "Peak Cable Loss", "Rugi Puncak Kabel", "ピーク損失")}
              </span>
              <strong className="elec-preview-val">{`${formatNumber(preview.peakLossKw, lang, 3)} kW`}</strong>
            </div>
          </div>
          <p className="inspector-preview-note">{previewNote}</p>
        </div>

        {/* Zona 4: Accordion Advanced */}
        <details className="inspector-accordion">
          <summary>
            <span>{tr(lang, "Advanced Cable & Protection", "Parameter Lanjutan Kabel & Proteksi", "ケーブル・保護詳細設定")}</span>
            <span className="chip">{advOverrideCount}</span>
          </summary>
          <div className="inspector-accordion-body inspector-section-grid">
            <div className="field-row">
              <label htmlFor="cable-r-override">
                {`r (ohm/km)${iecSpec ? ` [IEC: ${iecSpec.r_ohm_per_km}]` : ""}`}
              </label>
              <input
                id="cable-r-override"
                type="number"
                step="0.001"
                placeholder={iecSpec ? String(iecSpec.r_ohm_per_km) : "Auto"}
                value={cable.r_ohm_per_km ?? ""}
                onChange={(e) => updateCable({ r_ohm_per_km: parseOptionalNumber(e.target.value) })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="cable-x-override">
                {`x (ohm/km)${iecSpec ? ` [IEC: ${iecSpec.x_ohm_per_km}]` : ""}`}
              </label>
              <input
                id="cable-x-override"
                type="number"
                step="0.001"
                placeholder={iecSpec ? String(iecSpec.x_ohm_per_km) : "Auto"}
                value={cable.x_ohm_per_km ?? ""}
                onChange={(e) => updateCable({ x_ohm_per_km: parseOptionalNumber(e.target.value) })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="cable-iz-override">
                {`Iz Dasar (A)${iecSpec ? ` [IEC: ${iecSpec.base_ampacity_a}]` : ""}`}
              </label>
              <input
                id="cable-iz-override"
                type="number"
                step="1"
                placeholder={iecSpec ? String(iecSpec.base_ampacity_a) : "Auto"}
                value={cable.base_ampacity_a ?? ""}
                onChange={(e) => updateCable({ base_ampacity_a: parseOptionalNumber(e.target.value) })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="cable-derating">{tr(lang, "Derating Factor", "Faktor Derating", "低減係数")}</label>
              <input
                id="cable-derating"
                type="number"
                min={0.1}
                max={1.2}
                step={0.01}
                value={cable.derating_factor ?? 0.85}
                onChange={(e) => updateCable({ derating_factor: Number(e.target.value) || 0.85 })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="cable-temp">{tr(lang, "Operating Temp (C)", "Suhu Operasi (C)", "運転温度 (C)")}</label>
              <input
                id="cable-temp"
                type="number"
                min={20}
                max={150}
                step={1}
                value={cable.operating_temp_c ?? 90}
                onChange={(e) => updateCable({ operating_temp_c: Number(e.target.value) || 90 })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="cable-pf">{tr(lang, "Power Factor (PF)", "Faktor Daya (PF)", "力率 (PF)")}</label>
              <input
                id="cable-pf"
                type="number"
                min={0.5}
                max={1}
                step={0.01}
                value={cable.power_factor ?? 0.95}
                onChange={(e) => updateCable({ power_factor: Number(e.target.value) || 0.95 })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="cable-max-vd">{tr(lang, "Max dV Target (%)", "Batas Target dV (%)", "許容電圧降下 (%)")}</label>
              <input
                id="cable-max-vd"
                type="number"
                min={0.5}
                max={20}
                step={0.1}
                value={cable.max_voltage_drop_pct ?? 3.0}
                onChange={(e) => updateCable({ max_voltage_drop_pct: Number(e.target.value) || 3.0 })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="cable-icu">{tr(lang, "Breaking Capacity Icu (kA)", "Icu (kA)", "遮断容量 Icu (kA)")}</label>
              <input
                id="cable-icu"
                type="number"
                min={1}
                step={1}
                value={prot.icu_ka}
                onChange={(e) => updateProtection({ icu_ka: Number(e.target.value) || 25 })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="cable-ct">{tr(lang, "CT Primary (A)", "Rasio CT Primer (A)", "CT一次 (A)")}</label>
              <input
                id="cable-ct"
                type="number"
                min={10}
                step={10}
                placeholder="Opsional"
                value={prot.ct_primary_a ?? ""}
                onChange={(e) => updateProtection({ ct_primary_a: parseOptionalNumber(e.target.value) })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="cable-relay">{tr(lang, "Relay Codes", "Kode Relay", "保護リレー")}</label>
              <input
                id="cable-relay"
                type="text"
                placeholder="50/51, 50N/51N"
                value={(prot.relay_codes ?? []).join(", ")}
                onChange={(e) => updateProtection({ relay_codes: parseCommaList(e.target.value) })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="cable-capex-m">{tr(lang, "CAPEX per Meter", "CAPEX per Meter", "単価 (/m)")}</label>
              <input
                id="cable-capex-m"
                type="number"
                min={0}
                step={10000}
                value={cable.capex_per_m ?? 0}
                onChange={(e) => updateCable({ capex_per_m: Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
          </div>
        </details>
      </section>
    );
  }

  if (selection.kind === "transformer") {
    const trafo = network.transformers.find((t) => t.id === selection.id);
    if (!trafo) return null;

    const preview =
      previewMap.transformers[trafo.id] ?? computeTransformerPreview(trafo, 0);
    const backendTrafo = validationResult?.transformers.find((t) => t.id === trafo.id);
    const status: "ok" | "warning" | "error" =
      matchingIssues.errors.length > 0
        ? "error"
        : matchingIssues.warnings.length > 0
          ? "warning"
          : backendTrafo?.status ?? preview.status;
    const chip = statusChipInfo(status, lang);

    const updateTrafo = (patch: Partial<TransformerNodeConfig>) => {
      onChangeNetwork({
        ...network,
        transformers: network.transformers.map((t) =>
          t.id === trafo.id ? { ...t, ...patch } : t,
        ),
      });
    };

    const advCount = [
      trafo.p0_kw != null,
      trafo.pk_kw != null,
      trafo.impedance_z_pct != null && trafo.impedance_z_pct !== 6.0,
      trafo.ngr_ohm != null,
      trafo.ngr_ampere != null,
      (trafo.capex ?? 0) > 0,
      (trafo.om_annual ?? 0) > 0,
    ].filter(Boolean).length;

    return (
      <section
        id="component-inspector-panel"
        tabIndex={-1}
        className="inspector-card-clean"
        aria-label={tr(lang, "Transformer inspector", "Inspector transformator", "変圧器インスペクタ")}
      >
        <div className="inspector-header">
          <div style={{ flex: "1 1 200px", minWidth: 0 }}>
            <span className="inspector-eyebrow">
              {`${trafo.role.toUpperCase()} | ${trafo.primary_voltage_v} V / ${trafo.secondary_voltage_v} V`}
            </span>
            <input
              type="text"
              className="inspector-name-input"
              aria-label={tr(lang, "Transformer name", "Nama transformator", "変圧器名")}
              value={trafo.name}
              onChange={(e) => updateTrafo({ name: e.target.value })}
            />
          </div>
          <span className={chip.className}>{chip.label}</span>
        </div>

        {renderActionStrip(trafo.id)}
        {renderValidationBanner()}

        <div className="inspector-section-grid">
          <div className="field-row">
            <label htmlFor="tr-role">{tr(lang, "Transformer Role", "Fungsi Trafo", "変圧器用途")}</label>
            <select
              id="tr-role"
              value={trafo.role}
              onChange={(e) =>
                updateTrafo({ role: e.target.value as TransformerNodeConfig["role"] })
              }
            >
              <option value="isolation">Isolation</option>
              <option value="step_up">Step-Up</option>
              <option value="auxiliary">Auxiliary</option>
            </select>
          </div>

          <div className="field-row">
            <label htmlFor="tr-kva">{tr(lang, "Rated Capacity (kVA)", "Rating (kVA)", "定格容量 (kVA)")}</label>
            <input
              id="tr-kva"
              type="number"
              min={10}
              step={10}
              value={trafo.rating_kva}
              onChange={(e) => updateTrafo({ rating_kva: Math.max(10, Number(e.target.value) || 100) })}
            />
          </div>

          <div className="field-row">
            <label htmlFor="tr-vpri">{tr(lang, "Primary Voltage (V)", "Tegangan Primer (V)", "一次電圧 (V)")}</label>
            <input
              id="tr-vpri"
              type="number"
              min={100}
              step={10}
              value={trafo.primary_voltage_v}
              onChange={(e) => updateTrafo({ primary_voltage_v: Math.max(100, Number(e.target.value) || 400) })}
            />
          </div>

          <div className="field-row">
            <label htmlFor="tr-vsec">{tr(lang, "Secondary Voltage (V)", "Tegangan Sekunder (V)", "二次電圧 (V)")}</label>
            <input
              id="tr-vsec"
              type="number"
              min={100}
              step={10}
              value={trafo.secondary_voltage_v}
              onChange={(e) => updateTrafo({ secondary_voltage_v: Math.max(100, Number(e.target.value) || 20000) })}
            />
          </div>

          <div className="field-row">
            <label htmlFor="tr-eff">{tr(lang, "Nominal Efficiency (%)", "Efisiensi Nominal (%)", "定格効率 (%)")}</label>
            <input
              id="tr-eff"
              type="number"
              min={80}
              max={99.9}
              step={0.1}
              value={trafo.nominal_efficiency_pct ?? 98.5}
              onChange={(e) => updateTrafo({ nominal_efficiency_pct: Number(e.target.value) || 98.5 })}
            />
          </div>
        </div>

        <div className="inspector-preview-box">
          <div className="elec-preview-grid">
            <div className="elec-preview-item">
              <span className="elec-preview-label">
                {tr(lang, "Estimated Peak Load", "Beban Puncak", "ピーク負荷")}
              </span>
              <strong className="elec-preview-val">{`${formatNumber(preview.peakKva, lang, 1)} kVA`}</strong>
            </div>
            <div className="elec-preview-item">
              <span className="elec-preview-label">
                {tr(lang, "Loading Ratio", "Pembebanan", "負荷率")}
              </span>
              <strong
                className="elec-preview-val"
                style={{
                  color:
                    preview.loadingPct > 100
                      ? "var(--errtext)"
                      : preview.loadingPct > 85
                        ? "var(--warntext)"
                        : "var(--success)",
                }}
              >
                {`${formatNumber(preview.loadingPct, lang, 1)}%`}
              </strong>
            </div>
            <div className="elec-preview-item">
              <span className="elec-preview-label">
                {tr(lang, "Estimated P0 / Pk", "Estimasi P0 / Pk", "P0 / Pk 概算")}
              </span>
              <strong className="elec-preview-val">
                {`${formatNumber(preview.p0Kw, lang, 2)} kW / ${formatNumber(preview.pkKw, lang, 2)} kW`}
              </strong>
            </div>
          </div>
          <p className="inspector-preview-note">{previewNote}</p>
        </div>

        <details className="inspector-accordion">
          <summary>
            <span>{tr(lang, "Advanced Transformer Parameters", "Parameter Lanjutan Transformator", "変圧器詳細設定")}</span>
            <span className="chip">{advCount}</span>
          </summary>
          <div className="inspector-accordion-body inspector-section-grid">
            <div className="field-row">
              <label htmlFor="tr-p0">P0 Override (kW)</label>
              <input
                id="tr-p0"
                type="number"
                step="0.01"
                placeholder={preview.p0Kw.toFixed(2)}
                value={trafo.p0_kw ?? ""}
                onChange={(e) => updateTrafo({ p0_kw: parseOptionalNumber(e.target.value) })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="tr-pk">Pk Override (kW)</label>
              <input
                id="tr-pk"
                type="number"
                step="0.01"
                placeholder={preview.pkKw.toFixed(2)}
                value={trafo.pk_kw ?? ""}
                onChange={(e) => updateTrafo({ pk_kw: parseOptionalNumber(e.target.value) })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="tr-z">{tr(lang, "Impedance Z (%)", "Impedansi Z (%)", "インピーダンス Z (%)")}</label>
              <input
                id="tr-z"
                type="number"
                min={1}
                max={20}
                step={0.1}
                value={trafo.impedance_z_pct ?? 6.0}
                onChange={(e) => updateTrafo({ impedance_z_pct: Number(e.target.value) || 6.0 })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="tr-vg">{tr(lang, "Vector Group", "Vektor Grup", "結線方式")}</label>
              <select
                id="tr-vg"
                value={trafo.vector_group ?? "Dyn11"}
                onChange={(e) => updateTrafo({ vector_group: e.target.value })}
              >
                <option value="Dyn11">Dyn11</option>
                <option value="YNd11">YNd11</option>
                <option value="Dyn5">Dyn5</option>
                <option value="Yyn0">Yyn0</option>
              </select>
            </div>

            <div className="field-row">
              <label htmlFor="tr-cool">{tr(lang, "Cooling Type", "Pendinginan", "冷却方式")}</label>
              <select
                id="tr-cool"
                value={trafo.cooling ?? "ONAN"}
                onChange={(e) => updateTrafo({ cooling: e.target.value as "ONAN" | "Dry" })}
              >
                <option value="ONAN">ONAN (Oil)</option>
                <option value="Dry">Dry Type</option>
              </select>
            </div>

            <div className="field-row">
              <label htmlFor="tr-mech">{tr(lang, "Mechanical Protections", "Proteksi Mekanis", "機械的保護")}</label>
              <input
                id="tr-mech"
                type="text"
                value={(trafo.mechanical_protections ?? []).join(", ")}
                onChange={(e) => updateTrafo({ mechanical_protections: parseCommaList(e.target.value) })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="tr-ngr-ohm">NGR (ohm)</label>
              <input
                id="tr-ngr-ohm"
                type="number"
                min={0}
                step={1}
                placeholder="Opsional"
                value={trafo.ngr_ohm ?? ""}
                onChange={(e) => updateTrafo({ ngr_ohm: parseOptionalNumber(e.target.value) })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="tr-ngr-amp">NGR (A)</label>
              <input
                id="tr-ngr-amp"
                type="number"
                min={0}
                step={10}
                placeholder="Opsional"
                value={trafo.ngr_ampere ?? ""}
                onChange={(e) => updateTrafo({ ngr_ampere: parseOptionalNumber(e.target.value) })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="tr-capex">CAPEX</label>
              <input
                id="tr-capex"
                type="number"
                min={0}
                step={1000000}
                value={trafo.capex ?? 0}
                onChange={(e) => updateTrafo({ capex: Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="tr-om">{tr(lang, "Annual O&M", "O&M Tahunan", "年間O&M費")}</label>
              <input
                id="tr-om"
                type="number"
                min={0}
                step={100000}
                value={trafo.om_annual ?? 0}
                onChange={(e) => updateTrafo({ om_annual: Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
          </div>
        </details>
      </section>
    );
  }

  if (selection.kind === "panel") {
    const panel = network.panels.find((p) => p.id === selection.id);
    if (!panel) return null;

    const connectedCount = previewMap.panelConnectedCounts[panel.id] ?? 0;
    const hasVoltageError = matchingIssues.errors.some((e) => e.code === "voltage_mismatch");
    const status: "ok" | "warning" | "error" =
      matchingIssues.errors.length > 0
        ? "error"
        : matchingIssues.warnings.length > 0
          ? "warning"
          : "ok";
    const chip = statusChipInfo(status, lang);

    const updatePanel = (patch: Partial<PanelNodeConfig>) => {
      onChangeNetwork({
        ...network,
        panels: network.panels.map((p) =>
          p.id === panel.id ? { ...p, ...patch } : p,
        ),
      });
    };

    const inc = panel.incomer_breaker ?? {
      breaker_type: "ACB" as BreakerType,
      frame_af: 800,
      trip_at: 630,
      icu_ka: 36,
    };

    const updateIncomer = (patch: Partial<typeof inc>) => {
      updatePanel({ incomer_breaker: { ...inc, ...patch } });
    };

    const advCount = [
      (panel.short_circuit_ka ?? 25) !== 25,
      Boolean(panel.incomer_breaker),
      Boolean(panel.ct_primary_a),
      Boolean(panel.vt_ratio),
      Boolean(panel.relay_codes?.length),
      Boolean(panel.has_lightning_arrester),
      (panel.capex ?? 0) > 0,
    ].filter(Boolean).length;

    const isMainOutgoing = network.main_outgoing_node_id === panel.id;

    return (
      <section
        id="component-inspector-panel"
        tabIndex={-1}
        className="inspector-card-clean"
        aria-label={tr(lang, "Panel inspector", "Inspector panel", "分電盤インスペクタ")}
      >
        <div className="inspector-header">
          <div style={{ flex: "1 1 200px", minWidth: 0 }}>
            <span className="inspector-eyebrow">{`${panel.category.toUpperCase()} | ${panel.voltage_v} V`}</span>
            <input
              type="text"
              className="inspector-name-input"
              aria-label={tr(lang, "Panel name", "Nama panel", "盤名称")}
              value={panel.name}
              onChange={(e) => updatePanel({ name: e.target.value })}
            />
          </div>
          <span className={chip.className}>{chip.label}</span>
        </div>

        {renderActionStrip(panel.id)}
        {renderValidationBanner()}

        <div className="inspector-section-grid">
          <div className="field-row">
            <label htmlFor="pnl-cat">{tr(lang, "Category", "Kategori", "カテゴリ")}</label>
            <select
              id="pnl-cat"
              value={panel.category}
              onChange={(e) =>
                updatePanel({ category: e.target.value as PanelNodeConfig["category"] })
              }
            >
              <option value="lv_panel">LV Panel</option>
              <option value="mv_switchgear">MV Switchgear</option>
              <option value="aux_panel">Aux Panel</option>
            </select>
          </div>

          <div className="field-row">
            <label htmlFor="pnl-volt">{tr(lang, "Voltage Level (V)", "Tegangan (V)", "電圧レベル (V)")}</label>
            <input
              id="pnl-volt"
              type="number"
              min={100}
              step={10}
              value={panel.voltage_v}
              onChange={(e) => updatePanel({ voltage_v: Math.max(100, Number(e.target.value) || 400) })}
            />
          </div>

          <div className="field-row">
            <label htmlFor="pnl-busbar">{tr(lang, "Busbar Rating (A)", "Rating Busbar (A)", "母線定格 (A)")}</label>
            <input
              id="pnl-busbar"
              type="number"
              min={50}
              step={50}
              value={panel.busbar_rating_a}
              onChange={(e) => updatePanel({ busbar_rating_a: Math.max(50, Number(e.target.value) || 400) })}
            />
          </div>

          <div className="field-row">
            <label htmlFor="pnl-phases">{tr(lang, "Phases", "Fasa", "相構成")}</label>
            <select
              id="pnl-phases"
              value={panel.phases}
              onChange={(e) => updatePanel({ phases: e.target.value as "3P3W" | "3P4W" })}
            >
              <option value="3P3W">3P3W</option>
              <option value="3P4W">3P4W</option>
            </select>
          </div>

          <div className="field-row" style={{ gridColumn: "1 / -1" }}>
            <label className="checkbox-row" htmlFor="pnl-main-bus">
              <input
                id="pnl-main-bus"
                type="checkbox"
                checked={isMainOutgoing}
                onChange={(e) => {
                  if (e.target.checked) {
                    onChangeNetwork({ ...network, main_outgoing_node_id: panel.id });
                  }
                }}
              />
              <span>
                {tr(
                  lang,
                  "Set as Main Outgoing Bus",
                  "Jadikan Bus Keluaran Utama",
                  "主出力母線に設定",
                )}
              </span>
            </label>
          </div>
        </div>

        <div className="inspector-preview-box">
          <div className="elec-preview-grid">
            <div className="elec-preview-item">
              <span className="elec-preview-label">
                {tr(lang, "Connected Feeders", "Cabang Terhubung", "接続フィーダ数")}
              </span>
              <strong className="elec-preview-val">{connectedCount}</strong>
            </div>
            <div className="elec-preview-item">
              <span className="elec-preview-label">
                {tr(lang, "Voltage Consistency", "Status Tegangan", "電圧整合性")}
              </span>
              <strong
                className="elec-preview-val"
                style={{ color: hasVoltageError ? "var(--errtext)" : "var(--success)" }}
              >
                {hasVoltageError
                  ? tr(lang, "Mismatch detected", "Ada mismatch tegangan", "電圧不一致")
                  : tr(lang, "Consistent", "Konsisten", "整合")}
              </strong>
            </div>
          </div>
          <p className="inspector-preview-note">{previewNote}</p>
        </div>

        <details className="inspector-accordion">
          <summary>
            <span>{tr(lang, "Advanced Panel & Protection", "Parameter Lanjutan Panel & Proteksi", "盤・保護詳細設定")}</span>
            <span className="chip">{advCount}</span>
          </summary>
          <div className="inspector-accordion-body inspector-section-grid">
            <div className="field-row">
              <label htmlFor="pnl-isc">{tr(lang, "Fault Level (kA)", "Fault Level (kA)", "短絡定格 (kA)")}</label>
              <input
                id="pnl-isc"
                type="number"
                min={1}
                step={1}
                value={panel.short_circuit_ka ?? 25}
                onChange={(e) => updatePanel({ short_circuit_ka: Number(e.target.value) || 25 })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="pnl-inc-type">{tr(lang, "Incomer Breaker", "Incomer Breaker", "主幹遮断器")}</label>
              <select
                id="pnl-inc-type"
                value={inc.breaker_type}
                onChange={(e) => updateIncomer({ breaker_type: e.target.value as BreakerType })}
              >
                <option value="MCCB">MCCB</option>
                <option value="ACB">ACB</option>
                <option value="VCB">VCB</option>
                <option value="LBS">LBS</option>
              </select>
            </div>

            <div className="field-row">
              <label htmlFor="pnl-inc-af">{tr(lang, "Incomer Frame (AF)", "Frame Incomer (AF)", "主幹フレーム (AF)")}</label>
              <input
                id="pnl-inc-af"
                type="number"
                min={10}
                step={10}
                value={inc.frame_af}
                onChange={(e) => updateIncomer({ frame_af: Number(e.target.value) || 800 })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="pnl-inc-at">{tr(lang, "Incomer Trip (AT)", "Trip Incomer (AT)", "主幹トリップ (AT)")}</label>
              <input
                id="pnl-inc-at"
                type="number"
                min={10}
                step={10}
                value={inc.trip_at}
                onChange={(e) => updateIncomer({ trip_at: Number(e.target.value) || 630 })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="pnl-inc-icu">{tr(lang, "Incomer Icu (kA)", "Icu Incomer (kA)", "主幹Icu (kA)")}</label>
              <input
                id="pnl-inc-icu"
                type="number"
                min={1}
                step={1}
                value={inc.icu_ka}
                onChange={(e) => updateIncomer({ icu_ka: Number(e.target.value) || 36 })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="pnl-ct-pri">{tr(lang, "CT Primary (A)", "CT Primer (A)", "CT一次 (A)")}</label>
              <input
                id="pnl-ct-pri"
                type="number"
                min={10}
                step={10}
                placeholder="Opsional"
                value={panel.ct_primary_a ?? ""}
                onChange={(e) => updatePanel({ ct_primary_a: parseOptionalNumber(e.target.value) })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="pnl-ct-sec">{tr(lang, "CT Secondary (A)", "CT Sekunder (A)", "CT二次 (A)")}</label>
              <input
                id="pnl-ct-sec"
                type="number"
                min={1}
                max={5}
                step={4}
                value={panel.ct_secondary_a ?? 5}
                onChange={(e) => updatePanel({ ct_secondary_a: Number(e.target.value) || 5 })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="pnl-vt">{tr(lang, "VT Ratio", "Rasio VT", "VT比")}</label>
              <input
                id="pnl-vt"
                type="text"
                placeholder="20kV/110V"
                value={panel.vt_ratio ?? ""}
                onChange={(e) => updatePanel({ vt_ratio: e.target.value.trim() || null })}
              />
            </div>

            <div className="field-row">
              <label htmlFor="pnl-relay">{tr(lang, "Relay Codes", "Kode Relay", "保護リレー")}</label>
              <input
                id="pnl-relay"
                type="text"
                placeholder="50/51, 50N/51N"
                value={(panel.relay_codes ?? []).join(", ")}
                onChange={(e) => updatePanel({ relay_codes: parseCommaList(e.target.value) })}
              />
            </div>

            <div className="field-row">
              <label className="checkbox-row" htmlFor="pnl-la">
                <input
                  id="pnl-la"
                  type="checkbox"
                  checked={Boolean(panel.has_lightning_arrester)}
                  onChange={(e) => updatePanel({ has_lightning_arrester: e.target.checked })}
                />
                <span>{tr(lang, "Lightning Arrester", "Lightning Arrester", "避雷器 (LA)")}</span>
              </label>
            </div>

            <div className="field-row">
              <label htmlFor="pnl-capex">{tr(lang, "Panel CAPEX", "CAPEX Panel", "盤CAPEX")}</label>
              <input
                id="pnl-capex"
                type="number"
                min={0}
                step={1000000}
                value={panel.capex ?? 0}
                onChange={(e) => updatePanel({ capex: Math.max(0, Number(e.target.value) || 0) })}
              />
            </div>
          </div>
        </details>
      </section>
    );
  }

  if (selection.kind === "source") {
    const unit = (network.source_nodes ?? []).find((s) => s.id === selection.id);
    if (!unit) return null;

    const sameKindUnits = (network.source_nodes ?? []).filter((s) => s.kind === unit.kind);
    const totalKindRated = sameKindUnits.reduce((acc, u) => acc + (u.rated_kw ?? 0), 0);
    const sharePct =
      sameKindUnits.length > 1 && totalKindRated > 0 && (unit.rated_kw ?? 0) > 0
        ? ((unit.rated_kw ?? 0) / totalKindRated) * 100
        : 100 / Math.max(sameKindUnits.length, 1);

    const connectedCount = previewMap.panelConnectedCounts[unit.id] ?? 0;
    const status: "ok" | "warning" | "error" =
      matchingIssues.errors.length > 0
        ? "error"
        : matchingIssues.warnings.length > 0
          ? "warning"
          : "ok";
    const chip = statusChipInfo(status, lang);

    const updateUnit = (patch: Partial<TerminalNodeConfig>) => {
      onChangeNetwork({
        ...network,
        source_nodes: (network.source_nodes ?? []).map((s) =>
          s.id === unit.id ? { ...s, ...patch } : s,
        ),
      });
    };

    const isComponentEnabled =
      unit.kind === "pv"
        ? project.components.pv.enabled
        : unit.kind === "bess"
          ? project.components.bess.enabled
          : unit.kind === "biomass"
            ? project.components.biomass.enabled
            : unit.kind === "diesel"
              ? Boolean(project.components.diesel?.enabled)
              : true;

    return (
      <section
        id="component-inspector-panel"
        tabIndex={-1}
        className="inspector-card-clean"
        aria-label={tr(lang, "Unit terminal inspector", "Inspector unit pembangkit", "発電・負荷ユニット設定")}
      >
        {/* Zona 1: Header Editable */}
        <div className="inspector-header">
          <div style={{ flex: "1 1 200px", minWidth: 0 }}>
            <span className="inspector-eyebrow">
              {`${unit.kind.toUpperCase()} | ${unit.voltage_v} V`}
            </span>
            <input
              type="text"
              className="inspector-name-input"
              aria-label={tr(lang, "Unit name", "Nama unit", "ユニット名")}
              value={unit.name}
              onChange={(e) => updateUnit({ name: e.target.value })}
            />
          </div>
          <span className={chip.className}>{chip.label}</span>
        </div>

        {renderActionStrip(unit.id)}

        {/* Zona 2: Banner Validasi */}
        {renderValidationBanner()}

        {/* Zona 3: Mode Simple + Live Preview */}
        <div className="inspector-section-grid">
          <div className="field-row">
            <label htmlFor="src-rated-kw">
              {tr(lang, "Unit Capacity (kW)", "Kapasitas Unit (kW)", "ユニット容量 (kW)")}
            </label>
            <input
              id="src-rated-kw"
              type="number"
              min={0}
              step={10}
              value={unit.rated_kw ?? 0}
              onChange={(e) =>
                updateUnit({ rated_kw: Math.max(0, Number(e.target.value) || 0) })
              }
            />
          </div>

          <div className="field-row">
            <label htmlFor="src-voltage">
              {tr(lang, "Output Voltage (V)", "Tegangan Output (V)", "出力電圧 (V)")}
            </label>
            <input
              id="src-voltage"
              type="number"
              min={100}
              step={10}
              value={unit.voltage_v}
              onChange={(e) =>
                updateUnit({ voltage_v: Math.max(100, Number(e.target.value) || 400) })
              }
            />
          </div>
        </div>

        <div className="inspector-preview-box">
          <div className="elec-preview-grid">
            <div className="elec-preview-item">
              <span className="elec-preview-label">
                {tr(lang, "Distribution Share", "Porsi Aliran Daya", "出力配分比")}
              </span>
              <strong className="elec-preview-val">
                {`${formatNumber(sharePct, lang, 1)}% (${sameKindUnits.length} unit)`}
              </strong>
            </div>
            {sameKindUnits.length > 1 && (
              <div className="elec-preview-item">
                <span className="elec-preview-label">
                  {tr(lang, "Blocks vs Project", "Total Blok vs Proyek", "ブロック合計 vs 計画")}
                </span>
                <strong className="elec-preview-val">
                  {`${formatNumber(totalKindRated, lang, 0)} kW / ${formatNumber(computeComponentPeakKw(project)[unit.kind] ?? 0, lang, 0)} kW`}
                </strong>
              </div>
            )}
            <div className="elec-preview-item">
              <span className="elec-preview-label">
                {tr(lang, "Connected Feeders", "Kabel Terhubung", "接続ケーブル数")}
              </span>
              <strong className="elec-preview-val">{connectedCount}</strong>
            </div>
            <div className="elec-preview-item">
              <span className="elec-preview-label">
                {tr(lang, "Component Status", "Status Mesin Proyek", "設備ステータス")}
              </span>
              <strong
                className="elec-preview-val"
                style={{ color: isComponentEnabled ? "var(--success)" : "var(--warntext)" }}
              >
                {isComponentEnabled
                  ? tr(lang, "Active", "Aktif", "有効")
                  : tr(lang, "Inactive", "Nonaktif", "無効")}
              </strong>
            </div>
          </div>
          <p className="inspector-preview-note">{previewNote}</p>
        </div>

        {/* Zona 4: Tautan ke Parameter Mesin Utama */}
        <div style={{ marginTop: "1rem" }}>
          <button
            type="button"
            className="sld-pill-btn is-primary"
            style={{ width: "100%" }}
            onClick={() => onOpenComponentSettings(unit.kind)}
          >
            <IconSliders size={15} />
            <span>
              {tr(
                lang,
                `Edit Main ${unit.kind.toUpperCase()} Parameters`,
                `Edit Parameter Detail Mesin ${unit.kind.toUpperCase()}`,
                `${unit.kind.toUpperCase()} 詳細パラメータを編集`,
              )}
            </span>
          </button>
        </div>
      </section>
    );
  }

  return null;
}
