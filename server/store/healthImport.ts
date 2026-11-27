import { createHash } from 'node:crypto';
import { getDb, plainAll, plainGet, transaction } from '../db.ts';
import { newId, now, ValidationError } from '../util.ts';
import { addDays, daysBetween, localDate } from '../../shared/dates.ts';
import { cycleStartsFromFlow, LOOKBACK_DAYS, MIN_GAP_DAYS, parseCycleFile } from '../../shared/health.ts';

export interface ImportResult {
  /** False when this exact file had already been applied (and `force` wasn't set). */
  applied: boolean;
  days: number;
  starts: number;
  added: number;
  /** Starts left out because a hand-entered start already sits within MIN_GAP_DAYS of them. */
  keptManual: number;
}

export interface LastImport { importedAt: string; source: 'icloud' | 'upload'; days: number; starts: number }

export function lastImport(): LastImport | null {
  const row = plainGet<{ imported_at: string; source: 'icloud' | 'upload'; day_count: number; start_count: number }>(
    getDb().prepare('SELECT * FROM health_import ORDER BY imported_at DESC LIMIT 1').get(),
  );
  return row ? { importedAt: row.imported_at, source: row.source, days: row.day_count, starts: row.start_count } : null;
}

/**
 * Applies a cycle file. Health-sourced starts inside the look-back window are replaced by what the file now says (so a
 * correction made in Clue carries through); older ones are left alone, and a start she entered by hand always wins over
 * an imported one near it — otherwise the same period entered twice would split a cycle in two.
 */
export function importCycleFile(text: string, source: 'icloud' | 'upload', opts: { force?: boolean; today?: string } = {}): ImportResult {
  const hash = createHash('sha256').update(text.trim()).digest('hex');
  if (!opts.force && getDb().prepare('SELECT 1 FROM health_import WHERE hash = ?').get(hash)) {
    return { applied: false, days: 0, starts: 0, added: 0, keptManual: 0 };
  }

  const parsed = parseCycleFile(text);
  if (parsed.days.length === 0) {
    throw new ValidationError(
      parsed.unreadable > 0
        ? 'None of the dates could be read. The Shortcut needs to write each day as yyyy-MM-dd (for example 2026-10-28), because a date like 5/11/2026 could mean two different days.'
        : 'No bleeding days found in that file. If this is the first run, check the Shortcut finds Menstrual Flow samples.',
    );
  }

  const today = opts.today ?? localDate();
  const starts = cycleStartsFromFlow(parsed.days, { today, lookback: LOOKBACK_DAYS });
  const windowStart = addDays(today, -LOOKBACK_DAYS);

  return transaction(() => {
    const d = getDb();
    d.prepare("DELETE FROM cycle_start WHERE source = 'health' AND start_date >= ?").run(windowStart);
    const manual = plainAll<{ start_date: string }>(d.prepare("SELECT start_date FROM cycle_start WHERE source = 'manual'").all()).map((r) => r.start_date);
    const existing = new Set(plainAll<{ start_date: string }>(d.prepare('SELECT start_date FROM cycle_start').all()).map((r) => r.start_date));

    let added = 0;
    let keptManual = 0;
    for (const start of starts) {
      if (manual.some((m) => Math.abs(daysBetween(m, start)) < MIN_GAP_DAYS)) { keptManual += 1; continue; }
      if (existing.has(start)) continue;
      d.prepare("INSERT INTO cycle_start (id, start_date, source, created_at) VALUES (?,?,'health',?)").run(newId(), start, now());
      added += 1;
    }
    d.prepare(`INSERT INTO health_import (hash, imported_at, source, day_count, start_count) VALUES (?,?,?,?,?)
               ON CONFLICT(hash) DO UPDATE SET imported_at = excluded.imported_at, source = excluded.source, day_count = excluded.day_count, start_count = excluded.start_count`)
      .run(hash, now(), source, parsed.days.length, starts.length);
    return { applied: true, days: parsed.days.length, starts: starts.length, added, keptManual };
  });
}
