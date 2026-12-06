/**
 * Entry point for `strong.html`: strong harmonics.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import StrongHarmonicsPage from './pages/StrongHarmonicsPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in strong.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="strong" wide>
      <StrongHarmonicsPage />
    </AppShell>
  </StrictMode>,
);
