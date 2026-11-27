import { daysBetween } from './dates.ts';
import type { DateStr } from './dates.ts';

/**
 * Cycle day and phase, worked out from recorded period starts alone.
 *
 * These are estimates and the app says so: the textbook model puts ovulation
 * about 14 days before the next period and calls the days around it the
 * ovulatory window. Her own average cycle length does the scaling, and for a
 * cycle that has already ended its *actual* length is used, so the phase of a
 * past day is as accurate as the data allows.
 */

export type Phase = 'menstrual' | 'follicular' | 'ovulatory' | 'luteal';
export const PHASES: Phase[] = ['menstrual', 'follicular', 'ovulatory', 'luteal'];

export const PHASE_LABEL: Record<Phase, string> = {
  menstrual: 'Menstrual',
  follicular: 'Follicular',
  ovulatory: 'Ovulatory',
  luteal: 'Luteal',
};

export const DEFAULT_CYCLE_LENGTH = 28;
export const DEFAULT_PERIOD_LENGTH = 5;
/** Gaps outside this are missed logging or a skipped cycle, not a real cycle length. */
const PLAUSIBLE_MIN = 18;
const PLAUSIBLE_MAX = 50;
const RECENT_GAPS = 6;

export interface CycleInfo {
  cycleDay: number;
  phase: Phase;
  /** The length used to place the phase: the real one for a finished cycle, the average otherwise. */
  cycleLength: number;
  start: DateStr;
  /** True while this is the open cycle (no later start recorded), so the length is a guess. */
  estimated: boolean;
  /** The open cycle has run well past its expected length — a start was probably never logged. */
  overdue: boolean;
}

export function sortedStarts(starts: readonly DateStr[]): DateStr[] {
  return [...new Set(starts)].sort();
}

/** Gaps between consecutive starts that look like real cycles. */
export function cycleLengths(starts: readonly DateStr[]): number[] {
  const s = sortedStarts(starts);
  const out: number[] = [];
  for (let i = 1; i < s.length; i += 1) {
    const gap = daysBetween(s[i - 1]!, s[i]!);
    if (gap >= PLAUSIBLE_MIN && gap <= PLAUSIBLE_MAX) out.push(gap);
  }
  return out;
}

export function averageCycleLength(starts: readonly DateStr[]): number {
  const recent = cycleLengths(starts).slice(-RECENT_GAPS);
  if (recent.length === 0) return DEFAULT_CYCLE_LENGTH;
  return Math.round(recent.reduce((a, b) => a + b, 0) / recent.length);
}

/** Where a given cycle day falls, for a cycle of the given length. */
export function phaseForDay(cycleDay: number, cycleLength: number, periodLength = DEFAULT_PERIOD_LENGTH): Phase {
  const ovulation = Math.max(cycleLength - 14, periodLength + 2);
  if (cycleDay <= periodLength) return 'menstrual';
  if (cycleDay < ovulation - 1) return 'follicular';
  if (cycleDay <= ovulation + 1) return 'ovulatory';
  return 'luteal';
}

export function cycleInfoFor(
  date: DateStr,
  starts: readonly DateStr[],
  opts: { periodLength?: number } = {},
): CycleInfo | null {
  const s = sortedStarts(starts);
  let current: DateStr | null = null;
  let next: DateStr | null = null;
  for (const start of s) {
    if (start <= date) current = start;
    else { next = start; break; }
  }
  if (!current) return null;

  const cycleDay = daysBetween(current, date) + 1;
  const average = averageCycleLength(s);
  const actual = next ? daysBetween(current, next) : null;
  // A real gap outside the plausible range (a missed log) is no better than the average.
  const finished = actual !== null && actual >= PLAUSIBLE_MIN && actual <= PLAUSIBLE_MAX;
  const cycleLength = finished ? actual : average;

  return {
    cycleDay,
    phase: phaseForDay(cycleDay, cycleLength, opts.periodLength ?? DEFAULT_PERIOD_LENGTH),
    cycleLength,
    start: current,
    estimated: !finished,
    overdue: next === null && cycleDay > average + 7,
  };
}
