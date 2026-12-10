"use client";

import { useEffect, useId, useRef, useState } from "react";
import { tr, usePreferences } from "@/lib/preferences";

export type ProvenanceSource = "user" | "default" | "external";

export default function ParameterProvenanceIcon({
  source,
  note,
}: {
  source: ProvenanceSource;
  note?: string;
}) {
  const { lang } = usePreferences();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const tipId = useId();

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const label =
    source === "user"
      ? tr(lang, "User input", "Input pengguna", "ユーザー入力")
      : source === "external"
        ? tr(lang, "External data source", "Sumber eksternal", "外部データソース")
        : tr(lang, "System default", "Default sistem", "システム既定値");

  const fullText = note ? `${label}: ${note}` : label;

  return (
    <span className="wm-tip-wrap" ref={wrapRef}>
      <button
        type="button"
        className="wm-prov-btn"
        aria-label={fullText}
        aria-describedby={open ? tipId : undefined}
        aria-expanded={open}
        data-source={source}
        onClick={() => setOpen((prev) => !prev)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        {source === "user" ? (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
          </svg>
        ) : source === "external" ? (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path d="M2 12h20" />
            <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
          </svg>
        ) : (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="3" />
            <path d="M7 10h10M7 14h6" />
          </svg>
        )}
      </button>
      {open && (
        <span id={tipId} role="tooltip" className="wm-tooltip">
          {fullText}
        </span>
      )}
    </span>
  );
}
