"use client";

import { InfoPopoverButton } from "@/components/hybrid/InfoPopoverButton";
import { ProjectFinanceKpiStrip } from "@/components/hybrid/ProjectFinancePanel";
import { getEsdmRegionLabel } from "@/lib/economics-helpers";
import { formatCompactCurrency, formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";
import { tr, type usePreferences } from "@/lib/preferences";

type DashboardLang = ReturnType<typeof usePreferences>["lang"];

interface KpiSummaryStripProps {
  config: HybridProjectConfig;
  result: HybridSimulateResponse;
  curr: string;
  lang: DashboardLang;
  activeInfoId: string | null;
  onToggleInfo: (id: string) => void;
  onOpenFinanceTab: () => void;
}

export default function KpiSummaryStrip({
  config,
  result,
  curr,
  lang,
  activeInfoId,
  onToggleInfo,
  onOpenFinanceTab,
}: KpiSummaryStripProps) {
  const fin = result.finance_summary;
  const pfSummary = result.project_finance_summary ?? null;
  const em = result.emissions_summary;

  return (
    <>
      {pfSummary ? (
        <section className="card" aria-labelledby="h-executive-summary">
          <div className="card-header">
            <div>
              <h2 id="h-executive-summary">
                {tr(lang, "Executive Summary", "Ringkasan Eksekutif", "エグゼクティブサマリー")}
              </h2>
              <p className="note" style={{ margin: "0.2rem 0 0" }}>
                {tr(
                  lang,
                  "Primary investment decision metrics after construction period, tax, and project costs.",
                  "Acuan utama keputusan investasi setelah masa konstruksi, pajak, dan biaya proyek.",
                  "建設期間・税金・諸費用を反映した投資判断の主要指標。",
                )}
              </p>
            </div>
            <span className="chip">
              {tr(
                lang,
                "Basis: Project Finance (After-Tax & Construction)",
                "Basis: Project Finance (Setelah Pajak & Konstruksi)",
                "基準: プロジェクトファイナンス（税引後・建設期込）",
              )}
            </span>
          </div>

          <div className="kpis">
            <div className="kpi">
              <div className="kpi-head-row">
                <span>{tr(lang, "Total Investment (CAPEX + IDC)", "Total Investasi (CAPEX + IDC)", "総投資額（CAPEX + IDC）")}</span>
                <InfoPopoverButton
                  id="exec-capex"
                  label={tr(
                    lang,
                    "Explanation of Total Investment CAPEX and IDC",
                    "Penjelasan metrik Total Investasi CAPEX dan IDC",
                    "総投資額（CAPEX + IDC）の説明",
                  )}
                  title="CAPEX + IDC & WACC"
                  description={tr(
                    lang,
                    "Total capital cost including Interest During Construction (IDC) accrued before operation starts. WACC is the blended cost of debt and equity.",
                    "Total kebutuhan modal termasuk bunga pinjaman selama masa konstruksi (IDC) sebelum pembangkit beroperasi. WACC adalah biaya modal rata-rata tertimbang antara utang dan ekuitas.",
                    "運転開始前の建設中利息（IDC）を含む総資本コストです。WACCは負債と自己資本の加重平均資本コストです。",
                  )}
                  isOpen={activeInfoId === "exec-capex"}
                  onToggle={onToggleInfo}
                />
              </div>
              <b className="tabular-nums">{formatCompactCurrency(pfSummary.total_capex_incl_idc, curr, lang)}</b>
              <span className="tabular-nums">
                IDC {formatCompactCurrency(pfSummary.total_idc, curr, lang)}, WACC {formatPercent(pfSummary.wacc_nominal, lang, 1)}
              </span>
            </div>

            <div className="kpi">
              <div className="kpi-head-row">
                <span>{tr(lang, "Project IRR & NPV", "Project IRR & NPV", "プロジェクトIRR・NPV")}</span>
                <InfoPopoverButton
                  id="exec-project-irr"
                  label={tr(
                    lang,
                    "Explanation of Project IRR and NPV",
                    "Penjelasan metrik Project IRR dan NPV",
                    "プロジェクトIRR・NPVの説明",
                  )}
                  title="Project IRR & NPV (FCFF)"
                  description={tr(
                    lang,
                    "Whole-project return after corporate tax and before debt service (Free Cash Flow to Firm), discounted at WACC across construction and operation years.",
                    "Imbal hasil proyek secara utuh setelah pajak badan tetapi sebelum cicilan utang (FCFF), didiskontokan dengan WACC sepanjang masa konstruksi dan operasi.",
                    "法人税控除後・債務返済前（FCFF）のプロジェクト全体の収益性で、建設期と運転期を通じてWACCで割り引かれます。",
                  )}
                  isOpen={activeInfoId === "exec-project-irr"}
                  onToggle={onToggleInfo}
                />
              </div>
              <b className="accent tabular-nums">
                {pfSummary.project_irr !== null
                  ? formatPercent(pfSummary.project_irr, lang, 2)
                  : tr(lang, "N/A", "Tidak tersedia", "該当なし")}
              </b>
              <span className="tabular-nums">
                NPV {formatCompactCurrency(pfSummary.project_npv_at_wacc, curr, lang)}
              </span>
              <span className="tabular-nums">
                Payback:{" "}
                {pfSummary.project_payback_years !== null
                  ? `${formatNumber(pfSummary.project_payback_years, lang, 2)} ${tr(lang, "yrs", "thn", "年")}`
                  : tr(lang, "Not recovered", "Belum balik modal", "期間内未回収")}
              </span>
            </div>

            <div className="kpi">
              <div className="kpi-head-row">
                <span>{tr(lang, "Equity IRR & NPV", "Equity IRR & NPV", "エクイティIRR・NPV")}</span>
                <InfoPopoverButton
                  id="exec-equity-irr"
                  label={tr(
                    lang,
                    "Explanation of Equity IRR and NPV",
                    "Penjelasan metrik Equity IRR dan NPV",
                    "エクイティIRR・NPVの説明",
                  )}
                  title="Equity IRR & NPV (FCFE)"
                  description={tr(
                    lang,
                    "Shareholder return after loan principal and interest payments (FCFE), compared against Cost of Equity (CoE). Equity NPV is negative when Equity IRR is below CoE.",
                    "Imbal hasil khusus pemegang saham sesudah membayar pokok dan bunga utang (FCFE), dibandingkan terhadap target Cost of Equity (CoE). Equity NPV bernilai negatif bila Equity IRR di bawah CoE.",
                    "元利返済後（FCFE）の株主利回りで、株主資本コスト（CoE）と比較されます。IRRがCoEを下回るとNPVは負になります。",
                  )}
                  isOpen={activeInfoId === "exec-equity-irr"}
                  onToggle={onToggleInfo}
                />
              </div>
              <b className={`${pfSummary.equity_npv_at_coe < 0 ? "neg" : "pos"} tabular-nums`}>
                {pfSummary.equity_irr !== null
                  ? formatPercent(pfSummary.equity_irr, lang, 2)
                  : tr(lang, "N/A", "Tidak tersedia", "該当なし")}
              </b>
              <span className="tabular-nums">
                NPV {formatCompactCurrency(pfSummary.equity_npv_at_coe, curr, lang)} (
                {pfSummary.equity_npv_at_coe < 0
                  ? tr(lang, "Below CoE", "Di bawah CoE", "CoE未満")
                  : tr(lang, "Meets CoE", "Memenuhi CoE", "CoE以上")}
                )
              </span>
              <span className="tabular-nums">
                {tr(lang, "Target CoE", "Target CoE", "目標CoE")} {formatPercent(pfSummary.cost_of_equity_nominal, lang, 1)}, Payback{" "}
                {pfSummary.equity_payback_years !== null
                  ? `${formatNumber(pfSummary.equity_payback_years, lang, 2)} ${tr(lang, "yrs", "thn", "年")}`
                  : tr(lang, "Not recovered", "Belum balik modal", "期間内未回収")}
              </span>
            </div>

            <div className="kpi">
              <div className="kpi-head-row">
                <span>LCOE</span>
                <InfoPopoverButton
                  id="exec-lcoe"
                  label={tr(
                    lang,
                    "Explanation of LCOE",
                    "Penjelasan metrik LCOE",
                    "LCOEの説明",
                  )}
                  title="LCOE (Levelized Cost of Energy)"
                  description={tr(
                    lang,
                    "Average discounted lifetime cost per kWh generated, used as a direct benchmark against PLN electricity tariffs.",
                    "Biaya pokok rata-rata per kWh energi yang dihasilkan sepanjang umur proyek (terdiskonto), sebagai pembanding langsung terhadap tarif listrik PLN.",
                    "プロジェクト寿命全体の発電量1kWhあたりの割引平均コストで、電力料金との比較基準になります。",
                  )}
                  isOpen={activeInfoId === "exec-lcoe"}
                  onToggle={onToggleInfo}
                />
              </div>
              <b className="tabular-nums">{fin ? `${formatCurrency(fin.lcoe, curr, lang, 0)}/kWh` : "-"}</b>
              <span className="tabular-nums">NPC: {fin ? formatCompactCurrency(fin.total_npc, curr, lang) : "-"}</span>
            </div>

            <div className="kpi">
              <span>{tr(lang, "Renewable Share", "Porsi Energi Terbarukan", "再エネ比率")}</span>
              <b className="pos tabular-nums">{formatPercent(result.summary.renewable_fraction, lang, 1)}</b>
              <span className="tabular-nums">
                Unmet: {formatNumber(result.summary.unmet_load_kwh / 1000, lang, 1)} {tr(lang, "MWh/yr", "MWh/thn", "MWh/年")}
              </span>
              {((result.summary.pv_curtailed_kwh ?? result.summary.curtailment_kwh) > 0 ||
                config.simulation.dispatch_params.export_policy === "zero_export") && (
                <span className="tabular-nums">
                  Curtailment: {formatNumber((result.summary.pv_curtailed_kwh ?? result.summary.curtailment_kwh) / 1000, lang, 1)} MWh ({formatNumber(result.summary.curtailment_pct ?? 0, lang, 1)}%)
                </span>
              )}
            </div>

            {!em && (
              <div className="kpi">
                <span>{tr(lang, "Avoided Emissions", "Emisi CO2e Dihindari", "CO2削減量")}</span>
                <b className="pos tabular-nums">-</b>
                <span>{tr(lang, "Not calculated", "Belum dihitung", "未計算")}</span>
              </div>
            )}
          </div>
        </section>
      ) : (
        <div className="kpis">
          <div className="kpi">
            <span>NPV ({fin ? `${fin.project_lifetime_years} ${tr(lang, "yrs", "thn", "年")}` : "-"})</span>
            <b className={fin && fin.npv >= 0 ? "pos" : "neg"}>
              {fin ? formatCompactCurrency(fin.npv, curr, lang) : tr(lang, "Not calculated", "Belum dihitung", "未計算")}
            </b>
            <span>{fin ? `WACC ${formatPercent(fin.discount_rate, lang, 1)}` : ""}</span>
          </div>

          <div className="kpi">
            <span>{tr(lang, "Project IRR", "IRR Proyek", "プロジェクトIRR")}</span>
            <b className="accent">
              {fin && fin.irr !== null ? formatPercent(fin.irr, lang, 2) : tr(lang, "N/A", "Tidak tersedia", "該当なし")}
            </b>
            <span>{fin ? fin.irr_status : ""}</span>
          </div>

          <div className="kpi">
            <span>LCOE</span>
            <b>{fin ? `${formatCurrency(fin.lcoe, curr, lang, 0)}/kWh` : "-"}</b>
            <span>NPC: {fin ? formatCompactCurrency(fin.total_npc, curr, lang) : "-"}</span>
          </div>

          <div className="kpi">
            <span>{tr(lang, "Simple / Disc. Payback", "Balik Modal (Payback)", "投資回収期間（単純／割引）")}</span>
            <b>
              {fin && fin.simple_payback_years !== null
                ? `${formatNumber(fin.simple_payback_years, lang, 1)} ${tr(lang, "yrs", "thn", "年")}`
                : tr(lang, "Not recovered", "Belum balik modal", "期間内未回収")}
            </b>
            <span>
              {fin && fin.discounted_payback_years !== null
                ? `${tr(lang, "Discounted", "Terdiskonto", "割引後")}: ${formatNumber(fin.discounted_payback_years, lang, 1)} ${tr(lang, "yrs", "thn", "年")}`
                : `${tr(lang, "Discounted: not recovered", "Terdiskonto: belum balik", "割引後: 未回収")}`}
            </span>
          </div>

          <div className="kpi">
            <span>{tr(lang, "Renewable Share", "Porsi Energi Terbarukan", "再エネ比率")}</span>
            <b className="pos">{formatPercent(result.summary.renewable_fraction, lang, 1)}</b>
            <span>
              Unmet: {formatNumber(result.summary.unmet_load_kwh / 1000, lang, 1)} {tr(lang, "MWh/yr", "MWh/thn", "MWh/年")}
            </span>
          </div>

          {!em && (
            <div className="kpi">
              <span>{tr(lang, "Avoided Emissions", "Emisi CO2e Dihindari", "CO2削減量")}</span>
              <b className="pos">-</b>
              <span></span>
            </div>
          )}

          {((result.summary.pv_curtailed_kwh ?? result.summary.curtailment_kwh) > 0 ||
            config.simulation.dispatch_params.export_policy === "zero_export") && (
            <div className="kpi">
              <span>Energi PV Terbuang (Curtailed)</span>
              <b className="tabular-nums">
                {formatNumber((result.summary.pv_curtailed_kwh ?? result.summary.curtailment_kwh) / 1000, lang, 2)} MWh/thn
              </b>
              <span className="tabular-nums">
                {formatNumber(result.summary.curtailment_pct ?? 0, lang, 1)}% ({result.summary.curtailment_hours ?? 0} jam)
              </span>
            </div>
          )}
        </div>
      )}

      {(result.summary.curtailment_pct ?? 0) > 10 && (
        <div className="state warn" role="note" style={{ marginTop: "0.75rem" }}>
          <p>
            Curtailment cukup tinggi; pertimbangkan penambahan BESS atau penyesuaian kapasitas PV agar pemanfaatan energi optimal.
          </p>
        </div>
      )}

      {em && (
        <section className="card" style={{ marginTop: "1rem" }} aria-labelledby="h-esdm-emissions">
          <div className="card-header">
            <h2 id="h-esdm-emissions">Dampak Lingkungan &amp; Emisi Karbon (Grid ESDM)</h2>
            <span className="chip tabular-nums">
              {getEsdmRegionLabel(em.grid_emission_region, lang === "en" ? "en" : "id")} ({formatNumber(em.grid_emission_factor_kg_co2e_per_kwh, lang, 2)} kg CO2e/kWh)
            </span>
          </div>
          <div className="kpis" style={{ marginTop: "0.5rem" }}>
            <div className="kpi">
              <span>Reduksi Emisi Tahun 1</span>
              <b className="pos tabular-nums">
                {formatNumber(em.annual_co2_avoided_tco2_yr1 ?? em.avoided_emissions_tons_co2e / Math.max(config.simulation.project_lifetime_years, 1), lang, 1)} tCO2e/thn
              </b>
              <span className="tabular-nums">
                Estimasi setara {formatNumber(em.equivalent_trees_per_year ?? 0, lang, 0)} pohon/thn
              </span>
            </div>
            <div className="kpi">
              <span>Total Reduksi {config.simulation.project_lifetime_years} Tahun</span>
              <b className="pos tabular-nums">
                {formatNumber(em.lifetime_co2_avoided_tco2 ?? em.avoided_emissions_tons_co2e, lang, 1)} tCO2e
              </b>
              <span className="tabular-nums">
                Penurunan {formatNumber(em.emissions_reduction_pct ?? 0, lang, 1)}% dari baseline
              </span>
            </div>
            <div className="kpi">
              <span>Perbandingan Baseline vs Hybrid</span>
              <b className="tabular-nums">
                {formatNumber(em.baseline_emissions_tco2 ?? em.baseline_grid_emissions_kg_co2e / 1000, lang, 0)} vs {formatNumber(em.project_emissions_tco2 ?? em.project_emissions_kg_co2e / 1000, lang, 0)} tCO2e
              </b>
              <span>Total umur proyek</span>
            </div>
          </div>
          {(() => {
            const baseT = em.baseline_emissions_tco2 ?? em.baseline_grid_emissions_kg_co2e / 1000;
            const projT = em.project_emissions_tco2 ?? em.project_emissions_kg_co2e / 1000;
            const hybridWidthPct = baseT > 0 ? Math.max(0, Math.min(100, (projT / baseT) * 100)) : 0;
            return (
              <div style={{ marginTop: "0.75rem", display: "grid", gap: "0.45rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
                  <span className="muted" style={{ width: "86px", fontSize: "0.82rem" }}>Baseline</span>
                  <div style={{ flex: 1, height: "10px", background: "var(--surface-subtle)", borderRadius: "4px", overflow: "hidden", border: "1px solid var(--border)" }}>
                    <div style={{ width: "100%", height: "100%", background: "var(--muted)" }} />
                  </div>
                  <span className="tabular-nums" style={{ width: "92px", textAlign: "right", fontSize: "0.82rem" }}>
                    {formatNumber(baseT, lang, 0)} tCO2e
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
                  <span className="muted" style={{ width: "86px", fontSize: "0.82rem" }}>Hybrid</span>
                  <div style={{ flex: 1, height: "10px", background: "var(--surface-subtle)", borderRadius: "4px", overflow: "hidden", border: "1px solid var(--border)" }}>
                    <div style={{ width: `${hybridWidthPct}%`, height: "100%", background: "var(--success)" }} />
                  </div>
                  <span className="tabular-nums" style={{ width: "92px", textAlign: "right", fontSize: "0.82rem" }}>
                    {formatNumber(projT, lang, 0)} tCO2e
                  </span>
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {pfSummary && (
        <ProjectFinanceKpiStrip
          summary={pfSummary}
          screeningFinance={fin}
          curr={curr}
          lang={lang}
          activeInfoId={activeInfoId}
          onToggleInfo={onToggleInfo}
          onOpenFinanceTab={onOpenFinanceTab}
        />
      )}

      {result.tariff_breakdown && (
        <section className="card" style={{ marginTop: "1rem" }} aria-labelledby="h-pln-tariff-breakdown">
          <div className="card-header">
            <h2 id="h-pln-tariff-breakdown">
              {tr(
                lang,
                "PLN TOU Bill & Savings Breakdown (Year 1)",
                "Rincian Penghematan Tarif PLN WBP vs LWBP (Tahun 1)",
                "PLN時間帯別料金・削減内訳（1年目）",
              )}
            </h2>
            <span className="chip tabular-nums">
              {`WBP ${String(result.tariff_breakdown.wbp_start_hour).padStart(2, "0")}:00-${String(result.tariff_breakdown.wbp_end_hour).padStart(2, "0")}:00 (K=${formatNumber(result.tariff_breakdown.wbp_multiplier_k, lang, 2)})`}
            </span>
          </div>
          <div className="kpis" style={{ marginTop: "0.5rem" }}>
            <div className="kpi">
              <span>{tr(lang, "WBP Hours Savings", "Penghematan Jam WBP", "WBP時間帯削減額")}</span>
              <b className="pos tabular-nums">
                {formatCompactCurrency(result.tariff_breakdown.wbp_savings_idr, curr, lang)}
              </b>
              <span className="tabular-nums">
                {`${tr(lang, "Baseline", "Baseline", "基準")}: ${formatCompactCurrency(result.tariff_breakdown.baseline_wbp_cost_idr, curr, lang)}`}
              </span>
            </div>
            <div className="kpi">
              <span>{tr(lang, "LWBP Hours Savings", "Penghematan Jam LWBP", "LWBP時間帯削減額")}</span>
              <b className="pos tabular-nums">
                {formatCompactCurrency(result.tariff_breakdown.lwbp_savings_idr, curr, lang)}
              </b>
              <span className="tabular-nums">
                {`${tr(lang, "Baseline", "Baseline", "基準")}: ${formatCompactCurrency(result.tariff_breakdown.baseline_lwbp_cost_idr, curr, lang)}`}
              </span>
            </div>
            <div className="kpi">
              <span>{tr(lang, "WBP Import Reduction", "Pengurangan Impor WBP", "WBP買電削減率")}</span>
              <b className="accent tabular-nums">
                {`${formatNumber(result.tariff_breakdown.wbp_import_reduction_pct, lang, 1)}%`}
              </b>
              <span className="tabular-nums">
                {`${tr(lang, "Total Savings", "Total Hemat", "年間削減合計")}: ${formatCompactCurrency(result.tariff_breakdown.total_annual_savings_idr, curr, lang)}/thn`}
              </span>
            </div>
            <div className="kpi">
              <span>{tr(lang, "Annual PLN Bill (Hybrid vs Baseline)", "Tagihan PLN Tahunan (Hybrid vs Baseline)", "年間PLN電気料金（導入後 vs 基準）")}</span>
              <b className="tabular-nums">
                {formatCompactCurrency(result.tariff_breakdown.hybrid_total_cost_idr, curr, lang)}
              </b>
              <span className="tabular-nums">
                {`${tr(lang, "Without RE", "Tanpa EBT", "再エネなし")}: ${formatCompactCurrency(result.tariff_breakdown.baseline_total_cost_idr, curr, lang)}`}
              </span>
            </div>
          </div>
          {result.tariff_breakdown.hybrid_rm_penalty_idr > 0 && (
            <div className="warn" role="note" style={{ marginTop: "0.75rem" }}>
              <p className="tabular-nums">
                {tr(
                  lang,
                  `Note: Some months hit the PLN Minimum Charge (RM ${formatNumber(result.tariff_breakdown.minimum_charge_hours, lang, 0)} hrs), adding ${formatCompactCurrency(result.tariff_breakdown.hybrid_rm_penalty_idr, curr, lang)}/yr. Consider re-optimizing PV or Biomass capacity.`,
                  `Catatan: Beberapa bulan terkena batas Rekening Minimum (RM ${formatNumber(result.tariff_breakdown.minimum_charge_hours, lang, 0)} jam nyala) sebesar ${formatCompactCurrency(result.tariff_breakdown.hybrid_rm_penalty_idr, curr, lang)}/thn. Kapasitas PV atau Biomass dapat dioptimasi ulang.`,
                  `注記: 一部の月でPLN最低料金下限に達し、年間 ${formatCompactCurrency(result.tariff_breakdown.hybrid_rm_penalty_idr, curr, lang)} が加算されました。PVまたはバイオマス容量の再最適化をご検討ください。`,
                )}
              </p>
            </div>
          )}
        </section>
      )}
    </>
  );
}
