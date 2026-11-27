import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Shell } from './components/Shell.tsx';
import { TrailheadView } from './views/TrailheadView.tsx';
import { FireView } from './views/FireView.tsx';
import { TrailView } from './views/TrailView.tsx';
import { WeatherView } from './views/WeatherView.tsx';
import { FieldGuideView } from './views/FieldGuideView.tsx';
import { SettingsView } from './views/SettingsView.tsx';
import './styles.css';

const client = new QueryClient({
  defaultOptions: { queries: { staleTime: 5_000, refetchOnWindowFocus: true, retry: 1 } },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <Shell>
          <Routes>
            <Route path="/" element={<TrailheadView />} />
            <Route path="/fire" element={<FireView />} />
            <Route path="/fire/:date" element={<FireView />} />
            <Route path="/trail" element={<TrailView />} />
            <Route path="/weather" element={<WeatherView />} />
            <Route path="/guide" element={<FieldGuideView />} />
            <Route path="/settings" element={<SettingsView />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Shell>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
