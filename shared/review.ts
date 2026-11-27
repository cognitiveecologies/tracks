import { parseClock, spanMinutes, formatClock } from './dates.ts';
import type { DayRecord, Magic, Proposal, ProposalBlock, SaveDay } from './types.ts';

/**
 * The review screen's logic, kept out of React so it can be tested: turning a
 * saved day back into something editable, the edits themselves, spotting gaps
 * in the timeline, and building the one payload that gets saved.
 */

export function blockMinutes(b: { start: string | null; end: string | null; minutes: number }): number {
  return spanMinutes(b.start, b.end) ?? b.minutes;
}

export function formatDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r === 0 ? `${h}h` : `${h}h ${r}m`;
}

/** One reading per magic, in magic order, with blanks for any she hasn't rated. */
export function fillReadings(magics: Magic[], readings: Proposal['readings']): Proposal['readings'] {
  return magics.map((m) => readings.find((r) => r.magicId === m.id) ?? { magicId: m.id, felt: null, suggested: null, reason: '' });
}

/** A saved day, reopened as something she can edit again. */
export function dayToProposal(day: DayRecord, magics: Magic[]): Proposal {
  return {
    date: day.date,
    blocks: day.blocks.map((b) => ({
      key: b.id, start: b.start, end: b.end, minutes: b.minutes, approx: b.approx, label: b.label, note: b.note, domainId: b.domainId,
    })),
    readings: fillReadings(magics, day.readings.map((r) => ({ magicId: r.magicId, felt: r.felt, suggested: r.suggested, reason: r.reason ?? '' }))),
    newSkills: [],
    sightings: day.sightings.map((s) => ({ key: s.id, blockKey: s.blockId, skillId: s.skillId, newSkillKey: null, evidence: s.evidence })),
    notes: null,
  };
}

export function updateBlock(p: Proposal, key: string, patch: Partial<ProposalBlock>): Proposal {
  return {
    ...p,
    blocks: p.blocks.map((b) => {
      if (b.key !== key) return b;
      const next = { ...b, ...patch };
      const span = spanMinutes(next.start, next.end);
      // Once both times are given the length follows them, and it is no longer a guess.
      return span !== null ? { ...next, minutes: span, approx: false } : next;
    }),
  };
}

export function removeBlock(p: Proposal, key: string): Proposal {
  return pruneNewSkills({
    ...p,
    blocks: p.blocks.filter((b) => b.key !== key),
    // What she saw during a stretch she's removed goes with it.
    sightings: p.sightings.filter((s) => s.blockKey !== key),
  });
}

export function addBlock(p: Proposal, key: string): Proposal {
  return { ...p, blocks: [...p.blocks, { key, start: null, end: null, minutes: 30, approx: true, label: '', note: null, domainId: null }] };
}

export function removeSighting(p: Proposal, key: string): Proposal {
  return pruneNewSkills({ ...p, sightings: p.sightings.filter((s) => s.key !== key) });
}

export function renameNewSkill(p: Proposal, newSkillKey: string, name: string): Proposal {
  return { ...p, newSkills: p.newSkills.map((s) => (s.key === newSkillKey ? { ...s, name } : s)) };
}

/** She recognises a proposed skill as one that already exists: point its sightings there. */
export function mergeNewSkill(p: Proposal, newSkillKey: string, intoSkillId: string): Proposal {
  return pruneNewSkills({
    ...p,
    sightings: p.sightings.map((s) => (s.newSkillKey === newSkillKey ? { ...s, skillId: intoSkillId, newSkillKey: null } : s)),
  });
}

export function dropNewSkill(p: Proposal, newSkillKey: string): Proposal {
  return pruneNewSkills({ ...p, sightings: p.sightings.filter((s) => s.newSkillKey !== newSkillKey) });
}

/** A proposed skill with no sightings left has nothing to stand on. */
function pruneNewSkills(p: Proposal): Proposal {
  const used = new Set(p.sightings.map((s) => s.newSkillKey).filter((k): k is string => k !== null));
  return { ...p, newSkills: p.newSkills.filter((s) => used.has(s.key)) };
}

export interface Gap { afterKey: string; from: string; to: string; minutes: number }

/** Stretches of the day nobody accounted for, between two blocks that both have times. Shown, never filled in. */
export function findGaps(blocks: ProposalBlock[], minGap = 30): Gap[] {
  const gaps: Gap[] = [];
  for (let i = 1; i < blocks.length; i += 1) {
    const prev = blocks[i - 1]!;
    const next = blocks[i]!;
    const from = parseClock(prev.end);
    const to = parseClock(next.start);
    if (from === null || to === null) continue;
    const minutes = to - from;
    if (minutes >= minGap && minutes < 12 * 60) gaps.push({ afterKey: prev.key, from: formatClock(from), to: formatClock(to), minutes });
  }
  return gaps;
}

/** Why the day can't be saved yet, in words. Empty means it can. */
export function reviewProblems(p: Proposal): string[] {
  const problems: string[] = [];
  if (p.blocks.some((b) => !b.label.trim())) problems.push('A block has no name — fill it in or remove it.');
  if (p.blocks.some((b) => b.label.trim() && blockMinutes(b) < 1)) problems.push('A block has no length.');
  if (p.newSkills.some((s) => !s.name.trim())) problems.push('A proposed skill has no name.');
  return problems;
}

export function buildSaveDay(transcript: string, p: Proposal): SaveDay {
  const blockKeys = new Set(p.blocks.map((b) => b.key));
  const sightings = p.sightings.filter((s) => (s.skillId || s.newSkillKey) && (s.blockKey === null || blockKeys.has(s.blockKey)));
  const usedNew = new Set(sightings.map((s) => s.newSkillKey).filter((k): k is string => k !== null));
  return {
    transcript,
    blocks: p.blocks.map((b) => ({
      key: b.key, start: b.start, end: b.end, minutes: Math.round(blockMinutes(b)), approx: b.approx,
      label: b.label.trim(), note: b.note?.trim() || null, domainId: b.domainId,
    })),
    readings: p.readings.filter((r) => r.felt !== null).map((r) => ({ magicId: r.magicId, felt: r.felt!, suggested: r.suggested, reason: r.reason.trim() || null })),
    newSkills: p.newSkills.filter((s) => usedNew.has(s.key)).map((s) => ({ key: s.key, magicId: s.magicId, name: s.name.trim(), description: s.description })),
    sightings: sightings.map((s) => ({ blockKey: s.blockKey, skillId: s.skillId, newSkillKey: s.newSkillKey, evidence: s.evidence })),
  };
}
