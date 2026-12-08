/**
 * Entry point for `depoke.html`: Meta (depoke).
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import DepokePage from './pages/DepokePage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in depoke.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="depoke" wide>
      <DepokePage />
    </AppShell>
  </StrictMode>,
);
