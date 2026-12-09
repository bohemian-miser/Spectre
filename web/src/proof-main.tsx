/**
 * Entry point for `proof.html`: Proof.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import ProofPage from './pages/ProofPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in proof.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="proof" wide>
      <ProofPage />
    </AppShell>
  </StrictMode>,
);
