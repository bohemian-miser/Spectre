/**
 * Entry point for `meta-attractor.html`: one attractor's metatiles and the tiling of a combination that reaches it.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import MetaAttractorPage from './pages/MetaAttractorPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in meta-attractor.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="meta-attractor" wide>
      <MetaAttractorPage />
    </AppShell>
  </StrictMode>,
);
