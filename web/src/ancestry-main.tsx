/** Entry point for `ancestry.html`: the ways each tile of a circuit is built. Same multi-entry pattern as `rules-main.tsx`. */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import AncestryPage from './pages/AncestryPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in ancestry.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="ancestry" wide>
      <AncestryPage />
    </AppShell>
  </StrictMode>,
);
