import { parseOwnerEmails, requirePlatformRole } from "@/lib/admin-auth";
import { suspendUserAccount } from "@/lib/admin-account-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requirePlatformRole(request, [
    "platform_owner",
    "platform_admin",
  ]);
  if (!auth.ok) {
    return Response.json(
      { code: auth.code, message: auth.message },
      { status: auth.status },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { code: "invalid_payload", message: "Payload JSON tidak valid." },
      { status: 400 },
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json(
      {
        code: "invalid_payload",
        message: "Payload penangguhan harus berupa objek JSON.",
      },
      { status: 400 },
    );
  }

  try {
    const { id } = await context.params;
    const payload = body as Record<string, unknown>;
    const reason = typeof payload.reason === "string" ? payload.reason : "";

    const result = await suspendUserAccount(
      auth.adminClient,
      auth.actor,
      id,
      reason,
      parseOwnerEmails(),
    );

    if (!result.ok) {
      return Response.json(
        { code: result.code, message: result.message },
        { status: result.status },
      );
    }

    return Response.json(
      {
        userId: result.userId,
        isSuspended: result.isSuspended,
        reason: result.reason,
      },
      { status: 200 },
    );
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal menangguhkan akun pengguna.";
    return Response.json(
      { code: "admin_user_suspend_error", message },
      { status: 500 },
    );
  }
}
