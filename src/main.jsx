import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import StandaloneAuthPage from './components/StandaloneAuthPage.jsx';
import SessionGate from './components/SessionGate.jsx';
import PublicTerminalGate from './components/PublicTerminalGate.jsx';
import AppErrorBoundary from './components/AppErrorBoundary.jsx';
import { AuthProvider } from './auth/AuthProvider.jsx';
import { TradingProvider } from './store/TradingProvider.jsx';
import './index.css';
import './styles/acg-pure-black.css';
import { canonicalLegacyEntry, shouldOpenLandingPreview, shouldOpenPublicHome, shouldOpenStandaloneAuth } from './landing/landing-routing.js';

const legacyEntry = canonicalLegacyEntry(window.location.pathname, window.location.search, window.location.hash);
if (legacyEntry) window.history.replaceState(window.history.state, '', legacyEntry);
if (import.meta.env.VITE_ACG_PUBLIC_DOCK_PREVIEW === 'true') {
  window.location.replace('/v4-dock-preview.html');
} else if (shouldOpenLandingPreview(window.location.search)) {
  window.location.replace('/acg-landing-v6.html' + window.location.search + window.location.hash);
 } else if (shouldOpenStandaloneAuth(window.location.pathname, window.location.search)) {
  createRoot(document.getElementById('root')).render(
    <AppErrorBoundary>
      <AuthProvider><StandaloneAuthPage /></AuthProvider>
    </AppErrorBoundary>,
  );
} else if (shouldOpenPublicHome(window.location.pathname, window.location.search)) {
  window.location.replace('/acg-landing-v6.html' + window.location.search + window.location.hash);
} else {
  createRoot(document.getElementById('root')).render(
    <AppErrorBoundary>
    <AuthProvider>
      <PublicTerminalGate>
        <TradingProvider>
          <SessionGate>
            <App />
          </SessionGate>
        </TradingProvider>
      </PublicTerminalGate>
    </AuthProvider>
    </AppErrorBoundary>,
  );
}
