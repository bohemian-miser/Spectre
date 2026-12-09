/**
 * Entry point for `attractors.html`: the cycles every combination's reduced metatiles fall into.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import AttractorsPage from './pages/AttractorsPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in attractors.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="attractors" wide>
      <AttractorsPage />
    </AppShell>
  </StrictMode>,
);
