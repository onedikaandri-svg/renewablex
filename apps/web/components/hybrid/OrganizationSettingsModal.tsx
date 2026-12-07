"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { IconClose, IconCopy, IconLink, IconTrash, IconUser } from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth-context";
import { tr, usePreferences } from "@/lib/preferences";
import { getSupabaseClient } from "@/lib/supabase-client";
import type { SupabaseLikeClient } from "@/lib/supabase-hybrid-sync";
import {
  canManageOrganization,
  inviteOrganizationMember,
  listOrganizationMembers,
  PERSONAL_WORKSPACE_ID,
  removeOrganizationMember,
  updateOrganizationMemberRole,
  type OrganizationInviteRole,
  type OrganizationMemberRow,
  type OrganizationRole,
  type OrganizationWithRole,
} from "@/lib/supabase-organizations";
import {
  createOrganizationInviteLink,
  getOrganizationProfile,
  leaveOrganization,
  listOrganizationInviteLinks,
  revokeOrganizationInviteLink,
  transferOrganizationOwnership,
  upsertOrganizationProfile,
  validateOrganizationLogoDataUrl,
  type OrganizationInviteLinkRow,
} from "@/lib/supabase-sharing-profile";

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
  const { user, refreshOrganizations, setActiveWorkspaceId } = useAuth();

  const [tab, setTab] = useState<"members" | "profile" | "governance">("members");
  const [members, setMembers] = useState<OrganizationMemberRow[]>([]);
  const [inviteLinks, setInviteLinks] = useState<OrganizationInviteLinkRow[]>([]);
  const [inviteLinkRole, setInviteLinkRole] = useState<OrganizationInviteRole>("engineer");
  const [creatingLink, setCreatingLink] = useState(false);

  const [legalName, setLegalName] = useState("");
  const [address, setAddress] = useState("");
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [preparedBy, setPreparedBy] = useState("");
  const [footerNote, setFooterNote] = useState("");
  const [defaultCurrency, setDefaultCurrency] = useState<"IDR" | "USD" | "JPY">("IDR");
  const [savingProfile, setSavingProfile] = useState(false);

  const [transferTargetId, setTransferTargetId] = useState("");
  const [governanceBusy, setGovernanceBusy] = useState(false);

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
      const [rows, linkRows, prof] = await Promise.all([
        listOrganizationMembers(client, orgId),
        listOrganizationInviteLinks(client, orgId).catch(() => []),
        getOrganizationProfile(client, orgId).catch(() => null),
      ]);
      setMembers(rows);
      setInviteLinks(linkRows);
      if (prof) {
        setLegalName(prof.legal_name ?? "");
        setAddress(prof.address ?? "");
        setLogoDataUrl(validateOrganizationLogoDataUrl(prof.logo_storage_path));
        setPreparedBy(prof.default_prepared_by ?? "");
        setFooterNote(prof.default_footer_note ?? "");
        setDefaultCurrency(prof.default_currency_code ?? "IDR");
      } else {
        setLegalName("");
        setAddress("");
        setLogoDataUrl(null);
        setPreparedBy("");
        setFooterNote("");
        setDefaultCurrency("IDR");
      }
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
    async function handleCreateInviteLink() {
    if (!organization) return;
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setCreatingLink(true);
    setErrorText(null);
    try {
      const created = await createOrganizationInviteLink(client, organization.id, inviteLinkRole, 7, null);
      setInviteLinks((prev) => [created, ...prev]);
      pushToast(
        tr(lang, "Invite link created (valid 7 days).", "Tautan undangan dibuat (berlaku 7 hari).", "招待リンクを作成しました (7日間有効)。"),
        "success",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setCreatingLink(false);
    }
  }

  async function handleCopyInviteLink(token: string) {
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/join?token=${encodeURIComponent(token)}`
        : `/join?token=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(url);
      pushToast(
        tr(lang, "Invite link copied to clipboard.", "Tautan undangan disalin.", "招待リンクをコピーしました。"),
        "success",
      );
    } catch {
      pushToast(url, "info");
    }
  }

  async function handleRevokeInviteLink(linkId: string) {
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    try {
      await revokeOrganizationInviteLink(client, linkId);
      setInviteLinks((prev) =>
        prev.map((l) => (l.id === linkId ? { ...l, revoked_at: new Date().toISOString() } : l)),
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!organization) return;
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setSavingProfile(true);
    setErrorText(null);
    try {
      await upsertOrganizationProfile(client, organization.id, {
        legal_name: legalName,
        address,
        logo_storage_path: logoDataUrl,
        default_prepared_by: preparedBy,
        default_footer_note: footerNote,
        default_currency_code: defaultCurrency,
      });
      pushToast(
        tr(lang, "Organization profile saved.", "Profil organisasi disimpan.", "組織プロフィールを保存しました。"),
        "success",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleTransferOwnership() {
    if (!organization || !transferTargetId) return;
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setGovernanceBusy(true);
    setErrorText(null);
    try {
      await transferOrganizationOwnership(client, organization.id, transferTargetId);
      await refreshOrganizations();
      await loadMembers();
      setTransferTargetId("");
      pushToast(
        tr(lang, "Ownership transferred.", "Kepemilikan organisasi dialihkan.", "所有権を移譲しました。"),
        "success",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setGovernanceBusy(false);
    }
  }

  async function handleLeaveOrganization() {
    if (!organization) return;
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setGovernanceBusy(true);
    setErrorText(null);
    try {
      await leaveOrganization(client, organization.id);
      setActiveWorkspaceId(PERSONAL_WORKSPACE_ID);
      await refreshOrganizations();
      onClose();
      pushToast(
        tr(lang, "You left the organization.", "Anda telah keluar dari organisasi.", "組織を退出しました。"),
        "info",
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("LAST_OWNER_CANNOT_LEAVE")) {
        setErrorText(
          tr(
            lang,
            "You are the only Owner. Transfer ownership to another active member before leaving.",
            "Anda adalah satu-satunya Owner. Alihkan kepemilikan ke anggota aktif lain terlebih dahulu sebelum keluar.",
            "唯一のオーナーのため退出できません。先に別の有効メンバーへ所有権を移譲してください。",
          ),
        );
      } else {
        setErrorText(msg);
      }
    } finally {
      setGovernanceBusy(false);
    }
  }

  function handleLogoFileSelect(file: File | undefined) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setErrorText(
        tr(
          lang,
          "Please select a PNG, JPG, or WebP image.",
          "Pilih gambar berformat PNG, JPG, atau WebP.",
          "PNG、JPG、またはWebP画像を選択してください。",
        ),
      );
      return;
    }
    if (file.size > 120 * 1024) {
      setErrorText(
        tr(
          lang,
          "Logo image must be 120 KB or smaller.",
          "Ukuran gambar logo maksimal 120 KB.",
          "ロゴ画像は120KB以下にしてください。",
        ),
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? validateOrganizationLogoDataUrl(reader.result) : null;
      if (!result) {
        setErrorText(
          tr(
            lang,
            "Invalid image format or size.",
            "Format atau ukuran gambar tidak valid.",
            "画像形式またはサイズが無効です。",
          ),
        );
        return;
      }
      setErrorText(null);
      setLogoDataUrl(result);
    };
    reader.readAsDataURL(file);
  }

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

  async function handleCreateInviteLink() {
    if (!organization) return;
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setCreatingLink(true);
    setErrorText(null);
    try {
      const created = await createOrganizationInviteLink(client, organization.id, inviteLinkRole, 7, null);
      setInviteLinks((prev) => [created, ...prev]);
      pushToast(
        tr(lang, "Invite link created (valid 7 days).", "Tautan undangan dibuat (berlaku 7 hari).", "招待リンクを作成しました (7日間有効)。"),
        "success",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setCreatingLink(false);
    }
  }

  async function handleCopyInviteLink(token: string) {
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/join?token=${encodeURIComponent(token)}`
        : `/join?token=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(url);
      pushToast(
        tr(lang, "Invite link copied to clipboard.", "Tautan undangan disalin.", "招待リンクをコピーしました。"),
        "success",
      );
    } catch {
      pushToast(url, "info");
    }
  }

  async function handleRevokeInviteLink(linkId: string) {
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    try {
      await revokeOrganizationInviteLink(client, linkId);
      setInviteLinks((prev) =>
        prev.map((l) => (l.id === linkId ? { ...l, revoked_at: new Date().toISOString() } : l)),
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!organization) return;
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setSavingProfile(true);
    setErrorText(null);
    try {
      await upsertOrganizationProfile(client, organization.id, {
        legal_name: legalName,
        address,
        logo_storage_path: logoDataUrl,
        default_prepared_by: preparedBy,
        default_footer_note: footerNote,
        default_currency_code: defaultCurrency,
      });
      pushToast(
        tr(lang, "Organization profile saved.", "Profil organisasi disimpan.", "組織プロフィールを保存しました。"),
        "success",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleTransferOwnership() {
    if (!organization || !transferTargetId) return;
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setGovernanceBusy(true);
    setErrorText(null);
    try {
      await transferOrganizationOwnership(client, organization.id, transferTargetId);
      await refreshOrganizations();
      await loadMembers();
      setTransferTargetId("");
      pushToast(
        tr(lang, "Ownership transferred.", "Kepemilikan organisasi dialihkan.", "所有権を移譲しました。"),
        "success",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setGovernanceBusy(false);
    }
  }

  async function handleLeaveOrganization() {
    if (!organization) return;
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setGovernanceBusy(true);
    setErrorText(null);
    try {
      await leaveOrganization(client, organization.id);
      setActiveWorkspaceId(PERSONAL_WORKSPACE_ID);
      await refreshOrganizations();
      onClose();
      pushToast(
        tr(lang, "You left the organization.", "Anda telah keluar dari organisasi.", "組織を退出しました。"),
        "info",
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("LAST_OWNER_CANNOT_LEAVE")) {
        setErrorText(
          tr(
            lang,
            "You are the only Owner. Transfer ownership to another active member before leaving.",
            "Anda adalah satu-satunya Owner. Alihkan kepemilikan ke anggota aktif lain terlebih dahulu sebelum keluar.",
            "唯一のオーナーのため退出できません。先に別の有効メンバーへ所有権を移譲してください。",
          ),
        );
      } else {
        setErrorText(msg);
      }
    } finally {
      setGovernanceBusy(false);
    }
  }

  function handleLogoFileSelect(file: File | undefined) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setErrorText(
        tr(
          lang,
          "Please select a PNG, JPG, or WebP image.",
          "Pilih gambar berformat PNG, JPG, atau WebP.",
          "PNG、JPG、またはWebP画像を選択してください。",
        ),
      );
      return;
    }
    if (file.size > 120 * 1024) {
      setErrorText(
        tr(
          lang,
          "Logo image must be 120 KB or smaller.",
          "Ukuran gambar logo maksimal 120 KB.",
          "ロゴ画像は120KB以下にしてください。",
        ),
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? validateOrganizationLogoDataUrl(reader.result) : null;
      if (!result) {
        setErrorText(
          tr(
            lang,
            "Invalid image format or size.",
            "Format atau ukuran gambar tidak valid.",
            "画像形式またはサイズが無効です。",
          ),
        );
        return;
      }
      setErrorText(null);
      setLogoDataUrl(result);
    };
    reader.readAsDataURL(file);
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
              <IconUser size={18} />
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

        <div role="tablist" aria-label={tr(lang, "Organization settings tabs", "Tab pengaturan organisasi", "組織設定タブ")} className="seg" style={{ marginBottom: "1rem", flexWrap: "wrap" }}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "members"}
            className={tab === "members" ? "btn btn-sm primary" : "btn btn-sm ghost"}
            style={{ minHeight: "44px" }}
            onClick={() => setTab("members")}
          >
            {tr(lang, "Members & Links", "Anggota & Tautan", "メンバー・招待リンク")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "profile"}
            className={tab === "profile" ? "btn btn-sm primary" : "btn btn-sm ghost"}
            style={{ minHeight: "44px" }}
            onClick={() => setTab("profile")}
          >
            {tr(lang, "Profile & Branding", "Profil & Branding", "プロフィール")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "governance"}
            className={tab === "governance" ? "btn btn-sm primary" : "btn btn-sm ghost"}
            style={{ minHeight: "44px" }}
            onClick={() => setTab("governance")}
          >
            {tr(lang, "Governance", "Tata Kelola", "ガバナンス")}
          </button>
        </div>

        {tab === "members" && (
          <>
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

                async function handleCreateInviteLink() {
    if (!organization) return;
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setCreatingLink(true);
    setErrorText(null);
    try {
      const created = await createOrganizationInviteLink(client, organization.id, inviteLinkRole, 7, null);
      setInviteLinks((prev) => [created, ...prev]);
      pushToast(
        tr(lang, "Invite link created (valid 7 days).", "Tautan undangan dibuat (berlaku 7 hari).", "招待リンクを作成しました (7日間有効)。"),
        "success",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setCreatingLink(false);
    }
  }

  async function handleCopyInviteLink(token: string) {
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/join?token=${encodeURIComponent(token)}`
        : `/join?token=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(url);
      pushToast(
        tr(lang, "Invite link copied to clipboard.", "Tautan undangan disalin.", "招待リンクをコピーしました。"),
        "success",
      );
    } catch {
      pushToast(url, "info");
    }
  }

  async function handleRevokeInviteLink(linkId: string) {
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    try {
      await revokeOrganizationInviteLink(client, linkId);
      setInviteLinks((prev) =>
        prev.map((l) => (l.id === linkId ? { ...l, revoked_at: new Date().toISOString() } : l)),
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!organization) return;
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setSavingProfile(true);
    setErrorText(null);
    try {
      await upsertOrganizationProfile(client, organization.id, {
        legal_name: legalName,
        address,
        logo_storage_path: logoDataUrl,
        default_prepared_by: preparedBy,
        default_footer_note: footerNote,
        default_currency_code: defaultCurrency,
      });
      pushToast(
        tr(lang, "Organization profile saved.", "Profil organisasi disimpan.", "組織プロフィールを保存しました。"),
        "success",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleTransferOwnership() {
    if (!organization || !transferTargetId) return;
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setGovernanceBusy(true);
    setErrorText(null);
    try {
      await transferOrganizationOwnership(client, organization.id, transferTargetId);
      await refreshOrganizations();
      await loadMembers();
      setTransferTargetId("");
      pushToast(
        tr(lang, "Ownership transferred.", "Kepemilikan organisasi dialihkan.", "所有権を移譲しました。"),
        "success",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setGovernanceBusy(false);
    }
  }

  async function handleLeaveOrganization() {
    if (!organization) return;
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setGovernanceBusy(true);
    setErrorText(null);
    try {
      await leaveOrganization(client, organization.id);
      setActiveWorkspaceId(PERSONAL_WORKSPACE_ID);
      await refreshOrganizations();
      onClose();
      pushToast(
        tr(lang, "You left the organization.", "Anda telah keluar dari organisasi.", "組織を退出しました。"),
        "info",
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("LAST_OWNER_CANNOT_LEAVE")) {
        setErrorText(
          tr(
            lang,
            "You are the only Owner. Transfer ownership to another active member before leaving.",
            "Anda adalah satu-satunya Owner. Alihkan kepemilikan ke anggota aktif lain terlebih dahulu sebelum keluar.",
            "唯一のオーナーのため退出できません。先に別の有効メンバーへ所有権を移譲してください。",
          ),
        );
      } else {
        setErrorText(msg);
      }
    } finally {
      setGovernanceBusy(false);
    }
  }

  function handleLogoFileSelect(file: File | undefined) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setErrorText(
        tr(
          lang,
          "Please select a PNG, JPG, or WebP image.",
          "Pilih gambar berformat PNG, JPG, atau WebP.",
          "PNG、JPG、またはWebP画像を選択してください。",
        ),
      );
      return;
    }
    if (file.size > 120 * 1024) {
      setErrorText(
        tr(
          lang,
          "Logo image must be 120 KB or smaller.",
          "Ukuran gambar logo maksimal 120 KB.",
          "ロゴ画像は120KB以下にしてください。",
        ),
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? validateOrganizationLogoDataUrl(reader.result) : null;
      if (!result) {
        setErrorText(
          tr(
            lang,
            "Invalid image format or size.",
            "Format atau ukuran gambar tidak valid.",
            "画像形式またはサイズが無効です。",
          ),
        );
        return;
      }
      setErrorText(null);
      setLogoDataUrl(result);
    };
    reader.readAsDataURL(file);
  }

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

        <div style={{ marginTop: "1.25rem", paddingTop: "1rem", borderTop: "1px solid var(--border)" }}>
          <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.9375rem", display: "flex", alignItems: "center", gap: "0.4rem" }}>
            <IconLink size={15} />
            <span>{tr(lang, "Invite Links (7 Days)", "Tautan Undangan (Berlaku 7 Hari)", "招待リンク (7日間有効)")}</span>
          </h3>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center", marginBottom: "0.75rem" }}>
            <select
              aria-label={tr(lang, "Invite link role", "Peran tautan undangan", "招待リンクの権限")}
              value={inviteLinkRole}
              onChange={(e) => setInviteLinkRole(e.target.value as OrganizationInviteRole)}
              style={{ minHeight: "44px" }}
            >
              <option value="admin">{tr(lang, "Admin", "Admin", "管理者")}</option>
              <option value="engineer">{tr(lang, "Engineer", "Engineer", "エンジニア")}</option>
              <option value="viewer">{tr(lang, "Viewer", "Viewer", "閲覧者")}</option>
            </select>
            <button
              type="button"
              className="btn btn-sm ghost"
              disabled={creatingLink}
              style={{ minHeight: "44px" }}
              onClick={() => void handleCreateInviteLink()}
            >
              {creatingLink
                ? tr(lang, "Creating...", "Membuat...", "作成中...")
                : tr(lang, "Generate Invite Link", "Buat Tautan Undangan", "招待リンクを生成")}
            </button>
          </div>
          {inviteLinks.length > 0 && (
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.45rem" }}>
              {inviteLinks.map((link) => {
                const revoked = Boolean(link.revoked_at);
                function handleLogoFileSelect(file: File | undefined) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setErrorText(
        tr(
          lang,
          "Please select a PNG, JPG, or WebP image.",
          "Pilih gambar berformat PNG, JPG, atau WebP.",
          "PNG、JPG、またはWebP画像を選択してください。",
        ),
      );
      return;
    }
    if (file.size > 120 * 1024) {
      setErrorText(
        tr(
          lang,
          "Logo image must be 120 KB or smaller.",
          "Ukuran gambar logo maksimal 120 KB.",
          "ロゴ画像は120KB以下にしてください。",
        ),
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? validateOrganizationLogoDataUrl(reader.result) : null;
      if (!result) {
        setErrorText(
          tr(
            lang,
            "Invalid image format or size.",
            "Format atau ukuran gambar tidak valid.",
            "画像形式またはサイズが無効です。",
          ),
        );
        return;
      }
      setErrorText(null);
      setLogoDataUrl(result);
    };
    reader.readAsDataURL(file);
  }

  return (
                  <li
                    key={link.id}
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "0.5rem",
                      padding: "0.5rem 0.75rem",
                      border: "1px solid var(--border)",
                      borderRadius: "4px",
                      background: "var(--surface-subtle)",
                    }}
                  >
                    <div>
                      <span className="chip">{link.role}</span>{" "}
                      <span className={revoked ? "chip chip-marginal" : "chip chip-viable"}>
                        {revoked ? tr(lang, "Revoked", "Dicabut", "無効") : tr(lang, "Active", "Aktif", "有効")}
                      </span>
                      <span className="note tabular-nums" style={{ marginLeft: "0.4rem", fontSize: "0.75rem" }}>
                        {tr(lang, "Uses", "Dipakai", "利用回数")}: {link.use_count}
                      </span>
                    </div>
                    {!revoked && (
                      <div className="actions-inline">
                        <button type="button" className="btn btn-sm ghost" style={{ minHeight: "44px" }} onClick={() => void handleCopyInviteLink(link.token)}>
                          <IconCopy size={14} />
                          {tr(lang, "Copy", "Salin", "コピー")}
                        </button>
                        <button type="button" className="btn btn-sm btn-icon danger-ghost" style={{ minWidth: "44px", minHeight: "44px" }} aria-label={tr(lang, "Revoke invite link", "Cabut tautan undangan", "招待リンクを無効化")} onClick={() => void handleRevokeInviteLink(link.id)}>
                          <IconTrash size={14} />
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
          </>
        )}

        {tab === "profile" && (
          <form onSubmit={(e) => void handleSaveProfile(e)} style={{ display: "grid", gap: "0.75rem" }}>
            {errorText && (
              <div className="state bad" role="alert" style={{ padding: "0.75rem" }}>
                <p style={{ margin: 0 }}>{errorText}</p>
              </div>
            )}
            <div>
              <label htmlFor="org-profile-legal-name" style={{ display: "block", marginBottom: "0.25rem" }}>
                {tr(lang, "Legal Company Name", "Nama Resmi Perusahaan", "法人名")}
              </label>
              <input id="org-profile-legal-name" type="text" maxLength={160} value={legalName} onChange={(e) => setLegalName(e.target.value)} style={{ width: "100%", minHeight: "44px" }} />
            </div>
            <div>
              <label htmlFor="org-profile-logo" style={{ display: "block", marginBottom: "0.25rem" }}>
                {tr(lang, "Company Logo (PDF Report Header)", "Logo Perusahaan (Kop Laporan PDF)", "会社ロゴ (PDFレポート用)")}
              </label>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.6rem" }}>
                <input
                  id="org-profile-logo"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    handleLogoFileSelect(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                {logoDataUrl && (
                  <>
                    <img
                      src={logoDataUrl}
                      alt={legalName || organization.name}
                      style={{ maxHeight: "40px", maxWidth: "140px", objectFit: "contain", border: "1px solid var(--border)", borderRadius: "4px", padding: "2px", background: "#fff" }}
                    />
                    <button
                      type="button"
                      className="btn btn-sm danger-ghost"
                      style={{ minHeight: "36px" }}
                      onClick={() => setLogoDataUrl(null)}
                    >
                      {tr(lang, "Remove Logo", "Hapus Logo", "ロゴを削除")}
                    </button>
                  </>
                )}
              </div>
              <p className="note" style={{ margin: "0.25rem 0 0", fontSize: "0.75rem" }}>
                {tr(lang, "PNG, JPG, or WebP up to 120 KB.", "PNG, JPG, atau WebP maksimal 120 KB.", "PNG・JPG・WebP (最大120KB)")}
              </p>
            </div>
            <div>
              <label htmlFor="org-profile-address" style={{ display: "block", marginBottom: "0.25rem" }}>
                {tr(lang, "Office Address", "Alamat Kantor", "所在地")}
              </label>
              <textarea id="org-profile-address" rows={2} maxLength={500} value={address} onChange={(e) => setAddress(e.target.value)} style={{ width: "100%" }} />
            </div>
            <div>
              <label htmlFor="org-profile-prepared-by" style={{ display: "block", marginBottom: "0.25rem" }}>
                {tr(lang, "Default Report Signer", "Penanda Tangan Default Laporan", "レポート作成者名")}
              </label>
              <input id="org-profile-prepared-by" type="text" maxLength={120} value={preparedBy} onChange={(e) => setPreparedBy(e.target.value)} style={{ width: "100%", minHeight: "44px" }} />
            </div>
            <div>
              <label htmlFor="org-profile-footer" style={{ display: "block", marginBottom: "0.25rem" }}>
                {tr(lang, "Default Report Footer Note", "Catatan Kaki Laporan Default", "レポートフッター注記")}
              </label>
              <input id="org-profile-footer" type="text" maxLength={500} value={footerNote} onChange={(e) => setFooterNote(e.target.value)} style={{ width: "100%", minHeight: "44px" }} />
            </div>
            <div>
              <label htmlFor="org-profile-currency" style={{ display: "block", marginBottom: "0.25rem" }}>
                {tr(lang, "Default Currency", "Mata Uang Default", "既定通貨")}
              </label>
              <select id="org-profile-currency" value={defaultCurrency} onChange={(e) => setDefaultCurrency(e.target.value as "IDR" | "USD" | "JPY")} style={{ minHeight: "44px" }}>
                <option value="IDR">IDR</option>
                <option value="USD">USD</option>
                <option value="JPY">JPY</option>
              </select>
            </div>
            <div className="actions-inline" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="btn primary" disabled={savingProfile} style={{ minHeight: "44px" }}>
                {savingProfile ? tr(lang, "Saving...", "Menyimpan...", "保存中...") : tr(lang, "Save Profile", "Simpan Profil", "プロフィールを保存")}
              </button>
            </div>
          </form>
        )}

        {tab === "governance" && (
          <div style={{ display: "grid", gap: "1rem" }}>
            {errorText && (
              <div className="state bad" role="alert" style={{ padding: "0.75rem" }}>
                <p style={{ margin: 0 }}>{errorText}</p>
              </div>
            )}
            {isCurrentUserOwner && (
              <div style={{ padding: "0.75rem", border: "1px solid var(--border)", borderRadius: "6px", background: "var(--surface-subtle)" }}>
                <h3 style={{ margin: "0 0 0.4rem", fontSize: "0.9375rem" }}>
                  {tr(lang, "Transfer Ownership", "Alihkan Kepemilikan (Owner)", "所有権の移譲")}
                </h3>
                <p className="note" style={{ margin: "0 0 0.6rem" }}>
                  {tr(
                    lang,
                    "Promote another active member to Owner. Your role will become Admin.",
                    "Pilih anggota aktif lain untuk menjadi Owner baru. Peran Anda akan berubah menjadi Admin.",
                    "他の有効メンバーにオーナー権限を移譲します。現在のオーナーは管理者に変更されます。",
                  )}
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                  <select
                    aria-label={tr(lang, "Select new owner", "Pilih Owner baru", "新しいオーナーを選択")}
                    value={transferTargetId}
                    onChange={(e) => setTransferTargetId(e.target.value)}
                    style={{ minHeight: "44px", flex: "1 1 12rem" }}
                  >
                    <option value="">{tr(lang, "Select active member...", "Pilih anggota aktif...", "メンバーを選択...")}</option>
                    {members
                      .filter((m) => m.user_id && m.user_id !== user?.id)
                      .map((m) => (
                        <option key={m.id} value={m.user_id ?? ""}>
                          {m.invited_email} ({m.role})
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    className="btn ghost"
                    disabled={governanceBusy || !transferTargetId}
                    style={{ minHeight: "44px" }}
                    onClick={() => void handleTransferOwnership()}
                  >
                    {tr(lang, "Transfer Owner", "Alihkan Owner", "移譲する")}
                  </button>
                </div>
              </div>
            )}

            <div style={{ padding: "0.75rem", border: "1px solid var(--border)", borderRadius: "6px", background: "var(--surface-subtle)" }}>
              <h3 style={{ margin: "0 0 0.4rem", fontSize: "0.9375rem" }}>
                {tr(lang, "Leave Organization", "Keluar dari Organisasi", "組織から退出")}
              </h3>
              <p className="note" style={{ margin: "0 0 0.6rem" }}>
                {tr(
                  lang,
                  "Remove yourself from this organization workspace.",
                  "Hapus keanggotaan Anda dari workspace organisasi ini.",
                  "この組織ワークスペースから退出します。",
                )}
              </p>
              <button
                type="button"
                className="btn danger-ghost"
                disabled={governanceBusy}
                style={{ minHeight: "44px" }}
                onClick={() => void handleLeaveOrganization()}
              >
                {tr(lang, "Leave Organization", "Keluar Organisasi", "組織を退出")}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
