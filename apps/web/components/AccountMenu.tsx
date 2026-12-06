"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  IconChevronDown,
  IconLogOut,
  IconRefreshCw,
  IconUpload,
  IconUser,
} from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth-context";
import { getAccountInitial } from "@/lib/auth-helpers";
import { tr, usePreferences } from "@/lib/preferences";

export default function AccountMenu() {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const { lang } = usePreferences();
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
  const menuRef = useRef<HTMLDivElement>(null);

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

  if (!configured || !authReady) {
    return null;
  }

  if (!user) {
    const nextHref =
      pathname.startsWith("/hybrid") && !pathname.startsWith("/hybrid/guide")
        ? `/login?next=${encodeURIComponent(pathname)}`
        : "/login";
    return (
      <Link href={nextHref} className="btn ghost btn-sm">
        <IconUser size={14} />
        {tr(lang, "Sign In", "Masuk", "ログイン")}
      </Link>
    );
  }

  const emailLabel = user.email ?? user.id;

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
        className="account-trigger"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="account-avatar" aria-hidden="true">
          {getAccountInitial(user.email)}
        </span>
        <span className="account-email">{emailLabel}</span>
        <IconChevronDown size={14} />
      </button>

      {open && (
        <div
          className="account-dropdown"
          role="menu"
          aria-label={tr(lang, "Account menu", "Menu akun", "アカウントメニュー")}
        >
          <div className="account-dropdown-head">
            <span className="account-dropdown-email" title={emailLabel}>
              {emailLabel}
            </span>
            <span className="chip chip-viable">
              {tr(lang, "Cloud Sync Active", "Sinkronisasi Cloud Aktif", "クラウド同期有効")}
            </span>
          </div>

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

          <button
            type="button"
            className="account-dropdown-item"
            role="menuitem"
            onClick={() => void handleSignOut()}
          >
            <IconLogOut size={15} />
            <span>{tr(lang, "Sign Out", "Keluar", "ログアウト")}</span>
          </button>
        </div>
      )}
    </div>
  );
}
