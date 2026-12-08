/**
 * Entry point for `circuit.html`: one circuit taken apart level by level.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import CircuitPage from './pages/CircuitPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in circuit.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="depoke" wide>
      <CircuitPage />
    </AppShell>
  </StrictMode>,
);
