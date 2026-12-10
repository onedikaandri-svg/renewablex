"use client";

import { useCallback, useEffect, useState } from "react";
import { IconChevronLeft, IconChevronRight, IconRefreshCw } from "@/components/Icons";
import { fetchAdminJson } from "@/lib/admin-client";
import type { AdminAuditLogRow, PaginatedResult } from "@/lib/admin-queries";
import { formatAdminDateTime } from "@/lib/admin-ui-helpers";

interface AdminAuditLogTabProps {
  accessToken: string;
}

const PAGE_SIZE = 20;
const numberFormatter = new Intl.NumberFormat("id-ID");

function formatAuditMetadata(metadata: Record<string, unknown>): string {
  const keys = Object.keys(metadata);
  if (keys.length === 0) return "-";
  try {
    return JSON.stringify(metadata);
  } catch {
    return "-";
  }
}

export default function AdminAuditLogTab({ accessToken }: AdminAuditLogTabProps) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedResult<AdminAuditLogRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadAuditLogs = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    const res = await fetchAdminJson<PaginatedResult<AdminAuditLogRow>>(
      `/api/admin/audit-logs?${params.toString()}`,
      accessToken,
    );
    if (!res.ok) {
      setErrorMessage(res.message);
      setLoading(false);
      return;
    }
    setData(res.data);
    setLoading(false);
  }, [accessToken, page]);

  useEffect(() => {
    void loadAuditLogs();
  }, [loadAuditLogs]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section className="card" aria-labelledby="admin-audit-heading">
      <div
        className="card-header"
        style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}
      >
        <div>
          <h2 id="admin-audit-heading">Audit Log Platform</h2>
          <p className="note" style={{ margin: "0.2rem 0 0" }}>
            Catatan perubahan peran admin dan aktivitas administratif platform.
          </p>
        </div>
        <button
          type="button"
          className="btn ghost btn-sm"
          onClick={() => void loadAuditLogs()}
          disabled={loading}
        >
          <IconRefreshCw size={14} />
          <span>{loading ? "Memuat..." : "Muat Ulang"}</span>
        </button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          style={{
            padding: "0.75rem 1rem",
            borderRadius: "var(--radius-md)",
            background: "var(--errbg)",
            color: "var(--errtext)",
            marginBottom: "1rem",
            fontSize: "0.875rem",
          }}
        >
          {errorMessage}
        </div>
      )}

      <div style={{ overflowX: "auto", width: "100%" }}>
        <table className="admin-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.875rem" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--border)", textAlign: "left" }}>
              <th style={{ padding: "0.6rem 0.75rem" }}>Waktu</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Aktor</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Aksi</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Target</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Detail</th>
            </tr>
          </thead>
          <tbody>
            {loading && !data ? (
              <tr>
                <td colSpan={5} style={{ padding: "1rem 0.75rem", color: "var(--muted)" }}>
                  Memuat audit log...
                </td>
              </tr>
            ) : data && data.items.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: "1rem 0.75rem", color: "var(--muted)" }}>
                  Belum ada catatan audit log platform.
                </td>
              </tr>
            ) : (
              data?.items.map((row) => (
                <tr key={row.id} style={{ borderBottom: "1px solid var(--border)" }}>
                  <td style={{ padding: "0.65rem 0.75rem", whiteSpace: "nowrap" }}>
                    {formatAdminDateTime(row.createdAt)}
                  </td>
                  <td style={{ padding: "0.65rem 0.75rem" }}>
                    <div style={{ fontWeight: 600 }}>{row.actorEmail}</div>
                    <div className="note" style={{ fontSize: "0.75rem" }}>{row.actorRole}</div>
                  </td>
                  <td style={{ padding: "0.65rem 0.75rem" }}>
                    <span className="chip">{row.action}</span>
                  </td>
                  <td style={{ padding: "0.65rem 0.75rem" }}>
                    <div>{row.targetType}</div>
                    <div className="note" style={{ fontSize: "0.75rem" }}>{row.targetId}</div>
                  </td>
                  <td style={{ padding: "0.65rem 0.75rem", maxWidth: "280px", wordBreak: "break-word" }}>
                    {row.reason ? (
                      <div>{row.reason}</div>
                    ) : (
                      <code style={{ fontSize: "0.75rem" }}>{formatAuditMetadata(row.metadataJson)}</code>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {data && (
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.75rem",
            flexWrap: "wrap",
            marginTop: "1rem",
          }}
        >
          <span className="note tabular-nums">
            Total {numberFormatter.format(data.total)} catatan. Halaman {data.page} dari {totalPages}.
          </span>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button
              type="button"
              className="btn ghost btn-sm"
              disabled={loading || page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <IconChevronLeft size={14} />
              <span>Sebelumnya</span>
            </button>
            <button
              type="button"
              className="btn ghost btn-sm"
              disabled={loading || page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              <span>Berikutnya</span>
              <IconChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
