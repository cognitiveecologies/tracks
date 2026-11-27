// Thin fetch wrapper. Every server call routes through here.

import type {
  CycleInfo,
} from '../../shared/cycle.ts';
import type { Weather } from '../../shared/weather.ts';
import type {
  CycleStart, DayRecord, DomainProposal, DomainsOverview, DaySummary, HealthStatus, Magic, MagicInput, Proposal, SaveDay, Skill, SkillWithStats,
} from '../../shared/types.ts';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, { headers: { 'content-type': 'application/json' }, ...init });
  if (!response.ok) {
    const detail = await response.json().catch(() => ({ error: response.statusText }));
    throw new Error((detail as { error?: string }).error ?? `Request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

const get = <T>(path: string) => request<T>(path);
const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'POST', body: body !== undefined ? JSON.stringify(body) : undefined });
const put = <T>(path: string, body: unknown) => request<T>(path, { method: 'PUT', body: JSON.stringify(body) });
const patch = <T>(path: string, body: unknown) => request<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
const del = <T>(path: string) => request<T>(path, { method: 'DELETE' });

export interface MagicsPayload { magics: Magic[]; skills: SkillWithStats[] }
export interface WatchStatus {
  state: 'off' | 'no-folder' | 'waiting' | 'downloading' | 'blocked' | 'imported' | 'unchanged' | 'error';
  message: string;
  checkedAt: string | null;
  file: string | null;
}
export interface ImportInfo {
  watch: WatchStatus;
  last: { importedAt: string; source: 'icloud' | 'upload'; days: number; starts: number } | null;
}
export interface ImportResult { applied: boolean; days: number; starts: number; added: number; keptManual: number }
export interface CycleOverview {
  starts: CycleStart[];
  periodLength: number;
  averageLength: number;
  today: CycleInfo | null;
}

export const api = {
  health: () => get<HealthStatus>('/health'),
  dictationToken: () => post<{ token: string; expiresIn: number }>('/dictation/token'),

  magics: () => get<MagicsPayload>('/magics'),
  setupMagics: (inputs: MagicInput[]) => post<Magic[]>('/magics/setup', inputs),
  updateMagic: (id: string, input: MagicInput) => put<Magic>(`/magics/${id}`, input),
  updateSkill: (id: string, body: { name?: string; description?: string; status?: 'proposed' | 'confirmed' }) =>
    patch<Skill>(`/magics/skills/${id}`, body),
  mergeSkill: (id: string, intoId: string) => post<Skill>(`/magics/skills/${id}/merge`, { intoId }),
  dropSkill: (id: string) => del<void>(`/magics/skills/${id}`),

  days: (before?: string) => get<DaySummary[]>(`/days${before ? `?before=${before}` : ''}`),
  day: (date: string) => get<DayRecord | null>(`/days/${date}`),
  saveTranscript: (date: string, transcript: string) => put<void>(`/days/${date}/transcript`, { transcript }),
  analyze: (date: string, transcript: string) => post<Proposal>(`/days/${date}/analyze`, { transcript }),
  saveDay: (date: string, body: SaveDay) => put<DayRecord>(`/days/${date}`, body),
  deleteDay: (date: string) => del<void>(`/days/${date}`),

  cycles: () => get<CycleOverview>('/cycles'),
  addCycleStart: (startDate: string) => post<CycleOverview>('/cycles/starts', { startDate }),
  removeCycleStart: (id: string) => del<CycleOverview>(`/cycles/starts/${id}`),
  setPeriodLength: (days: number) => put<CycleOverview>('/cycles/period-length', { days }),
  weather: () => get<{ magics: Magic[]; savedDays: number; weather: Weather }>('/weather'),
  domains: () => get<DomainsOverview>('/domains'),
  proposeDomains: () => post<DomainProposal[]>('/domains/propose'),
  applyDomains: (groups: { name: string; labels: string[] }[]) => post<{ domains: number; blocks: number; overview: DomainsOverview }>('/domains/apply', { groups }),
  renameDomain: (id: string, name: string) => put<DomainsOverview>(`/domains/${id}`, { name }),
  deleteDomain: (id: string) => del<DomainsOverview>(`/domains/${id}`),
  importStatus: () => get<ImportInfo>('/cycles/import'),
  scanImport: () => post<ImportInfo & { overview: CycleOverview }>('/cycles/import/scan'),
  uploadImport: (text: string) => post<{ result: ImportResult; last: ImportInfo['last']; overview: CycleOverview }>('/cycles/import/upload', { text }),
};
