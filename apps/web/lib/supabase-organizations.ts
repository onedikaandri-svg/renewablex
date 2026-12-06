import {
  clearOrganizationRoles,
  getOrganizationRolesMap,
  getProjectOrganizationId,
  getProjectOrganizationMap,
  resolveCloudProjectId,
  saveOrganizationRolesMap,
  setLocalProjectOrganizationId,
  type OrgRoleValue,
  type SupabaseLikeClient,
} from "@/lib/supabase-hybrid-sync";

export {
  clearOrganizationRoles,
  getOrganizationRolesMap,
  getProjectOrganizationId,
  getProjectOrganizationMap,
  saveOrganizationRolesMap,
  setLocalProjectOrganizationId,
};

export type OrganizationRole = OrgRoleValue;
export type OrganizationInviteRole = "admin" | "engineer" | "viewer";

export const PERSONAL_WORKSPACE_ID = "personal";
export const ORGANIZATION_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const ACTIVE_WORKSPACE_KEY = "renewablex.hybrid.active_workspace.v1";
const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface OrganizationRow {
  id: string;
  name: string;
  slug: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrganizationWithRole extends OrganizationRow {
  role: OrganizationRole;
}

export interface OrganizationMemberRow {
  id: string;
  organization_id: string;
  user_id: string | null;
  invited_email: string;
  role: OrganizationRole;
  created_at: string;
}

export interface SlugValidationResult {
  valid: boolean;
  reason?: "empty" | "too_short" | "too_long" | "invalid_format";
}

function getLocalStorageSafe(): Storage | null {
  if (typeof window === "undefined" || !window.localStorage) return null;
  return window.localStorage;
}

function getErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  if (error instanceof Error) return error.message;
  return "Terjadi galat tidak dikenal.";
}

export function normalizeOrganizationSlug(input: string): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned.slice(0, 80).replace(/-+$/g, "");
}

export function validateOrganizationSlug(slug: string): SlugValidationResult {
  const trimmed = slug.trim();
  if (!trimmed) {
    return { valid: false, reason: "empty" };
  }
  if (trimmed.length < 2) {
    return { valid: false, reason: "too_short" };
  }
  if (trimmed.length > 80) {
    return { valid: false, reason: "too_long" };
  }
  if (!ORGANIZATION_SLUG_RE.test(trimmed)) {
    return { valid: false, reason: "invalid_format" };
  }
  return { valid: true };
}

export function normalizeOrganizationRole(role: string | null | undefined): OrganizationRole {
  if (role === "owner" || role === "admin" || role === "engineer" || role === "viewer") {
    return role;
  }
  return "viewer";
}

export function canManageOrganization(role: OrganizationRole | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

export function canWriteOrganizationProjects(role: OrganizationRole | null | undefined): boolean {
  return role === "owner" || role === "admin" || role === "engineer";
}

export function loadActiveWorkspaceId(): string {
  const storage = getLocalStorageSafe();
  if (!storage) return PERSONAL_WORKSPACE_ID;
  const raw = storage.getItem(ACTIVE_WORKSPACE_KEY);
  return raw && raw.trim().length > 0 ? raw.trim() : PERSONAL_WORKSPACE_ID;
}

export function saveActiveWorkspaceId(workspaceId: string): void {
  const storage = getLocalStorageSafe();
  if (!storage) return;
  storage.setItem(ACTIVE_WORKSPACE_KEY, workspaceId || PERSONAL_WORKSPACE_ID);
}

export async function listMyOrganizations(
  client: SupabaseLikeClient,
): Promise<OrganizationWithRole[]> {
  const { data: userData } = await client.auth.getUser();
  const userId = userData?.user?.id;
  if (!userId) return [];

  const [{ data: orgRows, error: orgErr }, { data: memberRows, error: memberErr }] = await Promise.all([
    client
      .from("organizations")
      .select("id, name, slug, created_by, created_at, updated_at")
      .order("name", { ascending: true }),
    client
      .from("organization_members")
      .select("organization_id, role")
      .eq("user_id", userId),
  ]);

  if (orgErr) {
    throw new Error(`Muat daftar organisasi gagal: ${getErrorMessage(orgErr)}`);
  }
  if (memberErr) {
    throw new Error(`Muat peran organisasi gagal: ${getErrorMessage(memberErr)}`);
  }

  const roleByOrgId: Record<string, OrganizationRole> = {};
  if (Array.isArray(memberRows)) {
    for (const m of memberRows as Array<{ organization_id?: string; role?: string }>) {
      if (m.organization_id) {
        roleByOrgId[m.organization_id] = normalizeOrganizationRole(m.role);
      }
    }
  }

  const list: OrganizationWithRole[] = ((orgRows ?? []) as OrganizationRow[]).map((org) => {
    const role = roleByOrgId[org.id] ?? (org.created_by === userId ? "owner" : "viewer");
    roleByOrgId[org.id] = role;
    return {
      ...org,
      role,
    };
  });

  saveOrganizationRolesMap(roleByOrgId);
  return list;
}

export async function createOrganization(
  client: SupabaseLikeClient,
  name: string,
  slug?: string,
): Promise<OrganizationWithRole> {
  const trimmedName = name.trim();
  if (!trimmedName || trimmedName.length > 120) {
    throw new Error("Nama organisasi wajib diisi (1 sampai 120 karakter).");
  }

  const finalSlug = slug !== undefined ? slug.trim().toLowerCase() : normalizeOrganizationSlug(trimmedName);
  const slugCheck = validateOrganizationSlug(finalSlug);
  if (!slugCheck.valid) {
    throw new Error("Slug organisasi harus terdiri dari huruf kecil, angka, atau tanda hubung (2 sampai 80 karakter).");
  }

  const { data: userData } = await client.auth.getUser();
  const user = userData?.user;
  if (!user?.id) {
    throw new Error("Pengguna belum masuk ke akun cloud.");
  }

  const { data: orgData, error: orgError } = await client
    .from("organizations")
    .insert({
      name: trimmedName,
      slug: finalSlug,
      created_by: user.id,
    })
    .select("id, name, slug, created_by, created_at, updated_at")
    .single();

  if (orgError || !orgData) {
    throw new Error(`Buat organisasi gagal: ${getErrorMessage(orgError)}`);
  }

  const org = orgData as OrganizationRow;
  const ownerEmail = (user.email ?? `${user.id}@local.invalid`).trim().toLowerCase();

  // Kebijakan RLS 0005_organizations.sql mensyaratkan pembuat menyisipkan baris owner awal di organization_members.
  const { error: memberError } = await client
    .from("organization_members")
    .insert({
      organization_id: org.id,
      user_id: user.id,
      invited_email: ownerEmail,
      role: "owner",
    });

  if (memberError) {
    throw new Error(`Inisialisasi pemilik organisasi gagal: ${getErrorMessage(memberError)}`);
  }

  const rolesMap = getOrganizationRolesMap();
  rolesMap[org.id] = "owner";
  saveOrganizationRolesMap(rolesMap);

  return {
    ...org,
    role: "owner",
  };
}

export async function listOrganizationMembers(
  client: SupabaseLikeClient,
  organizationId: string,
): Promise<OrganizationMemberRow[]> {
  const { data, error } = await client
    .from("organization_members")
    .select("id, organization_id, user_id, invited_email, role, created_at")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(`Muat anggota organisasi gagal: ${getErrorMessage(error)}`);
  }

  return ((data ?? []) as OrganizationMemberRow[]).map((row) => ({
    ...row,
    role: normalizeOrganizationRole(row.role),
  }));
}

export async function inviteOrganizationMember(
  client: SupabaseLikeClient,
  organizationId: string,
  email: string,
  role: OrganizationRole,
): Promise<OrganizationMemberRow> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!SIMPLE_EMAIL_RE.test(normalizedEmail)) {
    throw new Error("Format email tidak valid.");
  }

  const normalizedRole = normalizeOrganizationRole(role);
  const { data, error } = await client
    .from("organization_members")
    .insert({
      organization_id: organizationId,
      invited_email: normalizedEmail,
      role: normalizedRole,
    })
    .select("id, organization_id, user_id, invited_email, role, created_at")
    .single();

  if (error || !data) {
    throw new Error(`Undang anggota organisasi gagal: ${getErrorMessage(error)}`);
  }

  const row = data as OrganizationMemberRow;
  return {
    ...row,
    role: normalizeOrganizationRole(row.role),
  };
}

export async function updateOrganizationMemberRole(
  client: SupabaseLikeClient,
  memberId: string,
  role: OrganizationRole,
): Promise<OrganizationMemberRow> {
  const normalizedRole = normalizeOrganizationRole(role);
  const { data, error } = await client
    .from("organization_members")
    .update({ role: normalizedRole })
    .eq("id", memberId)
    .select("id, organization_id, user_id, invited_email, role, created_at")
    .single();

  if (error || !data) {
    throw new Error(`Ubah peran anggota organisasi gagal: ${getErrorMessage(error)}`);
  }

  const row = data as OrganizationMemberRow;
  return {
    ...row,
    role: normalizeOrganizationRole(row.role),
  };
}

export async function removeOrganizationMember(
  client: SupabaseLikeClient,
  memberId: string,
): Promise<void> {
  const { error } = await client
    .from("organization_members")
    .delete()
    .eq("id", memberId);

  if (error) {
    throw new Error(`Hapus anggota organisasi gagal: ${getErrorMessage(error)}`);
  }
}

export async function claimPendingOrgInvites(client: SupabaseLikeClient): Promise<number> {
  if (typeof client.rpc !== "function") return 0;
  try {
    const { data, error } = await client.rpc("org_claim_pending_invites");
    if (error) return 0;
    return typeof data === "number" ? data : 0;
  } catch {
    return 0;
  }
}

export async function setProjectOrganization(
  client: SupabaseLikeClient,
  projectId: string,
  organizationId: string | null,
): Promise<void> {
  const cloudProjectId = resolveCloudProjectId(projectId);
  const { error } = await client
    .from("hybrid_projects")
    .update({ organization_id: organizationId })
    .eq("id", cloudProjectId);

  if (error) {
    throw new Error(`Pindahkan proyek ke organisasi gagal: ${getErrorMessage(error)}`);
  }

  setLocalProjectOrganizationId(projectId, organizationId);
  if (cloudProjectId !== projectId) {
    setLocalProjectOrganizationId(cloudProjectId, organizationId);
  }
}
