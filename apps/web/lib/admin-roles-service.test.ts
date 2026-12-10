import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { PlatformActor } from "./admin-auth";
import {
  listPlatformRoles,
  removePlatformRole,
  upsertPlatformRole,
} from "./admin-roles-service";

interface RoleRow {
  user_id: string;
  email: string;
  role: string;
  granted_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

interface AuthUserRow {
  id: string;
  email?: string | null;
  created_at: string;
  last_sign_in_at?: string | null;
  email_confirmed_at?: string | null;
}

function createMockAdminClient(options: {
  authUsers?: AuthUserRow[];
  roleRows?: RoleRow[];
} = {}) {
  const roleRows = [...(options.roleRows ?? [])];
  const authUsers = [...(options.authUsers ?? [])];
  const auditLogs: Array<Record<string, unknown>> = [];

  const upsertMock = vi.fn(async (payload: RoleRow) => {
    const idx = roleRows.findIndex((row) => row.user_id === payload.user_id);
    if (idx >= 0) {
      roleRows[idx] = { ...roleRows[idx], ...payload };
    } else {
      roleRows.push({
        ...payload,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      });
    }
    return { data: null, error: null };
  });

  const deleteEqMock = vi.fn(async (_col: string, val: string) => {
    const idx = roleRows.findIndex((row) => row.user_id === val);
    if (idx >= 0) {
      roleRows.splice(idx, 1);
    }
    return { data: null, error: null };
  });

  const auditInsertMock = vi.fn(async (payload: Record<string, unknown>) => {
    auditLogs.push(payload);
    return { data: null, error: null };
  });

  const fromMock = vi.fn((table: string) => {
    if (table === "platform_roles") {
      return {
        select: () => ({
          order: vi.fn(async () => ({
            data: [...roleRows],
            error: null,
          })),
          eq: (col: string, val: string) => {
            const matches = roleRows.filter((row) =>
              col === "user_id" ? row.user_id === val : row.role === val,
            );
            return {
              maybeSingle: vi.fn(async () => ({
                data: matches[0] ?? null,
                error: null,
              })),
              then: (resolve: (value: { data: RoleRow[]; error: null }) => void) =>
                Promise.resolve({ data: matches, error: null }).then(resolve),
            };
          },
        }),
        upsert: upsertMock,
        delete: () => ({
          eq: deleteEqMock,
        }),
      };
    }

    if (table === "platform_audit_logs") {
      return {
        insert: auditInsertMock,
      };
    }

    throw new Error(`Unexpected table: ${table}`);
  });

  const client = {
    auth: {
      admin: {
        listUsers: vi.fn(async ({ page }: { page: number; perPage: number }) => ({
          data: {
            users: page === 1 ? authUsers : [],
          },
          error: null,
        })),
      },
    },
    from: fromMock,
  } as unknown as SupabaseClient;

  return {
    client,
    roleRows,
    auditLogs,
    upsertMock,
    deleteEqMock,
    auditInsertMock,
  };
}

const OWNER_ACTOR: PlatformActor = {
  userId: "owner-1",
  email: "owner@renewablex.id",
  role: "platform_owner",
  isRootOwner: true,
};

describe("admin-roles-service", () => {
  it("listPlatformRoles returns mapped roles with root owner flag", async () => {
    const mock = createMockAdminClient({
      roleRows: [
        {
          user_id: "owner-1",
          email: "owner@renewablex.id",
          role: "platform_owner",
          granted_by: "owner-1",
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        },
        {
          user_id: "admin-1",
          email: "admin@renewablex.id",
          role: "platform_admin",
          granted_by: "owner-1",
          created_at: "2026-01-02T00:00:00Z",
          updated_at: "2026-01-02T00:00:00Z",
        },
      ],
    });

    const result = await listPlatformRoles(mock.client, ["owner@renewablex.id"]);
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      userId: "owner-1",
      email: "owner@renewablex.id",
      role: "platform_owner",
      isRootOwner: true,
    });
    expect(result.items[1]).toMatchObject({
      userId: "admin-1",
      email: "admin@renewablex.id",
      role: "platform_admin",
      isRootOwner: false,
    });
  });

  it("upsertPlatformRole rejects when target email is not registered in auth.users (404 user_not_found)", async () => {
    const mock = createMockAdminClient({
      authUsers: [],
    });

    const result = await upsertPlatformRole(
      mock.client,
      OWNER_ACTOR,
      { email: "missing@renewablex.id", role: "platform_admin" },
      ["owner@renewablex.id"],
    );

    expect(result).toMatchObject({
      ok: false,
      status: 404,
      code: "user_not_found",
    });
    expect(mock.upsertMock).not.toHaveBeenCalled();
    expect(mock.auditInsertMock).not.toHaveBeenCalled();
  });

  it("upsertPlatformRole rejects downgrading an email in PLATFORM_OWNER_EMAILS to platform_admin (403 root_owner_protected)", async () => {
    const mock = createMockAdminClient({
      authUsers: [
        {
          id: "owner-1",
          email: "owner@renewablex.id",
          created_at: "2026-01-01T00:00:00Z",
        },
      ],
      roleRows: [
        {
          user_id: "owner-1",
          email: "owner@renewablex.id",
          role: "platform_owner",
        },
      ],
    });

    const result = await upsertPlatformRole(
      mock.client,
      OWNER_ACTOR,
      { email: "OWNER@renewablex.id", role: "platform_admin" },
      ["owner@renewablex.id"],
    );

    expect(result).toMatchObject({
      ok: false,
      status: 403,
      code: "root_owner_protected",
    });
    expect(mock.upsertMock).not.toHaveBeenCalled();
    expect(mock.auditInsertMock).not.toHaveBeenCalled();
  });

  it("removePlatformRole rejects removing a target in PLATFORM_OWNER_EMAILS (403 root_owner_protected)", async () => {
    const mock = createMockAdminClient({
      roleRows: [
        {
          user_id: "owner-1",
          email: "owner@renewablex.id",
          role: "platform_owner",
        },
        {
          user_id: "owner-2",
          email: "coowner@renewablex.id",
          role: "platform_owner",
        },
      ],
    });

    const result = await removePlatformRole(
      mock.client,
      OWNER_ACTOR,
      "owner-1",
      ["owner@renewablex.id"],
    );

    expect(result).toMatchObject({
      ok: false,
      status: 403,
      code: "root_owner_protected",
    });
    expect(mock.deleteEqMock).not.toHaveBeenCalled();
    expect(mock.auditInsertMock).not.toHaveBeenCalled();
  });

  it("removePlatformRole rejects removing the last platform_owner in platform_roles (400 last_owner_protected)", async () => {
    const mock = createMockAdminClient({
      roleRows: [
        {
          user_id: "owner-2",
          email: "coowner@renewablex.id",
          role: "platform_owner",
        },
        {
          user_id: "admin-1",
          email: "admin@renewablex.id",
          role: "platform_admin",
        },
      ],
    });

    const result = await removePlatformRole(
      mock.client,
      OWNER_ACTOR,
      "owner-2",
      [],
    );

    expect(result).toMatchObject({
      ok: false,
      status: 400,
      code: "last_owner_protected",
    });
    expect(mock.deleteEqMock).not.toHaveBeenCalled();
    expect(mock.auditInsertMock).not.toHaveBeenCalled();
  });

  it("valid upsertPlatformRole and removePlatformRole write role_granted, role_updated, and role_revoked to platform_audit_logs", async () => {
    const mock = createMockAdminClient({
      authUsers: [
        {
          id: "user-2",
          email: "support@renewablex.id",
          created_at: "2026-01-01T00:00:00Z",
        },
      ],
      roleRows: [
        {
          user_id: "owner-1",
          email: "owner@renewablex.id",
          role: "platform_owner",
        },
      ],
    });

    const grantResult = await upsertPlatformRole(
      mock.client,
      OWNER_ACTOR,
      { email: "support@renewablex.id", role: "platform_support" },
      ["owner@renewablex.id"],
    );

    expect(grantResult).toMatchObject({
      ok: true,
      data: {
        userId: "user-2",
        email: "support@renewablex.id",
        role: "platform_support",
        action: "role_granted",
      },
    });

    const updateResult = await upsertPlatformRole(
      mock.client,
      OWNER_ACTOR,
      { email: "support@renewablex.id", role: "platform_admin" },
      ["owner@renewablex.id"],
    );

    expect(updateResult).toMatchObject({
      ok: true,
      data: {
        userId: "user-2",
        email: "support@renewablex.id",
        role: "platform_admin",
        action: "role_updated",
      },
    });

    const revokeResult = await removePlatformRole(
      mock.client,
      OWNER_ACTOR,
      "user-2",
      ["owner@renewablex.id"],
    );

    expect(revokeResult).toMatchObject({
      ok: true,
      data: {
        userId: "user-2",
        email: "support@renewablex.id",
        revokedRole: "platform_admin",
      },
    });

    expect(mock.auditLogs).toHaveLength(3);
    expect(mock.auditLogs[0]).toMatchObject({
      actor_id: "owner-1",
      actor_email: "owner@renewablex.id",
      actor_role: "platform_owner",
      action: "role_granted",
      target_type: "platform_role",
      target_id: "user-2",
    });
    expect(mock.auditLogs[1]).toMatchObject({
      action: "role_updated",
      target_type: "platform_role",
      target_id: "user-2",
    });
    expect(mock.auditLogs[2]).toMatchObject({
      action: "role_revoked",
      target_type: "platform_role",
      target_id: "user-2",
    });
  });
});
