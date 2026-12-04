"use client";

import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IconChevronLeft, IconMaximize } from "@/components/Icons";
import ComponentInspector from "@/components/hybrid/ComponentInspector";
import ElectricalInspector from "@/components/hybrid/ElectricalInspector";
import EquipmentScheduleModal from "@/components/hybrid/EquipmentScheduleModal";
import HybridShell from "@/components/hybrid/HybridShell";
import SchematicCanvas from "@/components/hybrid/SchematicCanvas";
import SldDetailCanvas, {
  type SldSelection,
  type SldTemplateId,
} from "@/components/hybrid/SldDetailCanvas";
import MinimalSaveControl from "@/components/hybrid/MinimalSaveControl";
import { useToast } from "@/components/Toast";
import { syncSldToSimpleProject } from "@/lib/active-components";
import {
  autoSizeElectricalNetworkClient,
  computeComponentPeakKw,
  computeNetworkPreviewMap,
  DEFAULT_HYBRID_20KV_PRESET,
  DEFAULT_LV_SIMPLE_PRESET,
  EMPTY_SLD_NETWORK,
  syncProjectCapacitiesToSld,
} from "@/lib/electrical-preview";
import { formatNumber } from "@/lib/format";
import {
  autoSizeElectricalNetwork,
  fetchElectricalPresets,
  fetchHybridPresets,
  validateElectricalNetwork,
} from "@/lib/hybrid-api";
import { resolveProjectTopology, validateSystemTopology } from "@/lib/hybrid-topology";
import type {
  ElectricalNetworkConfig,
  ElectricalValidateResponse,
  HybridPresetsResponse,
  TerminalNodeKind,
  TopologyMode,
} from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";
import {
  autoLayoutSldNetwork,
  createSldHistory,
  deleteSldElement,
  ensureSourceNodes,
  pushSldHistory,
  redoSldHistory,
  undoSldHistory,
  type SldHistoryState,
} from "@/lib/sld-graph-utils";
import {
  computeSystemSummaryMetrics,
  formatEnergyKwhOrMwh,
  formatPowerKwOrMw,
} from "@/lib/system-design-helpers";
import { MissingProjectState, useHybridProject } from "@/lib/use-hybrid-project";

export default function HybridSystemPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params);
  const {
    project,
    savedProject,
    result,
    ready,
    lastSavedAt,
    isTabDirty,
    updateProject,
    saveDraft,
    discardTab,
  } = useHybridProject(projectId);
  const { lang } = usePreferences();
  const { pushToast } = useToast();
  const [presets, setPresets] = useState<HybridPresetsResponse | null>(null);
  const [sldPresets, setSldPresets] = useState<ElectricalNetworkConfig[] | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState("node-pv");
  const [sldSelection, setSldSelection] = useState<SldSelection | null>({
    kind: "cable",
    id: "cbl-pv-lv1",
  });
  const [editingSourceComponentKind, setEditingSourceComponentKind] =
    useState<TerminalNodeKind | null>(null);
  const [electricalValidation, setElectricalValidation] =
    useState<ElectricalValidateResponse | null>(null);
  const [boqOpen, setBoqOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [toolMode, setToolMode] = useState<"select" | "connect">("select");
  const [connectSourceId, setConnectSourceId] = useState<string | null>(null);
  const inspectorContainerRef = useRef<HTMLDivElement | null>(null);
  const sldHistoryRef = useRef<SldHistoryState | null>(null);
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });

  const componentPeakKw = useMemo(() => {
    if (!project) return {};
    return computeComponentPeakKw(project);
  }, [project]);

  useEffect(() => {
    fetchHybridPresets().then(setPresets).catch(() => {});
  }, []);

  useEffect(() => {
    if (!project) return;
    fetchElectricalPresets(componentPeakKw)
      .then((res) => setSldPresets(res.presets))
      .catch(() => {});
  }, [project?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const topologyMode: TopologyMode = project?.simulation.topology_mode ?? "simple";

  const activeNetwork: ElectricalNetworkConfig = useMemo(() => {
    const raw =
      project?.simulation.electrical_network ??
      sldPresets?.[0] ??
      DEFAULT_HYBRID_20KV_PRESET;
    const hydrated = ensureSourceNodes(raw, project ?? undefined);
    if (!project) return hydrated;
    const synced = syncProjectCapacitiesToSld(hydrated, project);
    return project.simulation.electrical_network
      ? synced
      : autoLayoutSldNetwork(autoSizeElectricalNetworkClient(synced, componentPeakKw));
  }, [project, sldPresets, componentPeakKw]);

  const previewMap = useMemo(
    () => computeNetworkPreviewMap(activeNetwork, componentPeakKw),
    [activeNetwork, componentPeakKw],
  );

  const isNetworkEmpty =
    activeNetwork.panels.length === 0 &&
    activeNetwork.transformers.length === 0 &&
    (activeNetwork.source_nodes?.length ?? 0) === 0 &&
    activeNetwork.cables.length === 0;

  // Validasi kelistrikan otoritatif dari backend dengan debounce 350 ms saat Mode SLD Detail aktif.
  useEffect(() => {
    if (!project || topologyMode !== "sld_detail" || isNetworkEmpty) {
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
  }, [project, topologyMode, activeNetwork, componentPeakKw, isNetworkEmpty]);

  // Kunci body scroll saat editor layar penuh aktif
  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  const handleChangeNetwork = useCallback(
    (nextNetwork: ElectricalNetworkConfig, recordHistory = true) => {
      if (recordHistory) {
        const base = sldHistoryRef.current ?? createSldHistory(activeNetwork);
        const nextHist = pushSldHistory(base, nextNetwork);
        sldHistoryRef.current = nextHist;
        setHistoryMeta({
          canUndo: nextHist.past.length > 0,
          canRedo: nextHist.future.length > 0,
        });
      }
      updateProject((prev) =>
        syncSldToSimpleProject({
          ...prev,
          simulation: {
            ...prev.simulation,
            topology_mode: "sld_detail",
            electrical_network: nextNetwork,
          },
        }),
      );
    },
    [updateProject, activeNetwork],
  );

  const handleUndo = useCallback(() => {
    const cur = sldHistoryRef.current;
    if (!cur || cur.past.length === 0) return;
    const nextHist = undoSldHistory(cur);
    sldHistoryRef.current = nextHist;
    setHistoryMeta({
      canUndo: nextHist.past.length > 0,
      canRedo: nextHist.future.length > 0,
    });
    handleChangeNetwork(nextHist.present, false);
  }, [handleChangeNetwork]);

  const handleRedo = useCallback(() => {
    const cur = sldHistoryRef.current;
    if (!cur || cur.future.length === 0) return;
    const nextHist = redoSldHistory(cur);
    sldHistoryRef.current = nextHist;
    setHistoryMeta({
      canUndo: nextHist.past.length > 0,
      canRedo: nextHist.future.length > 0,
    });
    handleChangeNetwork(nextHist.present, false);
  }, [handleChangeNetwork]);

  const handleAutoSize = useCallback(
    (targetId?: string) => {
      const sizedClient = autoSizeElectricalNetworkClient(
        activeNetwork,
        componentPeakKw,
        targetId,
      );
      handleChangeNetwork(sizedClient, true);
      autoSizeElectricalNetwork(activeNetwork, componentPeakKw, targetId)
        .then((res) => {
          setElectricalValidation(res);
          handleChangeNetwork(res.electrical_network, false);
        })
        .catch(() => {
          // Gunakan hasil auto-size klien bila server belum merespons
        });
      pushToast(
        targetId
          ? tr(lang, "Component auto-sized to IEC standard.", "Komponen disesuaikan otomatis sesuai standar IEC.", "機器をIEC規格に自動調整しました。")
          : tr(lang, "All electrical ratings auto-sized to IEC standard.", "Seluruh jaringan disesuaikan otomatis sesuai standar IEC.", "全機器をIEC規格に自動調整しました。"),
        "success",
      );
    },
    [activeNetwork, componentPeakKw, handleChangeNetwork, pushToast, lang],
  );

  // Pintasan keyboard global untuk Mode SLD Detail: F, Esc, Delete/Backspace, Ctrl+Z, Ctrl+Y
  useEffect(() => {
    if (topologyMode !== "sld_detail") return;
    function onKeyDown(ev: KeyboardEvent) {
      if (boqOpen) return;
      const target = ev.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (isEditingText) return;

      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z") {
        ev.preventDefault();
        if (ev.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "y") {
        ev.preventDefault();
        handleRedo();
        return;
      }

      if (ev.key === "f" || ev.key === "F") {
        ev.preventDefault();
        setIsFullscreen((v) => !v);
        return;
      }

      if (ev.key === "Escape") {
        if (toolMode === "connect" || connectSourceId) {
          ev.preventDefault();
          setToolMode("select");
          setConnectSourceId(null);
          return;
        }
        if (isFullscreen) {
          ev.preventDefault();
          setIsFullscreen(false);
          return;
        }
      }

      if (
        (ev.key === "Delete" || ev.key === "Backspace") &&
        sldSelection &&
        !editingSourceComponentKind
      ) {
        ev.preventDefault();
        const nextNet = deleteSldElement(activeNetwork, sldSelection);
        handleChangeNetwork(nextNet);
        setSldSelection(null);
        pushToast(
          tr(
            lang,
            "Selected element removed.",
            "Komponen atau kabel terpilih dihapus.",
            "選択した要素を削除しました。",
          ),
          "info",
        );
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    topologyMode,
    boqOpen,
    toolMode,
    connectSourceId,
    isFullscreen,
    sldSelection,
    editingSourceComponentKind,
    activeNetwork,
    handleChangeNetwork,
    handleUndo,
    handleRedo,
    pushToast,
    lang,
  ]);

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

  const globalErrors = useMemo(
    () => validation.errors.filter((err) => !err.nodeId),
    [validation.errors],
  );

  function handleSwitchMode(nextMode: TopologyMode) {
    if (!project || nextMode === topologyMode) return;
    if (nextMode === "sld_detail") {
      const hydrated = ensureSourceNodes(
        project.simulation.electrical_network ?? sldPresets?.[0] ?? DEFAULT_HYBRID_20KV_PRESET,
        project,
      );
      const synced = syncProjectCapacitiesToSld(hydrated, project);
      const presetToLoad = project.simulation.electrical_network
        ? synced
        : autoLayoutSldNetwork(autoSizeElectricalNetworkClient(synced, componentPeakKw));
      sldHistoryRef.current = createSldHistory(presetToLoad);
      setHistoryMeta({ canUndo: false, canRedo: false });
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
            "Loaded default 20 kV multi-voltage SLD template (auto-sized to IEC standard).",
            "Templat SLD multi-tegangan 20 kV dimuat & disesuaikan otomatis sesuai standar IEC.",
            "標準20 kVマルチ電圧SLDテンプレートを読み込み、IEC規格に自動調整しました。",
          ),
          "info",
        );
      }
    } else {
      setIsFullscreen(false);
      setEditingSourceComponentKind(null);
      updateProject((prev) => {
        const synced = syncSldToSimpleProject(prev);
        return {
          ...synced,
          simulation: {
            ...synced.simulation,
            topology_mode: "simple",
          },
        };
      });
    }
  }

  function handleApplyTemplate(templateId: SldTemplateId) {
    let rawTemplate: ElectricalNetworkConfig;
    if (templateId === "empty") {
      rawTemplate = EMPTY_SLD_NETWORK;
    } else if (templateId === "lv_simple") {
      rawTemplate =
        sldPresets?.find((p) => p.id === "lv_simple") ?? DEFAULT_LV_SIMPLE_PRESET;
    } else {
      rawTemplate =
        sldPresets?.find((p) => p.id === "hybrid_20kv_full") ?? DEFAULT_HYBRID_20KV_PRESET;
    }

    let cloned = ensureSourceNodes(
      JSON.parse(JSON.stringify(rawTemplate)) as ElectricalNetworkConfig,
      project ?? undefined,
    );
    if (templateId !== "empty" && project) {
      cloned = autoLayoutSldNetwork(
        autoSizeElectricalNetworkClient(
          syncProjectCapacitiesToSld(cloned, project),
          componentPeakKw,
        ),
      );
    }
    handleChangeNetwork(cloned);
    setEditingSourceComponentKind(null);
    setToolMode("select");
    setConnectSourceId(null);

    if (cloned.cables[0]) {
      setSldSelection({ kind: "cable", id: cloned.cables[0].id });
    } else if (cloned.panels[0]) {
      setSldSelection({ kind: "panel", id: cloned.panels[0].id });
    } else {
      setSldSelection(null);
    }

    pushToast(
      templateId === "empty"
        ? tr(lang, "SLD canvas cleared.", "Kanvas SLD dikosongkan.", "SLDキャンバスを空にしました。")
        : templateId === "lv_simple"
          ? tr(lang, "Simple LV template loaded.", "Templat LV Sederhana dimuat.", "低圧シンプルテンプレートを適用しました。")
          : tr(lang, "20 kV Hybrid template loaded.", "Templat Hybrid 20 kV dimuat.", "20 kVハイブリッドテンプレートを適用しました。"),
      templateId === "empty" ? "info" : "success",
    );
  }

  function scrollToInspector() {
    setInspectorOpen(true);
    if (isFullscreen) return;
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
    setEditingSourceComponentKind(null);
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
        if ((activeNetwork.source_nodes ?? []).some((s) => s.id === firstElecIssue.target_id)) {
          setSldSelection({ kind: "source", id: firstElecIssue.target_id });
          scrollToInspector();
          return;
        }
      }
      if (validation.errors.length > 0 || validation.warnings.length > 0) {
        const compKey = summary.firstIssueNodeId.replace(/^node-/, "") as TerminalNodeKind;
        const unit = (activeNetwork.source_nodes ?? []).find((s) => s.kind === compKey);
        if (unit) {
          setSldSelection({ kind: "source", id: unit.id });
          setEditingSourceComponentKind(compKey);
        }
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

  const totalGenerationLabel = formatPowerKwOrMw(summary.totalGenerationKw, lang);

  const sldInspectorElement = editingSourceComponentKind ? (
    <div>
      <div style={{ marginBottom: "0.75rem" }}>
        <button
          type="button"
          className="sld-pill-btn"
          onClick={() => setEditingSourceComponentKind(null)}
        >
          <IconChevronLeft size={14} />
          <span>
            {tr(
              lang,
              "Back to SLD Unit",
              "Kembali ke Unit SLD",
              "SLDユニット設定に戻る",
            )}
          </span>
        </button>
      </div>
      <ComponentInspector
        project={project}
        selectedNodeId={`node-${editingSourceComponentKind}`}
        presets={presets}
        validation={validation}
        onChangeProject={(next) => updateProject(() => next)}
        onSelectNode={(nodeId) => {
          setSelectedNodeId(nodeId);
          const stripped = nodeId.replace(/^node-/, "") as TerminalNodeKind;
          setEditingSourceComponentKind(stripped);
        }}
        onNotify={(msg, tone) => pushToast(msg, tone)}
      />
    </div>
  ) : (
    <ElectricalInspector
      project={project}
      network={activeNetwork}
      selection={sldSelection}
      validationResult={electricalValidation}
      previewMap={previewMap}
      onChangeNetwork={handleChangeNetwork}
      onSelect={(sel) => {
        setSldSelection(sel);
        if (sel) setInspectorOpen(true);
      }}
      onStartConnectFrom={(nodeId) => {
        setToolMode("connect");
        setConnectSourceId(nodeId);
        pushToast(
          tr(
            lang,
            "Select target node on the canvas to complete cable connection.",
            "Pilih node tujuan di kanvas untuk menyambungkan kabel.",
            "キャンバス上で接続先のノードを選択してください。",
          ),
          "info",
        );
      }}
      onOpenComponentSettings={(kind) => {
        setEditingSourceComponentKind(kind);
        setSelectedNodeId(`node-${kind}`);
      }}
      onAutoSizeAll={() => handleAutoSize()}
      onAutoSizeTarget={(tid) => handleAutoSize(tid)}
      onNotify={(msg, tone) => pushToast(msg, tone)}
    />
  );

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
        "Arrange components on the schematic canvas, connect them cleanly, and select any item to configure its technical parameters.",
        "Susun komponen pada kanvas skema, sambungkan jalur listrik, lalu pilih komponen atau kabel untuk mengatur parameter teknisnya.",
        "キャンバス上に機器を配置・配線し、各機器を選択して技術パラメータを設定します。",
      )}
      result={result}
      savedProject={savedProject}
      isDirty={isTabDirty("system")}
      saveControl={
        <MinimalSaveControl
          isDirty={isTabDirty("system")}
          lastSavedAt={lastSavedAt}
          onSave={saveDraft}
          onDiscard={() => discardTab("system")}
          tabLabel={tr(lang, "System Design", "Desain Sistem", "システム設計")}
        />
      }
      onSaveAndContinue={saveDraft}
      onDiscardAndContinue={() => discardTab("system")}
    >
      {/* Header Aksi Atas: Segmented Control Mode & Aksi Cepat */}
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
            {tr(lang, "Compact Mode", "Mode Ringkas", "簡易モード")}
          </button>
          <button
            type="button"
            className={`topology-mode-btn ${topologyMode === "sld_detail" ? "is-active" : ""}`}
            aria-pressed={topologyMode === "sld_detail"}
            onClick={() => handleSwitchMode("sld_detail")}
          >
            {tr(lang, "Detailed SLD Mode", "Mode SLD Detail", "詳細SLDモード")}
          </button>
        </div>

        {topologyMode === "sld_detail" && (
          <div className="topology-mode-actions">
            <button
              type="button"
              className="sld-pill-btn"
              onClick={() => setBoqOpen(true)}
            >
              {tr(
                lang,
                "BoQ Schedule",
                "Jadwal BoQ",
                "機器・ケーブル仕様 (BoQ)",
              )}
            </button>
            <button
              type="button"
              className="sld-pill-btn is-primary"
              onClick={() => setIsFullscreen(true)}
            >
              <IconMaximize size={14} />
              <span>{tr(lang, "Edit Fullscreen", "Edit Layar Penuh", "全画面で編集")}</span>
            </button>
          </div>
        )}
      </div>

      {/* System Summary Strip */}
      <section
        className={`system-summary-strip ${
          topologyMode === "sld_detail" ? "system-summary-strip--5" : ""
        }`}
        aria-label={tr(lang, "System capacity summary", "Ringkasan kapasitas sistem", "システム容量サマリー")}
      >
        <div className="summary-metric-item">
          <span className="summary-metric-label">
            {tr(lang, "Generation", "Pembangkit", "発電設備")}
          </span>
          <span className="summary-metric-value">{totalGenerationLabel}</span>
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

        {topologyMode === "sld_detail" && (
          <div className="summary-metric-item">
            <span className="summary-metric-label">
              {tr(lang, "Est. Distribution Loss", "Estimasi Rugi Distribusi", "配電損失概算")}
            </span>
            <span className="summary-metric-value">
              {`${formatNumber(previewMap.totalPeakLossKw, lang, 2)} kW`}
            </span>
            <span className="summary-metric-sub">
              {isNetworkEmpty
                ? tr(lang, "Empty canvas", "Kanvas kosong", "キャンバス空")
                : electricalValidation
                  ? tr(
                      lang,
                      `${electricalValidation.transformers.length} trafos, ${electricalValidation.cables.length} feeders`,
                      `${electricalValidation.transformers.length} trafo, ${electricalValidation.cables.length} feeder`,
                      `変圧器 ${electricalValidation.transformers.length}台・フィーダ ${electricalValidation.cables.length}本`,
                    )
                  : tr(lang, "Validating SLD...", "Memvalidasi SLD...", "SLD検証中...")}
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

      {globalErrors.length > 0 && topologyMode === "simple" && (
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

      <div
        className={`grid-canvas ${
          topologyMode === "sld_detail" ? "grid-canvas--sld" : ""
        }`}
      >
        {topologyMode === "sld_detail" ? (
          <SldDetailCanvas
            project={project}
            network={activeNetwork}
            selection={sldSelection}
            validationResult={electricalValidation}
            previewMap={previewMap}
            isFullscreen={isFullscreen}
            inspectorOpen={inspectorOpen}
            toolMode={toolMode}
            connectSourceId={connectSourceId}
            errorCount={errorCount}
            warningCount={warningCount}
            totalGenerationLabel={totalGenerationLabel}
            onSelect={(sel) => {
              setSldSelection(sel);
              setEditingSourceComponentKind(null);
              if (sel) setInspectorOpen(true);
            }}
            onChangeNetwork={handleChangeNetwork}
            onToolModeChange={setToolMode}
            onConnectSourceChange={setConnectSourceId}
            onToggleFullscreen={() => setIsFullscreen((v) => !v)}
            onToggleInspector={() => setInspectorOpen((v) => !v)}
            onOpenBoq={() => setBoqOpen(true)}
            onFocusFirstIssue={handleFocusFirstIssue}
            onApplyTemplate={handleApplyTemplate}
            onUndo={handleUndo}
            onRedo={handleRedo}
            canUndo={historyMeta.canUndo}
            canRedo={historyMeta.canRedo}
            onAutoSizeAll={() => handleAutoSize()}
            onAutoSizeTarget={(tid) => handleAutoSize(tid)}
            onNotify={(msg, tone) => pushToast(msg, tone)}
            inspectorSlot={isFullscreen ? sldInspectorElement : undefined}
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
          {topologyMode === "sld_detail" ? (
            !isFullscreen && sldInspectorElement
          ) : (
            <ComponentInspector
              project={project}
              selectedNodeId={activeSelectedNodeId}
              presets={presets}
              validation={validation}
              onChangeProject={(next) => updateProject(() => next)}
              onSelectNode={setSelectedNodeId}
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
