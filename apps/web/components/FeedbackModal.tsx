"use client";

import { useEffect, useState, type FormEvent } from "react";
import { IconClose } from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth-context";
import type { FeedbackCategory } from "@/lib/feedback-service";
import { tr, usePreferences } from "@/lib/preferences";
import { getSupabaseClient } from "@/lib/supabase-client";

interface FeedbackModalProps {
  open: boolean;
  onClose: () => void;
}

const CATEGORIES: Array<{
  value: FeedbackCategory;
  en: string;
  id: string;
  ja: string;
}> = [
  { value: "bug", en: "Bug / Issue", id: "Bug / Masalah", ja: "不具合・エラー" },
  { value: "feature", en: "Feature Request", id: "Permintaan Fitur", ja: "機能要望" },
  { value: "question", en: "Question", id: "Pertanyaan", ja: "質問" },
  { value: "other", en: "Other", id: "Lainnya", ja: "その他" },
];

export default function FeedbackModal({ open, onClose }: FeedbackModalProps) {
  const { lang } = usePreferences();
  const { pushToast } = useToast();
  const { activeWorkspaceId } = useAuth();

  const [category, setCategory] = useState<FeedbackCategory>("bug");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    setErrorText(null);
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedSubject = subject.trim();
    const trimmedMessage = message.trim();

    if (trimmedSubject.length < 3 || trimmedSubject.length > 160) {
      setErrorText(
        tr(
          lang,
          "Subject must be between 3 and 160 characters.",
          "Subjek harus antara 3 hingga 160 karakter.",
          "件名は3文字以上160文字以内で入力してください。",
        ),
      );
      return;
    }

    if (trimmedMessage.length < 5 || trimmedMessage.length > 4000) {
      setErrorText(
        tr(
          lang,
          "Message must be between 5 and 4000 characters.",
          "Pesan harus antara 5 hingga 4000 karakter.",
          "本文は5文字以上4000文字以内で入力してください。",
        ),
      );
      return;
    }

    const rawClient = getSupabaseClient();
    if (!rawClient) {
      setErrorText(
        tr(
          lang,
          "Authentication client is unavailable.",
          "Klien autentikasi tidak tersedia.",
          "認証クライアントが利用できません。",
        ),
      );
      return;
    }

    setSubmitting(true);
    setErrorText(null);
    try {
      const { data: sessionData } = await rawClient.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) {
        setErrorText(
          tr(
            lang,
            "Your session has expired. Please sign in again.",
            "Sesi Anda telah berakhir. Silakan masuk kembali.",
            "セッションの有効期限が切れました。再度ログインしてください。",
          ),
        );
        return;
      }

      const pagePath = typeof window !== "undefined" ? window.location.pathname : "/";
      const userAgent =
        typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 160) : "";

      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          category,
          subject: trimmedSubject,
          message: trimmedMessage,
          pagePath,
          appContextJson: {
            activeWorkspaceId,
            userAgent,
          },
        }),
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        setErrorText(
          body.message ||
            tr(
              lang,
              "Failed to submit feedback. Please try again.",
              "Gagal mengirim masukan. Silakan coba lagi.",
              "フィードバックの送信に失敗しました。再試行してください。",
            ),
        );
        return;
      }

      setCategory("bug");
      setSubject("");
      setMessage("");
      pushToast(
        tr(
          lang,
          "Thank you. Your feedback has been submitted.",
          "Terima kasih. Masukan Anda telah dikirim.",
          "ありがとうございます。フィードバックを送信しました。",
        ),
        "success",
      );
      onClose();
    } catch {
      setErrorText(
        tr(
          lang,
          "Network error while sending feedback.",
          "Terjadi gangguan jaringan saat mengirim masukan.",
          "送信中にネットワークエラーが発生しました。",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        display: "grid",
        placeItems: "center",
        padding: "1rem",
        background: "rgba(6, 27, 49, 0.55)",
      }}
    >
      <div
        className="card"
        style={{
          maxWidth: "34rem",
          width: "100%",
          maxHeight: "90vh",
          overflowY: "auto",
          padding: "1.25rem",
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "6px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "0.75rem",
            marginBottom: "0.75rem",
          }}
        >
          <div>
            <h2 id="feedback-modal-title" style={{ margin: 0 }}>
              {tr(
                lang,
                "Send Feedback / Report Issue",
                "Kirim Masukan / Laporkan Masalah",
                "フィードバック・不具合報告",
              )}
            </h2>
            <p className="note" style={{ margin: "0.25rem 0 0" }}>
              {tr(
                lang,
                "Your current page path and workspace context will be attached.",
                "Lokasi halaman saat ini dan konteks workspace akan dilampirkan.",
                "現在のページパスとワークスペース情報が添付されます。",
              )}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-icon ghost"
            style={{ minWidth: "44px", minHeight: "44px" }}
            aria-label={tr(lang, "Close dialog", "Tutup dialog", "ダイアログを閉じる")}
            onClick={onClose}
          >
            <IconClose size={16} />
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          style={{ display: "grid", gap: "0.75rem" }}
        >
          <div>
            <label
              htmlFor="feedback-category"
              style={{ display: "block", marginBottom: "0.25rem" }}
            >
              {tr(lang, "Category", "Kategori", "カテゴリ")}
            </label>
            <select
              id="feedback-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as FeedbackCategory)}
              style={{ width: "100%", minHeight: "44px" }}
            >
              {CATEGORIES.map((item) => (
                <option key={item.value} value={item.value}>
                  {tr(lang, item.en, item.id, item.ja)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="feedback-subject"
              style={{ display: "block", marginBottom: "0.25rem" }}
            >
              {tr(lang, "Subject", "Subjek", "件名")}
            </label>
            <input
              id="feedback-subject"
              type="text"
              required
              minLength={3}
              maxLength={160}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={tr(
                lang,
                "Brief summary of your feedback or issue",
                "Ringkasan singkat masukan atau kendala",
                "フィードバックまたは不具合の概要",
              )}
              style={{ width: "100%", minHeight: "44px" }}
            />
          </div>

          <div>
            <label
              htmlFor="feedback-message"
              style={{ display: "block", marginBottom: "0.25rem" }}
            >
              {tr(lang, "Details", "Detail Pesan", "詳細")}
            </label>
            <textarea
              id="feedback-message"
              required
              minLength={5}
              maxLength={4000}
              rows={5}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={tr(
                lang,
                "Describe what happened, steps to reproduce, or your suggestion.",
                "Jelaskan kejadian, langkah untuk mereproduksi, atau saran Anda.",
                "発生した状況、再現手順、またはご要望をご記入ください。",
              )}
              style={{ width: "100%", resize: "vertical" }}
            />
          </div>

          {errorText && (
            <div
              role="alert"
              style={{
                padding: "0.6rem 0.75rem",
                borderRadius: "4px",
                background: "var(--errbg)",
                border: "1px solid var(--errtext)",
                color: "var(--errtext)",
                fontSize: "0.875rem",
              }}
            >
              {errorText}
            </div>
          )}

          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: "0.5rem",
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              className="btn ghost"
              style={{ minHeight: "44px" }}
              onClick={onClose}
              disabled={submitting}
            >
              {tr(lang, "Cancel", "Batal", "キャンセル")}
            </button>
            <button
              type="submit"
              className="btn primary"
              style={{ minHeight: "44px" }}
              disabled={submitting}
            >
              {submitting
                ? tr(lang, "Sending...", "Mengirim...", "送信中...")
                : tr(lang, "Submit Feedback", "Kirim Masukan", "送信する")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
