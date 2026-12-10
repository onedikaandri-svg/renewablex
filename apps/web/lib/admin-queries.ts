import type { SupabaseClient } from "@supabase/supabase-js";
import type { PlatformRole } from "./admin-auth";

export interface AdminOverviewMetrics {
  totalUsers: number;
  active7d: number;
  active30d: number;
  totalOrganizations: number;
  totalProjects: number;
  totalSimulations: number;
}

export interface AdminUserRow {
  id: string;
  email: string;
  createdAt: string;
  lastSignInAt: string | null;
  emailConfirmed: boolean;
  platformRole: PlatformRole | null;
  organizations: { id: string; name: string; role: string }[];
  projectCount: number;
  simulationCount: number;
  isSuspended: boolean;
  suspendedReason: string | null;
}

export interface AdminOrganizationRow {
  id: string;
  name: string;
  slug: string;
  creatorEmail: string | null;
  memberCount: number;
  projectCount: number;
  createdAt: string;
}

export interface AdminAuditLogRow {
  id: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string | null;
  metadataJson: Record<string, unknown>;
  createdAt: string;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AuthUserSummary {
  id: string;
  email?: string | null;
  created_at: string;
  last_sign_in_at?: string | null;
  email_confirmed_at?: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const VALID_PLATFORM_ROLES = new Set<PlatformRole>([
  "platform_owner",
  "platform_admin",
  "platform_support",
]);

function isValidPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === "string" && VALID_PLATFORM_ROLES.has(value as PlatformRole);
}

function normalizePositiveInt(value: number | undefined, fallback: number, max?: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1) {
    return fallback;
  }
  const floored = Math.floor(value);
  return max !== undefined ? Math.min(floored, max) : floored;
}

export function computeOverviewMetrics(params: {
  authUsers: AuthUserSummary[];
  totalOrganizations: number;
  totalProjects: number;
  totalSimulations: number;
  now?: Date;
}): AdminOverviewMetrics {
  const nowMs = (params.now ?? new Date()).getTime();
  let active7d = 0;
  let active30d = 0;

  for (const user of params.authUsers) {
    if (!user.last_sign_in_at) continue;
    const signInMs = Date.parse(user.last_sign_in_at);
    if (Number.isNaN(signInMs)) continue;
    const diff = nowMs - signInMs;
    if (diff <= 7 * DAY_MS) {
      active7d += 1;
    }
    if (diff <= 30 * DAY_MS) {
      active30d += 1;
    }
  }

  return {
    totalUsers: params.authUsers.length,
    active7d,
    active30d,
    totalOrganizations: params.totalOrganizations,
    totalProjects: params.totalProjects,
    totalSimulations: params.totalSimulations,
  };
}

export function buildAdminUserRows(params: {
  authUsers: AuthUserSummary[];
  organizations: { id: string; name: string }[];
  organizationMembers: { organization_id: string; user_id: string | null; role: string }[];
  projects: { id: string; owner_id: string }[];
  simulations: { id: string; owner_id: string }[];
  platformRoles: { user_id: string; role: string }[];
  accountStatuses?: { user_id: string; is_suspended: boolean; reason: string | null }[];
  query?: string;
  page?: number;
  pageSize?: number;
}): PaginatedResult<AdminUserRow> {
  const page = normalizePositiveInt(params.page, 1);
  const pageSize = normalizePositiveInt(params.pageSize, 50, 100);
  const normalizedQuery = (params.query ?? "").trim().toLowerCase();

  const orgNameById = new Map<string, string>();
  for (const org of params.organizations) {
    orgNameById.set(org.id, org.name);
  }

  const orgsByUserId = new Map<string, { id: string; name: string; role: string }[]>();
  for (const member of params.organizationMembers) {
    if (!member.user_id) continue;
    const orgName = orgNameById.get(member.organization_id);
    if (!orgName) continue;
    const list = orgsByUserId.get(member.user_id) ?? [];
    list.push({
      id: member.organization_id,
      name: orgName,
      role: member.role,
    });
    orgsByUserId.set(member.user_id, list);
  }

  const projectCountByUserId = new Map<string, number>();
  for (const project of params.projects) {
    projectCountByUserId.set(
      project.owner_id,
      (projectCountByUserId.get(project.owner_id) ?? 0) + 1,
    );
  }

  const simulationCountByUserId = new Map<string, number>();
  for (const sim of params.simulations) {
    simulationCountByUserId.set(
      sim.owner_id,
      (simulationCountByUserId.get(sim.owner_id) ?? 0) + 1,
    );
  }

  const roleByUserId = new Map<string, PlatformRole>();
  for (const entry of params.platformRoles) {
    if (isValidPlatformRole(entry.role)) {
      roleByUserId.set(entry.user_id, entry.role);
    }
  }

  const statusByUserId = new Map<string, { isSuspended: boolean; reason: string | null }>();
  for (const entry of params.accountStatuses ?? []) {
    const isSuspended = Boolean(entry.is_suspended);
    statusByUserId.set(entry.user_id, {
      isSuspended,
      reason: isSuspended && typeof entry.reason === "string" ? entry.reason : null,
    });
  }

  const allRows: AdminUserRow[] = params.authUsers.map((user) => {
    const status = statusByUserId.get(user.id);
    return {
      id: user.id,
      email: user.email ?? "",
      createdAt: user.created_at,
      lastSignInAt: user.last_sign_in_at ?? null,
      emailConfirmed: Boolean(user.email_confirmed_at && user.email_confirmed_at.trim().length > 0),
      platformRole: roleByUserId.get(user.id) ?? null,
      organizations: orgsByUserId.get(user.id) ?? [],
      projectCount: projectCountByUserId.get(user.id) ?? 0,
      simulationCount: simulationCountByUserId.get(user.id) ?? 0,
      isSuspended: status?.isSuspended ?? false,
      suspendedReason: status?.reason ?? null,
    };
  });

  const filtered = normalizedQuery
    ? allRows.filter(
        (row) =>
          row.email.toLowerCase().includes(normalizedQuery) ||
          row.organizations.some((org) => org.name.toLowerCase().includes(normalizedQuery)),
      )
    : allRows;

  const total = filtered.length;
  const start = (page - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);

  return {
    items,
    total,
    page,
    pageSize,
  };
}

export function buildAdminOrganizationRows(params: {
  organizations: {
    id: string;
    name: string;
    slug: string;
    created_by: string | null;
    created_at: string;
  }[];
  organizationMembers: { organization_id: string; user_id: string | null }[];
  projects: { id: string; organization_id: string | null }[];
  authUsers: { id: string; email?: string | null }[];
  query?: string;
  page?: number;
  pageSize?: number;
}): PaginatedResult<AdminOrganizationRow> {
  const page = normalizePositiveInt(params.page, 1);
  const pageSize = normalizePositiveInt(params.pageSize, 50, 100);
  const normalizedQuery = (params.query ?? "").trim().toLowerCase();

  const memberCountByOrgId = new Map<string, number>();
  for (const member of params.organizationMembers) {
    if (!member.user_id) continue;
    memberCountByOrgId.set(
      member.organization_id,
      (memberCountByOrgId.get(member.organization_id) ?? 0) + 1,
    );
  }

  const projectCountByOrgId = new Map<string, number>();
  for (const project of params.projects) {
    if (!project.organization_id) continue;
    projectCountByOrgId.set(
      project.organization_id,
      (projectCountByOrgId.get(project.organization_id) ?? 0) + 1,
    );
  }

  const emailByUserId = new Map<string, string>();
  for (const user of params.authUsers) {
    if (user.email) {
      emailByUserId.set(user.id, user.email);
    }
  }

  const allRows: AdminOrganizationRow[] = params.organizations.map((org) => ({
    id: org.id,
    name: org.name,
    slug: org.slug,
    creatorEmail: org.created_by ? (emailByUserId.get(org.created_by) ?? null) : null,
    memberCount: memberCountByOrgId.get(org.id) ?? 0,
    projectCount: projectCountByOrgId.get(org.id) ?? 0,
    createdAt: org.created_at,
  }));

  const filtered = normalizedQuery
    ? allRows.filter(
        (row) =>
          row.name.toLowerCase().includes(normalizedQuery) ||
          row.slug.toLowerCase().includes(normalizedQuery) ||
          (row.creatorEmail ?? "").toLowerCase().includes(normalizedQuery),
      )
    : allRows;

  const total = filtered.length;
  const start = (page - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);

  return {
    items,
    total,
    page,
    pageSize,
  };
}

export async function listAllAuthUsers(adminClient: SupabaseClient): Promise<AuthUserSummary[]> {
  const perPage = 1000;
  let page = 1;
  const allUsers: AuthUserSummary[] = [];

  while (true) {
    const { data, error } = await adminClient.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error) {
      throw new Error(`Gagal memuat daftar pengguna auth: ${error.message}`);
    }

    const batch = data?.users ?? [];
    for (const user of batch) {
      allUsers.push({
        id: user.id,
        email: user.email ?? null,
        created_at: user.created_at,
        last_sign_in_at: user.last_sign_in_at ?? null,
        email_confirmed_at: user.email_confirmed_at ?? null,
      });
    }

    if (batch.length < perPage) {
      break;
    }
    page += 1;
  }

  return allUsers;
}

export async function fetchAdminOverview(
  adminClient: SupabaseClient,
): Promise<AdminOverviewMetrics> {
  const [authUsers, orgsRes, projectsRes, simsRes] = await Promise.all([
    listAllAuthUsers(adminClient),
    adminClient.from("organizations").select("id", { count: "exact", head: true }),
    adminClient.from("hybrid_projects").select("id", { count: "exact", head: true }),
    adminClient.from("hybrid_simulation_runs").select("id", { count: "exact", head: true }),
  ]);

  if (orgsRes.error) {
    throw new Error(`Gagal menghitung organisasi: ${orgsRes.error.message}`);
  }
  if (projectsRes.error) {
    throw new Error(`Gagal menghitung proyek: ${projectsRes.error.message}`);
  }
  if (simsRes.error) {
    throw new Error(`Gagal menghitung simulasi: ${simsRes.error.message}`);
  }

  return computeOverviewMetrics({
    authUsers,
    totalOrganizations: orgsRes.count ?? 0,
    totalProjects: projectsRes.count ?? 0,
    totalSimulations: simsRes.count ?? 0,
  });
}

export async function fetchAdminUsers(
  adminClient: SupabaseClient,
  params: { query?: string; page?: number; pageSize?: number },
): Promise<PaginatedResult<AdminUserRow>> {
  const [authUsers, orgsRes, membersRes, projectsRes, simsRes, rolesRes, statusesRes] =
    await Promise.all([
      listAllAuthUsers(adminClient),
      adminClient.from("organizations").select("id, name"),
      adminClient.from("organization_members").select("organization_id, user_id, role"),
      adminClient.from("hybrid_projects").select("id, owner_id"),
      adminClient.from("hybrid_simulation_runs").select("id, owner_id"),
      adminClient.from("platform_roles").select("user_id, role"),
      adminClient.from("user_account_status").select("user_id, is_suspended, reason"),
    ]);

  if (orgsRes.error) {
    throw new Error(`Gagal memuat organisasi: ${orgsRes.error.message}`);
  }
  if (membersRes.error) {
    throw new Error(`Gagal memuat keanggotaan organisasi: ${membersRes.error.message}`);
  }
  if (projectsRes.error) {
    throw new Error(`Gagal memuat proyek: ${projectsRes.error.message}`);
  }
  if (simsRes.error) {
    throw new Error(`Gagal memuat simulasi: ${simsRes.error.message}`);
  }
  if (rolesRes.error) {
    throw new Error(`Gagal memuat peran platform: ${rolesRes.error.message}`);
  }
  if (statusesRes.error) {
    throw new Error(`Gagal memuat status akun: ${statusesRes.error.message}`);
  }

  return buildAdminUserRows({
    authUsers,
    organizations: orgsRes.data ?? [],
    organizationMembers: membersRes.data ?? [],
    projects: projectsRes.data ?? [],
    simulations: simsRes.data ?? [],
    platformRoles: rolesRes.data ?? [],
    accountStatuses: statusesRes.data ?? [],
    query: params.query,
    page: params.page,
    pageSize: params.pageSize,
  });
}

export async function fetchAdminOrganizations(
  adminClient: SupabaseClient,
  params: { query?: string; page?: number; pageSize?: number },
): Promise<PaginatedResult<AdminOrganizationRow>> {
  const [authUsers, orgsRes, membersRes, projectsRes] = await Promise.all([
    listAllAuthUsers(adminClient),
    adminClient
      .from("organizations")
      .select("id, name, slug, created_by, created_at")
      .order("created_at", { ascending: false }),
    adminClient.from("organization_members").select("organization_id, user_id"),
    adminClient.from("hybrid_projects").select("id, organization_id"),
  ]);

  if (orgsRes.error) {
    throw new Error(`Gagal memuat organisasi: ${orgsRes.error.message}`);
  }
  if (membersRes.error) {
    throw new Error(`Gagal memuat keanggotaan organisasi: ${membersRes.error.message}`);
  }
  if (projectsRes.error) {
    throw new Error(`Gagal memuat proyek: ${projectsRes.error.message}`);
  }

  return buildAdminOrganizationRows({
    organizations: orgsRes.data ?? [],
    organizationMembers: membersRes.data ?? [],
    projects: projectsRes.data ?? [],
    authUsers,
    query: params.query,
    page: params.page,
    pageSize: params.pageSize,
  });
}

export async function fetchAdminAuditLogs(
  adminClient: SupabaseClient,
  params: { page?: number; pageSize?: number },
): Promise<PaginatedResult<AdminAuditLogRow>> {
  const page = normalizePositiveInt(params.page, 1);
  const pageSize = normalizePositiveInt(params.pageSize, 50, 100);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const { data, count, error } = await adminClient
    .from("platform_audit_logs")
    .select(
      "id, actor_email, actor_role, action, target_type, target_id, reason, metadata_json, created_at",
      { count: "exact" },
    )
    .order("created_at", { ascending: false })
    .range(from, to);

  if (error) {
    throw new Error(`Gagal memuat log audit platform: ${error.message}`);
  }

  const items: AdminAuditLogRow[] = (data ?? []).map((row) => ({
    id: String(row.id),
    actorEmail: String(row.actor_email ?? ""),
    actorRole: String(row.actor_role ?? ""),
    action: String(row.action ?? ""),
    targetType: String(row.target_type ?? ""),
    targetId: String(row.target_id ?? ""),
    reason: typeof row.reason === "string" ? row.reason : null,
    metadataJson:
      row.metadata_json && typeof row.metadata_json === "object" && !Array.isArray(row.metadata_json)
        ? (row.metadata_json as Record<string, unknown>)
        : {},
    createdAt: String(row.created_at ?? ""),
  }));

  return {
    items,
    total: count ?? 0,
    page,
    pageSize,
  };
}
