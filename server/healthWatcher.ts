import { access, readdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { importCycleFile } from './store/healthImport.ts';
import type { ImportResult } from './store/healthImport.ts';

/**
 * Opt-in: only runs when TRACKS_HEALTH_DIR is set. Point it at the folder an iPhone Shortcut saves to in iCloud Drive
 * (Shortcuts → Tracks, which macOS keeps under the user's Library folder). Unset, nothing here touches the disk and
 * Settings offers only "Choose file…".
 *
 * Looks for the file the iPhone Shortcut saves to iCloud Drive (Shortcuts → Tracks → cycle.csv) and imports it when it
 * changes. Polls rather than watching: iCloud delivers files in its own time, a daily Shortcut doesn't need instant, and a
 * poll survives iCloud swapping the file out underneath it.
 *
 * Everything here is ASYNC and time-limited on purpose. macOS can leave a file call on a protected folder waiting
 * indefinitely for a permission answer; a synchronous call there froze the whole server at start-up (it never began
 * listening). A stuck call must only ever cost this check, never the app.
 */

export const HEALTH_DIR: string | null = process.env.TRACKS_HEALTH_DIR?.trim() || null;
export const HEALTH_FILE: string | null = HEALTH_DIR ? resolve(HEALTH_DIR, 'cycle.csv') : null;
const POLL_MS = 15 * 60 * 1000;
const GIVE_UP_MS = 8000;

export type WatchState = 'off' | 'no-folder' | 'waiting' | 'downloading' | 'blocked' | 'imported' | 'unchanged' | 'error';
export interface WatchStatus { state: WatchState; message: string; checkedAt: string | null; file: string | null; result: ImportResult | null }

const OFF = 'Automatic import is off. Set TRACKS_HEALTH_DIR to the folder the Shortcut saves to, or choose the file by hand.';
let status: WatchStatus = HEALTH_DIR ? { state: 'waiting', message: 'Not checked yet.', checkedAt: null, file: HEALTH_FILE, result: null }
  : { state: 'off', message: OFF, checkedAt: null, file: null, result: null };
export const watchStatus = (): WatchStatus => status;

function set(state: WatchState, message: string, result: ImportResult | null = null): WatchStatus {
  status = { state, message, checkedAt: new Date().toISOString(), file: HEALTH_FILE, result };
  return status;
}

const exists = (path: string) => access(path).then(() => true, () => false);
const isPermission = (err: unknown) => ['EPERM', 'EACCES'].includes((err as NodeJS.ErrnoException).code ?? '');
const BLOCKED = 'macOS is blocking this app from reading iCloud Drive. Use “Choose file…” below instead, or allow it in System Settings → Privacy & Security → Files and Folders.';

async function look(force: boolean, dir: string, file: string): Promise<WatchStatus> {
  try {
    if (!(await exists(dir))) {
      // `access` can't tell "not there" from "not allowed", so read the parent: the two need different answers.
      try {
        await readdir(dirname(dir));
      } catch (err) {
        if (isPermission(err)) return set('blocked', BLOCKED);
        return set('no-folder', 'Shortcuts’ iCloud folder wasn’t found on this Mac. Is iCloud Drive turned on, and has the Shortcuts app ever saved a file there?');
      }
      return set('no-folder', 'No file yet. The folder appears once the Shortcut has run for the first time.');
    }
    if (!(await exists(file))) {
      return (await exists(resolve(dir, '.cycle.csv.icloud')))
        ? set('downloading', 'The file is in iCloud but not downloaded to this Mac yet. Open it once in Finder, or wait for iCloud.')
        : set('waiting', 'The folder is there but cycle.csv isn’t yet. Run the Shortcut once.');
    }
    const result = importCycleFile(await readFile(file, 'utf8'), 'icloud', { force });
    return result.applied
      ? set('imported', `Imported ${result.days} bleeding days → ${result.starts} period starts (${result.added} new${result.keptManual ? `; ${result.keptManual} matched starts you’d entered, so yours were kept` : ''}).`, result)
      : set('unchanged', 'cycle.csv hasn’t changed since the last import.', result);
  } catch (err) {
    return isPermission(err) ? set('blocked', BLOCKED) : set('error', (err as Error).message);
  }
}

/** A check still waiting on the OS. A new one isn't started on top of it, or stuck calls would pile up every poll. */
let inFlight: Promise<WatchStatus> | null = null;

export async function checkHealthFile(opts: { force?: boolean; giveUpMs?: number } = {}): Promise<WatchStatus> {
  if (!HEALTH_DIR || !HEALTH_FILE) return status;
  if (!inFlight) {
    inFlight = look(opts.force ?? false, HEALTH_DIR, HEALTH_FILE).finally(() => { inFlight = null; });
  }
  const waiting = new Promise<WatchStatus>((resolveWait) => {
    setTimeout(() => resolveWait(set('blocked', 'macOS didn’t answer when this app tried to open the iCloud folder. It may be waiting for you to allow access (look for a permission pop-up), or blocking it. Use “Choose file…” in the meantime.')), opts.giveUpMs ?? GIVE_UP_MS).unref();
  });
  return Promise.race([inFlight, waiting]);
}

export function startHealthWatcher(): void {
  if (!HEALTH_DIR) return; // opt-in: no polling, no disk access
  const run = () => { checkHealthFile().catch((err: Error) => console.error('[health]', err.message)); };
  run(); // not awaited: start-up never waits on iCloud
  setInterval(run, POLL_MS).unref();
}
