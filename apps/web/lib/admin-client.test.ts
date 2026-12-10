import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchAdminJson, type AdminMeResponse } from "./admin-client";

describe("fetchAdminJson", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends Authorization Bearer header and Content-Type application/json when body is provided", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ updated: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const payload = { role: "platform_admin" };
    await fetchAdminJson<{ updated: boolean }>("/api/admin/roles", "token-abc", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/admin/roles");
    expect(init.method).toBe("POST");
    const headers = new Headers(init.headers);
    expect(headers.get("Authorization")).toBe("Bearer token-abc");
    expect(headers.get("Content-Type")).toBe("application/json");
  });

  it("does not force Content-Type when there is no body", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ role: "platform_owner", isRootOwner: true, email: "owner@example.com" }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await fetchAdminJson<AdminMeResponse>("/api/admin/me", "token-xyz");

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(headers.get("Authorization")).toBe("Bearer token-xyz");
    expect(headers.get("Content-Type")).toBeNull();
  });

  it("returns { ok: true, data } when response.ok is true", async () => {
    const expected: AdminMeResponse = {
      role: "platform_owner",
      isRootOwner: true,
      email: "owner@example.com",
    };
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(expected), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchAdminJson<AdminMeResponse>("/api/admin/me", "token-123");

    expect(result).toEqual({
      ok: true,
      data: expected,
    });
  });

  it("returns { ok: false, status, code, message } on 403 and 503 JSON error responses", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: "forbidden_platform_role",
            message: "Akun tidak memiliki izin peran platform.",
          }),
          {
            status: 403,
            headers: { "Content-Type": "application/json" },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            code: "admin_not_configured",
            message: "Konfigurasi admin server belum tersedia.",
          }),
          {
            status: 503,
            headers: { "Content-Type": "application/json" },
          },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const forbidden = await fetchAdminJson<AdminMeResponse>("/api/admin/me", "token-user");
    expect(forbidden).toEqual({
      ok: false,
      status: 403,
      code: "forbidden_platform_role",
      message: "Akun tidak memiliki izin peran platform.",
    });

    const unconfigured = await fetchAdminJson<AdminMeResponse>("/api/admin/me", "token-user");
    expect(unconfigured).toEqual({
      ok: false,
      status: 503,
      code: "admin_not_configured",
      message: "Konfigurasi admin server belum tersedia.",
    });
  });
});
