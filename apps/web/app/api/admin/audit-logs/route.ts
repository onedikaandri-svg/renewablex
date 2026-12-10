import { requirePlatformRole } from "@/lib/admin-auth";
import { fetchAdminAuditLogs } from "@/lib/admin-queries";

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
  ]);
  if (!auth.ok) {
    return Response.json({ code: auth.code, message: auth.message }, { status: auth.status });
  }

  try {
    const url = new URL(request.url);
    const page = parsePositiveIntParam(url.searchParams.get("page"));
    const pageSize = parsePositiveIntParam(url.searchParams.get("pageSize"));

    const result = await fetchAdminAuditLogs(auth.adminClient, {
      page,
      pageSize,
    });
    return Response.json(result, { status: 200 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal memuat log audit platform.";
    return Response.json({ code: "admin_audit_logs_error", message }, { status: 500 });
  }
}
