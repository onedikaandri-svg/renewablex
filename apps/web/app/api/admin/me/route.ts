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

  const actor = await resolvePlatformActor(adminClient, data.user, parseOwnerEmails());

  return Response.json(
    {
      role: actor?.role ?? null,
      isRootOwner: actor?.isRootOwner ?? false,
      email: data.user.email ?? "",
    },
    { status: 200 },
  );
}
