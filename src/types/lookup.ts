/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { MatchOutput } from "../types";
import type { LookupFailure } from "../utils/lookupFailure";

/** One queued condition on the results screen: a result, or a failed lookup that has no question at all. */
export type LookupResultItem =
  | { ped: string; result: MatchOutput; source: string; failure?: undefined }
  | { ped: string; result: null; source: string; failure: LookupFailure };

/** Derived match-certainty summary computed from the current lookupResults. */
export interface LookupMetrics {
  score: number;
  confidenceText: string;
  statusColor: string;
  progressColor: string;
  badgeColor: string;
  isMultiPed: boolean;
  lowConfidencePeds: Array<{ ped: string; score: number; matchType: string }>;
}

/** The mismatch currently staged for reporting via the Flag workflow. */
export interface ReportingItem {
  planName: string;
  pedInput: string;
  mappedQuestion: string;
  matchType: string;
  source: string;
  explanation: string;
}
