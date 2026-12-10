import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/admin-auth";
import {
  listOwnFeedback,
  submitUserFeedback,
  validateFeedbackInput,
} from "@/lib/feedback-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

type FeedbackAuthResult =
  | {
      ok: true;
      adminClient: SupabaseClient;
      user: { id: string; email: string };
    }
  | {
      ok: false;
      response: Response;
    };

async function authenticateFeedbackUser(request: Request): Promise<FeedbackAuthResult> {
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
  if (error || !data?.user || !data.user.email) {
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
      email: data.user.email,
    },
  };
}

export async function GET(request: Request): Promise<Response> {
  const auth = await authenticateFeedbackUser(request);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const items = await listOwnFeedback(auth.adminClient, auth.user.id);
    return Response.json({ items }, { status: 200 });
  } catch (error) {
    console.error("[api/feedback] GET error:", error);
    return Response.json(
      { code: "feedback_list_error", message: "Gagal memuat riwayat umpan balik." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticateFeedbackUser(request);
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

  const validated = validateFeedbackInput(body);
  if (!validated.ok) {
    return Response.json(
      { code: validated.code, message: validated.message },
      { status: 400 },
    );
  }

  try {
    const item = await submitUserFeedback(
      auth.adminClient,
      auth.user,
      validated.data,
    );
    return Response.json({ item }, { status: 201 });
  } catch (error) {
    console.error("[api/feedback] POST error:", error);
    return Response.json(
      { code: "feedback_submit_error", message: "Gagal mengirim umpan balik." },
      { status: 500 },
    );
  }
}
