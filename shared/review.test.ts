import { describe, expect, it } from 'vitest';
import {
  addBlock, blockMinutes, buildSaveDay, dayToProposal, dropNewSkill, fillReadings, findGaps, formatDuration,
  mergeNewSkill, removeBlock, removeSighting, renameNewSkill, reviewProblems, updateBlock,
} from './review.ts';
import type { DayRecord, Magic, Proposal } from './types.ts';

const magics: Magic[] = [
  { id: 'm1', name: 'A', description: '', color: '#111111', animal: null, sortOrder: 0 },
  { id: 'm2', name: 'B', description: '', color: '#222222', animal: null, sortOrder: 1 },
];

function proposal(): Proposal {
  return {
    date: '2026-11-05',
    blocks: [
      { key: 'b1', start: '09:00', end: '10:00', minutes: 60, approx: false, label: 'Writing', note: null, domainId: null },
      { key: 'b2', start: '11:00', end: '11:30', minutes: 30, approx: false, label: 'Call', note: null, domainId: null },
      { key: 'b3', start: null, end: null, minutes: 45, approx: true, label: 'Walk', note: null, domainId: null },
    ],
    readings: [{ magicId: 'm1', felt: 7, suggested: 7, reason: 'good' }, { magicId: 'm2', felt: null, suggested: null, reason: '' }],
    newSkills: [{ key: 'n1', magicId: 'm1', name: 'New thing', description: '' }, { key: 'n2', magicId: 'm2', name: 'Other thing', description: '' }],
    sightings: [
      { key: 's1', blockKey: 'b1', skillId: null, newSkillKey: 'n1', evidence: 'e1' },
      { key: 's2', blockKey: 'b2', skillId: null, newSkillKey: 'n1', evidence: 'e2' },
      { key: 's3', blockKey: 'b3', skillId: 'old', newSkillKey: null, evidence: 'e3' },
      { key: 's4', blockKey: null, skillId: null, newSkillKey: 'n2', evidence: 'e4' },
    ],
    notes: null,
  };
}

describe('durations and gaps', () => {
  it('formats lengths', () => {
    expect(formatDuration(0)).toBe('0m');
    expect(formatDuration(45)).toBe('45m');
    expect(formatDuration(120)).toBe('2h');
    expect(formatDuration(135)).toBe('2h 15m');
  });
  it('finds gaps only between two timed blocks', () => {
    expect(findGaps(proposal().blocks)).toEqual([{ afterKey: 'b1', from: '10:00', to: '11:00', minutes: 60 }]);
    const tight = proposal().blocks.slice(0, 1).concat({ ...proposal().blocks[1]!, start: '10:10' });
    expect(findGaps(tight)).toEqual([]); // under the threshold
  });
});

describe('editing', () => {
  it('lets times override the length once both are given', () => {
    const p = updateBlock(proposal(), 'b3', { start: '14:00', end: '15:15' });
    expect(p.blocks[2]).toMatchObject({ minutes: 75, approx: false });
    const q = updateBlock(proposal(), 'b3', { minutes: 20 });
    expect(q.blocks[2]).toMatchObject({ minutes: 20, approx: true });
    expect(blockMinutes({ start: '23:30', end: '00:15', minutes: 1 })).toBe(45);
  });
  it('removes a block together with what was seen during it, and strands no proposed skill', () => {
    const p = removeBlock(proposal(), 'b1');
    expect(p.blocks.map((b) => b.key)).toEqual(['b2', 'b3']);
    expect(p.sightings.map((s) => s.key)).toEqual(['s2', 's3', 's4']);
    const q = removeBlock(p, 'b2');
    expect(q.newSkills.map((s) => s.key)).toEqual(['n2']); // n1 lost its last sighting
  });
  it('drops, merges and renames proposed skills', () => {
    expect(dropNewSkill(proposal(), 'n1').sightings.map((s) => s.key)).toEqual(['s3', 's4']);
    const merged = mergeNewSkill(proposal(), 'n1', 'existing');
    expect(merged.newSkills.map((s) => s.key)).toEqual(['n2']);
    expect(merged.sightings.filter((s) => s.skillId === 'existing')).toHaveLength(2);
    expect(renameNewSkill(proposal(), 'n2', 'Renamed').newSkills[1]!.name).toBe('Renamed');
    expect(removeSighting(proposal(), 's4').newSkills.map((s) => s.key)).toEqual(['n1']);
  });
  it('adds an empty approximate block', () => {
    const p = addBlock(proposal(), 'new');
    expect(p.blocks.at(-1)).toMatchObject({ key: 'new', label: '', approx: true });
    expect(reviewProblems(p)).toContain('A block has no name — fill it in or remove it.');
    expect(reviewProblems(proposal())).toEqual([]);
  });
});

describe('building the save', () => {
  it('sends only what stands: rated readings, used new skills, sightings on blocks that still exist', () => {
    const p = removeSighting(proposal(), 's4');
    const out = buildSaveDay('words', { ...p, newSkills: [...p.newSkills, { key: 'unused', magicId: 'm1', name: 'Unused', description: '' }] });
    expect(out.readings).toEqual([{ magicId: 'm1', felt: 7, suggested: 7, reason: 'good' }]);
    expect(out.newSkills.map((s) => s.key)).toEqual(['n1']);
    expect(out.sightings).toHaveLength(3);
    expect(out.blocks[0]).toMatchObject({ key: 'b1', minutes: 60 });
    expect(out.transcript).toBe('words');
  });
  it('reopens a saved day as an editable proposal with a reading slot per magic', () => {
    const day: DayRecord = {
      date: '2026-11-05', transcript: 't', status: 'saved', cycle: null,
      blocks: [{ id: 'blk', date: '2026-11-05', start: '09:00', end: '10:00', minutes: 60, approx: false, label: 'X', note: null, domainId: null, sortOrder: 0 }],
      readings: [{ date: '2026-11-05', magicId: 'm2', felt: 4, suggested: 5, reason: 'r' }],
      sightings: [{ id: 'sg', date: '2026-11-05', skillId: 'sk', blockId: 'blk', evidence: 'ev' }],
    };
    const p = dayToProposal(day, magics);
    expect(p.readings.map((r) => [r.magicId, r.felt])).toEqual([['m1', null], ['m2', 4]]);
    expect(p.sightings[0]).toMatchObject({ blockKey: 'blk', skillId: 'sk', newSkillKey: null });
    expect(fillReadings(magics, []).every((r) => r.felt === null)).toBe(true);
  });
});
