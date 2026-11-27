import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { closeDb, getDb, openDb } from './db.ts';
import { backupDatabase } from './backup.ts';
import { setupMagics } from './store/magics.ts';

let dir: string;
beforeEach(() => { openDb(':memory:'); dir = mkdtempSync(resolve(tmpdir(), 'tracks-backup-')); });
afterEach(() => { closeDb(); rmSync(dir, { recursive: true, force: true }); });

describe('backups', () => {
  it('writes a readable snapshot containing the data, and replaces it on the same day', () => {
    setupMagics([
      { name: 'A', description: '', color: '#111111', animal: null },
      { name: 'B', description: '', color: '#222222', animal: null },
      { name: 'C', description: '', color: '#333333', animal: null },
    ]);
    const file = backupDatabase({ dir, date: '2026-11-05' });
    const copy = new DatabaseSync(file, { readOnly: true });
    expect((copy.prepare('SELECT COUNT(*) AS n FROM magic').get() as { n: number }).n).toBe(3);
    copy.close();

    getDb().prepare("UPDATE magic SET name = 'Renamed' WHERE name = 'A'").run();
    backupDatabase({ dir, date: '2026-11-05' });
    const again = new DatabaseSync(file, { readOnly: true });
    expect((again.prepare("SELECT COUNT(*) AS n FROM magic WHERE name = 'Renamed'").get() as { n: number }).n).toBe(1);
    again.close();
    expect(readdirSync(dir)).toEqual(['tracks-2026-11-05.db']); // no .partial left behind
  });

  it('keeps only the newest N daily snapshots', () => {
    for (const d of ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04']) backupDatabase({ dir, date: d, keep: 3 });
    expect(readdirSync(dir).sort()).toEqual(['tracks-2026-11-02.db', 'tracks-2026-11-03.db', 'tracks-2026-11-04.db']);
    expect(existsSync(resolve(dir, 'tracks-2026-11-01.db'))).toBe(false);
  });
});
