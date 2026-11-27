/**
 * Fills an EMPTY database (./data/tracks.db, or wherever TRACKS_HOME / TRACKS_DB point) with about eleven weeks of
 * invented days, so every screen has something to show. The patterns are made up on purpose (one magic higher early in
 * the cycle, one in the luteal phase, one dipping at the period) and mean nothing about anyone.
 *
 *   npm run seed
 *
 * Refuses to run on a database that already has magics, so it can never mix invented days into a real journal.
 */
import 'dotenv/config';
import { closeDb, openDb } from '../server/db.ts';
import { addCycleStart } from '../server/store/cycles.ts';
import { saveDay } from '../server/store/days.ts';
import { createSkill, listMagics, setupMagics } from '../server/store/magics.ts';
import { cycleInfoFor } from '../shared/cycle.ts';
import { addDays, localDate } from '../shared/dates.ts';
import { DEFAULT_MAGIC_COLORS } from '../shared/palette.ts';

const db = openDb();
if (listMagics().length > 0) { console.error('Refusing to seed: that database already has magics. Seed only an empty one.'); process.exit(1); }

let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

const [a, b, c] = setupMagics([
  { name: 'Weaving', description: 'Seeing patterns and structure.', color: DEFAULT_MAGIC_COLORS[0]!, animal: '🦊' },
  { name: 'Tending', description: 'Reading people, holding space.', color: DEFAULT_MAGIC_COLORS[1]!, animal: '🦉' },
  { name: 'Wayfinding', description: 'Finding routes through the unclear.', color: DEFAULT_MAGIC_COLORS[2]!, animal: '🦌' },
]) as [ReturnType<typeof listMagics>[number], ...ReturnType<typeof listMagics>];

const today = localDate();
const starts = [addDays(today, -81), addDays(today, -53), addDays(today, -24)];
for (const s of starts) addCycleStart(s);

const block = (key: string, label: string, minutes: number) =>
  ({ key, start: null, end: null, minutes, approx: true, label, note: null, domainId: null });

const clamp = (v: number) => Math.max(0, Math.min(10, Math.round(v * 2) / 2));
const skill = {
  a: createSkill(a.id, 'Spotting structure', 'Seeing the shape under a mess', 'confirmed', addDays(today, -80)).id,
  b: createSkill(b.id, 'Sensing what is needed', 'Knowing what someone needs', 'confirmed', addDays(today, -80)).id,
  c: createSkill(c.id, 'Finding a route', 'Planning a way through', 'confirmed', addDays(today, -80)).id,
};

for (let i = 80; i >= 1; i -= 1) {
  const date = addDays(today, -i);
  const info = cycleInfoFor(date, starts, { periodLength: 5 });
  if (!info) continue;
  const t = info.cycleDay / 28;
  const phaseA = 5.5 + 3 * Math.sin(Math.PI * Math.min(1, t * 1.7));           // weaving: up through the follicular phase
  const phaseB = 4 + 4.5 * Math.max(0, Math.sin(Math.PI * (t - 0.35) / 0.65));  // tending: builds in the luteal phase
  const phaseC = info.phase === 'menstrual' ? 3 : 6.5 + 1.5 * Math.cos(t * 5);   // wayfinding: dips at the period
  const felt = (v: number) => (rand() < 0.1 ? null : clamp(v + (rand() - 0.5) * 2.4));

  const blocks = [
    block('w', 'Report writing', 90 + Math.round(rand() * 90)),
    block('t', rand() < 0.5 ? 'Client calls' : 'Client call prep', 60 + Math.round(rand() * 60)),
    block('p', 'Call with a friend', 30 + Math.round(rand() * 40)),
    block('x', rand() < 0.5 ? 'Admin emails' : 'Admin', 30 + Math.round(rand() * 40)),
    block('k', rand() < 0.7 ? 'Walk' : 'Run', 30 + Math.round(rand() * 30)),
  ].filter(() => rand() < 0.85);

  const sighting = (blockKey: string, skillId: string, evidence: string) =>
    blocks.some((x) => x.key === blockKey) ? [{ blockKey, skillId, newSkillKey: null, evidence }] : [];

  saveDay(date, {
    transcript: `Sample day ${date}.`,
    blocks,
    readings: [a, b, c].flatMap((m, k) => {
      const v = felt([phaseA, phaseB, phaseC][k]!);
      return v === null ? [] : [{ magicId: m.id, felt: v, suggested: v, reason: null }];
    }),
    newSkills: [],
    sightings: [
      ...(phaseA > 6 ? sighting('w', skill.a, 'it fell into three parts') : []),
      ...(phaseB > 5.5 ? sighting('p', skill.b, 'I knew when to stay quiet') : []),
      ...(phaseC > 5.5 ? sighting('x', skill.c, 'worked out the order of things') : []),
    ],
  });
}
console.log(`Seeded ${listMagics().length} magics, ${starts.length} cycle starts and ~80 days into ${db.location() ?? 'the database'}`);
closeDb();
