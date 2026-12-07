import { beforeEach, describe, expect, it } from "vitest";
import { buildSampleProject } from "./hybrid-storage";
import {
  cloneProjectFromTemplate,
  computeOrganizationPortfolioSummary,
  toggleProjectOrgTemplate,
} from "./org-portfolio";
import { getProjectCollabMeta, type ProjectCollaborationMeta } from "./supabase-collaboration";
import type { HybridSimulateResponse } from "./hybrid-types";
import type { SupabaseLikeClient } from "./supabase-hybrid-sync";
import { dispatchOrganizationNotifications } from "./supabase-sharing-profile";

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

function makeFakePortfolioClient() {
  const updates: Array<{ table: string; payload: Record<string, unknown> }> = [];
  const inserts: Array<{ table: string; payload: unknown }> = [];

  const client: SupabaseLikeClient = {
    auth: {
      async getUser() {
        return { data: { user: { id: "user-1", email: "eng@surya.co.id" } }, error: null };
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
      let mode: "select" | "update" | "insert" = "select";
      const chain: Record<string, unknown> = {
        select() {
          return chain;
        },
        update(payload: Record<string, unknown>) {
          mode = "update";
          updates.push({ table, payload });
          return chain;
        },
        insert(payload: unknown) {
          mode = "insert";
          inserts.push({ table, payload });
          return chain;
        },
        eq() {
          return chain;
        },
        then(resolve: (val: { data: unknown; error: unknown }) => void) {
          if (mode === "select" && table === "organization_members") {
            resolve({
              data: [
                { user_id: "user-1", role: "engineer" },
                { user_id: "user-2", role: "owner" },
                { user_id: "user-3", role: "viewer" },
              ],
              error: null,
            });
            return;
          }
          resolve({ data: null, error: null });
        },
      };
      return chain;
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

  return { client, updates, inserts };
}

describe("org-portfolio and notifications", () => {
  beforeEach(() => {
    const storage = new MemoryStorage();
    Object.defineProperty(globalThis, "window", {
      value: { localStorage: storage },
      writable: true,
      configurable: true,
    });
  });

  it("computes organization portfolio summary across projects", () => {
    const p1 = buildSampleProject("p-1");
    p1.components.pv.enabled = true;
    p1.components.pv.capacity_kwp = 500;
    p1.components.bess.enabled = true;
    p1.components.bess.nominal_capacity_kwh = 600;

    const p2 = buildSampleProject("p-2");
    p2.components.pv.enabled = true;
    p2.components.pv.capacity_kwp = 1000;
    p2.components.bess.enabled = false;

    const resultsMap: Record<string, HybridSimulateResponse | null> = {
      "p-1": { finance_summary: { viability_status: "viable" } } as HybridSimulateResponse,
      "p-2": null,
    };
    const collabMap: Record<string, ProjectCollaborationMeta> = {
      "p-1": {
        status: "approved",
        revision: 2,
        lastEditedByEmail: null,
        submittedForReviewAt: null,
        approvedAt: null,
        approvedRunId: null,
        reviewNote: null,
        isOrgTemplate: true,
      },
      "p-2": {
        status: "in_review",
        revision: 1,
        lastEditedByEmail: null,
        submittedForReviewAt: null,
        approvedAt: null,
        approvedRunId: null,
        reviewNote: null,
        isOrgTemplate: false,
      },
    };

    const summary = computeOrganizationPortfolioSummary([p1, p2], resultsMap, collabMap);
    expect(summary).toEqual({
      totalProjects: 2,
      templateCount: 1,
      totalPvKwp: 1500,
      totalBessKwh: 600,
      viableCount: 1,
      inReviewCount: 1,
      approvedCount: 1,
    });
  });

  it("toggles org template, clones project as draft, and dispatches role-filtered notifications", async () => {
    const { client, updates, inserts } = makeFakePortfolioClient();
    const projectUuid = "11111111-1111-4111-8111-111111111111";

    const updatedMeta = await toggleProjectOrgTemplate(client, projectUuid, true);
    expect(updatedMeta.isOrgTemplate).toBe(true);
    expect(updates[0]).toEqual({
      table: "hybrid_projects",
      payload: { is_org_template: true },
    });

    const template = buildSampleProject(projectUuid);
    const cloned = cloneProjectFromTemplate(template, "Proyek Baru dari Template");
    expect(cloned.id).not.toBe(projectUuid);
    expect(cloned.project.project_name).toBe("Proyek Baru dari Template");
    expect(getProjectCollabMeta(cloned.id).isOrgTemplate).toBe(false);
    expect(getProjectCollabMeta(cloned.id).status).toBe("draft");

    await dispatchOrganizationNotifications(client, {
      projectId: projectUuid,
      organizationId: "org-1",
      kind: "review_requested",
      title: "Proyek menunggu review",
      targetRoles: ["owner", "admin"],
    });
    expect(inserts).toHaveLength(1);
    expect(inserts[0].table).toBe("user_notifications");
    expect(inserts[0].payload).toEqual([
      {
        user_id: "user-2",
        organization_id: "org-1",
        project_id: projectUuid,
        kind: "review_requested",
        title: "Proyek menunggu review",
        body: null,
      },
    ]);
  });
});
