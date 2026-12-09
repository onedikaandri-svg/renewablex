"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { IconActivity, IconBarChart, IconClipboard, IconGrid, IconWallet } from "@/components/Icons";
import { getChartThemeColors } from "@/components/hybrid/EChart";
import {
  DASHBOARD_TABS,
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
import { getActiveComponents } from "@/lib/active-components";
import { translateDetailText, translateWarning } from "@/lib/errors-id";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";

export default function HybridDashboard({
  config,
  result,
}: {
  config: HybridProjectConfig;
  result: HybridSimulateResponse;
}) {
  const { theme, lang } = usePreferences();
  const colors = useMemo(() => getChartThemeColors(theme), [theme]);
  const active = useMemo(() => getActiveComponents(config), [config]);
  const [activeTab, setActiveTab] = useState<DashboardTab>("overview");
  const [startDay, setStartDay] = useState(1);
  const [windowDays, setWindowDays] = useState<1 | 3 | 7>(3);
  const [diurnalMonth, setDiurnalMonth] = useState<number>(0);
  const [heatmapMetric, setHeatmapMetric] = useState<HeatmapMetric>("load");
  const [inspectHourOffset, setInspectHourOffset] = useState(12);
  const [activeInfoId, setActiveInfoId] = useState<string | null>(null);
  const tabRefs = useRef<Partial<Record<DashboardTab, HTMLButtonElement | null>>>({});

  function toggleInfo(id: string) {
    setActiveInfoId((prev) => (prev === id ? null : id));
  }

  function openFinanceTab() {
    setActiveTab("finance");
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => {
        document.getElementById("tab-finance")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }

  useEffect(() => {
    if (!activeInfoId) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setActiveInfoId(null);
    }
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Element | null;
      if (!target?.closest(".kpi-info-wrap")) {
        setActiveInfoId(null);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [activeInfoId]);

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, current: DashboardTab) {
    const idx = DASHBOARD_TABS.indexOf(current);
    if (idx < 0) return;
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % DASHBOARD_TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + DASHBOARD_TABS.length) % DASHBOARD_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = DASHBOARD_TABS.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      const target = DASHBOARD_TABS[nextIdx];
      setActiveTab(target);
      tabRefs.current[target]?.focus();
    }
  }

  const fin = result.finance_summary;
  const curr = fin?.currency_code ?? config.project.currency_code;
  const monthLabels = tr(lang, MONTH_NAMES_EN, MONTH_NAMES_ID, MONTH_NAMES_JA);

  const displayWarnings = useMemo(() => {
    if (result.warning_codes && result.warning_codes.length > 0) {
      return result.warning_codes.map((code) => translateWarning(code));
    }
    return result.warnings.map((msg) => translateDetailText(msg));
  }, [result.warning_codes, result.warnings]);

  return (
    <>
      {displayWarnings.length > 0 && (
        <div className="warn" role="note">
          <h3>{tr(lang, "Simulation Notes", "Catatan Simulasi", "シミュレーション注記")}</h3>
          <ul>{displayWarnings.map((w, idx) => <li key={idx}>{w}</li>)}</ul>
        </div>
      )}

      <KpiSummaryStrip
        config={config}
        result={result}
        curr={curr}
        lang={lang}
        activeInfoId={activeInfoId}
        onToggleInfo={toggleInfo}
        onOpenFinanceTab={openFinanceTab}
      />

      <div className="sec">
        <div className="tabs" role="tablist" aria-label={tr(lang, "Dashboard sections", "Bagian dasbor hasil", "ダッシュボード表示切替")}>
          <button
            ref={(el) => { tabRefs.current.overview = el; }}
            type="button"
            role="tab"
            id="tab-overview"
            tabIndex={activeTab === "overview" ? 0 : -1}
            aria-selected={activeTab === "overview"}
            aria-controls="panel-overview"
            className="tab-btn"
            onClick={() => setActiveTab("overview")}
            onKeyDown={(e) => handleTabKeyDown(e, "overview")}
          >
            <IconBarChart size={15} />
            {tr(lang, "Overview & Monthly", "Ringkasan & Bulanan", "概要・月別エネルギー")}
          </button>
          <button
            ref={(el) => { tabRefs.current.dispatch = el; }}
            type="button"
            role="tab"
            id="tab-dispatch"
            tabIndex={activeTab === "dispatch" ? 0 : -1}
            aria-selected={activeTab === "dispatch"}
            aria-controls="panel-dispatch"
            className="tab-btn"
            onClick={() => setActiveTab("dispatch")}
            onKeyDown={(e) => handleTabKeyDown(e, "dispatch")}
          >
            <IconActivity size={15} />
            {tr(lang, "Dispatch & SOC", "Dispatch & SOC Baterai", "時間別運用・SOC")}
          </button>
          <button
            ref={(el) => { tabRefs.current.heatmap = el; }}
            type="button"
            role="tab"
            id="tab-heatmap"
            tabIndex={activeTab === "heatmap" ? 0 : -1}
            aria-selected={activeTab === "heatmap"}
            aria-controls="panel-heatmap"
            className="tab-btn"
            onClick={() => setActiveTab("heatmap")}
            onKeyDown={(e) => handleTabKeyDown(e, "heatmap")}
          >
            <IconGrid size={15} />
            {tr(lang, "8,760h Heatmaps", "Heatmap 8.760 Jam", "8,760時間ヒートマップ")}
          </button>
          <button
            ref={(el) => { tabRefs.current.finance = el; }}
            type="button"
            role="tab"
            id="tab-finance"
            tabIndex={activeTab === "finance" ? 0 : -1}
            aria-selected={activeTab === "finance"}
            aria-controls="panel-finance"
            className="tab-btn"
            onClick={() => setActiveTab("finance")}
            onKeyDown={(e) => handleTabKeyDown(e, "finance")}
          >
            <IconWallet size={15} />
            {tr(lang, "Finance & Cash Flow", "Keuangan & Arus Kas", "財務・キャッシュフロー")}
          </button>
          <button
            ref={(el) => { tabRefs.current.audit = el; }}
            type="button"
            role="tab"
            id="tab-audit"
            tabIndex={activeTab === "audit" ? 0 : -1}
            aria-selected={activeTab === "audit"}
            aria-controls="panel-audit"
            className="tab-btn"
            onClick={() => setActiveTab("audit")}
            onKeyDown={(e) => handleTabKeyDown(e, "audit")}
          >
            <IconClipboard size={15} />
            {tr(lang, "Energy Balance & Audit", "Neraca & Audit Energi", "エネルギー収支・監査")}
          </button>
        </div>

        {activeTab === "overview" && (
          <OverviewTabPanel
            config={config}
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

        {activeTab === "dispatch" && (
          <DispatchTabPanel
            config={config}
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
            config={config}
            result={result}
            curr={curr}
            lang={lang}
            colors={colors}
          />
        )}

        {activeTab === "audit" && (
          <div id="panel-audit" role="tabpanel" aria-labelledby="tab-audit">
            <EnergyAuditTab
              config={config}
              audit={result.energy_audit}
              projectName={result.project_name}
            />
          </div>
        )}
      </div>

      <p className="note sec">
        Sumber cuaca: {result.weather_source.dataset ?? result.weather_source.provider} ({result.weather_source.period ?? "TMY"}), zona waktu {result.weather_source.timezone}. Mesin v{result.engine_version}, kontrak v{result.contract_version}, hash konfigurasi <code>{result.config_hash.slice(0, 18)}...</code>, dihitung {result.calculated_at}.
      </p>
    </>
  );
}
