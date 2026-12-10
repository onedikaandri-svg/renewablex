import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseEnvConfig } from "./supabase-client";

export type PlatformRole = "platform_owner" | "platform_admin" | "platform_support";

export interface PlatformActor {
  userId: string;
  email: string;
  role: PlatformRole;
  isRootOwner: boolean;
}

export type AdminAuthResult =
  | { ok: true; actor: PlatformActor; adminClient: SupabaseClient }
  | { ok: false; status: 401 | 403 | 503; code: string; message: string };

const VALID_PLATFORM_ROLES = new Set<PlatformRole>([
  "platform_owner",
  "platform_admin",
  "platform_support",
]);

function isValidPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === "string" && VALID_PLATFORM_ROLES.has(value as PlatformRole);
}

export function parseOwnerEmails(raw?: string): string[] {
  const source = raw ?? process.env.PLATFORM_OWNER_EMAILS ?? "";
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of source.split(",")) {
    const normalized = part.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }

  return result;
}

export function isRootOwnerEmail(email: string, ownerEmails: string[]): boolean {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return ownerEmails.some((candidate) => candidate.trim().toLowerCase() === normalized);
}

export function createSupabaseAdminClient(override?: {
  url?: string;
  serviceRoleKey?: string;
}): SupabaseClient | null {
  const rawUrl =
    override?.url ??
    process.env.NEXT_PUBLIC_SUPABASE_URL ??
    process.env.SUPABASE_URL ??
    "";
  const { url } = getSupabaseEnvConfig({ url: rawUrl });
  const serviceRoleKey = (
    override?.serviceRoleKey ??
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    ""
  ).trim();

  if (!url || !serviceRoleKey) {
    return null;
  }

  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function resolvePlatformActor(
  adminClient: SupabaseClient,
  user: { id: string; email?: string | null; email_confirmed_at?: string | null },
  ownerEmails: string[],
): Promise<PlatformActor | null> {
  const email = (user.email ?? "").trim().toLowerCase();
  if (!user.id || !email) {
    return null;
  }

  const isRootOwner = isRootOwnerEmail(email, ownerEmails);

  const { data: existingRole, error: selectError } = await adminClient
    .from("platform_roles")
    .select("user_id, email, role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (selectError) {
    return null;
  }

  if (existingRole && isValidPlatformRole(existingRole.role)) {
    return {
      userId: user.id,
      email: typeof existingRole.email === "string" && existingRole.email.trim()
        ? existingRole.email.trim().toLowerCase()
        : email,
      role: existingRole.role,
      isRootOwner,
    };
  }

  if (!isRootOwner) {
    return null;
  }

  // Require verified email before auto-bootstrapping root owner privileges.
  if (!user.email_confirmed_at || user.email_confirmed_at.trim().length === 0) {
    return null;
  }

  const { error: upsertError } = await adminClient
    .from("platform_roles")
    .upsert(
      {
        user_id: user.id,
        email,
        role: "platform_owner",
        granted_by: user.id,
      },
      { onConflict: "user_id" },
    );

  if (upsertError) {
    return null;
  }

  await adminClient.from("platform_audit_logs").insert({
    actor_id: user.id,
    actor_email: email,
    actor_role: "platform_owner",
    action: "bootstrap_owner",
    target_type: "platform_role",
    target_id: user.id,
    reason: "Auto-bootstrapped from PLATFORM_OWNER_EMAILS",
    metadata_json: {
      email,
      source: "PLATFORM_OWNER_EMAILS",
    },
  });

  return {
    userId: user.id,
    email,
    role: "platform_owner",
    isRootOwner: true,
  };
}

function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

export async function requirePlatformRole(
  request: Request,
  allowedRoles: PlatformRole[],
  deps?: { adminClient?: SupabaseClient | null; ownerEmails?: string[] },
): Promise<AdminAuthResult> {
  const adminClient =
    deps && "adminClient" in deps ? (deps.adminClient ?? null) : createSupabaseAdminClient();

  if (!adminClient) {
    return {
      ok: false,
      status: 503,
      code: "admin_not_configured",
      message: "Konfigurasi admin server belum tersedia.",
    };
  }

  const token = extractBearerToken(request);
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: "missing_bearer_token",
      message: "Token otorisasi Bearer tidak ditemukan.",
    };
  }

  const { data, error } = await adminClient.auth.getUser(token);
  if (error || !data?.user) {
    return {
      ok: false,
      status: 401,
      code: "invalid_session",
      message: "Sesi pengguna tidak valid atau sudah kedaluwarsa.",
    };
  }

  const ownerEmails = deps?.ownerEmails ?? parseOwnerEmails();
  const actor = await resolvePlatformActor(adminClient, data.user, ownerEmails);

  if (!actor || !allowedRoles.includes(actor.role)) {
    return {
      ok: false,
      status: 403,
      code: "forbidden_platform_role",
      message: "Akun tidak memiliki izin peran platform untuk aksi ini.",
    };
  }

  try {
    const { data: statusRow, error: statusError } = await adminClient
      .from("user_account_status")
      .select("is_suspended")
      .eq("user_id", data.user.id)
      .maybeSingle();

    if (!statusError && statusRow?.is_suspended === true) {
      return {
        ok: false,
        status: 403,
        code: "account_suspended",
        message: "Akun Anda sedang ditangguhkan.",
      };
    }
  } catch {
    // Ignore missing table or mock client without user_account_status stub.
  }

  return {
    ok: true,
    actor,
    adminClient,
  };
}
