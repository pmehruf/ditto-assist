/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Porting Assist — one insured individual, Basic / Advanced.
//
// Compact single-card form (current policy → porting plan → PEDs), then a
// short result: three figures, how the new sum insured is made up, the
// waiting periods under the new plan, a customer explanation and a
// shareable image. Policy years come from the policy start date and the
// NEXT renewal (src/portingPolicyYear.ts); all waiting-period arithmetic is
// in src/portingAssistEngine.ts. Plan names come from the editable lists
// (Manage plan lists), which never change the calculation.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Plus, Trash2, Copy, Check, AlertTriangle, ChevronDown, Settings2, Pencil, EyeOff, Eye, Download, ImageIcon, X } from "lucide-react";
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

const CUSTOM = "__custom";
let idCounter = 0;
const newId = () => `r${Date.now().toString(36)}${(idCounter++).toString(36)}`;
const digitsOnly = (v: string) => v.replace(/[^\d]/g, "");
const toNum = (v: string): number => (v.trim() === "" ? NaN : Number(v));
const toOptNum = (v: string): number | null => (v.trim() === "" ? null : Number(v));
const newPed = (): PedRow => ({ id: newId(), name: "", declared: "", overrideOn: false, overrideYears: "", overrideReason: "" });

const COLOURS = { existing: "#2563eb", bonus: "#0d9488", enhanced: "#f59e0b" };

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

  // Current policy
  const [currentPlan, setCurrentPlan] = useState("");
  const [currentPlanCustom, setCurrentPlanCustom] = useState("");
  const [startDate, setStartDate] = useState("");
  const [coveredSince, setCoveredSince] = useState<"inception" | "other">("inception");
  const [coveredSinceYear, setCoveredSinceYear] = useState("");
  const [baseSi, setBaseSi] = useState("");
  const [bonus, setBonus] = useState("");
  // Advanced: sum insured history
  const [siChanged, setSiChanged] = useState(false);
  const [siChanges, setSiChanges] = useState<SiChangeRow[]>([]);

  // Porting plan
  const [portingPlan, setPortingPlan] = useState("");
  const [portingPlanCustom, setPortingPlanCustom] = useState("");
  const [newSi, setNewSi] = useState("");
  const [wpOpen, setWpOpen] = useState(false);
  const [initialDays, setInitialDays] = useState(String(DEFAULT_INITIAL_WAITING_DAYS));
  const [specificYears, setSpecificYears] = useState(String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS));
  const [pedYears, setPedYears] = useState(String(DEFAULT_PED_WAITING_YEARS));
  const [exSpecificYears, setExSpecificYears] = useState("");
  const [exPedYears, setExPedYears] = useState("");
  const [illnesses, setIllnesses] = useState<IllnessRow[]>([]);

  // PEDs
  const [hasPed, setHasPed] = useState<"no" | "yes">("no");
  const [peds, setPeds] = useState<PedRow[]>([newPed()]);

  const [result, setResult] = useState<PortingResult | null>(null);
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
  const joinYear = coveredSince === "inception" ? 1 : toNum(coveredSinceYear);
  const joinIsValid = Number.isInteger(joinYear) && joinYear >= 1;
  const joinLabel = py && coveredSince === "other" ? py.commencedYears.find((y) => y.policyYear === joinYear) : undefined;

  const planChoices = (list: ListType): CustomSelectOption[] => [
    { value: "", label: "-- Select plan --" },
    ...planOptions.filter((o) => o.listType === list && o.active).map((o) => ({ value: o.name, label: o.name })),
    { value: CUSTOM, label: "Other (type name)" },
  ];
  const currentPlanName = currentPlan === CUSTOM ? currentPlanCustom.trim() : currentPlan;
  const portingPlanName = portingPlan === CUSTOM ? portingPlanCustom.trim() : portingPlan;

  const useHistory = advanced && siChanged;
  const latestBase = (() => {
    if (!useHistory) return toNum(baseSi);
    const rows = [{ y: 1, a: toNum(baseSi) }, ...siChanges.map((c) => ({ y: toNum(c.year), a: toNum(c.amount) }))].filter((r) => Number.isFinite(r.y) && Number.isFinite(r.a));
    rows.sort((a, b) => a.y - b.y);
    return rows.length ? rows[rows.length - 1].a : NaN;
  })();
  const bonusNum = bonus.trim() === "" ? 0 : toNum(bonus);
  const eligiblePreview = Number.isFinite(latestBase) ? latestBase + bonusNum : NaN;
  const newSiNum = toNum(newSi);
  const enhancedPreview = Number.isFinite(eligiblePreview) && Number.isFinite(newSiNum) ? Math.max(0, newSiNum - eligiblePreview) : NaN;

  const buildInput = (): PortingInput => ({
    currentPolicyYear: py ? engineYearAtPorting(py) : NaN,
    joinedInPolicyYear: joinYear,
    sumInsuredSteps: useHistory
      ? [{ fromPolicyYear: 1, baseSumInsured: toNum(baseSi) }, ...siChanges.map((c) => ({ fromPolicyYear: toNum(c.year), baseSumInsured: toNum(c.amount) }))]
      : [{ fromPolicyYear: 1, baseSumInsured: toNum(baseSi) }],
    accruedBonus: bonusNum,
    newSumInsured: newSiNum,
    newPlanWaiting: { initialDays: toNum(initialDays), specificIllnessYears: toNum(specificYears), pedYears: toNum(pedYears) },
    existingPlanWaiting: advanced ? { specificIllnessYears: toOptNum(exSpecificYears), pedYears: toOptNum(exPedYears) } : {},
    illnesses: (advanced ? illnesses : []).map((i) => ({ id: i.id, name: i.name, waitingYears: toNum(i.years), existingPlanWaitingYears: toOptNum(i.existingYears) })),
    peds: (hasPed === "yes" ? peds : []).map((p) => ({
      id: p.id,
      name: p.name,
      declaredInPolicyYear: p.declared === "new" ? null : p.declared === "join" ? joinYear : advanced ? toNum(p.declared) : NaN,
      override: advanced && p.overrideOn ? { creditYears: toNum(p.overrideYears), reason: p.overrideReason } : null,
    })),
  });

  const currentKey = JSON.stringify([mode, startDate, buildInput(), currentPlanName, portingPlanName]);
  const stale = result !== null && currentKey !== resultKey;

  const calculate = () => {
    const problems: string[] = [];
    if (!startDate) problems.push("Enter the current policy start date.");
    else if (pyRaw === "invalid") problems.push("The policy start date is not a valid date.");
    else if (pyRaw === "future") problems.push("The policy start date can't be in the future.");
    if (coveredSince === "other" && !coveredSinceYear) problems.push("Choose the year this person was added to the policy.");
    if (hasPed === "yes" && peds.some((p) => p.declared === "")) problems.push("Choose when each PED was declared.");
    if (py) problems.push(...validatePortingInput(buildInput()).filter((e) => !e.includes("choose the policy year it was declared")));
    const unique = [...new Set(problems)];
    setErrors(unique);
    if (unique.length || !py) {
      setResult(null);
      return;
    }
    setResult(calculatePorting(buildInput()));
    setResultKey(currentKey);
  };

  const resetAll = () => {
    setCurrentPlan("");
    setCurrentPlanCustom("");
    setStartDate("");
    setCoveredSince("inception");
    setCoveredSinceYear("");
    setBaseSi("");
    setBonus("");
    setSiChanged(false);
    setSiChanges([]);
    setPortingPlan("");
    setPortingPlanCustom("");
    setNewSi("");
    setWpOpen(false);
    setInitialDays(String(DEFAULT_INITIAL_WAITING_DAYS));
    setSpecificYears(String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS));
    setPedYears(String(DEFAULT_PED_WAITING_YEARS));
    setExSpecificYears("");
    setExPedYears("");
    setIllnesses([]);
    setHasPed("no");
    setPeds([newPed()]);
    setResult(null);
    setErrors([]);
  };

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

  const amountHint = (v: string) => {
    const n = toNum(v);
    return Number.isFinite(n) && n > 0 ? `= ${formatInr(n)}` : undefined;
  };
  /** Calendar-year label for a policy year, e.g. "2025". */
  const yearName = (policyYear: number) => py?.commencedYears.find((c) => c.policyYear === policyYear)?.label ?? `Year ${policyYear}`;

  const otherYearOptions: CustomSelectOption[] = [
    { value: "", label: py ? "-- Select year --" : "Enter start date first" },
    ...(py ? py.commencedYears.filter((y) => y.policyYear > 1).map((y) => ({ value: String(y.policyYear), label: `${y.label} (from ${formatDate(y.start)})` })) : []),
  ];
  const pedDeclaredOptions: CustomSelectOption[] = [
    { value: "", label: "-- When declared --" },
    { value: "join", label: coveredSince === "inception" ? "At inception" : `When added${joinLabel ? ` (${joinLabel.label})` : ""}` },
    ...(advanced && py && joinIsValid ? py.commencedYears.filter((y) => y.policyYear > joinYear).map((y) => ({ value: String(y.policyYear), label: `Mid-policy, ${y.label}` })) : []),
    { value: "new", label: "Disclosing now, at porting" },
  ];
  const siYearOptions: CustomSelectOption[] = [
    { value: "", label: py ? "-- From year --" : "Start date first" },
    ...(py ? py.commencedYears.filter((y) => y.policyYear > 1).map((y) => ({ value: String(y.policyYear), label: `${y.label} (from ${formatDate(y.start)})` })) : []),
  ];

  const wpIsDefault =
    initialDays === String(DEFAULT_INITIAL_WAITING_DAYS) && specificYears === String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS) && pedYears === String(DEFAULT_PED_WAITING_YEARS);
  const wpSummary = `${wpIsDefault ? "defaults: " : ""}${initialDays || "–"} days · ${specificYears || "–"} yrs specific · ${pedYears || "–"} yrs PED`;
  const yearsAtPorting = py && joinIsValid ? py.runningPolicyYear - joinYear + 1 : null;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3 border-b border-stone-200 dark:border-stone-800">
        <div>
          <h1 className={`text-page-title tracking-tight flex items-center gap-2 ${textMain}`}>
            <div className="w-8 h-0.5 flex-shrink-0" style={{ backgroundColor: dark ? "#00D3F3" : "#4673a9" }} />
            <span>Porting Assist</span>
          </h1>
          <p className="text-xs mt-1 font-semibold text-content-muted">Waiting-period carry-forward for one insured person.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            dark={dark}
            value={mode}
            onChange={setMode}
            options={[
              { value: "basic", label: "Basic" },
              { value: "advanced", label: "Advanced" },
            ]}
          />
          {canEditPlans && (
            <button
              type="button"
              className={`${ghostBtnCls} !py-1.5 !text-[12px]`}
              onClick={() => {
                const open = !manageOpen;
                setManageOpen(open);
                void loadPlans(open);
              }}
            >
              <Settings2 className="w-3.5 h-3.5" /> Manage plan lists
            </button>
          )}
        </div>
      </div>

      <div className="space-y-4 pb-8 pt-3 max-w-5xl">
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

        <section className={`${cardCls} divide-y ${dark ? "divide-white/[0.08]" : "divide-stone-200"}`}>
          {/* CURRENT POLICY */}
          <div className="p-4 sm:p-5">
            <SectionTitle dark={dark}>Current policy</SectionTitle>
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
              <Field dark={dark} label="Covered under this policy">
                <Segmented
                  dark={dark}
                  value={coveredSince}
                  onChange={(v) => {
                    setCoveredSince(v);
                    if (v === "inception") setCoveredSinceYear("");
                  }}
                  options={[
                    { value: "inception", label: "Since inception" },
                    { value: "other", label: "Another year" },
                  ]}
                />
                {coveredSince === "other" && (
                  <div className="mt-1.5">
                    <CustomSelect value={coveredSinceYear} onChange={setCoveredSinceYear} options={otherYearOptions} theme={theme} />
                  </div>
                )}
              </Field>
              <Field dark={dark} label={useHistory ? "Sum insured at start (₹)" : "Current policy sum insured (₹)"} req hint={amountHint(baseSi)}>
                <input className={inputCls} inputMode="numeric" value={baseSi} onChange={(e) => setBaseSi(digitsOnly(e.target.value))} placeholder="e.g., 1000000" />
              </Field>
              <Field dark={dark} label="Accrued bonus (₹)" hint={amountHint(bonus) ?? "Leave blank if none."}>
                <input className={inputCls} inputMode="numeric" value={bonus} onChange={(e) => setBonus(digitsOnly(e.target.value))} placeholder="0" />
              </Field>
              <Field dark={dark} label="Eligible sum insured + accrued bonus">
                <div className={autoCls}>{Number.isFinite(eligiblePreview) && eligiblePreview > 0 ? formatInr(eligiblePreview) : "—"}</div>
              </Field>
            </div>

            {startDate && (
              <p className={`text-[12px] mt-2.5 ${py ? textMuted : "text-red-500"}`}>
                {py ? (
                  <>
                    Now in <b className={textMain}>Policy Year {py.runningPolicyYear}</b> ({formatDate(py.runningYearStart)} – {formatDate(py.runningYearEnd)}). Porting at the renewal on{" "}
                    <b className={textMain}>{formatDate(py.portingRenewal)}</b>:{" "}
                    <b className={textMain}>{yearsText(yearsAtPorting ?? py.completedYearsAtPorting)} completed</b>
                    {coveredSince === "other" && joinLabel ? ` since ${joinLabel.label}` : ""}.
                  </>
                ) : pyRaw === "future" ? (
                  "The start date can't be in the future."
                ) : (
                  "Enter a valid date."
                )}
              </p>
            )}

            {advanced && (
              <div className="mt-3">
                <label className={`inline-flex items-center gap-2 cursor-pointer text-[12px] font-bold ${dark ? "text-blue-300" : "text-blue-700"}`}>
                  <input
                    type="checkbox"
                    checked={siChanged}
                    onChange={(e) => {
                      setSiChanged(e.target.checked);
                      if (e.target.checked && siChanges.length === 0) setSiChanges([{ id: newId(), year: "", amount: "" }]);
                    }}
                  />
                  Sum insured changed during the policy
                </label>
                {siChanged && (
                  <div className="mt-2 space-y-2 max-w-2xl">
                    {siChanges.map((c) => (
                      <div key={c.id} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-start">
                        <CustomSelect value={c.year} onChange={(v) => setSiChanges((rows) => rows.map((r) => (r.id === c.id ? { ...r, year: v } : r)))} options={siYearOptions} theme={theme} />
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

          {/* PORTING PLAN */}
          <div className="p-4 sm:p-5">
            <SectionTitle dark={dark}>Porting plan</SectionTitle>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <Field dark={dark} label="Porting plan">
                <CustomSelect value={portingPlan} onChange={setPortingPlan} options={planChoices("porting")} theme={theme} searchable />
                {portingPlan === CUSTOM && (
                  <input className={`${inputCls} mt-1.5`} value={portingPlanCustom} onChange={(e) => setPortingPlanCustom(e.target.value)} placeholder="Type the plan name" />
                )}
              </Field>
              <Field dark={dark} label="New sum insured (₹)" req hint={amountHint(newSi)}>
                <input className={inputCls} inputMode="numeric" value={newSi} onChange={(e) => setNewSi(digitsOnly(e.target.value))} placeholder="e.g., 2000000" />
              </Field>
              <Field dark={dark} label="Enhanced cover">
                <div className={autoCls}>{Number.isFinite(enhancedPreview) ? (enhancedPreview > 0 ? formatInr(enhancedPreview) : "None") : "—"}</div>
              </Field>
            </div>

            <button type="button" className={`${linkBtnCls} mt-2.5 flex-wrap text-left`} onClick={() => setWpOpen((o) => !o)} aria-expanded={wpOpen}>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${wpOpen ? "rotate-180" : ""}`} />
              Customise waiting periods
              <span className={`font-semibold ${textMuted}`}>({wpSummary})</span>
            </button>
            {wpOpen && (
              <div className="mt-2 space-y-2.5">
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
          </div>

          {/* PEDs */}
          <div className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-3">
              <span className={`text-[13px] font-bold ${textMain}`}>Does the customer have any pre-existing diseases?</span>
              <Segmented
                dark={dark}
                value={hasPed}
                onChange={setHasPed}
                options={[
                  { value: "no", label: "No" },
                  { value: "yes", label: "Yes" },
                ]}
              />
            </div>
            {hasPed === "yes" && (
              <div className="mt-3 space-y-2 max-w-3xl">
                {peds.map((p) => (
                  <div key={p.id} className="space-y-1.5">
                    <div className={`grid grid-cols-1 gap-2 items-center ${advanced ? "sm:grid-cols-[1.3fr_1fr_auto_auto]" : "sm:grid-cols-[1.3fr_1fr_auto]"}`}>
                      <input
                        className={inputCls}
                        value={p.name}
                        placeholder="Condition, e.g. Diabetes"
                        aria-label="Condition"
                        onChange={(e) => setPeds((rows) => rows.map((r) => (r.id === p.id ? { ...r, name: e.target.value } : r)))}
                      />
                      <CustomSelect
                        value={p.declared}
                        onChange={(v) => setPeds((rows) => rows.map((r) => (r.id === p.id ? { ...r, declared: v } : r)))}
                        options={pedDeclaredOptions}
                        theme={theme}
                      />
                      {advanced && (
                        <label className={`inline-flex items-center gap-1.5 cursor-pointer text-[12px] font-bold whitespace-nowrap ${dark ? "text-blue-300" : "text-blue-700"}`}>
                          <input type="checkbox" checked={p.overrideOn} onChange={(e) => setPeds((rows) => rows.map((r) => (r.id === p.id ? { ...r, overrideOn: e.target.checked } : r)))} />
                          Insurer override
                        </label>
                      )}
                      <button
                        type="button"
                        className={`${iconBtnCls} justify-self-start`}
                        title="Remove PED"
                        onClick={() => setPeds((rows) => (rows.length > 1 ? rows.filter((r) => r.id !== p.id) : [newPed()]))}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    {advanced && p.overrideOn && (
                      <div className="grid grid-cols-[110px_1fr] gap-2 sm:pl-4">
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
                          placeholder="Reason / reference, e.g. insurer porting decision ref."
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

          <div className="p-4 sm:p-5 flex flex-wrap items-center gap-3">
            <PrimaryCtaButton theme={theme} onClick={calculate}>
              Calculate
            </PrimaryCtaButton>
            <button type="button" className={ghostBtnCls} onClick={resetAll}>
              Reset
            </button>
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

        {result && py && (
          <ResultView
            result={result}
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
        <p className={`text-[13px] font-bold ${dark ? "text-white" : "text-[#111827]"}`}>Manage plan lists</p>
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
function buildColumns(result: PortingResult, items: WaitingItemResult[], yearName: (y: number) => string): Column[] {
  const signature = (key: string) =>
    [result.initialRows.find((r) => r.portionKey === key)?.status, ...items.map((i) => i.rows.find((r) => r.portionKey === key)?.remainingYears)].join("|");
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
      c.title = `Cover added ${yearName(c.first.effectiveFromPolicyYear)}`;
    else if (existingCount > 1 && c.first.kind === "bonus") c.title = "Accrued bonus";
    else c.title = "Existing cover";
  }
  return cols;
}

function ResultView({
  result,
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
}: {
  result: PortingResult;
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
}) {
  const [copied, setCopied] = useState(false);
  const [showImage, setShowImage] = useState(false);
  const items: WaitingItemResult[] = [result.specificGeneral, ...result.specificNamed, ...result.peds];
  const columns = buildColumns(result, items, yearName);
  const explanation = buildCustomerExplanation(result, { newPlanName: portingPlanName, existingPlanName: currentPlanName });
  const flagged = [result.specificGeneral, ...result.specificNamed, ...result.peds.slice(0, 1)].filter((i) => i.longerByYears);
  const baseParts = result.portions.filter((p) => p.kind === "base");
  const bonusPart = result.portions.find((p) => p.kind === "bonus");

  const copyExplanation = async () => {
    try {
      await navigator.clipboard.writeText(explanation);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const chip = (tone: "done" | "left" | "fresh" | "neutral", text: string) => {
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

  return (
    <section className={`${cardCls} p-4 sm:p-5 space-y-5`} id="porting-result">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={`text-[15px] font-extrabold ${textMain}`}>Result</h2>
        <span className={`text-[12px] ${textMuted}`}>
          {currentPlanName || "Current policy"} → {portingPlanName || "new plan"} · porting on {portingRenewal}
        </span>
      </div>

      {stale && (
        <div className={`rounded-lg border p-2.5 text-[13px] font-semibold flex gap-2 ${dark ? "bg-amber-500/10 border-amber-500/30 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800"}`}>
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /> Details have changed. Press Calculate again to update this result.
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {stat("Eligible sum insured + accrued bonus", formatInr(result.eligibleAmount), COLOURS.existing)}
        {stat("New sum insured", formatInr(result.newSumInsured))}
        {stat("Enhanced cover", result.enhancedAmount > 0 ? formatInr(result.enhancedAmount) : "None", result.enhancedAmount > 0 ? COLOURS.enhanced : undefined)}
      </div>

      {/* How the new sum insured is calculated */}
      <div>
        <h3 className={`text-[13px] font-extrabold mb-2 ${textMain}`}>How the new sum insured is calculated</h3>
        <div className={`flex h-8 w-full overflow-hidden rounded-lg ${dark ? "bg-white/5" : "bg-stone-100"}`}>
          {result.portions.map((p, i) => (
            <div
              key={p.key}
              title={`${p.label}: ${formatInr(p.amount)}`}
              className="h-full flex items-center justify-center text-[11px] font-bold text-white overflow-hidden whitespace-nowrap"
              style={{
                width: `${(p.amount / result.newSumInsured) * 100}%`,
                backgroundColor: p.kind === "base" ? COLOURS.existing : p.kind === "bonus" ? COLOURS.bonus : COLOURS.enhanced,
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
                <span className={textMuted}>({yearsText(p.completedYears)})</span>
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

      {/* Waiting periods */}
      <div>
        <h3 className={`text-[13px] font-extrabold mb-1 ${textMain}`}>Your waiting periods under the new plan</h3>
        <p className={`text-[12px] mb-2 ${textMuted}`}>
          Time already served on your existing cover is recognised. {result.enhancedAmount > 0 ? "Waiting periods on the enhanced cover start fresh, subject to the new plan's terms." : ""}
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px]">
            <thead>
              <tr className={`border-b ${divider}`}>
                <th className={thCls}>Waiting period</th>
                {columns.map((c) => (
                  <th key={c.key} className={thCls}>
                    {c.title}
                    <span className="normal-case tracking-normal font-bold"> · {formatInr(c.amount)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className={`border-b ${divider}`}>
                <td className={tdCls}>
                  <div className="font-bold">Initial waiting period</div>
                  <div className={`text-[11px] ${textMuted}`}>{result.initialWaitingDays} days · confirm with the insurer</div>
                </td>
                {columns.map((c) => {
                  const st = result.initialRows.find((r) => r.portionKey === c.portionKeys[0])?.status;
                  return (
                    <td key={c.key} className={tdCls}>
                      {st === "prior_cover" ? chip("done", "Already served") : st === "fresh" ? chip("fresh", `${result.initialWaitingDays} days apply`) : chip("neutral", "Check with insurer")}
                    </td>
                  );
                })}
              </tr>
              {items.map((item) => (
                <tr key={item.key} className={`border-b ${divider}`}>
                  <td className={tdCls}>
                    <div className="font-bold">{item.kind === "specific_general" ? "Specific diseases" : item.name}</div>
                    <div className={`text-[11px] ${textMuted}`}>
                      {yearsText(item.waitingYears)} wait
                      {item.kind === "ped" &&
                        (item.declaredInPolicyYear == null
                          ? " · PED disclosed at porting"
                          : item.declaredInPolicyYear === result.joinedInPolicyYear
                            ? " · PED declared from the start"
                            : ` · PED declared ${yearName(item.declaredInPolicyYear)}`)}
                    </div>
                    {item.override && (
                      <div className={`text-[11px] ${dark ? "text-blue-300" : "text-blue-700"}`}>
                        Insurer recognises {yearsText(item.override.creditYears)} – {item.override.reason}
                      </div>
                    )}
                    {item.longerByYears && <div className={`text-[11px] font-bold ${dark ? "text-amber-300" : "text-amber-700"}`}>{yearsText(item.longerByYears)} longer than the current plan</div>}
                  </td>
                  {columns.map((c) => {
                    const r = item.rows.find((x) => x.portionKey === c.portionKeys[0])!;
                    return (
                      <td key={c.key} className={tdCls}>
                        {r.remainingYears === 0
                          ? chip("done", "Completed")
                          : c.enhanced || r.creditYears === 0
                            ? chip("fresh", `${yearsText(r.remainingYears)} apply`)
                            : chip("left", `${yearsText(r.remainingYears)} left`)}
                        <div className={`text-[11px] mt-0.5 ${textMuted}`}>
                          {c.enhanced ? "Starts fresh" : r.creditYears > 0 ? `${yearsText(r.creditYears)} already served` : "Nothing served yet"}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {flagged.length > 0 && (
          <p className={`mt-2 text-[12px] flex gap-1.5 ${dark ? "text-amber-300" : "text-amber-800"}`}>
            <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
            The new plan has a longer waiting period for {flagged.map((i) => (i.kind === "ped" ? "PEDs" : i.kind === "specific_general" ? "specific diseases" : i.name)).join(", ")}. The extra time is
            included above and should be explained to the customer.
          </p>
        )}
      </div>

      {/* Share */}
      <div className={`pt-4 border-t ${divider} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className={`text-[13px] font-extrabold ${textMain}`}>Share with the customer</h3>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={ghostBtnCls} onClick={() => setShowImage((s) => !s)}>
              <ImageIcon className="w-4 h-4" /> {showImage ? "Hide image" : "Generate image"}
            </button>
            <button type="button" className={ghostBtnCls} onClick={copyExplanation}>
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? "Copied" : "Copy explanation"}
            </button>
          </div>
        </div>
        {showImage && <PortingImage result={result} currentPlanName={currentPlanName} portingPlanName={portingPlanName} ghostBtnCls={ghostBtnCls} textMuted={textMuted} />}
        <div>
          <p className={`text-[11px] font-bold mb-1 ${textMuted}`}>Customer explanation (draft wording – final text to be supplied)</p>
          <textarea
            readOnly
            value={explanation}
            rows={Math.min(14, explanation.split("\n").length + 1)}
            className={`w-full rounded-lg border px-3 py-2 text-[12.5px] leading-relaxed ${dark ? "bg-[#102236] border-[#1e3e5c] text-[#eff6ff]" : "bg-white border-stone-250 text-stone-850"}`}
          />
        </div>
      </div>
    </section>
  );
}

// ─── Shareable image ───────────────────────────────────────────────────────

const IMG = {
  frame: "#0d1c3f",
  frameGradient: "linear-gradient(200deg, #0b1b3a 0%, #0d2747 38%, #0f4a5c 68%, #13897f 88%, #17a58c 100%)",
  ink: "#0f172a",
  muted: "#5b6577",
  line: "#e5e9f0",
};

function PortingImage({
  result,
  currentPlanName,
  portingPlanName,
  ghostBtnCls,
  textMuted,
}: {
  result: PortingResult;
  currentPlanName: string;
  portingPlanName: string;
  ghostBtnCls: string;
  textMuted: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<{ text: string; error: boolean }>({ text: "", error: false });
  const base = result.portions.filter((p) => p.kind === "base").reduce((s, p) => s + p.amount, 0);
  const bonus = result.portions.find((p) => p.kind === "bonus")?.amount ?? 0;
  const max = Math.max(result.newSumInsured, result.eligibleAmount);
  const pct = (n: number) => `${(n / max) * 100}%`;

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
        backgroundColor: IMG.frame,
        scale: 3,
        onclone: async (cloneDoc: Document) => {
          if (!(await waitForCloneFontsToMatch(cloneDoc, fontSpecs))) throw new ExportFontsNotReadyError();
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

  const row = (label: string, amount: number, colour: string, width: string, note?: string, strong?: boolean) => (
    <div style={{ display: "grid", gridTemplateColumns: "190px 1fr 110px", alignItems: "center", gap: 14, padding: "9px 0" }}>
      <div>
        <div style={{ fontSize: 14, fontWeight: strong ? 800 : 700, color: IMG.ink }}>{label}</div>
        {note && <div style={{ fontSize: 11.5, color: IMG.muted, marginTop: 1 }}>{note}</div>}
      </div>
      <div style={{ height: 14, background: "#eef1f6", borderRadius: 7, overflow: "hidden" }}>
        <div style={{ width, height: "100%", background: colour, borderRadius: 7 }} />
      </div>
      <div style={{ textAlign: "right", fontSize: strong ? 18 : 16, fontWeight: 800, color: IMG.ink }}>{formatInr(amount)}</div>
    </div>
  );

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <div
          ref={ref}
          style={{
            width: 640,
            backgroundColor: IMG.frame,
            backgroundImage: IMG.frameGradient,
            backgroundRepeat: "no-repeat",
            backgroundSize: "104% 104%",
            backgroundPosition: "center",
            borderRadius: 16,
            padding: "22px 22px 12px",
            fontFamily: "Manrope, sans-serif",
          }}
        >
          <div style={{ color: "#fff", fontSize: 20, fontWeight: 800 }}>Your cover when you port</div>
          <div style={{ color: "rgba(255,255,255,0.8)", fontSize: 13, marginTop: 3, marginBottom: 14 }}>
            {currentPlanName || "Current policy"} → {portingPlanName || "New plan"}
          </div>
          <div style={{ background: "#fff", borderRadius: 12, padding: "10px 18px" }}>
            {row("Existing cover", base, COLOURS.existing, pct(base))}
            {bonus > 0 && row("Accrued bonus", bonus, COLOURS.bonus, pct(bonus))}
            <div style={{ borderTop: `1px solid ${IMG.line}` }} />
            {row("Total eligible cover", result.eligibleAmount, COLOURS.existing, pct(result.eligibleAmount), "Waiting time already served carries forward", true)}
            {row("New policy cover", result.newSumInsured, "#1f2d3d", pct(result.newSumInsured), undefined, true)}
            {result.enhancedAmount > 0 && row("Enhanced cover", result.enhancedAmount, COLOURS.enhanced, pct(result.enhancedAmount), "Waiting periods start fresh on this part")}
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 10 }}>
            <div style={{ color: "rgba(255,255,255,0.75)", fontSize: 10.5, maxWidth: 470 }}>Illustration only. Final terms depend on the new insurer's acceptance and the plan's wording.</div>
            <img src={DITTO_LOGO_DATA_URI} alt="ditto" style={{ height: 26 }} />
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={ghostBtnCls} onClick={copyImage}>
          <Copy className="w-4 h-4" /> Copy image
        </button>
        <button type="button" className={ghostBtnCls} onClick={download}>
          <Download className="w-4 h-4" /> Download
        </button>
        {status.text && <span className={`text-[12px] ${status.error ? "text-red-500" : textMuted}`}>{status.text}</span>}
      </div>
    </div>
  );
}
