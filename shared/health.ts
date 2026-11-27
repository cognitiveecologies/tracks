import { addDays, daysBetween } from './dates.ts';
import type { DateStr } from './dates.ts';

/**
 * Reading the file an iPhone Shortcut writes from Apple Health (where Clue puts period data).
 *
 * Format: one line per day with flow, `yyyy-MM-dd,<flow>` — e.g. `2026-10-28,Medium`. The date must be ISO:
 * a locale date like 5/11/2026 can't be told from 11/5/2026, and a wrong guess would silently move a whole cycle,
 * so anything else is refused with a message rather than interpreted. A flow of "none" is not a flow day.
 */

/** How far back the Shortcut looks. The first bleed in a file this old may be a period already under way. */
export const LOOKBACK_DAYS = 180;
/** No new period begins within this many days of the last bleeding day. */
export const MIN_GAP_DAYS = 10;
const TRUNCATION_TOLERANCE_DAYS = 7;

export interface ParsedCycleFile {
  /** Distinct days with flow, ascending. */
  days: DateStr[];
  /** Lines that looked like data but had no ISO date. */
  unreadable: number;
}

const ISO = /(\d{4})[-/](\d{2})[-/](\d{2})/;
const NO_FLOW = /\b(none|no flow|nil|0)\b/i;

export function parseCycleFile(text: string): ParsedCycleFile {
  const days = new Set<DateStr>();
  let unreadable = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = ISO.exec(line);
    if (!m) {
      // A header ("date,flow") has no digits; anything with digits was meant as data.
      if (/\d/.test(line)) unreadable += 1;
      continue;
    }
    const rest = line.slice(m.index + m[0].length);
    if (NO_FLOW.test(rest)) continue;
    const date = `${m[1]}-${m[2]}-${m[3]}`;
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const probe = new Date(Date.UTC(y, mo - 1, d));
    if (probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) { unreadable += 1; continue; }
    days.add(date);
  }
  return { days: [...days].sort(), unreadable };
}

/**
 * The first bleeding day after a gap of at least MIN_GAP_DAYS. When `today` is given, a first bleed that sits right at the
 * start of the look-back window is dropped: the window may have opened mid-period, and a wrong "start" there would be
 * worse than a missing one.
 */
export function cycleStartsFromFlow(days: readonly DateStr[], opts: { today?: DateStr; lookback?: number } = {}): DateStr[] {
  const sorted = [...new Set(days)].sort();
  const starts: DateStr[] = [];
  let prev: DateStr | null = null;
  for (const d of sorted) {
    if (prev === null || daysBetween(prev, d) >= MIN_GAP_DAYS) starts.push(d);
    prev = d;
  }
  if (opts.today && starts.length > 0) {
    const windowStart = addDays(opts.today, -(opts.lookback ?? LOOKBACK_DAYS));
    // Only a bleed in the window's opening days can have been cut off. One from before the window means the file
    // reaches further back than the window, so nothing was cut off at all.
    const offset = daysBetween(windowStart, starts[0]!);
    if (offset >= 0 && offset <= TRUNCATION_TOLERANCE_DAYS) starts.shift();
  }
  return starts;
}
