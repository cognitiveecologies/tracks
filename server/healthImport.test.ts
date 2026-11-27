import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { closeDb, openDb } from './db.ts';
import { ValidationError } from './util.ts';
import { addCycleStart, listCycleStarts } from './store/cycles.ts';
import { importCycleFile, lastImport } from './store/healthImport.ts';

const TODAY = '2026-11-05';
const csv = (...days: string[]) => `date,flow\n${days.map((d) => `${d},Medium`).join('\n')}\n`;
const run = (from: string, n: number) => Array.from({ length: n }, (_, i) => {
  const [y, m, d] = from.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10);
});
const dates = () => listCycleStarts().map((s) => `${s.startDate}:${s.source}`);

beforeEach(() => { openDb(':memory:'); });
afterEach(() => { closeDb(); });

describe('importCycleFile', () => {
  it('adds starts from bleeding days, once', () => {
    const file = csv(...run('2026-09-01', 5), ...run('2026-09-29', 5), ...run('2026-10-27', 4));
    const first = importCycleFile(file, 'upload', { today: TODAY });
    expect(first).toMatchObject({ applied: true, starts: 3, added: 3 });
    expect(dates()).toEqual(['2026-09-01:health', '2026-09-29:health', '2026-10-27:health']);
    expect(lastImport()).toMatchObject({ source: 'upload', days: 14, starts: 3 });

    expect(importCycleFile(file, 'icloud', { today: TODAY }).applied).toBe(false); // identical file: nothing to do
    expect(importCycleFile(file, 'icloud', { today: TODAY, force: true })).toMatchObject({ applied: true, added: 3 });
    expect(listCycleStarts()).toHaveLength(3); // still three, not six
  });

  it('lets a correction in Clue replace an earlier import, and leaves older history alone', () => {
    importCycleFile(csv(...run('2026-01-10', 5), ...run('2026-09-01', 5), ...run('2026-09-29', 5)), 'upload', { today: '2026-09-30' });
    // Clue now says the September period began on the 3rd, not the 1st.
    importCycleFile(csv(...run('2026-09-03', 5), ...run('2026-09-29', 5)), 'upload', { today: TODAY });
    expect(dates()).toEqual(['2026-01-10:health', '2026-09-03:health', '2026-09-29:health']);
  });

  it('keeps a hand-entered start over an imported one near it', () => {
    addCycleStart('2026-09-02', 'manual');
    const result = importCycleFile(csv(...run('2026-09-01', 5), ...run('2026-09-29', 5)), 'upload', { today: TODAY });
    expect(result).toMatchObject({ added: 1, keptManual: 1 });
    expect(dates()).toEqual(['2026-09-02:manual', '2026-09-29:health']);
  });

  it('explains an unreadable file instead of importing nothing silently', () => {
    expect(() => importCycleFile('5/11/2026,Medium\n6/11/2026,Heavy', 'upload', { today: TODAY })).toThrow(/yyyy-MM-dd/);
    expect(() => importCycleFile('date,flow\n', 'upload', { today: TODAY })).toThrow(ValidationError);
    expect(listCycleStarts()).toHaveLength(0);
    expect(lastImport()).toBeNull();
  });
});

describe('the iCloud watcher', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(resolve(tmpdir(), 'tracks-health-')); vi.resetModules(); });
  afterEach(async () => { (await import('./db.ts')).closeDb(); rmSync(dir, { recursive: true, force: true }); delete process.env.TRACKS_HEALTH_DIR; });

  /** resetModules gives the watcher its own copy of db.ts, so that copy needs a database of its own. */
  async function watcher(folder: string) {
    vi.resetModules(); // the folder is read when the module loads, so each folder needs a fresh copy
    process.env.TRACKS_HEALTH_DIR = folder;
    (await import('./db.ts')).openDb(':memory:');
    return import('./healthWatcher.ts');
  }

  it('reports each stage honestly', async () => {
    const missing = resolve(dir, 'Tracks');
    const w = await watcher(missing);
    expect(await w.checkHealthFile()).toMatchObject({ state: 'no-folder', message: expect.stringMatching(/once the Shortcut has run/) });

    const w2 = await watcher(resolve(dir, 'nowhere', 'Tracks')); // not even the parent exists
    expect((await w2.checkHealthFile()).message).toMatch(/iCloud folder wasn’t found/);

    mkdirSync(missing);
    expect((await w.checkHealthFile()).state).toBe('waiting');

    writeFileSync(resolve(missing, '.cycle.csv.icloud'), '');
    expect((await w.checkHealthFile()).state).toBe('downloading');
  });

  it('imports a file once, then reports unchanged', async () => {
    const folder = resolve(dir, 'Tracks');
    mkdirSync(folder);
    writeFileSync(resolve(folder, 'cycle.csv'), csv(...run(new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10), 5)));
    const w = await watcher(folder);
    const first = await w.checkHealthFile();
    expect(first.state).toBe('imported');
    expect(first.result).toMatchObject({ starts: 1, added: 1 });
    expect((await w.checkHealthFile()).state).toBe('unchanged');
    expect((await w.checkHealthFile({ force: true })).state).toBe('imported');
  });

  it('surfaces a bad file as an error rather than throwing', async () => {
    const folder = resolve(dir, 'Tracks');
    mkdirSync(folder);
    writeFileSync(resolve(folder, 'cycle.csv'), 'nonsense');
    const w = await watcher(folder);
    expect((await w.checkHealthFile()).state).toBe('error');
  });
});

describe('a stuck iCloud call', () => {
  it('gives up with a clear message instead of hanging, and does not start a second check on top', async () => {
    vi.resetModules();
    const fsp = await import('node:fs/promises');
    let calls = 0;
    vi.doMock('node:fs/promises', () => ({ ...fsp, access: () => { calls += 1; return new Promise(() => {}); } })); // never answers, like a pending permission prompt
    process.env.TRACKS_HEALTH_DIR = '/nowhere/Tracks';
    (await import('./db.ts')).openDb(':memory:');
    const w = await import('./healthWatcher.ts');
    const first = await w.checkHealthFile({ giveUpMs: 30 });
    expect(first.state).toBe('blocked');
    expect(first.message).toMatch(/permission pop-up/);
    await w.checkHealthFile({ giveUpMs: 30 });
    expect(calls).toBe(1); // the second poll joined the stuck one instead of piling another call on it
    (await import('./db.ts')).closeDb();
    vi.doUnmock('node:fs/promises');
    delete process.env.TRACKS_HEALTH_DIR;
  });
});

describe('automatic import is opt-in', () => {
  it('stays off and never touches the disk without TRACKS_HEALTH_DIR', async () => {
    vi.resetModules();
    delete process.env.TRACKS_HEALTH_DIR;
    (await import('./db.ts')).openDb(':memory:');
    const w = await import('./healthWatcher.ts');
    expect(w.HEALTH_DIR).toBeNull();
    expect(w.watchStatus().state).toBe('off');
    expect((await w.checkHealthFile({ force: true })).state).toBe('off');
    (await import('./db.ts')).closeDb();
  });
});
