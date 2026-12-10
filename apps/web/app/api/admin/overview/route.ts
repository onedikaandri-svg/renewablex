import { requirePlatformRole } from "@/lib/admin-auth";
import { fetchAdminOverview } from "@/lib/admin-queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const auth = await requirePlatformRole(request, [
    "platform_owner",
    "platform_admin",
    "platform_support",
  ]);
  if (!auth.ok) {
    return Response.json({ code: auth.code, message: auth.message }, { status: auth.status });
  }

  try {
    const metrics = await fetchAdminOverview(auth.adminClient);
    return Response.json(metrics, { status: 200 });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Gagal memuat ringkasan platform.";
    return Response.json({ code: "admin_overview_error", message }, { status: 500 });
  }
}
