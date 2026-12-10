"use client";

import { useEffect, useId, useRef, useState } from "react";

export type WarmStatusVariant = "valid" | "unsaved" | "neutral";

export default function WarmStatusIcon({
  variant,
  label,
}: {
  variant: WarmStatusVariant;
  label: string;
}) {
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
    window.addEventListener("mousedown", onDocClick);
    return () => window.removeEventListener("mousedown", onDocClick);
  }, [open]);

  return (
    <span className="wm-tip-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`wm-status-icon-btn wm-status-${variant}`}
        aria-label={label}
        aria-describedby={open ? tipId : undefined}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        {variant === "valid" ? (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        ) : (
          <span className="wm-status-dot" aria-hidden="true" />
        )}
      </button>
      {open && (
        <span id={tipId} role="tooltip" className="wm-tooltip wm-tooltip-right">
          {label}
        </span>
      )}
    </span>
  );
}
