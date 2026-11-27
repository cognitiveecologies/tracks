import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { closeDb, openDb } from './db.ts';
import { buildPrompt, toProposal, analyzeDay } from './analysis.ts';
import { extractJson } from './agents/oneshot.ts';
import type { AiClient } from './agents/oneshot.ts';
import { listMagics, listSkills, setupMagics } from './store/magics.ts';
import { listKeptDomains } from './store/domains.ts';
import { ExtractionSchema } from '../shared/types.ts';
import type { Extraction } from '../shared/types.ts';

const three = [
  { name: 'Weaving', description: 'Seeing patterns', color: '#7aa874', animal: null },
  { name: 'Tending', description: 'Holding people', color: '#d49a4a', animal: null },
  { name: 'Wayfinding', description: 'Finding routes', color: '#8d7fd1', animal: null },
];

beforeEach(() => { openDb(':memory:'); });
afterEach(() => { closeDb(); });

function fakeAi(reply: unknown): AiClient & { prompts: string[] } {
  const prompts: string[] = [];
  return {
    prompts,
    async text() { return JSON.stringify(reply); },
    async json<T>(prompt: string, schema: z.ZodType<T>): Promise<T> {
      prompts.push(prompt);
      return schema.parse(reply);
    },
  };
}

describe('the prompt', () => {
  it('lists magics and skills with ids, and never mentions the cycle', () => {
    setupMagics(three);
    const prompt = buildPrompt('2026-11-05', 'I wrote all morning.', listMagics(), listSkills(), listKeptDomains());
    for (const m of listMagics()) expect(prompt).toContain(`id=${m.id}`);
    expect(prompt).toContain('I wrote all morning.');
    expect(prompt).toContain('never guess a middle number');
    expect(/luteal|follicular|menstrual/i.test(prompt)).toBe(false);
  });
});

describe('turning a reply into a proposal', () => {
  const reply = (magicIds: string[]): Extraction => ({
    blocks: [
      { id: 'b1', start: '09:00', end: '11:00', approximate: false, minutes: null, label: 'Writing', note: null, domainId: 'ghost' },
      { id: 'b2', start: null, end: null, approximate: false, minutes: 90, label: 'Walk and think', note: 'rain', domainId: null },
      { id: 'b3', start: null, end: null, approximate: true, minutes: null, label: 'Errands', note: null, domainId: null },
      { id: 'b4', start: '12:00', end: '12:30', approximate: true, minutes: null, label: 'Lunch around noon', note: null, domainId: null },
    ],
    readings: [
      { magicId: magicIds[0]!, felt: 7.3, reason: 'clicking' },
      { magicId: 'unknown-magic', felt: 9, reason: 'ignored' },
      { magicId: magicIds[1]!, felt: null, reason: '' },
    ],
    sightings: [
      { blockId: 'b1', skillId: null, newSkill: { magicId: magicIds[0]!, name: 'Spotting structure', description: 'd' }, evidence: 'it fell into three parts' },
      { blockId: 'b2', skillId: null, newSkill: { magicId: magicIds[0]!, name: ' spotting  STRUCTURE ', description: 'dup' }, evidence: 'saw it again' },
      { blockId: 'b99', skillId: null, newSkill: { magicId: magicIds[2]!, name: 'Reading a room', description: '' }, evidence: 'felt the room shift' },
      { blockId: 'b1', skillId: 'nope', newSkill: null, evidence: 'dangling reference' },
      { blockId: 'b1', skillId: null, newSkill: { magicId: 'nope', name: 'Orphan', description: '' }, evidence: 'bad magic' },
    ],
    notes: ' nothing from 11:00 to 13:00 ',
  });

  it('cleans, dedupes and keeps blanks honest', () => {
    const magics = setupMagics(three);
    const p = toProposal('2026-11-05', reply(magics.map((m) => m.id)), magics, [], []);

    expect(p.blocks.map((b) => [b.label, b.minutes, b.approx, b.domainId])).toEqual([
      ['Writing', 120, false, null],       // times given → exact, unknown domain dropped
      ['Walk and think', 90, true, null],  // length from her words → approximate
      ['Errands', 30, true, null],         // nothing given → default, flagged approximate
      ['Lunch around noon', 30, true, null], // times given but she said "around" → still approximate
    ]);
    expect(new Set(p.blocks.map((b) => b.key)).size).toBe(4);

    expect(p.readings).toHaveLength(3); // exactly one per magic; the unknown one is ignored
    expect(p.readings[0]).toMatchObject({ felt: 7.5, suggested: 7.5, reason: 'clicking' }); // rounded to the nearest half
    expect(p.readings[1]).toMatchObject({ felt: null, suggested: null });
    expect(p.readings[2]).toMatchObject({ felt: null, reason: '' }); // never mentioned → blank, not 5

    expect(p.newSkills.map((s) => s.name)).toEqual(['Spotting structure', 'Reading a room']);
    expect(p.sightings).toHaveLength(3); // the dangling ones are dropped
    expect(p.sightings[0]!.newSkillKey).toBe(p.sightings[1]!.newSkillKey); // same skill, proposed once
    expect(p.sightings[0]!.blockKey).toBe(p.blocks[0]!.key);
    expect(p.sightings[2]!.blockKey).toBeNull(); // an id that doesn't exist → day-level
    expect(p.notes).toBe('nothing from 11:00 to 13:00');
  });

  it('does not guess which block an ambiguous id meant', () => {
    const magics = setupMagics(three);
    const dup = reply(magics.map((m) => m.id));
    dup.blocks[1] = { ...dup.blocks[1]!, id: 'b1' }; // two blocks both called b1
    const p = toProposal('2026-11-05', dup, magics, [], []);
    expect(p.sightings.every((s) => s.blockKey === null || p.blocks.some((b) => b.key === s.blockKey))).toBe(true);
    expect(p.sightings[0]!.blockKey).toBeNull(); // pointed at the ambiguous b1
  });

  it('points at an existing skill when Claude re-proposes it by name', () => {
    const magics = setupMagics(three);
    const existing = [{ id: 's1', magicId: magics[0]!.id, name: 'Spotting Structure', description: '', status: 'confirmed' as const, mergedInto: null, firstSeen: '2026-11-01', sightings: 4, lastSeen: null, lastEvidence: null }];
    const p = toProposal('2026-11-05', reply(magics.map((m) => m.id)), magics, existing, []);
    expect(p.newSkills.map((s) => s.name)).toEqual(['Reading a room']);
    expect(p.sightings.filter((s) => s.skillId === 's1')).toHaveLength(2);
  });
});

describe('analyzeDay', () => {
  it('needs magics and enough words', async () => {
    await expect(analyzeDay('2026-11-05', 'a long enough transcript of the day', fakeAi({}))).rejects.toThrow(/magics/);
    setupMagics(three);
    await expect(analyzeDay('2026-11-05', 'too short', fakeAi({}))).rejects.toThrow(/more about your day/);
  });

  it('sends the transcript through the model and returns a proposal', async () => {
    const magics = setupMagics(three);
    const ai = fakeAi({
      blocks: [{ id: 'b1', start: '08:00', end: '09:00', approximate: false, minutes: null, label: 'Breakfast and planning', note: null, domainId: null }],
      readings: magics.map((m) => ({ magicId: m.id, felt: 6, reason: 'ok' })),
      sightings: [],
      notes: null,
    });
    const p = await analyzeDay('2026-11-05', 'Breakfast and planning from eight to nine, a slow start.', ai);
    expect(p.blocks).toHaveLength(1);
    expect(ai.prompts[0]).toContain('Breakfast and planning from eight to nine');
  });
});

describe('reading Claude’s reply', () => {
  it('finds JSON inside a fence or after a sentence of preamble', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Sure! Here you go: {"a":{"b":[1,2]}} Hope that helps.')).toEqual({ a: { b: [1, 2] } });
    expect(() => extractJson('no json here')).toThrow(/no JSON/);
    expect(() => extractJson('{"a": ')).toThrow(/malformed/);
  });
  it('rejects a reply the schema does not accept', () => {
    expect(ExtractionSchema.safeParse({ blocks: [{ id: 'b1', label: '' }], readings: [], sightings: [], notes: null }).success).toBe(false);
    expect(ExtractionSchema.safeParse({ blocks: [], readings: [{ magicId: 'x', felt: 11, reason: '' }], sightings: [], notes: null }).success).toBe(false);
  });
});
