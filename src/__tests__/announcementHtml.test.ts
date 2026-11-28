/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from "vitest";
import { RATING_REGEX, isMutedGreyOnLight } from "../utils/announcementHtml";

describe("isMutedGreyOnLight", () => {
  it("flags the faded greys pasted into announcements", () => {
    expect(isMutedGreyOnLight([0x87, 0x85, 0x82])).toBe(true); // #878582
    expect(isMutedGreyOnLight([0x6b, 0x72, 0x80])).toBe(true); // #6B7280
  });

  it("keeps dark ink and real colors", () => {
    expect(isMutedGreyOnLight([0x1e, 0x29, 0x3b])).toBe(false); // #1E293B
    expect(isMutedGreyOnLight([0x57, 0x53, 0x4e])).toBe(false); // #57534E, about 7.6:1
    expect(isMutedGreyOnLight([0x00, 0x00, 0x00])).toBe(false);
    expect(isMutedGreyOnLight([0x07, 0x54, 0xb7])).toBe(false); // blue
    expect(isMutedGreyOnLight([0xdc, 0x26, 0x26])).toBe(false); // red
  });
});

/**
 * RATING_REGEX drives the "rated N" chip-badge auto-detection in announcement
 * content (see announcementHtml.ts's enhanceForDisplay). Pure regex, no DOM
 * needed, so it's testable directly here even though the rest of this file's
 * DOM-parsing functions aren't (see announcementEditorHtml.test.ts's header
 * comment on why this project's Vitest environment has no DOMParser).
 *
 * 2026-09: content started coming out as "Rated-3" — a hyphen glued directly
 * onto the word with no space — which the regex's old \s+ requirement on the
 * no-colon alternatives couldn't match. Locking in that fix here.
 */
function matches(text: string): string[] {
  RATING_REGEX.lastIndex = 0;
  return text.match(RATING_REGEX) ?? [];
}

describe("RATING_REGEX", () => {
  it("matches a hyphen glued directly onto the word, no space (the 2026-09 regression)", () => {
    expect(matches("Rated-3")).toEqual(["Rated-3"]);
    expect(matches("rated-1")).toEqual(["rated-1"]);
    expect(matches("Rating-5")).toEqual(["Rating-5"]);
  });

  it("still matches every previously-working spaced/colon form", () => {
    expect(matches("Rated 3")).toEqual(["Rated 3"]);
    expect(matches("Rated: 3")).toEqual(["Rated: 3"]);
    expect(matches("Rating -2")).toEqual(["Rating -2"]);
    expect(matches("rating:4")).toEqual(["rating:4"]);
    expect(matches("R-3")).toEqual(["R-3"]);
    expect(matches("r2")).toEqual(["r2"]);
  });

  it("matches the exact sentence from the Rating Implication example", () => {
    expect(matches("Not adhering to the updated recommendations would be rated-1")).toEqual(["rated-1"]);
  });

  it("does not match a bare number or an out-of-range rating", () => {
    expect(matches("Rated-7")).toEqual([]);
    expect(matches("Rated-0")).toEqual([]);
    expect(matches("just a 3 with no rating word")).toEqual([]);
  });

  it("does not false-positive inside an unrelated longer word", () => {
    expect(matches("Ratings123")).toEqual([]);
  });
});
