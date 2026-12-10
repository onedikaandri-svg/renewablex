"use client";

import { useCallback, useEffect, useState } from "react";
import { IconRefreshCw } from "@/components/Icons";
import { fetchAdminJson } from "@/lib/admin-client";
import type { AdminOverviewMetrics } from "@/lib/admin-queries";

interface AdminOverviewTabProps {
  accessToken: string;
}

const numberFormatter = new Intl.NumberFormat("id-ID");

export default function AdminOverviewTab({ accessToken }: AdminOverviewTabProps) {
  const [metrics, setMetrics] = useState<AdminOverviewMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    const res = await fetchAdminJson<AdminOverviewMetrics>("/api/admin/overview", accessToken);
    if (!res.ok) {
      setErrorMessage(res.message);
      setLoading(false);
      return;
    }
    setMetrics(res.data);
    setLoading(false);
  }, [accessToken]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  return (
    <section className="card" aria-labelledby="admin-overview-heading">
      <div
        className="card-header"
        style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}
      >
        <div>
          <h2 id="admin-overview-heading">Ringkasan Platform</h2>
          <p className="note" style={{ margin: "0.2rem 0 0" }}>
            Metrik agregat pengguna, organisasi, proyek, dan simulasi yang tersimpan.
          </p>
        </div>
        <button
          type="button"
          className="btn ghost btn-sm"
          onClick={() => void loadOverview()}
          disabled={loading}
        >
          <IconRefreshCw size={14} />
          <span>{loading ? "Memuat..." : "Muat Ulang"}</span>
        </button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          style={{
            padding: "0.75rem 1rem",
            borderRadius: "var(--radius-md)",
            background: "var(--errbg)",
            color: "var(--errtext)",
            marginBottom: "1rem",
            fontSize: "0.875rem",
          }}
        >
          {errorMessage}
        </div>
      )}

      {loading && !metrics ? (
        <p className="note">Memuat ringkasan metrik platform...</p>
      ) : metrics ? (
        <div className="kpis">
          <div className="kpi">
            <span className="kpi-title">Total Pengguna</span>
            <b className="tabular-nums">{numberFormatter.format(metrics.totalUsers)}</b>
          </div>
          <div className="kpi">
            <span className="kpi-title">Aktif 7 Hari</span>
            <b className="tabular-nums pos">{numberFormatter.format(metrics.active7d)}</b>
          </div>
          <div className="kpi">
            <span className="kpi-title">Aktif 30 Hari</span>
            <b className="tabular-nums">{numberFormatter.format(metrics.active30d)}</b>
          </div>
          <div className="kpi">
            <span className="kpi-title">Total Organisasi</span>
            <b className="tabular-nums">{numberFormatter.format(metrics.totalOrganizations)}</b>
          </div>
          <div className="kpi">
            <span className="kpi-title">Total Proyek</span>
            <b className="tabular-nums accent">{numberFormatter.format(metrics.totalProjects)}</b>
          </div>
          <div className="kpi">
            <span className="kpi-title">Total Simulasi</span>
            <b className="tabular-nums">{numberFormatter.format(metrics.totalSimulations)}</b>
          </div>
        </div>
      ) : null}
    </section>
  );
}
