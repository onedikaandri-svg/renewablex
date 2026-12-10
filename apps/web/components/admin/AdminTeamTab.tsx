"use client";

import { useCallback, useEffect, useState } from "react";
import { IconPlus, IconRefreshCw, IconTrash } from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { fetchAdminJson, type PlatformRole } from "@/lib/admin-client";
import type {
  PlatformRoleItem,
  RemovePlatformRoleSuccess,
  UpsertPlatformRoleSuccess,
} from "@/lib/admin-roles-service";
import { formatAdminDateTime, getPlatformRoleLabel } from "@/lib/admin-ui-helpers";

interface AdminTeamTabProps {
  accessToken: string;
  currentUserEmail: string;
}

export default function AdminTeamTab({
  accessToken,
  currentUserEmail,
}: AdminTeamTabProps) {
  const { pushToast } = useToast();
  const [items, setItems] = useState<PlatformRoleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [emailInput, setEmailInput] = useState("");
  const [roleInput, setRoleInput] = useState<PlatformRole>("platform_support");

  const loadRoles = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    const res = await fetchAdminJson<{ items: PlatformRoleItem[] }>(
      "/api/admin/roles",
      accessToken,
    );
    if (!res.ok) {
      setErrorMessage(res.message);
      setLoading(false);
      return;
    }
    setItems(res.data.items);
    setLoading(false);
  }, [accessToken]);

  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);

  async function handleUpsertSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmedEmail = emailInput.trim();
    if (!trimmedEmail) return;

    setSubmitting(true);
    setErrorMessage(null);
    const res = await fetchAdminJson<UpsertPlatformRoleSuccess>(
      "/api/admin/roles",
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({ email: trimmedEmail, role: roleInput }),
      },
    );
    setSubmitting(false);

    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }

    pushToast(
      `Peran ${getPlatformRoleLabel(res.data.role)} disimpan untuk ${res.data.email}.`,
      "success",
    );
    setEmailInput("");
    void loadRoles();
  }

  async function handleDeleteRole(userId: string) {
    setDeletingUserId(userId);
    setErrorMessage(null);
    const res = await fetchAdminJson<RemovePlatformRoleSuccess>(
      `/api/admin/roles/${encodeURIComponent(userId)}`,
      accessToken,
      { method: "DELETE" },
    );
    setDeletingUserId(null);
    setConfirmDeleteUserId(null);

    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }

    pushToast(`Peran admin untuk ${res.data.email} telah dicabut.`, "info");
    void loadRoles();
  }

  const normalizedCurrentEmail = currentUserEmail.trim().toLowerCase();

  return (
    <section className="card" aria-labelledby="admin-team-heading">
      <div
        className="card-header"
        style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}
      >
        <div>
          <h2 id="admin-team-heading">Tim Admin Platform</h2>
          <p className="note" style={{ margin: "0.2rem 0 0" }}>
            Kelola hak akses admin internal. Pengguna harus sudah terdaftar di Supabase Auth.
          </p>
        </div>
        <button
          type="button"
          className="btn ghost btn-sm"
          onClick={() => void loadRoles()}
          disabled={loading}
        >
          <IconRefreshCw size={14} />
          <span>{loading ? "Memuat..." : "Muat Ulang"}</span>
        </button>
      </div>

      <form
        onSubmit={(e) => void handleUpsertSubmit(e)}
        style={{
          display: "flex",
          gap: "0.5rem",
          flexWrap: "wrap",
          alignItems: "flex-end",
          padding: "0.85rem",
          borderRadius: "var(--radius-md)",
          background: "var(--surface-subtle)",
          border: "1px solid var(--border)",
          marginBottom: "1rem",
        }}
      >
        <div style={{ flex: "1 1 220px", minWidth: 0 }}>
          <label htmlFor="admin-team-email" style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.25rem" }}>
            Email Pengguna
          </label>
          <input
            id="admin-team-email"
            type="email"
            required
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="nama@perusahaan.com"
            style={{ width: "100%" }}
          />
        </div>

        <div style={{ flex: "0 1 200px", minWidth: "160px" }}>
          <label htmlFor="admin-team-role" style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.25rem" }}>
            Peran Platform
          </label>
          <select
            id="admin-team-role"
            value={roleInput}
            onChange={(e) => setRoleInput(e.target.value as PlatformRole)}
            style={{ width: "100%" }}
          >
            <option value="platform_support">Support Platform</option>
            <option value="platform_admin">Admin Platform</option>
            <option value="platform_owner">Owner Platform</option>
          </select>
        </div>

        <button type="submit" className="btn primary btn-sm" disabled={submitting}>
          <IconPlus size={14} />
          <span>{submitting ? "Menyimpan..." : "Simpan Peran"}</span>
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
              <th style={{ padding: "0.6rem 0.75rem" }}>Email</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Peran</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Diberikan Oleh</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Diperbarui</th>
              <th className="admin-num" style={{ padding: "0.6rem 0.75rem", textAlign: "right" }}>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: "1rem 0.75rem", color: "var(--muted)" }}>
                  Memuat daftar tim admin...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: "1rem 0.75rem", color: "var(--muted)" }}>
                  Belum ada peran admin yang tersimpan di database.
                </td>
              </tr>
            ) : (
              items.map((item) => {
                const isSelf = item.email.toLowerCase() === normalizedCurrentEmail;
                const isConfirming = confirmDeleteUserId === item.userId;
                const isDeleting = deletingUserId === item.userId;
                return (
                  <tr key={item.userId} style={{ borderBottom: "1px solid var(--border)" }}>
                    <td style={{ padding: "0.65rem 0.75rem" }}>
                      <div style={{ fontWeight: 600 }}>{item.email}</div>
                      <div style={{ display: "flex", gap: "0.25rem", flexWrap: "wrap", marginTop: "0.2rem" }}>
                        {isSelf && <span className="chip">Anda</span>}
                        {item.isRootOwner && <span className="chip chip-viable">Root Owner</span>}
                      </div>
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem" }}>
                      <span className="chip">{getPlatformRoleLabel(item.role)}</span>
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem" }}>
                      {item.grantedBy ?? <span className="note">-</span>}
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem", whiteSpace: "nowrap" }}>
                      {formatAdminDateTime(item.updatedAt)}
                    </td>
                    <td className="admin-num" style={{ padding: "0.65rem 0.75rem", textAlign: "right", whiteSpace: "nowrap" }}>
                      {item.isRootOwner ? (
                        <span className="note" style={{ fontSize: "0.75rem" }}>
                          Dilindungi konfigurasi
                        </span>
                      ) : isConfirming ? (
                        <div style={{ display: "inline-flex", gap: "0.35rem" }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ background: "var(--errbg)", color: "var(--errtext)", borderColor: "var(--errtext)" }}
                            disabled={isDeleting}
                            onClick={() => void handleDeleteRole(item.userId)}
                          >
                            {isDeleting ? "Menghapus..." : "Konfirmasi"}
                          </button>
                          <button
                            type="button"
                            className="btn ghost btn-sm"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteUserId(null)}
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn ghost btn-sm"
                          onClick={() => setConfirmDeleteUserId(item.userId)}
                        >
                          <IconTrash size={14} />
                          <span>Hapus</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
