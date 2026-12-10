"use client";

import { useCallback, useEffect, useState } from "react";
import {
  IconChevronLeft,
  IconChevronRight,
  IconRefreshCw,
  IconSearch,
} from "@/components/Icons";
import { fetchAdminJson } from "@/lib/admin-client";
import type { AdminOrganizationRow, PaginatedResult } from "@/lib/admin-queries";
import { formatAdminDateTime } from "@/lib/admin-ui-helpers";

interface AdminOrganizationsTabProps {
  accessToken: string;
}

const PAGE_SIZE = 20;
const numberFormatter = new Intl.NumberFormat("id-ID");

export default function AdminOrganizationsTab({ accessToken }: AdminOrganizationsTabProps) {
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedResult<AdminOrganizationRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadOrganizations = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    if (appliedQuery.trim().length > 0) {
      params.set("q", appliedQuery.trim());
    }

    const res = await fetchAdminJson<PaginatedResult<AdminOrganizationRow>>(
      `/api/admin/organizations?${params.toString()}`,
      accessToken,
    );
    if (!res.ok) {
      setErrorMessage(res.message);
      setLoading(false);
      return;
    }
    setData(res.data);
    setLoading(false);
  }, [accessToken, appliedQuery, page]);

  useEffect(() => {
    void loadOrganizations();
  }, [loadOrganizations]);

  function handleSearchSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPage(1);
    setAppliedQuery(searchInput);
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section className="card" aria-labelledby="admin-orgs-heading">
      <div
        className="card-header"
        style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}
      >
        <div>
          <h2 id="admin-orgs-heading">Daftar Organisasi</h2>
          <p className="note" style={{ margin: "0.2rem 0 0" }}>
            Cari berdasarkan nama organisasi, slug, atau email pembuat.
          </p>
        </div>
        <button
          type="button"
          className="btn ghost btn-sm"
          onClick={() => void loadOrganizations()}
          disabled={loading}
        >
          <IconRefreshCw size={14} />
          <span>{loading ? "Memuat..." : "Muat Ulang"}</span>
        </button>
      </div>

      <form
        onSubmit={handleSearchSubmit}
        style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1rem" }}
      >
        <label htmlFor="admin-orgs-search" className="sr-only">
          Cari organisasi
        </label>
        <input
          id="admin-orgs-search"
          type="search"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Cari nama, slug, atau email pembuat..."
          style={{ flex: "1 1 220px", minWidth: 0 }}
        />
        <button type="submit" className="btn primary btn-sm" disabled={loading}>
          <IconSearch size={14} />
          <span>Cari</span>
        </button>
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
        <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left" }}>
              <th style={{ padding: "0.6rem 0.75rem" }}>Organisasi</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Pembuat</th>
              <th className="admin-num" style={{ padding: "0.6rem 0.75rem", textAlign: "right" }}>Anggota</th>
              <th className="admin-num" style={{ padding: "0.6rem 0.75rem", textAlign: "right" }}>Proyek</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Dibuat</th>
            </tr>
          </thead>
          <tbody>
            {loading && !data ? (
              <tr>
                <td colSpan={5} style={{ padding: "1rem 0.75rem", color: "var(--muted)" }}>
                  Memuat daftar organisasi...
                </td>
              </tr>
            ) : data && data.items.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: "1rem 0.75rem", color: "var(--muted)" }}>
                  Tidak ada organisasi yang sesuai dengan filter saat ini.
                </td>
              </tr>
            ) : (
              data?.items.map((row) => (
                <tr key={row.id} style={{ borderBottom: "1px solid var(--border)" }}>
                  <td style={{ padding: "0.65rem 0.75rem" }}>
                    <div style={{ fontWeight: 600 }}>{row.name}</div>
                    <div className="note" style={{ fontSize: "0.75rem", marginTop: "0.15rem" }}>
                      {row.slug}
                    </div>
                  </td>
                  <td style={{ padding: "0.65rem 0.75rem" }}>
                    {row.creatorEmail ?? <span className="note">-</span>}
                  </td>
                  <td className="admin-num tabular-nums" style={{ padding: "0.65rem 0.75rem", textAlign: "right" }}>
                    {numberFormatter.format(row.memberCount)}
                  </td>
                  <td className="admin-num tabular-nums" style={{ padding: "0.65rem 0.75rem", textAlign: "right" }}>
                    {numberFormatter.format(row.projectCount)}
                  </td>
                  <td style={{ padding: "0.65rem 0.75rem", whiteSpace: "nowrap" }}>
                    {formatAdminDateTime(row.createdAt)}
                  </td>
                </tr>
              ))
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
            Total {numberFormatter.format(data.total)} organisasi. Halaman {data.page} dari {totalPages}.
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
