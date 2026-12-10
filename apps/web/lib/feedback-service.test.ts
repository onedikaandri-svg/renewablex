import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  listOwnFeedback,
  submitUserFeedback,
  validateFeedbackInput,
  type ValidatedFeedbackInput,
} from "./feedback-service";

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

function createMockFeedbackClient(options: {
  rows?: FeedbackDbRow[];
  insertError?: { message: string } | null;
  selectError?: { message: string } | null;
} = {}) {
  const rows = [...(options.rows ?? [])];

  const singleMock = vi.fn(async () => {
    if (options.insertError) {
      return { data: null, error: options.insertError };
    }
    const inserted = rows[rows.length - 1] ?? null;
    return { data: inserted, error: null };
  });

  const insertMock = vi.fn((payload: Partial<FeedbackDbRow>) => {
    if (!options.insertError) {
      rows.push({
        id: "fb-1",
        user_id: payload.user_id ?? "",
        user_email: payload.user_email ?? "",
        category: payload.category ?? "other",
        subject: payload.subject ?? "",
        message: payload.message ?? "",
        page_path: payload.page_path ?? "/",
        app_context_json: payload.app_context_json ?? {},
        status: "new",
        admin_note: null,
        handled_by: null,
        handled_at: null,
        created_at: "2026-04-01T10:00:00Z",
        updated_at: "2026-04-01T10:00:00Z",
      });
    }
    return {
      select: () => ({
        single: singleMock,
      }),
    };
  });

  const limitMock = vi.fn(async () => {
    if (options.selectError) {
      return { data: null, error: options.selectError };
    }
    return { data: rows, error: null };
  });

  const orderMock = vi.fn(() => ({
    limit: limitMock,
  }));

  const eqMock = vi.fn((_col: string, userId: string) => {
    const filtered = rows.filter((row) => row.user_id === userId);
    return {
      order: vi.fn(() => ({
        limit: vi.fn(async () => {
          if (options.selectError) {
            return { data: null, error: options.selectError };
          }
          return { data: filtered, error: null };
        }),
      })),
    };
  });

  const selectMock = vi.fn(() => ({
    eq: eqMock,
    order: orderMock,
  }));

  const fromMock = vi.fn((table: string) => {
    if (table !== "user_feedback") {
      throw new Error(`Unexpected table: ${table}`);
    }
    return {
      insert: insertMock,
      select: selectMock,
    };
  });

  return {
    client: { from: fromMock } as unknown as SupabaseClient,
    insertMock,
    eqMock,
  };
}

describe("validateFeedbackInput", () => {
  it("accepts valid input across all categories and trims subject/message", () => {
    for (const category of ["bug", "feature", "question", "other"] as const) {
      const result = validateFeedbackInput({
        category,
        subject: "  Grafik SLD terpotong  ",
        message: "  Saat membuka halaman SLD di layar 360px, tombol zoom bergeser.  ",
        pagePath: "/hybrid",
        appContextJson: {
          appVersion: "1.2.0",
          projectName: "PLTS Pabrik A",
        },
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.category).toBe(category);
        expect(result.data.subject).toBe("Grafik SLD terpotong");
        expect(result.data.message).toBe(
          "Saat membuka halaman SLD di layar 360px, tombol zoom bergeser.",
        );
        expect(result.data.pagePath).toBe("/hybrid");
        expect(result.data.appContextJson).toEqual({
          appVersion: "1.2.0",
          projectName: "PLTS Pabrik A",
        });
      }
    }
  });

  it("rejects non-object payload and invalid category", () => {
    expect(validateFeedbackInput(null).ok).toBe(false);
    expect(validateFeedbackInput([]).ok).toBe(false);

    const badCategory = validateFeedbackInput({
      category: "complaint",
      subject: "Valid subject",
      message: "Valid message body",
    });
    expect(badCategory.ok).toBe(false);
    if (!badCategory.ok) {
      expect(badCategory.code).toBe("invalid_category");
    }
  });

  it("rejects subject shorter than 3 chars or longer than 160 chars", () => {
    const tooShort = validateFeedbackInput({
      category: "bug",
      subject: "  ab ",
      message: "Pesan cukup panjang untuk validasi.",
    });
    expect(tooShort.ok).toBe(false);

    const tooLong = validateFeedbackInput({
      category: "bug",
      subject: "x".repeat(161),
      message: "Pesan cukup panjang untuk validasi.",
    });
    expect(tooLong.ok).toBe(false);
  });

  it("rejects message shorter than 5 chars or longer than 4000 chars", () => {
    const tooShort = validateFeedbackInput({
      category: "question",
      subject: "Judul valid",
      message: "  abc ",
    });
    expect(tooShort.ok).toBe(false);

    const tooLong = validateFeedbackInput({
      category: "question",
      subject: "Judul valid",
      message: "a".repeat(4001),
    });
    expect(tooLong.ok).toBe(false);
  });

  it("sanitizes pagePath to safe relative path and strips query/hash", () => {
    const externalUrl = validateFeedbackInput({
      category: "other",
      subject: "Uji path",
      message: "Menguji sanitasi path eksternal.",
      pagePath: "https://evil.example/steal?token=123",
    });
    expect(externalUrl.ok).toBe(true);
    if (externalUrl.ok) {
      expect(externalUrl.data.pagePath).toBe("/");
    }

    const withQuery = validateFeedbackInput({
      category: "other",
      subject: "Uji path",
      message: "Menguji penghapusan query string.",
      pagePath: "  /projects/123?secret=abc#section  ",
    });
    expect(withQuery.ok).toBe(true);
    if (withQuery.ok) {
      expect(withQuery.data.pagePath).toBe("/projects/123");
    }
  });

  it("filters appContextJson to allowlisted safe keys only", () => {
    const result = validateFeedbackInput({
      category: "bug",
      subject: "Konteks aman",
      message: "Pastikan token atau properti liar dibuang.",
      appContextJson: {
        appVersion: "2.0.1",
        activeWorkspaceId: "ws-42",
        projectName: "Microgrid 3T",
        userAgent: "Mozilla/5.0",
        accessToken: "secret-jwt",
        nested: { evil: true },
        extraNumber: 99,
      },
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.appContextJson).toEqual({
        appVersion: "2.0.1",
        activeWorkspaceId: "ws-42",
        projectName: "Microgrid 3T",
        userAgent: "Mozilla/5.0",
      });
    }
  });
});

describe("submitUserFeedback", () => {
  it("inserts feedback and returns mapped UserFeedbackRow", async () => {
    const { client, insertMock } = createMockFeedbackClient();
    const input: ValidatedFeedbackInput = {
      category: "feature",
      subject: "Ekspor CSV ringkas",
      message: "Mohon tambah tombol ekspor CSV untuk ringkasan beban.",
      pagePath: "/hybrid",
      appContextJson: { appVersion: "1.0.0" },
    };

    const created = await submitUserFeedback(
      client,
      { id: "user-1", email: "Engineer@Example.COM " },
      input,
    );

    expect(insertMock).toHaveBeenCalledTimes(1);
    expect(created).toEqual({
      id: "fb-1",
      userId: "user-1",
      userEmail: "engineer@example.com",
      category: "feature",
      subject: "Ekspor CSV ringkas",
      message: "Mohon tambah tombol ekspor CSV untuk ringkasan beban.",
      pagePath: "/hybrid",
      appContextJson: { appVersion: "1.0.0" },
      status: "new",
      adminNote: null,
      handledBy: null,
      handledAt: null,
      createdAt: "2026-04-01T10:00:00Z",
      updatedAt: "2026-04-01T10:00:00Z",
    });
  });

  it("throws when database insert fails", async () => {
    const { client } = createMockFeedbackClient({
      insertError: { message: "db insert failed" },
    });

    await expect(
      submitUserFeedback(
        client,
        { id: "user-1", email: "user@example.com" },
        {
          category: "bug",
          subject: "Error simpan",
          message: "Pesan pengujian gagal simpan.",
          pagePath: "/",
          appContextJson: {},
        },
      ),
    ).rejects.toThrow("db insert failed");
  });
});

describe("listOwnFeedback", () => {
  it("returns only feedback belonging to the requested userId", async () => {
    const { client, eqMock } = createMockFeedbackClient({
      rows: [
        {
          id: "fb-10",
          user_id: "user-1",
          user_email: "u1@example.com",
          category: "bug",
          subject: "Bug A",
          message: "Detail bug A",
          page_path: "/projects",
          app_context_json: { appVersion: "1.0.0" },
          status: "in_review",
          admin_note: "Sedang dicek tim.",
          handled_by: "admin-1",
          handled_at: "2026-04-02T08:00:00Z",
          created_at: "2026-04-01T08:00:00Z",
          updated_at: "2026-04-02T08:00:00Z",
        },
        {
          id: "fb-20",
          user_id: "user-2",
          user_email: "u2@example.com",
          category: "other",
          subject: "Other B",
          message: "Detail other B",
          page_path: "/",
          app_context_json: {},
          status: "new",
          admin_note: null,
          handled_by: null,
          handled_at: null,
          created_at: "2026-04-01T09:00:00Z",
          updated_at: "2026-04-01T09:00:00Z",
        },
      ],
    });

    const items = await listOwnFeedback(client, "user-1");

    expect(eqMock).toHaveBeenCalledWith("user_id", "user-1");
    expect(items).toHaveLength(1);
    expect(items[0]).toEqual({
      id: "fb-10",
      userId: "user-1",
      userEmail: "u1@example.com",
      category: "bug",
      subject: "Bug A",
      message: "Detail bug A",
      pagePath: "/projects",
      appContextJson: { appVersion: "1.0.0" },
      status: "in_review",
      adminNote: "Sedang dicek tim.",
      handledBy: "admin-1",
      handledAt: "2026-04-02T08:00:00Z",
      createdAt: "2026-04-01T08:00:00Z",
      updatedAt: "2026-04-02T08:00:00Z",
    });
  });

  it("throws when database select fails", async () => {
    const { client } = createMockFeedbackClient({
      selectError: { message: "db select failed" },
    });

    await expect(listOwnFeedback(client, "user-1")).rejects.toThrow("db select failed");
  });
});
