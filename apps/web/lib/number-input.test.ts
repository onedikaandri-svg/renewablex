import { describe, expect, it } from "vitest";
import { parseNumberDraft, resolveNumberDraftOnBlur } from "./number-input";

describe("number-input", () => {
  it("memungkinkan teks angka dikosongkan saat diedit tanpa menjadi 0 paksa", () => {
    expect(parseNumberDraft("")).toBeNull();
    expect(parseNumberDraft("   ")).toBeNull();
    expect(parseNumberDraft("-")).toBeNull();
    expect(parseNumberDraft("abc")).toBeNull();
    expect(parseNumberDraft("0")).toBe(0);
    expect(parseNumberDraft("05")).toBe(5);
    expect(parseNumberDraft("15000")).toBe(15000);
    expect(parseNumberDraft("250000")).toBe(250000);
  });

  it("mengembalikan teks kosong ke nilai tersimpan saat selesai diedit", () => {
    expect(resolveNumberDraftOnBlur("", 120)).toBe("120");
    expect(resolveNumberDraftOnBlur("-", 350)).toBe("350");
    expect(resolveNumberDraftOnBlur("05", 5)).toBe("5");
    expect(resolveNumberDraftOnBlur("250000", 250000)).toBe("250000");
  });
});
