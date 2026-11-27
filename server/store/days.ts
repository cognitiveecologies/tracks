import { getDb, plainAll, plainGet, transaction } from '../db.ts';
import { newId, now, ValidationError } from '../util.ts';
import { cycleInfoFor } from '../../shared/cycle.ts';
import { isDateStr, spanMinutes } from '../../shared/dates.ts';
import { listCycleStarts, periodLength } from './cycles.ts';
import { createSkill, getSkill, listMagics } from './magics.ts';
import type { DateStr } from '../../shared/dates.ts';
import type { DayRecord, DaySummary, MagicReading, SaveDay, SkillSighting, TimeBlock } from '../../shared/types.ts';

interface BlockRow {
  id: string; date: string; start: string | null; end: string | null; minutes: number; approx: number;
  label: string; note: string | null; domain_id: string | null; sort_order: number;
}

const toBlock = (r: BlockRow): TimeBlock => ({
  id: r.id, date: r.date, start: r.start, end: r.end, minutes: r.minutes, approx: r.approx === 1,
  label: r.label, note: r.note, domainId: r.domain_id, sortOrder: r.sort_order,
});

function cycleFor(date: DateStr) {
  return cycleInfoFor(date, listCycleStarts().map((s) => s.startDate), { periodLength: periodLength() });
}

export function getDay(date: DateStr): DayRecord | null {
  const day = plainGet<{ date: string; transcript: string; status: 'draft' | 'saved' }>(
    getDb().prepare('SELECT date, transcript, status FROM day WHERE date = ?').get(date),
  );
  if (!day) return null;
  const blocks = plainAll<BlockRow>(getDb().prepare('SELECT * FROM time_block WHERE date = ? ORDER BY sort_order').all(date)).map(toBlock);
  const readings = plainAll<{ date: string; magic_id: string; felt: number; suggested: number | null; reason: string | null }>(
    getDb().prepare('SELECT * FROM magic_reading WHERE date = ?').all(date),
  ).map((r): MagicReading => ({ date: r.date, magicId: r.magic_id, felt: r.felt, suggested: r.suggested, reason: r.reason }));
  const sightings = plainAll<{ id: string; date: string; skill_id: string; block_id: string | null; evidence: string }>(
    getDb().prepare('SELECT * FROM skill_sighting WHERE date = ? ORDER BY rowid').all(date),
  ).map((r): SkillSighting => ({ id: r.id, date: r.date, skillId: r.skill_id, blockId: r.block_id, evidence: r.evidence }));
  return { date, transcript: day.transcript, status: day.status, cycle: cycleFor(date), blocks, readings, sightings };
}

/** Keeps what she's said so far. Never downgrades a saved day to a draft — the transcript just updates under it. */
export function saveTranscript(date: DateStr, transcript: string): void {
  if (!isDateStr(date)) throw new ValidationError('That is not a date.');
  getDb().prepare(`
    INSERT INTO day (date, transcript, status, updated_at) VALUES (?, ?, 'draft', ?)
    ON CONFLICT(date) DO UPDATE SET transcript = excluded.transcript, updated_at = excluded.updated_at
  `).run(date, transcript, now());
}

/**
 * Writes a whole reviewed day in one transaction. Saving a day again replaces
 * that day's blocks, sightings and readings — what the user confirmed last is the
 * truth — while skills stay, because they belong to the user, not to one evening.
 */
export function saveDay(date: DateStr, payload: SaveDay): DayRecord {
  if (!isDateStr(date)) throw new ValidationError('That is not a date.');

  return transaction(() => {
    const d = getDb();

    // Validate every reference before touching anything.
    const magics = new Map(listMagics().map((m) => [m.id, m]));
    if (magics.size === 0) throw new ValidationError('Name your magics first.');
    for (const r of payload.readings) {
      if (!magics.has(r.magicId)) throw new ValidationError('A reading points at a magic that does not exist.');
    }
    const blockKeys = new Set(payload.blocks.map((b) => b.key));
    if (blockKeys.size !== payload.blocks.length) throw new ValidationError('Two blocks share a key.');
    for (const b of payload.blocks) {
      if (!b.label.trim()) throw new ValidationError('Every block needs a name — remove the empty one or fill it in.');
      if (!spanMinutes(b.start, b.end) && b.minutes < 1) throw new ValidationError(`“${b.label}” needs a length.`);
    }
    const newSkillKeys = new Set(payload.newSkills.map((s) => s.key));

    d.prepare(`
      INSERT INTO day (date, transcript, status, updated_at) VALUES (?, ?, 'saved', ?)
      ON CONFLICT(date) DO UPDATE SET transcript = excluded.transcript, status = 'saved', updated_at = excluded.updated_at
    `).run(date, payload.transcript, now());

    // Replace what this day derived last time.
    d.prepare('DELETE FROM skill_sighting WHERE date = ?').run(date);
    d.prepare('DELETE FROM time_block WHERE date = ?').run(date);
    d.prepare('DELETE FROM magic_reading WHERE date = ?').run(date);

    const blockIds = new Map<string, string>();
    const insertBlock = d.prepare(`
      INSERT INTO time_block (id, date, start, end, minutes, approx, label, note, domain_id, sort_order)
      VALUES (?,?,?,?,?,?,?,?,?,?)
    `);
    payload.blocks.forEach((b, i) => {
      const id = newId();
      blockIds.set(b.key, id);
      const span = spanMinutes(b.start, b.end);
      insertBlock.run(id, date, b.start, b.end, span ?? b.minutes, span === null ? 1 : b.approx ? 1 : 0, b.label.trim(), b.note, b.domainId, i);
    });

    const insertReading = d.prepare('INSERT INTO magic_reading (date, magic_id, felt, suggested, reason) VALUES (?,?,?,?,?)');
    for (const r of payload.readings) insertReading.run(date, r.magicId, r.felt, r.suggested, r.reason);

    // New skills enter as 'proposed': seen, not yet recognised. She confirms them in the Field Guide once they recur.
    const createdSkills = new Map<string, string>();
    for (const s of payload.newSkills) createdSkills.set(s.key, createSkill(s.magicId, s.name, s.description, 'proposed', date).id);

    const insertSighting = d.prepare('INSERT INTO skill_sighting (id, date, skill_id, block_id, evidence) VALUES (?,?,?,?,?)');
    const seen = new Set<string>();
    for (const s of payload.sightings) {
      let skillId: string | null = s.skillId;
      if (!skillId && s.newSkillKey) {
        if (!newSkillKeys.has(s.newSkillKey)) throw new ValidationError('A sighting points at a skill that was dropped.');
        skillId = createdSkills.get(s.newSkillKey) ?? null;
      }
      if (!skillId) continue;
      let skill = getSkill(skillId);
      if (!skill) throw new ValidationError('A sighting points at a skill that does not exist.');
      if (skill.status === 'merged' && skill.mergedInto) skill = getSkill(skill.mergedInto) ?? skill; // follow a merge made since the review opened
      let blockId: string | null = null;
      if (s.blockKey) {
        blockId = blockIds.get(s.blockKey) ?? null;
        if (!blockId) throw new ValidationError('A sighting points at a block that was removed.');
      }
      const dedupe = `${skill.id}|${blockId ?? ''}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      insertSighting.run(newId(), date, skill.id, blockId, s.evidence.trim());
    }

    // A re-save can leave a skill that only this evening proposed with nothing to show for it. Tidy those away.
    d.prepare(`
      DELETE FROM skill
      WHERE status = 'proposed' AND first_seen = ?
        AND NOT EXISTS (SELECT 1 FROM skill_sighting x WHERE x.skill_id = skill.id)
        AND NOT EXISTS (SELECT 1 FROM skill m WHERE m.merged_into = skill.id)
    `).run(date);

    return getDay(date)!;
  });
}

export function deleteDay(date: DateStr): void {
  transaction(() => {
    getDb().prepare('DELETE FROM day WHERE date = ?').run(date);
    getDb().prepare(`
      DELETE FROM skill
      WHERE status = 'proposed' AND NOT EXISTS (SELECT 1 FROM skill_sighting x WHERE x.skill_id = skill.id)
        AND NOT EXISTS (SELECT 1 FROM skill m WHERE m.merged_into = skill.id)
    `).run();
  });
}

/**
 * Minutes spent *using* each magic: the length of every block in which a skill of that magic
 * was seen, counted once per block per magic however many of its skills showed up.
 * Day-level sightings (no block) say a skill was present but cost no measurable time.
 */
export function usedMinutes(from: DateStr, to: DateStr): { date: DateStr; magicId: string; minutes: number }[] {
  return plainAll<{ date: string; magic_id: string; minutes: number }>(
    getDb().prepare(`
      SELECT date, magic_id, SUM(minutes) AS minutes FROM (
        SELECT DISTINCT b.id AS block_id, b.date AS date, b.minutes AS minutes, sk.magic_id AS magic_id
        FROM skill_sighting ss
        JOIN time_block b ON b.id = ss.block_id
        JOIN skill sk ON sk.id = ss.skill_id
        WHERE b.date BETWEEN ? AND ?
      ) GROUP BY date, magic_id
    `).all(from, to),
  ).map((r) => ({ date: r.date, magicId: r.magic_id, minutes: r.minutes }));
}

/** Saved days, newest first, each with felt strength and time spent per magic. */
export function listDaySummaries(limit = 60, beforeDate?: DateStr): DaySummary[] {
  const days = plainAll<{ date: string; blocks: number; minutes: number | null }>(
    getDb().prepare(`
      SELECT d.date AS date,
        (SELECT COUNT(*) FROM time_block b WHERE b.date = d.date) AS blocks,
        (SELECT SUM(b.minutes) FROM time_block b WHERE b.date = d.date) AS minutes
      FROM day d
      WHERE d.status = 'saved' AND (? IS NULL OR d.date < ?)
      ORDER BY d.date DESC LIMIT ?
    `).all(beforeDate ?? null, beforeDate ?? null, limit),
  );
  if (days.length === 0) return [];

  const first = days[days.length - 1]!.date;
  const last = days[0]!.date;
  const used = usedMinutes(first, last);
  const readings = plainAll<{ date: string; magic_id: string; felt: number }>(
    getDb().prepare('SELECT date, magic_id, felt FROM magic_reading WHERE date BETWEEN ? AND ?').all(first, last),
  );
  const starts = listCycleStarts().map((s) => s.startDate);
  const period = periodLength();
  const magics = listMagics();

  return days.map((d) => ({
    date: d.date,
    cycle: cycleInfoFor(d.date, starts, { periodLength: period }),
    blockCount: d.blocks,
    trackedMinutes: d.minutes ?? 0,
    magics: magics.map((m) => ({
      magicId: m.id,
      felt: readings.find((r) => r.date === d.date && r.magic_id === m.id)?.felt ?? null,
      usedMinutes: used.find((u) => u.date === d.date && u.magicId === m.id)?.minutes ?? 0,
    })),
  }));
}
