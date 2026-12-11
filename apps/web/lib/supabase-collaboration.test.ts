import { beforeEach, describe, expect, it, vi } from "vitest";
import { formatCloudSyncErrorToast } from "./auth-context";
import { CLOUD_SYNC_ERROR_EVENT, emitCloudSyncError, type CloudSyncErrorDetail } from "./cloud-sync-bridge";
import { buildSampleProject } from "./hybrid-storage";
import {
  setLocalProjectOrganizationId,
  upsertCloudProject,
  type SupabaseLikeClient,
} from "./supabase-hybrid-sync";
import {
  canDecideProjectReview,
  canReopenProjectRevision,
  canSubmitProjectForReview,
  CloudSyncConflictError,
  decideProjectReview,
  getProjectCollabMeta,
  isProjectLocked,
  reopenProjectRevision,
  setLocalProjectCollabMeta,
  submitProjectForReview,
} from "./supabase-collaboration";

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

function makeFakeCollabSupabase(options?: {
  existingRow?: Record<string, unknown> | null;
  upsertErrorMsg?: string;
  upsertErrorCode?: string;
  enforceInsertOwnerRls?: boolean;
}) {
  const rpcCalls: Array<{ fn: string; params: Record<string, unknown> | undefined }> = [];
  const upsertPayloads: Array<Record<string, unknown>> = [];
  const updatePayloads: Array<Record<string, unknown>> = [];

  const client: SupabaseLikeClient = {
    auth: {
      async getUser() {
        return { data: { user: { id: "user-1", email: "lead@surya.co.id" } }, error: null };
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
    from() {
      const chain: Record<string, unknown> = {
        select() {
          return chain;
        },
        eq() {
          return chain;
        },
        async maybeSingle() {
          return { data: options?.existingRow ?? null, error: null };
        },
        update(payload: Record<string, unknown>) {
          updatePayloads.push(payload);
          return {
            async eq() {
              if (options?.upsertErrorMsg || options?.upsertErrorCode) {
                return {
                  error: {
                    ...(options.upsertErrorCode ? { code: options.upsertErrorCode } : {}),
                    ...(options.upsertErrorMsg ? { message: options.upsertErrorMsg } : {}),
                  },
                };
              }
              return { error: null };
            },
          };
        },
        async upsert(payload: Record<string, unknown>) {
          upsertPayloads.push(payload);
          if (options?.enforceInsertOwnerRls && !payload.owner_id) {
            return {
              error: {
                code: "42501",
                message: 'new row violates row-level security policy for table "hybrid_projects"',
              },
            };
          }
          if (options?.upsertErrorMsg || options?.upsertErrorCode) {
            return {
              error: {
                ...(options.upsertErrorCode ? { code: options.upsertErrorCode } : {}),
                ...(options.upsertErrorMsg ? { message: options.upsertErrorMsg } : {}),
              },
            };
          }
          return { error: null };
        },
      };
      return chain;
    },
    async rpc(fn: string, params?: Record<string, unknown>) {
      rpcCalls.push({ fn, params });
      if (fn === "hybrid_submit_for_review") {
        return {
          data: {
            id: params?.p_project_id,
            status: "in_review",
            revision: 2,
            review_note: params?.p_note ?? null,
            submitted_for_review_at: "2026-12-07T01:00:00.000Z",
          },
          error: null,
        };
      }
      if (fn === "hybrid_decide_review") {
        return {
          data: {
            id: params?.p_project_id,
            status: params?.p_decision,
            revision: 2,
            review_note: params?.p_note ?? null,
            approved_at: params?.p_decision === "approved" ? "2026-12-07T01:05:00.000Z" : null,
            approved_run_id: params?.p_approved_run_id ?? null,
          },
          error: null,
        };
      }
      if (fn === "hybrid_reopen_project_revision") {
        return {
          data: {
            id: params?.p_project_id,
            status: "draft",
            revision: 3,
            review_note: params?.p_note ?? null,
          },
          error: null,
        };
      }
      return { data: null, error: null };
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

  return { client, rpcCalls, upsertPayloads, updatePayloads };
}

describe("supabase-collaboration", () => {
  beforeEach(() => {
    const storage = new MemoryStorage();
    Object.defineProperty(globalThis, "window", {
      value: { localStorage: storage },
      writable: true,
      configurable: true,
    });
  });

  it("enforces Stage 12A role rules for submit, ACC decision, and reopen", () => {
    expect(canSubmitProjectForReview("owner", "draft")).toBe(true);
    expect(canSubmitProjectForReview("editor", "changes_requested")).toBe(true);
    expect(canSubmitProjectForReview("viewer", "draft")).toBe(false);
    expect(canSubmitProjectForReview("owner", "in_review")).toBe(false);

    setLocalProjectOrganizationId("org-proj", "org-1");
    expect(canDecideProjectReview("org-proj", "owner", "owner", "in_review")).toBe(true);
    expect(canDecideProjectReview("org-proj", "admin", "owner", "in_review")).toBe(true);
    expect(canDecideProjectReview("org-proj", "engineer", "editor", "in_review")).toBe(false);
    expect(canDecideProjectReview("org-proj", "viewer", "viewer", "in_review")).toBe(false);
    expect(canDecideProjectReview("org-proj", "owner", "owner", "draft")).toBe(false);

    setLocalProjectOrganizationId("personal-proj", null);
    expect(canDecideProjectReview("personal-proj", null, "owner", "in_review")).toBe(true);
    expect(canDecideProjectReview("personal-proj", null, "editor", "in_review")).toBe(false);

    expect(canReopenProjectRevision("editor", "approved")).toBe(true);
    expect(canReopenProjectRevision("viewer", "approved")).toBe(false);
    expect(canReopenProjectRevision("owner", "draft")).toBe(false);
  });

  it("tracks locked state for in_review and approved projects", () => {
    setLocalProjectCollabMeta("p-1", { status: "draft", revision: 1 });
    expect(isProjectLocked("p-1")).toBe(false);

    setLocalProjectCollabMeta("p-1", { status: "changes_requested", revision: 1 });
    expect(isProjectLocked("p-1")).toBe(false);

    setLocalProjectCollabMeta("p-1", { status: "in_review", revision: 1 });
    expect(isProjectLocked("p-1")).toBe(true);

    setLocalProjectCollabMeta("p-1", { status: "approved", revision: 2 });
    expect(isProjectLocked("p-1")).toBe(true);
  });

  it("rejects cloud upsert when server revision is newer or project is locked", async () => {
    const project = buildSampleProject("11111111-1111-4111-8111-111111111111");
    setLocalProjectCollabMeta(project.id, { status: "draft", revision: 1 });

    const { client: conflictClient } = makeFakeCollabSupabase({
      existingRow: {
        id: project.id,
        owner_id: "user-1",
        status: "draft",
        revision: 3,
        last_edited_by_email: "rekan@surya.co.id",
      },
    });

    await expect(upsertCloudProject(conflictClient, "user-1", project)).rejects.toMatchObject({
      name: "CloudSyncConflictError",
      code: "REVISION_CONFLICT",
      serverRevision: 3,
      serverUpdatedBy: "rekan@surya.co.id",
    });

    const { client: lockedClient } = makeFakeCollabSupabase({
      existingRow: {
        id: project.id,
        owner_id: "user-1",
        status: "approved",
        revision: 1,
      },
    });

    await expect(upsertCloudProject(lockedClient, "user-1", project)).rejects.toBeInstanceOf(
      CloudSyncConflictError,
    );
    await expect(upsertCloudProject(lockedClient, "user-1", project)).rejects.toMatchObject({
      code: "PROJECT_LOCKED",
    });
  });

  it("calls workflow RPCs and updates local collaboration metadata", async () => {
    const projectId = "22222222-2222-4222-8222-222222222222";
    const { client, rpcCalls } = makeFakeCollabSupabase();

    const submitted = await submitProjectForReview(client, projectId, "Mohon cek BESS");
    expect(submitted.status).toBe("in_review");
    expect(submitted.revision).toBe(2);
    expect(getProjectCollabMeta(projectId).status).toBe("in_review");

    const approved = await decideProjectReview(
      client,
      projectId,
      "approved",
      "ACC proposal",
      "run-99",
    );
    expect(approved.status).toBe("approved");
    expect(approved.approvedRunId).toBe("run-99");
    expect(isProjectLocked(projectId)).toBe(true);

    const reopened = await reopenProjectRevision(client, projectId, "Update harga kabel");
    expect(reopened.status).toBe("draft");
    expect(reopened.revision).toBe(3);
    expect(isProjectLocked(projectId)).toBe(false);

    expect(rpcCalls.map((c) => c.fn)).toEqual([
      "hybrid_submit_for_review",
      "hybrid_decide_review",
      "hybrid_reopen_project_revision",
    ]);
  });

  it("menolak userId kosong tanpa memanggil upsert", async () => {
    const project = buildSampleProject("44444444-4444-4444-8444-444444444444");
    let upsertCalled = false;
    const { client } = makeFakeCollabSupabase();
    const guarded = {
      ...client,
      from() {
        const chain = (client.from as () => Record<string, unknown>)();
        return {
          ...chain,
          upsert: async () => {
            upsertCalled = true;
            return { error: null };
          },
        };
      },
    };
    await expect(upsertCloudProject(guarded, "   ", project)).rejects.toThrow("Sesi login berakhir");
    expect(upsertCalled).toBe(false);
  });

  it("menolak preflight saat baris cloud milik akun lain", async () => {
    const project = buildSampleProject("55555555-5555-4555-8555-555555555555");
    const { client } = makeFakeCollabSupabase({
      existingRow: { id: project.id, owner_id: "akun-lain", status: "draft", revision: 1 },
    });
    await expect(upsertCloudProject(client, "user-1", project)).rejects.toThrow("milik akun lain");
  });

  it("memetakan galat RLS personal menjadi milik akun lain (bukan tuduhan multi akun) dan mencatat kode Supabase", async () => {
    const project = buildSampleProject("66666666-6666-4666-8666-666666666666");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { client } = makeFakeCollabSupabase({
        upsertErrorCode: "42501",
        upsertErrorMsg: 'new row violates row-level security policy for table "hybrid_projects"',
      });
      await expect(upsertCloudProject(client, "user-1", project)).rejects.toMatchObject({
        code: "OWNER_MISMATCH",
      });
      try {
        await upsertCloudProject(client, "user-1", project);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        expect(msg.toLowerCase()).toContain("duplikat");
        expect(msg.toLowerCase()).toContain("akun pemilik");
        expect(msg).not.toContain("Sesi login tidak cocok");
        expect(msg).not.toContain("satu akun aktif");
      }
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("hybrid_projects"),
        expect.objectContaining({
          projectId: project.id,
          cause: "OWNER_MISMATCH",
          supabaseCode: "42501",
        }),
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("memetakan galat RLS organisasi menjadi pesan peran viewer/hak tulis", async () => {
    const project = buildSampleProject("77777777-7777-4777-8777-777777777777");
    const { client } = makeFakeCollabSupabase({
      upsertErrorCode: "42501",
      upsertErrorMsg: 'new row violates row-level security policy for table "hybrid_projects"',
    });
    await expect(upsertCloudProject(client, "user-1", project, null, "org-1")).rejects.toMatchObject({
      code: "VIEWER_ROLE",
    });
    await expect(upsertCloudProject(client, "user-1", project, null, "org-1")).rejects.toThrow(
      "hak tulis",
    );
  });

  it("menolak peran viewer pada proyek personal dengan kode VIEWER_ROLE", async () => {
    const project = buildSampleProject("88888888-8888-4888-8888-888888888888");
    window.localStorage.setItem(
      "renewablex.hybrid.project_roles.v1",
      JSON.stringify({ [project.id]: "viewer" }),
    );
    const { client } = makeFakeCollabSupabase({
      existingRow: { id: project.id, owner_id: "akun-lain", status: "draft", revision: 1 },
    });
    await expect(upsertCloudProject(client, "user-1", project)).rejects.toMatchObject({
      code: "VIEWER_ROLE",
    });
    await expect(upsertCloudProject(client, "user-1", project)).rejects.toThrow("viewer");
  });

  it("memetakan galat JWT kedaluwarsa menjadi SESSION_EXPIRED", async () => {
    const project = buildSampleProject("99999999-9999-4999-8999-999999999999");
    const { client } = makeFakeCollabSupabase({
      upsertErrorCode: "PGRST301",
      upsertErrorMsg: "JWT expired",
    });
    await expect(upsertCloudProject(client, "user-1", project)).rejects.toMatchObject({
      code: "SESSION_EXPIRED",
    });
    await expect(upsertCloudProject(client, "user-1", project)).rejects.toThrow("Sesi login berakhir");
  });

  it("memperbarui proyek cloud milik sendiri memakai update agar tidak memicu RLS INSERT tanpa owner_id", async () => {
    const project = buildSampleProject("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    const { client, upsertPayloads, updatePayloads } = makeFakeCollabSupabase({
      existingRow: {
        id: project.id,
        owner_id: "user-1",
        status: "draft",
        revision: 1,
      },
      enforceInsertOwnerRls: true,
    });

    const syncedId = await upsertCloudProject(client, "user-1", project);
    expect(syncedId).toBe(project.id);
    expect(updatePayloads).toHaveLength(1);
    expect(upsertPayloads).toHaveLength(0);
    expect(updatePayloads[0]).not.toHaveProperty("owner_id");
  });

  it("emitCloudSyncError mengirim detail berisi projectId dan code penyebab", () => {
    const dispatched: Array<{ type: string; detail: CloudSyncErrorDetail }> = [];
    Object.defineProperty(globalThis, "window", {
      value: {
        localStorage: new MemoryStorage(),
        dispatchEvent: (ev: Event) => {
          dispatched.push({
            type: ev.type,
            detail: (ev as CustomEvent<CloudSyncErrorDetail>).detail,
          });
          return true;
        },
      },
      writable: true,
      configurable: true,
    });

    emitCloudSyncError({
      projectId: "proj-load-1",
      code: "OWNER_MISMATCH",
      message: "Proyek cloud ini milik akun lain.",
      operation: "save_project",
    });

    expect(dispatched).toHaveLength(1);
    expect(dispatched[0].type).toBe(CLOUD_SYNC_ERROR_EVENT);
    expect(dispatched[0].detail).toEqual({
      projectId: "proj-load-1",
      code: "OWNER_MISMATCH",
      message: "Proyek cloud ini milik akun lain.",
      operation: "save_project",
    });
  });

  it("formatCloudSyncErrorToast menjelaskan simpan lokal aman dan penyebab sync cloud secara jujur", () => {
    const ownerToast = formatCloudSyncErrorToast(
      { projectId: "p-1", code: "OWNER_MISMATCH", operation: "save_project" },
      "id",
    );
    expect(ownerToast.toLowerCase()).toContain("lokal");
    expect(ownerToast.toLowerCase()).toContain("sinkronisasi cloud gagal");
    expect(ownerToast.toLowerCase()).toContain("duplikat");
    expect(ownerToast).not.toContain("satu akun aktif");

    const viewerToast = formatCloudSyncErrorToast(
      { projectId: "p-2", code: "VIEWER_ROLE", operation: "save_project" },
      "id",
    );
    expect(viewerToast.toLowerCase()).toContain("lokal");
    expect(viewerToast.toLowerCase()).toContain("viewer");

    const sessionToast = formatCloudSyncErrorToast(
      { projectId: "p-3", code: "SESSION_EXPIRED", operation: "save_project" },
      "id",
    );
    expect(sessionToast.toLowerCase()).toContain("lokal");
    expect(sessionToast.toLowerCase()).toContain("sesi login");
  });
});
