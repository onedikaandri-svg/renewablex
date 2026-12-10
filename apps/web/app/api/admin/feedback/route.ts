import { requirePlatformRole } from "@/lib/admin-auth";
import { listAdminFeedback } from "@/lib/admin-feedback-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parsePositiveIntParam(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export async function GET(request: Request): Promise<Response> {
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

  try {
    const url = new URL(request.url);
    const status = url.searchParams.get("status") ?? undefined;
    const category = url.searchParams.get("category") ?? undefined;
    const page = parsePositiveIntParam(url.searchParams.get("page"));
    const pageSize = parsePositiveIntParam(url.searchParams.get("pageSize"));

    const result = await listAdminFeedback(auth.adminClient, {
      status,
      category,
      page,
      pageSize,
    });

    return Response.json(result, { status: 200 });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal memuat daftar umpan balik admin.";
    return Response.json(
      { code: "admin_feedback_list_error", message },
      { status: 500 },
    );
  }
}
