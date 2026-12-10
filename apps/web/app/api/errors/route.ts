import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/admin-auth";
import {
  recordSimulationError,
  validateSimulationErrorInput,
} from "@/lib/admin-errors-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

type ErrorAuthResult =
  | {
      ok: true;
      adminClient: SupabaseClient;
      user: { id: string; email: string | null };
    }
  | {
      ok: false;
      response: Response;
    };

async function authenticateUser(request: Request): Promise<ErrorAuthResult> {
  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return {
      ok: false,
      response: Response.json(
        {
          code: "admin_not_configured",
          message: "Konfigurasi admin server belum tersedia.",
        },
        { status: 503 },
      ),
    };
  }

  const token = extractBearerToken(request);
  if (!token) {
    return {
      ok: false,
      response: Response.json(
        {
          code: "missing_bearer_token",
          message: "Token otorisasi Bearer tidak ditemukan.",
        },
        { status: 401 },
      ),
    };
  }

  const { data, error } = await adminClient.auth.getUser(token);
  if (error || !data?.user) {
    return {
      ok: false,
      response: Response.json(
        {
          code: "invalid_session",
          message: "Sesi pengguna tidak valid atau sudah kedaluwarsa.",
        },
        { status: 401 },
      ),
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
        response: Response.json(
          {
            code: "account_suspended",
            message: "Akun Anda sedang ditangguhkan.",
          },
          { status: 403 },
        ),
      };
    }
  } catch {
    // Ignore missing table or mock client without user_account_status stub.
  }

  return {
    ok: true,
    adminClient,
    user: {
      id: data.user.id,
      email: data.user.email ?? null,
    },
  };
}

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticateUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { code: "invalid_json", message: "Body permintaan JSON tidak valid." },
      { status: 400 },
    );
  }

  const validated = validateSimulationErrorInput(body);
  if (!validated.ok) {
    return Response.json(
      { code: validated.code, message: validated.message },
      { status: 400 },
    );
  }

  try {
    const item = await recordSimulationError(
      auth.adminClient,
      auth.user,
      validated.data,
    );
    return Response.json({ item }, { status: 201 });
  } catch (error) {
    console.error("[api/errors] POST error:", error);
    return Response.json(
      {
        code: "error_log_insert_failed",
        message: "Gagal mencatat log error simulasi.",
      },
      { status: 500 },
    );
  }
}
