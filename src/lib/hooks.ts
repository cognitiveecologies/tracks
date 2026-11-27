import { useQuery, useQueryClient } from '@tanstack/react-query';
import { forTheme } from '../../shared/palette.ts';
import { api } from './api.ts';
import { useAppliedTheme } from './theme.ts';

export const useHealth = () => useQuery({ queryKey: ['health'], queryFn: api.health, staleTime: 30_000 });
/**
 * The magics as they should look right now: each colour already stepped for the current theme. Anything that EDITS a
 * magic must send `toLight(color)` back, since the stored colour is always the light hex.
 */
export function useMagics() {
  const theme = useAppliedTheme();
  return useQuery({
    queryKey: ['magics'],
    queryFn: api.magics,
    select: (d) => ({ ...d, magics: d.magics.map((m) => ({ ...m, color: forTheme(m.color, theme) })) }),
  });
}
export const useCycles = () => useQuery({ queryKey: ['cycles'], queryFn: api.cycles });
export const useImportStatus = () => useQuery({ queryKey: ['import'], queryFn: api.importStatus });
export const useWeather = () => useQuery({ queryKey: ['weather'], queryFn: api.weather });
export const useDomains = () => useQuery({ queryKey: ['domains'], queryFn: api.domains });
export const useDaySummaries = () => useQuery({ queryKey: ['days'], queryFn: () => api.days() });
export const useDay = (date: string) => useQuery({ queryKey: ['day', date], queryFn: () => api.day(date) });

/** After anything that changes what a day, a skill or a cycle start means, everything derived from them is stale. */
export function useRefreshAll() {
  const client = useQueryClient();
  return () => client.invalidateQueries();
}
