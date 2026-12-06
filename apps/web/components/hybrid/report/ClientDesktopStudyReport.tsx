"use client";

import PrintChartImage from "@/components/hybrid/report/PrintChartImage";
import SystemSchematicSvg from "@/components/hybrid/SystemSchematicSvg";
import { formatCompactCurrency, formatCurrency, formatNumber, formatPercent } from "@/lib/format";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";
import {
  buildDegradationOption,
  buildDiurnalProfileOption,
  buildDurationCurveOption,
  buildGeneratorOpsOption,
  buildLifetimeTrendOption,
  buildMonthlyEnergyBarOption,
  buildSampleDispatchOption,
  buildSampleSocOption,
  getReportCapabilities,
} from "@/lib/report-charts";
import {
  buildAbbreviationsList,
  buildClientConclusion,
  buildClientExecutiveNarrative,
  buildCommercialRoadmapSteps,
  buildEngineeringDetailsRows,
  buildExistingVsProposedNarrative,
  buildMainComponentsSpec,
  type ReportProposalMeta,
} from "@/lib/report-narrative";
import { tr, type LangCode } from "@/lib/preferences";

export interface ClientReportSections {
  abbreviations: boolean;
  executive: boolean;
  locationAndSystem: boolean;
  energyAndOperations: boolean;
  lifetimeAndEsg: boolean;
  clientEconomics: boolean;
  conclusion: boolean;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

export default function ClientDesktopStudyReport({
  project,
  result,
  meta,
  sections,
  includeClientCapex,
  lightSchematicSvg,
  lightSankeySvg,
  lang,
}: {
  project: HybridProjectConfig;
  result: HybridSimulateResponse;
  meta: ReportProposalMeta;
  sections: ClientReportSections;
  includeClientCapex: boolean;
  lightSchematicSvg: string;
  lightSankeySvg: string;
  lang: LangCode;
}) {
  const caps = getReportCapabilities(project, result, null, null);
  const fin = result.finance_summary;
  const em = result.emissions_summary;
  const tb = result.tariff_breakdown;
  const curr = fin?.currency_code ?? project.project.currency_code;

  const cleanGenKwh = result.summary.pv_generation_kwh + result.summary.biomass_generation_kwh;
  const servedPct =
    result.summary.total_load_kwh > 0
      ? result.summary.served_load_kwh / result.summary.total_load_kwh
      : 1;

  const abbreviations = sections.abbreviations
    ? buildAbbreviationsList(project, result, "client", lang, includeClientCapex)
    : [];
  const execNarrative = sections.executive
    ? buildClientExecutiveNarrative(project, result, meta, includeClientCapex, lang)
    : null;
  const existingProposed = sections.locationAndSystem
    ? buildExistingVsProposedNarrative(project, result, lang)
    : null;
  const componentSpecs = sections.locationAndSystem
    ? buildMainComponentsSpec(project, result, lang)
    : [];
  const engDetails = sections.locationAndSystem
    ? buildEngineeringDetailsRows(project, result, lang)
    : [];
  const roadmapSteps = sections.clientEconomics ? buildCommercialRoadmapSteps(lang) : [];
  const conclusionParagraphs = sections.conclusion
    ? buildClientConclusion(project, result, meta, lang)
    : [];

  const monthlyBarOpt = sections.energyAndOperations ? buildMonthlyEnergyBarOption(result, lang) : null;
  const diurnalOpt = sections.locationAndSystem ? buildDiurnalProfileOption(result, lang) : null;
  const durationOpt = sections.locationAndSystem ? buildDurationCurveOption(result, lang) : null;
  const dispatchOpt = sections.energyAndOperations ? buildSampleDispatchOption(result, lang) : null;
  const socOpt = sections.energyAndOperations && caps.hasBess ? buildSampleSocOption(result, lang) : null;
  const genOpsOpt =
    sections.energyAndOperations && (caps.hasBiomass || caps.hasDiesel)
      ? buildGeneratorOpsOption(result, lang)
      : null;
  const lifetimeOpt = sections.lifetimeAndEsg ? buildLifetimeTrendOption(result, lang) : null;
  const degOpt = sections.lifetimeAndEsg ? buildDegradationOption(result, lang, project) : null;

  return (
    <div className="print-edition-body">
      {sections.abbreviations && abbreviations.length > 0 && (
        <section className="print-chapter">
          <h3>
            {tr(
              lang,
              "Abbreviations & Technical Glossary",
              "Daftar Singkatan & Istilah Teknis",
              "略語および技術用語集",
            )}
          </h3>
          <table className="print-table">
            <thead>
              <tr>
                <th>{tr(lang, "Abbreviation", "Singkatan", "略語")}</th>
                <th>{tr(lang, "Full Term", "Kepanjangan", "正式名称")}</th>
                <th>{tr(lang, "Description", "Penjelasan", "説明")}</th>
              </tr>
            </thead>
            <tbody>
              {abbreviations.map((item) => (
                <tr key={item.abbr}>
                  <td><strong>{item.abbr}</strong></td>
                  <td>{item.fullTerm}</td>
                  <td>{item.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {sections.executive && execNarrative && (
        <section className="print-chapter">
          <h3>
            {tr(
              lang,
              "1. Client Executive Summary",
              "1. Ringkasan Eksekutif Klien",
              "1. 顧客向けエグゼクティブサマリー",
            )}
          </h3>
          <div className="print-kpi-grid">
            <div className="print-kpi">
              <span>{tr(lang, "Annual Load Demand", "Total Kebutuhan Beban", "年間負荷電力量")}</span>
              <strong>{formatNumber(result.summary.total_load_kwh / 1000, lang, 1)} MWh</strong>
            </div>
            <div className="print-kpi">
              <span>{tr(lang, "Clean Energy (Yr 1)", "Produksi Energi Bersih (Thn 1)", "再エネ発電量 (1年目)")}</span>
              <strong>{formatNumber(cleanGenKwh / 1000, lang, 1)} MWh</strong>
            </div>
            <div className="print-kpi">
              <span>{tr(lang, "Renewable Share", "Porsi Energi Terbarukan", "再エネ比率")}</span>
              <strong>{formatPercent(result.summary.renewable_fraction, lang, 1)}</strong>
            </div>
            <div className="print-kpi">
              <span>{tr(lang, "Supply Reliability", "Keandalan Pasokan", "供給信頼度")}</span>
              <strong>{formatPercent(servedPct, lang, 1)}</strong>
            </div>
            <div className="print-kpi">
              <span>{tr(lang, "CO2e Avoided (Yr 1)", "Emisi CO2e Dihindari (Thn 1)", "年間CO2削減量")}</span>
              <strong>
                {em
                  ? `${formatNumber(em.avoided_emissions_tons_co2e, lang, 0)} ${tr(lang, "tCO2e", "ton CO2e", "t-CO2e")}`
                  : "-"}
              </strong>
            </div>
            <div className="print-kpi">
              <span>
                {tb
                  ? tr(lang, "Est. Annual Bill Savings", "Indikasi Hemat Tagihan / Thn", "年間電気料金削減見込")
                  : tr(lang, "Served Load (Yr 1)", "Beban Terpenuhi (Thn 1)", "供給済負荷")}
              </span>
              <strong>
                {tb
                  ? formatCompactCurrency(tb.total_annual_savings_idr, curr, lang)
                  : `${formatNumber(result.summary.served_load_kwh / 1000, lang, 1)} MWh`}
              </strong>
            </div>
          </div>

          <div className="print-narrative-block">
            <h4>{tr(lang, "1.1 Project Proposal & Value to Client", "1.1 Usulan Solusi & Nilai Tambah bagi Klien", "1.1 提案概要と顧客価値")}</h4>
            <p>{execNarrative.projectAndValue}</p>
          </div>
          <div className="print-narrative-block">
            <h4>{tr(lang, "1.2 Preliminary Tariff & Operational Benefits", "1.2 Indikasi Manfaat Tarif & Efisiensi Biaya Listrik", "1.2 料金および運用コスト削減効果")}</h4>
            <p>{execNarrative.tariffAndEconomics}</p>
          </div>
          <div className="print-narrative-block">
            <h4>{tr(lang, "1.3 Proposed Project Scheme & Prerequisites", "1.3 Skema Proyek & Prasyarat Pengembangan", "1.3 事業スキームと前提条件")}</h4>
            <p>{execNarrative.schemeAndConditions}</p>
          </div>
        </section>
      )}

      {sections.locationAndSystem && existingProposed && (
        <section className="print-chapter">
          <h3>
            {tr(
              lang,
              "2. Site Resource, Baseline vs Proposed System & Engineering",
              "2. Profil Lokasi, Sistem Eksisting vs Usulan & Desain Teknis",
              "2. 地点気象・現状と提案システムの比較・技術設計",
            )}
          </h3>

          <div className="print-two-col">
            <div className="print-narrative-card">
              <h4>{tr(lang, "Existing System (Baseline)", "Sistem Eksisting (Baseline)", "現状システム（ベースライン）")}</h4>
              <p>{existingProposed.existingSystem}</p>
            </div>
            <div className="print-narrative-card">
              <h4>{tr(lang, "Proposed Hybrid System", "Sistem Hybrid Usulan", "提案ハイブリッドシステム")}</h4>
              <p>{existingProposed.proposedSystem}</p>
            </div>
          </div>

          <p className="print-note" style={{ marginTop: "0.65rem", marginBottom: "0.75rem" }}>
            {existingProposed.energyContribution}
          </p>

          <div className="print-block">
            <h4>{tr(lang, "Main System Components", "Spesifikasi Komponen Utama Sistem", "主要構成機器仕様")}</h4>
            <table className="print-table">
              <thead>
                <tr>
                  <th>No</th>
                  <th>{tr(lang, "Component", "Komponen", "設備")}</th>
                  <th>{tr(lang, "Preliminary Specification", "Spesifikasi Awal", "初期仕様")}</th>
                </tr>
              </thead>
              <tbody>
                {componentSpecs.map((row) => (
                  <tr key={row.no}>
                    <td>{row.no}</td>
                    <td><strong>{row.component}</strong></td>
                    <td>{row.specification}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="print-block">
            <h4>{tr(lang, "Engineering Performance Summary", "Ringkasan Parameter Kinerja Teknik", "技術性能サマリー")}</h4>
            <table className="print-table">
              <thead>
                <tr>
                  <th>{tr(lang, "Engineering Metric", "Parameter Teknik", "技術項目")}</th>
                  <th>{tr(lang, "Simulated Value", "Hasil Simulasi", "試算値")}</th>
                </tr>
              </thead>
              <tbody>
                {engDetails.map((row) => (
                  <tr key={row.label}>
                    <td>{row.label}</td>
                    <td><strong>{row.value}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="print-block">
            <h4>{tr(lang, "System Energy Flow Schematic (Year 1)", "Skema Aliran Energi Sistem (Tahun 1)", "システムエネルギー潮流図（1年目）")}</h4>
            {lightSchematicSvg ? (
              <div className="print-svg-frame" dangerouslySetInnerHTML={{ __html: lightSchematicSvg }} />
            ) : (
              <SystemSchematicSvg config={project} result={result} />
            )}
          </div>

          {caps.hasElectrical && result.electrical_summary && (
            <div className="print-block">
              <h4>{tr(lang, "Main Electrical Equipment Summary", "Ringkasan Peralatan Kelistrikan Utama", "主要電気設備サマリー")}</h4>
              <p className="print-note">
                {tr(
                  lang,
                  `Transformers: ${result.electrical_summary.transformers.length}, Cable segments: ${result.electrical_summary.cables.length}, Estimated distribution loss: ${formatNumber(result.electrical_summary.distribution_loss_pct, lang, 2)}%.`,
                  `Jumlah trafo: ${result.electrical_summary.transformers.length} unit, segmen kabel: ${result.electrical_summary.cables.length} jalur, estimasi rugi distribusi: ${formatNumber(result.electrical_summary.distribution_loss_pct, lang, 2)}%.`,
                  `変圧器: ${result.electrical_summary.transformers.length}台、ケーブル区間: ${result.electrical_summary.cables.length}本、配電損失率: ${formatNumber(result.electrical_summary.distribution_loss_pct, lang, 2)}%。`,
                )}
              </p>
            </div>
          )}

          {diurnalOpt && (
            <PrintChartImage
              option={diurnalOpt}
              title={tr(lang, "Average 24-Hour Diurnal Profile", "Profil Rata-rata Harian 24 Jam (Diurnal)", "24時間平均日負荷・発電プロファイル")}
              caption={tr(lang, "Hourly average load vs clean supply (kW)", "Rata-rata beban dan pasokan per jam (kW)", "時間別平均負荷と供給電力 (kW)")}
            />
          )}
          {durationOpt && (
            <PrintChartImage
              option={durationOpt}
              title={tr(lang, "Load & Generation Duration Curve", "Kurva Durasi Beban & Pembangkit", "負荷・発電持続曲線")}
              caption={tr(lang, "8,760-hour sorted power profile (kW)", "Urutan daya sepanjang 8.760 jam (kW)", "8,760時間降順プロファイル (kW)")}
            />
          )}
        </section>
      )}

      {sections.energyAndOperations && (
        <section className="print-chapter">
          <h3>
            {tr(
              lang,
              "3. Energy Performance & System Operations",
              "3. Kinerja Energi & Operasi Sistem",
              "3. エネルギー実績・運用状況",
            )}
          </h3>
          <p className="print-note" style={{ marginBottom: "0.75rem" }}>
            {tr(
              lang,
              "This chapter presents monthly energy generation balances, full-year energy flow distribution, and hourly dispatch coordination across solar, storage, thermal backup, and grid supply.",
              "Bab ini merangkum neraca produksi dan konsumsi energi sepanjang 12 bulan, distribusi aliran energi tahunan, serta koordinasi operasi harian antar pembangkit, baterai, dan jaringan PLN.",
              "本章では、12ヶ月間のエネルギー収支、年間エネルギーフロー、および各電源・蓄電池の時間別運用状況を示します。",
            )}
          </p>

          {monthlyBarOpt && (
            <PrintChartImage
              option={monthlyBarOpt}
              title={tr(lang, "Monthly Energy Balance (MWh)", "Neraca Energi Bulanan (MWh)", "月別エネルギー収支 (MWh)")}
              caption={tr(lang, "Monthly generation mix vs facility demand", "Bauran pasokan bulanan terhadap kebutuhan beban", "月別発電内訳と負荷需要")}
            />
          )}

          {lightSankeySvg ? (
            <div className="print-block">
              <h4>{tr(lang, "Annual Energy Flow (Sankey)", "Diagram Sankey Aliran Energi Tahun 1", "年間エネルギーフロー（サンキー図）")}</h4>
              <div className="print-svg-frame" dangerouslySetInnerHTML={{ __html: lightSankeySvg }} />
            </div>
          ) : null}

          <div className="print-block">
            <h4>{tr(lang, "Monthly Energy Summary Table (MWh)", "Tabel Ringkasan Energi Bulanan (MWh)", "月別エネルギー収支表 (MWh)")}</h4>
            <table className="print-table">
              <thead>
                <tr>
                  <th>{tr(lang, "Month", "Bulan", "月")}</th>
                  <th>{tr(lang, "Load", "Beban", "負荷")}</th>
                  <th>PV</th>
                  {caps.hasBiomass && <th>Biomass</th>}
                  {caps.hasDiesel && <th>Diesel</th>}
                  {caps.hasBess && <th>BESS Dis.</th>}
                  <th>{tr(lang, "Grid Imp.", "Impor Grid", "買電")}</th>
                  <th>{tr(lang, "Unmet", "Unmet", "未供給")}</th>
                </tr>
              </thead>
              <tbody>
                {result.monthly.map((m) => (
                  <tr key={m.month}>
                    <td>{MONTH_NAMES[m.month - 1] ?? m.month}</td>
                    <td>{formatNumber(m.load_kwh / 1000, lang, 1)}</td>
                    <td>{formatNumber(m.pv_generation_kwh / 1000, lang, 1)}</td>
                    {caps.hasBiomass && <td>{formatNumber(m.biomass_generation_kwh / 1000, lang, 1)}</td>}
                    {caps.hasDiesel && <td>{formatNumber((m.diesel_generation_kwh ?? 0) / 1000, lang, 1)}</td>}
                    {caps.hasBess && <td>{formatNumber(m.bess_discharge_kwh / 1000, lang, 1)}</td>}
                    <td>{formatNumber(m.grid_import_kwh / 1000, lang, 1)}</td>
                    <td>{formatNumber(m.unmet_load_kwh / 1000, lang, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {dispatchOpt && (
            <PrintChartImage
              option={dispatchOpt}
              title={tr(lang, "Sample 7-Day Hourly Dispatch", "Sampel Dispatch Operasi 7 Hari (168 Jam)", "代表7日間 運転ディスパッチ")}
              caption={tr(lang, "Supply coordination against hourly facility load", "Koordinasi sumber energi mengikuti beban harian", "時間別負荷に対する電源協調運転")}
            />
          )}
          {socOpt && (
            <PrintChartImage
              option={socOpt}
              height={210}
              title={tr(lang, "Sample 7-Day Battery State of Charge (SOC)", "Sampel Kurva Status Baterai (SOC) 7 Hari", "代表7日間 蓄電池SOC推移")}
              caption={tr(lang, "Battery charge and discharge cycle (%)", "Siklus pengisian dan pengosongan baterai (%)", "充放電サイクル (%)")}
            />
          )}
          {genOpsOpt && (
            <PrintChartImage
              option={genOpsOpt}
              title={tr(lang, "Monthly Generator Fuel & Operating Hours", "Operasi Generator & Konsumsi Bahan Bakar Bulanan", "月別発電機燃料消費・稼働時間")}
            />
          )}
        </section>
      )}

      {sections.lifetimeAndEsg && (
        <section className="print-chapter">
          <h3>
            {tr(
              lang,
              `4. Long-Term Outlook (${result.lifetime_summary.project_lifetime_years} Years) & ESG Impact`,
              `4. Proyeksi Jangka Panjang (${result.lifetime_summary.project_lifetime_years} Tahun) & Dampak Lingkungan`,
              `4. 長期見通し（${result.lifetime_summary.project_lifetime_years}年）および環境効果`,
            )}
          </h3>
          <p className="print-note" style={{ marginBottom: "0.75rem" }}>
            {tr(
              lang,
              "Multi-year performance modeling accounts for module degradation, battery capacity fade and planned replacements, as well as cumulative greenhouse gas reductions.",
              "Pemodelan multi-tahun memperhitungkan degradasi alami modul, penurunan kapasitas efektif baterai, jadwal penggantian/overhaul utama, serta kontribusi penurunan emisi gas rumah kaca.",
              "長期シミュレーションには太陽光パネルの経年劣化、蓄電池の容量低下と更新計画、および累積CO2削減効果を反映しています。",
            )}
          </p>

          <div className="print-kpi-grid">
            <div className="print-kpi">
              <span>{tr(lang, "Lifetime Clean Supply", "Total Energi Terpenuhi", "累積供給電力量")}</span>
              <strong>{formatNumber(result.lifetime_summary.total_served_load_kwh / 1000, lang, 0)} MWh</strong>
            </div>
            <div className="print-kpi">
              <span>{tr(lang, "Major Replacements", "Penggantian Baterai / Overhaul", "主要交換・オーバーホール")}</span>
              <strong>
                {result.lifetime_summary.total_bess_replacements}x BESS / {result.lifetime_summary.total_biomass_overhauls + (result.lifetime_summary.total_diesel_overhauls ?? 0)}x Gen
              </strong>
            </div>
            <div className="print-kpi">
              <span>{tr(lang, "Annual CO2e Avoided", "Reduksi Emisi Tahunan", "年間CO2削減量")}</span>
              <strong>{em ? `${formatNumber(em.avoided_emissions_tons_co2e, lang, 0)} ton` : "-"}</strong>
            </div>
            <div className="print-kpi">
              <span>{tr(lang, "Equivalent Trees / Yr", "Setara Penanaman Pohon / Thn", "植林換算本数 / 年")}</span>
              <strong>{em?.equivalent_trees_per_year ? formatNumber(em.equivalent_trees_per_year, lang, 0) : "-"}</strong>
            </div>
          </div>

          {lifetimeOpt && (
            <PrintChartImage
              option={lifetimeOpt}
              title={tr(lang, "Multi-Year PV Generation & Renewable Share", "Tren Produksi PV & Porsi Terbarukan Multi-Tahun", "複数年PV発電量・再エネ比率推移")}
            />
          )}
          {degOpt && (
            <PrintChartImage
              option={degOpt}
              title={tr(lang, "Equipment Capacity Degradation Projection", "Proyeksi Degradasi Kapasitas Efektif Peralatan", "設備実効容量劣化予測")}
            />
          )}
        </section>
      )}

      {sections.clientEconomics && (
        <section className="print-chapter">
          <h3>
            {tr(
              lang,
              "5. Commercial Overview, Client Value & Implementation Roadmap",
              "5. Gambaran Komersial, Nilai Tambah Klien & Tahapan Implementasi",
              "5. 商業概要・顧客メリット・導入ロードマップ",
            )}
          </h3>
          {tb ? (
            <table className="print-table" style={{ marginBottom: "0.75rem" }}>
              <thead>
                <tr>
                  <th>{tr(lang, "Electricity Cost Component", "Komponen Biaya Listrik", "電気料金項目")}</th>
                  <th>{tr(lang, "Baseline (Grid Only)", "Baseline (Grid Penuh)", "現状（系統のみ）")}</th>
                  <th>{tr(lang, "With Hybrid System", "Dengan Sistem Hybrid", "ハイブリッド導入後")}</th>
                  <th>{tr(lang, "Indicative Annual Savings", "Indikasi Penghematan / Thn", "年間削減見込")}</th>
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
                  <td><strong>{tr(lang, "Total Annual Electricity Bill", "Total Tagihan Listrik Tahunan", "年間電気料金合計")}</strong></td>
                  <td><strong>{formatCompactCurrency(tb.baseline_total_cost_idr, curr, lang)}</strong></td>
                  <td><strong>{formatCompactCurrency(tb.hybrid_total_cost_idr, curr, lang)}</strong></td>
                  <td><strong>{formatCompactCurrency(tb.total_annual_savings_idr, curr, lang)}</strong></td>
                </tr>
              </tbody>
            </table>
          ) : (
            <p className="print-note" style={{ marginBottom: "0.75rem" }}>
              {tr(
                lang,
                `Reference grid electricity tariff used in this screening: ${formatCurrency(project.finance.electricity_tariff_per_kwh, curr, lang, 0)}/kWh.`,
                `Tarif listrik acuan yang digunakan pada penyaringan awal ini: ${formatCurrency(project.finance.electricity_tariff_per_kwh, curr, lang, 0)}/kWh.`,
                `本概算評価における基準電力単価: ${formatCurrency(project.finance.electricity_tariff_per_kwh, curr, lang, 0)}/kWh。`,
              )}
            </p>
          )}

          {includeClientCapex && fin && (
            <div className="print-kpi-grid" style={{ marginBottom: "0.75rem" }}>
              <div className="print-kpi">
                <span>{tr(lang, "Indicative Total CAPEX", "Estimasi Indikatif Total CAPEX", "初期投資額概算 (CAPEX)")}</span>
                <strong>{formatCompactCurrency(fin.gross_capex, curr, lang)}</strong>
              </div>
              {fin.capital_grant > 0 && (
                <div className="print-kpi">
                  <span>{tr(lang, "Net CAPEX (After Grant)", "Estimasi CAPEX Bersih", "正味CAPEX")}</span>
                  <strong>{formatCompactCurrency(fin.net_capex, curr, lang)}</strong>
                </div>
              )}
            </div>
          )}

          <div className="print-block">
            <h4>{tr(lang, "Strategic Value Proposition for Client", "Nilai Tambah Strategis bagi Klien", "顧客への戦略的価値")}</h4>
            <ul className="print-steps-list">
              <li>{tr(lang, "Predictable long-term power cost reduction and lower peak-hour tariff exposure.", "Efisiensi biaya listrik jangka panjang dan penurunan beban impor pada jam puncak (WBP).", "長期的な電力コスト低減とピーク時間帯料金の抑制。")}</li>
              <li>{tr(lang, "Measurable Scope 2 emissions reduction supporting ESG compliance and green supply-chain targets.", "Penurunan emisi Scope 2 yang terukur untuk mendukung target ESG dan daya saing rantai pasok hijau.", "ESG対応・サプライチェーン脱炭素に資するScope 2排出削減。")}</li>
              <li>{tr(lang, "Seamless integration with existing grid infrastructure without disrupting ongoing facility operations.", "Integrasi bertahap bersama jaringan listrik eksisting tanpa mengganggu kontinuitas operasional.", "既存受電設備を活かした段階的導入と安定操業の維持。")}</li>
            </ul>
          </div>

          <div className="print-block">
            <h4>{tr(lang, "Implementation & Cooperation Roadmap", "Alur Tahapan Menuju Implementasi", "導入・協議ロードマップ")}</h4>
            <div className="print-roadmap-flow">
              {roadmapSteps.map((step) => (
                <div key={step} className="print-roadmap-step">{step}</div>
              ))}
            </div>
          </div>
        </section>
      )}

      {sections.conclusion && conclusionParagraphs.length > 0 && (
        <section className="print-chapter">
          <h3>
            {tr(
              lang,
              "6. Conclusion & Next Milestone",
              "6. Kesimpulan & Langkah Lanjutan",
              "6. 結論および今後の進め方",
            )}
          </h3>
          <div className="print-conclusion-box">
            {conclusionParagraphs.map((p, idx) => (
              <p key={idx}>{p}</p>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
