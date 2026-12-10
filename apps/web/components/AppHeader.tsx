"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import AccountMenu from "@/components/AccountMenu";
import { IconBookOpen, IconChevronDown, IconLayers, IconMoon, IconSun, IconZap } from "@/components/Icons";
import { useAuth } from "@/lib/auth-context";
import { getProject, HYBRID_PROJECT_UPDATED_EVENT, saveProject } from "@/lib/hybrid-storage";
import { HYBRID_STEPS, shouldBlockHybridNavigation, type HybridStepKey } from "@/lib/hybrid-steps";
import { tr, usePreferences, type CurrencyCode } from "@/lib/preferences";

function extractActiveHybridProjectId(pathname: string): string | null {
  const match = pathname.match(/^\/hybrid\/([^/]+)(?:\/|$)/);
  if (!match) return null;
  const segment = match[1];
  if (!segment || segment === "guide") return null;
  return segment;
}

function extractActiveStepKey(pathname: string): HybridStepKey {
  if (pathname.endsWith("/location")) return "location";
  if (pathname.endsWith("/load")) return "load";
  if (pathname.endsWith("/system")) return "system";
  if (pathname.endsWith("/ems")) return "ems";
  if (pathname.endsWith("/economics")) return "economics";
  if (pathname.endsWith("/run")) return "run";
  if (pathname.endsWith("/results")) return "results";
  if (pathname.endsWith("/compare")) return "compare";
  if (pathname.endsWith("/export")) return "export";
  return "projects";
}

export default function AppHeader() {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const { theme, setTheme, lang, currency, setCurrency } = usePreferences();
  const { configured, user } = useAuth();
  const isGuide = pathname.startsWith("/hybrid/guide");
  const isHybrid = pathname.startsWith("/hybrid");
  const activeProjectId = useMemo(() => extractActiveHybridProjectId(pathname), [pathname]);
  const activeStepKey = useMemo(() => extractActiveStepKey(pathname), [pathname]);
  const [projectCurrency, setProjectCurrency] = useState<CurrencyCode | null>(null);
  const [mobileStepOpen, setMobileStepOpen] = useState(false);
  const mobileStepRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMobileStepOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileStepOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileStepOpen(false);
    }
    function onPointer(e: globalThis.MouseEvent) {
      if (mobileStepRef.current && !mobileStepRef.current.contains(e.target as Node)) {
        setMobileStepOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
    };
  }, [mobileStepOpen]);

  useEffect(() => {
    if (!activeProjectId) {
      setProjectCurrency(null);
      return;
    }

    function syncFromStorage() {
      if (!activeProjectId) return;
      const p = getProject(activeProjectId);
      const code = p?.project.currency_code ?? null;
      setProjectCurrency(code);
      if (code && code !== currency) {
        setCurrency(code);
      }
    }

    syncFromStorage();

    function handleProjectUpdated(e: Event) {
      const detail = (e as CustomEvent<{ projectId?: string }>).detail;
      if (detail?.projectId && detail.projectId !== activeProjectId) return;
      const p = activeProjectId ? getProject(activeProjectId) : null;
      const code = p?.project.currency_code ?? null;
      setProjectCurrency(code);
      if (code) {
        setCurrency(code);
      }
    }

    window.addEventListener(HYBRID_PROJECT_UPDATED_EVENT, handleProjectUpdated);
    return () => {
      window.removeEventListener(HYBRID_PROJECT_UPDATED_EVENT, handleProjectUpdated);
    };
  }, [activeProjectId]);

  const effectiveCurrency: CurrencyCode = activeProjectId && projectCurrency ? projectCurrency : currency;

  function handleSelectCurrency(nextCurrency: CurrencyCode) {
    setCurrency(nextCurrency);
    if (activeProjectId) {
      const p = getProject(activeProjectId);
      if (p && p.project.currency_code !== nextCurrency) {
        saveProject({
          ...p,
          project: {
            ...p.project,
            currency_code: nextCurrency,
          },
        });
      }
      setProjectCurrency(nextCurrency);
    }
  }

  function handleStepClick(e: MouseEvent<HTMLAnchorElement>, href: string) {
    if (shouldBlockHybridNavigation(href)) {
      e.preventDefault();
    }
  }

  const activeStepObj = HYBRID_STEPS.find((s) => s.key === activeStepKey) ?? HYBRID_STEPS[0];
  const isConnected = !configured || Boolean(user);

  return (
    <header className="wm-topbar no-print">
      <div className="wm-topbar-inner">
        <div className="wm-topbar-left">
          <Link href="/" className="wm-brand-link">
            <span className="wm-brand-mark" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
              </svg>
            </span>
            <span className="wm-brand-name">RenewableX</span>
          </Link>
          <span className="wm-conn-pill" title={isConnected ? tr(lang, "Connected", "Terhubung", "接続済み") : tr(lang, "Offline / Local", "Lokal", "ローカル")}>
            <span className="wm-conn-dot" data-online={isConnected ? "true" : "false"} aria-hidden="true" />
            <span>{isConnected ? "Connected" : "Local"}</span>
          </span>
        </div>

        <div className="wm-topbar-center">
          {activeProjectId ? (
            <>
              <nav
                className="wm-stepper-track"
                aria-label={tr(lang, "Hybrid design steps", "Tahapan desain hybrid", "ハイブリッド設計ステップ")}
              >
                {HYBRID_STEPS.map((s) => {
                  const isCurrent = s.key === activeStepKey;
                  const href = s.href(activeProjectId);
                  return (
                    <Link
                      key={s.key}
                      href={href}
                      className="wm-stepper-pill"
                      aria-current={isCurrent ? "step" : undefined}
                      onClick={(e) => handleStepClick(e, href)}
                    >
                      <span className="wm-stepper-num">{s.num}</span>
                      <span>{tr(lang, s.en, s.id, s.ja)}</span>
                    </Link>
                  );
                })}
              </nav>

              <div className="wm-stepper-mobile" ref={mobileStepRef}>
                <button
                  type="button"
                  className="wm-stepper-mobile-btn"
                  aria-expanded={mobileStepOpen}
                  aria-haspopup="listbox"
                  onClick={() => setMobileStepOpen((prev) => !prev)}
                >
                  <span className="tabular-nums">{activeStepObj.num}/10</span>
                  <span>{tr(lang, activeStepObj.en, activeStepObj.id, activeStepObj.ja)}</span>
                  <IconChevronDown size={14} />
                </button>
                {mobileStepOpen && (
                  <div className="wm-stepper-mobile-menu" role="listbox" aria-label={tr(lang, "Select step", "Pilih langkah", "ステップ選択")}>
                    {HYBRID_STEPS.map((s) => {
                      const isCurrent = s.key === activeStepKey;
                      const href = s.href(activeProjectId);
                      return (
                        <button
                          key={s.key}
                          type="button"
                          role="option"
                          aria-selected={isCurrent}
                          className="wm-stepper-mobile-item"
                          onClick={() => {
                            setMobileStepOpen(false);
                            if (!shouldBlockHybridNavigation(href)) {
                              router.push(href);
                            }
                          }}
                        >
                          <span className="wm-stepper-num">{s.num}</span>
                          <span>{tr(lang, s.en, s.id, s.ja)}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : (
            <nav className="wm-stepper-track" aria-label={tr(lang, "Workspace mode", "Mode kerja", "ワークスペースモード")}>
              <Link href="/" className="wm-stepper-pill" aria-current={!isHybrid ? "page" : undefined}>
                <IconZap size={14} />
                <span>{tr(lang, "Quick PV", "Mode Cepat PV", "太陽光簡易試算")}</span>
              </Link>
              <Link href="/hybrid" className="wm-stepper-pill" aria-current={isHybrid && !isGuide ? "page" : undefined}>
                <IconLayers size={14} />
                <span>{tr(lang, "Hybrid Design", "Desain Hybrid", "ハイブリッド設計")}</span>
              </Link>
              <Link href="/hybrid/guide" className="wm-stepper-pill" aria-current={isGuide ? "page" : undefined}>
                <IconBookOpen size={14} />
                <span>{tr(lang, "Guide", "Panduan", "ガイド")}</span>
              </Link>
            </nav>
          )}
        </div>

        <div className="wm-topbar-right">
          <button
            type="button"
            className="wm-theme-pill"
            aria-pressed={theme === "dark"}
            aria-label={theme === "dark" ? tr(lang, "Switch to light theme", "Ganti ke tema terang", "ライトテーマへ切替") : tr(lang, "Switch to dark theme", "Ganti ke tema gelap", "ダークテーマへ切替")}
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? <IconMoon size={14} /> : <IconSun size={14} />}
            <span>{theme === "dark" ? "Dark" : "Light"}</span>
          </button>

          <AccountMenu effectiveCurrency={effectiveCurrency} onSelectCurrency={handleSelectCurrency} />
        </div>
      </div>
    </header>
  );
}
