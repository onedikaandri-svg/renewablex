import {
  getProjectOrganizationId,
  resolveCloudProjectId,
  type SupabaseLikeClient,
} from "@/lib/supabase-hybrid-sync";
import { dispatchOrganizationNotifications } from "@/lib/supabase-sharing-profile";

export type CommentStepKey =
  | "general"
  | "location"
  | "load"
  | "system"
  | "ems"
  | "economics"
  | "run"
  | "results"
  | "compare"
  | "export";

export const VALID_COMMENT_STEP_KEYS: readonly CommentStepKey[] = [
  "general",
  "location",
  "load",
  "system",
  "ems",
  "economics",
  "run",
  "results",
  "compare",
  "export",
];

export interface ProjectCommentRow {
  id: string;
  project_id: string;
  parent_id: string | null;
  step_key: CommentStepKey;
  author_id: string;
  author_email: string;
  body: string;
  resolved: boolean;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export type ProjectActivityAction =
  | "project_created"
  | "project_updated"
  | "simulation_run"
  | "submitted_for_review"
  | "approved"
  | "changes_requested"
  | "reopened_revision"
  | "comment_added"
  | "comment_resolved"
  | "member_invited"
  | "member_role_changed"
  | "member_removed"
  | "workspace_moved"
  | "invite_link_created"
  | "invite_link_revoked"
  | "org_profile_updated"
  | "ownership_transferred"
  | "member_left";

export interface ProjectActivityLogRow {
  id: string;
  organization_id: string | null;
  project_id: string | null;
  actor_id: string | null;
  actor_email: string | null;
  action: ProjectActivityAction;
  metadata_json: Record<string, unknown>;
  created_at: string;
}

function getErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  if (error instanceof Error) return error.message;
  return "Terjadi galat tidak dikenal.";
}

export function normalizeCommentStepKey(stepKey: string | null | undefined): CommentStepKey {
  if (stepKey && (VALID_COMMENT_STEP_KEYS as readonly string[]).includes(stepKey)) {
    return stepKey as CommentStepKey;
  }
  return "general";
}

export async function appendProjectActivityLog(
  client: SupabaseLikeClient,
  params: {
    projectId?: string | null;
    organizationId?: string | null;
    action: ProjectActivityAction;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  try {
    const { data: userData } = await client.auth.getUser();
    const user = userData?.user;
    if (!user?.id) return;

    const resolvedProjectId = params.projectId ? resolveCloudProjectId(params.projectId) : null;
    const resolvedOrgId =
      params.organizationId !== undefined
        ? params.organizationId
        : params.projectId
          ? getProjectOrganizationId(params.projectId)
          : null;

    if (!resolvedProjectId && !resolvedOrgId) return;

    await client.from("project_activity_logs").insert({
      organization_id: resolvedOrgId,
      project_id: resolvedProjectId,
      actor_id: user.id,
      actor_email: user.email ? user.email.trim().toLowerCase() : null,
      action: params.action,
      metadata_json: params.metadata ?? {},
    });
  } catch {
    // Pencatatan log aktivitas bersifat best-effort agar tidak memblokir aksi utama.
  }
}

export async function listProjectComments(
  client: SupabaseLikeClient,
  projectId: string,
): Promise<ProjectCommentRow[]> {
  const cloudProjectId = resolveCloudProjectId(projectId);
  const { data, error } = await client
    .from("project_comments")
    .select(
      "id, project_id, parent_id, step_key, author_id, author_email, body, resolved, resolved_by, resolved_at, created_at, updated_at",
    )
    .eq("project_id", cloudProjectId)
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(`Muat komentar proyek gagal: ${getErrorMessage(error)}`);
  }

  return ((data ?? []) as ProjectCommentRow[]).map((row) => ({
    ...row,
    step_key: normalizeCommentStepKey(row.step_key),
  }));
}

export async function createProjectComment(
  client: SupabaseLikeClient,
  projectId: string,
  body: string,
  stepKey: string = "general",
  parentId: string | null = null,
): Promise<ProjectCommentRow> {
  const trimmedBody = body.trim();
  if (!trimmedBody || trimmedBody.length > 4000) {
    throw new Error("Komentar wajib diisi (1 sampai 4000 karakter).");
  }

  const { data: userData } = await client.auth.getUser();
  const user = userData?.user;
  if (!user?.id) {
    throw new Error("Pengguna belum masuk ke akun cloud.");
  }

  const cloudProjectId = resolveCloudProjectId(projectId);
  const normalizedStep = normalizeCommentStepKey(stepKey);
  const authorEmail = (user.email ?? `${user.id}@local.invalid`).trim().toLowerCase();

  const { data, error } = await client
    .from("project_comments")
    .insert({
      project_id: cloudProjectId,
      parent_id: parentId,
      step_key: normalizedStep,
      author_id: user.id,
      author_email: authorEmail,
      body: trimmedBody,
    })
    .select(
      "id, project_id, parent_id, step_key, author_id, author_email, body, resolved, resolved_by, resolved_at, created_at, updated_at",
    )
    .single();

  if (error || !data) {
    throw new Error(`Kirim komentar gagal: ${getErrorMessage(error)}`);
  }

  await appendProjectActivityLog(client, {
    projectId: cloudProjectId,
    action: "comment_added",
    metadata: { step_key: normalizedStep, parent_id: parentId },
  });

  const orgId = getProjectOrganizationId(projectId);
  if (orgId) {
    await dispatchOrganizationNotifications(client, {
      projectId: cloudProjectId,
      organizationId: orgId,
      kind: "comment_added",
      title: `Komentar baru pada langkah ${normalizedStep}`,
      body: trimmedBody,
    });
  }

  const row = data as ProjectCommentRow;
  return {
    ...row,
    step_key: normalizeCommentStepKey(row.step_key),
  };
}

export async function toggleCommentResolved(
  client: SupabaseLikeClient,
  commentId: string,
  projectId: string,
  resolved: boolean,
): Promise<ProjectCommentRow> {
  const { data: userData } = await client.auth.getUser();
  const userId = userData?.user?.id ?? null;

  const { data, error } = await client
    .from("project_comments")
    .update({
      resolved,
      resolved_by: resolved ? userId : null,
      resolved_at: resolved ? new Date().toISOString() : null,
    })
    .eq("id", commentId)
    .select(
      "id, project_id, parent_id, step_key, author_id, author_email, body, resolved, resolved_by, resolved_at, created_at, updated_at",
    )
    .single();

  if (error || !data) {
    throw new Error(`Ubah status komentar gagal: ${getErrorMessage(error)}`);
  }

  if (resolved) {
    await appendProjectActivityLog(client, {
      projectId,
      action: "comment_resolved",
      metadata: { comment_id: commentId },
    });
  }

  const row = data as ProjectCommentRow;
  return {
    ...row,
    step_key: normalizeCommentStepKey(row.step_key),
  };
}

export async function deleteProjectComment(
  client: SupabaseLikeClient,
  commentId: string,
): Promise<void> {
  const { error } = await client.from("project_comments").delete().eq("id", commentId);
  if (error) {
    throw new Error(`Hapus komentar gagal: ${getErrorMessage(error)}`);
  }
}

export async function listProjectActivityLogs(
  client: SupabaseLikeClient,
  projectId: string,
  limit = 50,
): Promise<ProjectActivityLogRow[]> {
  const cloudProjectId = resolveCloudProjectId(projectId);
  const { data, error } = await client
    .from("project_activity_logs")
    .select("id, organization_id, project_id, actor_id, actor_email, action, metadata_json, created_at")
    .eq("project_id", cloudProjectId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(`Muat riwayat aktivitas gagal: ${getErrorMessage(error)}`);
  }

  return (data ?? []) as ProjectActivityLogRow[];
}
