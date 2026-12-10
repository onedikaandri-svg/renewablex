"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { IconSliders } from "@/components/Icons";
import { tr, usePreferences } from "@/lib/preferences";

export default function PageHeader({
  title,
  infoContent,
  infoLabel,
  leftExtra,
  statusSlot,
  secondaryActions,
  parameterOpen,
  parameterLabel,
  parameterTriggerRef,
  onToggleParameter,
  primaryAction,
  showDivider = false,
}: {
  title: string;
  infoContent?: ReactNode;
  infoLabel?: string;
  leftExtra?: ReactNode;
  statusSlot?: ReactNode;
  secondaryActions?: ReactNode;
  parameterOpen?: boolean;
  parameterLabel?: string;
  parameterTriggerRef?: RefObject<HTMLButtonElement | null>;
  onToggleParameter?: () => void;
  primaryAction?: ReactNode;
  showDivider?: boolean;
}) {
  const { lang } = usePreferences();
  const [infoOpen, setInfoOpen] = useState(false);
  const infoRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!infoOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setInfoOpen(false);
    }
    function onMouseDown(e: MouseEvent) {
      if (infoRef.current && !infoRef.current.contains(e.target as Node)) {
        setInfoOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [infoOpen]);

  return (
    <header className={`wm-v2-page-head no-print${showDivider ? " has-divider" : ""}`}>
      <div className="wm-v2-page-head-left">
        <h1 className="wm-h1">{title}</h1>

        {infoContent && (
          <div className="wm-info-wrap" ref={infoRef}>
            <button
              type="button"
              className="wm-icon-circle-btn"
              aria-label={infoLabel ?? tr(lang, "Page information", "Informasi halaman", "ページ情報")}
              aria-expanded={infoOpen}
              onClick={() => setInfoOpen((prev) => !prev)}
            >
              i
            </button>
            {infoOpen && (
              <div className="wm-info-popover" role="dialog" aria-label={infoLabel ?? title}>
                {infoContent}
              </div>
            )}
          </div>
        )}

        {leftExtra}
      </div>

      <div className="wm-v2-page-head-right">
        {statusSlot}
        {secondaryActions}
        {onToggleParameter && (
          <button
            ref={parameterTriggerRef}
            type="button"
            className="wm-btn-outlined"
            aria-expanded={Boolean(parameterOpen)}
            data-open={parameterOpen ? "true" : "false"}
            onClick={onToggleParameter}
          >
            <IconSliders size={14} />
            <span>{parameterLabel ?? tr(lang, "Parameters", "Parameter", "パラメータ")}</span>
          </button>
        )}
        {primaryAction}
      </div>
    </header>
  );
}
