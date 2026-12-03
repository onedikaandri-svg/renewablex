"use client";

import { useMemo, useRef, useState } from "react";
import { IconDownload } from "@/components/Icons";
import {
  formatAuditEnergyValue,
  getAuditNodeLabel,
  type AuditDisplayUnit,
} from "@/lib/energy-audit-utils";
import { downloadFile } from "@/lib/format";
import type { EnergyAuditReport } from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";

interface SankeyBox {
  id: string;
  label: string;
  x: number;
  y: number;
  h: number;
  color: string;
  totalKwh: number;
}

interface SankeyRibbon {
  key: string;
  sourceLabel: string;
  targetLabel: string;
  valueKwh: number;
  sharePct: number;
  path: string;
  color: string;
}

function nodeColor(id: string): string {
  switch (id) {
    case "pv_potential":
      return "var(--series-pv)";
    case "biomass":
      return "var(--series-biomass)";
    case "diesel":
      return "var(--series-diesel)";
    case "bess_discharge":
    case "bess_charge":
      return "var(--series-bess)";
    case "grid_import":
    case "grid_export":
      return "var(--series-grid)";
    case "pv_curtailed":
    case "system_losses":
      return "var(--series-unmet)";
    case "load_served":
      return "var(--series-load)";
    default:
      return "var(--accent)";
  }
}

export default function AuditSankeySvg({
  sankey,
  unit,
  denominatorKwh,
  projectSlug,
}: {
  sankey: EnergyAuditReport["sankey"];
  unit: AuditDisplayUnit;
  denominatorKwh: number;
  projectSlug: string;
}) {
  const { lang } = usePreferences();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const layout = useMemo(() => {
    const width = 640;
    const height = 340;
    const nodeW = 16;
    const padY = 24;
    const gapY = 14;

    const nodeMap = new Map(sankey.nodes.map((n) => [n.id, n]));
    const leftIds = ["pv_potential", "biomass", "diesel", "bess_discharge", "grid_import"].filter((id) =>
      nodeMap.has(id),
    );
    const rightIds = ["load_served", "bess_charge", "grid_export", "pv_curtailed", "system_losses"].filter((id) =>
      nodeMap.has(id),
    );

    const busNode = nodeMap.get("ac_bus");
    const leftTotal = leftIds.reduce((acc, id) => acc + (nodeMap.get(id)?.total_kwh ?? 0), 0);
    const rightTotal = rightIds.reduce((acc, id) => acc + (nodeMap.get(id)?.total_kwh ?? 0), 0);
    const maxColTotal = Math.max(leftTotal, rightTotal, busNode?.total_kwh ?? 1, 1);

    const usableH = height - padY * 2;
    const placeColumn = (ids: string[], x: number): Map<string, SankeyBox> => {
      const boxes = new Map<string, SankeyBox>();
      const totalGap = Math.max(0, ids.length - 1) * gapY;
      const scaleH = Math.max(usableH - totalGap, 80);
      let curY = padY;
      for (const id of ids) {
        const nd = nodeMap.get(id)!;
        const h = Math.max((nd.total_kwh / maxColTotal) * scaleH, 16);
        boxes.set(id, {
          id,
          label: getAuditNodeLabel(id, lang),
          x,
          y: curY,
          h,
          color: nodeColor(id),
          totalKwh: nd.total_kwh,
        });
        curY += h + gapY;
      }
      return boxes;
    };

    const leftBoxes = placeColumn(leftIds, 24);
    const rightBoxes = placeColumn(rightIds, width - 24 - nodeW);
    const busH = Math.max(((busNode?.total_kwh ?? maxColTotal) / maxColTotal) * (usableH - 40), 48);
    const busBox: SankeyBox = {
      id: "ac_bus",
      label: getAuditNodeLabel("ac_bus", lang),
      x: Math.round(width / 2 - nodeW / 2),
      y: Math.round((height - busH) / 2),
      h: busH,
      color: "var(--accent)",
      totalKwh: busNode?.total_kwh ?? maxColTotal,
    };

    const allBoxes: SankeyBox[] = [...leftBoxes.values(), busBox, ...rightBoxes.values()];
    const boxLookup = new Map(allBoxes.map((b) => [b.id, b]));
    const outOffset = new Map<string, number>();
    const inOffset = new Map<string, number>();

    const ribbons: SankeyRibbon[] = [];
    for (const link of sankey.links) {
      const src = boxLookup.get(link.source);
      const tgt = boxLookup.get(link.target);
      if (!src || !tgt) continue;

      const srcOutH = Math.max((link.value_kwh / Math.max(src.totalKwh, 1)) * src.h, 3);
      const tgtInH = Math.max((link.value_kwh / Math.max(tgt.totalKwh, 1)) * tgt.h, 3);
      const y0Top = src.y + (outOffset.get(src.id) ?? 0);
      const y1Top = tgt.y + (inOffset.get(tgt.id) ?? 0);
      outOffset.set(src.id, (outOffset.get(src.id) ?? 0) + srcOutH);
      inOffset.set(tgt.id, (inOffset.get(tgt.id) ?? 0) + tgtInH);

      const x0 = src.x + nodeW;
      const x1 = tgt.x;
      const cx = (x0 + x1) / 2;
      const y0Bot = y0Top + srcOutH;
      const y1Bot = y1Top + tgtInH;

      const path = `M ${x0} ${y0Top} C ${cx} ${y0Top}, ${cx} ${y1Top}, ${x1} ${y1Top} L ${x1} ${y1Bot} C ${cx} ${y1Bot}, ${cx} ${y0Bot}, ${x0} ${y0Bot} Z`;
      ribbons.push({
        key: `${link.source}->${link.target}`,
        sourceLabel: src.label,
        targetLabel: tgt.label,
        valueKwh: link.value_kwh,
        sharePct: link.share_pct,
        path,
        color: link.target === "pv_curtailed" || link.target === "system_losses" ? "var(--series-unmet)" : src.color,
      });
    }

    return { width, height, nodeW, allBoxes, ribbons };
  }, [sankey, lang]);

  const activeRibbon = layout.ribbons.find((r) => r.key === hoveredKey) ?? null;

  function handleSaveSvg() {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const raw = serializer.serializeToString(svgRef.current);
    downloadFile(raw, `${projectSlug}-sankey-audit.svg`, "image/svg+xml;charset=utf-8");
  }

  return (
    <div className="chart-card" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <div className="chart-head" style={{ flexWrap: "wrap", gap: "8px" }}>
        <div>
          <h3 style={{ margin: 0 }}>
            {tr(lang, "Energy Flow Diagram (Sankey)", "Diagram Aliran Energi (Sankey)", "エネルギーフロー図 (サンキー)")}
          </h3>
          <p style={{ margin: "2px 0 0", fontSize: "0.8rem", color: "var(--muted)" }}>
            {tr(
              lang,
              "Primary potential to AC bus and final disposition.",
              "Potensi primer menuju bus AC hingga disposisi akhir.",
              "一次ポテンシャルからACバス、最終配分までの流れ。",
            )}
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={handleSaveSvg}
          style={{ minHeight: "36px", display: "inline-flex", alignItems: "center", gap: "6px" }}
        >
          <IconDownload size={14} />
          {tr(lang, "Save SVG", "Simpan SVG", "SVG保存")}
        </button>
      </div>

      <div style={{ width: "100%", overflowX: "auto" }}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          role="img"
          aria-label={tr(lang, "Energy flow Sankey diagram", "Diagram Sankey aliran energi", "エネルギーフロー図")}
          style={{ width: "100%", minWidth: "340px", height: "auto", display: "block" }}
        >
          {layout.ribbons.map((rb) => {
            const isActive = hoveredKey === rb.key;
            return (
              <path
                key={rb.key}
                d={rb.path}
                fill={rb.color}
                fillOpacity={hoveredKey === null ? 0.35 : isActive ? 0.72 : 0.16}
                stroke={isActive ? rb.color : "none"}
                strokeWidth={isActive ? 1.5 : 0}
                tabIndex={0}
                role="button"
                aria-label={`${rb.sourceLabel} ke ${rb.targetLabel}: ${formatAuditEnergyValue(rb.valueKwh, unit, denominatorKwh, lang)} (${rb.sharePct.toFixed(1)}%)`}
                onMouseEnter={() => setHoveredKey(rb.key)}
                onMouseLeave={() => setHoveredKey(null)}
                onFocus={() => setHoveredKey(rb.key)}
                onBlur={() => setHoveredKey(null)}
                style={{ cursor: "pointer", transition: "fill-opacity 120ms ease" }}
              />
            );
          })}

          {layout.allBoxes.map((box) => {
            const isLeft = box.x < 100;
            const isCenter = box.id === "ac_bus";
            const labelX = isCenter ? box.x + layout.nodeW / 2 : isLeft ? box.x + layout.nodeW + 8 : box.x - 8;
            const anchor = isCenter ? "middle" : isLeft ? "start" : "end";
            const labelY = isCenter ? box.y - 8 : box.y + box.h / 2 + 4;
            return (
              <g key={box.id}>
                <rect
                  x={box.x}
                  y={box.y}
                  width={layout.nodeW}
                  height={box.h}
                  rx={3}
                  fill={box.color}
                />
                <text
                  x={labelX}
                  y={labelY}
                  textAnchor={anchor}
                  fill="var(--navytext)"
                  fontSize="11"
                  fontWeight="600"
                >
                  {box.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div
        aria-live="polite"
        style={{
          minHeight: "34px",
          padding: "6px 10px",
          borderRadius: "4px",
          background: "var(--surface-subtle)",
          border: "1px solid var(--border)",
          fontSize: "0.82rem",
          color: "var(--text)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {activeRibbon ? (
          <>
            <span>
              <strong>{activeRibbon.sourceLabel}</strong> &rarr; <strong>{activeRibbon.targetLabel}</strong>
            </span>
            <span>
              {formatAuditEnergyValue(activeRibbon.valueKwh, unit, denominatorKwh, lang)} ({activeRibbon.sharePct.toFixed(1)}%)
            </span>
          </>
        ) : (
          <span style={{ color: "var(--muted)" }}>
            {tr(
              lang,
              "Hover or focus any flow band to inspect energy volume and share.",
              "Arahkan kursor atau fokus ke pita aliran untuk melihat nilai energi dan porsinya.",
              "各フロー帯にホバーまたはフォーカスすると電力量と割合が表示されます。",
            )}
          </span>
        )}
      </div>
    </div>
  );
}
