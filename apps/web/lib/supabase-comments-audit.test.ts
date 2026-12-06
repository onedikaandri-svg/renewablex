import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseLikeClient } from "./supabase-hybrid-sync";
import {
  createProjectComment,
  deleteProjectComment,
  listProjectActivityLogs,
  listProjectComments,
  normalizeCommentStepKey,
  toggleCommentResolved,
} from "./supabase-comments-audit";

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

function makeFakeCommentsSupabase() {
  const inserts: Array<{ table: string; payload: Record<string, unknown> }> = [];
  const updates: Array<{ table: string; payload: Record<string, unknown> }> = [];
  const deletes: Array<{ table: string; eqCol: string; eqVal: unknown }> = [];

  const commentsData = [
    {
      id: "cmt-1",
      project_id: "11111111-1111-4111-8111-111111111111",
      parent_id: null,
      step_key: "system",
      author_id: "user-1",
      author_email: "engineer@surya.co.id",
      body: "Kapasitas BESS perlu dicek ulang.",
      resolved: false,
      resolved_by: null,
      resolved_at: null,
      created_at: "2026-12-07T00:10:00.000Z",
      updated_at: "2026-12-07T00:10:00.000Z",
    },
  ];

  const logsData = [
    {
      id: "log-1",
      organization_id: "org-1",
      project_id: "11111111-1111-4111-8111-111111111111",
      actor_id: "user-1",
      actor_email: "engineer@surya.co.id",
      action: "submitted_for_review",
      metadata_json: { revision: 1 },
      created_at: "2026-12-07T00:15:00.000Z",
    },
  ];

  const client: SupabaseLikeClient = {
    auth: {
      async getUser() {
        return { data: { user: { id: "user-1", email: "viewer@surya.co.id" } }, error: null };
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
        limit() {
          return chain;
        },
        async single() {
          if (mode === "insert" && table === "project_comments") {
            return {
              data: {
                id: "cmt-new",
                ...pendingPayload,
                resolved: false,
                resolved_by: null,
                resolved_at: null,
                created_at: "2026-12-07T00:20:00.000Z",
                updated_at: "2026-12-07T00:20:00.000Z",
              },
              error: null,
            };
          }
          if (mode === "update" && table === "project_comments") {
            return {
              data: {
                ...commentsData[0],
                id: eqFilter?.val ?? "cmt-1",
                ...pendingPayload,
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
        then(resolve: (val: { data: unknown; error: unknown }) => void) {
          if (mode !== "select") {
            resolve({ data: null, error: null });
            return;
          }
          if (table === "project_comments") {
            resolve({ data: commentsData, error: null });
            return;
          }
          if (table === "project_activity_logs") {
            resolve({ data: logsData, error: null });
            return;
          }
          resolve({ data: [], error: null });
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

  return { client, inserts, updates, deletes };
}

describe("supabase-comments-audit", () => {
  beforeEach(() => {
    const storage = new MemoryStorage();
    Object.defineProperty(globalThis, "window", {
      value: { localStorage: storage },
      writable: true,
      configurable: true,
    });
  });

  it("normalizes comment step keys safely", () => {
    expect(normalizeCommentStepKey("system")).toBe("system");
    expect(normalizeCommentStepKey("economics")).toBe("economics");
    expect(normalizeCommentStepKey("unknown_tab")).toBe("general");
    expect(normalizeCommentStepKey(null)).toBe("general");
  });

  it("lists, creates, resolves, and deletes project comments with audit logs", async () => {
    const projectId = "11111111-1111-4111-8111-111111111111";
    const { client, inserts, updates, deletes } = makeFakeCommentsSupabase();

    const list = await listProjectComments(client, projectId);
    expect(list).toHaveLength(1);
    expect(list[0].step_key).toBe("system");

    await expect(createProjectComment(client, projectId, "   ", "system")).rejects.toThrow();

    const created = await createProjectComment(
      client,
      projectId,
      "Setuju, lanjutkan ke review.",
      "economics",
      "cmt-1",
    );
    expect(created.id).toBe("cmt-new");
    expect(created.step_key).toBe("economics");
    expect(created.parent_id).toBe("cmt-1");
    expect(inserts.map((i) => i.table)).toEqual(["project_comments", "project_activity_logs"]);

    const resolved = await toggleCommentResolved(client, "cmt-1", projectId, true);
    expect(resolved.resolved).toBe(true);
    expect(updates[0].table).toBe("project_comments");
    expect(inserts[2].table).toBe("project_activity_logs");
    expect(inserts[2].payload.action).toBe("comment_resolved");

    await deleteProjectComment(client, "cmt-1");
    expect(deletes).toHaveLength(1);
    expect(deletes[0]).toEqual({
      table: "project_comments",
      eqCol: "id",
      eqVal: "cmt-1",
    });

    const logs = await listProjectActivityLogs(client, projectId);
    expect(logs).toHaveLength(1);
    expect(logs[0].action).toBe("submitted_for_review");
  });
});
