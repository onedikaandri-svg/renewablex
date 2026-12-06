"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { formatNumber } from "@/lib/format";
import { tr, usePreferences } from "@/lib/preferences";
import { getSupabaseClient } from "@/lib/supabase-client";
import type { SupabaseLikeClient } from "@/lib/supabase-hybrid-sync";
import {
  fetchSharedProjectSnapshot,
  type SharedProjectSnapshot,
} from "@/lib/supabase-sharing-profile";

function SharedProjectContent() {
  const searchParams = useSearchParams();
  const { lang } = usePreferences();
  const token = searchParams.get("token")?.trim() ?? "";

  const [snapshot, setSnapshot] = useState<SharedProjectSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      setErrorText(tr(lang, "Share token is missing.", "Token tautan tidak ditemukan.", "共有トークンが見つかりません。"));
      return;
    }
    const rawClient = getSupabaseClient();
    if (!rawClient) {
      setLoading(false);
      setErrorText(tr(lang, "Cloud service is not configured.", "Layanan cloud belum dikonfigurasi.", "クラウド機能が設定されていません。"));
      return;
    }
    const client = rawClient as unknown as SupabaseLikeClient;
    let active = true;

    void (async () => {
      try {
        const data = await fetchSharedProjectSnapshot(client, token);
        if (active) setSnapshot(data);
      } catch (err) {
        if (active) setErrorText(err instanceof Error ? err.message : String(err));
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [lang, token]);

  if (loading) {
    return (
      <div className="state" role="status">
        <p>{tr(lang, "Loading shared project summary...", "Memuat ringkasan proyek...", "共有サマリーを読み込み中...")}</p>
      </div>
    );
  }

  if (errorText || !snapshot) {
    return (
      <div className="state bad" style={{ maxWidth: "36rem", margin: "2rem auto" }}>
        <h1>{tr(lang, "Shared Link Unavailable", "Tautan Tidak Tersedia", "共有リンクを利用できません")}</h1>
        <p>{errorText}</p>
        <Link href="/" className="btn ghost">
          {tr(lang, "Back to Home", "Kembali ke Beranda", "ホームへ戻る")}
        </Link>
      </div>
    );
  }

  const summary = (snapshot.simulation_run?.summary_json ?? {}) as Record<string, unknown>;
  const energySummary = (summary.energy_summary ?? {}) as Record<string, unknown>;
  const financeSummary = (summary.finance_summary ?? {}) as Record<string, unknown>;

  const annualLoadKwh = typeof energySummary.annual_load_kwh === "number" ? energySummary.annual_load_kwh : null;
  const renewableSharePct =
    typeof energySummary.renewable_fraction_pct === "number"
      ? energySummary.renewable_fraction_pct
      : typeof energySummary.renewable_fraction === "number"
        ? energySummary.renewable_fraction * 100
        : null;
  const viability = typeof financeSummary.viability_status === "string" ? financeSummary.viability_status : null;

  return (
    <div style={{ maxWidth: "56rem", margin: "1.5rem auto", display: "grid", gap: "1rem" }}>
      <div className="card" style={{ padding: "1.25rem" }}>
        <div className="actions-inline" style={{ justifyContent: "space-between", flexWrap: "wrap", marginBottom: "0.5rem" }}>
          <span className="chip">{tr(lang, "Client Edition (Read-Only)", "Edisi Klien (Baca-Saja)", "顧客向け閲覧版")}</span>
          <div className="actions-inline">
            <span className={snapshot.status === "approved" ? "chip chip-viable" : "chip"}>
              {snapshot.status === "approved"
                ? tr(lang, "Approved", "Disetujui (ACC)", "承認済み")
                : snapshot.status}
            </span>
            <span className="chip tabular-nums">Rev {snapshot.revision}</span>
          </div>
        </div>

        <h1 style={{ margin: "0 0 0.35rem" }}>{snapshot.project_name}</h1>
        {snapshot.organization_profile?.legal_name && (
          <p className="note" style={{ margin: "0 0 0.25rem", fontWeight: 600 }}>
            {snapshot.organization_profile.legal_name}
          </p>
        )}
        {snapshot.organization_profile?.address && (
          <p className="note" style={{ margin: 0 }}>{snapshot.organization_profile.address}</p>
        )}
      </div>

      {snapshot.simulation_run ? (
        <div className="grid-3">
          <div className="card" style={{ padding: "1rem" }}>
            <p className="note" style={{ margin: "0 0 0.25rem" }}>
              {tr(lang, "Annual Energy Demand", "Kebutuhan Energi Tahunan", "年間需要電力量")}
            </p>
            <strong className="tabular-nums" style={{ fontSize: "1.35rem" }}>
              {annualLoadKwh !== null ? `${formatNumber(annualLoadKwh, lang, 0)} kWh` : tr(lang, "N/A", "Belum tersedia", "該当なし")}
            </strong>
          </div>
          <div className="card" style={{ padding: "1rem" }}>
            <p className="note" style={{ margin: "0 0 0.25rem" }}>
              {tr(lang, "Renewable Share", "Porsi Energi Terbarukan", "再エネ比率")}
            </p>
            <strong className="tabular-nums" style={{ fontSize: "1.35rem" }}>
              {renewableSharePct !== null ? `${formatNumber(renewableSharePct, lang, 1)}%` : tr(lang, "N/A", "Belum tersedia", "該当なし")}
            </strong>
          </div>
          <div className="card" style={{ padding: "1rem" }}>
            <p className="note" style={{ margin: "0 0 0.25rem" }}>
              {tr(lang, "Screening Status", "Status Kelayakan", "採算性ステータス")}
            </p>
            <strong style={{ fontSize: "1.35rem", textTransform: "capitalize" }}>
              {viability ?? tr(lang, "Not calculated", "Belum dihitung", "未計算")}
            </strong>
          </div>
        </div>
      ) : (
        <div className="state">
          <p>{tr(lang, "No simulation run attached to this snapshot yet.", "Belum ada hasil simulasi pada tautan ini.", "シミュレーション結果がまだありません。")}</p>
        </div>
      )}

      {snapshot.organization_profile?.default_footer_note && (
        <p className="note" style={{ textAlign: "center" }}>
          {snapshot.organization_profile.default_footer_note}
        </p>
      )}
    </div>
  );
}

export default function SharedProjectPage() {
  return (
    <Suspense fallback={<div className="state"><p>Loading...</p></div>}>
      <SharedProjectContent />
    </Suspense>
  );
}
