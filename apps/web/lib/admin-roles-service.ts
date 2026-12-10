import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isRootOwnerEmail,
  type PlatformActor,
  type PlatformRole,
} from "./admin-auth";
import { listAllAuthUsers } from "./admin-queries";

export interface PlatformRoleItem {
  userId: string;
  email: string;
  role: PlatformRole;
  grantedBy: string | null;
  isRootOwner: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertPlatformRoleSuccess {
  userId: string;
  email: string;
  role: PlatformRole;
  grantedBy: string;
  isRootOwner: boolean;
  action: "role_granted" | "role_updated";
}

export interface RemovePlatformRoleSuccess {
  userId: string;
  email: string;
  revokedRole: PlatformRole;
}

export type RoleServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 400 | 403 | 404 | 500; code: string; message: string };

const VALID_PLATFORM_ROLES = new Set<PlatformRole>([
  "platform_owner",
  "platform_admin",
  "platform_support",
]);

function isValidPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === "string" && VALID_PLATFORM_ROLES.has(value as PlatformRole);
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function countPlatformOwners(adminClient: SupabaseClient): Promise<number> {
  const { data, error } = await adminClient
    .from("platform_roles")
    .select("user_id")
    .eq("role", "platform_owner");

  if (error) {
    throw new Error(`Gagal menghitung platform_owner: ${error.message}`);
  }

  return (data ?? []).length;
}

async function writeRoleAuditLog(
  adminClient: SupabaseClient,
  params: {
    actor: PlatformActor;
    action: "role_granted" | "role_updated" | "role_revoked";
    targetId: string;
    metadata: Record<string, unknown>;
  },
): Promise<void> {
  const { error } = await adminClient.from("platform_audit_logs").insert({
    actor_id: params.actor.userId,
    actor_email: params.actor.email,
    actor_role: params.actor.role,
    action: params.action,
    target_type: "platform_role",
    target_id: params.targetId,
    reason: null,
    metadata_json: params.metadata,
  });

  if (error) {
    throw new Error(`Gagal menulis log audit peran: ${error.message}`);
  }
}

export async function listPlatformRoles(
  adminClient: SupabaseClient,
  ownerEmails: string[],
): Promise<{ items: PlatformRoleItem[] }> {
  const { data, error } = await adminClient
    .from("platform_roles")
    .select("user_id, email, role, granted_by, created_at, updated_at")
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(`Gagal memuat daftar peran platform: ${error.message}`);
  }

  const items: PlatformRoleItem[] = [];
  for (const row of data ?? []) {
    if (!isValidPlatformRole(row.role)) continue;
    const email = normalizeEmail(String(row.email ?? ""));
    items.push({
      userId: String(row.user_id),
      email,
      role: row.role,
      grantedBy: row.granted_by ? String(row.granted_by) : null,
      isRootOwner: isRootOwnerEmail(email, ownerEmails),
      createdAt: String(row.created_at ?? ""),
      updatedAt: String(row.updated_at ?? ""),
    });
  }

  return { items };
}

export async function upsertPlatformRole(
  adminClient: SupabaseClient,
  actor: PlatformActor,
  input: { email: string; role: PlatformRole },
  ownerEmails: string[],
): Promise<RoleServiceResult<UpsertPlatformRoleSuccess>> {
  const email = typeof input.email === "string" ? normalizeEmail(input.email) : "";
  if (!email || !email.includes("@")) {
    return {
      ok: false,
      status: 400,
      code: "invalid_email",
      message: "Email target tidak valid.",
    };
  }

  if (!isValidPlatformRole(input.role)) {
    return {
      ok: false,
      status: 400,
      code: "invalid_role",
      message: "Peran platform tidak valid.",
    };
  }

  if (isRootOwnerEmail(email, ownerEmails) && input.role !== "platform_owner") {
    return {
      ok: false,
      status: 403,
      code: "root_owner_protected",
      message: "Root owner di PLATFORM_OWNER_EMAILS tidak dapat diturunkan perannya.",
    };
  }

  const authUsers = await listAllAuthUsers(adminClient);
  const targetUser = authUsers.find(
    (user) => normalizeEmail(user.email ?? "") === email,
  );

  if (!targetUser) {
    return {
      ok: false,
      status: 404,
      code: "user_not_found",
      message: "Email target belum terdaftar di akun pengguna.",
    };
  }

  const { data: existingRole, error: selectError } = await adminClient
    .from("platform_roles")
    .select("user_id, role")
    .eq("user_id", targetUser.id)
    .maybeSingle();

  if (selectError) {
    return {
      ok: false,
      status: 500,
      code: "role_lookup_failed",
      message: `Gagal memeriksa peran saat ini: ${selectError.message}`,
    };
  }

  if (
    existingRole?.role === "platform_owner" &&
    input.role !== "platform_owner"
  ) {
    const ownerCount = await countPlatformOwners(adminClient);
    if (ownerCount <= 1) {
      return {
        ok: false,
        status: 400,
        code: "last_owner_protected",
        message: "Tidak dapat menurunkan platform_owner terakhir.",
      };
    }
  }

  const action: "role_granted" | "role_updated" = existingRole
    ? "role_updated"
    : "role_granted";

  const { error: upsertError } = await adminClient
    .from("platform_roles")
    .upsert(
      {
        user_id: targetUser.id,
        email,
        role: input.role,
        granted_by: actor.userId,
      },
      { onConflict: "user_id" },
    );

  if (upsertError) {
    return {
      ok: false,
      status: 500,
      code: "role_upsert_failed",
      message: `Gagal menyimpan peran platform: ${upsertError.message}`,
    };
  }

  await writeRoleAuditLog(adminClient, {
    actor,
    action,
    targetId: targetUser.id,
    metadata: {
      email,
      previousRole: existingRole?.role ?? null,
      newRole: input.role,
    },
  });

  return {
    ok: true,
    data: {
      userId: targetUser.id,
      email,
      role: input.role,
      grantedBy: actor.userId,
      isRootOwner: isRootOwnerEmail(email, ownerEmails),
      action,
    },
  };
}

export async function removePlatformRole(
  adminClient: SupabaseClient,
  actor: PlatformActor,
  targetUserId: string,
  ownerEmails: string[],
): Promise<RoleServiceResult<RemovePlatformRoleSuccess>> {
  const normalizedTargetId = targetUserId.trim();
  if (!normalizedTargetId) {
    return {
      ok: false,
      status: 400,
      code: "invalid_user_id",
      message: "ID pengguna target tidak valid.",
    };
  }

  const { data: existingRole, error: selectError } = await adminClient
    .from("platform_roles")
    .select("user_id, email, role")
    .eq("user_id", normalizedTargetId)
    .maybeSingle();

  if (selectError) {
    return {
      ok: false,
      status: 500,
      code: "role_lookup_failed",
      message: `Gagal memeriksa peran pengguna: ${selectError.message}`,
    };
  }

  if (!existingRole || !isValidPlatformRole(existingRole.role)) {
    return {
      ok: false,
      status: 404,
      code: "role_not_found",
      message: "Peran platform untuk pengguna ini tidak ditemukan.",
    };
  }

  const targetEmail = normalizeEmail(String(existingRole.email ?? ""));
  if (isRootOwnerEmail(targetEmail, ownerEmails)) {
    return {
      ok: false,
      status: 403,
      code: "root_owner_protected",
      message: "Root owner di PLATFORM_OWNER_EMAILS tidak dapat dihapus.",
    };
  }

  if (existingRole.role === "platform_owner") {
    const ownerCount = await countPlatformOwners(adminClient);
    if (ownerCount <= 1) {
      return {
        ok: false,
        status: 400,
        code: "last_owner_protected",
        message: "Tidak dapat menghapus platform_owner terakhir.",
      };
    }
  }

  const { error: deleteError } = await adminClient
    .from("platform_roles")
    .delete()
    .eq("user_id", normalizedTargetId);

  if (deleteError) {
    return {
      ok: false,
      status: 500,
      code: "role_delete_failed",
      message: `Gagal menghapus peran platform: ${deleteError.message}`,
    };
  }

  await writeRoleAuditLog(adminClient, {
    actor,
    action: "role_revoked",
    targetId: normalizedTargetId,
    metadata: {
      email: targetEmail,
      revokedRole: existingRole.role,
    },
  });

  return {
    ok: true,
    data: {
      userId: normalizedTargetId,
      email: targetEmail,
      revokedRole: existingRole.role,
    },
  };
}
