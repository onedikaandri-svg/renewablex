"use client";

import Link from "next/link";
import { useMemo } from "react";
import { ComponentIcon } from "@/components/Icons";
import BiomassConservativeFields from "@/components/hybrid/BiomassConservativeFields";
import RangeNumberField from "@/components/hybrid/RangeNumberField";
import { formatNumber } from "@/lib/format";
import {
  connectTopologyNodes,
  disconnectNodeFromBus,
  isKindConnectedToBus,
  isRequiredNodeKind,
  removeTopologyNode,
  resolveProjectTopology,
} from "@/lib/hybrid-topology";
import type {
  BiomassPlantSampleId,
  BiomassPresetId,
  HybridPresetsResponse,
  HybridProjectConfig,
  ScheduledOutageWindowInput,
  TopologyNode,
  TopologyNodeKind,
  TopologyValidationResult,
} from "@/lib/hybrid-types";
import { tr, usePreferences, type LangCode } from "@/lib/preferences";
import {
  computeBessLivePreview,
  computeDieselLivePreview,
  computePvLivePreview,
  countModifiedAdvancedParams,
  formatDispatchStrategyLabel,
  resetComponentToDefaults,
} from "@/lib/system-design-helpers";

const TAB_ORDER: TopologyNodeKind[] = ["pv", "bess", "biomass", "diesel", "grid", "load", "ac_bus"];

const SERIES_COLOR_BY_KIND: Record<TopologyNodeKind, string> = {
  pv: "var(--series-pv)",
  bess: "var(--series-bess)",
  biomass: "var(--series-biomass)",
  diesel: "var(--series-diesel)",
  ac_bus: "var(--accent)",
  load: "var(--series-load)",
  grid: "var(--series-grid)",
};

function wrapScheduledDayWindow(startDay: number, durationDays: number): ScheduledOutageWindowInput[] {
  const safeStart = Math.max(1, Math.min(365, Math.trunc(startDay || 1)));
  const safeDuration = Math.max(1, Math.min(364, Math.trunc(durationDays || 1)));
  const endDay = safeStart + safeDuration - 1;
  if (endDay <= 365) {
    return [{ start_day: safeStart, end_day: endDay }];
  }
  const rem = Math.min(endDay - 365, 365);
  return [
    { start_day: safeStart, end_day: 365 },
    { start_day: 1, end_day: rem },
  ];
}

function shortTabLabel(kind: TopologyNodeKind, lang: LangCode): string {
  switch (kind) {
    case "pv":
      return "Solar PV";
    case "bess":
      return "BESS";
    case "biomass":
      return "Biomass";
    case "diesel":
      return "Diesel";
    case "grid":
      return "Grid";
    case "load":
      return tr(lang, "Load", "Beban", "負荷");
    case "ac_bus":
      return "AC Bus";
  }
}

export default function ComponentInspector({
  project,
  selectedNodeId,
  presets,
  validation,
  onChangeProject,
  onSelectNode,
  onNotify,
}: {
  project: HybridProjectConfig;
  selectedNodeId: string;
  presets: HybridPresetsResponse | null;
  validation: TopologyValidationResult;
  onChangeProject: (next: HybridProjectConfig) => void;
  onSelectNode: (nodeId: string) => void;
  onNotify?: (message: string, tone: "info" | "success" | "error") => void;
}) {
  const { lang } = usePreferences();
  const topology = resolveProjectTopology(project);

  const orderedNodes = useMemo(() => {
    const orderMap = new Map(TAB_ORDER.map((k, idx) => [k, idx]));
    return [...topology.nodes].sort(
      (a, b) => (orderMap.get(a.kind) ?? 99) - (orderMap.get(b.kind) ?? 99),
    );
  }, [topology.nodes]);

  const selectedNode: TopologyNode | undefined =
    topology.nodes.find((n) => n.id === selectedNodeId) ?? orderedNodes[0];

  const issueSeverityByNode = useMemo(() => {
    const map = new Map<string, "error" | "warning">();
    for (const w of validation.warnings) {
      if (w.nodeId && !map.has(w.nodeId)) map.set(w.nodeId, "warning");
    }
    for (const err of validation.errors) {
      if (err.nodeId) map.set(err.nodeId, "error");
    }
    return map;
  }, [validation.errors, validation.warnings]);

  if (!selectedNode) {
    return (
      <aside id="component-inspector-panel" className="card" tabIndex={-1}>
        <p className="note">
          {tr(lang, "Select a component on the canvas to configure it.", "Pilih komponen di kanvas untuk mengatur parameternya.", "キャンバス上の設備を選択してください。")}
        </p>
      </aside>
    );
  }

  const acBus = topology.nodes.find((n) => n.kind === "ac_bus");
  const isBus = selectedNode.kind === "ac_bus";
  const isRequired = isRequiredNodeKind(selectedNode.kind);
  const isConnected = isKindConnectedToBus(topology, selectedNode.kind);
  const { pv, bess, biomass, diesel } = project.components;

  const nodeIssues = [...validation.errors, ...validation.warnings].filter(
    (issue) => issue.nodeId === selectedNode.id,
  );

  const modifiedAdvancedCount = countModifiedAdvancedParams(project, selectedNode.kind);
  const canResetDefaults =
    selectedNode.kind === "pv" ||
    selectedNode.kind === "bess" ||
    selectedNode.kind === "biomass" ||
    selectedNode.kind === "diesel";

  function update(updater: (prev: HybridProjectConfig) => HybridProjectConfig) {
    onChangeProject(updater(project));
  }

  function handlePlantSampleChange(sampleId: string) {
    if (!sampleId) {
      update((p) => ({
        ...p,
        components: { ...p.components, biomass: { ...p.components.biomass, plant_sample: null } },
      }));
      return;
    }
    const typed = sampleId as BiomassPlantSampleId;
    const sample = presets?.plant_samples?.[typed];
    update((p) => ({
      ...p,
      components: {
        ...p.components,
        biomass: {
          ...p.components.biomass,
          plant_sample: typed,
          rated_capacity_kw: sample ? sample.rated_capacity_kw : typed === "sample_steam_turbine_1000kw" ? 1000 : 250,
          min_load_fraction: sample ? sample.min_load_fraction : typed === "sample_steam_turbine_1000kw" ? 0.45 : 0.4,
          overhaul_interval_operating_hours: sample
            ? sample.overhaul_interval_operating_hours
            : typed === "sample_steam_turbine_1000kw"
              ? 16000
              : 8000,
        },
      },
    }));
  }

  function handleConnect() {
    if (!acBus || !selectedNode) return;
    const res = connectTopologyNodes(project, selectedNode.id, acBus.id);
    if (res.error) {
      onNotify?.(res.error.messageId, "error");
    } else {
      onChangeProject(res.project);
      onNotify?.("Komponen berhasil dihubungkan ke AC Bus.", "success");
    }
  }

  function handleDisconnect() {
    if (!selectedNode) return;
    onChangeProject(disconnectNodeFromBus(project, selectedNode.id));
    onNotify?.("Koneksi komponen ke AC Bus diputuskan.", "info");
  }

  function handleRemove() {
    if (!selectedNode) return;
    const res = removeTopologyNode(project, selectedNode.id);
    if (!res.removed) {
      onNotify?.(res.reason || "Komponen wajib dikunci.", "error");
      return;
    }
    onChangeProject(res.project);
    onSelectNode("node-ac-bus");
    onNotify?.("Komponen opsional dihapus dari kanvas.", "info");
  }

  function handleResetDefault() {
    if (
      selectedNode &&
      (selectedNode.kind === "pv" ||
        selectedNode.kind === "bess" ||
        selectedNode.kind === "biomass" ||
        selectedNode.kind === "diesel")
    ) {
      onChangeProject(resetComponentToDefaults(project, selectedNode.kind));
      onNotify?.(
        tr(
          lang,
          `${shortTabLabel(selectedNode.kind, lang)} parameters reset to default.`,
          `Parameter ${shortTabLabel(selectedNode.kind, lang)} dikembalikan ke bawaan.`,
          `${shortTabLabel(selectedNode.kind, lang)}のパラメータを初期値に戻しました。`,
        ),
        "info",
      );
    }
  }

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const nextIdx =
      e.key === "ArrowRight"
        ? (idx + 1) % orderedNodes.length
        : (idx - 1 + orderedNodes.length) % orderedNodes.length;
    const nextNode = orderedNodes[nextIdx];
    if (nextNode) onSelectNode(nextNode.id);
  }

  const titleByKind: Record<TopologyNodeKind, string> = {
    pv: tr(lang, "Solar PV", "Solar PV", "太陽光 (PV)"),
    bess: tr(lang, "BESS (Battery)", "BESS (Baterai)", "蓄電池 (BESS)"),
    biomass: tr(lang, "Biomass Plant", "Pembangkit Biomass", "バイオマス発電"),
    diesel: tr(lang, "Diesel Generator", "Diesel Generator", "ディーゼル発電機"),
    ac_bus: tr(lang, "AC Bus & EMS", "AC Bus & EMS", "ACバス・EMS"),
    load: tr(lang, "Electrical Load", "Beban Listrik", "電力負荷"),
    grid: tr(lang, "Utility Grid", "Jaringan Grid", "電力系統"),
  };

  const pvPreview = computePvLivePreview(pv);
  const bessPreview = computeBessLivePreview(bess);
  const dieselPreview = computeDieselLivePreview(diesel);

  const previewDisclaimer = tr(
    lang,
    "Estimated input preview, not simulation output",
    "Estimasi pratinjau input, bukan hasil simulasi",
    "入力プレビュー概算（シミュレーション結果ではありません）",
  );

  const advancedBadgeText =
    modifiedAdvancedCount > 0
      ? tr(
          lang,
          `Advanced Parameters (Detail) · ${modifiedAdvancedCount} modified`,
          `Parameter Lanjutan (Detail) · ${modifiedAdvancedCount} diubah`,
          `詳細パラメータ · ${modifiedAdvancedCount}件変更`,
        )
      : tr(lang, "Advanced Parameters (Detail)", "Parameter Lanjutan (Detail)", "詳細パラメータ");

  return (
    <aside id="component-inspector-panel" className="card" tabIndex={-1} aria-labelledby="h-inspector">
      {/* A. Component Switcher Tabs */}
      <div
        className="inspector-tabs"
        role="tablist"
        aria-label={tr(lang, "Select schematic component", "Pilih komponen skema", "設備タブを選択")}
      >
        {orderedNodes.map((node, idx) => {
          const isSelected = node.id === selectedNode.id;
          const issueSeverity = issueSeverityByNode.get(node.id);
          return (
            <button
              key={node.id}
              type="button"
              role="tab"
              id={`inspector-tab-${node.id}`}
              aria-selected={isSelected}
              aria-controls="inspector-tabpanel"
              className="inspector-tab"
              onClick={() => onSelectNode(node.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
            >
              <span
                className="inspector-tab-dot"
                style={{ background: SERIES_COLOR_BY_KIND[node.kind] }}
                aria-hidden="true"
              />
              <span>{shortTabLabel(node.kind, lang)}</span>
              {issueSeverity && (
                <>
                  <span
                    className={`inspector-tab-issue ${issueSeverity === "error" ? "is-error" : ""}`}
                    aria-hidden="true"
                  />
                  <span className="sr-only">
                    {issueSeverity === "error"
                      ? tr(lang, "Has topology error", "Memiliki galat topologi", "エラーあり")
                      : tr(lang, "Has warning", "Memiliki peringatan", "警告あり")}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>

      {/* B. Header Panel yang Bersih */}
      <div className="inspector-header">
        <div className="inspector-title-wrap">
          <ComponentIcon kind={selectedNode.kind} size={18} />
          <h2 id="h-inspector">{titleByKind[selectedNode.kind]}</h2>
          <span className={`chip ${isConnected ? "chip-viable" : "chip-marginal"}`}>
            {isBus
              ? tr(lang, "Bus Hub", "Pusat Bus", "中央バス")
              : isConnected
                ? tr(lang, "Connected", "Terhubung", "接続済")
                : tr(lang, "Disconnected", "Terputus", "未接続")}
          </span>
        </div>

        <div className="inspector-actions">
          {canResetDefaults && (
            <button type="button" className="btn btn-sm ghost" onClick={handleResetDefault}>
              {tr(lang, "Reset Default", "Reset Default", "初期値に戻す")}
            </button>
          )}
          {!isBus &&
            (isConnected ? (
              <button type="button" className="btn btn-sm ghost" onClick={handleDisconnect}>
                {tr(lang, "Disconnect", "Putuskan", "接続解除")}
              </button>
            ) : (
              <button type="button" className="btn btn-sm primary" onClick={handleConnect}>
                {tr(lang, "Connect", "Sambungkan", "接続する")}
              </button>
            ))}
          {!isBus && !isRequired && (
            <button type="button" className="btn btn-sm danger-ghost" onClick={handleRemove}>
              {tr(lang, "Remove", "Hapus", "削除")}
            </button>
          )}
        </div>
      </div>

      {nodeIssues.length > 0 && (
        <div
          className={nodeIssues.some((i) => i.severity === "error") ? "state bad" : "warn"}
          role="note"
          style={{ marginBottom: "1rem" }}
        >
          <ul>
            {nodeIssues.map((issue, i) => (
              <li key={i}>{lang === "en" ? issue.messageEn : issue.messageId}</li>
            ))}
          </ul>
        </div>
      )}

      {/* C & D. Isi 4 Zona Konsisten per Mesin */}
      <div
        id="inspector-tabpanel"
        role="tabpanel"
        aria-labelledby={`inspector-tab-${selectedNode.id}`}
      >
        {selectedNode.kind === "pv" && !pv.enabled && (
          <div className="state" role="note" style={{ marginTop: "0.5rem" }}>
            <p className="note" style={{ marginBottom: "0.75rem" }}>
              {tr(
                lang,
                "Solar PV is currently disabled. Activate and connect it to AC Bus to configure PV parameters (saved draft values are preserved).",
                "Solar PV sedang non-aktif. Aktifkan dan sambungkan ke AC Bus untuk mengatur parameter PV (nilai draf sebelumnya tetap tersimpan).",
                "Solar PVは現在無効です。有効化してACバスに接続するとパラメータを設定できます（以前の下書きは保持されます）。",
              )}
            </p>
            <button type="button" className="btn btn-sm primary" onClick={handleConnect}>
              {tr(lang, "Activate & Connect Solar PV", "Aktifkan & Sambungkan Solar PV", "Solar PVを有効化して接続")}
            </button>
          </div>
        )}

        {selectedNode.kind === "pv" && pv.enabled && (
          <div>
            {/* Zona 1: Mode Model */}
            <div className="inspector-zone">
              <div className="fld" style={{ marginTop: 0 }}>
                <label htmlFor="pv-model">Model Simulasi PV</label>
                <select
                  id="pv-model"
                  value={pv.model}
                  onChange={(e) =>
                    update((p) => ({
                      ...p,
                      components: {
                        ...p.components,
                        pv: { ...p.components.pv, model: e.target.value as "pvwatts_v1" | "detailed_v1" },
                      },
                    }))
                  }
                >
                  <option value="detailed_v1">Model Fisik Detail (Transposisi &amp; Suhu Sel)</option>
                  <option value="pvwatts_v1">Model Cepat (Standar)</option>
                </select>
              </div>
            </div>

            {/* Zona 2: Mode Simple */}
            <div className="inspector-zone">
              <RangeNumberField
                id="pv-kwp"
                label="Kapasitas DC PV"
                unit="kWp"
                min={1}
                max={10000}
                step={10}
                value={pv.capacity_kwp}
                error={pv.capacity_kwp <= 0 ? "Kapasitas DC PV harus lebih besar dari 0 kWp." : undefined}
                onChange={(v) =>
                  update((p) => ({ ...p, components: { ...p.components, pv: { ...p.components.pv, capacity_kwp: v } } }))
                }
              />
              <RangeNumberField
                id="pv-inv"
                label="Kapasitas AC Inverter"
                unit="kW"
                min={1}
                max={10000}
                step={10}
                value={pv.inverter_ac_kw}
                error={pv.inverter_ac_kw <= 0 ? "Kapasitas AC inverter harus lebih besar dari 0 kW." : undefined}
                onChange={(v) =>
                  update((p) => ({
                    ...p,
                    components: { ...p.components, pv: { ...p.components.pv, inverter_ac_kw: v } },
                  }))
                }
              />

              <div className="grid-2">
                <div className="fld">
                  <label htmlFor="pv-tilt">Kemiringan (Tilt, derajat)</label>
                  <input
                    id="pv-tilt"
                    type="number"
                    min={0}
                    max={90}
                    value={pv.tilt_degrees}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        update((p) => ({
                          ...p,
                          components: { ...p.components, pv: { ...p.components.pv, tilt_degrees: v } },
                        }));
                      }
                    }}
                  />
                </div>
                <div className="fld">
                  <label htmlFor="pv-az">Azimuth (0=Utara / 180=Selatan)</label>
                  <input
                    id="pv-az"
                    type="number"
                    min={-180}
                    max={360}
                    value={pv.azimuth_degrees}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        update((p) => ({
                          ...p,
                          components: { ...p.components, pv: { ...p.components.pv, azimuth_degrees: v } },
                        }));
                      }
                    }}
                  />
                </div>
              </div>

              {pv.model === "pvwatts_v1" && (
                <div className="fld">
                  <label htmlFor="pv-sys-loss">Rugi Sistem Total (%)</label>
                  <input
                    id="pv-sys-loss"
                    type="number"
                    step="0.5"
                    min={0}
                    max={80}
                    value={Number((pv.system_loss_fraction * 100).toFixed(2))}
                    onChange={(e) => {
                      const v = Number(e.target.value) / 100;
                      if (Number.isFinite(v)) {
                        update((p) => ({
                          ...p,
                          components: { ...p.components, pv: { ...p.components.pv, system_loss_fraction: v } },
                        }));
                      }
                    }}
                  />
                </div>
              )}
            </div>

            {/* Zona 3: Kotak Pratinjau Input */}
            <div className="inspector-preview-box">
              <p className="inspector-preview-title">Pratinjau Input PV</p>
              <div className="inspector-preview-grid">
                <div className="inspector-preview-metric">
                  <span>Rasio DC/AC</span>
                  <strong>
                    {pvPreview.dcAcRatio !== null ? formatNumber(pvPreview.dcAcRatio, lang, 2) : "Tidak sah"}
                  </strong>
                </div>
                <div className="inspector-preview-metric">
                  <span>Status Rentang Lazim</span>
                  <strong style={{ color: pvPreview.isNormalRange ? "var(--success)" : "var(--warntext)" }}>
                    {pvPreview.dcAcRatio === null
                      ? "Periksa kapasitas"
                      : pvPreview.isNormalRange
                        ? "Normal (0,8 sampai 1,6)"
                        : "Di luar 0,8 sampai 1,6"}
                  </strong>
                </div>
              </div>
              <p className="inspector-preview-note">{previewDisclaimer}</p>
            </div>

            {/* Zona 4: Parameter Lanjutan (Detail) */}
            <details className="inspector-accordion">
              <summary>
                <span>{advancedBadgeText}</span>
                <span className="unit">{tr(lang, "Expand", "Buka", "展開")}</span>
              </summary>
              <div className="inspector-accordion-body">
                <div className="grid-2">
                  <div className="fld">
                    <label htmlFor="pv-deg">Degradasi (%/thn)</label>
                    <input
                      id="pv-deg"
                      type="number"
                      step="0.05"
                      min={0}
                      max={10}
                      value={Number((pv.annual_degradation_fraction * 100).toFixed(2))}
                      onChange={(e) => {
                        const v = Number(e.target.value) / 100;
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: {
                              ...p.components,
                              pv: { ...p.components.pv, annual_degradation_fraction: v },
                            },
                          }));
                        }
                      }}
                    />
                  </div>
                  <div className="fld">
                    <label htmlFor="pv-inv-eff">Efisiensi Inverter (%)</label>
                    <input
                      id="pv-inv-eff"
                      type="number"
                      step="0.1"
                      min={50}
                      max={100}
                      value={Number((pv.inverter_efficiency * 100).toFixed(2))}
                      onChange={(e) => {
                        const v = Number(e.target.value) / 100;
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, pv: { ...p.components.pv, inverter_efficiency: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                </div>

                {pv.model === "detailed_v1" && (
                  <>
                    <div className="grid-2">
                      <div className="fld">
                        <label htmlFor="pv-transp">Model Transposisi</label>
                        <select
                          id="pv-transp"
                          value={pv.transposition_model}
                          onChange={(e) =>
                            update((p) => ({
                              ...p,
                              components: {
                                ...p.components,
                                pv: {
                                  ...p.components.pv,
                                  transposition_model: e.target.value as "isotropic" | "hay_davies" | "perez",
                                },
                              },
                            }))
                          }
                        >
                          <option value="perez">Perez (1990)</option>
                          <option value="hay_davies">Hay-Davies</option>
                          <option value="isotropic">Isotropik</option>
                        </select>
                      </div>
                      <div className="fld">
                        <label htmlFor="pv-track">Mode Tracking</label>
                        <select
                          id="pv-track"
                          value={pv.tracking_mode}
                          onChange={(e) =>
                            update((p) => ({
                              ...p,
                              components: {
                                ...p.components,
                                pv: {
                                  ...p.components.pv,
                                  tracking_mode: e.target.value as "fixed" | "single_axis" | "two_axis",
                                },
                              },
                            }))
                          }
                        >
                          <option value="fixed">Tetap (Fixed Tilt)</option>
                          <option value="single_axis">1 Sumbu (Single Axis)</option>
                          <option value="two_axis">2 Sumbu (Two Axis)</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid-2">
                      <div className="fld">
                        <label htmlFor="pv-cell-temp-model">Model Suhu Sel</label>
                        <select
                          id="pv-cell-temp-model"
                          value={pv.cell_temp_model}
                          onChange={(e) =>
                            update((p) => ({
                              ...p,
                              components: {
                                ...p.components,
                                pv: { ...p.components.pv, cell_temp_model: e.target.value as "noct" | "faiman" },
                              },
                            }))
                          }
                        >
                          <option value="faiman">Faiman (2008, u0 &amp; u1)</option>
                          <option value="noct">NOCT Standar</option>
                        </select>
                      </div>
                      <div className="fld">
                        <label htmlFor="pv-dc-model">Model Daya DC Modul</label>
                        <select
                          id="pv-dc-model"
                          value={pv.dc_model}
                          onChange={(e) =>
                            update((p) => ({
                              ...p,
                              components: {
                                ...p.components,
                                pv: { ...p.components.pv, dc_model: e.target.value as "pvwatts" | "single_diode" },
                              },
                            }))
                          }
                        >
                          <option value="pvwatts">Efisiensi &amp; Koefisien Suhu</option>
                          <option value="single_diode">Satu-Dioda Datasheet</option>
                        </select>
                      </div>
                    </div>
                  </>
                )}

                {pv.model === "pvwatts_v1" || pv.cell_temp_model === "noct" ? (
                  <div className="grid-2">
                    <div className="fld">
                      <label htmlFor="pv-noct-c">Suhu Sel Nominal NOCT (C)</label>
                      <input
                        id="pv-noct-c"
                        type="number"
                        step="0.5"
                        min={25}
                        max={70}
                        value={pv.noct_c ?? 45.0}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) {
                            update((p) => ({
                              ...p,
                              components: { ...p.components, pv: { ...p.components.pv, noct_c: v } },
                            }));
                          }
                        }}
                      />
                    </div>
                    <div className="fld">
                      <label htmlFor="pv-temp-coeff">Koefisien Suhu Daya (%/C)</label>
                      <input
                        id="pv-temp-coeff"
                        type="number"
                        step="0.01"
                        value={Number(((pv.temp_coeff_per_c ?? -0.004) * 100).toFixed(3))}
                        onChange={(e) => {
                          const v = Number(e.target.value) / 100;
                          if (Number.isFinite(v)) {
                            update((p) => ({
                              ...p,
                              components: { ...p.components, pv: { ...p.components.pv, temp_coeff_per_c: v } },
                            }));
                          }
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="grid-2">
                      <div className="fld">
                        <label htmlFor="pv-faiman-u0">Faiman u0 (W/m2.K)</label>
                        <input
                          id="pv-faiman-u0"
                          type="number"
                          step="0.1"
                          min={1}
                          value={pv.faiman_u0 ?? 25.0}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, faiman_u0: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                      <div className="fld">
                        <label htmlFor="pv-faiman-u1">Faiman u1 (W.s/m3.K)</label>
                        <input
                          id="pv-faiman-u1"
                          type="number"
                          step="0.01"
                          min={0}
                          value={pv.faiman_u1 ?? 6.84}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, faiman_u1: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                    </div>
                    <div className="fld">
                      <label htmlFor="pv-temp-coeff">Koefisien Suhu Daya (%/C, mis. -0,40)</label>
                      <input
                        id="pv-temp-coeff"
                        type="number"
                        step="0.01"
                        value={Number(((pv.temp_coeff_per_c ?? -0.004) * 100).toFixed(3))}
                        onChange={(e) => {
                          const v = Number(e.target.value) / 100;
                          if (Number.isFinite(v)) {
                            update((p) => ({
                              ...p,
                              components: { ...p.components, pv: { ...p.components.pv, temp_coeff_per_c: v } },
                            }));
                          }
                        }}
                      />
                    </div>
                  </>
                )}

                {pv.model === "detailed_v1" && pv.dc_model === "single_diode" && (
                  <fieldset style={{ marginTop: "0.75rem" }}>
                    <legend>Parameter Satu-Dioda Datasheet</legend>
                    <div className="grid-2">
                      <div className="fld">
                        <label htmlFor="pv-sd-isc">Isc (A)</label>
                        <input
                          id="pv-sd-isc"
                          type="number"
                          step="0.1"
                          min={0.1}
                          value={pv.i_sc ?? 13.8}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, i_sc: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                      <div className="fld">
                        <label htmlFor="pv-sd-voc">Voc (V)</label>
                        <input
                          id="pv-sd-voc"
                          type="number"
                          step="0.1"
                          min={0.5}
                          value={pv.v_oc ?? 49.5}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, v_oc: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                    </div>
                    <div className="grid-2">
                      <div className="fld">
                        <label htmlFor="pv-sd-imp">Imp (A)</label>
                        <input
                          id="pv-sd-imp"
                          type="number"
                          step="0.1"
                          min={0.1}
                          value={pv.i_mp ?? 13.0}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, i_mp: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                      <div className="fld">
                        <label htmlFor="pv-sd-vmp">Vmp (V)</label>
                        <input
                          id="pv-sd-vmp"
                          type="number"
                          step="0.1"
                          min={0.5}
                          value={pv.v_mp ?? 41.5}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, v_mp: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                    </div>
                    <div className="grid-3">
                      <div className="fld">
                        <label htmlFor="pv-sd-alpha">Alpha Isc (A/K)</label>
                        <input
                          id="pv-sd-alpha"
                          type="number"
                          step="0.0005"
                          value={pv.alpha_sc ?? 0.0069}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, alpha_sc: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                      <div className="fld">
                        <label htmlFor="pv-sd-beta">Beta Voc (V/K)</label>
                        <input
                          id="pv-sd-beta"
                          type="number"
                          step="0.005"
                          value={pv.beta_voc ?? -0.1386}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, beta_voc: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                      <div className="fld">
                        <label htmlFor="pv-sd-cells">Jumlah Sel Seri</label>
                        <input
                          id="pv-sd-cells"
                          type="number"
                          step={1}
                          min={12}
                          max={200}
                          value={pv.cells_in_series ?? 72}
                          onChange={(e) => {
                            const v = Math.trunc(Number(e.target.value));
                            if (Number.isFinite(v) && v >= 1) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, cells_in_series: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                    </div>
                  </fieldset>
                )}

                <div className="fld">
                  <label htmlFor="pv-albedo">Albedo Permukaan</label>
                  <input
                    id="pv-albedo"
                    type="number"
                    step="0.01"
                    min={0}
                    max={1}
                    value={pv.albedo ?? 0.2}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        update((p) => ({
                          ...p,
                          components: { ...p.components, pv: { ...p.components.pv, albedo: v } },
                        }));
                      }
                    }}
                  />
                </div>

                {pv.model === "detailed_v1" && (
                  <>
                    <div className="grid-2">
                      <div className="fld">
                        <label htmlFor="pv-iam-b0">Koefisien IAM (b0)</label>
                        <input
                          id="pv-iam-b0"
                          type="number"
                          step="0.01"
                          min={0}
                          max={0.5}
                          value={pv.iam_b0 ?? 0.05}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, iam_b0: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                      <div className="fld">
                        <label htmlFor="pv-soiling">Soiling Rata-rata (%)</label>
                        <input
                          id="pv-soiling"
                          type="number"
                          step="0.2"
                          min={0}
                          max={50}
                          value={Number(
                            (
                              (Array.isArray(pv.soiling_monthly) && pv.soiling_monthly.length === 12
                                ? pv.soiling_monthly.reduce((acc, item) => acc + item, 0) / 12
                                : 0.02) * 100
                            ).toFixed(2),
                          )}
                          onChange={(e) => {
                            const v = Number(e.target.value) / 100;
                            if (Number.isFinite(v) && v >= 0) {
                              update((p) => ({
                                ...p,
                                components: {
                                  ...p.components,
                                  pv: { ...p.components.pv, soiling_monthly: Array.from({ length: 12 }, () => v) },
                                },
                              }));
                            }
                          }}
                        />
                      </div>
                    </div>

                    <div className="grid-3">
                      <div className="fld">
                        <label htmlFor="pv-mismatch">Rugi Mismatch (%)</label>
                        <input
                          id="pv-mismatch"
                          type="number"
                          step="0.1"
                          min={0}
                          max={30}
                          value={Number(((pv.mismatch_fraction ?? 0.02) * 100).toFixed(2))}
                          onChange={(e) => {
                            const v = Number(e.target.value) / 100;
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, mismatch_fraction: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                      <div className="fld">
                        <label htmlFor="pv-dc-wiring">Rugi Kabel DC (%)</label>
                        <input
                          id="pv-dc-wiring"
                          type="number"
                          step="0.1"
                          min={0}
                          max={30}
                          value={Number(((pv.dc_wiring_fraction ?? 0.02) * 100).toFixed(2))}
                          onChange={(e) => {
                            const v = Number(e.target.value) / 100;
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, dc_wiring_fraction: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                      <div className="fld">
                        <label htmlFor="pv-shading">Rugi Shading (%)</label>
                        <input
                          id="pv-shading"
                          type="number"
                          step="0.1"
                          min={0}
                          max={80}
                          value={Number(((pv.shading_fraction ?? 0.0) * 100).toFixed(2))}
                          onChange={(e) => {
                            const v = Number(e.target.value) / 100;
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, shading_fraction: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                    </div>

                    <div className="grid-3">
                      <div className="fld">
                        <label htmlFor="pv-avail">Rugi Ketersediaan (%)</label>
                        <input
                          id="pv-avail"
                          type="number"
                          step="0.1"
                          min={0}
                          max={50}
                          value={Number(((pv.availability_fraction ?? 0.01) * 100).toFixed(2))}
                          onChange={(e) => {
                            const v = Number(e.target.value) / 100;
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, availability_fraction: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                      <div className="fld">
                        <label htmlFor="pv-lid">Rugi LID (%)</label>
                        <input
                          id="pv-lid"
                          type="number"
                          step="0.1"
                          min={0}
                          max={20}
                          value={Number(((pv.lid_fraction ?? 0.015) * 100).toFixed(2))}
                          onChange={(e) => {
                            const v = Number(e.target.value) / 100;
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, lid_fraction: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                      <div className="fld">
                        <label htmlFor="pv-night-tare">Konsumsi Malam Inv. (kW)</label>
                        <input
                          id="pv-night-tare"
                          type="number"
                          step="0.05"
                          min={0}
                          value={pv.night_tare_kw ?? 0.0}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: { ...p.components, pv: { ...p.components.pv, night_tare_kw: v } },
                              }));
                            }
                          }}
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
            </details>
          </div>
        )}

        {selectedNode.kind === "bess" && !bess.enabled && (
          <div className="state" role="note" style={{ marginTop: "0.5rem" }}>
            <p className="note" style={{ marginBottom: "0.75rem" }}>
              {tr(
                lang,
                "BESS is currently disabled. Activate and connect it to AC Bus to configure battery parameters (saved draft values are preserved).",
                "BESS sedang non-aktif. Aktifkan dan sambungkan ke AC Bus untuk mengatur parameter baterai (nilai draf sebelumnya tetap tersimpan).",
                "BESSは現在無効です。有効化してACバスに接続すると蓄電池パラメータを設定できます（以前の下書きは保持されます）。",
              )}
            </p>
            <button type="button" className="btn btn-sm primary" onClick={handleConnect}>
              {tr(lang, "Activate & Connect BESS", "Aktifkan & Sambungkan BESS", "BESSを有効化して接続")}
            </button>
          </div>
        )}

        {selectedNode.kind === "bess" && bess.enabled && (
          <div>
            {/* Zona 2: Mode Simple */}
            <div className="inspector-zone">
              <RangeNumberField
                id="bess-kwh"
                label="Kapasitas Nominal BESS"
                unit="kWh"
                min={10}
                max={20000}
                step={20}
                value={bess.nominal_capacity_kwh}
                error={
                  bess.nominal_capacity_kwh <= 0 ? "Kapasitas nominal BESS harus lebih besar dari 0 kWh." : undefined
                }
                onChange={(v) =>
                  update((p) => ({
                    ...p,
                    components: { ...p.components, bess: { ...p.components.bess, nominal_capacity_kwh: v } },
                  }))
                }
              />
              <div className="grid-2">
                <div className="fld">
                  <label htmlFor="bess-chg">Daya Charge Maks (kW)</label>
                  <input
                    id="bess-chg"
                    type="number"
                    min={1}
                    aria-invalid={bess.max_charge_kw <= 0 ? "true" : undefined}
                    value={bess.max_charge_kw}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        update((p) => ({
                          ...p,
                          components: { ...p.components, bess: { ...p.components.bess, max_charge_kw: v } },
                        }));
                      }
                    }}
                  />
                </div>
                <div className="fld">
                  <label htmlFor="bess-dis">Daya Discharge Maks (kW)</label>
                  <input
                    id="bess-dis"
                    type="number"
                    min={1}
                    aria-invalid={bess.max_discharge_kw <= 0 ? "true" : undefined}
                    value={bess.max_discharge_kw}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        update((p) => ({
                          ...p,
                          components: { ...p.components, bess: { ...p.components.bess, max_discharge_kw: v } },
                        }));
                      }
                    }}
                  />
                </div>
              </div>
              <div className="grid-2">
                <div className="fld">
                  <label htmlFor="bess-soc-min">SOC Minimum (%)</label>
                  <input
                    id="bess-soc-min"
                    type="number"
                    min={0}
                    max={95}
                    aria-invalid={bess.soc_min_fraction >= bess.soc_max_fraction ? "true" : undefined}
                    value={Math.round(bess.soc_min_fraction * 100)}
                    onChange={(e) => {
                      const v = Number(e.target.value) / 100;
                      if (Number.isFinite(v)) {
                        update((p) => ({
                          ...p,
                          components: { ...p.components, bess: { ...p.components.bess, soc_min_fraction: v } },
                        }));
                      }
                    }}
                  />
                </div>
                <div className="fld">
                  <label htmlFor="bess-soc-max">SOC Maksimum (%)</label>
                  <input
                    id="bess-soc-max"
                    type="number"
                    min={10}
                    max={100}
                    aria-invalid={bess.soc_min_fraction >= bess.soc_max_fraction ? "true" : undefined}
                    value={Math.round(bess.soc_max_fraction * 100)}
                    onChange={(e) => {
                      const v = Number(e.target.value) / 100;
                      if (Number.isFinite(v)) {
                        update((p) => ({
                          ...p,
                          components: { ...p.components, bess: { ...p.components.bess, soc_max_fraction: v } },
                        }));
                      }
                    }}
                  />
                </div>
              </div>
              {bess.soc_min_fraction >= bess.soc_max_fraction && (
                <p className="err">SOC minimum harus lebih kecil dari SOC maksimum.</p>
              )}
              {bess.enabled && project.finance.tariff_mode === "pln_tou" && (
                <div className="inspector-preview-box" style={{ marginTop: "0.75rem" }}>
                  <p className="inspector-preview-title">
                    {tr(lang, "PLN TOU Dispatch Strategy", "Strategi Dispatch Tarif TOU PLN", "PLN時間帯別ディスパッチ戦略")}
                  </p>
                  <label className="chk" style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <input
                      type="checkbox"
                      checked={project.simulation.dispatch_strategy === "wbp_peak_shaving"}
                      onChange={(e) =>
                        update((p) => ({
                          ...p,
                          simulation: {
                            ...p.simulation,
                            dispatch_strategy: e.target.checked ? "wbp_peak_shaving" : "load_following",
                            dispatch_params: {
                              ...p.simulation.dispatch_params,
                              allow_grid_import: e.target.checked
                                ? true
                                : p.simulation.dispatch_params.allow_grid_import,
                              wbp_start_hour: p.finance.wbp_start_hour ?? 18,
                              wbp_end_hour: p.finance.wbp_end_hour ?? 22,
                            },
                          },
                        }))
                      }
                    />
                    <span>
                      {tr(
                        lang,
                        "Prioritize WBP Peak Shaving (18:00-22:00)",
                        "Prioritas Pangkas WBP (18:00-22:00)",
                        "WBPピークカット優先 (18:00-22:00)",
                      )}
                    </span>
                  </label>
                  <p className="note" style={{ marginTop: "0.35rem" }}>
                    {tr(
                      lang,
                      "Charges BESS from PV surplus or cheap LWBP power before WBP and discharges during WBP hours.",
                      "Mengisi BESS dari surplus PV atau daya LWBP sebelum WBP dan discharge utama saat jam WBP.",
                      "WBP前にPV余剰またはLWBP電力で充電し、WBP時間帯に優先放電します。",
                    )}
                  </p>
                </div>
              )}
            </div>

            {/* Zona 3: Kotak Pratinjau Input */}
            <div className="inspector-preview-box">
              <p className="inspector-preview-title">Pratinjau Input BESS</p>
              <div className="inspector-preview-grid">
                <div className="inspector-preview-metric">
                  <span>Durasi Discharge Penuh</span>
                  <strong>
                    {bessPreview.dischargeDurationHours !== null
                      ? `${formatNumber(bessPreview.dischargeDurationHours, lang, 2)} jam`
                      : "Tidak tersedia"}
                  </strong>
                </div>
                <div className="inspector-preview-metric">
                  <span>C-Rate Efektif</span>
                  <strong>
                    {bessPreview.effectiveCRate !== null
                      ? `${formatNumber(bessPreview.effectiveCRate, lang, 2)} C`
                      : "Tidak tersedia"}
                  </strong>
                </div>
              </div>
              <p className="inspector-preview-note">{previewDisclaimer}</p>
            </div>

            {/* Zona 4: Mode Advanced */}
            <details className="inspector-accordion">
              <summary>
                <span>{advancedBadgeText}</span>
                <span className="unit">{tr(lang, "Expand", "Buka", "展開")}</span>
              </summary>
              <div className="inspector-accordion-body">
                <div className="grid-3">
                  <div className="fld">
                    <label htmlFor="bess-init-soc">SOC Awal (%)</label>
                    <input
                      id="bess-init-soc"
                      type="number"
                      min={0}
                      max={100}
                      value={Math.round(bess.initial_soc_fraction * 100)}
                      onChange={(e) => {
                        const v = Number(e.target.value) / 100;
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, bess: { ...p.components.bess, initial_soc_fraction: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                  <div className="fld">
                    <label htmlFor="bess-chg-eff">Efisiensi Charge (%)</label>
                    <input
                      id="bess-chg-eff"
                      type="number"
                      step="0.5"
                      min={50}
                      max={100}
                      value={Number((bess.charge_efficiency * 100).toFixed(1))}
                      onChange={(e) => {
                        const v = Number(e.target.value) / 100;
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, bess: { ...p.components.bess, charge_efficiency: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                  <div className="fld">
                    <label htmlFor="bess-dis-eff">Efisiensi Discharge (%)</label>
                    <input
                      id="bess-dis-eff"
                      type="number"
                      step="0.5"
                      min={50}
                      max={100}
                      value={Number((bess.discharge_efficiency * 100).toFixed(1))}
                      onChange={(e) => {
                        const v = Number(e.target.value) / 100;
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, bess: { ...p.components.bess, discharge_efficiency: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="fld">
                    <label htmlFor="bess-pcs-loss">Rugi Konversi PCS (%)</label>
                    <input
                      id="bess-pcs-loss"
                      type="number"
                      step="0.2"
                      min={0}
                      max={30}
                      value={Number((bess.pcs_loss_fraction * 100).toFixed(2))}
                      onChange={(e) => {
                        const v = Number(e.target.value) / 100;
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, bess: { ...p.components.bess, pcs_loss_fraction: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                  <div className="fld">
                    <label htmlFor="bess-aux-kw">Beban Auxiliary HVAC/BMS (kW)</label>
                    <input
                      id="bess-aux-kw"
                      type="number"
                      step="0.1"
                      min={0}
                      value={bess.aux_load_kw ?? 0.0}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, bess: { ...p.components.bess, aux_load_kw: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="grid-3">
                  <div className="fld">
                    <label htmlFor="bess-cal-fade">Degradasi Kalender (%/thn)</label>
                    <input
                      id="bess-cal-fade"
                      type="number"
                      step="0.1"
                      min={0}
                      max={20}
                      value={Number((bess.calendar_fade_per_year * 100).toFixed(2))}
                      onChange={(e) => {
                        const v = Number(e.target.value) / 100;
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, bess: { ...p.components.bess, calendar_fade_per_year: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                  <div className="fld">
                    <label htmlFor="bess-cyc-fade">Degradasi Siklus (%/EFC)</label>
                    <input
                      id="bess-cyc-fade"
                      type="number"
                      step="0.001"
                      min={0}
                      max={1}
                      value={Number((bess.cycle_fade_per_efc * 100).toFixed(4))}
                      onChange={(e) => {
                        const v = Number(e.target.value) / 100;
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, bess: { ...p.components.bess, cycle_fade_per_efc: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                  <div className="fld">
                    <label htmlFor="bess-eol">Batas Akhir Umur EOL (%)</label>
                    <input
                      id="bess-eol"
                      type="number"
                      step="1"
                      min={50}
                      max={99}
                      value={Math.round(bess.eol_capacity_fraction * 100)}
                      onChange={(e) => {
                        const v = Number(e.target.value) / 100;
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, bess: { ...p.components.bess, eol_capacity_fraction: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="fld">
                  <label htmlFor="bess-repl-cost">Biaya Penggantian Baterai ({project.project.currency_code})</label>
                  <input
                    id="bess-repl-cost"
                    type="number"
                    min={0}
                    value={bess.replacement_cost}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        update((p) => ({
                          ...p,
                          components: { ...p.components, bess: { ...p.components.bess, replacement_cost: v } },
                        }));
                      }
                    }}
                  />
                </div>
              </div>
            </details>
          </div>
        )}

        {selectedNode.kind === "biomass" && !biomass.enabled && (
          <div className="state" role="note" style={{ marginTop: "0.5rem" }}>
            <p className="note" style={{ marginBottom: "0.75rem" }}>
              {tr(
                lang,
                "Biomass is currently disabled. Activate and connect it to AC Bus to configure generator parameters (saved draft values are preserved).",
                "Biomass sedang non-aktif. Aktifkan dan sambungkan ke AC Bus untuk mengatur parameter pembangkit (nilai draf sebelumnya tetap tersimpan).",
                "Biomassは現在無効です。有効化してACバスに接続すると発電機パラメータを設定できます（以前の下書きは保持されます）。",
              )}
            </p>
            <button type="button" className="btn btn-sm primary" onClick={handleConnect}>
              {tr(lang, "Activate & Connect Biomass", "Aktifkan & Sambungkan Biomass", "Biomassを有効化して接続")}
            </button>
          </div>
        )}

        {selectedNode.kind === "biomass" && biomass.enabled && (
          <div>
            {/* Zona 1: Profil Pembangkit */}
            <div className="inspector-zone">
              <div className="fld" style={{ marginTop: 0 }}>
                <label htmlFor="bio-sample">Profil Pembangkit</label>
                <select
                  id="bio-sample"
                  value={biomass.plant_sample ?? "sample_gasifier_250kw"}
                  onChange={(e) => handlePlantSampleChange(e.target.value)}
                >
                  <option value="sample_gasifier_250kw">Gasifier 250 kW</option>
                  <option value="sample_steam_turbine_1000kw">Boiler + Turbin Uap 1.000 kW</option>
                </select>
              </div>
            </div>

            {/* Zona 2: Mode Simple */}
            <div className="inspector-zone">
              <RangeNumberField
                id="bio-kw"
                label="Kapasitas Terpasang Biomass"
                unit="kW"
                min={10}
                max={10000}
                step={25}
                value={biomass.rated_capacity_kw}
                error={biomass.rated_capacity_kw <= 0 ? "Kapasitas terpasang Biomass harus lebih besar dari 0 kW." : undefined}
                onChange={(v) =>
                  update((p) => ({
                    ...p,
                    components: { ...p.components, biomass: { ...p.components.biomass, rated_capacity_kw: v } },
                  }))
                }
              />

              <div className="fld">
                <label htmlFor="bio-fuel">Preset Bahan Bakar</label>
                <select
                  id="bio-fuel"
                  value={biomass.fuel_preset}
                  onChange={(e) =>
                    update((p) => ({
                      ...p,
                      components: {
                        ...p.components,
                        biomass: { ...p.components.biomass, fuel_preset: e.target.value as BiomassPresetId },
                      },
                    }))
                  }
                >
                  <option value="efb">EFB / Tandan Kosong Sawit (45% air, 8,5 MJ/kg)</option>
                  <option value="pks">PKS / Cangkang Sawit (12% air, 16,5 MJ/kg)</option>
                  <option value="wood_pellet">Wood Pellet (8% air, 17,5 MJ/kg)</option>
                  <option value="woodchip">Woodchip / Serpihan Kayu (30% air, 12,2 MJ/kg)</option>
                  <option value="rice_husk">Rice Husk / Sekam Padi (12% air, 13,5 MJ/kg)</option>
                </select>
              </div>

              <div className="grid-2">
                <div className="fld">
                  <label htmlFor="bio-supply-period">Periode Batas Pasokan</label>
                  <select
                    id="bio-supply-period"
                    value={biomass.supply_period}
                    onChange={(e) =>
                      update((p) => ({
                        ...p,
                        components: {
                          ...p.components,
                          biomass: {
                            ...p.components.biomass,
                            supply_period: e.target.value as "unlimited" | "daily" | "monthly" | "annual",
                          },
                        },
                      }))
                    }
                  >
                    <option value="unlimited">Tak Terbatas</option>
                    <option value="daily">Harian</option>
                    <option value="monthly">Bulanan</option>
                    <option value="annual">Tahunan</option>
                  </select>
                </div>
                {biomass.supply_period !== "unlimited" && (
                  <div className="fld">
                    <label htmlFor="bio-limit">Batas Pasokan (ton/periode)</label>
                    <input
                      id="bio-limit"
                      type="number"
                      min={1}
                      value={biomass.supply_limit_tons}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, biomass: { ...p.components.biomass, supply_limit_tons: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Zona 2b & Zona 3: Auxiliary, Plant Heat Rate, Biomass LHV & Kotak Pratinjau Input */}
            <div className="inspector-zone">
              <BiomassConservativeFields
                biomass={biomass}
                onPatch={(patch) =>
                  update((p) => ({
                    ...p,
                    components: { ...p.components, biomass: { ...p.components.biomass, ...patch } },
                  }))
                }
              />
            </div>

            {/* Zona 4: Mode Advanced */}
            <details className="inspector-accordion">
              <summary>
                <span>{advancedBadgeText}</span>
                <span className="unit">{tr(lang, "Expand", "Buka", "展開")}</span>
              </summary>
              <div className="inspector-accordion-body">
                <div className="grid-2">
                  <div className="fld">
                    <label htmlFor="bio-min-load">Beban Minimum Operasi (%)</label>
                    <input
                      id="bio-min-load"
                      type="number"
                      min={0}
                      max={100}
                      value={Math.round(biomass.min_load_fraction * 100)}
                      onChange={(e) => {
                        const v = Number(e.target.value) / 100;
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, biomass: { ...p.components.biomass, min_load_fraction: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                  <div className="fld">
                    <label htmlFor="bio-moisture">Override Kadar Air (%, kosong=preset)</label>
                    <input
                      id="bio-moisture"
                      type="number"
                      step="0.5"
                      min={0}
                      max={85}
                      placeholder="Sesuai preset"
                      value={biomass.moisture_fraction !== null ? Number((biomass.moisture_fraction * 100).toFixed(1)) : ""}
                      onChange={(e) => {
                        if (e.target.value === "") {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, biomass: { ...p.components.biomass, moisture_fraction: null } },
                          }));
                          return;
                        }
                        const v = Number(e.target.value) / 100;
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, biomass: { ...p.components.biomass, moisture_fraction: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="fld">
                    <label htmlFor="bio-fuel-price">Harga Bahan Bakar ({project.project.currency_code}/ton)</label>
                    <input
                      id="bio-fuel-price"
                      type="number"
                      min={0}
                      placeholder="Sesuai preset"
                      value={biomass.fuel_price_per_ton ?? ""}
                      onChange={(e) => {
                        if (e.target.value === "") {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, biomass: { ...p.components.biomass, fuel_price_per_ton: null } },
                          }));
                          return;
                        }
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, biomass: { ...p.components.biomass, fuel_price_per_ton: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                  <div className="fld">
                    <label htmlFor="bio-logistics-cost">Biaya Logistik ({project.project.currency_code}/ton)</label>
                    <input
                      id="bio-logistics-cost"
                      type="number"
                      min={0}
                      placeholder="Sesuai preset"
                      value={biomass.logistics_cost_per_ton ?? ""}
                      onChange={(e) => {
                        if (e.target.value === "") {
                          update((p) => ({
                            ...p,
                            components: {
                              ...p.components,
                              biomass: { ...p.components.biomass, logistics_cost_per_ton: null },
                            },
                          }));
                          return;
                        }
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: {
                              ...p.components,
                              biomass: { ...p.components.biomass, logistics_cost_per_ton: v },
                            },
                          }));
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="fld">
                    <label htmlFor="bio-fixed-om">O&amp;M Tetap ({project.project.currency_code}/kW/thn)</label>
                    <input
                      id="bio-fixed-om"
                      type="number"
                      min={0}
                      value={biomass.fixed_om_per_kw_year}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, biomass: { ...p.components.biomass, fixed_om_per_kw_year: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                  <div className="fld">
                    <label htmlFor="bio-var-om">O&amp;M Variabel ({project.project.currency_code}/kWh)</label>
                    <input
                      id="bio-var-om"
                      type="number"
                      min={0}
                      value={biomass.variable_om_per_kwh}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, biomass: { ...p.components.biomass, variable_om_per_kwh: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                </div>

                <fieldset style={{ marginTop: "0.75rem", padding: "0.75rem", border: "1px solid var(--line)", borderRadius: "var(--radius)" }}>
                  <legend style={{ fontWeight: 600, padding: "0 0.35rem" }}>Maintenance &amp; Overhaul</legend>

                  <div className="fld" style={{ marginTop: 0 }}>
                    <label htmlFor="bio-oh-mode">Mode Penjadwalan Overhaul</label>
                    <select
                      id="bio-oh-mode"
                      value={biomass.overhaul_schedule_mode ?? "operating_hours"}
                      onChange={(e) => {
                        const mode = e.target.value as "operating_hours" | "fixed_years";
                        update((p) => ({
                          ...p,
                          components: {
                            ...p.components,
                            biomass: {
                              ...p.components.biomass,
                              overhaul_schedule_mode: mode,
                              overhaul_interval_years: p.components.biomass.overhaul_interval_years ?? 5,
                              overhaul_first_year:
                                p.components.biomass.overhaul_first_year ??
                                p.components.biomass.overhaul_interval_years ??
                                5,
                              overhaul_start_day: p.components.biomass.overhaul_start_day ?? 1,
                              overhaul_downtime_days: p.components.biomass.overhaul_downtime_days ?? 0,
                            },
                          },
                        }));
                      }}
                    >
                      <option value="operating_hours">Per Jam Operasi (operating_hours)</option>
                      <option value="fixed_years">Per Tahun Tetap (fixed_years)</option>
                    </select>
                  </div>

                  {(biomass.overhaul_schedule_mode ?? "operating_hours") === "operating_hours" ? (
                    <div className="grid-2">
                      <div className="fld">
                        <label htmlFor="bio-oh-hours">Interval Overhaul (Jam Operasi)</label>
                        <input
                          id="bio-oh-hours"
                          type="number"
                          className="tabular-nums"
                          min={500}
                          step={500}
                          value={biomass.overhaul_interval_operating_hours}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: {
                                  ...p.components,
                                  biomass: { ...p.components.biomass, overhaul_interval_operating_hours: v },
                                },
                              }));
                            }
                          }}
                        />
                      </div>
                      <div className="fld">
                        <label htmlFor="bio-oh-downtime">Durasi Henti Overhaul (Hari)</label>
                        <input
                          id="bio-oh-downtime"
                          type="number"
                          className="tabular-nums"
                          min={0}
                          max={364}
                          step={1}
                          value={biomass.overhaul_downtime_days ?? 0}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v)) {
                              update((p) => ({
                                ...p,
                                components: {
                                  ...p.components,
                                  biomass: {
                                    ...p.components.biomass,
                                    overhaul_downtime_days: Math.max(0, Math.min(364, v)),
                                  },
                                },
                              }));
                            }
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="grid-2">
                        <div className="fld">
                          <label htmlFor="bio-oh-years">Interval Overhaul (Tahun)</label>
                          <input
                            id="bio-oh-years"
                            type="number"
                            className="tabular-nums"
                            min={1}
                            max={40}
                            step={1}
                            value={biomass.overhaul_interval_years ?? 5}
                            onChange={(e) => {
                              const v = Math.trunc(Number(e.target.value));
                              if (Number.isFinite(v) && v >= 1) {
                                update((p) => ({
                                  ...p,
                                  components: {
                                    ...p.components,
                                    biomass: { ...p.components.biomass, overhaul_interval_years: v },
                                  },
                                }));
                              }
                            }}
                          />
                        </div>
                        <div className="fld">
                          <label htmlFor="bio-oh-first-yr">Tahun Overhaul Pertama</label>
                          <input
                            id="bio-oh-first-yr"
                            type="number"
                            className="tabular-nums"
                            min={1}
                            max={40}
                            step={1}
                            value={biomass.overhaul_first_year ?? biomass.overhaul_interval_years ?? 5}
                            onChange={(e) => {
                              const v = Math.trunc(Number(e.target.value));
                              if (Number.isFinite(v) && v >= 1) {
                                update((p) => ({
                                  ...p,
                                  components: {
                                    ...p.components,
                                    biomass: { ...p.components.biomass, overhaul_first_year: v },
                                  },
                                }));
                              }
                            }}
                          />
                        </div>
                      </div>
                      <div className="grid-2">
                        <div className="fld">
                          <label htmlFor="bio-oh-start-day">Hari Mulai Overhaul (1 sampai 365)</label>
                          <input
                            id="bio-oh-start-day"
                            type="number"
                            className="tabular-nums"
                            min={1}
                            max={365}
                            step={1}
                            value={biomass.overhaul_start_day ?? 1}
                            onChange={(e) => {
                              const v = Math.trunc(Number(e.target.value));
                              if (Number.isFinite(v)) {
                                update((p) => ({
                                  ...p,
                                  components: {
                                    ...p.components,
                                    biomass: {
                                      ...p.components.biomass,
                                      overhaul_start_day: Math.max(1, Math.min(365, v)),
                                    },
                                  },
                                }));
                              }
                            }}
                          />
                        </div>
                        <div className="fld">
                          <label htmlFor="bio-oh-downtime">Durasi Henti Overhaul (Hari)</label>
                          <input
                            id="bio-oh-downtime"
                            type="number"
                            className="tabular-nums"
                            min={0}
                            max={364}
                            step={1}
                            value={biomass.overhaul_downtime_days ?? 0}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (Number.isFinite(v)) {
                                update((p) => ({
                                  ...p,
                                  components: {
                                    ...p.components,
                                    biomass: {
                                      ...p.components.biomass,
                                      overhaul_downtime_days: Math.max(0, Math.min(364, v)),
                                    },
                                  },
                                }));
                              }
                            }}
                          />
                        </div>
                      </div>
                    </>
                  )}

                  <div className="fld">
                    <label htmlFor="bio-oh-cost">Biaya Overhaul ({project.project.currency_code})</label>
                    <input
                      id="bio-oh-cost"
                      type="number"
                      className="tabular-nums"
                      min={0}
                      value={biomass.overhaul_cost}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, biomass: { ...p.components.biomass, overhaul_cost: v } },
                          }));
                        }
                      }}
                    />
                  </div>

                  <div style={{ marginTop: "0.75rem", paddingTop: "0.65rem", borderTop: "1px solid var(--line)" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", marginBottom: "0.4rem" }}>
                      <span className="lbl" style={{ fontWeight: 600 }}>Pemeliharaan Terencana Tahunan (Hari 1 sampai 365)</span>
                      <button
                        type="button"
                        className="btn btn-sm ghost"
                        onClick={() => {
                          const existing = biomass.scheduled_outage_windows ?? [];
                          update((p) => ({
                            ...p,
                            components: {
                              ...p.components,
                              biomass: {
                                ...p.components.biomass,
                                scheduled_outage_windows: [...existing, { start_day: 180, end_day: 186 }],
                              },
                            },
                          }));
                        }}
                      >
                        + Tambah Jadwal
                      </button>
                    </div>
                    {(() => {
                      const allWindows = biomass.scheduled_outage_windows ?? [];
                      const hourWindows = allWindows.filter((w) => w.start_hour_of_year != null && w.start_day == null);
                      const dayWindows = allWindows.filter((w) => w.start_day != null);
                      const commitDayWindows = (nextDayWindows: ScheduledOutageWindowInput[]) => {
                        update((p) => ({
                          ...p,
                          components: {
                            ...p.components,
                            biomass: {
                              ...p.components.biomass,
                              scheduled_outage_windows: [...hourWindows, ...nextDayWindows],
                            },
                          },
                        }));
                      };
                      return (
                        <>
                          {hourWindows.length > 0 && (
                            <p className="note tabular-nums" style={{ marginBottom: "0.4rem" }}>
                              {hourWindows.length} jendela berbasis jam tahunan (konfigurasi lama) dipertahankan.
                            </p>
                          )}
                          {dayWindows.length === 0 && (
                            <p className="note" style={{ marginBottom: "0.4rem" }}>
                              Belum ada jadwal maintenance terencana tahunan.
                            </p>
                          )}
                          {dayWindows.map((win, idx) => {
                            const startDay = win.start_day ?? 1;
                            const endDay = win.end_day ?? startDay;
                            const durationDays = Math.max(1, endDay - startDay + 1);
                            return (
                              <div key={`sched-win-${idx}`} className="grid-3" style={{ alignItems: "end", marginBottom: "0.45rem" }}>
                                <div className="fld" style={{ marginTop: 0 }}>
                                  <label htmlFor={`bio-sched-start-${idx}`}>Hari Mulai (1-365)</label>
                                  <input
                                    id={`bio-sched-start-${idx}`}
                                    type="number"
                                    className="tabular-nums"
                                    min={1}
                                    max={365}
                                    value={startDay}
                                    onChange={(e) => {
                                      const v = Math.trunc(Number(e.target.value));
                                      if (!Number.isFinite(v)) return;
                                      const wrapped = wrapScheduledDayWindow(v, durationDays);
                                      const next = [...dayWindows.slice(0, idx), ...wrapped, ...dayWindows.slice(idx + 1)];
                                      commitDayWindows(next);
                                    }}
                                  />
                                </div>
                                <div className="fld" style={{ marginTop: 0 }}>
                                  <label htmlFor={`bio-sched-dur-${idx}`}>Durasi (Hari)</label>
                                  <input
                                    id={`bio-sched-dur-${idx}`}
                                    type="number"
                                    className="tabular-nums"
                                    min={1}
                                    max={364}
                                    value={durationDays}
                                    onChange={(e) => {
                                      const v = Math.trunc(Number(e.target.value));
                                      if (!Number.isFinite(v)) return;
                                      const wrapped = wrapScheduledDayWindow(startDay, v);
                                      const next = [...dayWindows.slice(0, idx), ...wrapped, ...dayWindows.slice(idx + 1)];
                                      commitDayWindows(next);
                                    }}
                                  />
                                </div>
                                <div>
                                  <button
                                    type="button"
                                    className="btn btn-sm danger-ghost"
                                    onClick={() => commitDayWindows(dayWindows.filter((_, i) => i !== idx))}
                                  >
                                    Hapus
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </>
                      );
                    })()}
                  </div>

                  <div className="grid-2" style={{ marginTop: "0.5rem" }}>
                    <div className="fld">
                      <label htmlFor="bio-unplanned-rate">Gangguan Tak Terencana (%)</label>
                      <input
                        id="bio-unplanned-rate"
                        type="number"
                        className="tabular-nums"
                        min={0}
                        max={100}
                        step={0.5}
                        value={Number((((biomass.unplanned_outage_rate ?? 0) * 100)).toFixed(2))}
                        onChange={(e) => {
                          const v = Number(e.target.value) / 100;
                          if (Number.isFinite(v)) {
                            update((p) => ({
                              ...p,
                              components: {
                                ...p.components,
                                biomass: {
                                  ...p.components.biomass,
                                  unplanned_outage_rate: Math.max(0, Math.min(1, v)),
                                },
                              },
                            }));
                          }
                        }}
                      />
                    </div>
                    <div className="fld">
                      <label htmlFor="bio-mttr">MTTR / Rata-rata Perbaikan (Jam)</label>
                      <input
                        id="bio-mttr"
                        type="number"
                        className="tabular-nums"
                        min={0}
                        max={720}
                        step={1}
                        value={biomass.mean_time_to_repair_hours ?? 0}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v)) {
                            update((p) => ({
                              ...p,
                              components: {
                                ...p.components,
                                biomass: {
                                  ...p.components.biomass,
                                  mean_time_to_repair_hours: Math.max(0, v),
                                },
                              },
                            }));
                          }
                        }}
                      />
                    </div>
                  </div>
                </fieldset>
              </div>
            </details>
          </div>
        )}

        {selectedNode.kind === "diesel" && !diesel.enabled && (
          <div className="state" role="note" style={{ marginTop: "0.5rem" }}>
            <p className="note" style={{ marginBottom: "0.75rem" }}>
              {tr(
                lang,
                "Diesel Generator is currently disabled. Activate and connect it to AC Bus to configure genset parameters (saved draft values are preserved).",
                "Diesel Generator sedang non-aktif. Aktifkan dan sambungkan ke AC Bus untuk mengatur parameter genset (nilai draf sebelumnya tetap tersimpan).",
                "Diesel発電機は現在無効です。有効化してACバスに接続すると発電機パラメータを設定できます（以前の下書きは保持されます）。",
              )}
            </p>
            <button type="button" className="btn btn-sm primary" onClick={handleConnect}>
              {tr(lang, "Activate & Connect Diesel", "Aktifkan & Sambungkan Diesel", "Dieselを有効化して接続")}
            </button>
          </div>
        )}

        {selectedNode.kind === "diesel" && diesel.enabled && (
          <div>
            {/* Zona 2: Mode Simple */}
            <div className="inspector-zone">
              <p className="note" style={{ marginBottom: "0.5rem" }}>
                Sumber pembangkit fosil non-terbarukan (emisi dihitung langsung dari konsumsi solar).
              </p>

              <RangeNumberField
                id="diesel-kw"
                label="Kapasitas Terpasang Diesel"
                unit="kW"
                min={10}
                max={10000}
                step={10}
                value={diesel.rated_capacity_kw}
                error={diesel.rated_capacity_kw <= 0 ? "Kapasitas Diesel harus lebih besar dari 0 kW." : undefined}
                onChange={(v) =>
                  update((p) => ({
                    ...p,
                    components: { ...p.components, diesel: { ...p.components.diesel, rated_capacity_kw: v } },
                  }))
                }
              />

              <div className="grid-2">
                <div className="fld">
                  <label htmlFor="diesel-min-load">Beban Minimum (%)</label>
                  <input
                    id="diesel-min-load"
                    type="number"
                    min={0}
                    max={100}
                    value={Math.round(diesel.min_load_fraction * 100)}
                    onChange={(e) => {
                      const v = Number(e.target.value) / 100;
                      if (Number.isFinite(v)) {
                        update((p) => ({
                          ...p,
                          components: { ...p.components, diesel: { ...p.components.diesel, min_load_fraction: v } },
                        }));
                      }
                    }}
                  />
                </div>
                <div className="fld">
                  <label htmlFor="diesel-fuel-price">Harga Solar ({project.project.currency_code}/L)</label>
                  <input
                    id="diesel-fuel-price"
                    type="number"
                    min={0}
                    value={diesel.fuel_price_per_liter}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        update((p) => ({
                          ...p,
                          components: { ...p.components, diesel: { ...p.components.diesel, fuel_price_per_liter: v } },
                        }));
                      }
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Zona 3: Kotak Pratinjau Input */}
            <div className="inspector-preview-box">
              <p className="inspector-preview-title">Pratinjau Input Diesel</p>
              <div className="inspector-preview-grid">
                <div className="inspector-preview-metric">
                  <span>Konsumsi Bahan Bakar Beban Penuh</span>
                  <strong>{formatNumber(dieselPreview.fullLoadLitersPerHour, lang, 1)} L/jam</strong>
                </div>
              </div>
              <p className="inspector-preview-note">{previewDisclaimer}</p>
            </div>

            {/* Zona 4: Mode Advanced */}
            <details className="inspector-accordion">
              <summary>
                <span>{advancedBadgeText}</span>
                <span className="unit">{tr(lang, "Expand", "Buka", "展開")}</span>
              </summary>
              <div className="inspector-accordion-body">
                <div className="grid-2">
                  <div className="fld">
                    <label htmlFor="diesel-slope">Slope Konsumsi Solar (L/kWh)</label>
                    <input
                      id="diesel-slope"
                      type="number"
                      min={0.05}
                      step={0.01}
                      value={diesel.slope_liters_per_kwh}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: {
                              ...p.components,
                              diesel: { ...p.components.diesel, slope_liters_per_kwh: v },
                            },
                          }));
                        }
                      }}
                    />
                  </div>
                  <div className="fld">
                    <label htmlFor="diesel-em">Faktor Emisi CO2 (kg CO2e/L)</label>
                    <input
                      id="diesel-em"
                      type="number"
                      min={0}
                      step={0.01}
                      value={diesel.emission_factor_kg_co2e_per_liter}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: {
                              ...p.components,
                              diesel: { ...p.components.diesel, emission_factor_kg_co2e_per_liter: v },
                            },
                          }));
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="fld">
                    <label htmlFor="diesel-min-run">Min. Run Time (jam)</label>
                    <input
                      id="diesel-min-run"
                      type="number"
                      min={0}
                      step={1}
                      value={diesel.min_run_time_hours}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: {
                              ...p.components,
                              diesel: { ...p.components.diesel, min_run_time_hours: v },
                            },
                          }));
                        }
                      }}
                    />
                  </div>
                  <div className="fld">
                    <label htmlFor="diesel-min-down">Min. Down Time (jam)</label>
                    <input
                      id="diesel-min-down"
                      type="number"
                      min={0}
                      step={1}
                      value={diesel.min_down_time_hours}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: {
                              ...p.components,
                              diesel: { ...p.components.diesel, min_down_time_hours: v },
                            },
                          }));
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="fld">
                    <label htmlFor="diesel-fixed-om">O&amp;M Tetap ({project.project.currency_code}/kW/thn)</label>
                    <input
                      id="diesel-fixed-om"
                      type="number"
                      min={0}
                      value={diesel.fixed_om_per_kw_year}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: {
                              ...p.components,
                              diesel: { ...p.components.diesel, fixed_om_per_kw_year: v },
                            },
                          }));
                        }
                      }}
                    />
                  </div>
                  <div className="fld">
                    <label htmlFor="diesel-oh-cost">Biaya Overhaul ({project.project.currency_code})</label>
                    <input
                      id="diesel-oh-cost"
                      type="number"
                      min={0}
                      value={diesel.overhaul_cost}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          update((p) => ({
                            ...p,
                            components: { ...p.components, diesel: { ...p.components.diesel, overhaul_cost: v } },
                          }));
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="fld">
                  <label htmlFor="diesel-oh-hours">Interval Overhaul (Jam)</label>
                  <input
                    id="diesel-oh-hours"
                    type="number"
                    min={500}
                    step={500}
                    value={diesel.overhaul_interval_operating_hours}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        update((p) => ({
                          ...p,
                          components: {
                            ...p.components,
                            diesel: { ...p.components.diesel, overhaul_interval_operating_hours: v },
                          },
                        }));
                      }
                    }}
                  />
                </div>
              </div>
            </details>
          </div>
        )}

        {selectedNode.kind === "grid" && (
          <div>
            {/* Zona 2: Mode Impor/Ekspor */}
            <div className="inspector-zone">
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={project.simulation.dispatch_params.allow_grid_import}
                  disabled={!isConnected}
                  onChange={(e) =>
                    update((p) => ({
                      ...p,
                      simulation: {
                        ...p.simulation,
                        dispatch_params: { ...p.simulation.dispatch_params, allow_grid_import: e.target.checked },
                      },
                    }))
                  }
                />
                <span>Izinkan impor listrik dari jaringan PLN/Grid</span>
              </label>
              <div style={{ marginTop: "0.75rem" }}>
                <span className="field-label" style={{ display: "block", marginBottom: "0.4rem" }}>
                  Kebijakan Ekspor Grid (Permen ESDM 2/2024)
                </span>
                <div className="seg-group" role="group" aria-label="Kebijakan Ekspor Grid" style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
                  {(
                    [
                      { id: "zero_export", label: "Zero-Export (Anti-Ekspor)" },
                      { id: "zero_credit_export", label: "Ekspor Tanpa Kredit (Rp 0)" },
                      { id: "allow_export", label: "Ekspor Berbayar" },
                    ] as const
                  ).map((opt) => {
                    const activePolicy =
                      project.simulation.dispatch_params.export_policy ??
                      (project.simulation.dispatch_params.allow_grid_export ? "allow_export" : "zero_export");
                    const active = activePolicy === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`btn btn-sm ${active ? "primary" : "ghost"}`}
                        aria-pressed={active}
                        disabled={!isConnected}
                        onClick={() =>
                          update((p) => ({
                            ...p,
                            simulation: {
                              ...p.simulation,
                              dispatch_params: {
                                ...p.simulation.dispatch_params,
                                export_policy: opt.id,
                                allow_grid_export: opt.id !== "zero_export",
                              },
                            },
                          }))
                        }
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                {(project.simulation.dispatch_params.export_policy ??
                  (project.simulation.dispatch_params.allow_grid_export ? "allow_export" : "zero_export")) ===
                  "zero_export" && (
                  <div style={{ marginTop: "0.65rem" }}>
                    <label className="field-label" htmlFor="grid-zero-export-margin-pct">
                      Margin Impor Minimum (%)
                    </label>
                    <input
                      id="grid-zero-export-margin-pct"
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      disabled={!isConnected}
                      className="input tabular-nums"
                      value={project.simulation.dispatch_params.zero_export_min_import_pct ?? 0}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        update((p) => ({
                          ...p,
                          simulation: {
                            ...p.simulation,
                            dispatch_params: {
                              ...p.simulation.dispatch_params,
                              zero_export_min_import_pct: Number.isFinite(val) ? Math.max(0, Math.min(100, val)) : 0,
                            },
                          },
                        }));
                      }}
                    />
                    <p className="muted" style={{ fontSize: "0.78rem", marginTop: "0.25rem" }}>
                      Batas aman agar relai daya balik PLN tidak trip, umumnya 2% sampai 5%.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Zona 3: Ringkasan Transaksi Grid */}
            <div className="inspector-preview-box">
              <p className="inspector-preview-title">Ringkasan Koneksi &amp; Tarif Grid</p>
              <div className="inspector-preview-grid">
                <div className="inspector-preview-metric">
                  <span>Mode Transaksi</span>
                  <strong>
                    {!isConnected
                      ? "Off-grid (Terputus)"
                      : project.simulation.dispatch_params.allow_grid_import &&
                          project.simulation.dispatch_params.allow_grid_export
                        ? "Impor & Ekspor"
                        : project.simulation.dispatch_params.allow_grid_import
                          ? "Hanya Impor"
                          : project.simulation.dispatch_params.allow_grid_export
                            ? "Hanya Ekspor"
                            : "Terhubung (Tanpa Aliran)"}
                  </strong>
                </div>
                <div className="inspector-preview-metric">
                  <span>Tarif Impor / Ekspor</span>
                  <strong>
                    {formatNumber(project.finance.grid_import_tariff_per_kwh, lang, 0)} /{" "}
                    {formatNumber(project.finance.grid_export_tariff_per_kwh, lang, 0)} {project.project.currency_code}/kWh
                  </strong>
                </div>
              </div>
            </div>

            {/* Zona 4: Tautan Detail */}
            <div className="row" style={{ borderTop: 0, paddingTop: "0.75rem", marginTop: "0.5rem" }}>
              <Link href={`/hybrid/${project.id}/economics`} className="btn btn-sm ghost">
                Atur Tarif Grid di Halaman Ekonomi
              </Link>
              <Link href={`/hybrid/${project.id}/ems`} className="btn btn-sm ghost">
                Atur Strategi EMS di Halaman 5
              </Link>
            </div>
          </div>
        )}

        {selectedNode.kind === "load" && (
          <div>
            <div className="inspector-preview-box" style={{ marginTop: 0 }}>
              <p className="inspector-preview-title">Ringkasan Profil Beban</p>
              <div className="inspector-preview-grid">
                <div className="inspector-preview-metric">
                  <span>Sumber Profil</span>
                  <strong>{project.load_profile.mode === "csv" ? "Unggahan CSV" : "Profil Sintetis"}</strong>
                </div>
                <div className="inspector-preview-metric">
                  <span>
                    {project.load_profile.mode === "csv" ? "Berkas Aktif" : "Beban Dasar / Puncak"}
                  </span>
                  <strong>
                    {project.load_profile.mode === "csv"
                      ? project.load_profile.csv_filename || "Belum dipilih"
                      : `${formatNumber(project.load_profile.base_load_kw, lang, 0)} / ${formatNumber(project.load_profile.peak_load_kw, lang, 0)} kW`}
                  </strong>
                </div>
              </div>
            </div>
            <div className="row" style={{ borderTop: 0, paddingTop: "0.75rem", marginTop: "0.5rem" }}>
              <Link href={`/hybrid/${project.id}/load`} className="btn btn-sm ghost">
                Ubah Profil Beban di Halaman 3
              </Link>
            </div>
          </div>
        )}

        {selectedNode.kind === "ac_bus" && (
          <div>
            <div className="inspector-preview-box" style={{ marginTop: 0 }}>
              <p className="inspector-preview-title">Strategi Operasi Sistem</p>
              <div className="inspector-preview-grid">
                <div className="inspector-preview-metric">
                  <span>Strategi EMS Aktif</span>
                  <strong>{formatDispatchStrategyLabel(project.simulation.dispatch_strategy, lang)}</strong>
                </div>
              </div>
            </div>

            <div className="inspector-zone">
              <p className="note" style={{ marginBottom: "0.5rem" }}>
                <strong>Komponen pada skema saat ini:</strong>
              </p>
              <div className="actions-inline">
                {orderedNodes
                  .filter((n) => n.kind !== "ac_bus")
                  .map((n) => (
                    <button
                      key={`jump-${n.id}`}
                      type="button"
                      className="btn btn-sm ghost"
                      onClick={() => onSelectNode(n.id)}
                    >
                      {shortTabLabel(n.kind, lang)} ({isKindConnectedToBus(topology, n.kind) ? "Aktif" : "Terputus"})
                    </button>
                  ))}
              </div>
            </div>

            <div className="row" style={{ borderTop: 0, paddingTop: "0.75rem", marginTop: "0.5rem" }}>
              <Link href={`/hybrid/${project.id}/ems`} className="btn btn-sm ghost">
                Buka Pengaturan EMS (Halaman 5)
              </Link>
            </div>
          </div>
        )}
      </div>

      <div className="inspector-footer-note">
        <span
          className="info-hint-badge"
          title="Menggunakan nilai referensi standar industri"
          aria-label="Menggunakan nilai referensi standar industri"
        >
          i
        </span>
        <span>
          {tr(
            lang,
            "Default parameters use industry-standard reference values and can be customized to match project datasheets.",
            "Parameter bawaan menggunakan nilai referensi standar industri dan dapat disesuaikan dengan spesifikasi proyek.",
            "初期パラメータは業界標準の参考値を使用しており、設備仕様に合わせて調整できます。",
          )}
        </span>
      </div>
    </aside>
  );
}
