import { describe, expect, it } from 'vitest';
import { cycleStartsFromFlow, parseCycleFile } from './health.ts';

describe('parseCycleFile', () => {
  it('reads ISO dates with a flow word, ignoring a header, blanks and "none"', () => {
    const p = parseCycleFile('date,flow\r\n2026-10-28,Medium\n\n2026-10-29,Heavy\n2026-10-30,None\n2026-10-31, light \n');
    expect(p.days).toEqual(['2026-10-28', '2026-10-29', '2026-10-31']);
    expect(p.unreadable).toBe(0);
  });
  it('accepts a timestamp, slashes and a bare date, and dedupes', () => {
    expect(parseCycleFile('2026-10-28 08:15:00,Light\n2026/10/28,Medium\n2026-10-27').days).toEqual(['2026-10-27', '2026-10-28']);
  });
  it('refuses to guess at locale dates', () => {
    const p = parseCycleFile('5/11/2026,Medium\n5 Nov 2026,Light\n2026-11-05,Heavy');
    expect(p.days).toEqual(['2026-11-05']);
    expect(p.unreadable).toBe(2);
  });
  it('rejects impossible dates', () => {
    const p = parseCycleFile('2026-02-30,Medium\n2026-13-01,Medium');
    expect(p.days).toEqual([]);
    expect(p.unreadable).toBe(2); // no 30 February, no month 13
  });
});

describe('cycleStartsFromFlow', () => {
  const flow = (...ranges: [string, number][]) => ranges.flatMap(([start, n]) => Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)) - 1, Number(start.slice(8, 10)) + i));
    return d.toISOString().slice(0, 10);
  }));

  it('takes the first day of each bleed', () => {
    expect(cycleStartsFromFlow(flow(['2026-08-01', 5], ['2026-08-29', 4], ['2026-09-27', 5]))).toEqual(['2026-08-01', '2026-08-29', '2026-09-27']);
  });
  it('treats a gap in the middle of one period as the same period', () => {
    expect(cycleStartsFromFlow(['2026-10-01', '2026-10-02', '2026-10-05', '2026-10-06'])).toEqual(['2026-10-01']);
  });
  it('drops a first bleed at the very edge of the look-back window', () => {
    // today 2026-11-05, window opens 2026-05-09: a bleed from 05-10 may already have been under way
    const days = flow(['2026-05-10', 3], ['2026-06-07', 5], ['2026-07-05', 5]);
    expect(cycleStartsFromFlow(days, { today: '2026-11-05' })).toEqual(['2026-06-07', '2026-07-05']);
    expect(cycleStartsFromFlow(days)).toEqual(['2026-05-10', '2026-06-07', '2026-07-05']); // no window given: keep it
  });
  it('keeps a first bleed that is clearly inside the window', () => {
    expect(cycleStartsFromFlow(flow(['2026-07-01', 5]), { today: '2026-11-05' })).toEqual(['2026-07-01']);
  });
  it('does not treat a bleed from before the window as cut off', () => {
    // window opens 2026-05-09; a bleed in January means the file reaches further back, so it is complete
    expect(cycleStartsFromFlow(flow(['2026-01-10', 5], ['2026-09-01', 5]), { today: '2026-11-05' })).toEqual(['2026-01-10', '2026-09-01']);
  });
  it('handles no data', () => {
    expect(cycleStartsFromFlow([])).toEqual([]);
  });
});
