/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState, type CSSProperties } from "react";
import { Star, ArrowUpRight, TrendingUp, TrendingDown, Clock, CalendarRange } from "lucide-react";
import { useAppViewport } from "../hooks/useAppViewport";
import { qaMonthDates, qaMonthOf } from "../utils/qaCycle";

interface QaPerformancePeekProps {
  theme: "light" | "dark";
  userEmail: string;
  onOpenQaDashboard: () => void;
}

/** Relative-time formatter for the "Last updated" label — same style as the
 * one Recent Searches uses elsewhere on the Workspace, so "3h ago" reads
 * consistently across the page. */
function formatRelativeTime(d: Date): string {
  const diffMs = Date.now() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return "yesterday";
  if (diffDay < 7) return `${diffDay}d ago`;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}
/** Same three-param contract every other QA endpoint call in this app uses
 * (checkedFrom/checkedTo/tillDate). `monthsAgo` picks the QA month - 0 = the
 * QA month today falls in (qaMonthOf: the 26th onwards counts towards next
 * month in the 26th-25th cycle), 1 = the one before, for the trend
 * comparison. The dates come from the shared QA cycle rules in
 * utils/qaCycle.ts, so they match the Quality dashboard's Month selector. */
function monthRange(monthsAgo: number): { checkedFrom: string; checkedTo: string; tillDate: string } {
  const current = qaMonthOf();
  const target = new Date(current.year, current.monthIndex0 - monthsAgo, 1);
  return qaMonthDates(target.getFullYear(), target.getMonth());
}

/** "Nov 26 to Dec 25" - the QA month the card's scores cover. */
function evaluationPeriodLabel(): string {
  const { checkedFrom, checkedTo } = monthRange(0);
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return `${new Date(y, m - 1, d).toLocaleString("en-US", { month: "short" })} ${d}`;
  };
  return `${fmt(checkedFrom)} to ${fmt(checkedTo)}`;
}

function avgOf(a: number | null, b: number | null): number | null {
  const vals = [a, b].filter((v): v is number => v !== null);
  if (vals.length === 0) return null;
  return Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 100) / 100;
}

/** Rating tier — deliberately no strong reds anywhere on the Workspace;
 * detailed red-flagging stays inside the full QA Dashboard.
 * All 5 tier colors were picked for the dark card and read too pale on the
 * light theme's white/60 card, so `theme` picks a darker equivalent for
 * the badge/number text in light mode only — `subtle` (the badge chip's
 * background tint) stays the same either way since a soft tint doesn't
 * have the same legibility problem a foreground color does. */
function tierFor(score: number | null, theme: "light" | "dark"): { label: string; color: string; subtle: string } {
  const dark = theme === "dark";
  if (score === null) return { label: "No Data", color: dark ? "#94A3B8" : "#475569", subtle: "rgba(148,163,184,0.12)" };
  if (score >= 4.5) return { label: "Outstanding", color: dark ? "#22D3EE" : "#0E7490", subtle: "rgba(34,211,238,0.12)" };
  if (score >= 4.0) return { label: "Excellent", color: dark ? "#3B82F6" : "#1D4ED8", subtle: "rgba(59,130,246,0.12)" };
  if (score >= 3.5) return { label: "Strong", color: dark ? "#D1A34A" : "#82652E", subtle: "rgba(209,163,74,0.14)" };
  if (score >= 3.0) return { label: "Improving", color: dark ? "#F0954D" : "#955C30", subtle: "rgba(240,149,77,0.14)" };
  return { label: "Needs Attention", color: dark ? "#EA8A5A" : "#915638", subtle: "rgba(234,138,90,0.14)" };
}

/** Fractional 5-star rating — a muted background row of 5 filled stars with
 * a full-color copy clipped to `score/5` width on top, so partial stars
 * (e.g. 4.3) render as an accurately partial star, not a rounded whole one.
 * Both rows are given the SAME explicit pixel width (`shrink-0` on the row
 * and every star) rather than letting the clipped copy's width come from
 * its `${pct}%` container — flexbox otherwise treats that percentage as a
 * target to shrink the 5 stars into (all 5 rendered smaller, not 4½ shown
 * full-size and the rest cut off), so the two rows drift out of alignment
 * and read as 6+ stars instead of a clean partial 5th star. */
function StarRating({ score, size = 15, color }: { score: number | null; size?: number; color: string }) {
  const pct = score === null ? 0 : Math.max(0, Math.min(1, score / 5)) * 100;
  const GAP = 1;
  const rowWidth = size * 5 + GAP * 4;
  const stars = (fill: string) => (
    <span className="flex shrink-0" style={{ gap: GAP, width: rowWidth }}>
      {[0, 1, 2, 3, 4].map((i) => (
        <Star key={i} width={size} height={size} fill={fill} stroke="none" className="shrink-0" />
      ))}
    </span>
  );
  return (
    <span className="relative inline-flex shrink-0" style={{ lineHeight: 0, width: rowWidth }}>
      {stars("#CBD5E1")}
      <span className="absolute inset-0 overflow-hidden" style={{ width: `${pct}%` }}>
        {stars(color)}
      </span>
    </span>
  );
}

type WidgetState =
  | { kind: "loading" }
  | {
      kind: "own" | "team";
      scopeLabel: string;
      consolidated: number | null;
      lead: number | null;
      payments: number | null;
      leadCount: number;
      paymentsCount: number;
      chat: number | null;
      chatCount: number;
      call: number | null;
      callCount: number;
      prevConsolidated: number | null;
    }
  | { kind: "unavailable" };

interface AdvisorSummaryRow {
  tactId: string;
  name: string;
  leadScoreAvg: number | null;
  leadScoreInstances: number;
  paymentsAvg: number | null;
  paymentsInstances: number;
  chatAvg: number | null;
  chatInstances: number;
  callAvg: number | null;
  callInstances: number;
}

interface AggregateResult {
  lead: number | null;
  payments: number | null;
  leadCount: number;
  paymentsCount: number;
  chat: number | null;
  chatCount: number;
  call: number | null;
  callCount: number;
}

async function fetchTeamAggregate(
  qs: string
): Promise<(AggregateResult & { scopeLabel: string }) | "forbidden" | null> {
  const res = await fetch(`/api/qa-dashboard/summary?${qs}`);
  const body = await res.json();
  if (!res.ok) return null;
  if (body.error === "FORBIDDEN") return "forbidden";
  if (body.error) return null;
  const advisors: AdvisorSummaryRow[] = body.advisors || [];
  const avg = (vals: number[]) => (vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : null);
  // Evaluation counts are summed only over the advisors that actually fed
  // that metric's average, so "N evaluations" always matches the
  // population the score above it describes — not a total that includes
  // advisors with no score. Each metric is filtered independently since an
  // advisor can have, say, a Lead score but no Chat/Call evaluations yet.
  const contributorsFor = (key: keyof AdvisorSummaryRow) => advisors.filter((a) => a[key] !== null);
  const leadContributors = contributorsFor("leadScoreAvg");
  const paymentsContributors = contributorsFor("paymentsAvg");
  const chatContributors = contributorsFor("chatAvg");
  const callContributors = contributorsFor("callAvg");
  return {
    scopeLabel: body.isAdmin ? "Company-Wide" : "Your Team",
    lead: avg(leadContributors.map((a) => a.leadScoreAvg).filter((v): v is number => v !== null)),
    payments: avg(paymentsContributors.map((a) => a.paymentsAvg).filter((v): v is number => v !== null)),
    leadCount: leadContributors.reduce((sum, a) => sum + (a.leadScoreInstances || 0), 0),
    paymentsCount: paymentsContributors.reduce((sum, a) => sum + (a.paymentsInstances || 0), 0),
    chat: avg(chatContributors.map((a) => a.chatAvg).filter((v): v is number => v !== null)),
    chatCount: chatContributors.reduce((sum, a) => sum + (a.chatInstances || 0), 0),
    call: avg(callContributors.map((a) => a.callAvg).filter((v): v is number => v !== null)),
    callCount: callContributors.reduce((sum, a) => sum + (a.callInstances || 0), 0),
  };
}

async function fetchOwnAggregate(qs: string): Promise<AggregateResult | null> {
  const res = await fetch(`/api/qa-dashboard/dashboard?${qs}`);
  const body = await res.json();
  if (!res.ok || !body.metrics) return null;
  return {
    lead: body.metrics.leadScore?.average ?? null,
    payments: body.metrics.loPayments?.average ?? null,
    leadCount: body.metrics.leadScore?.numberOfLeads ?? 0,
    paymentsCount: body.metrics.loPayments?.instances ?? 0,
    chat: body.metrics.loChats?.average ?? null,
    chatCount: body.metrics.loChats?.instances ?? 0,
    call: body.metrics.loCalls?.average ?? null,
    callCount: body.metrics.loCalls?.instances ?? 0,
  };
}

/** Fallback for a caller with no QA Dashboard role AND no advisor record of
 * their own — hits the aggregate-only /company-summary route (see its doc
 * comment on the server) instead of leaving them with an empty widget. This
 * never grants access to the real QA Dashboard page itself: it's a
 * different, narrower endpoint that only ever returns 8 numbers. */
async function fetchCompanyWideAggregate(qs: string): Promise<AggregateResult | null> {
  const res = await fetch(`/api/qa-dashboard/company-summary?${qs}`);
  const body = await res.json();
  if (!res.ok || body.error) return null;
  return {
    lead: body.lead ?? null,
    payments: body.payments ?? null,
    leadCount: body.leadCount ?? 0,
    paymentsCount: body.paymentsCount ?? 0,
    chat: body.chat ?? null,
    chatCount: body.chatCount ?? 0,
    call: body.call ?? null,
    callCount: body.callCount ?? 0,
  };
}

/**
 * "QA Performance Peek" — a premium, glanceable rating widget, deliberately
 * NOT a miniature QA Dashboard (no tables, no dense stats, no red). Role-
 * scoped the same way the full QA Dashboard is: an Advisor sees their own
 * Consolidated/Lead/Payments scores, a Guide/Mentor sees their team's, an
 * Admin sees the company-wide numbers — same summary/dashboard endpoints,
 * same FORBIDDEN-in-200-body role signal QaScoreWidget originally used,
 * just queried over the current calendar month (twice — this month and last
 * month) so a trend delta can be shown. A 4th case: someone with NO QA
 * Dashboard role and no advisor record of their own still sees the same
 * company-wide number an Admin would (via the separate, aggregate-only
 * /company-summary endpoint — see fetchCompanyWideAggregate) instead of an
 * empty widget, even though the real QA Dashboard page stays off-limits to
 * them; "glanceable for everyone" and "gated for the full dashboard" are
 * deliberately different bars here.
 * "Consolidated Score" = the average of Lead QA and Payments QA — there's
 * no other composite score defined anywhere in the QA data model, and
 * averaging the two is the simplest, most explainable definition of "one
 * hero number" for a widget that's explicitly not meant to be analyzed.
 */
export function QaPerformancePeek({ theme, userEmail, onOpenQaDashboard }: QaPerformancePeekProps) {
  const [state, setState] = useState<WidgetState>({ kind: "loading" });
  // Content grows with the window's height (1x up to a 760px-tall window,
  // growing to 1.5x by 1000px) so the card takes up the spare height instead of leaving
  // an empty band under the Home grid. Sizes below are written as
  // calc(<laptop px> * var(--qs)).
  const { height: vpH } = useAppViewport();
  const qs = Math.round(Math.min(1.5, Math.max(1, 1 + ((vpH - 760) / 240) * 0.5)) * 100) / 100;
  const period = evaluationPeriodLabel();

  useEffect(() => {
    if (!userEmail) {
      setState({ kind: "unavailable" });
      return;
    }
    let cancelled = false;

    (async () => {
      try {
        const thisMonth = monthRange(0);
        const lastMonth = monthRange(1);
        const qsThis = new URLSearchParams(thisMonth).toString();
        const qsLast = new URLSearchParams(lastMonth).toString();

        const teamThis = await fetchTeamAggregate(qsThis);
        if (cancelled) return;

        if (teamThis === "forbidden") {
          // Plain Advisor — own-record endpoint.
          const ownThis = await fetchOwnAggregate(qsThis);
          if (cancelled) return;
          if (ownThis) {
            const ownLast = await fetchOwnAggregate(qsLast);
            if (cancelled) return;
            setState({
              kind: "own",
              scopeLabel: "Your Score",
              consolidated: avgOf(ownThis.lead, ownThis.payments),
              lead: ownThis.lead,
              payments: ownThis.payments,
              leadCount: ownThis.leadCount,
              paymentsCount: ownThis.paymentsCount,
              chat: ownThis.chat,
              chatCount: ownThis.chatCount,
              call: ownThis.call,
              callCount: ownThis.callCount,
              prevConsolidated: ownLast ? avgOf(ownLast.lead, ownLast.payments) : null,
            });
            return;
          }

          // No QA Dashboard role (not Admin/Guide/Mentor) AND no advisor
          // record of their own — e.g. a General-tier user with no QA
          // identity at all. Rather than an empty "not tracked" widget,
          // show the same company-wide number an Admin sees (via the
          // aggregate-only endpoint above); this does NOT unlock the real
          // QA Dashboard page, which still requires an assigned role.
          const companyThis = await fetchCompanyWideAggregate(qsThis);
          if (cancelled) return;
          if (!companyThis) {
            setState({ kind: "unavailable" });
            return;
          }
          const companyLast = await fetchCompanyWideAggregate(qsLast);
          if (cancelled) return;
          setState({
            kind: "team",
            scopeLabel: "Company-Wide",
            consolidated: avgOf(companyThis.lead, companyThis.payments),
            lead: companyThis.lead,
            payments: companyThis.payments,
            leadCount: companyThis.leadCount,
            paymentsCount: companyThis.paymentsCount,
            chat: companyThis.chat,
            chatCount: companyThis.chatCount,
            call: companyThis.call,
            callCount: companyThis.callCount,
            prevConsolidated: companyLast ? avgOf(companyLast.lead, companyLast.payments) : null,
          });
          return;
        }

        if (teamThis === null) {
          setState({ kind: "unavailable" });
          return;
        }

        const teamLast = await fetchTeamAggregate(qsLast);
        if (cancelled) return;
        setState({
          kind: "team",
          scopeLabel: teamThis.scopeLabel,
          consolidated: avgOf(teamThis.lead, teamThis.payments),
          lead: teamThis.lead,
          payments: teamThis.payments,
          leadCount: teamThis.leadCount,
          paymentsCount: teamThis.paymentsCount,
          chat: teamThis.chat,
          chatCount: teamThis.chatCount,
          call: teamThis.call,
          callCount: teamThis.callCount,
          prevConsolidated: teamLast && teamLast !== "forbidden" ? avgOf(teamLast.lead, teamLast.payments) : null,
        });
      } catch (err) {
        console.error("Failed to load QA Performance Peek:", err);
        if (!cancelled) setState({ kind: "unavailable" });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userEmail]);

  // Separate, independent fetch — real trigger history for processRawDump
  // (Phase1_DataEngine.gs) via the Apps Script Executions API, not derived
  // from the scoring data above. `undefined` = still loading, `null` =
  // fetched but unavailable (e.g. the stored grant predates the
  // script.processes scope) — both render as no label, only a real
  // Date shows one, so a failed/unavailable lookup never claims a false
  // "just now".
  const [lastRunAt, setLastRunAt] = useState<Date | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/qa-dashboard/last-processed")
      .then((res) => (res.ok ? res.json() : { lastRunAt: null }))
      .then((body) => {
        if (cancelled) return;
        setLastRunAt(body.lastRunAt ? new Date(body.lastRunAt) : null);
      })
      .catch((err) => {
        console.error("Failed to load QA data's last-processed time:", err);
        if (!cancelled) setLastRunAt(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // This card is used exclusively by the Home dashboard (LookupIntroPage.tsx)
  // — sized to its own natural content height at every breakpoint now (the
  // old fixed `lg:h-[380px]`, authored purely to support ScaleToFit's
  // poster-scaling alignment trick, is gone along with that mechanism — see
  // LookupIntroPage.tsx's leftColRef height-matching effect, which now
  // measures this card's real height directly instead of relying on an
  // arbitrary constant). Vertical padding still uses clamp(floor, Xvh,
  // ceiling) so the card compresses gracefully on a short viewport.
  const cardStyle = { "--qs": qs } as CSSProperties;
  const cardClass = `relative rounded-2xl border px-5 py-[clamp(10px,calc(1.4vh/var(--app-zoom,1)),18px)] flex flex-col ${
    theme === "dark" ? "bg-white/[0.03] border-white/[0.08]" : "bg-white/60 border-stone-300"
  }`;

  // Pale amber (#FBBF24) reads fine on the dark card but nearly disappears
  // against the light theme's white/60 card — use a deeper amber for the
  // icon in light mode only; dark mode, the star color, and the tier
  // colors are all untouched.
  const headerIconColor = theme === "dark" ? "#FBBF24" : "#B45309";
  const headerIconBg = theme === "dark" ? "#FBBF241A" : "#B453091A";

  if (state.kind === "loading") {
    return (
      <div className={cardClass} style={cardStyle}>
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2 select-none">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: headerIconBg, color: headerIconColor }}>
              <Star className="w-4 h-4" />
            </div>
            <span className={`text-[12px] font-black uppercase tracking-wide ${theme === "dark" ? "text-white" : "text-stone-900"}`}>QA Performance</span>
          </div>
        </div>
        <div className="animate-pulse space-y-2">
          <div className={`h-7 w-32 rounded-lg ${theme === "dark" ? "bg-white/[0.04]" : "bg-stone-200/60"}`} />
          <div className={`h-3.5 w-20 rounded ${theme === "dark" ? "bg-white/[0.04]" : "bg-stone-200/60"}`} />
        </div>
      </div>
    );
  }

  if (state.kind === "unavailable") {
    return (
      <div className={cardClass} style={cardStyle}>
        <div className="flex items-center gap-2 select-none mb-[clamp(6px,calc(1vh/var(--app-zoom,1)),14px)]">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: headerIconBg, color: headerIconColor }}>
            <Star className="w-4 h-4" />
          </div>
          <span className={`text-[14px] font-black uppercase tracking-wide ${theme === "dark" ? "text-white" : "text-stone-900"}`}>QA Performance</span>
        </div>
        <div className={`flex-1 flex flex-col items-center justify-center text-center py-3 gap-1.5 ${theme === "dark" ? "text-stone-500" : "text-stone-500"}`}>
          <Star className="w-5 h-5 opacity-50" />
          <span className="text-[13px] font-medium">QA scores aren't tracked for your account yet.</span>
        </div>
      </div>
    );
  }

  const tier = tierFor(state.consolidated, theme);
  const trend = state.consolidated !== null && state.prevConsolidated !== null ? Math.round((state.consolidated - state.prevConsolidated) * 100) / 100 : null;

  return (
    <div className={cardClass} style={cardStyle}>
      <div className="flex items-center justify-between mb-[calc(10px*var(--qs))]">
        <div className="flex items-center gap-2 select-none min-w-0">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: headerIconBg, color: headerIconColor }}>
            <Star className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex flex-col">
            <span className={`text-[14px] leading-tight font-black uppercase tracking-wide truncate ${theme === "dark" ? "text-white" : "text-stone-900"}`}>
              QA Performance
            </span>
            {/* QA month the scores cover (26th-25th cycle, utils/qaCycle.ts); styled like the footer's sync note. */}
            <span className={`flex items-center gap-1 text-[11.5px] leading-tight font-medium truncate ${theme === "dark" ? "text-stone-500" : "text-stone-400"}`}>
              <CalendarRange className="w-3 h-3 shrink-0" />
              QA Evaluation Period: {period}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenQaDashboard}
          className={`flex items-center gap-0.5 text-[11.5px] font-bold uppercase tracking-wide cursor-pointer transition-colors shrink-0 ${
            theme === "dark" ? "text-stone-400 hover:text-white" : "text-stone-500 hover:text-stone-800"
          }`}
        >
          View QA Dashboard
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>


      {/* CONSOLIDATED SCORE (left) + LEAD/PAYMENTS/CHAT/CALL (right, 2x2
          grid) — sized to fit five metrics in a compact, natural-height
          card (no more fixed lg:h-[380px] — see cardClass's comment).
          Consolidated keeps the strongest hierarchy (bigger stars/number,
          tier badge, trend, last-month line); the 2x2 grid trades the old
          stacked Lead/Payments layout's larger type for a denser grid now
          that Chat QA and Call QA are shown alongside them. */}
      <div className="flex items-stretch gap-5 sm:gap-6">
        <div className="min-w-0 flex-1 flex flex-col items-start text-left justify-center">
          <div className={`text-[calc(11px*var(--qs))] font-bold uppercase tracking-wide mb-[calc(4px*var(--qs))] ${theme === "dark" ? "text-stone-500" : "text-stone-500"}`}>
            Consolidated Score
          </div>
          <div className="flex flex-col items-start gap-[calc(2px*var(--qs))] mb-[calc(4px*var(--qs))] max-w-full">
            {/* Stars stay a fixed amber (same accent as this card's own
                header icon) rather than the tier color — with the score
                number and tier badge both already using tier.color right
                next to each other, tinting the stars the same made three
                same-colored elements in a row read as a mistake rather
                than a signal. */}
            <StarRating score={state.consolidated} size={Math.round(20 * qs)} color="#FBBF24" />
            {/* Number and tier badge share one line (wrapping onto a second
                line only if the card gets too narrow to fit both) rather
                than the badge sitting in its own row below — keeps the
                score and its qualitative read ("Outstanding"/"Excellent")
                as one glance instead of two. */}
            <div className="flex items-center gap-2 flex-wrap max-w-full">
              <span className={`text-[calc(34px*var(--qs))] leading-none font-black font-mono ${theme === "dark" ? "text-white" : "text-stone-900"}`}>
                {state.consolidated !== null ? state.consolidated.toFixed(2) : "—"}
              </span>
              <span
                className="text-[calc(11px*var(--qs))] font-black uppercase tracking-wide px-1.5 py-0.5 rounded"
                style={{ color: tier.color, backgroundColor: tier.subtle }}
              >
                {tier.label}
              </span>
            </div>
          </div>
          {trend !== null && trend !== 0 && (
            <div className="flex items-center justify-start gap-2 mb-[calc(4px*var(--qs))] flex-wrap">
              <span className={`text-[calc(11px*var(--qs))] font-bold flex items-center gap-0.5 ${trend > 0 ? "text-emerald-500" : "text-orange-400"}`}>
                {trend > 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                {trend > 0 ? "+" : ""}
                {trend.toFixed(2)} this month
              </span>
            </div>
          )}
          {/* Always visible (not hover-only) — labelled plainly rather than
              "vs last month", since it sits directly under the Consolidated
              Score above, not a per-metric figure. */}
          {state.prevConsolidated !== null && (
            <div className={`text-[calc(11px*var(--qs))] font-medium ${theme === "dark" ? "text-stone-500" : "text-stone-400"}`}>
              Last month: {state.prevConsolidated.toFixed(2)}
            </div>
          )}
        </div>

        {/* Divider between Consolidated and the metrics grid. */}
        <div className="w-px self-stretch shrink-0" style={{ backgroundColor: theme === "dark" ? "rgba(255,255,255,0.08)" : "rgba(120,113,108,0.25)" }} />

        {/* Lead / Payments / Chat / Call QA — a compact 2x2 grid, each
            left-aligned with its label above a stars-beside-number
            baseline, plus a workload line (evaluation count). Real numbers
            already returned by the same endpoints this card was already
            calling (see fetchTeamAggregate/fetchOwnAggregate/
            fetchCompanyWideAggregate above) — Chat/Call were already
            present in the underlying data, just not surfaced here before. */}
        <div className="min-w-0 flex-1 grid grid-cols-2 gap-x-4 gap-y-[calc(8px*var(--qs)*var(--qs))]">
          {([
            ["Lead QA", state.lead, state.leadCount],
            ["Payments QA", state.payments, state.paymentsCount],
            ["Chat QA", state.chat, state.chatCount],
            ["Call QA", state.call, state.callCount],
          ] as const).map(([label, score, count]) => {
            const t = tierFor(score, theme);
            return (
              <div key={label} className="min-w-0 flex flex-col items-start text-left">
                <div className={`text-[calc(10px*var(--qs))] font-bold uppercase tracking-wide mb-[calc(2px*var(--qs))] ${theme === "dark" ? "text-stone-500" : "text-stone-500"}`}>
                  {label}
                </div>
                {/* Tier-colored here, neutral white on Consolidated above —
                    the reverse of "everything tier-colored" — so
                    Consolidated reads as the plain hero number and each
                    metric carries the tier signal beside it.
                    flex-wrap (+ max-w-full) lets the score number drop
                    below the stars when the card is too narrow for both on
                    one line, instead of spilling past the column into the
                    next metric — the fixed-width star row doesn't shrink,
                    so without wrap this is what overflowed/overlapped. */}
                <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0 mb-0.5 max-w-full">
                  <StarRating score={score} size={Math.round(14 * Math.min(qs, 1.2))} color="#FBBF24" />
                  <span className="text-[calc(18px*var(--qs))] leading-none font-black font-mono" style={{ color: t.color }}>
                    {score !== null ? score.toFixed(2) : "—"}
                  </span>
                </div>
                <div className={`text-[calc(10px*var(--qs))] font-medium truncate ${theme === "dark" ? "text-stone-500" : "text-stone-400"}`}>
                  {count > 0 ? `${count.toLocaleString("en-IN")} eval${count === 1 ? "" : "s"}` : "No data yet"}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Always visible — real last-processed time (processRawDump's actual
          trigger history via the Apps Script Executions API, see
          appsScriptClient.ts), not a guess and not hidden behind hover. */}
      {lastRunAt && (
        <div
          className={`flex items-center justify-end gap-1.5 text-[calc(11px*var(--qs))] font-medium mt-[calc(8px*var(--qs)*var(--qs))] pt-[calc(8px*var(--qs))] border-t ${
            theme === "dark" ? "text-stone-500 border-white/[0.06]" : "text-stone-400 border-stone-200"
          }`}
        >
          <Clock className="w-3 h-3 shrink-0" />
          Data last updated {formatRelativeTime(lastRunAt)}
        </div>
      )}
    </div>
  );
}
