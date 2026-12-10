import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { PlatformActor } from "./admin-auth";
import {
  inspectProjectReadOnly,
  listOrganizationProjects,
  listUserAccessibleProjects,
} from "./admin-project-inspector-service";

interface RawProjectRow {
  id: string;
  owner_id: string;
  organization_id: string | null;
  project_name: string;
  schema_version?: string;
  config_json?: unknown;
  proposal_meta_json?: unknown;
  status: string;
  revision?: number;
  created_at?: string;
  updated_at: string;
}

interface MockInspectorOptions {
  projects?: RawProjectRow[];
  projectQueryError?: { code?: string; message: string } | null;
  orgMembers?: { organization_id: string; user_id: string | null }[];
  projectMembers?: { project_id: string; user_id: string | null }[];
  organizations?: { id: string; name: string }[];
  simulationRuns?: {
    id: string;
    project_id: string;
    config_hash: string;
    engine_version: string;
    contract_version: string;
    summary_json: Record<string, unknown>;
    created_at: string;
  }[];
  activityLogs?: {
    id: string;
    project_id: string;
    actor_email: string | null;
    action: string;
    metadata_json: Record<string, unknown> | null;
    created_at: string;
  }[];
  usersById?: Record<string, { id: string; email?: string | null }>;
  auditInsertError?: { message: string } | null;
}

function createMockInspectorClient(options: MockInspectorOptions = {}) {
  const projects = options.projects ?? [];
  const orgMembers = options.orgMembers ?? [];
  const projectMembers = options.projectMembers ?? [];
  const organizations = options.organizations ?? [];
  const simulationRuns = options.simulationRuns ?? [];
  const activityLogs = options.activityLogs ?? [];
  const usersById = options.usersById ?? {};

  const auditInsertMock = vi.fn(async () => ({
    data: null,
    error: options.auditInsertError ?? null,
  }));

  const storageFromMock = vi.fn(() => {
    throw new Error("Storage bucket must never be accessed in inspector");
  });

  const getUserByIdMock = vi.fn(async (id: string) => ({
    data: { user: usersById[id] ?? null },
    error: null,
  }));

  const fromMock = vi.fn((table: string) => {
    if (table === "hybrid_projects") {
      return {
        select: () => ({
          eq: (col: string, val: string) => ({
            maybeSingle: async () => {
              if (options.projectQueryError) {
                return { data: null, error: options.projectQueryError };
              }
              const found =
                projects.find((row) =>
                  col === "id" ? row.id === val : row.owner_id === val,
                ) ?? null;
              return { data: found, error: null };
            },
            order: () =>
              Promise.resolve({
                data: options.projectQueryError
                  ? null
                  : projects.filter((row) =>
                      col === "owner_id"
                        ? row.owner_id === val
                        : row.organization_id === val,
                    ),
                error: options.projectQueryError ?? null,
              }),
            then: (
              resolve: (value: {
                data: RawProjectRow[] | null;
                error: { code?: string; message: string } | null;
              }) => void,
            ) =>
              resolve({
                data: options.projectQueryError
                  ? null
                  : projects.filter((row) =>
                      col === "owner_id"
                        ? row.owner_id === val
                        : row.organization_id === val,
                    ),
                error: options.projectQueryError ?? null,
              }),
          }),
          in: (col: string, vals: string[]) =>
            Promise.resolve({
              data: options.projectQueryError
                ? null
                : projects.filter((row) => {
                    const candidate =
                      col === "id" ? row.id : row.organization_id;
                    return candidate !== null && vals.includes(candidate);
                  }),
              error: options.projectQueryError ?? null,
            }),
        }),
      };
    }

    if (table === "organization_members") {
      return {
        select: () => ({
          eq: (_col: string, val: string) =>
            Promise.resolve({
              data: orgMembers.filter((m) => m.user_id === val),
              error: null,
            }),
        }),
      };
    }

    if (table === "hybrid_project_members") {
      return {
        select: () => ({
          eq: (_col: string, val: string) =>
            Promise.resolve({
              data: projectMembers.filter((m) => m.user_id === val),
              error: null,
            }),
        }),
      };
    }

    if (table === "organizations") {
      return {
        select: () => ({
          eq: (_col: string, val: string) => ({
            maybeSingle: async () => ({
              data: organizations.find((org) => org.id === val) ?? null,
              error: null,
            }),
          }),
          in: (_col: string, vals: string[]) =>
            Promise.resolve({
              data: organizations.filter((org) => vals.includes(org.id)),
              error: null,
            }),
        }),
      };
    }

    if (table === "hybrid_simulation_runs") {
      return {
        select: () => ({
          in: (_col: string, vals: string[]) =>
            Promise.resolve({
              data: simulationRuns
                .filter((run) => vals.includes(run.project_id))
                .map((run) => ({ project_id: run.project_id })),
              error: null,
            }),
          eq: (_col: string, val: string) => ({
            order: () => ({
              limit: (n: number) => ({
                maybeSingle: async () => {
                  const matching = simulationRuns
                    .filter((run) => run.project_id === val)
                    .sort((a, b) => b.created_at.localeCompare(a.created_at))
                    .slice(0, n);
                  return { data: matching[0] ?? null, error: null };
                },
              }),
            }),
          }),
        }),
      };
    }

    if (table === "project_activity_logs") {
      return {
        select: () => ({
          eq: (_col: string, val: string) => ({
            order: () => ({
              limit: (n: number) =>
                Promise.resolve({
                  data: activityLogs
                    .filter((log) => log.project_id === val)
                    .sort((a, b) => b.created_at.localeCompare(a.created_at))
                    .slice(0, n),
                  error: null,
                }),
            }),
          }),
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
    from: fromMock,
    storage: {
      from: storageFromMock,
    },
    auth: {
      admin: {
        getUserById: getUserByIdMock,
      },
    },
  } as unknown as SupabaseClient;

  return {
    client,
    auditInsertMock,
    storageFromMock,
    getUserByIdMock,
  };
}

const ADMIN_ACTOR: PlatformActor = {
  userId: "admin-1",
  email: "admin@renewablex.id",
  role: "platform_admin",
  isRootOwner: false,
};

describe("admin-project-inspector-service", () => {
  describe("listUserAccessibleProjects", () => {
    it("returns empty array when userId is blank", async () => {
      const { client } = createMockInspectorClient();
      const rows = await listUserAccessibleProjects(client, "   ");
      expect(rows).toEqual([]);
    });

    it("merges owned, organization, and shared projects without duplicates using owner > organization > shared priority", async () => {
      const { client } = createMockInspectorClient({
        projects: [
          {
            id: "proj-owned",
            owner_id: "user-1",
            organization_id: "org-1",
            project_name: "PLTS Pabrik Owned",
            status: "active",
            updated_at: "2026-12-01T10:00:00Z",
          },
          {
            id: "proj-org",
            owner_id: "user-2",
            organization_id: "org-1",
            project_name: "PLTS Gudang Org",
            status: "draft",
            updated_at: "2026-12-03T10:00:00Z",
          },
          {
            id: "proj-shared",
            owner_id: "user-3",
            organization_id: null,
            project_name: "Microgrid Shared",
            status: "active",
            updated_at: "2026-12-02T10:00:00Z",
          },
        ],
        orgMembers: [{ organization_id: "org-1", user_id: "user-1" }],
        projectMembers: [
          { project_id: "proj-owned", user_id: "user-1" },
          { project_id: "proj-org", user_id: "user-1" },
          { project_id: "proj-shared", user_id: "user-1" },
        ],
        organizations: [{ id: "org-1", name: "PT Energi Nusantara" }],
        simulationRuns: [
          {
            id: "run-1",
            project_id: "proj-owned",
            config_hash: "h1",
            engine_version: "1.0.0",
            contract_version: "1.0",
            summary_json: {},
            created_at: "2026-12-01T11:00:00Z",
          },
          {
            id: "run-2",
            project_id: "proj-owned",
            config_hash: "h2",
            engine_version: "1.0.0",
            contract_version: "1.0",
            summary_json: {},
            created_at: "2026-12-01T12:00:00Z",
          },
          {
            id: "run-3",
            project_id: "proj-org",
            config_hash: "h3",
            engine_version: "1.0.0",
            contract_version: "1.0",
            summary_json: {},
            created_at: "2026-12-03T11:00:00Z",
          },
        ],
      });

      const rows = await listUserAccessibleProjects(client, "user-1");

      expect(rows).toHaveLength(3);
      expect(rows.map((r) => r.id)).toEqual([
        "proj-org",
        "proj-shared",
        "proj-owned",
      ]);

      const owned = rows.find((r) => r.id === "proj-owned");
      expect(owned).toMatchObject({
        accessRole: "owner",
        organizationName: "PT Energi Nusantara",
        simulationCount: 2,
      });

      const orgProj = rows.find((r) => r.id === "proj-org");
      expect(orgProj).toMatchObject({
        accessRole: "organization",
        organizationName: "PT Energi Nusantara",
        simulationCount: 1,
      });

      const shared = rows.find((r) => r.id === "proj-shared");
      expect(shared).toMatchObject({
        accessRole: "shared",
        organizationName: null,
        simulationCount: 0,
      });
    });

    it("throws safe error when database query fails", async () => {
      const { client } = createMockInspectorClient({
        projectQueryError: { message: "raw postgres internal detail" },
      });

      await expect(
        listUserAccessibleProjects(client, "user-1"),
      ).rejects.toThrow("Gagal memuat daftar proyek pengguna.");
    });
  });

  describe("listOrganizationProjects", () => {
    it("returns empty array when orgId is blank", async () => {
      const { client } = createMockInspectorClient();
      const rows = await listOrganizationProjects(client, "");
      expect(rows).toEqual([]);
    });

    it("returns organization projects sorted by updatedAt descending with simulation counts", async () => {
      const { client } = createMockInspectorClient({
        projects: [
          {
            id: "proj-1",
            owner_id: "user-1",
            organization_id: "org-1",
            project_name: "Proyek Lama",
            status: "draft",
            updated_at: "2026-11-01T00:00:00Z",
          },
          {
            id: "proj-2",
            owner_id: "user-2",
            organization_id: "org-1",
            project_name: "Proyek Baru",
            status: "active",
            updated_at: "2026-12-05T00:00:00Z",
          },
          {
            id: "proj-other",
            owner_id: "user-3",
            organization_id: "org-2",
            project_name: "Proyek Org Lain",
            status: "active",
            updated_at: "2026-12-06T00:00:00Z",
          },
        ],
        organizations: [{ id: "org-1", name: "PT Surya Mandiri" }],
        simulationRuns: [
          {
            id: "run-1",
            project_id: "proj-2",
            config_hash: "h1",
            engine_version: "1.0.0",
            contract_version: "1.0",
            summary_json: {},
            created_at: "2026-12-05T01:00:00Z",
          },
        ],
      });

      const rows = await listOrganizationProjects(client, "org-1");

      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        id: "proj-2",
        projectName: "Proyek Baru",
        organizationId: "org-1",
        organizationName: "PT Surya Mandiri",
        simulationCount: 1,
        accessRole: "organization",
      });
      expect(rows[1]).toMatchObject({
        id: "proj-1",
        simulationCount: 0,
        accessRole: "organization",
      });
    });
  });

  describe("inspectProjectReadOnly", () => {
    it("rejects reason shorter than 5 characters after trim without querying DB", async () => {
      const { client, auditInsertMock } = createMockInspectorClient();

      const result = await inspectProjectReadOnly(
        client,
        ADMIN_ACTOR,
        "proj-1",
        "  abc ",
      );

      expect(result).toEqual({
        ok: false,
        status: 400,
        code: "invalid_reason",
        message: "Alasan inspeksi minimal 5 karakter.",
      });
      expect(auditInsertMock).not.toHaveBeenCalled();
    });

    it("returns 400 invalid_project_id on Postgres 22P02 error", async () => {
      const { client, auditInsertMock } = createMockInspectorClient({
        projectQueryError: {
          code: "22P02",
          message: "invalid input syntax for type uuid",
        },
      });

      const result = await inspectProjectReadOnly(
        client,
        ADMIN_ACTOR,
        "not-a-uuid",
        "Investigasi error simulasi",
      );

      expect(result).toEqual({
        ok: false,
        status: 400,
        code: "invalid_project_id",
        message: "Format ID proyek tidak valid.",
      });
      expect(auditInsertMock).not.toHaveBeenCalled();
    });

    it("returns 404 project_not_found when project does not exist", async () => {
      const { client, auditInsertMock } = createMockInspectorClient({
        projects: [],
      });

      const result = await inspectProjectReadOnly(
        client,
        ADMIN_ACTOR,
        "missing-id",
        "Investigasi tiket dukungan #12",
      );

      expect(result).toEqual({
        ok: false,
        status: 404,
        code: "project_not_found",
        message: "Proyek tidak ditemukan.",
      });
      expect(auditInsertMock).not.toHaveBeenCalled();
    });

    it("returns read-only snapshot, skips Storage bucket, and writes project_inspected audit log", async () => {
      const { client, auditInsertMock, storageFromMock } =
        createMockInspectorClient({
          projects: [
            {
              id: "proj-123",
              owner_id: "owner-1",
              organization_id: "org-1",
              project_name: "Hybrid Tambang Kaltim",
              schema_version: "2.1",
              config_json: { pv: { capacityKw: 500 } },
              proposal_meta_json: { clientName: "PT Tambang" },
              status: "active",
              revision: 4,
              created_at: "2026-11-10T08:00:00Z",
              updated_at: "2026-12-09T09:00:00Z",
            },
          ],
          usersById: {
            "owner-1": { id: "owner-1", email: "owner@tambang.co.id" },
          },
          organizations: [{ id: "org-1", name: "PT Tambang Kaltim" }],
          simulationRuns: [
            {
              id: "run-old",
              project_id: "proj-123",
              config_hash: "hash-old",
              engine_version: "1.0.0",
              contract_version: "1.0",
              summary_json: { npv: 100 },
              created_at: "2026-12-01T00:00:00Z",
            },
            {
              id: "run-latest",
              project_id: "proj-123",
              config_hash: "hash-new",
              engine_version: "1.1.0",
              contract_version: "1.2",
              summary_json: { npv: 250000000 },
              created_at: "2026-12-09T08:30:00Z",
            },
          ],
          activityLogs: [
            {
              id: "act-1",
              project_id: "proj-123",
              actor_email: "owner@tambang.co.id",
              action: "simulation_completed",
              metadata_json: { status: "completed", note: "Simulasi selesai" },
              created_at: "2026-12-09T08:31:00Z",
            },
            {
              id: "act-2",
              project_id: "proj-123",
              actor_email: null,
              action: "project_created",
              metadata_json: null,
              created_at: "2026-12-09T08:00:00Z",
            },
          ],
        });

      const result = await inspectProjectReadOnly(
        client,
        ADMIN_ACTOR,
        "proj-123",
        "  Investigasi keluhan hasil IRR  ",
      );

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.snapshot.project).toEqual({
        id: "proj-123",
        projectName: "Hybrid Tambang Kaltim",
        ownerId: "owner-1",
        ownerEmail: "owner@tambang.co.id",
        organizationId: "org-1",
        organizationName: "PT Tambang Kaltim",
        schemaVersion: "2.1",
        status: "active",
        revision: 4,
        configJson: { pv: { capacityKw: 500 } },
        proposalMetaJson: { clientName: "PT Tambang" },
        createdAt: "2026-11-10T08:00:00Z",
        updatedAt: "2026-12-09T09:00:00Z",
      });

      expect(result.snapshot.latestRun).toEqual({
        id: "run-latest",
        configHash: "hash-new",
        engineVersion: "1.1.0",
        contractVersion: "1.2",
        summaryJson: { npv: 250000000 },
        createdAt: "2026-12-09T08:30:00Z",
      });

      expect(result.snapshot.activityLogs).toEqual([
        {
          id: "act-1",
          actorEmail: "owner@tambang.co.id",
          action: "simulation_completed",
          summary: "simulation_completed (completed): Simulasi selesai",
          createdAt: "2026-12-09T08:31:00Z",
        },
        {
          id: "act-2",
          actorEmail: "Sistem",
          action: "project_created",
          summary: "project_created",
          createdAt: "2026-12-09T08:00:00Z",
        },
      ]);

      expect(storageFromMock).not.toHaveBeenCalled();
      expect(auditInsertMock).toHaveBeenCalledTimes(1);
      expect(auditInsertMock).toHaveBeenCalledWith({
        actor_id: "admin-1",
        actor_email: "admin@renewablex.id",
        actor_role: "platform_admin",
        action: "project_inspected",
        target_type: "project",
        target_id: "proj-123",
        reason: "Investigasi keluhan hasil IRR",
        metadata_json: {
          projectName: "Hybrid Tambang Kaltim",
          ownerId: "owner-1",
          organizationId: "org-1",
        },
      });
    });

    it("handles null latestRun and minimal/non-object config_json safely", async () => {
      const { client } = createMockInspectorClient({
        projects: [
          {
            id: "proj-legacy",
            owner_id: "owner-2",
            organization_id: null,
            project_name: "Proyek Legacy",
            schema_version: "1.0",
            config_json: null,
            proposal_meta_json: [],
            status: "draft",
            revision: 1,
            created_at: "2026-10-01T00:00:00Z",
            updated_at: "2026-10-01T00:00:00Z",
          },
        ],
      });

      const result = await inspectProjectReadOnly(
        client,
        ADMIN_ACTOR,
        "proj-legacy",
        "Verifikasi migrasi proyek lama",
      );

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.snapshot.project.ownerEmail).toBeNull();
      expect(result.snapshot.project.organizationName).toBeNull();
      expect(result.snapshot.project.configJson).toEqual({});
      expect(result.snapshot.project.proposalMetaJson).toEqual({});
      expect(result.snapshot.latestRun).toBeNull();
      expect(result.snapshot.activityLogs).toEqual([]);
    });
  });
});
