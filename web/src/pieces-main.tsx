/** Entry point for `pieces.html`: circuits compared by their repeated pieces. Same multi-entry pattern as `rules-main.tsx`. */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import PiecesPage from './pages/PiecesPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in pieces.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="pieces" wide>
      <PiecesPage />
    </AppShell>
  </StrictMode>,
);
