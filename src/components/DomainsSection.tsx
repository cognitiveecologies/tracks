import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { DOMAIN_READY_DAYS } from '../../shared/types.ts';
import type { DomainProposal } from '../../shared/types.ts';
import { formatDuration } from '../../shared/review.ts';
import { api } from '../lib/api.ts';
import { useDomains, useRefreshAll } from '../lib/hooks.ts';

/**
 * Life domains: not set up in advance but found in what she's actually done. After a week of saved days Claude groups
 * the activity labels; she keeps, renames, merges or drops each group, and what she keeps is filed back over every
 * past day and used for every future one.
 */
export function DomainsSection() {
  const { data } = useDomains();
  const refresh = useRefreshAll();
  const [draft, setDraft] = useState<DomainProposal[] | null>(null);
  const propose = useMutation({ mutationFn: api.proposeDomains, onSuccess: (p) => setDraft(p) });
  const apply = useMutation({ mutationFn: () => api.applyDomains(draft!.map((d) => ({ name: d.name, labels: d.labels.map((l) => l.label) }))), onSuccess: () => { setDraft(null); refresh(); } });

  if (!data) return null;
  const edit = (i: number, fn: (d: DomainProposal) => DomainProposal) => setDraft((all) => all && all.map((d, j) => (j === i ? fn(d) : d)));
  const merge = (from: number, into: number) => setDraft((all) => all && all.flatMap((d, j) => (j === from ? [] : j === into ? [{ ...d, labels: [...d.labels, ...all[from]!.labels] }] : [d])));

  return (
    <section className="card" id="domains">
      <h2>Life domains</h2>
      <p className="muted">
        Where your hours go, in your own categories. They aren’t set up in advance — after {DOMAIN_READY_DAYS} saved days Claude suggests groupings from what you’ve actually been doing, and you decide.
      </p>

      {data.domains.length > 0 && (
        <ul className="domain-list">
          {data.domains.map((d) => <DomainRow key={d.id} domain={d} />)}
        </ul>
      )}

      {!draft && (
        data.ready ? (
          <div className="row">
            <button type="button" className="btn primary" disabled={propose.isPending} onClick={() => propose.mutate()}>
              {propose.isPending ? 'Looking at your days…' : data.domains.length ? `Sort ${data.unsorted.labels} new ${data.unsorted.labels === 1 ? 'activity' : 'activities'}` : 'Name your domains'}
            </button>
            <span className="muted small">{data.unsorted.blocks} blocks ({formatDuration(data.unsorted.minutes)}) aren’t in a domain yet.</span>
          </div>
        ) : data.unsorted.blocks === 0 && data.savedDays > 0 ? (
          <p className="muted small">Everything you’ve logged is in a domain.</p>
        ) : (
          <p className="muted small">{data.savedDays} of {DOMAIN_READY_DAYS} days saved so far{data.savedDays >= DOMAIN_READY_DAYS ? '' : ' — keep talking through your days and they’ll appear here.'}</p>
        )
      )}
      {propose.isError && <p className="error" role="alert">{(propose.error as Error).message}</p>}

      {draft && (
        <div className="domain-draft">
          <h3>Claude’s suggestion — change anything</h3>
          {draft.length === 0 && <p className="muted">Claude didn’t find a grouping it was confident in. Everything stays unsorted for now.</p>}
          {draft.map((d, i) => (
            <div key={i} className="card inner">
              <div className="row">
                <input aria-label="Domain name" value={d.name} maxLength={40} onChange={(e) => edit(i, (x) => ({ ...x, name: e.target.value }))} />
                {d.existingId && <span className="badge">already yours</span>}
                <span className="muted small">{formatDuration(d.labels.reduce((n, l) => n + l.minutes, 0))}</span>
                {draft.length > 1 && (
                  <select aria-label={`Merge ${d.name} into…`} value="" onChange={(e) => e.target.value && merge(i, Number(e.target.value))}>
                    <option value="">merge into…</option>
                    {draft.map((o, j) => j !== i && <option key={j} value={j}>{o.name}</option>)}
                  </select>
                )}
                <button type="button" className="btn ghost small" onClick={() => setDraft((all) => all && all.filter((_, j) => j !== i))}>Leave unsorted</button>
              </div>
              <ul className="label-list">
                {d.labels.map((l) => <li key={l.label}>{l.label} <span className="muted small">{l.count}× · {formatDuration(l.minutes)}</span></li>)}
              </ul>
            </div>
          ))}
          {apply.isError && <p className="error" role="alert">{(apply.error as Error).message}</p>}
          <div className="row">
            <button type="button" className="btn primary" disabled={apply.isPending || draft.length === 0 || draft.some((d) => !d.name.trim())} onClick={() => apply.mutate()}>
              {apply.isPending ? 'Saving…' : 'Keep these'}
            </button>
            <button type="button" className="btn ghost" onClick={() => setDraft(null)}>Not now</button>
          </div>
        </div>
      )}
    </section>
  );
}

function DomainRow({ domain }: { domain: { id: string; name: string; blocks: number; minutes: number; color: string | null } }) {
  const refresh = useRefreshAll();
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<unknown>) => { setError(null); fn().then(refresh).catch((e: Error) => setError(e.message)); };
  return (
    <li className="domain-row">
      <i className="swatch" style={{ background: domain.color ?? 'var(--line)' }} />
      {name === null ? (
        <>
          <strong>{domain.name}</strong>
          <span className="muted small">{formatDuration(domain.minutes)} · {domain.blocks} blocks</span>
          <span className="spacer" />
          <button type="button" className="btn ghost small" onClick={() => setName(domain.name)}>Rename</button>
          <button type="button" className="btn ghost small" onClick={() => window.confirm(`Remove “${domain.name}”? Its ${domain.blocks} blocks go back to unsorted; nothing is lost.`) && run(() => api.deleteDomain(domain.id))}>Remove</button>
        </>
      ) : (
        <form className="row" onSubmit={(e) => { e.preventDefault(); run(() => api.renameDomain(domain.id, name)); setName(null); }}>
          <input aria-label="Domain name" value={name} maxLength={40} autoFocus onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn small" disabled={!name.trim()}>Save</button>
          <button type="button" className="btn ghost small" onClick={() => setName(null)}>Cancel</button>
        </form>
      )}
      {error && <span className="error small">{error}</span>}
    </li>
  );
}
