import { tr, type LangCode } from "@/lib/preferences";

export function sanitizeAuthNextPath(next: string | null | undefined): string {
  const trimmed = (next ?? "").trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return "/hybrid";
  }
  if (trimmed === "/login" || trimmed.startsWith("/login?") || trimmed.startsWith("/login/")) {
    return "/hybrid";
  }
  return trimmed;
}

export function translateAuthError(rawMessage: string, lang: LangCode): string {
  const lower = rawMessage.toLowerCase();
  if (lower.includes("invalid login credentials")) {
    return tr(
      lang,
      "Incorrect email or password.",
      "Email atau kata sandi salah.",
      "メールアドレスまたはパスワードが正しくありません。",
    );
  }
  if (lower.includes("user already registered")) {
    return tr(
      lang,
      "This email is already registered. Please sign in instead.",
      "Email ini sudah terdaftar. Silakan masuk menggunakan akun Anda.",
      "このメールアドレスは既に登録されています。ログインしてください。",
    );
  }
  if (lower.includes("email not confirmed")) {
    return tr(
      lang,
      "Email has not been confirmed yet. Check your inbox for the verification link.",
      "Email belum dikonfirmasi. Periksa kotak masuk email Anda untuk tautan verifikasi.",
      "メールアドレスが未確認です。受信トレイの確認リンクをご確認ください。",
    );
  }
  if (lower.includes("failed to fetch")) {
    return tr(
      lang,
      "Cannot reach Supabase server (Failed to fetch). Check your internet connection and Supabase configuration.",
      "Gagal terhubung ke server Supabase (Failed to fetch). Periksa koneksi internet dan konfigurasi URL Supabase.",
      "Supabaseサーバーに接続できません (Failed to fetch)。通信環境と設定をご確認ください。",
    );
  }
  if (lower.includes("password should be at least")) {
    return tr(
      lang,
      "Password must be at least 6 characters.",
      "Kata sandi minimal 6 karakter.",
      "パスワードは6文字以上にしてください。",
    );
  }
  if (lower.includes("banned")) {
    return tr(
      lang,
      "Your account has been suspended by a platform administrator. Contact support for assistance.",
      "Akun Anda sedang ditangguhkan oleh administrator platform. Hubungi dukungan jika memerlukan bantuan.",
      "このアカウントはプラットフォーム管理者によって停止されています。サポートまでお問い合わせください。",
    );
  }
  return rawMessage;
}

export function getAccountInitial(email?: string | null): string {
  const trimmed = (email ?? "").trim();
  if (!trimmed) return "U";
  return trimmed.charAt(0).toUpperCase();
}
