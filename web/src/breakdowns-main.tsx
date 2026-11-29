/** Entry point for `breakdowns.html`: circuits sorted by the template of their breakdown. Same multi-entry pattern as `rules-main.tsx`. */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import BreakdownsPage from './pages/BreakdownsPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in breakdowns.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="breakdowns" wide>
      <BreakdownsPage />
    </AppShell>
  </StrictMode>,
);
