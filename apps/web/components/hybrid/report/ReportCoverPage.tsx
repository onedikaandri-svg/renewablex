"use client";

import { ViabilityChip } from "@/components/hybrid/HybridShell";
import { getActiveComponents } from "@/lib/active-components";
import { formatNumber } from "@/lib/format";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";
import type { ReportEdition } from "@/lib/report-charts";
import { getSchemeLabel, sanitizeReportText, type ReportProposalMeta } from "@/lib/report-narrative";
import { tr, type LangCode } from "@/lib/preferences";

export default function ReportCoverPage({
  project,
  result,
  edition,
  meta,
  lang,
  orgLogoUrl,
  orgLegalName,
}: {
  project: HybridProjectConfig;
  result: HybridSimulateResponse;
  edition: ReportEdition;
  meta: ReportProposalMeta;
  lang: LangCode;
  orgLogoUrl?: string | null;
  orgLegalName?: string | null;
}) {
  const active = getActiveComponents(project);
  const fin = result.finance_summary;
  const dateLabel = new Date(result.calculated_at || Date.now()).toLocaleDateString(
    lang === "en" ? "en-US" : lang === "ja" ? "ja-JP" : "id-ID",
    { year: "numeric", month: "long", day: "numeric" },
  );

  const activeLabels: string[] = [];
  if (active.pvSimActive) activeLabels.push(`Solar PV ${formatNumber(project.components.pv.capacity_kwp, lang, 0)} kWp`);
  if (active.bessSimActive) activeLabels.push(`BESS ${formatNumber(project.components.bess.nominal_capacity_kwh, lang, 0)} kWh`);
  if (active.biomassSimActive) activeLabels.push(`Biomass ${formatNumber(project.components.biomass.rated_capacity_kw, lang, 0)} kW`);
  if (active.dieselSimActive && project.components.diesel) activeLabels.push(`Diesel ${formatNumber(project.components.diesel.rated_capacity_kw, lang, 0)} kW`);
  if (active.grid) activeLabels.push(tr(lang, "PLN Grid Connection", "Koneksi Grid PLN", "系統連系"));

  return (
    <section className="print-cover-page">
      <div className="print-cover-top">
        <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", flexWrap: "wrap" }}>
          {orgLogoUrl && (
            <img
              src={orgLogoUrl}
              alt={orgLegalName || "Organization Logo"}
              style={{ maxHeight: "36px", maxWidth: "150px", objectFit: "contain" }}
            />
          )}
          <span className="print-eyebrow">
            {orgLegalName ? `${orgLegalName} | RenewableX` : "RenewableX Hybrid Energy Studio"}
          </span>
        </div>
        <span className="print-edition-badge">
          {edition === "client"
            ? tr(lang, "CLIENT EDITION | INITIAL DESKTOP STUDY", "EDISI KLIEN | INITIAL DESKTOP STUDY", "顧客向け | 初期デスクトップスタディ")
            : tr(lang, "INTERNAL MANAGEMENT | FULL DESKTOP STUDY", "EDISI INTERNAL MANAJEMEN | DESKTOP STUDY LENGKAP", "社内経営層向け | 詳細デスクトップスタディ")}
        </span>
      </div>

      <div className="print-cover-hero">
        <p className="print-cover-kicker">
          {tr(
            lang,
            "Indicative Technical & System Feasibility Report",
            "Laporan Studi Kelayakan Awal (Initial Desktop Study)",
            "ハイブリッド再生可能エネルギー導入 初期実現可能性調査レポート",
          )}
        </p>
        <h1 className="print-cover-title">{sanitizeReportText(project.project.project_name)}</h1>
        <p className="print-cover-subtitle">
          {tr(lang, "Location", "Lokasi", "地点")}: {project.project.latitude}, {project.project.longitude} ({project.project.timezone}) | {tr(lang, "Doc No", "No. Dokumen", "文書番号")}: {meta.documentNumber}
        </p>
        {edition === "internal" && fin ? (
          <div style={{ marginTop: "0.75rem" }}>
            <ViabilityChip status={fin.viability_status} />
          </div>
        ) : null}
      </div>

      <div className="print-cover-meta-grid">
        <div className="print-cover-meta-card">
          <span>{tr(lang, "Prepared For", "Disiapkan Untuk", "提出先")}</span>
          <strong>{meta.preparedFor}</strong>
        </div>
        <div className="print-cover-meta-card">
          <span>{tr(lang, "Prepared By", "Disiapkan Oleh", "作成元")}</span>
          <strong>{meta.preparedBy}</strong>
        </div>
        <div className="print-cover-meta-card">
          <span>{tr(lang, "Proposed Scheme", "Skema Proyek", "事業スキーム")}</span>
          <strong>{getSchemeLabel(meta.projectScheme, lang)}</strong>
        </div>
        <div className="print-cover-meta-card">
          <span>{tr(lang, "Study Date", "Tanggal Studi", "作成日")}</span>
          <strong>{dateLabel}</strong>
        </div>
        <div className="print-cover-meta-card">
          <span>{tr(lang, "Weather Dataset", "Sumber Data Cuaca", "気象データ")}</span>
          <strong>{result.weather_source.provider.toUpperCase()} ({result.weather_source.dataset ?? "TMY"})</strong>
        </div>
        <div className="print-cover-meta-card">
          <span>{tr(lang, "Analysis Horizon", "Horison Analisis", "評価期間")}</span>
          <strong>{project.simulation.project_lifetime_years} {tr(lang, "Years", "Tahun", "年")}</strong>
        </div>
        <div className="print-cover-meta-card">
          <span>{tr(lang, "System Configuration", "Konfigurasi Sistem", "システム構成")}</span>
          <strong>{activeLabels.join(" + ") || "-"}</strong>
        </div>
        <div className="print-cover-meta-card">
          <span>{tr(lang, "Annual Load Demand", "Kebutuhan Beban Tahunan", "年間負荷電力量")}</span>
          <strong>{formatNumber(result.summary.total_load_kwh / 1000, lang, 1)} MWh/thn</strong>
        </div>
        <div className="print-cover-meta-card">
          <span>{tr(lang, "Renewable Share", "Porsi Energi Terbarukan", "再エネ比率")}</span>
          <strong>{formatNumber(result.summary.renewable_fraction * 100, lang, 1)}%</strong>
        </div>
      </div>

      {edition === "internal" ? (
        <div className="print-cover-audit">
          <strong>{tr(lang, "Internal Audit Trail:", "Jejak Audit Internal:", "社内監査トレース:")}</strong>{" "}
          Engine v{result.engine_version} | Contract v{result.contract_version} | Hash: <code>{result.config_hash.slice(0, 16)}</code>
        </div>
      ) : null}

      <div className="print-cover-disclaimer">
        <strong>{tr(lang, "Study Scope & Disclaimer:", "Batasan Studi & Catatan Penting:", "調査範囲と免責事項:")}</strong>{" "}
        {tr(
          lang,
          "This Initial Desktop Study is prepared from hourly simulation models using satellite weather datasets and preliminary project assumptions. Figures are indicative for early screening and require on-site survey, load measurement, and grid interconnection review before final investment or bankable commitments.",
          "Laporan Initial Desktop Study ini disusun berdasarkan simulasi per jam (8.760 jam) menggunakan data cuaca satelit dan asumsi awal proyek. Seluruh angka bersifat indikatif untuk penyaringan awal (bukan hasil bankable atau jaminan akhir) dan memerlukan survei lapangan, pengukuran beban aktual, serta kajian interkoneksi sebelum keputusan konstruksi.",
          "本初期デスクトップスタディは衛星気象データおよび初期前提条件に基づく8,760時間シミュレーション結果であり、概算スクリーニング用途（銀行融資適格保証ではありません）です。最終投資判断には現地調査および系統連系協議が必要です。",
        )}
      </div>
    </section>
  );
}
