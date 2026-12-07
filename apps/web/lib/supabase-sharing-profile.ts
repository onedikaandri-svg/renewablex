import { resolveCloudProjectId, type SupabaseLikeClient } from "@/lib/supabase-hybrid-sync";
import type { OrganizationInviteRole } from "@/lib/supabase-organizations";

export interface OrganizationInviteLinkRow {
  id: string;
  organization_id: string;
  token: string;
  role: OrganizationInviteRole;
  created_by: string | null;
  expires_at: string;
  max_uses: number | null;
  use_count: number;
  revoked_at: string | null;
  created_at: string;
}

export interface ProjectShareLinkRow {
  id: string;
  project_id: string;
  token: string;
  label: string | null;
  edition: "client";
  created_by: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface SharedProjectSnapshot {
  project_id: string;
  project_name: string;
  schema_version: string;
  status: string;
  revision: number;
  approved_at: string | null;
  proposal_meta_json: Record<string, unknown> | null;
  updated_at: string;
  edition: string;
  label: string | null;
  organization_profile: {
    legal_name: string | null;
    address: string | null;
    default_prepared_by: string | null;
    default_footer_note: string | null;
  } | null;
  simulation_run: {
    id: string;
    engine_version: string;
    contract_version: string;
    summary_json: Record<string, unknown>;
    created_at: string;
  } | null;
}

export interface OrganizationProfileRow {
  organization_id: string;
  legal_name: string | null;
  address: string | null;
  logo_storage_path: string | null;
  default_prepared_by: string | null;
  default_footer_note: string | null;
  default_currency_code: "IDR" | "USD" | "JPY";
  updated_at: string;
}

export interface UserNotificationRow {
  id: string;
  user_id: string;
  organization_id: string | null;
  project_id: string | null;
  kind:
    | "invite_received"
    | "review_requested"
    | "project_approved"
    | "changes_requested"
    | "comment_added";
  title: string;
  body: string | null;
  read_at: string | null;
  created_at: string;
}

function getErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  if (error instanceof Error) return error.message;
  return "Terjadi galat tidak dikenal.";
}

export function generateSecureToken(length = 32): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const targetLen = Math.max(24, Math.min(128, length));
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(targetLen);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  }
  let out = "";
  for (let i = 0; i < targetLen; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

export async function listOrganizationInviteLinks(
  client: SupabaseLikeClient,
  organizationId: string,
): Promise<OrganizationInviteLinkRow[]> {
  const { data, error } = await client
    .from("organization_invite_links")
    .select("id, organization_id, token, role, created_by, expires_at, max_uses, use_count, revoked_at, created_at")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(`Muat tautan undangan gagal: ${getErrorMessage(error)}`);
  }
  return (data ?? []) as OrganizationInviteLinkRow[];
}

export async function createOrganizationInviteLink(
  client: SupabaseLikeClient,
  organizationId: string,
  role: OrganizationInviteRole,
  expiresInDays = 7,
  maxUses: number | null = null,
): Promise<OrganizationInviteLinkRow> {
  const { data: userData } = await client.auth.getUser();
  const userId = userData?.user?.id ?? null;
  const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000).toISOString();
  const token = generateSecureToken(32);

  const { data, error } = await client
    .from("organization_invite_links")
    .insert({
      organization_id: organizationId,
      token,
      role,
      created_by: userId,
      expires_at: expiresAt,
      max_uses: maxUses,
    })
    .select("id, organization_id, token, role, created_by, expires_at, max_uses, use_count, revoked_at, created_at")
    .single();

  if (error || !data) {
    throw new Error(`Buat tautan undangan gagal: ${getErrorMessage(error)}`);
  }
  return data as OrganizationInviteLinkRow;
}

export async function revokeOrganizationInviteLink(
  client: SupabaseLikeClient,
  linkId: string,
): Promise<void> {
  const { error } = await client
    .from("organization_invite_links")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", linkId);

  if (error) {
    throw new Error(`Cabut tautan undangan gagal: ${getErrorMessage(error)}`);
  }
}

export async function acceptOrganizationInviteLink(
  client: SupabaseLikeClient,
  token: string,
): Promise<string> {
  if (typeof client.rpc !== "function") {
    throw new Error("RPC org_accept_invite_link tidak tersedia.");
  }
  const { data, error } = await client.rpc("org_accept_invite_link", {
    p_token: token.trim(),
  });
  if (error || typeof data !== "string") {
    throw new Error(`Gabung organisasi lewat tautan gagal: ${getErrorMessage(error)}`);
  }
  return data;
}

export async function listProjectShareLinks(
  client: SupabaseLikeClient,
  projectId: string,
): Promise<ProjectShareLinkRow[]> {
  const cloudProjectId = resolveCloudProjectId(projectId);
  const { data, error } = await client
    .from("project_share_links")
    .select("id, project_id, token, label, edition, created_by, expires_at, revoked_at, created_at")
    .eq("project_id", cloudProjectId)
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(`Muat tautan berbagi klien gagal: ${getErrorMessage(error)}`);
  }
  return (data ?? []) as ProjectShareLinkRow[];
}

export async function createProjectShareLink(
  client: SupabaseLikeClient,
  projectId: string,
  label?: string,
  expiresInDays: number | null = 30,
): Promise<ProjectShareLinkRow> {
  const { data: userData } = await client.auth.getUser();
  const userId = userData?.user?.id ?? null;
  const cloudProjectId = resolveCloudProjectId(projectId);
  const token = generateSecureToken(32);
  const expiresAt =
    expiresInDays && expiresInDays > 0
      ? new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000).toISOString()
      : null;

  const { data, error } = await client
    .from("project_share_links")
    .insert({
      project_id: cloudProjectId,
      token,
      label: label?.trim() ? label.trim() : null,
      edition: "client",
      created_by: userId,
      expires_at: expiresAt,
    })
    .select("id, project_id, token, label, edition, created_by, expires_at, revoked_at, created_at")
    .single();

  if (error || !data) {
    throw new Error(`Buat tautan berbagi klien gagal: ${getErrorMessage(error)}`);
  }
  return data as ProjectShareLinkRow;
}

export async function revokeProjectShareLink(
  client: SupabaseLikeClient,
  linkId: string,
): Promise<void> {
  const { error } = await client
    .from("project_share_links")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", linkId);

  if (error) {
    throw new Error(`Cabut tautan berbagi klien gagal: ${getErrorMessage(error)}`);
  }
}

export async function fetchSharedProjectSnapshot(
  client: SupabaseLikeClient,
  token: string,
): Promise<SharedProjectSnapshot> {
  if (typeof client.rpc !== "function") {
    throw new Error("RPC hybrid_get_shared_project_snapshot tidak tersedia.");
  }
  const { data, error } = await client.rpc("hybrid_get_shared_project_snapshot", {
    p_token: token.trim(),
  });
  if (error || !data || typeof data !== "object") {
    throw new Error(`Muat ringkasan proyek bersama gagal: ${getErrorMessage(error)}`);
  }
  return data as SharedProjectSnapshot;
}

export async function getOrganizationProfile(
  client: SupabaseLikeClient,
  organizationId: string,
): Promise<OrganizationProfileRow | null> {
  const { data, error } = await client
    .from("organization_profiles")
    .select(
      "organization_id, legal_name, address, logo_storage_path, default_prepared_by, default_footer_note, default_currency_code, updated_at",
    )
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (error) {
    throw new Error(`Muat profil organisasi gagal: ${getErrorMessage(error)}`);
  }
  return (data as OrganizationProfileRow | null) ?? null;
}

const SAFE_LOGO_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_LOGO_DATA_URL_LENGTH = 180_000;

export function validateOrganizationLogoDataUrl(input: string | null | undefined): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed || trimmed.length > MAX_LOGO_DATA_URL_LENGTH) return null;
  if (!SAFE_LOGO_DATA_URL_RE.test(trimmed)) return null;
  return trimmed;
}

export async function upsertOrganizationProfile(
  client: SupabaseLikeClient,
  organizationId: string,
  profile: {
    legal_name?: string | null;
    address?: string | null;
    logo_storage_path?: string | null;
    default_prepared_by?: string | null;
    default_footer_note?: string | null;
    default_currency_code?: "IDR" | "USD" | "JPY";
  },
): Promise<OrganizationProfileRow> {
  const safeLogo =
    profile.logo_storage_path !== undefined
      ? validateOrganizationLogoDataUrl(profile.logo_storage_path)
      : undefined;

  const payload: Record<string, unknown> = {
    organization_id: organizationId,
    legal_name: profile.legal_name?.trim() ? profile.legal_name.trim().slice(0, 160) : null,
    address: profile.address?.trim() ? profile.address.trim().slice(0, 500) : null,
    default_prepared_by: profile.default_prepared_by?.trim()
      ? profile.default_prepared_by.trim().slice(0, 120)
      : null,
    default_footer_note: profile.default_footer_note?.trim()
      ? profile.default_footer_note.trim().slice(0, 500)
      : null,
    default_currency_code: profile.default_currency_code ?? "IDR",
  };
  if (safeLogo !== undefined) {
    payload.logo_storage_path = safeLogo;
  }

  const { data, error } = await client
    .from("organization_profiles")
    .upsert(payload, { onConflict: "organization_id" })
    .select(
      "organization_id, legal_name, address, logo_storage_path, default_prepared_by, default_footer_note, default_currency_code, updated_at",
    )
    .single();

  if (error || !data) {
    throw new Error(`Simpan profil organisasi gagal: ${getErrorMessage(error)}`);
  }
  return data as OrganizationProfileRow;
}

export async function leaveOrganization(
  client: SupabaseLikeClient,
  organizationId: string,
): Promise<void> {
  if (typeof client.rpc !== "function") {
    throw new Error("RPC org_leave_organization tidak tersedia.");
  }
  const { error } = await client.rpc("org_leave_organization", {
    p_org_id: organizationId,
  });
  if (error) {
    throw new Error(`Keluar dari organisasi gagal: ${getErrorMessage(error)}`);
  }
}

export async function transferOrganizationOwnership(
  client: SupabaseLikeClient,
  organizationId: string,
  targetUserId: string,
): Promise<void> {
  if (typeof client.rpc !== "function") {
    throw new Error("RPC org_transfer_ownership tidak tersedia.");
  }
  const { error } = await client.rpc("org_transfer_ownership", {
    p_org_id: organizationId,
    p_target_user_id: targetUserId,
  });
  if (error) {
    throw new Error(`Alihkan kepemilikan organisasi gagal: ${getErrorMessage(error)}`);
  }
}

export async function listUserNotifications(
  client: SupabaseLikeClient,
  limit = 25,
): Promise<UserNotificationRow[]> {
  const { data: userData } = await client.auth.getUser();
  if (!userData?.user?.id) return [];

  const { data, error } = await client
    .from("user_notifications")
    .select("id, user_id, organization_id, project_id, kind, title, body, read_at, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(`Muat notifikasi gagal: ${getErrorMessage(error)}`);
  }
  return (data ?? []) as UserNotificationRow[];
}

export async function markNotificationRead(
  client: SupabaseLikeClient,
  notificationId: string,
): Promise<void> {
  const { error } = await client
    .from("user_notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", notificationId);

  if (error) {
    throw new Error(`Tandai notifikasi dibaca gagal: ${getErrorMessage(error)}`);
  }
}

export async function dispatchOrganizationNotifications(
  client: SupabaseLikeClient,
  params: {
    projectId: string;
    organizationId?: string | null;
    kind: UserNotificationRow["kind"];
    title: string;
    body?: string | null;
    targetRoles?: Array<"owner" | "admin" | "engineer" | "viewer">;
  },
): Promise<void> {
  try {
    if (!params.organizationId) return;
    const { data: userData } = await client.auth.getUser();
    const actorId = userData?.user?.id ?? null;

    const { data: members } = await client
      .from("organization_members")
      .select("user_id, role")
      .eq("organization_id", params.organizationId);

    if (!Array.isArray(members) || members.length === 0) return;

    const recipients = new Set<string>();
    for (const m of members as Array<{ user_id?: string | null; role?: string }>) {
      if (!m.user_id) continue;
      if (actorId && m.user_id === actorId) continue;
      if (params.targetRoles && m.role && !params.targetRoles.includes(m.role as "owner" | "admin" | "engineer" | "viewer")) {
        continue;
      }
      recipients.add(m.user_id);
    }

    if (recipients.size === 0) return;

    const rows = Array.from(recipients).map((uid) => ({
      user_id: uid,
      organization_id: params.organizationId,
      project_id: resolveCloudProjectId(params.projectId),
      kind: params.kind,
      title: params.title.slice(0, 200),
      body: params.body ? params.body.slice(0, 1000) : null,
    }));

    await client.from("user_notifications").insert(rows);
  } catch {
    // Pengiriman notifikasi bersifat best-effort agar tidak mengganggu alur utama.
  }
}

export async function markAllNotificationsRead(client: SupabaseLikeClient): Promise<void> {
  const { data: userData } = await client.auth.getUser();
  const userId = userData?.user?.id;
  if (!userId) return;

  const { error } = await client
    .from("user_notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", userId)
    .is("read_at", null);

  if (error) {
    throw new Error(`Tandai semua notifikasi dibaca gagal: ${getErrorMessage(error)}`);
  }
}
