import { parseOwnerEmails, requirePlatformRole } from "@/lib/admin-auth";
import { removePlatformRole } from "@/lib/admin-roles-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ userId: string }> },
): Promise<Response> {
  const auth = await requirePlatformRole(request, ["platform_owner"]);
  if (!auth.ok) {
    return Response.json(
      { code: auth.code, message: auth.message },
      { status: auth.status },
    );
  }

  try {
    const { userId } = await context.params;
    const result = await removePlatformRole(
      auth.adminClient,
      auth.actor,
      userId,
      parseOwnerEmails(),
    );

    if (!result.ok) {
      return Response.json(
        { code: result.code, message: result.message },
        { status: result.status },
      );
    }

    return Response.json(result.data, { status: 200 });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal menghapus peran platform.";
    return Response.json(
      { code: "admin_roles_delete_error", message },
      { status: 500 },
    );
  }
}
