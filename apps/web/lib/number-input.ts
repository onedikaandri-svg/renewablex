// Teks kosong atau belum lengkap (misal "-") berarti belum ada angka, bukan angka 0.
export function parseNumberDraft(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

// Saat selesai diedit, teks kosong atau tidak valid kembali ke nilai tersimpan terakhir.
export function resolveNumberDraftOnBlur(text: string, fallback: number): string {
  const parsed = parseNumberDraft(text);
  return parsed === null ? String(fallback) : String(parsed);
}
