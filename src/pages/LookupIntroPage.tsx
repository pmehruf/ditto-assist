/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  Sparkles,
  ChartColumnIncreasing,
  ClipboardCheck,
  Briefcase,
  Newspaper,
  Megaphone,
  ArrowUpRight,
  Gift,
  FolderOpen,
  ArrowLeftRight,
  BookOpen,
} from "lucide-react";
import { ProductAssistIcon } from "../components/icons";
import { PORTING_ASSIST_ENABLED } from "../constants/featureFlags";
import { QaPerformancePeek } from "../components/QaPerformancePeek";
import { DidYouKnowCard } from "../components/DidYouKnowCard";
import { HomeAnnouncementCard } from "../components/HomeAnnouncementCard";
import { AnnouncementCounterCard } from "../components/AnnouncementCounterCard";
import { AnnouncementStatModal } from "../components/AnnouncementStatModal";
import { useAppViewport } from "../hooks/useAppViewport";
import { QAAnnouncement } from "../types/announcements";
import { LoggedUser } from "../types/user";
import { TrainingHomePage } from "./TrainingHomePage";

type HomeTabId =
  | "lookup"
  | "product_assist"
  | "qa_dashboard"
  | "coverage_projection"
  | "specific_illness_check"
  | "porting_assist"
  | "advisory_zone"
  | "announcement_archive"
  | "product_playbook"
  | "my_activity";

interface LookupIntroPageProps {
  theme: "light" | "dark";
  currentUser: LoggedUser | null;
  setShowIntro: (value: boolean) => void;
  setActiveTab: (value: HomeTabId) => void;
  // True for a signed-in advisor whose Department/Role catalog names
  // resolve to "Advisory"/"Trainee Advisor" (see App.tsx's own comment
  // on this derivation). Renders TrainingHomePage instead of the usual
  // Workspace Tools dashboard below.
  showTrainingHome?: boolean;
  // Announcement carousel — the same shared state App.tsx already drives the
  // Declaration Assist page's carousel with (see HomeAnnouncementCard.tsx's
  // doc comment: one rotation timer in App.tsx, read by whichever page
  // currently renders an announcement card).
  activeAnnouncements: QAAnnouncement[];
  noticeIndex: number;
  setNoticeIndex: (updater: number | ((prev: number) => number)) => void;
  slideDirection: "right-to-left" | "left-to-right";
  setSlideDirection: (value: "right-to-left" | "left-to-right") => void;
  // The FULL (uncapped) announcement list — App.tsx's own `qaAnnouncements`
  // state — feeds the Announcement Counter card below QA Performance (see
  // that component's own doc comment for why it lives there now).
  allAnnouncements: QAAnnouncement[];
  // Same gate the sidebar uses (App.tsx's hasAccess) — Quick Actions should
  // only ever offer tools this advisor can actually open.
  hasAccess: (featureId: string, action: "Viewer" | "Editor") => boolean;
  // Expands the sidebar's own "Other Resources" disclosure (App.tsx's
  // showResourceLinks) — the Other Resources tile below has no page of its
  // own to navigate to (that list only ever lived in the sidebar), so its
  // CTA opens that same disclosure instead of calling setActiveTab.
  onOpenExternalResources: () => void;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** Every accent hex on this page was picked for the dark theme (mostly
 * Tailwind -400/-500 shades), which reads fine on a near-black card but
 * washes out against the light theme's white/60 cards — low contrast,
 * "blends into the card" instead of standing out. This maps each of those
 * accents to a darker (-700-ish) equivalent used ONLY in light theme;
 * dark theme always gets the original hex back unchanged. */
const ACCENT_LIGHT_MODE: Record<string, string> = {
  "#FACC15": "#B45309", // yellow-400 -> amber-700
  "#2DD4BF": "#0F766E", // teal-400 -> teal-700
  "#F87171": "#B91C1C", // red-400 -> red-700
  "#34D399": "#047857", // emerald-400 -> emerald-700
  "#0EA5E9": "#0369A1", // sky-500 -> sky-700
  "#22C55E": "#15803D", // green-500 -> green-700
  "#8B5CF6": "#6D28D9", // violet-500 -> violet-700
  "#F59E0B": "#B45309", // amber-500 -> amber-700
  "#EC4899": "#BE185D", // pink-500 -> pink-700
  "#64748B": "#334155", // slate-500 -> slate-700
  "#38BDF8": "#0369A1", // sky-400 -> sky-700
  "#FB923C": "#C2410C", // orange-400 -> orange-700
  "#FB7185": "#BE123C", // rose-400 -> rose-700
  "#14B8A6": "#0F766E", // teal-500 -> teal-700
  "#6366F1": "#4338CA", // indigo-500 -> indigo-700
  // Workspace Tools accents (7 Dec 2026 mockup).
  "#E0566A": "#BE123C",
  "#D9A520": "#A16207",
  "#1FB5C9": "#0E7490",
  "#2FB866": "#15803D",
  // Resource tiles (7 Dec 2026): muted, non-bright accents.
  "#8C7FD8": "#5B4BB7",
  "#C27BA0": "#9A3F72",
  "#5B8FCB": "#2F5F99",
  "#A0A45E": "#6A6E2C",
};
function lightSafe(hex: string, theme: "light" | "dark"): string {
  if (theme === "dark") return hex;
  return ACCENT_LIGHT_MODE[hex] ?? hex;
}

/**
 * A small uppercase-tracked label used above every section, so the page
 * reads as a set of clearly-titled modules rather than one continuous
 * surface.
 */
function SectionLabel({
  icon,
  text,
  hex,
  size = "md",
}: {
  icon: ReactNode;
  text: string;
  hex: string;
  /** "lg" gives Advisory Workspace (the primary section) a touch more
   * visual weight than the "md" secondary/supporting sections use — the
   * only difference between them is type size, never a heavier card
   * treatment, so the hierarchy stays legible without reading as heavy.
   * It also keeps a slightly higher minimum bottom margin than "md" on a
   * short viewport, so the primary section compresses less than
   * secondary/supporting ones as available height shrinks. */
  size?: "md" | "lg";
}) {
  return (
    <div className={`flex items-center gap-2 select-none ${size === "lg" ? "mb-[clamp(6px,1vh,12px)]" : "mb-[clamp(3px,0.7vh,12px)]"}`}>
      <span style={{ color: hex }}>{icon}</span>
      <span
        style={{ color: hex }}
        className={`font-mono uppercase tracking-[0.2em] font-bold ${size === "lg" ? "text-[13px]" : "text-[12px]"}`}
      >
        {text}
      </span>
    </div>
  );
}

interface QuickActionTile {
  id: string;
  featureId: string;
  title: string;
  tag: string;
  icon: ReactNode;
  hex: string;
  onOpen: () => void;
  /** Renders a "SOON" badge, dims the tile, and disables its click
   * behavior — for a tool that's visible (so advisors know it's coming) but
   * not yet launched. See renderTile below. */
  comingSoon?: boolean;
}

/**
 * Home page — the advisor's *workspace*, not a dashboard for any one
 * module. Left column reads top to bottom as two rows, matching the
 * hierarchy an advisor should read at a glance:
 *  1. WORKSPACE TOOLS — the primary Advisory Workspace tools (Declaration
 *     Assist, Product Assist, Cover Projection Assist, Specific Illness
 *     Assist) in one row of 4, all compact size (see renderTile's
 *     `compact` doc comment for why).
 *  2. DID YOU KNOW + QA PERFORMANCE STACK — a narrow 320px cell holding a
 *     live Health/Term FAQ feed (Did You Know — see DidYouKnowCard.tsx)
 *     next to a wider cell that stacks QA Performance, the Announcement
 *     Counter card, and the reference tiles (Plan References,
 *     Announcements, Other Resources — My Activity was dropped from this
 *     tile set by explicit request, though it's still reachable from the
 *     sidebar) as a 2-column grid at the bottom. CSS Grid
 *     stretch sizes the Did You Know cell to match the QA Performance
 *     cell's own natural stacked height with no JS measurement (explicit
 *     request; see this row's own JSX comment below). (QA Dashboard isn't
 *     a tile here — it's still fully reachable via the QA Performance
 *     card's "View QA Dashboard" link.)
 * The right column is the Announcements carousel (real, single-item
 * content with auto-rotation — see HomeAnnouncementCard.tsx) in its own
 * full-height column alongside the two rows above.
 * Genuinely responsive at every breakpoint (CSS Grid/Flex with real
 * breakpoints, independently reflowing) — see App.tsx's
 * #main-scrollable-body comment for the matching overflow change this
 * relies on. Below `lg` (1024px) the page is a simple stacked column; at
 * `lg` and up it becomes the two-column grid below (left 2/3 the three rows
 * above, right 1/3 Updates feed). This used to be a fixed-width "poster"
 * uniformly scaled to fit the viewport (see the removed ScaleToFit.tsx) —
 * replaced with real fluid layout because uniform scaling shrank
 * everything (text included) together as the left sidebar expanded,
 * instead of letting the grid reflow independently. The left column's
 * bottom and the Updates card's bottom still land on the same line at
 * `lg`+, now via `leftColRef`'s live height measurement alone (see below)
 * rather than a fixed authored height plus a shared scale factor.
 * The `activeTab === "lookup" && showIntro` condition and wrapping
 * `<motion.div key="intro">` deliberately stay in App.tsx (see
 * the AnimatePresence block in App.tsx for why — moving them here would break the
 * AnimatePresence exit animation).
 */
export function LookupIntroPage(props: LookupIntroPageProps) {
  // Trainee Advisors in Advisory bypass every tile/hook below — a plain welcome screen, nothing to
  // measure or fetch. Decided here, before the hook-using page mounts, so the Rules of Hooks hold.
  if (props.showTrainingHome) {
    return <TrainingHomePage theme={props.theme} firstName={props.currentUser?.name?.split(" ")[0]} />;
  }
  return <LookupIntroPageContent {...props} />;
}

function LookupIntroPageContent({
  theme,
  currentUser,
  setShowIntro,
  setActiveTab,
  activeAnnouncements,
  noticeIndex,
  setNoticeIndex,
  slideDirection,
  setSlideDirection,
  hasAccess,
  onOpenExternalResources,
  allAnnouncements,
}: LookupIntroPageProps) {
  const firstName = currentUser?.name?.split(" ")[0];

  // Which Announcement Counter stat's browse-list modal is open, if any —
  // see AnnouncementStatModal.tsx.
  const [openStat, setOpenStat] = useState<{ title: string; list: QAAnnouncement[] } | null>(null);

  // Gates the two-column grid below (`lg` and up) and the leftColRef
  // height-matching effect that keeps the right column's height in sync
  // with it — below `lg` the page is a simple stacked single column and
  // neither applies.
  const isDesktop = useAppViewport().width >= 1024;

  // Balanced framing on big windows: the dashboard keeps its natural height
  // and sits centred vertically; whatever height is left over is matched by
  // an equal inset on the left and right, so the margins look even on all
  // four sides. 0 on a laptop where the content already fills the height.
  const homeRef = useRef<HTMLDivElement>(null);
  const [sideInset, setSideInset] = useState(0);
  useEffect(() => {
    const el = homeRef.current;
    if (!el || !isDesktop) {
      setSideInset(0);
      return;
    }
    const measure = () => {
      const kids = Array.from(el.children) as HTMLElement[];
      const gap = parseFloat(getComputedStyle(el).rowGap) || 0;
      const content = kids.reduce((h, k) => h + k.offsetHeight, 0) + gap * Math.max(0, kids.length - 1);
      const spare = el.clientHeight - content;
      // Cap at 12% of the width per side so cards never get cramped.
      const next = Math.round(Math.max(0, Math.min(spare / 2, el.clientWidth * 0.12)));
      setSideInset((prev) => (Math.abs(prev - next) > 8 ? next : prev));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    for (const k of Array.from(el.children)) ro.observe(k as Element);
    return () => ro.disconnect();
  }, [isDesktop]);

  // LEFT COLUMN height, measured live — Workspace Tools (the merged tools
  // + former References grid) + the supporting row (QA Performance / Did
  // you know), all at their own natural content height. The Updates - Live
  // feed card's height is then set to this EXACT measured number, so its
  // bottom edge lands on the same line as the left column's bottom edge by
  // construction — not by hand-computed guesswork: the browser's own layout
  // of the left column is the source of truth, so this stays correct even
  // if tile labels wrap differently.
  const leftColRef = useRef<HTMLDivElement>(null);

  // QA PERFORMANCE COLUMN height (QA Performance + Announcement Counter +
  // the 4 reference tiles), measured the exact same way, applied to Did You
  // Know's wrapper — a SECOND, independent pairing of the same technique
  // used just above for the Updates card, not CSS Grid `items-stretch`.
  // Stretch was tried here first and looked right in isolation, but it's a
  // percentage-based mechanism: a stretched grid item only has a definite
  // height for CHILD percentage resolution once the row's own height is
  // already resolved, and grid resolves an auto-sized row's height from its
  // items' own CONTENT size first — which, for a `flex-1 min-h-0
  // overflow-y-auto` scroll region with no already-definite ancestor
  // height, falls back to the scrolling content's full natural size (flex's
  // `min-height: auto` default). Net effect: a long FAQ pair grew the card
  // (and, transitively, `leftColRef`'s measured total, and so the Updates
  // card too) instead of scrolling internally — the exact overflow this is
  // fixing. A JS-measured PIXEL height (like `announcementHeightPx` above)
  // has no such circularity — it's a real number, not a percentage — so
  // Did You Know's own `h-full` + internal scroll body (see
  // DidYouKnowCard.tsx) resolves against a genuine definite height and
  // contains any FAQ length without affecting this column's height at all.
  const qaColRef = useRef<HTMLDivElement>(null);

  // PRIMARY — the tools an advisor reaches for every day.
  const ADVISORY_WORKSPACE: QuickActionTile[] = [
    {
      id: "lookup",
      featureId: "lookup",
      title: "Declaration Assist",
      tag: "Intelligent mapping of medical condition - Declaration section",
      icon: <Sparkles className="w-[18px] h-[18px]" />,
      hex: "#E0566A",
      onOpen: () => setShowIntro(false),
    },
    {
      // Launched (2026-09) — moved up to 2nd position, right after
      // Declaration Assist, and no longer masked as "Coming Soon".
      id: "product_assist",
      featureId: "product_assist",
      title: "Product Assist",
      tag: "Workspace grounded intelligent insurance AI chat bot",
      icon: <ProductAssistIcon className="w-[18px] h-[18px]" />,
      hex: "#D9A520",
      onOpen: () => setActiveTab("product_assist"),
    },
    // Shown wherever Porting Assist ships (staging and production), same
    // switch as the sidebar entry. On production it starts hidden in Feature
    // Visibility, so advisors see the masked "Coming Soon" tile below.
    ...(PORTING_ASSIST_ENABLED
      ? [
          {
            id: "porting_assist",
            featureId: "porting_assist",
            title: "Porting Assist",
            tag: "Porting and continuity - PEDs, Cover changes, Member additions",
            icon: <ArrowLeftRight className="w-[18px] h-[18px]" />,
            hex: "#1FB5C9",
            onOpen: () => setActiveTab("porting_assist"),
          },
        ]
      : []),
    {
      id: "coverage_projection",
      featureId: "coverage_projection",
      title: "Cover Projection Assist",
      tag: "Sum Insured over the years - Base, bonus & restoration",
      icon: <ChartColumnIncreasing className="w-[18px] h-[18px]" />,
      hex: "#2FB866",
      onOpen: () => setActiveTab("coverage_projection"),
    },
  ];

  // Quality/reference tools, visited less often than the above — rendered
  // as their own 2-column grid below (see visibleQuality below), kept as its
  // own array here only for data organization. QA Dashboard is not a tile
  // here (it's still fully reachable — the QA Performance card in Quick
  // Peek below links straight to it via "View QA Dashboard").
  const QUALITY_REFERENCES: QuickActionTile[] = [
    // Playbook replaced the Payment Journey tile (7 Dec 2026, owner's
    // request); Payment Journey is still in the sidebar.
    {
      id: "product_playbook",
      featureId: "product_playbook",
      title: "Playbook",
      tag: "A mirror of the official Google Sheet, but better.",
      icon: <BookOpen className="w-[18px] h-[18px]" />,
      hex: "#8C7FD8",
      onOpen: () => setActiveTab("product_playbook"),
    },
    {
      id: "announcement_archive",
      featureId: "announcement_archive",
      title: "Announcements",
      tag: "Browse every posted update",
      icon: <Newspaper className="w-[18px] h-[18px]" />,
      hex: "#C27BA0",
      onOpen: () => setActiveTab("announcement_archive"),
    },
    // Moved here from the Workspace Tools row (Porting Assist took its place there).
    {
      id: "specific_illness_check",
      featureId: "specific_illness_check",
      title: "Specific Illness Assist",
      tag: "2-year waiting period lookup",
      icon: <ClipboardCheck className="w-[18px] h-[18px]" />,
      hex: "#5B8FCB",
      onOpen: () => setActiveTab("specific_illness_check"),
    },
    // My Activity removed from this Home dashboard tile set by explicit
    // request (2026-09) — it's still fully reachable from the sidebar's
    // Library group, just no longer duplicated here as its own tile.
  ];

  // Mirrors the sidebar's own "Other Resources" disclosure (App.tsx's
  // renderResourceLinksSection) — that link list has no page/tab of its
  // own, so this tile's onOpen opens the sidebar's disclosure directly
  // instead of calling setActiveTab, same as every other tile's onOpen
  // pattern. Readable by every signed-in user (same as the sidebar
  // original), so it's appended unconditionally below rather than filtered
  // by hasAccess like QUALITY_REFERENCES.
  const OTHER_RESOURCES_TILE: QuickActionTile = {
    id: "other_resources",
    featureId: "other_resources",
    title: "Other Resources",
    tag: "Access guides & useful links",
    icon: <FolderOpen className="w-[18px] h-[18px]" />,
    hex: "#A0A45E",
    onOpen: onOpenExternalResources,
  };

  // Every tile, Declaration Assist included, follows the exact same
  // permission check the sidebar uses, so Workspace Tools never offers a
  // tool this advisor couldn't otherwise reach. (Declaration Assist used to
  // be shown unconditionally as "the default tab", which leaked it to
  // members of a Group Access group that doesn't tick it — the sidebar hid
  // it but this tile still opened it.)
  // Porting Assist stays on the Home row as a masked "Coming Soon" tile for
  // anyone it is not yet visible to (owner hides it with the feature
  // visibility tool until launch, 7 Dec 2026); everyone else sees the real tile.
  const visibleAdvisory = ADVISORY_WORKSPACE.flatMap((mod) =>
    hasAccess(mod.featureId, "Viewer") ? [mod] : mod.featureId === "porting_assist" ? [{ ...mod, comingSoon: true }] : [],
  );
  const visibleQuality = [...QUALITY_REFERENCES.filter((mod) => hasAccess(mod.featureId, "Viewer")), OTHER_RESOURCES_TILE];

  /** Shared tile renderer for the Workspace Tools grid (icon box size,
   * padding, title weight all key off `compact`) — currently always
   * called with `compact: true` (see the grid render below), keeping this
   * section's authored height down so it doesn't push the supporting cards
   * further down the page than necessary. The non-compact path is left in
   * place for a future caller that wants the heavier look.
   *
   * Clicking a tile navigates straight to its page via `onOpen()` (removed
   * 2026-09, explicit request — this used to expand an inline "Quick
   * Guide" blurb + separate CTA button below the tile group instead of
   * navigating immediately; that accordion step is gone). */
  const renderTile = (mod: QuickActionTile, compact: boolean) => {
    const comingSoon = !!mod.comingSoon;
    const dark = theme === "dark";
    // Same colour for the icon and the border so each tile reads as one
    // colour family (owner, 7 Dec 2026). Both rows use the same treatment;
    // the resource tiles just use muted colours.
    const accent = lightSafe(mod.hex, theme);
    const sideAlpha = dark ? "4D" : "59";
    const sideHoverAlpha = dark ? "80" : "8C";
    const leftAlpha = dark ? "B3" : "D9";
    const tileStyle = comingSoon
      ? undefined
      : ({
          "--tile-b": `${accent}${sideAlpha}`,
          "--tile-bh": `${accent}${sideHoverAlpha}`,
          borderLeftColor: `${accent}${leftAlpha}`,
        } as CSSProperties);
    return (
      <button
        key={mod.id}
        type="button"
        disabled={comingSoon}
        aria-disabled={comingSoon}
        onClick={() => {
          if (comingSoon) return;
          mod.onOpen();
        }}
        title={comingSoon ? "A new tool is coming soon" : mod.title}
        style={tileStyle}
        // Rounded like the QA Dashboard score cards: a thin matte border
        // in the tile's accent colour with a 4px left edge that follows
        // the corner curve. Icon + heading share one row and the tagline
        // runs the tile's full width underneath (owner, 7 Dec 2026).
        className={`group relative flex flex-col text-left rounded-2xl border border-l-4 transition-all duration-200 min-w-0 ${
          compact ? "px-[clamp(10px,1.2vh,14px)] py-[clamp(8px,1.1vh,12px)]" : "p-[clamp(14px,1.8vh,20px)]"
        } ${
          comingSoon
            ? `cursor-not-allowed opacity-55 ${dark ? "bg-white/[0.02] border-white/[0.06]" : "bg-stone-100/60 border-stone-200"}`
            : `cursor-pointer hover:-translate-y-0.5 border-[color:var(--tile-b)] hover:border-[color:var(--tile-bh)] ${
                dark ? "bg-white/[0.03] hover:bg-white/[0.06]" : "bg-white/60 hover:bg-white hover:shadow-sm"
              }`
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 min-h-8">
          <div
            className={`rounded-lg border flex items-center justify-center shrink-0 transition-transform duration-200 ${comingSoon ? "" : "group-hover:scale-105"} ${
              compact ? "w-8 h-8" : "w-10 h-10"
            }`}
            style={
              comingSoon
                ? undefined
                : { backgroundColor: `${accent}1A`, borderColor: `${accent}4D`, color: accent }
            }
          >
            {comingSoon ? <Gift className={compact ? "w-4 h-4" : "w-[18px] h-[18px]"} /> : mod.icon}
          </div>
          <h3
            className={`min-w-0 font-black uppercase tracking-wide leading-tight ${compact ? "text-[12px]" : "text-[13px]"} ${
              dark ? "text-white" : "text-stone-900"
            }`}
          >
            {comingSoon ? "Coming Soon" : mod.title}
          </h3>
        </div>
        {/* Full tile width; room for two lines on every tile so the top
            and bottom rows come out the same height. */}
        <p
          className={`font-semibold leading-snug mt-1.5 min-h-[2.75em] ${compact ? "text-[11px]" : "text-[12px]"} ${
            dark ? "text-white/55" : "text-stone-500"
          }`}
        >
          {comingSoon ? "A new tool is on the way" : mod.tag}
        </p>
      </button>
    );
  };

  return (
    <>
    <div
        // Section rhythm scales with actual viewport HEIGHT (clamp on vh)
        // instead of a fixed px gap — a tall monitor gets the original
        // comfortable spacing, a shorter browser viewport (real monitor
        // height minus tab strip/bookmarks bar/app header) gets a
        // proportionally tighter one, so the page fits at 100% zoom without
        // relying on the user zooming out. Genuinely fluid at every
        // breakpoint now (no more fixed-width "poster" uniformly scaled to
        // fit — see this component's doc comment) — `max-w-[1900px]` just
        // keeps line/card widths from growing unreasonably wide on an
        // ultra-wide monitor, same cap at every size.
        // pb-6 (was a `clamp(4px,0.6vh,12px)` that bottomed out at a bare
        // 4px on a short viewport) — a plain fixed bottom margin per
        // explicit request, so the page's content never reads as pinned
        // edge-to-edge against the footer bar below it, regardless of how
        // tall the viewport is.
        ref={homeRef}
        style={sideInset ? { paddingLeft: sideInset, paddingRight: sideInset } : undefined}
        className={`w-full font-sans flex flex-col lg:justify-center-safe flex-1 min-h-0 gap-[clamp(10px,calc(3.5vh-16px),24px)] pb-[clamp(4px,calc(3vh-16px),24px)] ${
          theme === "dark" ? "text-[#FFFFFF]" : "text-stone-900"
        }`}
      >
        {/* WORKSPACE HEADER — full-width greeting, shared by both sections
            below rather than living inside either column. */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 shrink-0">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <div className="w-6 h-0.5 flex-shrink-0 self-center" style={{ backgroundColor: "var(--accent)" }} />
            <h1
              className={`font-black tracking-tight leading-[1.1] truncate ${theme === "dark" ? "text-white" : "text-stone-900"}`}
              style={{ fontSize: "clamp(20px, 2.4vw, 26px)" }}
            >
              {getGreeting()}{firstName ? `, ${firstName}` : ""}.
            </h1>
          </div>
        </div>

        {/* TWO MAIN SECTIONS — left (Workspace Tools, QA Performance,
            Announcement Counter, Did you know) and right (Updates - Live
            feed), side by side from `lg` up. Below `lg` they stack (left
            column's pieces, then Updates) — completely unaffected by
            anything below.
            Column ratio bumped from 2fr:1fr to 2.3fr:1fr (a modest ~3
            percentage-point shift) — by explicit request, Updates gives up
            a slice of its width to the left column, most of which reaches
            the Workspace Tools tiles below (see renderTile — wider tiles
            are what let a tagline fit without wrapping to a second line).
            `lg:items-start` — the left column sizes to its own natural
            content (Workspace Tools + the supporting row's own natural
            height) instead of being stretched to fill this row's full
            flex-1 height (the previous default `items-stretch` behavior).
            That stretch used to be load-bearing — the supporting row and
            its cards absorbed the extra space via `flex-1` so it wouldn't
            sit as dead space below the cards — but it's exactly what made
            the Announcement Counter card (and, transitively, Did you know,
            matched to a sibling cell's now-inflated height) read as
            oversized relative to its actual content (see the supporting
            row's own `lg:items-start` comment below for the matching fix
            one level down). The Updates card's height is still set to the
            left column's own measured total height (via `leftColRef`
            below) — so the two columns' bottoms land on exactly the same
            line, it's just that "the left column's height" now means its
            true natural content height, not an inflated stretched one. */}
        {/* Desktop (lg+): one 3-column grid.
              Row 1: Workspace Tools (cols 1–2) | Updates (col 3, rows 1–2).
              Row 2: Did You Know (col 1, rows 2–3) | QA Performance + Announcements (col 2).
              Row 3: resource tiles (cols 2–3), running under Updates.
            Did You Know and Updates take no height of their own (h-0 +
            min-h-full), so they always end exactly where their neighbours end.
            Below lg everything stacks in source order. */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.5fr)_minmax(0,1fr)] lg:content-start lg:items-start gap-[clamp(10px,calc(3.5vh-16px),24px)] flex-1 lg:flex-none min-h-0">
            {/* WORKSPACE TOOLS — row 1 only: the primary Advisory Workspace
                tools (Declaration Assist, Product Assist, Cover Projection
                Assist, Specific Illness Assist) — the
                former "References" tier (Plan References, Announcements,
                Other Resources) instead renders as a 2-column
                tile grid below QA Performance + the Announcement Counter
                card (explicit request; see the row below). Every tile still
                renders at the COMPACT size. Responsive: 1
                column on a phone-width viewport, 2 on a narrow tablet, 4
                side by side from lg up. */}
            {visibleAdvisory.length > 0 && (
              <div ref={leftColRef} className="shrink-0 min-w-0 lg:col-start-1 lg:col-span-2 lg:row-start-1">
                <SectionLabel icon={<Briefcase className="w-4 h-4" />} text="Workspace Tools" hex={lightSafe("#0EA5E9", theme)} size="lg" />
                <div className="grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-none lg:grid-flow-col lg:auto-cols-fr gap-[clamp(8px,1.2vh,12px)]">
                  {visibleAdvisory.map((mod) => renderTile(mod, true))}
                </div>
              </div>
            )}

            {/* DID YOU KNOW + QA PERFORMANCE STACK — Did You Know takes the
                fixed-320px narrow cell that the reference tiles used to
                occupy; QA Performance's column stacks THREE things — QA
                Performance, the Announcement Counter card, and the
                reference tiles themselves (Plan References, Announcements,
                Other Resources — My Activity was dropped
                from this set by explicit request) as a 2-column grid at the
                bottom. Did You Know's height is set to `qaColHeightPx` — a
                JS measurement of this row's right cell (via `qaColRef`
                below), NOT CSS Grid stretch (tried first; see
                `qaColHeightPx`'s own doc comment above for why that broke
                — a fixed, definite pixel height was the actual fix, same
                technique `announcementHeightPx` already uses for the
                Updates card). Below `lg` the measurement resets to null and
                everything renders at natural height, stacked. */}
              {/* LEFT — Did You Know. Fixed to `qaColHeightPx` (see above) —
                  a genuine, definite pixel height, so its own `h-full` +
                  internal `flex-1 min-h-0 overflow-y-auto` body (see
                  DidYouKnowCard.tsx) can actually resolve against it: a long
                  FAQ pair scrolls internally instead of growing the card
                  (and, transitively, `leftColRef`'s measured total and the
                  Updates card past the viewport — the overflow bug this
                  fixes). The card's overall height still fills the space
                  next to QA Performance + Announcement Counter + the tiles
                  below them, right down to their shared bottom line. */}
              {/* Height comes from CSS, not a JS measurement (6 Dec 2026): h-0 +
                  min-h-full makes this cell add nothing to the row's height
                  but fill whatever the QA column next to it sets, so it can
                  never keep a stale size after a screen/zoom change. */}
              <div className="min-w-0 lg:col-start-1 lg:row-start-2 lg:row-span-2 lg:h-0 lg:min-h-full lg:flex lg:flex-col lg:[&>*]:flex-1 lg:[&>*]:min-h-0">
                <DidYouKnowCard theme={theme} />
              </div>
              {/* RIGHT — QA Performance, Announcement Counter, then the 4
                  reference tiles as a 2-column grid — `ref={qaColRef}` is what
                  Did You Know's height above is measured from. All three
                  stay `shrink-0` at their own natural height — including
                  the tile grid now (previously force-fit to a fixed
                  `clamp(160px,20vh,220px)`, a leftover from when Did You
                  Know itself used to be capped at that height; the tiles'
                  actual content is much shorter, so that fixed height just
                  stretched each tile row and read as mostly-empty cards —
                  see AnnouncementCounterCard's own comment for where that
                  freed space went instead). Two tiles side by side still
                  automatically equal QA Performance's own width, since both
                  share this same column — no separate width matching
                  needed. */}
              {/* Cards keep their natural height (owner, 7 Dec 2026: stretched cards
                  looked awkward). Wide screens give the spare width to Did You Know. */}
              <div ref={qaColRef} className="min-w-0 flex flex-col gap-[clamp(10px,calc(3.5vh-16px),24px)] lg:col-start-2 lg:row-start-2">
                <div className="shrink-0">
                  <QaPerformancePeek
                    theme={theme}
                    userEmail={currentUser?.email || ""}
                    onOpenQaDashboard={() => setActiveTab("qa_dashboard")}
                  />
                </div>
                <div className="shrink-0">
                  <AnnouncementCounterCard theme={theme} allAnnouncements={allAnnouncements} onOpenStat={(title, list) => setOpenStat({ title, list })} />
                </div>
                {/* An odd last tile spans both columns so the 2-column
                    grid never leaves an empty cell. */}
              </div>
              {/* Resource tiles: one row under QA Performance and Updates. */}
              <div className="shrink-0 min-w-0 grid grid-cols-2 gap-[clamp(6px,1vh,10px)] [&>*:last-child:nth-child(odd)]:col-span-2 lg:col-start-2 lg:col-span-2 lg:row-start-3 lg:grid-cols-none lg:grid-flow-col lg:auto-cols-fr lg:[&>*:last-child:nth-child(odd)]:col-span-1">
                {visibleQuality.map((mod) => renderTile(mod, true))}
              </div>

          {/* RIGHT — 1/3: "Updates - Live feed" label (same level/row as
              "Workspace Tools" on the left — both are the first thing in
              their column) sitting OUTSIDE the Announcement card, then the
              card itself below it. Below `lg`, natural height throughout.
              At `lg`+, `announcementHeightPx` (the left column's own
              measured total height) is applied to THIS OUTER wrapper —
              the label is `shrink-0` and the card wrapper is `flex-1
              min-h-0`, so the card automatically absorbs "measured total
              minus the label and gap" with no separate calculation, and
              still lands its bottom edge exactly on the left column's. */}
          {/* Same CSS-only height as Did You Know: ends exactly where the left
              column ends, with no JS measurement to go stale. */}
          <div className="min-w-0 min-h-0 flex flex-col gap-[clamp(6px,1vh,12px)] lg:col-start-3 lg:row-start-1 lg:row-span-2 lg:h-0 lg:min-h-full">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 select-none min-w-0">
                {/* Aqua blue (#0EA5E9), same hex SectionLabel uses for
                    "Workspace Tools" above — this label sits at the same
                    row/level as that one in the mirrored right column, so
                    it now matches it exactly instead of standing out in
                    the rose/pink this used to be. */}
                <Megaphone className="w-4 h-4" style={{ color: lightSafe("#0EA5E9", theme) }} />
                <span
                  className="font-mono uppercase tracking-[0.2em] font-bold text-[13px] truncate"
                  style={{ color: lightSafe("#0EA5E9", theme) }}
                >
                  Updates - Live feed
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab("announcement_archive")}
                className={`flex items-center gap-0.5 text-[12px] font-bold uppercase tracking-wide cursor-pointer transition-colors shrink-0 ${
                  theme === "dark" ? "text-stone-400 hover:text-white" : "text-stone-500 hover:text-stone-800"
                }`}
              >
                View all
                <ArrowUpRight className="w-3 h-3" />
              </button>
            </div>
            {/* Below the desktop breakpoint there's no measured height to
                bound the card, so cap it to the viewport (shared .vp-panel
                rule) and let the card's own body scroll a long
                announcement instead of growing. */}
            <div className={`min-w-0 flex-1 min-h-0 [&>*]:h-full ${isDesktop ? "" : "vp-panel flex flex-col [&>*]:min-h-0"}`}>
              <HomeAnnouncementCard
                theme={theme}
                activeAnnouncements={activeAnnouncements}
                noticeIndex={noticeIndex}
                setNoticeIndex={setNoticeIndex}
                slideDirection={slideDirection}
                setSlideDirection={setSlideDirection}
              />
            </div>
          </div>
        </div>
      </div>
      {openStat && <AnnouncementStatModal theme={theme} title={openStat.title} announcements={openStat.list} onClose={() => setOpenStat(null)} />}
    </>
  );
}
