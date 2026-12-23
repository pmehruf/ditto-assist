import { describe, expect, it } from "vitest";
import { countAxisTicks } from "./chartScale";

const top = (max: number) => countAxisTicks(max).at(-1)!;

describe("countAxisTicks", () => {
  it("tops out at 18,000 for the current tallest bar", () => {
    expect(countAxisTicks(14782)).toEqual([0, 3000, 6000, 9000, 12000, 15000, 18000]);
  });

  it("raises the top as counts grow", () => {
    expect(top(16000)).toBe(20000);
    expect(top(18000)).toBe(25000);
    expect(top(1034740)).toBe(1200000);
  });

  it("always leaves at least 15% headroom, with few whole-number ticks", () => {
    for (let max = 1; max < 3_000_000; max = Math.ceil(max * 1.07)) {
      const ticks = countAxisTicks(max);
      expect(ticks.at(-1)!).toBeGreaterThanOrEqual(max * 1.15);
      expect(ticks.length).toBeLessThanOrEqual(7);
      expect(ticks.every(Number.isInteger)).toBe(true);
    }
  });

  it("still draws an axis when there are no lookups", () => {
    expect(countAxisTicks(0)).toEqual([0, 1, 2]);
  });
});
