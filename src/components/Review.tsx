import { Fragment } from 'react';
import { spanMinutes } from '../../shared/dates.ts';
import { addBlock, blockMinutes, dropNewSkill, findGaps, formatDuration, mergeNewSkill, removeBlock, removeSighting, renameNewSkill, updateBlock } from '../../shared/review.ts';
import type { Domain, Magic, Proposal, ProposalSighting, SkillWithStats } from '../../shared/types.ts';
import { MagicTag } from './Bits.tsx';

type Edit = (fn: (p: Proposal) => Proposal) => void;

/**
 * The review screen: what Claude heard, laid out so each part can be corrected.
 * Nothing here saves — it edits the working proposal, and the save bar sends it.
 */
export function Review({ proposal, edit, magics, skills, domains }: { proposal: Proposal; edit: Edit; magics: Magic[]; skills: SkillWithStats[]; domains: Domain[] }) {
  const gaps = findGaps(proposal.blocks);
  const total = proposal.blocks.reduce((sum, b) => sum + blockMinutes(b), 0);
  const blockLabel = (key: string | null) => proposal.blocks.find((b) => b.key === key)?.label || null;

  /** Which magic a sighting belongs to, and the name to show for it. */
  const resolve = (s: ProposalSighting) => {
    if (s.skillId) {
      const skill = skills.find((k) => k.id === s.skillId);
      return skill ? { magicId: skill.magicId, name: skill.name, isNew: false as const } : null;
    }
    const fresh = proposal.newSkills.find((k) => k.key === s.newSkillKey);
    return fresh ? { magicId: fresh.magicId, name: fresh.name, isNew: true as const } : null;
  };
  const chipsFor = (blockKey: string) => proposal.sightings.filter((s) => s.blockKey === blockKey);

  return (
    <div className="review">
      {proposal.notes && <p className="callout" role="note"><strong>Worth noting:</strong> {proposal.notes}</p>}

      <section>
        <div className="section-head">
          <h2>Your day</h2>
          <span className="muted">{proposal.blocks.length} blocks · {formatDuration(total)} accounted for</span>
        </div>
        {proposal.blocks.length === 0 && <p className="muted">No blocks yet. Add what you did, or go back and say more.</p>}
        <ol className="timeline">
          {proposal.blocks.map((b) => {
            const timed = spanMinutes(b.start, b.end) !== null;
            const gap = gaps.find((g) => g.afterKey === b.key);
            return (
              <Fragment key={b.key}>
                <li className="block">
                  <div className="block-row">
                    <span className="times">
                      <input type="time" aria-label="Start" value={b.start ?? ''} onChange={(e) => edit((p) => updateBlock(p, b.key, { start: e.target.value || null }))} />
                      <span aria-hidden="true">–</span>
                      <input type="time" aria-label="End" value={b.end ?? ''} onChange={(e) => edit((p) => updateBlock(p, b.key, { end: e.target.value || null }))} />
                    </span>
                    <input className="label" aria-label="What you were doing" placeholder="What were you doing?" value={b.label} onChange={(e) => edit((p) => updateBlock(p, b.key, { label: e.target.value }))} />
                    <label className="mins">
                      <input type="number" aria-label="Minutes" min={1} max={1440} disabled={timed} value={timed ? blockMinutes(b) : b.minutes} onChange={(e) => edit((p) => updateBlock(p, b.key, { minutes: Math.max(0, Math.round(Number(e.target.value) || 0)), approx: true }))} />
                      <span>min{b.approx && <abbr title="You didn’t give exact times, so this length is a guess." className="approx"> ≈</abbr>}</span>
                    </label>
                    <button type="button" className="btn icon" aria-label={`Remove “${b.label || 'block'}”`} onClick={() => edit((p) => removeBlock(p, b.key))}>×</button>
                  </div>
                  {domains.length > 0 && (
                    <select className="domain-pick" aria-label={`Domain for ${b.label || 'this block'}`} value={b.domainId ?? ''} onChange={(e) => edit((p) => updateBlock(p, b.key, { domainId: e.target.value || null }))}>
                      <option value="">no domain yet</option>
                      {domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  )}
                  {b.note && <p className="block-note muted">{b.note}</p>}
                  {chipsFor(b.key).length > 0 && (
                    <div className="chips">
                      {chipsFor(b.key).map((s) => {
                        const r = resolve(s);
                        const magic = magics.find((m) => m.id === r?.magicId);
                        return r && magic ? (
                          <span key={s.key} className="chip skill-chip" title={s.evidence}>
                            <i className="swatch" style={{ background: magic.color }} />{r.name}{r.isNew && <em> new</em>}
                          </span>
                        ) : null;
                      })}
                    </div>
                  )}
                </li>
                {gap && <li className="gap" aria-label="Gap in the day">{gap.from}–{gap.to} · {formatDuration(gap.minutes)} nothing said</li>}
              </Fragment>
            );
          })}
        </ol>
        <button type="button" className="btn ghost" onClick={() => edit((p) => addBlock(p, crypto.randomUUID()))}>+ Add a block</button>
      </section>

      <section>
        <div className="section-head"><h2>Your magics today</h2></div>
        <p className="muted small">Sliders show how strong each magic felt. Claude’s suggestion is only a starting point — your own sense wins. Leave one unrated if today didn’t say anything about it.</p>
        {magics.map((m) => {
          const reading = proposal.readings.find((r) => r.magicId === m.id)!;
          const mine = proposal.sightings.filter((s) => resolve(s)?.magicId === m.id);
          const setFelt = (felt: number | null) => edit((p) => ({ ...p, readings: p.readings.map((r) => (r.magicId === m.id ? { ...r, felt } : r)) }));
          return (
            <div key={m.id} className="card magic-reading" style={{ borderLeftColor: m.color }}>
              <div className="section-head">
                <MagicTag magic={m} />
                <span className="felt-value">{reading.felt === null ? 'not rated' : reading.felt}</span>
              </div>
              {reading.felt === null ? (
                <button type="button" className="btn ghost" onClick={() => setFelt(5)}>Rate this magic</button>
              ) : (
                <div className="slider-row">
                  <input type="range" min={0} max={10} step={0.5} value={reading.felt} aria-label={`How strong ${m.name} felt, 0 to 10`} style={{ accentColor: m.color }} onChange={(e) => setFelt(Number(e.target.value))} />
                  <button type="button" className="btn ghost small" onClick={() => setFelt(null)}>Clear</button>
                </div>
              )}
              {reading.reason && <p className="muted small">{reading.reason}{reading.suggested !== null && reading.felt !== reading.suggested ? ` (Claude suggested ${reading.suggested}.)` : ''}</p>}

              {mine.length > 0 && <h3>Skills that showed up</h3>}
              <ul className="sightings">
                {mine.map((s) => {
                  const r = resolve(s)!;
                  const fresh = proposal.newSkills.find((k) => k.key === s.newSkillKey);
                  const rivals = skills.filter((k) => k.magicId === m.id);
                  return (
                    <li key={s.key} className="sighting">
                      {fresh ? (
                        <div className="new-skill">
                          <span className="badge">new</span>
                          <input aria-label="Skill name" value={fresh.name} onChange={(e) => edit((p) => renameNewSkill(p, fresh.key, e.target.value))} />
                          {rivals.length > 0 && (
                            <select aria-label="Merge into an existing skill" value="" onChange={(e) => e.target.value && edit((p) => mergeNewSkill(p, fresh.key, e.target.value))}>
                              <option value="">same as…</option>
                              {rivals.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
                            </select>
                          )}
                          <button type="button" className="btn ghost small" onClick={() => edit((p) => dropNewSkill(p, fresh.key))}>Not a skill</button>
                        </div>
                      ) : (
                        <div className="new-skill"><strong>{r.name}</strong></div>
                      )}
                      <q className="evidence">{s.evidence}</q>
                      <div className="sighting-foot muted small">
                        {blockLabel(s.blockKey) ? <>during “{blockLabel(s.blockKey)}”</> : 'sometime in the day'}
                        <button type="button" className="btn link small" onClick={() => edit((p) => removeSighting(p, s.key))}>remove</button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </section>
    </div>
  );
}
