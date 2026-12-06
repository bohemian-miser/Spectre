/** Entry point for `families.html`: every combination's families, and the kinds of circuit across them. Same multi-entry pattern as `rules-main.tsx`. */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import FamiliesPage from './pages/FamiliesPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in families.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="families" wide>
      <FamiliesPage />
    </AppShell>
  </StrictMode>,
);
