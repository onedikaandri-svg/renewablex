import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  isRootOwnerEmail,
  parseOwnerEmails,
  requirePlatformRole,
  resolvePlatformActor,
} from "./admin-auth";

interface MockAdminOptions {
  authUser?: {
    id: string;
    email?: string | null;
    email_confirmed_at?: string | null;
  } | null;
  authError?: { message: string } | null;
  existingRoleRow?: {
    user_id: string;
    email: string;
    role: string;
  } | null;
  roleSelectError?: { message: string } | null;
  roleUpsertError?: { message: string } | null;
  accountStatusRow?: { is_suspended: boolean } | null;
  accountStatusError?: { message: string } | null;
}

function createMockAdminClient(options: MockAdminOptions = {}) {
  const upsertMock = vi.fn(async () => ({
    data: null,
    error: options.roleUpsertError ?? null,
  }));
  const auditInsertMock = vi.fn(async () => ({
    data: null,
    error: null,
  }));
  const maybeSingleMock = vi.fn(async () => ({
    data: options.existingRoleRow ?? null,
    error: options.roleSelectError ?? null,
  }));

  const fromMock = vi.fn((table: string) => {
    if (table === "platform_roles") {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: maybeSingleMock,
          }),
        }),
        upsert: upsertMock,
      };
    }
    if (table === "platform_audit_logs") {
      return {
        insert: auditInsertMock,
      };
    }
    if (table === "user_account_status") {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn(async () => ({
              data: options.accountStatusRow ?? null,
              error: options.accountStatusError ?? null,
            })),
          }),
        }),
      };
    }
    throw new Error(`Unexpected table: ${table}`);
  });

  const client = {
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: options.authUser ?? null },
        error: options.authError ?? null,
      })),
    },
    from: fromMock,
  } as unknown as SupabaseClient;

  return {
    client,
    fromMock,
    upsertMock,
    auditInsertMock,
    maybeSingleMock,
  };
}

describe("admin-auth", () => {
  it("parseOwnerEmails normalizes, trims, and filters empty entries", () => {
    expect(parseOwnerEmails(" Owner@Example.com , ADMIN@example.com , ")).toEqual([
      "owner@example.com",
      "admin@example.com",
    ]);
    expect(parseOwnerEmails("owner@example.com, OWNER@example.com")).toEqual([
      "owner@example.com",
    ]);
    expect(parseOwnerEmails("")).toEqual([]);
  });

  it("isRootOwnerEmail matches case-insensitively", () => {
    expect(isRootOwnerEmail("Owner@Example.com", ["owner@example.com"])).toBe(true);
    expect(isRootOwnerEmail("other@example.com", ["owner@example.com"])).toBe(false);
  });

  it("requirePlatformRole returns 503 admin_not_configured when adminClient is null", async () => {
    const req = new Request("https://example.com/api/admin/overview", {
      headers: { Authorization: "Bearer token-123" },
    });

    const result = await requirePlatformRole(req, ["platform_owner"], {
      adminClient: null,
      ownerEmails: ["owner@example.com"],
    });

    expect(result).toMatchObject({
      ok: false,
      status: 503,
      code: "admin_not_configured",
    });
  });

  it("requirePlatformRole returns 401 missing_bearer_token when Authorization header is missing or not Bearer", async () => {
    const { client } = createMockAdminClient();

    const missingHeaderReq = new Request("https://example.com/api/admin/overview");
    const res1 = await requirePlatformRole(missingHeaderReq, ["platform_owner"], {
      adminClient: client,
      ownerEmails: [],
    });
    expect(res1).toMatchObject({
      ok: false,
      status: 401,
      code: "missing_bearer_token",
    });

    const basicAuthReq = new Request("https://example.com/api/admin/overview", {
      headers: { Authorization: "Basic abc123" },
    });
    const res2 = await requirePlatformRole(basicAuthReq, ["platform_owner"], {
      adminClient: client,
      ownerEmails: [],
    });
    expect(res2).toMatchObject({
      ok: false,
      status: 401,
      code: "missing_bearer_token",
    });
  });

  it("resolvePlatformActor auto-bootstraps platform_owner and writes bootstrap_owner audit log for verified owner email", async () => {
    const { client, upsertMock, auditInsertMock } = createMockAdminClient({
      existingRoleRow: null,
    });

    const actor = await resolvePlatformActor(
      client,
      {
        id: "user-owner-1",
        email: "Owner@Example.com",
        email_confirmed_at: "2026-01-01T00:00:00Z",
      },
      ["owner@example.com"],
    );

    expect(actor).toEqual({
      userId: "user-owner-1",
      email: "owner@example.com",
      role: "platform_owner",
      isRootOwner: true,
    });
    expect(upsertMock).toHaveBeenCalledTimes(1);
    expect(upsertMock).toHaveBeenCalledWith(
      {
        user_id: "user-owner-1",
        email: "owner@example.com",
        role: "platform_owner",
        granted_by: "user-owner-1",
      },
      { onConflict: "user_id" },
    );
    expect(auditInsertMock).toHaveBeenCalledTimes(1);
    expect(auditInsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actor_id: "user-owner-1",
        actor_email: "owner@example.com",
        actor_role: "platform_owner",
        action: "bootstrap_owner",
        target_id: "user-owner-1",
      }),
    );
  });

  it("resolvePlatformActor returns null when email is in ownerEmails but email_confirmed_at is null or empty", async () => {
    const { client, upsertMock, auditInsertMock } = createMockAdminClient({
      existingRoleRow: null,
    });

    const actorNull = await resolvePlatformActor(
      client,
      {
        id: "user-owner-2",
        email: "owner@example.com",
        email_confirmed_at: null,
      },
      ["owner@example.com"],
    );
    const actorEmpty = await resolvePlatformActor(
      client,
      {
        id: "user-owner-2",
        email: "owner@example.com",
        email_confirmed_at: "   ",
      },
      ["owner@example.com"],
    );

    expect(actorNull).toBeNull();
    expect(actorEmpty).toBeNull();
    expect(upsertMock).not.toHaveBeenCalled();
    expect(auditInsertMock).not.toHaveBeenCalled();
  });

  it("requirePlatformRole returns 403 forbidden_platform_role when user role is platform_support and allowedRoles excludes it", async () => {
    const { client } = createMockAdminClient({
      authUser: {
        id: "user-support-1",
        email: "support@example.com",
        email_confirmed_at: "2026-01-01T00:00:00Z",
      },
      existingRoleRow: {
        user_id: "user-support-1",
        email: "support@example.com",
        role: "platform_support",
      },
    });

    const req = new Request("https://example.com/api/admin/roles", {
      headers: { Authorization: "Bearer valid-token" },
    });

    const result = await requirePlatformRole(
      req,
      ["platform_owner", "platform_admin"],
      {
        adminClient: client,
        ownerEmails: ["owner@example.com"],
      },
    );

    expect(result).toMatchObject({
      ok: false,
      status: 403,
      code: "forbidden_platform_role",
    });
  });

  it("requirePlatformRole returns ok: true with actor when role is allowed", async () => {
    const { client } = createMockAdminClient({
      authUser: {
        id: "user-admin-1",
        email: "admin@example.com",
        email_confirmed_at: "2026-01-01T00:00:00Z",
      },
      existingRoleRow: {
        user_id: "user-admin-1",
        email: "admin@example.com",
        role: "platform_admin",
      },
    });

    const req = new Request("https://example.com/api/admin/overview", {
      headers: { Authorization: "Bearer valid-token" },
    });

    const result = await requirePlatformRole(
      req,
      ["platform_owner", "platform_admin"],
      {
        adminClient: client,
        ownerEmails: ["owner@example.com"],
      },
    );

    expect(result).toEqual({
      ok: true,
      actor: {
        userId: "user-admin-1",
        email: "admin@example.com",
        role: "platform_admin",
        isRootOwner: false,
      },
      adminClient: client,
    });
  });

  it("requirePlatformRole returns 403 account_suspended when user_account_status.is_suspended is true", async () => {
    const { client } = createMockAdminClient({
      authUser: {
        id: "user-suspended-1",
        email: "suspended@example.com",
        email_confirmed_at: "2026-01-01T00:00:00Z",
      },
      existingRoleRow: {
        user_id: "user-suspended-1",
        email: "suspended@example.com",
        role: "platform_admin",
      },
      accountStatusRow: {
        is_suspended: true,
      },
    });

    const req = new Request("https://example.com/api/admin/overview", {
      headers: { Authorization: "Bearer valid-token" },
    });

    const result = await requirePlatformRole(
      req,
      ["platform_owner", "platform_admin"],
      {
        adminClient: client,
        ownerEmails: ["owner@example.com"],
      },
    );

    expect(result).toEqual({
      ok: false,
      status: 403,
      code: "account_suspended",
      message: "Akun Anda sedang ditangguhkan.",
    });
  });
});
