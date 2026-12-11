import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildSampleProject,
  getProject,
  saveProject,
  saveSensitivityResult,
  saveSimulationResult,
  saveSweepResult,
} from "./hybrid-storage";
import type {
  HybridSensitivityResponse,
  HybridSimulateResponse,
  HybridSweepResult,
} from "./hybrid-types";
import { saveProposalMeta } from "./report-narrative";
import { getSupabaseEnvConfig, isSupabaseConfigured, normalizeSupabaseUrl } from "./supabase-client";
import { getAccountInitial, sanitizeAuthNextPath, translateAuthError } from "./auth-helpers";
import {
  claimPendingInvites,
  getProjectRole,
  getProjectRolesMap,
  hydrateSimulationResultFromCloud,
  inviteProjectMember,
  isValidUuidV4,
  listCloudSimulationRuns,
  listProjectMembers,
  loadCloudIdMap,
  loadCloudProjectBundle,
  loadCloudSimulationRunById,
  migrateLocalProjectsToCloud,
  prepareProjectConfigForCloud,
  removeProjectMember,
  resolveCloudProjectId,
  splitSimulationResultForCloud,
  syncCloudProjectsToLocalCache,
  updateProjectMemberRole,
  type SupabaseLikeClient,
} from "./supabase-hybrid-sync";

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

function makeFakeSupabaseClient(options?: { failUpload?: boolean }): {
  client: SupabaseLikeClient;
  upserts: Array<{ table: string; rows: unknown }>;
  inserts: Array<{ table: string; rows: unknown }>;
  uploads: Array<{ bucket: string; path: string; body: string }>;
} {
  const upserts: Array<{ table: string; rows: unknown }> = [];
  const inserts: Array<{ table: string; rows: unknown }> = [];
  const uploads: Array<{ bucket: string; path: string; body: string }> = [];

  const client: SupabaseLikeClient = {
    auth: {
      async getUser() {
        return { data: { user: { id: "11111111-1111-4111-8111-111111111111", email: "user@example.com" } }, error: null };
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
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        in() {
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return this;
        },
        maybeSingle: async () => ({ data: null, error: null }),
        single: async () => ({ data: null, error: null }),
        upsert: async (rows: unknown) => {
          upserts.push({ table, rows });
          return { data: rows, error: null };
        },
        insert: async (rows: unknown) => {
          inserts.push({ table, rows });
          return { data: rows, error: null };
        },
        delete() {
          return {
            eq: async () => ({ data: null, error: null }),
            and: async () => ({ data: null, error: null }),
          };
        },
      };
    },
    storage: {
      from(bucket: string) {
        return {
          async upload(path: string, body: string | Blob) {
            if (options?.failUpload) {
              return { data: null, error: { message: "Upload failed" } };
            }
            const text = typeof body === "string" ? body : await body.text();
            uploads.push({ bucket, path, body: text });
            return { data: { path }, error: null };
          },
          async download() {
            return { data: null, error: null };
          },
          async list() {
            return { data: [], error: null };
          },
          async remove() {
            return { data: [], error: null };
          },
        };
      },
    },
  };

  return { client, upserts, inserts, uploads };
}

beforeEach(() => {
  Object.defineProperty(globalThis, "window", {
    value: { localStorage: new MemoryStorage() },
    configurable: true,
    writable: true,
  });
});

describe("supabase-client config detection", () => {
  it("returns false when env vars are missing and true when both are set", () => {
    expect(isSupabaseConfigured({ url: "", anonKey: "" })).toBe(false);
    expect(isSupabaseConfigured({ url: "https://demo.supabase.co", anonKey: "" })).toBe(false);
    expect(isSupabaseConfigured({ url: "", anonKey: "anon-key" })).toBe(false);
    expect(isSupabaseConfigured({ url: "https://demo.supabase.co", anonKey: "anon-key" })).toBe(true);
  });

  it("normalizes Supabase URL by stripping accidental path suffixes like /rest/v1/", () => {
    expect(normalizeSupabaseUrl("  https://demo.supabase.co/rest/v1/  ")).toBe("https://demo.supabase.co");
    expect(normalizeSupabaseUrl("https://demo.supabase.co/auth/v1")).toBe("https://demo.supabase.co");
    expect(normalizeSupabaseUrl("https://demo.supabase.co/")).toBe("https://demo.supabase.co");
    expect(getSupabaseEnvConfig({ url: "https://demo.supabase.co/rest/v1/", anonKey: "k " }).url).toBe(
      "https://demo.supabase.co",
    );
    expect(normalizeSupabaseUrl("")).toBe("");
    expect(normalizeSupabaseUrl("not-a-url")).toBe("not-a-url");
  });
});

describe("auth-helpers", () => {
  it("sanitizes auth next path and blocks open redirects or /login loops", () => {
    expect(sanitizeAuthNextPath(null)).toBe("/hybrid");
    expect(sanitizeAuthNextPath("")).toBe("/hybrid");
    expect(sanitizeAuthNextPath("https://evil.example")).toBe("/hybrid");
    expect(sanitizeAuthNextPath("//evil.example")).toBe("/hybrid");
    expect(sanitizeAuthNextPath("/login")).toBe("/hybrid");
    expect(sanitizeAuthNextPath("/login?next=/hybrid")).toBe("/hybrid");
    expect(sanitizeAuthNextPath("/hybrid/proj-1/system")).toBe("/hybrid/proj-1/system");
  });

  it("translates common Supabase auth errors cleanly", () => {
    expect(translateAuthError("Invalid login credentials", "id")).toContain("Email atau kata sandi");
    expect(translateAuthError("User already registered", "en")).toContain("already registered");
    expect(translateAuthError("Email not confirmed", "id")).toContain("konfirmasi");
    expect(translateAuthError("Failed to fetch", "id")).toContain("Gagal terhubung");
    expect(translateAuthError("Password should be at least 6 characters", "id")).toContain("minimal 6 karakter");
  });

  it("extracts uppercase account initial safely", () => {
    expect(getAccountInitial("andi@company.com")).toBe("A");
    expect(getAccountInitial("  budi@x.id")).toBe("B");
    expect(getAccountInitial("")).toBe("U");
    expect(getAccountInitial(null)).toBe("U");
  });
});

describe("supabase-hybrid-sync", () => {
  it("validates UUID v4 and maps legacy IDs idempotently", () => {
    const validUuid = "22222222-2222-4222-8222-222222222222";
    expect(isValidUuidV4(validUuid)).toBe(true);
    expect(isValidUuidV4("proj-170000-abc")).toBe(false);

    expect(resolveCloudProjectId(validUuid)).toBe(validUuid);

    const mapped1 = resolveCloudProjectId("proj-legacy-1");
    const mapped2 = resolveCloudProjectId("proj-legacy-1");
    expect(isValidUuidV4(mapped1)).toBe(true);
    expect(mapped2).toBe(mapped1);
    expect(loadCloudIdMap()["proj-legacy-1"]).toBe(mapped1);
  });

  it("strips UI previews and extracts heavy weather/load blobs from config_json", () => {
    const sample = buildSampleProject("33333333-3333-4333-8333-333333333333");
    sample.weatherPreview = { source: "pvgis_tmy", annual_ghi_kwh_m2: 1850 } as unknown as typeof sample.weatherPreview;
    sample.loadPreview = { annual_kwh: 1200000 } as unknown as typeof sample.loadPreview;
    sample.simulation.weather_source = "custom_json";
    sample.simulation.weather_data = {
      hourly: [{ ghi_w_m2: 500, dni_w_m2: 400, dhi_w_m2: 100, temp_c: 28, wind_speed_m_s: 2 }],
    } as unknown as typeof sample.simulation.weather_data;
    sample.load_profile.mode = "csv";
    sample.load_profile.csv_text = "hour,kw\n0,120\n1,130";

    const prepared = prepareProjectConfigForCloud(sample);
    expect(prepared.configJson.weatherPreview).toBeUndefined();
    expect(prepared.configJson.loadPreview).toBeUndefined();
    expect(prepared.configJson.simulation.weather_data).toBeNull();
    expect(prepared.configJson.load_profile.csv_text).toBe("");
    expect(prepared.weatherCustomData).not.toBeNull();
    expect(prepared.loadCsvText).toBe("hour,kw\n0,120\n1,130");
  });

  it("splits hourly_year_1 out of summary_json and hydrates it back", () => {
    const fakeSim = {
      engine_version: "0.8.0",
      contract_version: "0.8",
      config_hash: "hash-abc",
      summary: { annual_load_kwh: 100000 },
      hourly_year_1: { pv_kw: [0, 10, 20], load_kw: [5, 5, 5] },
    } as unknown as HybridSimulateResponse;

    const { summaryJson, hourlyYear1 } = splitSimulationResultForCloud(fakeSim);
    expect((summaryJson as Record<string, unknown>).hourly_year_1).toBeUndefined();
    expect(hourlyYear1).toEqual({ pv_kw: [0, 10, 20], load_kw: [5, 5, 5] });

    const hydrated = hydrateSimulationResultFromCloud(summaryJson, hourlyYear1);
    expect(hydrated.hourly_year_1).toEqual(fakeSim.hourly_year_1);
    expect(hydrated.config_hash).toBe("hash-abc");
  });

  it("migrates local projects, proposal meta, simulation runs, and artifacts idempotently without deleting localStorage", async () => {
    const project = buildSampleProject("proj-local-99");
    saveProject(project);
    saveProposalMeta(project.id, {
      preparedBy: "Tim Teknik",
      preparedFor: "PT Surya",
      documentNumber: "DOC-01",
      projectScheme: "ppa",
      keyConditions: "Zero Export",
    });

    const fakeSim = {
      engine_version: "0.8.0",
      contract_version: "0.8",
      config_hash: "hash-99",
      summary: { annual_load_kwh: 200000 },
      hourly_year_1: { pv_kw: [1, 2, 3] },
    } as unknown as HybridSimulateResponse;
    saveSimulationResult(project.id, fakeSim, project);

    saveSweepResult(project.id, { total_combinations: 4 } as unknown as HybridSweepResult);
    saveSensitivityResult(project.id, { currency_code: "IDR" } as unknown as HybridSensitivityResponse);

    const { client, upserts, inserts, uploads } = makeFakeSupabaseClient();
    const userId = "11111111-1111-4111-8111-111111111111";

    const first = await migrateLocalProjectsToCloud(client, userId);
    expect(first.migratedCount).toBe(1);
    expect(first.failedCount).toBe(0);
    expect(upserts.some((u) => u.table === "hybrid_projects")).toBe(true);
    expect(inserts.some((i) => i.table === "hybrid_simulation_runs")).toBe(true);
    expect(inserts.filter((i) => i.table === "hybrid_analysis_artifacts").length).toBeGreaterThanOrEqual(2);
    expect(uploads.some((u) => u.bucket === "hybrid-artifacts" && u.path.endsWith("/hourly_year_1.json"))).toBe(true);

    // Data lokal tetap dipertahankan setelah migrasi sukses.
    expect(window.localStorage.getItem("renewablex.hybrid.projects.v1")).not.toBeNull();

    // Migrasi kedua tidak menduplikasi.
    const second = await migrateLocalProjectsToCloud(client, userId);
    expect(second.migratedCount).toBe(0);
    expect(second.skippedCount).toBe(1);
  });

  it("keeps local project unsynced when Storage upload fails", async () => {
    const project = buildSampleProject("proj-fail-1");
    saveProject(project);
    saveSimulationResult(
      project.id,
      {
        engine_version: "0.8.0",
        contract_version: "0.8",
        config_hash: "hash-fail",
        hourly_year_1: { pv_kw: [1] },
      } as unknown as HybridSimulateResponse,
      project,
    );

    const { client } = makeFakeSupabaseClient({ failUpload: true });
    const res = await migrateLocalProjectsToCloud(client, "11111111-1111-4111-8111-111111111111");
    expect(res.migratedCount).toBe(0);
    expect(res.failedCount).toBe(1);
    expect(window.localStorage.getItem("renewablex.hybrid.projects.v1")).not.toBeNull();
  });
});

describe("project sharing, member roles, and invite claiming", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "window", {
      value: { localStorage: new MemoryStorage() },
      configurable: true,
    });
  });

  it("defaults getProjectRole to owner when project is local-only or unmapped", () => {
    expect(getProjectRole("proj-local-only")).toBe("owner");
    expect(getProjectRolesMap()).toEqual({});
  });

  it("lists, invites, updates, and removes project members", async () => {
    const memberRows: Array<{
      id: string;
      project_id: string;
      user_id: string | null;
      role: "editor" | "viewer";
      invited_email: string;
      created_at: string;
    }> = [
      {
        id: "mem-1",
        project_id: "22222222-2222-4222-8222-222222222222",
        user_id: null,
        role: "viewer",
        invited_email: "viewer@example.com",
        created_at: "2026-12-06T00:00:00Z",
      },
    ];

    const client: SupabaseLikeClient = {
      ...makeFakeSupabaseClient().client,
      from(table: string) {
        if (table !== "hybrid_project_members") {
          return makeFakeSupabaseClient().client.from(table);
        }
        return {
          select() {
            return {
              eq() {
                return {
                  order: async () => ({ data: [...memberRows], error: null }),
                };
              },
            };
          },
          insert(payload: { project_id: string; invited_email: string; role: "editor" | "viewer" }) {
            const duplicate = memberRows.some(
              (m) => m.project_id === payload.project_id && m.invited_email === payload.invited_email,
            );
            if (duplicate) {
              return {
                select: () => ({
                  single: async () => ({
                    data: null,
                    error: { message: "duplicate key value violates unique constraint" },
                  }),
                }),
              };
            }
            const inserted = {
              id: `mem-${memberRows.length + 1}`,
              project_id: payload.project_id,
              user_id: null,
              role: payload.role,
              invited_email: payload.invited_email,
              created_at: "2026-12-06T01:00:00Z",
            };
            memberRows.push(inserted);
            return {
              select: () => ({
                single: async () => ({ data: inserted, error: null }),
              }),
            };
          },
          update(patch: { role: "editor" | "viewer" }) {
            return {
              eq(_col: string, id: string) {
                const target = memberRows.find((m) => m.id === id);
                if (target) target.role = patch.role;
                return {
                  select: () => ({
                    single: async () => ({ data: target ?? null, error: null }),
                  }),
                };
              },
            };
          },
          delete() {
            return {
              eq: async (_col: string, id: string) => {
                const idx = memberRows.findIndex((m) => m.id === id);
                if (idx >= 0) memberRows.splice(idx, 1);
                return { data: null, error: null };
              },
            };
          },
        };
      },
    };

    const projectId = "22222222-2222-4222-8222-222222222222";
    const initial = await listProjectMembers(client, projectId);
    expect(initial).toHaveLength(1);
    expect(initial[0].invited_email).toBe("viewer@example.com");

    const added = await inviteProjectMember(client, projectId, "  Editor@Example.COM ", "editor");
    expect(added.invited_email).toBe("editor@example.com");
    expect(added.role).toBe("editor");

    await expect(inviteProjectMember(client, projectId, "invalid-email", "viewer")).rejects.toThrow();
    await expect(inviteProjectMember(client, projectId, "editor@example.com", "viewer")).rejects.toThrow();

    const updated = await updateProjectMemberRole(client, added.id, "viewer");
    expect(updated.role).toBe("viewer");

    await removeProjectMember(client, added.id);
    const afterRemove = await listProjectMembers(client, projectId);
    expect(afterRemove).toHaveLength(1);
  });

  it("claims pending invites via RPC and returns 0 when rpc is unavailable", async () => {
    const noRpcClient = makeFakeSupabaseClient().client;
    expect(await claimPendingInvites(noRpcClient)).toBe(0);

    const rpcSpy = vi.fn(async () => ({ data: 3, error: null }));
    const rpcClient: SupabaseLikeClient = {
      ...noRpcClient,
      rpc: rpcSpy,
    };
    const claimed = await claimPendingInvites(rpcClient);
    expect(claimed).toBe(3);
    expect(rpcSpy).toHaveBeenCalledWith("hybrid_claim_pending_invites");
  });

  it("hydrates owner, editor, and viewer roles when syncing cloud projects", async () => {
    const ownerId = "11111111-1111-4111-8111-111111111111";
    const otherOwnerId = "99999999-9999-4999-8999-999999999999";
    const pOwn = buildSampleProject("33333333-3333-4333-8333-333333333333");
    const pEdit = buildSampleProject("44444444-4444-4444-8444-444444444444");
    const pView = buildSampleProject("55555555-5555-4555-8555-555555555555");

    const client: SupabaseLikeClient = {
      ...makeFakeSupabaseClient().client,
      from(table: string) {
        if (table === "hybrid_projects") {
          return {
            select() {
              return {
                order: async () => ({
                  data: [
                    {
                      id: pOwn.id,
                      owner_id: ownerId,
                      project_name: pOwn.project.project_name,
                      schema_version: "0.8",
                      config_json: pOwn,
                      proposal_meta_json: {},
                      created_at: pOwn.updatedAt,
                      updated_at: pOwn.updatedAt,
                    },
                    {
                      id: pEdit.id,
                      owner_id: otherOwnerId,
                      project_name: pEdit.project.project_name,
                      schema_version: "0.8",
                      config_json: pEdit,
                      proposal_meta_json: {},
                      created_at: pEdit.updatedAt,
                      updated_at: pEdit.updatedAt,
                    },
                    {
                      id: pView.id,
                      owner_id: otherOwnerId,
                      project_name: pView.project.project_name,
                      schema_version: "0.8",
                      config_json: pView,
                      proposal_meta_json: {},
                      created_at: pView.updatedAt,
                      updated_at: pView.updatedAt,
                    },
                  ],
                  error: null,
                }),
              };
            },
          };
        }
        if (table === "hybrid_project_members") {
          return {
            select() {
              return {
                eq: async () => ({
                  data: [
                    { project_id: pEdit.id, role: "editor" },
                    { project_id: pView.id, role: "viewer" },
                  ],
                  error: null,
                }),
              };
            },
          };
        }
        return makeFakeSupabaseClient().client.from(table);
      },
    };

    await syncCloudProjectsToLocalCache(client);
    expect(getProjectRole(pOwn.id)).toBe("owner");
    expect(getProjectRole(pEdit.id)).toBe("editor");
    expect(getProjectRole(pView.id)).toBe("viewer");
  });

  it("preserves local loadPreview and weatherPreview across loadCloudProjectBundle and syncCloudProjectsToLocalCache when config matches", async () => {
    const project = buildSampleProject("66666666-6666-4666-8666-666666666666");
    const sampleLoadPreview = {
      summary: {
        total_load_kwh: 1_500_000,
        peak_load_kw: 350,
        min_load_kw: 80,
        average_load_kw: 171,
        load_factor: 0.49,
        steps_count: 8760,
      },
      daily_average_24h: [{ hour: 0, avg_kw: 100, min_kw: 80, max_kw: 150 }],
      hourly_load_kw: [100, 110, 120],
    } as unknown as NonNullable<typeof project.loadPreview>;
    const sampleWeatherPreview = {
      weather_source: { dataset: "PVGIS-ERA5", elevation_m: 12, period: "TMY" },
      annual_summary: {
        total_ghi_kwh_m2: 1800,
        total_dni_kwh_m2: 1200,
        total_dhi_kwh_m2: 600,
        avg_temp_c: 27,
        min_temp_c: 22,
        max_temp_c: 33,
        avg_wind_m_s: 2.1,
      },
      monthly: [],
    } as unknown as NonNullable<typeof project.weatherPreview>;

    saveProject({
      ...project,
      loadPreview: sampleLoadPreview,
      weatherPreview: sampleWeatherPreview,
    });

    const strippedCloudConfig = prepareProjectConfigForCloud(project).configJson;
    const futureIso = "2099-01-01T00:00:00.000Z";
    const cloudRow = {
      id: project.id,
      owner_id: "11111111-1111-4111-8111-111111111111",
      project_name: project.project.project_name,
      schema_version: "0.8",
      config_json: strippedCloudConfig,
      proposal_meta_json: {},
      created_at: futureIso,
      updated_at: futureIso,
    };

    const client: SupabaseLikeClient = {
      ...makeFakeSupabaseClient().client,
      from(table: string) {
        if (table === "hybrid_projects") {
          return {
            select() {
              return {
                eq() {
                  return {
                    maybeSingle: async () => ({ data: cloudRow, error: null }),
                  };
                },
                order: async () => ({ data: [cloudRow], error: null }),
              };
            },
          };
        }
        if (table === "hybrid_analysis_artifacts") {
          return {
            select() {
              return {
                eq() {
                  return {
                    order: async () => ({ data: [], error: null }),
                  };
                },
              };
            },
          };
        }
        return makeFakeSupabaseClient().client.from(table);
      },
    };

    const hydrated = await loadCloudProjectBundle(client, project.id);
    expect(hydrated?.loadPreview).toEqual(sampleLoadPreview);
    expect(hydrated?.weatherPreview).toEqual(sampleWeatherPreview);
    expect(getProject(project.id)?.loadPreview).toEqual(sampleLoadPreview);

    await syncCloudProjectsToLocalCache(client);
    expect(getProject(project.id)?.loadPreview).toEqual(sampleLoadPreview);
    expect(getProject(project.id)?.weatherPreview).toEqual(sampleWeatherPreview);
  });

  it("drops stale local loadPreview when cloud load_profile changed", async () => {
    const project = buildSampleProject("77777777-7777-4777-8777-777777777777");
    saveProject({
      ...project,
      loadPreview: {
        summary: {
          total_load_kwh: 1_000_000,
          peak_load_kw: 200,
          min_load_kw: 50,
          average_load_kw: 114,
          load_factor: 0.57,
          steps_count: 8760,
        },
        daily_average_24h: [],
        hourly_load_kw: [],
      } as unknown as NonNullable<typeof project.loadPreview>,
    });

    const changedCloudConfig = prepareProjectConfigForCloud({
      ...project,
      load_profile: { ...project.load_profile, peak_load_kw: 999 },
    }).configJson;
    const futureIso = "2099-01-01T00:00:00.000Z";
    const cloudRow = {
      id: project.id,
      owner_id: "11111111-1111-4111-8111-111111111111",
      project_name: project.project.project_name,
      schema_version: "0.8",
      config_json: changedCloudConfig,
      proposal_meta_json: {},
      created_at: futureIso,
      updated_at: futureIso,
    };

    const client: SupabaseLikeClient = {
      ...makeFakeSupabaseClient().client,
      from(table: string) {
        if (table === "hybrid_projects") {
          return {
            select() {
              return {
                eq() {
                  return {
                    maybeSingle: async () => ({ data: cloudRow, error: null }),
                  };
                },
              };
            },
          };
        }
        if (table === "hybrid_analysis_artifacts") {
          return {
            select() {
              return {
                eq() {
                  return {
                    order: async () => ({ data: [], error: null }),
                  };
                },
              };
            },
          };
        }
        return makeFakeSupabaseClient().client.from(table);
      },
    };

    const hydrated = await loadCloudProjectBundle(client, project.id);
    expect(hydrated?.load_profile.peak_load_kw).toBe(999);
    expect(hydrated?.loadPreview).toBeNull();
  });

  it("preserves local loadPreview when cloud load_profile has reordered jsonb keys", async () => {
    const project = buildSampleProject("88888888-8888-4888-8888-888888888888");
    const sampleLoadPreview = {
      summary: {
        total_load_kwh: 1_500_000,
        peak_load_kw: 350,
        min_load_kw: 80,
        average_load_kw: 171,
        load_factor: 0.49,
        steps_count: 8760,
      },
      daily_average_24h: [{ hour: 0, avg_kw: 100, min_kw: 80, max_kw: 150 }],
      hourly_load_kw: [100, 110, 120],
    } as unknown as NonNullable<typeof project.loadPreview>;

    saveProject({
      ...project,
      loadPreview: sampleLoadPreview,
    });

    const strippedCloudConfig = prepareProjectConfigForCloud(project).configJson;
    // Simulasikan Postgres jsonb yang mengurutkan ulang key objek
    const reorderedLpEntries = Object.entries(strippedCloudConfig.load_profile).reverse();
    strippedCloudConfig.load_profile = Object.fromEntries(
      reorderedLpEntries,
    ) as typeof strippedCloudConfig.load_profile;

    const futureIso = "2099-01-01T00:00:00.000Z";
    const cloudRow = {
      id: project.id,
      owner_id: "11111111-1111-4111-8111-111111111111",
      project_name: project.project.project_name,
      schema_version: "0.8",
      config_json: strippedCloudConfig,
      proposal_meta_json: {},
      created_at: futureIso,
      updated_at: futureIso,
    };

    const client: SupabaseLikeClient = {
      ...makeFakeSupabaseClient().client,
      from(table: string) {
        if (table === "hybrid_projects") {
          return {
            select() {
              return {
                eq() {
                  return {
                    maybeSingle: async () => ({ data: cloudRow, error: null }),
                  };
                },
              };
            },
          };
        }
        if (table === "hybrid_analysis_artifacts") {
          return {
            select() {
              return {
                eq() {
                  return {
                    order: async () => ({ data: [], error: null }),
                  };
                },
              };
            },
          };
        }
        return makeFakeSupabaseClient().client.from(table);
      },
    };

    const hydrated = await loadCloudProjectBundle(client, project.id);
    expect(hydrated?.loadPreview).toEqual(sampleLoadPreview);
    expect(getProject(project.id)?.loadPreview).toEqual(sampleLoadPreview);
  });
});
