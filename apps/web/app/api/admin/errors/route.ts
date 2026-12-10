import { requirePlatformRole } from "@/lib/admin-auth";
import { listSimulationErrors } from "@/lib/admin-errors-service";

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
    const errorCode = url.searchParams.get("errorCode") ?? undefined;
    const q = url.searchParams.get("q") ?? undefined;
    const page = parsePositiveIntParam(url.searchParams.get("page"));
    const pageSize = parsePositiveIntParam(url.searchParams.get("pageSize"));

    const result = await listSimulationErrors(auth.adminClient, {
      errorCode,
      q,
      page,
      pageSize,
    });

    return Response.json(result, { status: 200 });
  } catch (error) {
    console.error("[api/admin/errors] GET error:", error);
    return Response.json(
      {
        code: "admin_errors_list_error",
        message: "Gagal memuat daftar log error simulasi.",
      },
      { status: 500 },
    );
  }
}
