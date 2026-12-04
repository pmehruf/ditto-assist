/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Porting Assist (rebuilt Dec 2026) — one insured individual only.
// Simple stacked cards (existing policy → new plan → PEDs), a Calculate
// button, then a full on-screen breakdown and a copyable customer
// explanation. All the arithmetic lives in ../portingAssistEngine.ts.

import { useMemo, useState, type ReactNode } from "react";
import {
  Plus,
  Trash2,
  Copy,
  Check,
  AlertTriangle,
  Info,
  RotateCcw,
} from "lucide-react";
import {
  CustomSelect,
  type CustomSelectOption,
} from "../components/CustomSelect";
import { PrimaryCtaButton } from "../components/PrimaryCtaButton";
import {
  calculatePorting,
  validatePortingInput,
  buildCustomerExplanation,
  formatInr,
  yearsText,
  DEFAULT_INITIAL_WAITING_DAYS,
  DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS,
  DEFAULT_PED_WAITING_YEARS,
  MAX_POLICY_YEAR,
  type PortingInput,
  type PortingResult,
  type WaitingItemResult,
  type PortionKind,
} from "../portingAssistEngine";

interface PortingAssistPageProps {
  theme: "light" | "dark";
}

const PLAN_OPTIONS: CustomSelectOption[] = [
  { value: "", label: "-- Select plan --" },
  { value: "hdfc_optima_secure", label: "HDFC ERGO Optima Secure" },
  { value: "hdfc_optima_super_secure", label: "HDFC ERGO Optima Super Secure" },
  { value: "hdfc_optima_secure_plus", label: "HDFC ERGO Optima Secure+" },
  { value: "care_supreme", label: "Care Supreme" },
  { value: "other", label: "Other (type name)" },
];

// Informational only — never changes the calculation.
const PLAN_NOTES: Record<string, string> = {
  hdfc_optima_secure:
    "Waiting-period credit applies to Base Cover and the first restoration. Secure Benefit and further restorations under Unlimited Restoration may have fresh waiting periods.",
  hdfc_optima_super_secure:
    "Waiting-period credit applies to Base Cover and the first restoration. Secure Benefit and further restorations under Unlimited Restoration may have fresh waiting periods.",
  hdfc_optima_secure_plus:
    "Waiting-period credit applies to eligible ported Base Sum Insured. It does not extend to Secure Benefit or Unlimited Restoration.",
};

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
  /** "" = not chosen, "new" = first disclosed at porting, else a year number. */
  declared: string;
  overrideOn: boolean;
  overrideYears: string;
  overrideReason: string;
}

let idCounter = 0;
const newId = () => `r${Date.now().toString(36)}${(idCounter++).toString(36)}`;

const digitsOnly = (v: string) => v.replace(/[^\d]/g, "");
const toNum = (v: string): number => (v.trim() === "" ? NaN : Number(v));
const toOptNum = (v: string): number | null =>
  v.trim() === "" ? null : Number(v);

const PORTION_COLOURS: Record<PortionKind, { light: string; dark: string }> = {
  base: { light: "#2563eb", dark: "#3b82f6" },
  bonus: { light: "#0d9488", dark: "#14b8a6" },
  enhanced: { light: "#f59e0b", dark: "#f59e0b" },
};

function SectionHead({
  dark,
  n,
  title,
  badge,
  right,
}: {
  dark: boolean;
  n: number;
  title: string;
  badge?: string;
  right?: ReactNode;
}) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 pb-4 mb-5 border-b ${dark ? "border-white/[0.08]" : "border-stone-200"}`}
    >
      <h2
        className={`text-[16px] font-extrabold ${dark ? "text-white" : "text-[#111827]"}`}
      >
        {n}. {title}
      </h2>
      {right ??
        (badge ? (
          <span
            className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-md ${dark ? "bg-blue-500/15 text-blue-300" : "bg-blue-50 text-blue-700"}`}
          >
            {badge}
          </span>
        ) : null)}
    </div>
  );
}

function Field({
  dark,
  label,
  hint,
  children,
  req,
}: {
  dark: boolean;
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  req?: boolean;
}) {
  return (
    <div>
      <label
        className={`block text-[12px] font-bold mb-1.5 ${dark ? "text-stone-300" : "text-stone-700"}`}
      >
        {label}
        {req && <span className="text-red-500"> *</span>}
      </label>
      {children}
      {hint && (
        <p
          className={`text-[11px] mt-1 ${dark ? "text-stone-400" : "text-stone-500"}`}
        >
          {hint}
        </p>
      )}
    </div>
  );
}

export function PortingAssistPage({ theme }: PortingAssistPageProps) {
  const dark = theme === "dark";

  // 1. Existing policy
  const [existingInsurer, setExistingInsurer] = useState("");
  const [existingPlan, setExistingPlan] = useState("");
  const [mode, setMode] = useState<"basic" | "advanced">("basic");
  const advanced = mode === "advanced";
  const [currentYear, setCurrentYear] = useState("");
  const [joinYear, setJoinYear] = useState("1");
  const [baseSi, setBaseSi] = useState("");
  const [bonus, setBonus] = useState("0");
  const [siChanged, setSiChanged] = useState(false);
  const [year1Si, setYear1Si] = useState("");
  const [siChanges, setSiChanges] = useState<SiChangeRow[]>([]);
  const [exSpecificYears, setExSpecificYears] = useState("");
  const [exPedYears, setExPedYears] = useState("");

  // 2. New plan
  const [planId, setPlanId] = useState("");
  const [customPlan, setCustomPlan] = useState("");
  const [newInsurer, setNewInsurer] = useState("");
  const [newSi, setNewSi] = useState("");
  const [initialDays, setInitialDays] = useState(
    String(DEFAULT_INITIAL_WAITING_DAYS),
  );
  const [specificYears, setSpecificYears] = useState(
    String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS),
  );
  const [pedYears, setPedYears] = useState(String(DEFAULT_PED_WAITING_YEARS));
  const [illnesses, setIllnesses] = useState<IllnessRow[]>([]);

  // 3. PEDs
  const [peds, setPeds] = useState<PedRow[]>([]);

  const [result, setResult] = useState<PortingResult | null>(null);
  const [resultKey, setResultKey] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  const yearNum = toNum(currentYear);
  const yearValid =
    Number.isInteger(yearNum) && yearNum >= 1 && yearNum <= MAX_POLICY_YEAR;
  const joinNum = toNum(joinYear);
  const joinValid =
    Number.isInteger(joinNum) &&
    joinNum >= 1 &&
    (!yearValid || joinNum <= yearNum);
  // Sum insured history is an Advanced-only input.
  const useHistory = advanced && siChanged;

  // Base SI as entered, or (with history) the latest amount in the history.
  const derivedBaseSi = useMemo(() => {
    if (!useHistory) return toNum(baseSi);
    const rows = [
      { year: 1, amount: toNum(year1Si) },
      ...siChanges.map((c) => ({
        year: toNum(c.year),
        amount: toNum(c.amount),
      })),
    ].filter((r) => Number.isFinite(r.year) && Number.isFinite(r.amount));
    rows.sort((a, b) => a.year - b.year);
    return rows.length ? rows[rows.length - 1].amount : NaN;
  }, [useHistory, baseSi, year1Si, siChanges]);

  const bonusNum = toNum(bonus || "0");
  const eligiblePreview =
    Number.isFinite(derivedBaseSi) && Number.isFinite(bonusNum)
      ? derivedBaseSi + bonusNum
      : NaN;

  const planLabel =
    planId === "other"
      ? customPlan.trim()
      : (PLAN_OPTIONS.find((o) => o.value === planId && o.value)?.label ?? "");

  const buildInput = (): PortingInput => ({
    currentPolicyYear: yearNum,
    joinedInPolicyYear: joinNum,
    sumInsuredSteps: useHistory
      ? [
          { fromPolicyYear: 1, baseSumInsured: toNum(year1Si) },
          ...siChanges.map((c) => ({
            fromPolicyYear: toNum(c.year),
            baseSumInsured: toNum(c.amount),
          })),
        ]
      : [{ fromPolicyYear: 1, baseSumInsured: toNum(baseSi) }],
    accruedBonus: bonusNum,
    newSumInsured: toNum(newSi),
    newPlanWaiting: {
      initialDays: toNum(initialDays),
      specificIllnessYears: toNum(specificYears),
      pedYears: toNum(pedYears),
    },
    existingPlanWaiting: advanced
      ? {
          specificIllnessYears: toOptNum(exSpecificYears),
          pedYears: toOptNum(exPedYears),
        }
      : {},
    illnesses: (advanced ? illnesses : []).map((i) => ({
      id: i.id,
      name: i.name,
      waitingYears: toNum(i.years),
      existingPlanWaitingYears: toOptNum(i.existingYears),
    })),
    peds: peds.map((p) => ({
      id: p.id,
      name: p.name,
      declaredInPolicyYear:
        p.declared === "new"
          ? null
          : p.declared === "join"
            ? joinNum
            : advanced
              ? toNum(p.declared)
              : NaN,
      override:
        advanced && p.overrideOn
          ? { creditYears: toNum(p.overrideYears), reason: p.overrideReason }
          : null,
    })),
  });

  const currentKey = JSON.stringify([
    mode,
    buildInput(),
    planLabel,
    existingPlan,
    existingInsurer,
    newInsurer,
  ]);
  const stale = result !== null && currentKey !== resultKey;

  const calculate = () => {
    const input = buildInput();
    const problems = validatePortingInput(input);
    if (peds.some((p) => p.declared === ""))
      problems.push("Choose when each PED was declared.");
    if (
      !advanced &&
      peds.some(
        (p) =>
          p.declared !== "" && p.declared !== "join" && p.declared !== "new",
      )
    )
      problems.push(
        "A PED was declared mid-policy. Choose 'At inception / joining' or 'Disclosing now', or switch to Advanced.",
      );
    setErrors(problems);
    if (problems.length) {
      setResult(null);
      return;
    }
    setResult(calculatePorting(input));
    setResultKey(currentKey);
    setCopied(false);
  };

  const resetAll = () => {
    setExistingInsurer("");
    setExistingPlan("");
    setCurrentYear("");
    setJoinYear("1");
    setBaseSi("");
    setBonus("0");
    setSiChanged(false);
    setYear1Si("");
    setSiChanges([]);
    setExSpecificYears("");
    setExPedYears("");
    setPlanId("");
    setCustomPlan("");
    setNewInsurer("");
    setNewSi("");
    setInitialDays(String(DEFAULT_INITIAL_WAITING_DAYS));
    setSpecificYears(String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS));
    setPedYears(String(DEFAULT_PED_WAITING_YEARS));
    setIllnesses([]);
    setPeds([]);
    setResult(null);
    setErrors([]);
  };

  const explanation = result
    ? buildCustomerExplanation(result, {
        newPlanName: planLabel,
        existingPlanName: existingPlan,
      })
    : "";

  const copyExplanation = async () => {
    try {
      await navigator.clipboard.writeText(explanation);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  // ─── styles ───────────────────────────────────────────────────────────────
  const cardCls = `rounded-2xl border p-5 sm:p-6 ${dark ? "bg-white/[0.03] border-white/[0.08]" : "bg-surface-elevated border-[var(--border-strong)] shadow-card"}`;
  const hintCls = `text-[11px] mt-1 ${dark ? "text-stone-400" : "text-stone-500"}`;
  const inputCls = `w-full rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-[#117FDA] focus:ring-1 focus:ring-[#117FDA]/25 ${
    dark
      ? "bg-[#102236] border-[#1e3e5c] text-[#eff6ff] placeholder:text-stone-500"
      : "bg-white border-stone-250 text-stone-850 placeholder:text-stone-400"
  }`;
  const autoCls = `w-full rounded-lg border border-dashed px-3 py-2 text-[13px] font-bold ${
    dark
      ? "border-[#1e3e5c] text-[#eff6ff] bg-white/[0.02]"
      : "border-stone-300 text-stone-850 bg-stone-50"
  }`;
  const linkBtnCls = `text-[12px] font-bold cursor-pointer inline-flex items-center gap-1 ${dark ? "text-blue-300 hover:text-blue-200" : "text-blue-700 hover:text-blue-800"}`;
  const ghostBtnCls = `rounded-lg border px-4 py-2 text-[13px] font-bold cursor-pointer inline-flex items-center gap-1.5 ${
    dark
      ? "border-white/15 text-stone-200 hover:bg-white/5"
      : "border-stone-300 text-stone-700 hover:bg-stone-50"
  }`;
  const iconBtnCls = `p-2 rounded-lg cursor-pointer ${dark ? "text-red-300 hover:bg-red-500/10" : "text-red-600 hover:bg-red-50"}`;
  const subBoxCls = `rounded-xl border p-4 space-y-3 ${dark ? "border-white/[0.08] bg-white/[0.02]" : "border-stone-200 bg-stone-50/60"}`;
  const textMain = dark ? "text-white" : "text-[#111827]";
  const textMuted = dark ? "text-stone-400" : "text-stone-500";

  const amountHint = (v: string, fallback: string) => {
    const n = toNum(v);
    return Number.isFinite(n) && n > 0 ? `= ${formatInr(n)}` : fallback;
  };

  const startYear = joinValid ? joinNum : 1;
  const startLabel =
    startYear === 1
      ? "At inception (Year 1)"
      : `When added to the policy (Year ${startYear})`;
  const yearOptions: CustomSelectOption[] = [
    { value: "", label: "-- Select --" },
    { value: "join", label: startLabel },
    ...(advanced && yearValid
      ? Array.from({ length: Math.max(0, yearNum - startYear) }, (_, i) => ({
          value: String(startYear + i + 1),
          label: `Mid-policy, in Policy Year ${startYear + i + 1}`,
        }))
      : []),
    { value: "new", label: "Disclosing now, at porting" },
  ];

  const modeBtn = (m: "basic" | "advanced", title: string) => (
    <button
      type="button"
      onClick={() => setMode(m)}
      aria-pressed={mode === m}
      className={`flex-1 sm:flex-none px-5 py-2 rounded-lg text-[13px] font-bold cursor-pointer transition-colors ${
        mode === m
          ? dark
            ? "bg-[#00D3F3]/15 text-[#7fe9fa] shadow-sm"
            : "bg-white text-[#1f2d3d] shadow-sm"
          : dark
            ? "text-stone-400 hover:text-stone-200"
            : "text-stone-500 hover:text-stone-800"
      }`}
    >
      {title}
    </button>
  );

  return (
    <>
      <div className="pb-3 border-b border-stone-200 dark:border-stone-800">
        <h1
          className={`text-page-title tracking-tight flex items-center gap-2 ${textMain}`}
        >
          <div
            className="w-8 h-0.5 flex-shrink-0"
            style={{ backgroundColor: dark ? "#00D3F3" : "#4673a9" }}
          />
          <span>Porting Assist</span>
        </h1>
        <p className="text-xs mt-1 font-semibold text-content-muted">
          Waiting-period carry-forward calculator for one insured person.
          Counted in whole policy years.
        </p>
      </div>

      <div className="space-y-5 pb-8 max-w-5xl">
        {/* MODE SWITCH */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
          <div
            className={`inline-flex p-1 rounded-xl border ${dark ? "bg-white/[0.03] border-white/[0.08]" : "bg-stone-100 border-stone-200"}`}
            role="group"
            aria-label="Calculator mode"
          >
            {modeBtn("basic", "Basic")}
            {modeBtn("advanced", "Advanced")}
          </div>
          <p className={`text-[12px] ${textMuted}`}>
            {advanced
              ? "For rare cases: sum insured changed mid-policy, PEDs declared mid-policy, insurer credit overrides, individual illnesses and longer-wait checks."
              : "For most cases: sum insured never changed, and PEDs were declared at inception / joining or are being disclosed now."}
          </p>
        </div>

        {/* 1. EXISTING POLICY */}
        <section className={cardCls}>
          <SectionHead
            dark={dark}
            n={1}
            title="Existing Policy Details"
            badge="Current cover"
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field dark={dark} label="Existing insurance company">
              <input
                className={inputCls}
                value={existingInsurer}
                onChange={(e) => setExistingInsurer(e.target.value)}
                placeholder="e.g., Star Health, Niva Bupa"
              />
            </Field>
            <Field dark={dark} label="Existing policy name">
              <input
                className={inputCls}
                value={existingPlan}
                onChange={(e) => setExistingPlan(e.target.value)}
                placeholder="e.g., Family Health Optima"
              />
            </Field>
            <Field
              dark={dark}
              label="Current policy year"
              req
              hint={
                yearValid
                  ? `Year ${yearNum} = ${yearsText(yearNum - 1)} completed. Credit is counted from completed years only.`
                  : "The policy year the customer is in now. Year 4 means 3 completed years."
              }
            >
              <input
                className={inputCls}
                inputMode="numeric"
                value={currentYear}
                onChange={(e) =>
                  setCurrentYear(digitsOnly(e.target.value).slice(0, 2))
                }
                placeholder="e.g., 4"
              />
            </Field>
            <Field
              dark={dark}
              label="Covered under this policy since"
              req
              hint={
                joinValid && joinNum > 1
                  ? `Added to the policy in Year ${joinNum}${yearValid ? ` = ${yearsText(yearNum - joinNum)} completed for this person` : ""}.`
                  : "Policy Year 1 unless this person was added to the policy later."
              }
            >
              <div className="flex items-center gap-2">
                <span className={`text-[13px] font-bold ${textMuted}`}>
                  Policy Year
                </span>
                <input
                  className={inputCls}
                  inputMode="numeric"
                  value={joinYear}
                  onChange={(e) =>
                    setJoinYear(digitsOnly(e.target.value).slice(0, 2))
                  }
                  placeholder="1"
                />
              </div>
            </Field>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
            {!siChanged ? (
              <Field
                dark={dark}
                label="Current base sum insured (₹)"
                req
                hint={amountHint(
                  baseSi,
                  "Full rupee amount, e.g. 1000000 for ₹10 lakh.",
                )}
              >
                <input
                  className={inputCls}
                  inputMode="numeric"
                  value={baseSi}
                  onChange={(e) => setBaseSi(digitsOnly(e.target.value))}
                  placeholder="e.g., 1000000"
                />
              </Field>
            ) : (
              <Field
                dark={dark}
                label="Current base sum insured (₹)"
                hint="Taken from the latest change below."
              >
                <div className={autoCls}>
                  {Number.isFinite(derivedBaseSi)
                    ? formatInr(derivedBaseSi)
                    : "—"}
                </div>
              </Field>
            )}
            <Field
              dark={dark}
              label="Accrued cumulative bonus (₹)"
              req
              hint={amountHint(bonus, "Enter 0 if there is no bonus.")}
            >
              <input
                className={inputCls}
                inputMode="numeric"
                value={bonus}
                onChange={(e) => setBonus(digitsOnly(e.target.value))}
                placeholder="0"
              />
            </Field>
            <Field
              dark={dark}
              label="Eligible for continuity credit (auto)"
              hint="Base sum insured + accrued bonus."
            >
              <div className={autoCls}>
                {Number.isFinite(eligiblePreview) && eligiblePreview > 0
                  ? formatInr(eligiblePreview)
                  : "—"}
              </div>
            </Field>
          </div>

          {advanced && (
            <>
              {/* Sum insured history */}
              <div className="mt-5">
                <label
                  className={`inline-flex items-center gap-2 cursor-pointer text-[13px] font-bold ${dark ? "text-blue-300" : "text-blue-700"}`}
                >
                  <input
                    type="checkbox"
                    checked={siChanged}
                    onChange={(e) => {
                      const on = e.target.checked;
                      setSiChanged(on);
                      if (on && !year1Si) setYear1Si(baseSi);
                      if (on && siChanges.length === 0)
                        setSiChanges([{ id: newId(), year: "", amount: "" }]);
                    }}
                  />
                  Base sum insured changed during the policy (optional)
                </label>
                {siChanged && (
                  <div className={`${subBoxCls} mt-3`}>
                    <p className={hintCls}>
                      An increase only earns credit from the policy year it
                      became effective.
                    </p>
                    <div className="grid grid-cols-[1fr_1.4fr_auto] gap-3 items-start">
                      <Field dark={dark} label="From policy year">
                        <div className={autoCls}>Year 1</div>
                      </Field>
                      <Field
                        dark={dark}
                        label="Base sum insured (₹)"
                        hint={amountHint(year1Si, "")}
                      >
                        <input
                          className={inputCls}
                          inputMode="numeric"
                          value={year1Si}
                          onChange={(e) =>
                            setYear1Si(digitsOnly(e.target.value))
                          }
                          placeholder="At inception"
                        />
                      </Field>
                      <div className="w-9" />
                    </div>
                    {siChanges.map((c) => (
                      <div
                        key={c.id}
                        className="grid grid-cols-[1fr_1.4fr_auto] gap-3 items-start"
                      >
                        <Field dark={dark} label="From policy year">
                          <input
                            className={inputCls}
                            inputMode="numeric"
                            value={c.year}
                            placeholder="e.g., 3"
                            onChange={(e) =>
                              setSiChanges((rows) =>
                                rows.map((r) =>
                                  r.id === c.id
                                    ? {
                                        ...r,
                                        year: digitsOnly(e.target.value).slice(
                                          0,
                                          2,
                                        ),
                                      }
                                    : r,
                                ),
                              )
                            }
                          />
                        </Field>
                        <Field
                          dark={dark}
                          label="Base sum insured (₹)"
                          hint={amountHint(c.amount, "")}
                        >
                          <input
                            className={inputCls}
                            inputMode="numeric"
                            value={c.amount}
                            placeholder="e.g., 1500000"
                            onChange={(e) =>
                              setSiChanges((rows) =>
                                rows.map((r) =>
                                  r.id === c.id
                                    ? {
                                        ...r,
                                        amount: digitsOnly(e.target.value),
                                      }
                                    : r,
                                ),
                              )
                            }
                          />
                        </Field>
                        <button
                          type="button"
                          className={`${iconBtnCls} mt-6`}
                          title="Remove"
                          onClick={() =>
                            setSiChanges((rows) =>
                              rows.filter((r) => r.id !== c.id),
                            )
                          }
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      className={linkBtnCls}
                      onClick={() =>
                        setSiChanges((rows) => [
                          ...rows,
                          { id: newId(), year: "", amount: "" },
                        ])
                      }
                    >
                      <Plus className="w-3.5 h-3.5" /> Add another change
                    </button>
                  </div>
                )}
              </div>

              <div className={`${subBoxCls} mt-5`}>
                <p className={`text-[12px] font-bold ${textMain}`}>
                  Existing plan waiting periods (optional)
                </p>
                <p className={hintCls}>
                  Only used to flag when the new plan's waiting period is
                  longer.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Field dark={dark} label="Specific illness (years)">
                    <input
                      className={inputCls}
                      inputMode="numeric"
                      value={exSpecificYears}
                      onChange={(e) =>
                        setExSpecificYears(
                          digitsOnly(e.target.value).slice(0, 2),
                        )
                      }
                      placeholder="e.g., 2"
                    />
                  </Field>
                  <Field dark={dark} label="PED (years)">
                    <input
                      className={inputCls}
                      inputMode="numeric"
                      value={exPedYears}
                      onChange={(e) =>
                        setExPedYears(digitsOnly(e.target.value).slice(0, 2))
                      }
                      placeholder="e.g., 3"
                    />
                  </Field>
                </div>
              </div>
            </>
          )}
        </section>

        {/* 2. NEW PLAN */}
        <section className={cardCls}>
          <SectionHead
            dark={dark}
            n={2}
            title="Porting Plan Details"
            badge="Target plan"
          />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Field dark={dark} label="Porting plan name">
              <CustomSelect
                value={planId}
                onChange={setPlanId}
                options={PLAN_OPTIONS}
                theme={theme}
              />
              {planId === "other" && (
                <input
                  className={`${inputCls} mt-2`}
                  value={customPlan}
                  onChange={(e) => setCustomPlan(e.target.value)}
                  placeholder="Type the plan name"
                />
              )}
            </Field>
            <Field dark={dark} label="New insurance company">
              <input
                className={inputCls}
                value={newInsurer}
                onChange={(e) => setNewInsurer(e.target.value)}
                placeholder="e.g., HDFC ERGO"
              />
            </Field>
            <Field
              dark={dark}
              label="Porting sum insured (₹)"
              req
              hint={amountHint(
                newSi,
                "Full rupee amount, e.g. 2000000 for ₹20 lakh.",
              )}
            >
              <input
                className={inputCls}
                inputMode="numeric"
                value={newSi}
                onChange={(e) => setNewSi(digitsOnly(e.target.value))}
                placeholder="e.g., 2000000"
              />
            </Field>
          </div>
          {PLAN_NOTES[planId] && (
            <p className={`mt-3 text-[12px] flex gap-1.5 ${textMuted}`}>
              <Info className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
              {PLAN_NOTES[planId]}
            </p>
          )}

          <div className={`${subBoxCls} mt-5`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={`text-[12px] font-bold ${textMain}`}>
                New plan waiting periods
              </p>
              <button
                type="button"
                className={linkBtnCls}
                onClick={() => {
                  setInitialDays(String(DEFAULT_INITIAL_WAITING_DAYS));
                  setSpecificYears(
                    String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS),
                  );
                  setPedYears(String(DEFAULT_PED_WAITING_YEARS));
                }}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset to defaults
              </button>
            </div>
            <p className={hintCls}>
              Filled with common values. Change them to match the new plan's
              wording.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Field
                dark={dark}
                label="Initial waiting period (days)"
                hint="Product-specific. Kept in days."
              >
                <input
                  className={inputCls}
                  inputMode="numeric"
                  value={initialDays}
                  onChange={(e) =>
                    setInitialDays(digitsOnly(e.target.value).slice(0, 3))
                  }
                />
              </Field>
              <Field
                dark={dark}
                label="Specific illness (years)"
                hint="General entry for listed illnesses."
              >
                <input
                  className={inputCls}
                  inputMode="numeric"
                  value={specificYears}
                  onChange={(e) =>
                    setSpecificYears(digitsOnly(e.target.value).slice(0, 2))
                  }
                />
              </Field>
              <Field dark={dark} label="PED (years)">
                <input
                  className={inputCls}
                  inputMode="numeric"
                  value={pedYears}
                  onChange={(e) =>
                    setPedYears(digitsOnly(e.target.value).slice(0, 2))
                  }
                />
              </Field>
            </div>

            {advanced && (
              <>
                {illnesses.length > 0 && (
                  <div className="space-y-3 pt-2">
                    <p className={`text-[12px] font-bold ${textMain}`}>
                      Individual illnesses
                    </p>
                    {illnesses.map((ill) => (
                      <div
                        key={ill.id}
                        className="grid grid-cols-1 md:grid-cols-[1.6fr_1fr_1fr_auto] gap-3 items-end"
                      >
                        <Field dark={dark} label="Illness / procedure">
                          <input
                            className={inputCls}
                            value={ill.name}
                            placeholder="e.g., Cataract"
                            onChange={(e) =>
                              setIllnesses((rows) =>
                                rows.map((r) =>
                                  r.id === ill.id
                                    ? { ...r, name: e.target.value }
                                    : r,
                                ),
                              )
                            }
                          />
                        </Field>
                        <Field dark={dark} label="New plan wait (years)">
                          <input
                            className={inputCls}
                            inputMode="numeric"
                            value={ill.years}
                            onChange={(e) =>
                              setIllnesses((rows) =>
                                rows.map((r) =>
                                  r.id === ill.id
                                    ? {
                                        ...r,
                                        years: digitsOnly(e.target.value).slice(
                                          0,
                                          2,
                                        ),
                                      }
                                    : r,
                                ),
                              )
                            }
                          />
                        </Field>
                        <Field
                          dark={dark}
                          label="Existing plan wait (optional)"
                        >
                          <input
                            className={inputCls}
                            inputMode="numeric"
                            value={ill.existingYears}
                            placeholder="years"
                            onChange={(e) =>
                              setIllnesses((rows) =>
                                rows.map((r) =>
                                  r.id === ill.id
                                    ? {
                                        ...r,
                                        existingYears: digitsOnly(
                                          e.target.value,
                                        ).slice(0, 2),
                                      }
                                    : r,
                                ),
                              )
                            }
                          />
                        </Field>
                        <button
                          type="button"
                          className={iconBtnCls}
                          title="Remove"
                          onClick={() =>
                            setIllnesses((rows) =>
                              rows.filter((r) => r.id !== ill.id),
                            )
                          }
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  className={linkBtnCls}
                  onClick={() =>
                    setIllnesses((rows) => [
                      ...rows,
                      {
                        id: newId(),
                        name: "",
                        years:
                          specificYears ||
                          String(DEFAULT_SPECIFIC_ILLNESS_WAITING_YEARS),
                        existingYears: "",
                      },
                    ])
                  }
                >
                  <Plus className="w-3.5 h-3.5" /> Add an individual illness
                  (optional)
                </button>
              </>
            )}
          </div>
        </section>

        {/* 3. PEDs */}
        <section className={cardCls}>
          <SectionHead
            dark={dark}
            n={3}
            title="Pre-Existing Diseases (PEDs)"
            right={
              <button
                type="button"
                className={`${ghostBtnCls} !py-1.5 !text-[12px]`}
                onClick={() =>
                  setPeds((rows) => [
                    ...rows,
                    {
                      id: newId(),
                      name: "",
                      declared: "",
                      overrideOn: false,
                      overrideYears: "",
                      overrideReason: "",
                    },
                  ])
                }
              >
                <Plus className="w-3.5 h-3.5" /> Add PED
              </button>
            }
          />
          <p className={`text-[12px] ${textMuted}`}>
            Each PED is worked out on its own, from when it was declared. Enter
            only the condition name, not medical history.
          </p>
          {peds.length === 0 && (
            <p className={`mt-3 text-[13px] ${textMuted}`}>
              No PEDs added. Leave empty if the customer has none.
            </p>
          )}
          <div className="space-y-4 mt-4">
            {peds.map((p, idx) => (
              <div key={p.id} className={subBoxCls}>
                <div className="flex items-center justify-between">
                  <p
                    className={`text-[12px] font-black uppercase tracking-wider ${textMuted}`}
                  >
                    PED {idx + 1}
                  </p>
                  <button
                    type="button"
                    className={iconBtnCls}
                    title="Remove PED"
                    onClick={() =>
                      setPeds((rows) => rows.filter((r) => r.id !== p.id))
                    }
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Field dark={dark} label="Condition" req>
                    <input
                      className={inputCls}
                      value={p.name}
                      placeholder="e.g., Diabetes"
                      onChange={(e) =>
                        setPeds((rows) =>
                          rows.map((r) =>
                            r.id === p.id ? { ...r, name: e.target.value } : r,
                          ),
                        )
                      }
                    />
                  </Field>
                  <Field
                    dark={dark}
                    label="Declared in"
                    req
                    hint={
                      yearValid
                        ? undefined
                        : "Enter the current policy year first."
                    }
                  >
                    <CustomSelect
                      value={p.declared}
                      onChange={(v) =>
                        setPeds((rows) =>
                          rows.map((r) =>
                            r.id === p.id ? { ...r, declared: v } : r,
                          ),
                        )
                      }
                      options={yearOptions}
                      theme={theme}
                    />
                  </Field>
                </div>
                {advanced && (
                  <label
                    className={`inline-flex items-center gap-2 cursor-pointer text-[12px] font-bold ${dark ? "text-blue-300" : "text-blue-700"}`}
                  >
                    <input
                      type="checkbox"
                      checked={p.overrideOn}
                      onChange={(e) =>
                        setPeds((rows) =>
                          rows.map((r) =>
                            r.id === p.id
                              ? { ...r, overrideOn: e.target.checked }
                              : r,
                          ),
                        )
                      }
                    />
                    Insurer recognises a different credit (optional override)
                  </label>
                )}
                {advanced && p.overrideOn && (
                  <div className="grid grid-cols-1 md:grid-cols-[1fr_2fr] gap-4">
                    <Field dark={dark} label="Credit recognised (years)" req>
                      <input
                        className={inputCls}
                        inputMode="numeric"
                        value={p.overrideYears}
                        onChange={(e) =>
                          setPeds((rows) =>
                            rows.map((r) =>
                              r.id === p.id
                                ? {
                                    ...r,
                                    overrideYears: digitsOnly(
                                      e.target.value,
                                    ).slice(0, 2),
                                  }
                                : r,
                            ),
                          )
                        }
                      />
                    </Field>
                    <Field dark={dark} label="Reason / reference" req>
                      <input
                        className={inputCls}
                        value={p.overrideReason}
                        placeholder="e.g., Insurer porting decision ref. ABC/123"
                        onChange={(e) =>
                          setPeds((rows) =>
                            rows.map((r) =>
                              r.id === p.id
                                ? { ...r, overrideReason: e.target.value }
                                : r,
                            ),
                          )
                        }
                      />
                    </Field>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <PrimaryCtaButton theme={theme} onClick={calculate}>
            Calculate portability
          </PrimaryCtaButton>
          <button type="button" className={ghostBtnCls} onClick={resetAll}>
            Reset form
          </button>
        </div>

        {errors.length > 0 && (
          <div
            className={`rounded-xl border p-4 text-[13px] ${dark ? "bg-red-500/10 border-red-500/30 text-red-300" : "bg-red-50 border-red-200 text-red-700"}`}
          >
            <p className="font-bold mb-1">Please fix the following:</p>
            <ul className="list-disc pl-5 space-y-0.5">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        )}

        {result && (
          <ResultView
            result={result}
            stale={stale}
            dark={dark}
            cardCls={cardCls}
            textMain={textMain}
            textMuted={textMuted}
            explanation={explanation}
            copied={copied}
            onCopy={copyExplanation}
            ghostBtnCls={ghostBtnCls}
          />
        )}
      </div>
    </>
  );
}

// ─── Result ─────────────────────────────────────────────────────────────────

function ResultView({
  result,
  stale,
  dark,
  cardCls,
  textMain,
  textMuted,
  explanation,
  copied,
  onCopy,
  ghostBtnCls,
}: {
  result: PortingResult;
  stale: boolean;
  dark: boolean;
  cardCls: string;
  textMain: string;
  textMuted: string;
  explanation: string;
  copied: boolean;
  onCopy: () => void;
  ghostBtnCls: string;
}) {
  const colour = (k: PortionKind) =>
    dark ? PORTION_COLOURS[k].dark : PORTION_COLOURS[k].light;
  const thCls = `text-left text-[11px] font-black uppercase tracking-wider px-3 py-2 ${textMuted}`;
  const tdCls = `px-3 py-2.5 text-[13px] align-top ${textMain}`;
  const rowBorder = dark ? "border-white/[0.06]" : "border-stone-200";
  const items: WaitingItemResult[] = [
    result.specificGeneral,
    ...result.specificNamed,
    ...result.peds,
  ];
  const flagged = items.filter((i) => i.longerByYears);

  const chip = (remaining: number, credit: number, enhanced: boolean) => {
    const done = remaining === 0;
    const cls = done
      ? dark
        ? "bg-emerald-500/15 text-emerald-300"
        : "bg-emerald-50 text-emerald-700"
      : enhanced || credit === 0
        ? dark
          ? "bg-amber-500/15 text-amber-300"
          : "bg-amber-50 text-amber-800"
        : dark
          ? "bg-blue-500/15 text-blue-300"
          : "bg-blue-50 text-blue-700";
    return (
      <div>
        <span
          className={`inline-block rounded-md px-2 py-0.5 text-[12px] font-bold ${cls}`}
        >
          {done ? "Completed" : `${yearsText(remaining)} left`}
        </span>
        <div className={`text-[11px] mt-0.5 ${textMuted}`}>
          {enhanced ? "Fresh – no credit" : `Credit ${yearsText(credit)}`}
        </div>
      </div>
    );
  };

  const stat = (label: string, value: string, accent?: string) => (
    <div
      className={`rounded-xl border p-3 ${dark ? "border-white/[0.08]" : "border-stone-200"}`}
    >
      <div
        className={`text-[11px] font-bold uppercase tracking-wider ${textMuted}`}
      >
        {label}
      </div>
      <div
        className="text-[18px] font-extrabold mt-0.5"
        style={accent ? { color: accent } : undefined}
      >
        <span className={accent ? "" : textMain}>{value}</span>
      </div>
    </div>
  );

  return (
    <section className={`${cardCls} space-y-6`} id="porting-result">
      <div
        className={`flex flex-wrap items-center justify-between gap-3 pb-4 border-b ${rowBorder}`}
      >
        <h2 className={`text-[16px] font-extrabold ${textMain}`}>
          Portability Calculation
        </h2>
        <span className={`text-[12px] font-bold ${textMuted}`}>
          Policy Year {result.currentPolicyYear} ·{" "}
          {yearsText(result.completedYears)} completed
        </span>
      </div>

      {stale && (
        <div
          className={`rounded-lg border p-3 text-[13px] font-semibold flex gap-2 ${dark ? "bg-amber-500/10 border-amber-500/30 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800"}`}
        >
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" /> Details
          have changed since this calculation. Press Calculate again to update
          it.
        </div>
      )}

      {/* Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {stat("Eligible (SI + bonus)", formatInr(result.eligibleAmount))}
        {stat("New sum insured", formatInr(result.newSumInsured))}
        {stat(
          "Carries credit",
          formatInr(result.carriedAmount),
          colour("base"),
        )}
        {stat(
          "Enhanced (fresh)",
          formatInr(result.enhancedAmount),
          result.enhancedAmount > 0 ? colour("enhanced") : undefined,
        )}
      </div>

      {/* Bar */}
      <div>
        <div
          className={`flex h-9 w-full overflow-hidden rounded-lg ${dark ? "bg-white/5" : "bg-stone-100"}`}
        >
          {result.portions.map((p, i) => (
            <div
              key={p.key}
              title={`${p.label}: ${formatInr(p.amount)}`}
              className="h-full flex items-center justify-center text-[11px] font-bold text-white overflow-hidden whitespace-nowrap"
              style={{
                width: `${(p.amount / result.newSumInsured) * 100}%`,
                backgroundColor: colour(p.kind),
                opacity: p.kind === "base" ? Math.max(0.55, 1 - i * 0.15) : 1,
                borderRight:
                  i < result.portions.length - 1
                    ? "2px solid rgba(255,255,255,0.6)"
                    : undefined,
              }}
            >
              {p.amount / result.newSumInsured > 0.12
                ? formatInr(p.amount)
                : ""}
            </div>
          ))}
        </div>
        <div
          className={`flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[12px] ${textMuted}`}
        >
          {result.portions.map((p, i) => (
            <span key={p.key} className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-sm"
                style={{
                  backgroundColor: colour(p.kind),
                  opacity: p.kind === "base" ? Math.max(0.55, 1 - i * 0.15) : 1,
                }}
              />
              {p.label}: {formatInr(p.amount)}
            </span>
          ))}
        </div>
        {result.notCarriedAmount > 0 && (
          <p className={`mt-2 text-[12px] ${textMuted}`}>
            The new sum insured is lower than the eligible amount, so{" "}
            {formatInr(result.notCarriedAmount)} of existing cover is not
            carried. The oldest cover (most credit) is carried first.
          </p>
        )}
      </div>

      {/* Portions table */}
      <div>
        <h3 className={`text-[13px] font-extrabold mb-2 ${textMain}`}>
          How the new sum insured is made up
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px]">
            <thead>
              <tr className={`border-b ${rowBorder}`}>
                <th className={thCls}>Portion</th>
                <th className={thCls}>Amount</th>
                <th className={thCls}>Effective from</th>
                <th className={thCls}>Completed years held</th>
              </tr>
            </thead>
            <tbody>
              {result.portions.map((p) => (
                <tr key={p.key} className={`border-b ${rowBorder}`}>
                  <td className={tdCls}>
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-sm"
                        style={{ backgroundColor: colour(p.kind) }}
                      />
                      {p.label}
                    </span>
                  </td>
                  <td className={`${tdCls} font-bold`}>
                    {formatInr(p.amount)}
                  </td>
                  <td className={tdCls}>
                    {p.kind === "base"
                      ? `Policy Year ${p.effectiveFromPolicyYear}`
                      : p.kind === "bonus"
                        ? "Same as newest base cover"
                        : "New at porting"}
                  </td>
                  <td className={tdCls}>
                    {p.kind === "enhanced"
                      ? "0 (fresh)"
                      : yearsText(p.completedYears)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Waiting periods matrix */}
      <div>
        <h3 className={`text-[13px] font-extrabold mb-2 ${textMain}`}>
          Waiting periods on each portion
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr className={`border-b ${rowBorder}`}>
                <th className={thCls}>Waiting period</th>
                {result.portions.map((p) => (
                  <th key={p.key} className={thCls}>
                    {p.label}
                    <div className="normal-case font-bold tracking-normal">
                      {formatInr(p.amount)}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className={`border-b ${rowBorder}`}>
                <td className={tdCls}>
                  <div className="font-bold">Initial waiting period</div>
                  <div className={`text-[11px] ${textMuted}`}>
                    {result.initialWaitingDays} days · product-specific
                  </div>
                </td>
                {result.initialRows.map((r) => (
                  <td key={r.portionKey} className={tdCls}>
                    {r.status === "prior_cover" ? (
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[12px] font-bold ${dark ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-700"}`}
                      >
                        Prior cover held
                      </span>
                    ) : r.status === "fresh" ? (
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[12px] font-bold ${dark ? "bg-amber-500/15 text-amber-300" : "bg-amber-50 text-amber-800"}`}
                      >
                        {result.initialWaitingDays} days fresh
                      </span>
                    ) : (
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[12px] font-bold ${dark ? "bg-white/10 text-stone-200" : "bg-stone-100 text-stone-700"}`}
                      >
                        Confirm with insurer
                      </span>
                    )}
                    <div className={`text-[11px] mt-0.5 ${textMuted}`}>
                      Confirm plan terms
                    </div>
                  </td>
                ))}
              </tr>
              {items.map((item) => (
                <tr key={item.key} className={`border-b ${rowBorder}`}>
                  <td className={tdCls}>
                    <div className="font-bold">
                      {item.kind === "ped" ? `PED: ${item.name}` : item.name}
                    </div>
                    <div className={`text-[11px] ${textMuted}`}>
                      {yearsText(item.waitingYears)} in new plan
                      {item.kind === "ped" &&
                        (item.declaredInPolicyYear == null
                          ? " · disclosed at porting"
                          : ` · declared Year ${item.declaredInPolicyYear} (${yearsText(item.yearsSinceDeclaration ?? 0)} since)`)}
                    </div>
                    {item.override && (
                      <div
                        className={`text-[11px] mt-0.5 ${dark ? "text-blue-300" : "text-blue-700"}`}
                      >
                        Override: {yearsText(item.override.creditYears)} credit
                        – {item.override.reason}
                      </div>
                    )}
                    {item.longerByYears && (
                      <div
                        className={`text-[11px] mt-0.5 font-bold ${dark ? "text-amber-300" : "text-amber-700"}`}
                      >
                        {yearsText(item.longerByYears)} longer than existing
                        plan
                      </div>
                    )}
                  </td>
                  {item.rows.map((r) => (
                    <td key={r.portionKey} className={tdCls}>
                      {chip(
                        r.remainingYears,
                        r.creditYears,
                        r.portionKind === "enhanced",
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {flagged.length > 0 && (
        <div
          className={`rounded-lg border p-3 text-[13px] space-y-1 ${dark ? "bg-amber-500/10 border-amber-500/30 text-amber-300" : "bg-amber-50 border-amber-200 text-amber-800"}`}
        >
          <p className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4" /> Longer waiting period in the
            new plan
          </p>
          {flagged.map((i) => (
            <p key={i.key}>
              {i.kind === "ped" ? `PED: ${i.name}` : i.name}:{" "}
              {yearsText(i.waitingYears)} in the new plan vs{" "}
              {yearsText(i.existingPlanWaitingYears ?? 0)} in the existing plan.
              The extra {yearsText(i.longerByYears ?? 0)} is included above and
              must be explained to the customer. Check the insurer's porting
              decision.
            </p>
          ))}
        </div>
      )}

      {/* Notes */}
      <div
        className={`rounded-lg border p-3 text-[12px] space-y-1 ${dark ? "border-white/[0.08] text-stone-300" : "border-stone-200 text-stone-600"}`}
      >
        <p className="font-bold flex items-center gap-1.5">
          <Info className="w-3.5 h-3.5" /> How this was worked out
        </p>
        <p>
          Credit is counted in completed policy years only. Dates and today's
          date are not used.
        </p>
        <p>
          Accrued bonus counts towards the eligible amount and takes the credit
          of the most recent base cover.
        </p>
        <p>
          PED credit runs from the year each PED was declared, unless an
          override is entered. It can never be more than the years that portion
          of cover has been held.
        </p>
        <p>
          Enhanced cover has no history, so every waiting period starts fresh on
          it, subject to the new plan's rules.
        </p>
        <p>
          The initial waiting period is product-specific and must be confirmed
          with the new insurer. Final treatment always depends on the insurer's
          acceptance and underwriting.
        </p>
      </div>

      {/* Customer explanation */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className={`text-[13px] font-extrabold ${textMain}`}>
            Customer explanation
          </h3>
          <button type="button" className={ghostBtnCls} onClick={onCopy}>
            {copied ? (
              <Check className="w-4 h-4" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
            {copied ? "Copied" : "Copy text"}
          </button>
        </div>
        <textarea
          readOnly
          value={explanation}
          rows={Math.min(22, explanation.split("\n").length + 2)}
          className={`w-full rounded-lg border px-3 py-2.5 text-[13px] leading-relaxed font-[inherit] ${
            dark
              ? "bg-[#102236] border-[#1e3e5c] text-[#eff6ff]"
              : "bg-white border-stone-250 text-stone-850"
          }`}
        />
      </div>
    </section>
  );
}
