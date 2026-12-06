"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth-context";
import { tr, usePreferences } from "@/lib/preferences";
import { getSupabaseClient } from "@/lib/supabase-client";
import type { SupabaseLikeClient } from "@/lib/supabase-hybrid-sync";
import { acceptOrganizationInviteLink } from "@/lib/supabase-sharing-profile";

function JoinOrganizationContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { lang } = usePreferences();
  const { pushToast } = useToast();
  const { configured, authReady, user, refreshOrganizations, setActiveWorkspaceId } = useAuth();

  const token = searchParams.get("token")?.trim() ?? "";
  const [status, setStatus] = useState<"idle" | "joining" | "error">("idle");
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (!configured || !authReady || !user || !token) return;
    let active = true;
    setStatus("joining");
    setErrorText(null);

    void (async () => {
      const rawClient = getSupabaseClient();
      if (!rawClient) return;
      const client = rawClient as unknown as SupabaseLikeClient;
      try {
        const orgId = await acceptOrganizationInviteLink(client, token);
        if (!active) return;
        await refreshOrganizations();
        setActiveWorkspaceId(orgId);
        pushToast(
          tr(lang, "Joined organization workspace.", "Berhasil bergabung ke organisasi.", "組織に参加しました。"),
          "success",
        );
        router.replace("/hybrid");
      } catch (err) {
        if (!active) return;
        setStatus("error");
        setErrorText(err instanceof Error ? err.message : String(err));
      }
    })();

    return () => {
      active = false;
    };
  }, [authReady, configured, lang, pushToast, refreshOrganizations, router, setActiveWorkspaceId, token, user]);

  if (!token) {
    return (
      <div className="state bad">
        <h1>{tr(lang, "Invalid Invite Link", "Tautan Undangan Tidak Valid", "無効な招待リンク")}</h1>
        <p>{tr(lang, "Invite token is missing.", "Token undangan tidak ditemukan.", "招待トークンが見つかりません。")}</p>
        <Link href="/hybrid" className="btn primary">
          {tr(lang, "Back to Hybrid Projects", "Kembali ke Proyek Hybrid", "プロジェクト一覧へ")}
        </Link>
      </div>
    );
  }

  if (!configured) {
    return (
      <div className="state">
        <p>{tr(lang, "Cloud workspace is not configured.", "Workspace cloud belum dikonfigurasi.", "クラウド機能が設定されていません。")}</p>
      </div>
    );
  }

  if (authReady && !user) {
    const nextUrl = `/join?token=${encodeURIComponent(token)}`;
    return (
      <div className="card" style={{ maxWidth: "30rem", margin: "2rem auto", padding: "1.5rem" }}>
        <h1>{tr(lang, "Join Organization", "Gabung Organisasi", "組織に参加")}</h1>
        <p>
          {tr(
            lang,
            "Sign in or create an account to accept this organization invite.",
            "Masuk atau daftar akun terlebih dahulu untuk menerima undangan organisasi ini.",
            "この組織への招待を受け入れるには、ログインまたはアカウント登録を行ってください。",
          )}
        </p>
        <Link href={`/login?next=${encodeURIComponent(nextUrl)}`} className="btn primary" style={{ minHeight: "44px" }}>
          {tr(lang, "Sign In to Join", "Masuk untuk Bergabung", "ログインして参加")}
        </Link>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="state bad" style={{ maxWidth: "32rem", margin: "2rem auto" }}>
        <h1>{tr(lang, "Could Not Join Organization", "Gagal Bergabung ke Organisasi", "参加できませんでした")}</h1>
        <p>{errorText}</p>
        <Link href="/hybrid" className="btn ghost">
          {tr(lang, "Back to Hybrid Projects", "Kembali ke Proyek Hybrid", "プロジェクト一覧へ")}
        </Link>
      </div>
    );
  }

  return (
    <div className="state" role="status" style={{ maxWidth: "30rem", margin: "2rem auto" }}>
      <p>{tr(lang, "Joining organization workspace...", "Sedang memproses undangan organisasi...", "組織に参加しています...")}</p>
    </div>
  );
}

export default function JoinOrganizationPage() {
  return (
    <Suspense fallback={<div className="state"><p>Loading...</p></div>}>
      <JoinOrganizationContent />
    </Suspense>
  );
}
