import {
  createSupabaseAdminClient,
  parseOwnerEmails,
  resolvePlatformActor,
} from "@/lib/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

function describeServerKeyRole(): string {
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  if (!key) return "empty";
  if (key.startsWith("sb_publishable_")) return "sb_publishable";
  if (key.startsWith("sb_secret_")) return "sb_secret";
  const parts = key.split(".");
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { role?: unknown };
      if (typeof payload.role === "string") return `jwt:${payload.role}`;
    } catch {
      return "jwt:invalid";
    }
  }
  return "unknown_format";
}

export async function GET(request: Request): Promise<Response> {
  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return Response.json(
      {
        code: "admin_not_configured",
        message: "Konfigurasi admin server belum tersedia.",
      },
      { status: 503 },
    );
  }

  const token = extractBearerToken(request);
  if (!token) {
    return Response.json(
      {
        code: "missing_bearer_token",
        message: "Token otorisasi Bearer tidak ditemukan.",
      },
      { status: 401 },
    );
  }

  const { data, error } = await adminClient.auth.getUser(token);
  if (error || !data?.user) {
    return Response.json(
      {
        code: "invalid_session",
        message: "Sesi pengguna tidak valid atau sudah kedaluwarsa.",
      },
      { status: 401 },
    );
  }

  try {
    const { data: statusRow, error: statusError } = await adminClient
      .from("user_account_status")
      .select("is_suspended")
      .eq("user_id", data.user.id)
      .maybeSingle();

    if (!statusError && statusRow?.is_suspended === true) {
      return Response.json(
        {
          code: "account_suspended",
          message: "Akun Anda sedang ditangguhkan.",
        },
        { status: 403 },
      );
    }
  } catch {
    // Ignore missing table or mock client without user_account_status stub.
  }

  const actor = await resolvePlatformActor(adminClient, data.user, parseOwnerEmails());

  if (!actor) {
    const { error: probeError } = await adminClient
      .from("platform_roles")
      .select("role")
      .eq("user_id", data.user.id)
      .maybeSingle();

    if (probeError) {
      const keyRole = describeServerKeyRole();
      return Response.json(
        {
          code: "admin_role_lookup_failed",
          message: `Gagal memeriksa peran platform (${probeError.code ?? "DB_ERROR"}: ${probeError.message}; keyRole=${keyRole}). Periksa konfigurasi kunci server Supabase.`,
        },
        { status: 500 },
      );
    }
  }

  return Response.json(
    {
      role: actor?.role ?? null,
      isRootOwner: actor?.isRootOwner ?? false,
      email: data.user.email ?? "",
    },
    { status: 200 },
  );
}
