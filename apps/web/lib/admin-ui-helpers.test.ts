import { describe, expect, it } from "vitest";
import {
  ADMIN_TAB_LABELS,
  formatAdminDateTime,
  getFeedbackCategoryLabel,
  getFeedbackStatusLabel,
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
    it("menampilkan overview, users, organizations, dan feedback untuk platform_support", () => {
      expect(getVisibleAdminTabs("platform_support")).toEqual([
        "overview",
        "users",
        "organizations",
        "feedback",
      ]);
    });

    it("menambahkan tab audit dan feedback untuk platform_admin", () => {
      expect(getVisibleAdminTabs("platform_admin")).toEqual([
        "overview",
        "users",
        "organizations",
        "feedback",
        "audit",
      ]);
    });

    it("menampilkan semua tab termasuk team dan feedback untuk platform_owner", () => {
      expect(getVisibleAdminTabs("platform_owner")).toEqual([
        "overview",
        "users",
        "organizations",
        "feedback",
        "team",
        "audit",
      ]);
    });

    it("menyertakan label tab feedback", () => {
      expect(ADMIN_TAB_LABELS.feedback).toBe("Feedback");
    });

    it("mengembalikan daftar kosong untuk role null", () => {
      expect(getVisibleAdminTabs(null)).toEqual([]);
    });
  });

  describe("getFeedbackCategoryLabel", () => {
    it("mengembalikan label kategori feedback dalam bahasa Indonesia", () => {
      expect(getFeedbackCategoryLabel("bug")).toBe("Laporan Bug");
      expect(getFeedbackCategoryLabel("feature")).toBe("Usulan Fitur");
      expect(getFeedbackCategoryLabel("question")).toBe("Pertanyaan");
      expect(getFeedbackCategoryLabel("other")).toBe("Lainnya");
    });

    it("mengembalikan fallback Lainnya untuk nilai null atau tidak dikenal", () => {
      expect(getFeedbackCategoryLabel(null)).toBe("Lainnya");
      expect(getFeedbackCategoryLabel("unknown")).toBe("Lainnya");
    });
  });

  describe("getFeedbackStatusLabel", () => {
    it("mengembalikan label status feedback dalam bahasa Indonesia", () => {
      expect(getFeedbackStatusLabel("new")).toBe("Baru");
      expect(getFeedbackStatusLabel("in_review")).toBe("Ditinjau");
      expect(getFeedbackStatusLabel("resolved")).toBe("Selesai");
      expect(getFeedbackStatusLabel("dismissed")).toBe("Ditutup");
    });

    it("mengembalikan fallback Baru untuk nilai null atau tidak dikenal", () => {
      expect(getFeedbackStatusLabel(null)).toBe("Baru");
      expect(getFeedbackStatusLabel("unknown")).toBe("Baru");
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
