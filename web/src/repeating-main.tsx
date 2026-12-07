/**
 * Entry point for `repeating.html`: the combinations whose metatiles repeat.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import RepeatingPage from './pages/RepeatingPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in repeating.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="repeating" wide>
      <RepeatingPage />
    </AppShell>
  </StrictMode>,
);
