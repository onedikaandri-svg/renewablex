"use client";

import PrintChartImage from "@/components/hybrid/report/PrintChartImage";
import SystemSchematicSvg from "@/components/hybrid/SystemSchematicSvg";
import { getActiveComponents } from "@/lib/active-components";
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
import { tr, type LangCode } from "@/lib/preferences";

export interface ClientReportSections {
  executive: boolean;
  locationAndSystem: boolean;
  energyAndOperations: boolean;
  lifetimeAndEsg: boolean;
  clientEconomics: boolean;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

export default function ClientDesktopStudyReport({
  project,
  result,
  sections,
  includeClientCapex,
  lightSchematicSvg,
  lightSankeySvg,
  lang,
}: {
  project: HybridProjectConfig;
  result: HybridSimulateResponse;
  sections: ClientReportSections;
  includeClientCapex: boolean;
  lightSchematicSvg: string;
  lightSankeySvg: string;
  lang: LangCode;
}) {
  const active = getActiveComponents(project);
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
      {sections.executive && (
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
                  : tr(lang, "Grid Import Reduction", "Beban Terpenuhi (Thn 1)", "供給済負荷")}
              </span>
              <strong>
                {tb
                  ? formatCompactCurrency(tb.total_annual_savings_idr, curr, lang)
                  : `${formatNumber(result.summary.served_load_kwh / 1000, lang, 1)} MWh`}
              </strong>
            </div>
          </div>

          <p className="print-note">
            {tr(
              lang,
              `Based on Year 1 hourly simulation, the proposed hybrid architecture supplies ${formatPercent(servedPct, lang, 1)} of total facility demand (${formatNumber(result.summary.served_load_kwh / 1000, lang, 1)} MWh/year) with a ${formatPercent(result.summary.renewable_fraction, lang, 1)} renewable energy share. These figures are indicative for initial desktop screening.`,
              `Berdasarkan simulasi per jam Tahun 1, konfigurasi sistem hybrid ini memenuhi ${formatPercent(servedPct, lang, 1)} kebutuhan listrik fasilitas (${formatNumber(result.summary.served_load_kwh / 1000, lang, 1)} MWh/tahun) dengan porsi energi terbarukan ${formatPercent(result.summary.renewable_fraction, lang, 1)}. Angka ini merupakan hasil penyaringan awal yang bersifat indikatif.`,
              `1年目の時間別シミュレーションにより、提案システムは施設電力需要の${formatPercent(servedPct, lang, 1)}（年間 ${formatNumber(result.summary.served_load_kwh / 1000, lang, 1)} MWh）を供給し、再エネ比率は${formatPercent(result.summary.renewable_fraction, lang, 1)}となります。`,
            )}
          </p>
        </section>
      )}

      {sections.locationAndSystem && (
        <section className="print-chapter">
          <h3>
            {tr(
              lang,
              "2. Site Resource, Load Profile & System Concept",
              "2. Profil Lokasi, Beban & Konsep Sistem",
              "2. 地点気象・負荷プロファイル・システム構成",
            )}
          </h3>
          <table className="print-table" style={{ marginBottom: "0.75rem" }}>
            <thead>
              <tr>
                <th>{tr(lang, "Subsystem", "Subsistem", "サブシステム")}</th>
                <th>{tr(lang, "Status", "Status", "状態")}</th>
                <th>{tr(lang, "Nominal Capacity / Specification", "Kapasitas Nominal / Spesifikasi", "定格容量・仕様")}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Solar PV</td>
                <td>{active.pvSimActive ? tr(lang, "Active", "Aktif", "有効") : tr(lang, "Inactive", "Nonaktif", "無効")}</td>
                <td>
                  {active.pvSimActive
                    ? `${formatNumber(project.components.pv.capacity_kwp, lang, 0)} kWp (Inverter ${formatNumber(project.components.pv.inverter_ac_kw, lang, 0)} kW AC)`
                    : "-"}
                </td>
              </tr>
              <tr>
                <td>BESS (Baterai)</td>
                <td>{active.bessSimActive ? tr(lang, "Active", "Aktif", "有効") : tr(lang, "Inactive", "Nonaktif", "無効")}</td>
                <td>
                  {active.bessSimActive
                    ? `${formatNumber(project.components.bess.nominal_capacity_kwh, lang, 0)} kWh (${formatNumber(project.components.bess.max_discharge_kw, lang, 0)} kW)`
                    : "-"}
                </td>
              </tr>
              {active.biomassSimActive && (
                <tr>
                  <td>Biomass Generator</td>
                  <td>{tr(lang, "Active", "Aktif", "有効")}</td>
                  <td>
                    {formatNumber(project.components.biomass.rated_capacity_kw, lang, 0)} kW ({project.components.biomass.fuel_preset})
                  </td>
                </tr>
              )}
              {active.dieselSimActive && project.components.diesel && (
                <tr>
                  <td>Diesel Generator</td>
                  <td>{tr(lang, "Active", "Aktif", "有効")}</td>
                  <td>{formatNumber(project.components.diesel.rated_capacity_kw, lang, 0)} kW</td>
                </tr>
              )}
              <tr>
                <td>{tr(lang, "Utility Grid", "Jaringan PLN (Grid)", "系統電源")}</td>
                <td>{active.grid ? tr(lang, "Connected", "Terhubung", "連系") : tr(lang, "Off-Grid", "Off-Grid", "独立系統")}</td>
                <td>
                  {active.grid
                    ? `${tr(lang, "Import", "Impor", "買電")} ${active.gridImport ? tr(lang, "Allowed", "Diizinkan", "許可") : tr(lang, "Off", "Mati", "不可")} / ${tr(lang, "Export", "Ekspor", "売電")} ${active.gridExport ? tr(lang, "Allowed", "Diizinkan", "許可") : tr(lang, "Zero-Export", "Zero-Export", "逆潮流なし")}`
                    : "-"}
                </td>
              </tr>
            </tbody>
          </table>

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
              caption={tr(lang, "Battery charge and discharge cycle (%) ", "Siklus pengisian dan pengosongan baterai (%)", "充放電サイクル (%)")}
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
              "5. Indicative Client Benefits & Next Steps",
              "5. Gambaran Manfaat Ekonomi Klien & Langkah Lanjutan",
              "5. 顧客メリット概算と次のステップ",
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
            <h4>{tr(lang, "Recommended Next Steps Toward Full Feasibility Study", "Langkah Lanjutan Menuju Feasibility Study Penuh", "詳細FSに向けた推奨ステップ")}</h4>
            <ol className="print-steps-list">
              <li>{tr(lang, "Site walkdown, roof/land structural assessment, and shading verification.", "Survei lapangan untuk verifikasi struktur atap/lahan, jalur kabel, dan potensi bayangan.", "現地踏査による設置場所の構造・日影確認。")}</li>
              <li>{tr(lang, "15-minute or 1-hour interval load logging for at least 14 to 30 days.", "Pengukuran profil beban aktual (power logger) minimal 14 sampai 30 hari.", "実負荷計測データの取得と負荷パターンの精査。")}</li>
              <li>{tr(lang, "Utility interconnection and Zero-Export protection scheme review.", "Kajian interkoneksi dengan PLN termasuk skema proteksi dan Zero-Export.", "系統連系協議および逆潮流防止保護方式の確認。")}</li>
              <li>{tr(lang, "Final commercial proposal (EPC / PPA / Leasing) based on verified site engineering.", "Penyusunan penawaran komersial final berdasarkan hasil engineering lapangan.", "詳細設計に基づく最終商業提案の策定。")}</li>
            </ol>
          </div>
        </section>
      )}
    </div>
  );
}
