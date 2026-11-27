import { useMemo, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { PHASE_LABEL } from '../../shared/cycle.ts';
import { formatDay } from '../../shared/dates.ts';
import { typicalHormones } from '../../shared/hormones.ts';
import { forTheme, markerFor } from '../../shared/palette.ts';
import type { MarkerShape, ThemeName } from '../../shared/palette.ts';
import type { Magic } from '../../shared/types.ts';
import type { CurveBin, Weather } from '../../shared/weather.ts';
import { useAppliedTheme } from '../lib/theme.ts';

type Metric = 'felt' | 'used';

const W = 860;
const H = 330;
const M = { left: 46, right: 104, top: 30, bottom: 36 };
const PLOT_W = W - M.left - M.right;
const PLOT_H = H - M.top - M.bottom;

const fmt = (v: number, metric: Metric) => (metric === 'felt' ? `${Math.round(v * 10) / 10}` : `${Math.round(v * 10) / 10}h`);
const niceMax = (v: number) => [1, 2, 3, 4, 6, 8, 10, 12, 16, 24].find((n) => n >= v) ?? Math.ceil(v);

/** Runs of consecutive bins, so a gap in the data breaks the line instead of being bridged with a guess. */
function runs(bins: CurveBin[]): CurveBin[][] {
  const out: CurveBin[][] = [];
  for (const b of bins) {
    const last = out.at(-1);
    if (last && b.x - last.at(-1)!.x <= 1.0001) last.push(b);
    else out.push([b]);
  }
  return out;
}

function Mark({ shape, x, y, r, color, ring = true, opacity = 1 }: { shape: MarkerShape; x: number; y: number; r: number; color: string; ring?: boolean; opacity?: number }) {
  const style = { fill: color, stroke: ring ? 'var(--surface)' : 'none', strokeWidth: ring ? 2 : 0, opacity };
  if (shape === 'square') return <rect x={x - r} y={y - r} width={2 * r} height={2 * r} rx={1} style={style} />;
  if (shape === 'diamond') return <polygon points={`${x},${y - r * 1.3} ${x + r * 1.3},${y} ${x},${y + r * 1.3} ${x - r * 1.3},${y}`} style={style} />;
  return <circle cx={x} cy={y} r={r} style={style} />;
}

/** A short line with the magic's marker on it: the key used in the legend and tooltip. */
function Key({ shape, color }: { shape: MarkerShape; color: string }) {
  return (
    <svg width="26" height="12" viewBox="0 0 26 12" aria-hidden="true" className="key">
      <line x1="0" y1="6" x2="26" y2="6" style={{ stroke: color, strokeWidth: 2, strokeLinecap: 'round' }} />
      <Mark shape={shape} x={13} y={6} r={3.5} color={color} ring={false} />
    </svg>
  );
}

/** Just the marker, to tag a value with the magic it belongs to. */
function Pip({ shape, color }: { shape: MarkerShape; color: string }) {
  return <svg width="10" height="10" viewBox="-5 -5 10 10" aria-hidden="true" className="pip"><Mark shape={shape} x={0} y={0} r={3.4} color={color} ring={false} /></svg>;
}

interface Props { weather: Weather; magics: Magic[] }

export function WeatherChart({ weather, magics }: Props) {
  const theme: ThemeName = useAppliedTheme();
  const [metric, setMetric] = useState<Metric>('felt');
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [hormones, setHormones] = useState(false);
  const [active, setActive] = useState<number | null>(null);

  const L = weather.length;
  const style = useMemo(() => magics.map((m, i) => ({ magic: m, color: forTheme(m.color, theme), shape: markerFor(i) })), [magics, theme]);
  const shown = style.filter((s) => !hidden.has(s.magic.id));

  const value = (p: Weather['points'][number], id: string): number | null => (metric === 'felt' ? p.felt[id] ?? null : p.usedHours[id] ?? 0);
  const curves = metric === 'felt' ? weather.curves.felt : weather.curves.used;

  const yMax = useMemo(() => {
    if (metric === 'felt') return 10;
    const all = weather.points.flatMap((p) => magics.map((m) => p.usedHours[m.id] ?? 0)).concat(Object.values(weather.curves.used).flat().map((b) => b.max));
    return niceMax(Math.max(1, ...all));
  }, [metric, weather, magics]);

  const xAt = (x: number) => M.left + ((x - 0.5) / L) * PLOT_W;
  const yAt = (v: number) => M.top + PLOT_H - (v / yMax) * PLOT_H;
  const yTicks = metric === 'felt' ? [0, 2.5, 5, 7.5, 10] : [0, yMax / 2, yMax];
  const xTicks = [1, ...Array.from({ length: Math.floor(L / 7) }, (_, i) => (i + 1) * 7)].filter((d, i, a) => d <= L && a.indexOf(d) === i);

  // End labels sit at each line's right-hand end — but only when they wouldn't collide, because nudging them apart
  // detaches them from their lines. The legend carries identity either way.
  const ends = shown.map((s) => ({ s, bin: curves[s.magic.id]?.at(-1) })).filter((e): e is { s: (typeof shown)[number]; bin: CurveBin } => !!e.bin);
  const sortedEnds = [...ends].sort((a, b) => yAt(a.bin.mean) - yAt(b.bin.mean));
  const labelsFit = sortedEnds.every((e, i) => i === 0 || yAt(e.bin.mean) - yAt(sortedEnds[i - 1]!.bin.mean) >= 16);

  const hasData = weather.points.length > 0;
  const current = weather.points.filter((p) => p.current);
  const past = weather.points.filter((p) => !p.current);

  const move = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * PLOT_W + M.left;
    setActive(Math.min(L, Math.max(1, Math.round(0.5 + ((x - M.left) / PLOT_W) * L))));
  };
  const key = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); setActive((a) => Math.min(L, (a ?? 0) + 1)); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); setActive((a) => Math.max(1, (a ?? L + 1) - 1)); }
    else if (e.key === 'Escape') setActive(null);
  };

  const phaseAt = (d: number) => weather.bands.find((b) => d >= b.from && d < b.to)?.phase ?? 'luteal';

  return (
    <div className="weather">
      <div className="chart-controls">
        <div className="segmented" role="group" aria-label="What to plot">
          <button type="button" aria-pressed={metric === 'felt'} onClick={() => setMetric('felt')}>How strong it felt</button>
          <button type="button" aria-pressed={metric === 'used'} onClick={() => setMetric('used')}>Time using it</button>
        </div>
        <label className="check"><input type="checkbox" checked={hormones} onChange={(e) => setHormones(e.target.checked)} /> Show typical hormones</label>
      </div>

      <ul className="legend" aria-label="Magics — press to hide or show">
        {style.map((s) => (
          <li key={s.magic.id}>
            <button type="button" aria-pressed={!hidden.has(s.magic.id)} className={hidden.has(s.magic.id) ? 'off' : ''}
              onClick={() => setHidden((h) => { const n = new Set(h); if (n.has(s.magic.id)) n.delete(s.magic.id); else n.add(s.magic.id); return n; })}>
              <Key shape={s.shape} color={s.color} />{s.magic.animal ? `${s.magic.animal} ` : ''}{s.magic.name}
            </button>
          </li>
        ))}
      </ul>

      <div className="chart-wrap">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0} onKeyDown={key} onBlur={() => setActive(null)}
          aria-label={`${metric === 'felt' ? 'How strong each magic felt' : 'Hours spent using each magic'} across your cycle. Use the left and right arrow keys to read each day; a table follows.`}>
          {weather.bands.map((b) => (
            <g key={b.phase}>
              <rect x={xAt(b.from)} y={M.top} width={xAt(b.to) - xAt(b.from)} height={PLOT_H} style={{ fill: `var(--phase-${b.phase})`, opacity: 0.1 }} />
              {xAt(b.to) - xAt(b.from) > 64 && <text x={(xAt(b.from) + xAt(b.to)) / 2} y={M.top - 10} textAnchor="middle" className="axis-text">{PHASE_LABEL[b.phase]}</text>}
            </g>
          ))}

          {yTicks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={W - M.right} y1={yAt(t)} y2={yAt(t)} className="grid" />
              <text x={M.left - 8} y={yAt(t) + 4} textAnchor="end" className="axis-text">{metric === 'felt' ? t : `${Math.round(t * 10) / 10}h`}</text>
            </g>
          ))}
          {xTicks.map((d) => <text key={d} x={xAt(d)} y={H - M.bottom + 18} textAnchor="middle" className="axis-text">{d}</text>)}
          <text x={M.left + PLOT_W / 2} y={H - 4} textAnchor="middle" className="axis-text">Cycle day (stretched to your average {L}-day cycle)</text>

          {/* The spread across cycles, only where two or more cycles contribute. */}
          {shown.map((s) => runs((curves[s.magic.id] ?? []).filter((b) => b.cycles >= 2)).filter((r) => r.length > 1).map((r, i) => (
            <polygon key={`${s.magic.id}-band-${i}`} style={{ fill: s.color, opacity: 0.12 }}
              points={[...r.map((b) => `${xAt(b.x)},${yAt(b.max)}`), ...[...r].reverse().map((b) => `${xAt(b.x)},${yAt(b.min)}`)].join(' ')} />
          )))}

          {shown.map((s) => past.map((p) => {
            const v = value(p, s.magic.id);
            return v === null ? null : <Mark key={`${s.magic.id}-${p.date}`} shape={s.shape} x={xAt(p.x)} y={yAt(v)} r={3} color={s.color} ring={false} opacity={0.45} />;
          }))}

          {shown.map((s) => runs(curves[s.magic.id] ?? []).map((r, i) => (
            <polyline key={`${s.magic.id}-line-${i}`} fill="none" strokeLinejoin="round" strokeLinecap="round"
              style={{ stroke: s.color, strokeWidth: 2 }} points={r.map((b) => `${xAt(b.x)},${yAt(b.mean)}`).join(' ')} />
          )))}

          {shown.map((s) => current.map((p) => {
            const v = value(p, s.magic.id);
            return v === null ? null : <Mark key={`${s.magic.id}-cur-${p.date}`} shape={s.shape} x={xAt(p.x)} y={yAt(v)} r={4.5} color={s.color} />;
          }))}

          {labelsFit && sortedEnds.map((e) => (
            <text key={e.s.magic.id} x={xAt(e.bin.x) + 10} y={yAt(e.bin.mean) + 4} className="end-label">{e.s.magic.name}</text>
          ))}

          {active !== null && <line x1={xAt(active)} x2={xAt(active)} y1={M.top} y2={M.top + PLOT_H} className="crosshair" />}
          <rect x={M.left} y={M.top} width={PLOT_W} height={PLOT_H} fill="transparent" onPointerMove={move} onPointerLeave={() => setActive(null)} />
        </svg>

        {active !== null && (
          <div className="tooltip" style={{ left: `${(xAt(active) / W) * 100}%`, transform: xAt(active) > W * 0.6 ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)' }} role="status">
            <div className="tip-head">Cycle day {active} <span className="muted">· {PHASE_LABEL[phaseAt(active)]}</span></div>
            {shown.map((s) => {
              const bin = (curves[s.magic.id] ?? []).find((b) => b.x === active);
              return (
                <div key={s.magic.id} className="tip-row">
                  <Key shape={s.shape} color={s.color} />
                  <strong>{bin ? fmt(bin.mean, metric) : '—'}</strong>
                  <span className="muted">{s.magic.name}{bin ? ` · ${bin.n} ${bin.n === 1 ? 'day' : 'days'}, ${bin.cycles} ${bin.cycles === 1 ? 'cycle' : 'cycles'}` : ' · no data'}</span>
                </div>
              );
            })}
            {weather.points.filter((p) => Math.round(p.x) === active).map((p) => (
              <div key={p.date} className="tip-day">
                <span className="muted">{formatDay(p.date, { day: 'numeric', month: 'short' })}</span>
                {shown.map((s) => { const v = value(p, s.magic.id); return v === null ? null : <span key={s.magic.id} className="tip-val"><Pip shape={s.shape} color={s.color} />{fmt(v, metric)}</span>; })}
                {p.skills.length > 0 && <div className="muted small">{p.skills.join(', ')}</div>}
              </div>
            ))}
          </div>
        )}
      </div>

      <p className="muted small">
        {hasData
          ? `${weather.points.length} ${weather.points.length === 1 ? 'day' : 'days'} across ${weather.cycleCount} ${weather.cycleCount === 1 ? 'cycle' : 'cycles'}. Lines are averages of nearby days; big dots are this cycle, small ones earlier cycles${weather.cycleCount >= 2 ? '; the shaded band is the spread between cycles' : ''}.`
          : 'No days placed on the chart yet.'}
        {weather.excluded.noCycle > 0 && ` ${weather.excluded.noCycle} ${weather.excluded.noCycle === 1 ? 'day is' : 'days are'} left out because they come before your first recorded period.`}
        {weather.excluded.beyondAxis > 0 && ` ${weather.excluded.beyondAxis} ${weather.excluded.beyondAxis === 1 ? 'day is' : 'days are'} left out because the current cycle has run longer than your average.`}
      </p>

      {hormones && <HormonePanel weather={weather} xAt={xAt} />}

      <details className="how">
        <summary>View as a table</summary>
        <div className="table-scroll">
          <table>
            <caption className="sr-only">Average {metric === 'felt' ? 'felt strength' : 'hours of use'} by cycle day</caption>
            <thead><tr><th scope="col">Cycle day</th>{style.map((s) => <th scope="col" key={s.magic.id}>{s.magic.name}</th>)}</tr></thead>
            <tbody>
              {Array.from({ length: L }, (_, i) => i + 1).map((d) => (
                <tr key={d}>
                  <th scope="row">{d}</th>
                  {style.map((s) => { const bin = (curves[s.magic.id] ?? []).find((b) => b.x === d); return <td key={s.magic.id}>{bin ? <>{fmt(bin.mean, metric)} <span className="muted small">({bin.n})</span></> : '—'}</td>; })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** The textbook curves on their own panel, lined up under the chart. Never on the same axis as her data. */
function HormonePanel({ weather, xAt }: { weather: Weather; xAt: (x: number) => number }): ReactNode {
  const h = typicalHormones(weather.length);
  const HH = 150;
  const top = 12;
  const plot = HH - top - 22;
  const yAt = (v: number) => top + plot - v * plot;
  const series = [
    { key: 'estrogen' as const, label: 'Estrogen', dash: undefined, width: 2 },
    { key: 'progesterone' as const, label: 'Progesterone', dash: '7 4', width: 2 },
    { key: 'lh' as const, label: 'LH', dash: '2 3', width: 2 },
  ];
  const peak = (k: 'estrogen' | 'progesterone' | 'lh') => h.reduce((best, p) => (p[k] > best[k] ? p : best));
  return (
    <figure className="hormones">
      <svg viewBox={`0 0 ${W} ${HH}`} role="img" aria-label="Typical estrogen, progesterone and LH over a cycle of your average length. A textbook illustration, not measured from you.">
        {weather.bands.map((b) => <rect key={b.phase} x={xAt(b.from)} y={top} width={xAt(b.to) - xAt(b.from)} height={plot} style={{ fill: `var(--phase-${b.phase})`, opacity: 0.1 }} />)}
        <line x1={M.left} x2={W - M.right} y1={yAt(0)} y2={yAt(0)} className="grid" />
        {series.map((s) => (
          <g key={s.key}>
            <polyline fill="none" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dash} style={{ stroke: 'var(--text)', strokeWidth: s.width }}
              points={h.map((p) => `${xAt(p.day)},${yAt(p[s.key])}`).join(' ')} />
            <text x={xAt(peak(s.key).day) + (s.key === 'estrogen' ? -8 : 8)} y={yAt(peak(s.key)[s.key]) - 6} textAnchor={s.key === 'estrogen' ? 'end' : 'start'} className="end-label">{s.label}</text>
          </g>
        ))}
      </svg>
      <figcaption className="muted small">Typical shape for a {weather.length}-day cycle — a textbook illustration, not measured from you. Each curve is scaled to its own peak, so only the timing means anything.</figcaption>
    </figure>
  );
}
