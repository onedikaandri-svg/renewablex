"use client";

import { IconDownload } from "@/components/Icons";
import { formatAuditPowerValue } from "@/lib/energy-audit-utils";
import { formatNumber } from "@/lib/format";
import type { EnergyAuditReport } from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";

export default function AuditIntegrityStrip({
  integrity,
  exportingFormat,
  exportError,
  onExport,
}: {
  integrity: EnergyAuditReport["integrity"];
  exportingFormat: "xlsx" | "csv" | null;
  exportError: string | null;
  onExport: (format: "xlsx" | "csv") => void;
}) {
  const { lang } = usePreferences();
  const isPass = integrity.closure_status === "pass";
  const numLang = lang === "id" ? "id" : "en";

  return (
    <section aria-label={tr(lang, "Technical Verification Strip", "Stempel Verifikasi Teknis", "技術検証スタンプ")}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          marginBottom: "14px",
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 600, color: "var(--navytext)" }}>
            {tr(lang, "Energy Balance & Audit", "Neraca & Audit Energi", "エネルギー収支・監査")}
          </h2>
          <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "var(--muted)" }}>
            {tr(
              lang,
              "Closed AC bus accounting, primary efficiency, and 8,760-hour EMS traceability.",
              "Akuntansi bus AC tertutup, efisiensi energi primer, dan jejak keputusan EMS 8.760 jam.",
              "ACバス収支閉合、一次エネルギー効率、および8,760時間EMS追跡。",
            )}
          </p>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          <button
            type="button"
            className="btn-primary"
            disabled={exportingFormat !== null}
            onClick={() => onExport("xlsx")}
            style={{ minHeight: "40px", display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            <IconDownload size={15} />
            {exportingFormat === "xlsx"
              ? tr(lang, "Preparing .xlsx...", "Menyiapkan .xlsx...", ".xlsx生成中...")
              : tr(lang, "Download Audit Pack (.xlsx)", "Unduh Audit Pack (.xlsx)", "監査パック (.xlsx)")}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={exportingFormat !== null}
            onClick={() => onExport("csv")}
            style={{ minHeight: "40px", display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            <IconDownload size={15} />
            {exportingFormat === "csv"
              ? tr(lang, "Preparing .csv...", "Menyiapkan .csv...", ".csv生成中...")
              : tr(lang, "Download 8,760h Data (.csv)", "Unduh Data 8.760 Jam (.csv)", "8,760時間データ (.csv)")}
          </button>
        </div>
      </div>

      {exportError && (
        <div
          role="alert"
          style={{
            marginBottom: "12px",
            padding: "10px 12px",
            borderRadius: "6px",
            border: "1px solid var(--errtext)",
            background: "var(--errbg)",
            color: "var(--errtext)",
            fontSize: "0.875rem",
          }}
        >
          {exportError}
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: "12px",
          marginBottom: "16px",
        }}
      >
        {/* Kartu 1: Kekekalan Energi */}
        <div
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "6px",
            padding: "12px 14px",
          }}
        >
          <div style={{ fontSize: "0.8rem", color: "var(--muted)", marginBottom: "6px" }}>
            {tr(lang, "Energy Conservation", "Kekekalan Energi", "エネルギー保存則")}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
            <span
              style={{
                display: "inline-block",
                padding: "2px 8px",
                borderRadius: "4px",
                fontSize: "0.78rem",
                fontWeight: 700,
                background: isPass ? "var(--successbg)" : "var(--warnbg)",
                color: isPass ? "var(--success)" : "var(--warntext)",
                border: `1px solid ${isPass ? "var(--success)" : "var(--warntext)"}`,
              }}
            >
              {isPass ? tr(lang, "PASS", "LULUS", "合格") : tr(lang, "CHECK", "PERIKSA", "要確認")}
            </span>
            <span
              style={{
                fontWeight: 600,
                fontSize: "0.95rem",
                color: "var(--navytext)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {tr(lang, "Max error:", "Galat maks:", "最大誤差:")}{" "}
              {formatAuditPowerValue(integrity.max_hourly_error_kw, lang, 3)}
            </span>
          </div>
          <div style={{ fontSize: "0.8rem", color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
            {tr(lang, "Annual diff:", "Selisih tahunan:", "年間誤差:")}{" "}
            {formatNumber(integrity.annual_balance_error_kwh, numLang, 2)} kWh
          </div>
        </div>

        {/* Kartu 2: Kebijakan Grid */}
        <div
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "6px",
            padding: "12px 14px",
          }}
        >
          <div style={{ fontSize: "0.8rem", color: "var(--muted)", marginBottom: "6px" }}>
            {tr(lang, "Grid Export Policy", "Kebijakan Grid", "系統連系ポリシー")}
          </div>
          <div
            style={{
              fontWeight: 600,
              fontSize: "0.95rem",
              color: integrity.zero_export_policy && !integrity.zero_export_verified ? "var(--errtext)" : "var(--navytext)",
              marginBottom: "4px",
            }}
          >
            {integrity.zero_export_policy
              ? integrity.zero_export_verified
                ? tr(lang, "Zero-Export Verified", "Zero-Export Terverifikasi", "逆潮流なし検証済")
                : tr(lang, "Zero-Export Violation", "Pelanggaran Zero-Export", "逆潮流あり")
              : tr(lang, "Standard Grid Policy", "Kebijakan Grid Standar", "標準系統運用")}
          </div>
          <div style={{ fontSize: "0.8rem", color: "var(--muted)", fontVariantNumeric: "tabular-nums" }}>
            {tr(lang, "Actual export:", "Ekspor aktual:", "実売電量:")}{" "}
            {formatNumber(integrity.grid_export_kwh, numLang, 2)} kWh
          </div>
        </div>

        {/* Kartu 3: Batas Operasi Aset */}
        <div
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "6px",
            padding: "12px 14px",
          }}
        >
          <div style={{ fontSize: "0.8rem", color: "var(--muted)", marginBottom: "6px" }}>
            {tr(lang, "Asset Operating Bounds", "Batas Operasi Aset", "設備運用範囲")}
          </div>
          <div
            style={{
              fontWeight: 600,
              fontSize: "0.95rem",
              color: "var(--navytext)",
              fontVariantNumeric: "tabular-nums",
              marginBottom: "4px",
            }}
          >
            SOC BESS: {formatNumber(integrity.soc_min_pct, numLang, 1)}% .. {formatNumber(integrity.soc_max_pct, numLang, 1)}%
          </div>
          <div
            style={{
              fontSize: "0.8rem",
              color: integrity.unmet_hours > 0 ? "var(--errtext)" : "var(--muted)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            Unmet Load: {formatNumber(integrity.unmet_load_kwh, numLang, 2)} kWh ({integrity.unmet_hours}{" "}
            {tr(lang, "hrs", "jam", "時間")})
          </div>
        </div>

        {/* Kartu 4: Jejak Reproduksibilitas */}
        <div
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "6px",
            padding: "12px 14px",
          }}
        >
          <div style={{ fontSize: "0.8rem", color: "var(--muted)", marginBottom: "6px" }}>
            {tr(lang, "Reproducibility Trail", "Jejak Reproduksibilitas", "再現性トレース")}
          </div>
          <div
            style={{
              fontWeight: 600,
              fontSize: "0.9rem",
              color: "var(--navytext)",
              fontVariantNumeric: "tabular-nums",
              marginBottom: "4px",
            }}
          >
            v{integrity.engine_version} ({integrity.config_hash})
          </div>
          <div style={{ fontSize: "0.8rem", color: "var(--muted)", overflowWrap: "anywhere" }}>
            {tr(lang, "Weather:", "Cuaca:", "気象:")} {integrity.weather_source}
          </div>
        </div>
      </div>
    </section>
  );
}
