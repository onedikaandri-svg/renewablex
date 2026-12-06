"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import {
  IconCheckCircle,
  IconEye,
  IconEyeOff,
  IconLock,
  IconZap,
} from "@/components/Icons";
import { useToast } from "@/components/Toast";
import { useAuth } from "@/lib/auth-context";
import { sanitizeAuthNextPath } from "@/lib/auth-helpers";
import { tr, usePreferences } from "@/lib/preferences";

type AuthViewMode = "signin" | "signup" | "reset";

function LoginPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { lang } = usePreferences();
  const { pushToast } = useToast();
  const { configured, authReady, user, signIn, signUp, requestPasswordReset } = useAuth();

  const nextPath = sanitizeAuthNextPath(searchParams.get("next"));

  const [mode, setMode] = useState<AuthViewMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  useEffect(() => {
    if (authReady && user) {
      router.replace(nextPath);
    }
  }, [authReady, nextPath, router, user]);

  function switchMode(nextMode: AuthViewMode) {
    setMode(nextMode);
    setFeedback(null);
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirmPassword(false);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setFeedback({
        kind: "error",
        text: tr(lang, "Enter your email address.", "Masukkan alamat email Anda.", "メールアドレスを入力してください。"),
      });
      return;
    }

    if (mode === "reset") {
      setBusy(true);
      try {
        const res = await requestPasswordReset(trimmedEmail);
        if (!res.ok) {
          setFeedback({
            kind: "error",
            text: res.error ?? tr(lang, "Failed to send reset link.", "Gagal mengirim tautan reset.", "再設定メールの送信に失敗しました。"),
          });
          return;
        }
        setFeedback({
          kind: "success",
          text: tr(
            lang,
            "Password reset instructions have been sent if the email is registered.",
            "Tautan atur ulang kata sandi sudah dikirim jika email terdaftar.",
            "登録済みのメールアドレス宛に再設定用リンクを送信しました。",
          ),
        });
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!password || password.length < 6) {
      setFeedback({
        kind: "error",
        text: tr(
          lang,
          "Password must be at least 6 characters.",
          "Kata sandi minimal 6 karakter.",
          "パスワードは6文字以上で入力してください。",
        ),
      });
      return;
    }

    if (mode === "signup" && password !== confirmPassword) {
      setFeedback({
        kind: "error",
        text: tr(
          lang,
          "Password confirmation does not match.",
          "Konfirmasi kata sandi tidak cocok.",
          "確認用パスワードが一致しません。",
        ),
      });
      return;
    }

    setBusy(true);
    try {
      if (mode === "signin") {
        const res = await signIn(trimmedEmail, password);
        if (!res.ok) {
          setFeedback({
            kind: "error",
            text: res.error ?? tr(lang, "Sign in failed.", "Gagal masuk ke akun.", "ログインに失敗しました。"),
          });
          return;
        }
        pushToast(
          tr(lang, "Signed in to Hybrid Studio.", "Berhasil masuk ke Hybrid Studio.", "Hybrid Studio にログインしました。"),
          "success",
        );
        router.replace(nextPath);
      } else {
        const res = await signUp(trimmedEmail, password);
        if (!res.ok) {
          setFeedback({
            kind: "error",
            text: res.error ?? tr(lang, "Account registration failed.", "Pendaftaran akun gagal.", "アカウント作成に失敗しました。"),
          });
          return;
        }
        if (res.needsEmailConfirmation) {
          setFeedback({
            kind: "success",
            text: tr(
              lang,
              "Account created. Check your email inbox to confirm your address before signing in.",
              "Akun berhasil dibuat. Periksa kotak masuk email Anda untuk konfirmasi sebelum masuk.",
              "アカウントを作成しました。確認メールのリンクから認証後にログインしてください。",
            ),
          });
        } else {
          pushToast(
            tr(lang, "Cloud account created and signed in.", "Akun cloud dibuat dan berhasil masuk.", "アカウントを作成してログインしました。"),
            "success",
          );
          router.replace(nextPath);
        }
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-layout">
      <section className="auth-info" aria-label={tr(lang, "Workspace overview", "Ringkasan workspace", "ワークスペース概要")}>
        <p className="eyebrow">
          {tr(lang, "Hybrid Studio Cloud", "Cloud Hybrid Studio", "Hybrid Studio クラウド")}
        </p>
        <h1>
          {tr(
            lang,
            "Sign in to Hybrid Energy System Design",
            "Masuk ke Desain Sistem Energi Hybrid",
            "ハイブリッド電源設計にログイン",
          )}
        </h1>
        <p className="lead" style={{ maxWidth: "100%" }}>
          {tr(
            lang,
            "Hybrid projects, hourly simulations, and financial audits are stored securely in your cloud account. Quick PV screening remains open without an account.",
            "Proyek hybrid, simulasi per jam, dan audit finansial tersimpan aman di akun cloud Anda. Mode Cepat PV tetap bebas dipakai tanpa perlu login.",
            "ハイブリッド案件や8,760時間シミュレーション結果をクラウドに安全に保存します。太陽光簡易試算モードはログイン不要で利用できます。",
          )}
        </p>

        <ul className="auth-feature-list">
          <li className="auth-feature-item">
            <IconCheckCircle size={17} />
            <span>
              {tr(
                lang,
                "Access and update hybrid system configurations across devices.",
                "Akses dan perbarui konfigurasi sistem hybrid lintas perangkat.",
                "複数端末からハイブリッド設計案件にアクセス・更新できます。",
              )}
            </span>
          </li>
          <li className="auth-feature-item">
            <IconCheckCircle size={17} />
            <span>
              {tr(
                lang,
                "Preserve 8,760-hour dispatch results, sweeps, and sensitivity runs.",
                "Simpan hasil dispatch 8.760 jam, sapuan parameter, dan analisis sensitivitas.",
                "8,760時間の運用シミュレーション、スイープ、感度分析結果を保持します。",
              )}
            </span>
          </li>
          <li className="auth-feature-item">
            <IconCheckCircle size={17} />
            <span>
              {tr(
                lang,
                "Import existing local browser projects into your account safely.",
                "Impor proyek yang sebelumnya tersimpan di browser ke akun Anda secara aman.",
                "ブラウザ保存済みの既存プロジェクトも安全にクラウドへ移行できます。",
              )}
            </span>
          </li>
        </ul>

        <div className="actions-inline">
          <Link href="/" className="btn ghost">
            <IconZap size={15} />
            {tr(lang, "Use Quick PV Mode (No Login)", "Gunakan Mode Cepat PV (Tanpa Login)", "太陽光簡易試算を使う（ログイン不要）")}
          </Link>
        </div>
      </section>

      <section className="auth-card" aria-label={tr(lang, "Account authentication", "Autentikasi akun", "アカウント認証")}>
        {!configured ? (
          <div className="state">
            <h2>
              {tr(lang, "Cloud authentication not configured", "Autentikasi cloud belum dikonfigurasi", "クラウド認証が未設定です")}
            </h2>
            <p style={{ marginTop: "0.5rem" }}>
              {tr(
                lang,
                "Supabase environment variables are not set, so Hybrid Studio runs directly in local browser storage.",
                "Variabel lingkungan Supabase belum diisi, sehingga Desain Hybrid berjalan langsung memakai penyimpanan lokal browser.",
                "Supabase環境変数が未設定のため、ハイブリッド設計はブラウザのローカル保存モードで動作します。",
              )}
            </p>
            <div className="actions-inline" style={{ marginTop: "1rem" }}>
              <Link href="/hybrid" className="btn primary">
                {tr(lang, "Open Hybrid Studio (Local Mode)", "Buka Desain Hybrid (Mode Lokal)", "ハイブリッド設計を開く")}
              </Link>
            </div>
          </div>
        ) : (
          <>
            {mode !== "reset" ? (
              <div className="auth-tabs" role="tablist" aria-label={tr(lang, "Authentication mode", "Mode autentikasi", "認証モード")}>
                <button
                  type="button"
                  role="tab"
                  className="auth-tab"
                  aria-selected={mode === "signin"}
                  onClick={() => switchMode("signin")}
                >
                  {tr(lang, "Sign In", "Masuk", "ログイン")}
                </button>
                <button
                  type="button"
                  role="tab"
                  className="auth-tab"
                  aria-selected={mode === "signup"}
                  onClick={() => switchMode("signup")}
                >
                  {tr(lang, "Create Account", "Daftar Akun", "新規登録")}
                </button>
              </div>
            ) : (
              <div style={{ marginBottom: "1rem" }}>
                <h2 style={{ margin: "0 0 0.25rem", fontSize: "1.1rem" }}>
                  {tr(lang, "Reset Password", "Atur Ulang Kata Sandi", "パスワード再設定")}
                </h2>
                <p className="muted" style={{ margin: 0, fontSize: "0.875rem" }}>
                  {tr(
                    lang,
                    "Enter your registered email to receive a password reset link.",
                    "Masukkan email terdaftar Anda untuk menerima tautan atur ulang kata sandi.",
                    "登録済みのメールアドレスを入力すると再設定用リンクが届きます。",
                  )}
                </p>
              </div>
            )}

            {feedback && (
              <div
                className={`state ${feedback.kind === "error" ? "bad" : "good"}`}
                role={feedback.kind === "error" ? "alert" : "status"}
                style={{ marginBottom: "1rem", padding: "0.875rem 1rem" }}
              >
                <p style={{ margin: 0, fontSize: "0.875rem" }}>{feedback.text}</p>
              </div>
            )}

            <form className="auth-form" onSubmit={(e) => void handleSubmit(e)} noValidate>
              <div className="field">
                <label htmlFor="auth-email">
                  {tr(lang, "Email Address", "Alamat Email", "メールアドレス")}
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={tr(lang, "name@company.com", "nama@perusahaan.com", "name@company.com")}
                />
              </div>

              {mode !== "reset" && (
                <div className="field">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                    <label htmlFor="auth-password">
                      {tr(lang, "Password", "Kata Sandi", "パスワード")}
                    </label>
                    {mode === "signin" && (
                      <button
                        type="button"
                        className="auth-link-btn"
                        onClick={() => switchMode("reset")}
                      >
                        {tr(lang, "Forgot password?", "Lupa kata sandi?", "パスワードをお忘れですか？")}
                      </button>
                    )}
                  </div>
                  <div className="password-wrap">
                    <input
                      id="auth-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete={mode === "signin" ? "current-password" : "new-password"}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      className="password-toggle"
                      aria-pressed={showPassword}
                      aria-label={
                        showPassword
                          ? tr(lang, "Hide password", "Sembunyikan kata sandi", "パスワードを隠す")
                          : tr(lang, "Show password", "Tampilkan kata sandi", "パスワードを表示")
                      }
                      onClick={() => setShowPassword((v) => !v)}
                    >
                      {showPassword ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                    </button>
                  </div>
                  {mode === "signup" && (
                    <p className={`auth-hint ${password.length >= 6 ? "ok" : ""}`}>
                      {tr(
                        lang,
                        "Minimum 6 characters",
                        "Minimal 6 karakter",
                        "6文字以上",
                      )}
                    </p>
                  )}
                </div>
              )}

              {mode === "signup" && (
                <div className="field">
                  <label htmlFor="auth-confirm-password">
                    {tr(lang, "Confirm Password", "Konfirmasi Kata Sandi", "パスワード（確認）")}
                  </label>
                  <div className="password-wrap">
                    <input
                      id="auth-confirm-password"
                      type={showConfirmPassword ? "text" : "password"}
                      autoComplete="new-password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      className="password-toggle"
                      aria-pressed={showConfirmPassword}
                      aria-label={
                        showConfirmPassword
                          ? tr(lang, "Hide confirm password", "Sembunyikan konfirmasi kata sandi", "確認用パスワードを隠す")
                          : tr(lang, "Show confirm password", "Tampilkan konfirmasi kata sandi", "確認用パスワードを表示")
                      }
                      onClick={() => setShowConfirmPassword((v) => !v)}
                    >
                      {showConfirmPassword ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                    </button>
                  </div>
                </div>
              )}

              <button type="submit" className="btn primary" disabled={busy} style={{ width: "100%", justifyContent: "center" }}>
                <IconLock size={15} />
                {busy
                  ? tr(lang, "Processing...", "Memproses...", "処理中...")
                  : mode === "signin"
                    ? tr(lang, "Sign In to Hybrid Studio", "Masuk ke Desain Hybrid", "ログイン")
                    : mode === "signup"
                      ? tr(lang, "Create Cloud Account", "Daftar Akun Cloud", "アカウント作成")
                      : tr(lang, "Send Reset Link", "Kirim Tautan Reset", "再設定リンクを送信")}
              </button>

              {mode === "reset" && (
                <button
                  type="button"
                  className="btn ghost"
                  style={{ width: "100%", justifyContent: "center" }}
                  onClick={() => switchMode("signin")}
                >
                  {tr(lang, "Back to Sign In", "Kembali ke Halaman Masuk", "ログイン画面に戻る")}
                </button>
              )}
            </form>
          </>
        )}
      </section>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="sec state" role="status">
          <p>Loading authentication...</p>
        </div>
      }
    >
      <LoginPageInner />
    </Suspense>
  );
}
