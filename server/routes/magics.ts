import { Router } from 'express';
import { z } from 'zod';
import { MagicInputSchema, MAGIC_COUNT } from '../../shared/types.ts';
import { deleteProposedSkill, listMagics, listSkills, mergeSkill, setupMagics, updateMagic, updateSkill } from '../store/magics.ts';
import { ValidationError } from '../util.ts';

export const magicsRouter = Router();

/** Magics and their skills together — the Field Guide, and everything that needs names and colours. */
magicsRouter.get('/', (_req, res) => {
  res.json({ magics: listMagics(), skills: listSkills() });
});

magicsRouter.post('/setup', (req, res) => {
  const parsed = z.array(MagicInputSchema).length(MAGIC_COUNT).safeParse(req.body);
  if (!parsed.success) throw new ValidationError(`Give each of the ${MAGIC_COUNT} magics a name and a colour.`);
  res.json(setupMagics(parsed.data));
});

magicsRouter.put('/:id', (req, res) => {
  const parsed = MagicInputSchema.safeParse(req.body);
  if (!parsed.success) throw new ValidationError('A magic needs a name and a colour.');
  res.json(updateMagic(String(req.params.id), parsed.data));
});

const SkillPatch = z.object({
  name: z.string().max(80).optional(),
  description: z.string().max(300).optional(),
  status: z.enum(['proposed', 'confirmed']).optional(),
});

magicsRouter.patch('/skills/:id', (req, res) => {
  const parsed = SkillPatch.safeParse(req.body);
  if (!parsed.success) throw new ValidationError('That change to the skill is not valid.');
  res.json(updateSkill(String(req.params.id), parsed.data));
});

magicsRouter.post('/skills/:id/merge', (req, res) => {
  const parsed = z.object({ intoId: z.string() }).safeParse(req.body);
  if (!parsed.success) throw new ValidationError('Pick a skill to merge into.');
  res.json(mergeSkill(String(req.params.id), parsed.data.intoId));
});

magicsRouter.delete('/skills/:id', (req, res) => {
  deleteProposedSkill(String(req.params.id));
  res.status(204).end();
});
