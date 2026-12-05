"use client";

import { useEffect, useState } from "react";
import { formatSavedTimeHHMM } from "@/lib/project-persistence";
import { tr, usePreferences } from "@/lib/preferences";

export interface TabSaveBarProps {
  isDirty: boolean;
  lastSavedAt?: string | null;
  onSave: () => void;
  onDiscard: () => void;
  tabLabel?: string;
}

export default function TabSaveBar({
  isDirty,
  lastSavedAt,
  onSave,
  onDiscard,
  tabLabel,
}: TabSaveBarProps) {
  const { lang } = usePreferences();
  const [justSaved, setJustSaved] = useState(false);

  function handleSave() {
    if (!isDirty) return;
    onSave();
    setJustSaved(true);
  }

  useEffect(() => {
    if (!justSaved) return;
    const timer = window.setTimeout(() => setJustSaved(false), 3000);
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
      className="no-print tab-save-bar"
      role="region"
      aria-label={
        tabLabel
          ? tr(lang, `Save parameters for ${tabLabel}`, `Simpan parameter ${tabLabel}`, `${tabLabel}パラメータ保存`)
          : tr(lang, "Save tab parameters", "Simpan parameter tab", "タブパラメータ保存")
      }
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "0.75rem",
        padding: "0.75rem 1rem",
        marginBottom: "1.25rem",
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: "6px",
      }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem", minHeight: "44px" }} role="status" aria-live="polite">
        {isDirty ? (
          <span className="chip chip-marginal">
            {tr(lang, "Unsaved changes", "Perubahan belum disimpan", "未保存の変更があります")}
          </span>
        ) : justSaved ? (
          <span className="chip chip-viable">
            {tr(lang, "Parameters saved", "Parameter berhasil disimpan", "パラメータを保存しました")}
          </span>
        ) : (
          <span className="note tabular-nums" style={{ margin: 0, color: "var(--success)", whiteSpace: "nowrap" }}>
            {savedHHMM
              ? tr(lang, `Saved at ${savedHHMM}`, `Tersimpan pukul ${savedHHMM}`, `${savedHHMM} に保存済み`)
              : tr(lang, "All changes saved", "Semua parameter tersimpan", "すべて保存済み")}
          </span>
        )}
        <span className="note" style={{ margin: 0, fontSize: "0.8125rem" }}>
          {tr(lang, "Shortcut: Ctrl+S", "Pintasan: Ctrl+S", "ショートカット: Ctrl+S")}
        </span>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem" }}>
        {isDirty && (
          <button
            type="button"
            className="btn ghost"
            style={{ minHeight: "44px" }}
            onClick={onDiscard}
          >
            {tr(lang, "Discard", "Batalkan", "変更を破棄")}
          </button>
        )}
        <button
          type="button"
          className="btn primary"
          style={{ minHeight: "44px" }}
          disabled={!isDirty}
          aria-disabled={!isDirty}
          onClick={handleSave}
        >
          {tr(lang, "Save Parameters", "Simpan Parameter", "パラメータを保存")}
        </button>
      </div>
    </div>
  );
}
