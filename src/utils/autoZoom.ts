/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * App-wide proportional scaling, based on the BROWSER WINDOW width (not the
 * monitor model), so the same window size looks the same on any screen.
 *
 * Owner decision 6 Dec 2026: laptop and monitor must show the same layout,
 * like production did. Owner update 7 Dec 2026 (things looked too big on a
 * ~2080px window): up to 1920px wide the app renders at 100%. Wider windows
 * enlarge the whole page in proportion (window / 1920), capped at 125%
 * (reached from 2400px). Nothing ever shrinks below 100%.
 *
 * CSS `zoom` is set on <html>. Media queries ignore that zoom, so the
 * breakpoint variants (xs..3xl in index.css) read <html data-vp>, which
 * lists the breakpoints reached by the ZOOMED width. Anything that mixes
 * screen pixels (getBoundingClientRect, innerHeight) with CSS pixels divides
 * by getAppZoom(); vh lengths divide by var(--app-zoom).
 */

const BASE_WIDTH = 1920;
const ZOOM_CAP = 1.25;

export function computeZoom(viewportWidth: number): number {
  if (!viewportWidth || viewportWidth <= BASE_WIDTH) return 1;
  return Math.min(viewportWidth / BASE_WIDTH, ZOOM_CAP);
}

/** Same values as the @theme breakpoints in index.css. */
const BREAKPOINTS: ReadonlyArray<[string, number]> = [
  ["xs", 480],
  ["sm", 640],
  ["md", 768],
  ["lg", 1024],
  ["xl", 1280],
  ["2xl", 1440],
  ["3xl", 1920],
];

let currentZoom = 1;

export function getAppZoom(): number {
  return currentZoom;
}

/** Window size in the app's own (zoomed) CSS pixels. */
export function getAppViewport(): { width: number; height: number } {
  if (typeof window === "undefined") return { width: 0, height: 0 };
  return { width: window.innerWidth / currentZoom, height: window.innerHeight / currentZoom };
}

export const APP_VIEWPORT_EVENT = "app-viewport-change";

function applyViewportTokens(): void {
  const { width } = getAppViewport();
  const value = BREAKPOINTS.filter(([, min]) => width >= min).map(([name]) => name).join(" ");
  if (document.documentElement.getAttribute("data-vp") !== value) {
    document.documentElement.setAttribute("data-vp", value);
  }
}

let lastWidth = -1;
let lastDpr = -1;

function applyZoom(): void {
  // CSS zoom on <html> does not change window.innerWidth, so this can't loop.
  const width = window.innerWidth;
  const dpr = window.devicePixelRatio || 1;
  if (width === lastWidth && dpr === lastDpr) return;
  lastWidth = width;
  lastDpr = dpr;
  const next = Math.round(computeZoom(width) * 1000) / 1000;
  const zoomChanged = next !== currentZoom;
  currentZoom = next;
  const value = String(currentZoom);
  document.documentElement.style.setProperty("zoom", value);
  document.documentElement.style.setProperty("--app-zoom", value);
  applyViewportTokens();
  window.dispatchEvent(new Event(APP_VIEWPORT_EVENT));
  // Code that measured the page on its own resize listener (charts, menus,
  // measured card heights) re-measures now, after the new zoom is in place,
  // instead of keeping sizes from the previous screen until the page is
  // reopened. Guarded by lastWidth above, so this can't loop.
  if (zoomChanged) window.dispatchEvent(new Event("resize"));
}

/** Re-check on a display change that may not fire `resize` promptly. */
function watchDisplayChanges(): void {
  // Device pixel ratio changes when the window moves to a screen with a
  // different Windows scaling; re-arm the query for the new ratio each time.
  const watchDpr = () => {
    const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    mq.addEventListener("change", () => {
      scheduleApplyZoom();
      watchDpr();
    }, { once: true });
  };
  watchDpr();
  window.visualViewport?.addEventListener("resize", scheduleApplyZoom);
  window.addEventListener("focus", scheduleApplyZoom);
  document.addEventListener("visibilitychange", scheduleApplyZoom);
  // Last resort for a move that fires nothing at all: a cheap width check.
  window.setInterval(() => {
    if (window.innerWidth !== lastWidth || (window.devicePixelRatio || 1) !== lastDpr) scheduleApplyZoom();
  }, 500);
}

let rafId: number | null = null;
function scheduleApplyZoom(): void {
  if (rafId !== null) return;
  rafId = requestAnimationFrame(() => {
    rafId = null;
    applyZoom();
  });
}

let initialized = false;

/** Call once at startup (main.tsx). */
export function initAutoZoom(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  applyZoom();
  window.addEventListener("resize", scheduleApplyZoom);
  watchDisplayChanges();
}
