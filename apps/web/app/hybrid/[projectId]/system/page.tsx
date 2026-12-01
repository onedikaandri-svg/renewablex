"use client";

import { useEffect, useMemo, useRef, useState, use } from "react";
import ComponentInspector from "@/components/hybrid/ComponentInspector";
import HybridShell from "@/components/hybrid/HybridShell";
import SchematicCanvas from "@/components/hybrid/SchematicCanvas";
import { useToast } from "@/components/Toast";
import { fetchHybridPresets } from "@/lib/hybrid-api";
import { resolveProjectTopology, validateSystemTopology } from "@/lib/hybrid-topology";
import type { HybridPresetsResponse } from "@/lib/hybrid-types";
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
  const [selectedNodeId, setSelectedNodeId] = useState("node-pv");
  const inspectorContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetchHybridPresets().then(setPresets).catch(() => {});
  }, []);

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

  function handleFocusFirstIssue() {
    if (!summary) return;
    setSelectedNodeId(summary.firstIssueNodeId);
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

  if (!ready) {
    return (
      <div className="state">
        <p>{tr(lang, "Loading project...", "Lagi memuat proyek...", "プロジェクトを読み込み中...")}</p>
      </div>
    );
  }
  if (!project || !summary) return <MissingProjectState />;

  const errorCount = validation.errors.length;
  const warningCount = validation.warnings.length;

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
              ? tr(lang, "BESS connected to AC Bus", "BESS terhubung ke AC Bus", "ACバス接続中")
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
                `${errorCount} Topology ${errorCount === 1 ? "Error" : "Errors"}`,
                `${errorCount} Galat Topologi`,
                `トポロジーエラー ${errorCount}件`,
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
              {tr(lang, "Valid Topology", "Topologi Valid", "トポロジー正常")}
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
        <SchematicCanvas
          project={project}
          selectedNodeId={activeSelectedNodeId}
          validation={validation}
          onSelectNode={setSelectedNodeId}
          onChangeProject={(next) => updateProject(() => next)}
          onNotify={(msg, tone) => pushToast(msg, tone)}
        />

        <div ref={inspectorContainerRef}>
          <ComponentInspector
            project={project}
            selectedNodeId={activeSelectedNodeId}
            presets={presets}
            validation={validation}
            onChangeProject={(next) => updateProject(() => next)}
            onSelectNode={setSelectedNodeId}
            onNotify={(msg, tone) => pushToast(msg, tone)}
          />
        </div>
      </div>
    </HybridShell>
  );
}
