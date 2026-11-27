import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { LEGACY_COLORS } from '../shared/palette.ts';
import { dirname, resolve } from 'node:path';

/**
 * The only file that touches SQLite directly. Uses Node's built-in
 * `node:sqlite` — no native compile step, nothing to break on a fresh
 * `npm install` or a Node upgrade.
 */

/**
 * ONE home for the user's data: `./data` in the folder the server runs from, unless TRACKS_HOME points elsewhere
 * (TRACKS_DATA_DIR, TRACKS_BACKUPS_DIR and TRACKS_DB override the parts). Tests use :memory:; anything that must not
 * touch the real journal sets TRACKS_DB.
 */
export const TRACKS_HOME = resolve(process.env.TRACKS_HOME || 'data');
export const DATA_DIR = process.env.TRACKS_DATA_DIR || TRACKS_HOME;
export const BACKUPS_DIR = process.env.TRACKS_BACKUPS_DIR || resolve(TRACKS_HOME, 'backups');

let db: DatabaseSync;

export function getDb(): DatabaseSync {
  if (!db) throw new Error('Database not open. Call openDb() first.');
  return db;
}

export function openDb(file?: string): DatabaseSync {
  const path = file ?? process.env.TRACKS_DB ?? resolve(DATA_DIR, 'tracks.db');
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });

  db = new DatabaseSync(path);
  // WAL survives an ungraceful shutdown; FULL sync means a saved day is on disk before the request returns.
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = FULL');
  db.exec('PRAGMA foreign_keys = ON');

  migrate(db);
  return db;
}

export function closeDb(): void {
  if (db) {
    db.close();
    db = undefined as unknown as DatabaseSync;
  }
}

/** node:sqlite returns null-prototype rows; spread them into plain objects so JSON, equality and toEqual behave. */
export function plainAll<T>(rows: unknown[]): T[] {
  return rows.map((r) => ({ ...(r as object) }) as T);
}
export function plainGet<T>(row: unknown): T | undefined {
  return row === undefined || row === null ? undefined : ({ ...(row as object) } as T);
}

/** Runs `fn` in one transaction — everything or nothing. */
export function transaction<T>(fn: () => T): T {
  const d = getDb();
  d.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    d.exec('COMMIT');
    return out;
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
}

/** Ordered, append-only. Never edit a migration that has shipped — add a new one. */
const MIGRATIONS: { name: string; sql: string }[] = [
  {
    name: '001_initial',
    sql: `
      CREATE TABLE magic (
        id          TEXT PRIMARY KEY,
        name        TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        color       TEXT NOT NULL,
        animal      TEXT,
        sort_order  REAL NOT NULL DEFAULT 0,
        created_at  TEXT NOT NULL
      );

      CREATE TABLE skill (
        id          TEXT PRIMARY KEY,
        magic_id    TEXT NOT NULL REFERENCES magic(id) ON DELETE CASCADE,
        name        TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        status      TEXT NOT NULL CHECK (status IN ('proposed','confirmed','merged')),
        merged_into TEXT REFERENCES skill(id),
        first_seen  TEXT NOT NULL,
        created_at  TEXT NOT NULL
      );
      CREATE INDEX skill_magic ON skill(magic_id);

      CREATE TABLE domain (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        color      TEXT,
        status     TEXT NOT NULL CHECK (status IN ('proposed','kept')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE day (
        date       TEXT PRIMARY KEY,
        transcript TEXT NOT NULL DEFAULT '',
        status     TEXT NOT NULL CHECK (status IN ('draft','saved')),
        updated_at TEXT NOT NULL
      );

      CREATE TABLE time_block (
        id         TEXT PRIMARY KEY,
        date       TEXT NOT NULL REFERENCES day(date) ON DELETE CASCADE,
        start      TEXT,
        end        TEXT,
        minutes    INTEGER NOT NULL,
        approx     INTEGER NOT NULL DEFAULT 0,
        label      TEXT NOT NULL,
        note       TEXT,
        domain_id  TEXT REFERENCES domain(id) ON DELETE SET NULL,
        sort_order REAL NOT NULL DEFAULT 0
      );
      CREATE INDEX time_block_date ON time_block(date);

      CREATE TABLE skill_sighting (
        id       TEXT PRIMARY KEY,
        date     TEXT NOT NULL REFERENCES day(date) ON DELETE CASCADE,
        skill_id TEXT NOT NULL REFERENCES skill(id) ON DELETE CASCADE,
        block_id TEXT REFERENCES time_block(id) ON DELETE CASCADE,
        evidence TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX skill_sighting_date ON skill_sighting(date);
      CREATE INDEX skill_sighting_skill ON skill_sighting(skill_id);

      CREATE TABLE magic_reading (
        date      TEXT NOT NULL REFERENCES day(date) ON DELETE CASCADE,
        magic_id  TEXT NOT NULL REFERENCES magic(id) ON DELETE CASCADE,
        felt      REAL NOT NULL,
        suggested REAL,
        reason    TEXT,
        PRIMARY KEY (date, magic_id)
      );

      CREATE TABLE cycle_start (
        id         TEXT PRIMARY KEY,
        start_date TEXT NOT NULL UNIQUE,
        source     TEXT NOT NULL CHECK (source IN ('manual','health')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE setting (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE agent_run (
        id             TEXT PRIMARY KEY,
        agent_id       TEXT NOT NULL,
        session_id     TEXT,
        credential     TEXT NOT NULL,
        api_key_source TEXT,
        result_subtype TEXT NOT NULL,
        cost_usd       REAL,
        created_at     TEXT NOT NULL
      );
    `,
  },
  {
    name: '002_health_import',
    sql: `
      -- One row per distinct file ever imported, so the same file is never applied twice.
      CREATE TABLE health_import (
        hash        TEXT PRIMARY KEY,
        imported_at TEXT NOT NULL,
        source      TEXT NOT NULL CHECK (source IN ('icloud','upload')),
        day_count   INTEGER NOT NULL,
        start_count INTEGER NOT NULL
      );
    `,
  },
  {
    name: '003_woodland_magic_colors',
    sql: legacyColorSql(),
  },
];

/** Moves any magic still wearing a previous default hue onto the matching woodland hue. A custom colour is left alone. */
export function legacyColorSql(): string {
  return Object.entries(LEGACY_COLORS)
    .map(([from, to]) => `UPDATE magic SET color = '${to}' WHERE lower(color) = '${from}';`)
    .join('\n');
}

function migrate(d: DatabaseSync): void {
  d.exec('CREATE TABLE IF NOT EXISTS _migration (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const applied = new Set(plainAll<{ name: string }>(d.prepare('SELECT name FROM _migration').all()).map((r) => r.name));
  for (const m of MIGRATIONS) {
    if (applied.has(m.name)) continue;
    d.exec('BEGIN');
    try {
      d.exec(m.sql);
      d.prepare('INSERT INTO _migration (name, applied_at) VALUES (?, ?)').run(m.name, new Date().toISOString());
      d.exec('COMMIT');
    } catch (err) {
      d.exec('ROLLBACK');
      throw err;
    }
  }
}

export function getSetting(key: string): string | null {
  const row = plainGet<{ value: string }>(getDb().prepare('SELECT value FROM setting WHERE key = ?').get(key));
  return row?.value ?? null;
}

export function setSetting(key: string, value: string): void {
  getDb()
    .prepare('INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value);
}
