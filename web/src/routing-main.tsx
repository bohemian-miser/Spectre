/**
 * Entry point for `routing.html`: routing matrices.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import RoutingPage from './pages/RoutingPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in routing.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="routing" wide>
      <RoutingPage />
    </AppShell>
  </StrictMode>,
);
