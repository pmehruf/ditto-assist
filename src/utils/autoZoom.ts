/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * App-wide proportional scaling, based on the BROWSER WINDOW width (not the
 * monitor model), so the same window size looks the same on any screen.
 *
 * Owner decision 6 Dec 2026: laptop and monitor must show the same layout,
 * like production did. Up to 1536px wide the app renders at 100%. Wider
 * windows enlarge the whole page in proportion (window / 1536), capped at
 * 135%, so a 2560px window on a 27" monitor lays out like a ~1900px one,
 * just bigger. Nothing ever shrinks below 100%.
 *
 * CSS `zoom` is set on <html>. Media queries ignore that zoom, so the
 * breakpoint variants (xs..3xl in index.css) read <html data-vp>, which
 * lists the breakpoints reached by the ZOOMED width. Anything that mixes
 * screen pixels (getBoundingClientRect, innerHeight) with CSS pixels divides
 * by getAppZoom(); vh lengths divide by var(--app-zoom).
 */

const BASE_WIDTH = 1536;
const ZOOM_CAP = 1.35;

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

function applyZoom(): void {
  // CSS zoom on <html> does not change window.innerWidth, so this can't loop.
  currentZoom = Math.round(computeZoom(window.innerWidth) * 1000) / 1000;
  const value = String(currentZoom);
  document.documentElement.style.setProperty("zoom", value);
  document.documentElement.style.setProperty("--app-zoom", value);
  applyViewportTokens();
  window.dispatchEvent(new Event(APP_VIEWPORT_EVENT));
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
}
