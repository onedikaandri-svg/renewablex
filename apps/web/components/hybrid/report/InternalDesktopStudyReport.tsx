"use client";

import PrintChartImage from "@/components/hybrid/report/PrintChartImage";
import SystemSchematicSvg from "@/components/hybrid/SystemSchematicSvg";
import { getActiveComponents } from "@/lib/active-components";
import { formatCompactCurrency, formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import { summarizeActiveEmsRuleSet } from "@/lib/hybrid-ems-utils";
import type {
  HybridProjectConfig,
  HybridSensitivityResponse,
  HybridSimulateResponse,
  HybridSweepResult,
} from "@/lib/hybrid-types";
import {
  buildCashflowOption,
  buildDegradationOption,
  buildDiurnalProfileOption,
  buildDurationCurveOption,
  buildGeneratorOpsOption,
  buildHeatmapOption,
  buildLcoeBreakdownOption,
  buildLifetimeTrendOption,
  buildMonthlyEnergyBarOption,
  buildPvLossWaterfallOption,
  buildSampleDispatchOption,
  buildSampleSocOption,
  buildSweepParetoOption,
  buildTornadoOption,
  getReportCapabilities,
} from "@/lib/report-charts";
import { tr, type LangCode } from "@/lib/preferences";

export interface InternalReportSections {
  executive: boolean;
  systemAndElectrical: boolean;
  energyAndAudit: boolean;
  financeAndCashflow: boolean;
  sensitivityAndSweep: boolean;
  appendix: boolean;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

export default function InternalDesktopStudyReport({
  project,
  result,
  sweepResult,
  sensitivityResult,
  sections,
  lightSchematicSvg,
  lightSankeySvg,
  lang,
}: {
  project: HybridProjectConfig;
  result: HybridSimulateResponse;
  sweepResult: HybridSweepResult | null;
  sensitivityResult: HybridSensitivityResponse | null;
  sections: InternalReportSections;
  lightSchematicSvg: string;
  lightSankeySvg: string;
  lang: LangCode;
}) {
  const active = getActiveComponents(project);
  const caps = getReportCapabilities(project, result, sweepResult, sensitivityResult);
  const fin = result.finance_summary;
  const pf = result.project_finance_summary;
  const em = result.emissions_summary;
  const tb = result.tariff_breakdown;
  const audit = result.energy_audit;
  const curr = fin?.currency_code ?? project.project.currency_code;

  const monthlyBarOpt = sections.energyAndAudit ? buildMonthlyEnergyBarOption(result, lang) : null;
  const waterfallOpt = sections.energyAndAudit && caps.hasPv ? buildPvLossWaterfallOption(result, lang) : null;
  const diurnalOpt = sections.energyAndAudit ? buildDiurnalProfileOption(result, lang) : null;
  const dispatchOpt = sections.energyAndAudit ? buildSampleDispatchOption(result, lang) : null;
  const socOpt = sections.energyAndAudit && caps.hasBess ? buildSampleSocOption(result, lang) : null;
  const durationOpt = sections.energyAndAudit ? buildDurationCurveOption(result, lang) : null;
  const heatmapOpt = sections.energyAndAudit ? buildHeatmapOption(result, lang) : null;
  const genOpsOpt =
    sections.energyAndAudit && (caps.hasBiomass || caps.hasDiesel)
      ? buildGeneratorOpsOption(result, lang)
      : null;

  const cashflowOpt = sections.financeAndCashflow ? buildCashflowOption(result, lang) : null;
  const lcoeOpt = sections.financeAndCashflow ? buildLcoeBreakdownOption(result, lang) : null;

  const tornadoOpt =
    sections.sensitivityAndSweep && sensitivityResult ? buildTornadoOption(sensitivityResult, lang) : null;
  const paretoOpt =
    sections.sensitivityAndSweep && sweepResult ? buildSweepParetoOption(sweepResult, lang) : null;
  const lifetimeOpt = sections.sensitivityAndSweep ? buildLifetimeTrendOption(result, lang) : null;
  const degOpt = sections.sensitivityAndSweep ? buildDegradationOption(result, lang, project) : null;

  return (
    <div className="print-edition-body">
      {sections.executive && (
        <section className="print-chapter">
          <h3>
            {tr(
              lang,
              "1. Management Executive Summary & Investment KPIs",
              "1. Ringkasan Eksekutif & KPI Keputusan Investasi",
              "1. 経営層向けエグゼクティブサマリー・投資KPI",
            )}
          </h3>
          <div className="print-kpi-grid">
            <div className="print-kpi">
              <span>{tr(lang, "Gross / Net CAPEX", "CAPEX Bruto / Netto", "総CAPEX / 正味CAPEX")}</span>
              <strong>
                {fin ? `${formatCompactCurrency(fin.gross_capex, curr, lang)} / ${formatCompactCurrency(fin.net_capex, curr, lang)}` : "-"}
              </strong>
            </div>
            <div className="print-kpi">
              <span>NPV ({fin?.project_lifetime_years ?? 25} {tr(lang, "yrs", "thn", "年")})</span>
              <strong>{fin ? formatCompactCurrency(fin.npv, curr, lang) : "-"}</strong>
            </div>
            <div className="print-kpi">
              <span>{tr(lang, "Project IRR", "IRR Proyek", "プロジェクトIRR")}</span>
              <strong>
                {fin && fin.irr !== null
                  ? formatPercent(fin.irr, lang, 2)
                  : tr(lang, "N/A", "Tidak tersedia", "該当なし")}
              </strong>
            </div>
            <div className="print-kpi">
              <span>LCOE / Total NPC</span>
              <strong>
                {fin ? `${formatCurrency(fin.lcoe, curr, lang, 0)}/kWh | ${formatCompactCurrency(fin.total_npc, curr, lang)}` : "-"}
              </strong>
            </div>
            <div className="print-kpi">
              <span>{tr(lang, "Simple / Disc. Payback", "Payback Sederhana / Terdiskonto", "回収期間（単純／割引）")}</span>
              <strong>
                {fin && fin.simple_payback_years !== null ? `${formatNumber(fin.simple_payback_years, lang, 1)} thn` : "-"} /{" "}
                {fin && fin.discounted_payback_years !== null ? `${formatNumber(fin.discounted_payback_years, lang, 1)} thn` : "-"}
              </strong>
            </div>
            <div className="print-kpi">
              <span>{tr(lang, "Renewable / Unmet", "Porsi Terbarukan / Unmet", "再エネ比率 / 未供給")}</span>
              <strong>
                {formatPercent(result.summary.renewable_fraction, lang, 1)} / {formatNumber(result.summary.unmet_load_kwh / 1000, lang, 1)} MWh
              </strong>
            </div>
            {pf && (
              <>
                <div className="print-kpi">
                  <span>Equity IRR / Equity NPV</span>
                  <strong>
                    {pf.equity_irr !== null ? formatPercent(pf.equity_irr, lang, 2) : "-"} / {formatCompactCurrency(pf.equity_npv_at_coe, curr, lang)}
                  </strong>
                </div>
                <div className="print-kpi">
                  <span>Min / Avg DSCR</span>
                  <strong>
                    {pf.min_dscr !== null ? formatNumber(pf.min_dscr, lang, 2) : "-"}x /{" "}
                    {pf.avg_dscr !== null ? formatNumber(pf.avg_dscr, lang, 2) : "-"}x
                  </strong>
                </div>
              </>
            )}
            <div className="print-kpi">
              <span>{tr(lang, "Avoided Emissions (Yr 1)", "Emisi Dihindari (Thn 1)", "年間CO2削減量")}</span>
              <strong>{em ? `${formatNumber(em.avoided_emissions_tons_co2e, lang, 0)} ton CO2e` : "-"}</strong>
            </div>
          </div>

          <p className="print-note">
            <strong>{tr(lang, "Year 1 Balance:", "Kinerja Neraca Tahun 1:", "1年目収支:")}</strong>{" "}
            {tr(
              lang,
              `Load ${formatNumber(result.summary.total_load_kwh / 1000, lang, 1)} MWh, PV ${formatNumber(result.summary.pv_generation_kwh / 1000, lang, 1)} MWh, Biomass ${formatNumber(result.summary.biomass_generation_kwh / 1000, lang, 1)} MWh, Diesel ${formatNumber((result.summary.diesel_generation_kwh ?? 0) / 1000, lang, 1)} MWh, Served ${formatNumber(result.summary.served_load_kwh / 1000, lang, 1)} MWh, Curtailment ${formatNumber(result.summary.curtailment_kwh / 1000, lang, 1)} MWh, Max Error ${result.summary.max_balance_error_kw.toExponential(2)} kW.`,
              `Beban ${formatNumber(result.summary.total_load_kwh / 1000, lang, 1)} MWh, PV ${formatNumber(result.summary.pv_generation_kwh / 1000, lang, 1)} MWh, Biomass ${formatNumber(result.summary.biomass_generation_kwh / 1000, lang, 1)} MWh, Diesel ${formatNumber((result.summary.diesel_generation_kwh ?? 0) / 1000, lang, 1)} MWh, Terpenuhi ${formatNumber(result.summary.served_load_kwh / 1000, lang, 1)} MWh, Curtailment ${formatNumber(result.summary.curtailment_kwh / 1000, lang, 1)} MWh, Selisih Neraca Maks ${result.summary.max_balance_error_kw.toExponential(2)} kW.`,
              `負荷 ${formatNumber(result.summary.total_load_kwh / 1000, lang, 1)} MWh、PV ${formatNumber(result.summary.pv_generation_kwh / 1000, lang, 1)} MWh、バイオマス ${formatNumber(result.summary.biomass_generation_kwh / 1000, lang, 1)} MWh、ディーゼル ${formatNumber((result.summary.diesel_generation_kwh ?? 0) / 1000, lang, 1)} MWh。`,
            )}
          </p>
        </section>
      )}

      {sections.systemAndElectrical && (
        <section className="print-chapter">
          <h3>
            {tr(
              lang,
              "2. System Architecture, EMS & Electrical Engineering",
              "2. Arsitektur Sistem, EMS & Kelistrikan (SLD / BoQ)",
              "2. システム構成・EMS・電気設計",
            )}
          </h3>
          <div className="print-block">
            <h4>{tr(lang, "Hybrid System Energy Flow Schematic (Year 1)", "Skema Aliran Energi Sistem Hybrid (Tahun 1)", "システムエネルギー潮流図（1年目）")}</h4>
            {lightSchematicSvg ? (
              <div className="print-svg-frame" dangerouslySetInnerHTML={{ __html: lightSchematicSvg }} />
            ) : (
              <SystemSchematicSvg config={project} result={result} />
            )}
          </div>

          {caps.hasElectrical && result.electrical_summary && (
            <div className="print-block">
              <h4>{tr(lang, "Electrical Network Losses & IEC Diagnostics", "Rugi Jaringan Listrik & Diagnostik IEC", "配電損失およびIEC診断")}</h4>
              <div className="print-kpi-grid">
                <div className="print-kpi">
                  <span>{tr(lang, "Transformer Losses", "Rugi Trafo (P0 + Pk)", "変圧器損失")}</span>
                  <strong>{formatNumber(result.electrical_summary.total_transformer_loss_kwh / 1000, lang, 2)} MWh/thn</strong>
                </div>
                <div className="print-kpi">
                  <span>{tr(lang, "Cable Losses", "Rugi Kabel", "ケーブル損失")}</span>
                  <strong>{formatNumber(result.electrical_summary.total_cable_loss_kwh / 1000, lang, 2)} MWh/thn</strong>
                </div>
                <div className="print-kpi">
                  <span>{tr(lang, "Total Distribution Loss", "Total Rugi Distribusi", "総配電損失率")}</span>
                  <strong>{formatNumber(result.electrical_summary.distribution_loss_pct, lang, 2)}%</strong>
                </div>
                <div className="print-kpi">
                  <span>{tr(lang, "IEC Validation", "Status Validasi IEC", "IEC検証結果")}</span>
                  <strong>{result.electrical_summary.validation.valid ? "PASS" : "PERLU CEK"}</strong>
                </div>
              </div>
              {result.electrical_summary.transformers.length > 0 && (
                <table className="print-table" style={{ marginTop: "0.5rem" }}>
                  <thead>
                    <tr>
                      <th>{tr(lang, "Transformer", "Trafo", "変圧器")}</th>
                      <th>Peak kVA</th>
                      <th>{tr(lang, "Peak Loading", "Beban Puncak", "最大負荷率")}</th>
                      <th>{tr(lang, "Annual Loss (kWh)", "Rugi Tahunan (kWh)", "年間損失 (kWh)")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.electrical_summary.transformers.map((t) => (
                      <tr key={t.id}>
                        <td>{t.name}</td>
                        <td>{formatNumber(t.peak_kva, lang, 0)}</td>
                        <td>{formatNumber(t.peak_loading_pct, lang, 1)}%</td>
                        <td>{formatNumber(t.annual_loss_kwh, lang, 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </section>
      )}

      {sections.energyAndAudit && (
        <section className="print-chapter">
          <h3>
            {tr(
              lang,
              "3. Technical Performance, Dispatch & Energy Audit",
              "3. Analisis Teknis, Dispatch & Audit Energi",
              "3. 技術性能・運転制御・エネルギー監査",
            )}
          </h3>

          {audit && (
            <div className="print-block">
              <h4>{tr(lang, "Energy Audit & Zero-Export Integrity", "Integritas Neraca Energi & Kepatuhan Zero-Export", "エネルギー収支整合性・逆潮流検証")}</h4>
              <div className="print-kpi-grid">
                <div className="print-kpi">
                  <span>{tr(lang, "Closure Status", "Status Neraca Daya", "収支検証")}</span>
                  <strong>{audit.integrity.closure_status === "pass" ? "PASS" : "CHECK"}</strong>
                </div>
                <div className="print-kpi">
                  <span>{tr(lang, "Max Hourly Error", "Error Per Jam Maks", "最大時間誤差")}</span>
                  <strong>{audit.integrity.max_hourly_error_kw.toExponential(2)} kW</strong>
                </div>
                <div className="print-kpi">
                  <span>{tr(lang, "Zero-Export Policy", "Kebijakan Zero-Export", "逆潮流防止")}</span>
                  <strong>
                    {audit.integrity.zero_export_policy
                      ? audit.integrity.zero_export_verified
                        ? "Terverifikasi (0 kWh)"
                        : "Ada Ekspor"
                      : "Ekspor Diizinkan"}
                  </strong>
                </div>
                <div className="print-kpi">
                  <span>{tr(lang, "BESS SOC Range", "Rentang SOC Baterai", "蓄電池SOC範囲")}</span>
                  <strong>
                    {formatNumber(audit.integrity.soc_min_pct, lang, 1)}% - {formatNumber(audit.integrity.soc_max_pct, lang, 1)}%
                  </strong>
                </div>
              </div>
            </div>
          )}

          {monthlyBarOpt && (
            <PrintChartImage
              option={monthlyBarOpt}
              title={tr(lang, "Monthly Energy Balance (MWh)", "Neraca Energi Bulanan (MWh)", "月別エネルギー収支 (MWh)")}
            />
          )}
          {waterfallOpt && (
            <PrintChartImage
              option={waterfallOpt}
              title={tr(lang, "PV Loss Waterfall (POA to Net AC)", "Waterfall Rugi-rugi PV (POA ke AC Bersih)", "PV損失ウォーターフォール")}
            />
          )}

          {lightSankeySvg ? (
            <div className="print-block">
              <h4>{tr(lang, "Energy Audit Sankey Diagram (Year 1)", "Diagram Sankey Audit Energi (Tahun 1)", "エネルギー監査サンキー図")}</h4>
              <div className="print-svg-frame" dangerouslySetInnerHTML={{ __html: lightSankeySvg }} />
            </div>
          ) : null}

          <div className="print-block">
            <h4>{tr(lang, "Monthly Energy Summary (MWh)", "Ringkasan Energi Bulanan (MWh)", "月別エネルギー収支表 (MWh)")}</h4>
            <table className="print-table">
              <thead>
                <tr>
                  <th>{tr(lang, "Month", "Bulan", "月")}</th>
                  <th>{tr(lang, "Load", "Beban", "負荷")}</th>
                  <th>PV</th>
                  <th>Biomass</th>
                  <th>Diesel</th>
                  <th>BESS Dis.</th>
                  <th>{tr(lang, "Grid Imp.", "Impor Grid", "買電")}</th>
                  <th>{tr(lang, "Curtailment", "Curtailment", "出力抑制")}</th>
                  <th>{tr(lang, "Unmet", "Unmet", "未供給")}</th>
                </tr>
              </thead>
              <tbody>
                {result.monthly.map((m) => (
                  <tr key={m.month}>
                    <td>{MONTH_NAMES[m.month - 1] ?? m.month}</td>
                    <td>{formatNumber(m.load_kwh / 1000, lang, 1)}</td>
                    <td>{formatNumber(m.pv_generation_kwh / 1000, lang, 1)}</td>
                    <td>{formatNumber(m.biomass_generation_kwh / 1000, lang, 1)}</td>
                    <td>{formatNumber((m.diesel_generation_kwh ?? 0) / 1000, lang, 1)}</td>
                    <td>{formatNumber(m.bess_discharge_kwh / 1000, lang, 1)}</td>
                    <td>{formatNumber(m.grid_import_kwh / 1000, lang, 1)}</td>
                    <td>{formatNumber((m.curtailment_kwh ?? 0) / 1000, lang, 1)}</td>
                    <td>{formatNumber(m.unmet_load_kwh / 1000, lang, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {diurnalOpt && (
            <PrintChartImage
              option={diurnalOpt}
              title={tr(lang, "Average 24-Hour Diurnal Profile (kW)", "Profil Harian Rata-rata 24 Jam (kW)", "24時間平均プロファイル (kW)")}
            />
          )}
          {dispatchOpt && (
            <PrintChartImage
              option={dispatchOpt}
              title={tr(lang, "Sample 7-Day Dispatch Profile (kW)", "Sampel Dispatch 7 Hari (168 Jam)", "代表7日間ディスパッチ (kW)")}
            />
          )}
          {socOpt && (
            <PrintChartImage
              option={socOpt}
              height={210}
              title={tr(lang, "Sample 7-Day BESS State of Charge (%)", "Sampel Kurva SOC Baterai 7 Hari (%)", "代表7日間BESS SOC (%)")}
            />
          )}
          {durationOpt && (
            <PrintChartImage
              option={durationOpt}
              title={tr(lang, "8,760-Hour Load & Generation Duration Curve", "Kurva Durasi Beban & Pembangkit 8.760 Jam", "8,760時間持続曲線")}
            />
          )}
          {heatmapOpt && (
            <PrintChartImage
              option={heatmapOpt}
              height={240}
              title={tr(lang, "8,760-Hour Facility Load Heatmap (kW)", "Peta Panas (Heatmap) Beban 8.760 Jam", "8,760時間負荷ヒートマップ (kW)")}
            />
          )}
          {genOpsOpt && (
            <PrintChartImage
              option={genOpsOpt}
              title={tr(lang, "Monthly Generator Fuel & Operating Hours", "Operasi Generator & Bahan Bakar Bulanan", "月別発電機燃料・稼働時間")}
            />
          )}
        </section>
      )}

      {sections.financeAndCashflow && (
        <section className="print-chapter">
          <h3>
            {tr(
              lang,
              "4. Financial Analysis, PLN Tariff & Cash Flow Schedule",
              "4. Analisis Finansial, Tarif PLN & Arus Kas",
              "4. 財務分析・電気料金・キャッシュフロー",
            )}
          </h3>

          {tb && (
            <div className="print-block">
              <h4>{tr(lang, "PLN WBP/LWBP TOU Tariff Breakdown", "Rincian Penghematan Tarif PLN WBP/LWBP", "時間帯別電気料金削減内訳")}</h4>
              <table className="print-table">
                <thead>
                  <tr>
                    <th>{tr(lang, "Item", "Komponen", "項目")}</th>
                    <th>Baseline</th>
                    <th>Hybrid</th>
                    <th>{tr(lang, "Savings", "Penghematan", "削減額")}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>WBP ({tb.wbp_start_hour}:00 - {tb.wbp_end_hour}:00)</td>
                    <td>{formatCompactCurrency(tb.baseline_wbp_cost_idr, curr, lang)}</td>
                    <td>{formatCompactCurrency(tb.hybrid_wbp_cost_idr, curr, lang)}</td>
                    <td>{formatCompactCurrency(tb.wbp_savings_idr, curr, lang)}</td>
                  </tr>
                  <tr>
                    <td>LWBP</td>
                    <td>{formatCompactCurrency(tb.baseline_lwbp_cost_idr, curr, lang)}</td>
                    <td>{formatCompactCurrency(tb.hybrid_lwbp_cost_idr, curr, lang)}</td>
                    <td>{formatCompactCurrency(tb.lwbp_savings_idr, curr, lang)}</td>
                  </tr>
                  <tr>
                    <td><strong>{tr(lang, "Total Annual Bill", "Total Tagihan Tahunan", "年間合計")}</strong></td>
                    <td><strong>{formatCompactCurrency(tb.baseline_total_cost_idr, curr, lang)}</strong></td>
                    <td><strong>{formatCompactCurrency(tb.hybrid_total_cost_idr, curr, lang)}</strong></td>
                    <td><strong>{formatCompactCurrency(tb.total_annual_savings_idr, curr, lang)}</strong></td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          {cashflowOpt && (
            <PrintChartImage
              option={cashflowOpt}
              title={tr(lang, "Annual & Cumulative Cash Flow", "Grafik Arus Kas Bersih Tahunan & Kumulatif", "年次・累積キャッシュフロー")}
            />
          )}
          {lcoeOpt && (
            <PrintChartImage
              option={lcoeOpt}
              height={220}
              title={tr(lang, "LCOE Cost Component Breakdown", "Rincian Komponen Biaya LCOE", "LCOE構成内訳")}
            />
          )}

          {result.cashflow_schedule.length > 0 && (
            <div className="print-block">
              <h4>{tr(lang, `Annual Cash Flow Table (${curr})`, `Tabel Arus Kas Tahunan (${curr})`, `年次キャッシュフロー表 (${curr})`)}</h4>
              <table className="print-table">
                <thead>
                  <tr>
                    <th>{tr(lang, "Yr", "Thn", "年")}</th>
                    <th>CAPEX</th>
                    <th>{tr(lang, "Revenue/Savings", "Pendapatan", "収益・削減")}</th>
                    <th>O&amp;M + BB</th>
                    <th>{tr(lang, "Replacement", "Penggantian", "交換費")}</th>
                    <th>{tr(lang, "Net Cash Flow", "Arus Kas Bersih", "純キャッシュフロー")}</th>
                    <th>{tr(lang, "Cumulative", "Kumulatif", "累積")}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.cashflow_schedule.map((row) => (
                    <tr key={row.year}>
                      <td>{row.year}</td>
                      <td>{formatCompactCurrency(row.capex_outflow, curr, lang)}</td>
                      <td>{formatCompactCurrency(row.gross_revenue_or_savings + row.export_revenue, curr, lang)}</td>
                      <td>{formatCompactCurrency(row.om_cost + row.fuel_and_logistics_cost + row.grid_import_cost, curr, lang)}</td>
                      <td>{formatCompactCurrency(row.replacement_and_overhaul_cost, curr, lang)}</td>
                      <td>{formatCompactCurrency(row.net_cash_flow, curr, lang)}</td>
                      <td>{formatCompactCurrency(row.cumulative_cash_flow, curr, lang)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {sections.sensitivityAndSweep && (
        <section className="print-chapter">
          <h3>
            {tr(
              lang,
              "5. Sensitivity, Sizing Optimization, Lifetime & Risks",
              "5. Sensitivitas, Optimasi Sizing, Umur Proyek & Risiko",
              "5. 感度分析・容量最適化・長期推移・リスク",
            )}
          </h3>

          {tornadoOpt && (
            <PrintChartImage
              option={tornadoOpt}
              title={tr(lang, "NPV Sensitivity Tornado Chart", "Diagram Tornado Sensitivitas NPV", "NPV感度分析トルネード図")}
            />
          )}
          {paretoOpt && (
            <PrintChartImage
              option={paretoOpt}
              title={tr(lang, "Sizing Sweep Pareto (Renewable Share vs LCOE)", "Sebaran Sapuan Kombinasi (Porsi Terbarukan vs LCOE)", "容量スイープパレート図")}
            />
          )}

          {sweepResult && sweepResult.combinations.length > 0 && (
            <div className="print-block">
              <h4>{tr(lang, "Top Sizing Sweep Combinations", "Peringkat Teratas Sapuan Kombinasi", "容量スイープ上位結果")}</h4>
              <table className="print-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{tr(lang, "Combination", "Kombinasi", "構成ID")}</th>
                    <th>LCOE</th>
                    <th>Total NPC</th>
                    <th>NPV</th>
                    <th>{tr(lang, "Renewable", "Terbarukan", "再エネ比率")}</th>
                  </tr>
                </thead>
                <tbody>
                  {sweepResult.combinations.slice(0, 8).map((c) => (
                    <tr key={c.combination_id}>
                      <td>{c.rank}</td>
                      <td>{c.combination_id}</td>
                      <td>{formatCurrency(c.finance.lcoe, curr, lang, 0)}</td>
                      <td>{formatCompactCurrency(c.finance.total_npc, curr, lang)}</td>
                      <td>{formatCompactCurrency(c.finance.npv, curr, lang)}</td>
                      <td>{formatPercent(c.technical.renewable_fraction, lang, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {lifetimeOpt && (
            <PrintChartImage
              option={lifetimeOpt}
              title={tr(lang, "25-Year Generation & Renewable Trend", "Tren Produksi & Porsi Terbarukan Multi-Tahun", "長期発電量・再エネ比率推移")}
            />
          )}
          {degOpt && (
            <PrintChartImage
              option={degOpt}
              title={tr(lang, "PV & BESS Effective Capacity Degradation", "Degradasi Kapasitas Efektif PV & BESS", "PV・BESS容量劣化推移")}
            />
          )}

          {result.warnings.length > 0 && (
            <div className="print-block">
              <h4>{tr(lang, "Simulation Warnings & Risk Notes", "Catatan Peringatan & Risiko Simulasi", "シミュレーション警告・リスク事項")}</h4>
              <ul className="print-steps-list">
                {result.warnings.map((w, idx) => (
                  <li key={`${idx}-${w.slice(0, 16)}`}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {sections.appendix && (
        <section className="print-chapter">
          <h3>
            {tr(
              lang,
              "6. Technical Assumptions & Audit Appendix",
              "6. Lampiran Parameter Desain, Asumsi & Jejak Audit",
              "6. 設計前提条件・監査付録",
            )}
          </h3>
          <p className="print-note">
            <strong>Solar PV:</strong>{" "}
            {active.pvSimActive
              ? `${project.components.pv.capacity_kwp} kWp, inverter ${project.components.pv.inverter_ac_kw} kW, model ${project.components.pv.model}, degradasi ${formatPercent(project.components.pv.annual_degradation_fraction, lang, 2)}/thn.`
              : tr(lang, "Inactive", "Nonaktif", "無効")}
          </p>
          <p className="print-note">
            <strong>BESS:</strong>{" "}
            {active.bessSimActive
              ? `${project.components.bess.nominal_capacity_kwh} kWh (${project.components.bess.max_charge_kw}/${project.components.bess.max_discharge_kw} kW, SOC ${Math.round(project.components.bess.soc_min_fraction * 100)}% - ${Math.round(project.components.bess.soc_max_fraction * 100)}%).`
              : tr(lang, "Inactive", "Nonaktif", "無効")}
          </p>
          <p className="print-note">
            <strong>Biomass:</strong>{" "}
            {active.biomassSimActive
              ? `${project.components.biomass.rated_capacity_kw} kW, bahan bakar ${project.components.biomass.fuel_preset}, pasokan ${project.components.biomass.supply_period}.`
              : tr(lang, "Inactive", "Nonaktif", "無効")}
          </p>
          <p className="print-note">
            <strong>Diesel Generator:</strong>{" "}
            {active.dieselSimActive && project.components.diesel
              ? `${project.components.diesel.rated_capacity_kw} kW, kurva ${project.components.diesel.fuel_curve_model}, bahan bakar ${formatCurrency(project.components.diesel.fuel_price_per_liter, curr, lang, 0)}/L.`
              : tr(lang, "Inactive", "Nonaktif", "無効")}
          </p>
          <p className="print-note">
            <strong>{tr(lang, "EMS & Economics:", "EMS & Ekonomi:", "EMS・経済条件:")}</strong>{" "}
            Strategi {project.simulation.dispatch_strategy}, umur {project.simulation.project_lifetime_years} tahun ({project.simulation.multi_year_mode}), WACC {formatPercent(project.finance.discount_rate, lang, 1)}, tarif {formatCurrency(project.finance.electricity_tariff_per_kwh, curr, lang, 0)}/kWh, faktor emisi grid {project.finance.grid_emission_factor_kg_co2e_per_kwh} kg CO2e/kWh.
          </p>

          {project.simulation.dispatch_strategy === "custom_ems" &&
            project.simulation.dispatch_params.ems_rules &&
            (() => {
              const emsSummary = summarizeActiveEmsRuleSet(project.simulation.dispatch_params.ems_rules, lang);
              return (
                <div style={{ marginTop: "0.5rem" }}>
                  <p className="print-note">
                    <strong>
                      {tr(
                        lang,
                        `Custom Supervisory EMS Rule Set (${emsSummary.name}, v${emsSummary.schemaVersion}):`,
                        `Paket Aturan Supervisory EMS Kustom (${emsSummary.name}, v${emsSummary.schemaVersion}):`,
                        `カスタム監視EMSルールセット (${emsSummary.name}, v${emsSummary.schemaVersion}):`,
                      )}
                    </strong>{" "}
                    {emsSummary.enabledCount}/{emsSummary.totalCount} {tr(lang, "active rules", "aturan aktif", "ルール有効")}
                  </p>
                  <table className="print-table" style={{ marginTop: "0.35rem" }}>
                    <thead>
                      <tr>
                        <th>{tr(lang, "Priority", "Prioritas", "優先度")}</th>
                        <th>{tr(lang, "Rule ID", "ID Aturan", "ルールID")}</th>
                        <th>{tr(lang, "Condition", "Syarat Kondisi", "発動条件")}</th>
                        <th>{tr(lang, "Action", "Keputusan Aksi", "アクション")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {emsSummary.rows
                        .filter((r) => r.enabled)
                        .map((r) => (
                          <tr key={r.id}>
                            <td>{r.priority}</td>
                            <td>{r.id}</td>
                            <td>{r.conditionText}</td>
                            <td>{r.actionText}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              );
            })()}
        </section>
      )}
    </div>
  );
}
