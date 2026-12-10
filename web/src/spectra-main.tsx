/**
 * Entry point for `spectra.html`: eigenvalues, diffraction and the
 * circuits' spectrum. Same multi-entry pattern as `rules-main.tsx`.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import SpectraPage from './pages/SpectraPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in spectra.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="spectra" wide>
      <SpectraPage />
    </AppShell>
  </StrictMode>,
);
