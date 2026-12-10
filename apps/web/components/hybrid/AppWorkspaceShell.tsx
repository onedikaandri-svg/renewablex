"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { IconClose } from "@/components/Icons";
import { tr, usePreferences } from "@/lib/preferences";

export default function AppWorkspaceShell({
  isParameterOpen = false,
  sidebar,
  sidebarTitle,
  sidebarSubtitle,
  sidebarApplyLabel,
  sidebarApplyDisabled = false,
  onCloseSidebar,
  onApplySidebar,
  triggerRef,
  children,
}: {
  isParameterOpen?: boolean;
  sidebar?: ReactNode;
  sidebarTitle?: string;
  sidebarSubtitle?: string;
  sidebarApplyLabel?: string;
  sidebarApplyDisabled?: boolean;
  onCloseSidebar?: () => void;
  onApplySidebar?: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
}) {
  const { lang } = usePreferences();
  const sidebarRef = useRef<HTMLElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const prevOpenRef = useRef(isParameterOpen);

  useEffect(() => {
    if (isParameterOpen && !prevOpenRef.current) {
      closeBtnRef.current?.focus();
    } else if (!isParameterOpen && prevOpenRef.current) {
      triggerRef?.current?.focus();
    }
    prevOpenRef.current = isParameterOpen;
  }, [isParameterOpen, triggerRef]);

  useEffect(() => {
    if (!isParameterOpen || !onCloseSidebar) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseSidebar?.();
        return;
      }
      if (e.key === "Tab" && window.innerWidth < 1024 && sidebarRef.current) {
        const focusables = sidebarRef.current.querySelectorAll<HTMLElement>(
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
  }, [isParameterOpen, onCloseSidebar]);

  const showSidebar = Boolean(isParameterOpen && sidebar);
  const heading = sidebarTitle ?? tr(lang, "Input Parameters", "Parameter Input", "入力パラメータ");
  const applyText = sidebarApplyLabel ?? tr(lang, "Apply Changes", "Terapkan Perubahan", "変更を適用");

  return (
    <div className="wm-push-shell">
      {showSidebar && (
        <>
          <div
            className="wm-push-backdrop no-print"
            aria-hidden="true"
            onClick={onCloseSidebar}
          />
          <aside
            ref={sidebarRef}
            className="wm-push-sidebar no-print"
            aria-label={heading}
          >
            <div className="wm-push-sidebar-head">
              <div style={{ minWidth: 0 }}>
                <h2 className="wm-h2">{heading}</h2>
                {sidebarSubtitle && <p className="wm-caption" style={{ marginTop: "2px" }}>{sidebarSubtitle}</p>}
              </div>
              {onCloseSidebar && (
                <button
                  ref={closeBtnRef}
                  type="button"
                  className="wm-drawer-close"
                  aria-label={tr(lang, "Close panel", "Tutup panel", "パネルを閉じる")}
                  onClick={onCloseSidebar}
                >
                  <IconClose size={15} />
                </button>
              )}
            </div>

            <div className="wm-push-sidebar-body">{sidebar}</div>

            {onApplySidebar && (
              <div className="wm-push-sidebar-foot">
                <button
                  type="button"
                  className="wm-btn-charcoal wm-btn-full"
                  disabled={sidebarApplyDisabled}
                  onClick={onApplySidebar}
                >
                  {applyText}
                </button>
              </div>
            )}
          </aside>
        </>
      )}

      <div className={showSidebar ? "wm-push-main is-pushed" : "wm-push-main"}>
        {children}
      </div>
    </div>
  );
}
