const NICE_STEPS = [1, 2, 3, 5, 10];
const MAX_INTERVALS = 6;
const HEADROOM = 1.15;

/**
 * Evenly spaced, round axis ticks from 0 for a count chart, always leaving
 * at least 15% of empty space above the tallest bar (14,782 -> 0..18,000).
 * Recomputed from the data, so the top rises as counts grow. The last tick
 * is the axis maximum.
 */
export function countAxisTicks(maxCount: number): number[] {
  const target = Math.max(maxCount, 1) * HEADROOM;
  const rawStep = Math.max(target / MAX_INTERVALS, 1);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = (NICE_STEPS.find((n) => n * magnitude >= rawStep) ?? 10) * magnitude;
  const intervals = Math.ceil(target / step);
  return Array.from({ length: intervals + 1 }, (_, i) => i * step);
}
