import { Router } from 'express';
import { z } from 'zod';
import { addCycleStart, listCycleStarts, periodLength, removeCycleStart, setPeriodLength } from '../store/cycles.ts';
import { importCycleFile, lastImport } from '../store/healthImport.ts';
import { checkHealthFile, watchStatus } from '../healthWatcher.ts';
import { cycleInfoFor, averageCycleLength } from '../../shared/cycle.ts';
import { localDate } from '../../shared/dates.ts';
import { ValidationError } from '../util.ts';

export const cyclesRouter = Router();

/** Everything the cycle UI needs in one read, including where today falls. */
function overview() {
  const starts = listCycleStarts();
  const dates = starts.map((s) => s.startDate);
  return {
    starts,
    periodLength: periodLength(),
    averageLength: averageCycleLength(dates),
    today: cycleInfoFor(localDate(), dates, { periodLength: periodLength() }),
  };
}

cyclesRouter.get('/', (_req, res) => { res.json(overview()); });

cyclesRouter.post('/starts', (req, res) => {
  const parsed = z.object({ startDate: z.string() }).safeParse(req.body);
  if (!parsed.success) throw new ValidationError('That is not a date.');
  addCycleStart(parsed.data.startDate, 'manual');
  res.json(overview());
});

cyclesRouter.delete('/starts/:id', (req, res) => {
  removeCycleStart(String(req.params.id));
  res.json(overview());
});

cyclesRouter.put('/period-length', (req, res) => {
  const parsed = z.object({ days: z.number().int() }).safeParse(req.body);
  if (!parsed.success) throw new ValidationError('Period length should be a whole number of days.');
  setPeriodLength(parsed.data.days);
  res.json(overview());
});

/* ---- Apple Health import ---- */

cyclesRouter.get('/import', (_req, res) => { res.json({ watch: watchStatus(), last: lastImport() }); });

/** "Check now": looks at the iCloud file again, re-applying it even if unchanged. */
cyclesRouter.post('/import/scan', async (_req, res) => {
  res.json({ watch: await checkHealthFile({ force: true }), last: lastImport(), overview: overview() });
});

/** The fallback for when iCloud can't be read: choose the file by hand. */
cyclesRouter.post('/import/upload', (req, res) => {
  const parsed = z.object({ text: z.string().max(2_000_000) }).safeParse(req.body);
  if (!parsed.success) throw new ValidationError('That file is too large to be a cycle export.');
  const result = importCycleFile(parsed.data.text, 'upload', { force: true });
  res.json({ result, last: lastImport(), overview: overview() });
});
