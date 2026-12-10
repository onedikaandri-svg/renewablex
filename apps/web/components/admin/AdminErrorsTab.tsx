"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  IconChevronLeft,
  IconChevronRight,
  IconRefreshCw,
  IconSearch,
} from "@/components/Icons";
import { fetchAdminJson, type PlatformRole } from "@/lib/admin-client";
import type { SimulationErrorRow } from "@/lib/admin-errors-service";
import type { PaginatedResult } from "@/lib/admin-queries";
import { canInspectAdminProjects, formatAdminDateTime } from "@/lib/admin-ui-helpers";

interface AdminErrorsTabProps {
  accessToken: string;
  currentUserRole: PlatformRole;
}

const PAGE_SIZE = 20;
const numberFormatter = new Intl.NumberFormat("id-ID");

function getContextBadges(context: Record<string, unknown>): string[] {
  const badges: string[] = [];
  for (const [key, value] of Object.entries(context)) {
    if (typeof value === "string" && value.trim().length > 0) {
      badges.push(`${key}: ${value.trim()}`);
    } else if (typeof value === "number" || typeof value === "boolean") {
      badges.push(`${key}: ${String(value)}`);
    } else if (Array.isArray(value) && value.length > 0) {
      const items = value
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim());
      if (items.length > 0) {
        badges.push(`${key}: ${items.join(", ")}`);
      }
    }
  }
  return badges;
}

export default function AdminErrorsTab({
  accessToken,
  currentUserRole,
}: AdminErrorsTabProps) {
  const [searchInput, setSearchInput] = useState("");
  const [errorCodeInput, setErrorCodeInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [appliedErrorCode, setAppliedErrorCode] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedResult<SimulationErrorRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadErrors = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);

    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    if (appliedQuery.trim().length > 0) {
      params.set("q", appliedQuery.trim());
    }
    if (appliedErrorCode.trim().length > 0) {
      params.set("errorCode", appliedErrorCode.trim());
    }

    const res = await fetchAdminJson<PaginatedResult<SimulationErrorRow>>(
      `/api/admin/errors?${params.toString()}`,
      accessToken,
    );
    if (!res.ok) {
      setErrorMessage(res.message);
      setLoading(false);
      return;
    }

    setData(res.data);
    setLoading(false);
  }, [accessToken, appliedErrorCode, appliedQuery, page]);

  useEffect(() => {
    void loadErrors();
  }, [loadErrors]);

  function handleFilterSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPage(1);
    setAppliedQuery(searchInput);
    setAppliedErrorCode(errorCodeInput);
  }

  function handleResetFilters() {
    setSearchInput("");
    setErrorCodeInput("");
    setAppliedQuery("");
    setAppliedErrorCode("");
    setPage(1);
  }

  const canInspect = canInspectAdminProjects(currentUserRole);
  const hasActiveFilters = appliedQuery.trim().length > 0 || appliedErrorCode.trim().length > 0;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section className="card" aria-labelledby="admin-errors-heading">
      <div
        className="card-header"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
          flexWrap: "wrap",
        }}
      >
        <div>
          <h2 id="admin-errors-heading">Log Error Simulasi</h2>
          <p className="note" style={{ margin: "0.2rem 0 0" }}>
            Pantau kegagalan simulasi, kode error, dan konteks konfigurasi proyek.
          </p>
        </div>
        <button
          type="button"
          className="btn ghost btn-sm"
          onClick={() => void loadErrors()}
          disabled={loading}
        >
          <IconRefreshCw size={14} />
          <span>{loading ? "Memuat..." : "Muat Ulang"}</span>
        </button>
      </div>

      <form
        onSubmit={handleFilterSubmit}
        style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1rem" }}
      >
        <label htmlFor="admin-errors-search" className="sr-only">
          Cari log error
        </label>
        <input
          id="admin-errors-search"
          type="search"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Cari email, proyek, endpoint, atau pesan error..."
          style={{ flex: "2 1 220px", minWidth: 0 }}
        />
        <label htmlFor="admin-errors-code" className="sr-only">
          Filter kode error
        </label>
        <input
          id="admin-errors-code"
          type="text"
          value={errorCodeInput}
          onChange={(e) => setErrorCodeInput(e.target.value)}
          placeholder="Kode error (opsional)..."
          style={{ flex: "1 1 160px", minWidth: 0 }}
        />
        <button type="submit" className="btn primary btn-sm" disabled={loading}>
          <IconSearch size={14} />
          <span>Cari</span>
        </button>
        {hasActiveFilters && (
          <button
            type="button"
            className="btn ghost btn-sm"
            disabled={loading}
            onClick={handleResetFilters}
          >
            Reset
          </button>
        )}
      </form>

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

      <div style={{ overflowX: "auto", width: "100%" }}>
        <table
          className="admin-table"
          style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}
        >
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left" }}>
              <th style={{ padding: "0.6rem 0.75rem" }}>Waktu</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Pengguna &amp; Proyek</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Endpoint &amp; Kode</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Pesan &amp; Konteks</th>
              <th className="admin-num" style={{ padding: "0.6rem 0.75rem", textAlign: "right" }}>
                Aksi
              </th>
            </tr>
          </thead>
          <tbody>
            {loading && !data ? (
              <tr>
                <td colSpan={5} style={{ padding: "1rem 0.75rem", color: "var(--muted)" }}>
                  Memuat log error simulasi...
                </td>
              </tr>
            ) : data && data.items.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: "1rem 0.75rem", color: "var(--muted)" }}>
                  Tidak ada log error yang sesuai dengan filter saat ini.
                </td>
              </tr>
            ) : (
              data?.items.map((row) => {
                const contextBadges = getContextBadges(row.contextJson);
                return (
                  <tr key={row.id} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "0.65rem 0.75rem", whiteSpace: "nowrap" }}>
                      {formatAdminDateTime(row.createdAt)}
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem" }}>
                      <div style={{ fontWeight: 600 }}>
                        {row.projectName || <span className="note">(Tanpa proyek)</span>}
                      </div>
                      <div className="note" style={{ fontSize: "0.78rem", marginTop: "0.15rem" }}>
                        {row.userEmail || "-"}
                      </div>
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem" }}>
                      <div style={{ fontFamily: "var(--font-mono, monospace)", fontSize: "0.8rem" }}>
                        {row.endpoint}
                      </div>
                      <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", marginTop: "0.25rem" }}>
                        {row.httpStatus !== null && (
                          <span
                            className="chip tabular-nums"
                            style={{ background: "var(--errbg)", color: "var(--errtext)" }}
                          >
                            HTTP {row.httpStatus}
                          </span>
                        )}
                        {row.errorCode && <span className="chip">{row.errorCode}</span>}
                      </div>
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem", maxWidth: "380px" }}>
                      <div style={{ wordBreak: "break-word" }}>{row.errorMessage}</div>
                      {contextBadges.length > 0 && (
                        <div
                          style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "0.25rem",
                            marginTop: "0.35rem",
                          }}
                        >
                          {contextBadges.map((badge) => (
                            <span key={badge} className="chip" style={{ fontSize: "0.72rem" }}>
                              {badge}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td
                      className="admin-num tabular-nums"
                      style={{ padding: "0.65rem 0.75rem", textAlign: "right", whiteSpace: "nowrap" }}
                    >
                      {canInspect && row.projectId ? (
                        <Link
                          href={`/admin/projects/${encodeURIComponent(row.projectId)}`}
                          className="btn ghost btn-sm"
                        >
                          Inspeksi Proyek
                        </Link>
                      ) : (
                        <span className="note">-</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {data && (
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.75rem",
            flexWrap: "wrap",
            marginTop: "1rem",
          }}
        >
          <span className="note tabular-nums">
            Total {numberFormatter.format(data.total)} log error. Halaman {data.page} dari {totalPages}.
          </span>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button
              type="button"
              className="btn ghost btn-sm"
              disabled={loading || page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <IconChevronLeft size={14} />
              <span>Sebelumnya</span>
            </button>
            <button
              type="button"
              className="btn ghost btn-sm"
              disabled={loading || page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              <span>Berikutnya</span>
              <IconChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
