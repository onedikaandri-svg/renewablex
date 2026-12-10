"use client";

import { getSupabaseClient } from "./supabase-client";

export interface SimulationErrorReportPayload {
  projectId?: string | null;
  projectName?: string | null;
  endpoint: string;
  httpStatus?: number | null;
  errorCode?: string | null;
  errorMessage: string;
  contextJson?: Record<string, unknown>;
}

/**
 * Mengirim telemetri kegagalan simulasi ke /api/errors secara fire-and-forget.
 * Tidak pernah melempar error agar alur UI pengguna tidak terganggu.
 */
export async function reportSimulationError(
  payload: SimulationErrorReportPayload,
): Promise<void> {
  try {
    const client = getSupabaseClient();
    if (!client) return;

    const { data } = await client.auth.getSession();
    const accessToken = data?.session?.access_token;
    if (!accessToken) return;

    await fetch("/api/errors", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      keepalive: true,
    });
  } catch {
    // Abaikan kegagalan telemetri agar tidak mengganggu tampilan pengguna.
  }
}
