import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useMagics } from '../lib/hooks.ts';
import { useTheme } from '../lib/theme.ts';
import { Prints } from './Bits.tsx';
import { SetupMagics } from './SetupMagics.tsx';

const NAV = [
  { to: '/', label: 'Trailhead', end: true },
  { to: '/fire', label: 'The Fire', end: false },
  { to: '/trail', label: 'Trail', end: false },
  { to: '/weather', label: 'Magic Weather', end: false },
  { to: '/guide', label: 'Field Guide', end: false },
  { to: '/settings', label: 'Settings', end: false },
];

export function Shell({ children }: { children: ReactNode }) {
  const { theme, toggle } = useTheme();
  const magics = useMagics();

  return (
    <div className="shell">
      <header className="topbar">
        <NavLink to="/" className="brand" aria-label="Tracks — home">
          <Prints /> <span>Tracks</span>
        </NavLink>
        <nav aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'active' : '')}>{n.label}</NavLink>
          ))}
        </nav>
        <button type="button" className="theme-toggle" onClick={toggle} aria-label={theme === 'dark' ? 'Switch to day theme' : 'Switch to night theme'} title={theme === 'dark' ? 'Day' : 'Night'}>
          {theme === 'dark' ? '☀' : '☾'}
        </button>
      </header>
      <main>
        {magics.isLoading ? <p className="muted">Loading…</p>
          : magics.isError ? <p className="error">Can’t reach the Tracks server: {(magics.error as Error).message}</p>
          : magics.data!.magics.length === 0 ? <SetupMagics />
          : children}
      </main>
    </div>
  );
}
