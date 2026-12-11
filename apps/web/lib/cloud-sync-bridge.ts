import { getProject } from "@/lib/hybrid-storage";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";
import type { ReportProposalMeta } from "@/lib/report-narrative";
import { getSupabaseClient } from "@/lib/supabase-client";
import {
  CloudSyncConflictError,
  CloudSyncError,
  deleteCloudProject,
  loadCloudProjectBundle,
  resolveCloudProjectId,
  saveCloudArtifact,
  saveCloudSimulationRun,
  upsertCloudProject,
  type CloudSyncConflictCode,
  type CloudSyncErrorCode,
  type SupabaseLikeClient,
} from "@/lib/supabase-hybrid-sync";

export const CLOUD_SYNC_ERROR_EVENT = "renewablex:cloud-sync-error";
export const CLOUD_SYNC_CONFLICT_EVENT = "renewablex:cloud-sync-conflict";

export type CloudSyncOperation =
  | "save_project"
  | "save_simulation"
  | "save_artifact"
  | "delete_project";

export interface CloudSyncErrorDetail {
  projectId: string;
  code: CloudSyncErrorCode;
  message: string;
  operation?: CloudSyncOperation;
}

export interface CloudSyncConflictDetail {
  projectId: string;
  code: CloudSyncConflictCode;
  message: string;
  serverRevision?: number;
  serverUpdatedBy?: string | null;
}

export function emitCloudSyncError(detail: CloudSyncErrorDetail): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    window.dispatchEvent(new CustomEvent(CLOUD_SYNC_ERROR_EVENT, { detail }));
  } catch {
    // Abaikan pada lingkungan tes minimal.
  }
}

function emitCloudSyncConflict(detail: CloudSyncConflictDetail): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    window.dispatchEvent(new CustomEvent(CLOUD_SYNC_CONFLICT_EVENT, { detail }));
  } catch {
    // Abaikan pada lingkungan tes minimal.
  }
}

type AuthenticatedClientResult =
  | { status: "authenticated"; client: SupabaseLikeClient; userId: string }
  | { status: "session_expired" }
  | { status: "unauthenticated" };

function isExplicitSessionExpiredAuthError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const rawMessage = "message" in error ? String((error as { message?: unknown }).message ?? "") : "";
  const normalized = rawMessage.toLowerCase();
  if (normalized.includes("auth session missing")) return false;
  return (
    normalized.includes("jwt expired") ||
    normalized.includes("invalid jwt") ||
    normalized.includes("session_not_found") ||
    normalized.includes("refresh_token_not_found") ||
    normalized.includes("invalid refresh token") ||
    normalized.includes("session expired")
  );
}

async function getAuthenticatedClient(): Promise<AuthenticatedClientResult> {
  const rawClient = getSupabaseClient();
  if (!rawClient) return { status: "unauthenticated" };
  const client = rawClient as unknown as SupabaseLikeClient;
  const { data, error } = await client.auth.getUser();
  if (data?.user?.id) {
    return { status: "authenticated", client, userId: data.user.id };
  }
  if (isExplicitSessionExpiredAuthError(error)) {
    return { status: "session_expired" };
  }
  if (typeof client.auth.getSession === "function") {
    try {
      const { data: sessionData } = await client.auth.getSession();
      if (sessionData?.session) {
        return { status: "session_expired" };
      }
    } catch {
      // Abaikan jika getSession tidak tersedia.
    }
  }
  return { status: "unauthenticated" };
}

function toCloudSyncErrorDetail(
  projectId: string,
  err: unknown,
  fallbackMessage: string,
  operation: CloudSyncOperation,
): CloudSyncErrorDetail {
  if (err instanceof CloudSyncError) {
    return {
      projectId: err.projectId ?? projectId,
      code: err.code,
      message: err.message,
      operation,
    };
  }
  return {
    projectId,
    code: "SYNC_FAILED",
    message: err instanceof Error ? err.message : fallbackMessage,
    operation,
  };
}

export function syncProjectSaveInBackground(
  project: HybridProjectConfig,
  proposalMeta?: Partial<ReportProposalMeta> | null,
): void {
  void (async () => {
    try {
      const auth = await getAuthenticatedClient();
      if (auth.status === "unauthenticated") return;
      if (auth.status === "session_expired") {
        emitCloudSyncError({
          projectId: project.id,
          code: "SESSION_EXPIRED",
          message: "Sesi login berakhir. Silakan login ulang lalu coba Simpan lagi.",
          operation: "save_project",
        });
        return;
      }
      await upsertCloudProject(auth.client, auth.userId, project, proposalMeta as ReportProposalMeta | null);
    } catch (err) {
      if (err instanceof CloudSyncConflictError) {
        emitCloudSyncConflict({
          projectId: project.id,
          code: err.code,
          message: err.message,
          serverRevision: err.serverRevision,
          serverUpdatedBy: err.serverUpdatedBy,
        });
        return;
      }
      emitCloudSyncError(
        toCloudSyncErrorDetail(project.id, err, "Sinkronisasi proyek ke cloud gagal.", "save_project"),
      );
    }
  })();
}

export function syncSimulationResultInBackground(
  projectId: string,
  result: HybridSimulateResponse,
  projectConfig?: HybridProjectConfig,
): void {
  void (async () => {
    try {
      const auth = await getAuthenticatedClient();
      if (auth.status === "unauthenticated") return;
      if (auth.status === "session_expired") {
        emitCloudSyncError({
          projectId,
          code: "SESSION_EXPIRED",
          message: "Sesi login berakhir. Silakan login ulang lalu coba Simpan lagi.",
          operation: "save_simulation",
        });
        return;
      }
      const cloudProjectId = resolveCloudProjectId(projectId);
      const cfg = projectConfig ?? getProject(projectId) ?? undefined;
      if (cfg) {
        await upsertCloudProject(auth.client, auth.userId, cfg);
      }
      await saveCloudSimulationRun(auth.client, auth.userId, cloudProjectId, result, cfg);
    } catch (err) {
      emitCloudSyncError(
        toCloudSyncErrorDetail(
          projectId,
          err,
          "Sinkronisasi hasil simulasi ke cloud gagal.",
          "save_simulation",
        ),
      );
    }
  })();
}

export function syncArtifactInBackground(
  projectId: string,
  artifactType: "sweep" | "sensitivity",
  payload: unknown,
): void {
  void (async () => {
    try {
      const auth = await getAuthenticatedClient();
      if (auth.status === "unauthenticated") return;
      if (auth.status === "session_expired") {
        emitCloudSyncError({
          projectId,
          code: "SESSION_EXPIRED",
          message: "Sesi login berakhir. Silakan login ulang lalu coba Simpan lagi.",
          operation: "save_artifact",
        });
        return;
      }
      const cloudProjectId = resolveCloudProjectId(projectId);
      await saveCloudArtifact(auth.client, cloudProjectId, artifactType, payload);
    } catch (err) {
      emitCloudSyncError(
        toCloudSyncErrorDetail(
          projectId,
          err,
          "Sinkronisasi artefak analisis ke cloud gagal.",
          "save_artifact",
        ),
      );
    }
  })();
}

export function syncProjectDeleteInBackground(projectId: string): void {
  void (async () => {
    try {
      const auth = await getAuthenticatedClient();
      if (auth.status === "unauthenticated") return;
      if (auth.status === "session_expired") {
        emitCloudSyncError({
          projectId,
          code: "SESSION_EXPIRED",
          message: "Sesi login berakhir. Silakan login ulang untuk menghapus proyek di cloud.",
          operation: "delete_project",
        });
        return;
      }
      await deleteCloudProject(auth.client, projectId);
    } catch (err) {
      emitCloudSyncError(
        toCloudSyncErrorDetail(projectId, err, "Hapus proyek di cloud gagal.", "delete_project"),
      );
    }
  })();
}

export async function hydrateCloudProjectIfLoggedIn(projectId: string): Promise<boolean> {
  try {
    const auth = await getAuthenticatedClient();
    if (auth.status !== "authenticated") return false;
    const loaded = await loadCloudProjectBundle(auth.client, projectId);
    return loaded !== null;
  } catch {
    return false;
  }
}
