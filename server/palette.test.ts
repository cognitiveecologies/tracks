import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeDb, getDb, legacyColorSql, openDb } from './db.ts';
import { DEFAULT_MAGIC_COLORS, forTheme, LEGACY_COLORS, REFERENCE_COLORS, toLight } from '../shared/palette.ts';

beforeEach(() => { openDb(':memory:'); });
afterEach(() => { closeDb(); });

describe('woodland magic colours', () => {
  it('moves a magic wearing an old default hue onto its woodland match, whatever the letter case, and leaves custom colours alone', () => {
    const add = getDb().prepare("INSERT INTO magic (id, name, description, color, sort_order, created_at) VALUES (?,?,?,?,?,'x')");
    add.run('a', 'A', '', '#2A78D6', 0);   // old blue, upper case
    add.run('b', 'B', '', '#eb6834', 1);   // old orange
    add.run('c', 'C', '', '#123456', 2);   // her own choice
    add.run('d', 'D', '', '#2f6fb0', 3);   // already woodland blue
    getDb().exec(legacyColorSql());
    const colors = Object.fromEntries((getDb().prepare('SELECT id, color FROM magic').all() as { id: string; color: string }[]).map((r) => [r.id, r.color]));
    expect(colors).toEqual({ a: '#2f6fb0', b: '#d2693f', c: '#123456', d: '#2f6fb0' });
  });

  it('is applied on its own when the database opens, so the migration exists and is recorded', () => {
    const done = getDb().prepare("SELECT 1 FROM _migration WHERE name = '003_woodland_magic_colors'").get();
    expect(done).toBeTruthy();
  });

  it('maps every legacy hue to a hue that exists in the new set', () => {
    const light = new Set<string>(REFERENCE_COLORS.map((c) => c.light));
    for (const to of Object.values(LEGACY_COLORS)) expect(light.has(to)).toBe(true);
  });

  it('round-trips: what is shown on a dark theme goes back to the stored light hex, and custom colours are untouched', () => {
    for (const c of REFERENCE_COLORS) expect(toLight(forTheme(c.light, 'dark'))).toBe(c.light);
    expect(toLight('#123456')).toBe('#123456');
    expect(toLight('#4A88CC')).toBe('#2f6fb0');
  });

  it('uses the validated trio as defaults and gives each hue a distinct dark step', () => {
    expect(DEFAULT_MAGIC_COLORS).toEqual(['#2f6fb0', '#d2693f', '#2f9a78']);
    expect(new Set(REFERENCE_COLORS.map((c) => c.light)).size).toBe(REFERENCE_COLORS.length);
    expect(forTheme('#2f6fb0', 'dark')).toBe('#4a88cc');
    expect(forTheme('#2f6fb0', 'light')).toBe('#2f6fb0');
  });
});
