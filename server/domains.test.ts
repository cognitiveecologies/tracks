import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { closeDb, getDb, openDb } from './db.ts';
import { ValidationError } from './util.ts';
import type { AiClient } from './agents/oneshot.ts';
import { applyDomains, deleteDomain, domainsOverview, listDomainStats, listKeptDomains, normLabel, renameDomain, unsortedLabels } from './store/domains.ts';
import { listMagics, setupMagics } from './store/magics.ts';
import { addCycleStart } from './store/cycles.ts';
import { saveDay } from './store/days.ts';
import { getWeather } from './store/weather.ts';
import { buildDomainPrompt, proposeDomains, toDomainProposals } from './domainAnalysis.ts';
import type { SaveDay } from '../shared/types.ts';

const three = [
  { name: 'A', description: '', color: '#2a78d6', animal: null },
  { name: 'B', description: '', color: '#eb6834', animal: null },
  { name: 'C', description: '', color: '#1baf7a', animal: null },
];
const block = (key: string, label: string, minutes: number, domainId: string | null = null) =>
  ({ key, start: null, end: null, minutes, approx: true, label, note: null, domainId });
const day = (blocks: SaveDay['blocks'], over: Partial<SaveDay> = {}): SaveDay => ({ transcript: 't', blocks, readings: [], newSkills: [], sightings: [], ...over });

beforeEach(() => { openDb(':memory:'); setupMagics(three); });
afterEach(() => { closeDb(); });

/** Seven saved days, so the "ready" threshold is met. */
function sevenDays() {
  for (let i = 1; i <= 7; i += 1) {
    saveDay(`2026-10-0${i}`, day([block('a', 'Report writing', 120), block('b', 'report  writing', 60), block('c', 'Walk', 45), block('d', 'Client calls', 90)]));
  }
}

describe('unsorted labels', () => {
  it('groups by label ignoring case and spacing, biggest time first', () => {
    sevenDays();
    const labels = unsortedLabels();
    expect(labels.map((l) => [normLabel(l.label), l.count, l.minutes])).toEqual([['report writing', 14, 1260], ['client calls', 7, 630], ['walk', 7, 315]]);
  });
  it('ignores blocks on days that are only drafts', () => {
    getDb().prepare("INSERT INTO day (date, transcript, status, updated_at) VALUES ('2026-10-09','x','draft','x')").run();
    expect(unsortedLabels()).toEqual([]);
  });
});

describe('applying domains', () => {
  it('creates the domain and files every matching unsorted block, however it was spelled', () => {
    sevenDays();
    const r = applyDomains({ groups: [{ name: 'Reports', labels: ['Report writing'] }, { name: 'Body', labels: ['Walk'] }] });
    expect(r).toEqual({ domains: 2, blocks: 21 });
    const stats = listDomainStats();
    expect(stats.map((s) => [s.name, s.blocks, s.minutes])).toEqual([['Reports', 14, 1260], ['Body', 7, 315]]);
    expect(unsortedLabels().map((l) => normLabel(l.label))).toEqual(['client calls']);
  });

  it('reuses a domain by name instead of duplicating it, and never moves a block that is already sorted', () => {
    sevenDays();
    applyDomains({ groups: [{ name: 'Work', labels: ['Report writing'] }] });
    const again = applyDomains({ groups: [{ name: ' work ', labels: ['Client calls', 'Report writing'] }] });
    expect(again.blocks).toBe(7); // only the client calls blocks were still unsorted
    expect(listKeptDomains()).toHaveLength(1);
    expect(listDomainStats()[0]).toMatchObject({ name: 'Work', blocks: 21 });
  });

  it('is ready only after seven saved days with something left to sort', () => {
    saveDay('2026-10-01', day([block('a', 'Walk', 30)]));
    expect(domainsOverview()).toMatchObject({ savedDays: 1, ready: false, unsorted: { blocks: 1, labels: 1, minutes: 30 } });
    sevenDays();
    expect(domainsOverview().ready).toBe(true);
    applyDomains({ groups: [{ name: 'Everything', labels: ['Report writing', 'Walk', 'Client calls'] }] });
    expect(domainsOverview()).toMatchObject({ ready: false, unsorted: { blocks: 0 } });
  });

  it('renames safely and returns blocks to unsorted when a domain is deleted', () => {
    sevenDays();
    applyDomains({ groups: [{ name: 'Body', labels: ['Walk'] }, { name: 'Work', labels: ['Client calls'] }] });
    const [body, work] = [listKeptDomains().find((d) => d.name === 'Body')!, listKeptDomains().find((d) => d.name === 'Work')!];
    expect(() => renameDomain(body.id, 'work')).toThrow(/already has that name/);
    expect(() => renameDomain(body.id, '  ')).toThrow(ValidationError);
    renameDomain(body.id, 'Movement');
    deleteDomain(work.id);
    expect(listKeptDomains().map((d) => d.name)).toEqual(['Movement']);
    expect(unsortedLabels().map((l) => normLabel(l.label)).sort()).toEqual(['client calls', 'report writing']);
  });
});

describe('Claude’s grouping', () => {
  const labels = [
    { label: 'Report writing', count: 14, minutes: 1260 },
    { label: 'Client calls', count: 7, minutes: 630 },
    { label: 'Walk', count: 7, minutes: 315 },
  ];
  it('drops invented labels, files each label once, merges same-named domains and recognises kept ones', () => {
    const kept = [{ id: 'k1', name: 'Body', color: null, status: 'kept' as const }];
    const out = toDomainProposals({ domains: [
      { name: 'Work', labels: ['report  writing', 'Made up thing'] },
      { name: 'body', labels: ['Walk', 'Client calls'] },
      { name: 'Work', labels: ['Client calls', 'Walk'] }, // both already taken
      { name: 'Empty', labels: ['Nothing real'] },
    ] }, labels, kept);
    expect(out.map((d) => [d.name, d.existingId, d.labels.map((l) => l.label)])).toEqual([
      ['Work', null, ['Report writing']],
      ['body', 'k1', ['Walk', 'Client calls']],
    ]);
  });
  it('lists the labels and existing domains in the prompt', () => {
    const p = buildDomainPrompt(labels, [{ id: 'k1', name: 'Body', color: null, status: 'kept' }]);
    expect(p).toContain('- Report writing (14×, 21h)');
    expect(p).toContain('- Body');
  });
  it('asks Claude only when there is something to sort', async () => {
    const ai: AiClient = { text: async () => '', async json<T>(_p: string, schema: z.ZodType<T>) { return schema.parse({ domains: [{ name: 'All', labels: ['Walk'] }] }); } };
    await expect(proposeDomains(ai)).rejects.toThrow(/already sorted/);
    saveDay('2026-10-01', day([block('a', 'Walk', 30)]));
    expect((await proposeDomains(ai))[0]).toMatchObject({ name: 'All', labels: [{ label: 'Walk' }] });
  });
});

describe('weather from the store', () => {
  it('collects felt, time used and skills per saved day and places them on the cycle', () => {
    const [a] = listMagics();
    addCycleStart('2026-10-01');
    saveDay('2026-10-10', day(
      [{ ...block('x', 'Writing', 120), start: '09:00', end: '11:00', approx: false }],
      { readings: [{ magicId: a!.id, felt: 8, suggested: 8, reason: null }], newSkills: [{ key: 'n', magicId: a!.id, name: 'Spotting structure', description: '' }], sightings: [{ blockKey: 'x', skillId: null, newSkillKey: 'n', evidence: 'e' }] },
    ));
    saveDay('2026-10-11', day([])); // a saved day with nothing rated
    const { savedDays, weather } = getWeather();
    expect(savedDays).toBe(2);
    expect(weather.points).toHaveLength(2);
    const first = weather.points[0]!;
    expect(first).toMatchObject({ cycleDay: 10, current: true, skills: ['Spotting structure'] });
    expect(first.felt[a!.id]).toBe(8);
    expect(first.usedHours[a!.id]).toBe(2);
    expect(weather.points[1]!.felt[a!.id]).toBeNull();
    expect(weather.curves.felt[a!.id]!.length).toBeGreaterThan(0);
  });
});
