/**
 * Entry point for `climb.html`: Climb.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import ClimbPage from './pages/ClimbPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in climb.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="climb" wide>
      <ClimbPage />
    </AppShell>
  </StrictMode>,
);
