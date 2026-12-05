/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * App-wide auto-scale for large/wide monitors.
 *
 * Browsers never expose the physical size of a display, only CSS
 * pixels — so the exact same layout that reads correctly on a 15"
 * laptop renders physically smaller on a 27"+ monitor at the same CSS
 * pixel width. There's no reliable way to detect physical screen size
 * (devicePixelRatio reflects the OS's chosen scaling factor, not
 * inches), so this uses the display's own CSS-pixel width
 * (`window.screen.width` — the monitor's resolution as the OS already
 * reports it after accounting for the user's display-scaling setting,
 * NOT the browser window's current size) as a practical proxy instead.
 * Imperfect — two different 27" monitors at different resolutions/OS
 * scaling settings won't get identical treatment — but it's exactly
 * what a person manually setting browser zoom to ~125% on a big
 * monitor is already doing, just automatic and monitor-driven rather
 * than window-size-driven.
 *
 * Deliberately keyed off `screen.width`, not `window.innerWidth`:
 * innerWidth reflects the CURRENTLY APPLIED zoom (same as real browser
 * zoom does), so computing this scale factor from innerWidth would
 * create a feedback loop — apply zoom, innerWidth shrinks, recompute a
 * smaller zoom from that, innerWidth grows back, reapply a larger
 * zoom... `screen.width` is a monitor property; it does not change
 * when this script sets `zoom`, so there is no loop.
 *
 * Calibrated against a real 15" laptop (~1536px effective width) vs. a
 * real 27" monitor (~2000px effective width) that needed ~125% browser
 * zoom to visually match it. Below the laptop width, zoom stays 1
 * (unchanged). Ramps linearly from there, capped at 1.35 so an
 * ultra-wide/4K monitor doesn't run away to an absurd scale.
 *
 * `zoom` (not `transform: scale`) is used deliberately: it takes part
 * in normal layout (the zoomed page simply has more or fewer CSS pixels
 * of room), much like native browser zoom. Unlike browser zoom, though,
 * it does NOT change window.innerWidth or what media queries see — hence
 * the `data-vp` breakpoint tokens described below.
 *
 * One thing it does NOT do automatically, though: `vh`/`vw` units (and
 * therefore Tailwind's `h-screen`) stay pinned to the real, physical
 * viewport size — CSS `zoom` inflates the rendered pixel size of
 * everything in its subtree, `vh` included, but it does not shrink the
 * *number* of vh units the viewport reports. So a `height: 100vh` box
 * still computes to "the full viewport height," and then that whole box
 * gets rendered `zoom`x bigger on screen — at zoom 1.35 a box sized to
 * exactly fill the screen at 1x now paints 35% taller than the screen,
 * pushing anything pinned below it (this app's footer bar) off-screen.
 * `--app-zoom` is set here specifically so `h-screen`/`max-h-screen`
 * usages in the app shell (App.tsx) can counteract this — sizing
 * themselves to `100vh / zoom` instead, so after the zoom scale-up they
 * land back on exactly the physical viewport height, the same as they
 * would with no zoom applied at all.
 *
 * GLOBAL_DENSITY_SCALE (0.8, set 5 Dec 2026): the owner compared every
 * main page on a 1920x1080 laptop (Windows' default 125% display scaling,
 * so ~1536px effective width) at 100% vs 80% browser zoom and asked for
 * the 80% look to be the app's standard at 100%. So the whole curve is
 * multiplied by 0.8: a laptop renders at 0.8, and a big monitor keeps the
 * same size relative to the laptop as before (1.25 -> 1.0).
 *
 * History: an earlier 0.85 version of this was reverted because, on its
 * own, it only shrank things — CSS `zoom` does NOT change what media
 * queries, `vw`/`vh` or window.innerWidth see, so layouts kept picking
 * their "small screen" arrangement and just got smaller. Real browser
 * zoom also gives the page more room, which is what makes 80% look clean.
 * This version does both:
 *   - `data-vp` on <html> lists the breakpoints the ZOOMED viewport has
 *     reached ("xs sm md lg xl 2xl 3xl", plus "short" when its height is
 *     under 800px). index.css redefines Tailwind's sm/md/lg/xl/2xl
 *     variants (and the app's own xs/3xl/short) to read this instead of
 *     a media query, so layouts switch exactly as they would under real
 *     browser zoom.
 *   - `vw`/`vh` lengths in the app are written as `calc(Nvw/var(--app-zoom,1))`
 *     so they cover the same share of the screen at any zoom.
 * Phones/tablets (screen narrower than 1024px) are left at 1.
 *
 * Breakpoint widths below must match Tailwind's defaults (40rem, 48rem,
 * …) and the @custom-variant block in index.css.
 */

const LAPTOP_REFERENCE_WIDTH = 1536;
const MONITOR_REFERENCE_WIDTH = 2000;
const MONITOR_REFERENCE_ZOOM = 1.25;
const ZOOM_CAP = 1.35;
const GLOBAL_DENSITY_SCALE = 0.8;
/** Below this screen width (phones, small tablets) no density scaling. */
const MIN_DESKTOP_SCREEN_WIDTH = 1024;

const SLOPE = (MONITOR_REFERENCE_ZOOM - 1) / (MONITOR_REFERENCE_WIDTH - LAPTOP_REFERENCE_WIDTH);

function computeZoom(screenWidth: number): number {
  const raw = !screenWidth || screenWidth <= LAPTOP_REFERENCE_WIDTH
    ? 1
    : 1 + (screenWidth - LAPTOP_REFERENCE_WIDTH) * SLOPE;
  const density = screenWidth && screenWidth < MIN_DESKTOP_SCREEN_WIDTH ? 1 : GLOBAL_DENSITY_SCALE;
  return Math.min(raw, ZOOM_CAP) * density;
}

/** Same widths as Tailwind's default breakpoints, plus the app's own xs/3xl. */
const BREAKPOINTS: ReadonlyArray<[string, number]> = [
  ["xs", 480],
  ["sm", 640],
  ["md", 768],
  ["lg", 1024],
  ["xl", 1280],
  ["2xl", 1536],
  ["3xl", 1800],
];
/** Used by the `short:` variant — the old [@media(max-height:799px)] rule. */
const SHORT_MAX_HEIGHT = 799;

let currentZoom = 1;

/** The zoom factor currently applied to <html> (1 when none). */
export function getAppZoom(): number {
  return currentZoom;
}

/** The viewport size as the app's layout sees it after zoom — the same
 * numbers real browser zoom would give window.innerWidth/innerHeight. Use
 * this (not window.innerWidth) for any layout decision made in JS. */
export function getAppViewport(): { width: number; height: number } {
  if (typeof window === "undefined") return { width: 0, height: 0 };
  return { width: window.innerWidth / currentZoom, height: window.innerHeight / currentZoom };
}

/** Fired on window whenever the zoom or the zoomed viewport size changes. */
export const APP_VIEWPORT_EVENT = "app-viewport-change";

function applyViewportTokens(): void {
  const { width, height } = getAppViewport();
  const tokens = BREAKPOINTS.filter(([, min]) => width >= min).map(([name]) => name);
  if (height <= SHORT_MAX_HEIGHT) tokens.push("short");
  const value = tokens.join(" ");
  if (document.documentElement.getAttribute("data-vp") !== value) {
    document.documentElement.setAttribute("data-vp", value);
  }
}

function applyZoom(): void {
  const zoom = computeZoom(window.screen?.width || 0);
  // Round to 3 decimal places — plenty of precision for a smooth-
  // looking scale, avoids writing a needlessly long float to the DOM.
  currentZoom = Math.round(zoom * 1000) / 1000;
  const rounded = String(currentZoom);
  document.documentElement.style.setProperty("zoom", rounded);
  // See this file's doc comment: lets App.tsx's h-screen/max-h-screen
  // shell containers divide themselves back down to the real viewport
  // height, counteracting zoom's own inflation of a 100vh box.
  document.documentElement.style.setProperty("--app-zoom", rounded);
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

/** Call once, at app startup (see main.tsx). Safe to call more than
 * once — later calls are no-ops. Re-checks on window resize (the
 * closest available signal for "the window moved to a different
 * monitor" — there's no direct browser event for that). */
export function initAutoZoom(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  applyZoom();
  window.addEventListener("resize", scheduleApplyZoom);
}
