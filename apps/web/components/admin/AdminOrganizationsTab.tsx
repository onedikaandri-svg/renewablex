"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconRefreshCw,
  IconSearch,
} from "@/components/Icons";
import { fetchAdminJson, type PlatformRole } from "@/lib/admin-client";
import type { AdminAccessibleProjectRow } from "@/lib/admin-project-inspector-service";
import type { AdminOrganizationRow, PaginatedResult } from "@/lib/admin-queries";
import { canInspectAdminProjects, formatAdminDateTime } from "@/lib/admin-ui-helpers";

interface AdminOrganizationsTabProps {
  accessToken: string;
  currentUserRole: PlatformRole;
}

const PAGE_SIZE = 20;
const numberFormatter = new Intl.NumberFormat("id-ID");

export default function AdminOrganizationsTab({
  accessToken,
  currentUserRole,
}: AdminOrganizationsTabProps) {
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedResult<AdminOrganizationRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [projectsModalOrg, setProjectsModalOrg] = useState<AdminOrganizationRow | null>(null);
  const [orgProjects, setOrgProjects] = useState<AdminAccessibleProjectRow[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);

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

  useEffect(() => {
    if (!projectsModalOrg) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setProjectsModalOrg(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [projectsModalOrg]);

  async function openOrgProjectsModal(row: AdminOrganizationRow) {
    setProjectsModalOrg(row);
    setOrgProjects([]);
    setProjectsError(null);
    setProjectsLoading(true);

    const res = await fetchAdminJson<{ projects: AdminAccessibleProjectRow[] }>(
      `/api/admin/organizations/${encodeURIComponent(row.id)}/projects`,
      accessToken,
    );
    if (!res.ok) {
      setProjectsError(res.message);
      setProjectsLoading(false);
      return;
    }

    setOrgProjects(res.data.projects);
    setProjectsLoading(false);
  }

  function handleSearchSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPage(1);
    setAppliedQuery(searchInput);
  }

  const canInspect = canInspectAdminProjects(currentUserRole);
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
              {canInspect && (
                <th className="admin-num" style={{ padding: "0.6rem 0.75rem", textAlign: "right" }}>
                  Aksi
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {loading && !data ? (
              <tr>
                <td colSpan={canInspect ? 6 : 5} style={{ padding: "1rem 0.75rem", color: "var(--muted)" }}>
                  Memuat daftar organisasi...
                </td>
              </tr>
            ) : data && data.items.length === 0 ? (
              <tr>
                <td colSpan={canInspect ? 6 : 5} style={{ padding: "1rem 0.75rem", color: "var(--muted)" }}>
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
                  {canInspect && (
                    <td
                      className="admin-num tabular-nums"
                      style={{ padding: "0.65rem 0.75rem", textAlign: "right", whiteSpace: "nowrap" }}
                    >
                      <button
                        type="button"
                        className="btn ghost btn-sm"
                        onClick={() => void openOrgProjectsModal(row)}
                      >
                        Lihat Proyek
                      </button>
                    </td>
                  )}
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

      {projectsModalOrg && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-org-projects-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setProjectsModalOrg(null);
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            display: "grid",
            placeItems: "center",
            padding: "1rem",
            background: "rgba(6, 27, 49, 0.55)",
          }}
        >
          <div
            className="card"
            style={{
              maxWidth: "46rem",
              width: "100%",
              maxHeight: "90vh",
              overflowY: "auto",
              padding: "1.25rem",
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: "var(--radius-md)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: "0.75rem",
                marginBottom: "0.85rem",
              }}
            >
              <div>
                <h3 id="admin-org-projects-title" style={{ margin: 0 }}>
                  Proyek Organisasi
                </h3>
                <p className="note" style={{ margin: "0.2rem 0 0" }}>
                  {projectsModalOrg.name} ({projectsModalOrg.slug})
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-icon ghost"
                style={{ minWidth: "44px", minHeight: "44px" }}
                aria-label="Tutup dialog proyek organisasi"
                onClick={() => setProjectsModalOrg(null)}
              >
                <IconClose size={16} />
              </button>
            </div>

            {projectsError && (
              <div
                role="alert"
                style={{
                  padding: "0.75rem 1rem",
                  borderRadius: "var(--radius-md)",
                  background: "var(--errbg)",
                  color: "var(--errtext)",
                  marginBottom: "0.85rem",
                  fontSize: "0.875rem",
                }}
              >
                {projectsError}
              </div>
            )}

            {projectsLoading ? (
              <p className="note">Memuat daftar proyek organisasi...</p>
            ) : !projectsError && orgProjects.length === 0 ? (
              <p className="note">Organisasi ini belum memiliki proyek.</p>
            ) : (
              <div style={{ overflowX: "auto", width: "100%" }}>
                <table
                  className="admin-table"
                  style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}
                >
                  <thead>
                    <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left" }}>
                      <th style={{ padding: "0.55rem 0.65rem" }}>Proyek</th>
                      <th style={{ padding: "0.55rem 0.65rem" }}>Status</th>
                      <th className="admin-num" style={{ padding: "0.55rem 0.65rem", textAlign: "right" }}>
                        Simulasi
                      </th>
                      <th style={{ padding: "0.55rem 0.65rem" }}>Diperbarui</th>
                      <th className="admin-num" style={{ padding: "0.55rem 0.65rem", textAlign: "right" }}>
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {orgProjects.map((project) => (
                      <tr key={project.id} style={{ borderBottom: "1px solid var(--border)" }}>
                        <td style={{ padding: "0.6rem 0.65rem", fontWeight: 600 }}>
                          {project.projectName}
                        </td>
                        <td style={{ padding: "0.6rem 0.65rem" }}>
                          <span className="chip">{project.status}</span>
                        </td>
                        <td
                          className="admin-num tabular-nums"
                          style={{ padding: "0.6rem 0.65rem", textAlign: "right" }}
                        >
                          {numberFormatter.format(project.simulationCount)}
                        </td>
                        <td style={{ padding: "0.6rem 0.65rem", whiteSpace: "nowrap" }}>
                          {formatAdminDateTime(project.updatedAt)}
                        </td>
                        <td
                          className="admin-num tabular-nums"
                          style={{ padding: "0.6rem 0.65rem", textAlign: "right", whiteSpace: "nowrap" }}
                        >
                          <Link
                            href={`/admin/projects/${encodeURIComponent(project.id)}`}
                            className="btn ghost btn-sm"
                          >
                            Inspeksi
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
