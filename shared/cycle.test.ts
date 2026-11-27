import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, localDate, spanMinutes, formatClock, parseClock, isDateStr } from './dates.ts';
import { averageCycleLength, cycleInfoFor, cycleLengths, phaseForDay } from './cycle.ts';

describe('dates', () => {
  it('does day arithmetic across month ends and DST', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30'); // EU clocks change
    expect(addDays('2026-10-25', 1)).toBe('2026-10-26');
    expect(daysBetween('2026-10-01', '2026-11-05')).toBe(35);
    expect(daysBetween('2026-11-05', '2026-10-01')).toBe(-35);
  });
  it('formats local dates, not UTC', () => {
    expect(localDate(new Date(2026, 10, 5, 23, 59))).toBe('2026-11-05');
    expect(localDate(new Date(2026, 0, 1, 0, 1))).toBe('2026-01-01');
  });
  it('validates date strings', () => {
    expect(isDateStr('2026-02-29')).toBe(false);
    expect(isDateStr('2028-02-29')).toBe(true);
    expect(isDateStr('nope')).toBe(false);
  });
  it('handles clock times and spans past midnight', () => {
    expect(parseClock('9:05')).toBe(545);
    expect(parseClock('24:00')).toBeNull();
    expect(spanMinutes('09:00', '10:30')).toBe(90);
    expect(spanMinutes('23:30', '00:15')).toBe(45);
    expect(spanMinutes(null, '10:00')).toBeNull();
    expect(formatClock(545)).toBe('09:05');
  });
});

describe('cycle lengths', () => {
  it('ignores gaps that are missed logs, not cycles', () => {
    expect(cycleLengths(['2026-01-01', '2026-01-29', '2026-02-26', '2026-05-30'])).toEqual([28, 28]);
  });
  it('averages recent real cycles and defaults to 28', () => {
    expect(averageCycleLength([])).toBe(28);
    expect(averageCycleLength(['2026-01-01'])).toBe(28);
    expect(averageCycleLength(['2026-01-01', '2026-01-31', '2026-03-03'])).toBe(31); // 30, 31
  });
});

describe('phases', () => {
  it('places phases for a 28-day cycle', () => {
    expect(phaseForDay(1, 28)).toBe('menstrual');
    expect(phaseForDay(5, 28)).toBe('menstrual');
    expect(phaseForDay(6, 28)).toBe('follicular');
    expect(phaseForDay(12, 28)).toBe('follicular');
    expect(phaseForDay(13, 28)).toBe('ovulatory'); // ovulation day 14, window 13-15
    expect(phaseForDay(15, 28)).toBe('ovulatory');
    expect(phaseForDay(16, 28)).toBe('luteal');
    expect(phaseForDay(40, 28)).toBe('luteal');
  });
  it('moves ovulation with the cycle length', () => {
    expect(phaseForDay(17, 35)).toBe('follicular'); // ovulation day 21: window 20-22
    expect(phaseForDay(19, 35)).toBe('follicular');
    expect(phaseForDay(20, 35)).toBe('ovulatory');
    expect(phaseForDay(23, 35)).toBe('luteal');
  });
  it('never lets ovulation collide with a long period on a short cycle', () => {
    // ovulation would be day 5, inside the period, so it is pushed to day 9 (window 8-10)
    expect(phaseForDay(7, 19, 7)).toBe('menstrual');
    expect(phaseForDay(8, 19, 7)).toBe('ovulatory');
    expect(phaseForDay(11, 19, 7)).toBe('luteal');
  });
});

describe('cycleInfoFor', () => {
  const starts = ['2026-09-01', '2026-09-29', '2026-10-28'];
  it('is null before any recorded start', () => {
    expect(cycleInfoFor('2026-08-31', starts)).toBeNull();
    expect(cycleInfoFor('2026-11-05', [])).toBeNull();
  });
  it('uses the actual length for a finished cycle', () => {
    const info = cycleInfoFor('2026-09-10', starts)!;
    expect(info).toMatchObject({ cycleDay: 10, cycleLength: 28, start: '2026-09-01', estimated: false, overdue: false });
    expect(info.phase).toBe('follicular');
  });
  it('estimates from the average for the open cycle', () => {
    const info = cycleInfoFor('2026-11-05', starts)!; // day 9 of the cycle that began 10-28
    expect(info).toMatchObject({ cycleDay: 9, estimated: true, overdue: false });
    expect(info.cycleLength).toBe(28.5 > 28 ? 29 : 28); // gaps 28 and 29 → 28.5 → rounds to 29
  });
  it('flags an open cycle that has run long', () => {
    expect(cycleInfoFor('2026-12-10', starts)!.overdue).toBe(true);
  });
  it('treats a start day as day 1 of the new cycle', () => {
    expect(cycleInfoFor('2026-09-29', starts)).toMatchObject({ cycleDay: 1, phase: 'menstrual', start: '2026-09-29' });
    expect(cycleInfoFor('2026-09-28', starts)).toMatchObject({ cycleDay: 28, start: '2026-09-01' });
  });
});
