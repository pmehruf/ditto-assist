/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { LOOKUP_FAILED_NOTICE, lookupFailureAction, lookupFailureMessage, type LookupFailure } from "../utils/lookupFailure";

interface LookupFailureCardProps {
  dark: boolean;
  ped: string;
  failure: LookupFailure;
  onRetry: () => Promise<void>;
  onSignIn: () => void;
  onEdit: () => void;
}

/**
 * Shown in place of a result when a lookup failed. Deliberately has no
 * declaration question, no umbrella list and no Flag button: there is no
 * mapping here to act on or report.
 */
export const LookupFailureCard: React.FC<LookupFailureCardProps> = ({ dark, ped, failure, onRetry, onSignIn, onEdit }) => {
  const [retrying, setRetrying] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const action = lookupFailureAction(failure);
  const label = action === "retry" ? (retrying ? "Trying again\u2026" : "Try again") : action === "signIn" ? "Sign in" : "Edit entry";
  const handleClick = async () => {
    if (action === "signIn") return onSignIn();
    if (action === "edit") return onEdit();
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      if (mounted.current) setRetrying(false);
    }
  };

  const text = dark ? "#cbd5e1" : "#334155";
  return (
    <div
      role="alert"
      className="p-3.5 rounded-2xl border border-dashed"
      style={{
        backgroundColor: dark ? "rgba(148,163,184,0.08)" : "rgba(71,85,105,0.07)",
        borderColor: dark ? "rgba(148,163,184,0.45)" : "rgba(71,85,105,0.45)",
      }}
    >
      <div className="flex items-start gap-2 min-w-0">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-[3px]" style={{ color: dark ? "#94A3B8" : "#475569" }} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-[15.5px] font-black tracking-tight break-words" style={{ color: dark ? "#FFFFFF" : "#0F172A" }}>
            Lookup failed: {ped}
          </p>
          <p className="text-[13px] leading-snug font-medium mt-1" style={{ color: text }}>
            {lookupFailureMessage(failure)}
          </p>
          <p className="text-[13px] leading-snug font-bold mt-1" style={{ color: text }}>
            {LOOKUP_FAILED_NOTICE}
          </p>
          {action && (
            <button
              type="button"
              onClick={handleClick}
              disabled={retrying}
              className="mt-2.5 inline-flex items-center gap-1.5 text-[12px] font-bold px-3 py-1.5 rounded-lg border transition-all cursor-pointer active:scale-95 hover:brightness-110 disabled:opacity-60 disabled:cursor-default"
              style={{
                backgroundColor: dark ? "rgba(255,255,255,0.08)" : "#FFFFFF",
                borderColor: dark ? "rgba(255,255,255,0.18)" : "rgba(15,23,42,0.18)",
                color: dark ? "#E5EDF7" : "#1E293B",
              }}
            >
              {action === "retry" && <RefreshCw className={`w-3.5 h-3.5 ${retrying ? "animate-spin" : ""}`} aria-hidden="true" />}
              {label}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
