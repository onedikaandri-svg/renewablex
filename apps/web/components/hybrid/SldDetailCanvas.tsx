"use client";

import { useMemo, useState } from "react";
import { IconRotateCcw, IconZoomIn, IconZoomOut } from "@/components/Icons";
import type { NetworkPreviewMap } from "@/lib/electrical-preview";
import { formatNumber } from "@/lib/format";
import type {
  CableFeederConfig,
  ElectricalNetworkConfig,
  ElectricalValidateResponse,
  HybridProjectConfig,
  PanelNodeConfig,
  TransformerNodeConfig,
} from "@/lib/hybrid-types";
import { tr, usePreferences, type LangCode } from "@/lib/preferences";

export type SldSelection =
  | { kind: "component"; id: "pv" | "bess" | "biomass" | "diesel" | "load" | "grid" }
  | { kind: "panel"; id: string }
  | { kind: "transformer"; id: string }
  | { kind: "cable"; id: string };

interface NodePosition {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

const NODE_W = 208;
const NODE_H = 78;

const PRESET_POSITIONS: Record<string, NodePosition> = {
  // Pita 1: Zona MV 20 kV
  "mv-inc-pvbess": { cx: 185, cy: 98, w: NODE_W, h: NODE_H },
  "mv-bus-20kv": { cx: 445, cy: 98, w: NODE_W, h: NODE_H },
  "mv-inc-bio": { cx: 705, cy: 98, w: NODE_W, h: NODE_H },
  "mv-outgoing": { cx: 965, cy: 98, w: NODE_W, h: NODE_H },
  // Pita 2: Zona Transformator
  "trafo-isolasi-pv": { cx: 185, cy: 266, w: NODE_W, h: NODE_H },
  "trafo-stepup-pvbess": { cx: 445, cy: 266, w: NODE_W, h: NODE_H },
  "trafo-aux": { cx: 705, cy: 266, w: NODE_W, h: NODE_H },
  "trafo-stepup-bio": { cx: 965, cy: 266, w: NODE_W, h: NODE_H },
  // Pita 3: Zona Panel LV
  "lv-panel-1": { cx: 185, cy: 434, w: NODE_W, h: NODE_H },
  "lv-panel-2": { cx: 445, cy: 434, w: NODE_W, h: NODE_H },
  "aux-panel": { cx: 705, cy: 434, w: NODE_W, h: NODE_H },
  // Pita 4: Pembangkit & Penyimpanan
  pv: { cx: 185, cy: 602, w: NODE_W, h: NODE_H },
  bess: { cx: 445, cy: 602, w: NODE_W, h: NODE_H },
  diesel: { cx: 705, cy: 602, w: NODE_W, h: NODE_H },
  biomass: { cx: 965, cy: 602, w: NODE_W, h: NODE_H },
};

const PRESET_ROUTE_POINTS: Record<
  string,
  { points: Array<[number, number]>; pill: [number, number] }
> = {
  "cbl-pv-lv1": {
    points: [[185, 563], [185, 473]],
    pill: [185, 518],
  },
  "cbl-lv1-tiso": {
    points: [[185, 395], [185, 305]],
    pill: [185, 350],
  },
  "cbl-tiso-lv2": {
    points: [[289, 276], [315, 276], [315, 424], [341, 424]],
    pill: [315, 350],
  },
  "cbl-bess-lv2": {
    points: [[445, 563], [445, 473]],
    pill: [445, 518],
  },
  "cbl-lv2-tstep-pvbess": {
    points: [[445, 395], [445, 305]],
    pill: [445, 350],
  },
  "cbl-tstep-mvinc-pvbess": {
    points: [[341, 256], [315, 256], [315, 114], [289, 114]],
    pill: [315, 178],
  },
  "cbl-mvinc-pvbess-bus": {
    points: [[289, 82], [341, 82]],
    pill: [315, 62],
  },
  "cbl-lv2-taux": {
    points: [[549, 424], [575, 424], [575, 266], [601, 266]],
    pill: [575, 350],
  },
  "cbl-taux-auxpanel": {
    points: [[705, 305], [705, 395]],
    pill: [705, 350],
  },
  "cbl-diesel-auxpanel": {
    points: [[705, 563], [705, 473]],
    pill: [705, 518],
  },
  "cbl-bio-tstep": {
    points: [[965, 563], [965, 305]],
    pill: [965, 434],
  },
  "cbl-tstep-bio-mvinc": {
    points: [[861, 266], [835, 266], [835, 114], [809, 114]],
    pill: [835, 178],
  },
  "cbl-mvinc-bio-bus": {
    points: [[601, 98], [549, 98]],
    pill: [575, 118],
  },
  "cbl-mvbus-mvout": {
    points: [[445, 59], [445, 36], [965, 36], [965, 59]],
    pill: [705, 36],
  },
};

function buildFallbackRoute(
  src: NodePosition,
  dst: NodePosition,
): { points: Array<[number, number]>; pill: [number, number] } {
  const midX = (src.cx + dst.cx) / 2;
  const midY = (src.cy + dst.cy) / 2;
  if (Math.abs(src.cx - dst.cx) < 10) {
    const sy = src.cy > dst.cy ? src.cy - src.h / 2 : src.cy + src.h / 2;
    const dy = dst.cy > src.cy ? dst.cy - dst.h / 2 : dst.cy + dst.h / 2;
    return {
      points: [[src.cx, sy], [dst.cx, dy]],
      pill: [src.cx, (sy + dy) / 2],
    };
  }
  if (Math.abs(src.cy - dst.cy) < 10) {
    const sx = src.cx < dst.cx ? src.cx + src.w / 2 : src.cx - src.w / 2;
    const dx = dst.cx > src.cx ? dst.cx - dst.w / 2 : dst.cx + dst.w / 2;
    return {
      points: [[sx, src.cy], [dx, dst.cy]],
      pill: [(sx + dx) / 2, src.cy],
    };
  }
  return {
    points: [[src.cx, src.cy], [midX, src.cy], [midX, dst.cy], [dst.cx, dst.cy]],
    pill: [midX, midY],
  };
}

function pointsToSvgPath(pts: Array<[number, number]>): string {
  return pts.map((p, idx) => `${idx === 0 ? "M" : "L"} ${p[0]} ${p[1]}`).join(" ");
}

function formatVoltageShort(v: number): string {
  if (v >= 1000) return `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)} kV`;
  return `${v} V`;
}

function isComponentActive(
  compId: "pv" | "bess" | "biomass" | "diesel",
  project: HybridProjectConfig,
): boolean {
  switch (compId) {
    case "pv":
      return project.components.pv.enabled;
    case "bess":
      return project.components.bess.enabled;
    case "biomass":
      return project.components.biomass.enabled;
    case "diesel":
      return Boolean(project.components.diesel?.enabled);
  }
}

function componentTitle(compId: "pv" | "bess" | "biomass" | "diesel", lang: LangCode): string {
  switch (compId) {
    case "pv":
      return "Solar PV";
    case "bess":
      return tr(lang, "BESS Storage", "BESS (Baterai)", "蓄電池 (BESS)");
    case "biomass":
      return tr(lang, "Biomass Plant", "Biomass Plant", "バイオマス");
    case "diesel":
      return tr(lang, "Diesel Generator", "Diesel Generator", "ディーゼル発電");
  }
}

function componentMetric(
  compId: "pv" | "bess" | "biomass" | "diesel",
  project: HybridProjectConfig,
  lang: LangCode,
): string {
  const { pv, bess, biomass, diesel } = project.components;
  switch (compId) {
    case "pv":
      return `${formatNumber(pv.capacity_kwp, lang, 0)} kWp | Inv ${formatNumber(pv.inverter_ac_kw, lang, 0)} kW`;
    case "bess":
      return bess.enabled
        ? `${formatNumber(bess.nominal_capacity_kwh, lang, 0)} kWh | ${formatNumber(bess.max_discharge_kw, lang, 0)} kW`
        : tr(lang, "Inactive", "Nonaktif", "無効");
    case "biomass":
      return biomass.enabled
        ? `${formatNumber(biomass.rated_capacity_kw, lang, 0)} kW`
        : tr(lang, "Inactive", "Nonaktif", "無効");
    case "diesel":
      return diesel?.enabled
        ? `${formatNumber(diesel.rated_capacity_kw, lang, 0)} kW`
        : tr(lang, "Inactive", "Nonaktif", "無効");
  }
}

export default function SldDetailCanvas({
  project,
  network,
  selection,
  validationResult,
  previewMap,
  hasModifiedPreset,
  onSelect,
  onApplyPreset,
  onOpenBoq,
}: {
  project: HybridProjectConfig;
  network: ElectricalNetworkConfig;
  selection: SldSelection;
  validationResult: ElectricalValidateResponse | null;
  previewMap: NetworkPreviewMap;
  hasModifiedPreset: boolean;
  onSelect: (sel: SldSelection) => void;
  onApplyPreset: () => void;
  onOpenBoq: () => void;
}) {
  const { lang } = usePreferences();
  const [zoom, setZoom] = useState(1);
  const [confirmPreset, setConfirmPreset] = useState(false);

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

  const nodePositions = useMemo(() => {
    const pos: Record<string, NodePosition> = { ...PRESET_POSITIONS };
    let mvCol = 0;
    let trCol = 0;
    let lvCol = 0;
    for (const p of network.panels) {
      if (!pos[p.id]) {
        const y = p.category === "mv_switchgear" ? 98 : 434;
        const col = p.category === "mv_switchgear" ? mvCol++ : lvCol++;
        pos[p.id] = { cx: 185 + (col % 4) * 260, cy: y, w: NODE_W, h: NODE_H };
      }
    }
    for (const t of network.transformers) {
      if (!pos[t.id]) {
        const col = trCol++;
        pos[t.id] = { cx: 185 + (col % 4) * 260, cy: 266, w: NODE_W, h: NODE_H };
      }
    }
    return pos;
  }, [network]);

  const swimlanes: Array<{ label: string; y: number; h: number }> = [
    {
      label: tr(lang, "MV 20 kV Zone", "Zona MV 20 kV", "高圧 20 kV ゾーン"),
      y: 16,
      h: 148,
    },
    {
      label: tr(lang, "Transformer Zone", "Zona Transformator", "変圧器ゾーン"),
      y: 184,
      h: 148,
    },
    {
      label: tr(lang, "LV Panel Zone", "Zona Panel LV", "低圧盤ゾーン"),
      y: 352,
      h: 148,
    },
    {
      label: tr(lang, "Generation & Storage", "Pembangkit & Penyimpanan", "発電・蓄電設備"),
      y: 520,
      h: 148,
    },
  ];

  function handlePresetClick() {
    if (hasModifiedPreset && !confirmPreset) {
      setConfirmPreset(true);
      return;
    }
    setConfirmPreset(false);
    onApplyPreset();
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

  return (
    <section
      className="card canvas-sticky-card"
      aria-label={tr(
        lang,
        "Detailed multi-voltage SLD canvas",
        "Kanvas SLD detail multi-tegangan",
        "詳細マルチ電圧SLDキャンバス",
      )}
    >
      <div className="canvas-toolbar">
        <div className="canvas-toolbar-group" role="group" aria-label={tr(lang, "Zoom controls", "Kontrol zoom", "ズーム操作")}>
          <button
            type="button"
            className="btn-secondary btn-compact"
            onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.1).toFixed(2))))}
            aria-label={tr(lang, "Zoom out", "Perkecil", "縮小")}
            title={tr(lang, "Zoom out", "Perkecil", "縮小")}
          >
            <IconZoomOut size={15} />
          </button>
          <span className="zoom-readout" style={{ fontVariantNumeric: "tabular-nums" }}>
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className="btn-secondary btn-compact"
            onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.1).toFixed(2))))}
            aria-label={tr(lang, "Zoom in", "Perbesar", "拡大")}
            title={tr(lang, "Zoom in", "Perbesar", "拡大")}
          >
            <IconZoomIn size={15} />
          </button>
          <button
            type="button"
            className="btn-secondary btn-compact"
            onClick={() => setZoom(1)}
            aria-label={tr(lang, "Fit screen", "Pas layar", "画面に合わせる")}
          >
            <IconRotateCcw size={14} />
            <span>{tr(lang, "Fit", "Pas Layar", "全体表示")}</span>
          </button>
        </div>

        <div className="canvas-toolbar-group">
          {confirmPreset ? (
            <div className="sld-confirm-inline" role="alert">
              <span>{tr(lang, "Replace current edits?", "Timpa perubahan saat ini?", "現在の編集を上書きしますか？")}</span>
              <button type="button" className="btn-primary btn-compact" onClick={handlePresetClick}>
                {tr(lang, "Confirm", "Ya, Terapkan", "確定")}
              </button>
              <button
                type="button"
                className="btn-secondary btn-compact"
                onClick={() => setConfirmPreset(false)}
              >
                {tr(lang, "Cancel", "Batal", "キャンセル")}
              </button>
            </div>
          ) : (
            <button type="button" className="btn-secondary btn-compact" onClick={handlePresetClick}>
              {tr(
                lang,
                "Apply 20 kV Hybrid Template",
                "Terapkan Templat Hybrid 20 kV",
                "20 kV ハイブリッドテンプレート適用",
              )}
            </button>
          )}
          <button type="button" className="btn-primary btn-compact" onClick={onOpenBoq}>
            {tr(
              lang,
              "Equipment & Cable Schedule (BoQ)",
              "Jadwal Peralatan & Kabel (BoQ)",
              "機器・ケーブル一覧 (BoQ)",
            )}
          </button>
        </div>
      </div>

      <div className="canvas-stage sld-canvas-stage">
        <svg
          viewBox="0 0 1100 688"
          className="canvas-svg sld-canvas-svg"
          style={{
            transform: `scale(${zoom})`,
            transformOrigin: "top left",
            minWidth: zoom > 1 ? `${Math.round(zoom * 100)}%` : undefined,
          }}
          role="img"
          aria-label={tr(
            lang,
            "Multi-voltage single line diagram with 4 swimlane layers",
            "Diagram satu garis multi-tegangan dengan 4 pita swimlane",
            "4層スイムレーンのマルチ電圧単線結線図",
          )}
        >
          {/* Latar 4 pita swimlane */}
          {swimlanes.map((lane) => (
            <g key={lane.label}>
              <rect
                x={12}
                y={lane.y}
                width={1076}
                height={lane.h}
                rx={8}
                className="sld-swimlane-band"
              />
              <text x={24} y={lane.y + 20} className="sld-swimlane-title">
                {lane.label}
              </text>
            </g>
          ))}

          {/* Garis kabel feeder interaktif */}
          {network.cables.map((cable: CableFeederConfig, index: number) => {
            const srcPos = nodePositions[cable.source_id];
            const dstPos = nodePositions[cable.target_id];
            if (!srcPos || !dstPos) return null;

            const route = PRESET_ROUTE_POINTS[cable.id] ?? buildFallbackRoute(srcPos, dstPos);
            const pathD = pointsToSvgPath(route.points);
            const isSelected = selection.kind === "cable" && selection.id === cable.id;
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
            const vdropLabel = preview ? `${preview.voltageDropPct.toFixed(1)}%` : "";
            const pillText = vdropLabel ? `${codeLabel} ${vdropLabel}` : codeLabel;
            const pillW = pillText.length * 6.5 + 14;

            return (
              <g
                key={cable.id}
                className={`sld-cable-edge ${isSelected ? "is-selected" : ""}`}
                role="button"
                tabIndex={0}
                aria-label={`${codeLabel}: ${cable.name}`}
                onClick={() => onSelect({ kind: "cable", id: cable.id })}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    onSelect({ kind: "cable", id: cable.id });
                  }
                }}
              >
                {/* Area klik lebar 16px agar mudah dipilih */}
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
                    strokeOpacity={0.28}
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
                {/* Pill kode kabel */}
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
                </g>
              </g>
            );
          })}

          {/* Node Panel & Switchgear (Pita 1 & Pita 3) */}
          {network.panels.map((panel: PanelNodeConfig) => {
            const pos = nodePositions[panel.id];
            if (!pos) return null;
            const isSelected = selection.kind === "panel" && selection.id === panel.id;
            const status = issueStatusByTarget.get(panel.id) ?? "ok";
            const isOutgoing = panel.id === network.main_outgoing_node_id;

            return (
              <g
                key={panel.id}
                className={`canvas-node sld-node-card ${isSelected ? "is-selected" : ""}`}
                role="button"
                tabIndex={0}
                aria-label={`${panel.name} (${formatVoltageShort(panel.voltage_v)})`}
                onClick={() => onSelect({ kind: "panel", id: panel.id })}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    onSelect({ kind: "panel", id: panel.id });
                  }
                }}
              >
                <rect
                  x={pos.cx - pos.w / 2}
                  y={pos.cy - pos.h / 2}
                  width={pos.w}
                  height={pos.h}
                  rx={6}
                  fill="var(--surface)"
                  stroke={
                    isSelected
                      ? "var(--accent)"
                      : status === "error"
                        ? "var(--errtext)"
                        : status === "warning"
                          ? "var(--warntext)"
                          : "var(--border)"
                  }
                  strokeWidth={isSelected ? 2.5 : 1.5}
                />
                <rect
                  x={pos.cx - pos.w / 2}
                  y={pos.cy - pos.h / 2}
                  width={5}
                  height={pos.h}
                  rx={2}
                  fill={panel.category === "mv_switchgear" ? "var(--accent)" : "var(--series-bess)"}
                />
                <text x={pos.cx - pos.w / 2 + 14} y={pos.cy - 14} className="sld-node-title">
                  {panel.name.length > 24 ? `${panel.name.slice(0, 23)}...` : panel.name}
                </text>
                <text x={pos.cx - pos.w / 2 + 14} y={pos.cy + 6} className="sld-node-meta">
                  {`${formatVoltageShort(panel.voltage_v)} | ${panel.busbar_rating_a} A | ${panel.phases}`}
                </text>
                <text x={pos.cx - pos.w / 2 + 14} y={pos.cy + 24} className="sld-node-sub">
                  {isOutgoing
                    ? tr(lang, "Main Bus -> Load & Grid", "Bus Utama -> Beban & Grid", "主母線 -> 負荷・系統")
                    : `${panel.incomer_breaker?.breaker_type ?? "Breaker"} ${panel.incomer_breaker?.trip_at ?? "-"} AT`}
                </text>
                {renderStatusBadge(pos.cx, pos.cy, pos.w, pos.h, status)}
              </g>
            );
          })}

          {/* Node Transformator (Pita 2) */}
          {network.transformers.map((trafo: TransformerNodeConfig) => {
            const pos = nodePositions[trafo.id];
            if (!pos) return null;
            const isSelected = selection.kind === "transformer" && selection.id === trafo.id;
            const preview = previewMap.transformers[trafo.id];
            const status = issueStatusByTarget.get(trafo.id) ?? preview?.status ?? "ok";
            const loadBadge = preview ? `${preview.loadingPct.toFixed(0)}%` : undefined;

            return (
              <g
                key={trafo.id}
                className={`canvas-node sld-node-card ${isSelected ? "is-selected" : ""}`}
                role="button"
                tabIndex={0}
                aria-label={`${trafo.name} (${trafo.rating_kva} kVA)`}
                onClick={() => onSelect({ kind: "transformer", id: trafo.id })}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    onSelect({ kind: "transformer", id: trafo.id });
                  }
                }}
              >
                <rect
                  x={pos.cx - pos.w / 2}
                  y={pos.cy - pos.h / 2}
                  width={pos.w}
                  height={pos.h}
                  rx={6}
                  fill="var(--surface)"
                  stroke={
                    isSelected
                      ? "var(--accent)"
                      : status === "error"
                        ? "var(--errtext)"
                        : status === "warning"
                          ? "var(--warntext)"
                          : "var(--border)"
                  }
                  strokeWidth={isSelected ? 2.5 : 1.5}
                />
                {/* Simbol dua belitan trafo mini */}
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
                  {trafo.name.length > 20 ? `${trafo.name.slice(0, 19)}...` : trafo.name}
                </text>
                <text x={pos.cx - pos.w / 2 + 38} y={pos.cy + 6} className="sld-node-meta">
                  {`${trafo.rating_kva} kVA | ${formatVoltageShort(trafo.primary_voltage_v)}/${formatVoltageShort(trafo.secondary_voltage_v)}`}
                </text>
                <text x={pos.cx - pos.w / 2 + 38} y={pos.cy + 24} className="sld-node-sub">
                  {`${trafo.vector_group ?? "Dyn11"} | ${trafo.cooling ?? "ONAN"}`}
                </text>
                {renderStatusBadge(pos.cx, pos.cy, pos.w, pos.h, status, loadBadge)}
              </g>
            );
          })}

          {/* Node Pembangkit & Penyimpanan (Pita 4) */}
          {(["pv", "bess", "diesel", "biomass"] as const).map((compId) => {
            const pos = PRESET_POSITIONS[compId];
            if (!pos) return null;
            const active = isComponentActive(compId, project);
            const isSelected = selection.kind === "component" && selection.id === compId;
            const colorMap = {
              pv: "var(--series-pv)",
              bess: "var(--series-bess)",
              diesel: "var(--series-diesel)",
              biomass: "var(--series-biomass)",
            };

            return (
              <g
                key={compId}
                className={`canvas-node sld-node-card ${isSelected ? "is-selected" : ""}`}
                style={{ opacity: active ? 1 : 0.6 }}
                role="button"
                tabIndex={0}
                aria-label={componentTitle(compId, lang)}
                onClick={() => onSelect({ kind: "component", id: compId })}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") {
                    ev.preventDefault();
                    onSelect({ kind: "component", id: compId });
                  }
                }}
              >
                <rect
                  x={pos.cx - pos.w / 2}
                  y={pos.cy - pos.h / 2}
                  width={pos.w}
                  height={pos.h}
                  rx={6}
                  fill="var(--surface)"
                  stroke={isSelected ? "var(--accent)" : "var(--border)"}
                  strokeWidth={isSelected ? 2.5 : 1.5}
                />
                <rect
                  x={pos.cx - pos.w / 2}
                  y={pos.cy - pos.h / 2}
                  width={5}
                  height={pos.h}
                  rx={2}
                  fill={colorMap[compId]}
                />
                <text x={pos.cx - pos.w / 2 + 14} y={pos.cy - 12} className="sld-node-title">
                  {componentTitle(compId, lang)}
                </text>
                <text x={pos.cx - pos.w / 2 + 14} y={pos.cy + 10} className="sld-node-meta">
                  {componentMetric(compId, project, lang)}
                </text>
                <text x={pos.cx - pos.w / 2 + 14} y={pos.cy + 26} className="sld-node-sub">
                  {active
                    ? tr(lang, "Click to configure unit", "Klik untuk atur parameter", "クリックして設定")
                    : tr(lang, "Inactive (click to enable)", "Nonaktif (klik untuk aktifkan)", "無効 (クリックで有効化)")}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="sld-legend-bar">
        <span className="sld-legend-item">
          <i className="sld-swatch" style={{ background: "var(--accent)" }} />
          {tr(lang, "MV 20 kV Feeder", "Feeder MV 20 kV", "20 kV 高圧フィーダ")}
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
          {tr(lang, "Overload / Error", "Overload / Galat", "過負荷 / エラー")}
        </span>
      </div>
    </section>
  );
}
