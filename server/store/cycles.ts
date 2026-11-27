import { getDb, getSetting, plainAll, plainGet, setSetting } from '../db.ts';
import { newId, now, ValidationError } from '../util.ts';
import { DEFAULT_PERIOD_LENGTH } from '../../shared/cycle.ts';
import { isDateStr } from '../../shared/dates.ts';
import type { CycleStart } from '../../shared/types.ts';
import type { DateStr } from '../../shared/dates.ts';

interface Row { id: string; start_date: string; source: 'manual' | 'health' }

export function listCycleStarts(): CycleStart[] {
  return plainAll<Row>(getDb().prepare('SELECT * FROM cycle_start ORDER BY start_date').all())
    .map((r) => ({ id: r.id, startDate: r.start_date, source: r.source }));
}

export function cycleStartDates(): DateStr[] {
  return listCycleStarts().map((s) => s.startDate);
}

export function addCycleStart(startDate: DateStr, source: 'manual' | 'health' = 'manual'): CycleStart {
  if (!isDateStr(startDate)) throw new ValidationError('That is not a date.');
  const existing = plainGet<Row>(getDb().prepare('SELECT * FROM cycle_start WHERE start_date = ?').get(startDate));
  if (existing) return { id: existing.id, startDate: existing.start_date, source: existing.source };
  const id = newId();
  getDb().prepare('INSERT INTO cycle_start (id, start_date, source, created_at) VALUES (?,?,?,?)').run(id, startDate, source, now());
  return { id, startDate, source };
}

export function removeCycleStart(id: string): void {
  getDb().prepare('DELETE FROM cycle_start WHERE id = ?').run(id);
}

export function periodLength(): number {
  const raw = Number(getSetting('periodLength'));
  return Number.isInteger(raw) && raw >= 1 && raw <= 14 ? raw : DEFAULT_PERIOD_LENGTH;
}

export function setPeriodLength(days: number): void {
  if (!Number.isInteger(days) || days < 1 || days > 14) throw new ValidationError('Period length should be between 1 and 14 days.');
  setSetting('periodLength', String(days));
}
