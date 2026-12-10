import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  buildAdminOrganizationRows,
  buildAdminUserRows,
  computeOverviewMetrics,
  listAllAuthUsers,
} from "./admin-queries";

describe("computeOverviewMetrics", () => {
  it("counts totalUsers, active7d, active30d relative to now", () => {
    const now = new Date("2026-04-10T12:00:00.000Z");
    const metrics = computeOverviewMetrics({
      authUsers: [
        {
          id: "u1",
          email: "active2d@example.com",
          created_at: "2026-01-01T00:00:00.000Z",
          last_sign_in_at: "2026-04-08T12:00:00.000Z",
        },
        {
          id: "u2",
          email: "active7d-boundary@example.com",
          created_at: "2026-01-01T00:00:00.000Z",
          last_sign_in_at: "2026-04-03T12:00:00.000Z",
        },
        {
          id: "u3",
          email: "active15d@example.com",
          created_at: "2026-01-01T00:00:00.000Z",
          last_sign_in_at: "2026-03-26T12:00:00.000Z",
        },
        {
          id: "u4",
          email: "inactive40d@example.com",
          created_at: "2026-01-01T00:00:00.000Z",
          last_sign_in_at: "2026-03-01T12:00:00.000Z",
        },
        {
          id: "u5",
          email: "neversignedin@example.com",
          created_at: "2026-01-01T00:00:00.000Z",
          last_sign_in_at: null,
        },
      ],
      totalOrganizations: 3,
      totalProjects: 12,
      totalSimulations: 45,
      now,
    });

    expect(metrics).toEqual({
      totalUsers: 5,
      active7d: 2,
      active30d: 3,
      totalOrganizations: 3,
      totalProjects: 12,
      totalSimulations: 45,
    });
  });
});

describe("buildAdminUserRows", () => {
  const sampleInput = {
    authUsers: [
      {
        id: "u1",
        email: "Alice@Example.com",
        created_at: "2026-02-01T10:00:00.000Z",
        last_sign_in_at: "2026-04-09T08:00:00.000Z",
        email_confirmed_at: "2026-02-01T10:05:00.000Z",
      },
      {
        id: "u2",
        email: "bob@company.id",
        created_at: "2026-02-02T10:00:00.000Z",
        last_sign_in_at: null,
        email_confirmed_at: null,
      },
      {
        id: "u3",
        email: "charlie@example.com",
        created_at: "2026-02-03T10:00:00.000Z",
        last_sign_in_at: "2026-04-01T08:00:00.000Z",
        email_confirmed_at: "2026-02-03T10:05:00.000Z",
      },
    ],
    organizations: [
      { id: "org1", name: "Solar Nusantara" },
      { id: "org2", name: "Grid Timur" },
    ],
    organizationMembers: [
      { organization_id: "org1", user_id: "u1", role: "owner" },
      { organization_id: "org2", user_id: "u1", role: "member" },
      { organization_id: "org1", user_id: "u2", role: "admin" },
    ],
    projects: [
      { id: "p1", owner_id: "u1" },
      { id: "p2", owner_id: "u1" },
      { id: "p3", owner_id: "u3" },
    ],
    simulations: [
      { id: "s1", owner_id: "u1" },
      { id: "s2", owner_id: "u1" },
      { id: "s3", owner_id: "u1" },
      { id: "s4", owner_id: "u2" },
    ],
    platformRoles: [
      { user_id: "u1", role: "platform_owner" },
      { user_id: "u3", role: "platform_support" },
    ],
  };

  it("merges authUsers, org memberships, projectCount, simulationCount, and platformRole", () => {
    const result = buildAdminUserRows(sampleInput);

    expect(result.total).toBe(3);
    expect(result.page).toBe(1);
    expect(result.pageSize).toBe(50);

    const alice = result.items.find((row) => row.id === "u1");
    expect(alice).toEqual({
      id: "u1",
      email: "Alice@Example.com",
      createdAt: "2026-02-01T10:00:00.000Z",
      lastSignInAt: "2026-04-09T08:00:00.000Z",
      emailConfirmed: true,
      platformRole: "platform_owner",
      organizations: [
        { id: "org1", name: "Solar Nusantara", role: "owner" },
        { id: "org2", name: "Grid Timur", role: "member" },
      ],
      projectCount: 2,
      simulationCount: 3,
      isSuspended: false,
      suspendedReason: null,
    });

    const bob = result.items.find((row) => row.id === "u2");
    expect(bob).toEqual({
      id: "u2",
      email: "bob@company.id",
      createdAt: "2026-02-02T10:00:00.000Z",
      lastSignInAt: null,
      emailConfirmed: false,
      platformRole: null,
      organizations: [{ id: "org1", name: "Solar Nusantara", role: "admin" }],
      projectCount: 0,
      simulationCount: 1,
      isSuspended: false,
      suspendedReason: null,
    });
  });

  it("merges accountStatuses into isSuspended and suspendedReason", () => {
    const result = buildAdminUserRows({
      ...sampleInput,
      accountStatuses: [
        {
          user_id: "u2",
          is_suspended: true,
          reason: "Pelanggaran ketentuan layanan",
        },
        {
          user_id: "u3",
          is_suspended: false,
          reason: "Alasan lama",
        },
      ],
    });

    const bob = result.items.find((row) => row.id === "u2");
    expect(bob?.isSuspended).toBe(true);
    expect(bob?.suspendedReason).toBe("Pelanggaran ketentuan layanan");

    const charlie = result.items.find((row) => row.id === "u3");
    expect(charlie?.isSuspended).toBe(false);
    expect(charlie?.suspendedReason).toBeNull();
  });

  it("filters by email query case-insensitively with whitespace trimmed", () => {
    const result = buildAdminUserRows({
      ...sampleInput,
      query: "  EXAMPLE.COM  ",
    });

    expect(result.total).toBe(2);
    expect(result.items.map((row) => row.id).sort()).toEqual(["u1", "u3"]);
  });

  it("filters by joined organization name case-insensitively", () => {
    const byGrid = buildAdminUserRows({
      ...sampleInput,
      query: "  grid timur ",
    });
    expect(byGrid.total).toBe(1);
    expect(byGrid.items.map((row) => row.id)).toEqual(["u1"]);

    const bySolar = buildAdminUserRows({
      ...sampleInput,
      query: "SOLAR",
    });
    expect(bySolar.total).toBe(2);
    expect(bySolar.items.map((row) => row.id).sort()).toEqual(["u1", "u2"]);
  });

  it("ignores organization_members rows with null user_id (pending invites)", () => {
    const result = buildAdminUserRows({
      ...sampleInput,
      organizationMembers: [
        ...sampleInput.organizationMembers,
        { organization_id: "org2", user_id: null, role: "member" },
      ],
    });
    expect(result.total).toBe(3);
    const charlie = result.items.find((row) => row.id === "u3");
    expect(charlie?.organizations).toEqual([]);
  });

  it("returns empty items and accurate total when page is out of range", () => {
    const result = buildAdminUserRows({
      ...sampleInput,
      page: 5,
      pageSize: 2,
    });

    expect(result.total).toBe(3);
    expect(result.page).toBe(5);
    expect(result.pageSize).toBe(2);
    expect(result.items).toEqual([]);
  });
});

describe("buildAdminOrganizationRows", () => {
  const sampleOrgs = {
    organizations: [
      {
        id: "org1",
        name: "Solar Nusantara",
        slug: "solar-nusantara",
        created_by: "u1",
        created_at: "2026-01-10T00:00:00.000Z",
      },
      {
        id: "org2",
        name: "Grid Timur",
        slug: "grid-timur",
        created_by: "u99",
        created_at: "2026-01-15T00:00:00.000Z",
      },
    ],
    organizationMembers: [
      { organization_id: "org1", user_id: "u1" },
      { organization_id: "org1", user_id: "u2" },
      { organization_id: "org2", user_id: "u3" },
    ],
    projects: [
      { id: "p1", organization_id: "org1" },
      { id: "p2", organization_id: "org1" },
      { id: "p3", organization_id: "org1" },
      { id: "p4", organization_id: null },
    ],
    authUsers: [
      { id: "u1", email: "founder@solar.id" },
    ],
  };

  it("computes memberCount, projectCount, and creatorEmail per organization", () => {
    const result = buildAdminOrganizationRows(sampleOrgs);

    expect(result.total).toBe(2);
    const org1 = result.items.find((o) => o.id === "org1");
    expect(org1).toEqual({
      id: "org1",
      name: "Solar Nusantara",
      slug: "solar-nusantara",
      creatorEmail: "founder@solar.id",
      memberCount: 2,
      projectCount: 3,
      createdAt: "2026-01-10T00:00:00.000Z",
    });

    const org2 = result.items.find((o) => o.id === "org2");
    expect(org2).toEqual({
      id: "org2",
      name: "Grid Timur",
      slug: "grid-timur",
      creatorEmail: null,
      memberCount: 1,
      projectCount: 0,
      createdAt: "2026-01-15T00:00:00.000Z",
    });
  });

  it("filters organizations by name, slug, or creatorEmail case-insensitively", () => {
    const byName = buildAdminOrganizationRows({
      ...sampleOrgs,
      query: "  nusantara ",
    });
    expect(byName.total).toBe(1);
    expect(byName.items[0]?.id).toBe("org1");

    const bySlug = buildAdminOrganizationRows({
      ...sampleOrgs,
      query: "grid-timur",
    });
    expect(bySlug.total).toBe(1);
    expect(bySlug.items[0]?.id).toBe("org2");

    const byCreator = buildAdminOrganizationRows({
      ...sampleOrgs,
      query: "  FOUNDER@SOLAR.ID ",
    });
    expect(byCreator.total).toBe(1);
    expect(byCreator.items[0]?.id).toBe("org1");
  });

  it("ignores organization_members rows with null user_id when computing memberCount", () => {
    const result = buildAdminOrganizationRows({
      ...sampleOrgs,
      organizationMembers: [
        ...sampleOrgs.organizationMembers,
        { organization_id: "org1", user_id: null },
        { organization_id: "org2", user_id: null },
      ],
    });
    const org1 = result.items.find((o) => o.id === "org1");
    const org2 = result.items.find((o) => o.id === "org2");
    expect(org1?.memberCount).toBe(2);
    expect(org2?.memberCount).toBe(1);
  });
});

describe("listAllAuthUsers", () => {
  it("paginates through all pages when users exceed 1000", async () => {
    const page1Users = Array.from({ length: 1000 }, (_, i) => ({
      id: `u-${i}`,
      email: `user${i}@example.com`,
      created_at: "2026-01-01T00:00:00.000Z",
      last_sign_in_at: null,
      email_confirmed_at: null,
    }));
    const page2Users = [
      {
        id: "u-1000",
        email: "user1000@example.com",
        created_at: "2026-01-02T00:00:00.000Z",
        last_sign_in_at: null,
        email_confirmed_at: null,
      },
    ];

    const listUsersMock = vi
      .fn()
      .mockResolvedValueOnce({ data: { users: page1Users }, error: null })
      .mockResolvedValueOnce({ data: { users: page2Users }, error: null });

    const mockClient = {
      auth: {
        admin: {
          listUsers: listUsersMock,
        },
      },
    } as unknown as SupabaseClient;

    const users = await listAllAuthUsers(mockClient);

    expect(listUsersMock).toHaveBeenCalledTimes(2);
    expect(listUsersMock).toHaveBeenNthCalledWith(1, { page: 1, perPage: 1000 });
    expect(listUsersMock).toHaveBeenNthCalledWith(2, { page: 2, perPage: 1000 });
    expect(users).toHaveLength(1001);
    expect(users[1000]?.id).toBe("u-1000");
  });
});
