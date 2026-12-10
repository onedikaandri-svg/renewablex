import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { suspendUserAccount, unsuspendUserAccount } from "./admin-account-service";
import type { PlatformActor } from "./admin-auth";

interface MockAccountClientOptions {
  targetUser?: { id: string; email?: string | null } | null;
  getUserError?: { message: string } | null;
  targetRole?: string | null;
  updateUserError?: { message: string } | null;
}

function createMockAccountClient(options: MockAccountClientOptions = {}) {
  const getUserByIdMock = vi.fn(async () => ({
    data: { user: options.targetUser ?? null },
    error: options.getUserError ?? null,
  }));
  const updateUserByIdMock = vi.fn(async () => ({
    data: { user: options.targetUser ?? null },
    error: options.updateUserError ?? null,
  }));
  const statusUpsertMock = vi.fn(async () => ({
    data: null,
    error: null,
  }));
  const auditInsertMock = vi.fn(async () => ({
    data: null,
    error: null,
  }));
  const roleMaybeSingleMock = vi.fn(async () => ({
    data: options.targetRole ? { role: options.targetRole } : null,
    error: null,
  }));

  const fromMock = vi.fn((table: string) => {
    if (table === "platform_roles") {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: roleMaybeSingleMock,
          }),
        }),
      };
    }
    if (table === "user_account_status") {
      return {
        upsert: statusUpsertMock,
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
        getUserById: getUserByIdMock,
        updateUserById: updateUserByIdMock,
      },
    },
    from: fromMock,
  } as unknown as SupabaseClient;

  return {
    client,
    getUserByIdMock,
    updateUserByIdMock,
    statusUpsertMock,
    auditInsertMock,
  };
}

const ownerActor: PlatformActor = {
  userId: "actor-owner-1",
  email: "owner@example.com",
  role: "platform_owner",
  isRootOwner: true,
};

const adminActor: PlatformActor = {
  userId: "actor-admin-1",
  email: "admin@example.com",
  role: "platform_admin",
  isRootOwner: false,
};

describe("admin-account-service", () => {
  it("rejects suspend when reason is empty or shorter than 5 characters", async () => {
    const { client, getUserByIdMock } = createMockAccountClient();

    const emptyRes = await suspendUserAccount(
      client,
      adminActor,
      "user-target-1",
      "   ",
      ["owner@example.com"],
    );
    expect(emptyRes).toMatchObject({
      ok: false,
      status: 400,
    });

    const shortRes = await suspendUserAccount(
      client,
      adminActor,
      "user-target-1",
      "ab",
      ["owner@example.com"],
    );
    expect(shortRes).toMatchObject({
      ok: false,
      status: 400,
    });

    expect(getUserByIdMock).not.toHaveBeenCalled();
  });

  it("rejects self-suspend with 400 self_suspend_forbidden", async () => {
    const { client, getUserByIdMock } = createMockAccountClient();

    const res = await suspendUserAccount(
      client,
      adminActor,
      adminActor.userId,
      "Mencoba suspend diri sendiri",
      ["owner@example.com"],
    );

    expect(res).toMatchObject({
      ok: false,
      status: 400,
      code: "self_suspend_forbidden",
    });
    expect(getUserByIdMock).not.toHaveBeenCalled();
  });

  it("rejects suspending root owner with 403 root_owner_protected", async () => {
    const { client, statusUpsertMock } = createMockAccountClient({
      targetUser: { id: "user-root-1", email: "RootOwner@Example.com" },
    });

    const res = await suspendUserAccount(
      client,
      adminActor,
      "user-root-1",
      "Alasan pengujian",
      ["rootowner@example.com"],
    );

    expect(res).toMatchObject({
      ok: false,
      status: 403,
      code: "root_owner_protected",
    });
    expect(statusUpsertMock).not.toHaveBeenCalled();
  });

  it("rejects platform_admin suspending platform_owner with 403 forbidden_suspend_owner", async () => {
    const { client, statusUpsertMock } = createMockAccountClient({
      targetUser: { id: "user-owner-2", email: "co-owner@example.com" },
      targetRole: "platform_owner",
    });

    const res = await suspendUserAccount(
      client,
      adminActor,
      "user-owner-2",
      "Alasan pengujian admin",
      ["rootowner@example.com"],
    );

    expect(res).toMatchObject({
      ok: false,
      status: 403,
      code: "forbidden_suspend_owner",
    });
    expect(statusUpsertMock).not.toHaveBeenCalled();
  });

  it("rejects platform_admin unsuspending platform_owner with 403 forbidden_suspend_owner", async () => {
    const { client, updateUserByIdMock, statusUpsertMock } = createMockAccountClient({
      targetUser: { id: "user-owner-2", email: "co-owner@example.com" },
      targetRole: "platform_owner",
    });

    const res = await unsuspendUserAccount(
      client,
      adminActor,
      "user-owner-2",
    );

    expect(res).toMatchObject({
      ok: false,
      status: 403,
      code: "forbidden_suspend_owner",
    });
    expect(updateUserByIdMock).not.toHaveBeenCalled();
    expect(statusUpsertMock).not.toHaveBeenCalled();
  });

  it("returns 404 when target user is not found on suspend or unsuspend", async () => {
    const { client } = createMockAccountClient({
      targetUser: null,
    });

    const suspendRes = await suspendUserAccount(
      client,
      ownerActor,
      "missing-user",
      "Alasan valid cukup panjang",
      ["owner@example.com"],
    );
    expect(suspendRes).toMatchObject({
      ok: false,
      status: 404,
    });

    const unsuspendRes = await unsuspendUserAccount(
      client,
      ownerActor,
      "missing-user",
    );
    expect(unsuspendRes).toMatchObject({
      ok: false,
      status: 404,
    });
  });

  it("suspendUserAccount bans auth user before updating user_account_status and writes user_suspended audit log", async () => {
    const {
      client,
      statusUpsertMock,
      updateUserByIdMock,
      auditInsertMock,
    } = createMockAccountClient({
      targetUser: { id: "user-target-1", email: "Target@Example.com" },
      targetRole: null,
    });

    const res = await suspendUserAccount(
      client,
      adminActor,
      "user-target-1",
      "  Pelanggaran berat ketentuan platform  ",
      ["owner@example.com"],
    );

    expect(res).toEqual({
      ok: true,
      userId: "user-target-1",
      isSuspended: true,
      reason: "Pelanggaran berat ketentuan platform",
    });

    expect(updateUserByIdMock).toHaveBeenCalledWith("user-target-1", {
      ban_duration: "876000h",
    });
    expect(statusUpsertMock).toHaveBeenCalledTimes(1);
    expect(statusUpsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-target-1",
        is_suspended: true,
        reason: "Pelanggaran berat ketentuan platform",
        suspended_by: adminActor.userId,
      }),
      { onConflict: "user_id" },
    );
    expect(updateUserByIdMock.mock.invocationCallOrder[0]).toBeLessThan(
      statusUpsertMock.mock.invocationCallOrder[0],
    );

    expect(auditInsertMock).toHaveBeenCalledTimes(1);
    expect(auditInsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actor_id: adminActor.userId,
        actor_email: adminActor.email,
        actor_role: adminActor.role,
        action: "user_suspended",
        target_id: "user-target-1",
        reason: "Pelanggaran berat ketentuan platform",
      }),
    );
  });

  it("suspendUserAccount and unsuspendUserAccount do not upsert user_account_status when Auth updateUserById fails", async () => {
    const { client, statusUpsertMock } = createMockAccountClient({
      targetUser: { id: "user-target-1", email: "target@example.com" },
      updateUserError: { message: "Auth service unavailable" },
    });

    await expect(
      suspendUserAccount(
        client,
        ownerActor,
        "user-target-1",
        "Pelanggaran ketentuan platform",
        ["owner@example.com"],
      ),
    ).rejects.toThrow("Gagal memblokir akses auth pengguna");

    await expect(
      unsuspendUserAccount(client, ownerActor, "user-target-1"),
    ).rejects.toThrow("Gagal memulihkan akses auth pengguna");

    expect(statusUpsertMock).not.toHaveBeenCalled();
  });

  it("unsuspendUserAccount clears ban_duration to none before setting is_suspended = false and writes user_unsuspended audit log", async () => {
    const {
      client,
      statusUpsertMock,
      updateUserByIdMock,
      auditInsertMock,
    } = createMockAccountClient({
      targetUser: { id: "user-target-1", email: "target@example.com" },
    });

    const res = await unsuspendUserAccount(
      client,
      ownerActor,
      "user-target-1",
    );

    expect(res).toEqual({
      ok: true,
      userId: "user-target-1",
      isSuspended: false,
    });

    expect(updateUserByIdMock).toHaveBeenCalledWith("user-target-1", {
      ban_duration: "none",
    });
    expect(statusUpsertMock).toHaveBeenCalledTimes(1);
    expect(statusUpsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-target-1",
        is_suspended: false,
        reason: null,
      }),
      { onConflict: "user_id" },
    );
    expect(updateUserByIdMock.mock.invocationCallOrder[0]).toBeLessThan(
      statusUpsertMock.mock.invocationCallOrder[0],
    );

    expect(auditInsertMock).toHaveBeenCalledTimes(1);
    expect(auditInsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actor_id: ownerActor.userId,
        actor_email: ownerActor.email,
        actor_role: ownerActor.role,
        action: "user_unsuspended",
        target_id: "user-target-1",
      }),
    );
  });
});
