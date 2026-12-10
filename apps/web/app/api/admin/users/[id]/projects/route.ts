import { requirePlatformRole } from "@/lib/admin-auth";
import { listUserAccessibleProjects } from "@/lib/admin-project-inspector-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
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

  try {
    const { id } = await context.params;
    const projects = await listUserAccessibleProjects(auth.adminClient, id);
    return Response.json({ projects }, { status: 200 });
  } catch (error) {
    console.error("[api/admin/users/[id]/projects] GET error:", error);
    return Response.json(
      {
        code: "admin_user_projects_error",
        message: "Gagal memuat daftar proyek pengguna.",
      },
      { status: 500 },
    );
  }
}
