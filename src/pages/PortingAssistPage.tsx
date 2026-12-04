/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Porting Assist — Basic / Advanced, one or more members.
//
// Policy-level details (current plan, start date, porting plan, waiting
// periods) are entered once; each member then has their own cover and PEDs
// (tabs, like QIP Exception Request's advisors). One combined result covers
// every member: figures, how the new sum insured is made up, the waiting
// periods under the new plan, a shareable image and a customer explanation.
// Policy years come from the policy start date and the NEXT renewal
// (src/portingPolicyYear.ts); all waiting-period arithmetic is in
// src/portingAssistEngine.ts, run once per member. Plan names come from the
// editable lists (Configure — porting_plan_config permission), which never
// change the calculation.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Plus, Trash2, Copy, Check, AlertTriangle, ChevronDown, Settings2, Pencil, EyeOff, Eye, Download, X, User } from "lucide-react";
import { CustomSelect, type CustomSelectOption } from "../components/CustomSelect";
import { DateInputDMY } from "../components/DateInputDMY";
import { PrimaryCtaButton } from "../components/PrimaryCtaButton";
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
  buildCustomerExplanation,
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
import { getPolicyYearInfo, engineYearAtPorting, formatDate, todayLocal, toIso, type PolicyYearInfo } from "../portingPolicyYear";

interface PortingAssistPageProps {
  theme: "light" | "dark";
}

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
interface IllnessRow {
  id: string;
  name: string;
  years: string;
  existingYears: string;
}
interface PedRow {
  id: string;
  name: string;
  /** "" = not chosen, "join" = from inception / joining, "new" = disclosing at porting, else a policy year. */
  declared: string;
  overrideOn: boolean;
  overrideYears: string;
  overrideReason: string;
}
interface MemberForm {
  id: string;
  name: string;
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
const toOptNum = (v: string): number | null => (v.trim() === "" ? null : Number(v));
const newPed = (): PedRow => ({ id: newId(), name: "", declared: "", overrideOn: false, overrideYears: "", overrideReason: "" });
const newMember = (): MemberForm => ({
  id: newId(),
  name: "",
  sameAsPrevious: false,
  coveredSince: "inception",
  coveredSinceYear: "",
  hasPed: "no",
  peds: [newPed()],
});
/** Copies every detail except the member's own id and name; all copied fields stay editable. */
const copyMemberDetails = (from: MemberForm, to: MemberForm): MemberForm => ({
  ...to,
  coveredSince: from.coveredSince,
  coveredSinceYear: from.coveredSinceYear,
  hasPed: from.hasPed,
  peds: from.peds.map((p) => ({ ...p, id: newId() })),
});
const memberLabel = (m: MemberForm, i: number) => m.name.trim() || `Member ${i + 1}`;

const COLOURS = { existing: "#2563eb", bonus: "#0d9488", enhanced: "#e89d24" };
/** Thin slate wash over the sum-insured bar so the colours read matte rather than glossy. */
const BAR_MATTE = "linear-gradient(rgba(30,41,59,0.05), rgba(30,41,59,0.05))";

// ─── Small layout helpers (outside the page so inputs keep focus) ───────────

function Field({ dark, label, hint, children, req, className }: { dark: boolean; label: ReactNode; hint?: ReactNode; children: ReactNode; req?: boolean; className?: string }) {
  return (
    <div className={className}>
      <label className={`block text-[11px] font-bold mb-1 ${dark ? "text-stone-300" : "text-stone-600"}`}>
        {label}
        {req && <span className="text-red-500"> *</span>}
      </label>
      {children}
      {hint && <p className={`text-[11px] mt-0.5 ${dark ? "text-stone-400" : "text-stone-500"}`}>{hint}</p>}
    </div>
  );
}

function SectionTitle({ dark, children }: { dark: boolean; children: ReactNode }) {
  return <h2 className={`text-[12px] font-black uppercase tracking-wider mb-2.5 ${dark ? "text-stone-300" : "text-stone-600"}`}>{children}</h2>;
}

function Segmented<T extends string>({ dark, value, onChange, options }: { dark: boolean; value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className={`inline-flex p-0.5 rounded-lg border ${dark ? "bg-white/[0.03] border-white/[0.08]" : "bg-stone-100 border-stone-200"}`} role="group">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`px-3 py-1.5 rounded-md text-[12px] font-bold cursor-pointer whitespace-nowrap ${
            value === o.value ? (dark ? "bg-[#00D3F3]/15 text-[#7fe9fa]" : "bg-white text-[#1f2d3d] shadow-sm") : dark ? "text-stone-400 hover:text-stone-200" : "text-stone-500 hover:text-stone-800"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ─── Page ───────────────────────────────────────────────────────────────────

export function PortingAssistPage({ theme }: PortingAssistPageProps) {
  const dark = theme === "dark";
  const [mode, setMode] = useState<"basic" | "advanced">("basic");
  const advanced = mode === "advanced";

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
  const [portingPlan, setPortingPlan] = useState("");
  const [portingPlanCustom, setPortingPlanCustom] = useState("");
  const [wpOpen, setWpOpen] = useState(false);
  const [initialDays, setInitialDays] = useState(String(DEFAULT_INITIAL_WAITING_DAYS));
  const [specificYears, setSpecificYears] = useState(String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS));
  const [pedYears, setPedYears] = useState(String(DEFAULT_PED_WAITING_YEARS));
  const [exSpecificYears, setExSpecificYears] = useState("");
  const [exPedYears, setExPedYears] = useState("");
  const [illnesses, setIllnesses] = useState<IllnessRow[]>([]);

  // Cover (one plan, shared by every member)
  const [baseSi, setBaseSi] = useState("");
  const [bonus, setBonus] = useState("");
  const [siChanged, setSiChanged] = useState(false);
  const [siChanges, setSiChanges] = useState<SiChangeRow[]>([]);
  const [newSi, setNewSi] = useState("");

  // Members
  const [members, setMembers] = useState<MemberForm[]>(() => [newMember()]);
  const [activeId, setActiveId] = useState<string>(() => members[0].id);

  const [outcomes, setOutcomes] = useState<MemberOutcome[] | null>(null);
  const [resultKey, setResultKey] = useState("");
  const [errors, setErrors] = useState<string[]>([]);

  const loadPlans = async (all: boolean) => {
    try {
      const res = await fetch(`/api/porting-assist/plan-options${all ? "?all=1" : ""}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || "Could not load the plan lists.");
      setPlanOptions(body.options as PlanOption[]);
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

  const planChoices = (list: ListType): CustomSelectOption[] => [
    { value: "", label: "-- Select plan --" },
    ...planOptions.filter((o) => o.listType === list && o.active).map((o) => ({ value: o.name, label: o.name })),
    { value: CUSTOM, label: "Other (type name)" },
  ];
  const currentPlanName = currentPlan === CUSTOM ? currentPlanCustom.trim() : currentPlan;
  const portingPlanName = portingPlan === CUSTOM ? portingPlanCustom.trim() : portingPlan;

  const joinYearOf = (m: MemberForm) => (m.coveredSince === "inception" ? 1 : toNum(m.coveredSinceYear));
  const history = advanced && siChanged;
  const latestBase = (() => {
    if (!history) return toNum(baseSi);
    const rows = [{ y: 1, a: toNum(baseSi) }, ...siChanges.map((c) => ({ y: toNum(c.year), a: toNum(c.amount) }))].filter((r) => Number.isFinite(r.y) && Number.isFinite(r.a));
    rows.sort((a, b) => a.y - b.y);
    return rows.length ? rows[rows.length - 1].a : NaN;
  })();
  const bonusNum = bonus.trim() === "" ? 0 : toNum(bonus);
  const eligiblePreview = Number.isFinite(latestBase) ? latestBase + bonusNum : NaN;
  const newSiNum = toNum(newSi);
  const enhancedPreview = Number.isFinite(eligiblePreview) && Number.isFinite(newSiNum) ? Math.max(0, newSiNum - eligiblePreview) : NaN;

  const buildInput = (m: MemberForm): PortingInput => {
    const joinYear = joinYearOf(m);
    return {
      currentPolicyYear: py ? engineYearAtPorting(py) : NaN,
      joinedInPolicyYear: joinYear,
      sumInsuredSteps: history
        ? [{ fromPolicyYear: 1, baseSumInsured: toNum(baseSi) }, ...siChanges.map((c) => ({ fromPolicyYear: toNum(c.year), baseSumInsured: toNum(c.amount) }))]
        : [{ fromPolicyYear: 1, baseSumInsured: toNum(baseSi) }],
      accruedBonus: bonusNum,
      newSumInsured: newSiNum,
      newPlanWaiting: { initialDays: toNum(initialDays), specificIllnessYears: toNum(specificYears), pedYears: toNum(pedYears) },
      existingPlanWaiting: advanced ? { specificIllnessYears: toOptNum(exSpecificYears), pedYears: toOptNum(exPedYears) } : {},
      illnesses: (advanced ? illnesses : []).map((i) => ({ id: i.id, name: i.name, waitingYears: toNum(i.years), existingPlanWaitingYears: toOptNum(i.existingYears) })),
      peds: (m.hasPed === "yes" ? m.peds : []).map((p) => ({
        id: p.id,
        name: p.name,
        declaredInPolicyYear: p.declared === "new" ? null : p.declared === "join" ? joinYear : advanced ? toNum(p.declared) : NaN,
        override: advanced && p.overrideOn && p.declared !== "new" ? { creditYears: toNum(p.overrideYears), reason: p.overrideReason } : null,
      })),
    };
  };

  const currentKey = JSON.stringify([mode, startDate, members.map((m) => [m.name, buildInput(m)]), currentPlanName, portingPlanName]);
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
    members.forEach((m, i) => {
      const who = many ? `${memberLabel(m, i)}: ` : "";
      const own: string[] = [];
      if (m.coveredSince === "other" && !m.coveredSinceYear) own.push("Choose the year this person was added to the policy.");
      if (m.hasPed === "yes" && m.peds.some((p) => p.declared === "")) own.push("Choose when each PED was declared.");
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
        label: memberLabel(m, i),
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
    setPortingPlan("");
    setPortingPlanCustom("");
    setWpOpen(false);
    setInitialDays(String(DEFAULT_INITIAL_WAITING_DAYS));
    setSpecificYears(String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS));
    setPedYears(String(DEFAULT_PED_WAITING_YEARS));
    setExSpecificYears("");
    setExPedYears("");
    setIllnesses([]);
    setBaseSi("");
    setBonus("");
    setSiChanged(false);
    setSiChanges([]);
    setNewSi("");
    setMembers([fresh]);
    setActiveId(fresh.id);
    setOutcomes(null);
    setErrors([]);
  };

  // Member helpers
  const updateMember = (id: string, patch: Partial<MemberForm> | ((m: MemberForm) => Partial<MemberForm>)) =>
    setMembers((list) => list.map((m) => (m.id === id ? { ...m, ...(typeof patch === "function" ? patch(m) : patch) } : m)));
  const addMember = () => {
    const m = newMember();
    setMembers((list) => [...list, m]);
    setActiveId(m.id);
  };
  const removeMember = (id: string) => {
    const idx = members.findIndex((m) => m.id === id);
    const rest = members.filter((m) => m.id !== id);
    const list = rest.length ? rest : [newMember()];
    setMembers(list);
    if (activeId === id) setActiveId(list[Math.max(0, Math.min(idx - 1, list.length - 1))].id);
  };
  const activeIdx = Math.max(0, members.findIndex((m) => m.id === activeId));
  const active = members[activeIdx];

  // ─── Styles ───────────────────────────────────────────────────────────────
  const cardCls = `rounded-2xl border ${dark ? "bg-white/[0.03] border-white/[0.08]" : "bg-surface-elevated border-[var(--border-strong)] shadow-card"}`;
  const divider = dark ? "border-white/[0.08]" : "border-stone-200";
  const inputCls = `w-full rounded-lg border px-3 py-[7px] text-[13px] outline-none focus:border-[#117FDA] focus:ring-1 focus:ring-[#117FDA]/25 ${
    dark ? "bg-[#102236] border-[#1e3e5c] text-[#eff6ff] placeholder:text-stone-500" : "bg-white border-stone-250 text-stone-850 placeholder:text-stone-400"
  }`;
  const autoCls = `w-full rounded-lg border border-dashed px-3 py-[7px] text-[13px] font-bold ${dark ? "border-[#1e3e5c] text-[#eff6ff] bg-white/[0.02]" : "border-stone-300 text-stone-850 bg-stone-50"}`;
  const linkBtnCls = `text-[12px] font-bold cursor-pointer inline-flex items-center gap-1 ${dark ? "text-blue-300 hover:text-blue-200" : "text-blue-700 hover:text-blue-800"}`;
  const ghostBtnCls = `rounded-lg border px-3.5 py-2 text-[13px] font-bold cursor-pointer inline-flex items-center gap-1.5 ${
    dark ? "border-white/15 text-stone-200 hover:bg-white/5" : "border-stone-300 text-stone-700 hover:bg-stone-50"
  }`;
  const iconBtnCls = `p-1.5 rounded-lg cursor-pointer ${dark ? "text-red-300 hover:bg-red-500/10" : "text-red-600 hover:bg-red-50"}`;
  const textMain = dark ? "text-white" : "text-[#111827]";
  const textMuted = dark ? "text-stone-400" : "text-stone-500";
  const checkLabelCls = `inline-flex items-center gap-2 cursor-pointer text-[12px] font-bold ${dark ? "text-blue-300" : "text-blue-700"}`;

  const amountHint = (v: string) => {
    const n = toNum(v);
    return Number.isFinite(n) && n > 0 ? `= ${formatInr(n)}` : undefined;
  };

  const laterYearOptions = (placeholder: string): CustomSelectOption[] => [
    { value: "", label: py ? placeholder : "Enter start date first" },
    ...(py ? py.commencedYears.filter((y) => y.policyYear > 1).map((y) => ({ value: String(y.policyYear), label: `${y.label} (from ${formatDate(y.start)})` })) : []),
  ];

  const wpIsDefault =
    initialDays === String(DEFAULT_INITIAL_WAITING_DAYS) && specificYears === String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS) && pedYears === String(DEFAULT_PED_WAITING_YEARS);
  const wpSummary = `${wpIsDefault ? "defaults: " : ""}${initialDays || "–"} days · ${specificYears || "–"} yrs specific · ${pedYears || "–"} yrs PED`;

  // ─── Member panel ─────────────────────────────────────────────────────────
  const memberPanel = (m: MemberForm, idx: number) => {
    const joinYear = joinYearOf(m);
    const joinIsValid = Number.isInteger(joinYear) && joinYear >= 1;
    const joinLabel = m.coveredSince === "other" && joinIsValid ? yearLabel(joinYear) : undefined;
    const setPeds = (fn: (rows: PedRow[]) => PedRow[]) => updateMember(m.id, (cur) => ({ peds: fn(cur.peds) }));
    const pedDeclaredOptions: CustomSelectOption[] = [
      { value: "", label: "-- When declared --" },
      { value: "join", label: m.coveredSince === "inception" ? "At inception" : `When added${joinLabel ? ` (${joinLabel})` : ""}` },
      ...(advanced && py && joinIsValid ? py.commencedYears.filter((y) => y.policyYear > joinYear).map((y) => ({ value: String(y.policyYear), label: `Mid-policy, ${y.label}` })) : []),
      { value: "new", label: "Disclosing now, at porting" },
    ];
    const prev = idx > 0 ? members[idx - 1] : null;

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-start">
          <Field dark={dark} label="Member name">
            <input className={inputCls} value={m.name} onChange={(e) => updateMember(m.id, { name: e.target.value })} placeholder={idx === 0 ? "e.g., Self" : "e.g., Spouse"} />
          </Field>
          <Field dark={dark} label="Covered under this policy">
            <div className="flex flex-wrap items-center gap-2">
              <Segmented
                dark={dark}
                value={m.coveredSince}
                onChange={(v) => updateMember(m.id, v === "inception" ? { coveredSince: v, coveredSinceYear: "" } : { coveredSince: v })}
                options={[
                  { value: "inception", label: "Since inception" },
                  { value: "other", label: "Another year" },
                ]}
              />
            </div>
            {m.coveredSince === "other" && (
              <div className="mt-1.5">
                <CustomSelect value={m.coveredSinceYear} onChange={(v) => updateMember(m.id, { coveredSinceYear: v })} options={laterYearOptions("-- Select year --")} theme={theme} />
              </div>
            )}
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2 lg:col-span-1 lg:pt-6">
            {prev ? (
              <label className={checkLabelCls}>
                <input
                  type="checkbox"
                  checked={m.sameAsPrevious}
                  onChange={(e) => {
                    const on = e.target.checked;
                    updateMember(m.id, (cur) => (on ? { ...copyMemberDetails(prev, cur), sameAsPrevious: true } : { sameAsPrevious: false }));
                  }}
                />
                Same details as {memberLabel(prev, idx - 1)}
              </label>
            ) : (
              <span />
            )}
            {members.length > 1 && (
              <button type="button" className={`${linkBtnCls} !text-red-600 dark:!text-red-300`} onClick={() => removeMember(m.id)}>
                <Trash2 className="w-3.5 h-3.5" /> Remove member
              </button>
            )}
          </div>
        </div>
        {m.sameAsPrevious && prev && <p className={`text-[11px] -mt-2 ${textMuted}`}>Copied from {memberLabel(prev, idx - 1)}. You can still change any field.</p>}

        <div className={`pt-3 border-t ${divider}`}>
          {/* PEDs */}
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-3">
              <span className={`text-[13px] font-bold ${textMain}`}>Any pre-existing diseases?</span>
              <Segmented
                dark={dark}
                value={m.hasPed}
                onChange={(v) => updateMember(m.id, { hasPed: v })}
                options={[
                  { value: "no", label: "No" },
                  { value: "yes", label: "Yes" },
                ]}
              />
            </div>
            {m.hasPed === "yes" && (
              <div className="mt-3 space-y-2">
                {m.peds.map((p) => (
                  <div key={p.id} className="space-y-1.5">
                    <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center">
                      <input
                        className={inputCls}
                        value={p.name}
                        placeholder="Condition, e.g. Diabetes"
                        aria-label="Condition"
                        onChange={(e) => setPeds((rows) => rows.map((r) => (r.id === p.id ? { ...r, name: e.target.value } : r)))}
                      />
                      <CustomSelect value={p.declared} onChange={(v) => setPeds((rows) => rows.map((r) => (r.id === p.id ? { ...r, declared: v } : r)))} options={pedDeclaredOptions} theme={theme} />
                      <button
                        type="button"
                        className={iconBtnCls}
                        title="Remove PED"
                        onClick={() => setPeds((rows) => (rows.length > 1 ? rows.filter((r) => r.id !== p.id) : [newPed()]))}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    {advanced && p.declared !== "new" && (
                      <label className={`${checkLabelCls} !text-[11px]`}>
                        <input type="checkbox" checked={p.overrideOn} onChange={(e) => setPeds((rows) => rows.map((r) => (r.id === p.id ? { ...r, overrideOn: e.target.checked } : r)))} />
                        Insurer override
                      </label>
                    )}
                    {advanced && p.overrideOn && p.declared !== "new" && (
                      <div className="grid grid-cols-[90px_1fr] gap-2">
                        <input
                          className={inputCls}
                          inputMode="numeric"
                          value={p.overrideYears}
                          placeholder="Years"
                          aria-label="Years recognised by the insurer"
                          onChange={(e) => setPeds((rows) => rows.map((r) => (r.id === p.id ? { ...r, overrideYears: digitsOnly(e.target.value).slice(0, 2) } : r)))}
                        />
                        <input
                          className={inputCls}
                          value={p.overrideReason}
                          placeholder="Reason / reference"
                          aria-label="Reason or reference"
                          onChange={(e) => setPeds((rows) => rows.map((r) => (r.id === p.id ? { ...r, overrideReason: e.target.value } : r)))}
                        />
                      </div>
                    )}
                  </div>
                ))}
                <button type="button" className={linkBtnCls} onClick={() => setPeds((rows) => [...rows, newPed()])}>
                  <Plus className="w-3.5 h-3.5" /> Add another PED
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const tabCls = (on: boolean) =>
    `relative -mb-px inline-flex items-center gap-1.5 px-3 py-2 text-[12px] font-bold cursor-pointer rounded-t-lg border whitespace-nowrap ${
      on
        ? dark
          ? "border-white/[0.12] border-b-transparent bg-[#142D42] text-white"
          : "border-[var(--border-strong)] border-b-transparent bg-[var(--surface-elevated,#fff)] text-stone-900"
        : dark
          ? "border-transparent text-stone-400 hover:text-white"
          : "border-transparent text-stone-500 hover:text-stone-900"
    }`;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3 border-b border-stone-200 dark:border-stone-800">
        <div>
          <h1 className={`text-page-title tracking-tight flex items-center gap-2 ${textMain}`}>
            <div className="w-8 h-0.5 flex-shrink-0" style={{ backgroundColor: dark ? "#00D3F3" : "#4673a9" }} />
            <span>Porting Assist</span>
          </h1>
          <p className="text-xs mt-1 font-semibold text-content-muted">Waiting-period carry-forward for each member when porting.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEditPlans && (
            <button
              type="button"
              className={`${ghostBtnCls} !py-1.5 !text-[12px]`}
              aria-expanded={manageOpen}
              onClick={() => {
                const open = !manageOpen;
                setManageOpen(open);
                void loadPlans(open);
              }}
            >
              <Settings2 className="w-3.5 h-3.5" /> Configure
            </button>
          )}
          <Segmented
            dark={dark}
            value={mode}
            onChange={setMode}
            options={[
              { value: "basic", label: "Basic" },
              { value: "advanced", label: "Advanced" },
            ]}
          />
        </div>
      </div>

      <div className="space-y-4 pb-8 pt-3 max-w-6xl">
        {advanced && (
          <p className={`text-[12px] ${textMuted}`}>
            Advanced adds: sum insured changes during the policy, PEDs declared mid-policy, insurer overrides, individual illnesses and existing-plan waiting periods.
          </p>
        )}
        {plansError && <p className="text-[12px] text-red-500">{plansError}</p>}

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

        {/* POLICY (shared) */}
        <section className={`${cardCls} p-4 sm:p-5`}>
          <SectionTitle dark={dark}>Policy and cover</SectionTitle>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <Field dark={dark} label="Current policy">
              <CustomSelect value={currentPlan} onChange={setCurrentPlan} options={planChoices("current")} theme={theme} searchable />
              {currentPlan === CUSTOM && (
                <input className={`${inputCls} mt-1.5`} value={currentPlanCustom} onChange={(e) => setCurrentPlanCustom(e.target.value)} placeholder="Type the plan name" />
              )}
            </Field>
            <Field dark={dark} label="Policy start date" req>
              <DateInputDMY theme={theme} value={startDate} onChange={setStartDate} max={toIso(today)} displayClassName={`${inputCls} flex items-center justify-between gap-2 cursor-pointer`} wrapperClassName="relative w-full" />
            </Field>
            <Field dark={dark} label="Porting plan">
              <CustomSelect value={portingPlan} onChange={setPortingPlan} options={planChoices("porting")} theme={theme} searchable />
              {portingPlan === CUSTOM && (
                <input className={`${inputCls} mt-1.5`} value={portingPlanCustom} onChange={(e) => setPortingPlanCustom(e.target.value)} placeholder="Type the plan name" />
              )}
            </Field>
          </div>

          {/* COVER (shared) */}
          <div className="mt-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <Field dark={dark} label={history ? "Sum insured at start (₹)" : "Current sum insured (₹)"} req hint={amountHint(baseSi)}>
                <input className={inputCls} inputMode="numeric" value={baseSi} onChange={(e) => setBaseSi(digitsOnly(e.target.value))} placeholder="e.g., 1000000" />
              </Field>
              <Field dark={dark} label="Accrued bonus (₹)" hint={amountHint(bonus) ?? "Blank if none."}>
                <input className={inputCls} inputMode="numeric" value={bonus} onChange={(e) => setBonus(digitsOnly(e.target.value))} placeholder="0" />
              </Field>
              <Field dark={dark} label="Eligible SI + accrued bonus">
                <div className={autoCls}>{Number.isFinite(eligiblePreview) && eligiblePreview > 0 ? formatInr(eligiblePreview) : "—"}</div>
              </Field>
              <Field dark={dark} label="New sum insured (₹)" req hint={amountHint(newSi)}>
                <input className={inputCls} inputMode="numeric" value={newSi} onChange={(e) => setNewSi(digitsOnly(e.target.value))} placeholder="e.g., 2000000" />
              </Field>
              <Field dark={dark} label="Enhanced cover">
                <div className={autoCls}>{Number.isFinite(enhancedPreview) ? (enhancedPreview > 0 ? formatInr(enhancedPreview) : "None") : "—"}</div>
              </Field>
            </div>

            {advanced && (
              <div className="mt-3">
                <label className={checkLabelCls}>
                  <input
                    type="checkbox"
                    checked={siChanged}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setSiChanged(on);
                      if (on && siChanges.length === 0) setSiChanges([{ id: newId(), year: "", amount: "" }]);
                    }}
                  />
                  Sum insured changed during the policy
                </label>
                {siChanged && (
                  <div className="mt-2 space-y-2">
                    {siChanges.map((c) => (
                      <div key={c.id} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-start">
                        <CustomSelect value={c.year} onChange={(v) => setSiChanges((rows) => rows.map((r) => (r.id === c.id ? { ...r, year: v } : r)))} options={laterYearOptions("-- From year --")} theme={theme} />
                        <div>
                          <input
                            className={inputCls}
                            inputMode="numeric"
                            value={c.amount}
                            placeholder="New sum insured (₹)"
                            onChange={(e) => setSiChanges((rows) => rows.map((r) => (r.id === c.id ? { ...r, amount: digitsOnly(e.target.value) } : r)))}
                          />
                          {amountHint(c.amount) && <p className={`text-[11px] mt-0.5 ${textMuted}`}>{amountHint(c.amount)}</p>}
                        </div>
                        <button type="button" className={iconBtnCls} title="Remove" onClick={() => setSiChanges((rows) => rows.filter((r) => r.id !== c.id))}>
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                    <div className="flex flex-wrap items-center gap-3">
                      <button type="button" className={linkBtnCls} onClick={() => setSiChanges((rows) => [...rows, { id: newId(), year: "", amount: "" }])}>
                        <Plus className="w-3.5 h-3.5" /> Add change
                      </button>
                      <span className={`text-[11px] ${textMuted}`}>
                        Current sum insured: {Number.isFinite(latestBase) ? formatInr(latestBase) : "—"}. An increase counts only from the year it took effect.
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 mt-2.5">
            <p className={`text-[12px] ${startDate && !py ? "text-red-500" : textMuted}`}>
              {!startDate ? (
                "Enter the start date to work out the policy year at the next renewal."
              ) : py ? (
                <>
                  Now in <b className={textMain}>Policy Year {py.runningPolicyYear}</b> ({formatDate(py.runningYearStart)} – {formatDate(py.runningYearEnd)}). Porting at the renewal on{" "}
                  <b className={textMain}>{formatDate(py.portingRenewal)}</b>: <b className={textMain}>{yearsText(py.completedYearsAtPorting)} completed</b> since inception.
                </>
              ) : pyRaw === "future" ? (
                "The start date can't be in the future."
              ) : (
                "Enter a valid date."
              )}
            </p>
            <button type="button" className={`${linkBtnCls} flex-wrap text-left`} onClick={() => setWpOpen((o) => !o)} aria-expanded={wpOpen}>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${wpOpen ? "rotate-180" : ""}`} />
              Customise waiting periods
              <span className={`font-semibold ${textMuted}`}>({wpSummary})</span>
            </button>
          </div>
          {wpOpen && (
            <div className={`mt-3 pt-3 border-t ${divider} space-y-2.5`}>
              <div className="grid grid-cols-3 gap-3 max-w-xl">
                <Field dark={dark} label="Initial (days)">
                  <input className={inputCls} inputMode="numeric" value={initialDays} onChange={(e) => setInitialDays(digitsOnly(e.target.value).slice(0, 3))} />
                </Field>
                <Field dark={dark} label="Specific disease (yrs)">
                  <input className={inputCls} inputMode="numeric" value={specificYears} onChange={(e) => setSpecificYears(digitsOnly(e.target.value).slice(0, 2))} />
                </Field>
                <Field dark={dark} label="PED (yrs)">
                  <input className={inputCls} inputMode="numeric" value={pedYears} onChange={(e) => setPedYears(digitsOnly(e.target.value).slice(0, 2))} />
                </Field>
              </div>
              {advanced && (
                <>
                  <div className="grid grid-cols-3 gap-3 max-w-xl">
                    <div className={`text-[11px] self-end pb-2 ${textMuted}`}>Current plan (optional, flags a longer wait)</div>
                    <Field dark={dark} label="Specific disease (yrs)">
                      <input className={inputCls} inputMode="numeric" value={exSpecificYears} onChange={(e) => setExSpecificYears(digitsOnly(e.target.value).slice(0, 2))} placeholder="—" />
                    </Field>
                    <Field dark={dark} label="PED (yrs)">
                      <input className={inputCls} inputMode="numeric" value={exPedYears} onChange={(e) => setExPedYears(digitsOnly(e.target.value).slice(0, 2))} placeholder="—" />
                    </Field>
                  </div>
                  {illnesses.map((ill) => (
                    <div key={ill.id} className="grid grid-cols-[2fr_1fr_1fr_auto] gap-2 items-end max-w-2xl">
                      <Field dark={dark} label="Individual illness">
                        <input
                          className={inputCls}
                          value={ill.name}
                          placeholder="e.g., Cataract"
                          onChange={(e) => setIllnesses((rows) => rows.map((r) => (r.id === ill.id ? { ...r, name: e.target.value } : r)))}
                        />
                      </Field>
                      <Field dark={dark} label="New plan (yrs)">
                        <input
                          className={inputCls}
                          inputMode="numeric"
                          value={ill.years}
                          onChange={(e) => setIllnesses((rows) => rows.map((r) => (r.id === ill.id ? { ...r, years: digitsOnly(e.target.value).slice(0, 2) } : r)))}
                        />
                      </Field>
                      <Field dark={dark} label="Current plan (yrs)">
                        <input
                          className={inputCls}
                          inputMode="numeric"
                          value={ill.existingYears}
                          placeholder="—"
                          onChange={(e) => setIllnesses((rows) => rows.map((r) => (r.id === ill.id ? { ...r, existingYears: digitsOnly(e.target.value).slice(0, 2) } : r)))}
                        />
                      </Field>
                      <button type="button" className={`${iconBtnCls} mb-0.5`} title="Remove" onClick={() => setIllnesses((rows) => rows.filter((r) => r.id !== ill.id))}>
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className={linkBtnCls}
                    onClick={() => setIllnesses((rows) => [...rows, { id: newId(), name: "", years: specificYears || String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS), existingYears: "" }])}
                  >
                    <Plus className="w-3.5 h-3.5" /> Add individual illness
                  </button>
                </>
              )}
              {!wpIsDefault && (
                <div>
                  <button
                    type="button"
                    className={linkBtnCls}
                    onClick={() => {
                      setInitialDays(String(DEFAULT_INITIAL_WAITING_DAYS));
                      setSpecificYears(String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS));
                      setPedYears(String(DEFAULT_PED_WAITING_YEARS));
                    }}
                  >
                    Reset to defaults
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* MEMBERS */}
        <section className={cardCls}>
          <div role="tablist" aria-label="Members" className={`flex flex-wrap items-end gap-1 px-3 sm:px-4 pt-3 border-b ${dark ? "border-white/[0.12]" : "border-[var(--border-strong)]"}`}>
            {members.map((m, i) => (
              <button key={m.id} type="button" role="tab" aria-selected={i === activeIdx} className={tabCls(i === activeIdx)} onClick={() => setActiveId(m.id)}>
                <User className="w-3.5 h-3.5" />
                <span className="max-w-[160px] truncate">{memberLabel(m, i)}</span>
              </button>
            ))}
            <button type="button" className={`${tabCls(false)} ${dark ? "!text-blue-300" : "!text-blue-700"}`} onClick={addMember} id="portingAddMember">
              <Plus className="w-3.5 h-3.5" /> Add member
            </button>
          </div>
          <div role="tabpanel" className="p-4 sm:p-5">
            {active ? memberPanel(active, activeIdx) : null}
          </div>
          <div className={`px-4 sm:px-5 py-3.5 border-t ${divider} flex flex-wrap items-center gap-3`}>
            <PrimaryCtaButton theme={theme} onClick={calculate}>
              Calculate
            </PrimaryCtaButton>
            <button type="button" className={ghostBtnCls} onClick={resetAll}>
              Reset
            </button>
            {members.length > 1 && <span className={`text-[12px] ${textMuted}`}>Calculates all {members.length} members together.</span>}
          </div>
        </section>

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
            divider={divider}
            textMain={textMain}
            textMuted={textMuted}
            ghostBtnCls={ghostBtnCls}
            currentPlanName={currentPlanName}
            portingPlanName={portingPlanName}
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
  const existingCount = cols.filter((c) => !c.enhanced).length;
  for (const c of cols) {
    if (c.enhanced) c.title = "Enhanced cover";
    else if (existingCount > 1 && c.first.kind === "base" && c.first.effectiveFromPolicyYear && c.first.effectiveFromPolicyYear > result.joinedInPolicyYear)
      c.title = `Added ${yearName(c.first.effectiveFromPolicyYear)}`;
    else if (existingCount > 1 && c.first.kind === "bonus") c.title = "Accrued bonus";
    else c.title = "Existing cover";
    // The accrued bonus rides with the newest cover (see the bonus note in the result); say so in the heading.
    if (!c.enhanced && c.first.kind === "base" && c.title.startsWith("Added ") && c.portionKeys.includes("bonus")) c.title += " + bonus";
  }
  return cols;
}

/**
 * One explanation for every member. A single member keeps the plain wording.
 * With several members (one plan, so the cover is the same for all), the
 * cover lines appear once, then each member's years of cover and waiting
 * periods, then one closing note. Lines are taken from the engine's own
 * wording (buildCustomerExplanation), whose layout is: heading, blank, years,
 * eligible cover, new sum insured, blank, "Waiting periods under …:",
 * bullets/notes, blank, closing note.
 */
function buildCombinedExplanation(outcomes: { label: string; result: PortingResult }[], opts: { newPlanName?: string; existingPlanName?: string }): string {
  if (outcomes.length === 1) return buildCustomerExplanation(outcomes[0].result, opts);
  const texts = outcomes.map((o) => buildCustomerExplanation(o.result, opts).split("\n"));
  const first = texts[0];
  const out: string[] = [first[0], "", first[3], first[4], "", first[6]];
  outcomes.forEach((o, i) => {
    const t = texts[i];
    const body = t.slice(7, t.length - 1);
    while (body.length && body[body.length - 1] === "") body.pop();
    out.push("", `${o.label} – ${t[2].charAt(0).toLowerCase()}${t[2].slice(1)}`, ...body);
  });
  out.push("", first[first.length - 1]);
  return out.join("\n");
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

/**
 * Columns for one general waiting period shown member by member in a single
 * table. Portions merge where every member's outcome matches. Returns null
 * when the members' cover splits differ (possible with Advanced SI changes
 * and different join years); those rows then stay in per-member tables.
 */
function memberColumns(outcomes: MemberOutcome[], key: string, yearName: (y: number) => string): Column[] | null {
  const shape = (r: PortingResult) => r.portions.map((p) => `${p.key}:${p.amount}:${p.kind}`).join(",");
  const first = outcomes[0].result;
  if (!outcomes.every((o) => shape(o.result) === shape(first))) return null;
  const sig = (portionKey: string) =>
    outcomes
      .map((o) => {
        const p = o.result.portions.find((x) => x.key === portionKey)!;
        const st = cellStatus({ key: portionKey, title: "", amount: p.amount, enhanced: p.kind === "enhanced", portionKeys: [portionKey] }, generalItemOf(o.result, key), o.result);
        return `${st.tone}:${st.text}`;
      })
      .join("|");
  return buildColumns(first, [], yearName, sig);
}

/** Title for a general waiting period shown member by member, e.g. "Specific diseases" + "waiting period 2 years". */
function generalTitle(r: PortingResult, key: string): { name: string; detail: string } {
  const item = generalItemOf(r, key);
  return item ? { name: itemTitle(item), detail: `waiting period ${yearsText(item.waitingYears)}` } : { name: "Initial waiting period", detail: `${r.initialWaitingDays} days` };
}


type Tone = "done" | "left" | "fresh" | "neutral";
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
  return { tone: "left", text: `${yearsText(r.remainingYears)} left`, note };
}

function itemTitle(item: WaitingItemResult): string {
  return item.kind === "specific_general" ? "Specific diseases" : item.name;
}
/** "Declared" column: the calendar year a PED was declared, or "New" when disclosed at porting. */
function declaredLabel(item: WaitingItemResult | null, yearName: (y: number) => string): string {
  if (!item || item.kind !== "ped") return "";
  return item.declaredInPolicyYear == null ? "New" : yearName(item.declaredInPolicyYear);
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

function MemberResult({
  outcome,
  showHeader,
  part,
  showYears = true,
  rows,
  heading,
  pedTitle = true,
  byMember,
  dark,
  divider,
  textMain,
  textMuted,
  yearName,
}: {
  outcome: MemberOutcome;
  showHeader: boolean;
  /** "cover": figures and the sum-insured bar (the same for every member); "waiting": this member's waiting periods; "all": both. */
  part: "cover" | "waiting" | "all";
  /** Show "(n years)" next to the base sum insured (hidden when members have different years). */
  showYears?: boolean;
  /** Only these table rows ("initial" and item keys); all rows when left out. */
  rows?: string[];
  /** Replaces the member name line, e.g. for the "All members" table. */
  heading?: { label: string; note: string };
  /** Show the "Pre-existing diseases · waiting period" title (off when a shared title sits above all members). */
  pedTitle?: boolean;
  /** Show one general waiting period for every member in a single titled table, instead of this member's own tables. */
  byMember?: { key: string; outcomes: MemberOutcome[]; columns: Column[] };
  dark: boolean;
  divider: string;
  textMain: string;
  textMuted: string;
  yearName: (y: number) => string;
}) {
  const { result } = outcome;
  const allItems: WaitingItemResult[] = [result.specificGeneral, ...result.specificNamed, ...result.peds];
  const items = rows ? allItems.filter((i) => rows.includes(i.key)) : allItems;
  const showInitial = !rows || rows.includes(INITIAL_ROW);
  const generalRows: (WaitingItemResult | null)[] = [...(showInitial ? [null] : []), ...items.filter((i) => i.kind !== "ped")];
  const pedItems = items.filter((i) => i.kind === "ped");
  /** General waiting periods (initial, specific diseases, illnesses) or the PED table, which adds a Declared column. */
  const renderTable = (rowsIn: (WaitingItemResult | null)[], peds: boolean) => {
    const cols = buildColumns(result, rowsIn.filter((r): r is WaitingItemResult => r !== null), yearName);
    return (
      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px]">
          <thead>
            <tr className={`border-b ${divider}`}>
              <th className={thCls}>{peds ? "Medical condition" : "Waiting period"}</th>
              {peds && <th className={thCls}>Declared</th>}
              {cols.map((c) => (
                <th key={c.key} className={thCls}>
                  {c.title}
                  <span className="normal-case tracking-normal font-bold"> · {formatInr(c.amount)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rowsIn.map((item) => (
              <tr key={item ? item.key : INITIAL_ROW} className={`border-b ${divider}`}>
                <td className={tdCls}>
                  <div className="font-bold">{item ? itemTitle(item) : "Initial waiting period"}</div>
                  {!peds && <div className={`text-[11px] ${textMuted}`}>{item ? `${yearsText(item.waitingYears)} wait` : `${result.initialWaitingDays} days`}</div>}
                  {item?.override && (
                    <div className={`text-[11px] ${dark ? "text-blue-300" : "text-blue-700"}`}>
                      Insurer recognises {yearsText(item.override.creditYears)} – {item.override.reason}
                    </div>
                  )}
                  {item?.longerByYears && <div className={`text-[11px] font-bold ${dark ? "text-amber-300" : "text-amber-700"}`}>{yearsText(item.longerByYears)} longer than the current plan</div>}
                </td>
                {peds && <td className={`${tdCls} font-bold`}>{declaredLabel(item, yearName)}</td>}
                {cols.map((c) => {
                  const st = cellStatus(c, item, result);
                  return (
                    <td key={c.key} className={tdCls}>
                      {chip(st.tone, st.text)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };
  const flaggedPed = items.find((i) => i.kind === "ped" && i.longerByYears);
  const flagged = [...items.filter((i) => i.kind !== "ped" && i.longerByYears), ...(flaggedPed ? [flaggedPed] : [])];
  const baseParts = result.portions.filter((p) => p.kind === "base");
  const bonusPart = result.portions.find((p) => p.kind === "bonus");

  const chip = (tone: Tone, text: string) => {
    const cls =
      tone === "done"
        ? dark ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-700"
        : tone === "fresh"
          ? dark ? "bg-amber-500/15 text-amber-300" : "bg-amber-50 text-amber-800"
          : tone === "left"
            ? dark ? "bg-blue-500/15 text-blue-300" : "bg-blue-50 text-blue-700"
            : dark ? "bg-white/10 text-stone-200" : "bg-stone-100 text-stone-700";
    return <span className={`inline-block rounded-md px-2 py-0.5 text-[12px] font-bold ${cls}`}>{text}</span>;
  };
  const thCls = `text-left text-[11px] font-black uppercase tracking-wider px-3 py-2 ${textMuted}`;
  const tdCls = `px-3 py-2 text-[13px] align-top ${textMain}`;
  const stat = (label: string, value: string, colour?: string) => (
    <div className={`rounded-xl border px-3 py-2.5 ${divider}`}>
      <div className={`text-[11px] font-bold ${textMuted}`}>{label}</div>
      <div className="text-[20px] font-extrabold leading-tight mt-0.5" style={colour ? { color: colour } : undefined}>
        <span className={colour ? "" : textMain}>{value}</span>
      </div>
    </div>
  );

  if (byMember) {
    const t = generalTitle(result, byMember.key);
    return (
      <div>
        <h5 className={`text-[13px] font-extrabold mb-1 ${textMain}`}>
          {t.name} <span className={`font-bold ${textMuted}`}>· {t.detail}</span>
        </h5>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px]">
            <thead>
              <tr className={`border-b ${divider}`}>
                <th className={thCls}>Member</th>
                {byMember.columns.map((c) => (
                  <th key={c.key} className={thCls}>
                    {c.title}
                    <span className="normal-case tracking-normal font-bold"> · {formatInr(c.amount)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {byMember.outcomes.map((o) => (
                <tr key={o.id} className={`border-b ${divider}`}>
                  <td className={`${tdCls} font-bold`}>{o.label}</td>
                  {byMember.columns.map((c) => {
                    const st = cellStatus(c, generalItemOf(o.result, byMember.key), o.result);
                    return (
                      <td key={c.key} className={tdCls}>
                        {chip(st.tone, st.text)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {showHeader && (
        <div className="flex flex-wrap items-baseline gap-2">
          <h3 className={`text-[14px] font-extrabold ${textMain}`}>{heading ? heading.label : outcome.label}</h3>
          <span className={`text-[12px] ${textMuted}`}>
            {heading ? heading.note : `${outcome.coveredNote} · will have served ${yearsText(result.completedYears)} by the renewal`}
          </span>
        </div>
      )}
      {part !== "waiting" && (
      <>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {stat("Eligible sum insured + accrued bonus", formatInr(result.eligibleAmount), COLOURS.existing)}
        {stat("New sum insured", formatInr(result.newSumInsured))}
        {stat("Enhanced cover", result.enhancedAmount > 0 ? formatInr(result.enhancedAmount) : "None", result.enhancedAmount > 0 ? COLOURS.enhanced : undefined)}
      </div>

      <div>
        <h4 className={`text-[13px] font-extrabold mb-2 ${textMain}`}>How the new sum insured is calculated</h4>
        <div className={`flex h-9 w-full overflow-hidden rounded-lg ${dark ? "bg-white/5" : "bg-stone-100"}`}>
          {result.portions.map((p, i) => (
            <div
              key={p.key}
              title={`${p.label}: ${formatInr(p.amount)}`}
              className="h-full flex items-center justify-center text-[11px] font-bold text-white overflow-hidden whitespace-nowrap"
              style={{
                width: `${(p.amount / result.newSumInsured) * 100}%`,
                backgroundColor: p.kind === "base" ? COLOURS.existing : p.kind === "bonus" ? COLOURS.bonus : COLOURS.enhanced,
                backgroundImage: BAR_MATTE,
                opacity: p.kind === "base" ? Math.max(0.6, 1 - i * 0.18) : 1,
                borderRight: i < result.portions.length - 1 ? "2px solid rgba(255,255,255,0.7)" : undefined,
              }}
            >
              {p.amount / result.newSumInsured > 0.12 ? formatInr(p.amount) : ""}
            </div>
          ))}
        </div>
        <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 mt-2 text-[13px] ${textMain}`}>
          {baseParts.map((p, i) => (
            <span key={p.key} className="inline-flex items-center gap-1.5">
              {i > 0 && <span className={textMuted}>+</span>}
              <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: COLOURS.existing, opacity: Math.max(0.6, 1 - i * 0.18) }} />
              <span>
                {i === 0 ? "Base sum insured" : `Increase from ${yearName(p.effectiveFromPolicyYear ?? 1)}`} <b>{formatInr(p.amount)}</b>{" "}
                {showYears && <span className={textMuted}>({yearsText(p.completedYears)})</span>}
              </span>
            </span>
          ))}
          {bonusPart && (
            <span className="inline-flex items-center gap-1.5">
              <span className={textMuted}>+</span>
              <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: COLOURS.bonus }} />
              Accrued bonus <b>{formatInr(bonusPart.amount)}</b>
            </span>
          )}
          {(baseParts.length > 1 || bonusPart) && (
            <>
              <span className={textMuted}>=</span>
              <span>
                Eligible <b>{formatInr(result.carriedAmount)}</b>
              </span>
            </>
          )}
          {result.enhancedAmount > 0 && (
            <>
              <span className={textMuted}>+</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: COLOURS.enhanced }} />
                Enhanced <b>{formatInr(result.enhancedAmount)}</b>
              </span>
            </>
          )}
          <span className={textMuted}>=</span>
          <span>
            New sum insured <b>{formatInr(result.newSumInsured)}</b>
          </span>
        </div>
        {result.notCarriedAmount > 0 && (
          <p className={`mt-1.5 text-[12px] ${textMuted}`}>
            The new sum insured is lower than the eligible amount, so {formatInr(result.notCarriedAmount)} is not carried. The longest-held cover is carried first.
          </p>
        )}
      </div>
      </>
      )}

      {part !== "cover" && (
      <div>
        {!showHeader && (
          <>
            <h4 className={`text-[13px] font-extrabold mb-1 ${textMain}`}>Your waiting periods under the new plan</h4>
            <p className={`text-[12px] mb-2 ${textMuted}`}>
              Time already served on your existing cover is recognised. {result.enhancedAmount > 0 ? "Waiting periods on the enhanced cover start fresh, subject to the new plan's terms." : ""}
            </p>
          </>
        )}
        {generalRows.length > 0 && renderTable(generalRows, false)}
        {pedItems.length > 0 && (
          <div className={generalRows.length ? "mt-4" : ""}>
            {pedTitle && (
              <h5 className={`text-[13px] font-extrabold mb-1 ${textMain}`}>
                Pre-existing diseases <span className={`font-bold ${textMuted}`}>· waiting period {yearsText(pedItems[0].waitingYears)}</span>
              </h5>
            )}
            {renderTable(pedItems, true)}
          </div>
        )}
        {flagged.length > 0 && (
          <p className={`mt-2 text-[12px] flex gap-1.5 ${dark ? "text-amber-300" : "text-amber-800"}`}>
            <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
            The new plan has a longer waiting period for {flagged.map((i) => (i.kind === "ped" ? "PEDs" : i.kind === "specific_general" ? "specific diseases" : i.name)).join(", ")}. The extra time is
            included above and should be explained to the customer.
          </p>
        )}
      </div>
      )}
    </div>
  );
}

function ResultView({
  outcomes,
  stale,
  dark,
  cardCls,
  divider,
  textMain,
  textMuted,
  ghostBtnCls,
  currentPlanName,
  portingPlanName,
  yearName,
  portingRenewal,
  holdingSince,
}: {
  outcomes: MemberOutcome[];
  stale: boolean;
  dark: boolean;
  cardCls: string;
  divider: string;
  textMain: string;
  textMuted: string;
  ghostBtnCls: string;
  currentPlanName: string;
  portingPlanName: string;
  yearName: (y: number) => string;
  portingRenewal: string;
  holdingSince: string;
}) {
  const [copied, setCopied] = useState(false);
  const many = outcomes.length > 1;
  const common = commonRowKeys(outcomes, yearName);
  /** First PED across members: its waiting period goes in one shared title above the member tables. */
  const pedSource = outcomes.length > 1 ? outcomes.flatMap((o) => o.result.peds)[0] : undefined;
  /** General rows that differ between members: one table per row with a line per member, or per-member tables when the cover splits differ. */
  const differing = outcomes.length > 1 ? differingGeneralKeys(outcomes, common).map((key) => ({ key, columns: memberColumns(outcomes, key, yearName) })) : [];
  const byMemberKeys = differing.filter((d): d is { key: string; columns: Column[] } => d.columns !== null);
  const splitKeys = differing.filter((d) => d.columns === null).map((d) => d.key);
  const sameYears = outcomes.every((o) => o.result.completedYears === outcomes[0].result.completedYears);
  /** Staff-only: with SI changes, which cover the bonus belongs to is an unconfirmed rule (it takes the newest cover's years here). */
  const bonusNote = (() => {
    const r = outcomes[0].result;
    const b = r.portions.find((p) => p.kind === "bonus");
    const bases = r.portions.filter((p) => p.kind === "base");
    if (!b || bases.length < 2) return null;
    return { amount: b.amount, year: yearName(bases[bases.length - 1].effectiveFromPolicyYear ?? 1) };
  })();
  const explanation = buildCombinedExplanation(outcomes, { newPlanName: portingPlanName, existingPlanName: currentPlanName });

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
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /> Details have changed. Press Calculate again to update this result.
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

      {!many ? (
        <MemberResult outcome={outcomes[0]} showHeader={false} part="all" dark={dark} divider={divider} textMain={textMain} textMuted={textMuted} yearName={yearName} />
      ) : (
        <>
          {/* One plan: the cover is the same for every member, so it is shown once. */}
          <MemberResult
            outcome={outcomes[0]}
            showHeader={false}
            part="cover"
            showYears={sameYears}
            dark={dark}
            divider={divider}
            textMain={textMain}
            textMuted={textMuted}
            yearName={yearName}
          />
          <div>
            <h3 className={`text-[13px] font-extrabold mb-1 ${textMain}`}>Your waiting periods under the new plan</h3>
            <p className={`text-[12px] ${textMuted}`}>
              Time already served on existing cover is recognised, member by member.{" "}
              {outcomes[0].result.enhancedAmount > 0 ? "Waiting periods on the enhanced cover start fresh, subject to the new plan's terms." : ""}
            </p>
          </div>
          {common.length > 0 && (
            <MemberResult
              outcome={outcomes[0]}
              showHeader
              part="waiting"
              rows={common}
              heading={{ label: "All members", note: "the same for everyone on this policy" }}
              dark={dark}
              divider={divider}
              textMain={textMain}
              textMuted={textMuted}
              yearName={yearName}
            />
          )}
          {byMemberKeys.map(({ key, columns }) => (
            <div key={key}>
            <MemberResult
              outcome={outcomes[0]}
              showHeader={false}
              part="waiting"
              byMember={{ key, outcomes, columns }}
              dark={dark}
              divider={divider}
              textMain={textMain}
              textMuted={textMuted}
              yearName={yearName}
            />
            </div>
          ))}
          {splitKeys.length > 0 &&
            outcomes.map((o) => (
              <div key={o.id}>
                <MemberResult outcome={o} showHeader part="waiting" rows={splitKeys} dark={dark} divider={divider} textMain={textMain} textMuted={textMuted} yearName={yearName} />
              </div>
            ))}
          {pedSource && (
            <h3 className={`text-[13px] font-extrabold ${textMain}`}>
              Pre-existing diseases <span className={`font-bold ${textMuted}`}>· waiting period {yearsText(pedSource.waitingYears)}</span>
            </h3>
          )}
          {outcomes.map((o) => {
            const own = o.result.peds.map((i) => i.key);
            return (
              <div key={o.id}>
                {own.length ? (
                  <MemberResult outcome={o} showHeader part="waiting" rows={own} pedTitle={false} dark={dark} divider={divider} textMain={textMain} textMuted={textMuted} yearName={yearName} />
                ) : (
                  <p className={`text-[13px] ${textMain}`}>
                    <b>{o.label}</b>{" "}
                    <span className={textMuted}>
                      {o.coveredNote} · will have served {yearsText(o.result.completedYears)} by the renewal · no pre-existing diseases
                    </span>
                  </p>
                )}
              </div>
            );
          })}
        </>
      )}

      {/* Share */}
      <div className={`pt-4 border-t ${divider} space-y-3`}>
        <h3 className={`text-[13px] font-extrabold ${textMain}`}>Share with the customer</h3>
        <PortingImage
          outcomes={outcomes}
          currentPlanName={currentPlanName}
          portingPlanName={portingPlanName}
          portingRenewal={portingRenewal}
          holdingSince={holdingSince}
          yearName={yearName}
          ghostBtnCls={ghostBtnCls}
          textMuted={textMuted}
        />
        <div>
          <p className={`text-[11px] font-bold mb-1 ${textMuted}`}>Customer explanation (draft wording – final text to be supplied)</p>
          <textarea
            readOnly
            value={explanation}
            rows={Math.min(16, explanation.split("\n").length + 1)}
            className={`w-full rounded-lg border px-3 py-2 text-[12.5px] leading-relaxed ${dark ? "bg-[#102236] border-[#1e3e5c] text-[#eff6ff]" : "bg-white border-stone-250 text-stone-850"}`}
          />
          <button type="button" className={`${ghostBtnCls} mt-2`} onClick={copyExplanation}>
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copied ? "Copied" : "Copy explanation"}
          </button>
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
  muted: "#64748b",
  line: "#e2e8f0",
  soft: "#f6f8fb",
  tone: {
    done: { bg: "#e7f6ef", fg: "#047857" },
    left: { bg: "#e8f0fe", fg: "#1d4ed8" },
    fresh: { bg: "#fff3dc", fg: "#b45309" },
    neutral: { bg: "#eef1f5", fg: "#475569" },
  } as Record<Tone, { bg: string; fg: string }>,
};

function PortingImage({
  outcomes,
  currentPlanName,
  portingPlanName,
  portingRenewal,
  holdingSince,
  yearName,
  ghostBtnCls,
  textMuted,
}: {
  outcomes: MemberOutcome[];
  currentPlanName: string;
  portingPlanName: string;
  portingRenewal: string;
  holdingSince: string;
  yearName: (y: number) => string;
  ghostBtnCls: string;
  textMuted: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<{ text: string; error: boolean }>({ text: "", error: false });
  const many = outcomes.length > 1;
  const common = commonRowKeys(outcomes, yearName);
  /** First PED across members: its waiting period goes in one shared title above the member tables. */
  const pedSource = outcomes.length > 1 ? outcomes.flatMap((o) => o.result.peds)[0] : undefined;
  /** General rows that differ between members: one table per row with a line per member, or per-member tables when the cover splits differ. */
  const differing = outcomes.length > 1 ? differingGeneralKeys(outcomes, common).map((key) => ({ key, columns: memberColumns(outcomes, key, yearName) })) : [];
  const byMemberKeys = differing.filter((d): d is { key: string; columns: Column[] } => d.columns !== null);
  const splitKeys = differing.filter((d) => d.columns === null).map((d) => d.key);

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
        backgroundColor: "#ffffff",
        scale: 3,
        onclone: async (cloneDoc: Document) => {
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
    <span style={{ display: "inline-block", background: IMG.tone[tone].bg, color: IMG.tone[tone].fg, fontSize: 12, fontWeight: 800, padding: "3px 8px", borderRadius: 6, lineHeight: "16px" }}>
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
    const headCell = { padding: "8px 12px", fontSize: 11, fontWeight: 800, color: IMG.muted, letterSpacing: 0.4 } as const;
    const renderTable = (rowsIn: (WaitingItemResult | null)[], peds: boolean) => {
      const gridCols = `minmax(0,1.25fr) ${peds ? "minmax(0,0.55fr) " : ""}${columns.map(() => "minmax(0,1fr)").join(" ")}`;
      return (
        <div style={{ border: `1px solid ${IMG.line}`, borderRadius: 10, overflow: "hidden" }}>
          <div style={{ display: "grid", gridTemplateColumns: gridCols, background: IMG.soft, borderBottom: `1px solid ${IMG.line}` }}>
            <div style={headCell}>{peds ? "MEDICAL CONDITION" : "WAITING PERIOD"}</div>
            {peds && <div style={headCell}>DECLARED</div>}
            {columns.map((c) => (
              <div key={c.key} style={headCell}>
                {columns.length > 2 ? (
                  <>
                    {c.title.toUpperCase()}
                    <div style={{ color: IMG.ink, letterSpacing: 0, marginTop: 1 }}>{formatInr(c.amount)}</div>
                  </>
                ) : (
                  <>
                    {c.title.toUpperCase()} <span style={{ color: IMG.ink, letterSpacing: 0 }}>· {formatInr(c.amount)}</span>
                  </>
                )}
              </div>
            ))}
          </div>
          {rowsIn.map((item, idx) => (
            <div key={item ? item.key : "initial"} style={{ display: "grid", gridTemplateColumns: gridCols, borderTop: idx > 0 ? `1px solid ${IMG.line}` : undefined }}>
              <div style={{ padding: "9px 12px" }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: IMG.ink }}>{item ? itemTitle(item) : "Initial waiting period"}</div>
                {!peds && <div style={{ fontSize: 11, color: IMG.muted, marginTop: 2 }}>{item ? `${yearsText(item.waitingYears)} wait` : `${result.initialWaitingDays} days`}</div>}
              </div>
              {peds && <div style={{ padding: "9px 12px", fontSize: 13, fontWeight: 700, color: IMG.ink }}>{declaredLabel(item, yearName)}</div>}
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
        <div style={{ fontSize: 11.5, color: IMG.muted, fontWeight: 700 }}>{label}</div>
        <div style={{ fontSize: 22, fontWeight: 800, color: IMG.ink, marginTop: 2 }}>{value}</div>
        {note && <div style={{ fontSize: 11, color: IMG.muted, marginTop: 1 }}>{note}</div>}
      </div>
    );
    const legend = (colour: string, label: string, amount: number, note?: string, opacity = 1) => (
      <div key={label} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: IMG.ink }}>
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
            <span style={{ fontSize: 16, fontWeight: 800, color: IMG.ink }}>{show.heading ? show.heading.label : o.label}</span>
            <span style={{ fontSize: 12, color: IMG.muted }}>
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
          {figure("Enhanced cover", result.enhancedAmount > 0 ? formatInr(result.enhancedAmount) : "None", COLOURS.enhanced, result.enhancedAmount > 0 ? "Waiting periods start fresh" : undefined)}
        </div>

        <div style={{ marginTop: 16 }}>
          <div style={{ display: "flex", height: 32, borderRadius: 8, overflow: "hidden", background: "#eef1f6" }}>
            {result.portions.map((p, i) => (
              <div
                key={p.key}
                style={{
                  width: `${(p.amount / result.newSumInsured) * 100}%`,
                  backgroundColor: p.kind === "base" ? COLOURS.existing : p.kind === "bonus" ? COLOURS.bonus : COLOURS.enhanced,
                  backgroundImage: BAR_MATTE,
                  opacity: p.kind === "base" ? Math.max(0.6, 1 - i * 0.18) : 1,
                  borderRight: i < result.portions.length - 1 ? "2px solid #ffffff" : undefined,
                  color: "#ffffff",
                  fontSize: 11.5,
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
              : legend(COLOURS.existing, "Existing cover", baseTotal, show.years ? `(${yearsText(base[0]?.completedYears ?? result.completedYears)})` : undefined)}
            {bonus > 0 && legend(COLOURS.bonus, "Accrued bonus", bonus)}
            {result.enhancedAmount > 0 && legend(COLOURS.enhanced, "Enhanced cover", result.enhancedAmount)}
          </div>
          {result.notCarriedAmount > 0 && (
            <div style={{ fontSize: 11.5, color: IMG.muted, marginTop: 6 }}>The new sum insured is lower than the eligible cover, so {formatInr(result.notCarriedAmount)} is not carried.</div>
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
              <div style={{ fontSize: 13.5, fontWeight: 800, color: IMG.ink, marginBottom: 8 }}>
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
   * Advanced details the tables can't show: insurer overrides and waiting periods
   * longer than the current plan's. The override reason stays off the image
   * (it is often an internal reference).
   */
  const imageNotes: string[] = (() => {
    const notes: string[] = [];
    outcomes.forEach((o) => {
      const who = many ? `${o.label} – ` : "";
      const r = o.result;
      for (const i of [r.specificGeneral, ...r.specificNamed, ...r.peds]) {
        if (i.override) notes.push(`${who}${itemTitle(i)}: the insurer recognises ${yearsText(i.override.creditYears)} already served.`);
      }
      for (const i of [r.specificGeneral, ...r.specificNamed]) {
        if (i.longerByYears) notes.push(`${itemTitle(i)}: the new plan's wait is ${yearsText(i.longerByYears)} longer than your current plan. The extra time is included above.`);
      }
      const pedLonger = r.peds.find((i) => i.longerByYears);
      if (pedLonger) notes.push(`Pre-existing diseases: the new plan's wait is ${yearsText(pedLonger.longerByYears!)} longer than your current plan. The extra time is included above.`);
    });
    return [...new Set(notes)];
  })();

  /** One general waiting period that differs between members: a titled table with a row per member. */
  const byMemberTable = (key: string, columns: Column[], first: boolean) => {
    const t = generalTitle(outcomes[0].result, key);
    const head = { padding: "8px 12px", fontSize: 11, fontWeight: 800, color: IMG.muted, letterSpacing: 0.4 } as const;
    const gridCols = `minmax(0,1.25fr) ${columns.map(() => "minmax(0,1fr)").join(" ")}`;
    return (
      <div key={key} style={{ marginTop: first ? 0 : 16 }}>
        <div style={{ fontSize: 16, fontWeight: 800, color: IMG.ink, marginBottom: 10 }}>
          {t.name} <span style={{ fontSize: 13, fontWeight: 600, color: IMG.muted }}>· {t.detail}</span>
        </div>
        <div style={{ border: `1px solid ${IMG.line}`, borderRadius: 10, overflow: "hidden" }}>
          <div style={{ display: "grid", gridTemplateColumns: gridCols, background: IMG.soft, borderBottom: `1px solid ${IMG.line}` }}>
            <div style={head}>MEMBER</div>
            {columns.map((c) => (
              <div key={c.key} style={head}>
                {columns.length > 2 ? (
                  <>
                    {c.title.toUpperCase()}
                    <div style={{ color: IMG.ink, letterSpacing: 0, marginTop: 1 }}>{formatInr(c.amount)}</div>
                  </>
                ) : (
                  <>
                    {c.title.toUpperCase()} <span style={{ color: IMG.ink, letterSpacing: 0 }}>· {formatInr(c.amount)}</span>
                  </>
                )}
              </div>
            ))}
          </div>
          {outcomes.map((o, idx) => (
            <div key={o.id} style={{ display: "grid", gridTemplateColumns: gridCols, borderTop: idx > 0 ? `1px solid ${IMG.line}` : undefined }}>
              <div style={{ padding: "9px 12px", fontSize: 13, fontWeight: 800, color: IMG.ink }}>{o.label}</div>
              {columns.map((c) => {
                const st = cellStatus(c, generalItemOf(o.result, key), o.result);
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
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={ghostBtnCls} onClick={copyImage}>
          <Copy className="w-4 h-4" /> Copy image
        </button>
        <button type="button" className={ghostBtnCls} onClick={download}>
          <Download className="w-4 h-4" /> Download
        </button>
        {status.text && <span className={`text-[12px] ${status.error ? "text-red-500" : textMuted}`}>{status.text}</span>}
      </div>
      <div className="overflow-x-auto">
        <div ref={ref} style={{ width: 760, background: "#ffffff", borderRadius: 16, overflow: "hidden", fontFamily: "Manrope, sans-serif", border: `1px solid ${IMG.line}` }}>
          <div style={{ backgroundColor: IMG.headerBg, borderBottom: `3px solid ${IMG.headerRule}`, padding: "20px 26px 18px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.2, color: "rgba(255,255,255,0.85)" }}>PORTING SUMMARY</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: "#ffffff", marginTop: 4, lineHeight: 1.25 }}>
                {currentPlanName || "Current policy"} <span style={{ color: "#7dd3fc" }}>→</span> {portingPlanName || "New plan"}
              </div>
              <div style={{ fontSize: 13, color: "rgba(255,255,255,0.82)", marginTop: 5 }}>
                Holding since {holdingSince} · Renewal on {portingRenewal}
              </div>
            </div>
            <img src={DITTO_LOGO_DATA_URI} alt="ditto" style={{ height: 28, marginTop: 2 }} />
          </div>
          {many ? (
            <>
              {memberSection(outcomes[0], { cover: true, waiting: false, header: false, years: outcomes.every((o) => o.result.completedYears === outcomes[0].result.completedYears) })}
              {common.length > 0 && memberSection(outcomes[0], { cover: false, waiting: true, header: true, years: true, rows: common, heading: { label: "All members", note: "the same for everyone on this policy" } })}
              {byMemberKeys.length > 0 && (
                <div style={{ padding: "16px 26px 18px", borderTop: `1px solid ${IMG.line}` }}>
                  {byMemberKeys.map(({ key, columns }, i) => byMemberTable(key, columns, i === 0))}
                </div>
              )}
              {splitKeys.length > 0 && outcomes.map((o) => memberSection(o, { cover: false, waiting: true, header: true, years: true, rows: splitKeys }))}
              {pedSource && (
                <div style={{ padding: "16px 26px 4px", borderTop: `1px solid ${IMG.line}`, fontSize: 16, fontWeight: 800, color: IMG.ink }}>
                  Pre-existing diseases <span style={{ fontSize: 13, fontWeight: 600, color: IMG.muted }}>· waiting period {yearsText(pedSource.waitingYears)}</span>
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
              <div style={{ fontSize: 13.5, fontWeight: 800, color: IMG.ink, marginBottom: 6 }}>Good to know</div>
              {imageNotes.map((n) => (
                <div key={n} style={{ display: "flex", gap: 8, fontSize: 12.5, color: IMG.ink, marginTop: 3 }}>
                  <span style={{ color: IMG.muted }}>•</span>
                  <span>{n}</span>
                </div>
              ))}
            </div>
          )}
          <div style={{ background: IMG.soft, borderTop: `1px solid ${IMG.line}`, padding: "10px 26px", fontSize: 11, color: IMG.muted }}>
            Time already served on existing cover is recognised; waiting periods on enhanced cover start fresh. Illustration only — final terms depend on the new insurer&apos;s acceptance,
            underwriting and the plan&apos;s wording.
          </div>
        </div>
      </div>
    </div>
  );
}
