import { claudeClient } from './agents/oneshot.ts';
import type { AiClient } from './agents/oneshot.ts';
import { ValidationError } from './util.ts';
import { listKeptDomains, normLabel, unsortedLabels } from './store/domains.ts';
import { DomainGroupingSchema } from '../shared/types.ts';
import type { Domain, DomainProposal, LabelStat } from '../shared/types.ts';

/** A model alias, not an id — see agents/oneshot.ts. */
const MODEL = 'sonnet' as const;
const MAX_LABELS = 250;

export function buildDomainPrompt(labels: LabelStat[], kept: Domain[]): string {
  const list = labels.map((l) => `- ${l.label} (${l.count}×, ${Math.round(l.minutes / 60 * 10) / 10}h)`).join('\n');
  const existing = kept.length ? kept.map((d) => `- ${d.name}`).join('\n') : '(none yet)';
  return `Someone has been recording how she spends her days. Below are the activity labels from her timeline, with how often each came up and the total time. Group them into the broad "domains" of her life they belong to, so she can see where her time goes.

DOMAINS SHE ALREADY HAS:
${existing}

ACTIVITY LABELS:
${list}

Reply with ONLY a JSON object (no prose, no code fence):
{ "domains": [ { "name": string, "labels": [string, ...] } ] }

RULES
- Aim for roughly 4 to 9 domains in total. A domain needs real weight; don't make one for a single odd label — leave such a label out instead.
- A label that fits a domain she already has goes in that domain, using its exact name. Otherwise name a new domain in 1 to 3 plain words, shaped by what her labels actually are (don't force a generic scheme onto them).
- Copy every label exactly as written above, and put each in at most one domain. Leave out any label that fits nowhere.
- Group by what the activity is for in her life, not by when it happened.`;
}

/**
 * Checks Claude's grouping against the labels that really exist: unknown labels are dropped, a label can be in only one
 * domain, same-named domains are merged, and a name matching a kept domain points at it.
 */
export function toDomainProposals(reply: { domains: { name: string; labels: string[] }[] }, labels: LabelStat[], kept: Domain[]): DomainProposal[] {
  const byNorm = new Map(labels.map((l) => [normLabel(l.label), l]));
  const taken = new Set<string>();
  const out = new Map<string, DomainProposal>();
  for (const d of reply.domains) {
    const key = normLabel(d.name);
    if (!key) continue;
    for (const raw of d.labels) {
      const k = normLabel(raw);
      const stat = byNorm.get(k);
      if (!stat || taken.has(k)) continue;
      taken.add(k);
      let group = out.get(key);
      if (!group) {
        group = { name: d.name.trim(), existingId: kept.find((x) => normLabel(x.name) === key)?.id ?? null, labels: [] };
        out.set(key, group);
      }
      group.labels.push(stat);
    }
  }
  return [...out.values()].sort((a, b) => b.labels.reduce((n, l) => n + l.minutes, 0) - a.labels.reduce((n, l) => n + l.minutes, 0));
}

export async function proposeDomains(ai: AiClient = claudeClient): Promise<DomainProposal[]> {
  const labels = unsortedLabels().slice(0, MAX_LABELS);
  if (labels.length === 0) throw new ValidationError('Everything is already sorted into a domain.');
  const kept = listKeptDomains();
  const reply = await ai.json(buildDomainPrompt(labels, kept), DomainGroupingSchema, { model: MODEL });
  return toDomainProposals(reply, labels, kept);
}
