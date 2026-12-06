"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth-context";
import { formatCompactCurrency, formatCurrency, formatPercent } from "@/lib/format";
import { saveSimulationResult } from "@/lib/hybrid-storage";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";
import { getSupabaseClient } from "@/lib/supabase-client";
import {
  listCloudSimulationRuns,
  loadCloudSimulationRunById,
  type CloudSimulationRunRow,
  type SupabaseLikeClient,
} from "@/lib/supabase-hybrid-sync";

function formatShortHash(hash: string): string {
  const trimmed = hash.trim();
  if (trimmed.length <= 12) return trimmed;
  return trimmed.slice(0, 10);
}

function readNumber(obj: unknown, key: string): number | null {
  if (!obj || typeof obj !== "object") return null;
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

function readString(obj: unknown, key: string): string | null {
  if (!obj || typeof obj !== "object") return null;
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === "string" ? val : null;
}

export default function RunHistoryPanel({
  project,
  currentConfigHash,
  onRunLoaded,
}: {
  project: HybridProjectConfig;
  currentConfigHash?: string | null;
  onRunLoaded: (result: HybridSimulateResponse) => void;
}) {
  const { lang } = usePreferences();
  const { pushToast } = useToast();
  const { configured, authReady, user } = useAuth();

  const [runs, setRuns] = useState<CloudSimulationRunRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingRunId, setLoadingRunId] = useState<string | null>(null);

  const fetchRuns = useCallback(async () => {
    const client = getSupabaseClient() as unknown as SupabaseLikeClient | null;
    if (!configured || !user || !client) {
      setRuns([]);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const rows = await listCloudSimulationRuns(client, project.id);
      setRuns(rows);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr(
              lang,
              "Failed to load simulation run history.",
              "Gagal memuat riwayat run simulasi.",
              "シミュレーション履歴の読み込みに失敗しました。",
            ),
      );
    } finally {
      setLoading(false);
    }
  }, [configured, lang, project.id, user]);

  useEffect(() => {
    if (!authReady) return;
    void fetchRuns();
  }, [authReady, fetchRuns]);

  async function handleLoadRun(runId: string) {
    const client = getSupabaseClient() as unknown as SupabaseLikeClient | null;
    if (!client) return;
    setLoadingRunId(runId);
    try {
      const hydrated = await loadCloudSimulationRunById(client, project.id, runId);
      if (!hydrated) {
        pushToast(
          tr(
            lang,
            "Simulation run record was not found.",
            "Data run simulasi tidak ditemukan.",
            "シミュレーション履歴が見つかりませんでした。",
          ),
          "error",
        );
        return;
      }
      saveSimulationResult(project.id, hydrated, project);
      onRunLoaded(hydrated);
      pushToast(
        tr(
          lang,
          "Historical simulation run loaded into dashboard.",
          "Hasil simulasi terdahulu berhasil dimuat ke dasbor.",
          "過去のシミュレーション結果をダッシュボードに読み込みました。",
        ),
        "success",
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : tr(
              lang,
              "Failed to load simulation run.",
              "Gagal memuat run simulasi.",
              "シミュレーション結果の読み込みに失敗しました。",
            ),
        "error",
      );
    } finally {
      setLoadingRunId(null);
    }
  }

  return (
    <section
      className="run-history-panel"
      aria-label={tr(
        lang,
        "Saved Simulation Run History",
        "Riwayat Run Simulasi Tersimpan",
        "保存済みシミュレーション実行履歴",
      )}
    >
      <div className="run-history-head">
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <h2>
            {tr(
              lang,
              "Simulation Run History",
              "Riwayat Run Simulasi",
              "シミュレーション実行履歴",
            )}
          </h2>
          {user && runs.length > 0 && (
            <span className="chip tabular-nums">
              {runs.length} {tr(lang, "run(s)", "run", "件")}
            </span>
          )}
        </div>
        {configured && user && (
          <button
            type="button"
            className="btn btn-sm ghost"
            disabled={loading}
            onClick={() => void fetchRuns()}
          >
            {loading
              ? tr(lang, "Refreshing...", "Memuat...", "更新中...")
              : tr(lang, "Refresh History", "Muat Ulang Daftar", "履歴を更新")}
          </button>
        )}
      </div>

      {!authReady || loading ? (
        <div className="state" role="status">
          <p>
            {tr(
              lang,
              "Loading saved simulation run history from cloud...",
              "Memuat riwayat run simulasi dari cloud...",
              "クラウドからシミュレーション履歴を読み込み中...",
            )}
          </p>
        </div>
      ) : !configured || !user ? (
        <div className="state">
          <p>
            {tr(
              lang,
              "Sign in to your cloud account to view and reload previous simulation revisions for this project.",
              "Masuk ke akun cloud untuk melihat dan memuat ulang riwayat revisi simulasi proyek ini.",
              "過去のシミュレーション履歴を表示・再読込するにはクラウドアカウントへログインしてください。",
            )}
          </p>
          {configured && (
            <div className="row" style={{ borderTop: 0, paddingTop: "0.75rem", marginTop: "0.5rem" }}>
              <Link href="/login" className="btn btn-sm ghost">
                {tr(lang, "Sign In", "Masuk Akun", "ログイン")}
              </Link>
            </div>
          )}
        </div>
      ) : error ? (
        <div className="state bad" role="alert">
          <p>{error}</p>
          <div className="row" style={{ borderTop: 0, paddingTop: "0.75rem", marginTop: "0.5rem" }}>
            <button type="button" className="btn btn-sm ghost" onClick={() => void fetchRuns()}>
              {tr(lang, "Try Again", "Coba Muat Ulang", "再試行")}
            </button>
          </div>
        </div>
      ) : runs.length === 0 ? (
        <div className="state">
          <p>
            {tr(
              lang,
              "No cloud simulation runs saved for this project yet. Run a simulation in Step 7 while signed in to record revisions.",
              "Belum ada riwayat simulasi tersimpan untuk proyek ini. Jalankan simulasi di Langkah 7 saat login untuk mencatat revisi.",
              "このプロジェクトのクラウド履歴はまだありません。ログイン状態でステップ7を実行すると履歴が記録されます。",
            )}
          </p>
          <div className="row" style={{ borderTop: 0, paddingTop: "0.75rem", marginTop: "0.5rem" }}>
            <Link href={`/hybrid/${project.id}/run`} className="btn btn-sm ghost">
              {tr(lang, "Go to Step 7: Run Simulation", "Buka Langkah 7: Simulasi", "ステップ7へ")}
            </Link>
          </div>
        </div>
      ) : (
        <div className="run-history-list">
          {runs.map((run) => {
            const summary = (run.summary_json?.summary ?? null) as Record<string, unknown> | null;
            const finance = (run.summary_json?.finance_summary ?? null) as Record<string, unknown> | null;
            const currencyCode = readString(finance, "currency_code") ?? project.project.currency_code;
            const currency = currencyCode === "USD" ? "USD" : "IDR";
            const npv = readNumber(finance, "npv");
            const irr = readNumber(finance, "irr");
            const lcoe = readNumber(finance, "lcoe");
            const renewableFraction = readNumber(summary, "renewable_fraction");
            const isActive = Boolean(currentConfigHash && run.config_hash === currentConfigHash);
            const isLoadingRow = loadingRunId === run.id;

            return (
              <article
                key={run.id}
                className={`run-history-row${isActive ? " is-active" : ""}`}
              >
                <div className="run-history-meta">
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                    <strong className="tabular-nums" style={{ fontSize: "0.875rem" }}>
                      {new Date(run.created_at).toLocaleString(tr(lang, "en-US", "id-ID", "ja-JP"))}
                    </strong>
                    {isActive && (
                      <span className="chip chip-viable">
                        {tr(lang, "Active", "Aktif", "表示中")}
                      </span>
                    )}
                  </div>
                  <div className="note tabular-nums" style={{ fontSize: "0.78rem" }}>
                    {tr(lang, "Engine", "Engine", "エンジン")} v{run.engine_version} |{" "}
                    {tr(lang, "Config", "Konfigurasi", "設定")}{" "}
                    <code title={run.config_hash}>{formatShortHash(run.config_hash)}</code>
                  </div>
                </div>

                <div className="run-history-kpis tabular-nums">
                  <div className="run-history-kpi-item">
                    <span className="run-history-kpi-label">NPV</span>
                    <strong>{npv !== null ? formatCompactCurrency(npv, currency, lang) : "N/A"}</strong>
                  </div>
                  <div className="run-history-kpi-item">
                    <span className="run-history-kpi-label">IRR</span>
                    <strong>{irr !== null ? formatPercent(irr, lang, 1) : "N/A"}</strong>
                  </div>
                  <div className="run-history-kpi-item">
                    <span className="run-history-kpi-label">LCOE</span>
                    <strong>
                      {lcoe !== null ? `${formatCurrency(lcoe, currency, lang, 0)}/kWh` : "N/A"}
                    </strong>
                  </div>
                  <div className="run-history-kpi-item">
                    <span className="run-history-kpi-label">
                      {tr(lang, "RE Share", "Porsi EBT", "再エネ比率")}
                    </span>
                    <strong>
                      {renewableFraction !== null ? formatPercent(renewableFraction, lang, 1) : "N/A"}
                    </strong>
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    className={isActive ? "btn btn-sm ghost" : "btn btn-sm primary"}
                    disabled={loadingRunId !== null}
                    onClick={() => void handleLoadRun(run.id)}
                  >
                    {isLoadingRow
                      ? tr(lang, "Loading...", "Memuat...", "読込中...")
                      : tr(lang, "Load This Run", "Muat Ulang Run Ini", "この履歴を読み込む")}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
