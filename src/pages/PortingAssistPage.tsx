/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Porting Assist — one or more members.
//
// Four cards: 1 existing policy, 2 new porting policy (with its waiting
// periods), 3 live cover split, 4 a members table with PED chips. Policy
// details are entered once; each member has their own coverage start and PEDs. One combined result covers
// every member: figures, how the new sum insured is made up, the waiting
// periods under the new plan, a shareable image and a customer explanation.
// Policy years come from the policy start date and the NEXT renewal
// (src/portingPolicyYear.ts); all waiting-period arithmetic is in
// src/portingAssistEngine.ts, run once per member. Plan names come from the
// editable lists (Configure — porting_plan_config permission), which never
// change the calculation.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Plus, Trash2, Copy, Check, AlertTriangle, Settings2, Pencil, EyeOff, Eye, Download, X, User, ShieldCheck, FileText, ArrowLeftRight, Calculator, Users, TrendingUp, ChevronRight, CalendarDays, Layers, HeartPulse, Info, Stethoscope } from "lucide-react";
import { CustomSelect, type CustomSelectOption } from "../components/CustomSelect";
import { DateInputDMY } from "../components/DateInputDMY";
import { PrimaryCtaButton } from "../components/PrimaryCtaButton";
import { ClippedButton } from "../components/ClippedButton";
import { DITTO_LOGO_DATA_URI } from "../constants/dittoLogo";
import {
  loadHtml2Canvas,
  ExportFontsNotReadyError,
  collectFontSpecs,
  ensureMainFontsReady,
  waitForCloneFontsToMatch,
  downloadImageBlob,
} from "../utils/imageExport";
import {
  calculatePorting,
  validatePortingInput,
  formatInr,
  yearsText,
  DEFAULT_INITIAL_WAITING_DAYS,
  DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS,
  DEFAULT_PED_WAITING_YEARS,
  type PortingInput,
  type PortingResult,
  type WaitingItemResult,
  type CoverPortion,
} from "../portingAssistEngine";
import { buildWhatsAppExplanation, joinNames } from "../portingExplanation";
import { getPolicyYearInfo, engineYearAtPorting, formatDate, todayLocal, toIso, type PolicyYearInfo } from "../portingPolicyYear";

interface PortingAssistPageProps {
  theme: "light" | "dark";
  /** PED names for the condition field's suggestions (same list as Declaration Assist). */
  pedSuggestions?: string[];
}

/**
 * Porting plans ticked by default: usually recommended together. Only names
 * that exist (and are active) in the porting plan list get ticked, and the
 * advisor can untick, change or add plans.
 */
const DEFAULT_PORTING_PLANS = ["HDFC ERGO Optima Secure", "Care Supreme"];

type ListType = "current" | "porting";
interface PlanOption {
  id: number;
  listType: ListType;
  name: string;
  active: boolean;
}

interface SiChangeRow {
  id: string;
  year: string;
  amount: string;
}
const RELATION_SUGGESTIONS = ["Self", "Spouse", "Son", "Daughter", "Father", "Mother"];

interface PedRow {
  id: string;
  name: string;
  /** "" = not chosen, "join" = from inception / joining, "mid" = during the policy (year not chosen yet), "new" = disclosing at porting, else a policy year. */
  declared: string;
  overrideOn: boolean;
  overrideYears: string;
  overrideReason: string;
}
interface MemberForm {
  id: string;
  name: string;
  /** True while "Other" is picked as the relationship and the name is typed. */
  relOther: boolean;
  /** Ticked when this member's details were copied from the member before. */
  sameAsPrevious: boolean;
  coveredSince: "inception" | "other";
  coveredSinceYear: string;
  hasPed: "no" | "yes";
  peds: PedRow[];
}
/** One member's calculated result, as shown in the result card and image. */
interface MemberOutcome {
  id: string;
  label: string;
  result: PortingResult;
  /** "since inception" or "since 2025". */
  coveredNote: string;
}

const CUSTOM = "__custom";
let idCounter = 0;
const newId = () => `r${Date.now().toString(36)}${(idCounter++).toString(36)}`;
const digitsOnly = (v: string) => v.replace(/[^\d]/g, "");
const toNum = (v: string): number => (v.trim() === "" ? NaN : Number(v));
const newPed = (): PedRow => ({ id: newId(), name: "", declared: "", overrideOn: false, overrideYears: "", overrideReason: "" });
const newMember = (): MemberForm => ({
  id: newId(),
  name: "",
  relOther: false,
  sameAsPrevious: false,
  coveredSince: "inception",
  coveredSinceYear: "",
  hasPed: "no",
  peds: [],
});
/** Copies every detail except the member's own id and name; all copied fields stay editable. */
/** PEDs that have a condition name; blank rows (still being typed) are ignored. */
const namedPeds = (m: MemberForm) => m.peds.filter((p) => p.name.trim());
const copyMemberDetails = (from: MemberForm, to: MemberForm): MemberForm => ({
  ...to,
  coveredSince: from.coveredSince,
  coveredSinceYear: from.coveredSinceYear,
  hasPed: from.hasPed,
  peds: from.peds.map((p) => ({ ...p, id: newId() })),
});
/** Self, Spouse, Father and Mother can appear once; Son and Daughter can repeat. */
const UNIQUE_RELATIONS = ["self", "spouse", "father", "mother"];
const REPEATABLE_RELATIONS = ["son", "daughter"];
/** "Son 2" -> "son", so a typed number doesn't hide a repeat. */
const relationBase = (name: string) => name.trim().replace(/\s+\d+$/, "").toLowerCase();
const titleCase = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
/** Display name for member i. Repeated Son/Daughter rows are numbered "Son 1", "Son 2" in form order. */
const memberLabel = (members: MemberForm[], i: number) => {
  const m = members[i];
  const base = relationBase(m.name);
  if (REPEATABLE_RELATIONS.includes(base)) {
    const same = members.filter((x) => relationBase(x.name) === base);
    if (same.length > 1) return `${titleCase(base)} ${same.indexOf(m) + 1}`;
    return titleCase(base);
  }
  return m.name.trim() || `Member ${i + 1}`;
};
/** True when another member already uses this once-only relationship. */
const relationTaken = (members: MemberForm[], selfId: string | number, relation: string) => {
  const base = relationBase(relation);
  return UNIQUE_RELATIONS.includes(base) && members.some((x) => x.id !== selfId && relationBase(x.name) === base);
};
/** Same plan name on both sides (case and spacing ignored). */
const samePlan = (a: string, b: string) => !!a.trim() && a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

const defaultPortingPlans = (opts: PlanOption[]) =>
  opts.filter((o) => o.listType === "porting" && o.active && DEFAULT_PORTING_PLANS.some((d) => samePlan(d, o.name))).map((o) => o.name);

const COLOURS = { existing: "#2563eb", bonus: "#0d9488", earlier: "#7c9cc9", enhanced: "#e89d24" };
/** Thin slate wash over the sum-insured bar so the colours read matte rather than glossy. */
/**
 * TRIAL (owner, 7 Dec 2026): landscape result image that keeps the original
 * one-line title ("Current plan → New plan(s)"). Set to false to go back to
 * the portrait image with the two-line header.
 */
const PORTING_IMAGE_LANDSCAPE = true;
const BAR_MATTE = "linear-gradient(rgba(30,41,59,0.05), rgba(30,41,59,0.05))";

// ─── Small layout helpers (outside the page so inputs keep focus) ───────────

function Field({ dark, label, hint, children, className }: { dark: boolean; label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 ${className ?? ""}`}>
      <label className={`block text-[12px] font-semibold mb-1.5 truncate ${dark ? "text-stone-200" : "text-[#334155]"}`}>{label}</label>
      {children}
      {hint && <p className={`text-[11px] mt-1 ${dark ? "text-stone-500" : "text-stone-400"}`}>{hint}</p>}
    </div>
  );
}

/**
 * Condition name with suggestions from the PED list. Picking a suggestion
 * inserts that exact term; the typed text is always offered as the last row
 * ("Add “…” as typed"), so a condition outside the list can be added. Names
 * are never renamed or mapped to a preferred term. Already-added conditions
 * for the same member are shown but can't be picked again.
 */
function PedNameInput({
  value,
  onChange,
  suggestions,
  taken,
  inputCls,
  dark,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  suggestions: string[];
  taken: string[];
  inputCls: string;
  dark: boolean;
  autoFocus?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const q = value.trim().toLowerCase();
  const isTaken = (t: string) => taken.some((x) => x.trim().toLowerCase() === t.trim().toLowerCase());
  const matches = (() => {
    if (!q) return [] as string[];
    const seen = new Set<string>();
    const starts: string[] = [];
    const contains: string[] = [];
    for (const t of suggestions) {
      const l = t.toLowerCase();
      if (seen.has(l)) continue;
      if (l.startsWith(q)) starts.push(t);
      else if (l.includes(q)) contains.push(t);
      else continue;
      seen.add(l);
    }
    const byLen = (a: string, b: string) => a.length - b.length || a.localeCompare(b);
    return [...starts.sort(byLen), ...contains.sort(byLen)].slice(0, 7);
  })();
  const exact = matches.some((t) => t.toLowerCase() === q);
  const rows: { value: string; label: string; typed: boolean; disabled: boolean }[] = [
    ...matches.map((t) => ({ value: t, label: t, typed: false, disabled: isTaken(t) })),
    ...(q && !exact ? [{ value: value.trim(), label: `Add “${value.trim()}” as typed`, typed: true, disabled: false }] : []),
  ];
  const choose = (v: string) => {
    onChange(v);
    setOpen(false);
    setActive(-1);
  };
  const show = open && rows.length > 0 && !(rows.length === 1 && rows[0].value === value && !rows[0].typed);

  return (
    <div className="relative min-w-0">
      <input
        className={inputCls}
        value={value}
        placeholder="Condition, e.g. Diabetes"
        aria-label="Condition"
        autoComplete="off"
        role="combobox"
        aria-expanded={show}
        autoFocus={autoFocus}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => (i + 1) % rows.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => (i <= 0 ? rows.length - 1 : i - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            const r = rows[active >= 0 ? active : 0];
            if (r && !r.disabled) choose(r.value);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {show && (
        <div
          role="listbox"
          className={`absolute left-0 right-0 top-full mt-1 z-50 rounded-lg border shadow-lg overflow-hidden max-h-[260px] overflow-y-auto ${
            dark ? "bg-[#14202e] border-white/[0.12]" : "bg-[#ffffff] border-stone-200"
          }`}
        >
          {rows.map((r, i) => (
            <button
              key={`${r.typed ? "typed:" : ""}${r.value}`}
              type="button"
              role="option"
              aria-selected={i === active}
              disabled={r.disabled}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(r.value)}
              className={`w-full text-left px-3 py-2 text-[13px] flex items-center gap-2 ${
                r.typed ? `border-t ${dark ? "border-white/[0.08]" : "border-stone-100"}` : ""
              } ${
                r.disabled
                  ? "opacity-45 cursor-not-allowed"
                  : i === active
                    ? dark
                      ? "bg-[#00D3F3]/12 text-white"
                      : "bg-[#e8f0fa] text-stone-900"
                    : dark
                      ? "text-stone-200 hover:bg-white/[0.05]"
                      : "text-stone-800 hover:bg-stone-50"
              }`}
            >
              {r.typed ? <Plus className="w-3.5 h-3.5 shrink-0 opacity-70" /> : <Stethoscope className="w-3.5 h-3.5 shrink-0 opacity-60" />}
              <span className={`truncate ${r.typed ? "font-semibold" : ""}`}>{r.label}</span>
              {r.disabled && <span className="ml-auto text-[11px] shrink-0">already added</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Page ───────────────────────────────────────────────────────────────────

export function PortingAssistPage({ theme, pedSuggestions = [] }: PortingAssistPageProps) {
  const dark = theme === "dark";

  // Plan lists
  const [planOptions, setPlanOptions] = useState<PlanOption[]>([]);
  const [canEditPlans, setCanEditPlans] = useState(false);
  const [plansReady, setPlansReady] = useState(true);
  const [plansError, setPlansError] = useState("");
  const [manageOpen, setManageOpen] = useState(false);

  // Policy (shared by every member)
  const [currentPlan, setCurrentPlan] = useState("");
  const [currentPlanCustom, setCurrentPlanCustom] = useState("");
  const [startDate, setStartDate] = useState("");
  /** Ticked porting plans (names from the porting list). One result covers all of them. */
  const [portingPlans, setPortingPlans] = useState<string[]>([]);
  const plansDefaulted = useRef(false);
  const [portingOther, setPortingOther] = useState(false);
  const [portingPlanCustom, setPortingPlanCustom] = useState("");
  const [wpOpen, setWpOpen] = useState(false);
  const [initialDays, setInitialDays] = useState(String(DEFAULT_INITIAL_WAITING_DAYS));
  const [specificYears, setSpecificYears] = useState(String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS));
  const [pedYears, setPedYears] = useState(String(DEFAULT_PED_WAITING_YEARS));

  // Cover (one plan, shared by every member)
  const [baseSi, setBaseSi] = useState("");
  const [bonus, setBonus] = useState("");
  const [siOpen, setSiOpen] = useState(false);
  const [siChanges, setSiChanges] = useState<SiChangeRow[]>([]);
  const [newSi, setNewSi] = useState("");

  // Members
  const [members, setMembers] = useState<MemberForm[]>(() => [newMember()]);
  /** Member whose PED editor row is open (table layout). */
  const [editingId, setEditingId] = useState<string | null>(null);

  const [outcomes, setOutcomes] = useState<MemberOutcome[] | null>(null);
  const [resultKey, setResultKey] = useState("");
  const [errors, setErrors] = useState<string[]>([]);

  const loadPlans = async (all: boolean) => {
    try {
      const res = await fetch(`/api/porting-assist/plan-options${all ? "?all=1" : ""}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || "Could not load the plan lists.");
      const opts = body.options as PlanOption[];
      setPlanOptions(opts);
      if (!plansDefaulted.current) {
        plansDefaulted.current = true;
        setPortingPlans(defaultPortingPlans(opts));
      }
      setCanEditPlans(!!body.canEdit);
      setPlansReady(body.storageReady !== false);
      setPlansError("");
    } catch (err) {
      setPlansError(err instanceof Error ? err.message : "Could not load the plan lists.");
    }
  };
  useEffect(() => {
    void loadPlans(false);
  }, []);

  // ─── Derived ──────────────────────────────────────────────────────────────
  const today = todayLocal();
  const pyRaw = startDate ? getPolicyYearInfo(startDate, today) : null;
  const py: PolicyYearInfo | null = pyRaw && typeof pyRaw === "object" ? pyRaw : null;

  const planChoices = (list: ListType, exclude = ""): CustomSelectOption[] => [
    { value: "", label: "-- Select plan --" },
    ...planOptions
      .filter((o) => o.listType === list && o.active && !samePlan(o.name, exclude))
      .map((o) => ({ value: o.name, label: o.name })),
    { value: CUSTOM, label: "Other (type name)" },
  ];
  const currentPlanName = currentPlan === CUSTOM ? currentPlanCustom.trim() : currentPlan;
  // The current plan can't be a porting target, so it is left out (and hidden in the list) even if ticked.
  const portingChoices = planOptions.filter((o) => o.listType === "porting" && o.active && !samePlan(o.name, currentPlanName));
  const portingPlanNames = [
    ...portingChoices.filter((o) => portingPlans.some((n) => samePlan(n, o.name))).map((o) => o.name),
    ...(portingOther && portingPlanCustom.trim() ? [portingPlanCustom.trim()] : []),
  ];
  const portingPlanName = joinNames(portingPlanNames);
  const togglePortingPlan = (name: string) =>
    setPortingPlans((cur) => (cur.some((n) => samePlan(n, name)) ? cur.filter((n) => !samePlan(n, name)) : [...cur, name]));

  const joinYearOf = (m: MemberForm) => (m.coveredSince === "inception" ? 1 : toNum(m.coveredSinceYear));
  // A blank change row (shown ready to fill when the section opens) is ignored until something is entered.
  const filledChanges = siChanges.filter((c) => c.year || c.amount.trim());
  const history = filledChanges.length > 0;
  const latestBase = (() => {
    if (!history) return toNum(baseSi);
    const rows = [{ y: 1, a: toNum(baseSi) }, ...filledChanges.map((c) => ({ y: toNum(c.year), a: toNum(c.amount) }))].filter((r) => Number.isFinite(r.y) && Number.isFinite(r.a));
    rows.sort((a, b) => a.y - b.y);
    return rows.length ? rows[rows.length - 1].a : NaN;
  })();
  const bonusNum = bonus.trim() === "" ? 0 : toNum(bonus);
  const eligiblePreview = Number.isFinite(latestBase) ? latestBase + bonusNum : NaN;
  const newSiNum = toNum(newSi);
  const enhancedPreview = Number.isFinite(eligiblePreview) && Number.isFinite(newSiNum) ? Math.max(0, newSiNum - eligiblePreview) : NaN;
  // Cover given up by a reduction keeps the years it was held (engine: "earlier cover").
  const peakBase = history ? Math.max(toNum(baseSi), ...filledChanges.map((c) => toNum(c.amount)).filter((a) => Number.isFinite(a))) : toNum(baseSi);
  const earlierPreview = Number.isFinite(enhancedPreview) && Number.isFinite(peakBase) && Number.isFinite(latestBase) ? Math.min(enhancedPreview, Math.max(0, peakBase - latestBase)) : 0;

  const buildInput = (m: MemberForm): PortingInput => {
    const joinYear = joinYearOf(m);
    return {
      currentPolicyYear: py ? engineYearAtPorting(py) : NaN,
      joinedInPolicyYear: joinYear,
      sumInsuredSteps: history
        ? [{ fromPolicyYear: 1, baseSumInsured: toNum(baseSi) }, ...filledChanges.map((c) => ({ fromPolicyYear: toNum(c.year), baseSumInsured: toNum(c.amount) }))]
        : [{ fromPolicyYear: 1, baseSumInsured: toNum(baseSi) }],
      accruedBonus: bonusNum,
      newSumInsured: newSiNum,
      newPlanWaiting: { initialDays: toNum(initialDays), specificIllnessYears: toNum(specificYears), pedYears: toNum(pedYears) },
      illnesses: [],
      peds: namedPeds(m).map((p) => ({
        id: p.id,
        name: p.name,
        declaredInPolicyYear: p.declared === "new" ? null : p.declared === "join" ? joinYear : p.declared === "mid" ? NaN : toNum(p.declared),
        override: null,
      })),
    };
  };

  const currentKey = JSON.stringify([startDate, members.map((m) => [m.name, buildInput(m)]), currentPlanName, portingPlanName]);
  const stale = outcomes !== null && currentKey !== resultKey;

  const yearLabel = (policyYear: number) => py?.commencedYears.find((c) => c.policyYear === policyYear)?.label;
  /** Calendar-year label for a policy year, e.g. "2025". */
  const yearName = (policyYear: number) => yearLabel(policyYear) ?? `Year ${policyYear}`;

  const sharedProblem = (e: string) => /sum insured|bonus|waiting period|policy year must|change/i.test(e) && !/PED|declared|override|added/i.test(e);

  /** Engine wording names internal fields ("base sum insured"); point at the field the user actually sees. */
  const friendlyCoverError = (e: string) => {
    if (e.startsWith("Every base sum insured")) return !(toNum(baseSi) > 0) ? "Enter the current sum insured (more than ₹0)." : "Every sum insured change needs an amount more than ₹0.";
    if (e.startsWith("New plan sum insured") && !newSi.trim()) return "Enter the new sum insured.";
    return e;
  };

  const calculate = () => {
    const problems: string[] = [];
    if (!startDate) problems.push("Enter the current policy start date.");
    else if (pyRaw === "invalid") problems.push("The policy start date is not a valid date.");
    else if (pyRaw === "future") problems.push("The policy start date can't be in the future.");
    const many = members.length > 1;
    const dupes = new Set(members.filter((m) => relationTaken(members, m.id, m.name)).map((m) => titleCase(relationBase(m.name))));
    for (const d of dupes) problems.push(`${d} can be added only once. Change the relationship of the extra member.`);
    if (portingPlanNames.some((n) => samePlan(n, currentPlanName))) problems.push("The porting plan can't be the same as the current plan.");
    members.forEach((m, i) => {
      const who = many ? `${memberLabel(members, i)}: ` : "";
      const own: string[] = [];
      if (m.coveredSince === "other" && !m.coveredSinceYear) own.push("Choose the year this person was added to the policy.");
      if (namedPeds(m).some((p, j, all) => all.findIndex((x) => samePlan(x.name, p.name)) !== j)) own.push("The same PED is added twice. Remove the duplicate.");
      if (namedPeds(m).some((p) => p.declared === "")) own.push("Choose when each PED was declared.");
      if (namedPeds(m).some((p) => p.declared === "mid")) own.push("Choose the policy year for each PED declared during the policy.");
      if (py) own.push(...validatePortingInput(buildInput(m)).filter((e) => !e.includes("choose the policy year it was declared")));
      // Cover problems are the same for every member: list them once, without a name.
      for (const e of new Set(own.map(friendlyCoverError))) problems.push(sharedProblem(e) ? e : who + e);
    });
    const unique = [...new Set(problems)];
    setErrors(unique);
    if (unique.length || !py) {
      setOutcomes(null);
      return;
    }
    setOutcomes(
      members.map((m, i) => ({
        id: m.id,
        label: memberLabel(members, i),
        result: calculatePorting(buildInput(m)),
        coveredNote: m.coveredSince === "inception" ? "covered since inception" : `covered since ${yearName(joinYearOf(m))}`,
      })),
    );
    setResultKey(currentKey);
  };

  const resetAll = () => {
    const fresh = newMember();
    setCurrentPlan("");
    setCurrentPlanCustom("");
    setStartDate("");
    setPortingPlans(defaultPortingPlans(planOptions));
    setPortingOther(false);
    setPortingPlanCustom("");
    setWpOpen(false);
    setInitialDays(String(DEFAULT_INITIAL_WAITING_DAYS));
    setSpecificYears(String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS));
    setPedYears(String(DEFAULT_PED_WAITING_YEARS));
    setBaseSi("");
    setBonus("");
    setSiOpen(false);
    setSiChanges([]);
    setNewSi("");
    setMembers([fresh]);
    setEditingId(null);
    setOutcomes(null);
    setErrors([]);
  };

  // Member helpers
  const updateMember = (id: string, patch: Partial<MemberForm> | ((m: MemberForm) => Partial<MemberForm>)) =>
    setMembers((list) => list.map((m) => (m.id === id ? { ...m, ...(typeof patch === "function" ? patch(m) : patch) } : m)));
  const addMember = () => {
    const m = newMember();
    setMembers((list) => [...list, m]);
  };
  const removeMember = (id: string) => {
    const rest = members.filter((m) => m.id !== id);
    const list = rest.length ? rest : [newMember()];
    setMembers(list);
    if (editingId === id) setEditingId(null);
  };

  // ─── Styles ───────────────────────────────────────────────────────────────
  // Light theme: solid near-white cards on the app's blue-grey page, with a
  // fine border and a restrained shadow (same baseline as Declaration Assist
  // and Cover Projection Assist). Dark theme unchanged.
  const cardCls = `rounded-xl border ${
    dark ? "bg-white/[0.03] border-white/[0.08]" : "bg-[#fdfeff] border-[#d3dae5] shadow-[0_1px_2px_rgba(15,23,42,0.04),0_6px_18px_rgba(15,23,42,0.05)]"
  }`;
  const divider = dark ? "border-white/[0.08]" : "border-[#dfe5ed]";
  const inputCls = `w-full rounded-lg border px-3 py-[7px] text-[13.5px] font-medium outline-none transition-colors focus:border-[#117FDA] focus:ring-2 focus:ring-[#117FDA]/15 ${
    dark ? "bg-[var(--input-bg)] border-[var(--input-border)] text-[#eff6ff] placeholder:text-stone-400 hover:border-[var(--input-border-hover)]" : "bg-[var(--input-bg)] border-[var(--input-border)] text-stone-850 placeholder:text-stone-400 hover:border-[var(--input-border-hover)]"
  }`;
  const linkBtnCls = `text-[12px] font-semibold cursor-pointer inline-flex items-center gap-1 ${dark ? "text-blue-300 hover:text-blue-200" : "text-blue-700 hover:text-blue-800"}`;
  const ghostBtnCls = `rounded-lg border px-3.5 py-2 text-[13px] font-bold cursor-pointer inline-flex items-center gap-1.5 ${
    dark ? "border-white/15 text-stone-200 hover:bg-white/5" : "border-stone-300 text-stone-700 hover:bg-stone-50"
  }`;
  const iconBtnCls = `p-1.5 rounded-lg cursor-pointer ${dark ? "text-red-300 hover:bg-red-500/10" : "text-red-600 hover:bg-red-50"}`;
  // Light: dark navy headings, slate supporting text.
  const textMain = dark ? "text-white" : "text-[#0f2a4a]";
  const textMuted = dark ? "text-stone-400" : "text-[#5b6b80]";
  const checkLabelCls = `inline-flex items-center gap-2 cursor-pointer text-[12.5px] font-semibold ${dark ? "text-stone-200" : "text-[#334155]"}`;

  // Amount field: digits only, with the amount in words shown inside the
  // field on the right, so every amount field stays one line tall and the
  // row lines up whether or not a value has been typed.
  const amountInput = (value: string, set: (v: string) => void, placeholder: string, label?: string) => {
    const n = toNum(value);
    const words = Number.isFinite(n) && n > 0 ? formatInr(n) : "";
    return (
      <div className="relative">
        <input
          className={`${inputCls} tabular-nums`}
          style={words ? { paddingRight: `${Math.min(14, words.length) * 0.62 + 1.5}em` } : undefined}
          inputMode="numeric"
          aria-label={label}
          // Shown with Indian digit grouping (10,00,000); stored as plain digits.
          value={Number.isFinite(n) ? n.toLocaleString("en-IN") : value}
          onChange={(e) => set(digitsOnly(e.target.value))}
          placeholder={placeholder}
        />
        {words && (
          <span className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12px] font-semibold whitespace-nowrap ${dark ? "text-[#7fe9fa]" : "text-[#2f5a8f]"}`}>
            {words}
          </span>
        )}
      </div>
    );
  };

  const laterYearOptions = (placeholder: string): CustomSelectOption[] => [
    { value: "", label: py ? placeholder : "Enter start date first" },
    ...(py ? py.commencedYears.filter((y) => y.policyYear > 1).map((y) => ({ value: String(y.policyYear), label: `${y.label} (from ${formatDate(y.start)})` })) : []),
  ];

  const wpIsDefault =
    initialDays === String(DEFAULT_INITIAL_WAITING_DAYS) && specificYears === String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS) && pedYears === String(DEFAULT_PED_WAITING_YEARS);

  // ─── Shared bits for the four cards ─────────────────────────────────────
  const iconTileCls = `w-11 h-11 shrink-0 rounded-xl inline-flex items-center justify-center border ${
    dark ? "bg-[#00D3F3]/10 border-[#00D3F3]/25 text-[#5ee6fb]" : "bg-[#e8f0fa] border-[#c9d9ee] text-[#2f5a8f]"
  }`;
  const card = (icon: ReactNode, title: string, desc: ReactNode, children: ReactNode, opts?: { right?: ReactNode; className?: string; headClassName?: string }) => (
    <section className={`${cardCls} p-4 sm:p-5 min-w-0 ${opts?.className ?? ""}`}>
      <div className={`flex flex-wrap items-start justify-between gap-3 ${opts?.headClassName ?? "mb-4"}`}>
        <div className="flex items-start gap-3 min-w-0">
          <span className={iconTileCls}>{icon}</span>
          <div className="min-w-0 pt-0.5">
            <h2 className={`text-[17px] font-bold leading-tight tracking-tight ${textMain}`}>{title}</h2>
            <p className={`text-[12.5px] mt-0.5 ${textMuted}`}>{desc}</p>
          </div>
        </div>
        {opts?.right}
      </div>
      {children}
    </section>
  );
  const insetCls = `rounded-xl border ${dark ? "bg-white/[0.025] border-white/[0.08]" : "bg-[#f4f7fb] border-[#dce3ec]"}`;
  const pillBtnCls = `rounded-lg border px-3.5 py-2 text-[13px] font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
    dark ? "border-[#00D3F3]/35 bg-[#00D3F3]/10 text-[#7fe9fa] hover:bg-[#00D3F3]/15" : "border-[#2f5a8f]/30 bg-[#e8f0fa] text-[#2f5a8f] hover:bg-[#dbe7f6]"
  }`;
  const planChipCls = (on: boolean) =>
    `inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-[7px] text-[13px] font-semibold cursor-pointer transition-colors ${
      on
        ? dark
          ? "border-[#00D3F3]/50 bg-[#00D3F3]/12 text-[#bff6fd]"
          : "border-[#2f5a8f] bg-[#e8f0fa] text-[#1f4a7a]"
        : dark
          ? "border-[var(--input-border)] bg-[var(--input-bg)] text-stone-300 hover:border-[var(--input-border-hover)]"
          : "border-[var(--input-border)] bg-[var(--input-bg)] text-stone-600 hover:border-[var(--input-border-hover)]"
    }`;
  const planTickCls = (on: boolean) =>
    `w-4 h-4 rounded-[4px] border inline-flex items-center justify-center shrink-0 ${
      on ? (dark ? "bg-[#00D3F3] border-[#00D3F3] text-[#04202c]" : "bg-[#2f5a8f] border-[#2f5a8f] text-white") : dark ? "border-white/30" : "border-stone-400"
    }`;
  const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

  // Coverage start = the policy year the member joined. "1" = since inception.
  const coverageStartOptions: CustomSelectOption[] = [
    { value: "1", label: "Year 1 (Inception)" },
    ...(py ? py.commencedYears.filter((y) => y.policyYear > 1).map((y) => ({ value: String(y.policyYear), label: `Year ${y.policyYear} (from ${formatDate(y.start)})` })) : []),
  ];
  const coverageStartValue = (m: MemberForm) => (m.coveredSince === "inception" ? "1" : m.coveredSinceYear);

  const relationOptions = (m: MemberForm): CustomSelectOption[] => [
    { value: "", label: "-- Select --" },
    ...RELATION_SUGGESTIONS.map((r) => {
      const taken = relationBase(m.name) !== r.toLowerCase() && relationTaken(members, m.id, r);
      return { value: r, label: taken ? `${r} (already added)` : r, disabled: taken };
    }),
    { value: CUSTOM, label: "Other (type)" },
  ];
  const relationValue = (m: MemberForm) => {
    if (m.relOther) return CUSTOM;
    const hit = RELATION_SUGGESTIONS.find((r) => r.toLowerCase() === relationBase(m.name));
    return hit ?? (m.name.trim() ? CUSTOM : "");
  };

  /** Short chip text for when a PED was declared: Y1, Y3, "at porting". */
  const pedWhen = (m: MemberForm, p: PedRow): { text: string; missing: boolean } => {
    if (p.declared === "join") return { text: `Y${joinYearOf(m)}`, missing: !Number.isFinite(joinYearOf(m)) };
    if (p.declared === "new") return { text: "at porting", missing: false };
    if (p.declared === "" || p.declared === "mid") return { text: "when?", missing: true };
    return { text: `Y${p.declared}`, missing: false };
  };

  // ─── PED editor (opens under a member's row) ─────────────────────────────
  const pedEditor = (m: MemberForm, idx: number) => {
    const joinYear = joinYearOf(m);
    const joinIsValid = Number.isInteger(joinYear) && joinYear >= 1;
    const setPeds = (fn: (rows: PedRow[]) => PedRow[]) =>
      updateMember(m.id, (cur) => {
        const peds = fn(cur.peds);
        return { peds, hasPed: peds.length ? "yes" : "no" };
      });
    const pedDeclaredOptions: CustomSelectOption[] = [
      { value: "", label: "-- When declared --" },
      { value: "join", label: m.coveredSince === "inception" ? "At inception (Year 1)" : `When added${joinIsValid ? ` (Year ${joinYear})` : ""}` },
      { value: "mid", label: "During the policy (choose year)" },
      { value: "new", label: "Disclosing now, at porting" },
    ];
    const midYears = py && joinIsValid ? py.commencedYears.filter((y) => y.policyYear > joinYear) : [];
    const pedYearOptions: CustomSelectOption[] = [
      { value: "mid", label: !py ? "Enter inception date first" : midYears.length ? "-- Policy year --" : "No later policy year yet" },
      ...midYears.map((y) => ({ value: String(y.policyYear), label: `Year ${y.policyYear} (from ${formatDate(y.start)})` })),
    ];
    const pedMode = (d: string) => (d === "" || d === "join" || d === "new" ? d : "mid");
    const prev = idx > 0 ? members[idx - 1] : null;
    const close = () => {
      setPeds((rows) => rows.filter((r) => r.name.trim()));
      setEditingId(null);
    };

    return (
      <div className={`${insetCls} p-3.5 space-y-2.5`}>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className={`text-[13px] font-semibold ${textMain}`}>Pre-existing diseases · Member {idx + 1}</span>
          {prev && (
            <label className={checkLabelCls}>
              <input
                type="checkbox"
                checked={m.sameAsPrevious}
                onChange={(e) => {
                  const on = e.target.checked;
                  updateMember(m.id, (cur) => (on ? { ...copyMemberDetails(prev, cur), sameAsPrevious: true } : { sameAsPrevious: false }));
                }}
              />
              Same details as Member {idx}
            </label>
          )}
        </div>
        {m.peds.length === 0 && <p className={`text-[12px] ${textMuted}`}>No PEDs. Use “Add PED” to add one.</p>}
        {m.peds.map((p) => (
          <div key={p.id} className="grid grid-cols-1 md:grid-cols-3 gap-x-4 gap-y-2 items-center">
            <div className="min-w-0">
              <PedNameInput
                value={p.name}
                onChange={(v) => setPeds((rows) => rows.map((r) => (r.id === p.id ? { ...r, name: v } : r)))}
                suggestions={pedSuggestions}
                taken={m.peds.filter((r) => r.id !== p.id).map((r) => r.name)}
                inputCls={inputCls}
                dark={dark}
                autoFocus={!p.name}
              />
              {p.name.trim() && m.peds.some((r) => r.id !== p.id && samePlan(r.name, p.name)) && (
                <p className="text-[11.5px] mt-1 text-red-600 dark:text-red-300">Already added for this member.</p>
              )}
            </div>
            <CustomSelect
              value={pedMode(p.declared)}
              onChange={(v) => setPeds((rows) => rows.map((r) => (r.id === p.id ? { ...r, declared: v === "mid" && pedMode(r.declared) === "mid" ? r.declared : v } : r)))}
              options={pedDeclaredOptions}
              theme={theme}
            />
            <div className="flex items-center gap-2 min-w-0">
              {pedMode(p.declared) === "mid" && (
                <div className="flex-1 min-w-0">
                  <CustomSelect value={p.declared} onChange={(v) => setPeds((rows) => rows.map((r) => (r.id === p.id ? { ...r, declared: v } : r)))} options={pedYearOptions} theme={theme} />
                </div>
              )}
              <button type="button" className={`${iconBtnCls} shrink-0 ${pedMode(p.declared) === "mid" ? "" : "ml-auto md:ml-0"}`} title="Remove PED" onClick={() => setPeds((rows) => rows.filter((r) => r.id !== p.id))}>
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-3 pt-0.5">
          <button type="button" className={linkBtnCls} onClick={() => setPeds((rows) => [...rows, newPed()])}>
            <Plus className="w-3.5 h-3.5" /> Add another PED
          </button>
          <button type="button" className={`${ghostBtnCls} !py-1 !px-3 !text-[12px] ml-auto`} onClick={close}>
            Done
          </button>
        </div>
      </div>
    );
  };

  // Member table: Member | Relationship | Coverage start | PEDs | Actions.
  // Below md each member becomes a stacked block with its own small labels.
  const memberGridCls = "md:grid md:grid-cols-[minmax(96px,0.7fr)_minmax(150px,1fr)_minmax(170px,1.15fr)_minmax(0,2.2fr)_72px] md:items-center md:gap-x-4";
  const cellLabel = (t: string) => <span className={`md:hidden block text-[11.5px] font-semibold mb-1 ${textMuted}`}>{t}</span>;

  const memberRow = (m: MemberForm, idx: number) => {
    const editing = editingId === m.id;
    const peds = m.peds.filter((p) => p.name.trim());
    const openEditor = (addNew: boolean) => {
      if (addNew) updateMember(m.id, (cur) => ({ peds: [...cur.peds.filter((p) => p.name.trim()), newPed()], hasPed: "yes" }));
      setEditingId(m.id);
    };
    return (
      <div key={m.id} className={`px-4 py-3 ${idx > 0 ? `border-t ${divider}` : ""}`}>
        <div className={`${memberGridCls} space-y-3 md:space-y-0`}>
          <div className={`flex items-center gap-2 text-[13.5px] font-semibold ${textMain}`}>
            <User className={`w-4 h-4 shrink-0 ${dark ? "text-[#5ee6fb]" : "text-[#2f5a8f]"}`} />
            <span className="truncate">Member {idx + 1}</span>
            {members.length > 1 && (
              <button type="button" className={`${iconBtnCls} md:hidden ml-auto`} title="Remove member" onClick={() => removeMember(m.id)}>
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="min-w-0">
            {cellLabel("Relationship")}
            <CustomSelect
              value={relationValue(m)}
              onChange={(v) => updateMember(m.id, v === CUSTOM ? { relOther: true, name: RELATION_SUGGESTIONS.some((r) => r.toLowerCase() === relationBase(m.name)) ? "" : m.name } : { relOther: false, name: v })}
              options={relationOptions(m)}
              theme={theme}
            />
            {relationValue(m) === CUSTOM && (
              <input className={`${inputCls} mt-1.5`} value={m.name} onChange={(e) => updateMember(m.id, { name: e.target.value })} placeholder="e.g., Father-in-law" aria-label="Relationship" />
            )}
            {relationTaken(members, m.id, m.name) && <p className="text-[11.5px] mt-1 text-red-600 dark:text-red-300">{titleCase(relationBase(m.name))} can be added only once.</p>}
          </div>
          <div className="min-w-0">
            {cellLabel("Coverage start (policy year)")}
            <CustomSelect
              value={coverageStartValue(m)}
              onChange={(v) => updateMember(m.id, v === "1" ? { coveredSince: "inception", coveredSinceYear: "" } : { coveredSince: "other", coveredSinceYear: v })}
              options={m.coveredSince === "other" && !m.coveredSinceYear ? [{ value: "", label: "-- Select year --" }, ...coverageStartOptions] : coverageStartOptions}
              theme={theme}
            />
          </div>
          <div className="min-w-0">
            {cellLabel("Pre-existing diseases (PEDs)")}
            <div className="flex flex-wrap items-center gap-1.5">
              {peds.map((p) => {
                const w = pedWhen(m, p);
                return (
                  <span
                    key={p.id}
                    className={`inline-flex items-center gap-1 rounded-md border pl-2.5 pr-1 py-1 text-[12.5px] font-semibold max-w-full ${
                      w.missing
                        ? dark
                          ? "border-amber-400/40 bg-amber-400/10 text-amber-200"
                          : "border-amber-300 bg-amber-50 text-amber-800"
                        : dark
                          ? "border-[#00D3F3]/30 bg-[#00D3F3]/10 text-[#7fe9fa]"
                          : "border-[#c9d9ee] bg-[#e8f0fa] text-[#1f4a7a]"
                    }`}
                  >
                    <button type="button" className="truncate cursor-pointer text-left" title="Edit PED" onClick={() => openEditor(false)}>
                      {p.name.trim()} ({w.text})
                    </button>
                    <button
                      type="button"
                      className="p-0.5 rounded cursor-pointer opacity-70 hover:opacity-100"
                      title={`Remove ${p.name.trim()}`}
                      onClick={() =>
                        updateMember(m.id, (cur) => {
                          const rest = cur.peds.filter((r) => r.id !== p.id);
                          return { peds: rest, hasPed: rest.length ? "yes" : "no" };
                        })
                      }
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                );
              })}
              <button
                type="button"
                onClick={() => openEditor(true)}
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[12.5px] font-semibold cursor-pointer transition-colors ${
                  dark ? "border-white/20 text-stone-200 hover:bg-white/[0.06]" : "border-stone-300 text-stone-700 hover:bg-stone-50"
                }`}
              >
                <Plus className="w-3.5 h-3.5" /> Add PED
              </button>
            </div>
          </div>
          <div className="hidden md:flex items-center justify-end gap-1">
            <button
              type="button"
              className={`p-1.5 rounded-lg cursor-pointer ${dark ? "text-[#5ee6fb] hover:bg-[#00D3F3]/10" : "text-[#2f5a8f] hover:bg-[#e8f0fa]"}`}
              title="Edit PEDs"
              aria-expanded={editing}
              onClick={() => (editing ? setEditingId(null) : openEditor(false))}
            >
              <Pencil className="w-4 h-4" />
            </button>
            <button type="button" className={`${iconBtnCls} disabled:opacity-30 disabled:cursor-not-allowed`} title="Remove member" disabled={members.length < 2} onClick={() => removeMember(m.id)}>
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
        {editing && <div className="mt-3">{pedEditor(m, idx)}</div>}
      </div>
    );
  };

  // Cover calculation (live, before Generate)
  const eligibleOk = Number.isFinite(eligiblePreview) && eligiblePreview > 0;
  const newSiOk = Number.isFinite(newSiNum) && newSiNum > 0;
  const eligiblePart = eligibleOk && newSiOk ? Math.min(eligiblePreview, newSiNum) : 0;
  const eligiblePct = eligibleOk && newSiOk ? Math.round((eligiblePart / newSiNum) * 100) : 0;
  const enhancedPct = eligibleOk && newSiOk ? 100 - eligiblePct : 0;
  const coverBox = (title: string, value: string, sub: string, tone: "green" | "amber" | "blue", tip?: string) => {
    const tones = {
      // Light: soft tints with a clear coloured edge, so the three amounts stay distinct without shouting.
      green: dark ? "border-emerald-400/60 bg-emerald-500/10" : "border-[#8fd1b0] bg-[#f1faf5]",
      amber: dark ? "border-amber-400/60 bg-amber-500/10" : "border-[#e9c37a] bg-[#fff8eb]",
      blue: dark ? "border-sky-400/50 bg-sky-500/10" : "border-[#b6c9e2] bg-[#f0f5fb]",
    };
    const subTone = { green: dark ? "text-emerald-300" : "text-[#17694a]", amber: dark ? "text-amber-200" : "text-[#8a5a06]", blue: textMuted };
    return (
      <div className={`rounded-xl border-[1.5px] px-4 py-3 min-w-0 ${tones[tone]}`}>
        <div className={`flex items-center gap-1.5 text-[13px] font-semibold ${textMain}`}>
          {title}
          {tip && (
            <span title={tip} className="inline-flex">
              <Info className={`w-3.5 h-3.5 ${textMuted}`} />
            </span>
          )}
        </div>
        <div className={`text-[24px] font-extrabold tracking-tight leading-tight mt-0.5 tabular-nums ${textMain}`}>{value}</div>
        {sub && <div className={`text-[12px] mt-0.5 ${subTone[tone]}`}>{sub}</div>}
      </div>
    );
  };

  const wpEditInput = (value: string, set: (v: string) => void, max: number, label: string) => (
    <input className={`${inputCls} !w-16 !px-2 !py-1 text-center`} inputMode="numeric" aria-label={label} value={value} onChange={(e) => set(digitsOnly(e.target.value).slice(0, max))} />
  );
  const wpStat = (icon: ReactNode, label: string, value: string, unit: string, edit: ReactNode) => (
    <div className="flex items-center gap-3 min-w-0 px-1">
      <span className={dark ? "text-[#5ee6fb]" : "text-[#2f5a8f]"}>{icon}</span>
      <div className="min-w-0">
        <div className={`text-[12px] ${textMuted}`}>{label}</div>
        {wpOpen ? (
          <div className="flex items-center gap-1.5 mt-0.5">
            {edit}
            <span className={`text-[12.5px] ${textMuted}`}>{unit}</span>
          </div>
        ) : (
          <div className={`text-[15px] font-bold ${textMain}`}>
            {value || "–"} {unit}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-stone-200 dark:border-stone-800">
        <div className="flex items-center gap-3 min-w-0">
          <ShieldCheck className={`w-9 h-9 shrink-0 ${dark ? "text-[#22d3ee]" : "text-[#2f5a8f]"}`} strokeWidth={1.75} />
          <div className="min-w-0">
            <h1 className={`text-page-title tracking-tight ${textMain}`}>Porting Assist</h1>
            <p className="text-xs mt-0.5 font-semibold text-content-muted">Calculate waiting-period carry forward when porting a health insurance policy.</p>
          </div>
        </div>
        {canEditPlans && (
          <button
            type="button"
            className={pillBtnCls}
            aria-expanded={manageOpen}
            onClick={() => {
              const open = !manageOpen;
              setManageOpen(open);
              void loadPlans(open);
            }}
          >
            <Settings2 className="w-4 h-4" /> Configure plans
          </button>
        )}
      </div>

      <div className="porting-form space-y-4 pb-8 pt-4">
        {plansError && (
          <div className={`text-xs font-semibold px-3 py-2 rounded-lg border flex items-center gap-2 ${dark ? "bg-red-500/10 border-red-500/30 text-red-300" : "bg-red-50 border-red-200 text-red-700"}`}>
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {plansError}
          </div>
        )}

        {manageOpen && canEditPlans && (
          <ManagePlanLists
            dark={dark}
            options={planOptions}
            storageReady={plansReady}
            onChanged={() => loadPlans(true)}
            onClose={() => {
              setManageOpen(false);
              void loadPlans(false);
            }}
            inputCls={inputCls}
            linkBtnCls={linkBtnCls}
            cardCls={cardCls}
          />
        )}

        {/* Row 1: existing policy | new porting policy */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
          {card(
            <FileText className="w-5 h-5" />,
            "1. Existing Policy",
            "Your current health insurance policy details",
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-x-4 gap-y-4">
                <Field dark={dark} label="Current insurer / plan">
                  <CustomSelect value={currentPlan} onChange={setCurrentPlan} options={planChoices("current")} theme={theme} searchable />
                  {currentPlan === CUSTOM && <input className={`${inputCls} mt-1.5`} value={currentPlanCustom} onChange={(e) => setCurrentPlanCustom(e.target.value)} placeholder="Type the plan name" />}
                </Field>
                <Field dark={dark} label="Policy inception date">
                  <DateInputDMY theme={theme} value={startDate} onChange={setStartDate} max={toIso(today)} displayClassName={`${inputCls} flex items-center justify-between gap-2 cursor-pointer`} wrapperClassName="relative w-full" />
                </Field>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-4">
                <Field dark={dark} label="Current policy year">
                  {/* Worked out from the inception date, so it can't disagree with it. */}
                  <div
                    className={`${inputCls} !cursor-default flex items-center justify-between gap-2 !bg-transparent border-dashed`}
                    title={py ? `Policy age at porting: ${yearsText(py.completedYearsAtPorting)}` : undefined}
                  >
                    <span className={py ? "" : "text-stone-400"}>{py ? `Year ${py.runningPolicyYear}` : startDate ? (pyRaw === "future" ? "Date is in the future" : "Invalid date") : "From inception date"}</span>
                    {py && <span className={`text-[11.5px] font-semibold whitespace-nowrap ${textMuted}`}>auto</span>}
                  </div>
                </Field>
                <Field dark={dark} label={history ? "Sum insured at start (₹)" : "Base sum insured (₹)"}>
                  {amountInput(baseSi, setBaseSi, "e.g., 10,00,000")}
                </Field>
                <Field dark={dark} label="Accrued bonus (₹)">
                  {amountInput(bonus, setBonus, "e.g., 5,00,000")}
                </Field>
              </div>
              {py && (
                <p className={`text-[12px] -mt-1 ${textMuted}`}>
                  Policy age at porting: <b className={textMain}>{yearsText(py.completedYearsAtPorting)}</b>
                </p>
              )}
              <div className={insetCls}>
                <button type="button" className="w-full flex items-center gap-3 px-4 py-3 cursor-pointer text-left" aria-expanded={siOpen} onClick={() => {
                    const open = !siOpen;
                    setSiOpen(open);
                    // Opening shows the first change ready to fill: no extra "Add change" click.
                    if (open && siChanges.length === 0) setSiChanges([{ id: newId(), year: "", amount: "" }]);
                  }}>
                  <TrendingUp className={`w-5 h-5 shrink-0 ${dark ? "text-[#5ee6fb]" : "text-[#2f5a8f]"}`} />
                  <span className={`text-[13.5px] font-semibold ${textMain}`}>Historical sum insured changes</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${dark ? "bg-[#00D3F3]/10 text-[#7fe9fa]" : "bg-[#e8f0fa] text-[#2f5a8f]"}`}>
                    {filledChanges.length ? `${filledChanges.length} change${filledChanges.length === 1 ? "" : "s"}` : "If applicable"}
                  </span>
                  <ChevronRight className={`w-4 h-4 ml-auto shrink-0 transition-transform ${siOpen ? "rotate-90" : ""} ${textMuted}`} />
                </button>
                {siOpen && (
                  <div className={`px-4 pb-3.5 pt-3 space-y-2 border-t ${divider}`}>
                    {siChanges.map((c) => (
                      <div key={c.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-x-3 gap-y-2 items-center">
                        <CustomSelect value={c.year} onChange={(v) => setSiChanges((rows) => rows.map((r) => (r.id === c.id ? { ...r, year: v } : r)))} options={laterYearOptions("-- From year --")} theme={theme} />
                        {amountInput(c.amount, (v) => setSiChanges((rows) => rows.map((r) => (r.id === c.id ? { ...r, amount: v } : r))), "New sum insured (₹)", "New sum insured")}
                        <button type="button" className={iconBtnCls} title="Remove" onClick={() => setSiChanges((rows) => rows.filter((r) => r.id !== c.id))}>
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                    <div className="flex flex-wrap items-center gap-3">
                      <button type="button" className={linkBtnCls} onClick={() => setSiChanges((rows) => [...rows, { id: newId(), year: "", amount: "" }])}>
                        <Plus className="w-3.5 h-3.5" /> {siChanges.length ? "Add another change" : "Add change"}
                      </button>
                      <span className={`text-[11.5px] ${textMuted}`}>
                        {history ? `Current sum insured: ${Number.isFinite(latestBase) ? formatInr(latestBase) : "—"}. ` : "Only if the sum insured changed during the policy. "}
                        An increase counts only from the year it took effect; a reduction keeps the years the higher cover was held.
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>,
          )}

          {card(
            <ArrowLeftRight className="w-5 h-5" />,
            "2. New Porting Policy",
            "The policy you intend to port to",
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-x-4 gap-y-4">
                <Field dark={dark} label="New insurer / plans">
                  {/* Tick one or more: plans recommended together share one result. */}
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Porting plans">
                    {portingChoices.map((o) => {
                      const on = portingPlans.some((n) => samePlan(n, o.name));
                      return (
                        <button key={o.id} type="button" aria-pressed={on} className={planChipCls(on)} onClick={() => togglePortingPlan(o.name)}>
                          <span className={planTickCls(on)}>{on && <Check className="w-3 h-3" strokeWidth={3} />}</span>
                          {o.name}
                        </button>
                      );
                    })}
                    <button type="button" aria-pressed={portingOther} className={planChipCls(portingOther)} onClick={() => setPortingOther((v) => !v)}>
                      <span className={planTickCls(portingOther)}>{portingOther && <Check className="w-3 h-3" strokeWidth={3} />}</span>
                      Other
                    </button>
                  </div>
                  {portingOther && <input className={`${inputCls} mt-1.5`} value={portingPlanCustom} onChange={(e) => setPortingPlanCustom(e.target.value)} placeholder="Type the plan name" />}
                  {portingPlanNames.length > 1 && <p className={`text-[11.5px] mt-1.5 ${textMuted}`}>One combined result for {portingPlanNames.length} plans (same waiting periods).</p>}
                </Field>
                <Field dark={dark} label="New sum insured (₹)">
                  {amountInput(newSi, setNewSi, "e.g., 20,00,000")}
                </Field>
              </div>
              <div className={`${insetCls} px-4 py-3`}>
                <div className="flex items-center gap-2 mb-3">
                  <Settings2 className={`w-[18px] h-[18px] ${dark ? "text-[#5ee6fb]" : "text-[#2f5a8f]"}`} />
                  <span className={`text-[13.5px] font-semibold ${textMain}`}>Waiting periods (new plan)</span>
                  {!wpIsDefault && <span className={`text-[11.5px] ${textMuted}`}>· customised</span>}
                  <div className="ml-auto flex items-center gap-3">
                    {wpOpen && !wpIsDefault && (
                      <button
                        type="button"
                        className={linkBtnCls}
                        onClick={() => {
                          setInitialDays(String(DEFAULT_INITIAL_WAITING_DAYS));
                          setSpecificYears(String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS));
                          setPedYears(String(DEFAULT_PED_WAITING_YEARS));
                        }}
                      >
                        Reset
                      </button>
                    )}
                    <button type="button" className={linkBtnCls} aria-expanded={wpOpen} onClick={() => setWpOpen((o) => !o)}>
                      {wpOpen ? (
                        <>
                          <Check className="w-3.5 h-3.5" /> Done
                        </>
                      ) : (
                        <>
                          <Pencil className="w-3.5 h-3.5" /> Edit
                        </>
                      )}
                    </button>
                  </div>
                </div>
                <div className={`grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-0 sm:divide-x ${dark ? "sm:divide-white/[0.08]" : "sm:divide-[var(--border)]"}`}>
                  {wpStat(<CalendarDays className="w-5 h-5" />, "Initial", initialDays, "days", wpEditInput(initialDays, setInitialDays, 3, "Initial waiting period, days"))}
                  <div className="sm:pl-3">{wpStat(<Layers className="w-5 h-5" />, "Specific illness", specificYears, "years", wpEditInput(specificYears, setSpecificYears, 2, "Specific illness waiting period, years"))}</div>
                  <div className="sm:pl-3">{wpStat(<HeartPulse className="w-5 h-5" />, "PED", pedYears, "years", wpEditInput(pedYears, setPedYears, 2, "PED waiting period, years"))}</div>
                </div>
              </div>
            </div>,
          )}
        </div>

        {/* Row 2: cover calculation */}
        {card(
          <Calculator className="w-5 h-5" />,
          "3. Cover Calculation",
          "Split of the new sum insured into eligible (ported) cover and enhanced cover",
          <div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {coverBox(
                "Eligible (ported) cover",
                eligibleOk ? inr(eligiblePreview) : "—",
                eligibleOk ? `(Base ${inr(latestBase)} + Bonus ${inr(bonusNum)})` : "Base sum insured + accrued bonus",
                "green",
                "Current base sum insured plus accrued bonus. This part keeps the waiting-period service already earned.",
              )}
              {coverBox(
                "Enhanced cover",
                Number.isFinite(enhancedPreview) ? (enhancedPreview > 0 ? inr(enhancedPreview) : "None") : "—",
                earlierPreview > 0 ? `(${inr(earlierPreview)} held earlier + ${inr(enhancedPreview - earlierPreview)} new)` : "(Additional cover)",
                "amber",
                earlierPreview > 0
                  ? "The part of the new sum insured above the eligible cover. Cover held before the sum insured was reduced keeps the years it was held; the rest starts fresh waiting periods."
                  : "The part of the new sum insured above the eligible cover. It starts fresh waiting periods.",
              )}
              {coverBox("New sum insured", newSiOk ? inr(newSiNum) : "—", "", "blue")}
            </div>
            <div className="mt-4">
              <div className={`h-3 rounded-full overflow-hidden flex ${dark ? "bg-white/[0.08]" : "bg-[#e5eaf1]"}`}>
                {eligiblePct > 0 && <div className="h-full" style={{ width: `${eligiblePct}%`, backgroundColor: "#10b981" }} />}
                {enhancedPct > 0 && <div className="h-full" style={{ width: `${enhancedPct}%`, backgroundColor: "#f59e0b" }} />}
              </div>
              <div className={`flex flex-wrap justify-between gap-2 mt-2 text-[12.5px] ${dark ? "text-stone-300" : "text-stone-600"}`}>
                <span>
                  <b className={`rounded px-1.5 py-0.5 mr-1.5 tabular-nums ${dark ? "bg-white/[0.08] text-white" : "bg-[#eef1f6] text-stone-800"}`}>{eligibleOk && newSiOk ? `${eligiblePct}%` : "–"}</b>
                  Eligible cover
                </span>
                <span>
                  <b className={`rounded px-1.5 py-0.5 mr-1.5 tabular-nums ${dark ? "bg-white/[0.08] text-white" : "bg-[#eef1f6] text-stone-800"}`}>{eligibleOk && newSiOk ? `${enhancedPct}%` : "–"}</b>
                  Enhanced cover
                </span>
              </div>
            </div>
          </div>,
        )}

        {/* Row 3: members table */}
        {card(
          <Users className="w-5 h-5" />,
          "4. Insured Members & Conditions",
          "Add all members covered in the policy and their pre-existing diseases (PEDs).",
          <>
            <div className={`rounded-xl border ${dark ? "border-white/[0.08]" : "border-[#d3dae5] bg-[#ffffff]"}`}>
              <div className={`hidden md:grid ${memberGridCls} px-4 py-2.5 rounded-t-xl border-b text-[12.5px] font-semibold ${divider} ${dark ? "bg-white/[0.03] text-stone-200" : "bg-[#f1f4f8] text-[#334155]"}`}>
                <span>Member</span>
                <span>Relationship</span>
                <span className="inline-flex items-center gap-1">
                  Coverage start (policy year)
                  <span title="The policy year this member was added. Year 1 = covered since inception." className="inline-flex">
                    <Info className={`w-3.5 h-3.5 ${textMuted}`} />
                  </span>
                </span>
                <span>Pre-existing diseases (PEDs)</span>
                <span className="text-right">Actions</span>
              </div>
              {members.map((m, i) => memberRow(m, i))}
            </div>
            <div className="flex flex-wrap items-center gap-3 mt-4">
              <PrimaryCtaButton theme={theme} onClick={calculate}>
                Generate
              </PrimaryCtaButton>
              <ClippedButton
                size="lg"
                onClick={resetAll}
                noTexture
                borderColor={dark ? "rgba(255,255,255,0.22)" : "#a9b7c8"}
                className={`px-6 text-xs font-mono uppercase font-bold tracking-[0.2em] ${dark ? "text-stone-100" : "text-[#1f2d3d]"}`}
                style={{
                  background: dark ? "#13263a" : "#ffffff",
                  // Same height as the Generate button next to it.
                  paddingTop: "clamp(8px, calc(1.2vh/var(--app-zoom,1)), 12px)",
                  paddingBottom: "clamp(8px, calc(1.2vh/var(--app-zoom,1)), 12px)",
                }}
              >
                Reset
              </ClippedButton>
              {members.length > 1 && <span className={`self-center text-[12px] ${textMuted}`}>One result for all {members.length} members.</span>}
            </div>
          </>,
          {
            right: (
              <button type="button" className={pillBtnCls} onClick={addMember} id="portingAddMember">
                <Plus className="w-4 h-4" /> Add Member
              </button>
            ),
          },
        )}

        {errors.length > 0 && (
          <div className={`rounded-xl border p-3 text-[13px] ${dark ? "bg-red-500/10 border-red-500/30 text-red-300" : "bg-red-50 border-red-200 text-red-700"}`}>
            <p className="font-bold mb-1">Please fix the following:</p>
            <ul className="list-disc pl-5 space-y-0.5">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        )}

        {outcomes && py && (
          <ResultView
            outcomes={outcomes}
            stale={stale}
            dark={dark}
            cardCls={cardCls}
            textMain={textMain}
            textMuted={textMuted}
            currentPlanName={currentPlanName}
            portingPlanName={portingPlanName}
            portingPlanNames={portingPlanNames}
            yearName={yearName}
            portingRenewal={formatDate(py.portingRenewal)}
            holdingSince={formatDate(py.commencedYears[0].start)}
          />
        )}
      </div>
    </>
  );
}

// ─── Manage plan lists ─────────────────────────────────────────────────────

function ManagePlanLists({
  dark,
  options,
  storageReady,
  onChanged,
  onClose,
  inputCls,
  linkBtnCls,
  cardCls,
}: {
  dark: boolean;
  options: PlanOption[];
  storageReady: boolean;
  onChanged: () => Promise<void> | void;
  onClose: () => void;
  inputCls: string;
  linkBtnCls: string;
  cardCls: string;
}) {
  const [adding, setAdding] = useState<Record<ListType, string>>({ current: "", porting: "" });
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const textMuted = dark ? "text-stone-400" : "text-stone-500";

  const send = async (url: string, method: "POST" | "PATCH", body: unknown) => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Could not save.");
      await onChanged();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const column = (list: ListType, title: string) => {
    const rows = options.filter((o) => o.listType === list);
    return (
      <div>
        <p className={`text-[12px] font-black uppercase tracking-wider mb-2 ${textMuted}`}>{title}</p>
        <ul className="space-y-1">
          {rows.map((o) => (
            <li key={o.id} className={`flex items-center gap-2 text-[13px] ${o.active ? "" : "opacity-50"}`}>
              {editing?.id === o.id ? (
                <>
                  <input className={inputCls} value={editing.name} onChange={(e) => setEditing({ id: o.id, name: e.target.value })} autoFocus aria-label="Plan name" />
                  <button
                    type="button"
                    className={linkBtnCls}
                    disabled={busy}
                    onClick={async () => {
                      if (await send(`/api/porting-assist/plan-options/${o.id}`, "PATCH", { name: editing.name })) setEditing(null);
                    }}
                  >
                    <Check className="w-3.5 h-3.5" /> Save
                  </button>
                  <button type="button" className={linkBtnCls} onClick={() => setEditing(null)} title="Cancel">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <span className={`flex-1 ${dark ? "text-stone-100" : "text-stone-800"}`}>
                    {o.name}
                    {!o.active && " (hidden)"}
                  </span>
                  <button type="button" className={linkBtnCls} title="Rename" disabled={busy} onClick={() => setEditing({ id: o.id, name: o.name })}>
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    className={linkBtnCls}
                    title={o.active ? "Hide from the dropdown" : "Show again"}
                    disabled={busy}
                    onClick={() => send(`/api/porting-assist/plan-options/${o.id}`, "PATCH", { active: !o.active })}
                  >
                    {o.active ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </>
              )}
            </li>
          ))}
          {rows.length === 0 && <li className={`text-[12px] ${textMuted}`}>No plans yet.</li>}
        </ul>
        <form
          className="flex gap-2 mt-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!adding[list].trim()) return;
            if (await send("/api/porting-assist/plan-options", "POST", { listType: list, name: adding[list] })) setAdding((a) => ({ ...a, [list]: "" }));
          }}
        >
          <input className={inputCls} value={adding[list]} onChange={(e) => setAdding((a) => ({ ...a, [list]: e.target.value }))} placeholder="Add a plan name" aria-label={`Add to ${title}`} />
          <button type="submit" className={linkBtnCls} disabled={busy || !adding[list].trim()}>
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
        </form>
      </div>
    );
  };

  return (
    <section className={`${cardCls} p-4 sm:p-5`}>
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className={`text-[13px] font-bold ${dark ? "text-white" : "text-[#111827]"}`}>Configure plan lists</p>
        <button type="button" className={linkBtnCls} onClick={onClose}>
          <X className="w-3.5 h-3.5" /> Close
        </button>
      </div>
      {!storageReady ? (
        <p className="text-[12px] text-amber-600">Plan lists can't be edited yet: the database update for this feature hasn't been applied on this environment.</p>
      ) : (
        <>
          <p className={`text-[12px] mb-3 ${textMuted}`}>Names only. Adding a plan here doesn't add any plan-specific rules to the calculation. Hidden plans stay saved.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {column("current", "Current policy list")}
            {column("porting", "Porting plan list")}
          </div>
        </>
      )}
      {error && <p className="text-[12px] text-red-500 mt-2">{error}</p>}
    </section>
  );
}

// ─── Result ─────────────────────────────────────────────────────────────────

interface Column {
  key: string;
  title: string;
  amount: number;
  enhanced: boolean;
  portionKeys: string[];
}

/** Merges neighbouring portions whose waiting periods all come out the same, so the table only splits where the outcome differs. */
function buildColumns(result: PortingResult, items: WaitingItemResult[], yearName: (y: number) => string, sigOverride?: (portionKey: string) => string): Column[] {
  const signature = (key: string) =>
    sigOverride
      ? sigOverride(key)
      : [result.initialRows.find((r) => r.portionKey === key)?.status, ...items.map((i) => i.rows.find((r) => r.portionKey === key)?.remainingYears)].join("|");
  const cols: (Column & { sig: string; first: CoverPortion })[] = [];
  for (const p of result.portions) {
    const sig = signature(p.key);
    const last = cols[cols.length - 1];
    if (last && last.sig === sig && last.enhanced === (p.kind === "enhanced")) {
      last.amount += p.amount;
      last.portionKeys.push(p.key);
    } else {
      cols.push({ key: p.key, title: "", amount: p.amount, enhanced: p.kind === "enhanced", portionKeys: [p.key], sig, first: p });
    }
  }
  const existingCount = cols.filter((c) => !c.enhanced && c.first.kind !== "earlier").length;
  const hasEarlier = result.earlierCoverAmount > 0;
  for (const c of cols) {
    // Cover held before a reduction: credited for the years it was held.
    if (c.first.kind === "earlier") c.title = "Held earlier";
    else if (c.enhanced) c.title = hasEarlier ? "New cover" : "Enhanced cover";
    else if (existingCount > 1 && c.first.kind === "base" && c.first.effectiveFromPolicyYear && c.first.effectiveFromPolicyYear > result.joinedInPolicyYear)
      c.title = `Added ${yearName(c.first.effectiveFromPolicyYear)}`;
    else if (existingCount > 1 && c.first.kind === "bonus") c.title = "Accrued bonus";
    else c.title = existingCount > 1 ? "Base cover" : "Eligible cover";
    // Eligible cover merged with the earlier cover because the outcome is the same.
    if (!c.enhanced && c.first.kind !== "earlier" && c.portionKeys.some((k) => k.startsWith("earlier"))) c.title = existingCount > 1 ? `${c.title} + earlier` : "Eligible + earlier";
    // The accrued bonus rides with the newest cover (see the bonus note in the result); say so in the heading.
    if (!c.enhanced && c.first.kind === "base" && c.title.startsWith("Added ") && c.portionKeys.includes("bonus")) c.title += " + bonus";
  }
  return cols;
}

/** Row keys of the waiting-period table: "initial" plus each item's key. */
const INITIAL_ROW = "initial";

/**
 * Waiting-period rows (initial, specific diseases, individual illnesses)
 * that come out exactly the same for every member, so they can be shown
 * once. PEDs are personal and always stay with their member.
 */
function commonRowKeys(outcomes: MemberOutcome[], yearName: (y: number) => string): string[] {
  if (outcomes.length < 2) return [];
  const signature = (o: MemberOutcome, key: string): string => {
    const r = o.result;
    const item = key === INITIAL_ROW ? null : [r.specificGeneral, ...r.specificNamed].find((i) => i.key === key);
    if (key !== INITIAL_ROW && !item) return "";
    const cols = buildColumns(r, item ? [item] : [], yearName);
    return JSON.stringify([item ? itemNote(item, r, yearName) : r.initialWaitingDays, item?.longerByYears ?? null, cols.map((c) => {
      const st = cellStatus(c, item, r);
      return [c.title, c.amount, st.tone, st.text];
    })]);
  };
  const first = outcomes[0].result;
  const keys = [INITIAL_ROW, first.specificGeneral.key, ...first.specificNamed.map((i) => i.key)];
  return keys.filter((k) => {
    const sig = signature(outcomes[0], k);
    return sig !== "" && outcomes.every((o) => signature(o, k) === sig);
  });
}

/** The general (non-PED) waiting period behind a row key: null for the initial waiting period. */
const generalItemOf = (r: PortingResult, key: string): WaitingItemResult | null =>
  key === INITIAL_ROW ? null : ([r.specificGeneral, ...r.specificNamed].find((i) => i.key === key) ?? null);

/** General rows (initial, specific diseases, illnesses) whose outcome differs between members. */
const differingGeneralKeys = (outcomes: MemberOutcome[], common: string[]): string[] => {
  const r = outcomes[0].result;
  return [INITIAL_ROW, r.specificGeneral.key, ...r.specificNamed.map((i) => i.key)].filter((k) => !common.includes(k));
};

/** Where a portion starts within the new sum insured. Portions stack oldest cover first, then bonus, then enhanced. */
function portionOffset(r: PortingResult, key: string): number {
  let acc = 0;
  for (const p of r.portions) {
    if (p.key === key) return acc;
    acc += p.amount;
  }
  return 0;
}
/** The portion of a member's result that holds the slice starting at `offset`. */
function portionAt(r: PortingResult, offset: number): CoverPortion {
  let acc = 0;
  for (const p of r.portions) {
    if (offset < acc + p.amount) return p;
    acc += p.amount;
  }
  return r.portions[r.portions.length - 1];
}
/**
 * The member whose cover splits into the most portions (the earliest to join).
 * A member who joined later has the older increases folded into one portion,
 * so their portions line up inside this member's.
 */
const finestOutcome = (outcomes: MemberOutcome[]): MemberOutcome => outcomes.reduce((best, o) => (o.result.portions.length > best.result.portions.length ? o : best), outcomes[0]);
/** A shared column re-pointed at the matching portion of one member's own result. */
function columnFor(c: Column, base: PortingResult, r: PortingResult): Column {
  const p = portionAt(r, portionOffset(base, c.portionKeys[0]));
  return { ...c, key: p.key, portionKeys: [p.key] };
}

/**
 * Columns for one general waiting period shown member by member in a single
 * table. Columns follow the finest cover split across members, and adjacent
 * portions merge where every member's outcome matches.
 */
function memberColumns(outcomes: MemberOutcome[], key: string, yearName: (y: number) => string): Column[] {
  const base = finestOutcome(outcomes).result;
  const sig = (portionKey: string) =>
    outcomes
      .map((o) => {
        const p = portionAt(o.result, portionOffset(base, portionKey));
        const st = cellStatus({ key: p.key, title: "", amount: p.amount, enhanced: p.kind === "enhanced", portionKeys: [p.key] }, generalItemOf(o.result, key), o.result);
        return `${st.tone}:${st.text}`;
      })
      .join("|");
  return buildColumns(base, [], yearName, sig);
}

/** Title for a general waiting period shown member by member, e.g. "Specific diseases" + "waiting period 2 years". */
function generalTitle(r: PortingResult, key: string): { name: string; detail: string } {
  const item = generalItemOf(r, key);
  return item ? { name: itemTitle(item), detail: `waiting period ${yearsText(item.waitingYears)}` } : { name: "Initial waiting period", detail: `${r.initialWaitingDays} days` };
}


/**
 * Status colour of a waiting period: completed, 1 year left, 2 years left,
 * and fresh / 3+ years. The text in the pill always says the same thing, so
 * the colour is never the only signal.
 */
type Tone = "done" | "left1" | "left2" | "fresh" | "neutral";
const toneForRemaining = (remaining: number): Tone => (remaining <= 0 ? "done" : remaining === 1 ? "left1" : remaining === 2 ? "left2" : "fresh");
/** Status of one waiting period on one column of the table (shared by the result card and the image). */
function cellStatus(c: Column, item: WaitingItemResult | null, result: PortingResult): { tone: Tone; text: string; note: string } {
  if (!item) {
    const st = result.initialRows.find((r) => r.portionKey === c.portionKeys[0])?.status;
    if (st === "prior_cover") return { tone: "done", text: "Completed", note: "" };
    if (st === "fresh") return { tone: "fresh", text: `${result.initialWaitingDays} days apply`, note: "" };
    return { tone: "neutral", text: "Check with insurer", note: "" };
  }
  const r = item.rows.find((x) => x.portionKey === c.portionKeys[0])!;
  const note = c.enhanced ? "Starts fresh" : r.creditYears > 0 ? `${yearsText(r.creditYears)} already served` : "Nothing served yet";
  // Once a waiting period is served, how long ago doesn't matter: no years note.
  if (r.remainingYears === 0) return { tone: "done", text: "Completed", note: c.enhanced ? note : "" };
  if (c.enhanced || r.creditYears === 0) return { tone: "fresh", text: `${yearsText(r.remainingYears)} apply`, note };
  return { tone: toneForRemaining(r.remainingYears), text: `${yearsText(r.remainingYears)} left`, note };
}

function itemTitle(item: WaitingItemResult): string {
  return item.kind === "specific_general" ? "Specific diseases" : item.name;
}
/** "Declaration" column: when the PED was declared, or that it is declared now, at porting. */
function declaredLabel(item: WaitingItemResult | null, yearName: (y: number) => string): string {
  if (!item || item.kind !== "ped") return "";
  return item.declaredInPolicyYear == null ? "New at porting" : `Declared ${yearName(item.declaredInPolicyYear)}`;
}
/** Short amount for table headings: ₹15L, ₹2.5Cr, ₹50,000. */
function shortInr(n: number): string {
  const t = (x: number) => String(Math.round(x * 100) / 100);
  if (n >= 1_00_00_000) return `₹${t(n / 1_00_00_000)}Cr`;
  if (n >= 1_00_000) return `₹${t(n / 1_00_000)}L`;
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

function itemNote(item: WaitingItemResult, result: PortingResult, yearName: (y: number) => string): string {
  let note = `${yearsText(item.waitingYears)} wait`;
  if (item.kind === "ped")
    note +=
      item.declaredInPolicyYear == null
        ? " · PED disclosed at porting"
        : item.declaredInPolicyYear === result.joinedInPolicyYear
          ? " · PED declared from the start"
          : ` · PED declared ${yearName(item.declaredInPolicyYear)}`;
  return note;
}

function ResultView({
  outcomes,
  stale,
  dark,
  cardCls,
  textMain,
  textMuted,
  currentPlanName,
  portingPlanName,
  portingPlanNames,
  yearName,
  portingRenewal,
  holdingSince,
}: {
  outcomes: MemberOutcome[];
  stale: boolean;
  dark: boolean;
  cardCls: string;
  textMain: string;
  textMuted: string;
  currentPlanName: string;
  portingPlanName: string;
  portingPlanNames: string[];
  yearName: (y: number) => string;
  portingRenewal: string;
  holdingSince: string;
}) {
  const [copied, setCopied] = useState(false);
  const many = outcomes.length > 1;
  // The share actions are the main thing to do with a result, so they get filled/strong buttons.
  const primaryBtnCls = `rounded-lg px-4 py-2.5 text-[14px] font-extrabold cursor-pointer inline-flex items-center gap-2 shadow-sm transition-colors ${
    dark ? "bg-[#00D3F3] text-[#04202c] hover:bg-[#5ee4f8]" : "bg-[#1d4ed8] text-white hover:bg-[#1e40af]"
  }`;
  const secondaryBtnCls = `rounded-lg border-2 px-4 py-2 text-[14px] font-extrabold cursor-pointer inline-flex items-center gap-2 transition-colors ${
    dark ? "border-[#00D3F3]/70 text-[#7fe9fa] hover:bg-[#00D3F3]/10" : "border-[#1d4ed8] text-[#1d4ed8] hover:bg-blue-50"
  }`;
  /** Staff-only: with SI changes, which cover the bonus belongs to is an unconfirmed rule (it takes the newest cover's years here). */
  const bonusNote = (() => {
    const r = outcomes[0].result;
    const b = r.portions.find((p) => p.kind === "bonus");
    const bases = r.portions.filter((p) => p.kind === "base");
    if (!b || bases.length < 2) return null;
    return { amount: b.amount, year: yearName(bases[bases.length - 1].effectiveFromPolicyYear ?? 1) };
  })();
  // Same results as the image; WhatsApp bold (*…*) is kept as literal asterisks.
  const explanation = buildWhatsAppExplanation(
    outcomes.map((o) => ({ label: o.label, result: o.result })),
    { planNames: portingPlanNames },
  );

  const copyExplanation = async () => {
    try {
      await navigator.clipboard.writeText(explanation);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className={`${cardCls} p-4 sm:p-5 space-y-5`} id="porting-result">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={`text-[15px] font-extrabold ${textMain}`}>Result{many ? ` · ${outcomes.length} members` : ""}</h2>
        <span className={`text-[12px] ${textMuted}`}>
          {currentPlanName || "Current policy"} → {portingPlanName || "new plan"} · porting on {portingRenewal}
        </span>
      </div>

      {stale && (
        <div className={`rounded-lg border p-2.5 text-[13px] font-semibold flex gap-2 ${dark ? "bg-amber-500/10 border-amber-500/30 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800"}`}>
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /> Details have changed. Press Generate again to update this result.
        </div>
      )}

      {bonusNote && (
        <div className={`rounded-lg border p-2.5 text-[12px] flex gap-2 ${dark ? "bg-amber-500/10 border-amber-500/30 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800"}`}>
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>
            <b>Bonus rule not confirmed.</b> The sum insured changed during the policy, so it is unclear which cover the accrued bonus belongs to. This result treats the{" "}
            {formatInr(bonusNote.amount)} bonus as served alongside the newest cover (from {bonusNote.year}), which is the cautious reading. Confirm with the insurer before sharing.
          </span>
        </div>
      )}

      {/* Share: image on the left, explanation beside it on wide screens */}
      <div className={PORTING_IMAGE_LANDSCAPE ? "space-y-3" : "space-y-3 xl:space-y-0 xl:grid xl:grid-cols-[auto_minmax(0,1fr)] xl:gap-5 xl:items-stretch"}>
        <PortingImage
          outcomes={outcomes}
          currentPlanName={currentPlanName}
          portingPlanNames={portingPlanNames}
          portingRenewal={portingRenewal}
          holdingSince={holdingSince}
          yearName={yearName}
          primaryBtnCls={primaryBtnCls}
          secondaryBtnCls={secondaryBtnCls}
          textMuted={textMuted}
        />
        <div className="flex flex-col">
          {/* Same height as the Copy image / Download row, so both columns start on one line. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-h-[42px] mb-2">
            <button type="button" className={secondaryBtnCls} onClick={copyExplanation}>
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? "Copied" : "Copy explanation"}
            </button>
            <span className={`text-[11px] font-semibold ${textMuted}`}>Customer message, ready to paste into WhatsApp</span>
          </div>
          <textarea
            readOnly
            value={explanation}
            rows={Math.min(28, explanation.split("\n").length + 1)}
            className={`w-full rounded-lg border px-3 py-2 text-[12.5px] leading-relaxed xl:flex-1 xl:min-h-[560px] resize-none ${dark ? "bg-[#102236] border-[#1e3e5c] text-[#eff6ff]" : "bg-white border-stone-250 text-stone-850"}`}
          />
        </div>
      </div>
    </section>
  );
}

// ─── Shareable image ───────────────────────────────────────────────────────
// Built from the same result as the card above: the three figures, the
// sum-insured bar with its labels, and the waiting-period table (same
// merged columns), for every member. Inline styles only, so html2canvas
// draws exactly what is on screen.

const IMG = {
  navy: "#0f2a4a",
  // Cover Projection Assist's image-frame colours, teal on the left behind the
  // title and navy on the right so the blue dot on the logo stays visible.
  headerBg: "#0b1b3a",
  headerRule: "#17a58c",
  ink: "#0f172a",
  muted: "#334155",
  line: "#cbd5e1",
  soft: "#f6f8fb",
  // Soft, muted fills; same meaning in every table.
  tone: {
    done: { bg: "#e5f3ea", fg: "#1d6b3f" },
    left1: { bg: "#e6eef9", fg: "#1f4f8a" },
    left2: { bg: "#fbf0d9", fg: "#8a5a06" },
    fresh: { bg: "#fbe6de", fg: "#9a3b1b" },
    neutral: { bg: "#eef1f5", fg: "#334155" },
  } as Record<Tone, { bg: string; fg: string }>,
};

function PortingImage({
  outcomes,
  currentPlanName,
  portingPlanNames,
  portingRenewal,
  holdingSince,
  yearName,
  primaryBtnCls,
  secondaryBtnCls,
  textMuted,
}: {
  outcomes: MemberOutcome[];
  currentPlanName: string;
  portingPlanNames: string[];
  portingRenewal: string;
  holdingSince: string;
  yearName: (y: number) => string;
  primaryBtnCls: string;
  secondaryBtnCls: string;
  textMuted: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<{ text: string; error: boolean }>({ text: "", error: false });
  const many = outcomes.length > 1;
  /** Main title size: steps down for long or multiple plan names so they fit on one line where possible. */
  const portingTitleLength = portingPlanNames.join(" + ").length;
  const portingTitleSize = portingTitleLength > 52 ? 19 : portingTitleLength > 40 ? 21 : 25;
  const common = commonRowKeys(outcomes, yearName);
  /** First PED across members: its waiting period goes in one shared title above the member tables. */
  const pedSource = outcomes.length > 1 ? outcomes.flatMap((o) => o.result.peds)[0] : undefined;
  /** General rows that differ between members: one table per row with a line per member, or per-member tables when the cover splits differ. */
  const differing = outcomes.length > 1 ? differingGeneralKeys(outcomes, common).map((key) => ({ key, columns: memberColumns(outcomes, key, yearName) })) : [];
  const byMemberKeys = differing;
  const finest = many ? finestOutcome(outcomes).result : outcomes[0].result;

  // Same capture path (and web-font guard) as Cover Projection Assist's image export.
  const capture = async (): Promise<Blob | null> => {
    const target = ref.current;
    if (!target) return null;
    try {
      await loadHtml2Canvas();
    } catch {
      setStatus({ text: "Could not load the image renderer — check your internet connection and try again.", error: true });
      return null;
    }
    const html2canvas = window.html2canvas;
    if (!html2canvas) {
      setStatus({ text: "Could not load the image renderer.", error: true });
      return null;
    }
    try {
      const fontSpecs = collectFontSpecs(target);
      if (!(await ensureMainFontsReady(fontSpecs))) throw new ExportFontsNotReadyError();
      const canvas = await html2canvas(target, {
        // Transparent outside the rounded frame, so no white corners.
        backgroundColor: null,
        scale: 3,
        onclone: async (cloneDoc: Document) => {
          // html2canvas ignores CSS `zoom` (src/utils/autoZoom.ts): it would
          // place words at zoomed positions but paint them unzoomed, so they
          // overlap. Draw the copy at zoom 1; the card has a fixed width.
          cloneDoc.documentElement.style.setProperty("zoom", "1");
          cloneDoc.documentElement.style.setProperty("--app-zoom", "1");
          if (!(await waitForCloneFontsToMatch(cloneDoc, fontSpecs))) throw new ExportFontsNotReadyError();
          // html2canvas draws text a few pixels lower than the browser does,
          // which shows inside coloured boxes (pills, bar labels). Lift
          // those labels in the copy being drawn only; the page is unchanged.
          cloneDoc.querySelectorAll<HTMLElement>("[data-h2c-lift]").forEach((el) => {
            el.style.position = "relative";
            el.style.top = `${-Number(el.dataset.h2cLift || 0)}px`;
          });
        },
      });
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
      if (!blob) setStatus({ text: "Could not generate the image.", error: true });
      return blob;
    } catch (err) {
      setStatus({ text: err instanceof ExportFontsNotReadyError ? "The font is still loading — please try again in a moment." : "Could not generate the image.", error: true });
      return null;
    }
  };

  const copyImage = async () => {
    setStatus({ text: "Generating image…", error: false });
    const blob = await capture();
    if (!blob) return;
    if (navigator.clipboard && window.ClipboardItem) {
      try {
        await navigator.clipboard.write([new window.ClipboardItem({ "image/png": blob })]);
        setStatus({ text: "Image copied — paste it into a chat or email.", error: false });
        return;
      } catch {
        /* fall through to download */
      }
    }
    downloadImageBlob(blob, "porting-summary.png");
    setStatus({ text: "Clipboard copy isn't available here — downloaded the image instead.", error: false });
  };
  const download = async () => {
    setStatus({ text: "Generating image…", error: false });
    const blob = await capture();
    if (!blob) return;
    downloadImageBlob(blob, "porting-summary.png");
    setStatus({ text: "Image downloaded.", error: false });
  };

  const pill = (tone: Tone, text: string) => (
    <span style={{ display: "inline-block", background: IMG.tone[tone].bg, color: IMG.tone[tone].fg, fontSize: 14, fontWeight: 800, padding: "3px 9px", borderRadius: 6, lineHeight: "19px" }}>
      <span data-h2c-lift="6">{text}</span>
    </span>
  );

  const memberSection = (
    o: MemberOutcome,
    show: { cover: boolean; waiting: boolean; header: boolean; years: boolean; rows?: string[]; heading?: { label: string; note: string }; emptyNote?: string; grouped?: boolean },
  ) => {
    const { result } = o;
    const allItems: WaitingItemResult[] = [result.specificGeneral, ...result.specificNamed, ...result.peds];
    const items = show.rows ? allItems.filter((i) => show.rows!.includes(i.key)) : allItems;
    const columns = buildColumns(result, items, yearName);
    const base = result.portions.filter((p) => p.kind === "base");
    const baseTotal = base.reduce((s, p) => s + p.amount, 0);
    const bonus = result.portions.find((p) => p.kind === "bonus")?.amount ?? 0;
    const generalRows: (WaitingItemResult | null)[] = [...(!show.rows || show.rows.includes(INITIAL_ROW) ? [null] : []), ...items.filter((i) => i.kind !== "ped")];
    const pedItems = items.filter((i) => i.kind === "ped");
    const headCell = { padding: "9px 10px 9px 12px", fontSize: 12, fontWeight: 800, color: IMG.muted, letterSpacing: 0.2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } as const;
    const renderTable = (rowsIn: (WaitingItemResult | null)[], peds: boolean) => {
      const gridCols = `minmax(0,1.15fr) ${peds ? "minmax(0,0.9fr) " : ""}${columns.map(() => "minmax(0,1fr)").join(" ")}`;
      // Five or more columns (e.g. eligible, held earlier, new): slightly smaller headings so none is cut off.
      const tight = columns.length + (peds ? 2 : 1) >= 5;
      const head = tight ? { ...headCell, fontSize: 11, letterSpacing: 0, padding: "9px 6px 9px 12px" } : headCell;
      return (
        <div style={{ border: `1px solid ${IMG.line}`, borderRadius: 10, overflow: "hidden" }}>
          <div style={{ display: "grid", gridTemplateColumns: gridCols, background: IMG.soft, borderBottom: `1px solid ${IMG.line}` }}>
            <div style={head}>{peds ? "MEDICAL CONDITION" : "WAITING PERIOD"}</div>
            {peds && <div style={head}>DECLARATION</div>}
            {columns.map((c) => (
              <div key={c.key} style={head}>
                {c.title.toUpperCase()} <span style={{ color: IMG.ink }}>({shortInr(c.amount)})</span>
              </div>
            ))}
          </div>
          {rowsIn.map((item, idx) => (
            <div key={item ? item.key : "initial"} style={{ display: "grid", gridTemplateColumns: gridCols, borderTop: idx > 0 ? `1px solid ${IMG.line}` : undefined }}>
              <div style={{ padding: "4px 12px 14px" }}>
                <div style={{ fontSize: 15, fontWeight: 800, color: IMG.ink }}>{item ? itemTitle(item) : "Initial waiting period"}</div>
                {!peds && <div style={{ fontSize: 13, color: IMG.muted, marginTop: 2 }}>{item ? `${yearsText(item.waitingYears)} wait` : `${result.initialWaitingDays} days`}</div>}
              </div>
              {peds && <div style={{ padding: "4px 12px 14px", fontSize: 14, fontWeight: 700, color: IMG.ink }}>{declaredLabel(item, yearName)}</div>}
              {columns.map((c) => {
                const s = cellStatus(c, item, result);
                return (
                  <div key={c.key} style={{ padding: "9px 12px" }}>
                    {pill(s.tone, s.text)}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      );
    };
    const figure = (label: string, value: string, colour: string, note?: string) => (
      <div style={{ flex: 1, background: IMG.soft, borderRadius: 10, padding: "10px 12px", borderTop: `3px solid ${colour}` }}>
        <div style={{ fontSize: 13, color: IMG.muted, fontWeight: 700 }}>{label}</div>
        <div style={{ fontSize: 25, fontWeight: 800, color: IMG.ink, marginTop: 2 }}>{value}</div>
        {note && <div style={{ fontSize: 13, color: IMG.muted, marginTop: 1 }}>{note}</div>}
      </div>
    );
    const legend = (colour: string, label: string, amount: number, note?: string, opacity = 1) => (
      <div key={label} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 14, color: IMG.ink }}>
        <span style={{ width: 10, height: 10, borderRadius: 3, background: colour, opacity, display: "inline-block", flexShrink: 0 }} data-h2c-lift="-7" />
        <span style={{ fontWeight: 600 }}>{label}</span>
        <span style={{ fontWeight: 800 }}>{formatInr(amount)}</span>
        {note && <span style={{ color: IMG.muted }}>{note}</span>}
      </div>
    );

    return (
      <div key={`${o.id}-${show.cover ? "c" : ""}${show.waiting ? "w" : ""}${show.heading ? "h" : ""}`} style={{ padding: show.cover ? "18px 26px 20px" : show.grouped ? "6px 26px 14px" : "16px 26px 18px", borderTop: show.grouped ? undefined : `1px solid ${IMG.line}` }}>
        {show.header && (
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 12 }}>
            <span style={{ fontSize: 18, fontWeight: 800, color: IMG.ink }}>{show.heading ? show.heading.label : o.label}</span>
            <span style={{ fontSize: 14, color: IMG.muted }}>
              {show.heading ? show.heading.note : `${o.coveredNote} · will have served ${yearsText(result.completedYears)} by the renewal`}
              {show.emptyNote ? ` · ${show.emptyNote}` : ""}
            </span>
          </div>
        )}

        {show.cover && (
        <>
        <div style={{ display: "flex", gap: 10 }}>
          {figure("Eligible cover", formatInr(result.eligibleAmount), COLOURS.existing, bonus > 0 ? "Sum insured + accrued bonus" : "Current sum insured")}
          {figure("New sum insured", formatInr(result.newSumInsured), IMG.navy)}
          {figure(
            "Enhanced cover",
            result.enhancedAmount > 0 ? formatInr(result.enhancedAmount) : "None",
            COLOURS.enhanced,
            result.earlierCoverAmount > 0
              ? `${formatInr(result.earlierCoverAmount)} held earlier · ${formatInr(result.freshAmount)} new`
              : result.enhancedAmount > 0
                ? "Waiting periods start fresh"
                : undefined,
          )}
        </div>

        <div style={{ marginTop: 16 }}>
          <div style={{ display: "flex", height: 32, borderRadius: 8, overflow: "hidden", background: "#eef1f6" }}>
            {result.portions.map((p, i) => (
              <div
                key={p.key}
                style={{
                  width: `${(p.amount / result.newSumInsured) * 100}%`,
                  backgroundColor: p.kind === "base" ? COLOURS.existing : p.kind === "bonus" ? COLOURS.bonus : p.kind === "earlier" ? COLOURS.earlier : COLOURS.enhanced,
                  backgroundImage: BAR_MATTE,
                  opacity: p.kind === "base" ? Math.max(0.6, 1 - i * 0.18) : 1,
                  borderRight: i < result.portions.length - 1 ? "2px solid #ffffff" : undefined,
                  color: p.kind === "enhanced" ? "#3b2300" : "#ffffff",
                  fontSize: 13,
                  fontWeight: 800,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                }}
              >
                {p.amount / result.newSumInsured > 0.12 ? <span data-h2c-lift="5">{formatInr(p.amount)}</span> : ""}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 18px", marginTop: 8 }}>
            {base.length > 1
              ? base.map((p, i) =>
                  legend(
                    COLOURS.existing,
                    i === 0 ? `Since ${yearName(p.effectiveFromPolicyYear ?? result.joinedInPolicyYear)}` : `Added ${yearName(p.effectiveFromPolicyYear ?? 1)}`,
                    p.amount,
                    undefined,
                    Math.max(0.6, 1 - i * 0.18),
                  ),
                )
              : legend(COLOURS.existing, "Base cover", baseTotal, show.years ? `(${yearsText(base[0]?.completedYears ?? result.completedYears)})` : undefined)}
            {bonus > 0 && legend(COLOURS.bonus, "Accrued bonus", bonus)}
            {result.portions
              .filter((p) => p.kind === "earlier")
              .map((p) => legend(COLOURS.earlier, `Held earlier (${yearName(p.effectiveFromPolicyYear ?? 1)}${(p.heldUntilPolicyYear ?? 0) > (p.effectiveFromPolicyYear ?? 0) ? `–${yearName(p.heldUntilPolicyYear ?? 1)}` : ""})`, p.amount, show.years ? `(${yearsText(p.completedYears)})` : undefined))}
            {result.freshAmount > 0 && legend(COLOURS.enhanced, result.earlierCoverAmount > 0 ? "New cover" : "Enhanced cover", result.freshAmount)}
          </div>
          {result.notCarriedAmount > 0 && (
            <div style={{ fontSize: 13, color: IMG.muted, marginTop: 6 }}>The new sum insured is lower than the eligible cover, so {formatInr(result.notCarriedAmount)} is not carried.</div>
          )}
        </div>
        </>
        )}

        {show.waiting && generalRows.length > 0 && (
          <div style={{ marginTop: show.cover ? 16 : 0 }}>{renderTable(generalRows, false)}</div>
        )}
        {show.waiting && pedItems.length > 0 && (
          <div style={{ marginTop: show.cover || generalRows.length > 0 ? 16 : 0 }}>
            {!show.grouped && (
              <div style={{ fontSize: 15.5, fontWeight: 800, color: IMG.ink, marginBottom: 8 }}>
                Pre-existing diseases <span style={{ fontWeight: 600, color: IMG.muted }}>· waiting period {yearsText(pedItems[0].waitingYears)}</span>
              </div>
            )}
            {renderTable(pedItems, true)}
          </div>
        )}
      </div>
    );
  };

  /**
   * Advanced details the tables can't show: insurer overrides. The override
   * reason stays off the image (it is often an internal reference).
   */
  const imageNotes: string[] = (() => {
    const notes: string[] = [];
    outcomes.forEach((o) => {
      const who = many ? `${o.label} – ` : "";
      const r = o.result;
      for (const i of [r.specificGeneral, ...r.specificNamed, ...r.peds]) {
        if (i.override) notes.push(`${who}${itemTitle(i)}: the insurer recognises ${yearsText(i.override.creditYears)} already served.`);
      }
    });
    return [...new Set(notes)];
  })();

  /** One general waiting period that differs between members: a titled table with a row per member. */
  const byMemberTable = (key: string, columns: Column[], first: boolean) => {
    const t = generalTitle(outcomes[0].result, key);
    const head = { padding: "9px 10px 9px 12px", fontSize: 12, fontWeight: 800, color: IMG.muted, letterSpacing: 0.2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } as const;
    const gridCols = `minmax(0,1.25fr) ${columns.map(() => "minmax(0,1fr)").join(" ")}`;
    return (
      <div key={key} style={{ marginTop: first ? 0 : 16 }}>
        <div style={{ fontSize: 18, fontWeight: 800, color: IMG.ink, marginBottom: 10 }}>
          {t.name} <span style={{ fontSize: 15, fontWeight: 600, color: IMG.muted }}>· {t.detail}</span>
        </div>
        <div style={{ border: `1px solid ${IMG.line}`, borderRadius: 10, overflow: "hidden" }}>
          <div style={{ display: "grid", gridTemplateColumns: gridCols, background: IMG.soft, borderBottom: `1px solid ${IMG.line}` }}>
            <div style={head}>MEMBER</div>
            {columns.map((c) => (
              <div key={c.key} style={head}>
                {c.title.toUpperCase()} <span style={{ color: IMG.ink }}>({shortInr(c.amount)})</span>
              </div>
            ))}
          </div>
          {outcomes.map((o, idx) => (
            <div key={o.id} style={{ display: "grid", gridTemplateColumns: gridCols, borderTop: idx > 0 ? `1px solid ${IMG.line}` : undefined }}>
              <div style={{ padding: "4px 12px 14px", fontSize: 15, fontWeight: 800, color: IMG.ink }}>{o.label}</div>
              {columns.map((c) => {
                const st = cellStatus(columnFor(c, finest, o.result), generalItemOf(o.result, key), o.result);
                return (
                  <div key={c.key} style={{ padding: "9px 12px" }}>
                    {pill(st.tone, st.text)}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 min-h-[42px] mb-2">
        <button type="button" className={primaryBtnCls} onClick={copyImage}>
          <Copy className="w-4 h-4" /> Copy image
        </button>
        <button type="button" className={secondaryBtnCls} onClick={download}>
          <Download className="w-4 h-4" /> Download
        </button>
        {status.text && <span className={`text-[12px] ${status.error ? "text-red-500" : textMuted}`}>{status.text}</span>}
      </div>
      <div className="overflow-x-auto">
        {/* Thin frame that continues the header colour down the sides and fades to dark teal at the bottom. */}
        <div ref={ref} style={{ width: PORTING_IMAGE_LANDSCAPE ? 1406 : 766, padding: 3, borderRadius: 18, background: `linear-gradient(180deg, ${IMG.headerBg} 0%, ${IMG.headerBg} 18%, #0e4a55 70%, #0f5f5a 100%)`, fontFamily: "Manrope, sans-serif" }}>
        <div style={{ background: "#ffffff", borderRadius: 15, overflow: "hidden" }}>
          {PORTING_IMAGE_LANDSCAPE ? (
            <div style={{ backgroundColor: IMG.headerBg, borderBottom: `3px solid ${IMG.headerRule}`, padding: "20px 28px 18px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: 1.2, color: "rgba(255,255,255,0.85)" }}>PORTING SUMMARY</div>
                <div style={{ fontSize: 27, fontWeight: 800, color: "#ffffff", marginTop: 4, lineHeight: 1.22 }}>
                  {currentPlanName || "Current policy"} <span style={{ color: "#38bdf8" }}>→</span> {portingPlanNames.length ? joinNames(portingPlanNames) : "New plan"}
                </div>
                <div style={{ fontSize: 15, color: "rgba(255,255,255,0.92)", marginTop: 5 }}>
                  Holding since {holdingSince} · Renewal on {portingRenewal}
                </div>
              </div>
              <img src={DITTO_LOGO_DATA_URI} alt="ditto" style={{ height: 30, marginTop: 2 }} />
            </div>
          ) : (
          <div style={{ backgroundColor: IMG.headerBg, borderBottom: `3px solid ${IMG.headerRule}`, padding: "20px 26px 18px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
            <div>
              {/* Line 1 (secondary): the current policy. Line 2 (main title): the recommended plan(s). */}
              <div style={{ fontSize: 14, color: "rgba(255,255,255,0.78)", lineHeight: 1.3 }}>
                <span style={{ fontSize: 12, fontWeight: 800, letterSpacing: 1.1 }}>PORTING FROM</span>{" "}
                <span style={{ fontWeight: 700, color: "rgba(255,255,255,0.92)" }}>{currentPlanName || "Current policy"}</span>
              </div>
              <div style={{ fontSize: `${portingTitleSize}px`, fontWeight: 800, color: "#ffffff", marginTop: 5, lineHeight: 1.22 }}>
                {portingPlanNames.length
                  ? portingPlanNames.map((n, i) => (
                      <span key={n}>
                        {i > 0 && <span style={{ color: "#7dd3fc", fontWeight: 700 }}> + </span>}
                        <span style={{ whiteSpace: "nowrap" }}>{n}</span>
                      </span>
                    ))
                  : "New plan"}
              </div>
              <div style={{ fontSize: 15, color: "rgba(255,255,255,0.92)", marginTop: 5 }}>
                Holding since {holdingSince} · Renewal on {portingRenewal}
              </div>
            </div>
            <img src={DITTO_LOGO_DATA_URI} alt="ditto" style={{ height: 28, marginTop: 2 }} />
          </div>
          )}
          {PORTING_IMAGE_LANDSCAPE ? (
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0,0.9fr) minmax(0,1.1fr)" }}>
              {/* Left: cover split and the waiting periods shared by everyone. Right: PEDs per member. */}
              <div style={{ minWidth: 0 }}>
                {many ? (
                  <>
                    {memberSection(outcomes[0], { cover: true, waiting: false, header: false, years: outcomes.every((o) => o.result.completedYears === outcomes[0].result.completedYears) })}
                    {common.length > 0 && memberSection(outcomes[0], { cover: false, waiting: true, header: true, years: true, rows: common, heading: { label: "All members", note: "the same for everyone on this policy" } })}
                    {byMemberKeys.length > 0 && (
                      <div style={{ padding: "16px 26px 18px", borderTop: `1px solid ${IMG.line}` }}>
                        {byMemberKeys.map(({ key, columns }, i) => byMemberTable(key, columns, i === 0))}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    {memberSection(outcomes[0], { cover: true, waiting: false, header: false, years: true })}
                    {memberSection(outcomes[0], {
                      cover: false,
                      waiting: true,
                      header: true,
                      years: true,
                      rows: [INITIAL_ROW, outcomes[0].result.specificGeneral.key, ...outcomes[0].result.specificNamed.map((i) => i.key)],
                      heading: { label: "Waiting periods", note: "initial and specific diseases" },
                    })}
                  </>
                )}
              </div>
              <div style={{ minWidth: 0, borderLeft: `1px solid ${IMG.line}` }}>
                <div style={{ padding: "18px 26px 4px", fontSize: 18, fontWeight: 800, color: IMG.ink }}>
                  Pre-existing diseases{" "}
                  {(pedSource ?? outcomes.find((o) => o.result.peds.length)?.result.peds[0]) && (
                    <span style={{ fontSize: 15, fontWeight: 600, color: IMG.muted }}>
                      · waiting period {yearsText((pedSource ?? outcomes.find((o) => o.result.peds.length)!.result.peds[0]).waitingYears)}
                    </span>
                  )}
                </div>
                {outcomes.map((o) => {
                  const own = o.result.peds.map((i) => i.key);
                  return memberSection(o, { cover: false, waiting: own.length > 0, header: true, years: true, rows: own, grouped: true, emptyNote: own.length ? undefined : "no pre-existing diseases" });
                })}
              </div>
            </div>
          ) : many ? (
            <>
              {memberSection(outcomes[0], { cover: true, waiting: false, header: false, years: outcomes.every((o) => o.result.completedYears === outcomes[0].result.completedYears) })}
              {common.length > 0 && memberSection(outcomes[0], { cover: false, waiting: true, header: true, years: true, rows: common, heading: { label: "All members", note: "the same for everyone on this policy" } })}
              {byMemberKeys.length > 0 && (
                <div style={{ padding: "16px 26px 18px", borderTop: `1px solid ${IMG.line}` }}>
                  {byMemberKeys.map(({ key, columns }, i) => byMemberTable(key, columns, i === 0))}
                </div>
              )}
              {pedSource && (
                <div style={{ padding: "16px 26px 4px", borderTop: `1px solid ${IMG.line}`, fontSize: 18, fontWeight: 800, color: IMG.ink }}>
                  Pre-existing diseases <span style={{ fontSize: 15, fontWeight: 600, color: IMG.muted }}>· waiting period {yearsText(pedSource.waitingYears)}</span>
                </div>
              )}
              {outcomes.map((o) => {
                const own = o.result.peds.map((i) => i.key);
                return memberSection(o, { cover: false, waiting: own.length > 0, header: true, years: true, rows: own, grouped: !!pedSource, emptyNote: own.length ? undefined : "no pre-existing diseases" });
              })}
            </>
          ) : (
            <>
              {memberSection(outcomes[0], { cover: true, waiting: true, header: false, years: true })}
            </>
          )}
          {imageNotes.length > 0 && (
            <div style={{ padding: "14px 26px 16px", borderTop: `1px solid ${IMG.line}` }}>
              <div style={{ fontSize: 15.5, fontWeight: 800, color: IMG.ink, marginBottom: 6 }}>Good to know</div>
              {imageNotes.map((n) => (
                <div key={n} style={{ display: "flex", gap: 8, fontSize: 14, color: IMG.ink, marginTop: 3 }}>
                  <span style={{ color: IMG.muted }}>•</span>
                  <span>{n}</span>
                </div>
              ))}
            </div>
          )}
          <div style={{ background: IMG.soft, borderTop: `1px solid ${IMG.line}`, padding: "10px 26px", fontSize: 13, color: IMG.muted }}>
            {outcomes.some((o) => o.result.earlierCoverAmount > 0)
              ? "Time already served on existing cover, and on cover held before a reduction, is recognised; waiting periods on new cover start fresh."
              : "Time already served on existing cover is recognised; waiting periods on enhanced cover start fresh."}{" "}
            Illustration only — final terms depend on the new insurer&apos;s acceptance, underwriting and the plan&apos;s wording.
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}
