export const HYBRID_STEPS = [
  { key: "projects", num: 1, href: () => "/hybrid", id: "Proyek", en: "Projects", ja: "プロジェクト" },
  { key: "location", num: 2, href: (id: string) => `/hybrid/${id}/location`, id: "Lokasi & Cuaca", en: "Location & Weather", ja: "地点・気象" },
  { key: "load", num: 3, href: (id: string) => `/hybrid/${id}/load`, id: "Profil Beban", en: "Load Profile", ja: "負荷プロファイル" },
  { key: "system", num: 4, href: (id: string) => `/hybrid/${id}/system`, id: "Desain Sistem", en: "System Design", ja: "システム設計" },
  { key: "ems", num: 5, href: (id: string) => `/hybrid/${id}/ems`, id: "EMS", en: "EMS", ja: "EMS戦略" },
  { key: "economics", num: 6, href: (id: string) => `/hybrid/${id}/economics`, id: "Ekonomi", en: "Economics", ja: "経済性・料金" },
  { key: "run", num: 7, href: (id: string) => `/hybrid/${id}/run`, id: "Jalankan", en: "Run", ja: "計算実行" },
  { key: "results", num: 8, href: (id: string) => `/hybrid/${id}/results`, id: "Hasil", en: "Results", ja: "結果分析" },
  { key: "compare", num: 9, href: (id: string) => `/hybrid/${id}/compare`, id: "Bandingkan", en: "Compare", ja: "比較・感度" },
  { key: "export", num: 10, href: (id: string) => `/hybrid/${id}/export`, id: "Ekspor", en: "Export", ja: "レポート出力" },
] as const;

export type HybridStepKey = (typeof HYBRID_STEPS)[number]["key"];

type NavGuard = (href: string) => boolean;

let activeNavGuard: NavGuard | null = null;

/** Daftarkan penjaga navigasi agar klik stepper memicu dialog simpan saat ada perubahan belum disimpan. */
export function registerHybridNavGuard(guard: NavGuard): () => void {
  activeNavGuard = guard;
  return () => {
    if (activeNavGuard === guard) {
      activeNavGuard = null;
    }
  };
}

/** Kembalikan true bila navigasi ditahan oleh dialog konfirmasi. */
export function shouldBlockHybridNavigation(href: string): boolean {
  return activeNavGuard ? activeNavGuard(href) : false;
}
