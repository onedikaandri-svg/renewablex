"use client";

import { useCallback, useEffect, useState } from "react";
import { IconChevronLeft, IconChevronRight, IconRefreshCw } from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { fetchAdminJson } from "@/lib/admin-client";
import type { PaginatedResult } from "@/lib/admin-queries";
import {
  formatAdminDateTime,
  getFeedbackCategoryLabel,
  getFeedbackStatusLabel,
} from "@/lib/admin-ui-helpers";
import type {
  FeedbackCategory,
  FeedbackStatus,
  UserFeedbackRow,
} from "@/lib/feedback-service";

interface AdminFeedbackTabProps {
  accessToken: string;
}

const PAGE_SIZE = 20;
const numberFormatter = new Intl.NumberFormat("id-ID");

const STATUS_OPTIONS: Array<{ value: "all" | FeedbackStatus; label: string }> = [
  { value: "all", label: "Semua Status" },
  { value: "new", label: "Baru" },
  { value: "in_review", label: "Ditinjau" },
  { value: "resolved", label: "Selesai" },
  { value: "dismissed", label: "Ditutup" },
];

const CATEGORY_OPTIONS: Array<{ value: "all" | FeedbackCategory; label: string }> = [
  { value: "all", label: "Semua Kategori" },
  { value: "bug", label: "Laporan Bug" },
  { value: "feature", label: "Usulan Fitur" },
  { value: "question", label: "Pertanyaan" },
  { value: "other", label: "Lainnya" },
];

function getStatusChipClass(status: FeedbackStatus): string {
  if (status === "resolved") return "chip chip-viable";
  if (status === "in_review" || status === "new") return "chip chip-marginal";
  return "chip";
}

function formatAppContextEntries(context: Record<string, unknown>): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(context)) {
    if (typeof value === "string" && value.trim().length > 0) {
      entries.push([key, value.trim()]);
    } else if (typeof value === "number" || typeof value === "boolean") {
      entries.push([key, String(value)]);
    }
  }
  return entries;
}

export default function AdminFeedbackTab({ accessToken }: AdminFeedbackTabProps) {
  const { pushToast } = useToast();
  const [statusFilter, setStatusFilter] = useState<"all" | FeedbackStatus>("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | FeedbackCategory>("all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PaginatedResult<UserFeedbackRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState<FeedbackStatus>("new");
  const [draftAdminNote, setDraftAdminNote] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);

  const loadFeedback = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(PAGE_SIZE),
    });
    if (statusFilter !== "all") {
      params.set("status", statusFilter);
    }
    if (categoryFilter !== "all") {
      params.set("category", categoryFilter);
    }

    const res = await fetchAdminJson<PaginatedResult<UserFeedbackRow>>(
      `/api/admin/feedback?${params.toString()}`,
      accessToken,
    );
    if (!res.ok) {
      setErrorMessage(res.message);
      setLoading(false);
      return;
    }
    setData(res.data);
    setLoading(false);
  }, [accessToken, categoryFilter, page, statusFilter]);

  useEffect(() => {
    void loadFeedback();
  }, [loadFeedback]);

  function openEditor(row: UserFeedbackRow) {
    setEditingId(row.id);
    setDraftStatus(row.status);
    setDraftAdminNote(row.adminNote ?? "");
  }

  function closeEditor() {
    setEditingId(null);
    setDraftAdminNote("");
  }

  async function handleSaveFeedback(row: UserFeedbackRow) {
    setSavingId(row.id);
    setErrorMessage(null);
    const res = await fetchAdminJson<{ item: UserFeedbackRow }>(
      `/api/admin/feedback/${encodeURIComponent(row.id)}`,
      accessToken,
      {
        method: "PATCH",
        body: JSON.stringify({
          status: draftStatus,
          adminNote: draftAdminNote.trim().length > 0 ? draftAdminNote.trim() : null,
        }),
      },
    );
    setSavingId(null);

    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }

    pushToast(`Status umpan balik "${row.subject}" diperbarui menjadi ${getFeedbackStatusLabel(res.data.item.status)}.`, "success");
    closeEditor();
    void loadFeedback();
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section className="card" aria-labelledby="admin-feedback-heading">
      <div
        className="card-header"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
          flexWrap: "wrap",
        }}
      >
        <div>
          <h2 id="admin-feedback-heading">Kotak Masuk Feedback</h2>
          <p className="note" style={{ margin: "0.2rem 0 0" }}>
            Tinjau laporan bug, usulan fitur, dan pertanyaan dari pengguna aplikasi.
          </p>
        </div>
        <button
          type="button"
          className="btn ghost btn-sm"
          onClick={() => void loadFeedback()}
          disabled={loading}
        >
          <IconRefreshCw size={14} />
          <span>{loading ? "Memuat..." : "Muat Ulang"}</span>
        </button>
      </div>

      <div
        style={{
          display: "flex",
          gap: "0.75rem",
          flexWrap: "wrap",
          marginBottom: "1rem",
        }}
      >
        <div style={{ flex: "1 1 180px", minWidth: 0 }}>
          <label htmlFor="admin-feedback-status-filter" className="note" style={{ display: "block", marginBottom: "0.25rem" }}>
            Filter Status
          </label>
          <select
            id="admin-feedback-status-filter"
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value as "all" | FeedbackStatus);
            }}
            style={{ width: "100%" }}
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div style={{ flex: "1 1 180px", minWidth: 0 }}>
          <label htmlFor="admin-feedback-category-filter" className="note" style={{ display: "block", marginBottom: "0.25rem" }}>
            Filter Kategori
          </label>
          <select
            id="admin-feedback-category-filter"
            value={categoryFilter}
            onChange={(e) => {
              setPage(1);
              setCategoryFilter(e.target.value as "all" | FeedbackCategory);
            }}
            style={{ width: "100%" }}
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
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
              <th style={{ padding: "0.6rem 0.75rem" }}>Pengirim</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Kategori &amp; Status</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Subjek &amp; Pesan</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Halaman &amp; Konteks</th>
              <th style={{ padding: "0.6rem 0.75rem" }}>Waktu</th>
              <th className="admin-num" style={{ padding: "0.6rem 0.75rem", textAlign: "right" }}>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {loading && !data ? (
              <tr>
                <td colSpan={6} style={{ padding: "1rem 0.75rem", color: "var(--muted)" }}>
                  Memuat daftar umpan balik...
                </td>
              </tr>
            ) : data && data.items.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ padding: "1rem 0.75rem", color: "var(--muted)" }}>
                  Belum ada umpan balik yang sesuai dengan filter saat ini.
                </td>
              </tr>
            ) : (
              data?.items.map((row) => {
                const isEditing = editingId === row.id;
                const contextEntries = formatAppContextEntries(row.appContextJson);

                return (
                  <tr key={row.id} style={{ borderBottom: "1px solid var(--border)", verticalAlign: "top" }}>
                    <td style={{ padding: "0.65rem 0.75rem" }}>
                      <div style={{ fontWeight: 600 }}>{row.userEmail || "(Tanpa email)"}</div>
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem" }}>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.25rem" }}>
                        <span className="chip">{getFeedbackCategoryLabel(row.category)}</span>
                        <span className={getStatusChipClass(row.status)}>
                          {getFeedbackStatusLabel(row.status)}
                        </span>
                      </div>
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem", minWidth: "220px", maxWidth: "360px" }}>
                      <div style={{ fontWeight: 600 }}>{row.subject}</div>
                      <p style={{ margin: "0.25rem 0 0", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                        {row.message}
                      </p>
                      {row.adminNote && !isEditing && (
                        <div
                          className="note"
                          style={{
                            marginTop: "0.45rem",
                            padding: "0.4rem 0.55rem",
                            borderRadius: "var(--radius-sm)",
                            border: "1px solid var(--border)",
                          }}
                        >
                          <strong>Catatan Admin:</strong> {row.adminNote}
                        </div>
                      )}
                      {isEditing && (
                        <div
                          style={{
                            marginTop: "0.65rem",
                            padding: "0.65rem",
                            borderRadius: "var(--radius-md)",
                            border: "1px solid var(--border)",
                            display: "grid",
                            gap: "0.5rem",
                          }}
                        >
                          <div>
                            <label
                              htmlFor={`feedback-status-${row.id}`}
                              className="note"
                              style={{ display: "block", marginBottom: "0.2rem" }}
                            >
                              Ubah Status
                            </label>
                            <select
                              id={`feedback-status-${row.id}`}
                              value={draftStatus}
                              onChange={(e) => setDraftStatus(e.target.value as FeedbackStatus)}
                              disabled={savingId === row.id}
                              style={{ width: "100%" }}
                            >
                              {STATUS_OPTIONS.filter((opt) => opt.value !== "all").map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label
                              htmlFor={`feedback-note-${row.id}`}
                              className="note"
                              style={{ display: "block", marginBottom: "0.2rem" }}
                            >
                              Catatan Admin (opsional)
                            </label>
                            <textarea
                              id={`feedback-note-${row.id}`}
                              rows={3}
                              value={draftAdminNote}
                              onChange={(e) => setDraftAdminNote(e.target.value)}
                              placeholder="Tulis catatan tindak lanjut internal..."
                              disabled={savingId === row.id}
                              style={{ width: "100%", resize: "vertical" }}
                            />
                          </div>
                          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="btn primary btn-sm"
                              disabled={savingId === row.id}
                              onClick={() => void handleSaveFeedback(row)}
                            >
                              {savingId === row.id ? "Menyimpan..." : "Simpan Status"}
                            </button>
                            <button
                              type="button"
                              className="btn ghost btn-sm"
                              disabled={savingId === row.id}
                              onClick={closeEditor}
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      )}
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem", minWidth: "160px" }}>
                      <code style={{ fontSize: "0.8rem" }}>{row.pagePath || "/"}</code>
                      {contextEntries.length > 0 && (
                        <div className="note" style={{ marginTop: "0.3rem", fontSize: "0.78rem", display: "grid", gap: "0.15rem" }}>
                          {contextEntries.map(([key, value]) => (
                            <div key={key} style={{ wordBreak: "break-word" }}>
                              <strong>{key}:</strong> {value}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: "0.65rem 0.75rem", whiteSpace: "nowrap" }}>
                      <div>{formatAdminDateTime(row.createdAt)}</div>
                      {row.handledAt && (
                        <div className="note" style={{ fontSize: "0.78rem", marginTop: "0.2rem" }}>
                          Ditangani: {formatAdminDateTime(row.handledAt)}
                        </div>
                      )}
                    </td>
                    <td className="admin-num tabular-nums" style={{ padding: "0.65rem 0.75rem", textAlign: "right" }}>
                      {isEditing ? (
                        <button
                          type="button"
                          className="btn ghost btn-sm"
                          onClick={closeEditor}
                          disabled={savingId === row.id}
                        >
                          Tutup
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn ghost btn-sm"
                          onClick={() => openEditor(row)}
                        >
                          Tindak Lanjuti
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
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
            Total {numberFormatter.format(data.total)} umpan balik. Halaman {data.page} dari {totalPages}.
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
