/**
 * Entry point for `meta.html`: the Meta Explorer.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import MetaExplorerPage from './pages/MetaExplorerPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in meta.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="meta" wide>
      <MetaExplorerPage />
    </AppShell>
  </StrictMode>,
);
