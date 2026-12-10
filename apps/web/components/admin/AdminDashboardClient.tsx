"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { IconLock, IconRefreshCw } from "@/components/Icons";
import AdminAuditLogTab from "@/components/admin/AdminAuditLogTab";
import AdminErrorsTab from "@/components/admin/AdminErrorsTab";
import AdminFeedbackTab from "@/components/admin/AdminFeedbackTab";
import AdminOrganizationsTab from "@/components/admin/AdminOrganizationsTab";
import AdminOverviewTab from "@/components/admin/AdminOverviewTab";
import AdminTeamTab from "@/components/admin/AdminTeamTab";
import AdminUsersTab from "@/components/admin/AdminUsersTab";
import { fetchAdminJson, type AdminMeResponse } from "@/lib/admin-client";
import {
  ADMIN_TAB_LABELS,
  getPlatformRoleLabel,
  getVisibleAdminTabs,
  type AdminTabKey,
} from "@/lib/admin-ui-helpers";
import { useAuth } from "@/lib/auth-context";
import { getSupabaseClient } from "@/lib/supabase-client";

export default function AdminDashboardClient() {
  const { configured, authReady, user } = useAuth();
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [me, setMe] = useState<AdminMeResponse | null>(null);
  const [meLoading, setMeLoading] = useState(false);
  const [meError, setMeError] = useState<{ status: number; code: string; message: string } | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTabKey>("overview");

  const loadAdminSession = useCallback(async () => {
    if (!configured || !authReady || !user) {
      setAccessToken(null);
      setMe(null);
      setMeError(null);
      return;
    }

    const rawClient = getSupabaseClient();
    if (!rawClient) {
      setMeError({
        status: 500,
        code: "supabase_unavailable",
        message: "Klien Supabase tidak tersedia di browser.",
      });
      return;
    }

    setMeLoading(true);
    setMeError(null);
    const { data: sessionData } = await rawClient.auth.getSession();
    const token = sessionData.session?.access_token ?? null;
    if (!token) {
      setAccessToken(null);
      setMe(null);
      setMeLoading(false);
      setMeError({
        status: 401,
        code: "missing_session_token",
        message: "Sesi login tidak ditemukan. Silakan masuk ulang.",
      });
      return;
    }

    const res = await fetchAdminJson<AdminMeResponse>("/api/admin/me", token);
    if (!res.ok) {
      setAccessToken(null);
      setMe(null);
      setMeError({ status: res.status, code: res.code, message: res.message });
      setMeLoading(false);
      return;
    }

    setAccessToken(token);
    setMe(res.data);
    setMeLoading(false);
  }, [authReady, configured, user]);

  useEffect(() => {
    void loadAdminSession();
  }, [loadAdminSession]);

  const visibleTabs = useMemo(() => getVisibleAdminTabs(me?.role), [me?.role]);

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.includes(activeTab)) {
      setActiveTab(visibleTabs[0]);
    }
  }, [activeTab, visibleTabs]);

  if (!configured) {
    return (
      <section className="card" style={{ maxWidth: "680px", margin: "1.5rem auto" }}>
        <div className="card-header">
          <h1>Dasbor Admin Platform</h1>
        </div>
        <p className="note">
          Autentikasi cloud belum dikonfigurasi pada environment ini sehingga dasbor admin tidak tersedia.
        </p>
        <Link href="/" className="btn ghost btn-sm">
          Kembali ke Beranda
        </Link>
      </section>
    );
  }

  if (!authReady || meLoading) {
    return (
      <section className="card" style={{ maxWidth: "680px", margin: "1.5rem auto" }}>
        <div className="card-header">
          <h1>Dasbor Admin Platform</h1>
        </div>
        <p className="note">Memeriksa sesi dan hak akses admin...</p>
      </section>
    );
  }

  if (!user) {
    return (
      <section className="card" style={{ maxWidth: "680px", margin: "1.5rem auto" }}>
        <div className="card-header">
          <h1>Dasbor Admin Platform</h1>
        </div>
        <p className="note" style={{ marginBottom: "1rem" }}>
          Silakan masuk dengan akun platform admin untuk membuka halaman ini.
        </p>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <Link href="/login?next=%2Fadmin" className="btn primary btn-sm">
            Masuk ke Akun
          </Link>
          <Link href="/" className="btn ghost btn-sm">
            Kembali ke Beranda
          </Link>
        </div>
      </section>
    );
  }

  if (meError) {
    const isNotConfigured = meError.code === "admin_not_configured" || meError.status === 503;
    return (
      <section className="card" style={{ maxWidth: "680px", margin: "1.5rem auto" }}>
        <div className="card-header">
          <h1>{isNotConfigured ? "Server Admin Belum Dikonfigurasi" : "Gagal Memuat Akses Admin"}</h1>
        </div>
        <p className="note" style={{ marginBottom: "1rem" }}>
          {isNotConfigured
            ? "Konfigurasi admin server belum tersedia. Hubungi pengelola sistem untuk mengaktifkan akses admin platform."
            : meError.message}
        </p>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button type="button" className="btn primary btn-sm" onClick={() => void loadAdminSession()}>
            <IconRefreshCw size={14} />
            <span>Coba Lagi</span>
          </button>
          <Link href="/" className="btn ghost btn-sm">
            Kembali ke Beranda
          </Link>
        </div>
      </section>
    );
  }

  if (!me || me.role === null || !accessToken) {
    return (
      <section className="card" style={{ maxWidth: "680px", margin: "1.5rem auto" }}>
        <div className="card-header" style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <IconLock size={18} />
          <h1 style={{ margin: 0 }}>Akses Ditolak</h1>
        </div>
        <p className="note" style={{ marginBottom: "0.75rem" }}>
          Akun <strong>{user.email ?? user.id}</strong> tidak memiliki peran admin platform. Hubungi pemilik platform jika Anda memerlukan akses.
        </p>
        <Link href="/" className="btn ghost btn-sm">
          Kembali ke Beranda
        </Link>
      </section>
    );
  }

  return (
    <div style={{ display: "grid", gap: "1rem", marginTop: "0.75rem" }}>
      <header
        className="card"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
          flexWrap: "wrap",
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: "1.35rem" }}>Dasbor Admin Platform</h1>
          <p className="note" style={{ margin: "0.25rem 0 0" }}>
            Masuk sebagai <strong>{me.email || user.email}</strong>
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
          <span className="chip chip-viable">{getPlatformRoleLabel(me.role)}</span>
          {me.isRootOwner && <span className="chip">Root Owner</span>}
        </div>
      </header>

      <nav className="tabs" role="tablist" aria-label="Navigasi dasbor admin" style={{ overflowX: "auto" }}>
        {visibleTabs.map((tabKey) => (
          <button
            key={tabKey}
            type="button"
            role="tab"
            aria-selected={activeTab === tabKey}
            className="tab-btn"
            onClick={() => setActiveTab(tabKey)}
          >
            {ADMIN_TAB_LABELS[tabKey]}
          </button>
        ))}
      </nav>

      <div role="tabpanel">
        {activeTab === "overview" && <AdminOverviewTab accessToken={accessToken} />}
        {activeTab === "users" && (
          <AdminUsersTab
            accessToken={accessToken}
            currentUserId={user.id}
            currentUserRole={me.role}
          />
        )}
        {activeTab === "organizations" && (
          <AdminOrganizationsTab accessToken={accessToken} currentUserRole={me.role} />
        )}
        {activeTab === "errors" && (
          <AdminErrorsTab accessToken={accessToken} currentUserRole={me.role} />
        )}
        {activeTab === "feedback" && <AdminFeedbackTab accessToken={accessToken} />}
        {activeTab === "team" && me.role === "platform_owner" && (
          <AdminTeamTab accessToken={accessToken} currentUserEmail={me.email || user.email || ""} />
        )}
        {activeTab === "audit" && (me.role === "platform_owner" || me.role === "platform_admin") && (
          <AdminAuditLogTab accessToken={accessToken} />
        )}
      </div>
    </div>
  );
}
