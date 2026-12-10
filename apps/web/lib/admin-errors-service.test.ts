import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  listSimulationErrors,
  recordSimulationError,
  validateSimulationErrorInput,
} from "./admin-errors-service";

interface SimulationErrorDbRow {
  id: string;
  user_id: string | null;
  user_email: string | null;
  project_id: string | null;
  project_name: string | null;
  endpoint: string;
  http_status: number | null;
  error_code: string | null;
  error_message: string;
  context_json: Record<string, unknown>;
  created_at: string;
}

function makeErrorRow(
  overrides: Partial<SimulationErrorDbRow> = {},
): SimulationErrorDbRow {
  return {
    id: "err-1",
    user_id: "user-1",
    user_email: "dev@renewablex.id",
    project_id: "11111111-1111-4111-8111-111111111111",
    project_name: "PLTS Pabrik Cikarang",
    endpoint: "/v1/hybrid/simulate",
    http_status: 422,
    error_code: "validation_error",
    error_message: "BESS capacity cannot be negative.",
    context_json: {
      topologyMode: "advanced",
      financeMode: "project_finance",
      multiYearMode: "scaled_year_1",
    },
    created_at: "2026-12-10T05:00:00Z",
    ...overrides,
  };
}

function createMockErrorsClient(options: {
  rows?: SimulationErrorDbRow[];
  insertError?: { message: string } | null;
  selectError?: { message: string } | null;
} = {}) {
  const rows = [...(options.rows ?? [])];
  let lastRange: { from: number; to: number } | null = null;
  let lastInserted: Record<string, unknown> | null = null;

  const fromMock = vi.fn((table: string) => {
    if (table !== "platform_simulation_errors") {
      throw new Error(`Unexpected table: ${table}`);
    }

    return {
      insert: (payload: Record<string, unknown>) => {
        lastInserted = payload;
        return {
          select: () => ({
            single: vi.fn(async () => {
              if (options.insertError) {
                return { data: null, error: options.insertError };
              }
              const created: SimulationErrorDbRow = {
                id: "err-created-1",
                user_id: (payload.user_id as string | null) ?? null,
                user_email: (payload.user_email as string | null) ?? null,
                project_id: (payload.project_id as string | null) ?? null,
                project_name: (payload.project_name as string | null) ?? null,
                endpoint: String(payload.endpoint ?? ""),
                http_status:
                  typeof payload.http_status === "number" ? payload.http_status : null,
                error_code:
                  typeof payload.error_code === "string" ? payload.error_code : null,
                error_message: String(payload.error_message ?? ""),
                context_json:
                  (payload.context_json as Record<string, unknown>) ?? {},
                created_at: "2026-12-10T05:30:00Z",
              };
              rows.unshift(created);
              return { data: created, error: null };
            }),
          }),
        };
      },
      select: (_cols: string, selectOpts?: { count?: string }) => {
        const filters: Array<{ col: string; val: string }> = [];
        let orClause: string | null = null;

        const applyFilters = () =>
          rows.filter((row) => {
            const eqMatch = filters.every(
              (f) => String(row[f.col as keyof SimulationErrorDbRow] ?? "") === f.val,
            );
            if (!eqMatch) return false;
            if (!orClause) return true;
            const termMatch = /\.ilike\.%([^%]+)%/i.exec(orClause);
            if (!termMatch) return true;
            const term = termMatch[1].toLowerCase();
            return [
              row.project_name ?? "",
              row.user_email ?? "",
              row.error_code ?? "",
              row.error_message ?? "",
              row.endpoint ?? "",
            ].some((val) => val.toLowerCase().includes(term));
          });

        const builder = {
          eq: (col: string, val: string) => {
            filters.push({ col, val });
            return builder;
          },
          or: (clause: string) => {
            orClause = clause;
            return builder;
          },
          order: (_col: string, orderOpts?: { ascending?: boolean }) => ({
            range: vi.fn(async (from: number, to: number) => {
              lastRange = { from, to };
              if (options.selectError) {
                return { data: null, count: null, error: options.selectError };
              }
              const matched = applyFilters().sort((a, b) => {
                const cmp = a.created_at.localeCompare(b.created_at);
                return orderOpts?.ascending ? cmp : -cmp;
              });
              const sliced = matched.slice(from, to + 1);
              return {
                data: sliced,
                count: selectOpts?.count === "exact" ? matched.length : null,
                error: null,
              };
            }),
          }),
        };

        return builder;
      },
    };
  });

  return {
    client: { from: fromMock } as unknown as SupabaseClient,
    getLastRange: () => lastRange,
    getLastInserted: () => lastInserted,
  };
}

describe("validateSimulationErrorInput", () => {
  it("strips query/hash from endpoint, caps errorMessage, and allowlists contextJson", () => {
    const result = validateSimulationErrorInput({
      projectId: "11111111-1111-4111-8111-111111111111",
      projectName: "  PLTS Industri Bekasi  ",
      endpoint: "/v1/hybrid/simulate?token=secret#frag",
      httpStatus: 422,
      errorCode: "validation_error",
      errorMessage: "  Invalid PV tilt angle.  ",
      contextJson: {
        topologyMode: "advanced",
        financeMode: "corporate",
        activeComponents: ["pv", "bess"],
        multiYearMode: "full_multi_year",
        secretApiKey: "should-be-stripped",
        rawPayload: { nested: true },
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data).toEqual({
      projectId: "11111111-1111-4111-8111-111111111111",
      projectName: "PLTS Industri Bekasi",
      endpoint: "/v1/hybrid/simulate",
      httpStatus: 422,
      errorCode: "validation_error",
      errorMessage: "Invalid PV tilt angle.",
      contextJson: {
        topologyMode: "advanced",
        financeMode: "corporate",
        activeComponents: ["pv", "bess"],
        multiYearMode: "full_multi_year",
      },
    });
  });

  it("caps errorMessage to 2000 characters", () => {
    const longMessage = "x".repeat(2500);
    const result = validateSimulationErrorInput({
      endpoint: "/v1/hybrid/jobs",
      errorMessage: longMessage,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.errorMessage.length).toBe(2000);
  });

  it("rejects non-object payload, empty endpoint, or empty errorMessage", () => {
    expect(validateSimulationErrorInput(null).ok).toBe(false);
    expect(
      validateSimulationErrorInput({ endpoint: "   ", errorMessage: "boom" }).ok,
    ).toBe(false);
    expect(
      validateSimulationErrorInput({ endpoint: "/v1/hybrid/simulate", errorMessage: "  " }).ok,
    ).toBe(false);
  });

  it("sets non-UUID projectId to null so database uuid column never rejects local ids", () => {
    const result = validateSimulationErrorInput({
      projectId: "local-draft-123",
      endpoint: "/v1/hybrid/simulate",
      errorMessage: "Engine timeout",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.projectId).toBeNull();
  });
});

describe("recordSimulationError", () => {
  it("inserts validated telemetry into platform_simulation_errors and maps SimulationErrorRow", async () => {
    const mock = createMockErrorsClient();
    const row = await recordSimulationError(
      mock.client,
      { id: "user-99", email: "Engineer@RenewableX.id" },
      {
        projectId: "11111111-1111-4111-8111-111111111111",
        projectName: "Microgrid 3T Sumba",
        endpoint: "/v1/hybrid/jobs",
        httpStatus: 500,
        errorCode: "engine_failure",
        errorMessage: "Solver failed to converge.",
        contextJson: {
          topologyMode: "simple",
          multiYearMode: "full_multi_year",
        },
      },
    );

    expect(mock.getLastInserted()).toMatchObject({
      user_id: "user-99",
      user_email: "engineer@renewablex.id",
      project_id: "11111111-1111-4111-8111-111111111111",
      project_name: "Microgrid 3T Sumba",
      endpoint: "/v1/hybrid/jobs",
      http_status: 500,
      error_code: "engine_failure",
      error_message: "Solver failed to converge.",
    });

    expect(row).toEqual({
      id: "err-created-1",
      userId: "user-99",
      userEmail: "engineer@renewablex.id",
      projectId: "11111111-1111-4111-8111-111111111111",
      projectName: "Microgrid 3T Sumba",
      endpoint: "/v1/hybrid/jobs",
      httpStatus: 500,
      errorCode: "engine_failure",
      errorMessage: "Solver failed to converge.",
      contextJson: {
        topologyMode: "simple",
        multiYearMode: "full_multi_year",
      },
      createdAt: "2026-12-10T05:30:00Z",
    });
  });

  it("throws when database insert fails", async () => {
    const mock = createMockErrorsClient({
      insertError: { message: "permission denied" },
    });

    await expect(
      recordSimulationError(
        mock.client,
        { id: "user-1", email: "user@example.com" },
        {
          projectId: null,
          projectName: null,
          endpoint: "/v1/hybrid/simulate",
          httpStatus: 500,
          errorCode: null,
          errorMessage: "Failure",
          contextJson: {},
        },
      ),
    ).rejects.toThrow("permission denied");
  });
});

describe("listSimulationErrors", () => {
  it("lists simulation errors with pagination, errorCode filter, and search q", async () => {
    const mock = createMockErrorsClient({
      rows: [
        makeErrorRow({
          id: "err-1",
          error_code: "validation_error",
          project_name: "PLTS Cikarang",
          created_at: "2026-12-10T04:00:00Z",
        }),
        makeErrorRow({
          id: "err-2",
          error_code: "engine_timeout",
          project_name: "BESS Karawang",
          created_at: "2026-12-10T05:00:00Z",
        }),
        makeErrorRow({
          id: "err-3",
          error_code: "engine_timeout",
          project_name: "Biomass Riau",
          created_at: "2026-12-10T06:00:00Z",
        }),
      ],
    });

    const filtered = await listSimulationErrors(mock.client, {
      errorCode: "engine_timeout",
      q: "Karawang",
      page: 1,
      pageSize: 10,
    });

    expect(mock.getLastRange()).toEqual({ from: 0, to: 9 });
    expect(filtered.total).toBe(1);
    expect(filtered.page).toBe(1);
    expect(filtered.pageSize).toBe(10);
    expect(filtered.items.map((item) => item.id)).toEqual(["err-2"]);
  });

  it("throws when database select fails", async () => {
    const mock = createMockErrorsClient({
      selectError: { message: "db connection lost" },
    });

    await expect(listSimulationErrors(mock.client, {})).rejects.toThrow(
      "db connection lost",
    );
  });
});
