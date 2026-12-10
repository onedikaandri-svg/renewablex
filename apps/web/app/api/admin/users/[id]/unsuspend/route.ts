import { requirePlatformRole } from "@/lib/admin-auth";
import { unsuspendUserAccount } from "@/lib/admin-account-service";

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

  try {
    const { id } = await context.params;
    const result = await unsuspendUserAccount(
      auth.adminClient,
      auth.actor,
      id,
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
      },
      { status: 200 },
    );
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal memulihkan akun pengguna.";
    return Response.json(
      { code: "admin_user_unsuspend_error", message },
      { status: 500 },
    );
  }
}
