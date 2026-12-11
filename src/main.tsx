import {RowaCardsProvider} from './components/RowaCards';
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import {startVisitTracking} from './lib/visit-tracker.js'
import {installAdminRequestIdentity} from './lib/admin-request-identity'

installAdminRequestIdentity();
startVisitTracking();

// Offline shell for the website only (not the desktop app, not local development).
if (import.meta.env.PROD && 'serviceWorker' in navigator && window.location.protocol === 'https:') {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RowaCardsProvider><App /></RowaCardsProvider>
  </StrictMode>,
)
