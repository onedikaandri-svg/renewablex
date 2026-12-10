"use client";

import { useEffect, useState } from "react";
import { IconRotateCcw } from "@/components/Icons";
import WarmStatusIcon from "@/components/hybrid/WarmStatusIcon";
import { tr, usePreferences } from "@/lib/preferences";
import { formatSavedTimeHHMM } from "@/lib/project-persistence";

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
  const statusTooltip = isDirty
    ? tr(lang, "Unsaved changes", "Belum disimpan", "未保存の変更")
    : justSaved
      ? tr(lang, "Saved", "Tersimpan", "保存済み")
      : savedHHMM
        ? tr(lang, `Saved ${savedHHMM}`, `Tersimpan ${savedHHMM}`, `保存 ${savedHHMM}`)
        : tr(lang, "Saved", "Tersimpan", "保存済み");

  const saveLabel = isDirty
    ? tr(lang, "Save changes (Ctrl+S)", "Simpan perubahan (Ctrl+S)", "変更を保存 (Ctrl+S)")
    : tr(lang, "All changes saved", "Semua perubahan tersimpan", "すべて保存済み");

  const discardLabel = tr(lang, "Discard changes", "Batalkan perubahan", "変更を破棄");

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
        alignItems: "center",
        gap: "0.375rem",
      }}
    >
      <WarmStatusIcon variant={isDirty ? "unsaved" : "valid"} label={statusTooltip} />

      {isDirty && (
        <button
          type="button"
          className="wm-icon-action"
          aria-label={discardLabel}
          title={discardLabel}
          onClick={onDiscard}
        >
          <IconRotateCcw size={14} />
        </button>
      )}

      <button
        type="button"
        className="wm-icon-action is-save"
        data-dirty={isDirty ? "true" : "false"}
        disabled={!isDirty}
        aria-disabled={!isDirty}
        aria-label={saveLabel}
        title={saveLabel}
        onClick={handleSave}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
          <polyline points="17 21 17 13 7 13 7 21" />
          <polyline points="7 3 7 8 15 8" />
        </svg>
      </button>
    </div>
  );
}
