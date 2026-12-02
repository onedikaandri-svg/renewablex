import { buildEquipmentScheduleCsv, type NetworkPreviewMap } from "@/lib/electrical-preview";
import type { ElectricalNetworkConfig } from "@/lib/hybrid-types";
import type { LangCode } from "@/lib/preferences";

function readCssVar(styles: CSSStyleDeclaration, name: string, fallback: string): string {
  const val = styles.getPropertyValue(name).trim();
  return val || fallback;
}

/**
 * Mengubah SVG kanvas SLD menjadi SVG mandiri dengan warna tema aktif,
 * header judul proyek, dan legenda tegangan agar siap ditempel ke laporan/slide.
 */
export function buildStandaloneSldSvg(
  svgElement: SVGSVGElement,
  options: {
    projectName: string;
    capacityLabel: string;
    lang: LangCode;
  },
): { svgString: string; width: number; height: number } {
  const styles = getComputedStyle(document.documentElement);
  const bg = readCssVar(styles, "--bg", "#ffffff");
  const surface = readCssVar(styles, "--surface", "#ffffff");
  const surfaceSubtle = readCssVar(styles, "--surface-subtle", "#f8fafc");
  const border = readCssVar(styles, "--border", "#e5edf5");
  const navytext = readCssVar(styles, "--navytext", "#061b31");
  const text = readCssVar(styles, "--text", "#0b1f3a");
  const muted = readCssVar(styles, "--muted", "#5a687d");
  const accent = readCssVar(styles, "--accent", "#533afd");
  const success = readCssVar(styles, "--success", "#15803d");
  const warntext = readCssVar(styles, "--warntext", "#92400e");
  const errtext = readCssVar(styles, "--errtext", "#b42318");
  const errbg = readCssVar(styles, "--errbg", "#fef2f2");
  const seriesPv = readCssVar(styles, "--series-pv", "#533afd");
  const seriesBess = readCssVar(styles, "--series-bess", "#0369a1");
  const seriesBio = readCssVar(styles, "--series-biomass", "#b45309");
  const seriesDiesel = readCssVar(styles, "--series-diesel", "#475569");
  const seriesGrid = readCssVar(styles, "--series-grid", "#15803d");
  const seriesLoad = readCssVar(styles, "--series-load", "#061b31");

  const innerGroup = svgElement.querySelector("g");
  let minX = 0;
  let minY = 0;
  let maxX = 1360;
  let maxY = 960;
  if (innerGroup) {
    try {
      const bbox = innerGroup.getBBox();
      if (bbox.width > 0 && bbox.height > 0) {
        minX = Math.floor(bbox.x - 32);
        minY = Math.floor(bbox.y - 24);
        maxX = Math.ceil(bbox.x + bbox.width + 32);
        maxY = Math.ceil(bbox.y + bbox.height + 24);
      }
    } catch {
      // Gunakan batas default bila getBBox tidak tersedia
    }
  }

  const contentW = Math.max(800, maxX - minX);
  const contentH = Math.max(520, maxY - minY);
  const headerH = 64;
  const footerH = 44;
  const totalW = contentW;
  const totalH = headerH + contentH + footerH;

  const cloned = svgElement.cloneNode(true) as SVGSVGElement;
  const g = cloned.querySelector("g");
  if (g) {
    g.setAttribute("transform", `translate(${-minX}, ${headerH - minY})`);
  }
  // Hapus tombol hapus kabel dari ekspor gambar
  cloned.querySelectorAll(".sld-cable-delete-btn, .sld-port-dot").forEach((el) => el.remove());

  let innerMarkup = cloned.innerHTML;
  const varReplacements: Array<[string, string]> = [
    ["var(--bg)", bg],
    ["var(--surface)", surface],
    ["var(--surface-subtle)", surfaceSubtle],
    ["var(--border)", border],
    ["var(--navytext)", navytext],
    ["var(--text)", text],
    ["var(--muted)", muted],
    ["var(--accent)", accent],
    ["var(--success)", success],
    ["var(--warntext)", warntext],
    ["var(--errtext)", errtext],
    ["var(--errbg)", errbg],
    ["var(--series-pv)", seriesPv],
    ["var(--series-bess)", seriesBess],
    ["var(--series-biomass)", seriesBio],
    ["var(--series-diesel)", seriesDiesel],
    ["var(--series-grid)", seriesGrid],
    ["var(--series-load)", seriesLoad],
  ];
  for (const [token, resolved] of varReplacements) {
    innerMarkup = innerMarkup.split(token).join(resolved);
  }

  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const mvLabel = options.lang === "en" ? "MV 20 kV" : "MV 20 kV";
  const lvLabel = options.lang === "en" ? "LV Feeder" : "Feeder LV";
  const warnLabel = options.lang === "en" ? "Warning" : "Peringatan";
  const errLabel = options.lang === "en" ? "Error" : "Galat";

  const svgString = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" style="font-family: Inter, -apple-system, BlinkMacSystemFont, system-ui, sans-serif;">
  <style>
    .sld-swimlane-band { fill: ${surfaceSubtle}; fill-opacity: 0.65; stroke: ${border}; stroke-width: 1; }
    .sld-swimlane-title { font-size: 11px; font-weight: 700; fill: ${muted}; text-transform: uppercase; letter-spacing: 0.03em; }
    .sld-node-title { font-size: 12px; font-weight: 700; fill: ${navytext}; }
    .sld-node-meta { font-size: 11px; font-weight: 500; fill: ${text}; }
    .sld-node-sub { font-size: 10px; fill: ${muted}; }
  </style>
  <rect x="0" y="0" width="${totalW}" height="${totalH}" fill="${bg}" />
  <rect x="0" y="0" width="${totalW}" height="${headerH}" fill="${surface}" />
  <line x1="0" y1="${headerH}" x2="${totalW}" y2="${headerH}" stroke="${border}" stroke-width="1" />
  <text x="24" y="28" font-size="16" font-weight="700" fill="${navytext}">${esc(options.projectName)} | Single Line Diagram</text>
  <text x="24" y="48" font-size="12" font-weight="500" fill="${muted}">RenewableX Engineering | ${esc(options.capacityLabel)}</text>
  ${innerMarkup}
  <rect x="0" y="${headerH + contentH}" width="${totalW}" height="${footerH}" fill="${surface}" />
  <line x1="0" y1="${headerH + contentH}" x2="${totalW}" y2="${headerH + contentH}" stroke="${border}" stroke-width="1" />
  <rect x="24" y="${headerH + contentH + 19}" width="18" height="4" rx="2" fill="${accent}" />
  <text x="48" y="${headerH + contentH + 25}" font-size="11" font-weight="600" fill="${muted}">${mvLabel}</text>
  <rect x="130" y="${headerH + contentH + 19}" width="18" height="4" rx="2" fill="${seriesBess}" />
  <text x="154" y="${headerH + contentH + 25}" font-size="11" font-weight="600" fill="${muted}">${lvLabel}</text>
  <rect x="240" y="${headerH + contentH + 19}" width="18" height="4" rx="2" fill="${warntext}" />
  <text x="264" y="${headerH + contentH + 25}" font-size="11" font-weight="600" fill="${muted}">${warnLabel}</text>
  <rect x="360" y="${headerH + contentH + 19}" width="18" height="4" rx="2" fill="${errtext}" />
  <text x="384" y="${headerH + contentH + 25}" font-size="11" font-weight="600" fill="${muted}">${errLabel}</text>
</svg>`;

  return { svgString, width: totalW, height: totalH };
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportSldAsSvg(
  svgElement: SVGSVGElement,
  options: { projectName: string; capacityLabel: string; lang: LangCode; filenameBase: string },
): void {
  const { svgString } = buildStandaloneSldSvg(svgElement, options);
  const blob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
  triggerFileDownload(blob, `${options.filenameBase}-sld.svg`);
}

export async function exportSldAsPng(
  svgElement: SVGSVGElement,
  options: { projectName: string; capacityLabel: string; lang: LangCode; filenameBase: string },
): Promise<void> {
  const { svgString, width, height } = buildStandaloneSldSvg(svgElement, options);
  const scale = 2;
  const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Gagal merender gambar SLD."));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context tidak tersedia.");
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Gagal mengonversi PNG."));
      }, "image/png");
    });
    triggerFileDownload(pngBlob, `${options.filenameBase}-sld.png`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function exportBoqAsCsv(
  network: ElectricalNetworkConfig,
  previewMap: NetworkPreviewMap,
  lang: LangCode,
  filenameBase: string,
): void {
  const csv = buildEquipmentScheduleCsv(network, previewMap, lang);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  triggerFileDownload(blob, `${filenameBase}-boq.csv`);
}
