import { useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import { LOOKBACK_DAYS } from '../../shared/health.ts';
import { api } from '../lib/api.ts';
import type { ImportResult } from '../lib/api.ts';
import { useImportStatus, useRefreshAll } from '../lib/hooks.ts';

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function describe(r: ImportResult): string {
  if (!r.applied) return 'That file was already imported.';
  const kept = r.keptManual ? ` ${r.keptManual} matched a start you’d entered by hand, so yours was kept.` : '';
  return `Read ${r.days} bleeding days → ${r.starts} period starts; ${r.added} new.${kept}`;
}

/** Cycle starts from Clue, by way of Apple Health and an iPhone Shortcut. */
export function HealthImport() {
  const info = useImportStatus();
  const refresh = useRefreshAll();
  const file = useRef<HTMLInputElement>(null);
  const scan = useMutation({ mutationFn: api.scanImport, onSuccess: refresh });
  const upload = useMutation({ mutationFn: async (f: File) => api.uploadImport(await f.text()), onSuccess: refresh });

  const watch = scan.data?.watch ?? info.data?.watch;
  const last = scan.data?.last ?? upload.data?.last ?? info.data?.last;
  const watching = watch ? watch.state !== 'off' : false;

  return (
    <section className="card" id="health">
      <h2>From Clue, through Apple Health</h2>
      <p className="muted">
        Clue can write your periods to Apple Health, and a small Shortcut on your iPhone can save them as a CSV file.
        Choose that file here, or set <code>TRACKS_HEALTH_DIR</code> to the folder it lands in and this app picks it up by itself.
        Imported starts sit alongside the ones you add by hand — yours win when they overlap.
      </p>

      <dl className="status">
        {watching && <dt>The file</dt>}
        {watching && <dd>{watch ? <><span className={watch.state === 'error' || watch.state === 'blocked' ? 'error' : ''}>{watch.message}</span>{watch.checkedAt && <span className="muted small"> Checked {when(watch.checkedAt)}.</span>}</> : 'Checking…'}</dd>}
        <dt>Last import</dt>
        <dd>{last ? `${when(last.importedAt)} · ${last.days} bleeding days, ${last.starts} starts (${last.source === 'icloud' ? 'from iCloud' : 'chosen by hand'})` : 'None yet.'}</dd>
      </dl>

      <div className="row">
        {watching && <button type="button" className="btn" disabled={scan.isPending} onClick={() => scan.mutate()}>{scan.isPending ? 'Checking…' : 'Check now'}</button>}
        <input ref={file} type="file" accept=".csv,.txt,text/csv,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = ''; }} />
        <button type="button" className="btn ghost" disabled={upload.isPending} onClick={() => file.current?.click()}>Choose file…</button>
      </div>
      {scan.isError && <p className="error">{(scan.error as Error).message}</p>}
      {upload.isError && <p className="error" role="alert">{(upload.error as Error).message}</p>}
      {upload.data && <p className="ok">{describe(upload.data.result)}</p>}

      <details className="how">
        <summary>Set up the Shortcut (once, on your iPhone)</summary>
        <ol>
          <li><strong>In Clue</strong>, open the menu (top right of Cycle view) → <em>Settings</em> → <em>Apple Health</em>. That takes you to your iPhone’s Health settings: <em>Data Access &amp; Devices</em> → <em>Clue</em> → allow it to share your cycle data. <strong>Clue only sends periods you log after you turn this on</strong> — earlier cycles don’t carry over, so add those by hand under “Your cycle” above.</li>
          <li><strong>In Shortcuts</strong>, make a new shortcut called “Tracks cycle”.</li>
          <li>Add <em>Find Health Samples</em>: Type <em>Menstrual Flow</em> (it may sit under Cycle Tracking; if your version of Shortcuts doesn’t offer it, this route isn’t available to you), Start Date <em>is in the last {LOOKBACK_DAYS} days</em>, sorted by Start Date, no limit.</li>
          <li>Add <em>Repeat with Each</em> on those samples. Inside, add <em>Format Date</em> on the sample’s Start Date, with a <em>Custom</em> format of <code>yyyy-MM-dd</code>. Then add a <em>Text</em> action: the formatted date, a comma, and the sample’s Value. The dates must be in exactly this form — the app refuses anything else, because 5/11 could mean two different days.</li>
          <li>After the loop, add <em>Combine Text</em> on the repeat results, joined by <em>New Lines</em>.</li>
          <li>Add <em>Save File</em>: destination iCloud Drive → Shortcuts → a folder named <code>Tracks</code>, file name <code>cycle.csv</code>, <em>Ask Where to Save</em> off, <em>Overwrite If File Exists</em> on.</li>
          <li>Run it once. In the <strong>Automation</strong> tab, add a daily <em>Time of Day</em> automation that runs it, with <em>Run Immediately</em>.</li>
        </ol>
        <p className="muted small">
          The file shows up on a Mac at <code>iCloud Drive/Shortcuts/Tracks/cycle.csv</code>; that is the folder to give <code>TRACKS_HEALTH_DIR</code>. The Shortcuts app’s wording can differ a little between iOS
          versions; if a step doesn’t match, the goal is just one line per bleeding day: <code>2026-10-28,Medium</code>.
        </p>
      </details>
    </section>
  );
}
