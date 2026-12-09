/**
 * Entry point for `circuits-gallery.html`: every circuit class of the attractors, drawn.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from './components';
import CircuitsGalleryPage from './pages/CircuitsGalleryPage';
import './styles/widgets.css';
import './styles/site.css';

const host = document.getElementById('root');
if (!host) throw new Error('#root not found in circuits-gallery.html');

createRoot(host).render(
  <StrictMode>
    <AppShell active="circuits-gallery" wide>
      <CircuitsGalleryPage />
    </AppShell>
  </StrictMode>,
);
