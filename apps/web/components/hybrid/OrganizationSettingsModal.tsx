"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { IconClose, IconTrash, IconUsers } from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth-context";
import { tr, usePreferences } from "@/lib/preferences";
import { getSupabaseClient } from "@/lib/supabase-client";
import type { SupabaseLikeClient } from "@/lib/supabase-hybrid-sync";
import {
  canManageOrganization,
  inviteOrganizationMember,
  listOrganizationMembers,
  removeOrganizationMember,
  updateOrganizationMemberRole,
  type OrganizationInviteRole,
  type OrganizationMemberRow,
  type OrganizationRole,
  type OrganizationWithRole,
} from "@/lib/supabase-organizations";

export interface OrganizationSettingsModalProps {
  open: boolean;
  organization: OrganizationWithRole | null;
  onClose: () => void;
}

export default function OrganizationSettingsModal({
  open,
  organization,
  onClose,
}: OrganizationSettingsModalProps) {
  const { lang } = usePreferences();
  const { pushToast } = useToast();
  const { user, refreshOrganizations } = useAuth();

  const [members, setMembers] = useState<OrganizationMemberRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<OrganizationInviteRole>("engineer");
  const [errorText, setErrorText] = useState<string | null>(null);

  const orgId = organization?.id ?? null;

  const loadMembers = useCallback(async () => {
    const rawClient = getSupabaseClient();
    if (!rawClient || !user || !orgId) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setLoading(true);
    setErrorText(null);
    try {
      const rows = await listOrganizationMembers(client, orgId);
      setMembers(rows);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [orgId, user]);

  useEffect(() => {
    if (!open || !orgId) return;
    void loadMembers();
  }, [open, orgId, loadMembers]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open || !organization || !canManageOrganization(organization.role)) {
    return null;
  }

  const ownerCount = members.filter((m) => m.role === "owner").length;
  const isCurrentUserOwner = organization.role === "owner";

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    if (!organization) return;
    setErrorText(null);

    const rawClient = getSupabaseClient();
    if (!rawClient || !user) return;

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorText(
        tr(
          lang,
          "Enter a valid email address.",
          "Masukkan alamat email yang valid.",
          "有効なメールアドレスを入力してください。",
        ),
      );
      return;
    }

    const client = rawClient as unknown as SupabaseLikeClient;
    setSubmitting(true);
    try {
      const added = await inviteOrganizationMember(client, organization.id, trimmedEmail, inviteRole);
      setMembers((prev) => [...prev, added]);
      setEmail("");
      pushToast(
        tr(
          lang,
          `Invited ${added.invited_email} as ${added.role}.`,
          `Berhasil mengundang ${added.invited_email} sebagai ${added.role}.`,
          `${added.invited_email} を ${added.role} として招待しました。`,
        ),
        "success",
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes("duplicate") || msg.toLowerCase().includes("unique")) {
        setErrorText(
          tr(
            lang,
            "This email is already a member or has a pending invite.",
            "Email ini sudah terdaftar atau sudah diundang ke organisasi ini.",
            "このメールアドレスは既にメンバーまたは招待済みです。",
          ),
        );
      } else {
        setErrorText(msg);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRoleChange(member: OrganizationMemberRow, nextRole: OrganizationRole) {
    if (member.role === "owner" && ownerCount <= 1 && nextRole !== "owner") {
      setErrorText(
        tr(
          lang,
          "An organization must have at least one Owner.",
          "Organisasi wajib memiliki minimal satu Owner.",
          "組織には少なくとも1人のオーナーが必要です。",
        ),
      );
      return;
    }

    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setBusyMemberId(member.id);
    setErrorText(null);
    try {
      const updated = await updateOrganizationMemberRole(client, member.id, nextRole);
      setMembers((prev) => prev.map((m) => (m.id === member.id ? updated : m)));
      await refreshOrganizations();
      pushToast(
        tr(
          lang,
          "Member role updated.",
          "Peran anggota berhasil diperbarui.",
          "メンバーの権限を更新しました。",
        ),
        "success",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyMemberId(null);
    }
  }

  async function handleRemove(member: OrganizationMemberRow) {
    if (member.role === "owner" && ownerCount <= 1) {
      setErrorText(
        tr(
          lang,
          "Cannot remove the only Owner of the organization.",
          "Tidak dapat menghapus satu-satunya Owner organisasi.",
          "組織の唯一のオーナーは削除できません。",
        ),
      );
      return;
    }

    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setBusyMemberId(member.id);
    setErrorText(null);
    try {
      await removeOrganizationMember(client, member.id);
      setMembers((prev) => prev.filter((m) => m.id !== member.id));
      await refreshOrganizations();
      pushToast(
        tr(
          lang,
          `Removed ${member.invited_email} from organization.`,
          `${member.invited_email} telah dikeluarkan dari organisasi.`,
          `${member.invited_email} を組織から削除しました。`,
        ),
        "info",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyMemberId(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="org-settings-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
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
          maxWidth: "38rem",
          width: "100%",
          maxHeight: "90vh",
          overflowY: "auto",
          padding: "1.25rem",
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "6px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "0.75rem",
            marginBottom: "0.75rem",
          }}
        >
          <div>
            <h2
              id="org-settings-modal-title"
              style={{
                margin: 0,
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
              }}
            >
              <IconUsers size={18} />
              <span>{tr(lang, "Organization Members", "Kelola Anggota Organisasi", "組織メンバー管理")}</span>
            </h2>
            <p className="note" style={{ margin: "0.25rem 0 0" }}>
              {organization.name} ({organization.slug})
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-icon ghost"
            style={{ minWidth: "44px", minHeight: "44px" }}
            aria-label={tr(lang, "Close dialog", "Tutup dialog", "ダイアログを閉じる")}
            onClick={onClose}
          >
            <IconClose size={16} />
          </button>
        </div>

        <form onSubmit={(e) => void handleInvite(e)} style={{ marginBottom: "1rem" }}>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "0.5rem",
              alignItems: "flex-end",
            }}
          >
            <div style={{ flex: "1 1 12rem", minWidth: 0 }}>
              <label htmlFor="org-invite-email" style={{ display: "block", marginBottom: "0.25rem" }}>
                {tr(lang, "Invite member by email", "Undang anggota lewat email", "メールアドレスで招待")}
              </label>
              <input
                id="org-invite-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={tr(lang, "engineer@company.com", "engineer@perusahaan.com", "engineer@company.com")}
                style={{ width: "100%", minHeight: "44px" }}
              />
            </div>

            <div>
              <label htmlFor="org-invite-role" style={{ display: "block", marginBottom: "0.25rem" }}>
                {tr(lang, "Role", "Peran", "権限")}
              </label>
              <select
                id="org-invite-role"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as OrganizationInviteRole)}
                style={{ minHeight: "44px" }}
              >
                <option value="admin">{tr(lang, "Admin", "Admin", "管理者")}</option>
                <option value="engineer">{tr(lang, "Engineer", "Engineer", "エンジニア")}</option>
                <option value="viewer">{tr(lang, "Viewer", "Viewer", "閲覧者")}</option>
              </select>
            </div>

            <button
              type="submit"
              className="btn primary"
              disabled={submitting}
              style={{ minHeight: "44px" }}
            >
              {submitting
                ? tr(lang, "Inviting...", "Mengundang...", "招待中...")
                : tr(lang, "Invite Member", "Undang Anggota", "招待する")}
            </button>
          </div>
        </form>

        {errorText && (
          <div className="state bad" role="alert" style={{ marginBottom: "0.75rem", padding: "0.75rem" }}>
            <p style={{ margin: 0 }}>{errorText}</p>
          </div>
        )}

        <div>
          <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.9375rem" }}>
            {tr(lang, "Members List", "Daftar Anggota", "メンバー一覧")}
          </h3>

          {loading ? (
            <p className="note">
              {tr(lang, "Loading members...", "Memuat daftar anggota...", "メンバーを読み込み中...")}
            </p>
          ) : members.length === 0 ? (
            <p className="note" style={{ padding: "0.75rem", background: "var(--surface-subtle)", borderRadius: "4px", margin: 0 }}>
              {tr(
                lang,
                "No members found in this organization.",
                "Belum ada anggota di organisasi ini.",
                "この組織にメンバーがいません。",
              )}
            </p>
          ) : (
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.5rem" }}>
              {members.map((m) => {
                const isPending = m.user_id === null;
                const isBusy = busyMemberId === m.id;
                const isOnlyOwner = m.role === "owner" && ownerCount <= 1;
                const lockedByAdminRule = !isCurrentUserOwner && m.role === "owner";
                const disableActions = isBusy || isOnlyOwner || lockedByAdminRule;

                return (
                  <li
                    key={m.id}
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "0.5rem",
                      padding: "0.625rem 0.75rem",
                      border: "1px solid var(--border)",
                      borderRadius: "4px",
                      background: "var(--surface-subtle)",
                    }}
                  >
                    <div style={{ minWidth: 0, flex: "1 1 12rem" }}>
                      <div style={{ fontWeight: 500, wordBreak: "break-word" }}>{m.invited_email}</div>
                      <div style={{ display: "flex", gap: "0.35rem", marginTop: "0.25rem", flexWrap: "wrap" }}>
                        <span className={isPending ? "chip chip-marginal" : "chip chip-viable"}>
                          {isPending
                            ? tr(lang, "Pending Signup", "Menunggu Daftar", "登録待ち")
                            : tr(lang, "Active", "Aktif", "有効")}
                        </span>
                        {isOnlyOwner && (
                          <span className="note" style={{ fontSize: "0.75rem" }}>
                            {tr(lang, "Primary Owner", "Owner Utama", "主オーナー")}
                          </span>
                        )}
                      </div>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <select
                        aria-label={tr(
                          lang,
                          `Role for ${m.invited_email}`,
                          `Peran untuk ${m.invited_email}`,
                          `${m.invited_email} の権限`,
                        )}
                        value={m.role}
                        disabled={disableActions}
                        onChange={(e) => void handleRoleChange(m, e.target.value as OrganizationRole)}
                        style={{ minHeight: "44px" }}
                      >
                        {(isCurrentUserOwner || m.role === "owner") && (
                          <option value="owner">{tr(lang, "Owner", "Owner", "オーナー")}</option>
                        )}
                        <option value="admin">{tr(lang, "Admin", "Admin", "管理者")}</option>
                        <option value="engineer">{tr(lang, "Engineer", "Engineer", "エンジニア")}</option>
                        <option value="viewer">{tr(lang, "Viewer", "Viewer", "閲覧者")}</option>
                      </select>

                      <button
                        type="button"
                        className="btn btn-sm btn-icon danger-ghost"
                        style={{ minWidth: "44px", minHeight: "44px" }}
                        disabled={disableActions}
                        aria-label={tr(
                          lang,
                          `Remove ${m.invited_email}`,
                          `Keluarkan ${m.invited_email}`,
                          `${m.invited_email} を削除`,
                        )}
                        title={
                          isOnlyOwner
                            ? tr(
                                lang,
                                "Cannot remove the only Owner",
                                "Tidak dapat menghapus satu-satunya Owner",
                                "唯一のオーナーは削除できません",
                              )
                            : tr(lang, "Remove member", "Keluarkan anggota", "メンバーを削除")
                        }
                        onClick={() => void handleRemove(m)}
                      >
                        <IconTrash size={15} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
