import {
  parseOwnerEmails,
  requirePlatformRole,
  type PlatformRole,
} from "@/lib/admin-auth";
import {
  listPlatformRoles,
  upsertPlatformRole,
} from "@/lib/admin-roles-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  const auth = await requirePlatformRole(request, ["platform_owner"]);
  if (!auth.ok) {
    return Response.json(
      { code: auth.code, message: auth.message },
      { status: auth.status },
    );
  }

  try {
    const result = await listPlatformRoles(auth.adminClient, parseOwnerEmails());
    return Response.json(result, { status: 200 });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal memuat daftar peran platform.";
    return Response.json(
      { code: "admin_roles_list_error", message },
      { status: 500 },
    );
  }
}

export async function POST(request: Request): Promise<Response> {
  const auth = await requirePlatformRole(request, ["platform_owner"]);
  if (!auth.ok) {
    return Response.json(
      { code: auth.code, message: auth.message },
      { status: auth.status },
    );
  }

  let body: { email?: unknown; role?: unknown };
  try {
    body = (await request.json()) as { email?: unknown; role?: unknown };
  } catch {
    return Response.json(
      { code: "invalid_json", message: "Body permintaan JSON tidak valid." },
      { status: 400 },
    );
  }

  try {
    const result = await upsertPlatformRole(
      auth.adminClient,
      auth.actor,
      {
        email: typeof body?.email === "string" ? body.email : "",
        role: body?.role as PlatformRole,
      },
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
        : "Gagal menyimpan peran platform.";
    return Response.json(
      { code: "admin_roles_upsert_error", message },
      { status: 500 },
    );
  }
}
