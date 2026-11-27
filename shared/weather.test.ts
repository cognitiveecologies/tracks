import { describe, expect, it } from 'vitest';
import { buildWeather } from './weather.ts';
import type { WeatherDay } from './weather.ts';
import { typicalHormones } from './hormones.ts';
import { forTheme, markerFor, REFERENCE_COLORS } from './palette.ts';

const day = (date: string, felt: number | null, usedMinutes = 0, skills: string[] = []): WeatherDay => ({ date, felt: { a: felt }, usedMinutes: { a: usedMinutes }, skills });
const starts = ['2026-08-01', '2026-08-29', '2026-09-26', '2026-10-24']; // three 28-day cycles, one open

describe('placing days on the cycle', () => {
  it('puts a day at its cycle day and flags the open cycle', () => {
    const w = buildWeather([day('2026-10-24', 5), day('2026-11-05', 7)], starts, ['a'], 5);
    expect(w.length).toBe(28);
    expect(w.points.map((p) => [p.cycleDay, p.x, p.current])).toEqual([[1, 1, true], [13, 13, true]]);
    expect(w.points[1]!.phase).toBe('ovulatory');
    expect(w.cycleCount).toBe(1);
  });

  it('squeezes a longer finished cycle onto the average-length axis', () => {
    // 28-day average comes from two 28s and a 35: (28+28+35)/3 ≈ 30
    const uneven = ['2026-01-01', '2026-01-29', '2026-02-26', '2026-04-02'];
    const w = buildWeather([day('2026-04-01', 5)], uneven, ['a'], 5); // last day (35) of the 35-day cycle
    expect(w.length).toBe(30);
    expect(w.points[0]!.cycleDay).toBe(35);
    expect(w.points[0]!.x).toBeCloseTo(30, 5); // the end of one cycle is the end of the axis
  });

  it('leaves out days it cannot place, and says how many', () => {
    const w = buildWeather([day('2026-07-15', 5), day('2026-12-30', 5), day('2026-11-05', 5)], starts, ['a'], 5);
    expect(w.points).toHaveLength(1);
    expect(w.excluded).toEqual({ noCycle: 1, beyondAxis: 1 });
  });
});

describe('the curves', () => {
  it('averages nearby days across cycles, keeping the spread and how many cycles contributed', () => {
    const days = [day('2026-08-14', 4), day('2026-09-11', 8), day('2026-11-05', 6)]; // all cycle day 14... 14, 14, 13
    const w = buildWeather(days, starts, ['a'], 5);
    const bin = w.curves.felt.a!.find((b) => b.x === 14)!;
    expect(bin).toMatchObject({ n: 3, cycles: 3, min: 4, max: 8 });
    expect(bin.mean).toBeCloseTo(6, 5);
  });
  it('skips unrated days in the felt curve but counts them as no time in the used curve', () => {
    const w = buildWeather([day('2026-11-05', null, 90)], starts, ['a'], 5);
    expect(w.curves.felt.a).toEqual([]);
    expect(w.curves.used.a!.find((b) => b.x === 13)!.mean).toBeCloseTo(1.5, 5);
  });
  it('has no bins where there is no data', () => {
    const w = buildWeather([day('2026-11-05', 6)], starts, ['a'], 5);
    expect(w.curves.felt.a!.map((b) => b.x)).toEqual([12, 13, 14]); // the day, smoothed ±1
  });
  it('lays the phase bands edge to edge across the axis', () => {
    const w = buildWeather([], starts, ['a'], 5);
    expect(w.bands.map((b) => b.phase)).toEqual(['menstrual', 'follicular', 'ovulatory', 'luteal']);
    expect(w.bands[0]!.from).toBe(0.5);
    expect(w.bands.at(-1)!.to).toBe(28.5);
    for (let i = 1; i < w.bands.length; i += 1) expect(w.bands[i]!.from).toBe(w.bands[i - 1]!.to);
  });
});

describe('typical hormones', () => {
  const h = typicalHormones(28);
  const peak = (k: 'estrogen' | 'progesterone' | 'lh') => h.reduce((best, p) => (p[k] > best[k] ? p : best)).day;
  it('puts the LH surge just before ovulation, estrogen before it, progesterone a week after', () => {
    expect(h).toHaveLength(28);
    expect(peak('lh')).toBe(13); // ovulation is day 14
    expect(peak('estrogen')).toBe(13);
    expect(peak('progesterone')).toBe(21);
    expect(h.every((p) => [p.estrogen, p.progesterone, p.lh].every((v) => v >= 0 && v <= 1))).toBe(true);
  });
  it('moves with the cycle length', () => {
    const long = typicalHormones(35);
    expect(long.reduce((b, p) => (p.lh > b.lh ? p : b)).day).toBe(20);
  });
});

describe('colours', () => {
  it('swaps a reference hue for its dark step only on a dark theme', () => {
    const blue = REFERENCE_COLORS[0];
    expect(forTheme(blue.light, 'light')).toBe(blue.light);
    expect(forTheme(blue.light.toUpperCase(), 'dark')).toBe(blue.dark);
    expect(forTheme('#123456', 'dark')).toBe('#123456'); // a custom colour is used as chosen
  });
  it('gives each of the first three magics its own shape', () => {
    expect(new Set([0, 1, 2].map(markerFor)).size).toBe(3);
    expect(markerFor(3)).toBe(markerFor(0));
  });
});
