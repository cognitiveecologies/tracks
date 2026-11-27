import { getDb, plainAll } from '../db.ts';
import { listCycleStarts, periodLength } from './cycles.ts';
import { usedMinutes } from './days.ts';
import { listMagics } from './magics.ts';
import { buildWeather } from '../../shared/weather.ts';
import type { Weather, WeatherDay } from '../../shared/weather.ts';
import type { Magic } from '../../shared/types.ts';

/** Every saved day with what the chart needs: felt per magic, minutes used per magic, skills seen. */
export function listWeatherDays(magics: Magic[]): WeatherDay[] {
  const d = getDb();
  const dates = plainAll<{ date: string }>(d.prepare("SELECT date FROM day WHERE status = 'saved' ORDER BY date").all()).map((r) => r.date);
  if (dates.length === 0) return [];

  const felt = plainAll<{ date: string; magic_id: string; felt: number }>(d.prepare('SELECT date, magic_id, felt FROM magic_reading').all());
  const used = usedMinutes('0000-01-01', '9999-12-31');
  const skills = plainAll<{ date: string; name: string }>(
    d.prepare('SELECT DISTINCT ss.date AS date, s.name AS name FROM skill_sighting ss JOIN skill s ON s.id = ss.skill_id ORDER BY s.name').all(),
  );

  return dates.map((date) => ({
    date,
    felt: Object.fromEntries(magics.map((m) => [m.id, felt.find((r) => r.date === date && r.magic_id === m.id)?.felt ?? null])),
    usedMinutes: Object.fromEntries(magics.map((m) => [m.id, used.find((u) => u.date === date && u.magicId === m.id)?.minutes ?? 0])),
    skills: skills.filter((s) => s.date === date).map((s) => s.name),
  }));
}

export function getWeather(): { magics: Magic[]; savedDays: number; weather: Weather } {
  const magics = listMagics();
  const days = listWeatherDays(magics);
  const starts = listCycleStarts().map((s) => s.startDate);
  return { magics, savedDays: days.length, weather: buildWeather(days, starts, magics.map((m) => m.id), periodLength()) };
}
