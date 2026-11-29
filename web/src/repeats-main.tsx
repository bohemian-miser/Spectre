/** Entry point for `repeats.html`: a circuit's turn word cut at its repeated stretches. Same multi-entry pattern as `rules-main.tsx`. */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import RepeatsPage from './pages/RepeatsPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in repeats.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="repeats" wide>
      <RepeatsPage />
    </AppShell>
  </StrictMode>,
);
