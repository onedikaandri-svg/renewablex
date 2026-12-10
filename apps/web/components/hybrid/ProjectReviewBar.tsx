"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { IconCheckCircle, IconChevronDown, IconClipboard, IconClose, IconCopy, IconLink, IconRefreshCw, IconUser } from "@/components/Icons";
import ClientShareModal from "@/components/hybrid/ClientShareModal";
import ProjectDiscussionDrawer from "@/components/hybrid/ProjectDiscussionDrawer";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth-context";
import {
  CLOUD_SYNC_CONFLICT_EVENT,
  hydrateCloudProjectIfLoggedIn,
  type CloudSyncConflictDetail,
} from "@/lib/cloud-sync-bridge";
import { duplicateProject } from "@/lib/hybrid-storage";
import type { HybridProjectConfig } from "@/lib/hybrid-types";
import { tr, usePreferences } from "@/lib/preferences";
import { getSupabaseClient } from "@/lib/supabase-client";
import {
  canDecideProjectReview,
  canReopenProjectRevision,
  canSubmitProjectForReview,
  decideProjectReview,
  getProjectCollabMeta,
  reopenProjectRevision,
  submitProjectForReview,
  type ProjectCollaborationMeta,
  type ProjectReviewStatus,
  type ReviewDecision,
} from "@/lib/supabase-collaboration";
import {
  getProjectOrganizationId,
  getProjectRole,
  listCloudSimulationRuns,
  type CloudSimulationRunRow,
  type SupabaseLikeClient,
} from "@/lib/supabase-hybrid-sync";

function reviewStatusLabel(status: ProjectReviewStatus, lang: "en" | "id" | "ja"): string {
  switch (status) {
    case "draft":
      return tr(lang, "Draft", "Draft", "下書き");
    case "in_review":
      return tr(lang, "In Review", "Menunggu Review", "レビュー待ち");
    case "changes_requested":
      return tr(lang, "Changes Requested", "Perlu Revisi", "修正依頼");
    case "approved":
      return tr(lang, "Approved", "Disetujui (ACC)", "承認済み");
  }
}

function reviewStatusChipClass(status: ProjectReviewStatus): string {
  switch (status) {
    case "approved":
      return "chip chip-viable";
    case "in_review":
    case "changes_requested":
      return "chip chip-marginal";
    default:
      return "chip";
  }
}

type ModalMode = "submit" | "approved" | "changes_requested" | "reopen" | null;

export default function ProjectReviewBar({
  project,
  activeStep = "general",
}: {
  project: HybridProjectConfig;
  activeStep?: string;
}) {
  const router = useRouter();
  const { lang } = usePreferences();
  const { pushToast } = useToast();
  const { configured, authReady, user, organizations } = useAuth();

  const [meta, setMeta] = useState<ProjectCollaborationMeta>(() => getProjectCollabMeta(project.id));
  const [modalMode, setModalMode] = useState<ModalMode>(null);
  const [note, setNote] = useState("");
  const [runs, setRuns] = useState<CloudSimulationRunRow[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<CloudSyncConflictDetail | null>(null);
  const [resolvingConflict, setResolvingConflict] = useState(false);
  const [discussionOpen, setDiscussionOpen] = useState(false);
  const [clientShareOpen, setClientShareOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const syncLocalMeta = useCallback(() => {
    setMeta(getProjectCollabMeta(project.id));
  }, [project.id]);

  useEffect(() => {
    setExpanded(false);
  }, [activeStep, project.id]);

  useEffect(() => {
    syncLocalMeta();
  }, [project.id, project.updatedAt, syncLocalMeta]);

  useEffect(() => {
    function handleConflict(e: Event) {
      const detail = (e as CustomEvent<CloudSyncConflictDetail>).detail;
      if (!detail || detail.projectId !== project.id) return;
      setConflict(detail);
      setExpanded(true);
      syncLocalMeta();
    }
    window.addEventListener(CLOUD_SYNC_CONFLICT_EVENT, handleConflict);
    return () => window.removeEventListener(CLOUD_SYNC_CONFLICT_EVENT, handleConflict);
  }, [project.id, syncLocalMeta]);

  useEffect(() => {
    if (!modalMode && !conflict) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setModalMode(null);
        setConflict(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [modalMode, conflict]);

  if (!configured || !authReady || !user) {
    return null;
  }

  const orgId = getProjectOrganizationId(project.id);
  const org = orgId ? organizations.find((o) => o.id === orgId) ?? null : null;
  const projectRole = getProjectRole(project.id);
  const orgRole = org?.role ?? null;

  const canSubmit = canSubmitProjectForReview(projectRole, meta.status);
  const canDecide = canDecideProjectReview(project.id, orgRole, projectRole, meta.status);
  const canReopen = canReopenProjectRevision(projectRole, meta.status);

  async function openDecisionModal(mode: ModalMode) {
    setActionError(null);
    setNote("");
    setSelectedRunId("");
    setModalMode(mode);

    if (mode === "approved") {
      const rawClient = getSupabaseClient();
      if (!rawClient) return;
      const client = rawClient as unknown as SupabaseLikeClient;
      try {
        const list = await listCloudSimulationRuns(client, project.id);
        setRuns(list);
        if (list.length > 0) {
          setSelectedRunId(list[0].id);
        }
      } catch {
        setRuns([]);
      }
    }
  }

  async function handleWorkflowSubmit(e: FormEvent) {
    e.preventDefault();
    if (!modalMode) return;
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;

    setSubmitting(true);
    setActionError(null);
    try {
      let nextMeta: ProjectCollaborationMeta;
      if (modalMode === "submit") {
        nextMeta = await submitProjectForReview(client, project.id, note);
        pushToast(
          tr(
            lang,
            "Project submitted for review. Editing is now locked.",
            "Proyek diajukan untuk review. Pengeditan sementara dikunci.",
            "プロジェクトをレビュー提出しました。編集はロックされました。",
          ),
          "success",
        );
      } else if (modalMode === "approved" || modalMode === "changes_requested") {
        const decision: ReviewDecision = modalMode;
        nextMeta = await decideProjectReview(
          client,
          project.id,
          decision,
          note,
          decision === "approved" ? selectedRunId || null : null,
        );
        pushToast(
          decision === "approved"
            ? tr(
                lang,
                "Project approved (ACC).",
                "Proyek berhasil disetujui (ACC).",
                "プロジェクトを承認しました。",
              )
            : tr(
                lang,
                "Changes requested. Project unlocked for edits.",
                "Permintaan revisi dikirim. Proyek dibuka kembali untuk diedit.",
                "修正依頼を送信しました。編集ロックが解除されました。",
              ),
          "success",
        );
      } else {
        nextMeta = await reopenProjectRevision(client, project.id, note);
        pushToast(
          tr(
            lang,
            `Opened new draft revision (Rev ${nextMeta.revision}).`,
            `Revisi baru dibuka (Rev ${nextMeta.revision}).`,
            `新しい下書きリビジョン (Rev ${nextMeta.revision}) を開きました。`,
          ),
          "success",
        );
      }
      setMeta(nextMeta);
      setModalMode(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReloadTeamVersion() {
    setResolvingConflict(true);
    try {
      const ok = await hydrateCloudProjectIfLoggedIn(project.id);
      if (ok) {
        syncLocalMeta();
        setConflict(null);
        pushToast(
          tr(
            lang,
            "Loaded latest team version from cloud.",
            "Versi terbaru tim berhasil dimuat dari cloud.",
            "クラウドから最新のチーム版を読み込みました。",
          ),
          "success",
        );
      } else {
        pushToast(
          tr(
            lang,
            "Failed to load latest cloud version.",
            "Gagal memuat versi terbaru dari cloud.",
            "クラウドから最新版の読み込みに失敗しました。",
          ),
          "error",
        );
      }
    } finally {
      setResolvingConflict(false);
    }
  }

  function handleSaveAsCopy() {
    const copy = duplicateProject(project.id);
    if (!copy) return;
    setConflict(null);
    pushToast(
      tr(
        lang,
        `Saved as new personal copy "${copy.project.project_name}".`,
        `Disimpan sebagai salinan baru "${copy.project.project_name}".`,
        `新しいコピー「${copy.project.project_name}」として保存しました。`,
      ),
      "success",
    );
    router.push(`/hybrid/${copy.id}/location`);
  }

  return (
    <>
      {!expanded ? (
        <div
          className="no-print"
          style={{
            marginBottom: "0.5rem",
            display: "flex",
            justifyContent: "flex-end",
          }}
        >
          <button
            type="button"
            className="wm-collab-toggle"
            aria-expanded={false}
            onClick={() => setExpanded(true)}
          >
            <span>{tr(lang, "Collaboration & Review", "Kolaborasi & Review", "共同編集・レビュー")}</span>
            <IconChevronDown size={13} />
          </button>
        </div>
      ) : (
        <section
          className="card no-print"
          aria-label={tr(lang, "Collaboration and Review Status", "Status Kolaborasi dan Review", "共同編集・承認ステータス")}
          style={{
            marginBottom: "0.9rem",
            padding: "0.75rem 1rem",
            borderRadius: "var(--radius-lg)",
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
              gap: "0.5rem",
              minWidth: 0,
              flex: "1 1 18rem",
            }}
          >
            <span className="chip" style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
              <IconUser size={13} />
              {org
                ? `${org.name} (${org.role})`
                : tr(lang, "Personal", "Personal", "個人")}
            </span>

            <span className={reviewStatusChipClass(meta.status)}>
              {reviewStatusLabel(meta.status, lang)}
            </span>

            <span className="chip tabular-nums">
              Rev {meta.revision}
            </span>

            {meta.lastEditedByEmail && (
              <span className="note" style={{ margin: 0 }}>
                {tr(lang, "Last edited by", "Terakhir diubah oleh", "最終更新")}: {meta.lastEditedByEmail}
              </span>
            )}

            {meta.reviewNote && (
              <span className="note" style={{ margin: 0 }}>
                {tr(lang, "Note", "Catatan", "メモ")}: {meta.reviewNote}
              </span>
            )}
          </div>

          <div className="actions-inline" style={{ flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-sm ghost"
              style={{ minHeight: "36px" }}
              onClick={() => setDiscussionOpen(true)}
            >
              <IconClipboard size={14} />
              {tr(lang, "Comments & Activity", "Diskusi & Riwayat", "コメント・履歴")}
            </button>

            {projectRole === "owner" && (
              <button
                type="button"
                className="btn btn-sm ghost"
                style={{ minHeight: "36px" }}
                onClick={() => setClientShareOpen(true)}
              >
                <IconLink size={14} />
                {tr(lang, "Client Link", "Share Klien", "顧客共有")}
              </button>
            )}

            {canSubmit && (
              <button
                type="button"
                className="btn btn-sm ghost"
                style={{ minHeight: "36px" }}
                onClick={() => void openDecisionModal("submit")}
              >
                <IconCheckCircle size={14} />
                {tr(lang, "Submit for Review", "Ajukan Review", "レビュー提出")}
              </button>
            )}

            {canDecide && (
              <>
                <button
                  type="button"
                  className="btn btn-sm primary"
                  style={{ minHeight: "36px" }}
                  onClick={() => void openDecisionModal("approved")}
                >
                  <IconCheckCircle size={14} />
                  {tr(lang, "Approve (ACC)", "Setujui (ACC)", "承認 (ACC)")}
                </button>
                <button
                  type="button"
                  className="btn btn-sm ghost"
                  style={{ minHeight: "36px" }}
                  onClick={() => void openDecisionModal("changes_requested")}
                >
                  {tr(lang, "Request Changes", "Minta Revisi", "修正依頼")}
                </button>
              </>
            )}

            {canReopen && (
              <button
                type="button"
                className="btn btn-sm ghost"
                style={{ minHeight: "36px" }}
                onClick={() => void openDecisionModal("reopen")}
              >
                <IconRefreshCw size={14} />
                {tr(lang, "Open New Revision", "Buka Revisi Baru", "新リビジョンを開く")}
              </button>
            )}

            <button
              type="button"
              className="wm-collab-toggle"
              aria-expanded={true}
              onClick={() => setExpanded(false)}
            >
              <span>{tr(lang, "Hide", "Sembunyikan", "非表示")}</span>
            </button>
          </div>
        </section>
      )}

      {modalMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="review-workflow-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalMode(null);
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
              maxWidth: "32rem",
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
              <h2 id="review-workflow-modal-title" style={{ margin: 0 }}>
                {modalMode === "submit"
                  ? tr(lang, "Submit Project for Review", "Ajukan Proyek untuk Review", "レビューへ提出")
                  : modalMode === "approved"
                    ? tr(lang, "Approve Project (ACC)", "Setujui Proyek (ACC)", "プロジェクトを承認 (ACC)")
                    : modalMode === "changes_requested"
                      ? tr(lang, "Request Revisions", "Minta Revisi Proyek", "修正を依頼")
                      : tr(lang, "Open New Editable Revision", "Buka Revisi Baru", "新しい編集リビジョンを開く")}
              </h2>
              <button
                type="button"
                className="btn btn-sm btn-icon ghost"
                style={{ minWidth: "44px", minHeight: "44px" }}
                aria-label={tr(lang, "Close dialog", "Tutup dialog", "ダイアログを閉じる")}
                onClick={() => setModalMode(null)}
              >
                <IconClose size={16} />
              </button>
            </div>

            <form onSubmit={(e) => void handleWorkflowSubmit(e)} style={{ display: "grid", gap: "0.75rem" }}>
              {modalMode === "approved" && runs.length > 0 && (
                <div>
                  <label htmlFor="review-approved-run" style={{ display: "block", marginBottom: "0.25rem" }}>
                    {tr(lang, "Bind to simulation run", "Tautkan ke hasil simulasi", "承認対象の計算履歴")}
                  </label>
                  <select
                    id="review-approved-run"
                    value={selectedRunId}
                    onChange={(e) => setSelectedRunId(e.target.value)}
                    style={{ width: "100%", minHeight: "44px" }}
                  >
                    <option value="">
                      {tr(lang, "No specific run selected", "Tanpa memilih run spesifik", "特定の実行に紐づけない")}
                    </option>
                    {runs.map((r) => (
                      <option key={r.id} value={r.id}>
                        {new Date(r.created_at).toLocaleString(tr(lang, "en-US", "id-ID", "ja-JP"))} (v{r.engine_version})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="review-workflow-note" style={{ display: "block", marginBottom: "0.25rem" }}>
                  {tr(lang, "Review note (optional)", "Catatan review (opsional)", "レビューメモ (任意)")}
                </label>
                <textarea
                  id="review-workflow-note"
                  rows={3}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={tr(
                    lang,
                    "Add summary or revision instructions...",
                    "Tulis ringkasan atau arahan revisi...",
                    "概要や修正指示を入力...",
                  )}
                  style={{ width: "100%" }}
                />
              </div>

              {actionError && (
                <div className="state bad" role="alert" style={{ padding: "0.75rem" }}>
                  <p style={{ margin: 0 }}>{actionError}</p>
                </div>
              )}

              <div className="actions-inline" style={{ justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="btn ghost"
                  style={{ minHeight: "44px" }}
                  onClick={() => setModalMode(null)}
                >
                  {tr(lang, "Cancel", "Batal", "キャンセル")}
                </button>
                <button
                  type="submit"
                  className="btn primary"
                  disabled={submitting}
                  style={{ minHeight: "44px" }}
                >
                  {submitting
                    ? tr(lang, "Saving...", "Memproses...", "処理中...")
                    : modalMode === "submit"
                      ? tr(lang, "Submit Review", "Kirim Review", "提出する")
                      : modalMode === "approved"
                        ? tr(lang, "Confirm ACC", "Konfirmasi ACC", "承認を確定")
                        : modalMode === "changes_requested"
                          ? tr(lang, "Send Revision Request", "Kirim Permintaan Revisi", "修正依頼を送信")
                          : tr(lang, "Reopen as Draft", "Buka sebagai Draft", "下書きとして再開")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {conflict && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sync-conflict-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConflict(null);
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1001,
            display: "grid",
            placeItems: "center",
            padding: "1rem",
            background: "rgba(6, 27, 49, 0.55)",
          }}
        >
          <div
            className="card"
            style={{
              maxWidth: "34rem",
              width: "100%",
              padding: "1.25rem",
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: "6px",
            }}
          >
            <h2 id="sync-conflict-modal-title" style={{ margin: "0 0 0.5rem" }}>
              {conflict.code === "PROJECT_LOCKED"
                ? tr(lang, "Project Locked on Server", "Proyek Terkunci di Server", "サーバー上でロックされています")
                : tr(lang, "Newer Team Revision Detected", "Ada Revisi Terbaru dari Tim", "チームによる新しい更新があります")}
            </h2>
            <p style={{ margin: "0 0 0.75rem" }}>
              {conflict.message}
              {conflict.serverUpdatedBy ? ` (${conflict.serverUpdatedBy})` : ""}
            </p>
            <div className="actions-inline" style={{ justifyContent: "flex-end", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn ghost"
                style={{ minHeight: "44px" }}
                onClick={handleSaveAsCopy}
              >
                <IconCopy size={14} />
                {tr(lang, "Save as New Copy", "Simpan sebagai Salinan Baru", "別プロジェクトとして保存")}
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={resolvingConflict}
                style={{ minHeight: "44px" }}
                onClick={() => void handleReloadTeamVersion()}
              >
                <IconRefreshCw size={14} />
                {resolvingConflict
                  ? tr(lang, "Loading...", "Memuat...", "読み込み中...")
                  : tr(lang, "Load Latest Team Version", "Muat Versi Terbaru Tim", "最新のチーム版を読み込む")}
              </button>
            </div>
          </div>
        </div>
      )}
      <ProjectDiscussionDrawer
        open={discussionOpen}
        projectId={project.id}
        activeStep={activeStep}
        onClose={() => setDiscussionOpen(false)}
      />

      <ClientShareModal
        open={clientShareOpen}
        projectId={project.id}
        projectName={project.project.project_name}
        onClose={() => setClientShareOpen(false)}
      />
    </>
  );
}
