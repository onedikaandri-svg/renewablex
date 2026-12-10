import { requirePlatformRole } from "@/lib/admin-auth";
import { updateAdminFeedback } from "@/lib/admin-feedback-service";
import type { FeedbackStatus } from "@/lib/feedback-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requirePlatformRole(request, [
    "platform_owner",
    "platform_admin",
    "platform_support",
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
        message: "Payload pembaruan harus berupa objek JSON.",
      },
      { status: 400 },
    );
  }

  try {
    const { id } = await context.params;
    const payload = body as Record<string, unknown>;
    const result = await updateAdminFeedback(auth.adminClient, auth.actor, id, {
      status: payload.status as FeedbackStatus,
      adminNote: payload.adminNote as string | null | undefined,
    });

    if (!result.ok) {
      return Response.json(
        { code: result.code, message: result.message },
        { status: result.status },
      );
    }

    return Response.json({ item: result.item }, { status: 200 });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal memperbarui umpan balik.";
    return Response.json(
      { code: "admin_feedback_update_error", message },
      { status: 500 },
    );
  }
}
