import { describe, expect, it } from "vitest";
import { translateAuthError } from "./auth-helpers";

describe("translateAuthError", () => {
  it("translates banned / suspended user errors in EN, ID, and JA", () => {
    expect(translateAuthError("User is banned", "en")).toBe(
      "Your account has been suspended by a platform administrator. Contact support for assistance.",
    );
    expect(translateAuthError("User is banned", "id")).toBe(
      "Akun Anda sedang ditangguhkan oleh administrator platform. Hubungi dukungan jika memerlukan bantuan.",
    );
    expect(translateAuthError("User is banned", "ja")).toBe(
      "このアカウントはプラットフォーム管理者によって停止されています。サポートまでお問い合わせください。",
    );
  });

  it("handles generic banned substring case-insensitively", () => {
    expect(translateAuthError("Account BANNED by admin", "id")).toBe(
      "Akun Anda sedang ditangguhkan oleh administrator platform. Hubungi dukungan jika memerlukan bantuan.",
    );
  });
});
