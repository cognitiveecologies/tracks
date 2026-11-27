import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, getDb, openDb } from './db.ts';
import { ValidationError } from './util.ts';
import { deleteProposedSkill, listMagics, listSkills, mergeSkill, setupMagics, updateSkill } from './store/magics.ts';
import { addCycleStart } from './store/cycles.ts';
import { deleteDay, getDay, listDaySummaries, saveDay, saveTranscript, usedMinutes } from './store/days.ts';
import type { SaveDay } from '../shared/types.ts';

const three = [
  { name: 'Weaving', description: 'Seeing patterns', color: '#7aa874', animal: null },
  { name: 'Tending', description: 'Holding people', color: '#d49a4a', animal: null },
  { name: 'Wayfinding', description: 'Finding routes', color: '#8d7fd1', animal: null },
];

function day(over: Partial<SaveDay> = {}): SaveDay {
  return { transcript: 'a day', blocks: [], readings: [], newSkills: [], sightings: [], ...over };
}

beforeEach(() => { openDb(':memory:'); });
afterEach(() => { closeDb(); });

describe('magics', () => {
  it('sets up exactly three, once', () => {
    expect(() => setupMagics(three.slice(0, 2))).toThrow(ValidationError);
    expect(() => setupMagics([three[0]!, three[0]!, three[1]!])).toThrow(/own name/);
    const magics = setupMagics(three);
    expect(magics.map((m) => m.name)).toEqual(['Weaving', 'Tending', 'Wayfinding']);
    expect(() => setupMagics(three)).toThrow(/already set up/);
  });
});

describe('saving a day', () => {
  it('writes blocks, readings, new skills and sightings together, and computes cycle info on read', () => {
    const [weaving, tending] = setupMagics(three);
    addCycleStart('2026-11-01');
    const saved = saveDay('2026-11-05', day({
      blocks: [
        { key: 'a', start: '09:00', end: '11:30', minutes: 999, approx: false, label: 'Report writing', note: null, domainId: null },
        { key: 'b', start: null, end: null, minutes: 45, approx: false, label: 'Call with a friend', note: null, domainId: null },
      ],
      readings: [
        { magicId: weaving!.id, felt: 7.5, suggested: 7, reason: 'said ideas were clicking' },
        { magicId: tending!.id, felt: 3, suggested: null, reason: null },
      ],
      newSkills: [{ key: 'n1', magicId: weaving!.id, name: 'Spotting structure', description: 'Seeing the shape under a mess' }],
      sightings: [{ blockKey: 'a', skillId: null, newSkillKey: 'n1', evidence: 'the argument just fell into three parts' }],
    }));

    expect(saved.status).toBe('saved');
    expect(saved.cycle).toMatchObject({ cycleDay: 5, phase: 'menstrual' });
    // Times win over the client's minutes; a block with no times is marked approximate.
    expect(saved.blocks.map((b) => [b.label, b.minutes, b.approx])).toEqual([['Report writing', 150, false], ['Call with a friend', 45, true]]);
    expect(saved.readings.find((r) => r.magicId === weaving!.id)).toMatchObject({ felt: 7.5, suggested: 7 });
    const skills = listSkills();
    expect(skills).toHaveLength(1);
    expect(skills[0]).toMatchObject({ name: 'Spotting structure', status: 'proposed', firstSeen: '2026-11-05', sightings: 1 });
  });

  it('replaces the day on a second save and tidies skills only that evening proposed', () => {
    const [weaving] = setupMagics(three);
    const first = day({
      blocks: [{ key: 'a', start: '09:00', end: '10:00', minutes: 60, approx: false, label: 'Reading', note: null, domainId: null }],
      newSkills: [{ key: 'n1', magicId: weaving!.id, name: 'Deep reading', description: '' }],
      sightings: [{ blockKey: 'a', skillId: null, newSkillKey: 'n1', evidence: 'lost in it' }],
    });
    saveDay('2026-11-05', first);
    expect(listSkills()).toHaveLength(1);

    // Re-review: she drops the proposed skill and rewrites the block.
    saveDay('2026-11-05', day({
      blocks: [{ key: 'z', start: '09:00', end: '09:30', minutes: 30, approx: false, label: 'Skimming', note: null, domainId: null }],
    }));
    const again = getDay('2026-11-05')!;
    expect(again.blocks).toHaveLength(1);
    expect(again.blocks[0]!.label).toBe('Skimming');
    expect(again.sightings).toHaveLength(0);
    expect(listSkills()).toHaveLength(0);
  });

  it('keeps a skill that has other days of evidence when one day lets go of it', () => {
    const [weaving] = setupMagics(three);
    saveDay('2026-11-04', day({
      blocks: [{ key: 'a', start: '09:00', end: '10:00', minutes: 60, approx: false, label: 'Reading', note: null, domainId: null }],
      newSkills: [{ key: 'n1', magicId: weaving!.id, name: 'Deep reading', description: '' }],
      sightings: [{ blockKey: 'a', skillId: null, newSkillKey: 'n1', evidence: 'x' }],
    }));
    const skillId = listSkills()[0]!.id;
    saveDay('2026-11-05', day({
      blocks: [{ key: 'b', start: '09:00', end: '10:00', minutes: 60, approx: false, label: 'Reading', note: null, domainId: null }],
      sightings: [{ blockKey: 'b', skillId, newSkillKey: null, evidence: 'y' }],
    }));
    saveDay('2026-11-05', day()); // second day lets go of it
    expect(listSkills()).toHaveLength(1);
    expect(listSkills()[0]!.sightings).toBe(1);
  });

  it('rejects bad references without half-writing', () => {
    setupMagics(three);
    expect(() => saveDay('2026-11-05', day({
      blocks: [{ key: 'a', start: null, end: null, minutes: 10, approx: true, label: 'x', note: null, domainId: null }],
      sightings: [{ blockKey: 'gone', skillId: null, newSkillKey: null, evidence: 'e' }, { blockKey: 'a', skillId: 'nope', newSkillKey: null, evidence: 'e' }],
    }))).toThrow(ValidationError);
    expect(getDay('2026-11-05')).toBeNull();
    expect(() => saveDay('2026-11-05', day({ blocks: [{ key: 'a', start: null, end: null, minutes: 10, approx: true, label: '  ', note: null, domainId: null }] }))).toThrow(/needs a name/);
    expect(() => saveDay('2026-02-30', day())).toThrow(/not a date/);
  });

  it('keeps a draft transcript and never downgrades a saved day', () => {
    setupMagics(three);
    saveTranscript('2026-11-05', 'first words');
    expect(getDay('2026-11-05')).toMatchObject({ status: 'draft', transcript: 'first words' });
    saveDay('2026-11-05', day({ transcript: 'final words' }));
    saveTranscript('2026-11-05', 'edited later');
    expect(getDay('2026-11-05')).toMatchObject({ status: 'saved', transcript: 'edited later' });
  });
});

describe('skills', () => {
  function seed() {
    const [weaving, tending] = setupMagics(three);
    saveDay('2026-11-04', day({
      blocks: [{ key: 'a', start: '09:00', end: '10:00', minutes: 60, approx: false, label: 'A', note: null, domainId: null }],
      newSkills: [{ key: 'n1', magicId: weaving!.id, name: 'Spotting structure', description: '' }, { key: 'n2', magicId: weaving!.id, name: 'Seeing shape', description: '' }],
      sightings: [
        { blockKey: 'a', skillId: null, newSkillKey: 'n1', evidence: 'one' },
        { blockKey: 'a', skillId: null, newSkillKey: 'n2', evidence: 'two' },
      ],
    }));
    return { weaving: weaving!, tending: tending!, ids: listSkills().map((s) => s.id) };
  }

  it('merges within a magic, moving sightings and hiding the old name', () => {
    const { ids } = seed();
    const [keep, fold] = ids as [string, string];
    mergeSkill(fold, keep);
    const listed = listSkills();
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id: keep, sightings: 2 });
    expect(() => mergeSkill(keep, fold)).toThrow(/still in the guide/);
  });

  it('refuses to merge across magics, and to drop a confirmed skill', () => {
    const { tending, ids } = seed();
    const other = getDb().prepare('SELECT id FROM skill LIMIT 1').get() as { id: string };
    getDb().prepare("INSERT INTO skill (id, magic_id, name, description, status, first_seen, created_at) VALUES ('t1', ?, 'T', '', 'proposed', '2026-11-04', 'x')").run(tending.id);
    expect(() => mergeSkill(other.id, 't1')).toThrow(/within one magic/);
    updateSkill(ids[0]!, { status: 'confirmed' });
    expect(() => deleteProposedSkill(ids[0]!)).toThrow(/Only a proposed skill/);
    deleteProposedSkill(ids[1]!);
    expect(listSkills().map((s) => s.id)).not.toContain(ids[1]);
  });

  it('follows a merge made after the review opened', () => {
    const { ids } = seed();
    const [keep, fold] = ids as [string, string];
    mergeSkill(fold, keep);
    saveDay('2026-11-06', day({
      blocks: [{ key: 'b', start: '09:00', end: '10:00', minutes: 60, approx: false, label: 'B', note: null, domainId: null }],
      sightings: [{ blockKey: 'b', skillId: fold, newSkillKey: null, evidence: 'late' }],
    }));
    expect(listSkills().find((s) => s.id === keep)!.sightings).toBe(3);
  });
});

describe('time used per magic', () => {
  it('counts a block once per magic however many of its skills showed up', () => {
    const [weaving, tending] = setupMagics(three);
    saveDay('2026-11-05', day({
      blocks: [
        { key: 'a', start: '09:00', end: '11:00', minutes: 120, approx: false, label: 'Long block', note: null, domainId: null },
        { key: 'b', start: '12:00', end: '12:30', minutes: 30, approx: false, label: 'Short block', note: null, domainId: null },
      ],
      newSkills: [
        { key: 'w1', magicId: weaving!.id, name: 'W one', description: '' },
        { key: 'w2', magicId: weaving!.id, name: 'W two', description: '' },
        { key: 't1', magicId: tending!.id, name: 'T one', description: '' },
      ],
      sightings: [
        { blockKey: 'a', skillId: null, newSkillKey: 'w1', evidence: '1' },
        { blockKey: 'a', skillId: null, newSkillKey: 'w2', evidence: '2' },
        { blockKey: 'b', skillId: null, newSkillKey: 't1', evidence: '3' },
        { blockKey: 'a', skillId: null, newSkillKey: 't1', evidence: '4' },
        { blockKey: null, skillId: null, newSkillKey: 'w1', evidence: '5 (day-level, costs no time)' },
      ],
    }));
    const used = usedMinutes('2026-11-05', '2026-11-05');
    expect(used.find((u) => u.magicId === weaving!.id)!.minutes).toBe(120);
    expect(used.find((u) => u.magicId === tending!.id)!.minutes).toBe(150);
  });

  it('summarises saved days newest first with felt and used side by side', () => {
    const [weaving] = setupMagics(three);
    saveDay('2026-11-03', day({ readings: [{ magicId: weaving!.id, felt: 4, suggested: 4, reason: null }] }));
    saveDay('2026-11-05', day({
      blocks: [{ key: 'a', start: '09:00', end: '10:00', minutes: 60, approx: false, label: 'A', note: null, domainId: null }],
      readings: [{ magicId: weaving!.id, felt: 8, suggested: 8, reason: null }],
      newSkills: [{ key: 'n', magicId: weaving!.id, name: 'N', description: '' }],
      sightings: [{ blockKey: 'a', skillId: null, newSkillKey: 'n', evidence: 'e' }],
    }));
    saveTranscript('2026-11-06', 'only a draft'); // drafts don't appear
    const list = listDaySummaries();
    expect(list.map((d) => d.date)).toEqual(['2026-11-05', '2026-11-03']);
    expect(list[0]!.magics.find((m) => m.magicId === weaving!.id)).toEqual({ magicId: weaving!.id, felt: 8, usedMinutes: 60 });
    expect(list[1]!.magics.find((m) => m.magicId === weaving!.id)).toEqual({ magicId: weaving!.id, felt: 4, usedMinutes: 0 });
    expect(listDaySummaries(60, '2026-11-05').map((d) => d.date)).toEqual(['2026-11-03']);
    expect(listMagics()).toHaveLength(3);
    deleteDay('2026-11-03');
    expect(getDay('2026-11-03')).toBeNull();
  });
});
