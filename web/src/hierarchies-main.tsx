/** Entry point for `hierarchies.html`: the stacks of supertiles a circuit occurs in. Same multi-entry pattern as `rules-main.tsx`. */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import HierarchiesPage from './pages/HierarchiesPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in hierarchies.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="hierarchies" wide>
      <HierarchiesPage />
    </AppShell>
  </StrictMode>,
);
