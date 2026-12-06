/**
 * Entry point for `certificate.html`: how a certificate's recurrence is built.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import CertificatePage from './pages/CertificatePage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in certificate.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="certificate" wide>
      <CertificatePage />
    </AppShell>
  </StrictMode>,
);
