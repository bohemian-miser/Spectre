/**
 * Entry point for `pages.html`: every page on the site, newest first.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import AllPagesPage from './pages/AllPagesPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in pages.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="pages">
      <AllPagesPage base={import.meta.env.BASE_URL} />
    </AppShell>
  </StrictMode>,
);
