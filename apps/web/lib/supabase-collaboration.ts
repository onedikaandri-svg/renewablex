import { HYBRID_PROJECT_UPDATED_EVENT } from "@/lib/hybrid-storage";
import {
  CloudSyncConflictError,
  collabMetaFromCloudRow,
  getProjectCollabMeta,
  getProjectOrganizationId,
  isProjectLocked,
  isProjectLockedStatus,
  resolveCloudProjectId,
  setLocalProjectCollabMeta,
  type CloudProjectRow,
  type ProjectCollaborationMeta,
  type ProjectReviewStatus,
  type ProjectRole,
  type SupabaseLikeClient,
} from "@/lib/supabase-hybrid-sync";
import type { OrganizationRole } from "@/lib/supabase-organizations";
import { dispatchOrganizationNotifications } from "@/lib/supabase-sharing-profile";

export {
  CloudSyncConflictError,
  getProjectCollabMeta,
  isProjectLocked,
  isProjectLockedStatus,
  setLocalProjectCollabMeta,
  type ProjectCollaborationMeta,
  type ProjectReviewStatus,
};

export type ReviewDecision = "approved" | "changes_requested";

function emitCollaborationUpdated(projectId: string): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    window.dispatchEvent(
      new CustomEvent(HYBRID_PROJECT_UPDATED_EVENT, { detail: { projectId } }),
    );
  } catch {
    // Abaikan pada lingkungan tes minimal.
  }
}

function getErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  if (error instanceof Error) return error.message;
  return "Terjadi galat tidak dikenal.";
}

export function canSubmitProjectForReview(
  role: ProjectRole,
  status: ProjectReviewStatus,
): boolean {
  return role !== "viewer" && (status === "draft" || status === "changes_requested");
}

export function canDecideProjectReview(
  projectId: string,
  orgRole: OrganizationRole | null,
  projectRole: ProjectRole,
  status: ProjectReviewStatus,
): boolean {
  if (status !== "in_review") return false;
  const orgId = getProjectOrganizationId(projectId);
  if (orgId) {
    return orgRole === "owner" || orgRole === "admin";
  }
  return projectRole === "owner";
}

export function canReopenProjectRevision(
  role: ProjectRole,
  status: ProjectReviewStatus,
): boolean {
  return role !== "viewer" && (status === "in_review" || status === "approved");
}

function persistRpcCollabResult(
  projectId: string,
  cloudProjectId: string,
  data: unknown,
): ProjectCollaborationMeta {
  const row = (data && typeof data === "object" ? data : {}) as Partial<CloudProjectRow>;
  const meta = collabMetaFromCloudRow(row);
  setLocalProjectCollabMeta(projectId, meta);
  if (cloudProjectId !== projectId) {
    setLocalProjectCollabMeta(cloudProjectId, meta);
  }
  emitCollaborationUpdated(projectId);
  return meta;
}

export async function submitProjectForReview(
  client: SupabaseLikeClient,
  projectId: string,
  note?: string,
): Promise<ProjectCollaborationMeta> {
  if (typeof client.rpc !== "function") {
    throw new Error("RPC review belum tersedia pada klien Supabase.");
  }
  const cloudProjectId = resolveCloudProjectId(projectId);
  const trimmedNote = note?.trim() ? note.trim() : null;
  const { data, error } = await client.rpc("hybrid_submit_for_review", {
    p_project_id: cloudProjectId,
    p_note: trimmedNote,
  });
  if (error) {
    throw new Error(`Ajukan review gagal: ${getErrorMessage(error)}`);
  }
  const meta = persistRpcCollabResult(projectId, cloudProjectId, data);
  const orgId = getProjectOrganizationId(projectId);
  if (orgId) {
    await dispatchOrganizationNotifications(client, {
      projectId: cloudProjectId,
      organizationId: orgId,
      kind: "review_requested",
      title: "Proyek menunggu review (ACC)",
      body: trimmedNote,
      targetRoles: ["owner", "admin"],
    });
  }
  return meta;
}

export async function decideProjectReview(
  client: SupabaseLikeClient,
  projectId: string,
  decision: ReviewDecision,
  note?: string,
  approvedRunId?: string | null,
): Promise<ProjectCollaborationMeta> {
  if (typeof client.rpc !== "function") {
    throw new Error("RPC review belum tersedia pada klien Supabase.");
  }
  const cloudProjectId = resolveCloudProjectId(projectId);
  const trimmedNote = note?.trim() ? note.trim() : null;
  const { data, error } = await client.rpc("hybrid_decide_review", {
    p_project_id: cloudProjectId,
    p_decision: decision,
    p_note: trimmedNote,
    p_approved_run_id: decision === "approved" ? approvedRunId ?? null : null,
  });
  if (error) {
    throw new Error(`Keputusan review gagal: ${getErrorMessage(error)}`);
  }
  const meta = persistRpcCollabResult(projectId, cloudProjectId, data);
  const orgId = getProjectOrganizationId(projectId);
  if (orgId) {
    await dispatchOrganizationNotifications(client, {
      projectId: cloudProjectId,
      organizationId: orgId,
      kind: decision === "approved" ? "project_approved" : "changes_requested",
      title: decision === "approved" ? "Proyek disetujui (ACC)" : "Proyek perlu revisi",
      body: trimmedNote,
      targetRoles: ["owner", "admin", "engineer"],
    });
  }
  return meta;
}

export async function reopenProjectRevision(
  client: SupabaseLikeClient,
  projectId: string,
  note?: string,
): Promise<ProjectCollaborationMeta> {
  if (typeof client.rpc !== "function") {
    throw new Error("RPC revisi belum tersedia pada klien Supabase.");
  }
  const cloudProjectId = resolveCloudProjectId(projectId);
  const trimmedNote = note?.trim() ? note.trim() : null;
  const { data, error } = await client.rpc("hybrid_reopen_project_revision", {
    p_project_id: cloudProjectId,
    p_note: trimmedNote,
  });
  if (error) {
    throw new Error(`Buka revisi baru gagal: ${getErrorMessage(error)}`);
  }
  return persistRpcCollabResult(projectId, cloudProjectId, data);
}
