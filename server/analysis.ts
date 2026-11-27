import { claudeClient } from './agents/oneshot.ts';
import type { AiClient } from './agents/oneshot.ts';
import { newId, ValidationError } from './util.ts';
import { listKeptDomains } from './store/domains.ts';
import { listMagics, listSkills } from './store/magics.ts';
import { ExtractionSchema } from '../shared/types.ts';
import { spanMinutes, formatDay } from '../shared/dates.ts';
import type { DateStr } from '../shared/dates.ts';
import type { Domain, Extraction, Magic, Proposal, ProposalNewSkill, ProposalSighting, SkillWithStats } from '../shared/types.ts';

/**
 * The evening talk-through → a proposal for the user to review. Claude only reads and
 * suggests; nothing here writes to the database. The cycle phase is deliberately
 * NOT given to Claude: the whole point is to see whether the phase shows up in the
 * data, and a model that knows the phase will quietly rate the days to fit it.
 */

/** A model alias, not an id — see agents/oneshot.ts. */
export const ANALYSIS_MODEL = 'sonnet' as const;

const DEFAULT_UNTIMED_MINUTES = 30;

export function buildPrompt(
  date: DateStr,
  transcript: string,
  magics: Magic[],
  skills: SkillWithStats[],
  domains: Domain[],
): string {
  const magicBlock = magics.map((m) => {
    const mine = skills.filter((s) => s.magicId === m.id);
    const skillLines = mine.length
      ? mine.map((s) => `    - skill id=${s.id} · ${s.name}${s.description ? ` — ${s.description}` : ''} (${s.status})`).join('\n')
      : '    (no skills discovered yet)';
    return `  - magic id=${m.id} · ${m.name}${m.description ? ` — ${m.description}` : ''}\n${skillLines}`;
  }).join('\n');

  const domainBlock = domains.length
    ? domains.map((d) => `  - domain id=${d.id} · ${d.name}`).join('\n')
    : '  (none yet — leave domainId null)';

  return `You are helping someone study how her own mind works. She has three "magics": distinct ways her mind is capable. She names and describes them herself. Each magic holds skills, and she is discovering those skills over time from what she tells you — nobody has listed them for her. Every evening she talks through her day. Turn what she said into structured data.

DATE: ${formatDay(date, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}

HER MAGICS AND THE SKILLS FOUND SO FAR:
${magicBlock}

HER LIFE DOMAINS:
${domainBlock}

WHAT SHE SAID:
"""
${transcript.trim()}
"""

Reply with ONLY a JSON object (no prose, no code fence) with this shape:
{
  "blocks": [ { "id": "b1", "start": "HH:MM"|null, "end": "HH:MM"|null, "approximate": boolean, "minutes": number|null, "label": string, "note": string|null, "domainId": string|null } ],
  "readings": [ { "magicId": string, "felt": number|null, "reason": string } ],
  "sightings": [ { "blockId": string|null, "skillId": string|null, "newSkill": { "magicId": string, "name": string, "description": string }|null, "evidence": string } ],
  "notes": string|null
}

RULES
- blocks: the stretches of her day, in the order she told them, each with an id "b1", "b2", "b3"… in that order. 24-hour clock. Use only times she actually gave; if she gave none, start and end are null and "minutes" is your best estimate from her words ("a couple of hours" = 120, "quick" = 15). Never invent times to make the day look complete. "approximate" is true whenever a time or length is a rough guess — "around seven", "about an hour", "by ten", "a couple of hours", or no time given at all — and false only when she stated a clear time or length. "label" is a short plain description of the activity with no pronouns ("Wrote the middle section of the chapter"). "note" is only for something she said about that stretch that the label loses. "domainId" is one of the domain ids above, or null.
- readings: exactly one entry per magic, using that magic's id. "felt" is 0 to 10 for how strong and available that magic felt TODAY, judged only from her own words about how her mind felt and worked (0 = absent, 5 = ordinary, 10 = unusually strong). If she said nothing that bears on a magic, "felt" is null — never guess a middle number to be safe. "reason" is one short sentence addressed to her as "you", pointing at what she said.
- sightings: moments where a skill of one of her magics was clearly at work. If it matches a skill above, give its id as "skillId" and set "newSkill" to null. Only if it is genuinely a distinct way of using her mind that no skill above covers, set "skillId" to null and describe a "newSkill": a name of 2 to 4 words for the mental action (what her mind was doing, not the topic), a one-line description, and the magic it best belongs to. Be sparing — a few good sightings are worth more than many weak ones, and one skill should not be proposed twice under different names. "blockId" is the id of the block during which it happened — check that block's label really is the stretch she was describing — or null if it isn't tied to one. "evidence" is a short quote or close paraphrase of her own words (under 25 words).
- notes: addressed to her as "you", at most two short sentences, and only about what is missing or unclear in what she said (a stretch of the day she skipped, a time she didn't give). Never describe your own process, block ids or corrections. Null if there is nothing to flag.
- Do not diagnose, interpret her hormones or her cycle, or comment on her. Stay with what she said.`;
}

/** Same skill proposed twice in one reply under near-identical names: keep one. */
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

export function toProposal(
  date: DateStr,
  extraction: Extraction,
  magics: Magic[],
  skills: SkillWithStats[],
  domains: Domain[],
): Proposal {
  const magicIds = new Set(magics.map((m) => m.id));
  const skillById = new Map(skills.map((s) => [s.id, s]));
  const domainIds = new Set(domains.map((d) => d.id));

  const blocks = extraction.blocks.map((b) => {
    const span = spanMinutes(b.start, b.end);
    const timed = span !== null && span > 0;
    return {
      key: newId(),
      start: b.start,
      end: b.end,
      minutes: timed ? span : Math.round(b.minutes ?? DEFAULT_UNTIMED_MINUTES),
      approx: !timed || b.approximate,
      label: b.label.trim(),
      note: b.note?.trim() || null,
      domainId: b.domainId && domainIds.has(b.domainId) ? b.domainId : null,
    };
  });

  // One reading per magic: whatever Claude gave for it, or an honest blank.
  const readings = magics.map((m) => {
    const given = extraction.readings.find((r) => r.magicId === m.id);
    const felt = given?.felt == null ? null : Math.round(given.felt * 2) / 2;
    return { magicId: m.id, felt, suggested: felt, reason: given?.reason?.trim() ?? '' };
  });

  // Sightings find their block by Claude's own id. An id used twice is ambiguous, so it points nowhere.
  const idCounts = new Map<string, number>();
  for (const b of extraction.blocks) idCounts.set(b.id, (idCounts.get(b.id) ?? 0) + 1);
  const keyById = new Map<string, string>();
  extraction.blocks.forEach((b, i) => { if (idCounts.get(b.id) === 1) keyById.set(b.id, blocks[i]!.key); });

  const newSkills: ProposalNewSkill[] = [];
  const sightings: ProposalSighting[] = [];
  for (const s of extraction.sightings) {
    const blockKey = s.blockId !== null ? keyById.get(s.blockId) ?? null : null;
    if (s.skillId && skillById.has(s.skillId)) {
      sightings.push({ key: newId(), blockKey, skillId: s.skillId, newSkillKey: null, evidence: s.evidence.trim() });
      continue;
    }
    if (!s.newSkill || !magicIds.has(s.newSkill.magicId)) continue;

    // Claude re-proposed something that already exists by name: point at the real one.
    const existing = skills.find((k) => k.magicId === s.newSkill!.magicId && norm(k.name) === norm(s.newSkill!.name));
    if (existing) {
      sightings.push({ key: newId(), blockKey, skillId: existing.id, newSkillKey: null, evidence: s.evidence.trim() });
      continue;
    }
    let proposed = newSkills.find((k) => k.magicId === s.newSkill!.magicId && norm(k.name) === norm(s.newSkill!.name));
    if (!proposed) {
      proposed = { key: newId(), magicId: s.newSkill.magicId, name: s.newSkill.name.trim(), description: s.newSkill.description.trim() };
      newSkills.push(proposed);
    }
    sightings.push({ key: newId(), blockKey, skillId: null, newSkillKey: proposed.key, evidence: s.evidence.trim() });
  }

  return { date, blocks, readings, newSkills, sightings, notes: extraction.notes?.trim() || null };
}

export async function analyzeDay(date: DateStr, transcript: string, ai: AiClient = claudeClient): Promise<Proposal> {
  if (transcript.trim().length < 20) throw new ValidationError('Tell me a bit more about your day first.');
  const magics = listMagics();
  if (magics.length === 0) throw new ValidationError('Name your three magics first.');
  const skills = listSkills();
  const domains = listKeptDomains();

  const extraction = await ai.json(buildPrompt(date, transcript, magics, skills, domains), ExtractionSchema, { model: ANALYSIS_MODEL });
  return toProposal(date, extraction, magics, skills, domains);
}
