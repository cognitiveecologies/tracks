/**
 * The textbook hormone shapes, for orientation beside the user's own data. These are idealised curves drawn from where
 * ovulation falls in a cycle of a given length (about 14 days before the next period) — NOT measurements of anyone.
 * Heights are relative (0–1), each hormone scaled to its own peak, so only the timing is meaningful.
 */

export interface HormonePoint { day: number; estrogen: number; progesterone: number; lh: number }

const bump = (day: number, centre: number, width: number) => Math.exp(-0.5 * ((day - centre) / width) ** 2);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function typicalHormones(cycleLength: number): HormonePoint[] {
  const ovulation = cycleLength - 14;
  return Array.from({ length: cycleLength }, (_, i) => {
    const day = i + 1;
    return {
      day,
      // Rises through the follicular phase to a peak just before ovulation, dips, then a lower second rise mid-luteal.
      estrogen: clamp01(0.1 + 0.8 * bump(day, ovulation - 1, 2.8) + 0.38 * bump(day, ovulation + 7, 3.4)),
      // Low until ovulation, then peaks about a week later.
      progesterone: clamp01(0.03 + 0.97 * bump(day, ovulation + 7, 3.3)),
      // A short, sharp surge a day or so before ovulation.
      lh: clamp01(0.08 + 0.92 * bump(day, ovulation - 0.5, 0.9)),
    };
  });
}
