/**
 * Entry point for `stability.html`: the levels until the reduced metatiles repeat.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import StabilityPage from './pages/StabilityPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in stability.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="stability" wide>
      <StabilityPage />
    </AppShell>
  </StrictMode>,
);
