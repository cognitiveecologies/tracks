import { PHASE_LABEL } from '../../shared/cycle.ts';
import type { CycleInfo } from '../../shared/cycle.ts';
import type { Magic } from '../../shared/types.ts';

/** Cycle day and phase as a small tag. Phase colour is a mark beside the words, never the words' colour. */
export function PhaseChip({ cycle }: { cycle: CycleInfo | null }) {
  if (!cycle) return <span className="chip chip-none">cycle unknown</span>;
  return (
    <span className="chip" title={cycle.estimated ? 'Estimated from your recorded period starts' : 'From your recorded period starts'}>
      <i className={`dot phase-${cycle.phase}`} />
      Day {cycle.cycleDay} · {PHASE_LABEL[cycle.phase]}
    </span>
  );
}

export function MagicTag({ magic }: { magic: Magic }) {
  return (
    <span className="magic-tag">
      <i className="swatch" style={{ background: magic.color }} />
      {magic.animal ? `${magic.animal} ` : ''}{magic.name}
    </span>
  );
}

/** The tracks logo: two prints, one stepping after the other. */
export function Prints({ size = 22 }: { size?: number }) {
  const print = (x: number, y: number, r: number) => (
    <g transform={`translate(${x} ${y}) rotate(${r})`}>
      <ellipse cx="0" cy="3.2" rx="3.4" ry="3" />
      <ellipse cx="-3.6" cy="-1.6" rx="1.3" ry="1.7" />
      <ellipse cx="-1.2" cy="-3.6" rx="1.3" ry="1.8" />
      <ellipse cx="1.4" cy="-3.6" rx="1.3" ry="1.8" />
      <ellipse cx="3.8" cy="-1.6" rx="1.3" ry="1.7" />
    </g>
  );
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {print(8, 16, -18)}
      {print(16.5, 8, 14)}
    </svg>
  );
}
