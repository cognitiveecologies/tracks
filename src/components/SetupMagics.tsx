import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ANIMALS, DEFAULT_MAGIC_COLORS, MAGIC_COUNT } from '../../shared/types.ts';
import { REFERENCE_COLORS } from '../../shared/palette.ts';
import type { MagicInput } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useRefreshAll } from '../lib/hooks.ts';

const blank = (i: number): MagicInput => ({ name: '', description: '', color: DEFAULT_MAGIC_COLORS[i] ?? '#888888', animal: null });

/** Edits one magic's name, description, colour and animal. Used here and in the Field Guide. */
export function MagicFields({ value, onChange }: { value: MagicInput; onChange: (next: MagicInput) => void }) {
  return (
    <div className="magic-fields">
      <label>
        <span>Name</span>
        <input value={value.name} maxLength={60} onChange={(e) => onChange({ ...value, name: e.target.value })} placeholder="What do you call it?" />
      </label>
      <label>
        <span>What is it like? When it’s on, what can you do?</span>
        <textarea rows={3} value={value.description} maxLength={600} onChange={(e) => onChange({ ...value, description: e.target.value })} />
      </label>
      <div className="row">
        <div className="color-field">
          <span>Colour <em className="muted">— these are tuned to stay apart on the chart</em></span>
          <div className="swatches">
            {REFERENCE_COLORS.map((c) => (
              <button key={c.light} type="button" className={`swatch-btn${value.color.toLowerCase() === c.light ? ' on' : ''}`} style={{ background: c.light }}
                aria-label={c.name} aria-pressed={value.color.toLowerCase() === c.light} title={c.name} onClick={() => onChange({ ...value, color: c.light })} />
            ))}
            <input type="color" aria-label="Custom colour" title="Any other colour" value={value.color} onChange={(e) => onChange({ ...value, color: e.target.value })} />
          </div>
        </div>
        <div className="animal-field">
          <span>Whose prints does it leave? <em className="muted">(optional)</em></span>
          <div className="animals">
            {ANIMALS.map((a) => (
              <button key={a} type="button" className={`animal${value.animal === a ? ' on' : ''}`} onClick={() => onChange({ ...value, animal: value.animal === a ? null : a })} aria-pressed={value.animal === a} aria-label={`Animal ${a}`}>{a}</button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function SetupMagics() {
  const [magics, setMagics] = useState<MagicInput[]>(() => Array.from({ length: MAGIC_COUNT }, (_, i) => blank(i)));
  const refresh = useRefreshAll();
  const save = useMutation({ mutationFn: () => api.setupMagics(magics.map((m) => ({ ...m, name: m.name.trim(), description: m.description.trim() }))), onSuccess: refresh });

  const names = magics.map((m) => m.name.trim().toLowerCase());
  const ready = names.every(Boolean) && new Set(names).size === MAGIC_COUNT;

  return (
    <form className="setup" onSubmit={(e) => { e.preventDefault(); if (ready) save.mutate(); }}>
      <h1>Before the first track</h1>
      <p className="lede">
        Name your three magics — the three ways your mind is capable. You don’t need to list their skills: those get
        discovered as you talk through your days. Everything here can be renamed later.
      </p>
      {magics.map((m, i) => (
        <section key={i} className="card magic-card" style={{ borderLeftColor: m.color }}>
          <h2>Magic {i + 1}</h2>
          <MagicFields value={m} onChange={(next) => setMagics((all) => all.map((x, j) => (j === i ? next : x)))} />
        </section>
      ))}
      {!ready && names.some(Boolean) && <p className="muted">Each magic needs its own name.</p>}
      {save.isError && <p className="error">{(save.error as Error).message}</p>}
      <button type="submit" className="btn primary" disabled={!ready || save.isPending}>{save.isPending ? 'Setting out…' : 'Set out'}</button>
    </form>
  );
}
