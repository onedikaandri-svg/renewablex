"use client";

import Link from "next/link";
import { use, useEffect, useMemo, useRef, useState } from "react";
import { getChartThemeColors } from "@/components/hybrid/EChart";
import ParameterProvenanceIcon from "@/components/hybrid/ParameterProvenanceIcon";
import ProjectReviewBar from "@/components/hybrid/ProjectReviewBar";
import RunHistoryPanel from "@/components/hybrid/RunHistoryPanel";
import WarmParameterDrawer from "@/components/hybrid/WarmParameterDrawer";
import WarmStatusIcon from "@/components/hybrid/WarmStatusIcon";
import {
  type DashboardTab,
  type HeatmapMetric,
  MONTH_NAMES_EN,
  MONTH_NAMES_ID,
  MONTH_NAMES_JA,
} from "@/components/hybrid/dashboard/constants";
import DispatchTabPanel from "@/components/hybrid/dashboard/DispatchTabPanel";
import FinanceTabPanel from "@/components/hybrid/dashboard/FinanceTabPanel";
import HeatmapTabPanel from "@/components/hybrid/dashboard/HeatmapTabPanel";
import KpiSummaryStrip from "@/components/hybrid/dashboard/KpiSummaryStrip";
import OverviewTabPanel from "@/components/hybrid/dashboard/OverviewTabPanel";
import EnergyAuditTab from "@/components/hybrid/energy-audit/EnergyAuditTab";
import { IconChevronDown, IconSliders } from "@/components/Icons";
import { getActiveComponents } from "@/lib/active-components";
import { translateDetailText, translateWarning } from "@/lib/errors-id";
import { formatCompactCurrency, formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import { isSimulationResultStale } from "@/lib/hybrid-storage";
import { tr, usePreferences } from "@/lib/preferences";
import { stripRealDataTag } from "@/lib/system-design-helpers";
import { MissingProjectState, useHybridProject } from "@/lib/use-hybrid-project";

export default function HybridResultsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params);
  const { project, savedProject, result, setResult, ready } = useHybridProject(projectId);
  const { theme, lang } = usePreferences();
  const colors = useMemo(() => getChartThemeColors(theme), [theme]);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [activeInfoId, setActiveInfoId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<DashboardTab>("overview");
  const [diurnalMonth, setDiurnalMonth] = useState<number>(0);
  const [startDay, setStartDay] = useState(1);
  const [windowDays, setWindowDays] = useState<1 | 3 | 7>(3);
  const [inspectHourOffset, setInspectHourOffset] = useState(12);
  const [heatmapMetric, setHeatmapMetric] = useState<HeatmapMetric>("load");

  // Draft state inside Parameter Drawer (Lapis 2 & 3)
  const [draftTab, setDraftTab] = useState<DashboardTab>("overview");
  const [draftDiurnalMonth, setDraftDiurnalMonth] = useState<number>(0);
  const [draftStartDay, setDraftStartDay] = useState(1);
  const [draftWindowDays, setDraftWindowDays] = useState<1 | 3 | 7>(3);
  const [draftInspectHour, setDraftInspectHour] = useState(12);
  const [draftHeatmapMetric, setDraftHeatmapMetric] = useState<HeatmapMetric>("load");

  const [accViewOpen, setAccViewOpen] = useState(true);
  const [accDispatchOpen, setAccDispatchOpen] = useState(false);
  const [accHeatmapOpen, setAccHeatmapOpen] = useState(false);

  const paramTriggerRef = useRef<HTMLButtonElement>(null);
  const infoWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!drawerOpen) return;
    setDraftTab(activeTab);
    setDraftDiurnalMonth(diurnalMonth);
    setDraftStartDay(startDay);
    setDraftWindowDays(windowDays);
    setDraftInspectHour(inspectHourOffset);
    setDraftHeatmapMetric(heatmapMetric);
  }, [drawerOpen, activeTab, diurnalMonth, startDay, windowDays, inspectHourOffset, heatmapMetric]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setInfoOpen(false);
        setActiveInfoId(null);
      }
    }
    function onMouseDown(e: MouseEvent) {
      if (infoOpen && infoWrapRef.current && !infoWrapRef.current.contains(e.target as Node)) {
        setInfoOpen(false);
      }
      const target = e.target as Element | null;
      if (activeInfoId && !target?.closest(".kpi-info-wrap")) {
        setActiveInfoId(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [infoOpen, activeInfoId]);

  const active = useMemo(() => (project ? getActiveComponents(project) : null), [project]);
  const monthLabels = tr(lang, MONTH_NAMES_EN, MONTH_NAMES_ID, MONTH_NAMES_JA);

  const displayWarnings = useMemo(() => {
    if (!result) return [];
    if (result.warning_codes && result.warning_codes.length > 0) {
      return result.warning_codes.map((code) => translateWarning(code));
    }
    return result.warnings.map((msg) => translateDetailText(msg));
  }, [result]);

  if (!ready) {
    return (
      <div className="state" role="status">
        <p>
          {tr(
            lang,
            "Loading project simulation results...",
            "Memuat hasil simulasi proyek...",
            "シミュレーション結果を読み込み中...",
          )}
        </p>
      </div>
    );
  }

  if (!project) {
    return <MissingProjectState />;
  }

  const staleSource = savedProject ?? project;
  const isStale = Boolean(result && isSimulationResultStale(staleSource, result));
  const fin = result?.finance_summary ?? null;
  const em = result?.emissions_summary ?? null;
  const curr = fin?.currency_code ?? project.project.currency_code;
  const viability = fin?.viability_status ?? null;

  const statusVariant = !result
    ? "neutral"
    : isStale || viability === "marginal"
      ? "unsaved"
      : viability === "viable"
        ? "valid"
        : "neutral";

  const viabilityText = !result
    ? tr(lang, "Not simulated", "Belum disimulasikan", "未計算")
    : viability === "viable"
      ? tr(lang, "Viable", "Layak", "採算性あり")
      : viability === "marginal"
        ? tr(lang, "Marginal", "Marjinal", "境界水準")
        : tr(lang, "Unviable", "Belum Layak", "採算性なし");

  const statusTooltip = isStale
    ? `${viabilityText} (${tr(lang, "Needs Re-run", "Perlu Hitung Ulang", "再計算が必要")})`
    : viabilityText;

  const tabTitles: Record<DashboardTab, string> = {
    overview: tr(lang, "Overview & Monthly Energy", "Ringkasan & Energi Bulanan", "概要・月別エネルギー"),
    dispatch: tr(lang, "Dispatch & Battery SOC", "Dispatch & SOC Baterai", "時間別運用・SOC"),
    heatmap: tr(lang, "8,760h Heatmaps", "Heatmap 8.760 Jam", "8,760時間ヒートマップ"),
    finance: tr(lang, "Finance & Cash Flow", "Keuangan & Arus Kas", "財務・キャッシュフロー"),
    audit: tr(lang, "Energy Balance & Audit", "Neraca & Audit Energi", "エネルギー収支・監査"),
  };

  function handleApplyDrawer() {
    setActiveTab(draftTab);
    setDiurnalMonth(draftDiurnalMonth);
    setStartDay(draftStartDay);
    setWindowDays(draftWindowDays);
    setInspectHourOffset(draftInspectHour);
    setHeatmapMetric(draftHeatmapMetric);
  }

  const totalRenewableMwh = result
    ? (result.summary.pv_generation_kwh + result.summary.biomass_generation_kwh) / 1000
    : 0;

  return (
    <>
      <WarmParameterDrawer
        open={drawerOpen}
        triggerRef={paramTriggerRef}
        title={tr(lang, "View & Filter Parameters", "Filter & Parameter Tampilan", "表示・フィルター設定")}
        onClose={() => setDrawerOpen(false)}
        onApply={handleApplyDrawer}
      >
        {/* Lapis 2: Tampilan & Bagian Dasbor (terbuka default) */}
        <div className="wm-drawer-section">
          <button
            type="button"
            className="wm-drawer-acc-btn"
            aria-expanded={accViewOpen}
            onClick={() => setAccViewOpen((prev) => !prev)}
          >
            <span>{tr(lang, "Dashboard View", "Tampilan Dasbor", "ダッシュボード表示")}</span>
            <IconChevronDown size={14} />
          </button>

          {accViewOpen && (
            <div className="wm-drawer-acc-content">
              <div className="wm-field">
                <div className="wm-field-label-row">
                  <label htmlFor="wm-res-tab">{tr(lang, "Active Section", "Bagian Aktif", "表示セクション")}</label>
                  <ParameterProvenanceIcon source="user" note={tr(lang, "View filter", "Filter tampilan", "表示フィルター")} />
                </div>
                <select
                  id="wm-res-tab"
                  className="wm-select"
                  value={draftTab}
                  onChange={(e) => setDraftTab(e.target.value as DashboardTab)}
                >
                  <option value="overview">{tabTitles.overview}</option>
                  <option value="dispatch">{tabTitles.dispatch}</option>
                  <option value="heatmap">{tabTitles.heatmap}</option>
                  <option value="finance">{tabTitles.finance}</option>
                  <option value="audit">{tabTitles.audit}</option>
                </select>
              </div>

              <div className="wm-field">
                <div className="wm-field-label-row">
                  <label htmlFor="wm-res-diurnal-month">{tr(lang, "Diurnal Profile Month", "Bulan Profil Diurnal", "日変化プロファイル月")}</label>
                  <ParameterProvenanceIcon source="user" />
                </div>
                <select
                  id="wm-res-diurnal-month"
                  className="wm-select"
                  value={draftDiurnalMonth}
                  onChange={(e) => setDraftDiurnalMonth(Number(e.target.value))}
                >
                  <option value={0}>{tr(lang, "Annual Average", "Rata-rata Tahunan", "年間平均")}</option>
                  {monthLabels.map((m, idx) => (
                    <option key={m} value={idx + 1}>{m}</option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </div>

        {/* Lapis 3: Jendela Dispatch (tertutup default) */}
        <div className="wm-drawer-section">
          <button
            type="button"
            className="wm-drawer-acc-btn"
            aria-expanded={accDispatchOpen}
            onClick={() => setAccDispatchOpen((prev) => !prev)}
          >
            <span>{tr(lang, "Dispatch Window", "Jendela Dispatch", "運用表示期間")}</span>
            <span className="wm-accordion-summary">
              {tr(lang, `Day ${draftStartDay} (${draftWindowDays}d)`, `Hari ${draftStartDay} (${draftWindowDays} hr)`, `${draftStartDay}日目 (${draftWindowDays}日)`)}
            </span>
          </button>

          {accDispatchOpen && (
            <div className="wm-drawer-acc-content">
              <div className="wm-field">
                <div className="wm-field-label-row">
                  <label htmlFor="wm-res-start-day">{tr(lang, "Start Day (1-365)", "Hari Mulai (1-365)", "開始日 (1-365)")}</label>
                  <ParameterProvenanceIcon source="user" />
                </div>
                <input
                  id="wm-res-start-day"
                  type="number"
                  className="wm-input"
                  min={1}
                  max={365}
                  value={draftStartDay}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) setDraftStartDay(Math.min(365, Math.max(1, Math.trunc(v))));
                  }}
                />
              </div>

              <div className="wm-field">
                <div className="wm-field-label-row">
                  <span>{tr(lang, "Window Length", "Rentang Hari", "表示日数")}</span>
                  <ParameterProvenanceIcon source="user" />
                </div>
                <div className="wm-seg-pill" role="group" aria-label={tr(lang, "Window days", "Rentang hari", "表示日数")} style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)" }}>
                  {([1, 3, 7] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      className="wm-seg-btn"
                      aria-pressed={draftWindowDays === d}
                      onClick={() => setDraftWindowDays(d)}
                    >
                      {d} {tr(lang, "d", "hr", "日")}
                    </button>
                  ))}
                </div>
              </div>

              <div className="wm-field">
                <div className="wm-field-label-row">
                  <label htmlFor="wm-res-inspect-hr">{tr(lang, "Inspect Hour (0-23)", "Jam Inspeksi (0-23)", "確認時刻 (0-23)")}</label>
                  <ParameterProvenanceIcon source="default" />
                </div>
                <input
                  id="wm-res-inspect-hr"
                  type="number"
                  className="wm-input"
                  min={0}
                  max={23}
                  value={draftInspectHour}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v)) setDraftInspectHour(Math.min(23, Math.max(0, Math.trunc(v))));
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Lapis 3: Metrik Heatmap (tertutup default) */}
        <div className="wm-drawer-section">
          <button
            type="button"
            className="wm-drawer-acc-btn"
            aria-expanded={accHeatmapOpen}
            onClick={() => setAccHeatmapOpen((prev) => !prev)}
          >
            <span>{tr(lang, "Heatmap Metric", "Metrik Heatmap", "ヒートマップ指標")}</span>
            <span className="wm-accordion-summary">{draftHeatmapMetric.toUpperCase()}</span>
          </button>

          {accHeatmapOpen && (
            <div className="wm-drawer-acc-content">
              <div className="wm-field">
                <div className="wm-field-label-row">
                  <label htmlFor="wm-res-heatmap">{tr(lang, "Selected Metric", "Metrik Dipilih", "選択指標")}</label>
                  <ParameterProvenanceIcon source="user" />
                </div>
                <select
                  id="wm-res-heatmap"
                  className="wm-select"
                  value={draftHeatmapMetric}
                  onChange={(e) => setDraftHeatmapMetric(e.target.value as HeatmapMetric)}
                >
                  <option value="load">{tr(lang, "Load (kW)", "Beban (kW)", "負荷 (kW)")}</option>
                  <option value="pv">{tr(lang, "PV Generation (kW)", "Produksi PV (kW)", "太陽光発電 (kW)")}</option>
                  <option value="soc">{tr(lang, "Battery SOC (%)", "SOC Baterai (%)", "蓄電池SOC (%)")}</option>
                  <option value="unmet">{tr(lang, "Unmet Load (kW)", "Beban Tak Terlayani (kW)", "未充足負荷 (kW)")}</option>
                </select>
              </div>
            </div>
          )}
        </div>
      </WarmParameterDrawer>

      <div className={`wm-workspace${drawerOpen ? " is-shifted" : ""}`}>
        {/* Compact Single-Row Page Header */}
        <header className="wm-page-head no-print">
          <div className="wm-page-head-left">
            <h1 className="wm-page-title">{tr(lang, "Simulation Results", "Hasil Simulasi", "シミュレーション結果")}</h1>
            <button
              ref={paramTriggerRef}
              type="button"
              className="wm-param-toggle"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen((prev) => !prev)}
            >
              <IconSliders size={14} />
              <span>{tr(lang, "Parameters", "Parameter", "パラメータ")}</span>
            </button>
            <span className="wm-hint-muted">
              {tr(lang, "Filter & view options", "Filter & tampilan", "表示フィルター")}
            </span>
            <div className="wm-info-wrap" ref={infoWrapRef}>
              <button
                type="button"
                className="wm-icon-circle-btn"
                aria-label={tr(lang, "Project info, engine metadata and collaboration", "Info proyek, metadata mesin, dan kolaborasi", "案件情報・計算メタデータ・共有")}
                aria-expanded={infoOpen}
                onClick={() => setInfoOpen((prev) => !prev)}
              >
                i
              </button>
              {infoOpen && (
                <div className="wm-info-popover" role="dialog" aria-label={tr(lang, "Project metadata", "Metadata proyek", "案件メタデータ")}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", alignItems: "center" }}>
                    <strong style={{ fontSize: "0.875rem" }}>{stripRealDataTag(project.project.project_name)}</strong>
                    <span className="chip">{curr}</span>
                  </div>
                  {result && (
                    <p className="note" style={{ fontSize: "0.75rem" }}>
                      {result.weather_source.dataset ?? result.weather_source.provider} ({result.weather_source.period ?? "TMY"}) · v{result.engine_version} · <code>{result.config_hash.slice(0, 12)}</code>
                    </p>
                  )}
                  <ProjectReviewBar project={project} activeStep="results" />
                </div>
              )}
            </div>
          </div>

          <div className="wm-page-head-right">
            <WarmStatusIcon variant={statusVariant} label={statusTooltip} />
            {isStale && (
              <Link href={`/hybrid/${project.id}/run`} className="wm-param-toggle" style={{ textDecoration: "none" }}>
                {tr(lang, "Re-run", "Hitung Ulang", "再計算")}
              </Link>
            )}
            <Link href={`/hybrid/${project.id}/export`} className="wm-btn-primary" style={{ textDecoration: "none" }}>
              {tr(lang, "Export", "Ekspor", "出力")}
            </Link>
          </div>
        </header>

        {/* Lapis 1: Results-First Workspace */}
        {!result ? (
          <>
            <div className="state" style={{ borderRadius: "16px", marginBottom: "1rem" }}>
              <h2>{tr(lang, "No simulation results yet", "Belum ada hasil simulasi", "シミュレーション結果がまだありません")}</h2>
              <p>
                {tr(
                  lang,
                  "Open Step 7 (Run) to execute the hybrid simulation and display KPIs and charts here.",
                  "Buka Langkah 7 (Jalankan) untuk mengeksekusi simulasi hybrid dan menampilkan grafik serta analisis di sini.",
                  "ステップ7（計算実行）でハイブリッドシミュレーションを実行すると、ここに結果が表示されます。",
                )}
              </p>
              <div style={{ marginTop: "0.875rem" }}>
                <Link href={`/hybrid/${project.id}/run`} className="wm-btn-primary" style={{ textDecoration: "none" }}>
                  {tr(lang, "Go to Step 7: Run Simulation", "Jalankan Simulasi", "計算実行へ進む")}
                </Link>
              </div>
            </div>

            <section className="wm-accordion">
              <button
                type="button"
                className="wm-accordion-trigger"
                aria-expanded={detailsOpen}
                aria-controls="wm-results-history-panel"
                onClick={() => setDetailsOpen((prev) => !prev)}
              >
                <span className="wm-accordion-left">
                  <IconChevronDown size={15} />
                  <span>{tr(lang, "Simulation Run History", "Riwayat Simulasi", "計算履歴")}</span>
                </span>
                <span className="wm-accordion-summary">{tr(lang, "Load saved run", "Muat hasil tersimpan", "履歴を読み込む")}</span>
              </button>
              {detailsOpen && (
                <div id="wm-results-history-panel" className="wm-accordion-body" style={{ paddingTop: "1rem" }}>
                  <RunHistoryPanel project={project} currentConfigHash={null} onRunLoaded={(loaded) => setResult(loaded)} />
                </div>
              )}
            </section>
          </>
        ) : (
          <>
            {/* Unified KPI Card */}
            <section className="wm-kpi-card" aria-label={tr(lang, "Simulation summary KPIs", "KPI ringkasan simulasi", "シミュレーション主要指標")}>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">{tr(lang, "Renewable Generation", "Produksi Terbarukan", "再エネ発電量")}</span>
                <strong className="wm-kpi-value">{formatNumber(totalRenewableMwh, lang, 0)} MWh/thn</strong>
                <span className="wm-kpi-sub">RE Share: {formatPercent(result.summary.renewable_fraction, lang, 1)}</span>
              </div>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">LCOE &amp; NPV</span>
                <strong className="wm-kpi-value">
                  {fin ? `${formatCurrency(fin.lcoe, curr, lang)}/kWh` : tr(lang, "Not calculated", "Belum dihitung", "未計算")}
                </strong>
                <span className="wm-kpi-sub">
                  NPV: {fin ? formatCompactCurrency(fin.npv, curr, lang) : "-"}
                </span>
              </div>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">IRR &amp; Payback</span>
                <strong className="wm-kpi-value">
                  {fin?.irr != null ? formatPercent(fin.irr, lang, 1) : tr(lang, "N/A", "Belum dihitung", "該当なし")}
                </strong>
                <span className="wm-kpi-sub">
                  Payback: {fin?.simple_payback_years != null ? `${formatNumber(fin.simple_payback_years, lang, 1)} thn` : "-"}
                </span>
              </div>
              <div className="wm-kpi-cell">
                <span className="wm-kpi-label">{tr(lang, "Avoided Emissions & Status", "Emisi Dihindari & Status", "CO2削減量・判定")}</span>
                <strong className="wm-kpi-value">
                  {formatNumber(em?.avoided_emissions_tons_co2e ?? 0, lang, 0)} tCO2/thn
                </strong>
                <span className="wm-kpi-sub">{viabilityText}</span>
              </div>
            </section>

            {/* Primary Visualization Card */}
            <section className="wm-chart-card" aria-labelledby="wm-results-chart-title">
              <div className="wm-chart-head">
                <h2 id="wm-results-chart-title" className="wm-chart-title">
                  {tabTitles[activeTab]}
                </h2>
                <div className="wm-seg-pill" role="tablist" aria-label={tr(lang, "Dashboard sections", "Bagian dasbor hasil", "表示切替")}>
                  {(
                    [
                      ["overview", tr(lang, "Overview", "Ringkasan", "概要")],
                      ["dispatch", "Dispatch"],
                      ["heatmap", "Heatmap"],
                      ["finance", tr(lang, "Finance", "Keuangan", "財務")],
                      ["audit", "Audit"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === key}
                      className="wm-seg-btn"
                      aria-pressed={activeTab === key}
                      onClick={() => setActiveTab(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {activeTab === "overview" && active && (
                <OverviewTabPanel
                  config={project}
                  result={result}
                  curr={curr}
                  lang={lang}
                  colors={colors}
                  active={active}
                  monthLabels={monthLabels}
                  diurnalMonth={diurnalMonth}
                  onDiurnalMonthChange={setDiurnalMonth}
                />
              )}

              {activeTab === "dispatch" && active && (
                <DispatchTabPanel
                  config={project}
                  result={result}
                  lang={lang}
                  colors={colors}
                  active={active}
                  startDay={startDay}
                  windowDays={windowDays}
                  inspectHourOffset={inspectHourOffset}
                  onStartDayChange={setStartDay}
                  onWindowDaysChange={setWindowDays}
                  onInspectHourOffsetChange={setInspectHourOffset}
                />
              )}

              {activeTab === "heatmap" && (
                <HeatmapTabPanel
                  result={result}
                  lang={lang}
                  colors={colors}
                  heatmapMetric={heatmapMetric}
                  onHeatmapMetricChange={setHeatmapMetric}
                />
              )}

              {activeTab === "finance" && (
                <FinanceTabPanel
                  config={project}
                  result={result}
                  curr={curr}
                  lang={lang}
                  colors={colors}
                />
              )}

              {activeTab === "audit" && (
                <EnergyAuditTab
                  config={project}
                  audit={result.energy_audit}
                  projectName={result.project_name}
                />
              )}
            </section>

            {/* Secondary Details (Collapsed Accordion by Default) */}
            <section className="wm-accordion">
              <button
                type="button"
                className="wm-accordion-trigger"
                aria-expanded={detailsOpen}
                aria-controls="wm-results-details-panel"
                onClick={() => setDetailsOpen((prev) => !prev)}
              >
                <span className="wm-accordion-left">
                  <IconChevronDown size={15} />
                  <span>{tr(lang, "Executive Details, Simulation Notes & Run History", "Detail Eksekutif, Catatan & Riwayat Simulasi", "詳細サマリー・注記・計算履歴")}</span>
                </span>
                <span className="wm-accordion-summary">
                  {result.monthly.length} bln · v{result.engine_version}
                </span>
              </button>

              {detailsOpen && (
                <div id="wm-results-details-panel" className="wm-accordion-body" style={{ paddingTop: "1rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
                  {displayWarnings.length > 0 && (
                    <div className="warn" role="note" style={{ marginBottom: 0 }}>
                      <h3>{tr(lang, "Simulation Notes", "Catatan Simulasi", "シミュレーション注記")}</h3>
                      <ul>{displayWarnings.map((w, idx) => <li key={idx}>{w}</li>)}</ul>
                    </div>
                  )}

                  <KpiSummaryStrip
                    config={project}
                    result={result}
                    curr={curr}
                    lang={lang}
                    activeInfoId={activeInfoId}
                    onToggleInfo={(id) => setActiveInfoId((prev) => (prev === id ? null : id))}
                    onOpenFinanceTab={() => setActiveTab("finance")}
                  />

                  <RunHistoryPanel
                    project={project}
                    currentConfigHash={result.config_hash}
                    onRunLoaded={(loaded) => setResult(loaded)}
                  />
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </>
  );
}
