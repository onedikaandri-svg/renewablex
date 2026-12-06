"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { IconLock, IconZap } from "@/components/Icons";
import { useAuth } from "@/lib/auth-context";
import { tr, usePreferences } from "@/lib/preferences";

export default function HybridAuthGate({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/hybrid";
  const router = useRouter();
  const { lang } = usePreferences();
  const { configured, authReady, user } = useAuth();

  const isGuide = pathname.startsWith("/hybrid/guide");
  const requiresAuth = configured && !isGuide;
  const loginHref = `/login?next=${encodeURIComponent(pathname)}`;

  useEffect(() => {
    if (requiresAuth && authReady && !user) {
      router.replace(loginHref);
    }
  }, [authReady, loginHref, requiresAuth, router, user]);

  if (!requiresAuth) {
    return <>{children}</>;
  }

  if (!authReady) {
    return (
      <div className="sec state" role="status">
        <p>
          {tr(
            lang,
            "Verifying cloud session...",
            "Memeriksa sesi akun cloud...",
            "クラウドセッションを確認中...",
          )}
        </p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="sec state" role="status">
        <h2 style={{ display: "flex", alignItems: "center", gap: "0.5rem", margin: "0 0 0.5rem" }}>
          <IconLock size={18} />
          {tr(
            lang,
            "Sign in required for Hybrid Studio",
            "Masuk diperlukan untuk Desain Hybrid",
            "ハイブリッド設計にはログインが必要です",
          )}
        </h2>
        <p>
          {tr(
            lang,
            "Redirecting to the sign-in page. Quick PV screening remains accessible without login.",
            "Mengarahkan ke halaman masuk. Mode Cepat PV tetap bebas digunakan tanpa perlu login.",
            "ログインページへ移動しています。太陽光簡易試算モードはログインなしで利用できます。",
          )}
        </p>
        <div className="actions-inline" style={{ marginTop: "1rem" }}>
          <Link href={loginHref} className="btn primary">
            {tr(lang, "Go to Sign In", "Ke Halaman Masuk", "ログインページへ")}
          </Link>
          <Link href="/" className="btn ghost">
            <IconZap size={15} />
            {tr(lang, "Use Quick PV Mode", "Gunakan Mode Cepat PV", "太陽光簡易試算を使う")}
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
