import type { SupabaseClient } from "@supabase/supabase-js";
import { isRootOwnerEmail, type PlatformActor } from "./admin-auth";

export type SuspendUserResult =
  | { ok: true; userId: string; isSuspended: true; reason: string }
  | { ok: false; status: 400 | 403 | 404; code: string; message: string };

export type UnsuspendUserResult =
  | { ok: true; userId: string; isSuspended: false }
  | { ok: false; status: 403 | 404; code: string; message: string };

async function writeAccountAuditLog(
  adminClient: SupabaseClient,
  params: {
    actor: PlatformActor;
    action: "user_suspended" | "user_unsuspended";
    targetId: string;
    reason: string | null;
    metadata: Record<string, unknown>;
  },
): Promise<void> {
  const { error } = await adminClient.from("platform_audit_logs").insert({
    actor_id: params.actor.userId,
    actor_email: params.actor.email,
    actor_role: params.actor.role,
    action: params.action,
    target_type: "user_account",
    target_id: params.targetId,
    reason: params.reason,
    metadata_json: params.metadata,
  });

  if (error) {
    throw new Error(`Gagal menulis log audit akun: ${error.message}`);
  }
}

export async function suspendUserAccount(
  adminClient: SupabaseClient,
  actor: PlatformActor,
  targetUserId: string,
  reason: string,
  ownerEmails: string[],
): Promise<SuspendUserResult> {
  const normalizedTargetId = targetUserId.trim();
  const trimmedReason = reason.trim();

  if (trimmedReason.length < 5) {
    return {
      ok: false,
      status: 400,
      code: "invalid_reason",
      message: "Alasan penangguhan minimal 5 karakter.",
    };
  }

  if (!normalizedTargetId || actor.userId === normalizedTargetId) {
    return {
      ok: false,
      status: 400,
      code: "self_suspend_forbidden",
      message: "Anda tidak dapat menangguhkan akun Anda sendiri.",
    };
  }

  const { data: userData, error: userError } =
    await adminClient.auth.admin.getUserById(normalizedTargetId);
  if (userError || !userData?.user) {
    return {
      ok: false,
      status: 404,
      code: "user_not_found",
      message: "Pengguna target tidak ditemukan.",
    };
  }

  const targetEmail = (userData.user.email ?? "").trim().toLowerCase();
  if (targetEmail && isRootOwnerEmail(targetEmail, ownerEmails)) {
    return {
      ok: false,
      status: 403,
      code: "root_owner_protected",
      message: "Pemilik root platform tidak dapat ditangguhkan.",
    };
  }

  const { data: targetRoleRow, error: roleError } = await adminClient
    .from("platform_roles")
    .select("role")
    .eq("user_id", normalizedTargetId)
    .maybeSingle();

  if (roleError) {
    throw new Error(`Gagal memeriksa peran pengguna target: ${roleError.message}`);
  }

  const targetRole = typeof targetRoleRow?.role === "string" ? targetRoleRow.role : null;
  if (targetRole === "platform_owner" && actor.role !== "platform_owner") {
    return {
      ok: false,
      status: 403,
      code: "forbidden_suspend_owner",
      message: "Hanya pemilik platform yang dapat menangguhkan pemilik platform lain.",
    };
  }

  const { error: banError } = await adminClient.auth.admin.updateUserById(
    normalizedTargetId,
    { ban_duration: "876000h" },
  );
  if (banError) {
    throw new Error(`Gagal memblokir akses auth pengguna: ${banError.message}`);
  }

  const { error: upsertError } = await adminClient
    .from("user_account_status")
    .upsert(
      {
        user_id: normalizedTargetId,
        is_suspended: true,
        reason: trimmedReason,
        suspended_by: actor.userId,
        suspended_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );

  if (upsertError) {
    throw new Error(`Gagal menyimpan status penangguhan akun: ${upsertError.message}`);
  }

  await writeAccountAuditLog(adminClient, {
    actor,
    action: "user_suspended",
    targetId: normalizedTargetId,
    reason: trimmedReason,
    metadata: {
      targetEmail,
      targetRole,
    },
  });

  return {
    ok: true,
    userId: normalizedTargetId,
    isSuspended: true,
    reason: trimmedReason,
  };
}

export async function unsuspendUserAccount(
  adminClient: SupabaseClient,
  actor: PlatformActor,
  targetUserId: string,
): Promise<UnsuspendUserResult> {
  const normalizedTargetId = targetUserId.trim();

  const { data: userData, error: userError } =
    await adminClient.auth.admin.getUserById(normalizedTargetId);
  if (userError || !userData?.user) {
    return {
      ok: false,
      status: 404,
      code: "user_not_found",
      message: "Pengguna target tidak ditemukan.",
    };
  }

  const targetEmail = (userData.user.email ?? "").trim().toLowerCase();

  const { data: targetRoleRow, error: roleError } = await adminClient
    .from("platform_roles")
    .select("role")
    .eq("user_id", normalizedTargetId)
    .maybeSingle();

  if (roleError) {
    throw new Error(`Gagal memeriksa peran pengguna target: ${roleError.message}`);
  }

  const targetRole = typeof targetRoleRow?.role === "string" ? targetRoleRow.role : null;
  if (targetRole === "platform_owner" && actor.role !== "platform_owner") {
    return {
      ok: false,
      status: 403,
      code: "forbidden_suspend_owner",
      message: "Hanya pemilik platform yang dapat memulihkan akun pemilik platform lain.",
    };
  }

  const { error: unbanError } = await adminClient.auth.admin.updateUserById(
    normalizedTargetId,
    { ban_duration: "none" },
  );
  if (unbanError) {
    throw new Error(`Gagal memulihkan akses auth pengguna: ${unbanError.message}`);
  }

  const { error: upsertError } = await adminClient
    .from("user_account_status")
    .upsert(
      {
        user_id: normalizedTargetId,
        is_suspended: false,
        reason: null,
        suspended_by: null,
        suspended_at: null,
      },
      { onConflict: "user_id" },
    );

  if (upsertError) {
    throw new Error(`Gagal memulihkan status akun: ${upsertError.message}`);
  }

  await writeAccountAuditLog(adminClient, {
    actor,
    action: "user_unsuspended",
    targetId: normalizedTargetId,
    reason: null,
    metadata: {
      targetEmail,
    },
  });

  return {
    ok: true,
    userId: normalizedTargetId,
    isSuspended: false,
  };
}
