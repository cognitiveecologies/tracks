import { Link } from 'react-router-dom';
import { useCycles, useWeather } from '../lib/hooks.ts';
import { WeatherChart } from '../components/WeatherChart.tsx';

/** How each magic moves across the month. */
export function WeatherView() {
  const { data, isLoading, isError, error } = useWeather();
  const cycles = useCycles();

  return (
    <div className="weather-page">
      <header className="page-head">
        <div>
          <h1>Magic Weather</h1>
          <p className="muted">How your three magics move across the month — one line each, averaged over the cycles you’ve walked.</p>
        </div>
      </header>

      {isLoading && <p className="muted">Loading…</p>}
      {isError && <p className="error">{(error as Error).message}</p>}

      {data && cycles.data && cycles.data.starts.length === 0 && (
        <div className="card"><p>The chart needs to know where each day falls in your cycle. <Link to="/settings">Add when your last period began</Link>, or connect Clue through Apple Health, and your days will appear here.</p></div>
      )}
      {data && data.savedDays === 0 && cycles.data && cycles.data.starts.length > 0 && (
        <div className="card"><p>No days on the trail yet. <Link to="/fire">Talk through one</Link> and it will be placed here.</p></div>
      )}

      {data && data.savedDays > 0 && cycles.data && cycles.data.starts.length > 0 && (
        <section className="card chart-card">
          <WeatherChart weather={data.weather} magics={data.magics} />
        </section>
      )}
    </div>
  );
}
