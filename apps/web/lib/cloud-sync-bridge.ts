import { getProject } from "@/lib/hybrid-storage";
import type { HybridProjectConfig, HybridSimulateResponse } from "@/lib/hybrid-types";
import type { ReportProposalMeta } from "@/lib/report-narrative";
import { getSupabaseClient } from "@/lib/supabase-client";
import {
  CloudSyncConflictError,
  deleteCloudProject,
  loadCloudProjectBundle,
  resolveCloudProjectId,
  saveCloudArtifact,
  saveCloudSimulationRun,
  upsertCloudProject,
  type CloudSyncConflictCode,
  type SupabaseLikeClient,
} from "@/lib/supabase-hybrid-sync";

export const CLOUD_SYNC_ERROR_EVENT = "renewablex:cloud-sync-error";
export const CLOUD_SYNC_CONFLICT_EVENT = "renewablex:cloud-sync-conflict";

export interface CloudSyncConflictDetail {
  projectId: string;
  code: CloudSyncConflictCode;
  message: string;
  serverRevision?: number;
  serverUpdatedBy?: string | null;
}

function emitCloudSyncError(message: string): void {
  if (typeof window === "undefined" || typeof window.dispatchEvent !== "function") return;
  try {
    window.dispatchEvent(new CustomEvent(CLOUD_SYNC_ERROR_EVENT, { detail: { message } }));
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

async function getAuthenticatedClient(): Promise<{ client: SupabaseLikeClient; userId: string } | null> {
  const rawClient = getSupabaseClient();
  if (!rawClient) return null;
  const client = rawClient as unknown as SupabaseLikeClient;
  const { data } = await client.auth.getUser();
  if (!data?.user?.id) return null;
  return { client, userId: data.user.id };
}

export function syncProjectSaveInBackground(
  project: HybridProjectConfig,
  proposalMeta?: Partial<ReportProposalMeta> | null,
): void {
  void (async () => {
    try {
      const auth = await getAuthenticatedClient();
      if (!auth) return;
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
      emitCloudSyncError(err instanceof Error ? err.message : "Sinkronisasi proyek ke cloud gagal.");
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
      if (!auth) return;
      const cloudProjectId = resolveCloudProjectId(projectId);
      const cfg = projectConfig ?? getProject(projectId) ?? undefined;
      if (cfg) {
        await upsertCloudProject(auth.client, auth.userId, cfg);
      }
      await saveCloudSimulationRun(auth.client, auth.userId, cloudProjectId, result, cfg);
    } catch (err) {
      emitCloudSyncError(err instanceof Error ? err.message : "Sinkronisasi hasil simulasi ke cloud gagal.");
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
      if (!auth) return;
      const cloudProjectId = resolveCloudProjectId(projectId);
      await saveCloudArtifact(auth.client, cloudProjectId, artifactType, payload);
    } catch (err) {
      emitCloudSyncError(err instanceof Error ? err.message : "Sinkronisasi artefak analisis ke cloud gagal.");
    }
  })();
}

export function syncProjectDeleteInBackground(projectId: string): void {
  void (async () => {
    try {
      const auth = await getAuthenticatedClient();
      if (!auth) return;
      await deleteCloudProject(auth.client, projectId);
    } catch (err) {
      emitCloudSyncError(err instanceof Error ? err.message : "Hapus proyek di cloud gagal.");
    }
  })();
}

export async function hydrateCloudProjectIfLoggedIn(projectId: string): Promise<boolean> {
  try {
    const auth = await getAuthenticatedClient();
    if (!auth) return false;
    const loaded = await loadCloudProjectBundle(auth.client, projectId);
    return loaded !== null;
  } catch {
    return false;
  }
}
