"use client";

import { useSearchParams } from "next/navigation";
import { use, useEffect, useRef, useState } from "react";
import { CapexBoqPanel } from "@/components/hybrid/CapexBoqPanel";
import HybridShell from "@/components/hybrid/HybridShell";
import { NullableNumberField, NumberField } from "@/components/hybrid/NumberField";
import MinimalSaveControl from "@/components/hybrid/MinimalSaveControl";
import NumericUnitInput from "@/components/hybrid/NumericUnitInput";
import { getDirtyEconomicsSubTabs } from "@/lib/project-persistence";
import { getActiveComponents } from "@/lib/active-components";
import {
  computeActiveCapexBreakdown,
  computeCapexPreIdcPreview,
  deriveDebtRatio,
  ESDM_GRID_REGIONS,
  fundingRatioError,
  getEsdmGridEmissionFactor,
  resolveFinanceCurrency,
  resolveOperationYears,
} from "@/lib/economics-helpers";
import { formatCompactCurrency, formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import type { CapexPreviewResponse, HybridCurrencyCode, HybridProjectConfig } from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";
import { MissingProjectState, useHybridProject } from "@/lib/use-hybrid-project";

type EconomicsTab = "general" | "capex" | "financing" | "tariffs" | "tax";

const ECONOMICS_TABS: EconomicsTab[] = ["general", "capex", "financing", "tariffs", "tax"];

type Finance = HybridProjectConfig["finance"];

function pctInputValue(fraction: number): number {
  return Number((fraction * 100).toFixed(2));
}

export default function HybridEconomicsPage({ params }: { params: Promise<{ projectId: string }> }) {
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
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<EconomicsTab>("general");
  const [capexPreview, setCapexPreview] = useState<CapexPreviewResponse | null>(null);
  const tabRefs = useRef<Partial<Record<EconomicsTab, HTMLButtonElement | null>>>({});

  useEffect(() => {
    const rawTab = searchParams.get("tab");
    if (!rawTab) return;
    const mapped: Record<string, EconomicsTab> = {
      general: "general",
      capex: "capex",
      capex_ppn: "capex",
      financing: "financing",
      pembiayaan: "financing",
      tariffs: "tariffs",
      tarif_om: "tariffs",
      tax: "tax",
    };
    const nextTab = mapped[rawTab];
    if (nextTab) setActiveTab(nextTab);
  }, [searchParams]);

  if (!ready) {
    return (
      <div className="state">
        <p>{tr(lang, "Loading project...", "Lagi memuat proyek...", "プロジェクトを読み込み中...")}</p>
      </div>
    );
  }
  if (!project) return <MissingProjectState />;

  const fin = project.finance;
  const active = getActiveComponents(project);
  const econDirty = isTabDirty("economics");
  const curr = resolveFinanceCurrency(project);
  const capex = computeActiveCapexBreakdown(project);
  const totalCapexPreIdc = computeCapexPreIdcPreview(project);
  const debtRatio = deriveDebtRatio(fin);
  const fundingError = fundingRatioError(fin);
  const operationYears = resolveOperationYears(project);
  const effectiveCoe = fin.cost_of_equity ?? fin.discount_rate;
  const effectiveWacc = fin.wacc_override ?? fin.discount_rate;

  function patchFinance(patch: Partial<Finance>) {
    updateProject((p) => ({ ...p, finance: { ...p.finance, ...patch } }));
  }

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, current: EconomicsTab) {
    const idx = ECONOMICS_TABS.indexOf(current);
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % ECONOMICS_TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + ECONOMICS_TABS.length) % ECONOMICS_TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = ECONOMICS_TABS.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      const target = ECONOMICS_TABS[nextIdx];
      setActiveTab(target);
      tabRefs.current[target]?.focus();
    }
  }

  function numField(
    id: string,
    label: string,
    value: number,
    onValue: (v: number) => void,
    opts: { min?: number; max?: number; step?: number } = {},
  ) {
    return <NumberField key={id} id={id} label={label} value={value} onValue={onValue} min={opts.min} max={opts.max} step={opts.step} />;
  }

  function pctField(id: string, label: string, fraction: number, onFraction: (v: number) => void) {
    return numField(id, label, pctInputValue(fraction), (v) => onFraction(v / 100), { step: 0.1 });
  }

  function nullableNumField(
    id: string,
    label: string,
    value: number | null,
    onValue: (v: number | null) => void,
    placeholder: string,
    opts: { min?: number; max?: number; step?: number } = {},
  ) {
    return (
      <NullableNumberField
        key={id}
        id={id}
        label={label}
        value={value}
        onValue={onValue}
        placeholder={placeholder}
        min={opts.min}
        max={opts.max}
        step={opts.step}
      />
    );
  }

  const dirtySubTabs = getDirtyEconomicsSubTabs(project, savedProject);

  function tabButton(id: EconomicsTab, label: string) {
    const subDirty = dirtySubTabs.has(id);
    return (
      <button
        ref={(el) => {
          tabRefs.current[id] = el;
        }}
        type="button"
        role="tab"
        id={`econ-tab-${id}`}
        tabIndex={activeTab === id ? 0 : -1}
        aria-selected={activeTab === id}
        aria-controls={`econ-panel-${id}`}
        className="tab-btn"
        onClick={() => setActiveTab(id)}
        onKeyDown={(e) => handleTabKeyDown(e, id)}
      >
        <span>{label}</span>
        {subDirty && (
          <span
            aria-label={tr(lang, "Unsaved changes", "Belum disimpan", "未保存")}
            title={tr(lang, "Unsaved changes", "Perubahan belum disimpan", "未保存の変更")}
            style={{
              width: "6px",
              height: "6px",
              borderRadius: "50%",
              background: "var(--warntext)",
              display: "inline-block",
              marginLeft: "0.35rem",
              verticalAlign: "middle",
            }}
          />
        )}
      </button>
    );
  }

  const tabLabels: Record<EconomicsTab, string> = {
    general: tr(lang, "General & Timeline", "Umum & Timeline", "一般・タイムライン"),
    capex: tr(lang, "CAPEX & VAT", "CAPEX & PPN", "CAPEX・VAT"),
    financing: tr(lang, "Financing & Debt", "Pembiayaan & Utang", "資金調達・債務"),
    tariffs: tr(lang, "Tariffs, O&M & Insurance", "Tarif, O&M & Asuransi", "料金・O&M・保険"),
    tax: tr(lang, "Depreciation & Tax", "Depresiasi & Pajak", "減価償却・税金"),
  };

  return (
    <HybridShell
      project={project}
      activeStep="economics"
      title={tr(
        lang,
        "Economics, Costs & Tariffs",
        "Ekonomi, Biaya Investasi & Tarif Listrik",
        "経済性・設備投資コスト・電力料金",
      )}
      subtitle={tr(
        lang,
        "All financial metrics (NPV, IRR, LCOE, DSCR, IDC, tax, FCFF, and FCFE) are computed by the backend engine. This page only previews the funding mix and the sum of active component CAPEX.",
        "Semua metrik keuangan (NPV, IRR, LCOE, DSCR, IDC, pajak, FCFF, dan FCFE) dihitung di mesin backend. Halaman ini hanya menampilkan pratinjau campuran pendanaan dan penjumlahan CAPEX komponen aktif.",
        "すべての財務指標（NPV、IRR、LCOE、DSCR、IDC、税金、FCFF、FCFE）はバックエンド計算エンジンで算出されます。本ページでは資金構成と有効コンポーネントCAPEX合計のプレビューのみを表示します。",
      )}
      result={result}
      savedProject={savedProject}
      isDirty={econDirty}
      saveControl={
        <MinimalSaveControl
          isDirty={econDirty}
          lastSavedAt={lastSavedAt}
          onSave={saveDraft}
          onDiscard={() => discardTab("economics")}
          tabLabel={tr(lang, "Economics", "Ekonomi", "経済性")}
        />
      }
      onSaveAndContinue={saveDraft}
      onDiscardAndContinue={() => discardTab("economics")}
    >
      <div className="system-summary-strip" aria-label={tr(lang, "Economics summary", "Ringkasan ekonomi", "経済サマリー")}>
        <div className="summary-metric-item">
          <span>{tr(lang, "Finance Mode", "Mode Keuangan", "財務モード")}</span>
          <div className="actions-inline" role="group" aria-label={tr(lang, "Finance mode", "Mode keuangan", "財務モード")}>
            <button
              type="button"
              className={`btn ${fin.finance_mode === "simple" ? "primary" : "ghost"}`}
              aria-pressed={fin.finance_mode === "simple"}
              onClick={() => patchFinance({ finance_mode: "simple" })}
            >
              {tr(lang, "Simple Mode", "Mode Ringkas", "シンプルモード")}
            </button>
            <button
              type="button"
              className={`btn ${fin.finance_mode === "project_finance" ? "primary" : "ghost"}`}
              aria-pressed={fin.finance_mode === "project_finance"}
              onClick={() => patchFinance({ finance_mode: "project_finance" })}
            >
              Mode Project Finance
            </button>
          </div>
          <span>
            {fin.finance_mode === "project_finance"
              ? tr(lang, "Debt schedule, IDC, and equity returns on the results page.", "Jadwal utang, IDC, dan return ekuitas tampil di halaman hasil.", "債務スケジュール、IDC、資本リターンは結果ページに表示されます。")
              : tr(lang, "Quick screening without a debt schedule.", "Screening cepat tanpa jadwal utang.", "債務スケジュールなしの簡易評価です。")}
          </span>
        </div>
        <div className="summary-metric-item">
          <span>{tr(lang, "Total CAPEX (Pre-IDC)", "Total CAPEX (Pre-IDC)", "総CAPEX（IDC前）")}</span>
          <b className="tabular-nums">
            {formatCompactCurrency(capexPreview?.total_capex_pre_idc_idr ?? totalCapexPreIdc, curr, lang)}
          </b>
          <span className="tabular-nums">
            {[
              project.components.pv.enabled && project.components.pv.capacity_kwp > 0
                ? `PV ${formatCompactCurrency(capexPreview?.category_totals_idr.pv ?? capex.pv, curr, lang)}`
                : null,
              project.components.bess.enabled && project.components.bess.nominal_capacity_kwh > 0
                ? `BESS ${formatCompactCurrency(capexPreview?.category_totals_idr.bess ?? capex.bess, curr, lang)}`
                : null,
              project.components.biomass.enabled && project.components.biomass.rated_capacity_kw > 0
                ? `Biomass ${formatCompactCurrency(capexPreview?.category_totals_idr.biomass ?? capex.biomass, curr, lang)}`
                : null,
              project.components.diesel?.enabled && project.components.diesel.rated_capacity_kw > 0
                ? `Diesel ${formatCompactCurrency(capexPreview?.category_totals_idr.diesel ?? capex.diesel, curr, lang)}`
                : null,
              (capexPreview?.non_epc_subtotal_idr ?? (fin.land_and_site_capex + fin.development_and_consultancy_capex)) > 0
                ? `Non-EPC ${formatCompactCurrency(capexPreview?.non_epc_subtotal_idr ?? (fin.land_and_site_capex + fin.development_and_consultancy_capex), curr, lang)}`
                : null,
            ]
              .filter(Boolean)
              .join(", ") || tr(lang, "No active CAPEX component yet", "Belum ada komponen CAPEX aktif", "有効なCAPEX項目なし")}
          </span>
        </div>
        <div className="summary-metric-item">
          <span>{tr(lang, "Funding Structure", "Struktur Pendanaan", "資金構成")}</span>
          <b>
            {fin.finance_mode === "project_finance"
              ? `JCM ${formatPercent(fin.jcm_grant_ratio, lang, 1)} / ${tr(lang, "Debt", "Utang", "債務")} ${formatPercent(debtRatio, lang, 1)} / ${tr(lang, "Equity", "Ekuitas", "資本")} ${formatPercent(fin.equity_ratio, lang, 1)}`
              : `100% ${tr(lang, "Equity", "Ekuitas", "資本")}`}
          </b>
          <span>{tr(lang, "Preview only, the backend validates the final mix.", "Pratinjau saja, backend memvalidasi campuran final.", "プレビューのみ、最終構成はバックエンドが検証します。")}</span>
        </div>
        <div className="summary-metric-item">
          <span>{tr(lang, "Timeline & WACC/CoE", "Timeline & WACC/CoE", "タイムライン・WACC/CoE")}</span>
          <b>
            {fin.construction_years} + {operationYears} {tr(lang, "years", "tahun", "年")}
          </b>
          <span>
            WACC {formatPercent(effectiveWacc, lang, 2)}, CoE {formatPercent(effectiveCoe, lang, 2)}
          </span>
        </div>
      </div>

      {fundingError && (
        <div className="state bad" role="alert" style={{ marginBottom: "1rem" }}>
          <p>{fundingError}</p>
        </div>
      )}

      <div className="tabs" role="tablist" aria-label={tr(lang, "Economics sections", "Bagian ekonomi", "経済セクション")}>
        {ECONOMICS_TABS.map((id) => tabButton(id, tabLabels[id]))}
      </div>

      {activeTab === "general" && (
        <div id="econ-panel-general" role="tabpanel" aria-labelledby="econ-tab-general">
          <section className="card" aria-labelledby="h-econ-general">
            <div className="card-header">
              <h2 id="h-econ-general">{tabLabels.general}</h2>
            </div>
            <div className="grid-2">
              <div className="fld">
                <label htmlFor="econ-curr">{tr(lang, "Simulation Currency", "Mata Uang Simulasi", "計算通貨")}</label>
                <select
                  id="econ-curr"
                  value={curr}
                  onChange={(e) => {
                    const next = e.target.value as HybridCurrencyCode;
                    patchFinance({ currency_code: next });
                    if (next === "IDR" || next === "USD") {
                      updateProject((p) => ({
                        ...p,
                        project: { ...p.project, currency_code: next },
                        finance: { ...p.finance, currency_code: next },
                      }));
                    }
                  }}
                >
                  <option value="IDR">IDR (Rupiah)</option>
                  <option value="USD">USD (Dolar AS)</option>
                  <option value="JPY">JPY (Yen Jepang)</option>
                </select>
              </div>
              {numField("econ-life", tr(lang, "Project Lifetime (years, 1 to 40)", "Umur Proyek (tahun, 1 sampai 40)", "事業期間（年、1から40）"), project.simulation.project_lifetime_years, (v) => {
                const yrs = Math.max(1, Math.min(40, Math.trunc(v || 25)));
                updateProject((p) => ({
                  ...p,
                  simulation: { ...p.simulation, project_lifetime_years: yrs },
                  finance: {
                    ...p.finance,
                    inverter_replacement_year:
                      p.finance.inverter_replacement_year !== null && p.finance.inverter_replacement_year > yrs
                        ? null
                        : p.finance.inverter_replacement_year,
                  },
                }));
              }, { min: 1, max: 40 })}
            </div>
            <div className="grid-2">
              {numField("econ-fx-idr", "Kurs IDR per 1 USD", fin.fx_idr_per_usd, (v) => patchFinance({ fx_idr_per_usd: v }), { min: 0 })}
              {numField("econ-fx-jpy", "Kurs JPY per 1 USD", fin.fx_jpy_per_usd, (v) => patchFinance({ fx_jpy_per_usd: v }), { min: 0 })}
            </div>
            <div className="grid-2">
              {pctField("econ-inflation", tr(lang, "Reference Inflation (%/yr)", "Inflasi Acuan (%/thn)", "基準インフレ率（%/年）"), fin.general_inflation_rate, (v) => patchFinance({ general_inflation_rate: v }))}
              {pctField("econ-discount", tr(lang, "Discount Rate, Simple Mode (%/yr)", "Tingkat Diskonto Mode Ringkas (%/thn)", "割引率、シンプルモード（%/年）"), fin.discount_rate, (v) => patchFinance({ discount_rate: v }))}
            </div>
            <div className="grid-2">
              {numField("econ-construction", tr(lang, "Construction Period (years, 0 to 10)", "Masa Konstruksi (tahun, 0 sampai 10)", "建設期間（年、0から10）"), fin.construction_years, (v) => patchFinance({ construction_years: Math.max(0, Math.min(10, Math.trunc(v))) }), { min: 0, max: 10 })}
              {nullableNumField("econ-operation", tr(lang, "Operation Period (years, blank follows project lifetime)", "Masa Operasi (tahun, kosongkan untuk mengikuti umur proyek)", "運転期間（年、空欄は事業期間に従う）"), fin.operation_years, (v) => patchFinance({ operation_years: v === null ? null : Math.trunc(v) }), tr(lang, "Follow project lifetime", "Ikuti umur proyek", "事業期間に従う"), { min: 1, max: 40 })}
            </div>
            <div className="grid-2">
              {pctField("econ-ramp", tr(lang, "Year 1 Ramp-Up Factor (%)", "Faktor Ramp-Up Tahun 1 (%)", "初年度ランプアップ係数（%）"), fin.year_1_ramp_up_fraction, (v) => patchFinance({ year_1_ramp_up_fraction: v }))}
            </div>
            <p className="note">
              {tr(
                lang,
                "Total construction plus operation years must stay within 40 years. The backend checks this again when the simulation runs.",
                "Total masa konstruksi ditambah masa operasi harus tetap dalam 40 tahun. Backend memeriksa ulang batas ini saat simulasi dijalankan.",
                "建設期間と運転期間の合計は40年以内にしてください。バックエンドが計算時に再確認します。",
              )}
            </p>
          </section>

          <section className="card" aria-labelledby="h-econ-export-policy" style={{ marginTop: "1rem" }}>
            <div className="card-header">
              <h2 id="h-econ-export-policy">Kebijakan Ekspor Grid (Permen ESDM 2/2024)</h2>
            </div>
            <div className="seg-group" role="group" aria-label="Kebijakan Ekspor Grid" style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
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
                    onClick={() =>
                      updateProject((p) => ({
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
              <div className="grid-2" style={{ marginTop: "0.75rem" }}>
                {numField(
                  "econ-zero-export-margin-pct",
                  "Margin Impor Minimum (%)",
                  project.simulation.dispatch_params.zero_export_min_import_pct ?? 0,
                  (v) =>
                    updateProject((p) => ({
                      ...p,
                      simulation: {
                        ...p.simulation,
                        dispatch_params: {
                          ...p.simulation.dispatch_params,
                          zero_export_min_import_pct: Math.max(0, Math.min(100, v)),
                        },
                      },
                    })),
                  { min: 0, max: 100, step: 0.5 },
                )}
                <div className="fld" style={{ justifyContent: "center" }}>
                  <p className="note" style={{ margin: 0 }}>
                    Batas aman agar relai daya balik PLN tidak trip, umumnya 2% sampai 5%.
                  </p>
                </div>
              </div>
            )}
          </section>

          <section className="card" aria-labelledby="h-econ-degradation" style={{ marginTop: "1rem" }}>
            <div className="card-header">
              <h2 id="h-econ-degradation">Degradasi &amp; Umur Proyek {project.simulation.project_lifetime_years} Tahun</h2>
            </div>
            <label className="chk" style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.75rem" }}>
              <input
                type="checkbox"
                checked={Boolean(fin.enable_multi_year_degradation)}
                onChange={(e) =>
                  patchFinance({
                    enable_multi_year_degradation: e.target.checked,
                    pv_degradation_pct_per_year: fin.pv_degradation_pct_per_year ?? 0.5,
                    bess_degradation_pct_per_year: fin.bess_degradation_pct_per_year ?? 2.0,
                    bess_replacement_year: fin.bess_replacement_year === undefined ? 12 : fin.bess_replacement_year,
                    bess_replacement_cost_pct: fin.bess_replacement_cost_pct ?? 60,
                    tariff_escalation_pct_per_year: fin.tariff_escalation_pct_per_year ?? 2.5,
                    fuel_escalation_pct_per_year: fin.fuel_escalation_pct_per_year ?? 2.0,
                    om_escalation_pct_per_year: fin.om_escalation_pct_per_year ?? 2.0,
                  })
                }
              />
              <span>Aktifkan Proyeksi Degradasi Multi-Tahun</span>
            </label>
            {Boolean(fin.enable_multi_year_degradation) && (
              <>
                {(active.pv || active.bess) && (
                  <div className="grid-2">
                    {active.pv &&
                      numField(
                        "econ-pv-deg-pct",
                        "Degradasi PV (%/thn)",
                        fin.pv_degradation_pct_per_year ?? 0.5,
                        (v) => patchFinance({ pv_degradation_pct_per_year: Math.max(0, Math.min(20, v)) }),
                        { min: 0, max: 20, step: 0.1 },
                      )}
                    {active.bess &&
                      numField(
                        "econ-bess-deg-pct",
                        "Degradasi BESS (%/thn)",
                        fin.bess_degradation_pct_per_year ?? 2.0,
                        (v) => patchFinance({ bess_degradation_pct_per_year: Math.max(0, Math.min(20, v)) }),
                        { min: 0, max: 20, step: 0.1 },
                      )}
                  </div>
                )}
                {active.bess && (
                  <div className="grid-2">
                    {nullableNumField(
                      "econ-bess-repl-yr",
                      "Tahun Penggantian BESS (kosongkan jika tanpa penggantian)",
                      fin.bess_replacement_year ?? null,
                      (v) => patchFinance({ bess_replacement_year: v === null ? null : Math.trunc(v) }),
                      "Tanpa penggantian",
                      { min: 1, max: project.simulation.project_lifetime_years, step: 1 },
                    )}
                    {numField(
                      "econ-bess-repl-pct",
                      "Biaya Penggantian BESS (% CAPEX BESS)",
                      fin.bess_replacement_cost_pct ?? 60,
                      (v) => patchFinance({ bess_replacement_cost_pct: Math.max(0, Math.min(200, v)) }),
                      { min: 0, max: 200, step: 5 },
                    )}
                  </div>
                )}
                <details className="inspector-accordion" style={{ marginTop: "0.75rem" }}>
                  <summary>
                    <span>Eskalasi Tahunan (Tarif PLN, Bahan Bakar, O&amp;M)</span>
                    <span className="unit tabular-nums">
                      {(fin.tariff_escalation_pct_per_year ?? 0).toFixed(1)}% / {(fin.fuel_escalation_pct_per_year ?? 0).toFixed(1)}% / {(fin.om_escalation_pct_per_year ?? 0).toFixed(1)}%
                    </span>
                  </summary>
                  <div className="inspector-accordion-body">
                    <div className="grid-2">
                      {numField(
                        "econ-esc-pln-pct",
                        "Tarif PLN (%/thn)",
                        fin.tariff_escalation_pct_per_year ?? 2.5,
                        (v) => patchFinance({ tariff_escalation_pct_per_year: v }),
                        { min: -10, max: 30, step: 0.1 },
                      )}
                      {numField(
                        "econ-esc-bbm-pct",
                        "Bahan Bakar (%/thn)",
                        fin.fuel_escalation_pct_per_year ?? 2.0,
                        (v) => patchFinance({ fuel_escalation_pct_per_year: v }),
                        { min: -10, max: 30, step: 0.1 },
                      )}
                    </div>
                    <div className="grid-2">
                      {numField(
                        "econ-esc-om-pct",
                        "O&M (%/thn)",
                        fin.om_escalation_pct_per_year ?? 2.0,
                        (v) => patchFinance({ om_escalation_pct_per_year: v }),
                        { min: -10, max: 30, step: 0.1 },
                      )}
                    </div>
                  </div>
                </details>
              </>
            )}
          </section>

          <section className="card" aria-labelledby="h-econ-esdm-emissions" style={{ marginTop: "1rem" }}>
            <div className="card-header">
              <h2 id="h-econ-esdm-emissions">Sistem Grid Wilayah (Faktor Emisi ESDM)</h2>
            </div>
            <div className="grid-2">
              <div className="fld">
                <label htmlFor="econ-esdm-region">Sistem Grid Wilayah (Faktor Emisi ESDM)</label>
                <select
                  id="econ-esdm-region"
                  value={
                    fin.custom_grid_emission_factor_kg_per_kwh != null
                      ? "custom"
                      : (fin.grid_emission_region ?? "jamali")
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "custom") {
                      patchFinance({
                        custom_grid_emission_factor_kg_per_kwh:
                          fin.custom_grid_emission_factor_kg_per_kwh ?? fin.grid_emission_factor_kg_co2e_per_kwh ?? 0.80,
                      });
                    } else {
                      const ef = getEsdmGridEmissionFactor(val);
                      patchFinance({
                        grid_emission_region: val,
                        custom_grid_emission_factor_kg_per_kwh: null,
                        grid_emission_factor_kg_co2e_per_kwh: ef,
                      });
                    }
                  }}
                >
                  {ESDM_GRID_REGIONS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.labelId} - {r.factorKgPerKwh.toFixed(2).replace(".", ",")} kg CO2e/kWh
                    </option>
                  ))}
                  <option value="custom">Input Manual</option>
                </select>
              </div>
              {fin.custom_grid_emission_factor_kg_per_kwh != null ? (
                numField(
                  "econ-esdm-custom-ef",
                  "Faktor Emisi Manual (kg CO2e/kWh)",
                  fin.custom_grid_emission_factor_kg_per_kwh,
                  (v) =>
                    patchFinance({
                      custom_grid_emission_factor_kg_per_kwh: Math.max(0, v),
                      grid_emission_factor_kg_co2e_per_kwh: Math.max(0, v),
                    }),
                  { min: 0, step: 0.01 },
                )
              ) : (
                <div className="fld">
                  <label htmlFor="econ-esdm-ef-readonly">Faktor Emisi Aktif (Ditjen Gatrik ESDM)</label>
                  <input
                    id="econ-esdm-ef-readonly"
                    type="text"
                    readOnly
                    className="tabular-nums"
                    value={`${getEsdmGridEmissionFactor(fin.grid_emission_region).toFixed(2)} kg CO2e/kWh`}
                  />
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {activeTab === "capex" && (
        <CapexBoqPanel
          project={project}
          lang={lang}
          curr={curr}
          patchFinance={patchFinance}
          pctField={pctField}
          onPreviewChange={setCapexPreview}
        />
      )}

      {activeTab === "financing" && (
        <div id="econ-panel-financing" role="tabpanel" aria-labelledby="econ-tab-financing">
          <section className="card" aria-labelledby="h-econ-financing">
            <div className="card-header"><h2 id="h-econ-financing">{tabLabels.financing}</h2></div>
            <div className="grid-2">
              {pctField("econ-jcm", tr(lang, "Grant / JCM Ratio (%)", "Rasio Hibah / JCM (%)", "補助金・JCM比率（%）"), fin.jcm_grant_ratio, (v) => patchFinance({ jcm_grant_ratio: v }))}
              {pctField("econ-equity", tr(lang, "Equity Ratio (%)", "Rasio Ekuitas (%)", "資本比率（%）"), fin.equity_ratio, (v) => patchFinance({ equity_ratio: v }))}
            </div>
            <div className="grid-2">
              <div className="fld">
                <label htmlFor="econ-debt-derived">{tr(lang, "Debt Ratio, automatic (%)", "Rasio Utang Otomatis (%)", "債務比率、自動（%）")}</label>
                <input id="econ-debt-derived" type="text" readOnly value={formatPercent(debtRatio, lang, 2)} aria-describedby="econ-debt-note" />
                <p className="note" id="econ-debt-note">100% dikurangi JCM dan ekuitas. {fundingError ?? tr(lang, "The mix is valid for preview.", "Campuran valid untuk pratinjau.", "構成はプレビュー可能です。")}</p>
              </div>
              {numField("econ-grant-simple", `${tr(lang, "Capital Grant, Simple Mode", "Hibah Modal Mode Ringkas", "資本補助金、シンプルモード")} (${curr})`, fin.capital_grant_amount, (v) => patchFinance({ capital_grant_amount: v }), { min: 0 })}
            </div>
            {(fin.finance_mode === "project_finance" && debtRatio > 1e-9) ? (
              <>
                <div className="grid-2">
                  {pctField("econ-debt-rate", tr(lang, "Debt Interest Rate (%/yr)", "Suku Bunga Utang (%/thn)", "借入金利（%/年）"), fin.debt_interest_rate, (v) => patchFinance({ debt_interest_rate: v }))}
                  {numField("econ-tenor", tr(lang, "Loan Tenor (years)", "Tenor Utang (tahun)", "借入期間（年）"), fin.loan_tenor_years, (v) => patchFinance({ loan_tenor_years: Math.trunc(v) }), { min: 0, max: 40 })}
                </div>
                <div className="grid-2">
                  {nullableNumField("econ-grace", tr(lang, "Grace Period (years, blank follows construction)", "Masa Tenggang (tahun, kosongkan untuk mengikuti konstruksi)", "据置期間（年、空欄は建設期間に従う）"), fin.grace_period_years, (v) => patchFinance({ grace_period_years: v === null ? null : Math.trunc(v) }), tr(lang, "Follow construction", "Ikuti konstruksi", "建設期間に従う"), { min: 0, max: 10 })}
                  {nullableNumField("econ-coe", tr(lang, "Cost of Equity (%, blank follows discount rate)", "Cost of Equity (%, kosongkan untuk mengikuti diskonto)", "資本コスト（%、空欄は割引率に従う）"), fin.cost_of_equity === null ? null : pctInputValue(fin.cost_of_equity), (v) => patchFinance({ cost_of_equity: v === null ? null : v / 100 }), tr(lang, "Follow discount rate", "Ikuti diskonto", "割引率に従う"), { step: 0.1 })}
                </div>
              </>
            ) : (
              <p className="note" style={{ marginBottom: "0.75rem" }}>
                {tr(
                  lang,
                  "Bank loan parameters (tenor, interest rate, grace period) are hidden because Debt Ratio is 0% or Simple Mode is active.",
                  "Parameter pinjaman bank (tenor, suku bunga, masa tenggang) disembunyikan karena Rasio Utang 0% atau Mode Ringkas aktif.",
                  "負債比率が0%またはシンプルモードのため、銀行融資パラメータ（期間・金利・据置期間）は非表示です。",
                )}
              </p>
            )}
            <div className="grid-2">
              {nullableNumField("econ-wacc-override", "WACC Override (%, kosongkan untuk otomatis)", fin.wacc_override === null ? null : pctInputValue(fin.wacc_override), (v) => patchFinance({ wacc_override: v === null ? null : v / 100 }), "Otomatis dari backend", { step: 0.1 })}
            </div>
            <p className="note">{tr(lang, "WACC, IDC, debt schedule, and DSCR are calculated by the backend. This page does not recalculate them.", "WACC, IDC, jadwal utang, dan DSCR dihitung backend. Halaman ini tidak menghitung ulang angka tersebut.", "WACC、IDC、債務スケジュール、DSCRはバックエンドが計算します。")}</p>
          </section>
        </div>
      )}

      {activeTab === "tariffs" && (
        <div id="econ-panel-tariffs" role="tabpanel" aria-labelledby="econ-tab-tariffs">
          <section className="card" aria-labelledby="h-econ-tariffs">
            <div className="card-header"><h2 id="h-econ-tariffs">{tabLabels.tariffs}</h2></div>

            {!active.grid ? (
              <div style={{ marginBottom: "1rem" }}>
                <div
                  className={(fin.ppa_tariff_idr_per_kwh ?? fin.electricity_tariff_per_kwh) <= 0 ? "state bad" : "warn"}
                  role="note"
                  style={{ marginBottom: "0.75rem" }}
                >
                  <p style={{ margin: 0 }}>
                    {tr(
                      lang,
                      "Off-Grid Mode is active: Electricity Sale Tariff (PPA) is required (> 0) so NPV, IRR, and Payback can be calculated.",
                      "Mode Off-Grid aktif: Tarif Jual Listrik (PPA) wajib diisi (> 0) agar perhitungan NPV, IRR, dan Payback dapat dijalankan.",
                      "オフグリッドモードが有効です。NPV・IRR・回収期間を計算するため、売電単価（PPA > 0）の入力が必須です。",
                    )}
                  </p>
                </div>
                <div className="grid-2">
                  <NumericUnitInput
                    id="econ-offgrid-ppa"
                    label={tr(
                      lang,
                      `Off-Grid Electricity Sale Tariff / PPA (${curr}/kWh)`,
                      `Tarif Jual Listrik / PPA Off-Grid (${curr}/kWh)`,
                      `オフグリッド売電単価 / PPA (${curr}/kWh)`,
                    )}
                    value={fin.ppa_tariff_idr_per_kwh ?? fin.electricity_tariff_per_kwh}
                    currency={curr}
                    lang={lang}
                    min={0}
                    prefix={curr === "IDR" ? "Rp" : curr}
                    suffix="/ kWh"
                    showCompactHint={false}
                    onValue={(v) => patchFinance({ ppa_tariff_idr_per_kwh: v, electricity_tariff_per_kwh: v })}
                  />
                </div>
              </div>
            ) : (
              <>
                <div className="fld" style={{ marginBottom: "1rem" }}>
                  <span className="lbl" style={{ display: "block", marginBottom: "0.35rem" }}>
                    {tr(lang, "Grid Tariff Mode", "Mode Tarif Listrik PLN", "系統電力料金モード")}
                  </span>
                  <div className="seg" role="group" aria-label={tr(lang, "Grid Tariff Mode", "Mode Tarif Listrik PLN", "系統電力料金モード")}>
                <button
                  type="button"
                  className={`seg-btn ${(fin.tariff_mode ?? "flat") === "flat" ? "active" : ""}`}
                  aria-pressed={(fin.tariff_mode ?? "flat") === "flat"}
                  onClick={() => patchFinance({ tariff_mode: "flat" })}
                >
                  {tr(lang, "Flat Tariff (1 Price)", "Tarif Flat (1 Harga)", "フラット料金（単一）")}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${fin.tariff_mode === "pln_tou" ? "active" : ""}`}
                  aria-pressed={fin.tariff_mode === "pln_tou"}
                  onClick={() =>
                    patchFinance({
                      tariff_mode: "pln_tou",
                      lwbp_tariff_idr_per_kwh: fin.lwbp_tariff_idr_per_kwh ?? fin.grid_import_tariff_per_kwh,
                      wbp_multiplier_k: fin.wbp_multiplier_k ?? 1.4,
                      wbp_start_hour: fin.wbp_start_hour ?? 18,
                      wbp_end_hour: fin.wbp_end_hour ?? 22,
                      minimum_charge_hours: fin.minimum_charge_hours ?? 40,
                    })
                  }
                >
                  {tr(lang, "PLN TOU Tariff (WBP & LWBP)", "Tarif TOU PLN (WBP & LWBP)", "PLN時間帯別料金（WBP・LWBP）")}
                </button>
              </div>
            </div>

            {fin.tariff_mode === "pln_tou" && (() => {
              const lwbpVal = fin.lwbp_tariff_idr_per_kwh ?? fin.grid_import_tariff_per_kwh;
              const kVal = fin.wbp_multiplier_k ?? 1.4;
              const computedWbp = fin.wbp_tariff_idr_per_kwh ?? lwbpVal * kVal;
              const wbpStart = fin.wbp_start_hour ?? 18;
              const wbpEnd = fin.wbp_end_hour ?? 22;
              const rmHours = fin.minimum_charge_hours ?? 40;
              const rmKva = fin.contracted_power_kva ?? 500;
              return (
                <div className="card" style={{ marginBottom: "1rem", padding: "0.9rem", background: "var(--surface-subtle)" }}>
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", marginBottom: "0.75rem" }}>
                    <strong style={{ fontSize: "0.9rem" }}>
                      {tr(lang, "Quick PLN Tariff Templates [REAL DATA]", "Templat Golongan PLN Cepat [REAL DATA]", "PLN契約種別テンプレート [REAL DATA]")}
                    </strong>
                    <div className="actions-inline">
                      <button
                        type="button"
                        className="btn btn-sm ghost"
                        onClick={() =>
                          patchFinance({
                            lwbp_tariff_idr_per_kwh: 1444.7,
                            wbp_multiplier_k: 1.4,
                            wbp_tariff_idr_per_kwh: null,
                            wbp_start_hour: 18,
                            wbp_end_hour: 22,
                            minimum_charge_hours: 40,
                            electricity_tariff_per_kwh: 1444.7,
                            grid_import_tariff_per_kwh: 1444.7,
                          })
                        }
                      >
                        B-2 / I-2 (TR)
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm ghost"
                        onClick={() =>
                          patchFinance({
                            lwbp_tariff_idr_per_kwh: 1035.78,
                            wbp_multiplier_k: 1.5,
                            wbp_tariff_idr_per_kwh: null,
                            wbp_start_hour: 18,
                            wbp_end_hour: 22,
                            minimum_charge_hours: 40,
                            electricity_tariff_per_kwh: 1035.78,
                            grid_import_tariff_per_kwh: 1035.78,
                          })
                        }
                      >
                        B-3 / I-3 (TM &gt; 200 kVA)
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm ghost"
                        onClick={() =>
                          patchFinance({
                            lwbp_tariff_idr_per_kwh: 996.74,
                            wbp_multiplier_k: 1.4,
                            wbp_tariff_idr_per_kwh: null,
                            wbp_start_hour: 18,
                            wbp_end_hour: 22,
                            minimum_charge_hours: 40,
                            electricity_tariff_per_kwh: 996.74,
                            grid_import_tariff_per_kwh: 996.74,
                          })
                        }
                      >
                        I-4 (TT &gt;= 30 MVA)
                      </button>
                    </div>
                  </div>

                  <div className="grid-2">
                    {numField(
                      "econ-lwbp-tariff",
                      tr(lang, `LWBP Tariff (${curr}/kWh)`, `Tarif LWBP (${curr}/kWh)`, `LWBP単価 (${curr}/kWh)`),
                      lwbpVal,
                      (v) => patchFinance({ lwbp_tariff_idr_per_kwh: v }),
                      { min: 0, step: 1 },
                    )}
                    {numField(
                      "econ-wbp-k",
                      tr(lang, "PLN K-Factor (WBP Multiplier)", "Faktor K PLN (Pengali WBP)", "PLN K係数（WBP倍率）"),
                      kVal,
                      (v) => patchFinance({ wbp_multiplier_k: Math.max(0.1, v) }),
                      { min: 0.1, max: 5, step: 0.05 },
                    )}
                  </div>

                  <div className="grid-2">
                    <div className="fld">
                      <label htmlFor="econ-wbp-effective">{tr(lang, "Effective WBP Tariff (LWBP x K)", "Tarif WBP Efektif (LWBP x K)", "実効WBP単価（LWBP x K）")}</label>
                      <input
                        id="econ-wbp-effective"
                        type="text"
                        readOnly
                        className="tabular-nums"
                        value={`${formatCurrency(computedWbp, curr, lang, 2)}/kWh`}
                      />
                    </div>
                    {nullableNumField(
                      "econ-wbp-manual",
                      tr(lang, `Manual WBP Tariff Override (${curr}/kWh)`, `Tarif WBP Manual, opsional (${curr}/kWh)`, `手動WBP単価上書き (${curr}/kWh)`),
                      fin.wbp_tariff_idr_per_kwh ?? null,
                      (v) => patchFinance({ wbp_tariff_idr_per_kwh: v }),
                      tr(lang, "Auto (LWBP x K)", "Otomatis (LWBP x K)", "自動（LWBP x K）"),
                      { min: 0, step: 1 },
                    )}
                  </div>

                  <div className="grid-2">
                    {numField(
                      "econ-wbp-start",
                      tr(lang, "WBP Start Hour (0-23)", "Jam Mulai WBP (0-23)", "WBP開始時刻 (0-23)"),
                      wbpStart,
                      (v) => patchFinance({ wbp_start_hour: Math.max(0, Math.min(23, Math.trunc(v))) }),
                      { min: 0, max: 23, step: 1 },
                    )}
                    {numField(
                      "econ-wbp-end",
                      tr(lang, "WBP End Hour (1-24)", "Jam Selesai WBP (1-24)", "WBP終了時刻 (1-24)"),
                      wbpEnd,
                      (v) => patchFinance({ wbp_end_hour: Math.max(1, Math.min(24, Math.trunc(v))) }),
                      { min: 1, max: 24, step: 1 },
                    )}
                  </div>
                  <p className="note tabular-nums" style={{ marginTop: "0.25rem" }}>
                    {tr(
                      lang,
                      `Peak window: ${String(wbpStart).padStart(2, "0")}:00 - ${String(wbpEnd).padStart(2, "0")}:00.`,
                      `Rentang Jam WBP aktif: ${String(wbpStart).padStart(2, "0")}:00 sampai ${String(wbpEnd).padStart(2, "0")}:00.`,
                      `ピーク時間帯: ${String(wbpStart).padStart(2, "0")}:00 - ${String(wbpEnd).padStart(2, "0")}:00`,
                    )}
                  </p>

                  <details className="inspector-accordion" style={{ marginTop: "0.75rem" }} open={Boolean(fin.apply_minimum_charge)}>
                    <summary>
                      <span>{tr(lang, "PLN Minimum Charge (RM 40 Hours)", "Rekening Minimum PLN (RM 40 Jam Nyala)", "PLN最低料金（RM 40時間）")}</span>
                      <span className="unit">{fin.apply_minimum_charge ? tr(lang, "Active", "Aktif", "有効") : tr(lang, "Optional", "Opsional", "任意")}</span>
                    </summary>
                    <div className="inspector-accordion-body">
                      <label className="chk" style={{ marginBottom: "0.65rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <input
                          type="checkbox"
                          checked={Boolean(fin.apply_minimum_charge)}
                          onChange={(e) => patchFinance({ apply_minimum_charge: e.target.checked })}
                        />
                        <span>{tr(lang, "Apply PLN Minimum Charge (40 x kVA x LWBP)", "Aktifkan Rekening Minimum PLN (RM = Jam Nyala x kVA x Tarif LWBP)", "PLN最低料金を適用する")}</span>
                      </label>
                      <div className="grid-2">
                        {numField(
                          "econ-rm-kva",
                          tr(lang, "Contracted Power (kVA)", "Daya Tersambung (kVA)", "契約電力 (kVA)"),
                          rmKva,
                          (v) => patchFinance({ contracted_power_kva: v }),
                          { min: 0, step: 10 },
                        )}
                        {numField(
                          "econ-rm-hours",
                          tr(lang, "Minimum Operating Hours", "Jam Nyala Minimum", "最低稼働時間"),
                          rmHours,
                          (v) => patchFinance({ minimum_charge_hours: v }),
                          { min: 0, step: 1 },
                        )}
                      </div>
                      {fin.apply_minimum_charge && (
                        <p className="note tabular-nums">
                          {tr(
                            lang,
                            `Monthly RM floor: ${formatCurrency(rmHours * rmKva * lwbpVal, curr, lang, 0)} / month.`,
                            `Batas Rekening Minimum bulanan: ${formatCurrency(rmHours * rmKva * lwbpVal, curr, lang, 0)} / bulan.`,
                            `月額最低料金下限: ${formatCurrency(rmHours * rmKva * lwbpVal, curr, lang, 0)} / 月`,
                          )}
                        </p>
                      )}
                    </div>
                  </details>
                </div>
              );
            })()}
              </>
            )}

            {active.grid && (
              <>
                <div className="grid-2">
                  <div className="fld">
                    <label htmlFor="econ-rev">{tr(lang, "Revenue Mode", "Mode Pendapatan", "収益モード")}</label>
                    <select id="econ-rev" value={fin.revenue_mode} onChange={(e) => patchFinance({ revenue_mode: e.target.value as Finance["revenue_mode"] })}>
                      <option value="avoided_cost">Penghematan Biaya Listrik (Avoided Cost)</option>
                      <option value="ppa_generation">Penjualan Listrik PPA</option>
                    </select>
                  </div>
                  {numField("econ-tariff", `${tr(lang, "Reference / PPA Tariff", "Tarif Acuan / PPA", "基準・PPA料金")} (${curr}/kWh)`, fin.electricity_tariff_per_kwh, (v) => patchFinance({ electricity_tariff_per_kwh: v }), { min: 0 })}
                </div>
                <div className="grid-2">
                  {numField("econ-grid-imp", `${tr(lang, "Grid Import Tariff", "Tarif Impor Grid", "系統輸入料金")} (${curr}/kWh)`, fin.grid_import_tariff_per_kwh, (v) => patchFinance({ grid_import_tariff_per_kwh: v }), { min: 0 })}
                  {numField("econ-grid-exp", `${tr(lang, "Grid Export Tariff", "Tarif Ekspor Grid", "系統輸出料金")} (${curr}/kWh)`, fin.grid_export_tariff_per_kwh, (v) => patchFinance({ grid_export_tariff_per_kwh: v }), { min: 0 })}
                </div>
              </>
            )}
            <div className="grid-2">
              {pctField("econ-esc-tar", tr(lang, "Tariff Escalation (%/yr)", "Eskalasi Tarif (%/thn)", "料金上昇率（%/年）"), fin.tariff_escalation_rate, (v) => patchFinance({ tariff_escalation_rate: v }))}
              {pctField("econ-esc-om", tr(lang, "O&M Inflation (%/yr)", "Inflasi O&M (%/thn)", "O&M上昇率（%/年）"), fin.om_escalation_rate, (v) => patchFinance({ om_escalation_rate: v }))}
            </div>
            {(active.biomass || active.diesel) && (
              <div className="grid-2">
                {pctField("econ-esc-fuel", tr(lang, "Fuel Escalation (%/yr)", "Eskalasi Harga Bahan Bakar (%/thn)", "燃料価格上昇率（%/年）"), fin.fuel_escalation_rate, (v) => patchFinance({ fuel_escalation_rate: v }))}
                {numField("econ-fuel-step", tr(lang, "Fuel Escalation Step (years)", "Interval Kenaikan Bahan Bakar (tahun)", "燃料価格上昇間隔（年）"), fin.fuel_escalation_step_years, (v) => patchFinance({ fuel_escalation_step_years: Math.max(1, Math.trunc(v || 1)) }), { min: 1, max: 40 })}
              </div>
            )}
            {(active.pv || active.bess) && (
              <div className="grid-2">
                {active.pv && pctField("econ-pv-om", "O&M PV (% dari CAPEX/thn)", fin.pv_om_fraction_of_capex, (v) => patchFinance({ pv_om_fraction_of_capex: v }))}
                {active.bess && numField("econ-bess-om", `O&M BESS (${curr}/kWh/thn)`, fin.bess_fixed_om_per_kwh_year, (v) => patchFinance({ bess_fixed_om_per_kwh_year: v }), { min: 0 })}
              </div>
            )}
            <div className="grid-2">
              {pctField("econ-insurance", tr(lang, "Annual Insurance (% of CAPEX incl. IDC)", "Asuransi Tahunan (% dari CAPEX termasuk IDC)", "年間保険料（IDC含むCAPEXの%）"), fin.insurance_fraction_of_capex_incl_idc, (v) => patchFinance({ insurance_fraction_of_capex_incl_idc: v }))}
              {pctField("econ-om-vat", tr(lang, "Creditable O&M VAT (%)", "PPN O&M Dapat Dikreditkan (%)", "控除可能なO&M VAT（%）"), fin.om_vat_creditable_fraction, (v) => patchFinance({ om_vat_creditable_fraction: v }))}
            </div>
            {active.pv && (
              <div className="grid-2">
                {nullableNumField("econ-inv-yr", tr(lang, "Inverter Replacement Year (blank if none)", "Tahun Penggantian Inverter (kosongkan jika tidak ada)", "インバータ交換年（なしは空欄）"), fin.inverter_replacement_year, (v) => patchFinance({ inverter_replacement_year: v === null ? null : Math.trunc(v) }), tr(lang, "No replacement", "Tidak ada penggantian", "交換なし"), { min: 1, max: project.simulation.project_lifetime_years })}
                {numField("econ-inv-cost", `${tr(lang, "Inverter Replacement Cost", "Biaya Penggantian Inverter", "インバータ交換費用")} (${curr})`, fin.inverter_replacement_cost, (v) => patchFinance({ inverter_replacement_cost: v }), { min: 0 })}
              </div>
            )}
            {(active.bess || active.pv) && (
              <div className="grid-2">
                {active.bess && numField("econ-bess-life", tr(lang, "BESS Design Life (years)", "Umur Desain BESS (tahun)", "BESS設計寿命（年）"), fin.bess_design_life_years, (v) => patchFinance({ bess_design_life_years: v }), { min: 0.5, max: 30, step: 0.5 })}
                {active.pv && numField("econ-inv-life", tr(lang, "PV Inverter Design Life (years)", "Umur Desain Inverter PV (tahun)", "PVインバータ設計寿命（年）"), fin.inverter_design_life_years, (v) => patchFinance({ inverter_design_life_years: v }), { min: 0.5, max: 30, step: 0.5 })}
              </div>
            )}
            {(active.biomass || active.diesel) && (
              <div className="grid-2">
                {active.biomass && numField("econ-bio-life", tr(lang, "Biomass Overhaul Life (years)", "Umur Overhaul Biomass (tahun)", "バイオマスオーバーホール寿命（年）"), fin.biomass_overhaul_life_years, (v) => patchFinance({ biomass_overhaul_life_years: v }), { min: 0.5, max: 30, step: 0.5 })}
                {active.diesel && numField("econ-diesel-life", tr(lang, "Diesel Overhaul Life (years)", "Umur Overhaul Diesel (tahun)", "ディーゼルオーバーホール寿命（年）"), fin.diesel_overhaul_life_years, (v) => patchFinance({ diesel_overhaul_life_years: v }), { min: 0.5, max: 30, step: 0.5 })}
              </div>
            )}
            <div className="grid-2">
              {numField("econ-emission", tr(lang, "Grid Emission Factor (kg CO2e/kWh)", "Faktor Emisi Grid (kg CO2e/kWh)", "系統排出係数（kg CO2e/kWh）"), fin.grid_emission_factor_kg_co2e_per_kwh, (v) => patchFinance({ grid_emission_factor_kg_co2e_per_kwh: v }), { min: 0, step: 0.01 })}
              {pctField("econ-replacement-esc", tr(lang, "Replacement Escalation (%/yr)", "Eskalasi Biaya Penggantian (%/thn)", "交換費用上昇率（%/年）"), fin.replacement_escalation_rate, (v) => patchFinance({ replacement_escalation_rate: v }))}
            </div>
          </section>
        </div>
      )}

      {activeTab === "tax" && (
        <div id="econ-panel-tax" role="tabpanel" aria-labelledby="econ-tab-tax">
          <section className="card" aria-labelledby="h-econ-tax">
            <div className="card-header"><h2 id="h-econ-tax">{tabLabels.tax}</h2></div>
            <div className="grid-2">
              <div className="fld">
                <label htmlFor="econ-tax-model">{tr(lang, "Tax Model", "Model Pajak", "税金モデル")}</label>
                <select id="econ-tax-model" value={fin.tax_model} onChange={(e) => patchFinance({ tax_model: e.target.value as Finance["tax_model"] })}>
                  <option value="pre_tax">Sebelum Pajak (Pre-Tax)</option>
                  <option value="after_tax">Setelah Pajak (After-Tax)</option>
                </select>
              </div>
              {pctField("econ-tax-credit", tr(lang, "Investment Tax Credit (%)", "Kredit Pajak Investasi (%)", "投資税額控除（%）"), fin.tax_credit_fraction, (v) => patchFinance({ tax_credit_fraction: v }))}
            </div>
            <div className="grid-2">
              {pctField("econ-main-share", tr(lang, "Main Equipment CAPEX Share (%)", "Porsi CAPEX Peralatan Utama (%)", "主要設備CAPEX割合（%）"), fin.main_equipment_capex_share, (v) => patchFinance({ main_equipment_capex_share: v }))}
              {numField("econ-main-life", tr(lang, "Main Equipment Useful Life (years)", "Masa Manfaat Peralatan Utama (tahun)", "主要設備耐用年数（年）"), fin.main_equipment_useful_life_years, (v) => patchFinance({ main_equipment_useful_life_years: Math.trunc(v) }), { min: 1, max: 40 })}
            </div>
            <div className="grid-2">
              {numField("econ-other-life", tr(lang, "Other Assets Useful Life (years)", "Masa Manfaat Aset Lain (tahun)", "その他資産耐用年数（年）"), fin.other_assets_useful_life_years, (v) => patchFinance({ other_assets_useful_life_years: Math.trunc(v) }), { min: 1, max: 40 })}
              {pctField("econ-corp-tax", tr(lang, "Standard Corporate Tax Rate (%)", "Tarif PPh Badan Standar (%)", "標準法人税率（%）"), fin.corporate_tax_rate, (v) => patchFinance({ corporate_tax_rate: v }))}
            </div>
            <div className="grid-2">
              {numField("econ-tax-free", tr(lang, "Tax Holiday, Exempt Years", "Tax Holiday, Tahun Bebas Pajak", "免税期間（年）"), fin.tax_exempt_years, (v) => patchFinance({ tax_exempt_years: Math.trunc(v) }), { min: 0, max: 40 })}
              {numField("econ-tax-reduced-years", tr(lang, "Reduced Tax Years", "Tahun Tarif Pajak Diskon", "軽減税率期間（年）"), fin.reduced_tax_years, (v) => patchFinance({ reduced_tax_years: Math.trunc(v) }), { min: 0, max: 40 })}
            </div>
            <div className="grid-2">
              {pctField("econ-tax-reduced-rate", tr(lang, "Reduced Tax Rate (%)", "Tarif Pajak Diskon (%)", "軽減税率（%）"), fin.reduced_tax_rate, (v) => patchFinance({ reduced_tax_rate: v }))}
            </div>
            <p className="note">{tr(lang, "Depreciation, tax holiday, income tax, FCFF, and FCFE are calculated by the backend. This form only sends the assumptions.", "Depresiasi, tax holiday, pajak penghasilan, FCFF, dan FCFE dihitung backend. Formulir ini hanya mengirim asumsinya.", "減価償却、免税、所得税、FCFF、FCFEはバックエンドが計算します。本フォームは前提条件を送信するだけです。")}</p>
          </section>
        </div>
      )}
    </HybridShell>
  );
}

