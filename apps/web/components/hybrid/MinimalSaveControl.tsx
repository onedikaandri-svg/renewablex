"use client";

import { useEffect, useState } from "react";
import { formatSavedTimeHHMM } from "@/lib/project-persistence";
import { tr, usePreferences } from "@/lib/preferences";

export interface MinimalSaveControlProps {
  isDirty: boolean;
  lastSavedAt?: string | null;
  onSave: () => void;
  onDiscard: () => void;
  tabLabel?: string;
}

export default function MinimalSaveControl({
  isDirty,
  lastSavedAt,
  onSave,
  onDiscard,
  tabLabel,
}: MinimalSaveControlProps) {
  const { lang } = usePreferences();
  const [justSaved, setJustSaved] = useState(false);

  function handleSave() {
    if (!isDirty) return;
    onSave();
    setJustSaved(true);
  }

  useEffect(() => {
    if (!justSaved) return;
    const timer = window.setTimeout(() => setJustSaved(false), 2000);
    return () => window.clearTimeout(timer);
  }, [justSaved]);

  useEffect(() => {
    if (isDirty) setJustSaved(false);
  }, [isDirty]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (isDirty) {
          onSave();
          setJustSaved(true);
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isDirty, onSave]);

  const savedHHMM = formatSavedTimeHHMM(lastSavedAt);

  return (
    <div
      className="no-print"
      role="region"
      aria-label={
        tabLabel
          ? tr(lang, `Save parameters for ${tabLabel}`, `Simpan parameter ${tabLabel}`, `${tabLabel}パラメータ保存`)
          : tr(lang, "Save tab parameters", "Simpan parameter tab", "タブパラメータ保存")
      }
      style={{
        display: "inline-flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "0.5rem",
        minHeight: "30px",
      }}
    >
      <div
        role="status"
        aria-live="polite"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "0.35rem",
          fontSize: "0.8125rem",
          lineHeight: 1.2,
        }}
      >
        {isDirty ? (
          <>
            <span
              aria-hidden="true"
              style={{
                width: "7px",
                height: "7px",
                borderRadius: "50%",
                background: "var(--warntext)",
                display: "inline-block",
                flexShrink: 0,
              }}
            />
            <span style={{ color: "var(--warntext)", fontWeight: 500 }}>
              {tr(lang, "Unsaved", "Belum disimpan", "未保存")}
            </span>
          </>
        ) : justSaved ? (
          <>
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="var(--success)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <span style={{ color: "var(--success)", fontWeight: 600 }}>
              {tr(lang, "Saved", "Tersimpan", "保存済み")}
            </span>
          </>
        ) : (
          <>
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="var(--success)"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <span className="tabular-nums" style={{ color: "var(--muted)" }}>
              {savedHHMM
                ? tr(lang, `Saved ${savedHHMM}`, `Tersimpan ${savedHHMM}`, `保存 ${savedHHMM}`)
                : tr(lang, "Saved", "Tersimpan", "保存済み")}
            </span>
          </>
        )}
      </div>

      {isDirty && (
        <button
          type="button"
          onClick={onDiscard}
          style={{
            height: "30px",
            padding: "0 0.375rem",
            border: "none",
            background: "transparent",
            color: "var(--muted)",
            fontSize: "0.8125rem",
            fontWeight: 500,
            textDecoration: "underline",
            textUnderlineOffset: "2px",
            cursor: "pointer",
            borderRadius: "var(--radius-sm)",
          }}
        >
          {tr(lang, "Cancel", "Batal", "キャンセル")}
        </button>
      )}

      <button
        type="button"
        disabled={!isDirty}
        aria-disabled={!isDirty}
        onClick={handleSave}
        title={isDirty ? tr(lang, "Save parameters (Ctrl+S)", "Simpan parameter (Ctrl+S)", "保存 (Ctrl+S)") : undefined}
        style={
          isDirty
            ? {
                height: "30px",
                minHeight: "30px",
                padding: "0 0.75rem",
                borderRadius: "var(--radius-sm)",
                border: "1px solid var(--btn)",
                background: "var(--btn)",
                color: "var(--btntext)",
                fontSize: "0.8125rem",
                fontWeight: 600,
                lineHeight: 1,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }
            : {
                height: "30px",
                minHeight: "30px",
                padding: "0 0.625rem",
                borderRadius: "var(--radius-sm)",
                border: "1px solid var(--border)",
                background: "transparent",
                color: "var(--muted)",
                fontSize: "0.8125rem",
                fontWeight: 500,
                lineHeight: 1,
                cursor: "default",
                opacity: 0.72,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }
        }
      >
        {tr(lang, "Save", "Simpan", "保存")}
      </button>
    </div>
  );
}
