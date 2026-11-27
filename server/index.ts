import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';

import { openDb } from './db.ts';
import { startBackups } from './backup.ts';
import { startHealthWatcher } from './healthWatcher.ts';
import { ValidationError } from './util.ts';
import { lastRun } from './agents/runtime.ts';
import { deepgramKey, dictationRouter } from './routes/dictation.ts';
import { magicsRouter } from './routes/magics.ts';
import { daysRouter } from './routes/days.ts';
import { cyclesRouter } from './routes/cycles.ts';
import { weatherRouter } from './routes/weather.ts';
import { domainsRouter } from './routes/domains.ts';
import type { HealthStatus } from '../shared/types.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
// Deliberately NOT `PORT`: that belongs to Vite, and the API silently binding
// to the same port is a maddening thing to debug.
const PORT = Number(process.env.API_PORT ?? 6478);

openDb();
startBackups();
startHealthWatcher();

const app = express();
app.use(express.json({ limit: '2mb' }));

app.use('/api/magics', magicsRouter);
app.use('/api/days', daysRouter);
app.use('/api/cycles', cyclesRouter);
app.use('/api/weather', weatherRouter);
app.use('/api/domains', domainsRouter);
app.use('/api/dictation', dictationRouter);

app.get('/api/health', (_req, res) => {
  const body: HealthStatus = { ok: true, dictationConfigured: deepgramKey() !== null, claude: lastRun() };
  res.json(body);
});

const DIST = resolve(ROOT, 'dist');
if (existsSync(DIST)) {
  app.use(express.static(DIST));
  // SPA fallback — anything that isn't an API route renders the app.
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) { next(); return; }
    res.sendFile(resolve(DIST, 'index.html'));
  });
}

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof ValidationError) { res.status(400).json({ error: err.message }); return; }
  console.error('[error]', err);
  res.status(500).json({ error: err.message });
});

// Localhost only: this holds a private journal of someone's days and nothing here is authenticated.
const server = app.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  Tracks is open: http://localhost:${PORT}`);
  if (!existsSync(DIST)) console.log(`  dev mode — the UI is served by Vite on :${process.env.PORT ?? 6473}`);
  console.log('');
});

/** Without this, a second copy dies quietly into a log and the UI talks to the older server instead. */
server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  Port ${PORT} is already in use — is Tracks already running?\n`);
    process.exit(1);
  }
  throw err;
});
