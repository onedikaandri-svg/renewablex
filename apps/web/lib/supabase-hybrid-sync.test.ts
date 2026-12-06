import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildSampleProject,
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
  hydrateSimulationResultFromCloud,
  isValidUuidV4,
  loadCloudIdMap,
  migrateLocalProjectsToCloud,
  prepareProjectConfigForCloud,
  resolveCloudProjectId,
  splitSimulationResultForCloud,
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
