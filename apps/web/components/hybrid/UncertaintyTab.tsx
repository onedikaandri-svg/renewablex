"use client";

import { useState, type FormEvent } from "react";
import { IconActivity, IconRefreshCw } from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { formatCurrency, formatNumber, slowEngineNoteFor } from "@/lib/format";
import { runHybridUncertainty } from "@/lib/hybrid-api";
import type {
  HybridProjectConfig,
  HybridUncertaintyResponse,
  UncertaintyHistogramBin,
} from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";

function HistogramBars({
  title,
  bins,
  formatBound,
  lang,
}: {
  title: string;
  bins: UncertaintyHistogramBin[];
  formatBound: (v: number) => string;
  lang: "en" | "id" | "ja";
}) {
  const maxCount = Math.max(1, ...bins.map((b) => b.count));

  return (
    <div className="card" style={{ padding: "1rem" }}>
      <h3 style={{ margin: "0 0 0.75rem", fontSize: "0.95rem" }}>{title}</h3>
      {bins.length === 0 ? (
        <p className="note">{tr(lang, "No distribution data.", "Tidak ada data distribusi.", "分布データがありません。")}</p>
      ) : (
        <div style={{ display: "grid", gap: "0.45rem" }}>
          {bins.map((bin, idx) => {
            const pct = Math.max(2, Math.round((bin.count / maxCount) * 100));
            return (
              <div
                key={`${bin.bin_start}-${idx}`}
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(7rem, 11rem) 1fr auto",
                  alignItems: "center",
                  gap: "0.5rem",
                  fontSize: "0.8125rem",
                }}
              >
                <span className="note tabular-nums" style={{ margin: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {formatBound(bin.bin_start)} - {formatBound(bin.bin_end)}
                </span>
                <div
                  style={{
                    height: "0.85rem",
                    background: "var(--surface-subtle)",
                    borderRadius: "4px",
                    border: "1px solid var(--border)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${pct}%`,
                      height: "100%",
                      background: "var(--accent)",
                    }}
                  />
                </div>
                <span className="tabular-nums" style={{ minWidth: "2.25rem", textAlign: "right", fontWeight: 600 }}>
                  {bin.count}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function UncertaintyTab({ project }: { project: HybridProjectConfig }) {
  const { lang } = usePreferences();
  const { pushToast } = useToast();

  const [irrCvPct, setIrrCvPct] = useState(4.0);
  const [modelCvPct, setModelCvPct] = useState(3.0);
  const [availCvPct, setAvailCvPct] = useState(1.5);
  const [nSamples, setNSamples] = useState(250);

  const [loading, setLoading] = useState(false);
  const [slowNote, setSlowNote] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [data, setData] = useState<HybridUncertaintyResponse | null>(null);

  const pvEnabled = Boolean(project.components.pv.enabled);
  const currency = project.project.currency_code;

  async function handleRun(e: FormEvent) {
    e.preventDefault();
    if (!pvEnabled) return;

    setLoading(true);
    setSlowNote(false);
    setErrorText(null);

    const slowTimer = window.setTimeout(() => setSlowNote(true), 2500);
    try {
      const res = await runHybridUncertainty(project, {
        interannual_irradiance_cv: Math.max(0, Math.min(0.25, irrCvPct / 100)),
        model_uncertainty_cv: Math.max(0, Math.min(0.25, modelCvPct / 100)),
        availability_uncertainty_cv: Math.max(0, Math.min(0.25, availCvPct / 100)),
        n_samples: Math.max(20, Math.min(2000, Math.round(nSamples))),
        seed: 42,
      });
      setData(res);
      pushToast(
        tr(
          lang,
          "P50 / P75 / P90 uncertainty analysis completed.",
          "Analisis ketidakpastian P50 / P75 / P90 selesai.",
          "P50 / P75 / P90 不確実性解析が完了しました。",
        ),
        "success",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      window.clearTimeout(slowTimer);
      setSlowNote(false);
      setLoading(false);
    }
  }

  if (!pvEnabled) {
    return (
      <div className="state">
        <p style={{ margin: 0 }}>
          {tr(
            lang,
            "Weather uncertainty analysis (P50 / P75 / P90) requires Solar PV to be enabled in Step 4 (System Design).",
            "Analisis ketidakpastian cuaca (P50 / P75 / P90) memerlukan komponen Solar PV aktif di Langkah 4 (Desain Sistem).",
            "気象不確実性解析 (P50 / P75 / P90) を実行するには、ステップ4で太陽光 (PV) を有効にしてください。",
          )}
        </p>
      </div>
    );
  }

  const isDefaultCv = irrCvPct === 4.0 && modelCvPct === 3.0 && availCvPct === 1.5;

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <form className="card" style={{ padding: "1rem", display: "grid", gap: "0.75rem" }} onSubmit={(e) => void handleRun(e)}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
          <div>
            <h2 style={{ margin: 0, fontSize: "1.05rem" }}>
              {tr(
                lang,
                "Weather & Production Uncertainty Parameters (P50 / P75 / P90)",
                "Parameter Ketidakpastian Cuaca & Risiko Produksi (P50 / P75 / P90)",
                "気象・発電量不確実性パラメータ (P50 / P75 / P90)",
              )}
            </h2>
            <p className="note" style={{ margin: "0.2rem 0 0" }}>
              {tr(
                lang,
                "Source: Default IEC 61724 screening assumptions or user inputs. Deterministic Monte Carlo across 7 physical simulation anchors.",
                "Sumber: Asumsi default penyaringan awal (IEC 61724) atau input pengguna. Simulasi Monte Carlo deterministik di 7 titik jangkar fisika.",
                "出典: 初期スクリーニング標準値またはユーザー入力。7つの物理シミュレーションアンカーに基づく決定的モンテカルロ解析。",
              )}
            </p>
          </div>
          <span className="chip">
            {isDefaultCv
              ? tr(lang, "Default Assumptions", "Asumsi Default", "既定値")
              : tr(lang, "User Input", "Input Pengguna", "ユーザー入力")}
          </span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(12rem, 1fr))", gap: "0.75rem" }}>
          <div>
            <label htmlFor="unc-irr-cv" style={{ display: "block", marginBottom: "0.25rem" }}>
              {tr(lang, "Interannual Irradiance CV (%)", "Variabilitas Iradiasi Antar-Tahun (%)", "年次日射変動係数 (%)")}
            </label>
            <input
              id="unc-irr-cv"
              type="number"
              className="tabular-nums"
              min={0}
              max={25}
              step={0.5}
              value={irrCvPct}
              onChange={(e) => setIrrCvPct(Number(e.target.value))}
              style={{ width: "100%", minHeight: "44px" }}
            />
          </div>

          <div>
            <label htmlFor="unc-model-cv" style={{ display: "block", marginBottom: "0.25rem" }}>
              {tr(lang, "Model & Loss Uncertainty (%)", "Ketidakpastian Model & Rugi (%)", "モデル・損失不確実性 (%)")}
            </label>
            <input
              id="unc-model-cv"
              type="number"
              className="tabular-nums"
              min={0}
              max={25}
              step={0.5}
              value={modelCvPct}
              onChange={(e) => setModelCvPct(Number(e.target.value))}
              style={{ width: "100%", minHeight: "44px" }}
            />
          </div>

          <div>
            <label htmlFor="unc-avail-cv" style={{ display: "block", marginBottom: "0.25rem" }}>
              {tr(lang, "Availability Uncertainty (%)", "Ketidakpastian Ketersediaan (%)", "稼働率不確実性 (%)")}
            </label>
            <input
              id="unc-avail-cv"
              type="number"
              className="tabular-nums"
              min={0}
              max={25}
              step={0.5}
              value={availCvPct}
              onChange={(e) => setAvailCvPct(Number(e.target.value))}
              style={{ width: "100%", minHeight: "44px" }}
            />
          </div>

          <div>
            <label htmlFor="unc-samples" style={{ display: "block", marginBottom: "0.25rem" }}>
              {tr(lang, "Monte Carlo Samples", "Jumlah Sampel", "サンプル数")}
            </label>
            <input
              id="unc-samples"
              type="number"
              className="tabular-nums"
              min={20}
              max={2000}
              step={10}
              value={nSamples}
              onChange={(e) => setNSamples(Number(e.target.value))}
              style={{ width: "100%", minHeight: "44px" }}
            />
          </div>
        </div>

        <div className="actions-inline" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-sm ghost"
            style={{ minHeight: "44px" }}
            onClick={() => {
              setIrrCvPct(4.0);
              setModelCvPct(3.0);
              setAvailCvPct(1.5);
              setNSamples(250);
            }}
          >
            <IconRefreshCw size={14} />
            {tr(lang, "Reset Defaults", "Reset Default", "既定値に戻す")}
          </button>

          <button type="submit" className="btn primary" disabled={loading} style={{ minHeight: "44px" }}>
            <IconActivity size={15} />
            {loading
              ? tr(lang, "Running Uncertainty Analysis...", "Menghitung P50/P75/P90...", "解析実行中...")
              : tr(lang, "Run P50 / P75 / P90 Analysis", "Hitung Risiko P50 / P75 / P90", "P50 / P75 / P90 解析を実行")}
          </button>
        </div>

        {slowNote && (
          <p className="note" style={{ margin: 0 }}>
            {slowEngineNoteFor(lang)}
          </p>
        )}
      </form>

      {errorText && (
        <div className="state bad" role="alert">
          <p style={{ margin: 0 }}>{errorText}</p>
        </div>
      )}

      {data && (
        <>
          <div className="warn" role="status">
            <p style={{ margin: 0 }}>
              {tr(
                lang,
                "Indicative probabilistic screening output based on user or default uncertainty inputs. This is not a bankable yield assessment or production guarantee.",
                "Hasil penyaringan probabilistik awal berdasarkan asumsi ketidakpastian input pengguna atau default. Ini bukan penilaian bankable atau jaminan produksi energi.",
                "ユーザー入力または既定の不確実性仮定に基づく初期確率的スクリーニング結果であり、バンカビリティ評価や発電量保証ではありません。",
              )}
            </p>
          </div>

          <div className="grid-4">
            <div className="card" style={{ padding: "1rem" }}>
              <span className="note" style={{ display: "block", fontSize: "0.75rem" }}>
                {tr(lang, "PV Year 1 (P50 / P90)", "Energi PV Thn 1 (P50 / P90)", "初年度PV発電量 (P50 / P90)")}
              </span>
              <strong className="tabular-nums" style={{ fontSize: "1.05rem" }}>
                {formatNumber(data.summary_percentiles.pv_energy_year_1_kwh.p50, lang, 0)} /{" "}
                {formatNumber(data.summary_percentiles.pv_energy_year_1_kwh.p90, lang, 0)} kWh
              </strong>
            </div>

            <div className="card" style={{ padding: "1rem" }}>
              <span className="note" style={{ display: "block", fontSize: "0.75rem" }}>
                {tr(lang, "NPV P50 / P90", "NPV P50 / P90", "NPV (P50 / P90)")}
              </span>
              <strong className="tabular-nums" style={{ fontSize: "1.05rem" }}>
                {formatCurrency(data.summary_percentiles.npv.p50, currency, lang)} /{" "}
                {formatCurrency(data.summary_percentiles.npv.p90, currency, lang)}
              </strong>
            </div>

            <div className="card" style={{ padding: "1rem" }}>
              <span className="note" style={{ display: "block", fontSize: "0.75rem" }}>
                {tr(lang, "LCOE P50 / P90", "LCOE P50 / P90", "LCOE (P50 / P90)")}
              </span>
              <strong className="tabular-nums" style={{ fontSize: "1.05rem" }}>
                {formatCurrency(data.summary_percentiles.lcoe.p50, currency, lang)} /{" "}
                {formatCurrency(data.summary_percentiles.lcoe.p90, currency, lang)} /kWh
              </strong>
            </div>

            <div className="card" style={{ padding: "1rem" }}>
              <span className="note" style={{ display: "block", fontSize: "0.75rem" }}>
                {tr(lang, "Probability NPV > 0", "Peluang NPV > 0", "NPV > 0 の確率")}
              </span>
              <strong className="tabular-nums" style={{ fontSize: "1.2rem" }}>
                {formatNumber(data.summary_percentiles.prob_positive_npv_pct, lang, 1)}%
              </strong>
            </div>
          </div>

          <div className="card" style={{ padding: "1rem", overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <caption>
                {tr(
                  lang,
                  `Exceedance Percentiles (Combined Sigma: ${formatNumber(data.uncertainty_params.combined_sigma_total * 100, lang, 2)}%)`,
                  `Persentil Exceedance (Sigma Gabungan: ${formatNumber(data.uncertainty_params.combined_sigma_total * 100, lang, 2)}%)`,
                  `超過確率パーセンタイル (合成標準偏差: ${formatNumber(data.uncertainty_params.combined_sigma_total * 100, lang, 2)}%)`,
                )}
              </caption>
              <thead>
                <tr>
                  <th>{tr(lang, "Metric", "Metrik", "指標")}</th>
                  <th>P50</th>
                  <th>P75</th>
                  <th>P90</th>
                  <th>P99</th>
                  <th>{tr(lang, "Std Dev", "Simpangan Baku", "標準偏差")}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{tr(lang, "PV Energy Year 1 (kWh)", "Energi PV Tahun 1 (kWh)", "初年度PV発電量 (kWh)")}</td>
                  <td className="tabular-nums">{formatNumber(data.summary_percentiles.pv_energy_year_1_kwh.p50, lang, 0)}</td>
                  <td className="tabular-nums">{formatNumber(data.summary_percentiles.pv_energy_year_1_kwh.p75, lang, 0)}</td>
                  <td className="tabular-nums">{formatNumber(data.summary_percentiles.pv_energy_year_1_kwh.p90, lang, 0)}</td>
                  <td className="tabular-nums">{formatNumber(data.summary_percentiles.pv_energy_year_1_kwh.p99, lang, 0)}</td>
                  <td className="tabular-nums">{formatNumber(data.summary_percentiles.pv_energy_year_1_kwh.std_dev, lang, 0)}</td>
                </tr>
                <tr>
                  <td>{tr(lang, "Renewable Share (%)", "Porsi Energi Terbarukan (%)", "再エネ比率 (%)")}</td>
                  <td className="tabular-nums">{formatNumber(data.summary_percentiles.renewable_fraction_pct.p50, lang, 1)}%</td>
                  <td className="tabular-nums">{formatNumber(data.summary_percentiles.renewable_fraction_pct.p75, lang, 1)}%</td>
                  <td className="tabular-nums">{formatNumber(data.summary_percentiles.renewable_fraction_pct.p90, lang, 1)}%</td>
                  <td className="tabular-nums">{formatNumber(data.summary_percentiles.renewable_fraction_pct.p99, lang, 1)}%</td>
                  <td className="tabular-nums">{formatNumber(data.summary_percentiles.renewable_fraction_pct.std_dev, lang, 2)}%</td>
                </tr>
                <tr>
                  <td>{tr(lang, `NPV (${currency})`, `NPV (${currency})`, `NPV (${currency})`)}</td>
                  <td className="tabular-nums">{formatCurrency(data.summary_percentiles.npv.p50, currency, lang)}</td>
                  <td className="tabular-nums">{formatCurrency(data.summary_percentiles.npv.p75, currency, lang)}</td>
                  <td className="tabular-nums">{formatCurrency(data.summary_percentiles.npv.p90, currency, lang)}</td>
                  <td className="tabular-nums">{formatCurrency(data.summary_percentiles.npv.p99, currency, lang)}</td>
                  <td className="tabular-nums">{formatCurrency(data.summary_percentiles.npv.std_dev, currency, lang)}</td>
                </tr>
                <tr>
                  <td>{tr(lang, `LCOE (${currency}/kWh)`, `LCOE (${currency}/kWh)`, `LCOE (${currency}/kWh)`)}</td>
                  <td className="tabular-nums">{formatCurrency(data.summary_percentiles.lcoe.p50, currency, lang)}</td>
                  <td className="tabular-nums">{formatCurrency(data.summary_percentiles.lcoe.p75, currency, lang)}</td>
                  <td className="tabular-nums">{formatCurrency(data.summary_percentiles.lcoe.p90, currency, lang)}</td>
                  <td className="tabular-nums">{formatCurrency(data.summary_percentiles.lcoe.p99, currency, lang)}</td>
                  <td className="tabular-nums">{formatCurrency(data.summary_percentiles.lcoe.std_dev, currency, lang)}</td>
                </tr>
                {data.summary_percentiles.irr_pct && (
                  <tr>
                    <td>{tr(lang, "Project IRR (%)", "IRR Proyek (%)", "プロジェクトIRR (%)")}</td>
                    <td className="tabular-nums">{formatNumber(data.summary_percentiles.irr_pct.p50, lang, 2)}%</td>
                    <td className="tabular-nums">{formatNumber(data.summary_percentiles.irr_pct.p75, lang, 2)}%</td>
                    <td className="tabular-nums">{formatNumber(data.summary_percentiles.irr_pct.p90, lang, 2)}%</td>
                    <td className="tabular-nums">{formatNumber(data.summary_percentiles.irr_pct.p99, lang, 2)}%</td>
                    <td className="tabular-nums">{formatNumber(data.summary_percentiles.irr_pct.std_dev, lang, 2)}%</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="grid-2">
            <HistogramBars
              title={tr(lang, "PV Year 1 Distribution (kWh)", "Distribusi Energi PV Tahun 1 (kWh)", "初年度PV発電量分布 (kWh)")}
              bins={data.histograms.pv_energy_year_1_kwh}
              formatBound={(v) => formatNumber(v, lang, 0)}
              lang={lang}
            />
            <HistogramBars
              title={tr(lang, `NPV Distribution (${currency})`, `Distribusi NPV (${currency})`, `NPV分布 (${currency})`)}
              bins={data.histograms.npv}
              formatBound={(v) => formatCurrency(v, currency, lang)}
              lang={lang}
            />
          </div>
        </>
      )}
    </div>
  );
}
