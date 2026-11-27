import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { formatDay, isDateStr, localDate } from '../../shared/dates.ts';
import { api } from '../lib/api.ts';
import { useCycles, useHealth, useRefreshAll } from '../lib/hooks.ts';
import { HealthImport } from '../components/HealthImport.tsx';
import { DomainsSection } from '../components/DomainsSection.tsx';

export function SettingsView() {
  const cycles = useCycles();
  const health = useHealth();
  const refresh = useRefreshAll();
  const [date, setDate] = useState(localDate());
  const { hash } = useLocation();
  // A link to /settings#domains lands on the section once it has rendered.
  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }); }, [hash, cycles.data]);
  const add = useMutation({ mutationFn: () => api.addCycleStart(date), onSuccess: refresh });
  const remove = useMutation({ mutationFn: (id: string) => api.removeCycleStart(id), onSuccess: refresh });
  const period = useMutation({ mutationFn: (days: number) => api.setPeriodLength(days), onSuccess: refresh });

  const starts = [...(cycles.data?.starts ?? [])].reverse();

  return (
    <div className="settings">
      <header className="page-head"><div><h1>Settings</h1></div></header>

      <section className="card">
        <h2>Your cycle</h2>
        <p className="muted">
          Tracks places each day in your cycle from the dates your periods began. Add the first day of each one — past ones too,
          because the more cycles it knows, the better it estimates your average length ({cycles.data?.averageLength ?? 28} days now).
        </p>
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (isDateStr(date)) add.mutate(); }}>
          <label>First day of a period <input type="date" value={date} max={localDate()} onChange={(e) => setDate(e.target.value)} /></label>
          <button type="submit" className="btn" disabled={!isDateStr(date) || add.isPending}>Add</button>
        </form>
        {add.isError && <p className="error">{(add.error as Error).message}</p>}
        <ul className="starts">
          {starts.map((s) => (
            <li key={s.id}>
              <span>{formatDay(s.startDate, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</span>
              <span className="muted small">{s.source === 'health' ? 'from Apple Health' : 'added by hand'}</span>
              <button type="button" className="btn ghost small" onClick={() => window.confirm('Remove this period start? Days will be re-placed in your cycle.') && remove.mutate(s.id)}>Remove</button>
            </li>
          ))}
          {starts.length === 0 && <li className="muted">None yet.</li>}
        </ul>
        <label className="inline">Usual length of your period
          <input type="number" min={1} max={14} value={cycles.data?.periodLength ?? 5} onChange={(e) => e.target.value && period.mutate(Number(e.target.value))} /> days
        </label>
        {period.isError && <p className="error">{(period.error as Error).message}</p>}
      </section>

      <HealthImport />

      <DomainsSection />

      <section className="card">
        <h2>Connections</h2>
        <dl className="status">
          <dt>Claude</dt>
          <dd>{health.data?.claude
            ? `Last call ${health.data.claude.result === 'success' ? 'worked' : `failed (${health.data.claude.result})`} · ${health.data.claude.apiKeySource === 'none' ? 'using your Claude subscription' : `credential: ${health.data.claude.credential}`}`
            : 'Not used yet. Reading a day is the first call.'}</dd>
          <dt>Dictation</dt>
          <dd>{health.data?.dictationConfigured ? 'On — the mic button appears at the fire.' : 'Off. Add DEEPGRAM_API_KEY to the .env file and restart to speak your day instead of typing it.'}</dd>
        </dl>
      </section>
    </div>
  );
}
