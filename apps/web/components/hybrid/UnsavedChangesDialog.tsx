"use client";

import { useEffect } from "react";
import { tr, usePreferences } from "@/lib/preferences";

export interface UnsavedChangesDialogProps {
  open: boolean;
  onSaveAndContinue: () => void;
  onDiscardAndContinue: () => void;
  onStay: () => void;
}

export default function UnsavedChangesDialog({
  open,
  onSaveAndContinue,
  onDiscardAndContinue,
  onStay,
}: UnsavedChangesDialogProps) {
  const { lang } = usePreferences();

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onStay();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onStay]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="unsaved-dialog-title"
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
          maxWidth: "30rem",
          width: "100%",
          padding: "1.25rem",
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "6px",
        }}
      >
        <h2 id="unsaved-dialog-title" style={{ marginTop: 0, marginBottom: "0.5rem" }}>
          {tr(lang, "Unsaved parameter changes", "Ada perubahan belum disimpan", "未保存の変更があります")}
        </h2>
        <p className="note" style={{ marginBottom: "1.25rem" }}>
          {tr(
            lang,
            "You edited parameters on this tab without saving. Save before leaving or discard your edits.",
            "Anda mengubah parameter di tab ini dan belum menyimpannya. Pilih simpan sebelum berpindah atau abaikan perubahan.",
            "このタブの変更がまだ保存されていません。移動する前に保存するか、変更を破棄してください。",
          )}
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: "0.5rem" }}>
          <button type="button" className="btn ghost" style={{ minHeight: "44px" }} onClick={onStay}>
            {tr(lang, "Stay on This Tab", "Tetap di Tab Ini", "このタブにとどまる")}
          </button>
          <button type="button" className="btn ghost" style={{ minHeight: "44px" }} onClick={onDiscardAndContinue}>
            {tr(lang, "Discard Changes", "Abaikan Perubahan", "変更を破棄")}
          </button>
          <button type="button" className="btn primary" style={{ minHeight: "44px" }} onClick={onSaveAndContinue}>
            {tr(lang, "Save & Continue", "Simpan & Lanjut", "保存して移動")}
          </button>
        </div>
      </div>
    </div>
  );
}
