import {
  getProject,
  getSensitivityResult,
  getSimulationResult,
  getSweepResult,
  listProjects,
  saveProject,
  saveSensitivityResult,
  saveSimulationResult,
  saveSweepResult,
} from "@/lib/hybrid-storage";
import type {
  HybridProjectConfig,
  HybridSensitivityResponse,
  HybridSimulateResponse,
  HybridSweepResult,
} from "@/lib/hybrid-types";
import { loadStoredProposalMeta, saveProposalMeta, type ReportProposalMeta } from "@/lib/report-narrative";

const CLOUD_ID_MAP_KEY = "renewablex.hybrid.cloud_id_map.v1";
const CLOUD_SYNCED_KEY = "renewablex.hybrid.synced.v1";
const PROJECT_ROLES_KEY = "renewablex.hybrid.project_roles.v1";
const ORG_ROLES_KEY = "renewablex.hybrid.org_roles.v1";
const PROJECT_ORG_MAP_KEY = "renewablex.hybrid.project_org_map.v1";
const PROJECT_COLLAB_META_KEY = "renewablex.hybrid.project_collab_meta.v1";
const ARTIFACTS_BUCKET = "hybrid-artifacts";
const INLINE_ARTIFACT_MAX_BYTES = 900_000;

export type MemberRole = "editor" | "viewer";
export type ProjectRole = "owner" | MemberRole;
export type OrgRoleValue = "owner" | "admin" | "engineer" | "viewer";
export type ProjectReviewStatus = "draft" | "in_review" | "changes_requested" | "approved";

export interface ProjectCollaborationMeta {
  status: ProjectReviewStatus;
  revision: number;
  lastEditedByEmail: string | null;
  submittedForReviewAt: string | null;
  approvedAt: string | null;
  approvedRunId: string | null;
  reviewNote: string | null;
  isOrgTemplate: boolean;
}

export const DEFAULT_COLLAB_META: ProjectCollaborationMeta = {
  status: "draft",
  revision: 1,
  lastEditedByEmail: null,
  submittedForReviewAt: null,
  approvedAt: null,
  approvedRunId: null,
  reviewNote: null,
  isOrgTemplate: false,
};

export type CloudSyncConflictCode = "REVISION_CONFLICT" | "PROJECT_LOCKED";
export type CloudSyncErrorCode =
  | "SESSION_EXPIRED"
  | "OWNER_MISMATCH"
  | "VIEWER_ROLE"
  | "SYNC_FAILED";

export class CloudSyncError extends Error {
  code: CloudSyncErrorCode;
  projectId?: string;
  supabaseCode?: string | null;

  constructor(
    code: CloudSyncErrorCode,
    message: string,
    options?: { projectId?: string; supabaseCode?: string | null },
  ) {
    super(message);
    this.name = "CloudSyncError";
    this.code = code;
    this.projectId = options?.projectId;
    this.supabaseCode = options?.supabaseCode ?? null;
  }
}

export class CloudSyncConflictError extends Error {
  code: CloudSyncConflictCode;
  serverRevision?: number;
  serverUpdatedBy?: string | null;

  constructor(
    code: CloudSyncConflictCode,
    message: string,
    serverRevision?: number,
    serverUpdatedBy?: string | null,
  ) {
    super(message);
    this.name = "CloudSyncConflictError";
    this.code = code;
    this.serverRevision = serverRevision;
    this.serverUpdatedBy = serverUpdatedBy;
  }
}

export interface ProjectMemberRow {
  id: string;
  project_id: string;
  user_id: string | null;
  role: MemberRole;
  invited_email: string;
  created_at: string;
}

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface SupabaseAuthUser {
  id: string;
  email?: string | null;
}

export interface SupabaseLikeClient {
  auth: {
    getUser: () => Promise<{ data: { user: SupabaseAuthUser | null }; error: unknown }>;
    getSession: () => Promise<{ data: { session: { user: SupabaseAuthUser } | null }; error: unknown }>;
    onAuthStateChange: (
      callback: (event: string, session: { user: SupabaseAuthUser } | null) => void,
    ) => { data: { subscription: { unsubscribe: () => void } } };
    signInWithPassword: (credentials: { email: string; password: string }) => Promise<{
      data: { user: SupabaseAuthUser | null; session: unknown };
      error: { message: string } | null;
    }>;
    signUp: (credentials: { email: string; password: string }) => Promise<{
      data: { user: SupabaseAuthUser | null; session: unknown };
      error: { message: string } | null;
    }>;
    signOut: () => Promise<{ error: { message: string } | null }>;
    resetPasswordForEmail?: (
      email: string,
      options?: { redirectTo?: string },
    ) => Promise<{ error: { message: string } | null }>;
  };
  from: (table: string) => any;
  rpc?: (
    fn: string,
    params?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
  storage: {
    from: (bucket: string) => {
      upload: (
        path: string,
        fileBody: string | Blob,
        options?: { upsert?: boolean; contentType?: string },
      ) => Promise<{ data: { path: string } | null; error: { message: string } | null }>;
      download: (path: string) => Promise<{ data: Blob | null; error: { message: string } | null }>;
      list: (path?: string) => Promise<{ data: Array<{ name: string }> | null; error: { message: string } | null }>;
      remove: (paths: string[]) => Promise<{ data: unknown; error: { message: string } | null }>;
    };
  };
}

export interface SyncedProjectRecord {
  cloudProjectId: string;
  syncedAt: string;
}

export interface CloudProjectRow {
  id: string;
  owner_id: string;
  organization_id?: string | null;
  project_name: string;
  schema_version: string;
  config_json: HybridProjectConfig;
  proposal_meta_json: Partial<ReportProposalMeta> | null;
  status?: ProjectReviewStatus | string | null;
  revision?: number | null;
  last_edited_by_email?: string | null;
  submitted_for_review_at?: string | null;
  approved_at?: string | null;
  approved_run_id?: string | null;
  review_note?: string | null;
  is_org_template?: boolean | null;
  created_at: string;
  updated_at: string;
}

export interface CloudSimulationRunRow {
  id: string;
  project_id: string;
  owner_id: string;
  config_hash: string;
  engine_version: string;
  contract_version: string;
  summary_json: Record<string, unknown>;
  hourly_storage_path: string | null;
  created_at: string;
}

export interface PreparedCloudProjectConfig {
  configJson: HybridProjectConfig;
  weatherCustomData: HybridProjectConfig["simulation"]["weather_data"];
  loadCsvText: string | null;
}

export interface MigrationSummary {
  migratedCount: number;
  skippedCount: number;
  failedCount: number;
  errors: string[];
}

function getLocalStorageSafe(): Storage | null {
  if (typeof window === "undefined" || !window.localStorage) return null;
  return window.localStorage;
}

export function isValidUuidV4(id: string): boolean {
  return UUID_V4_RE.test(id.trim());
}

export function generateUuidV4(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function readJsonMap<T>(key: string): Record<string, T> {
  const storage = getLocalStorageSafe();
  if (!storage) return {};
  try {
    const raw = storage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, T>)
      : {};
  } catch {
    return {};
  }
}

function writeJsonMap<T>(key: string, map: Record<string, T>): void {
  const storage = getLocalStorageSafe();
  if (!storage) return;
  storage.setItem(key, JSON.stringify(map));
}

export function loadCloudIdMap(): Record<string, string> {
  return readJsonMap<string>(CLOUD_ID_MAP_KEY);
}

export function loadSyncedProjectsMap(): Record<string, SyncedProjectRecord> {
  return readJsonMap<SyncedProjectRecord>(CLOUD_SYNCED_KEY);
}

export function getProjectRolesMap(): Record<string, ProjectRole> {
  return readJsonMap<ProjectRole>(PROJECT_ROLES_KEY);
}

export function getOrganizationRolesMap(): Record<string, OrgRoleValue> {
  return readJsonMap<OrgRoleValue>(ORG_ROLES_KEY);
}

export function saveOrganizationRolesMap(map: Record<string, OrgRoleValue>): void {
  writeJsonMap(ORG_ROLES_KEY, map);
}

export function clearOrganizationRoles(): void {
  const storage = getLocalStorageSafe();
  if (!storage) return;
  storage.removeItem(ORG_ROLES_KEY);
}

export function getProjectOrganizationMap(): Record<string, string | null> {
  return readJsonMap<string | null>(PROJECT_ORG_MAP_KEY);
}

export function getProjectOrganizationId(projectId: string): string | null {
  const map = getProjectOrganizationMap();
  if (projectId in map) {
    return map[projectId] ?? null;
  }
  const cloudMap = loadCloudIdMap();
  const mappedCloudId = cloudMap[projectId];
  if (mappedCloudId && mappedCloudId in map) {
    return map[mappedCloudId] ?? null;
  }
  return null;
}

export function setLocalProjectOrganizationId(projectId: string, organizationId: string | null): void {
  const map = getProjectOrganizationMap();
  map[projectId] = organizationId;
  writeJsonMap(PROJECT_ORG_MAP_KEY, map);
}

export function getProjectRole(projectId: string): ProjectRole {
  const orgId = getProjectOrganizationId(projectId);
  if (orgId) {
    const orgRole = getOrganizationRolesMap()[orgId];
    if (orgRole === "viewer") return "viewer";
    if (orgRole === "engineer") return "editor";
    if (orgRole === "owner" || orgRole === "admin") return "owner";
  }
  const roles = getProjectRolesMap();
  if (roles[projectId]) return roles[projectId];
  const map = loadCloudIdMap();
  const mappedCloudId = map[projectId];
  if (mappedCloudId && roles[mappedCloudId]) {
    return roles[mappedCloudId];
  }
  return "owner";
}

export function clearProjectRoles(): void {
  const storage = getLocalStorageSafe();
  if (!storage) return;
  storage.removeItem(PROJECT_ROLES_KEY);
}

export function normalizeProjectReviewStatus(status: string | null | undefined): ProjectReviewStatus {
  if (
    status === "draft" ||
    status === "in_review" ||
    status === "changes_requested" ||
    status === "approved"
  ) {
    return status;
  }
  return "draft";
}

export function isProjectLockedStatus(status: ProjectReviewStatus): boolean {
  return status === "in_review" || status === "approved";
}

export function getProjectCollabMetaMap(): Record<string, ProjectCollaborationMeta> {
  return readJsonMap<ProjectCollaborationMeta>(PROJECT_COLLAB_META_KEY);
}

export function hasLocalProjectCollabMeta(projectId: string): boolean {
  const map = getProjectCollabMetaMap();
  if (projectId in map) return true;
  const cloudMap = loadCloudIdMap();
  const mappedCloudId = cloudMap[projectId];
  return Boolean(mappedCloudId && mappedCloudId in map);
}

export function getProjectCollabMeta(projectId: string): ProjectCollaborationMeta {
  const map = getProjectCollabMetaMap();
  if (projectId in map && map[projectId]) {
    return {
      ...DEFAULT_COLLAB_META,
      ...map[projectId],
      status: normalizeProjectReviewStatus(map[projectId].status),
    };
  }
  const cloudMap = loadCloudIdMap();
  const mappedCloudId = cloudMap[projectId];
  if (mappedCloudId && mappedCloudId in map && map[mappedCloudId]) {
    return {
      ...DEFAULT_COLLAB_META,
      ...map[mappedCloudId],
      status: normalizeProjectReviewStatus(map[mappedCloudId].status),
    };
  }
  return { ...DEFAULT_COLLAB_META };
}

export function setLocalProjectCollabMeta(
  projectId: string,
  meta: Partial<ProjectCollaborationMeta>,
): ProjectCollaborationMeta {
  const map = getProjectCollabMetaMap();
  const current = getProjectCollabMeta(projectId);
  const next: ProjectCollaborationMeta = {
    ...current,
    ...meta,
    status: normalizeProjectReviewStatus(meta.status ?? current.status),
    revision:
      typeof meta.revision === "number" && Number.isFinite(meta.revision) && meta.revision >= 1
        ? Math.floor(meta.revision)
        : current.revision,
  };
  map[projectId] = next;
  writeJsonMap(PROJECT_COLLAB_META_KEY, map);
  return next;
}

export function collabMetaFromCloudRow(row: Partial<CloudProjectRow>): ProjectCollaborationMeta {
  return {
    status: normalizeProjectReviewStatus(row.status),
    revision:
      typeof row.revision === "number" && Number.isFinite(row.revision) && row.revision >= 1
        ? Math.floor(row.revision)
        : 1,
    lastEditedByEmail: row.last_edited_by_email ?? null,
    submittedForReviewAt: row.submitted_for_review_at ?? null,
    approvedAt: row.approved_at ?? null,
    approvedRunId: row.approved_run_id ?? null,
    reviewNote: row.review_note ?? null,
    isOrgTemplate: Boolean(row.is_org_template),
  };
}

export function isProjectLocked(projectId: string): boolean {
  return isProjectLockedStatus(getProjectCollabMeta(projectId).status);
}

export function clearProjectCollabMeta(): void {
  const storage = getLocalStorageSafe();
  if (!storage) return;
  storage.removeItem(PROJECT_COLLAB_META_KEY);
}

export function markProjectSynced(localId: string, cloudProjectId: string): void {
  const synced = loadSyncedProjectsMap();
  synced[localId] = {
    cloudProjectId,
    syncedAt: new Date().toISOString(),
  };
  writeJsonMap(CLOUD_SYNCED_KEY, synced);
}

/**
 * Memetakan ID proyek lokal ke UUID v4 cloud secara idempoten.
 */
export function resolveCloudProjectId(localId: string): string {
  if (isValidUuidV4(localId)) {
    return localId;
  }
  const map = loadCloudIdMap();
  if (map[localId] && isValidUuidV4(map[localId])) {
    return map[localId];
  }
  const nextUuid = generateUuidV4();
  map[localId] = nextUuid;
  writeJsonMap(CLOUD_ID_MAP_KEY, map);
  return nextUuid;
}

export function getLocalIdForCloudId(cloudId: string): string {
  const map = loadCloudIdMap();
  for (const [localId, mappedCloudId] of Object.entries(map)) {
    if (mappedCloudId === cloudId) {
      return localId;
    }
  }
  return cloudId;
}

/**
 * Memisahkan weatherPreview, loadPreview, weather_data kustom, dan csv_text beban
 * agar baris config_json di hybrid_projects tetap ringan.
 */
export function prepareProjectConfigForCloud(project: HybridProjectConfig): PreparedCloudProjectConfig {
  const clone: HybridProjectConfig = JSON.parse(JSON.stringify(project));
  delete clone.weatherPreview;
  delete clone.loadPreview;

  let weatherCustomData: HybridProjectConfig["simulation"]["weather_data"] = null;
  if (clone.simulation.weather_source === "custom_json" && clone.simulation.weather_data) {
    weatherCustomData = clone.simulation.weather_data;
    clone.simulation.weather_data = null;
  }

  let loadCsvText: string | null = null;
  if (clone.load_profile.mode === "csv" && clone.load_profile.csv_text.trim().length > 0) {
    loadCsvText = clone.load_profile.csv_text;
    clone.load_profile.csv_text = "";
  }

  return {
    configJson: clone,
    weatherCustomData,
    loadCsvText,
  };
}

export function splitSimulationResultForCloud(result: HybridSimulateResponse): {
  summaryJson: Omit<HybridSimulateResponse, "hourly_year_1">;
  hourlyYear1: HybridSimulateResponse["hourly_year_1"] | null;
} {
  const clone = JSON.parse(JSON.stringify(result)) as HybridSimulateResponse & Record<string, unknown>;
  const hourlyYear1 = clone.hourly_year_1 ?? null;
  delete clone.hourly_year_1;
  return {
    summaryJson: clone,
    hourlyYear1,
  };
}

export function hydrateSimulationResultFromCloud(
  summaryJson: Record<string, unknown>,
  hourlyYear1: HybridSimulateResponse["hourly_year_1"] | null,
): HybridSimulateResponse {
  return {
    ...(summaryJson as unknown as HybridSimulateResponse),
    hourly_year_1: hourlyYear1 ?? undefined,
  };
}

export async function listCloudSimulationRuns(
  client: SupabaseLikeClient,
  projectId: string,
): Promise<CloudSimulationRunRow[]> {
  const cloudProjectId = resolveCloudProjectId(projectId);
  const { data, error } = await client
    .from("hybrid_simulation_runs")
    .select("id, project_id, owner_id, config_hash, engine_version, contract_version, summary_json, hourly_storage_path, created_at")
    .eq("project_id", cloudProjectId)
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(`Muat riwayat simulasi cloud gagal: ${getErrorMessage(error)}`);
  }
  return (data ?? []) as CloudSimulationRunRow[];
}

export async function loadCloudSimulationRunById(
  client: SupabaseLikeClient,
  projectId: string,
  runId: string,
): Promise<HybridSimulateResponse | null> {
  const cloudProjectId = resolveCloudProjectId(projectId);
  const { data, error } = await client
    .from("hybrid_simulation_runs")
    .select("id, project_id, owner_id, config_hash, engine_version, contract_version, summary_json, hourly_storage_path, created_at")
    .eq("project_id", cloudProjectId)
    .eq("id", runId)
    .maybeSingle();

  if (error) {
    throw new Error(`Muat detail run simulasi gagal: ${getErrorMessage(error)}`);
  }
  if (!data) return null;

  const typedRow = data as CloudSimulationRunRow;
  const hourly = typedRow.hourly_storage_path
    ? await downloadJsonFromArtifacts<HybridSimulateResponse["hourly_year_1"]>(
        client,
        typedRow.hourly_storage_path,
      )
    : null;

  return hydrateSimulationResultFromCloud(typedRow.summary_json, hourly);
}

function getSupabaseErrorCode(error: unknown): string | null {
  if (error && typeof error === "object" && "code" in error) {
    const raw = (error as { code?: unknown }).code;
    if (typeof raw === "string" && raw.trim().length > 0) {
      return raw.trim();
    }
  }
  return null;
}

function getSupabaseErrorDetails(error: unknown): string {
  if (error && typeof error === "object" && "details" in error) {
    const raw = (error as { details?: unknown }).details;
    if (typeof raw === "string" && raw.trim().length > 0) {
      return raw.trim();
    }
  }
  return "";
}

function getErrorMessage(error: unknown): string {
  if (typeof error === "string" && error.trim().length > 0) {
    return error.trim();
  }
  if (error && typeof error === "object" && "message" in error) {
    const msg = String((error as { message: unknown }).message ?? "").trim();
    if (msg.length > 0) {
      return msg;
    }
  }
  const code = getSupabaseErrorCode(error);
  if (code) {
    return `Kode galat Supabase ${code}.`;
  }
  return "Terjadi galat tidak dikenal.";
}

async function uploadTextToArtifacts(
  client: SupabaseLikeClient,
  path: string,
  content: string,
  contentType: string,
): Promise<void> {
  const { error } = await client.storage.from(ARTIFACTS_BUCKET).upload(path, content, {
    upsert: true,
    contentType,
  });
  if (error) {
    throw new Error(`Storage upload gagal (${path}): ${getErrorMessage(error)}`);
  }
}

async function downloadJsonFromArtifacts<T>(client: SupabaseLikeClient, path: string): Promise<T | null> {
  const { data, error } = await client.storage.from(ARTIFACTS_BUCKET).download(path);
  if (error || !data) return null;
  const text = await data.text();
  return JSON.parse(text) as T;
}

async function downloadTextFromArtifacts(client: SupabaseLikeClient, path: string): Promise<string | null> {
  const { data, error } = await client.storage.from(ARTIFACTS_BUCKET).download(path);
  if (error || !data) return null;
  return data.text();
}

export async function saveCloudArtifact(
  client: SupabaseLikeClient,
  cloudProjectId: string,
  artifactType: "sweep" | "sensitivity" | "weather_custom" | "load_csv",
  payload: unknown,
): Promise<void> {
  const artifactId = generateUuidV4();
  let payloadJson: unknown = null;
  let storagePath: string | null = null;

  if (artifactType === "weather_custom") {
    storagePath = `${cloudProjectId}/artifacts/weather_custom/${artifactId}.json`;
    await uploadTextToArtifacts(client, storagePath, JSON.stringify(payload), "application/json");
  } else if (artifactType === "load_csv") {
    storagePath = `${cloudProjectId}/artifacts/load_csv/${artifactId}.csv`;
    await uploadTextToArtifacts(client, storagePath, String(payload), "text/csv");
  } else {
    const serialized = JSON.stringify(payload);
    if (serialized.length > INLINE_ARTIFACT_MAX_BYTES) {
      storagePath = `${cloudProjectId}/artifacts/${artifactType}/${artifactId}.json`;
      await uploadTextToArtifacts(client, storagePath, serialized, "application/json");
    } else {
      payloadJson = payload;
    }
  }

  const { error } = await client.from("hybrid_analysis_artifacts").insert({
    id: artifactId,
    project_id: cloudProjectId,
    artifact_type: artifactType,
    payload_json: payloadJson,
    storage_path: storagePath,
  });
  if (error) {
    throw new Error(`Simpan artefak (${artifactType}) gagal: ${getErrorMessage(error)}`);
  }
}

export async function saveCloudSimulationRun(
  client: SupabaseLikeClient,
  ownerId: string,
  cloudProjectId: string,
  result: HybridSimulateResponse,
  projectConfig?: HybridProjectConfig,
): Promise<void> {
  const runId = generateUuidV4();
  const { summaryJson, hourlyYear1 } = splitSimulationResultForCloud(result);

  let hourlyStoragePath: string | null = null;
  if (hourlyYear1) {
    hourlyStoragePath = `${cloudProjectId}/runs/${runId}/hourly_year_1.json`;
    await uploadTextToArtifacts(
      client,
      hourlyStoragePath,
      JSON.stringify(hourlyYear1),
      "application/json",
    );
  }

  const configHash =
    (typeof result.config_hash === "string" && result.config_hash.trim()) ||
    (projectConfig ? `local-${projectConfig.updatedAt}` : `run-${runId}`);

  const { error } = await client.from("hybrid_simulation_runs").insert({
    id: runId,
    project_id: cloudProjectId,
    owner_id: ownerId,
    config_hash: configHash,
    engine_version: result.engine_version || "0.8.0",
    contract_version: result.contract_version || "0.8",
    summary_json: summaryJson,
    hourly_storage_path: hourlyStoragePath,
  });

  if (error) {
    throw new Error(`Simpan simulation run gagal: ${getErrorMessage(error)}`);
  }
}

function isRowLevelSecurityError(errorOrMessage: unknown): boolean {
  const code = getSupabaseErrorCode(errorOrMessage);
  if (code === "42501") {
    return true;
  }
  const combined = `${getErrorMessage(errorOrMessage)} ${getSupabaseErrorDetails(errorOrMessage)}`.toLowerCase();
  return (
    combined.includes("row-level security") ||
    combined.includes("row level security") ||
    combined.includes("new row violates") ||
    combined.includes("42501")
  );
}

function isSessionExpiredError(errorOrMessage: unknown): boolean {
  const code = (getSupabaseErrorCode(errorOrMessage) ?? "").toUpperCase();
  if (code === "PGRST301" || code === "401" || code === "INVALID_JWT" || code === "SESSION_NOT_FOUND") {
    return true;
  }
  const combined = `${getErrorMessage(errorOrMessage)} ${getSupabaseErrorDetails(errorOrMessage)}`.toLowerCase();
  return (
    combined.includes("jwt expired") ||
    combined.includes("invalid jwt") ||
    combined.includes("session expired") ||
    combined.includes("session_not_found") ||
    combined.includes("refresh_token_not_found") ||
    combined.includes("not authenticated") ||
    combined.includes("auth session missing")
  );
}

function extractSafeRlsRuleHint(errorOrMessage: unknown): string {
  const normalized = `${getErrorMessage(errorOrMessage)} ${getSupabaseErrorDetails(errorOrMessage)}`.toLowerCase();
  if (normalized.includes("new row violates")) return "new row violates";
  if (normalized.includes("row-level security") || normalized.includes("row level security")) {
    return "row-level security";
  }
  if (normalized.includes("42501") || getSupabaseErrorCode(errorOrMessage) === "42501") {
    return "42501";
  }
  return "rls_policy_violation";
}

function logCloudSyncRlsFailure(params: {
  projectId: string;
  cloudProjectId: string;
  cause: CloudSyncErrorCode;
  supabaseCode: string | null;
  rlsRuleHint: string;
  hasExistingRow: boolean;
  hasOrganization: boolean;
}): void {
  if (typeof console === "undefined" || typeof console.warn !== "function") return;
  console.warn("[cloud-sync] Sinkronisasi hybrid_projects ditolak RLS", {
    projectId: params.projectId,
    cloudProjectId: params.cloudProjectId,
    cause: params.cause,
    supabaseCode: params.supabaseCode,
    rlsRuleHint: params.rlsRuleHint,
    hasExistingRow: params.hasExistingRow,
    hasOrganization: params.hasOrganization,
  });
}

export async function upsertCloudProject(
  client: SupabaseLikeClient,
  userId: string,
  project: HybridProjectConfig,
  proposalMeta?: ReportProposalMeta | null,
  organizationId?: string | null,
): Promise<string> {
  const trimmedUserId = (userId ?? "").trim();
  if (!trimmedUserId) {
    throw new CloudSyncError(
      "SESSION_EXPIRED",
      "Sesi login berakhir. Silakan login ulang lalu coba Simpan lagi.",
      { projectId: project.id },
    );
  }
  const cloudProjectId = resolveCloudProjectId(project.id);
  const prepared = prepareProjectConfigForCloud({ ...project, id: cloudProjectId });
  const projectName = prepared.configJson.project.project_name.trim().slice(0, 160) || "Proyek Hybrid";

  const { data: existing } = await client
    .from("hybrid_projects")
    .select("id, owner_id, status, revision, last_edited_by_email")
    .eq("id", cloudProjectId)
    .maybeSingle();

  const existingRow = existing as Partial<CloudProjectRow> | null;
  if (existingRow) {
    const serverStatus = normalizeProjectReviewStatus(existingRow.status);
    if (isProjectLockedStatus(serverStatus)) {
      throw new CloudSyncConflictError(
        "PROJECT_LOCKED",
        "Proyek sedang terkunci karena berstatus Menunggu Review atau Disetujui (ACC). Buka revisi baru terlebih dahulu untuk mengubahnya.",
        typeof existingRow.revision === "number" ? existingRow.revision : undefined,
        existingRow.last_edited_by_email ?? null,
      );
    }
    const localHasMeta = hasLocalProjectCollabMeta(project.id) || hasLocalProjectCollabMeta(cloudProjectId);
    const localMeta = getProjectCollabMeta(project.id);
    if (
      localHasMeta &&
      typeof existingRow.revision === "number" &&
      existingRow.revision > localMeta.revision
    ) {
      throw new CloudSyncConflictError(
        "REVISION_CONFLICT",
        `Terdapat revisi terbaru di server (Rev ${existingRow.revision}). Muat versi terbaru tim atau simpan sebagai salinan baru agar tidak saling menimpa.`,
        existingRow.revision,
        existingRow.last_edited_by_email ?? null,
      );
    }
  }

  const resolvedOrgId =
    organizationId !== undefined ? organizationId : getProjectOrganizationId(project.id);
  const localRole = getProjectRole(project.id);

  if (localRole === "viewer") {
    throw new CloudSyncError(
      "VIEWER_ROLE",
      resolvedOrgId
        ? "Akun ini berperan sebagai viewer dan tidak punya hak tulis di workspace tersebut. Minta admin menaikkan peran ke engineer, atau duplikat proyek ke Personal."
        : "Akun ini berperan sebagai viewer pada proyek ini dan tidak memiliki hak tulis. Minta pemilik menaikkan peran ke editor, atau duplikat proyek sebagai salinan baru.",
      { projectId: project.id },
    );
  }

  const rowPayload: Record<string, unknown> = {
    id: cloudProjectId,
    project_name: projectName,
    schema_version: prepared.configJson.schemaVersion || "0.8",
    config_json: prepared.configJson,
    proposal_meta_json: proposalMeta ?? {},
  };

  if (existingRow?.owner_id && existingRow.owner_id !== trimmedUserId && localRole !== "editor" && !resolvedOrgId) {
    throw new CloudSyncError(
      "OWNER_MISMATCH",
      "Proyek cloud ini tercatat milik akun lain. Duplikat proyek lalu simpan sebagai salinan baru, atau login dengan akun pemiliknya.",
      { projectId: project.id },
    );
  }

  let writeError: unknown = null;
  if (existingRow) {
    const updatePayload: Record<string, unknown> = {
      project_name: projectName,
      schema_version: prepared.configJson.schemaVersion || "0.8",
      config_json: prepared.configJson,
      proposal_meta_json: proposalMeta ?? {},
    };
    if (organizationId !== undefined) {
      updatePayload.organization_id = organizationId;
    }
    const { error } = await client
      .from("hybrid_projects")
      .update(updatePayload)
      .eq("id", cloudProjectId);
    writeError = error;
  } else {
    rowPayload.owner_id = trimmedUserId;
    if (resolvedOrgId !== null) {
      rowPayload.organization_id = resolvedOrgId;
    }
    const { error } = await client.from("hybrid_projects").upsert(rowPayload, { onConflict: "id" });
    writeError = error;
  }

  if (writeError) {
    const msg = getErrorMessage(writeError);
    const supabaseCode = getSupabaseErrorCode(writeError);
    if (msg.includes("PROJECT_LOCKED_FOR_REVIEW_OR_APPROVAL")) {
      throw new CloudSyncConflictError(
        "PROJECT_LOCKED",
        "Proyek sedang terkunci karena berstatus Menunggu Review atau Disetujui (ACC). Buka revisi baru terlebih dahulu untuk mengubahnya.",
      );
    }
    if (isSessionExpiredError(writeError)) {
      throw new CloudSyncError(
        "SESSION_EXPIRED",
        "Sesi login berakhir. Silakan login ulang lalu coba Simpan lagi.",
        { projectId: project.id, supabaseCode },
      );
    }
    if (isRowLevelSecurityError(writeError)) {
      const rlsRuleHint = extractSafeRlsRuleHint(writeError);
      if (resolvedOrgId) {
        logCloudSyncRlsFailure({
          projectId: project.id,
          cloudProjectId,
          cause: "VIEWER_ROLE",
          supabaseCode,
          rlsRuleHint,
          hasExistingRow: Boolean(existingRow),
          hasOrganization: true,
        });
        throw new CloudSyncError(
          "VIEWER_ROLE",
          "Akun ini tidak punya hak tulis di workspace tersebut. Minta admin menaikkan peran ke engineer, atau duplikat proyek ke Personal.",
          { projectId: project.id, supabaseCode },
        );
      }
      logCloudSyncRlsFailure({
        projectId: project.id,
        cloudProjectId,
        cause: "OWNER_MISMATCH",
        supabaseCode,
        rlsRuleHint,
        hasExistingRow: Boolean(existingRow),
        hasOrganization: false,
      });
      throw new CloudSyncError(
        "OWNER_MISMATCH",
        "Proyek cloud ini milik akun lain dan tidak dapat ditimpa oleh akun saat ini. Duplikat proyek lalu simpan sebagai salinan baru, atau login dengan akun pemiliknya.",
        { projectId: project.id, supabaseCode },
      );
    }
    throw new CloudSyncError("SYNC_FAILED", `Simpan proyek ke cloud gagal: ${msg}`, {
      projectId: project.id,
      supabaseCode,
    });
  }

  const nextRevision =
    existingRow && typeof existingRow.revision === "number" ? existingRow.revision + 1 : 1;
  setLocalProjectCollabMeta(project.id, {
    status: existingRow ? normalizeProjectReviewStatus(existingRow.status) : "draft",
    revision: nextRevision,
  });
  if (cloudProjectId !== project.id) {
    setLocalProjectCollabMeta(cloudProjectId, {
      status: existingRow ? normalizeProjectReviewStatus(existingRow.status) : "draft",
      revision: nextRevision,
    });
  }

  if (resolvedOrgId !== undefined) {
    setLocalProjectOrganizationId(project.id, resolvedOrgId);
    if (cloudProjectId !== project.id) {
      setLocalProjectOrganizationId(cloudProjectId, resolvedOrgId);
    }
  }

  if (prepared.weatherCustomData) {
    await saveCloudArtifact(client, cloudProjectId, "weather_custom", prepared.weatherCustomData);
  }
  if (prepared.loadCsvText) {
    await saveCloudArtifact(client, cloudProjectId, "load_csv", prepared.loadCsvText);
  }

  markProjectSynced(project.id, cloudProjectId);
  return cloudProjectId;
}

export async function deleteCloudProject(client: SupabaseLikeClient, projectId: string): Promise<void> {
  const cloudProjectId = resolveCloudProjectId(projectId);
  const folders = [`${cloudProjectId}/runs`, `${cloudProjectId}/artifacts/weather_custom`, `${cloudProjectId}/artifacts/load_csv`, `${cloudProjectId}/artifacts/sweep`, `${cloudProjectId}/artifacts/sensitivity`];

  for (const folder of folders) {
    const { data: files } = await client.storage.from(ARTIFACTS_BUCKET).list(folder);
    if (files && files.length > 0) {
      const paths = files.map((f) => `${folder}/${f.name}`);
      await client.storage.from(ARTIFACTS_BUCKET).remove(paths);
    }
  }

  const { error } = await client.from("hybrid_projects").delete().eq("id", cloudProjectId);
  if (error) {
    throw new Error(`Hapus proyek cloud gagal: ${getErrorMessage(error)}`);
  }
}

export async function listCloudProjects(client: SupabaseLikeClient): Promise<CloudProjectRow[]> {
  const { data, error } = await client
    .from("hybrid_projects")
    .select("id, owner_id, organization_id, project_name, schema_version, config_json, proposal_meta_json, status, revision, last_edited_by_email, submitted_for_review_at, approved_at, approved_run_id, review_note, is_org_template, created_at, updated_at")
    .order("updated_at", { ascending: false });

  if (error) {
    throw new Error(`Muat daftar proyek cloud gagal: ${getErrorMessage(error)}`);
  }
  return (data ?? []) as CloudProjectRow[];
}

function stableJsonStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJsonStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJsonStringify(obj[k])}`).join(",")}}`;
}

function isSameLoadProfileForPreview(
  a: HybridProjectConfig["load_profile"] | undefined,
  b: HybridProjectConfig["load_profile"] | undefined,
): boolean {
  if (!a || !b) return false;
  if (a.mode === "csv" && b.mode === "csv" && b.csv_text === "" && a.csv_text !== "") {
    const aWithoutCsv = { ...a, csv_text: "" };
    return stableJsonStringify(aWithoutCsv) === stableJsonStringify(b);
  }
  return stableJsonStringify(a) === stableJsonStringify(b);
}

function isSameWeatherConfigForPreview(
  a: HybridProjectConfig,
  b: HybridProjectConfig,
): boolean {
  return (
    a.project.latitude === b.project.latitude &&
    a.project.longitude === b.project.longitude &&
    a.simulation.weather_source === b.simulation.weather_source &&
    a.simulation.weather_filename === b.simulation.weather_filename
  );
}

function mergeLocalPreviewsIntoCloudConfig(
  cloudConfig: HybridProjectConfig,
  localExisting: HybridProjectConfig | null,
): HybridProjectConfig {
  if (!localExisting) return cloudConfig;
  const next: HybridProjectConfig = { ...cloudConfig };
  if (
    !next.loadPreview &&
    localExisting.loadPreview &&
    isSameLoadProfileForPreview(localExisting.load_profile, next.load_profile)
  ) {
    next.loadPreview = localExisting.loadPreview;
  }
  if (
    !next.weatherPreview &&
    localExisting.weatherPreview &&
    isSameWeatherConfigForPreview(localExisting, next)
  ) {
    next.weatherPreview = localExisting.weatherPreview;
  }
  return next;
}

export async function syncCloudProjectsToLocalCache(client: SupabaseLikeClient): Promise<HybridProjectConfig[]> {
  const cloudRows = await listCloudProjects(client);
  let currentUserId: string | null = null;
  try {
    const { data: userData } = await client.auth.getUser();
    currentUserId = userData?.user?.id ?? null;
  } catch {
    currentUserId = null;
  }

  const membershipRoleByProject: Record<string, MemberRole> = {};
  if (currentUserId) {
    try {
      const { data: memberRows } = await client
        .from("hybrid_project_members")
        .select("project_id, role")
        .eq("user_id", currentUserId);
      if (Array.isArray(memberRows)) {
        for (const m of memberRows as Array<{ project_id?: string; role?: string }>) {
          if (m.project_id && (m.role === "editor" || m.role === "viewer")) {
            membershipRoleByProject[m.project_id] = m.role;
          }
        }
      }
    } catch {
      // Abaikan jika tabel anggota belum tersedia di mock minimal.
    }
  }

  const nextRoles: Record<string, ProjectRole> = { ...getProjectRolesMap() };
  const orgRoles = getOrganizationRolesMap();

  for (const row of cloudRows) {
    const localExisting = getProject(row.id);
    const cloudUpdated = Date.parse(row.updated_at);
    const localUpdated = localExisting ? Date.parse(localExisting.updatedAt) : 0;

    if (!localExisting || cloudUpdated >= localUpdated) {
      const merged: HybridProjectConfig = mergeLocalPreviewsIntoCloudConfig(
        {
          ...row.config_json,
          id: row.id,
          schemaVersion: (row.schema_version || row.config_json.schemaVersion || "0.8") as HybridProjectConfig["schemaVersion"],
          updatedAt: row.updated_at || row.config_json.updatedAt,
        },
        localExisting,
      );
      saveProject(merged);
      if (row.proposal_meta_json && Object.keys(row.proposal_meta_json).length > 0) {
        saveProposalMeta(row.id, row.proposal_meta_json as ReportProposalMeta);
      }
    }

    setLocalProjectOrganizationId(row.id, row.organization_id ?? null);
    setLocalProjectCollabMeta(row.id, collabMetaFromCloudRow(row));

    if (row.organization_id && orgRoles[row.organization_id]) {
      const orgRole = orgRoles[row.organization_id];
      nextRoles[row.id] = orgRole === "viewer" ? "viewer" : orgRole === "engineer" ? "editor" : "owner";
    } else if (currentUserId) {
      if (row.owner_id === currentUserId) {
        nextRoles[row.id] = "owner";
      } else if (membershipRoleByProject[row.id]) {
        nextRoles[row.id] = membershipRoleByProject[row.id];
      }
    }

    markProjectSynced(row.id, row.id);
  }

  writeJsonMap(PROJECT_ROLES_KEY, nextRoles);
  return listProjects();
}

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function listProjectMembers(
  client: SupabaseLikeClient,
  projectId: string,
): Promise<ProjectMemberRow[]> {
  const cloudProjectId = resolveCloudProjectId(projectId);
  const { data, error } = await client
    .from("hybrid_project_members")
    .select("id, project_id, user_id, role, invited_email, created_at")
    .eq("project_id", cloudProjectId)
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(`Muat daftar anggota proyek gagal: ${getErrorMessage(error)}`);
  }
  return (data ?? []) as ProjectMemberRow[];
}

export async function inviteProjectMember(
  client: SupabaseLikeClient,
  projectId: string,
  email: string,
  role: MemberRole,
): Promise<ProjectMemberRow> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!SIMPLE_EMAIL_RE.test(normalizedEmail)) {
    throw new Error("Format email tidak valid.");
  }
  const cloudProjectId = resolveCloudProjectId(projectId);
  const { data, error } = await client
    .from("hybrid_project_members")
    .insert({
      project_id: cloudProjectId,
      invited_email: normalizedEmail,
      role,
    })
    .select("id, project_id, user_id, role, invited_email, created_at")
    .single();

  if (error || !data) {
    throw new Error(`Undang anggota gagal: ${getErrorMessage(error)}`);
  }
  return data as ProjectMemberRow;
}

export async function updateProjectMemberRole(
  client: SupabaseLikeClient,
  memberId: string,
  role: MemberRole,
): Promise<ProjectMemberRow> {
  const { data, error } = await client
    .from("hybrid_project_members")
    .update({ role })
    .eq("id", memberId)
    .select("id, project_id, user_id, role, invited_email, created_at")
    .single();

  if (error || !data) {
    throw new Error(`Ubah peran anggota gagal: ${getErrorMessage(error)}`);
  }
  return data as ProjectMemberRow;
}

export async function removeProjectMember(
  client: SupabaseLikeClient,
  memberId: string,
): Promise<void> {
  const { error } = await client
    .from("hybrid_project_members")
    .delete()
    .eq("id", memberId);

  if (error) {
    throw new Error(`Hapus akses anggota gagal: ${getErrorMessage(error)}`);
  }
}

export async function claimPendingInvites(client: SupabaseLikeClient): Promise<number> {
  if (typeof client.rpc !== "function") return 0;
  try {
    const { data, error } = await client.rpc("hybrid_claim_pending_invites");
    if (error) return 0;
    return typeof data === "number" ? data : 0;
  } catch {
    return 0;
  }
}

export async function loadCloudProjectBundle(
  client: SupabaseLikeClient,
  projectId: string,
): Promise<HybridProjectConfig | null> {
  const cloudProjectId = resolveCloudProjectId(projectId);
  const { data: row, error } = await client
    .from("hybrid_projects")
    .select("id, owner_id, organization_id, project_name, schema_version, config_json, proposal_meta_json, status, revision, last_edited_by_email, submitted_for_review_at, approved_at, approved_run_id, review_note, is_org_template, created_at, updated_at")
    .eq("id", cloudProjectId)
    .maybeSingle();

  if (error || !row) return null;
  const typedRow = row as CloudProjectRow;
  setLocalProjectOrganizationId(typedRow.id, typedRow.organization_id ?? null);
  setLocalProjectCollabMeta(typedRow.id, collabMetaFromCloudRow(typedRow));
  if (projectId !== typedRow.id) {
    setLocalProjectOrganizationId(projectId, typedRow.organization_id ?? null);
    setLocalProjectCollabMeta(projectId, collabMetaFromCloudRow(typedRow));
  }
  const localExisting =
    getProject(typedRow.id) ?? (projectId !== typedRow.id ? getProject(projectId) : null);
  const cloudUpdated = Date.parse(typedRow.updated_at);
  const localUpdated = localExisting ? Date.parse(localExisting.updatedAt) : 0;

  if (localExisting && Number.isFinite(localUpdated) && Number.isFinite(cloudUpdated) && cloudUpdated < localUpdated) {
    return localExisting;
  }

  let config: HybridProjectConfig = mergeLocalPreviewsIntoCloudConfig(
    {
      ...typedRow.config_json,
      id: typedRow.id,
      schemaVersion: (typedRow.schema_version || typedRow.config_json.schemaVersion || "0.8") as HybridProjectConfig["schemaVersion"],
      updatedAt: typedRow.updated_at,
    },
    localExisting,
  );

  const { data: artifacts } = await client
    .from("hybrid_analysis_artifacts")
    .select("artifact_type, payload_json, storage_path, created_at")
    .eq("project_id", cloudProjectId)
    .order("created_at", { ascending: false });

  if (Array.isArray(artifacts)) {
    const seen = new Set<string>();
    for (const art of artifacts) {
      if (seen.has(art.artifact_type)) continue;
      seen.add(art.artifact_type);

      if (art.artifact_type === "weather_custom" && art.storage_path) {
        const weather = await downloadJsonFromArtifacts<HybridProjectConfig["simulation"]["weather_data"]>(
          client,
          art.storage_path,
        );
        if (weather) config.simulation.weather_data = weather;
      } else if (art.artifact_type === "load_csv" && art.storage_path) {
        const csvText = await downloadTextFromArtifacts(client, art.storage_path);
        if (csvText !== null) config.load_profile.csv_text = csvText;
      } else if (art.artifact_type === "sweep") {
        const payload = art.payload_json ?? (art.storage_path ? await downloadJsonFromArtifacts(client, art.storage_path) : null);
        if (payload) saveSweepResult(typedRow.id, payload as HybridSweepResult);
      } else if (art.artifact_type === "sensitivity") {
        const payload = art.payload_json ?? (art.storage_path ? await downloadJsonFromArtifacts(client, art.storage_path) : null);
        if (payload) saveSensitivityResult(typedRow.id, payload as HybridSensitivityResponse);
      }
    }
  }

  const savedConfig = saveProject(config);
  if (typedRow.proposal_meta_json && Object.keys(typedRow.proposal_meta_json).length > 0) {
    saveProposalMeta(typedRow.id, typedRow.proposal_meta_json as ReportProposalMeta);
  }

  const { data: latestRuns } = await client
    .from("hybrid_simulation_runs")
    .select("summary_json, hourly_storage_path, created_at")
    .eq("project_id", cloudProjectId)
    .order("created_at", { ascending: false })
    .limit(1);

  if (Array.isArray(latestRuns) && latestRuns.length > 0) {
    const run = latestRuns[0];
    const hourly = run.hourly_storage_path
      ? await downloadJsonFromArtifacts<HybridSimulateResponse["hourly_year_1"]>(client, run.hourly_storage_path)
      : null;
    const hydrated = hydrateSimulationResultFromCloud(run.summary_json, hourly);
    saveSimulationResult(typedRow.id, hydrated, config);
  }

  markProjectSynced(typedRow.id, typedRow.id);
  return savedConfig;
}

export function getLocalProjectsPendingCloudSync(): HybridProjectConfig[] {
  const locals = listProjects();
  const synced = loadSyncedProjectsMap();
  return locals.filter((p) => !synced[p.id]);
}

/**
 * Memigrasikan seluruh proyek lokal (beserta proposalMeta, hasil simulasi, sweep, sensitivity)
 * ke akun cloud secara idempoten. Data lokal TIDAK dihapus sebelum seluruh unggahan sukses.
 */
export async function migrateLocalProjectsToCloud(
  client: SupabaseLikeClient,
  userId: string,
): Promise<MigrationSummary> {
  const locals = listProjects();
  const syncedMap = loadSyncedProjectsMap();

  let migratedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const errors: string[] = [];

  for (const localProject of locals) {
    if (syncedMap[localProject.id]) {
      skippedCount += 1;
      continue;
    }

    try {
      const cloudProjectId = resolveCloudProjectId(localProject.id);
      const proposalMeta = loadStoredProposalMeta(localProject.id);

      await upsertCloudProject(client, userId, localProject, proposalMeta);

      const simResult = getSimulationResult(localProject.id);
      if (simResult) {
        await saveCloudSimulationRun(client, userId, cloudProjectId, simResult, localProject);
      }

      const sweepResult = getSweepResult(localProject.id);
      if (sweepResult) {
        await saveCloudArtifact(client, cloudProjectId, "sweep", sweepResult);
      }

      const sensitivityResult = getSensitivityResult(localProject.id);
      if (sensitivityResult) {
        await saveCloudArtifact(client, cloudProjectId, "sensitivity", sensitivityResult);
      }

      markProjectSynced(localProject.id, cloudProjectId);
      migratedCount += 1;
    } catch (err) {
      failedCount += 1;
      errors.push(`${localProject.project.project_name}: ${getErrorMessage(err)}`);
    }
  }

  return {
    migratedCount,
    skippedCount,
    failedCount,
    errors,
  };
}
