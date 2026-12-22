/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Regression net: every plan-specific illustration table in "Updated
// Restoration and Bonus Working.xlsx" (all nine sheets), encoded as scenarios
// (opening bonus balances per year + per-claim base/secure/bonus/restoration/
// shortfall) and checked against the engine. Values are in Lakhs.
//
// Dec 2026: insurers confirmed in writing that cumulative bonus used by a
// claim is REINSTATED at the next renewal. The sheet's opening balances for
// the year after a claim showed the old "not reinstated" reading; those
// values (and the AOM/NXT Year-8 claims that depended on them) are updated
// here to the reinstated figures. Within-year claim results are unchanged.

import { describe, it, expect } from "vitest";
import { resolvePlan, simulate } from "../coverageProjectionEngine";

const L = 100_000;
type ClaimExp = { base?: number; mult?: number; bonus?: number[]; used?: number; short?: number };
interface Sc {
  name: string;
  id: string;
  choices?: any;
  si: number; // in L
  years: number;
  claims?: Record<number, number[]>;
  opening?: Record<number, number[]>; // year -> bonus tracks (L)
  claimExp?: Record<string, ClaimExp>; // "year.idx"
}

const S: Sc[] = [
  // ---------- Optima Secure+
  { name: "OS+ 10L no claim", id: "hdfc_secure_plus", si: 10, years: 4, opening: { 1: [0], 2: [10], 3: [20], 4: [30] } },
  { name: "OS+ 10L claim 15", id: "hdfc_secure_plus", si: 10, years: 1, claims: { 1: [15] }, claimExp: { "1.0": { base: 0, mult: 5, bonus: [0], short: 0 } } },
  { name: "OS+ 10L claim 25", id: "hdfc_secure_plus", si: 10, years: 1, claims: { 1: [25] }, claimExp: { "1.0": { base: 0, mult: 0, bonus: [0], short: 5 } } },
  { name: "OS+ 10L claims 3,17", id: "hdfc_secure_plus", si: 10, years: 1, claims: { 1: [3, 17] }, claimExp: { "1.0": { base: 7, mult: 10 }, "1.1": { base: 0, mult: 0, bonus: [0], short: 0 } } },
  { name: "OS+ 10L Y2 claim 25", id: "hdfc_secure_plus", si: 10, years: 3, claims: { 2: [25] }, opening: { 2: [10], 3: [20] }, claimExp: { "2.0": { base: 0, mult: 0, bonus: [5], short: 0 } } },
  { name: "OS+ 10L Y1 11, Y2 26", id: "hdfc_secure_plus", si: 10, years: 2, claims: { 1: [11], 2: [26] }, opening: { 2: [10] }, claimExp: { "1.0": { base: 0, mult: 9, bonus: [0] }, "2.0": { base: 0, mult: 0, bonus: [4], short: 0 } } },
  { name: "OS+ 10L Y4 claims 17,16 -> Y5", id: "hdfc_secure_plus", si: 10, years: 5, claims: { 4: [17, 16] }, opening: { 4: [30], 5: [40] }, claimExp: { "4.0": { base: 0, mult: 3, bonus: [30] }, "4.1": { base: 0, mult: 0, bonus: [17] } } },
  { name: "OS+ 15L Y4 claims 27,25 -> Y5", id: "hdfc_secure_plus", si: 15, years: 5, claims: { 4: [27, 25] }, opening: { 1: [0], 2: [15], 3: [30], 4: [45], 5: [60] }, claimExp: { "4.0": { base: 0, mult: 3, bonus: [45] }, "4.1": { base: 0, mult: 0, bonus: [23] } } },
  { name: "OS+ 20L Y4 claim 50 -> Y5", id: "hdfc_secure_plus", si: 20, years: 5, claims: { 4: [50] }, opening: { 2: [20], 3: [40], 4: [60], 5: [80] }, claimExp: { "4.0": { base: 0, mult: 0, bonus: [50] } } },
  { name: "OS+ 25L Y4 claim 60 -> Y5", id: "hdfc_secure_plus", si: 25, years: 5, claims: { 4: [60] }, opening: { 2: [25], 3: [50], 4: [75], 5: [100] }, claimExp: { "4.0": { base: 0, mult: 0, bonus: [65] } } },
  { name: "OS+ 1Cr Y4 20,150; Y5 350 -> Y6", id: "hdfc_secure_plus", si: 100, years: 6, claims: { 4: [20, 150], 5: [350] }, opening: { 2: [100], 3: [200], 4: [300], 5: [400], 6: [500] }, claimExp: { "4.0": { base: 80, mult: 100, bonus: [300] }, "4.1": { base: 0, mult: 30, bonus: [300] }, "5.0": { base: 0, mult: 0, bonus: [250] } } },
  // ---------- Optima Secure
  { name: "OSec 10L no claim", id: "hdfc_secure", si: 10, years: 4, opening: { 1: [0], 2: [5], 3: [10], 4: [10] } },
  { name: "OSec 10L claim 15", id: "hdfc_secure", si: 10, years: 1, claims: { 1: [15] }, claimExp: { "1.0": { base: 0, mult: 5, bonus: [0], short: 0 } } },
  { name: "OSec 10L claim 25", id: "hdfc_secure", si: 10, years: 1, claims: { 1: [25] }, claimExp: { "1.0": { base: 0, mult: 0, short: 5 } } },
  { name: "OSec 10L claims 3,17", id: "hdfc_secure", si: 10, years: 1, claims: { 1: [3, 17] }, claimExp: { "1.0": { base: 7, mult: 10 }, "1.1": { base: 0, mult: 0, bonus: [0], short: 0 } } },
  { name: "OSec 10L Y2 claim 25 -> Y3", id: "hdfc_secure", si: 10, years: 3, claims: { 2: [25] }, opening: { 2: [5], 3: [10] }, claimExp: { "2.0": { base: 0, mult: 0, bonus: [0], short: 0 } } },
  { name: "OSec 10L Y1 11, Y2 26", id: "hdfc_secure", si: 10, years: 2, claims: { 1: [11], 2: [26] }, opening: { 2: [5] }, claimExp: { "1.0": { base: 0, mult: 9 }, "2.0": { base: 0, mult: 0, bonus: [0], short: 1 } } },
  { name: "OSec 15L Y4 27,25 -> Y5", id: "hdfc_secure", si: 15, years: 5, claims: { 4: [27, 25] }, opening: { 2: [7.5], 3: [15], 4: [15], 5: [15] }, claimExp: { "4.0": { base: 0, mult: 3, bonus: [15] }, "4.1": { base: 0, mult: 0, bonus: [0], used: 7 } } },
  { name: "OSec 10L Y4 17,16 -> Y5", id: "hdfc_secure", si: 10, years: 5, claims: { 4: [17, 16] }, opening: { 4: [10], 5: [10] }, claimExp: { "4.0": { base: 0, mult: 3, bonus: [10] }, "4.1": { base: 0, mult: 0, bonus: [0], used: 3 } } },
  { name: "OSec 20L Y4 50 -> Y5", id: "hdfc_secure", si: 20, years: 5, claims: { 4: [50] }, opening: { 2: [10], 3: [20], 4: [20], 5: [20] }, claimExp: { "4.0": { base: 0, mult: 0, bonus: [10] } } },
  { name: "OSec 25L Y4 60 -> Y5", id: "hdfc_secure", si: 25, years: 5, claims: { 4: [60] }, opening: { 2: [12.5], 3: [25], 4: [25], 5: [25] }, claimExp: { "4.0": { base: 0, mult: 0, bonus: [15] } } },
  { name: "OSec 1Cr Y4 20,150; Y5 350 -> Y6", id: "hdfc_secure", si: 100, years: 6, claims: { 4: [20, 150], 5: [350] }, opening: { 2: [50], 3: [100], 4: [100], 5: [100], 6: [100] }, claimExp: { "4.0": { base: 80, mult: 100, bonus: [100] }, "4.1": { base: 0, mult: 30, bonus: [100] }, "5.0": { base: 0, mult: 0, bonus: [0], short: 50 } } },
  // ---------- Super Secure
  { name: "SS 10L Y4 17; Y5 40 -> Y6", id: "hdfc_super_secure", si: 10, years: 6, claims: { 4: [17], 5: [40] }, opening: { 2: [5], 3: [10], 4: [10], 5: [10], 6: [10] }, claimExp: { "4.0": { base: 0, mult: 13, bonus: [10] }, "5.0": { base: 0, mult: 0, bonus: [0], short: 0 } } },
  { name: "SS 25L no claim", id: "hdfc_super_secure", si: 25, years: 4, opening: { 2: [12.5], 3: [25], 4: [25] } },
  { name: "SS 50L no claim", id: "hdfc_super_secure", si: 50, years: 4, opening: { 2: [25], 3: [50], 4: [50] } },
  { name: "SS 1Cr no claim", id: "hdfc_super_secure", si: 100, years: 4, opening: { 2: [50], 3: [100], 4: [100] } },
  // ---------- Care Supreme
  { name: "CS 10L Y1 claim 7", id: "care_supreme", choices: { addon: "cbs" }, si: 10, years: 1, claims: { 1: [7] }, claimExp: { "1.0": { base: 3, bonus: [0, 0] } } },
  { name: "CS CBS 7y no claim + Y7 5 + Y8 35,5 -> Y9", id: "care_supreme", choices: { addon: "cbs" }, si: 10, years: 9, claims: { 7: [5], 8: [35, 5] },
    opening: { 2: [5, 10], 3: [10, 20], 4: [10, 30], 5: [10, 40], 6: [10, 50], 7: [10, 50], 8: [10, 50], 9: [10, 50] },
    claimExp: { "7.0": { base: 5, bonus: [10, 50] }, "8.0": { base: 0, bonus: [0, 35] }, "8.1": { base: 0, bonus: [0, 30] } } },
  { name: "CS CBS Y7 claim 32 -> Y8,Y9", id: "care_supreme", choices: { addon: "cbs" }, si: 10, years: 9, claims: { 7: [32] }, opening: { 8: [10, 50], 9: [10, 50] }, claimExp: { "7.0": { base: 0, bonus: [0, 38] } } },
  { name: "CS none Y7 claim 15 -> Y8", id: "care_supreme", choices: { addon: "none" }, si: 10, years: 8, claims: { 7: [15] }, opening: { 2: [5], 3: [10], 7: [10], 8: [10] }, claimExp: { "7.0": { base: 0, bonus: [5] } } },
  // ---------- Activ One MAX
  { name: "AOM 10L Y7 35; Y8 50 -> Y9", id: "ab_max", si: 10, years: 9, claims: { 7: [35], 8: [50] }, opening: { 2: [10], 3: [20], 4: [30], 5: [40], 6: [50], 7: [50], 8: [50], 9: [50] }, claimExp: { "7.0": { base: 0, bonus: [25] }, "8.0": { base: 0, bonus: [10], used: 0 } } },
  { name: "AOM 20L no claim", id: "ab_max", si: 20, years: 7, opening: { 2: [20], 3: [40], 4: [60], 5: [80], 6: [100], 7: [100] } },
  { name: "AOM 1Cr no claim (3Cr cap)", id: "ab_max", si: 100, years: 7, opening: { 2: [100], 3: [200], 4: [300], 5: [300], 7: [300] } },
  { name: "AOM 10L Y1 6,12 -> Y2", id: "ab_max", si: 10, years: 2, claims: { 1: [6, 12] }, opening: { 2: [10] }, claimExp: { "1.0": { base: 4 }, "1.1": { base: 0, used: 8, short: 0 } } },
  // ---------- Activ One NXT
  { name: "NXT 10L Y7 35; Y8 55 -> Y9", id: "ab_nxt", si: 10, years: 9, claims: { 7: [35], 8: [55] }, opening: { 2: [10], 7: [50], 8: [50], 9: [50] }, claimExp: { "7.0": { base: 0, bonus: [25] }, "8.0": { base: 0, bonus: [5], used: 0 } } },
  { name: "NXT 20L no claim", id: "ab_nxt", si: 20, years: 7, opening: { 2: [20], 3: [40], 4: [60], 5: [80], 6: [100], 7: [100] } },
  { name: "NXT 1Cr no claim", id: "ab_nxt", si: 100, years: 7, opening: { 2: [100], 3: [200], 4: [300], 7: [300] } },
  { name: "NXT 10L Y1 16,12 -> Y2", id: "ab_nxt", si: 10, years: 2, claims: { 1: [16, 12] }, opening: { 2: [10] }, claimExp: { "1.0": { base: 0, used: 6, short: 0 }, "1.1": { base: 0, used: 10, short: 2 } } },
  // ---------- Activ Yuva
  { name: "Yuva 10L Y1 14; Y3 20,12", id: "ab_yuva", si: 10, years: 5, claims: { 1: [14], 3: [20, 12] }, opening: { 2: [10], 3: [20], 4: [30], 5: [40] }, claimExp: { "1.0": { base: 0, used: 4 }, "3.0": { base: 0, bonus: [10] }, "3.1": { base: 0, bonus: [0], used: 2 } } },
  { name: "Yuva 20L no claim 12y", id: "ab_yuva", si: 20, years: 12, opening: { 2: [20], 3: [40], 6: [100], 10: [180], 11: [200], 12: [200] } },
  { name: "Yuva 10L Y1 16,12 -> Y2", id: "ab_yuva", si: 10, years: 2, claims: { 1: [16, 12] }, opening: { 2: [10] }, claimExp: { "1.0": { used: 6 }, "1.1": { used: 10, short: 2 } } },
  { name: "Yuva 10L Y7 25 -> Y8", id: "ab_yuva", si: 10, years: 8, claims: { 7: [25] }, opening: { 2: [10], 7: [60], 8: [70] }, claimExp: { "7.0": { base: 0, bonus: [45] } } },
  // ---------- ReAssure 2.0 / 3.0 (unchanged mechanic)
  { name: "RA2 Bronze 10L Y2 claim 13", id: "nb_reassure2", choices: { reassure2Variant: "bronze" }, si: 10, years: 6, claims: { 2: [13] }, opening: { 2: [10], 3: [7], 4: [17], 5: [27], 6: [30] }, claimExp: { "2.0": { base: 0, bonus: [7] } } },
  { name: "RA2 Bronze no claim", id: "nb_reassure2", choices: { reassure2Variant: "bronze" }, si: 10, years: 5, opening: { 2: [10], 3: [20], 4: [30], 5: [30] } },
  { name: "RA2 Platinum no claim", id: "nb_reassure2", choices: { reassure2Variant: "platinum" }, si: 10, years: 7, opening: { 2: [10], 3: [20], 4: [30], 5: [40], 6: [50], 7: [50] } },
  { name: "RA2 Platinum Y1 6,12 -> Y2", id: "nb_reassure2", choices: { reassure2Variant: "platinum" }, si: 10, years: 2, claims: { 1: [6, 12] }, opening: { 2: [0] }, claimExp: { "1.0": { base: 4 }, "1.1": { base: 0, used: 8 } } },
  { name: "RA2 Platinum Y1 7; Y3 18", id: "nb_reassure2", choices: { reassure2Variant: "platinum" }, si: 10, years: 4, claims: { 1: [7], 3: [18] }, opening: { 2: [3], 3: [13], 4: [5] }, claimExp: { "3.0": { base: 0, bonus: [5] } } },
  { name: "RA2 Titanium no claim 12y", id: "nb_reassure2", choices: { reassure2Variant: "titanium" }, si: 10, years: 12, opening: { 2: [10], 4: [30], 10: [90], 11: [100], 12: [100] } },
  { name: "RA3 10L Y2 claim 13", id: "nb_reassure3", si: 10, years: 6, claims: { 2: [13] }, opening: { 2: [10], 3: [7], 4: [17], 5: [27], 6: [37] }, claimExp: { "2.0": { base: 0, bonus: [7] } } },
  { name: "RA3 no claim 12y", id: "nb_reassure3", si: 10, years: 12, opening: { 2: [10], 6: [50], 10: [90], 11: [100], 12: [100] } },
  { name: "RA3 Y1 6,13 -> Y3", id: "nb_reassure3", si: 10, years: 3, claims: { 1: [6, 13] }, opening: { 2: [0], 3: [10] }, claimExp: { "1.0": { base: 4 }, "1.1": { base: 0, used: 9, short: 0 } } },
];

const close = (a: number, e: number) => Math.abs(a - e * L) < 1;

describe("Updated Restoration and Bonus Working.xlsx illustrations vs engine", () => {
  for (const sc of S) {
    it(sc.name, () => {
      const p = resolvePlan(sc.id, sc.choices)!;
      const cl: Record<number, number[]> = {};
      for (const [y, a] of Object.entries(sc.claims || {})) cl[+y] = a.map((x) => x * L);
      const r = simulate(p, sc.si * L, sc.years, cl);
      const errs: string[] = [];
      for (const [y, exp] of Object.entries(sc.opening || {})) {
        const got = r[+y - 1].opening.bonusTracks.map((v) => v / L);
        exp.forEach((e, i) => { if (!close(got[i] * L, e)) errs.push(`Y${y} opening bonus[${i}] sheet=${e}L engine=${got[i]}L`); });
      }
      for (const [k, e] of Object.entries(sc.claimExp || {})) {
        const [y, i] = k.split(".").map(Number);
        const c = r[y - 1].claims[i];
        const chk = (n: string, got: number, exp?: number) => { if (exp != null && !close(got, exp)) errs.push(`claim ${k} ${n} sheet=${exp}L engine=${got / L}L`); };
        chk("base", c.base, e.base); chk("secure", c.multiplier, e.mult); chk("used-restoration", c.usedFromRestoration, e.used); chk("shortfall", c.shortfall, e.short);
        (e.bonus || []).forEach((b, j) => chk(`bonus[${j}]`, c.bonusTracks[j], b));
      }
      expect(errs, errs.join("\n")).toEqual([]);
    });
  }
});
