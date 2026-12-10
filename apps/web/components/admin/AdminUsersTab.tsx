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
import { useToast } from "@/components/Toast";
import { fetchAdminJson, type PlatformRole } from "@/lib/admin-client";
import type { AdminAccessibleProjectRow } from "@/lib/admin-project-inspector-service";
import type { AdminUserRow, PaginatedResult } from "@/lib/admin-queries";
import {
  canInspectAdminProjects,
  formatAdminDateTime,
  getPlatformRoleLabel,
  getProjectAccessRoleLabel,
} from "@/lib/admin-ui-helpers";

interface AdminUsersTabProps {
  accessToken: string;
  currentUserId: string;
  currentUserRole: PlatformRole;
}

const PAGE_SIZE = 20;
const numberFormatter = new Intl.NumberFormat("id-ID");

export default function AdminUsersTab({
  accessToken,
  currentUserId,
  currentUserRole,
}: AdminUsersTabProps) {
  const { pushToast } = useToast();
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedResult<AdminUserRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [suspendingUser, setSuspendingUser] = useState<AdminUserRow | null>(null);
  const [suspendReason, setSuspendReason] = useState("");
  const [suspendValidationError, setSuspendValidationError] = useState<string | null>(null);
  const [actionUserId, setActionUserId] = useState<string | null>(null);
  const [projectsModalUser, setProjectsModalUser] = useState<AdminUserRow | null>(null);
  const [userProjects, setUserProjects] = useState<AdminAccessibleProjectRow[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    if (appliedQuery.trim().length > 0) {
      params.set("q", appliedQuery.trim());
    }

    const res = await fetchAdminJson<PaginatedResult<AdminUserRow>>(
      `/api/admin/users?${params.toString()}`,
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
    void loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    if (!projectsModalUser) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setProjectsModalUser(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [projectsModalUser]);

  async function openUserProjectsModal(row: AdminUserRow) {
    setProjectsModalUser(row);
    setUserProjects([]);
    setProjectsError(null);
    setProjectsLoading(true);

    const res = await fetchAdminJson<{ projects: AdminAccessibleProjectRow[] }>(
      `/api/admin/users/${encodeURIComponent(row.id)}/projects`,
      accessToken,
    );
    if (!res.ok) {
      setProjectsError(res.message);
      setProjectsLoading(false);
      return;
    }

    setUserProjects(res.data.projects);
    setProjectsLoading(false);
  }

  function handleSearchSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPage(1);
    setAppliedQuery(searchInput);
  }

  function openSuspendForm(row: AdminUserRow) {
    setSuspendingUser(row);
    setSuspendReason("");
    setSuspendValidationError(null);
    setErrorMessage(null);
  }

  function closeSuspendForm() {
    setSuspendingUser(null);
    setSuspendReason("");
    setSuspendValidationError(null);
  }

  async function handleConfirmSuspend(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!suspendingUser) return;

    const trimmedReason = suspendReason.trim();
    if (trimmedReason.length < 5) {
      setSuspendValidationError("Alasan penangguhan minimal 5 karakter.");
      return;
    }

    setActionUserId(suspendingUser.id);
    setSuspendValidationError(null);
    setErrorMessage(null);

    const res = await fetchAdminJson<{ userId: string; isSuspended: boolean; reason: string }>(
      `/api/admin/users/${encodeURIComponent(suspendingUser.id)}/suspend`,
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({ reason: trimmedReason }),
      },
    );
    setActionUserId(null);

    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }

    pushToast(`Akun ${suspendingUser.email || suspendingUser.id} telah ditangguhkan.`, "info");
    closeSuspendForm();
    void loadUsers();
  }

  async function handleUnsuspend(row: AdminUserRow) {
    setActionUserId(row.id);
    setErrorMessage(null);

    const res = await fetchAdminJson<{ userId: string; isSuspended: boolean }>(
      `/api/admin/users/${encodeURIComponent(row.id)}/unsuspend`,
      accessToken,
      { method: "POST" },
    );
    setActionUserId(null);

    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }

    pushToast(`Akun ${row.email || row.id} telah diaktifkan kembali.`, "success");
    void loadUsers();
  }

  const canManageUsers = canInspectAdminProjects(currentUserRole);
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section className="card" aria-labelledby="admin-users-heading">
      <div
        className="card-header"
        style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}
      >
        <div>
          <h2 id="admin-users-heading">Daftar Pengguna</h2>
          <p className="note" style={{ margin: "0.2rem 0 0" }}>
            Cari berdasarkan email atau nama organisasi terkait.
          </p>
        </div>
        <button
          type="button"
          className="btn ghost btn-sm"
          onClick={() => void loadUsers()}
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
        <label htmlFor="admin-users-search" className="sr-only">
          Cari pengguna
        </label>
        <input
          id="admin-users-search"
          type="search"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Cari email atau organisasi..."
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

      {suspendingUser && (
        <form
          onSubmit={handleConfirmSuspend}
          aria-label="Form penangguhan akun pengguna"
          style={{
            padding: "0.85rem 1rem",
            borderRadius: "var(--radius-md)",
            border: "1px solid var(--border)",
            marginBottom: "1rem",
            display: "grid",
            gap: "0.6rem",
          }}
        >
          <div style={{ fontWeight: 600 }}>
            Tangguhkan Akun: {suspendingUser.email || suspendingUser.id}
          </div>
          <div>
            <label
              htmlFor="admin-suspend-reason"
              className="note"
              style={{ display: "block", marginBottom: "0.25rem" }}
            >
              Alasan penangguhan (wajib, minimal 5 karakter)
            </label>
            <textarea
              id="admin-suspend-reason"
              rows={2}
              value={suspendReason}
              onChange={(e) => {
                setSuspendReason(e.target.value);
                if (suspendValidationError) setSuspendValidationError(null);
              }}
              placeholder="Contoh: Pelanggaran ketentuan penggunaan atau permintaan pemilik akun."
              disabled={actionUserId === suspendingUser.id}
              style={{ width: "100%", resize: "vertical" }}
            />
            {suspendValidationError && (
              <p
                role="alert"
                style={{
                  margin: "0.25rem 0 0",
                  color: "var(--errtext)",
                  fontSize: "0.82rem",
                }}
              >
                {suspendValidationError}
              </p>
            )}
          </div>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button
              type="submit"
              className="btn primary btn-sm"
              disabled={actionUserId === suspendingUser.id}
            >
              {actionUserId === suspendingUser.id ? "Memproses..." : "Konfirmasi Suspend"}
            </button>
            <button
              type="button"
              className="btn ghost btn-sm"
              disabled={actionUserId === suspendingUser.id}
              onClick={closeSuspendForm}
            >
              Batal
            </button>
          </div>
        </form>
      )}

      <div style={{ overflowX: "auto", width: "100%" }}>
        <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left" }}>
              <th style={{ padding: "0.6rem 0.75rem" }}>Email</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Status Akun</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Peran Platform</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Organisasi</th>
              <th className="admin-num" style={{ padding: "0.6rem 0.75rem", textAlign: "right" }}>Proyek</th>
              <th className="admin-num" style={{ padding: "0.6rem 0.75rem", textAlign: "right" }}>Simulasi</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Login Terakhir</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Terdaftar</th>
              <th className="admin-num" style={{ padding: "0.6rem 0.75rem", textAlign: "right" }}>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading && !data ? (
              <tr>
                <td colSpan={9} style={{ padding: "1rem 0.75rem", color: "var(--muted)" }}>
                  Memuat daftar pengguna...
                </td>
              </tr>
            ) : data && data.items.length === 0 ? (
              <tr>
                <td colSpan={9} style={{ padding: "1rem 0.75rem", color: "var(--muted)" }}>
                  Tidak ada pengguna yang sesuai dengan filter saat ini.
                </td>
              </tr>
            ) : (
              data?.items.map((row) => {
                const isSelf = row.id === currentUserId;
                const isProtectedOwner =
                  row.platformRole === "platform_owner" && currentUserRole === "platform_admin";
                const canActOnRow = canManageUsers && !isSelf && !isProtectedOwner;
                const isRowBusy = actionUserId === row.id;

                return (
                  <tr key={row.id} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "0.65rem 0.75rem" }}>
                      <div style={{ fontWeight: 600 }}>{row.email || "(Tanpa email)"}</div>
                      <div style={{ marginTop: "0.2rem" }}>
                        <span className={`chip ${row.emailConfirmed ? "chip-viable" : "chip-marginal"}`}>
                          {row.emailConfirmed ? "Terverifikasi" : "Belum verifikasi"}
                        </span>
                      </div>
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem" }}>
                      {row.isSuspended ? (
                        <div>
                          <span
                            className="chip"
                            title={row.suspendedReason ?? undefined}
                            style={{ background: "var(--errbg)", color: "var(--errtext)" }}
                          >
                            Ditangguhkan
                          </span>
                          {row.suspendedReason && (
                            <div
                              className="note"
                              style={{ marginTop: "0.25rem", fontSize: "0.78rem", maxWidth: "220px", wordBreak: "break-word" }}
                            >
                              {row.suspendedReason}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="chip chip-viable">Aktif</span>
                      )}
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem" }}>
                      {row.platformRole ? (
                        <span className="chip chip-viable">{getPlatformRoleLabel(row.platformRole)}</span>
                      ) : (
                        <span className="note">-</span>
                      )}
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem" }}>
                      {row.organizations.length === 0 ? (
                        <span className="note">-</span>
                      ) : (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.25rem" }}>
                          {row.organizations.map((org) => (
                            <span key={org.id} className="chip">
                              {org.name} ({org.role})
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="admin-num tabular-nums" style={{ padding: "0.65rem 0.75rem", textAlign: "right" }}>
                      {numberFormatter.format(row.projectCount)}
                    </td>
                    <td className="admin-num tabular-nums" style={{ padding: "0.65rem 0.75rem", textAlign: "right" }}>
                      {numberFormatter.format(row.simulationCount)}
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem", whiteSpace: "nowrap" }}>
                      {formatAdminDateTime(row.lastSignInAt)}
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem", whiteSpace: "nowrap" }}>
                      {formatAdminDateTime(row.createdAt)}
                    </td>
                    <td className="admin-num tabular-nums" style={{ padding: "0.65rem 0.75rem", textAlign: "right", whiteSpace: "nowrap" }}>
                      {!canManageUsers && !canActOnRow ? (
                        <span className="note">-</span>
                      ) : (
                        <div style={{ display: "inline-flex", gap: "0.4rem", alignItems: "center", justifyContent: "flex-end" }}>
                          {canManageUsers && (
                            <button
                              type="button"
                              className="btn ghost btn-sm"
                              onClick={() => void openUserProjectsModal(row)}
                            >
                              Proyek
                            </button>
                          )}
                          {canActOnRow && (
                            row.isSuspended ? (
                              <button
                                type="button"
                                className="btn ghost btn-sm"
                                disabled={isRowBusy}
                                onClick={() => void handleUnsuspend(row)}
                              >
                                {isRowBusy ? "Memproses..." : "Aktifkan"}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn ghost btn-sm"
                                disabled={isRowBusy}
                                onClick={() => openSuspendForm(row)}
                              >
                                Suspend
                              </button>
                            )
                          )}
                        </div>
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
            Total {numberFormatter.format(data.total)} pengguna. Halaman {data.page} dari {totalPages}.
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

      {projectsModalUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-user-projects-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setProjectsModalUser(null);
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
              maxWidth: "48rem",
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
                <h3 id="admin-user-projects-title" style={{ margin: 0 }}>
                  Proyek Pengguna
                </h3>
                <p className="note" style={{ margin: "0.2rem 0 0" }}>
                  {projectsModalUser.email || projectsModalUser.id}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-icon ghost"
                style={{ minWidth: "44px", minHeight: "44px" }}
                aria-label="Tutup dialog proyek pengguna"
                onClick={() => setProjectsModalUser(null)}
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
              <p className="note">Memuat daftar proyek pengguna...</p>
            ) : !projectsError && userProjects.length === 0 ? (
              <p className="note">Pengguna ini belum memiliki atau terhubung ke proyek mana pun.</p>
            ) : (
              <div style={{ overflowX: "auto", width: "100%" }}>
                <table
                  className="admin-table"
                  style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}
                >
                  <thead>
                    <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left" }}>
                      <th style={{ padding: "0.55rem 0.65rem" }}>Proyek</th>
                      <th style={{ padding: "0.55rem 0.65rem" }}>Akses</th>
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
                    {userProjects.map((project) => (
                      <tr key={project.id} style={{ borderBottom: "1px solid var(--border)" }}>
                        <td style={{ padding: "0.6rem 0.65rem" }}>
                          <div style={{ fontWeight: 600 }}>{project.projectName}</div>
                          {project.organizationName && (
                            <div className="note" style={{ fontSize: "0.75rem", marginTop: "0.15rem" }}>
                              {project.organizationName}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: "0.6rem 0.65rem" }}>
                          <span className="chip">{getProjectAccessRoleLabel(project.accessRole)}</span>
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
