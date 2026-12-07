"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import HybridShell from "@/components/hybrid/HybridShell";
import PrintReportPreview, {
  type ClientReportSections,
  type InternalReportSections,
} from "@/components/hybrid/PrintReportPreview";
import type { ReportEdition } from "@/lib/report-charts";
import {
  getDefaultProposalMeta,
  loadProposalMeta,
  loadStoredProposalMeta,
  saveProposalMeta,
  type ReportProposalMeta,
  type ReportScheme,
} from "@/lib/report-narrative";
import { useToast } from "@/components/Toast";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { getSupabaseClient } from "@/lib/supabase-client";
import { getProjectOrganizationId, type SupabaseLikeClient } from "@/lib/supabase-hybrid-sync";
import { getOrganizationProfile, validateOrganizationLogoDataUrl } from "@/lib/supabase-sharing-profile";
import { slowEngineNoteFor, downloadFile } from "@/lib/format";
import { downloadHybridExcelReport } from "@/lib/hybrid-api";
import {
  buildCashflowCsv,
  buildElectricalBoqCsv,
  buildExportFilenameSlug,
  buildHourlyCsv,
  buildProjectSummaryCsv,
  buildSweepCsv,
  downloadBlob,
} from "@/lib/hybrid-export";
import { getSensitivityResult, getSweepResult } from "@/lib/hybrid-storage";
import type { HybridSensitivityResponse, HybridSweepResult } from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";
import { MissingProjectState, useHybridProject } from "@/lib/use-hybrid-project";

export default function HybridExportPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = use(params);
  const { project, result, ready } = useHybridProject(projectId);
  const { lang } = usePreferences();
  const { pushToast } = useToast();
  const { configured, user } = useAuth();

  const [sweepResult, setSweepResult] = useState<HybridSweepResult | null>(null);
  const [sensitivityResult, setSensitivityResult] = useState<HybridSensitivityResponse | null>(null);
  const [edition, setEdition] = useState<ReportEdition>("client");
  const [includeClientCapex, setIncludeClientCapex] = useState<boolean>(false);
  const [proposalMeta, setProposalMeta] = useState<ReportProposalMeta>({
    preparedBy: "",
    preparedFor: "",
    documentNumber: "",
    projectScheme: "ppa",
    keyConditions: "",
  });
  const [metaLoaded, setMetaLoaded] = useState(false);
  const [orgBranding, setOrgBranding] = useState<{ logoUrl: string | null; legalName: string | null }>({
    logoUrl: null,
    legalName: null,
  });
  const [clientSections, setClientSections] = useState<ClientReportSections>({
    abbreviations: true,
    executive: true,
    locationAndSystem: true,
    energyAndOperations: true,
    lifetimeAndEsg: true,
    clientEconomics: true,
    conclusion: true,
  });
  const [internalSections, setInternalSections] = useState<InternalReportSections>({
    abbreviations: true,
    executive: true,
    systemAndElectrical: true,
    energyAndAudit: true,
    financeAndCashflow: true,
    sensitivityAndSweep: true,
    conclusion: true,
    appendix: true,
  });
  const [includeSweepInExcel, setIncludeSweepInExcel] = useState(true);
  const [includeSensInExcel, setIncludeSensInExcel] = useState(true);

  const [excelLoading, setExcelLoading] = useState(false);
  const [excelSlow, setExcelSlow] = useState(false);
  const [excelError, setExcelError] = useState<string | null>(null);

  useEffect(() => {
    setSweepResult(getSweepResult(projectId));
    setSensitivityResult(getSensitivityResult(projectId));
  }, [projectId]);

  useEffect(() => {
    if (!project) return;
    const defaults = getDefaultProposalMeta(project, lang);
    const stored = loadStoredProposalMeta(projectId);
    setProposalMeta(loadProposalMeta(projectId, defaults));
    setMetaLoaded(true);

    const orgId = getProjectOrganizationId(projectId);
    if (!configured || !user || !orgId) return;
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    let active = true;

    void (async () => {
      try {
        const profile = await getOrganizationProfile(client, orgId);
        if (!active || !profile) return;
        setOrgBranding({
          logoUrl: validateOrganizationLogoDataUrl(profile.logo_storage_path),
          legalName: profile.legal_name ?? null,
        });
        setProposalMeta((prev) => ({
          ...prev,
          preparedBy:
            stored?.preparedBy?.trim()
              ? prev.preparedBy
              : profile.default_prepared_by || profile.legal_name || prev.preparedBy,
          keyConditions:
            stored?.keyConditions?.trim()
              ? prev.keyConditions
              : profile.default_footer_note || prev.keyConditions,
        }));
      } catch {
        // Abaikan bila profil organisasi belum diisi.
      }
    })();

    return () => {
      active = false;
    };
  }, [configured, lang, project, projectId, user]);

  function updateProposalMeta(patch: Partial<ReportProposalMeta>) {
    setProposalMeta((prev) => {
      const next = { ...prev, ...patch };
      saveProposalMeta(projectId, next);
      return next;
    });
  }

  useEffect(() => {
    if (!excelLoading) {
      setExcelSlow(false);
      return;
    }
    const t = setTimeout(() => setExcelSlow(true), 3000);
    return () => clearTimeout(t);
  }, [excelLoading]);

  if (!ready) {
    return (
      <div className="state" role="status">
        <p>{tr(lang, "Loading report export page...", "Lagi memuat halaman ekspor laporan...", "レポート出力画面を読み込み中...")}</p>
      </div>
    );
  }

  if (!project) {
    return <MissingProjectState />;
  }

  const slug = buildExportFilenameSlug(project.project.project_name);

  async function handleDownloadExcel() {
    if (!project || !result) return;
    setExcelLoading(true);
    setExcelError(null);
    try {
      const { blob, filename } = await downloadHybridExcelReport({
        cfg: project,
        result,
        language: lang,
        sweepResult: includeSweepInExcel ? sweepResult : null,
        sensitivityResult: includeSensInExcel ? sensitivityResult : null,
      });
      downloadBlob(filename, blob);
      pushToast(
        tr(
          lang,
          `Excel workbook "${filename}" downloaded.`,
          `Mantap! File Excel "${filename}" sudah terunduh.`,
          `Excelブック「${filename}」をダウンロードしました。`,
        ),
        "success",
      );
    } catch (err) {
      if (err instanceof ApiError) {
        const msgs = [...err.problems.general, ...Object.values(err.problems.fields)];
        setExcelError(msgs[0] ?? err.message);
      } else {
        setExcelError(
          err instanceof Error
            ? err.message
            : tr(
                lang,
                "Failed to generate Excel workbook.",
                "Gagal menyusun file Excel.",
                "Excelファイルの生成に失敗しました。",
              ),
        );
      }
    } finally {
      setExcelLoading(false);
    }
  }

  function handleDownloadHourlyCsv() {
    if (!result) return;
    const csv = buildHourlyCsv(result);
    if (!csv) {
      pushToast(
        tr(
          lang,
          "8,760-hour data is not available in this simulation cache. Re-run the simulation from Step 7.",
          "Data 8.760 jam belum ada di cache browser ini. Yuk jalankan ulang simulasi dari Langkah 7!",
          "このキャッシュには8,760時間データが含まれていません。ステップ7から再計算を実行してください。",
        ),
        "error",
      );
      return;
    }
    downloadFile(`${slug}-hourly-8760.csv`, csv, "text/csv;charset=utf-8");
  }

  function handleDownloadCashflowCsv() {
    if (!result) return;
    downloadFile(`${slug}-arus-kas.csv`, buildCashflowCsv(result), "text/csv;charset=utf-8");
  }

  function handleDownloadSweepCsv() {
    if (!sweepResult) return;
    downloadFile(`${slug}-sapuan-kombinasi.csv`, buildSweepCsv(sweepResult), "text/csv;charset=utf-8");
  }

  function handleDownloadElectricalBoqCsv() {
    if (!result) return;
    const csv = buildElectricalBoqCsv(result, lang);
    if (!csv) return;
    downloadFile(`${slug}-boq-kelistrikan.csv`, csv, "text/csv;charset=utf-8");
  }

  function handleDownloadProjectSummaryCsv() {
    if (!result) return;
    downloadFile(`${slug}-ringkasan-proyek.csv`, buildProjectSummaryCsv(result, lang), "text/csv;charset=utf-8");
  }

  function handleDownloadJson() {
    if (!project || !result) return;
    const bundle = {
      exported_at: new Date().toISOString(),
      project_config: { ...project, weatherPreview: null, loadPreview: null },
      simulation_result: result,
      sweep_result: sweepResult,
      sensitivity_result: sensitivityResult,
    };
    downloadFile(`${slug}-paket-data-hybrid.json`, JSON.stringify(bundle, null, 2), "application/json");
  }

  return (
    <HybridShell
      project={project}
      activeStep="export"
      title={tr(
        lang,
        "Export Reports & Raw Data",
        "Ekspor Laporan PDF, File Excel & Data Mentah",
        "レポート出力（PDF・Excel・CSV生データ）",
      )}
      subtitle={tr(
        lang,
        "Download presentation-ready engineering and financial reports in PDF format, multi-sheet Excel workbooks, or 8,760-hour CSV files.",
        "Unduh laporan teknis & keuangan siap presentasi dalam format PDF A4, file Excel multi-sheet, atau CSV deret 8.760 jam.",
        "プレゼン・提出用のA4技術・財務PDFレポート、マルチシートExcelブック (.xlsx)、8,760時間CSVをダウンロードできます。",
      )}
      result={result}
    >
      {!result ? (
        <div className="state">
          <h2>
            {tr(
              lang,
              "No simulation results to export yet",
              "Belum ada hasil simulasi buat diekspor nih",
              "出力可能なシミュレーション結果がまだありません",
            )}
          </h2>
          <p>
            {tr(
              lang,
              "PDF, Excel, and CSV reports require real simulation results from the backend calculation engine.",
              "Laporan PDF, Excel, dan CSV butuh hasil hitungan nyata dari mesin backend. Yuk jalankan dulu simulasinya!",
              "PDF・Excel・CSVレポートの出力には、バックエンド計算エンジンのシミュレーション結果が必要です。",
            )}
          </p>
          <div className="row" style={{ borderTop: 0, paddingTop: "0.75rem", marginTop: "0.5rem" }}>
            <Link href={`/hybrid/${project.id}/run`} className="btn primary">
              {tr(
                lang,
                "Go to Step 7: Run Simulation",
                "Ke Halaman 7: Gas Simulasi",
                "ステップ7へ: シミュレーションを実行",
              )}
            </Link>
          </div>
        </div>
      ) : (
        <>
          <div className="grid-3 no-print">
            {/* Kartu 1: Laporan PDF Initial Desktop Study A4 */}
            <section className="card" aria-labelledby="h-exp-pdf">
              <div className="card-header">
                <h2 id="h-exp-pdf">{tr(lang, "PDF Desktop Study (A4)", "Laporan PDF Desktop Study (A4)", "PDF調査レポート (A4)")}</h2>
                <span className="chip">{tr(lang, "Charts & Diagrams", "Grafik & Diagram", "図表・グラフ付")}</span>
              </div>
              <p className="note">
                {tr(
                  lang,
                  <>
                    Choose an edition (Client or Internal Management), then click Print and select <strong>&ldquo;Save as PDF&rdquo;</strong> in your browser.
                  </>,
                  <>
                    Pilih edisi laporan (Klien atau Internal Manajemen), atur bab yang ingin ditampilkan, lalu pilih <strong>&ldquo;Save as PDF / Simpan sebagai PDF&rdquo;</strong> di jendela print browser.
                  </>,
                  <>
                    レポート版（顧客向け・社内向け）を選択し、印刷ダイアログで<strong>「PDFに保存」</strong>を選んでください。
                  </>,
                )}
              </p>

              <div className="fld" role="radiogroup" aria-label={tr(lang, "Report Edition", "Edisi Laporan", "レポート版")}>
                <label className="check-row">
                  <input
                    type="radio"
                    name="report-edition"
                    checked={edition === "client"}
                    onChange={() => setEdition("client")}
                  />
                  <span>
                    <strong>{tr(lang, "Client Edition (Initial Desktop Study)", "Edisi Klien (Initial Desktop Study)", "顧客向け版 (初期デスクトップスタディ)")}</strong>
                    <br />
                    <small style={{ color: "var(--muted)" }}>
                      {tr(
                        lang,
                        "Technical fit, reliability, ESG, and bill savings without internal IRR/NPV/WACC.",
                        "Fokus kecocokan teknis, keandalan, ESG, dan manfaat tagihan tanpa IRR/NPV/WACC.",
                        "技術適合性・信頼性・環境効果・料金削減に重点（IRR/NPV非表示）。",
                      )}
                    </small>
                  </span>
                </label>
                <label className="check-row">
                  <input
                    type="radio"
                    name="report-edition"
                    checked={edition === "internal"}
                    onChange={() => setEdition("internal")}
                  />
                  <span>
                    <strong>{tr(lang, "Internal Management Edition (Full)", "Edisi Internal Manajemen (Lengkap)", "社内経営層向け版 (詳細)")}</strong>
                    <br />
                    <small style={{ color: "var(--muted)" }}>
                      {tr(
                        lang,
                        "Full investment KPIs, energy audit, SLD/BoQ, cash flow, sensitivity, and sweep.",
                        "Lengkap: KPI investasi, audit energi, SLD/BoQ, arus kas, sensitivitas, dan sweep.",
                        "投資KPI・エネルギー監査・電気設計・キャッシュフロー・感度分析を網羅。",
                      )}
                    </small>
                  </span>
                </label>
              </div>

              {edition === "client" ? (
                <div className="fld" style={{ borderTop: "1px solid var(--border)", paddingTop: "0.625rem" }}>
                  <label className="check-row" style={{ marginBottom: "0.35rem" }}>
                    <input
                      type="checkbox"
                      checked={includeClientCapex}
                      onChange={(e) => setIncludeClientCapex(e.target.checked)}
                    />
                    <span>
                      <strong>{tr(lang, "Include Indicative Total CAPEX", "Sertakan Estimasi Indikatif Total CAPEX", "概算総CAPEXを含める")}</strong>
                    </span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={clientSections.abbreviations}
                      onChange={(e) => setClientSections((s) => ({ ...s, abbreviations: e.target.checked }))}
                    />
                    <span>{tr(lang, "Abbreviations & Glossary", "Daftar Singkatan & Istilah", "略語・用語集")}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={clientSections.executive}
                      onChange={(e) => setClientSections((s) => ({ ...s, executive: e.target.checked }))}
                    />
                    <span>{tr(lang, "1. Client Executive Summary", "1. Ringkasan Eksekutif Klien", "1. 顧客向けサマリー")}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={clientSections.locationAndSystem}
                      onChange={(e) => setClientSections((s) => ({ ...s, locationAndSystem: e.target.checked }))}
                    />
                    <span>{tr(lang, "2. Site, Load & System Concept (Schematic + Charts)", "2. Profil Lokasi, Beban & Konsep Sistem (Skema + Grafik)", "2. 地点・負荷・システム構成")}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={clientSections.energyAndOperations}
                      onChange={(e) => setClientSections((s) => ({ ...s, energyAndOperations: e.target.checked }))}
                    />
                    <span>{tr(lang, "3. Energy Performance & Operations (Sankey + Dispatch)", "3. Kinerja Energi & Operasi (Sankey + Dispatch)", "3. エネルギー実績・運転")}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={clientSections.lifetimeAndEsg}
                      onChange={(e) => setClientSections((s) => ({ ...s, lifetimeAndEsg: e.target.checked }))}
                    />
                    <span>{tr(lang, "4. Long-Term Outlook & ESG Impact", "4. Proyeksi Jangka Panjang & Dampak Lingkungan", "4. 長期見通し・環境効果")}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={clientSections.clientEconomics}
                      onChange={(e) => setClientSections((s) => ({ ...s, clientEconomics: e.target.checked }))}
                    />
                    <span>{tr(lang, "5. Commercial Benefits & Roadmap", "5. Manfaat Ekonomi Klien & Roadmap", "5. 顧客メリット・ロードマップ")}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={clientSections.conclusion}
                      onChange={(e) => setClientSections((s) => ({ ...s, conclusion: e.target.checked }))}
                    />
                    <span>{tr(lang, "6. Conclusion & Next Milestone", "6. Kesimpulan & Langkah Lanjutan", "6. 結論と次のステップ")}</span>
                  </label>
                </div>
              ) : (
                <div className="fld" style={{ borderTop: "1px solid var(--border)", paddingTop: "0.625rem" }}>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={internalSections.abbreviations}
                      onChange={(e) => setInternalSections((s) => ({ ...s, abbreviations: e.target.checked }))}
                    />
                    <span>{tr(lang, "Abbreviations & Glossary", "Daftar Singkatan & Istilah", "略語・用語集")}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={internalSections.executive}
                      onChange={(e) => setInternalSections((s) => ({ ...s, executive: e.target.checked }))}
                    />
                    <span>{tr(lang, "1. Management KPIs & Investment Summary", "1. Ringkasan Eksekutif & KPI Investasi", "1. 投資KPIサマリー")}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={internalSections.systemAndElectrical}
                      onChange={(e) => setInternalSections((s) => ({ ...s, systemAndElectrical: e.target.checked }))}
                    />
                    <span>{tr(lang, "2. System Architecture, EMS & SLD/BoQ", "2. Arsitektur Sistem, EMS & Kelistrikan", "2. システム・電気設計")}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={internalSections.energyAndAudit}
                      onChange={(e) => setInternalSections((s) => ({ ...s, energyAndAudit: e.target.checked }))}
                    />
                    <span>{tr(lang, "3. Technical Performance, Charts & Energy Audit", "3. Analisis Teknis, Grafik Lengkap & Audit Energi", "3. 技術性能・エネルギー監査")}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={internalSections.financeAndCashflow}
                      onChange={(e) => setInternalSections((s) => ({ ...s, financeAndCashflow: e.target.checked }))}
                    />
                    <span>{tr(lang, "4. Commercial Overview & Cash Flow", "4. Gambaran Komersial, Tarif PLN & Arus Kas", "4. 財務分析・キャッシュフロー")}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={internalSections.sensitivityAndSweep}
                      onChange={(e) => setInternalSections((s) => ({ ...s, sensitivityAndSweep: e.target.checked }))}
                    />
                    <span>{tr(lang, "5. Sensitivity, Sizing Sweep, Lifetime & Risks", "5. Sensitivitas, Sizing Sweep, Umur Proyek & Risiko", "5. 感度分析・スイープ・リスク")}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={internalSections.conclusion}
                      onChange={(e) => setInternalSections((s) => ({ ...s, conclusion: e.target.checked }))}
                    />
                    <span>{tr(lang, "6. Management Conclusion", "6. Kesimpulan & Rekomendasi Manajemen", "6. 結論と提言")}</span>
                  </label>
                  <label className="check-row">
                    <input
                      type="checkbox"
                      checked={internalSections.appendix}
                      onChange={(e) => setInternalSections((s) => ({ ...s, appendix: e.target.checked }))}
                    />
                    <span>{tr(lang, "7. Design Parameters & Audit Appendix", "7. Lampiran Parameter Desain & Jejak Audit", "7. 設計前提条件付録")}</span>
                  </label>
                </div>
              )}

              <details style={{ marginTop: "0.75rem", borderTop: "1px solid var(--border)", paddingTop: "0.625rem" }}>
                <summary style={{ cursor: "pointer", fontSize: "0.875rem", fontWeight: 600 }}>
                  {tr(lang, "Proposal Metadata (Optional)", "Metadata Proposal (Opsional)", "提案書メタデータ（任意）")}
                </summary>
                <div style={{ display: "grid", gap: "0.5rem", marginTop: "0.625rem" }}>
                  <label style={{ fontSize: "0.8rem" }}>
                    {tr(lang, "Prepared By", "Disiapkan Oleh", "作成元")}
                    <input
                      type="text"
                      value={proposalMeta.preparedBy}
                      onChange={(e) => updateProposalMeta({ preparedBy: e.target.value })}
                      style={{ width: "100%", marginTop: "0.2rem" }}
                    />
                  </label>
                  <label style={{ fontSize: "0.8rem" }}>
                    {tr(lang, "Prepared For (Client / Facility)", "Disiapkan Untuk (Klien / Fasilitas)", "提出先（顧客名）")}
                    <input
                      type="text"
                      value={proposalMeta.preparedFor}
                      onChange={(e) => updateProposalMeta({ preparedFor: e.target.value })}
                      style={{ width: "100%", marginTop: "0.2rem" }}
                    />
                  </label>
                  <label style={{ fontSize: "0.8rem" }}>
                    {tr(lang, "Project Scheme", "Skema Proyek", "事業スキーム")}
                    <select
                      value={proposalMeta.projectScheme}
                      onChange={(e) => updateProposalMeta({ projectScheme: e.target.value as ReportScheme })}
                      style={{ width: "100%", marginTop: "0.2rem" }}
                    >
                      <option value="ppa">Corporate PPA / Captive Power</option>
                      <option value="epc">EPC Turnkey (Kepemilikan Klien)</option>
                      <option value="spc">Dedicated SPC (Special Purpose Company)</option>
                      <option value="leasing">Equipment Leasing / Operating Lease</option>
                    </select>
                  </label>
                  <label style={{ fontSize: "0.8rem" }}>
                    {tr(lang, "Document Number", "Nomor Dokumen", "文書番号")}
                    <input
                      type="text"
                      value={proposalMeta.documentNumber}
                      onChange={(e) => updateProposalMeta({ documentNumber: e.target.value })}
                      style={{ width: "100%", marginTop: "0.2rem" }}
                    />
                  </label>
                  <label style={{ fontSize: "0.8rem" }}>
                    {tr(lang, "Key Prerequisites / Notes", "Prasyarat Utama / Catatan Singkat", "主な前提条件")}
                    <textarea
                      rows={2}
                      value={proposalMeta.keyConditions}
                      onChange={(e) => updateProposalMeta({ keyConditions: e.target.value })}
                      style={{ width: "100%", marginTop: "0.2rem" }}
                    />
                  </label>
                </div>
              </details>

              <div className="row">
                <button type="button" className="btn primary" onClick={() => window.print()}>
                  {edition === "client"
                    ? tr(lang, "Print / Save PDF (Client Edition)", "Cetak / Simpan PDF (Edisi Klien)", "印刷 / PDF保存 (顧客向け)")
                    : tr(lang, "Print / Save PDF (Internal Edition)", "Cetak / Simpan PDF (Edisi Internal)", "印刷 / PDF保存 (社内向け)")}
                </button>
              </div>
            </section>

            {/* Kartu 2: Buku Kerja Excel .xlsx (Opsi E1 Backend) */}
            <section className="card" aria-labelledby="h-exp-xlsx">
              <div className="card-header">
                <h2 id="h-exp-xlsx">{tr(lang, "Excel Workbook (.xlsx)", "File Excel (.xlsx)", "Excelブック (.xlsx)")}</h2>
                <span className="chip">Multi-Sheet</span>
              </div>
              <p className="note">
                {tr(
                  lang,
                  <>Generated directly by the Python backend (<code>openpyxl</code>) with ready-to-use number formatting:</>,
                  <>Disusun langsung oleh mesin Python (<code>openpyxl</code>) dengan format tabel & angka siap olah:</>,
                  <>Pythonバックエンド (<code>openpyxl</code>) で数値書式付きのマルチシートを生成します:</>,
                )}
              </p>
              <ul style={{ margin: "0.5rem 0", paddingLeft: "1.25rem", fontSize: "0.875rem", color: "var(--muted)" }}>
                <li><code>Ringkasan</code> ({tr(lang, "KPIs, LCOE, Emissions", "KPI, LCOE, Emisi", "主要KPI・LCOE・排出量")})</li>
                <li><code>Energi_Bulanan</code> ({tr(lang, "12 months + Total", "12 bulan + Total", "12ヶ月分＋合計")})</li>
                <li><code>Arus_Kas_Tahunan</code> ({tr(lang, "Year 0 to N", "Tahun 0 sampai N", "0年目〜N年目")})</li>
                <li><code>Asumsi_Konfigurasi</code> ({tr(lang, "Project Assumptions", "Parameter & Asumsi Proyek", "設計前提条件")})</li>
              </ul>
              {sweepResult && (
                <label className="check-row">
                  <input type="checkbox" checked={includeSweepInExcel} onChange={(e) => setIncludeSweepInExcel(e.target.checked)} />
                  <span>
                    {tr(
                      lang,
                      <>Include <code>Hasil_Sapuan</code> sheet</>,
                      <>Sertakan sheet <code>Hasil_Sapuan</code></>,
                      <><code>Hasil_Sapuan</code> シートを含める</>,
                    )}
                  </span>
                </label>
              )}
              {sensitivityResult && (
                <label className="check-row">
                  <input type="checkbox" checked={includeSensInExcel} onChange={(e) => setIncludeSensInExcel(e.target.checked)} />
                  <span>
                    {tr(
                      lang,
                      <>Include <code>Sensitivitas</code> sheet</>,
                      <>Sertakan sheet <code>Sensitivitas</code></>,
                      <><code>Sensitivitas</code> シートを含める</>,
                    )}
                  </span>
                </label>
              )}

              {excelLoading && excelSlow && (
                <p className="note" style={{ marginTop: "0.5rem" }}>{slowEngineNoteFor(lang)}</p>
              )}
              {excelError && (
                <div className="state bad" role="alert" style={{ marginTop: "0.5rem" }}>
                  <p>{excelError}</p>
                </div>
              )}

              <div className="row">
                <button type="button" className="btn primary" disabled={excelLoading} onClick={() => void handleDownloadExcel()}>
                  {excelLoading
                    ? tr(lang, "Generating Excel...", "Lagi Menyusun Excel...", "Excelファイルを生成中...")
                    : tr(lang, "Download Excel Workbook (.xlsx)", "Unduh File Excel (.xlsx)", "Excelブック (.xlsx) をダウンロード")}
                </button>
              </div>
            </section>

            {/* Kartu 3: CSV 8.760 Jam & JSON */}
            <section className="card" aria-labelledby="h-exp-csv">
              <div className="card-header">
                <h2 id="h-exp-csv">{tr(lang, "Raw CSV & JSON Data", "Data Mentah CSV & JSON", "CSV・JSON生データ")}</h2>
                <span className="chip">{tr(lang, "8,760 Hours", "8.760 Jam", "8,760時間")}</span>
              </div>
              <p className="note">
                {tr(
                  lang,
                  "CSV files include a UTF-8 BOM marker so numeric columns open cleanly in Excel.",
                  "File CSV sudah dilengkapi UTF-8 BOM supaya begitu dibuka di Excel kolomnya langsung rapi.",
                  "CSVファイルはUTF-8 BOM付きで出力されるため、Excelでそのまま文字化けせずに開けます。",
                )}
              </p>
              {!result.hourly_year_1 && (
                <p className="note" style={{ marginTop: "0.5rem", color: "var(--warntext)" }}>
                  {tr(
                    lang,
                    "The 8,760-hour series is not cached in this result (for example due to browser storage limits). Re-run the simulation in Step 7 if you need hourly CSV.",
                    "Deret 8.760 jam tidak tersimpan di cache ini (karena batas memori browser). Jalankan ulang simulasi di Langkah 7 kalau butuh CSV per jam ya.",
                    "ブラウザ容量制限のため8,760時間シリーズがキャッシュされていません。時間別CSVが必要な場合はステップ7で再計算してください。",
                  )}
                </p>
              )}
              <div className="row" style={{ flexDirection: "column", alignItems: "stretch" }}>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={!result.hourly_year_1}
                  onClick={handleDownloadHourlyCsv}
                >
                  {tr(lang, "Download 8,760-Hour Time Series CSV", "Unduh CSV 8.760 Jam", "8,760時間時系列CSVをダウンロード")}
                </button>
                <button type="button" className="btn ghost" onClick={handleDownloadCashflowCsv}>
                  {tr(lang, "Download Annual Cash Flow CSV", "Unduh CSV Arus Kas Tahunan", "年次キャッシュフローCSVをダウンロード")}
                </button>
                {sweepResult && (
                  <button type="button" className="btn ghost" onClick={handleDownloadSweepCsv}>
                    {tr(lang, "Download Sweep Combinations CSV", "Unduh CSV Hasil Sizing (Sweep)", "容量スイープ結果CSVをダウンロード")}
                  </button>
                )}
                {result.electrical_summary && (
                  <button type="button" className="btn ghost" onClick={handleDownloadElectricalBoqCsv}>
                    {tr(lang, "Download Electrical BoQ (CSV)", "Unduh BoQ Kelistrikan (CSV)", "電気設備BoQ (CSV) をダウンロード")}
                  </button>
                )}
                <button type="button" className="btn ghost" onClick={handleDownloadProjectSummaryCsv}>
                  {tr(lang, "Download Project Summary (CSV)", "Unduh Ringkasan Proyek (CSV)", "プロジェクト概要CSVをダウンロード")}
                </button>
                <button type="button" className="btn ghost" onClick={handleDownloadJson}>
                  {tr(lang, "Download Project & Result JSON Bundle", "Unduh Paket JSON Proyek & Hasil", "プロジェクト＆結果JSONバンドルを保存")}
                </button>
              </div>
            </section>
          </div>

          <div className="sec">
            <h2 className="no-print">
              {tr(
                lang,
                "Print Report Layout Preview (A4)",
                "Pratinjau Laporan Cetak (A4)",
                "印刷レポートプレビュー (A4)",
              )}
            </h2>
            <PrintReportPreview
              project={project}
              result={result}
              sweepResult={sweepResult}
              sensitivityResult={sensitivityResult}
              edition={edition}
              meta={metaLoaded ? proposalMeta : getDefaultProposalMeta(project, lang)}
              includeClientCapex={includeClientCapex}
              clientSections={clientSections}
              internalSections={internalSections}
              orgLogoUrl={orgBranding.logoUrl}
              orgLegalName={orgBranding.legalName}
            />
          </div>
        </>
      )}
    </HybridShell>
  );
}
