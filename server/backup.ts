import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { BACKUPS_DIR, getDb } from './db.ts';
import { localDate } from '../shared/dates.ts';

/**
 * A journal of someone's days is the one thing here that can't be regenerated, so the
 * database is snapshotted automatically: once a day (kept for 30 days), refreshed
 * every few hours so a day's backup holds that day's entries, and once on every
 * start. VACUUM INTO writes a consistent copy even while the app is in use.
 */

const KEEP_DAYS = 30;
const REFRESH_MS = 6 * 60 * 60 * 1000;
const NAME_RE = /^tracks-(\d{4}-\d{2}-\d{2})\.db$/;

export function backupDatabase(opts: { dir?: string; keep?: number; date?: string } = {}): string {
  const dir = opts.dir ?? BACKUPS_DIR;
  mkdirSync(dir, { recursive: true });
  const target = resolve(dir, `tracks-${opts.date ?? localDate()}.db`);
  const staging = `${target}.partial`;
  rmSync(staging, { force: true });
  getDb().exec(`VACUUM INTO '${staging.replaceAll("'", "''")}'`);
  renameSync(staging, target); // a half-written snapshot never replaces a good one

  const old = readdirSync(dir).filter((f) => NAME_RE.test(f)).sort().slice(0, -(opts.keep ?? KEEP_DAYS));
  for (const f of old) rmSync(resolve(dir, f), { force: true });
  return target;
}

export function startBackups(): void {
  const run = () => {
    try { backupDatabase(); } catch (err) { console.error('[backup] failed:', (err as Error).message); }
  };
  run();
  setInterval(run, REFRESH_MS).unref();
}
