import { getDb, plainAll, plainGet, transaction } from '../db.ts';
import { newId, now, ValidationError } from '../util.ts';
import { DOMAIN_READY_DAYS } from '../../shared/types.ts';
import type { ApplyDomains, Domain, DomainsOverview, DomainStat, LabelStat } from '../../shared/types.ts';

/** Labels match without regard to case, spacing or stray whitespace — Claude won't always spell "Client calls" the same way twice. */
export const normLabel = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ');

export function listKeptDomains(): Domain[] {
  return plainAll<Domain>(getDb().prepare("SELECT id, name, color, status FROM domain WHERE status = 'kept' ORDER BY name").all());
}

export function listDomainStats(): DomainStat[] {
  return plainAll<DomainStat>(getDb().prepare(`
    SELECT d.id AS id, d.name AS name, d.color AS color, d.status AS status,
      (SELECT COUNT(*) FROM time_block b WHERE b.domain_id = d.id) AS blocks,
      (SELECT COALESCE(SUM(b.minutes), 0) FROM time_block b WHERE b.domain_id = d.id) AS minutes
    FROM domain d WHERE d.status = 'kept' ORDER BY minutes DESC, d.name
  `).all());
}

export function savedDayCount(): number {
  return (getDb().prepare("SELECT COUNT(*) AS n FROM day WHERE status = 'saved'").get() as { n: number }).n;
}

/** Distinct activity labels on blocks that belong to no domain yet, biggest first. */
export function unsortedLabels(): LabelStat[] {
  const rows = plainAll<{ label: string; minutes: number }>(
    getDb().prepare("SELECT b.label AS label, b.minutes AS minutes FROM time_block b JOIN day d ON d.date = b.date WHERE b.domain_id IS NULL AND d.status = 'saved'").all(),
  );
  const groups = new Map<string, LabelStat>();
  for (const r of rows) {
    const key = normLabel(r.label);
    const g = groups.get(key);
    if (g) { g.count += 1; g.minutes += r.minutes; } else groups.set(key, { label: r.label.trim(), count: 1, minutes: r.minutes });
  }
  return [...groups.values()].sort((a, b) => b.minutes - a.minutes || a.label.localeCompare(b.label));
}

export function domainsOverview(): DomainsOverview {
  const labels = unsortedLabels();
  const savedDays = savedDayCount();
  return {
    domains: listDomainStats(),
    unsorted: { blocks: labels.reduce((n, l) => n + l.count, 0), labels: labels.length, minutes: labels.reduce((n, l) => n + l.minutes, 0) },
    savedDays,
    ready: savedDays >= DOMAIN_READY_DAYS && labels.length > 0,
  };
}

/**
 * Creates (or reuses, by name) each domain and files every still-unsorted block whose label is in its group.
 * Blocks already in a domain are never moved: what she's sorted stays sorted.
 */
export function applyDomains(input: ApplyDomains): { domains: number; blocks: number } {
  return transaction(() => {
    const d = getDb();
    const existing = new Map(listKeptDomains().map((x) => [normLabel(x.name), x]));
    const unsorted = plainAll<{ id: string; label: string }>(
      d.prepare("SELECT b.id AS id, b.label AS label FROM time_block b WHERE b.domain_id IS NULL").all(),
    );
    let blocks = 0;
    const touched = new Set<string>();
    for (const group of input.groups) {
      const key = normLabel(group.name);
      let domain = existing.get(key);
      if (!domain) {
        const id = newId();
        // No colour: the magics own the colour channel, and a domain sharing a blue with one of them would mislead.
        d.prepare("INSERT INTO domain (id, name, color, status, created_at) VALUES (?,?,NULL,'kept',?)").run(id, group.name.trim(), now());
        domain = { id, name: group.name.trim(), color: null, status: 'kept' };
        existing.set(key, domain);
      }
      touched.add(domain.id);
      const wanted = new Set(group.labels.map(normLabel));
      for (const b of unsorted) {
        if (!wanted.has(normLabel(b.label))) continue;
        const done = d.prepare('UPDATE time_block SET domain_id = ? WHERE id = ? AND domain_id IS NULL').run(domain.id, b.id);
        blocks += Number(done.changes);
      }
    }
    return { domains: touched.size, blocks };
  });
}

export function renameDomain(id: string, name: string): Domain {
  const trimmed = name.trim();
  if (!trimmed) throw new ValidationError('A domain needs a name.');
  if (listKeptDomains().some((x) => x.id !== id && normLabel(x.name) === normLabel(trimmed))) throw new ValidationError('Another domain already has that name.');
  const result = getDb().prepare('UPDATE domain SET name = ? WHERE id = ?').run(trimmed, id);
  if (result.changes === 0) throw new ValidationError('That domain does not exist.');
  return plainGet<Domain>(getDb().prepare('SELECT id, name, color, status FROM domain WHERE id = ?').get(id))!;
}

/** Its blocks go back to "unsorted" (the foreign key clears them), ready to be sorted again. */
export function deleteDomain(id: string): void {
  getDb().prepare('DELETE FROM domain WHERE id = ?').run(id);
}
