"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { IconClose, IconCopy, IconLink, IconTrash } from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth-context";
import { tr, usePreferences } from "@/lib/preferences";
import { getSupabaseClient } from "@/lib/supabase-client";
import type { SupabaseLikeClient } from "@/lib/supabase-hybrid-sync";
import {
  createProjectShareLink,
  listProjectShareLinks,
  revokeProjectShareLink,
  type ProjectShareLinkRow,
} from "@/lib/supabase-sharing-profile";

export default function ClientShareModal({
  open,
  projectId,
  projectName,
  onClose,
}: {
  open: boolean;
  projectId: string;
  projectName: string;
  onClose: () => void;
}) {
  const { lang } = usePreferences();
  const { pushToast } = useToast();
  const { user } = useAuth();

  const [links, setLinks] = useState<ProjectShareLinkRow[]>([]);
  const [label, setLabel] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const loadLinks = useCallback(async () => {
    const rawClient = getSupabaseClient();
    if (!rawClient || !user) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setLoading(true);
    setErrorText(null);
    try {
      const rows = await listProjectShareLinks(client, projectId);
      setLinks(rows);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [projectId, user]);

  useEffect(() => {
    if (!open) return;
    void loadLinks();
  }, [open, loadLinks]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const rawClient = getSupabaseClient();
    if (!rawClient || !user) return;
    const client = rawClient as unknown as SupabaseLikeClient;

    setSubmitting(true);
    setErrorText(null);
    try {
      const created = await createProjectShareLink(client, projectId, label, 30);
      setLinks((prev) => [created, ...prev]);
      setLabel("");
      pushToast(
        tr(lang, "Client share link created.", "Tautan baca-saja klien dibuat.", "顧客共有リンクを作成しました。"),
        "success",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopy(token: string) {
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/share?token=${encodeURIComponent(token)}`
        : `/share?token=${encodeURIComponent(token)}`;
    try {
      await navigator.clipboard.writeText(url);
      pushToast(
        tr(lang, "Share link copied to clipboard.", "Tautan disalin ke clipboard.", "共有リンクをコピーしました。"),
        "success",
      );
    } catch {
      pushToast(url, "info");
    }
  }

  async function handleRevoke(linkId: string) {
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    try {
      await revokeProjectShareLink(client, linkId);
      setLinks((prev) =>
        prev.map((l) => (l.id === linkId ? { ...l, revoked_at: new Date().toISOString() } : l)),
      );
      pushToast(
        tr(lang, "Share link revoked.", "Tautan dicabut.", "共有リンクを無効化しました。"),
        "info",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="client-share-modal-title"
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
          maxWidth: "36rem",
          width: "100%",
          maxHeight: "90vh",
          overflowY: "auto",
          padding: "1.25rem",
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "6px",
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "0.75rem", marginBottom: "0.75rem" }}>
          <div>
            <h2 id="client-share-modal-title" style={{ margin: 0, display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <IconLink size={18} />
              <span>{tr(lang, "Client Read-Only Share Links", "Tautan Berbagi Edisi Klien", "顧客向け閲覧専用リンク")}</span>
            </h2>
            <p className="note" style={{ margin: "0.25rem 0 0" }}>
              {projectName}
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

        <form onSubmit={(e) => void handleCreate(e)} style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "flex-end", marginBottom: "1rem" }}>
          <div style={{ flex: "1 1 12rem", minWidth: 0 }}>
            <label htmlFor="client-share-label" style={{ display: "block", marginBottom: "0.25rem" }}>
              {tr(lang, "Link label (optional)", "Label tautan (opsional)", "リンクラベル (任意)")}
            </label>
            <input
              id="client-share-label"
              type="text"
              maxLength={80}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={tr(lang, "e.g. Client Proposal Rev 1", "mis. Proposal Klien Rev 1", "例: 顧客提案用 Rev 1")}
              style={{ width: "100%", minHeight: "44px" }}
            />
          </div>
          <button type="submit" className="btn primary" disabled={submitting} style={{ minHeight: "44px" }}>
            {submitting
              ? tr(lang, "Creating...", "Membuat...", "作成中...")
              : tr(lang, "Create Client Link", "Buat Tautan Klien", "リンクを作成")}
          </button>
        </form>

        {errorText && (
          <div className="state bad" role="alert" style={{ marginBottom: "0.75rem", padding: "0.75rem" }}>
            <p style={{ margin: 0 }}>{errorText}</p>
          </div>
        )}

        {loading ? (
          <p className="note">{tr(lang, "Loading links...", "Memuat tautan...", "読み込み中...")}</p>
        ) : links.length === 0 ? (
          <p className="note" style={{ padding: "0.75rem", background: "var(--surface-subtle)", borderRadius: "4px", margin: 0 }}>
            {tr(
              lang,
              "No client share links yet. Links expose only client-edition summary metrics.",
              "Belum ada tautan berbagi klien. Tautan ini hanya menampilkan ringkasan hasil edisi klien.",
              "顧客向けリンクはまだありません。リンクは顧客向けサマリーのみを公開します。",
            )}
          </p>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.5rem" }}>
            {links.map((l) => {
              const isRevoked = Boolean(l.revoked_at);
              return (
                <li
                  key={l.id}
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
                    <div style={{ fontWeight: 600 }}>{l.label || tr(lang, "Client Link", "Tautan Klien", "顧客リンク")}</div>
                    <div style={{ display: "flex", gap: "0.35rem", marginTop: "0.25rem", flexWrap: "wrap" }}>
                      <span className={isRevoked ? "chip chip-marginal" : "chip chip-viable"}>
                        {isRevoked ? tr(lang, "Revoked", "Dicabut", "無効") : tr(lang, "Active", "Aktif", "有効")}
                      </span>
                      {l.expires_at && (
                        <span className="note tabular-nums" style={{ fontSize: "0.75rem" }}>
                          {tr(lang, "Expires", "Berlaku s/d", "期限")}: {new Date(l.expires_at).toLocaleDateString(tr(lang, "en-US", "id-ID", "ja-JP"))}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="actions-inline">
                    {!isRevoked && (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm ghost"
                          style={{ minHeight: "44px" }}
                          onClick={() => void handleCopy(l.token)}
                        >
                          <IconCopy size={14} />
                          {tr(lang, "Copy", "Salin", "コピー")}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-icon danger-ghost"
                          style={{ minWidth: "44px", minHeight: "44px" }}
                          aria-label={tr(lang, "Revoke link", "Cabut tautan", "リンクを無効化")}
                          onClick={() => void handleRevoke(l.id)}
                        >
                          <IconTrash size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
