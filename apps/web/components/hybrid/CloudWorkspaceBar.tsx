"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useToast } from "@/components/Toast";
import { CLOUD_SYNC_ERROR_EVENT } from "@/lib/cloud-sync-bridge";
import { tr, usePreferences } from "@/lib/preferences";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase-client";
import {
  getLocalProjectsPendingCloudSync,
  migrateLocalProjectsToCloud,
  syncCloudProjectsToLocalCache,
  type SupabaseAuthUser,
  type SupabaseLikeClient,
} from "@/lib/supabase-hybrid-sync";

export default function CloudWorkspaceBar({
  onSynced,
}: {
  onSynced: () => void;
}) {
  const { lang } = usePreferences();
  const { pushToast } = useToast();
  const configured = isSupabaseConfigured();

  const [user, setUser] = useState<SupabaseAuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [pendingLocalCount, setPendingLocalCount] = useState(0);
  const [formOpen, setFormOpen] = useState(false);

  useEffect(() => {
    setPendingLocalCount(getLocalProjectsPendingCloudSync().length);
  }, []);

  useEffect(() => {
    function handleSyncError(e: Event) {
      const detail = (e as CustomEvent<{ message?: string }>).detail;
      if (detail?.message) {
        pushToast(detail.message, "error");
      }
    }
    window.addEventListener(CLOUD_SYNC_ERROR_EVENT, handleSyncError);
    return () => window.removeEventListener(CLOUD_SYNC_ERROR_EVENT, handleSyncError);
  }, [pushToast]);

  useEffect(() => {
    if (!configured) {
      setAuthReady(true);
      return;
    }
    const rawClient = getSupabaseClient();
    if (!rawClient) {
      setAuthReady(true);
      return;
    }
    const client = rawClient as unknown as SupabaseLikeClient;
    let active = true;

    void (async () => {
      const { data } = await client.auth.getUser();
      if (!active) return;
      const currentUser = data?.user ?? null;
      setUser(currentUser);
      setAuthReady(true);

      if (currentUser) {
        try {
          await syncCloudProjectsToLocalCache(client);
          setPendingLocalCount(getLocalProjectsPendingCloudSync().length);
          onSynced();
        } catch {
          // Biarkan cache lokal tetap tampil jika jaringan sementara bermasalah.
        }
      }
    })();

    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      if (nextUser) {
        void (async () => {
          try {
            await syncCloudProjectsToLocalCache(client);
            setPendingLocalCount(getLocalProjectsPendingCloudSync().length);
            onSynced();
          } catch {
            // Abaikan error sementara saat transisi sesi.
          }
        })();
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [configured, onSynced]);

  if (!configured || !authReady) {
    return null;
  }

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;

    setBusy(true);
    try {
      const trimmedEmail = email.trim();
      if (!trimmedEmail || !password) {
        pushToast(
          tr(lang, "Enter email and password.", "Masukkan email dan kata sandi.", "メールアドレスとパスワードを入力してください。"),
          "error",
        );
        return;
      }

      if (authMode === "signin") {
        const { data, error } = await client.auth.signInWithPassword({ email: trimmedEmail, password });
        if (error) {
          pushToast(error.message, "error");
          return;
        }
        setUser(data.user);
        setFormOpen(false);
        setPassword("");
        await syncCloudProjectsToLocalCache(client);
        setPendingLocalCount(getLocalProjectsPendingCloudSync().length);
        onSynced();
        pushToast(
          tr(lang, "Signed in to cloud workspace.", "Berhasil masuk ke workspace cloud.", "クラウドワークスペースにログインしました。"),
          "success",
        );
      } else {
        const { data, error } = await client.auth.signUp({ email: trimmedEmail, password });
        if (error) {
          pushToast(error.message, "error");
          return;
        }
        if (data.session && data.user) {
          setUser(data.user);
          setFormOpen(false);
          setPassword("");
          onSynced();
          pushToast(
            tr(lang, "Cloud account created and signed in.", "Akun cloud dibuat dan berhasil masuk.", "アカウントを作成してログインしました。"),
            "success",
          );
        } else {
          pushToast(
            tr(
              lang,
              "Account registered. Check your email for confirmation if required.",
              "Akun terdaftar. Cek email Anda untuk konfirmasi bila diminta.",
              "登録が完了しました。確認メールが届いた場合は認証してください。",
            ),
            "info",
          );
        }
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      if (rawMsg.toLowerCase().includes("failed to fetch")) {
        pushToast(
          tr(
            lang,
            "Network error (Failed to fetch). Check internet connection, ensure Supabase URL is valid, and restart dev server / redeploy if env vars were just added.",
            "Gagal terhubung ke server Supabase (Failed to fetch). Periksa koneksi internet, pastikan URL Supabase valid, dan restart dev server atau redeploy Vercel jika env baru saja ditambahkan.",
            "Supabaseサーバーへの接続に失敗しました (Failed to fetch)。通信状況と環境変数設定を確認し、必要に応じて再起動または再デプロイしてください。",
          ),
          "error",
        );
      } else {
        pushToast(rawMsg, "error");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setBusy(true);
    try {
      await client.auth.signOut();
      setUser(null);
      pushToast(
        tr(lang, "Signed out. Local browser projects remain available.", "Berhasil keluar. Proyek lokal di browser tetap tersedia.", "ログアウトしました。ローカルのプロジェクトは引き続き利用できます。"),
        "info",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleManualSync() {
    const rawClient = getSupabaseClient();
    if (!rawClient || !user) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setBusy(true);
    try {
      await syncCloudProjectsToLocalCache(client);
      setPendingLocalCount(getLocalProjectsPendingCloudSync().length);
      onSynced();
      pushToast(
        tr(lang, "Cloud projects synchronized.", "Proyek cloud berhasil disinkronkan.", "クラウドプロジェクトを同期しました。"),
        "success",
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Sinkronisasi gagal.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleMigrateLocal() {
    const rawClient = getSupabaseClient();
    if (!rawClient || !user) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setMigrating(true);
    try {
      const summary = await migrateLocalProjectsToCloud(client, user.id);
      setPendingLocalCount(getLocalProjectsPendingCloudSync().length);
      onSynced();
      if (summary.failedCount > 0) {
        pushToast(
          tr(
            lang,
            `Migrated ${summary.migratedCount} project(s), ${summary.failedCount} failed. Local data kept intact.`,
            `${summary.migratedCount} proyek berhasil diimpor, ${summary.failedCount} gagal. Data lokal tetap aman.`,
            `${summary.migratedCount}件を移行、${summary.failedCount}件が失敗しました。ローカルデータは保持されています。`,
          ),
          "error",
        );
      } else {
        pushToast(
          tr(
            lang,
            `Imported ${summary.migratedCount} local project(s) to your cloud account.`,
            `${summary.migratedCount} proyek lokal berhasil diimpor ke akun cloud.`,
            `${summary.migratedCount}件のローカルプロジェクトをクラウドへ移行しました。`,
          ),
          "success",
        );
      }
    } finally {
      setMigrating(false);
    }
  }

  return (
    <section
      className="state"
      style={{ marginTop: "1.25rem", marginBottom: "1.25rem" }}
      aria-label={tr(lang, "Cloud workspace", "Workspace cloud", "クラウドワークスペース")}
    >
      {user ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>
              <span className="chip chip-viable">
                {tr(lang, "Cloud Sync Active", "Sinkronisasi Cloud Aktif", "クラウド同期有効")}
              </span>
              <span className="muted" style={{ fontSize: "0.9rem" }}>
                {user.email ?? user.id}
              </span>
            </div>
            <div className="actions-inline">
              <button
                type="button"
                className="btn ghost"
                disabled={busy}
                onClick={() => void handleManualSync()}
              >
                {tr(lang, "Sync from Cloud", "Sinkronkan dari Cloud", "クラウドから同期")}
              </button>
              <button
                type="button"
                className="btn ghost"
                disabled={busy}
                onClick={() => void handleSignOut()}
              >
                {tr(lang, "Sign Out", "Keluar", "ログアウト")}
              </button>
            </div>
          </div>

          {pendingLocalCount > 0 && (
            <div
              className="state"
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.75rem",
                padding: "0.75rem 1rem",
              }}
            >
              <p style={{ margin: 0, fontSize: "0.9rem" }} className="tabular-nums">
                {tr(
                  lang,
                  `Found ${pendingLocalCount} local browser project(s) not yet backed up to your cloud account.`,
                  `Ditemukan ${pendingLocalCount} proyek lokal di browser yang belum diimpor ke akun cloud Anda.`,
                  `クラウド未移行のローカルプロジェクトが ${pendingLocalCount} 件見つかりました。`,
                )}
              </p>
              <button
                type="button"
                className="btn primary"
                disabled={migrating}
                onClick={() => void handleMigrateLocal()}
              >
                {migrating
                  ? tr(lang, "Importing...", "Mengimpor...", "移行中...")
                  : tr(lang, "Import Local Projects to Cloud", "Impor Proyek Lokal ke Akun Cloud", "ローカル案件をクラウドへ移行")}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.75rem" }}>
            <div>
              <strong style={{ fontSize: "0.95rem" }}>
                {tr(lang, "Cloud Workspace (Optional)", "Workspace Cloud (Opsional)", "クラウドワークスペース（任意）")}
              </strong>
              <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.875rem" }}>
                {tr(
                  lang,
                  "Sign in to save projects across devices, or keep working locally in this browser.",
                  "Masuk untuk menyimpan proyek lintas perangkat, atau lanjutkan bekerja secara lokal di browser ini.",
                  "ログインすると複数端末で案件を同期できます。ログインせずにブラウザ保存のまま作業することも可能です。",
                )}
              </p>
            </div>
            <button
              type="button"
              className="btn ghost"
              onClick={() => setFormOpen((prev) => !prev)}
            >
              {formOpen
                ? tr(lang, "Close Sign In", "Tutup Form Masuk", "閉じる")
                : tr(lang, "Sign In / Register", "Masuk / Daftar", "ログイン / 新規登録")}
            </button>
          </div>

          {formOpen && (
            <form
              onSubmit={(e) => void handleAuthSubmit(e)}
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                gap: "0.75rem",
                alignItems: "end",
                paddingTop: "0.5rem",
              }}
            >
              <div className="field">
                <label htmlFor="cloud-auth-email">
                  {tr(lang, "Email", "Email", "メールアドレス")}
                </label>
                <input
                  id="cloud-auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={tr(lang, "name@company.com", "nama@perusahaan.com", "name@company.com")}
                />
              </div>
              <div className="field">
                <label htmlFor="cloud-auth-password">
                  {tr(lang, "Password", "Kata Sandi", "パスワード")}
                </label>
                <input
                  id="cloud-auth-password"
                  type="password"
                  autoComplete={authMode === "signin" ? "current-password" : "new-password"}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <div className="actions-inline">
                <button type="submit" className="btn primary" disabled={busy}>
                  {busy
                    ? tr(lang, "Processing...", "Memproses...", "処理中...")
                    : authMode === "signin"
                      ? tr(lang, "Sign In to Cloud", "Masuk ke Cloud", "ログイン")
                      : tr(lang, "Create Cloud Account", "Daftar Akun Cloud", "アカウント作成")}
                </button>
                <button
                  type="button"
                  className="btn ghost"
                  disabled={busy}
                  onClick={() => setAuthMode((m) => (m === "signin" ? "signup" : "signin"))}
                >
                  {authMode === "signin"
                    ? tr(lang, "Need an account?", "Belum punya akun?", "新規登録へ")
                    : tr(lang, "Have an account?", "Sudah punya akun?", "ログインへ")}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
