import { Router } from 'express';
import { z } from 'zod';
import { analyzeDay } from '../analysis.ts';
import { deleteDay, getDay, listDaySummaries, saveDay, saveTranscript } from '../store/days.ts';
import { ValidationError } from '../util.ts';
import { SaveDaySchema } from '../../shared/types.ts';
import { isDateStr } from '../../shared/dates.ts';

export const daysRouter = Router();

function dateParam(value: unknown): string {
  const date = String(value);
  if (!isDateStr(date)) throw new ValidationError('That is not a date.');
  return date;
}

/** The Trail: saved days, newest first. */
daysRouter.get('/', (req, res) => {
  const before = typeof req.query.before === 'string' && isDateStr(req.query.before) ? req.query.before : undefined;
  res.json(listDaySummaries(60, before));
});

daysRouter.get('/:date', (req, res) => {
  res.json(getDay(dateParam(req.params.date)));
});

/** Autosave of the words so far. */
daysRouter.put('/:date/transcript', (req, res) => {
  const parsed = z.object({ transcript: z.string().max(100_000) }).safeParse(req.body);
  if (!parsed.success) throw new ValidationError('That transcript is too long.');
  saveTranscript(dateParam(req.params.date), parsed.data.transcript);
  res.status(204).end();
});

/**
 * Read the words and propose a day. The words are kept first, so a failed or
 * rate-limited Claude call loses nothing. Nothing else is written.
 */
daysRouter.post('/:date/analyze', async (req, res) => {
  const date = dateParam(req.params.date);
  const parsed = z.object({ transcript: z.string().max(100_000) }).safeParse(req.body);
  if (!parsed.success) throw new ValidationError('That transcript is too long.');
  saveTranscript(date, parsed.data.transcript);
  try {
    res.json(await analyzeDay(date, parsed.data.transcript));
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    res.status(502).json({ error: (err as Error).message });
  }
});

daysRouter.put('/:date', (req, res) => {
  const parsed = SaveDaySchema.safeParse(req.body);
  if (!parsed.success) throw new ValidationError('Something in that day could not be saved: ' + parsed.error.issues[0]?.message);
  res.json(saveDay(dateParam(req.params.date), parsed.data));
});

daysRouter.delete('/:date', (req, res) => {
  deleteDay(dateParam(req.params.date));
  res.status(204).end();
});
