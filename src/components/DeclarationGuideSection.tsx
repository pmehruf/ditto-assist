/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ReactNode } from "react";
import { Scissors, BedDouble, Pill, FlaskConical, ArrowRight, Info } from "lucide-react";

interface DeclarationGuideSectionProps {
  theme: "light" | "dark";
}

/** A matte colour as used on dark vs light surfaces. */
interface Tone {
  dark: string;
  light: string;
}

interface SpecialNote {
  title: string;
  points: ReactNode[];
}

interface Category {
  id: string;
  /** Card title — the type of extra medical information being declared. */
  title: string;
  /** The matching generic ("umbrella") question, e.g. "Surgery question". */
  umbrella: string;
  icon: typeof Scissors;
  /** Matte accent per card (surgery = mustard, hospitalisation = steel blue,
   * medication = sage, investigative tests = lavender): a lighter tint on
   * dark surfaces and a deeper one on light surfaces. */
  accent: Tone;
  whatToDeclare: ReactNode[];
  /** What goes into the PED question (Priority 1). */
  pedQuestion: ReactNode;
  /** Optional line under Priority 1, e.g. a wording format. */
  pedExtra?: ReactNode;
  /** Optional reminder under Priority 2. */
  umbrellaExtra?: ReactNode;
  notes?: SpecialNote[];
}

// Declaration Guide content — the user's restructured guide (3 Dec 2026).
// One common hierarchy (PED question first, umbrella question second, Other
// last), then four categories, each split into What to Declare / Where to
// Declare. Nothing from the previous guide is kept.
const CATEGORIES: Category[] = [
  {
    id: "surgery",
    title: "Surgery",
    umbrella: "Surgery question",
    icon: Scissors,
    accent: { dark: "#D2B76A", light: "#8F7425" },
    whatToDeclare: [
      "Relevant PED details.",
      "Surgery details: the procedure performed and when it was performed, if available.",
    ],
    pedQuestion: "Declare the condition and the surgery details together, if space allows.",
    umbrellaExtra: "Don’t use it when the PED question can already hold everything.",
  },
  {
    id: "hospitalisation",
    title: "Hospitalisation",
    umbrella: "Hospitalisation question",
    icon: BedDouble,
    accent: { dark: "#86AFCB", light: "#3F6A88" },
    whatToDeclare: [
      "Relevant PED details.",
      "Hospitalisation details: reason for admission, when it happened and duration, if available.",
    ],
    pedQuestion: "Declare the condition and the hospitalisation details together, if space allows.",
    umbrellaExtra: "Don’t use it when the PED question can already hold everything.",
  },
  {
    id: "medication",
    title: "Medication",
    umbrella: "Medication question",
    icon: Pill,
    accent: { dark: "#8DBCA3", light: "#3F7559" },
    whatToDeclare: [
      "Relevant PED details.",
      "Whether medication for the condition is ongoing or discontinued.",
      "The exact medicine name is not required.",
    ],
    pedQuestion: "Declare the condition and whether medication is ongoing or discontinued together, if space allows.",
    pedExtra: (
      <>
        For ongoing medication write: <span className="font-bold">“Medication ongoing for #condition”</span> (replace #condition with the condition).
      </>
    ),
    notes: [
      {
        title: "Special note — Pre-Diabetes",
        points: [
          "Declare the relevant PED details first.",
          "Mention HbA1c levels, if available — in the PED question if space allows.",
          <>No space in the PED question? Use the <span className="font-bold">Other section</span> for HbA1c.</>,
          <>Never use the Medication question for HbA1c.</>,
          "HbA1c is needed only if already available. Don’t ask customers to obtain it.",
        ],
      },
    ],
  },
  {
    id: "investigative-tests",
    title: "Investigative Tests",
    umbrella: "Investigative Tests question",
    icon: FlaskConical,
    accent: { dark: "#AEA2D2", light: "#65588F" },
    whatToDeclare: [
      "Relevant PED details.",
      "Investigative tests done for the condition.",
      "Name of the test, if available.",
    ],
    pedQuestion: "Declare the condition and the test details, including the test name if available, if space allows.",
    notes: [
      {
        title: "Test names",
        points: [
          "Mention the test name for all conditions, if available. There is no separate list of seven conditions.",
          "Name not available? Just mention that medical/investigative tests were conducted.",
          "Don’t force or push customers for the test name.",
        ],
      },
      {
        title: "Example",
        points: ["Heart attack + chest X-ray → mention the chest X-ray in the PED question, if space allows."],
      },
    ],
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

/** Priority badge colours: P1 teal (primary choice), P2 steel (secondary),
 * Other amber (last resort). */
const PRIORITY_TONE = {
  p1: { dark: "#8CC2BA", light: "#2F6F67" },
  p2: { dark: "#93B4D4", light: "#41698E" },
  other: { dark: "#D8B57A", light: "#8A5A12" },
} satisfies Record<string, Tone>;

/** `#rrggbb` → rgba() at the given alpha. */
function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function Badge({ tone, theme, children }: { tone: Tone; theme: "light" | "dark"; children: ReactNode }) {
  return (
    <span
      className="shrink-0 text-[11px] font-black uppercase tracking-wide px-1.5 py-0.5 rounded leading-none"
      style={{ color: tone[theme], backgroundColor: withAlpha(tone[theme], theme === "dark" ? 0.15 : 0.11) }}
    >
      {children}
    </span>
  );
}

/**
 * "Declaration Guide" section, shown below the Mapping Engine's input row.
 * Layout: one common hierarchy (PED question → umbrella question), four
 * category cards (What to Declare / Where to Declare), and one common
 * reminder for the Other section. Every point is always visible.
 */
export function DeclarationGuideSection({ theme }: DeclarationGuideSectionProps) {
  const t = cardText(theme);
  const labelClass = `block text-[11px] font-bold uppercase tracking-wider mb-1.5 ${theme === "dark" ? "text-[#A7BBD3]" : "text-stone-500"}`;
  const divider = theme === "dark" ? "border-white/[0.08]" : "border-stone-200";
  const panel = theme === "dark" ? "bg-white/[0.03] border-white/10" : "bg-white border-stone-200 shadow-xs";
  const inset = theme === "dark" ? "bg-white/[0.04] border-white/[0.06]" : "bg-[#F4F7FA] border-stone-200";

  return (
    <div className="w-full mt-2 flex-1 min-h-0 flex flex-col gap-3">
      {/* Header row doubles as the divider between the Mapping Engine's
          working row and the guide (title + hairline rule). */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 shrink-0">
          <span className="w-6 h-0.5 flex-shrink-0" style={{ backgroundColor: "var(--accent)" }} />
          <h3 className={`text-xs font-black uppercase tracking-widest ${theme === "dark" ? "text-stone-200" : "text-stone-850"}`}>
            Declaration Guide
          </h3>
        </div>
        <div aria-hidden="true" className={`flex-1 min-w-[24px] border-t ${theme === "dark" ? "border-white/[0.08]" : "border-stone-300/70"}`} />
      </div>

      {/* COMMON DECLARATION HIERARCHY — applies to all four categories. */}
      <section aria-label="Common declaration hierarchy" className={`rounded-2xl border px-5 py-3.5 ${panel}`}>
        <p className="text-xs font-black mb-2.5" style={t.primary}>
          Declaration order — same for all four categories
        </p>
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1.35fr] gap-3 lg:gap-4 items-stretch">
          <div className={`rounded-xl border px-3.5 py-2.5 ${inset}`}>
            <div className="flex items-center gap-2 mb-1.5">
              <Badge tone={PRIORITY_TONE.p1} theme={theme}>Priority 1</Badge>
              <span className="text-xs font-black" style={t.primary}>Relevant PED question</span>
              <span className="text-[11px] font-semibold" style={t.muted}>(Primary)</span>
            </div>
            <ul className="list-disc pl-4 text-xs leading-snug space-y-1" style={t.body}>
              <li>Always start with the specific PED question for the customer’s condition.</li>
              <li>Declare everything there — including the surgery, hospitalisation, medication or test details — if space allows.</li>
              <li>Don’t repeat information that is already declared.</li>
            </ul>
          </div>

          <div className="hidden lg:flex items-center" aria-hidden="true">
            <ArrowRight className="w-4 h-4" style={t.muted} />
          </div>

          <div className={`rounded-xl border px-3.5 py-2.5 ${inset}`}>
            <div className="flex items-center gap-2 mb-1.5 flex-wrap">
              <Badge tone={PRIORITY_TONE.p2} theme={theme}>Priority 2</Badge>
              <span className="text-xs font-black" style={t.primary}>Relevant umbrella question</span>
              <span className="text-[11px] font-semibold" style={t.muted}>(Secondary — not the default)</span>
            </div>
            <p className="text-xs leading-snug mb-1.5" style={t.body}>
              Use the matching Surgery, Hospitalisation, Medication or Investigative Tests question <span className="font-bold" style={t.primary}>only when:</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="flex items-start gap-2">
                <span className="shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-black" style={{ color: PRIORITY_TONE.p2[theme], backgroundColor: withAlpha(PRIORITY_TONE.p2[theme], 0.15) }}>A</span>
                <p className="text-xs leading-snug" style={t.body}>There is <span className="font-bold" style={t.primary}>no PED question</span> for the condition in the main payment journey.</p>
              </div>
              <div className="flex items-start gap-2">
                <span className="shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-black" style={{ color: PRIORITY_TONE.p2[theme], backgroundColor: withAlpha(PRIORITY_TONE.p2[theme], 0.15) }}>B</span>
                <p className="text-xs leading-snug" style={t.body}>The PED question <span className="font-bold" style={t.primary}>doesn’t have enough space</span> for all the details.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FOUR CATEGORY CARDS */}
      <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch">
        {CATEGORIES.map((c) => {
          const Icon = c.icon;
          const accent = c.accent[theme];
          return (
            <section
              key={c.id}
              aria-label={c.title}
              className={`rounded-2xl border px-5 pt-4 pb-4 flex flex-col gap-3 ${theme === "dark" ? "bg-white/[0.03]" : "bg-white shadow-xs"}`}
              style={{ borderColor: theme === "dark" ? "rgba(255,255,255,0.1)" : "#e7e5e4", borderTopWidth: "3px", borderTopColor: accent }}
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: withAlpha(accent, theme === "dark" ? 0.14 : 0.1) }}>
                  <Icon className="w-4 h-4" style={{ color: accent }} />
                </div>
                <h4 className="min-w-0 text-sm font-black leading-snug" style={t.primary}>{c.title}</h4>
              </div>

              <div>
                <span className="block text-[11px] font-extrabold uppercase tracking-wider mb-1.5" style={{ color: accent }}>What to declare</span>
                <ul className="list-disc pl-4 text-xs leading-snug space-y-1" style={t.body}>
                  {c.whatToDeclare.map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              </div>

              <div className={`pt-3 border-t ${divider}`}>
                <span className="block text-[11px] font-extrabold uppercase tracking-wider mb-2" style={{ color: accent }}>Where to declare</span>
                <div className="flex flex-col gap-2.5">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <Badge tone={PRIORITY_TONE.p1} theme={theme}>P1</Badge>
                      <span className="text-xs font-bold" style={t.primary}>PED question</span>
                    </div>
                    <p className="text-xs leading-snug" style={t.body}>{c.pedQuestion}</p>
                    {c.pedExtra && <p className="text-xs leading-snug mt-1" style={t.body}>{c.pedExtra}</p>}
                  </div>
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <Badge tone={PRIORITY_TONE.p2} theme={theme}>P2</Badge>
                      <span className="text-xs font-bold" style={t.primary}>{c.umbrella}</span>
                    </div>
                    <p className="text-xs leading-snug" style={t.body}>
                      Only if <span className="font-bold">A</span> no PED question, or <span className="font-bold">B</span> not enough space in it.
                      {c.umbrellaExtra && <> {c.umbrellaExtra}</>}
                    </p>
                  </div>
                </div>
              </div>

              {c.notes?.map((n) => (
                <div key={n.title} className={`rounded-lg border px-3 py-2 ${inset}`}>
                  <span className={labelClass}>{n.title}</span>
                  <ul className="list-disc pl-4 text-xs leading-snug space-y-1" style={t.body}>
                    {n.points.map((p, i) => <li key={i}>{p}</li>)}
                  </ul>
                </div>
              ))}
            </section>
          );
        })}
      </div>

      {/* COMMON REMINDER — Other section (applies to all four categories). */}
      <section
        aria-label="Other section reminder"
        className="rounded-xl border px-4 py-3"
        style={{
          borderColor: withAlpha(PRIORITY_TONE.other[theme], theme === "dark" ? 0.35 : 0.45),
          backgroundColor: withAlpha(PRIORITY_TONE.other[theme], theme === "dark" ? 0.07 : 0.06),
        }}
      >
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          <Info className="w-4 h-4 shrink-0" style={{ color: PRIORITY_TONE.other[theme] }} />
          <p className="text-xs font-black" style={t.primary}>Other section — use only when required</p>
          <span className="text-[11px] font-semibold" style={t.muted}>Applies to all four categories</span>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-x-6 gap-y-2">
          <p className="text-xs leading-snug" style={t.body}>
            <span className="font-bold" style={t.primary}>Use Other only when both are true: </span>
            the PED question doesn’t exist or has no space, <span className="font-bold">and</span> the umbrella question has no suitable option or space.
          </p>
          <p className="text-xs leading-snug" style={t.body}>
            <span className="font-bold" style={t.primary}>Always follow the order: </span>
            PED question → umbrella question → Other.
          </p>
          <p className="text-xs leading-snug" style={t.body}>
            <span className="font-bold" style={t.primary}>Exception — Pre-Diabetes: </span>
            if HbA1c levels don’t fit in the PED question, use Other, not the Medication question.
          </p>
        </div>
      </section>
    </div>
  );
}
