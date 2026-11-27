import { Link } from 'react-router-dom';
import { formatDay } from '../../shared/dates.ts';
import { formatDuration } from '../../shared/review.ts';
import { PhaseChip } from '../components/Bits.tsx';
import { useDaySummaries, useMagics } from '../lib/hooks.ts';

/** Saved days, newest first: when, where in the cycle, and felt strength beside time spent per magic. */
export function TrailView() {
  const days = useDaySummaries();
  const magics = useMagics();
  const list = magics.data?.magics ?? [];

  return (
    <div className="trail">
      <header className="page-head">
        <div><h1>Trail</h1><p className="muted">Every day you’ve walked, newest first.</p></div>
      </header>
      {days.isLoading && <p className="muted">Loading…</p>}
      {days.data?.length === 0 && (
        <p className="muted">No days yet. <Link to="/fire">Talk through your first one</Link> and it will appear here.</p>
      )}
      <ul className="day-list">
        {days.data?.map((d) => (
          <li key={d.date}>
            <Link to={`/fire/${d.date}`} className="card day-card">
              <div className="day-head">
                <strong>{formatDay(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}</strong>
                <PhaseChip cycle={d.cycle} />
                <span className="muted small">{d.blockCount} blocks · {formatDuration(d.trackedMinutes)}</span>
              </div>
              <div className="day-magics">
                {list.map((m) => {
                  const entry = d.magics.find((x) => x.magicId === m.id);
                  const felt = entry?.felt ?? null;
                  return (
                    <div key={m.id} className="meter" title={`${m.name}: ${felt === null ? 'not rated' : `felt ${felt}/10`}`}>
                      <span className="meter-name"><i className="swatch" style={{ background: m.color }} />{m.name}</span>
                      <span className="meter-track"><i style={{ width: felt === null ? 0 : `${felt * 10}%`, background: m.color }} /></span>
                      <span className="meter-value small">
                        {felt === null ? 'not rated' : `${felt}/10`}
                        <span className="muted"> · {entry && entry.usedMinutes > 0 ? `${formatDuration(entry.usedMinutes)} used` : 'no time tied'}</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
