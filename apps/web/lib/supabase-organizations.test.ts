import { beforeEach, describe, expect, it } from "vitest";
import {
  getProjectRole,
  saveOrganizationRolesMap,
  setLocalProjectOrganizationId,
  type SupabaseLikeClient,
} from "./supabase-hybrid-sync";
import {
  canManageOrganization,
  canWriteOrganizationProjects,
  claimPendingOrgInvites,
  createOrganization,
  inviteOrganizationMember,
  listMyOrganizations,
  listOrganizationMembers,
  normalizeOrganizationRole,
  normalizeOrganizationSlug,
  removeOrganizationMember,
  setProjectOrganization,
  updateOrganizationMemberRole,
  validateOrganizationSlug,
} from "./supabase-organizations";

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

function makeFakeOrgSupabase(options?: {
  orgs?: Array<Record<string, unknown>>;
  members?: Array<Record<string, unknown>>;
  rpcResult?: number;
  rpcFail?: boolean;
}) {
  const inserts: Array<{ table: string; payload: Record<string, unknown> }> = [];
  const updates: Array<{ table: string; payload: Record<string, unknown> }> = [];
  const deletes: Array<{ table: string; eqCol: string; eqVal: unknown }> = [];
  const rpcCalls: string[] = [];

  const orgsData = options?.orgs ?? [
    {
      id: "org-1",
      name: "PT Surya Nusantara",
      slug: "pt-surya-nusantara",
      created_by: "user-1",
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: "2026-12-01T00:00:00.000Z",
    },
  ];
  const membersData = options?.members ?? [
    {
      id: "mem-1",
      organization_id: "org-1",
      user_id: "user-1",
      invited_email: "owner@surya.co.id",
      role: "owner",
      created_at: "2026-12-01T00:00:00.000Z",
    },
    {
      id: "mem-2",
      organization_id: "org-1",
      user_id: null,
      invited_email: "engineer@surya.co.id",
      role: "engineer",
      created_at: "2026-12-02T00:00:00.000Z",
    },
  ];

  const client: SupabaseLikeClient = {
    auth: {
      async getUser() {
        return { data: { user: { id: "user-1", email: "owner@surya.co.id" } }, error: null };
      },
      async getSession() {
        return { data: { session: null }, error: null };
      },
      onAuthStateChange() {
        return { data: { subscription: { unsubscribe() {} } } };
      },
      async signInWithPassword() {
        return { data: { user: null, session: null }, error: null };
      },
      async signUp() {
        return { data: { user: null, session: null }, error: null };
      },
      async signOut() {
        return { error: null };
      },
    },
    from(table: string) {
      let mode: "select" | "insert" | "update" | "delete" = "select";
      let pendingPayload: Record<string, unknown> = {};
      let eqFilter: { col: string; val: unknown } | null = null;

      const chain: Record<string, unknown> = {
        select() {
          return chain;
        },
        insert(payload: Record<string, unknown>) {
          mode = "insert";
          pendingPayload = payload;
          inserts.push({ table, payload });
          return chain;
        },
        update(payload: Record<string, unknown>) {
          mode = "update";
          pendingPayload = payload;
          updates.push({ table, payload });
          return chain;
        },
        delete() {
          mode = "delete";
          return chain;
        },
        eq(col: string, val: unknown) {
          eqFilter = { col, val };
          if (mode === "delete") {
            deletes.push({ table, eqCol: col, eqVal: val });
          }
          return chain;
        },
        order() {
          return chain;
        },
        async single() {
          if (mode === "insert" && table === "organizations") {
            return {
              data: {
                id: "org-new",
                ...pendingPayload,
                created_at: "2026-12-07T00:00:00.000Z",
                updated_at: "2026-12-07T00:00:00.000Z",
              },
              error: null,
            };
          }
          if (mode === "insert" && table === "organization_members") {
            return {
              data: {
                id: "mem-new",
                user_id: pendingPayload.user_id ?? null,
                ...pendingPayload,
                created_at: "2026-12-07T00:00:00.000Z",
              },
              error: null,
            };
          }
          if (mode === "update" && table === "organization_members") {
            return {
              data: {
                id: eqFilter?.val ?? "mem-2",
                organization_id: "org-1",
                user_id: null,
                invited_email: "engineer@surya.co.id",
                role: pendingPayload.role ?? "viewer",
                created_at: "2026-12-02T00:00:00.000Z",
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        then(resolve: (val: { data: unknown; error: unknown }) => void) {
          if (mode === "delete" || mode === "update" || mode === "insert") {
            resolve({ data: null, error: null });
            return;
          }
          if (table === "organizations") {
            resolve({ data: orgsData, error: null });
            return;
          }
          if (table === "organization_members") {
            const filtered = eqFilter
              ? membersData.filter((m) => m[eqFilter!.col] === eqFilter!.val)
              : membersData;
            resolve({ data: filtered, error: null });
            return;
          }
          resolve({ data: [], error: null });
        },
      };
      return chain;
    },
    async rpc(fn: string) {
      rpcCalls.push(fn);
      if (options?.rpcFail) {
        return { data: null, error: { message: "rpc error" } };
      }
      return { data: options?.rpcResult ?? 2, error: null };
    },
    storage: {
      from() {
        return {
          async upload() {
            return { data: { path: "" }, error: null };
          },
          async download() {
            return { data: null, error: null };
          },
          async list() {
            return { data: [], error: null };
          },
          async remove() {
            return { data: null, error: null };
          },
        };
      },
    },
  };

  return { client, inserts, updates, deletes, rpcCalls };
}

describe("supabase-organizations", () => {
  beforeEach(() => {
    const storage = new MemoryStorage();
    Object.defineProperty(globalThis, "window", {
      value: { localStorage: storage },
      writable: true,
      configurable: true,
    });
  });

  it("normalizes and validates organization slugs", () => {
    expect(normalizeOrganizationSlug("  PT Surya Nusantara Tbk! ")).toBe("pt-surya-nusantara-tbk");
    expect(normalizeOrganizationSlug("---Energi---Hijau---")).toBe("energi-hijau");
    expect(validateOrganizationSlug("pt-surya-nusantara").valid).toBe(true);
    expect(validateOrganizationSlug("ab").valid).toBe(true);
    expect(validateOrganizationSlug("").reason).toBe("empty");
    expect(validateOrganizationSlug("a").reason).toBe("too_short");
    expect(validateOrganizationSlug("a".repeat(81)).reason).toBe("too_long");
    expect(validateOrganizationSlug("PT_Surya").reason).toBe("invalid_format");
    expect(validateOrganizationSlug("-surya").reason).toBe("invalid_format");
  });

  it("normalizes organization roles and checks permissions", () => {
    expect(normalizeOrganizationRole("owner")).toBe("owner");
    expect(normalizeOrganizationRole("admin")).toBe("admin");
    expect(normalizeOrganizationRole("engineer")).toBe("engineer");
    expect(normalizeOrganizationRole("viewer")).toBe("viewer");
    expect(normalizeOrganizationRole("unknown")).toBe("viewer");

    expect(canManageOrganization("owner")).toBe(true);
    expect(canManageOrganization("admin")).toBe(true);
    expect(canManageOrganization("engineer")).toBe(false);
    expect(canManageOrganization("viewer")).toBe(false);

    expect(canWriteOrganizationProjects("owner")).toBe(true);
    expect(canWriteOrganizationProjects("admin")).toBe(true);
    expect(canWriteOrganizationProjects("engineer")).toBe(true);
    expect(canWriteOrganizationProjects("viewer")).toBe(false);
  });

  it("lists organizations with user roles and maps project role for viewer/engineer", async () => {
    const { client } = makeFakeOrgSupabase();
    const orgs = await listMyOrganizations(client);
    expect(orgs).toHaveLength(1);
    expect(orgs[0].id).toBe("org-1");
    expect(orgs[0].role).toBe("owner");

    saveOrganizationRolesMap({ "org-v": "viewer", "org-e": "engineer", "org-a": "admin" });
    setLocalProjectOrganizationId("proj-v", "org-v");
    setLocalProjectOrganizationId("proj-e", "org-e");
    setLocalProjectOrganizationId("proj-a", "org-a");

    expect(getProjectRole("proj-v")).toBe("viewer");
    expect(getProjectRole("proj-e")).toBe("editor");
    expect(getProjectRole("proj-a")).toBe("owner");
  });

  it("creates organization and inserts initial owner member", async () => {
    const { client, inserts } = makeFakeOrgSupabase();
    const created = await createOrganization(client, "PT Energi Mandiri", "pt-energi-mandiri");
    expect(created.id).toBe("org-new");
    expect(created.slug).toBe("pt-energi-mandiri");
    expect(created.role).toBe("owner");
    expect(inserts).toHaveLength(2);
    expect(inserts[0].table).toBe("organizations");
    expect(inserts[1].table).toBe("organization_members");
    expect(inserts[1].payload.role).toBe("owner");
    expect(inserts[1].payload.user_id).toBe("user-1");

    await expect(createOrganization(client, "X", "x")).rejects.toThrow();
  });

  it("manages organization members (list, invite, update role, remove)", async () => {
    const { client, inserts, updates, deletes } = makeFakeOrgSupabase();
    const members = await listOrganizationMembers(client, "org-1");
    expect(members).toHaveLength(2);
    expect(members[1].user_id).toBeNull();

    const invited = await inviteOrganizationMember(client, "org-1", "NewUser@Surya.co.id", "engineer");
    expect(invited.invited_email).toBe("newuser@surya.co.id");
    expect(invited.role).toBe("engineer");
    expect(inserts[0].payload.invited_email).toBe("newuser@surya.co.id");

    const updated = await updateOrganizationMemberRole(client, "mem-2", "admin");
    expect(updated.role).toBe("admin");
    expect(updates[0].payload.role).toBe("admin");

    await removeOrganizationMember(client, "mem-2");
    expect(deletes).toHaveLength(1);
    expect(deletes[0]).toEqual({ table: "organization_members", eqCol: "id", eqVal: "mem-2" });
  });

  it("claims pending org invites via RPC and sets project organization", async () => {
    const { client, rpcCalls, updates } = makeFakeOrgSupabase({ rpcResult: 3 });
    const count = await claimPendingOrgInvites(client);
    expect(count).toBe(3);
    expect(rpcCalls).toContain("org_claim_pending_invites");

    const { client: failClient } = makeFakeOrgSupabase({ rpcFail: true });
    expect(await claimPendingOrgInvites(failClient)).toBe(0);

    const projectUuid = "11111111-1111-4111-8111-111111111111";
    await setProjectOrganization(client, projectUuid, "org-1");
    expect(updates[0]).toEqual({ table: "hybrid_projects", payload: { organization_id: "org-1" } });
  });
});
