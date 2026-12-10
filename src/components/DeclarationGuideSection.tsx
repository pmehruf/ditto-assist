/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ReactNode } from "react";
import { Scissors, BedDouble, Pill, FlaskConical, Info, AlertTriangle } from "lucide-react";

interface DeclarationGuideSectionProps {
  theme: "light" | "dark";
}

/** A matte colour as used on dark vs light surfaces. */
interface Tone {
  dark: string;
  light: string;
}

interface Category {
  id: string;
  /** Card title — the type of extra medical information being declared. */
  title: string;
  icon: typeof Scissors;
  /** Matte accent per card (surgery = mustard, hospitalisation = steel blue,
   * medication = sage, investigative tests = lavender): a lighter tint on
   * dark surfaces and a deeper one on light surfaces. */
  accent: Tone;
  whatToDeclare: ReactNode[];
  /** Optional boxed example under What to Declare. */
  example?: { label: string; text: ReactNode };
  /** What goes into the PED question (Priority 1). */
  pedQuestion: ReactNode;
  /** The matching generic ("umbrella") question, e.g. "Surgery question". */
  umbrella: string;
  /** Optional one-line special note across the bottom of the card. */
  note?: { label: string; text: ReactNode; important?: boolean };
}

// Declaration Guide content — the user's restructured guide (3 Dec 2026),
// laid out after the user's mock: a 2 × 2 grid of cards, each with What to
// Declare and Where to Declare side by side, a one-line special note where
// relevant, and one common Other-section bar. Nothing from the previous
// guide is kept.
const UMBRELLA_RULES = [
  "If there is no applicable PED question in the main journey.",
  "If the PED question doesn’t have space for the relevant details.",
];

const CATEGORIES: Category[] = [
  {
    id: "surgery",
    title: "Surgery",
    icon: Scissors,
    accent: { dark: "#D2B76A", light: "#8F7425" },
    whatToDeclare: [
      "Relevant PED details",
      <>Surgery-related information <span className="opacity-75">(e.g. procedure performed, when it was done — if available)</span></>,
    ],
    pedQuestion: "Declare the PED and surgery details here, if space allows.",
    umbrella: "Surgery question",
  },
  {
    id: "hospitalisation",
    title: "Hospitalisation",
    icon: BedDouble,
    accent: { dark: "#86AFCB", light: "#3F6A88" },
    whatToDeclare: [
      "Relevant PED details",
      <>Hospitalisation information <span className="opacity-75">(e.g. reason for admission, when, duration — if available)</span></>,
    ],
    pedQuestion: "Declare the PED and hospitalisation details here, if space allows.",
    umbrella: "Hospitalisation question",
  },
  {
    id: "medication",
    title: "Medication",
    icon: Pill,
    accent: { dark: "#8DBCA3", light: "#3F7559" },
    whatToDeclare: [
      "Relevant PED details",
      "Whether medication is ongoing or discontinued",
      <span className="opacity-75">Medicine name is not required</span>,
    ],
    example: {
      label: "Format for ongoing medication",
      text: (
        <>
          e.g. — Medication ongoing for Hypertension
        </>
      ),
    },
    pedQuestion: "Declare the PED and medication continuity (ongoing or discontinued) here, if space allows.",
    umbrella: "Medication question",
    note: {
      label: "Pre-Diabetes",
      text: (
        <>
          Mention the HbA1c level, if available. The Diabetes question generally doesn’t cover Pre-Diabetes, so use the <span className="font-bold">Investigative Tests question</span> if available; otherwise use the <span className="font-bold">Others section</span> directly.
        </>
      ),
    },
  },
  {
    id: "investigative-tests",
    title: "Investigative Tests",
    icon: FlaskConical,
    accent: { dark: "#AEA2D2", light: "#65588F" },
    whatToDeclare: [
      "Relevant PED details",
      <>Investigative tests conducted <span className="opacity-75">(test name, if available)</span></>,
    ],
    example: {
      label: "Example",
      text: "Heart attack + chest X-ray → mention the chest X-ray in the PED question, if space allows.",
    },
    pedQuestion: "Declare the PED and test details (including test name, if available) here, if space allows.",
    umbrella: "Investigative Tests question",
    note: {
      label: "Test name",
      important: true,
      text: (
        <>
          Mention the test name regardless of the type or severity, if available. If the name isn’t available, mention that medical/investigative tests were conducted.
        </>
      ),
    },
  },
];

/** Card text hierarchy. Colours come straight from the theme tokens (inline
 * style) because index.css remaps many stock text-stone-* classes per theme.
 * Light --text-muted is near-black, so light muted uses its own soft slate. */
function cardText(theme: "light" | "dark") {
  return {
    primary: { color: "var(--text-primary)" },
    secondary: { color: "var(--text-secondary)" },
    muted: { color: theme === "dark" ? "var(--text-muted)" : "#6B7686" },
    body: { color: "var(--text-secondary)", opacity: 0.9 },
  };
}

/** Priority circle colours: 1 teal (primary choice), 2 steel (umbrella),
 * Other amber (last resort). */
const PRIORITY_TONE = {
  p1: { dark: "#8CC2BA", light: "#2F6F67" },
  p2: { dark: "#93B4D4", light: "#41698E" },
  other: { dark: "#D8B57A", light: "#8A5A12" },
  /** Others Section banner (owner, 7 Dec 2026): soft red. */
  othersBanner: { dark: "#E89A9A", light: "#A8423F" },
} satisfies Record<string, Tone>;

/** `#rrggbb` → rgba() at the given alpha. */
function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function StepCircle({ tone, theme, children }: { tone: Tone; theme: "light" | "dark"; children: ReactNode }) {
  return (
    <span
      className="shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-black"
      style={{ color: tone[theme], backgroundColor: withAlpha(tone[theme], theme === "dark" ? 0.16 : 0.12) }}
    >
      {children}
    </span>
  );
}

/**
 * "Declaration Guide" section, shown below the Mapping Engine's input row.
 * Layout: a one-line declaration order shared by all categories, four
 * category cards in a 2 × 2 grid (What to Declare | Where to Declare), and
 * one common Other-section bar. Every point is always visible.
 */
export function DeclarationGuideSection({ theme }: DeclarationGuideSectionProps) {
  const t = cardText(theme);
  const divider = theme === "dark" ? "border-white/[0.08]" : "border-stone-200";
  const inset = theme === "dark" ? "bg-white/[0.04] border-white/[0.06]" : "bg-[#F4F7FA] border-stone-200";
  const other = PRIORITY_TONE.other[theme];
  const red = PRIORITY_TONE.othersBanner[theme];
  // Exception point: a clear green so it reads as "still required", not as a warning.
  const keep = theme === "dark" ? "#6EE7B7" : "#047857";

  return (
    <div className="w-full mt-2 flex-1 min-h-0 flex flex-col gap-3">
      {/* Header row: title + hairline rule. */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 shrink-0">
            <span className="w-6 h-0.5 flex-shrink-0" style={{ backgroundColor: "var(--accent)" }} />
            <h3 className={`text-xs font-black uppercase tracking-widest ${theme === "dark" ? "text-stone-200" : "text-stone-850"}`}>
              Declaration Guide
            </h3>
          </div>
          <div aria-hidden="true" className={`flex-1 min-w-[24px] border-t ${theme === "dark" ? "border-white/[0.08]" : "border-stone-300/70"}`} />
        </div>
      </div>

      {/* FOUR CATEGORY CARDS — 2 × 2 */}
      <div className="flex-1 grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
        {CATEGORIES.map((c) => {
          const Icon = c.icon;
          const accent = c.accent[theme];
          const sectionLabel = "block text-[11px] font-extrabold uppercase tracking-wider mb-2";
          return (
            <section
              key={c.id}
              aria-label={c.title}
              className={`rounded-2xl border px-5 pt-3.5 pb-4 flex flex-col gap-3 ${theme === "dark" ? "bg-white/[0.03]" : "bg-white shadow-xs"}`}
              style={{ borderColor: theme === "dark" ? "rgba(255,255,255,0.1)" : "#e7e5e4", borderTopWidth: "3px", borderTopColor: accent }}
            >
              <div className={`flex items-center gap-3 pb-2.5 border-b ${divider}`}>
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: withAlpha(accent, theme === "dark" ? 0.14 : 0.1) }}>
                  <Icon className="w-4 h-4" style={{ color: accent }} />
                </div>
                <h4 className="min-w-0 text-sm font-black leading-snug" style={t.primary}>{c.title}</h4>
              </div>

              <div className="flex-1 grid grid-cols-1 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-x-5 gap-y-3">
                {/* What to declare */}
                <div className="flex flex-col gap-2.5">
                  <div>
                    <span className={sectionLabel} style={{ color: accent }}>What to declare</span>
                    <ul className="list-disc pl-4 text-xs leading-snug space-y-1" style={t.body}>
                      {c.whatToDeclare.map((w, i) => <li key={i}>{w}</li>)}
                    </ul>
                  </div>
                  {c.example && (
                    <div className="rounded-lg border-l-[3px] px-3 py-1.5" style={{ borderLeftColor: accent, backgroundColor: withAlpha(accent, theme === "dark" ? 0.08 : 0.06) }}>
                      <span className="block text-[10px] font-extrabold uppercase tracking-wider" style={{ color: accent }}>{c.example.label}</span>
                      <p className="text-xs leading-snug italic" style={t.secondary}>{c.example.text}</p>
                    </div>
                  )}
                </div>

                {/* Where to declare */}
                <div className={`sm:pl-5 sm:border-l ${divider}`}>
                  <span className={sectionLabel} style={{ color: accent }}>Where to declare</span>
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-start gap-2.5">
                      <StepCircle tone={PRIORITY_TONE.p1} theme={theme}>1</StepCircle>
                      <div className="min-w-0">
                        <p className="text-xs font-bold" style={t.primary}>PED question <span className="font-semibold" style={t.muted}>(Primary)</span></p>
                        <p className="text-xs leading-snug" style={t.body}>{c.pedQuestion}</p>
                      </div>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <StepCircle tone={PRIORITY_TONE.p2} theme={theme}>2</StepCircle>
                      <div className="min-w-0">
                        <p className="text-xs font-bold" style={t.primary}>{c.umbrella} <span className="font-semibold" style={t.muted}>(Umbrella)</span></p>
                        <p className="text-xs leading-snug" style={t.body}>Use only:</p>
                        <ul className="list-disc pl-4 text-xs leading-snug space-y-0.5" style={t.body}>
                          {UMBRELLA_RULES.map((u) => <li key={u}>{u}</li>)}
                        </ul>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {c.note && !c.note.important && (
                <div className={`rounded-lg border px-3 py-2 flex items-start gap-2 ${inset}`}>
                  <Info className="w-3.5 h-3.5 shrink-0 mt-px" style={{ color: accent }} />
                  <p className="text-xs leading-snug" style={t.body}>
                    <span className="font-black" style={t.primary}>Special note — </span>
                    <span className="font-black" style={{ color: accent }}>{c.note.label}: </span>
                    {c.note.text}
                  </p>
                </div>
              )}
              {/* "Important" note: slightly raised severity — amber border,
                  tint and warning icon instead of the neutral info style. */}
              {c.note?.important && (
                <div
                  className="rounded-lg border-l-4 border px-3 py-2 flex items-start gap-2"
                  style={{ borderColor: withAlpha(other, theme === "dark" ? 0.5 : 0.55), borderLeftColor: other, backgroundColor: withAlpha(other, theme === "dark" ? 0.1 : 0.08) }}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" style={{ color: other }} />
                  <p className="text-xs leading-snug" style={t.secondary}>
                    <span className="font-black uppercase tracking-wide" style={{ color: other }}>Important — </span>
                    <span className="font-black" style={t.primary}>{c.note.label}: </span>
                    {c.note.text}
                  </p>
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* COMMON REMINDER — Others Section (applies to all four categories).
          Owner, 7 Dec 2026: soft red, label "Others Section" sized to the
          card, three points, the exception highlighted. */}
      <section
        aria-label="Others section reminder"
        className="rounded-xl border-2 px-4 py-3 flex flex-col md:flex-row md:items-stretch gap-x-5 gap-y-2"
        style={{ borderColor: withAlpha(red, theme === "dark" ? 0.55 : 0.5), backgroundColor: withAlpha(red, theme === "dark" ? 0.08 : 0.06) }}
      >
        <div className="flex items-center gap-2.5 shrink-0 md:pr-5 md:border-r" style={{ borderColor: withAlpha(red, 0.4) }}>
          <AlertTriangle className="w-6 h-6 shrink-0" style={{ color: red }} />
          <p className="text-[19px] leading-tight font-black whitespace-nowrap" style={{ color: red }}>
            Others Section
          </p>
        </div>
        <ul className="min-w-0 flex-1 space-y-1.5 text-xs leading-snug list-disc pl-4" style={t.body}>
          <li>
            <b style={{ color: red }}>Use only when required:</b> only when the main PED question or the umbrella question (surgery / hospitalisation / medication / investigative tests) doesn’t apply to the PED or can’t cover all the relevant details listed under “What to declare”.
          </li>
          {/* Owner's approved wording, 7 Dec 2026. */}
          <li>
            <b style={{ color: red }}>Avoid generic notes:</b> Don't write phrases like "Medical details available" or "Medical reports available" in the Others section. QA will mark these.
          </li>
          <li className="w-fit max-w-full rounded-md px-2 py-1 font-semibold marker:text-current" style={{ color: keep, backgroundColor: withAlpha(keep, theme === "dark" ? 0.13 : 0.1), border: `1px solid ${withAlpha(keep, 0.35)}` }}>
            <b>Exception:</b> "Medication ongoing for [PED name]" is still required.
          </li>
        </ul>
      </section>
    </div>
  );
}
