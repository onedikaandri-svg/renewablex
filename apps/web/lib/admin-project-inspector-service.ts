import type { SupabaseClient } from "@supabase/supabase-js";
import type { PlatformActor } from "./admin-auth";

export type ProjectAccessRole = "owner" | "organization" | "shared";

export interface AdminAccessibleProjectRow {
  id: string;
  projectName: string;
  ownerId: string;
  organizationId: string | null;
  organizationName: string | null;
  status: string;
  updatedAt: string;
  simulationCount: number;
  accessRole: ProjectAccessRole;
}

export interface AdminProjectInspectSnapshot {
  project: {
    id: string;
    projectName: string;
    ownerId: string;
    ownerEmail: string | null;
    organizationId: string | null;
    organizationName: string | null;
    schemaVersion: string;
    status: string;
    revision: number;
    configJson: Record<string, unknown>;
    proposalMetaJson: Record<string, unknown>;
    createdAt: string;
    updatedAt: string;
  };
  latestRun: {
    id: string;
    configHash: string;
    engineVersion: string;
    contractVersion: string;
    summaryJson: Record<string, unknown>;
    createdAt: string;
  } | null;
  activityLogs: {
    id: string;
    actorEmail: string;
    action: string;
    summary: string;
    createdAt: string;
  }[];
}

interface RawAccessibleProjectRow {
  id: string;
  owner_id: string;
  organization_id: string | null;
  project_name: string;
  status: string;
  updated_at: string;
}

interface RawInspectProjectRow extends RawAccessibleProjectRow {
  schema_version: string;
  config_json: unknown;
  proposal_meta_json: unknown;
  revision: number;
  created_at: string;
}

interface RawSimulationRunRow {
  id: string;
  config_hash: string;
  engine_version: string;
  contract_version: string;
  summary_json: unknown;
  created_at: string;
}

interface RawActivityLogRow {
  id: string;
  actor_email: string | null;
  action: string;
  metadata_json: unknown;
  created_at: string;
}

const PROJECT_LIST_COLUMNS =
  "id, owner_id, organization_id, project_name, status, updated_at";

const PROJECT_INSPECT_COLUMNS =
  "id, owner_id, organization_id, project_name, schema_version, config_json, proposal_meta_json, status, revision, created_at, updated_at";

function asJsonObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

function formatActivitySummary(action: string, metadataRaw: unknown): string {
  const metadata = asJsonObject(metadataRaw);
  const note =
    typeof metadata.note === "string" && metadata.note.trim().length > 0
      ? metadata.note.trim()
      : null;
  const status =
    typeof metadata.status === "string" && metadata.status.trim().length > 0
      ? metadata.status.trim()
      : null;

  if (note && status) {
    return `${action} (${status}): ${note}`;
  }
  if (note) {
    return `${action}: ${note}`;
  }
  if (status) {
    return `${action} (${status})`;
  }
  return action;
}

async function fetchOrganizationNamesById(
  adminClient: SupabaseClient,
  orgIds: string[],
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (orgIds.length === 0) return result;

  const { data, error } = await adminClient
    .from("organizations")
    .select("id, name")
    .in("id", orgIds);

  if (error) {
    throw new Error("Gagal memuat nama organisasi.");
  }

  for (const row of (data ?? []) as { id: string; name: string }[]) {
    if (row.id && row.name) {
      result.set(row.id, row.name);
    }
  }

  return result;
}

async function fetchSimulationCountsByProjectId(
  adminClient: SupabaseClient,
  projectIds: string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (projectIds.length === 0) return counts;

  const { data, error } = await adminClient
    .from("hybrid_simulation_runs")
    .select("project_id")
    .in("project_id", projectIds);

  if (error) {
    throw new Error("Gagal memuat jumlah simulasi proyek.");
  }

  for (const row of (data ?? []) as { project_id: string }[]) {
    if (!row.project_id) continue;
    counts.set(row.project_id, (counts.get(row.project_id) ?? 0) + 1);
  }

  return counts;
}

async function buildAccessibleProjectRows(
  adminClient: SupabaseClient,
  projects: RawAccessibleProjectRow[],
  roleResolver: (projectId: string) => ProjectAccessRole,
  errorMessage: string,
): Promise<AdminAccessibleProjectRow[]> {
  if (projects.length === 0) return [];

  const orgIds = Array.from(
    new Set(
      projects
        .map((row) => row.organization_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  );
  const projectIds = projects.map((row) => row.id);

  try {
    const [orgNameMap, simCountMap] = await Promise.all([
      fetchOrganizationNamesById(adminClient, orgIds),
      fetchSimulationCountsByProjectId(adminClient, projectIds),
    ]);

    return projects
      .map((row) => ({
        id: row.id,
        projectName: row.project_name,
        ownerId: row.owner_id,
        organizationId: row.organization_id ?? null,
        organizationName: row.organization_id
          ? (orgNameMap.get(row.organization_id) ?? null)
          : null,
        status: row.status,
        updatedAt: row.updated_at,
        simulationCount: simCountMap.get(row.id) ?? 0,
        accessRole: roleResolver(row.id),
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    throw new Error(errorMessage);
  }
}

export async function listUserAccessibleProjects(
  adminClient: SupabaseClient,
  userId: string,
): Promise<AdminAccessibleProjectRow[]> {
  const normalizedUserId = userId.trim();
  if (!normalizedUserId) return [];

  const [ownedRes, orgMemberRes, sharedMemberRes] = await Promise.all([
    adminClient
      .from("hybrid_projects")
      .select(PROJECT_LIST_COLUMNS)
      .eq("owner_id", normalizedUserId),
    adminClient
      .from("organization_members")
      .select("organization_id")
      .eq("user_id", normalizedUserId),
    adminClient
      .from("hybrid_project_members")
      .select("project_id")
      .eq("user_id", normalizedUserId),
  ]);

  if (ownedRes.error || orgMemberRes.error || sharedMemberRes.error) {
    throw new Error("Gagal memuat daftar proyek pengguna.");
  }

  const ownedRows = (ownedRes.data ?? []) as RawAccessibleProjectRow[];
  const orgIds = Array.from(
    new Set(
      ((orgMemberRes.data ?? []) as { organization_id: string | null }[])
        .map((row) => row.organization_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  );
  const sharedProjectIds = Array.from(
    new Set(
      ((sharedMemberRes.data ?? []) as { project_id: string | null }[])
        .map((row) => row.project_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  );

  const [orgProjectsRes, sharedProjectsRes] = await Promise.all([
    orgIds.length > 0
      ? adminClient
          .from("hybrid_projects")
          .select(PROJECT_LIST_COLUMNS)
          .in("organization_id", orgIds)
      : Promise.resolve({ data: [], error: null }),
    sharedProjectIds.length > 0
      ? adminClient
          .from("hybrid_projects")
          .select(PROJECT_LIST_COLUMNS)
          .in("id", sharedProjectIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (orgProjectsRes.error || sharedProjectsRes.error) {
    throw new Error("Gagal memuat daftar proyek pengguna.");
  }

  const projectById = new Map<string, RawAccessibleProjectRow>();
  const roleById = new Map<string, ProjectAccessRole>();

  // Insert in reverse priority order or guard by priority: owner > organization > shared.
  for (const row of ownedRows) {
    projectById.set(row.id, row);
    roleById.set(row.id, "owner");
  }

  for (const row of (orgProjectsRes.data ?? []) as RawAccessibleProjectRow[]) {
    if (!projectById.has(row.id)) {
      projectById.set(row.id, row);
      roleById.set(row.id, "organization");
    }
  }

  for (const row of (sharedProjectsRes.data ?? []) as RawAccessibleProjectRow[]) {
    if (!projectById.has(row.id)) {
      projectById.set(row.id, row);
      roleById.set(row.id, "shared");
    }
  }

  return buildAccessibleProjectRows(
    adminClient,
    Array.from(projectById.values()),
    (projectId) => roleById.get(projectId) ?? "shared",
    "Gagal memuat daftar proyek pengguna.",
  );
}

export async function listOrganizationProjects(
  adminClient: SupabaseClient,
  orgId: string,
): Promise<AdminAccessibleProjectRow[]> {
  const normalizedOrgId = orgId.trim();
  if (!normalizedOrgId) return [];

  const { data, error } = await adminClient
    .from("hybrid_projects")
    .select(PROJECT_LIST_COLUMNS)
    .eq("organization_id", normalizedOrgId);

  if (error) {
    throw new Error("Gagal memuat daftar proyek organisasi.");
  }

  return buildAccessibleProjectRows(
    adminClient,
    (data ?? []) as RawAccessibleProjectRow[],
    () => "organization",
    "Gagal memuat daftar proyek organisasi.",
  );
}

export async function inspectProjectReadOnly(
  adminClient: SupabaseClient,
  actor: PlatformActor,
  projectId: string,
  reason: string,
): Promise<
  | { ok: true; snapshot: AdminProjectInspectSnapshot }
  | { ok: false; status: 400 | 404; code: string; message: string }
> {
  const trimmedReason = reason.trim();
  if (trimmedReason.length < 5) {
    return {
      ok: false,
      status: 400,
      code: "invalid_reason",
      message: "Alasan inspeksi minimal 5 karakter.",
    };
  }

  const normalizedProjectId = projectId.trim();
  if (!normalizedProjectId) {
    return {
      ok: false,
      status: 400,
      code: "invalid_project_id",
      message: "Format ID proyek tidak valid.",
    };
  }

  const { data: projectRow, error: projectError } = await adminClient
    .from("hybrid_projects")
    .select(PROJECT_INSPECT_COLUMNS)
    .eq("id", normalizedProjectId)
    .maybeSingle();

  if (projectError) {
    if (projectError.code === "22P02") {
      return {
        ok: false,
        status: 400,
        code: "invalid_project_id",
        message: "Format ID proyek tidak valid.",
      };
    }
    throw new Error("Gagal memuat detail proyek.");
  }

  if (!projectRow) {
    return {
      ok: false,
      status: 404,
      code: "project_not_found",
      message: "Proyek tidak ditemukan.",
    };
  }

  const project = projectRow as RawInspectProjectRow;

  const [ownerResult, orgResult, latestRunResult, activityLogsResult] =
    await Promise.all([
      adminClient.auth.admin.getUserById(project.owner_id),
      project.organization_id
        ? adminClient
            .from("organizations")
            .select("name")
            .eq("id", project.organization_id)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      adminClient
        .from("hybrid_simulation_runs")
        .select(
          "id, config_hash, engine_version, contract_version, summary_json, created_at",
        )
        .eq("project_id", normalizedProjectId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      adminClient
        .from("project_activity_logs")
        .select("id, actor_email, action, metadata_json, created_at")
        .eq("project_id", normalizedProjectId)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

  if (orgResult.error || latestRunResult.error || activityLogsResult.error) {
    throw new Error("Gagal memuat ringkasan inspeksi proyek.");
  }

  const ownerEmail =
    !ownerResult.error && ownerResult.data?.user?.email
      ? ownerResult.data.user.email
      : null;

  const orgName =
    orgResult.data && typeof orgResult.data.name === "string"
      ? orgResult.data.name
      : null;

  const latestRunRow = latestRunResult.data as RawSimulationRunRow | null;
  const activityRows = (activityLogsResult.data ?? []) as RawActivityLogRow[];

  const { error: auditError } = await adminClient
    .from("platform_audit_logs")
    .insert({
      actor_id: actor.userId,
      actor_email: actor.email,
      actor_role: actor.role,
      action: "project_inspected",
      target_type: "project",
      target_id: normalizedProjectId,
      reason: trimmedReason,
      metadata_json: {
        projectName: project.project_name,
        ownerId: project.owner_id,
        organizationId: project.organization_id ?? null,
      },
    });

  if (auditError) {
    throw new Error("Gagal menulis log audit inspeksi proyek.");
  }

  return {
    ok: true,
    snapshot: {
      project: {
        id: project.id,
        projectName: project.project_name,
        ownerId: project.owner_id,
        ownerEmail,
        organizationId: project.organization_id ?? null,
        organizationName: orgName,
        schemaVersion: project.schema_version,
        status: project.status,
        revision: project.revision,
        configJson: asJsonObject(project.config_json),
        proposalMetaJson: asJsonObject(project.proposal_meta_json),
        createdAt: project.created_at,
        updatedAt: project.updated_at,
      },
      latestRun: latestRunRow
        ? {
            id: latestRunRow.id,
            configHash: latestRunRow.config_hash,
            engineVersion: latestRunRow.engine_version,
            contractVersion: latestRunRow.contract_version,
            summaryJson: asJsonObject(latestRunRow.summary_json),
            createdAt: latestRunRow.created_at,
          }
        : null,
      activityLogs: activityRows.map((log) => ({
        id: log.id,
        actorEmail: log.actor_email ?? "Sistem",
        action: log.action,
        summary: formatActivitySummary(log.action, log.metadata_json),
        createdAt: log.created_at,
      })),
    },
  };
}
