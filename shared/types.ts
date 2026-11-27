import { z } from 'zod';
import type { DateStr } from './dates.ts';
import type { CycleInfo } from './cycle.ts';

/** The whole domain, imported by both the server and the client. */

/* ---------------- Magics and skills ---------------- */

export interface Magic {
  id: string;
  name: string;
  description: string;
  color: string;
  /** An emoji for the animal whose prints this magic leaves. Optional. */
  animal: string | null;
  sortOrder: number;
}

export type SkillStatus = 'proposed' | 'confirmed' | 'merged';

export interface Skill {
  id: string;
  magicId: string;
  name: string;
  description: string;
  status: SkillStatus;
  mergedInto: string | null;
  firstSeen: DateStr;
}

export interface SkillWithStats extends Skill {
  sightings: number;
  lastSeen: DateStr | null;
  lastEvidence: string | null;
}

/* ---------------- Days ---------------- */

export interface TimeBlock {
  id: string;
  date: DateStr;
  /** 'HH:MM', or null when she didn't say. */
  start: string | null;
  end: string | null;
  /** Always set: from start/end when both are known, otherwise an estimate from what she said. */
  minutes: number;
  /** True when the times (or the length) are a guess rather than something she said. */
  approx: boolean;
  label: string;
  note: string | null;
  domainId: string | null;
  sortOrder: number;
}

export interface SkillSighting {
  id: string;
  date: DateStr;
  skillId: string;
  /** The block it happened in, or null for a day-level sighting. */
  blockId: string | null;
  evidence: string;
}

export interface MagicReading {
  date: DateStr;
  magicId: string;
  /** Her final value, 0–10. */
  felt: number;
  /** What Claude suggested, kept so the gap between the two stays visible. */
  suggested: number | null;
  reason: string | null;
}

export interface Domain {
  id: string;
  name: string;
  color: string | null;
  status: 'proposed' | 'kept';
}

export type DayStatus = 'draft' | 'saved';

export interface DayRecord {
  date: DateStr;
  transcript: string;
  status: DayStatus;
  /** Estimated from recorded period starts — computed on read, never stored, so editing a start corrects every day. */
  cycle: CycleInfo | null;
  blocks: TimeBlock[];
  readings: MagicReading[];
  sightings: SkillSighting[];
}

/** One row of the Trail: a saved day, summarised. */
export interface DaySummary {
  date: DateStr;
  cycle: CycleInfo | null;
  blockCount: number;
  trackedMinutes: number;
  /** Per magic: how strong it felt, and minutes spent using it (from sightings tied to blocks). */
  magics: { magicId: string; felt: number | null; usedMinutes: number }[];
}

export interface CycleStart {
  id: string;
  startDate: DateStr;
  source: 'manual' | 'health';
}

/* ---------------- What Claude proposes ---------------- */

const clock = z.string().regex(/^\d{1,2}:\d{2}$/);

/** The reply Claude must give for one evening talk-through. Checked, never trusted. */
export const ExtractionSchema = z.object({
  blocks: z.array(z.object({
    /** Claude's own label for the block ("b1", "b2"…), so sightings can point at it without counting. */
    id: z.string().min(1).max(20),
    start: clock.nullable(),
    end: clock.nullable(),
    /** True when a time or length is a rough guess ("around seven", "a couple of hours") rather than stated. */
    approximate: z.boolean(),
    minutes: z.number().min(1).max(1440).nullable(),
    label: z.string().min(1).max(160),
    note: z.string().max(400).nullable(),
    domainId: z.string().nullable(),
  })).max(80),
  readings: z.array(z.object({
    magicId: z.string(),
    /** null when she said nothing that bears on this magic — a made-up number would poison the chart. */
    felt: z.number().min(0).max(10).nullable(),
    reason: z.string().max(400),
  })),
  sightings: z.array(z.object({
    /** The `id` of the block it happened in, or null when it isn't tied to a stretch of the day. */
    blockId: z.string().nullable(),
    skillId: z.string().nullable(),
    newSkill: z.object({
      magicId: z.string(),
      name: z.string().min(1).max(80),
      description: z.string().max(300),
    }).nullable(),
    evidence: z.string().min(1).max(500),
  })).max(60),
  /** Gaps, things she was vague about — shown beside the timeline. */
  notes: z.string().max(800).nullable(),
});
export type Extraction = z.infer<typeof ExtractionSchema>;

/** What the review screen works on: Claude's extraction with stable keys the UI can edit by. */
export interface ProposalBlock {
  key: string;
  start: string | null;
  end: string | null;
  minutes: number;
  approx: boolean;
  label: string;
  note: string | null;
  domainId: string | null;
}
export interface ProposalReading { magicId: string; felt: number | null; suggested: number | null; reason: string }
export interface ProposalNewSkill { key: string; magicId: string; name: string; description: string }
export interface ProposalSighting {
  key: string;
  blockKey: string | null;
  /** An existing skill — or null when `newSkillKey` names a proposed one. */
  skillId: string | null;
  newSkillKey: string | null;
  evidence: string;
}
export interface Proposal {
  date: DateStr;
  blocks: ProposalBlock[];
  readings: ProposalReading[];
  newSkills: ProposalNewSkill[];
  sightings: ProposalSighting[];
  notes: string | null;
}

/** What the review screen sends back to be saved, in one piece. */
export const SaveDaySchema = z.object({
  transcript: z.string().max(100_000),
  blocks: z.array(z.object({
    key: z.string(),
    start: clock.nullable(),
    end: clock.nullable(),
    minutes: z.number().int().min(0).max(1440),
    approx: z.boolean(),
    label: z.string().max(160),
    note: z.string().max(400).nullable(),
    domainId: z.string().nullable(),
  })).max(120),
  readings: z.array(z.object({
    magicId: z.string(),
    felt: z.number().min(0).max(10),
    suggested: z.number().min(0).max(10).nullable(),
    reason: z.string().max(400).nullable(),
  })),
  newSkills: z.array(z.object({
    key: z.string(),
    magicId: z.string(),
    name: z.string().min(1).max(80),
    description: z.string().max(300),
  })),
  sightings: z.array(z.object({
    blockKey: z.string().nullable(),
    skillId: z.string().nullable(),
    newSkillKey: z.string().nullable(),
    evidence: z.string().max(500),
  })),
});
export type SaveDay = z.infer<typeof SaveDaySchema>;

export const MagicInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(600).default(''),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  animal: z.string().max(8).nullable().default(null),
});
export type MagicInput = z.infer<typeof MagicInputSchema>;

export interface HealthStatus {
  ok: boolean;
  dictationConfigured: boolean;
  claude: { lastRunAt: string; result: string; credential: string; apiKeySource: string | null } | null;
}

export const MAGIC_COUNT = 3;
export { DEFAULT_MAGIC_COLORS } from './palette.ts';
export const ANIMALS = ['🦊', '🦉', '🐻', '🐺', '🦌', '🐇', '🦅', '🐍', '🦫', '🦦', '🐿️', '🦡', '🐗', '🐢', '🪶', '🦎'];

/* ---------------- Domains ---------------- */

export interface DomainStat extends Domain { blocks: number; minutes: number }

export interface LabelStat { label: string; count: number; minutes: number }

/** One suggested domain, with the activity labels Claude would put in it. */
export interface DomainProposal {
  name: string;
  /** Set when the name matches a domain she already keeps, so applying adds to it instead of duplicating it. */
  existingId: string | null;
  labels: LabelStat[];
}

export interface DomainsOverview {
  domains: DomainStat[];
  unsorted: { blocks: number; labels: number; minutes: number };
  savedDays: number;
  /** Enough days walked, and something left to sort. */
  ready: boolean;
}

export const DOMAIN_READY_DAYS = 7;

/** Claude's grouping of activity labels into domains. */
export const DomainGroupingSchema = z.object({
  domains: z.array(z.object({
    name: z.string().trim().min(1).max(40),
    labels: z.array(z.string()).min(1).max(300),
  })).max(14),
});

export const ApplyDomainsSchema = z.object({
  groups: z.array(z.object({
    name: z.string().trim().min(1).max(40),
    labels: z.array(z.string().max(160)).min(1).max(500),
  })).min(1).max(20),
});
export type ApplyDomains = z.infer<typeof ApplyDomainsSchema>;
