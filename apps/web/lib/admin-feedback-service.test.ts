import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { PlatformActor } from "./admin-auth";
import {
  listAdminFeedback,
  updateAdminFeedback,
} from "./admin-feedback-service";
import type { FeedbackStatus } from "./feedback-service";

interface FeedbackDbRow {
  id: string;
  user_id: string;
  user_email: string;
  category: string;
  subject: string;
  message: string;
  page_path: string;
  app_context_json: Record<string, unknown>;
  status: string;
  admin_note: string | null;
  handled_by: string | null;
  handled_at: string | null;
  created_at: string;
  updated_at: string;
}

const ADMIN_ACTOR: PlatformActor = {
  userId: "admin-1",
  email: "admin@renewablex.id",
  role: "platform_admin",
  isRootOwner: false,
};

function makeFeedbackRow(overrides: Partial<FeedbackDbRow> = {}): FeedbackDbRow {
  return {
    id: "fb-1",
    user_id: "user-1",
    user_email: "user@example.com",
    category: "bug",
    subject: "Grafik tidak muncul",
    message: "Grafik cashflow kosong pada proyek baru.",
    page_path: "/projects/p1",
    app_context_json: { appVersion: "1.0.0" },
    status: "new",
    admin_note: null,
    handled_by: null,
    handled_at: null,
    created_at: "2026-04-01T10:00:00Z",
    updated_at: "2026-04-01T10:00:00Z",
    ...overrides,
  };
}

function createMockAdminFeedbackClient(options: {
  rows?: FeedbackDbRow[];
  selectError?: { message: string } | null;
  updateError?: { message: string } | null;
  auditError?: { message: string } | null;
} = {}) {
  const rows = [...(options.rows ?? [])];
  const auditLogs: Array<Record<string, unknown>> = [];
  let lastRange: { from: number; to: number } | null = null;

  const auditInsertMock = vi.fn(async (payload: Record<string, unknown>) => {
    if (options.auditError) {
      return { data: null, error: options.auditError };
    }
    auditLogs.push(payload);
    return { data: null, error: null };
  });

  const fromMock = vi.fn((table: string) => {
    if (table === "user_feedback") {
      return {
        select: (_cols: string, selectOpts?: { count?: string }) => {
          const filters: Array<{ col: string; val: string }> = [];

          const applyFilters = () =>
            rows.filter((row) =>
              filters.every((f) => String(row[f.col as keyof FeedbackDbRow] ?? "") === f.val),
            );

          const builder = {
            eq: (col: string, val: string) => {
              filters.push({ col, val });
              return builder;
            },
            maybeSingle: vi.fn(async () => {
              if (options.selectError) {
                return { data: null, error: options.selectError };
              }
              const matched = applyFilters();
              return { data: matched[0] ?? null, error: null };
            }),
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
        update: (payload: Partial<FeedbackDbRow>) => ({
          eq: (_col: string, idVal: string) => ({
            select: () => ({
              single: vi.fn(async () => {
                if (options.updateError) {
                  return { data: null, error: options.updateError };
                }
                const idx = rows.findIndex((row) => row.id === idVal);
                if (idx < 0) {
                  return { data: null, error: { message: "Row not found" } };
                }
                rows[idx] = { ...rows[idx], ...payload };
                return { data: rows[idx], error: null };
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
  } as unknown as SupabaseClient;

  return {
    client,
    rows,
    auditLogs,
    getLastRange: () => lastRange,
  };
}

describe("admin-feedback-service", () => {
  it("lists feedback with status and category filters and pagination", async () => {
    const mock = createMockAdminFeedbackClient({
      rows: [
        makeFeedbackRow({ id: "fb-1", status: "new", category: "bug", created_at: "2026-04-01T10:00:00Z" }),
        makeFeedbackRow({ id: "fb-2", status: "resolved", category: "bug", created_at: "2026-04-02T10:00:00Z" }),
        makeFeedbackRow({ id: "fb-3", status: "new", category: "feature", created_at: "2026-04-03T10:00:00Z" }),
        makeFeedbackRow({ id: "fb-4", status: "new", category: "bug", created_at: "2026-04-04T10:00:00Z" }),
        makeFeedbackRow({ id: "fb-5", status: "new", category: "bug", created_at: "2026-04-05T10:00:00Z" }),
      ],
    });

    const filtered = await listAdminFeedback(mock.client, {
      status: "new",
      category: "bug",
      page: 2,
      pageSize: 2,
    });

    expect(filtered.total).toBe(3);
    expect(filtered.page).toBe(2);
    expect(filtered.pageSize).toBe(2);
    expect(filtered.items.map((item) => item.id)).toEqual(["fb-1"]);
    expect(mock.getLastRange()).toEqual({ from: 2, to: 3 });
  });

  it("uses default pagination and clamps oversized pageSize to 100", async () => {
    const mock = createMockAdminFeedbackClient({
      rows: [
        makeFeedbackRow({ id: "fb-1", created_at: "2026-04-01T10:00:00Z" }),
        makeFeedbackRow({ id: "fb-2", created_at: "2026-04-02T10:00:00Z" }),
      ],
    });

    const defaultPage = await listAdminFeedback(mock.client, {});
    expect(defaultPage.page).toBe(1);
    expect(defaultPage.pageSize).toBe(25);
    expect(defaultPage.items.map((item) => item.id)).toEqual(["fb-2", "fb-1"]);

    const clamped = await listAdminFeedback(mock.client, { page: 0, pageSize: 500 });
    expect(clamped.page).toBe(1);
    expect(clamped.pageSize).toBe(100);
    expect(mock.getLastRange()).toEqual({ from: 0, to: 99 });
  });

  it("throws when listing feedback fails", async () => {
    const mock = createMockAdminFeedbackClient({
      selectError: { message: "Database timeout" },
    });

    await expect(listAdminFeedback(mock.client, {})).rejects.toThrow("Database timeout");
  });

  it("returns 400 when status update value is invalid", async () => {
    const mock = createMockAdminFeedbackClient({
      rows: [makeFeedbackRow({ id: "fb-1" })],
    });

    const result = await updateAdminFeedback(mock.client, ADMIN_ACTOR, "fb-1", {
      status: "invalid_status" as FeedbackStatus,
      adminNote: "Catatan",
    });

    expect(result).toEqual({
      ok: false,
      status: 400,
      code: "invalid_status",
      message: "Status umpan balik harus salah satu dari new, in_review, resolved, atau dismissed.",
    });
    expect(mock.auditLogs).toHaveLength(0);
  });

  it("returns 400 when feedbackId is empty or adminNote exceeds 2000 chars", async () => {
    const mock = createMockAdminFeedbackClient({
      rows: [makeFeedbackRow({ id: "fb-1" })],
    });

    const emptyIdResult = await updateAdminFeedback(mock.client, ADMIN_ACTOR, "   ", {
      status: "in_review",
    });
    expect(emptyIdResult.ok).toBe(false);
    if (!emptyIdResult.ok) {
      expect(emptyIdResult.status).toBe(400);
      expect(emptyIdResult.code).toBe("invalid_feedback_id");
    }

    const longNoteResult = await updateAdminFeedback(mock.client, ADMIN_ACTOR, "fb-1", {
      status: "in_review",
      adminNote: "a".repeat(2001),
    });
    expect(longNoteResult.ok).toBe(false);
    if (!longNoteResult.ok) {
      expect(longNoteResult.status).toBe(400);
      expect(longNoteResult.code).toBe("invalid_admin_note");
    }
  });

  it("returns 404 when feedback ID is not found", async () => {
    const mock = createMockAdminFeedbackClient({
      rows: [makeFeedbackRow({ id: "fb-1" })],
    });

    const result = await updateAdminFeedback(mock.client, ADMIN_ACTOR, "fb-missing", {
      status: "resolved",
      adminNote: "Sudah diperbaiki.",
    });

    expect(result).toEqual({
      ok: false,
      status: 404,
      code: "feedback_not_found",
      message: "Umpan balik tidak ditemukan.",
    });
    expect(mock.auditLogs).toHaveLength(0);
  });

  it("updates feedback status, records handler metadata, and writes feedback_updated audit log", async () => {
    const mock = createMockAdminFeedbackClient({
      rows: [makeFeedbackRow({ id: "fb-1", status: "new", admin_note: null })],
    });

    const result = await updateAdminFeedback(mock.client, ADMIN_ACTOR, "fb-1", {
      status: "resolved",
      adminNote: "  Perbaikan sudah dirilis pada versi terbaru.  ",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.item.id).toBe("fb-1");
      expect(result.item.status).toBe("resolved");
      expect(result.item.adminNote).toBe("Perbaikan sudah dirilis pada versi terbaru.");
      expect(result.item.handledBy).toBe("admin-1");
      expect(result.item.handledAt).toBeTruthy();
    }

    expect(mock.auditLogs).toHaveLength(1);
    expect(mock.auditLogs[0]).toMatchObject({
      actor_id: "admin-1",
      actor_email: "admin@renewablex.id",
      actor_role: "platform_admin",
      action: "feedback_updated",
      target_type: "feedback",
      target_id: "fb-1",
      reason: null,
      metadata_json: {
        previousStatus: "new",
        newStatus: "resolved",
        adminNote: "Perbaikan sudah dirilis pada versi terbaru.",
      },
    });
  });

  it("preserves existing admin_note when adminNote is omitted", async () => {
    const mock = createMockAdminFeedbackClient({
      rows: [makeFeedbackRow({ id: "fb-1", status: "in_review", admin_note: "Catatan lama" })],
    });

    const result = await updateAdminFeedback(mock.client, ADMIN_ACTOR, "fb-1", {
      status: "resolved",
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.item.status).toBe("resolved");
      expect(result.item.adminNote).toBe("Catatan lama");
    }
  });
});
