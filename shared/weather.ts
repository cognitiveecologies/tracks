import { averageCycleLength, cycleInfoFor, phaseForDay } from './cycle.ts';
import type { Phase } from './cycle.ts';
import type { DateStr } from './dates.ts';

/**
 * "Magic Weather": her days laid over the cycle. Every saved day is placed at its cycle day — stretched or squeezed so
 * that a 26-day and a 31-day cycle line up on one axis of her average length — and the days that land near each other
 * are averaged into a curve per magic. Nothing here knows about the hormone curves; those live beside it in
 * hormones.ts and are drawn on their own panel, never on the same axis as her data.
 */

export interface WeatherDay {
  date: DateStr;
  felt: Record<string, number | null>;
  usedMinutes: Record<string, number>;
  /** Names of the skills seen that day, for the hover. */
  skills: string[];
}

export interface WeatherPoint {
  date: DateStr;
  cycleStart: DateStr;
  cycleDay: number;
  /** Position on the shared axis, 1 … length. */
  x: number;
  phase: Phase;
  /** The open cycle, as opposed to a finished one. */
  current: boolean;
  felt: Record<string, number | null>;
  usedHours: Record<string, number>;
  skills: string[];
}

export interface CurveBin {
  x: number;
  mean: number;
  min: number;
  max: number;
  /** Observations averaged into this bin. */
  n: number;
  /** How many different cycles those came from. */
  cycles: number;
}

export interface PhaseBand { phase: Phase; from: number; to: number }

export interface Weather {
  /** Axis length: her average cycle length. */
  length: number;
  periodLength: number;
  bands: PhaseBand[];
  points: WeatherPoint[];
  curves: { felt: Record<string, CurveBin[]>; used: Record<string, CurveBin[]> };
  cycleCount: number;
  excluded: { noCycle: number; beyondAxis: number };
}

/** Days within this many axis-days of a bin are averaged into it. */
const WINDOW = 1;

export function buildWeather(days: readonly WeatherDay[], starts: readonly DateStr[], magicIds: readonly string[], periodLength: number): Weather {
  const length = averageCycleLength(starts);
  const latest = [...starts].sort().at(-1) ?? null;
  const points: WeatherPoint[] = [];
  const excluded = { noCycle: 0, beyondAxis: 0 };

  for (const day of days) {
    const info = cycleInfoFor(day.date, starts, { periodLength });
    if (!info) { excluded.noCycle += 1; continue; }
    // A finished cycle is rescaled to the average length; the open one is shown as it is, since its end isn't known.
    const x = info.estimated ? info.cycleDay : 1 + ((info.cycleDay - 1) * (length - 1)) / (info.cycleLength - 1);
    if (x > length + 0.5) { excluded.beyondAxis += 1; continue; }
    points.push({
      date: day.date,
      cycleStart: info.start,
      cycleDay: info.cycleDay,
      x,
      phase: info.phase,
      current: info.start === latest,
      felt: day.felt,
      usedHours: Object.fromEntries(magicIds.map((id) => [id, (day.usedMinutes[id] ?? 0) / 60])),
      skills: day.skills,
    });
  }

  const curve = (value: (p: WeatherPoint, id: string) => number | null, id: string): CurveBin[] => {
    const bins: CurveBin[] = [];
    for (let b = 1; b <= length; b += 1) {
      const near = points.filter((p) => Math.abs(p.x - b) <= WINDOW && value(p, id) !== null);
      if (near.length === 0) continue;
      const values = near.map((p) => value(p, id)!);
      bins.push({
        x: b,
        mean: values.reduce((a, v) => a + v, 0) / values.length,
        min: Math.min(...values),
        max: Math.max(...values),
        n: values.length,
        cycles: new Set(near.map((p) => p.cycleStart)).size,
      });
    }
    return bins;
  };

  const bands: PhaseBand[] = [];
  for (let d = 1; d <= length; d += 1) {
    const phase = phaseForDay(d, length, periodLength);
    const last = bands.at(-1);
    if (last && last.phase === phase) last.to = d + 0.5;
    else bands.push({ phase, from: d - 0.5, to: d + 0.5 });
  }

  return {
    length,
    periodLength,
    bands,
    points,
    curves: {
      felt: Object.fromEntries(magicIds.map((id) => [id, curve((p, i) => p.felt[i] ?? null, id)])),
      used: Object.fromEntries(magicIds.map((id) => [id, curve((p, i) => p.usedHours[i] ?? 0, id)])),
    },
    cycleCount: new Set(points.map((p) => p.cycleStart)).size,
    excluded,
  };
}
