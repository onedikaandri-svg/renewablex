"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { IconClose } from "@/components/Icons";
import { tr, usePreferences } from "@/lib/preferences";

export default function WarmParameterDrawer({
  open,
  title,
  applyLabel,
  applyDisabled = false,
  onClose,
  onApply,
  triggerRef,
  children,
}: {
  open: boolean;
  title?: string;
  applyLabel?: string;
  applyDisabled?: boolean;
  onClose: () => void;
  onApply: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
}) {
  const { lang } = usePreferences();
  const drawerRef = useRef<HTMLElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const prevOpenRef = useRef(open);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      closeBtnRef.current?.focus();
    } else if (!open && prevOpenRef.current) {
      triggerRef?.current?.focus();
    }
    prevOpenRef.current = open;
  }, [open, triggerRef]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab" && window.innerWidth < 1280 && drawerRef.current) {
        const focusables = drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const heading = title ?? tr(lang, "Input Parameters", "Parameter Input", "入力パラメータ");
  const cta = applyLabel ?? tr(lang, "Apply Changes", "Terapkan Perubahan", "変更を適用");

  return (
    <>
      <div
        className="wm-drawer-backdrop no-print"
        aria-hidden="true"
        onClick={onClose}
      />
      <aside
        ref={drawerRef}
        className="wm-drawer no-print"
        role="dialog"
        aria-modal="false"
        aria-label={heading}
      >
        <div className="wm-drawer-head">
          <h2>{heading}</h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="wm-drawer-close"
            aria-label={tr(lang, "Close parameter panel", "Tutup panel parameter", "パラメータパネルを閉じる")}
            onClick={onClose}
          >
            <IconClose size={16} />
          </button>
        </div>

        <div className="wm-drawer-body">{children}</div>

        <div className="wm-drawer-foot">
          <button
            type="button"
            className="wm-btn-primary wm-btn-full"
            disabled={applyDisabled}
            onClick={onApply}
          >
            {cta}
          </button>
        </div>
      </aside>
    </>
  );
}
