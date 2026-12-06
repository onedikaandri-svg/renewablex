"use client";

import { useEffect, useState, type FormEvent } from "react";
import { IconClose, IconPlus, IconSliders, IconUsers } from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth-context";
import { tr, usePreferences } from "@/lib/preferences";
import { getSupabaseClient } from "@/lib/supabase-client";
import type { SupabaseLikeClient } from "@/lib/supabase-hybrid-sync";
import {
  canManageOrganization,
  createOrganization,
  normalizeOrganizationSlug,
  PERSONAL_WORKSPACE_ID,
  validateOrganizationSlug,
  type OrganizationRole,
} from "@/lib/supabase-organizations";

function roleBadgeLabel(role: OrganizationRole, lang: "en" | "id" | "ja"): string {
  switch (role) {
    case "owner":
      return tr(lang, "Owner", "Owner", "オーナー");
    case "admin":
      return tr(lang, "Admin", "Admin", "管理者");
    case "engineer":
      return tr(lang, "Engineer", "Engineer", "エンジニア");
    case "viewer":
      return tr(lang, "Viewer", "Viewer", "閲覧者");
  }
}

export default function WorkspaceSwitcher({
  onWorkspaceChanged,
  onOpenSettings,
}: {
  onWorkspaceChanged?: () => void;
  onOpenSettings?: () => void;
}) {
  const { lang } = usePreferences();
  const { pushToast } = useToast();
  const {
    configured,
    authReady,
    user,
    organizations,
    activeWorkspaceId,
    setActiveWorkspaceId,
    refreshOrganizations,
  } = useAuth();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [orgName, setOrgName] = useState("");
  const [orgSlug, setOrgSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!showCreateModal) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setShowCreateModal(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showCreateModal]);

  if (!configured || !authReady || !user) {
    return null;
  }

  const activeOrg =
    activeWorkspaceId === PERSONAL_WORKSPACE_ID
      ? null
      : organizations.find((o) => o.id === activeWorkspaceId) ?? null;

  const slugCheck = validateOrganizationSlug(orgSlug);
  const showSlugInlineError = (orgSlug.length > 0 || orgName.trim().length > 0) && !slugCheck.valid;

  function getSlugValidationText(): string {
    switch (slugCheck.reason) {
      case "empty":
      case "too_short":
        return tr(
          lang,
          "Slug must be at least 2 characters (lowercase letters, numbers, hyphens).",
          "Slug minimal 2 karakter (huruf kecil, angka, tanda hubung).",
          "スラッグは2文字以上（半角英小文字、数字、ハイフン）で入力してください。",
        );
      case "too_long":
        return tr(
          lang,
          "Slug must be 80 characters or fewer.",
          "Slug maksimal 80 karakter.",
          "スラッグは80文字以内で入力してください。",
        );
      default:
        return tr(
          lang,
          "Use only lowercase letters, numbers, and single hyphens between words.",
          "Gunakan hanya huruf kecil, angka, dan tanda hubung tunggal antar kata.",
          "半角英小文字、数字、単語間のハイフンのみ使用できます。",
        );
    }
  }

  function handleNameChange(val: string) {
    setOrgName(val);
    if (!slugTouched) {
      setOrgSlug(normalizeOrganizationSlug(val));
    }
  }

  function openCreate() {
    setOrgName("");
    setOrgSlug("");
    setSlugTouched(false);
    setFormError(null);
    setShowCreateModal(true);
  }

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    const trimmedName = orgName.trim();
    if (!trimmedName || trimmedName.length > 120) {
      setFormError(
        tr(
          lang,
          "Organization name is required (1 to 120 characters).",
          "Nama organisasi wajib diisi (1 sampai 120 karakter).",
          "組織名は1〜120文字で入力してください。",
        ),
      );
      return;
    }

    const finalSlug = orgSlug.trim().toLowerCase();
    if (!validateOrganizationSlug(finalSlug).valid) {
      setFormError(getSlugValidationText());
      return;
    }

    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;

    setSubmitting(true);
    try {
      const created = await createOrganization(client, trimmedName, finalSlug);
      await refreshOrganizations();
      setActiveWorkspaceId(created.id);
      setShowCreateModal(false);
      onWorkspaceChanged?.();
      pushToast(
        tr(
          lang,
          `Organization "${created.name}" created.`,
          `Organisasi "${created.name}" berhasil dibuat.`,
          `組織「${created.name}」を作成しました。`,
        ),
        "success",
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const lower = msg.toLowerCase();
      if (lower.includes("duplicate") || lower.includes("unique") || lower.includes("23505")) {
        setFormError(
          tr(
            lang,
            "This organization slug is already taken. Please choose another slug.",
            "Slug organisasi ini sudah dipakai. Silakan pilih slug lain.",
            "この組織スラッグは既に使用されています。別のスラッグを入力してください。",
          ),
        );
      } else {
        setFormError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <section
        className="card"
        aria-label={tr(lang, "Workspace Switcher", "Pemilih Workspace", "ワークスペース切替")}
        style={{
          marginBottom: "1rem",
          padding: "0.75rem 1rem",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.75rem",
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "0.625rem",
            flex: "1 1 18rem",
            minWidth: 0,
          }}
        >
          <label
            htmlFor="workspace-switcher-select"
            style={{
              fontWeight: 600,
              fontSize: "0.875rem",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
              margin: 0,
            }}
          >
            <IconUsers size={15} />
            <span>{tr(lang, "Workspace", "Workspace", "ワークスペース")}:</span>
          </label>

          <select
            id="workspace-switcher-select"
            value={activeOrg ? activeOrg.id : PERSONAL_WORKSPACE_ID}
            onChange={(e) => {
              setActiveWorkspaceId(e.target.value);
              onWorkspaceChanged?.();
            }}
            style={{ minHeight: "44px", maxWidth: "100%", flex: "0 1 18rem" }}
          >
            <option value={PERSONAL_WORKSPACE_ID}>
              {tr(lang, "Personal Workspace", "Workspace Personal", "個人ワークスペース")}
            </option>
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name} ({roleBadgeLabel(org.role, lang)})
              </option>
            ))}
          </select>

          {activeOrg ? (
            <span className={activeOrg.role === "viewer" ? "chip chip-marginal" : "chip"}>
              {roleBadgeLabel(activeOrg.role, lang)}
            </span>
          ) : (
            <span className="chip">
              {tr(lang, "Personal", "Personal", "個人")}
            </span>
          )}
        </div>

        <div className="actions-inline" style={{ flexWrap: "wrap" }}>
          {activeOrg && canManageOrganization(activeOrg.role) && onOpenSettings && (
            <button
              type="button"
              className="btn btn-sm ghost"
              style={{ minHeight: "44px" }}
              onClick={onOpenSettings}
            >
              <IconSliders size={14} />
              {tr(lang, "Manage Members", "Kelola Anggota", "メンバー管理")}
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm ghost"
            style={{ minHeight: "44px" }}
            onClick={openCreate}
          >
            <IconPlus size={14} />
            {tr(lang, "Create Organization", "Buat Organisasi Baru", "組織を作成")}
          </button>
        </div>
      </section>

      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-org-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreateModal(false);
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
              maxWidth: "30rem",
              width: "100%",
              padding: "1.25rem",
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: "6px",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.75rem",
                marginBottom: "0.75rem",
              }}
            >
              <h2 id="create-org-modal-title" style={{ margin: 0 }}>
                {tr(lang, "Create New Organization", "Buat Organisasi Baru", "新しい組織を作成")}
              </h2>
              <button
                type="button"
                className="btn btn-sm btn-icon ghost"
                style={{ minWidth: "44px", minHeight: "44px" }}
                aria-label={tr(lang, "Close dialog", "Tutup dialog", "ダイアログを閉じる")}
                onClick={() => setShowCreateModal(false)}
              >
                <IconClose size={16} />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateSubmit(e)} style={{ display: "grid", gap: "0.75rem" }}>
              <div>
                <label htmlFor="create-org-name" style={{ display: "block", marginBottom: "0.25rem" }}>
                  {tr(lang, "Organization Name", "Nama Organisasi", "組織名")}
                </label>
                <input
                  id="create-org-name"
                  type="text"
                  required
                  maxLength={120}
                  value={orgName}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder={tr(lang, "e.g. PT Surya Nusantara", "mis. PT Surya Nusantara", "例: 太陽光エネルギー株式会社")}
                  style={{ width: "100%", minHeight: "44px" }}
                />
              </div>

              <div>
                <label htmlFor="create-org-slug" style={{ display: "block", marginBottom: "0.25rem" }}>
                  {tr(lang, "Organization Slug (URL-safe)", "Slug Organisasi (URL-safe)", "組織スラッグ (URL用)")}
                </label>
                <input
                  id="create-org-slug"
                  type="text"
                  required
                  maxLength={80}
                  value={orgSlug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setOrgSlug(e.target.value.toLowerCase());
                  }}
                  placeholder="pt-surya-nusantara"
                  aria-invalid={showSlugInlineError}
                  style={{ width: "100%", minHeight: "44px" }}
                />
                {showSlugInlineError ? (
                  <p className="note" style={{ margin: "0.25rem 0 0", color: "var(--errtext)" }}>
                    {getSlugValidationText()}
                  </p>
                ) : (
                  <p className="note" style={{ margin: "0.25rem 0 0" }}>
                    {tr(
                      lang,
                      "2 to 80 characters: lowercase letters, numbers, and hyphens.",
                      "2 sampai 80 karakter: huruf kecil, angka, dan tanda hubung.",
                      "2〜80文字の半角英小文字、数字、ハイフン。",
                    )}
                  </p>
                )}
              </div>

              {formError && (
                <div className="state bad" role="alert" style={{ padding: "0.75rem" }}>
                  <p style={{ margin: 0 }}>{formError}</p>
                </div>
              )}

              <div className="actions-inline" style={{ justifyContent: "flex-end", marginTop: "0.25rem" }}>
                <button
                  type="button"
                  className="btn ghost"
                  style={{ minHeight: "44px" }}
                  onClick={() => setShowCreateModal(false)}
                >
                  {tr(lang, "Cancel", "Batal", "キャンセル")}
                </button>
                <button
                  type="submit"
                  className="btn primary"
                  disabled={submitting || !slugCheck.valid}
                  style={{ minHeight: "44px" }}
                >
                  {submitting
                    ? tr(lang, "Creating...", "Membuat...", "作成中...")
                    : tr(lang, "Create Organization", "Buat Organisasi", "組織を作成")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
