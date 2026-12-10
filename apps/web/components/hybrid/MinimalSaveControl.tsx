"use client";

import { useEffect, useId, useRef, useState } from "react";
import { IconRotateCcw } from "@/components/Icons";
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
  const [tipOpen, setTipOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const tipId = useId();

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
    if (!tipOpen) return;
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setTipOpen(false);
      }
    }
    window.addEventListener("mousedown", onDocClick);
    return () => window.removeEventListener("mousedown", onDocClick);
  }, [tipOpen]);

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
  const savedTooltip = justSaved
    ? tr(lang, "Saved", "Tersimpan", "保存済み")
    : savedHHMM
      ? tr(lang, `Saved ${savedHHMM}`, `Tersimpan ${savedHHMM}`, `保存 ${savedHHMM}`)
      : tr(lang, "All changes saved", "Semua perubahan tersimpan", "すべて保存済み");

  const saveLabel = tr(lang, "Save changes (Ctrl+S)", "Simpan perubahan (Ctrl+S)", "変更を保存 (Ctrl+S)");
  const discardLabel = tr(lang, "Discard changes", "Batalkan perubahan", "変更を破棄");

  return (
    <div
      ref={wrapRef}
      className="no-print"
      role="region"
      aria-label={
        tabLabel
          ? tr(lang, `Save parameters for ${tabLabel}`, `Simpan parameter ${tabLabel}`, `${tabLabel}パラメータ保存`)
          : tr(lang, "Save tab parameters", "Simpan parameter tab", "タブパラメータ保存")
      }
      style={{ display: "inline-flex", alignItems: "center" }}
    >
      {!isDirty ? (
        <span className="wm-tip-wrap">
          <button
            type="button"
            className={`wm-save-cloud-btn${justSaved ? " is-just-saved" : ""}`}
            aria-label={savedTooltip}
            aria-describedby={tipOpen ? tipId : undefined}
            aria-expanded={tipOpen}
            onClick={() => setTipOpen((prev) => !prev)}
            onMouseEnter={() => setTipOpen(true)}
            onMouseLeave={() => setTipOpen(false)}
            onFocus={() => setTipOpen(true)}
            onBlur={() => setTipOpen(false)}
          >
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M20 16.2A4.5 4.5 0 0 0 17.5 8h-1.8A7 7 0 1 0 4 14.9" />
              <polyline points="9 15 12 18 17 12" />
            </svg>
          </button>
          {tipOpen && (
            <span id={tipId} role="tooltip" className="wm-tooltip wm-tooltip-right">
              {savedTooltip}
            </span>
          )}
        </span>
      ) : (
        <div className="wm-save-pill" role="group" aria-label={tr(lang, "Unsaved changes", "Belum disimpan", "未保存の変更")}>
          <span className="wm-save-pill-dot" title={tr(lang, "Unsaved changes", "Belum disimpan", "未保存の変更")} aria-hidden="true" />
          <button
            type="button"
            className="wm-save-pill-undo"
            aria-label={discardLabel}
            title={discardLabel}
            onClick={onDiscard}
          >
            <IconRotateCcw size={12} />
          </button>
          <button
            type="button"
            className="wm-save-pill-commit"
            aria-label={saveLabel}
            title={saveLabel}
            onClick={handleSave}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
