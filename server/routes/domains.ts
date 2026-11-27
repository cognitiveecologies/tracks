import { Router } from 'express';
import { z } from 'zod';
import { proposeDomains } from '../domainAnalysis.ts';
import { applyDomains, deleteDomain, domainsOverview, renameDomain } from '../store/domains.ts';
import { ValidationError } from '../util.ts';
import { ApplyDomainsSchema } from '../../shared/types.ts';

export const domainsRouter = Router();

domainsRouter.get('/', (_req, res) => { res.json(domainsOverview()); });

/** Ask Claude to group the unsorted labels. Nothing is saved until she applies. */
domainsRouter.post('/propose', async (_req, res) => {
  try {
    res.json(await proposeDomains());
  } catch (err) {
    if (err instanceof ValidationError) throw err;
    res.status(502).json({ error: (err as Error).message });
  }
});

domainsRouter.post('/apply', (req, res) => {
  const parsed = ApplyDomainsSchema.safeParse(req.body);
  if (!parsed.success) throw new ValidationError('Each domain needs a name and at least one activity.');
  const result = applyDomains(parsed.data);
  res.json({ ...result, overview: domainsOverview() });
});

domainsRouter.put('/:id', (req, res) => {
  const parsed = z.object({ name: z.string().max(40) }).safeParse(req.body);
  if (!parsed.success) throw new ValidationError('A domain needs a name.');
  renameDomain(String(req.params.id), parsed.data.name);
  res.json(domainsOverview());
});

domainsRouter.delete('/:id', (req, res) => {
  deleteDomain(String(req.params.id));
  res.json(domainsOverview());
});
