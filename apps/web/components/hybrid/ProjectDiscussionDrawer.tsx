"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { IconCheckCircle, IconClipboard, IconClose, IconRefreshCw, IconTrash } from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth-context";
import { tr, usePreferences } from "@/lib/preferences";
import { getSupabaseClient } from "@/lib/supabase-client";
import {
  createProjectComment,
  deleteProjectComment,
  listProjectActivityLogs,
  listProjectComments,
  normalizeCommentStepKey,
  toggleCommentResolved,
  type CommentStepKey,
  type ProjectActivityAction,
  type ProjectActivityLogRow,
  type ProjectCommentRow,
} from "@/lib/supabase-comments-audit";
import { getProjectRole, type SupabaseLikeClient } from "@/lib/supabase-hybrid-sync";

function stepLabel(step: CommentStepKey, lang: "en" | "id" | "ja"): string {
  switch (step) {
    case "location":
      return tr(lang, "Location & Weather", "Lokasi & Cuaca", "地点・気象");
    case "load":
      return tr(lang, "Load Profile", "Profil Beban", "負荷プロファイル");
    case "system":
      return tr(lang, "System Design", "Desain Sistem", "システム設計");
    case "ems":
      return tr(lang, "EMS", "EMS", "EMS戦略");
    case "economics":
      return tr(lang, "Economics", "Ekonomi", "経済性・料金");
    case "run":
      return tr(lang, "Run", "Jalankan", "計算実行");
    case "results":
      return tr(lang, "Results", "Hasil", "結果分析");
    case "compare":
      return tr(lang, "Compare", "Bandingkan", "比較・感度");
    case "export":
      return tr(lang, "Export", "Ekspor", "レポート出力");
    default:
      return tr(lang, "General", "Umum", "全般");
  }
}

function activityActionLabel(action: ProjectActivityAction, lang: "en" | "id" | "ja"): string {
  switch (action) {
    case "project_created":
      return tr(lang, "Created project", "Membuat proyek", "プロジェクトを作成");
    case "project_updated":
      return tr(lang, "Updated configuration", "Memperbarui konfigurasi", "設定を更新");
    case "simulation_run":
      return tr(lang, "Executed simulation", "Menjalankan simulasi", "シミュレーションを実行");
    case "submitted_for_review":
      return tr(lang, "Submitted for review", "Mengajukan review", "レビューを提出");
    case "approved":
      return tr(lang, "Approved project (ACC)", "Menyetujui proyek (ACC)", "プロジェクトを承認 (ACC)");
    case "changes_requested":
      return tr(lang, "Requested revisions", "Meminta revisi", "修正を依頼");
    case "reopened_revision":
      return tr(lang, "Opened new revision", "Membuka revisi baru", "新リビジョンを開設");
    case "comment_added":
      return tr(lang, "Added comment", "Menulis komentar", "コメントを追加");
    case "comment_resolved":
      return tr(lang, "Resolved comment", "Menyelesaikan diskusi", "コメントを解決");
    case "member_invited":
      return tr(lang, "Invited member", "Mengundang anggota", "メンバーを招待");
    case "member_role_changed":
      return tr(lang, "Changed member role", "Mengubah peran anggota", "権限を変更");
    case "member_removed":
      return tr(lang, "Removed member", "Mengeluarkan anggota", "メンバーを削除");
    case "workspace_moved":
      return tr(lang, "Moved workspace", "Memindahkan workspace", "ワークスペースを移動");
    case "invite_link_created":
      return tr(lang, "Created invite link", "Membuat tautan undangan", "招待リンクを作成");
    case "invite_link_revoked":
      return tr(lang, "Revoked invite link", "Mencabut tautan undangan", "招待リンクを無効化");
    case "org_profile_updated":
      return tr(lang, "Updated organization profile", "Memperbarui profil organisasi", "組織プロフィールを更新");
    case "ownership_transferred":
      return tr(lang, "Transferred ownership", "Mengalihkan kepemilikan", "所有権を移譲");
    case "member_left":
      return tr(lang, "Left organization", "Keluar dari organisasi", "組織を退出");
  }
}

export interface ProjectDiscussionDrawerProps {
  open: boolean;
  projectId: string;
  activeStep?: string;
  onClose: () => void;
}

export default function ProjectDiscussionDrawer({
  open,
  projectId,
  activeStep = "general",
  onClose,
}: ProjectDiscussionDrawerProps) {
  const { lang } = usePreferences();
  const { pushToast } = useToast();
  const { user } = useAuth();

  const currentStepKey = normalizeCommentStepKey(activeStep);
  const [tab, setTab] = useState<"comments" | "activity">("comments");
  const [comments, setComments] = useState<ProjectCommentRow[]>([]);
  const [logs, setLogs] = useState<ProjectActivityLogRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const [stepFilter, setStepFilter] = useState<"current" | "all">("current");
  const [showResolved, setShowResolved] = useState(true);
  const [newBody, setNewBody] = useState("");
  const [replyTarget, setReplyTarget] = useState<ProjectCommentRow | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const role = getProjectRole(projectId);

  const loadData = useCallback(async () => {
    const rawClient = getSupabaseClient();
    if (!rawClient || !user) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setLoading(true);
    setErrorText(null);
    try {
      const [cmtRows, logRows] = await Promise.all([
        listProjectComments(client, projectId),
        listProjectActivityLogs(client, projectId, 50),
      ]);
      setComments(cmtRows);
      setLogs(logRows);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      if (raw.toLowerCase().includes("schema cache") || raw.toLowerCase().includes("does not exist")) {
        setErrorText(
          tr(
            lang,
            "Discussion and activity tables are not active in Supabase yet. Run migration 0006 in SQL Editor.",
            "Tabel diskusi dan riwayat belum aktif di Supabase. Jalankan migrasi 0006 di SQL Editor.",
            "コメント・履歴テーブルがSupabaseに未適用です。SQL Editorでマイグレーション0006を実行してください。",
          ),
        );
      } else {
        setErrorText(
          tr(
            lang,
            `Failed to load discussion data: ${raw}`,
            `Gagal memuat data diskusi: ${raw}`,
            `コメント・履歴の読み込みに失敗しました: ${raw}`,
          ),
        );
      }
    } finally {
      setLoading(false);
    }
  }, [lang, projectId, user]);

  useEffect(() => {
    if (!open) return;
    void loadData();
  }, [open, loadData]);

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

  const topLevelComments = useMemo(() => {
    return comments.filter((c) => {
      if (c.parent_id !== null) return false;
      if (stepFilter === "current" && c.step_key !== currentStepKey) return false;
      if (!showResolved && c.resolved) return false;
      return true;
    });
  }, [comments, currentStepKey, showResolved, stepFilter]);

  const repliesByParent = useMemo(() => {
    const map: Record<string, ProjectCommentRow[]> = {};
    for (const c of comments) {
      if (c.parent_id) {
        if (!map[c.parent_id]) map[c.parent_id] = [];
        map[c.parent_id].push(c);
      }
    }
    return map;
  }, [comments]);

  if (!open) return null;

  async function handlePostComment(e: FormEvent) {
    e.preventDefault();
    if (!newBody.trim()) return;
    const rawClient = getSupabaseClient();
    if (!rawClient || !user) return;
    const client = rawClient as unknown as SupabaseLikeClient;

    setSubmitting(true);
    setErrorText(null);
    try {
      const targetStep = replyTarget ? replyTarget.step_key : currentStepKey;
      const created = await createProjectComment(
        client,
        projectId,
        newBody,
        targetStep,
        replyTarget ? replyTarget.id : null,
      );
      setComments((prev) => [...prev, created]);
      setNewBody("");
      setReplyTarget(null);
      pushToast(
        tr(lang, "Comment posted.", "Komentar terkirim.", "コメントを投稿しました。"),
        "success",
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleResolve(comment: ProjectCommentRow) {
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setBusyId(comment.id);
    setErrorText(null);
    try {
      const updated = await toggleCommentResolved(client, comment.id, projectId, !comment.resolved);
      setComments((prev) => prev.map((c) => (c.id === comment.id ? updated : c)));
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(comment: ProjectCommentRow) {
    const rawClient = getSupabaseClient();
    if (!rawClient) return;
    const client = rawClient as unknown as SupabaseLikeClient;
    setBusyId(comment.id);
    setErrorText(null);
    try {
      await deleteProjectComment(client, comment.id);
      setComments((prev) => prev.filter((c) => c.id !== comment.id && c.parent_id !== comment.id));
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="discussion-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        display: "flex",
        justifyContent: "flex-end",
        background: "rgba(6, 27, 49, 0.55)",
      }}
    >
      <div
        className="card"
        style={{
          width: "min(32rem, 100vw)",
          height: "100%",
          overflowY: "auto",
          padding: "1.25rem",
          background: "var(--surface)",
          borderLeft: "1px solid var(--border)",
          borderRadius: 0,
          display: "flex",
          flexDirection: "column",
          gap: "0.75rem",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
          }}
        >
          <h2 id="discussion-drawer-title" style={{ margin: 0, display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <IconClipboard size={18} />
            <span>{tr(lang, "Discussion & Activity", "Diskusi & Riwayat", "コメント・履歴")}</span>
          </h2>
          <div className="actions-inline">
            <button
              type="button"
              className="btn btn-sm btn-icon ghost"
              style={{ minWidth: "44px", minHeight: "44px" }}
              aria-label={tr(lang, "Refresh", "Muat ulang", "更新")}
              onClick={() => void loadData()}
            >
              <IconRefreshCw size={15} />
            </button>
            <button
              type="button"
              className="btn btn-sm btn-icon ghost"
              style={{ minWidth: "44px", minHeight: "44px" }}
              aria-label={tr(lang, "Close drawer", "Tutup panel", "パネルを閉じる")}
              onClick={onClose}
            >
              <IconClose size={16} />
            </button>
          </div>
        </div>

        <div
          role="tablist"
          aria-label={tr(lang, "Discussion tabs", "Tab diskusi dan riwayat", "表示切替")}
          className="seg"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "comments"}
            className={tab === "comments" ? "btn btn-sm primary" : "btn btn-sm ghost"}
            style={{ minHeight: "44px" }}
            onClick={() => setTab("comments")}
          >
            {tr(lang, `Comments (${comments.length})`, `Komentar (${comments.length})`, `コメント (${comments.length})`)}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "activity"}
            className={tab === "activity" ? "btn btn-sm primary" : "btn btn-sm ghost"}
            style={{ minHeight: "44px" }}
            onClick={() => setTab("activity")}
          >
            {tr(lang, `Activity (${logs.length})`, `Riwayat (${logs.length})`, `履歴 (${logs.length})`)}
          </button>
        </div>

        {errorText && (
          <div className="state bad" role="alert" style={{ padding: "0.75rem" }}>
            <p style={{ margin: 0 }}>{errorText}</p>
          </div>
        )}

        {loading ? (
          <p className="note">{tr(lang, "Loading...", "Memuat data...", "読み込み中...")}</p>
        ) : tab === "comments" ? (
          <>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center", justifyContent: "space-between" }}>
              <div className="actions-inline">
                <button
                  type="button"
                  className={stepFilter === "current" ? "btn btn-sm primary" : "btn btn-sm ghost"}
                  style={{ minHeight: "36px" }}
                  onClick={() => setStepFilter("current")}
                >
                  {stepLabel(currentStepKey, lang)}
                </button>
                <button
                  type="button"
                  className={stepFilter === "all" ? "btn btn-sm primary" : "btn btn-sm ghost"}
                  style={{ minHeight: "36px" }}
                  onClick={() => setStepFilter("all")}
                >
                  {tr(lang, "All Steps", "Semua Langkah", "全ステップ")}
                </button>
              </div>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.8125rem", margin: 0 }}>
                <input
                  type="checkbox"
                  checked={showResolved}
                  onChange={(e) => setShowResolved(e.target.checked)}
                />
                <span>{tr(lang, "Show resolved", "Tampilkan selesai", "解決済みを表示")}</span>
              </label>
            </div>

            <form onSubmit={(e) => void handlePostComment(e)} style={{ display: "grid", gap: "0.5rem" }}>
              {replyTarget && (
                <div className="note" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0.4rem 0.6rem", background: "var(--surface-subtle)", borderRadius: "4px" }}>
                  <span>
                    {tr(lang, "Replying to", "Membalas", "返信先")}: {replyTarget.author_email}
                  </span>
                  <button type="button" className="btn btn-sm ghost" onClick={() => setReplyTarget(null)}>
                    {tr(lang, "Cancel", "Batal", "取消")}
                  </button>
                </div>
              )}
              <textarea
                rows={3}
                maxLength={4000}
                value={newBody}
                onChange={(e) => setNewBody(e.target.value)}
                placeholder={tr(
                  lang,
                  `Write a review comment for ${stepLabel(currentStepKey, lang)}...`,
                  `Tulis komentar review untuk ${stepLabel(currentStepKey, lang)}...`,
                  `${stepLabel(currentStepKey, lang)} へのコメントを入力...`,
                )}
                style={{ width: "100%" }}
              />
              <button
                type="submit"
                className="btn primary"
                disabled={submitting || !newBody.trim()}
                style={{ minHeight: "44px" }}
              >
                {submitting
                  ? tr(lang, "Posting...", "Mengirim...", "送信中...")
                  : tr(lang, "Post Comment", "Kirim Komentar", "コメントを投稿")}
              </button>
            </form>

            {topLevelComments.length === 0 ? (
              <p className="note" style={{ padding: "0.75rem", background: "var(--surface-subtle)", borderRadius: "4px" }}>
                {tr(
                  lang,
                  "No comments for this filter yet.",
                  "Belum ada komentar pada filter ini.",
                  "この条件のコメントはまだありません。",
                )}
              </p>
            ) : (
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.65rem" }}>
                {topLevelComments.map((c) => {
                  const replies = repliesByParent[c.id] ?? [];
                  const isAuthor = user?.id === c.author_id;
                  const canResolve = isAuthor || role !== "viewer";
                  const canDelete = isAuthor || role === "owner";
                  const isBusy = busyId === c.id;

                  return (
                    <li
                      key={c.id}
                      style={{
                        padding: "0.75rem",
                        border: "1px solid var(--border)",
                        borderRadius: "6px",
                        background: "var(--surface-subtle)",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.35rem" }}>
                        <strong style={{ fontSize: "0.875rem", wordBreak: "break-word" }}>{c.author_email}</strong>
                        <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                          <span className="chip">{stepLabel(c.step_key, lang)}</span>
                          <span className={c.resolved ? "chip chip-viable" : "chip chip-marginal"}>
                            {c.resolved
                              ? tr(lang, "Resolved", "Selesai", "解決済")
                              : tr(lang, "Open", "Terbuka", "未解決")}
                          </span>
                        </div>
                      </div>

                      <p style={{ margin: "0 0 0.4rem", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{c.body}</p>
                      <p className="note tabular-nums" style={{ margin: "0 0 0.5rem", fontSize: "0.75rem" }}>
                        {new Date(c.created_at).toLocaleString(tr(lang, "en-US", "id-ID", "ja-JP"))}
                      </p>

                      <div className="actions-inline" style={{ flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="btn btn-sm ghost"
                          disabled={isBusy}
                          onClick={() => setReplyTarget(c)}
                        >
                          {tr(lang, "Reply", "Balas", "返信")}
                        </button>
                        {canResolve && (
                          <button
                            type="button"
                            className="btn btn-sm ghost"
                            disabled={isBusy}
                            onClick={() => void handleToggleResolve(c)}
                          >
                            <IconCheckCircle size={13} />
                            {c.resolved
                              ? tr(lang, "Reopen", "Buka Lagi", "再開")
                              : tr(lang, "Resolve", "Selesaikan", "解決済みにする")}
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            className="btn btn-sm btn-icon danger-ghost"
                            disabled={isBusy}
                            aria-label={tr(lang, "Delete comment", "Hapus komentar", "コメントを削除")}
                            onClick={() => void handleDelete(c)}
                          >
                            <IconTrash size={14} />
                          </button>
                        )}
                      </div>

                      {replies.length > 0 && (
                        <ul style={{ listStyle: "none", padding: "0.5rem 0 0 0.75rem", margin: "0.5rem 0 0", borderLeft: "2px solid var(--border)", display: "grid", gap: "0.45rem" }}>
                          {replies.map((r) => (
                            <li key={r.id}>
                              <div style={{ fontSize: "0.8125rem", fontWeight: 600 }}>{r.author_email}</div>
                              <p style={{ margin: "0.15rem 0", fontSize: "0.875rem", whiteSpace: "pre-wrap" }}>{r.body}</p>
                              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                <span className="note tabular-nums" style={{ fontSize: "0.75rem" }}>
                                  {new Date(r.created_at).toLocaleString(tr(lang, "en-US", "id-ID", "ja-JP"))}
                                </span>
                                {(user?.id === r.author_id || role === "owner") && (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-icon danger-ghost"
                                    disabled={busyId === r.id}
                                    aria-label={tr(lang, "Delete reply", "Hapus balasan", "返信を削除")}
                                    onClick={() => void handleDelete(r)}
                                  >
                                    <IconTrash size={13} />
                                  </button>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : logs.length === 0 ? (
          <p className="note" style={{ padding: "0.75rem", background: "var(--surface-subtle)", borderRadius: "4px" }}>
            {tr(
              lang,
              "No activity logs recorded yet.",
              "Belum ada riwayat aktivitas tercatat.",
              "記録されたアクティビティ履歴はまだありません。",
            )}
          </p>
        ) : (
          <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.5rem" }}>
            {logs.map((log) => (
              <li
                key={log.id}
                style={{
                  padding: "0.625rem 0.75rem",
                  border: "1px solid var(--border)",
                  borderRadius: "4px",
                  background: "var(--surface-subtle)",
                }}
              >
                <div style={{ fontWeight: 600, fontSize: "0.875rem" }}>
                  {activityActionLabel(log.action, lang)}
                </div>
                <div className="note" style={{ fontSize: "0.8125rem" }}>
                  {log.actor_email ?? tr(lang, "System", "Sistem", "システム")}
                </div>
                <div className="note tabular-nums" style={{ fontSize: "0.75rem" }}>
                  {new Date(log.created_at).toLocaleString(tr(lang, "en-US", "id-ID", "ja-JP"))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
