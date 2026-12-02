"use client";

import { useEffect, useMemo, useRef, useState, use } from "react";
import ComponentInspector from "@/components/hybrid/ComponentInspector";
import ElectricalInspector from "@/components/hybrid/ElectricalInspector";
import EquipmentScheduleModal from "@/components/hybrid/EquipmentScheduleModal";
import HybridShell from "@/components/hybrid/HybridShell";
import SchematicCanvas from "@/components/hybrid/SchematicCanvas";
import SldDetailCanvas, { type SldSelection } from "@/components/hybrid/SldDetailCanvas";
import { useToast } from "@/components/Toast";
import {
  computeComponentPeakKw,
  computeNetworkPreviewMap,
  DEFAULT_HYBRID_20KV_PRESET,
} from "@/lib/electrical-preview";
import { formatNumber } from "@/lib/format";
import {
  fetchElectricalPresets,
  fetchHybridPresets,
  validateElectricalNetwork,
} from "@/lib/hybrid-api";
import { resolveProjectTopology, validateSystemTopology } from "@/lib/hybrid-topology";
import type {
  ElectricalNetworkConfig,
  ElectricalValidateResponse,
  HybridPresetsResponse,
  TopologyMode,
} from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";
import {
  computeSystemSummaryMetrics,
  formatEnergyKwhOrMwh,
  formatPowerKwOrMw,
} from "@/lib/system-design-helpers";
import { MissingProjectState, useHybridProject } from "@/lib/use-hybrid-project";

export default function HybridSystemPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params);
  const { project, result, ready, updateProject } = useHybridProject(projectId);
  const { lang } = usePreferences();
  const { pushToast } = useToast();
  const [presets, setPresets] = useState<HybridPresetsResponse | null>(null);
  const [sldPresets, setSldPresets] = useState<ElectricalNetworkConfig[] | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState("node-pv");
  const [sldSelection, setSldSelection] = useState<SldSelection>({
    kind: "cable",
    id: "cbl-pv-lv1",
  });
  const [electricalValidation, setElectricalValidation] =
    useState<ElectricalValidateResponse | null>(null);
  const [boqOpen, setBoqOpen] = useState(false);
  const inspectorContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetchHybridPresets().then(setPresets).catch(() => {});
    fetchElectricalPresets()
      .then((res) => setSldPresets(res.presets))
      .catch(() => {});
  }, []);

  const topologyMode: TopologyMode = project?.simulation.topology_mode ?? "simple";
  const activeNetwork: ElectricalNetworkConfig = useMemo(() => {
    if (project?.simulation.electrical_network) {
      return project.simulation.electrical_network;
    }
    return sldPresets?.[0] ?? DEFAULT_HYBRID_20KV_PRESET;
  }, [project?.simulation.electrical_network, sldPresets]);

  const componentPeakKw = useMemo(() => {
    if (!project) return {};
    return computeComponentPeakKw(project);
  }, [project]);

  const previewMap = useMemo(
    () => computeNetworkPreviewMap(activeNetwork, componentPeakKw),
    [activeNetwork, componentPeakKw],
  );

  const hasModifiedPreset = useMemo(() => {
    if (!project?.simulation.electrical_network) return false;
    const baseline = sldPresets?.[0] ?? DEFAULT_HYBRID_20KV_PRESET;
    return JSON.stringify(project.simulation.electrical_network) !== JSON.stringify(baseline);
  }, [project?.simulation.electrical_network, sldPresets]);

  // Validasi kelistrikan otoritatif dari backend dengan debounce 350 ms saat Mode SLD Detail aktif.
  useEffect(() => {
    if (!project || topologyMode !== "sld_detail") {
      setElectricalValidation(null);
      return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      validateElectricalNetwork(activeNetwork, componentPeakKw, ctrl.signal)
        .then((res) => setElectricalValidation(res))
        .catch(() => {
          // Abaikan bila dibatalkan atau server sedang offline; pratinjau lokal tetap aktif.
        });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [project, topologyMode, activeNetwork, componentPeakKw]);

  const validation = useMemo(() => {
    if (!project) return { valid: true, errors: [], warnings: [] };
    return validateSystemTopology(project);
  }, [project]);

  const activeSelectedNodeId = useMemo(() => {
    if (!project) return selectedNodeId;
    const topo = resolveProjectTopology(project);
    if (topo.nodes.some((n) => n.id === selectedNodeId)) return selectedNodeId;
    return topo.nodes[0]?.id ?? "node-pv";
  }, [project, selectedNodeId]);

  const summary = useMemo(() => {
    if (!project) return null;
    return computeSystemSummaryMetrics(project, validation, lang);
  }, [project, validation, lang]);

  // Hanya tampilkan banner global untuk error tingkat skema yang tidak terikat ke node spesifik.
  const globalErrors = useMemo(
    () => validation.errors.filter((err) => !err.nodeId),
    [validation.errors],
  );

  function handleSwitchMode(nextMode: TopologyMode) {
    if (!project || nextMode === topologyMode) return;
    if (nextMode === "sld_detail") {
      const presetToLoad =
        project.simulation.electrical_network ?? sldPresets?.[0] ?? DEFAULT_HYBRID_20KV_PRESET;
      updateProject((prev) => ({
        ...prev,
        simulation: {
          ...prev.simulation,
          topology_mode: "sld_detail",
          electrical_network: JSON.parse(JSON.stringify(presetToLoad)) as ElectricalNetworkConfig,
        },
      }));
      if (!project.simulation.electrical_network) {
        pushToast(
          tr(
            lang,
            "Loaded default 20 kV multi-voltage SLD template.",
            "Templat SLD multi-tegangan 20 kV bawaan dimuat.",
            "標準20 kVマルチ電圧SLDテンプレートを読み込みました。",
          ),
          "info",
        );
      }
    } else {
      updateProject((prev) => ({
        ...prev,
        simulation: {
          ...prev.simulation,
          topology_mode: "simple",
        },
      }));
    }
  }

  function handleApplySldPreset() {
    const template = sldPresets?.[0] ?? DEFAULT_HYBRID_20KV_PRESET;
    updateProject((prev) => ({
      ...prev,
      simulation: {
        ...prev.simulation,
        topology_mode: "sld_detail",
        electrical_network: JSON.parse(JSON.stringify(template)) as ElectricalNetworkConfig,
      },
    }));
    pushToast(
      tr(
        lang,
        "20 kV Hybrid template applied.",
        "Templat Hybrid 20 kV berhasil diterapkan.",
        "20 kVハイブリッドテンプレートを適用しました。",
      ),
      "success",
    );
  }

  function handleChangeNetwork(nextNetwork: ElectricalNetworkConfig) {
    updateProject((prev) => ({
      ...prev,
      simulation: {
        ...prev.simulation,
        topology_mode: "sld_detail",
        electrical_network: nextNetwork,
      },
    }));
  }

  function scrollToInspector() {
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    inspectorContainerRef.current?.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "nearest",
    });
    const panel = document.getElementById("component-inspector-panel");
    panel?.focus({ preventScroll: true });
  }

  function handleFocusFirstIssue() {
    if (!summary) return;
    if (topologyMode === "sld_detail") {
      const firstElecIssue =
        electricalValidation?.validation.errors[0] ??
        electricalValidation?.validation.warnings[0];
      if (firstElecIssue) {
        if (firstElecIssue.target_type === "edge") {
          setSldSelection({ kind: "cable", id: firstElecIssue.target_id });
          scrollToInspector();
          return;
        }
        if (activeNetwork.panels.some((p) => p.id === firstElecIssue.target_id)) {
          setSldSelection({ kind: "panel", id: firstElecIssue.target_id });
          scrollToInspector();
          return;
        }
        if (activeNetwork.transformers.some((t) => t.id === firstElecIssue.target_id)) {
          setSldSelection({ kind: "transformer", id: firstElecIssue.target_id });
          scrollToInspector();
          return;
        }
      }
      if (validation.errors.length > 0 || validation.warnings.length > 0) {
        const compKey = summary.firstIssueNodeId.replace(/^node-/, "") as
          | "pv"
          | "bess"
          | "biomass"
          | "diesel"
          | "load"
          | "grid";
        setSldSelection({ kind: "component", id: compKey });
      }
    }
    setSelectedNodeId(summary.firstIssueNodeId);
    scrollToInspector();
  }

  if (!ready) {
    return (
      <div className="state">
        <p>{tr(lang, "Loading project...", "Lagi memuat proyek...", "プロジェクトを読み込み中...")}</p>
      </div>
    );
  }
  if (!project || !summary) return <MissingProjectState />;

  const elecErrorCount =
    topologyMode === "sld_detail" ? (electricalValidation?.validation.errors.length ?? 0) : 0;
  const elecWarningCount =
    topologyMode === "sld_detail" ? (electricalValidation?.validation.warnings.length ?? 0) : 0;
  const errorCount = validation.errors.length + elecErrorCount;
  const warningCount = validation.warnings.length + elecWarningCount;

  const showElectricalInspector =
    topologyMode === "sld_detail" && sldSelection.kind !== "component";

  const componentSelectedNodeId =
    topologyMode === "sld_detail" && sldSelection.kind === "component"
      ? `node-${sldSelection.id}`
      : activeSelectedNodeId;

  return (
    <HybridShell
      project={project}
      activeStep="system"
      title={tr(
        lang,
        "System Schematic & Component Parameters",
        "Desain Skema & Parameter Komponen",
        "システム構成・パラメータ設定",
      )}
      subtitle={tr(
        lang,
        "Arrange components on the schematic canvas, connect them to the AC Bus, and select any component to tune its technical parameters.",
        "Susun komponen pada kanvas skema, hubungkan ke AC Bus, lalu pilih komponen untuk mengatur kapasitas dan parameter teknisnya.",
        "キャンバス上にコンポーネントを配置してACバスへ接続し、各設備を選択して容量や技術パラメータを設定します。",
      )}
      result={result}
    >
      {/* Dual-Mode Topology Switcher */}
      <div className="topology-mode-bar">
        <div
          className="topology-mode-switcher"
          role="group"
          aria-label={tr(lang, "Schematic topology mode", "Mode topologi skema", "系統トポロジーモード")}
        >
          <button
            type="button"
            className={`topology-mode-btn ${topologyMode === "simple" ? "is-active" : ""}`}
            aria-pressed={topologyMode === "simple"}
            onClick={() => handleSwitchMode("simple")}
          >
            {tr(
              lang,
              "Compact Mode (1 AC Bus)",
              "Mode Ringkas (1 AC Bus)",
              "簡易モード (単一ACバス)",
            )}
          </button>
          <button
            type="button"
            className={`topology-mode-btn ${topologyMode === "sld_detail" ? "is-active" : ""}`}
            aria-pressed={topologyMode === "sld_detail"}
            onClick={() => handleSwitchMode("sld_detail")}
          >
            {tr(
              lang,
              "Detailed SLD Mode (Multi-Voltage)",
              "Mode SLD Detail (Multi-Tegangan)",
              "詳細SLDモード (マルチ電圧)",
            )}
          </button>
        </div>

        {topologyMode === "sld_detail" && (
          <button
            type="button"
            className="btn-secondary btn-compact"
            onClick={() => setBoqOpen(true)}
          >
            {tr(
              lang,
              "Equipment & Cable Schedule (BoQ)",
              "Jadwal Peralatan & Kabel (BoQ)",
              "機器・ケーブル一覧 (BoQ)",
            )}
          </button>
        )}
      </div>

      {/* System Summary Strip */}
      <section
        className="system-summary-strip"
        aria-label={tr(lang, "System capacity summary", "Ringkasan kapasitas sistem", "システム容量サマリー")}
      >
        <div className="summary-metric-item">
          <span className="summary-metric-label">
            {tr(lang, "Generation", "Pembangkit", "発電設備")}
          </span>
          <span className="summary-metric-value">
            {formatPowerKwOrMw(summary.totalGenerationKw, lang)}
          </span>
          <span className="summary-metric-sub">{summary.generationBreakdown}</span>
        </div>

        <div className="summary-metric-item">
          <span className="summary-metric-label">
            {tr(lang, "Storage", "Penyimpanan", "蓄電池")}
          </span>
          <span className="summary-metric-value">
            {summary.bessActive
              ? `${formatEnergyKwhOrMwh(summary.bessNominalKwh, lang)} / ${formatPowerKwOrMw(summary.bessDischargeKw, lang)}`
              : tr(lang, "Inactive", "Nonaktif", "無効")}
          </span>
          <span className="summary-metric-sub">
            {summary.bessActive
              ? tr(lang, "BESS connected", "BESS terhubung", "BESS接続中")
              : tr(lang, "BESS not active", "BESS belum aktif", "BESS未有効")}
          </span>
        </div>

        {topologyMode === "sld_detail" ? (
          <div className="summary-metric-item">
            <span className="summary-metric-label">
              {tr(lang, "Est. Distribution Loss", "Rugi Distribusi Estimasi", "配電損失概算")}
            </span>
            <span className="summary-metric-value">
              {`${formatNumber(previewMap.totalPeakLossKw, lang, 2)} kW`}
            </span>
            <span className="summary-metric-sub">
              {electricalValidation
                ? tr(
                    lang,
                    `${electricalValidation.transformers.length} trafos, ${electricalValidation.cables.length} feeders`,
                    `${electricalValidation.transformers.length} trafo, ${electricalValidation.cables.length} feeder`,
                    `変圧器 ${electricalValidation.transformers.length}台・フィーダ ${electricalValidation.cables.length}本`,
                  )
                : tr(lang, "Validating SLD...", "Memvalidasi SLD...", "SLD検証中...")}
            </span>
          </div>
        ) : (
          <div className="summary-metric-item">
            <span className="summary-metric-label">
              {tr(lang, "Peak Load", "Beban Puncak", "ピーク負荷")}
            </span>
            <span className="summary-metric-value">{summary.peakLoadLabel}</span>
            <span className="summary-metric-sub">
              {project.load_profile.mode === "csv"
                ? tr(lang, "From uploaded CSV profile", "Dari profil CSV terunggah", "CSV負荷プロファイル")
                : tr(lang, "From synthetic load profile", "Dari profil beban sintetis", "合成負荷プロファイル")}
            </span>
          </div>
        )}

        <div className="summary-metric-item summary-metric-item--status">
          <span className="summary-metric-label">
            {tr(lang, "Validation Status", "Status Validasi", "検証ステータス")}
          </span>
          {errorCount > 0 ? (
            <button
              type="button"
              className="summary-status-btn is-error"
              onClick={handleFocusFirstIssue}
            >
              {tr(
                lang,
                `${errorCount} ${errorCount === 1 ? "Error" : "Errors"}`,
                `${errorCount} Galat Sistem`,
                `エラー ${errorCount}件`,
              )}
            </button>
          ) : warningCount > 0 ? (
            <button
              type="button"
              className="summary-status-btn"
              onClick={handleFocusFirstIssue}
            >
              {tr(
                lang,
                `${warningCount} ${warningCount === 1 ? "Warning" : "Warnings"}`,
                `${warningCount} Peringatan`,
                `警告 ${warningCount}件`,
              )}
            </button>
          ) : (
            <span className="chip chip-viable">
              {topologyMode === "sld_detail"
                ? tr(lang, "Valid SLD & Topology", "SLD & Topologi Valid", "SLD・トポロジー正常")
                : tr(lang, "Valid Topology", "Topologi Valid", "トポロジー正常")}
            </span>
          )}
        </div>
      </section>

      {globalErrors.length > 0 && (
        <div className="state bad" role="alert" style={{ marginBottom: "1rem" }}>
          <h3>
            {tr(
              lang,
              "Topology errors must be fixed",
              "Ada koneksi topologi yang perlu diperbaiki",
              "トポロジーエラーの修正が必要です",
            )}
          </h3>
          <ul>
            {globalErrors.map((err, idx) => (
              <li key={idx}>{lang === "id" ? err.messageId : err.messageEn}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid-canvas">
        {topologyMode === "sld_detail" ? (
          <SldDetailCanvas
            project={project}
            network={activeNetwork}
            selection={sldSelection}
            validationResult={electricalValidation}
            previewMap={previewMap}
            hasModifiedPreset={hasModifiedPreset}
            onSelect={(sel) => {
              setSldSelection(sel);
              if (sel.kind === "component") {
                setSelectedNodeId(`node-${sel.id}`);
              }
            }}
            onApplyPreset={handleApplySldPreset}
            onOpenBoq={() => setBoqOpen(true)}
          />
        ) : (
          <SchematicCanvas
            project={project}
            selectedNodeId={activeSelectedNodeId}
            validation={validation}
            onSelectNode={setSelectedNodeId}
            onChangeProject={(next) => updateProject(() => next)}
            onNotify={(msg, tone) => pushToast(msg, tone)}
          />
        )}

        <div ref={inspectorContainerRef}>
          {showElectricalInspector ? (
            <ElectricalInspector
              network={activeNetwork}
              selection={sldSelection}
              validationResult={electricalValidation}
              previewMap={previewMap}
              onChangeNetwork={handleChangeNetwork}
            />
          ) : (
            <ComponentInspector
              project={project}
              selectedNodeId={componentSelectedNodeId}
              presets={presets}
              validation={validation}
              onChangeProject={(next) => updateProject(() => next)}
              onSelectNode={(nodeId) => {
                setSelectedNodeId(nodeId);
                if (topologyMode === "sld_detail") {
                  const stripped = nodeId.replace(/^node-/, "");
                  if (
                    stripped === "pv" ||
                    stripped === "bess" ||
                    stripped === "biomass" ||
                    stripped === "diesel" ||
                    stripped === "load" ||
                    stripped === "grid"
                  ) {
                    setSldSelection({ kind: "component", id: stripped });
                  }
                }
              }}
              onNotify={(msg, tone) => pushToast(msg, tone)}
            />
          )}
        </div>
      </div>

      <EquipmentScheduleModal
        open={boqOpen}
        network={activeNetwork}
        previewMap={previewMap}
        validationResult={electricalValidation}
        currencyCode={project.project.currency_code}
        onClose={() => setBoqOpen(false)}
      />
    </HybridShell>
  );
}
