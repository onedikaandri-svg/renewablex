import { describe, expect, it } from "vitest";
import {
  formatAdminDateTime,
  getPlatformRoleLabel,
  getVisibleAdminTabs,
} from "./admin-ui-helpers";

describe("admin-ui-helpers", () => {
  describe("getPlatformRoleLabel", () => {
    it("mengembalikan label peran platform dalam bahasa Indonesia", () => {
      expect(getPlatformRoleLabel("platform_owner")).toBe("Owner Platform");
      expect(getPlatformRoleLabel("platform_admin")).toBe("Admin Platform");
      expect(getPlatformRoleLabel("platform_support")).toBe("Support Platform");
    });

    it("mengembalikan fallback untuk peran null", () => {
      expect(getPlatformRoleLabel(null)).toBe("Tidak ada peran");
    });
  });

  describe("getVisibleAdminTabs", () => {
    it("hanya menampilkan overview, users, dan organizations untuk platform_support", () => {
      expect(getVisibleAdminTabs("platform_support")).toEqual([
        "overview",
        "users",
        "organizations",
      ]);
    });

    it("menambahkan tab audit untuk platform_admin", () => {
      expect(getVisibleAdminTabs("platform_admin")).toEqual([
        "overview",
        "users",
        "organizations",
        "audit",
      ]);
    });

    it("menampilkan semua tab termasuk team untuk platform_owner", () => {
      expect(getVisibleAdminTabs("platform_owner")).toEqual([
        "overview",
        "users",
        "organizations",
        "team",
        "audit",
      ]);
    });

    it("mengembalikan daftar kosong untuk role null", () => {
      expect(getVisibleAdminTabs(null)).toEqual([]);
    });
  });

  describe("formatAdminDateTime", () => {
    it("mengembalikan 'Belum pernah' untuk nilai null atau kosong", () => {
      expect(formatAdminDateTime(null)).toBe("Belum pernah");
      expect(formatAdminDateTime(undefined)).toBe("Belum pernah");
      expect(formatAdminDateTime("")).toBe("Belum pernah");
    });

    it("memformat tanggal ISO valid dengan locale Indonesia tanpa error", () => {
      const formatted = formatAdminDateTime("2026-04-10T08:30:00.000Z");
      expect(formatted).not.toBe("Belum pernah");
      expect(formatted).not.toBe("Tanggal tidak valid");
      expect(formatted).toContain("2026");
    });

    it("menangani string tanggal tidak valid tanpa melempar error", () => {
      expect(formatAdminDateTime("bukan-tanggal")).toBe("Tanggal tidak valid");
    });
  });
});
