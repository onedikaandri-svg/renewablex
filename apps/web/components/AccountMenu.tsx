"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import FeedbackModal from "@/components/FeedbackModal";
import {
  IconChevronDown,
  IconClipboard,
  IconLock,
  IconLogOut,
  IconRefreshCw,
  IconUpload,
  IconUser,
} from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { fetchAdminJson, type AdminMeResponse, type PlatformRole } from "@/lib/admin-client";
import { useAuth } from "@/lib/auth-context";
import { getAccountInitial } from "@/lib/auth-helpers";
import { tr, usePreferences, type CurrencyCode } from "@/lib/preferences";
import { getSupabaseClient } from "@/lib/supabase-client";
import type { SupabaseLikeClient } from "@/lib/supabase-hybrid-sync";
import {
  listUserNotifications,
  markAllNotificationsRead,
  type UserNotificationRow,
} from "@/lib/supabase-sharing-profile";

export default function AccountMenu({
  effectiveCurrency,
  onSelectCurrency,
}: {
  effectiveCurrency?: CurrencyCode;
  onSelectCurrency?: (next: CurrencyCode) => void;
} = {}) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const { lang, setLang, currency, setCurrency } = usePreferences();
  const activeCurrency = effectiveCurrency ?? currency;
  const handleCurrency = onSelectCurrency ?? setCurrency;
  const { pushToast } = useToast();
  const {
    configured,
    authReady,
    user,
    pendingLocalCount,
    syncing,
    migrating,
    signOut,
    syncNow,
    migrateLocalProjects,
  } = useAuth();

  const [open, setOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [notifications, setNotifications] = useState<UserNotificationRow[]>([]);
  const [adminRole, setAdminRole] = useState<PlatformRole | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!configured || !authReady || !user) {
      setAdminRole(null);
      return;
    }
    const rawClient = getSupabaseClient();
    if (!rawClient) {
      setAdminRole(null);
      return;
    }
    let active = true;
    void (async () => {
      try {
        const { data: sessionData } = await rawClient.auth.getSession();
        const accessToken = sessionData.session?.access_token;
        if (!accessToken) {
          if (active) setAdminRole(null);
          return;
        }
        const res = await fetchAdminJson<AdminMeResponse>("/api/admin/me", accessToken);
        if (active) {
          setAdminRole(res.ok ? res.data.role : null);
        }
      } catch {
        if (active) setAdminRole(null);
      }
    })();
    return () => {
      active = false;
    };
  }, [authReady, configured, user]);

  useEffect(() => {
    if (!configured || !authReady || !user) {
      setNotifications([]);
      return;
    }
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    let active = true;
    void (async () => {
      try {
        const rows = await listUserNotifications(client, 10);
        if (active) setNotifications(rows);
      } catch {
        // Abaikan bila tabel notifikasi belum dimigrasi.
      }
    })();
    return () => {
      active = false;
    };
  }, [authReady, configured, user, open]);

  const unreadCount = notifications.filter((n) => !n.read_at).length;

  async function handleMarkAllRead() {
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    try {
      await markAllNotificationsRead(client);
      setNotifications((prev) => prev.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })));
    } catch {
      // Abaikan.
    }
  }

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
      }
    }
    function handlePointerDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("mousedown", handlePointerDown);
    };
  }, [open]);

  const isLoggedIn = Boolean(configured && authReady && user);
  const emailLabel = user?.email ?? user?.id ?? "";
  const nextSignInHref =
    pathname.startsWith("/hybrid") && !pathname.startsWith("/hybrid/guide")
      ? `/login?next=${encodeURIComponent(pathname)}`
      : "/login";

  async function handleSignOut() {
    setOpen(false);
    await signOut();
    pushToast(
      tr(
        lang,
        "Signed out. Quick PV mode remains available without login.",
        "Berhasil keluar. Mode Cepat PV tetap bisa dipakai tanpa login.",
        "ログアウトしました。太陽光簡易試算モードはログインなしで利用できます。",
      ),
      "info",
    );
    if (pathname.startsWith("/hybrid") && !pathname.startsWith("/hybrid/guide")) {
      router.push("/");
    }
  }

  return (
    <div className="account-menu" ref={menuRef}>
      <button
        type="button"
        className="wm-profile-trigger"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={tr(lang, "Profile and preferences", "Profil dan pengaturan", "プロフィールと設定")}
        onClick={() => setOpen((prev) => !prev)}
      >
        {isLoggedIn && user ? (
          <span className="account-avatar" aria-hidden="true">
            {getAccountInitial(user.email)}
          </span>
        ) : (
          <IconUser size={15} />
        )}
        {unreadCount > 0 && (
          <span className="wm-unread-dot" aria-label={tr(lang, `${unreadCount} unread notifications`, `${unreadCount} notifikasi belum dibaca`, `未読通知 ${unreadCount}件`)} />
        )}
      </button>

      {open && (
        <div
          className="account-dropdown"
          role="menu"
          aria-label={tr(lang, "Account menu", "Menu akun", "アカウントメニュー")}
        >
          {isLoggedIn && user ? (
            <div className="account-dropdown-head">
              <span className="account-dropdown-email" title={emailLabel}>
                {emailLabel}
              </span>
              <span className="chip chip-viable">
                {tr(lang, "Cloud Sync Active", "Sinkronisasi Cloud Aktif", "クラウド同期有効")}
              </span>
            </div>
          ) : (
            <div className="account-dropdown-head">
              <span className="account-dropdown-email">
                {tr(lang, "Preferences", "Pengaturan Tampilan", "表示設定")}
              </span>
              {configured && authReady && (
                <Link href={nextSignInHref} className="btn ghost btn-sm" onClick={() => setOpen(false)}>
                  <IconUser size={14} />
                  {tr(lang, "Sign In", "Masuk", "ログイン")}
                </Link>
              )}
            </div>
          )}

          <div className="wm-menu-prefs">
            <div className="wm-menu-pref-row">
              <span className="wm-menu-pref-label">{tr(lang, "Currency", "Mata Uang", "通貨")}</span>
              <div className="wm-seg-pill" role="group" aria-label={tr(lang, "Currency", "Mata uang", "通貨")}>
                <button type="button" className="wm-seg-btn" aria-pressed={activeCurrency === "IDR"} onClick={() => handleCurrency("IDR")}>
                  IDR
                </button>
                <button type="button" className="wm-seg-btn" aria-pressed={activeCurrency === "USD"} onClick={() => handleCurrency("USD")}>
                  USD
                </button>
              </div>
            </div>
            <div className="wm-menu-pref-row">
              <span className="wm-menu-pref-label">{tr(lang, "Language", "Bahasa", "言語")}</span>
              <div className="wm-seg-pill" role="group" aria-label={tr(lang, "Language", "Bahasa", "言語")}>
                <button type="button" className="wm-seg-btn" aria-pressed={lang === "en"} onClick={() => setLang("en")}>
                  EN
                </button>
                <button type="button" className="wm-seg-btn" aria-pressed={lang === "id"} onClick={() => setLang("id")}>
                  ID
                </button>
                <button type="button" className="wm-seg-btn" aria-pressed={lang === "ja"} onClick={() => setLang("ja")}>
                  JA
                </button>
              </div>
            </div>
          </div>

          {isLoggedIn && (
            <>
              <button
                type="button"
                className="account-dropdown-item"
                role="menuitem"
                disabled={syncing}
                onClick={() => {
                  setOpen(false);
                  void syncNow();
                }}
              >
                <IconRefreshCw size={15} />
                <span>
                  {syncing
                    ? tr(lang, "Syncing...", "Menyinkronkan...", "同期中...")
                    : tr(lang, "Sync from Cloud", "Sinkronkan dari Cloud", "クラウドから同期")}
                </span>
              </button>

              {pendingLocalCount > 0 && (
                <button
                  type="button"
                  className="account-dropdown-item tabular-nums"
                  role="menuitem"
                  disabled={migrating}
                  onClick={() => {
                    setOpen(false);
                    void migrateLocalProjects();
                  }}
                >
                  <IconUpload size={15} />
                  <span>
                    {migrating
                      ? tr(lang, "Importing...", "Mengimpor...", "移行中...")
                      : tr(
                          lang,
                          `Import ${pendingLocalCount} Local Project(s)`,
                          `Impor ${pendingLocalCount} Proyek Lokal`,
                          `ローカル案件を移行 (${pendingLocalCount})`,
                        )}
                  </span>
                </button>
              )}

              {adminRole !== null && (
                <Link
                  href="/admin"
                  className="account-dropdown-item"
                  role="menuitem"
                  onClick={() => setOpen(false)}
                >
                  <IconLock size={15} />
                  <span>{tr(lang, "Admin Dashboard", "Dasbor Admin", "管理ダッシュボード")}</span>
                </Link>
              )}

              <button
                type="button"
                className="account-dropdown-item"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  setFeedbackOpen(true);
                }}
              >
                <IconClipboard size={15} />
                <span>
                  {tr(
                    lang,
                    "Send Feedback / Report Issue",
                    "Kirim Masukan / Laporkan Masalah",
                    "フィードバック・不具合報告",
                  )}
                </span>
              </button>

              <button
                type="button"
                className="account-dropdown-item"
                role="menuitem"
                onClick={() => void handleSignOut()}
              >
                <IconLogOut size={15} />
                <span>{tr(lang, "Sign Out", "Keluar", "ログアウト")}</span>
              </button>
            </>
          )}

          {notifications.length > 0 && (
            <div style={{ borderTop: "1px solid var(--border)", marginTop: "0.35rem", paddingTop: "0.5rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0 0.5rem 0.35rem" }}>
                <strong style={{ fontSize: "0.75rem" }}>
                  {tr(lang, "Notifications", "Notifikasi", "通知")}
                </strong>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-sm ghost"
                    style={{ fontSize: "0.75rem", padding: "0.15rem 0.4rem" }}
                    onClick={() => void handleMarkAllRead()}
                  >
                    {tr(lang, "Mark all read", "Tandai dibaca", "既読にする")}
                  </button>
                )}
              </div>
              <ul style={{ listStyle: "none", padding: "0 0.5rem", margin: 0, display: "grid", gap: "0.35rem", maxHeight: "12rem", overflowY: "auto" }}>
                {notifications.slice(0, 5).map((n) => (
                  <li
                    key={n.id}
                    style={{
                      fontSize: "0.75rem",
                      padding: "0.35rem 0.45rem",
                      borderRadius: "4px",
                      background: n.read_at ? "transparent" : "var(--surface-subtle)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    <div style={{ fontWeight: n.read_at ? 400 : 600 }}>{n.title}</div>
                    {n.body && <div className="note" style={{ margin: "0.1rem 0 0", fontSize: "0.7rem" }}>{n.body}</div>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </div>
  );
}
