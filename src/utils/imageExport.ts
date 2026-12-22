/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Shared html2canvas image-export helpers (moved unchanged from
// CoverageProjectionStudioPage.tsx so Porting Assist can reuse the same,
// already-fixed export path — including the web-font guard from PR #12).

declare global {
  interface Window {
    html2canvas?: (
      element: HTMLElement,
      options?: Record<string, unknown>
    ) => Promise<HTMLCanvasElement>;
  }
}

/**
 * Branded illustration frame shared by the exported images (Cover Projection
 * Assist, Porting Assist): deep navy at the top fading to Ditto teal at the
 * bottom. FRAME_SOLID is the fallback colour / canvas background.
 */
export const ILLUSTRATION_FRAME_SOLID = "#0d1c3f";
export const ILLUSTRATION_FRAME_GRADIENT = "linear-gradient(200deg, #0b1b3a 0%, #0d2747 38%, #0f4a5c 68%, #13897f 88%, #17a58c 100%)";

const HTML2CANVAS_SRC = "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js";
let html2canvasLoadPromise: Promise<void> | null = null;

// Loads html2canvas from CDN exactly once, matching the standalone tool's
// approach (no bundler dependency — the original just tags the script in).
export function loadHtml2Canvas(): Promise<void> {
  if (typeof window !== "undefined" && window.html2canvas) return Promise.resolve();
  if (html2canvasLoadPromise) return html2canvasLoadPromise;
  html2canvasLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = HTML2CANVAS_SRC;
    script.onload = () => resolve();
    script.onerror = () => {
      html2canvasLoadPromise = null;
      reject(new Error("Failed to load html2canvas"));
    };
    document.head.appendChild(script);
  });
  return html2canvasLoadPromise;
}

// ---------------------------------------------------------------------------
// Web-font guard for the image export (root cause of the "extra spacing
// between letters" in copied/downloaded images).
//
// html2canvas works in two halves:
//   1. it copies the page into a hidden <iframe> and MEASURES where every
//      word / letter sits using that copy's layout;
//   2. it then PAINTS each word at those measured positions onto a canvas
//      that belongs to the main page.
// The hidden copy has to re-load the stylesheets and the web font (Manrope)
// by itself, and html2canvas starts measuring without waiting for that. When
// the font isn't in yet, the copy is laid out in the fallback font (wider),
// while the canvas paints with the main page's Manrope (narrower) — so every
// word / letter lands in a slot that is too wide: spaced-out capitals, gaps
// before "%", "," and ".in". Whether it happens depends on timing and the
// browser's cache, which is why it came and went.
//
// Fix: (a) make sure the main page has every export font loaded, then
// (b) before html2canvas measures, wait until text in the hidden copy
// measures EXACTLY the same width as on the main page, i.e. the copy really
// is using the same font. If that doesn't happen within a few seconds the
// export is refused with a "try again" message instead of a broken image.
// ---------------------------------------------------------------------------
const EXPORT_FONT_TIMEOUT_MS = 8000;

export class ExportFontsNotReadyError extends Error {}

export type FontSpecs = { specs: string[]; sample: string };

export function collectFontSpecs(root: HTMLElement): FontSpecs {
  const view = root.ownerDocument.defaultView ?? window;
  const specs = new Set<string>();
  const nodes = [root, ...Array.from(root.querySelectorAll<HTMLElement>("*"))];
  for (const node of nodes) {
    const cs = view.getComputedStyle(node);
    // Size doesn't matter for which font file is used — a fixed size keeps the set small.
    specs.add(`${cs.fontStyle} ${cs.fontWeight} 16px ${cs.fontFamily}`);
  }
  // Every character the export shows, plus the alphabet, so each font subset is covered.
  const sample = `${root.textContent || ""} ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789`;
  return { specs: Array.from(specs), sample };
}

function measureText(doc: Document, spec: string, text: string): number {
  // A 2D canvas in the given document uses that document's loaded fonts,
  // the same way html2canvas paints text, and its widths are not affected by
  // page layout or CSS zoom (PR 18: a <span> box measured differently in the
  // hidden copy under the old root zoom, so every export was refused).
  const ctx = doc.createElement("canvas").getContext("2d");
  if (!ctx) return 0;
  ctx.font = spec;
  return ctx.measureText(text).width;
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// (a) Main page: load every font the export uses (the canvas paints with these).
export async function ensureMainFontsReady({ specs, sample }: FontSpecs): Promise<boolean> {
  const fonts = document.fonts;
  if (!fonts) return true;
  const loadAll = Promise.all(specs.map((spec) => fonts.load(spec, sample).catch(() => []))).then(() => fonts.ready);
  await Promise.race([loadAll, delay(EXPORT_FONT_TIMEOUT_MS)]);
  return specs.every((spec) => {
    try {
      return fonts.check(spec, sample);
    } catch {
      return true; // unparseable spec — nothing we can wait for
    }
  });
}

// (b) Hidden copy: wait until its text measures the same as the main page's.
export async function waitForCloneFontsToMatch(cloneDoc: Document, { specs, sample }: FontSpecs): Promise<boolean> {
  const expected = specs.map((spec) => measureText(document, spec, sample));
  const deadline = Date.now() + EXPORT_FONT_TIMEOUT_MS;
  for (;;) {
    // Ask the copy to start loading the fonts (a no-op once they're in).
    if (cloneDoc.fonts) {
      await Promise.race([
        Promise.all(specs.map((spec) => cloneDoc.fonts.load(spec, sample).catch(() => []))).then(() => cloneDoc.fonts.ready),
        delay(500),
      ]);
    }
    const matches = specs.every((spec, i) => Math.abs(measureText(cloneDoc, spec, sample) - expected[i]) < 0.5);
    if (matches) return true;
    if (Date.now() > deadline) return false;
    await delay(100);
  }
}

// html2canvas cannot reliably rasterize <img> elements whose src is an
// inline SVG data URI (a general html2canvas limitation affecting every
// insurer logo). We pre-rasterize the SVG to a PNG data URI using the
// browser's own SVG rendering, swap it in just before capture, then restore
// the original SVG src afterward — ported verbatim from the standalone tool.
export function svgDataUriToPngDataUri(svgDataUri: string, cssWidth: number, cssHeight: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = 4;
      const w = Math.max(1, Math.round((cssWidth || img.naturalWidth || 100) * scale));
      const h = Math.max(1, Math.round((cssHeight || img.naturalHeight || 100) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("no 2d context"));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      try {
        resolve(canvas.toDataURL("image/png"));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error("failed to load svg"));
    img.src = svgDataUri;
  });
}

export function downloadImageBlob(blob: Blob, fileName = "bonus-restoration-table.png") {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
