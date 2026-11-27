import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { formatDay } from '../../shared/dates.ts';
import { toLight } from '../../shared/palette.ts';
import type { Magic, MagicInput, SkillWithStats } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useMagics, useRefreshAll } from '../lib/hooks.ts';
import { MagicFields } from '../components/SetupMagics.tsx';

/** The three magics and the skills found inside them. Proposed skills wait here until she recognises them. */
export function FieldGuideView() {
  const { data } = useMagics();
  if (!data) return <p className="muted">Loading…</p>;
  return (
    <div className="guide">
      <header className="page-head">
        <div>
          <h1>Field Guide</h1>
          <p className="muted">Skills turn up as you talk through days. A new one is <em>proposed</em> until you’ve seen it enough to trust it — then confirm it, or fold it into one it duplicates.</p>
        </div>
      </header>
      {data.magics.map((m) => <MagicSection key={m.id} magic={m} skills={data.skills.filter((s) => s.magicId === m.id)} />)}
    </div>
  );
}

function MagicSection({ magic, skills }: { magic: Magic; skills: SkillWithStats[] }) {
  const refresh = useRefreshAll();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<MagicInput>({ name: magic.name, description: magic.description, color: toLight(magic.color), animal: magic.animal });
  const save = useMutation({ mutationFn: () => api.updateMagic(magic.id, draft), onSuccess: () => { setEditing(false); refresh(); } });

  const proposed = skills.filter((s) => s.status === 'proposed');
  const confirmed = skills.filter((s) => s.status === 'confirmed');

  return (
    <section className="card magic-card" style={{ borderLeftColor: magic.color }}>
      <div className="section-head">
        <h2>{magic.animal && <span className="animal-mark" aria-hidden="true">{magic.animal}</span>}{magic.name}</h2>
        {!editing && <button type="button" className="btn ghost small" onClick={() => { setDraft({ name: magic.name, description: magic.description, color: toLight(magic.color), animal: magic.animal }); setEditing(true); }}>Edit</button>}
      </div>
      {editing ? (
        <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <MagicFields value={draft} onChange={setDraft} />
          {save.isError && <p className="error">{(save.error as Error).message}</p>}
          <div className="row">
            <button type="submit" className="btn primary" disabled={!draft.name.trim() || save.isPending}>Save</button>
            <button type="button" className="btn ghost" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        magic.description && <p className="muted">{magic.description}</p>
      )}

      {skills.length === 0 && <p className="muted small">No skills found yet. They’ll appear here as you talk through days.</p>}
      {proposed.length > 0 && <h3>Proposed — keep an eye out</h3>}
      <ul className="skills">{proposed.map((s) => <SkillRow key={s.id} skill={s} siblings={skills} />)}</ul>
      {confirmed.length > 0 && <h3>Confirmed</h3>}
      <ul className="skills">{confirmed.map((s) => <SkillRow key={s.id} skill={s} siblings={skills} />)}</ul>
    </section>
  );
}

function SkillRow({ skill, siblings }: { skill: SkillWithStats; siblings: SkillWithStats[] }) {
  const refresh = useRefreshAll();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(skill.name);
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<unknown>) => { setError(null); fn().then(refresh).catch((e: Error) => setError(e.message)); };

  const others = siblings.filter((k) => k.id !== skill.id);
  const proposed = skill.status === 'proposed';

  return (
    <li className="skill">
      <div className="skill-head">
        {renaming ? (
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { run(() => api.updateSkill(skill.id, { name })); setRenaming(false); } }}>
            <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Skill name" autoFocus />
            <button type="submit" className="btn small">Rename</button>
            <button type="button" className="btn ghost small" onClick={() => { setName(skill.name); setRenaming(false); }}>Cancel</button>
          </form>
        ) : (
          <strong>{skill.name}</strong>
        )}
        <span className="muted small">seen {skill.sightings}× {skill.lastSeen ? `· last ${formatDay(skill.lastSeen, { day: 'numeric', month: 'short' })}` : ''}</span>
      </div>
      {skill.description && <p className="muted small">{skill.description}</p>}
      {skill.lastEvidence && <q className="evidence">{skill.lastEvidence}</q>}
      <div className="row skill-actions">
        {proposed && <button type="button" className="btn small" onClick={() => run(() => api.updateSkill(skill.id, { status: 'confirmed' }))}>Confirm</button>}
        {!renaming && <button type="button" className="btn ghost small" onClick={() => setRenaming(true)}>Rename</button>}
        {others.length > 0 && (
          <select aria-label={`Merge ${skill.name} into…`} value="" onChange={(e) => e.target.value && window.confirm(`Fold “${skill.name}” into “${others.find((k) => k.id === e.target.value)?.name}”? Every sighting moves across.`) && run(() => api.mergeSkill(skill.id, e.target.value))}>
            <option value="">merge into…</option>
            {others.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          </select>
        )}
        {proposed && <button type="button" className="btn ghost small" onClick={() => window.confirm(`Drop “${skill.name}” and its ${skill.sightings} sighting${skill.sightings === 1 ? '' : 's'}?`) && run(() => api.dropSkill(skill.id))}>Drop</button>}
      </div>
      {error && <p className="error small">{error}</p>}
    </li>
  );
}
