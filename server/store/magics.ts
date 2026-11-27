import { getDb, plainAll, plainGet, transaction } from '../db.ts';
import { newId, now, ValidationError } from '../util.ts';
import { MAGIC_COUNT } from '../../shared/types.ts';
import type { Magic, MagicInput, Skill, SkillStatus, SkillWithStats } from '../../shared/types.ts';
import type { DateStr } from '../../shared/dates.ts';

interface MagicRow { id: string; name: string; description: string; color: string; animal: string | null; sort_order: number }
interface SkillRow { id: string; magic_id: string; name: string; description: string; status: SkillStatus; merged_into: string | null; first_seen: string }

const toMagic = (r: MagicRow): Magic => ({
  id: r.id, name: r.name, description: r.description, color: r.color, animal: r.animal, sortOrder: r.sort_order,
});
const toSkill = (r: SkillRow): Skill => ({
  id: r.id, magicId: r.magic_id, name: r.name, description: r.description, status: r.status, mergedInto: r.merged_into, firstSeen: r.first_seen,
});

export function listMagics(): Magic[] {
  return plainAll<MagicRow>(getDb().prepare('SELECT * FROM magic ORDER BY sort_order, created_at').all()).map(toMagic);
}

export function getMagic(id: string): Magic | null {
  const row = plainGet<MagicRow>(getDb().prepare('SELECT * FROM magic WHERE id = ?').get(id));
  return row ? toMagic(row) : null;
}

/** First launch: name all three at once. Refused once any exist, so a double-click can't make six. */
export function setupMagics(inputs: MagicInput[]): Magic[] {
  if (inputs.length !== MAGIC_COUNT) throw new ValidationError(`Name all ${MAGIC_COUNT} magics.`);
  const names = inputs.map((i) => i.name.trim().toLowerCase());
  if (new Set(names).size !== names.length) throw new ValidationError('Give each magic its own name.');
  return transaction(() => {
    const existing = getDb().prepare('SELECT COUNT(*) AS n FROM magic').get() as { n: number };
    if (existing.n > 0) throw new ValidationError('The magics are already set up. Edit them in the Field Guide.');
    const insert = getDb().prepare(
      'INSERT INTO magic (id, name, description, color, animal, sort_order, created_at) VALUES (?,?,?,?,?,?,?)',
    );
    inputs.forEach((input, i) => {
      insert.run(newId(), input.name.trim(), input.description, input.color, input.animal, i, now());
    });
    return listMagics();
  });
}

export function updateMagic(id: string, input: MagicInput): Magic {
  const others = listMagics().filter((m) => m.id !== id).map((m) => m.name.toLowerCase());
  if (others.includes(input.name.trim().toLowerCase())) throw new ValidationError('Another magic already has that name.');
  const result = getDb()
    .prepare('UPDATE magic SET name = ?, description = ?, color = ?, animal = ? WHERE id = ?')
    .run(input.name.trim(), input.description, input.color, input.animal, id);
  if (result.changes === 0) throw new ValidationError('That magic does not exist.');
  return getMagic(id)!;
}

/* ---------------- Skills ---------------- */

export function getSkill(id: string): Skill | null {
  const row = plainGet<SkillRow>(getDb().prepare('SELECT * FROM skill WHERE id = ?').get(id));
  return row ? toSkill(row) : null;
}

/** Skills with how often they've turned up and the latest words that showed it. Merged skills are left out — their sightings live on the survivor. */
export function listSkills(): SkillWithStats[] {
  const rows = plainAll<SkillRow & { sightings: number; last_seen: string | null; last_evidence: string | null }>(
    getDb().prepare(`
      SELECT s.*,
        (SELECT COUNT(*) FROM skill_sighting x WHERE x.skill_id = s.id) AS sightings,
        (SELECT MAX(x.date) FROM skill_sighting x WHERE x.skill_id = s.id) AS last_seen,
        (SELECT x.evidence FROM skill_sighting x WHERE x.skill_id = s.id ORDER BY x.date DESC, x.rowid DESC LIMIT 1) AS last_evidence
      FROM skill s
      WHERE s.status != 'merged'
      ORDER BY s.first_seen, s.created_at
    `).all(),
  );
  return rows.map((r) => ({ ...toSkill(r), sightings: r.sightings, lastSeen: r.last_seen, lastEvidence: r.last_evidence }));
}

export function createSkill(magicId: string, name: string, description: string, status: SkillStatus, firstSeen: DateStr): Skill {
  if (!getMagic(magicId)) throw new ValidationError('That magic does not exist.');
  const id = newId();
  getDb()
    .prepare('INSERT INTO skill (id, magic_id, name, description, status, first_seen, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(id, magicId, name.trim(), description.trim(), status, firstSeen, now());
  return getSkill(id)!;
}

export function updateSkill(id: string, patch: { name?: string; description?: string; status?: 'proposed' | 'confirmed' }): Skill {
  const skill = getSkill(id);
  if (!skill || skill.status === 'merged') throw new ValidationError('That skill does not exist.');
  const name = (patch.name ?? skill.name).trim();
  if (!name) throw new ValidationError('A skill needs a name.');
  getDb()
    .prepare('UPDATE skill SET name = ?, description = ?, status = ? WHERE id = ?')
    .run(name, (patch.description ?? skill.description).trim(), patch.status ?? skill.status, id);
  return getSkill(id)!;
}

/** Fold one skill into another of the same magic: every sighting moves, and the old name stays on record as merged. */
export function mergeSkill(id: string, intoId: string): Skill {
  if (id === intoId) throw new ValidationError('A skill cannot be merged into itself.');
  return transaction(() => {
    const from = getSkill(id);
    const into = getSkill(intoId);
    if (!from || from.status === 'merged') throw new ValidationError('That skill does not exist.');
    if (!into || into.status === 'merged') throw new ValidationError('Pick a skill that is still in the guide to merge into.');
    if (from.magicId !== into.magicId) throw new ValidationError('Skills can only be merged within one magic.');
    getDb().prepare('UPDATE skill_sighting SET skill_id = ? WHERE skill_id = ?').run(intoId, id);
    // Anything already merged into the old skill follows it to the survivor.
    getDb().prepare('UPDATE skill SET merged_into = ? WHERE merged_into = ?').run(intoId, id);
    getDb().prepare("UPDATE skill SET status = 'merged', merged_into = ? WHERE id = ?").run(intoId, id);
    // The survivor is no older than the oldest sighting it now holds.
    if (from.firstSeen < into.firstSeen) getDb().prepare('UPDATE skill SET first_seen = ? WHERE id = ?').run(from.firstSeen, intoId);
    return getSkill(intoId)!;
  });
}

/** Drop a proposed skill and the sightings that suggested it. Confirmed skills are merged, never deleted. */
export function deleteProposedSkill(id: string): void {
  const skill = getSkill(id);
  if (!skill) return;
  if (skill.status !== 'proposed') throw new ValidationError('Only a proposed skill can be dropped. Merge a confirmed one instead.');
  const referenced = getDb().prepare('SELECT 1 FROM skill WHERE merged_into = ? LIMIT 1').get(id);
  if (referenced) throw new ValidationError('Other skills were merged into this one, so it can’t be dropped.');
  getDb().prepare('DELETE FROM skill WHERE id = ?').run(id);
}
