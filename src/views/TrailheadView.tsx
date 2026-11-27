import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { PHASE_LABEL, phaseForDay } from '../../shared/cycle.ts';
import type { CycleInfo } from '../../shared/cycle.ts';
import { addDays, formatDay, localDate } from '../../shared/dates.ts';
import { formatDuration } from '../../shared/review.ts';
import type { DaySummary, Magic } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useCycles, useDay, useDaySummaries, useDomains, useMagics, useRefreshAll } from '../lib/hooks.ts';

export function TrailheadView() {
  const today = localDate();
  const magics = useMagics();
  const cycles = useCycles();
  const day = useDay(today);
  const summaries = useDaySummaries();
  const domains = useDomains();
  const refresh = useRefreshAll();
  const startToday = useMutation({ mutationFn: () => api.addCycleStart(today), onSuccess: refresh });

  const proposed = magics.data?.skills.filter((s) => s.status === 'proposed').length ?? 0;
  const status = day.data?.status;

  return (
    <div className="trailhead">
      <header className="page-head">
        <div>
          <h1>Trailhead</h1>
          <p className="muted">{formatDay(today, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</p>
        </div>
      </header>

      <div className="grid">
        <section className="card">
          <h2>Where you are in the month</h2>
          {cycles.data?.today ? (
            <>
              <p className="big">Day {cycles.data.today.cycleDay} <span className="muted">· {PHASE_LABEL[cycles.data.today.phase]}</span></p>
              <CycleStrip cycle={cycles.data.today} periodLength={cycles.data.periodLength} />
              <p className="muted small">
                {cycles.data.today.overdue
                  ? 'This cycle has run past its usual length — has a new period started?'
                  : `An estimate from your recorded period starts, on a ${cycles.data.today.cycleLength}-day cycle.`}
              </p>
            </>
          ) : (
            <p className="muted">No period start recorded yet. Add one in Settings, or mark today below, so days can be placed in your cycle.</p>
          )}
          <div className="row">
            <button type="button" className="btn ghost" disabled={startToday.isPending || cycles.data?.starts.some((s) => s.startDate === today)} onClick={() => startToday.mutate()}>
              {cycles.data?.starts.some((s) => s.startDate === today) ? 'Period started today ✓' : 'Period started today'}
            </button>
            <Link to="/settings" className="btn link">Edit starts</Link>
          </div>
        </section>

        <section className="card">
          <h2>Tonight</h2>
          {status === 'saved' ? (
            <>
              <p>Today is on the trail. <span className="muted">You can still change it.</span></p>
              <Link to="/fire" className="btn">Open today</Link>
            </>
          ) : status === 'draft' ? (
            <>
              <p>You’ve started telling today — your words are kept.</p>
              <Link to="/fire" className="btn primary">Carry on at the fire</Link>
            </>
          ) : (
            <>
              <p className="muted">When the day’s done, sit down and talk it through.</p>
              <Link to="/fire" className="btn primary">Sit at the fire</Link>
            </>
          )}
          {domains.data?.ready && (domains.data.domains.length === 0 || domains.data.unsorted.blocks >= 5) && (
            <p className="small"><Link to="/settings#domains">{domains.data.domains.length === 0 ? `You’ve walked ${domains.data.savedDays} days — time to name your domains →` : `${domains.data.unsorted.blocks} blocks aren’t in a domain yet →`}</Link></p>
          )}
          {proposed > 0 && (
            <p className="small"><Link to="/guide">{proposed} new {proposed === 1 ? 'skill is' : 'skills are'} waiting in the Field Guide →</Link></p>
          )}
        </section>
      </div>

      <section className="card">
        <h2>The last week</h2>
        {summaries.isLoading ? <p className="muted">Loading…</p> : <WeekStrip magics={magics.data?.magics ?? []} days={summaries.data ?? []} />}
      </section>
    </div>
  );
}

/** One cell per cycle day, coloured by phase, with today marked. */
function CycleStrip({ cycle, periodLength }: { cycle: CycleInfo; periodLength: number }) {
  const length = Math.max(cycle.cycleLength, cycle.cycleDay);
  return (
    <div className="cycle-strip" role="img" aria-label={`Day ${cycle.cycleDay} of about ${cycle.cycleLength}, ${PHASE_LABEL[cycle.phase]} phase`}>
      {Array.from({ length }, (_, i) => i + 1).map((d) => (
        <i key={d} className={`cell phase-${phaseForDay(d, cycle.cycleLength, periodLength)}${d === cycle.cycleDay ? ' today' : ''}${d > cycle.cycleLength ? ' beyond' : ''}`} title={`Day ${d}`} />
      ))}
    </div>
  );
}

/** Felt strength per magic for the last seven calendar days. Days not yet walked stay empty rather than being squeezed out. */
function WeekStrip({ magics, days }: { magics: Magic[]; days: DaySummary[] }) {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(localDate(), i - 6));
  const byDate = new Map(days.map((d) => [d.date, d]));
  if (!dates.some((d) => byDate.has(d))) return <p className="muted">Nothing on the trail this week yet. Talk through a day and it will show up here.</p>;
  return (
    <div className="week">
      {magics.map((m) => (
        <div key={m.id} className="week-row">
          <span className="week-name"><i className="swatch" style={{ background: m.color }} />{m.animal ? `${m.animal} ` : ''}{m.name}</span>
          <div className="week-bars">
            {dates.map((date) => {
              const entry = byDate.get(date)?.magics.find((x) => x.magicId === m.id);
              const felt = entry?.felt ?? null;
              const label = formatDay(date, { weekday: 'short', day: 'numeric', month: 'short' });
              return (
                <span key={date} className="week-bar" title={`${label}: ${!byDate.has(date) ? 'not walked' : felt === null ? 'not rated' : `felt ${felt}/10`}${entry && entry.usedMinutes ? ` · ${formatDuration(entry.usedMinutes)} used` : ''}`}>
                  <i style={{ height: felt === null ? 0 : `${Math.max(6, felt * 10)}%`, background: m.color }} />
                </span>
              );
            })}
          </div>
        </div>
      ))}
      <div className="week-row">
        <span className="week-name muted small" />
        <div className="week-bars labels">{dates.map((d) => <span key={d} className="muted small">{formatDay(d, { weekday: 'narrow' })}</span>)}</div>
      </div>
    </div>
  );
}
