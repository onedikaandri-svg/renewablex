"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ComponentSvgIcon,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconCursor,
  IconDownload,
  IconLayoutGrid,
  IconLink,
  IconMaximize,
  IconMinimize,
  IconPanelRight,
  IconPlus,
  IconRotateCcw,
  IconZap,
  IconZoomIn,
  IconZoomOut,
} from "@/components/Icons";
import type { NetworkPreviewMap } from "@/lib/electrical-preview";
import { formatNumber } from "@/lib/format";
import type {
  CableFeederConfig,
  ElectricalNetworkConfig,
  ElectricalValidateResponse,
  HybridProjectConfig,
  PanelNodeConfig,
  TerminalNodeConfig,
  TerminalNodeKind,
  TransformerNodeConfig,
} from "@/lib/hybrid-types";
import { tr, usePreferences, type LangCode } from "@/lib/preferences";
import { exportBoqAsCsv, exportSldAsPng, exportSldAsSvg } from "@/lib/sld-export";
import {
  SLD_SWIMLANES,
  addSldCable,
  addSldComponent,
  autoLayoutSldNetwork,
  computeRoutedEdgeMap,
  deleteSldElement,
  findVoltageMismatchCables,
  getNodePositionMap,
  moveSldNode,
  snapToSldGrid,
  type NodeBox,
  type SldAddComponentKind,
  type SldSelection,
} from "@/lib/sld-graph-utils";
import { stripRealDataTag } from "@/lib/system-design-helpers";

export type { SldSelection } from "@/lib/sld-graph-utils";

export type SldTemplateId = "hybrid_20kv_full" | "lv_simple" | "empty";

function pointsToSvgPath(pts: Array<[number, number]>): string {
  return pts.map((p, idx) => `${idx === 0 ? "M" : "L"} ${p[0]} ${p[1]}`).join(" ");
}

function formatVoltageShort(v: number): string {
  if (v >= 1000) return `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)} kV`;
  return `${v} V`;
}

function sourceAccentColor(kind: TerminalNodeKind): string {
  switch (kind) {
    case "pv":
      return "var(--series-pv)";
    case "bess":
      return "var(--series-bess)";
    case "biomass":
      return "var(--series-biomass)";
    case "diesel":
      return "var(--series-diesel)";
    case "grid":
      return "var(--series-grid)";
    case "load":
      return "var(--series-load)";
  }
}

function sourceSubtitle(
  unit: TerminalNodeConfig,
  project: HybridProjectConfig,
  lang: LangCode,
): string {
  const kwLabel =
    unit.rated_kw != null && unit.rated_kw > 0
      ? `${formatNumber(unit.rated_kw, lang, 0)} kW | ${formatVoltageShort(unit.voltage_v)}`
      : formatVoltageShort(unit.voltage_v);
  if (unit.kind === "pv" && !project.components.pv.enabled) {
    return tr(lang, "PV inactive", "PV nonaktif", "PV無効");
  }
  if (unit.kind === "bess" && !project.components.bess.enabled) {
    return tr(lang, "BESS inactive", "BESS nonaktif", "BESS無効");
  }
  if (unit.kind === "biomass" && !project.components.biomass.enabled) {
    return tr(lang, "Biomass inactive", "Biomass nonaktif", "バイオマス無効");
  }
  if (unit.kind === "diesel" && !project.components.diesel?.enabled) {
    return tr(lang, "Diesel inactive", "Diesel nonaktif", "ディーゼル無効");
  }
  return kwLabel;
}

function isSourceUnitActive(kind: TerminalNodeKind, project: HybridProjectConfig): boolean {
  switch (kind) {
    case "pv":
      return project.components.pv.enabled;
    case "bess":
      return project.components.bess.enabled;
    case "biomass":
      return project.components.biomass.enabled;
    case "diesel":
      return Boolean(project.components.diesel?.enabled);
    case "load":
    case "grid":
      return true;
  }
}

export default function SldDetailCanvas({
  project,
  network,
  selection,
  validationResult,
  previewMap,
  isFullscreen,
  inspectorOpen,
  toolMode,
  connectSourceId,
  errorCount,
  warningCount,
  totalGenerationLabel,
  onSelect,
  onChangeNetwork,
  onToolModeChange,
  onConnectSourceChange,
  onToggleFullscreen,
  onToggleInspector,
  onOpenBoq,
  onFocusFirstIssue,
  onApplyTemplate,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  onAutoSizeAll,
  onAutoSizeTarget,
  onNotify,
  inspectorSlot,
}: {
  project: HybridProjectConfig;
  network: ElectricalNetworkConfig;
  selection: SldSelection | null;
  validationResult: ElectricalValidateResponse | null;
  previewMap: NetworkPreviewMap;
  isFullscreen: boolean;
  inspectorOpen: boolean;
  toolMode: "select" | "connect";
  connectSourceId: string | null;
  errorCount: number;
  warningCount: number;
  totalGenerationLabel: string;
  onSelect: (sel: SldSelection | null) => void;
  onChangeNetwork: (next: ElectricalNetworkConfig) => void;
  onToolModeChange: (mode: "select" | "connect") => void;
  onConnectSourceChange: (nodeId: string | null) => void;
  onToggleFullscreen: () => void;
  onToggleInspector: () => void;
  onOpenBoq: () => void;
  onFocusFirstIssue: () => void;
  onApplyTemplate: (templateId: SldTemplateId) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onAutoSizeAll?: () => void;
  onAutoSizeTarget?: (targetId: string) => void;
  onNotify: (message: string, tone: "info" | "success" | "error") => void;
  inspectorSlot?: React.ReactNode;
}) {
  const { lang } = usePreferences();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);

  const [zoom, setZoom] = useState(0.95);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 16, y: 12 });
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [labelDensity, setLabelDensity] = useState<"compact" | "detailed">("compact");
  const [pendingTemplate, setPendingTemplate] = useState<SldTemplateId | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);

  const [dragState, setDragState] = useState<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    currentX: number;
    currentY: number;
    moved: boolean;
  } | null>(null);

  const [panState, setPanState] = useState<{
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);

  const [wireDrag, setWireDrag] = useState<{
    sourceId: string;
    startX: number;
    startY: number;
    currX: number;
    currY: number;
    hoverTargetId: string | null;
  } | null>(null);

  // Tutup dropdown saat klik di luar toolbar
  useEffect(() => {
    function handleOutside(ev: PointerEvent) {
      if (toolbarRef.current && !toolbarRef.current.contains(ev.target as Node)) {
        setAddMenuOpen(false);
        setTemplateMenuOpen(false);
        setExportMenuOpen(false);
        setDiagnosticsOpen(false);
        setPendingTemplate(null);
      }
    }
    window.addEventListener("pointerdown", handleOutside);
    return () => window.removeEventListener("pointerdown", handleOutside);
  }, []);

  // Pantau tombol Space untuk pan kanvas
  useEffect(() => {
    function onKeyDown(ev: KeyboardEvent) {
      const target = ev.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (ev.code === "Space" && !isEditing) {
        setSpacePressed(true);
      }
      if (ev.key === "Escape") {
        setAddMenuOpen(false);
        setTemplateMenuOpen(false);
        setExportMenuOpen(false);
        setDiagnosticsOpen(false);
        setPendingTemplate(null);
      }
    }
    function onKeyUp(ev: KeyboardEvent) {
      if (ev.code === "Space") setSpacePressed(false);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  const clientToCanvas = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } => {
      const svg = svgRef.current;
      if (!svg) return { x: 0, y: 0 };
      const rect = svg.getBoundingClientRect();
      return {
        x: (clientX - rect.left - pan.x) / zoom,
        y: (clientY - rect.top - pan.y) / zoom,
      };
    },
    [pan.x, pan.y, zoom],
  );

  const issueStatusByTarget = useMemo(() => {
    const map = new Map<string, "error" | "warning">();
    const errors = validationResult?.validation.errors ?? [];
    const warnings = validationResult?.validation.warnings ?? [];
    for (const w of warnings) {
      if (!map.has(w.target_id)) map.set(w.target_id, "warning");
    }
    for (const e of errors) {
      map.set(e.target_id, "error");
    }
    return map;
  }, [validationResult]);

  const basePositions = useMemo(() => getNodePositionMap(network), [network]);

  const nodePositions = useMemo(() => {
    if (!dragState) return basePositions;
    const existing = basePositions[dragState.nodeId];
    if (!existing) return basePositions;
    return {
      ...basePositions,
      [dragState.nodeId]: {
        ...existing,
        cx: dragState.currentX,
        cy: dragState.currentY,
      },
    };
  }, [basePositions, dragState]);

  const totalNodesCount =
    network.panels.length +
    network.transformers.length +
    (network.source_nodes?.length ?? 0);

  const handleFitScreen = useCallback(
    (targetNetwork: ElectricalNetworkConfig = network, fitFullWidth = true) => {
      const posMap = getNodePositionMap(targetNetwork);
      const entries = Object.values(posMap);
      const stage = stageRef.current;
      const stageW = stage?.clientWidth || 960;
      const stageH = stage?.clientHeight || 520;

      if (entries.length === 0) {
        setZoom(1);
        setPan({ x: 20, y: 20 });
        return;
      }

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const box of entries) {
        minX = Math.min(minX, box.cx - box.w / 2);
        minY = Math.min(minY, box.cy - box.h / 2);
        maxX = Math.max(maxX, box.cx + box.w / 2);
        maxY = Math.max(maxY, box.cy + box.h / 2);
      }

      const pad = 28;
      const topClearance = isFullscreen ? 32 : 16;
      const bottomClearance = isFullscreen ? 72 : 16;
      const leftClearance = isFullscreen ? 32 : 16;
      const rightClearance = isFullscreen && inspectorOpen ? 410 : 32;
      const availW = Math.max(stageW - leftClearance - rightClearance, 240);
      const availH = Math.max(stageH - topClearance - bottomClearance, 240);
      const contentW = Math.max(maxX - minX + pad * 2, 320);
      const contentH = Math.max(maxY - minY + pad, 260);
      const fitByHeight = availH / contentH;
      const fitByWidth = availW / contentW;
      const rawZoom = fitFullWidth
        ? Math.min(fitByWidth, fitByHeight)
        : Math.max(0.62, Math.min(fitByWidth, fitByHeight));
      const nextZoom = Math.min(1.15, Math.max(0.4, rawZoom));

      const scaledW = (maxX - minX) * nextZoom;
      const scaledH = (maxY - minY) * nextZoom;
      const centeredX =
        scaledW <= availW
          ? leftClearance + (availW - scaledW) / 2 - minX * nextZoom
          : leftClearance - minX * nextZoom;
      const centeredY =
        scaledH <= availH
          ? topClearance + (availH - scaledH) / 2 - minY * nextZoom
          : topClearance - minY * nextZoom;

      setZoom(Number(nextZoom.toFixed(2)));
      setPan({ x: Math.round(centeredX), y: Math.round(centeredY) });
    },
    [network, isFullscreen, inspectorOpen],
  );

  // Pas layar otomatis saat masuk/keluar layar penuh
  useEffect(() => {
    const timer = window.setTimeout(() => {
      handleFitScreen(network, isFullscreen);
    }, 30);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFullscreen]);

  const routedEdges = useMemo(
    () => computeRoutedEdgeMap(network.cables, nodePositions),
    [network.cables, nodePositions],
  );
  const mismatchedCables = useMemo(() => findVoltageMismatchCables(network), [network]);

  const focusIssueTarget = useCallback(
    (targetType: "node" | "edge" | "network", targetId: string) => {
      let cx: number | null = null;
      let cy: number | null = null;

      if (targetType === "edge") {
        const cable = network.cables.find((c) => c.id === targetId);
        if (cable) {
          onSelect({ kind: "cable", id: cable.id });
          const route = routedEdges[cable.id];
          if (route) {
            cx = route.pill[0];
            cy = route.pill[1];
          }
        }
      } else if (network.panels.some((p) => p.id === targetId)) {
        onSelect({ kind: "panel", id: targetId });
        const pos = nodePositions[targetId];
        if (pos) {
          cx = pos.cx;
          cy = pos.cy;
        }
      } else if (network.transformers.some((t) => t.id === targetId)) {
        onSelect({ kind: "transformer", id: targetId });
        const pos = nodePositions[targetId];
        if (pos) {
          cx = pos.cx;
          cy = pos.cy;
        }
      } else if ((network.source_nodes ?? []).some((s) => s.id === targetId)) {
        onSelect({ kind: "source", id: targetId });
        const pos = nodePositions[targetId];
        if (pos) {
          cx = pos.cx;
          cy = pos.cy;
        }
      }

      if (cx != null && cy != null && stageRef.current) {
        const stageW = stageRef.current.clientWidth || 960;
        const stageH = stageRef.current.clientHeight || 520;
        const rightClearance = isFullscreen && inspectorOpen ? 410 : 32;
        const availW = Math.max(stageW - rightClearance, 240);
        const focusZoom = Math.max(zoom, 0.9);
        setZoom(focusZoom);
        setPan({
          x: Math.round(availW / 2 - cx * focusZoom),
          y: Math.round(stageH / 2 - cy * focusZoom),
        });
      }
      setDiagnosticsOpen(false);
    },
    [network, nodePositions, routedEdges, onSelect, isFullscreen, inspectorOpen, zoom],
  );

  const swimlaneWidth = useMemo(() => {
    let maxRight = 1360;
    for (const box of Object.values(nodePositions)) {
      maxRight = Math.max(maxRight, box.cx + box.w / 2 + 80);
    }
    return maxRight;
  }, [nodePositions]);

  const swimlaneLabels = [
    {
      ...SLD_SWIMLANES[0],
      label: tr(lang, "MV 20 kV Zone", "Zona MV 20 kV", "高圧 20 kV ゾーン"),
    },
    {
      ...SLD_SWIMLANES[1],
      label: tr(lang, "Transformer Zone", "Zona Transformator", "変圧器ゾーン"),
    },
    {
      ...SLD_SWIMLANES[2],
      label: tr(lang, "LV / Aux Panel Zone", "Zona Panel LV / Aux", "低圧盤・補機盤ゾーン"),
    },
    {
      ...SLD_SWIMLANES[3],
      label: tr(lang, "Generation & Storage", "Pembangkit & Penyimpanan", "発電・蓄電設備"),
    },
  ];

  // Rute kabel dihitung lewat computeRoutedEdgeMap (mendukung lane offset 18px)

  function handleAddComponent(kind: SldAddComponentKind) {
    const res = addSldComponent(network, kind);
    onChangeNetwork(res.network);
    onSelect(res.selection);
    setAddMenuOpen(false);
    onToolModeChange("select");
    onConnectSourceChange(null);
    onNotify(
      tr(lang, "Component added to SLD canvas.", "Komponen ditambahkan ke kanvas SLD.", "コンポーネントをSLDキャンバスに追加しました。"),
      "success",
    );
  }

  function handleAutoLayout() {
    const next = autoLayoutSldNetwork(network);
    onChangeNetwork(next);
    window.setTimeout(() => handleFitScreen(next, isFullscreen), 20);
    onNotify(
      tr(lang, "SLD layout arranged automatically.", "Tata letak SLD dirapikan otomatis.", "SLDレイアウトを自動整列しました。"),
      "info",
    );
  }

  function handleCompleteConnection(sourceId: string, targetId: string) {
    const res = addSldCable(network, sourceId, targetId);
    if (!res.cable) {
      onNotify(res.error ?? "Gagal menyambungkan kabel.", "error");
      return;
    }
    onChangeNetwork(res.network);
    onSelect({ kind: "cable", id: res.cable.id });
    onConnectSourceChange(null);
    onToolModeChange("select");
    onNotify(
      tr(lang, "Cable feeder connected.", "Kabel feeder berhasil disambungkan.", "ケーブルフィーダを接続しました。"),
      "success",
    );
  }

  function handleNodeClickOrDrop(sel: SldSelection, ev: React.MouseEvent | React.KeyboardEvent) {
    ev.stopPropagation();
    if (toolMode === "connect") {
      if (!connectSourceId) {
        onConnectSourceChange(sel.id);
        return;
      }
      if (connectSourceId === sel.id) {
        onConnectSourceChange(null);
        return;
      }
      handleCompleteConnection(connectSourceId, sel.id);
      return;
    }
    onSelect(sel);
  }

  function startNodeDrag(nodeId: string, pos: NodeBox, ev: React.PointerEvent) {
    if (toolMode === "connect" || spacePressed || ev.button !== 0) return;
    ev.stopPropagation();
    (ev.currentTarget as Element).setPointerCapture?.(ev.pointerId);
    setDragState({
      nodeId,
      startClientX: ev.clientX,
      startClientY: ev.clientY,
      origX: pos.cx,
      origY: pos.cy,
      currentX: pos.cx,
      currentY: pos.cy,
      moved: false,
    });
  }

  function startPortWire(nodeId: string, px: number, py: number, ev: React.PointerEvent) {
    ev.stopPropagation();
    ev.preventDefault();
    (ev.currentTarget as Element).setPointerCapture?.(ev.pointerId);
    setWireDrag({
      sourceId: nodeId,
      startX: px,
      startY: py,
      currX: px,
      currY: py,
      hoverTargetId: null,
    });
  }

  function findNodeAtCanvasPoint(x: number, y: number, excludeId?: string): string | null {
    for (const [id, box] of Object.entries(nodePositions)) {
      if (id === excludeId) continue;
      if (
        x >= box.cx - box.w / 2 - 12 &&
        x <= box.cx + box.w / 2 + 12 &&
        y >= box.cy - box.h / 2 - 12 &&
        y <= box.cy + box.h / 2 + 12
      ) {
        return id;
      }
    }
    return null;
  }

  function handleStagePointerDown(ev: React.PointerEvent) {
    if (ev.button !== 0) return;
    setAddMenuOpen(false);
    setTemplateMenuOpen(false);
    setPanState({
      startClientX: ev.clientX,
      startClientY: ev.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
    });
  }

  function handleStagePointerMove(ev: React.PointerEvent) {
    if (wireDrag) {
      const pt = clientToCanvas(ev.clientX, ev.clientY);
      const hoverId = findNodeAtCanvasPoint(pt.x, pt.y, wireDrag.sourceId);
      setWireDrag((prev) =>
        prev
          ? {
              ...prev,
              currX: pt.x,
              currY: pt.y,
              hoverTargetId: hoverId,
            }
          : null,
      );
      return;
    }

    if (dragState) {
      const dx = (ev.clientX - dragState.startClientX) / zoom;
      const dy = (ev.clientY - dragState.startClientY) / zoom;
      const dist = Math.hypot(dx, dy);
      const nextX = Math.max(120, snapToSldGrid(dragState.origX + dx));
      const nextY = Math.max(60, snapToSldGrid(dragState.origY + dy));
      setDragState((prev) =>
        prev
          ? {
              ...prev,
              currentX: nextX,
              currentY: nextY,
              moved: prev.moved || dist > 4,
            }
          : null,
      );
      return;
    }

    if (panState) {
      const dx = ev.clientX - panState.startClientX;
      const dy = ev.clientY - panState.startClientY;
      setPan({
        x: panState.origPanX + dx,
        y: panState.origPanY + dy,
      });
    }
  }

  function handleStagePointerUp(ev: React.PointerEvent) {
    if (wireDrag) {
      const pt = clientToCanvas(ev.clientX, ev.clientY);
      const targetId = findNodeAtCanvasPoint(pt.x, pt.y, wireDrag.sourceId);
      const sourceId = wireDrag.sourceId;
      setWireDrag(null);
      if (targetId) {
        handleCompleteConnection(sourceId, targetId);
      }
      return;
    }

    if (dragState) {
      const finished = dragState;
      setDragState(null);
      if (finished.moved) {
        onChangeNetwork(
          moveSldNode(network, finished.nodeId, finished.currentX, finished.currentY),
        );
      }
      return;
    }

    if (panState) {
      const moved =
        Math.hypot(ev.clientX - panState.startClientX, ev.clientY - panState.startClientY) > 4;
      setPanState(null);
      if (!moved && toolMode === "select") {
        // Klik area kosong kanvas
        if (connectSourceId) onConnectSourceChange(null);
      }
    }
  }

  function handleWheel(ev: React.WheelEvent) {
    if (ev.ctrlKey || ev.metaKey) {
      ev.preventDefault();
      const factor = ev.deltaY < 0 ? 1.08 : 0.92;
      setZoom((z) => Math.min(2.0, Math.max(0.4, Number((z * factor).toFixed(2)))));
    }
  }

  function renderAddComponentDropdown() {
    const groups: Array<{
      title: string;
      items: Array<{ kind: SldAddComponentKind; label: string; badge: string }>;
    }> = [
      {
        title: tr(lang, "Panels & Switchgear", "Panel & Switchgear", "盤・スイッチギア"),
        items: [
          { kind: "lv_panel", label: "Panel LV (400V/630V/800V)", badge: "LV" },
          { kind: "mv_switchgear", label: "Panel MV (20kV)", badge: "MV" },
          { kind: "aux_panel", label: "Panel Aux (400V)", badge: "AUX" },
        ],
      },
      {
        title: tr(lang, "Transformers", "Transformator", "変圧器"),
        items: [
          { kind: "step_up", label: "Trafo Step-Up", badge: "LV/MV" },
          { kind: "isolation", label: "Trafo Isolasi", badge: "1:1" },
          { kind: "auxiliary", label: "Trafo Auxiliary", badge: "AUX" },
        ],
      },
      {
        title: tr(lang, "Generators & Terminals", "Pembangkit & Titik", "発電・負荷"),
        items: [
          { kind: "pv", label: "Solar PV", badge: "PV" },
          { kind: "bess", label: "BESS", badge: "BESS" },
          { kind: "biomass", label: "Biomass", badge: "BIO" },
          { kind: "diesel", label: "Diesel", badge: "DSL" },
          { kind: "load", label: tr(lang, "Load", "Beban", "負荷"), badge: "LOAD" },
          { kind: "grid", label: "Grid", badge: "GRID" },
        ],
      },
    ];

    return (
      <div className="sld-dropdown-wrap">
        <button
          type="button"
          className="sld-pill-btn is-primary"
          aria-expanded={addMenuOpen}
          aria-haspopup="menu"
          onClick={() => {
            setAddMenuOpen((v) => !v);
            setTemplateMenuOpen(false);
          }}
        >
          <IconPlus size={15} />
          <span>{tr(lang, "Add Component", "Tambah Komponen", "機器を追加")}</span>
          <IconChevronDown size={14} />
        </button>

        {addMenuOpen && (
          <div className="sld-dropdown-menu" role="menu">
            {groups.map((grp) => (
              <div key={grp.title}>
                <div className="sld-dropdown-group-label">{grp.title}</div>
                {grp.items.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    role="menuitem"
                    className="sld-dropdown-item"
                    onClick={() => handleAddComponent(item.kind)}
                  >
                    <span>{item.label}</span>
                    <span className="muted-inline">{item.badge}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  function renderTemplateDropdown() {
    const templates: Array<{ id: SldTemplateId; label: string; danger?: boolean }> = [
      { id: "hybrid_20kv_full", label: "Hybrid 20 kV" },
      { id: "lv_simple", label: tr(lang, "Simple LV (400V)", "LV Sederhana (400V)", "低圧シンプル") },
      {
        id: "empty",
        label: tr(lang, "Clear Canvas", "Kosongkan Kanvas", "キャンバスを空にする"),
        danger: true,
      },
    ];

    return (
      <div className="sld-dropdown-wrap">
        <button
          type="button"
          className="sld-pill-btn"
          aria-expanded={templateMenuOpen}
          aria-haspopup="menu"
          onClick={() => {
            setTemplateMenuOpen((v) => !v);
            setAddMenuOpen(false);
            setPendingTemplate(null);
          }}
        >
          <span>{tr(lang, "Templates", "Templat", "テンプレート")}</span>
          <IconChevronDown size={14} />
        </button>

        {templateMenuOpen && (
          <div className="sld-dropdown-menu sld-dropdown-menu--right" role="menu">
            {pendingTemplate ? (
              <div style={{ padding: "0.5rem" }}>
                <p style={{ margin: "0 0 0.625rem", fontSize: "0.8125rem", color: "var(--navytext)", fontWeight: 600 }}>
                  {pendingTemplate === "empty"
                    ? tr(
                        lang,
                        "Remove all nodes and cables from the canvas?",
                        "Hapus seluruh node dan kabel dari kanvas?",
                        "キャンバス上の全機器とケーブルを削除しますか？",
                      )
                    : tr(
                        lang,
                        "Replace active SLD with this template?",
                        "Ganti SLD aktif dengan templat ini?",
                        "現在のSLDをこのテンプレートで置き換えますか？",
                      )}
                </p>
                <div style={{ display: "flex", gap: "0.375rem", justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="sld-pill-btn"
                    onClick={() => setPendingTemplate(null)}
                  >
                    {tr(lang, "Cancel", "Batal", "キャンセル")}
                  </button>
                  <button
                    type="button"
                    className={`sld-pill-btn ${pendingTemplate === "empty" ? "is-danger" : "is-primary"}`}
                    onClick={() => {
                      onApplyTemplate(pendingTemplate);
                      setPendingTemplate(null);
                      setTemplateMenuOpen(false);
                    }}
                  >
                    {tr(lang, "Confirm", "Ya, Terapkan", "確定")}
                  </button>
                </div>
              </div>
            ) : (
              templates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  role="menuitem"
                  className={`sld-dropdown-item ${tpl.danger ? "is-danger" : ""}`}
                  onClick={() => {
                    if (totalNodesCount === 0 && tpl.id !== "empty") {
                      onApplyTemplate(tpl.id);
                      setTemplateMenuOpen(false);
                    } else {
                      setPendingTemplate(tpl.id);
                    }
                  }}
                >
                  <span>{tpl.label}</span>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    );
  }

  function renderToolSegmented() {
    return (
      <div
        className="sld-segmented"
        role="group"
        aria-label={tr(lang, "Editor tool mode", "Mode alat editor", "編集ツール")}
      >
        <button
          type="button"
          className={`sld-seg-btn ${toolMode === "select" ? "is-active" : ""}`}
          aria-pressed={toolMode === "select"}
          onClick={() => {
            onToolModeChange("select");
            onConnectSourceChange(null);
          }}
        >
          <IconCursor size={14} />
          <span>{tr(lang, "Select & Move", "Pilih & Geser", "選択・移動")}</span>
        </button>
        <button
          type="button"
          className={`sld-seg-btn ${toolMode === "connect" ? "is-active" : ""}`}
          aria-pressed={toolMode === "connect"}
          onClick={() => {
            onToolModeChange("connect");
            onConnectSourceChange(null);
          }}
        >
          <IconLink size={14} />
          <span>{tr(lang, "Connect Cable", "Sambung Kabel", "配線接続")}</span>
        </button>
      </div>
    );
  }

  function renderZoomPill(extraClass = "") {
    return (
      <div
        className={`sld-zoom-pill ${extraClass}`}
        role="group"
        aria-label={tr(lang, "Zoom controls", "Kontrol zoom", "ズーム操作")}
      >
        <button
          type="button"
          className="sld-pill-btn"
          onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.1).toFixed(2))))}
          aria-label={tr(lang, "Zoom out", "Perkecil", "縮小")}
          title={tr(lang, "Zoom out", "Perkecil", "縮小")}
        >
          <IconZoomOut size={15} />
        </button>
        <span className="zoom-readout tabular-nums" style={{ padding: "0 0.25rem", fontSize: "0.8125rem", fontWeight: 600 }}>
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          className="sld-pill-btn"
          onClick={() => setZoom((z) => Math.min(2.0, Number((z + 0.1).toFixed(2))))}
          aria-label={tr(lang, "Zoom in", "Perbesar", "拡大")}
          title={tr(lang, "Zoom in", "Perbesar", "拡大")}
        >
          <IconZoomIn size={15} />
        </button>
        <button
          type="button"
          className="sld-pill-btn"
          onClick={() => handleFitScreen(network, true)}
          aria-label={tr(lang, "Fit screen", "Pas Layar", "全体表示")}
        >
          <IconRotateCcw size={14} />
          <span>{tr(lang, "Fit", "Pas Layar", "全体")}</span>
        </button>
      </div>
    );
  }

  function renderUndoRedoButtons() {
    return (
      <div className="sld-toolbar-cluster" role="group" aria-label={tr(lang, "History", "Riwayat", "履歴")}>
        <button
          type="button"
          className="sld-pill-btn"
          disabled={!canUndo}
          onClick={onUndo}
          aria-label={tr(lang, "Undo (Ctrl+Z)", "Urungkan (Ctrl+Z)", "元に戻す (Ctrl+Z)")}
          title={tr(lang, "Undo (Ctrl+Z)", "Urungkan (Ctrl+Z)", "元に戻す (Ctrl+Z)")}
        >
          <IconRotateCcw size={14} />
          <span>{tr(lang, "Undo", "Undo", "戻す")}</span>
        </button>
        <button
          type="button"
          className="sld-pill-btn"
          disabled={!canRedo}
          onClick={onRedo}
          aria-label={tr(lang, "Redo (Ctrl+Y)", "Ulangi (Ctrl+Y)", "やり直す (Ctrl+Y)")}
          title={tr(lang, "Redo (Ctrl+Y)", "Ulangi (Ctrl+Y)", "やり直す (Ctrl+Y)")}
        >
          <IconChevronRight size={14} />
          <span>{tr(lang, "Redo", "Redo", "進む")}</span>
        </button>
      </div>
    );
  }

  function renderLabelDensityToggle(extraClass = "") {
    return (
      <div
        className={`sld-segmented ${extraClass}`}
        role="group"
        aria-label={tr(lang, "Cable label density", "Kepadatan label kabel", "ケーブル表示密度")}
      >
        <button
          type="button"
          className={`sld-seg-btn ${labelDensity === "compact" ? "is-active" : ""}`}
          aria-pressed={labelDensity === "compact"}
          onClick={() => setLabelDensity("compact")}
        >
          {tr(lang, "Compact Labels", "Label Ringkas", "簡潔ラベル")}
        </button>
        <button
          type="button"
          className={`sld-seg-btn ${labelDensity === "detailed" ? "is-active" : ""}`}
          aria-pressed={labelDensity === "detailed"}
          onClick={() => setLabelDensity("detailed")}
        >
          {tr(lang, "Full Technical Labels", "Label Teknis Lengkap", "詳細技術ラベル")}
        </button>
      </div>
    );
  }

  function renderExportDropdown() {
    const cleanName = stripRealDataTag(project.project.project_name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "renewablex";

    return (
      <div className="sld-dropdown-wrap">
        <button
          type="button"
          className="sld-pill-btn"
          aria-expanded={exportMenuOpen}
          aria-haspopup="menu"
          onClick={() => {
            setExportMenuOpen((v) => !v);
            setAddMenuOpen(false);
            setTemplateMenuOpen(false);
            setDiagnosticsOpen(false);
          }}
        >
          <IconDownload size={14} />
          <span>{tr(lang, "Export", "Ekspor", "出力")}</span>
          <IconChevronDown size={14} />
        </button>

        {exportMenuOpen && (
          <div className="sld-dropdown-menu sld-dropdown-menu--right" role="menu">
            <button
              type="button"
              role="menuitem"
              className="sld-dropdown-item"
              onClick={async () => {
                setExportMenuOpen(false);
                if (!svgRef.current) return;
                try {
                  await exportSldAsPng(svgRef.current, {
                    projectName: stripRealDataTag(project.project.project_name),
                    capacityLabel: totalGenerationLabel,
                    lang,
                    filenameBase: cleanName,
                  });
                  onNotify(
                    tr(lang, "High-resolution SLD PNG downloaded.", "Diagram SLD PNG resolusi tinggi diunduh.", "高解像度SLD PNGを出力しました。"),
                    "success",
                  );
                } catch {
                  onNotify(
                    tr(lang, "Failed to export PNG image.", "Gagal mengekspor gambar PNG.", "PNG出力に失敗しました。"),
                    "error",
                  );
                }
              }}
            >
              <span>{tr(lang, "Download SLD Diagram (High-Res PNG)", "Unduh Diagram SLD (PNG Resolusi Tinggi)", "SLD図面をダウンロード (高解像度PNG)")}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="sld-dropdown-item"
              onClick={() => {
                setExportMenuOpen(false);
                if (!svgRef.current) return;
                exportSldAsSvg(svgRef.current, {
                  projectName: stripRealDataTag(project.project.project_name),
                  capacityLabel: totalGenerationLabel,
                  lang,
                  filenameBase: cleanName,
                });
                onNotify(
                  tr(lang, "Vector SLD SVG downloaded.", "Diagram SLD vektor SVG diunduh.", "ベクタSLD SVGを出力しました。"),
                  "success",
                );
              }}
            >
              <span>{tr(lang, "Download SLD Diagram (Vector SVG)", "Unduh Diagram SLD (SVG Vektor)", "SLD図面をダウンロード (ベクタSVG)")}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="sld-dropdown-item"
              onClick={() => {
                setExportMenuOpen(false);
                exportBoqAsCsv(network, previewMap, lang, cleanName);
                onNotify(
                  tr(lang, "Equipment & cable BoQ CSV downloaded.", "Jadwal BoQ CSV diunduh.", "機器・ケーブル仕様CSVを出力しました。"),
                  "success",
                );
              }}
            >
              <span>{tr(lang, "Download Equipment & Cable BoQ (CSV)", "Unduh Jadwal Peralatan & Kabel / BoQ (CSV)", "機器・ケーブル仕様表 / BoQ (CSV)")}</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  function renderDiagnosticsPill() {
    const errors = validationResult?.validation.errors ?? [];
    const warnings = validationResult?.validation.warnings ?? [];
    const totalIssues = errors.length + warnings.length;
    const pillClass =
      errorCount > 0
        ? "summary-status-btn is-error"
        : warningCount > 0
          ? "summary-status-btn"
          : "chip chip-viable";

    const pillLabel =
      errorCount > 0 && warningCount > 0
        ? tr(lang, `${errorCount} Errors | ${warningCount} Warnings`, `${errorCount} Galat | ${warningCount} Peringatan`, `${errorCount} エラー | ${warningCount} 警告`)
        : errorCount > 0
          ? tr(lang, `${errorCount} Errors`, `${errorCount} Galat`, `${errorCount} エラー`)
          : warningCount > 0
            ? tr(lang, `${warningCount} Warnings`, `${warningCount} Peringatan`, `${warningCount} 警告`)
            : tr(lang, "0 Errors (Valid)", "0 Galat (Valid)", "0 エラー (正常)");

    return (
      <div className="sld-diagnostics-wrap">
        <button
          type="button"
          className={pillClass}
          style={{ minHeight: "34px", padding: "0.25rem 0.625rem", cursor: "pointer" }}
          aria-expanded={diagnosticsOpen}
          onClick={() => {
            setDiagnosticsOpen((v) => !v);
            setAddMenuOpen(false);
            setTemplateMenuOpen(false);
            setExportMenuOpen(false);
          }}
        >
          {pillLabel}
        </button>

        {diagnosticsOpen && (
          <div className="sld-diagnostics-popover" role="dialog" aria-label={tr(lang, "SLD Diagnostics", "Diagnostik SLD", "SLD診断")}>
            <div className="sld-diagnostics-header">
              <strong style={{ fontSize: "0.875rem", color: "var(--navytext)" }}>
                {tr(lang, "Electrical Diagnostics", "Diagnostik Kelistrikan", "電気系統診断")}
              </strong>
              {totalIssues > 0 && onAutoSizeAll && (
                <button
                  type="button"
                  className="sld-pill-btn is-primary"
                  style={{ minHeight: "32px", padding: "0.25rem 0.625rem", fontSize: "0.75rem" }}
                  onClick={() => {
                    onAutoSizeAll();
                    setDiagnosticsOpen(false);
                  }}
                >
                  <IconZap size={13} />
                  <span>{tr(lang, "Fix All to IEC Standard", "Perbaiki Semua Sesuai Standar IEC", "IEC規格で一括最適化")}</span>
                </button>
              )}
            </div>

            {totalIssues === 0 ? (
              <p className="note" style={{ margin: 0, color: "var(--success)", fontWeight: 600 }}>
                {tr(
                  lang,
                  "All transformers, cables, busbars, and protections meet IEC sizing limits.",
                  "Seluruh transformator, kabel, busbar, dan proteksi memenuhi batas standar IEC.",
                  "全ての変圧器・ケーブル・母線・保護装置がIEC規格を満たしています。",
                )}
              </p>
            ) : (
              <div>
                {errors.length > 0 && (
                  <div>
                    <div className="sld-diagnostics-group-title" style={{ color: "var(--errtext)" }}>
                      {tr(lang, "Critical (Blocks Simulation)", "Kritis (Memblokir Simulasi)", "重大 (計算不可)")}
                    </div>
                    {errors.map((err, idx) => (
                      <div key={`diag-err-${idx}`} className="sld-diagnostics-row">
                        <button
                          type="button"
                          className="sld-diagnostics-row-btn"
                          onClick={() => focusIssueTarget(err.target_type, err.target_id)}
                        >
                          <div style={{ fontWeight: 600 }}>{err.target_id}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>{err.message}</div>
                        </button>
                        {onAutoSizeTarget && (
                          <button
                            type="button"
                            className="sld-pill-btn is-primary"
                            style={{ minHeight: "30px", padding: "0.2rem 0.55rem", fontSize: "0.75rem" }}
                            onClick={() => {
                              onAutoSizeTarget(err.target_id);
                              setDiagnosticsOpen(false);
                            }}
                          >
                            {tr(lang, "Fix", "Perbaiki", "修正")}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {warnings.length > 0 && (
                  <div>
                    <div className="sld-diagnostics-group-title" style={{ color: "var(--warntext)" }}>
                      {tr(lang, "Design Margin Warnings", "Peringatan Margin Desain", "設計余裕の警告")}
                    </div>
                    {warnings.map((warn, idx) => (
                      <div key={`diag-warn-${idx}`} className="sld-diagnostics-row">
                        <button
                          type="button"
                          className="sld-diagnostics-row-btn"
                          onClick={() => focusIssueTarget(warn.target_type, warn.target_id)}
                        >
                          <div style={{ fontWeight: 600 }}>{warn.target_id}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>{warn.message}</div>
                        </button>
                        {onAutoSizeTarget && (
                          <button
                            type="button"
                            className="sld-pill-btn"
                            style={{ minHeight: "30px", padding: "0.2rem 0.55rem", fontSize: "0.75rem" }}
                            onClick={() => {
                              onAutoSizeTarget(warn.target_id);
                              setDiagnosticsOpen(false);
                            }}
                          >
                            {tr(lang, "Fix", "Perbaiki", "修正")}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  function renderLoadingBar(
    cx: number,
    cy: number,
    w: number,
    h: number,
    loadingPct: number,
  ) {
    const clamped = Math.max(0, Math.min(100, loadingPct));
    const barW = w - 24;
    const x = cx - w / 2 + 12;
    const y = cy + h / 2 - 8;
    const fill =
      loadingPct > 100
        ? "var(--errtext)"
        : loadingPct >= 85
          ? "var(--warntext)"
          : "var(--success)";
    return (
      <g pointerEvents="none">
        <rect x={x} y={y} width={barW} height={3.5} rx={1.75} fill="var(--border)" />
        <rect
          x={x}
          y={y}
          width={Math.max(clamped > 0 ? 4 : 0, (barW * clamped) / 100)}
          height={3.5}
          rx={1.75}
          fill={fill}
        />
      </g>
    );
  }

  function renderStatusBadge(
    cx: number,
    cy: number,
    w: number,
    h: number,
    status: "ok" | "warning" | "error",
    badgeText?: string,
  ) {
    const x = cx + w / 2 - 14;
    const y = cy - h / 2 + 14;
    const fill =
      status === "error"
        ? "var(--errtext)"
        : status === "warning"
          ? "var(--warntext)"
          : "var(--success)";
    return (
      <g pointerEvents="none">
        <circle cx={x} cy={y} r={7} fill={fill} />
        <text
          x={x}
          y={y + 3.5}
          textAnchor="middle"
          fontSize="9.5"
          fontWeight={700}
          fill="#ffffff"
        >
          {status === "error" ? "!" : status === "warning" ? "!" : "OK"}
        </text>
        {badgeText && (
          <text
            x={cx + w / 2 - 26}
            y={y + 3.5}
            textAnchor="end"
            fontSize="10"
            fontWeight={600}
            fill={fill}
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {badgeText}
          </text>
        )}
      </g>
    );
  }

  function renderPorts(nodeId: string, pos: NodeBox) {
    const ports: Array<{ key: string; px: number; py: number }> = [
      { key: "top", px: pos.cx, py: pos.cy - pos.h / 2 },
      { key: "bottom", px: pos.cx, py: pos.cy + pos.h / 2 },
      { key: "left", px: pos.cx - pos.w / 2, py: pos.cy },
      { key: "right", px: pos.cx + pos.w / 2, py: pos.cy },
    ];
    return ports.map((p) => (
      <circle
        key={`${nodeId}-port-${p.key}`}
        cx={p.px}
        cy={p.py}
        r={5.5}
        fill="var(--accent)"
        stroke="var(--surface)"
        strokeWidth={2}
        className="sld-port-dot"
        onPointerDown={(ev) => startPortWire(nodeId, p.px, p.py, ev)}
      />
    ));
  }

  const connectSourceName = useMemo(() => {
    if (!connectSourceId) return "";
    return (
      network.panels.find((p) => p.id === connectSourceId)?.name ??
      network.transformers.find((t) => t.id === connectSourceId)?.name ??
      network.source_nodes?.find((s) => s.id === connectSourceId)?.name ??
      connectSourceId
    );
  }, [connectSourceId, network]);

  const stageElement = (
    <div
      ref={stageRef}
      className={`sld-canvas-stage ${panState ? "is-panning" : ""} ${
        toolMode === "connect" ? "is-connect-mode" : ""
      }`}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      onWheel={handleWheel}
    >
      {toolMode === "connect" && (
        <div className="sld-connect-banner" role="status">
          <span>
            {connectSourceId
              ? tr(
                  lang,
                  `Select target node to connect from ${connectSourceName} (Esc to cancel)`,
                  `Pilih node tujuan dari ${connectSourceName} (Esc untuk batal)`,
                  `${connectSourceName} からの接続先を選択 (Escで中止)`,
                )
              : tr(
                  lang,
                  "Click source node then target node, or drag from any blue port",
                  "Klik node asal lalu node tujuan, atau tarik dari port biru",
                  "始点ノードと終点ノードを順にクリックするか青いポートをドラッグ",
                )}
          </span>
          <button
            type="button"
            className="sld-pill-btn"
            style={{ minHeight: "30px", padding: "0.125rem 0.5rem" }}
            onClick={() => {
              onToolModeChange("select");
              onConnectSourceChange(null);
            }}
          >
            {tr(lang, "Cancel", "Batal", "中止")}
          </button>
        </div>
      )}

      {totalNodesCount === 0 && (
        <div className="sld-empty-overlay">
          <div className="sld-empty-card">
            <h3>
              {tr(
                lang,
                "SLD Canvas is Empty",
                "Kanvas SLD Masih Kosong",
                "SLDキャンバスは空です",
              )}
            </h3>
            <p>
              {tr(
                lang,
                "Add panels, transformers, generators, and loads from the toolbar above, or start from an architecture template.",
                "Tambahkan panel, transformator, pembangkit, dan beban dari tombol Tambah Komponen di atas, atau mulai dari templat arsitektur.",
                "上のツールバーから盤・変圧器・発電・負荷を追加するか、テンプレートから開始してください。",
              )}
            </p>
            <div className="sld-empty-actions">
              <button
                type="button"
                className="sld-pill-btn is-primary"
                onClick={() => handleAddComponent("pv")}
              >
                <IconPlus size={14} />
                <span>{tr(lang, "Add Solar PV", "Tambah Solar PV", "太陽光PVを追加")}</span>
              </button>
              <button
                type="button"
                className="sld-pill-btn"
                onClick={() => onApplyTemplate("lv_simple")}
              >
                {tr(lang, "Load Simple LV", "Muat LV Sederhana", "低圧シンプルを読込")}
              </button>
              <button
                type="button"
                className="sld-pill-btn"
                onClick={() => onApplyTemplate("hybrid_20kv_full")}
              >
                {tr(lang, "Load Hybrid 20 kV", "Muat Hybrid 20 kV", "20 kVハイブリッドを読込")}
              </button>
            </div>
          </div>
        </div>
      )}

      <svg
        ref={svgRef}
        width="100%"
        height="100%"
        className="sld-canvas-svg"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" }}
        role="img"
        aria-label={tr(
          lang,
          "Interactive multi-voltage single line diagram canvas",
          "Kanvas diagram satu garis multi-tegangan interaktif",
          "対話型マルチ電圧単線結線図キャンバス",
        )}
      >
        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {/* 4 Pita Level Tegangan */}
          {swimlaneLabels.map((lane) => (
            <g key={lane.key} pointerEvents="none">
              <rect
                x={20}
                y={lane.y}
                width={swimlaneWidth}
                height={lane.h}
                rx={12}
                className="sld-swimlane-band"
              />
              <text x={36} y={lane.y + 22} className="sld-swimlane-title">
                {lane.label}
              </text>
            </g>
          ))}

          {/* Garis Kabel Feeder */}
          {network.cables.map((cable: CableFeederConfig, index: number) => {
            const srcPos = nodePositions[cable.source_id];
            const dstPos = nodePositions[cable.target_id];
            const route = routedEdges[cable.id];
            if (!srcPos || !dstPos || !route) return null;

            const pathD = pointsToSvgPath(route.points);
            const isSelected = selection?.kind === "cable" && selection.id === cable.id;
            const preview = previewMap.cables[cable.id];
            const backendStatus = issueStatusByTarget.get(cable.id);
            const status: "ok" | "warning" | "error" =
              backendStatus ?? preview?.status ?? "ok";

            const strokeColor =
              status === "error"
                ? "var(--errtext)"
                : status === "warning"
                  ? "var(--warntext)"
                  : cable.voltage_class === "12/20kV"
                    ? "var(--accent)"
                    : "var(--series-bess)";

            const codeLabel = `C${index + 1}`;
            const vdropLabel = preview ? `${preview.voltageDropPct.toFixed(1)}%` : "0.0%";
            const peakALabel = preview ? `${Math.round(preview.peakCurrentA)} A` : "0 A";
            const specLabel = `${cable.parallel_runs}x ${cable.cross_section_mm2} mm2`;
            const fullSpecText = `${codeLabel}: ${specLabel} · dV ${vdropLabel} · ${peakALabel}`;
            const pillText =
              labelDensity === "detailed"
                ? `${codeLabel} · ${specLabel} · dV ${vdropLabel} · ${peakALabel}`
                : status === "ok"
                  ? codeLabel
                  : `${codeLabel} !`;
            const pillW = Math.max(34, pillText.length * 6.3 + 14);

            return (
              <g
                key={cable.id}
                className={`sld-cable-edge ${isSelected ? "is-selected" : ""}`}
                role="button"
                tabIndex={0}
                aria-label={fullSpecText}
                onPointerDown={(ev) => ev.stopPropagation()}
                onClick={(ev) => {
                  ev.stopPropagation();
                  onSelect({ kind: "cable", id: cable.id });
                }}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    onSelect({ kind: "cable", id: cable.id });
                  }
                }}
              >
                <title>{`${cable.name} | ${fullSpecText}`}</title>
                <path
                  d={pathD}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={16}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {isSelected && (
                  <path
                    d={pathD}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth={7}
                    strokeOpacity={0.25}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}
                <path
                  d={pathD}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isSelected ? 3.5 : 2.5}
                  strokeDasharray={cable.bidirectional ? "6 4" : undefined}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <g transform={`translate(${route.pill[0]}, ${route.pill[1]})`}>
                  <rect
                    x={-pillW / 2}
                    y={-11}
                    width={pillW}
                    height={22}
                    rx={11}
                    fill="var(--surface)"
                    stroke={isSelected ? "var(--accent)" : strokeColor}
                    strokeWidth={isSelected ? 2 : 1.2}
                  />
                  <text
                    x={0}
                    y={3.5}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight={600}
                    fill={status === "ok" ? "var(--navytext)" : strokeColor}
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {pillText}
                  </text>
                  <g
                    className="sld-cable-delete-btn"
                    transform={`translate(${pillW / 2 + 10}, 0)`}
                    role="button"
                    tabIndex={0}
                    aria-label={tr(lang, `Remove cable ${codeLabel}`, `Hapus kabel ${codeLabel}`, `ケーブル ${codeLabel} を削除`)}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onChangeNetwork(deleteSldElement(network, { kind: "cable", id: cable.id }));
                      if (isSelected) onSelect(null);
                    }}
                    onKeyDown={(ev) => {
                      if (ev.key === "Enter" || ev.key === " ") {
                        ev.preventDefault();
                        ev.stopPropagation();
                        onChangeNetwork(deleteSldElement(network, { kind: "cable", id: cable.id }));
                        if (isSelected) onSelect(null);
                      }
                    }}
                  >
                    <circle r={9} fill="var(--errbg)" stroke="var(--errtext)" strokeWidth={1.2} />
                    <text
                      x={0}
                      y={3.5}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight={700}
                      fill="var(--errtext)"
                    >
                      x
                    </text>
                  </g>
                </g>
              </g>
            );
          })}

          {/* Pratinjau Tarik Kabel dari Port */}
          {wireDrag && (
            <line
              x1={wireDrag.startX}
              y1={wireDrag.startY}
              x2={wireDrag.currX}
              y2={wireDrag.currY}
              stroke="var(--accent)"
              strokeWidth={2.5}
              strokeDasharray="6 4"
              pointerEvents="none"
            />
          )}

          {/* Node Panel & Switchgear */}
          {network.panels.map((panel: PanelNodeConfig) => {
            const pos = nodePositions[panel.id];
            if (!pos) return null;
            const isSelected = selection?.kind === "panel" && selection.id === panel.id;
            const isWireTarget =
              wireDrag?.hoverTargetId === panel.id || connectSourceId === panel.id;
            const status = issueStatusByTarget.get(panel.id) ?? "ok";
            const isOutgoing = panel.id === network.main_outgoing_node_id;

            return (
              <g
                key={panel.id}
                className={`canvas-node sld-node-card ${isSelected ? "is-selected" : ""} ${
                  dragState?.nodeId === panel.id ? "is-dragging" : ""
                }`}
                role="button"
                tabIndex={0}
                aria-label={`${panel.name} (${formatVoltageShort(panel.voltage_v)})`}
                onPointerDown={(ev) => startNodeDrag(panel.id, pos, ev)}
                onClick={(ev) => {
                  if (dragState?.moved) return;
                  handleNodeClickOrDrop({ kind: "panel", id: panel.id }, ev);
                }}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    handleNodeClickOrDrop({ kind: "panel", id: panel.id }, ev);
                  }
                }}
              >
                <rect
                  x={pos.cx - pos.w / 2}
                  y={pos.cy - pos.h / 2}
                  width={pos.w}
                  height={pos.h}
                  rx={12}
                  fill="var(--surface)"
                  stroke={
                    isWireTarget || isSelected
                      ? "var(--accent)"
                      : status === "error"
                        ? "var(--errtext)"
                        : status === "warning"
                          ? "var(--warntext)"
                          : "var(--border)"
                  }
                  strokeWidth={isWireTarget || isSelected ? 2.5 : 1.2}
                />
                <rect
                  x={pos.cx - pos.w / 2}
                  y={pos.cy - pos.h / 2}
                  width={5}
                  height={pos.h}
                  rx={2.5}
                  fill={panel.category === "mv_switchgear" ? "var(--accent)" : "var(--series-bess)"}
                />
                <text x={pos.cx - pos.w / 2 + 14} y={pos.cy - 14} className="sld-node-title">
                  {panel.name.length > 23 ? `${panel.name.slice(0, 22)}...` : panel.name}
                </text>
                <text x={pos.cx - pos.w / 2 + 14} y={pos.cy + 6} className="sld-node-meta">
                  {`${formatVoltageShort(panel.voltage_v)} | ${panel.busbar_rating_a} A | ${panel.phases}`}
                </text>
                <text x={pos.cx - pos.w / 2 + 14} y={pos.cy + 24} className="sld-node-sub">
                  {isOutgoing
                    ? tr(lang, "Main Bus Outgoing", "Bus Keluaran Utama", "主出力母線")
                    : `${panel.incomer_breaker?.breaker_type ?? "Breaker"} ${panel.incomer_breaker?.trip_at ?? "-"} AT`}
                </text>
                {renderLoadingBar(pos.cx, pos.cy, pos.w, pos.h, previewMap.panelLoadingPct[panel.id] ?? 0)}
                {renderStatusBadge(pos.cx, pos.cy, pos.w, pos.h, status)}
                {renderPorts(panel.id, pos)}
              </g>
            );
          })}

          {/* Node Transformator */}
          {network.transformers.map((trafo: TransformerNodeConfig) => {
            const pos = nodePositions[trafo.id];
            if (!pos) return null;
            const isSelected = selection?.kind === "transformer" && selection.id === trafo.id;
            const isWireTarget =
              wireDrag?.hoverTargetId === trafo.id || connectSourceId === trafo.id;
            const preview = previewMap.transformers[trafo.id];
            const status = issueStatusByTarget.get(trafo.id) ?? preview?.status ?? "ok";
            const loadBadge = preview ? `${preview.loadingPct.toFixed(0)}%` : undefined;

            return (
              <g
                key={trafo.id}
                className={`canvas-node sld-node-card ${isSelected ? "is-selected" : ""} ${
                  dragState?.nodeId === trafo.id ? "is-dragging" : ""
                }`}
                role="button"
                tabIndex={0}
                aria-label={`${trafo.name} (${trafo.rating_kva} kVA)`}
                onPointerDown={(ev) => startNodeDrag(trafo.id, pos, ev)}
                onClick={(ev) => {
                  if (dragState?.moved) return;
                  handleNodeClickOrDrop({ kind: "transformer", id: trafo.id }, ev);
                }}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    handleNodeClickOrDrop({ kind: "transformer", id: trafo.id }, ev);
                  }
                }}
              >
                <rect
                  x={pos.cx - pos.w / 2}
                  y={pos.cy - pos.h / 2}
                  width={pos.w}
                  height={pos.h}
                  rx={12}
                  fill="var(--surface)"
                  stroke={
                    isWireTarget || isSelected
                      ? "var(--accent)"
                      : status === "error"
                        ? "var(--errtext)"
                        : status === "warning"
                          ? "var(--warntext)"
                          : "var(--border)"
                  }
                  strokeWidth={isWireTarget || isSelected ? 2.5 : 1.2}
                />
                <circle
                  cx={pos.cx - pos.w / 2 + 22}
                  cy={pos.cy - 4}
                  r={7}
                  fill="none"
                  stroke="var(--series-biomass)"
                  strokeWidth={1.8}
                />
                <circle
                  cx={pos.cx - pos.w / 2 + 22}
                  cy={pos.cy + 6}
                  r={7}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth={1.8}
                />
                <text x={pos.cx - pos.w / 2 + 38} y={pos.cy - 14} className="sld-node-title">
                  {trafo.name.length > 19 ? `${trafo.name.slice(0, 18)}...` : trafo.name}
                </text>
                <text x={pos.cx - pos.w / 2 + 38} y={pos.cy + 6} className="sld-node-meta">
                  {`${trafo.rating_kva} kVA | ${formatVoltageShort(trafo.primary_voltage_v)}/${formatVoltageShort(trafo.secondary_voltage_v)}`}
                </text>
                <text x={pos.cx - pos.w / 2 + 38} y={pos.cy + 24} className="sld-node-sub">
                  {`${trafo.vector_group ?? "Dyn11"} | ${trafo.cooling ?? "ONAN"}`}
                </text>
                {renderLoadingBar(pos.cx, pos.cy, pos.w, pos.h, preview?.loadingPct ?? 0)}
                {renderStatusBadge(pos.cx, pos.cy, pos.w, pos.h, status, loadBadge)}
                {renderPorts(trafo.id, pos)}
              </g>
            );
          })}

          {/* Node Pembangkit, Penyimpanan, Beban, & Grid */}
          {(network.source_nodes ?? []).map((unit: TerminalNodeConfig) => {
            const pos = nodePositions[unit.id];
            if (!pos) return null;
            const active = isSourceUnitActive(unit.kind, project);
            const isSelected = selection?.kind === "source" && selection.id === unit.id;
            const isWireTarget =
              wireDrag?.hoverTargetId === unit.id || connectSourceId === unit.id;
            const status = issueStatusByTarget.get(unit.id) ?? "ok";
            const accentColor = sourceAccentColor(unit.kind);

            return (
              <g
                key={unit.id}
                className={`canvas-node sld-node-card ${isSelected ? "is-selected" : ""} ${
                  dragState?.nodeId === unit.id ? "is-dragging" : ""
                }`}
                style={{ opacity: active ? 1 : 0.6 }}
                role="button"
                tabIndex={0}
                aria-label={`${unit.name} (${unit.kind.toUpperCase()})`}
                onPointerDown={(ev) => startNodeDrag(unit.id, pos, ev)}
                onClick={(ev) => {
                  if (dragState?.moved) return;
                  handleNodeClickOrDrop({ kind: "source", id: unit.id }, ev);
                }}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    handleNodeClickOrDrop({ kind: "source", id: unit.id }, ev);
                  }
                }}
              >
                <rect
                  x={pos.cx - pos.w / 2}
                  y={pos.cy - pos.h / 2}
                  width={pos.w}
                  height={pos.h}
                  rx={12}
                  fill="var(--surface)"
                  stroke={
                    isWireTarget || isSelected
                      ? "var(--accent)"
                      : status === "error"
                        ? "var(--errtext)"
                        : status === "warning"
                          ? "var(--warntext)"
                          : "var(--border)"
                  }
                  strokeWidth={isWireTarget || isSelected ? 2.5 : 1.2}
                />
                <rect
                  x={pos.cx - pos.w / 2}
                  y={pos.cy - pos.h / 2}
                  width={5}
                  height={pos.h}
                  rx={2.5}
                  fill={accentColor}
                />
                <ComponentSvgIcon
                  kind={unit.kind}
                  x={pos.cx - pos.w / 2 + 12}
                  y={pos.cy - 22}
                  size={16}
                  color={accentColor}
                />
                <text x={pos.cx - pos.w / 2 + 34} y={pos.cy - 10} className="sld-node-title">
                  {unit.name.length > 19 ? `${unit.name.slice(0, 18)}...` : unit.name}
                </text>
                <text x={pos.cx - pos.w / 2 + 14} y={pos.cy + 10} className="sld-node-meta">
                  {sourceSubtitle(unit, project, lang)}
                </text>
                <text x={pos.cx - pos.w / 2 + 14} y={pos.cy + 27} className="sld-node-sub">
                  {`${unit.kind.toUpperCase()} | ${
                    active
                      ? tr(lang, "Active", "Aktif", "有効")
                      : tr(lang, "Inactive", "Nonaktif", "無効")
                  }`}
                </text>
                {status !== "ok" && renderStatusBadge(pos.cx, pos.cy, pos.w, pos.h, status)}
                {renderPorts(unit.id, pos)}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );

  if (isFullscreen) {
    return (
      <div
        className="sld-fullscreen-shell"
        role="region"
        aria-label={tr(
          lang,
          "Fullscreen SLD editor",
          "Editor SLD layar penuh",
          "全画面SLDエディタ",
        )}
      >
        {/* Header Bar Tipis Permanen di Atas (52px) - Tidak Menutupi Kanvas */}
        <header className="sld-fullscreen-topbar" ref={toolbarRef}>
          <div className="sld-floating-meta">
            <span className="sld-floating-title">
              {stripRealDataTag(project.project.project_name)}
            </span>
            <span className="sld-floating-stat">{totalGenerationLabel}</span>
            {renderDiagnosticsPill()}
          </div>

          <div className="sld-toolbar-cluster">
            {renderToolSegmented()}
            {renderAddComponentDropdown()}
            {renderUndoRedoButtons()}
          </div>

          <div className="sld-toolbar-cluster">
            {onAutoSizeAll && (
              <button
                type="button"
                className="sld-pill-btn"
                onClick={onAutoSizeAll}
                title={tr(
                  lang,
                  "Auto-size transformers, cables, and switchgear to IEC standard",
                  "Sesuaikan ukuran trafo, kabel, dan panel otomatis sesuai standar IEC",
                  "IEC規格に基づき機器サイズを自動最適化",
                )}
              >
                <IconZap size={14} />
                <span>{tr(lang, "Auto-Size IEC", "Sesuaikan Ukuran Otomatis", "自動サイズ")}</span>
              </button>
            )}
            <button type="button" className="sld-pill-btn" onClick={handleAutoLayout}>
              <IconLayoutGrid size={14} />
              <span>{tr(lang, "Auto Layout", "Rapikan", "整列")}</span>
            </button>
            {renderTemplateDropdown()}
            {renderExportDropdown()}
            <button type="button" className="sld-pill-btn" onClick={onOpenBoq}>
              {tr(lang, "BoQ", "BoQ", "BoQ")}
            </button>
            <button
              type="button"
              className="sld-pill-btn is-primary"
              onClick={onToggleFullscreen}
            >
              <IconMinimize size={14} />
              <span>{tr(lang, "Exit (Esc)", "Keluar (Esc)", "終了 (Esc)")}</span>
            </button>
          </div>
        </header>

        {/* Area Kanvas Utama (flex: 1) */}
        <div className="sld-fullscreen-main">
          {stageElement}

          {/* Floating Bottom Zoom Pill */}
          {renderZoomPill("sld-floating-zoom")}

          {/* Floating Label Density Toggle */}
          {renderLabelDensityToggle("sld-floating-density")}

          {/* Tombol Buka Inspector ketika panel kanan ditutup */}
          {!inspectorOpen && (
            <button
              type="button"
              className="sld-pill-btn sld-inspector-toggle-handle"
              onClick={onToggleInspector}
              aria-label={tr(lang, "Open inspector panel", "Buka panel inspector", "インスペクタを開く")}
            >
              <IconChevronLeft size={15} />
              <IconPanelRight size={15} />
              <span>{tr(lang, "Open Panel", "Buka Panel", "パネルを開く")}</span>
            </button>
          )}

          {/* Collapsible Floating Slide-Over Inspector */}
          <aside
            className={`sld-floating-inspector ${inspectorOpen ? "" : "is-collapsed"}`}
            aria-hidden={!inspectorOpen}
          >
            <button
              type="button"
              className="sld-pill-btn sld-inspector-collapse-btn"
              onClick={onToggleInspector}
              aria-label={tr(lang, "Close inspector panel", "Tutup panel inspector", "インスペクタを閉じる")}
              title={tr(lang, "Close Panel", "Tutup Panel", "パネルを閉じる")}
            >
              <IconChevronRight size={15} />
            </button>
            <div className="sld-floating-inspector-scroll">{inspectorSlot}</div>
          </aside>
        </div>
      </div>
    );
  }

  return (
    <section
      className="sld-canvas-shell canvas-sticky-card"
      aria-label={tr(
        lang,
        "Detailed multi-voltage SLD canvas",
        "Kanvas SLD detail multi-tegangan",
        "詳細マルチ電圧SLDキャンバス",
      )}
    >
      {mismatchedCables.length > 0 && (
        <div className="state bad" role="alert" style={{ margin: "0 0 0.75rem" }}>
          <p style={{ margin: 0 }}>
            {tr(
              lang,
              `Detected ${mismatchedCables.length} cable(s) connecting mismatched voltage ports (${mismatchedCables.map((c) => c.name).join(", ")}). Please delete and reconnect them to matching voltage buses.`,
              `Terdeteksi ${mismatchedCables.length} kabel menghubungkan port beda tegangan (${mismatchedCables.map((c) => c.name).join(", ")}). Hapus dan sambungkan ulang ke bus bertegangan cocok.`,
              `異なる電圧ポート間のケーブル接続が ${mismatchedCables.length} 件検出されました。削除して適切な電圧バスに再接続してください。`,
            )}
          </p>
        </div>
      )}
      <div className="sld-normal-toolbar" ref={toolbarRef}>
        <div className="sld-toolbar-cluster">
          {renderToolSegmented()}
          {renderAddComponentDropdown()}
          {renderUndoRedoButtons()}
        </div>

        <div className="sld-toolbar-cluster">
          {onAutoSizeAll && (
            <button type="button" className="sld-pill-btn" onClick={onAutoSizeAll}>
              <IconZap size={14} />
              <span>{tr(lang, "Auto-Size IEC", "Sesuaikan Ukuran Otomatis", "自動サイズ")}</span>
            </button>
          )}
          <button type="button" className="sld-pill-btn" onClick={handleAutoLayout}>
            <IconLayoutGrid size={14} />
            <span>{tr(lang, "Auto Layout", "Rapikan", "整列")}</span>
          </button>
          {renderTemplateDropdown()}
          {renderExportDropdown()}
          <button
            type="button"
            className="sld-pill-btn is-primary"
            onClick={onToggleFullscreen}
            title={tr(lang, "Fullscreen Editor (F)", "Edit Layar Penuh (F)", "全画面編集 (F)")}
          >
            <IconMaximize size={14} />
            <span>{tr(lang, "Edit Fullscreen", "Edit Layar Penuh", "全画面で編集")}</span>
          </button>
        </div>
      </div>

      {stageElement}

      <div className="sld-normal-footer">
        {renderZoomPill()}
        {renderLabelDensityToggle()}
        <div className="sld-legend-bar">
          <span className="sld-legend-item">
            <i className="sld-swatch" style={{ background: "var(--accent)" }} />
            {tr(lang, "MV 20 kV", "MV 20 kV", "高圧 20 kV")}
          </span>
          <span className="sld-legend-item">
            <i className="sld-swatch" style={{ background: "var(--series-bess)" }} />
            {tr(lang, "LV Feeder", "Feeder LV", "低圧フィーダ")}
          </span>
          <span className="sld-legend-item">
            <i className="sld-swatch" style={{ background: "var(--warntext)" }} />
            {tr(lang, "Warning", "Peringatan", "警告")}
          </span>
          <span className="sld-legend-item">
            <i className="sld-swatch" style={{ background: "var(--errtext)" }} />
            {tr(lang, "Error", "Galat", "エラー")}
          </span>
        </div>
      </div>
    </section>
  );
}
