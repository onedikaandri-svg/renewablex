import { requirePlatformRole } from "@/lib/admin-auth";
import { inspectProjectReadOnly } from "@/lib/admin-project-inspector-service";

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
        message: "Payload inspeksi harus berupa objek JSON.",
      },
      { status: 400 },
    );
  }

  try {
    const { id } = await context.params;
    const payload = body as Record<string, unknown>;
    const reason = typeof payload.reason === "string" ? payload.reason : "";

    const result = await inspectProjectReadOnly(
      auth.adminClient,
      auth.actor,
      id,
      reason,
    );

    if (!result.ok) {
      return Response.json(
        { code: result.code, message: result.message },
        { status: result.status },
      );
    }

    return Response.json(result.snapshot, { status: 200 });
  } catch (error) {
    console.error("[api/admin/projects/[id]/inspect] POST error:", error);
    return Response.json(
      {
        code: "admin_project_inspect_error",
        message: "Gagal memuat inspeksi proyek.",
      },
      { status: 500 },
    );
  }
}
