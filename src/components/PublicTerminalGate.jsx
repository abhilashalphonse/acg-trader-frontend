import React from 'react';
import {useTraderAuth} from '../hooks/useTraderAuth.js';
import GuestMarketWorkspace from './public/GuestMarketWorkspace.jsx';
import {shouldUseGuestMarketWorkspace} from '../landing/landing-routing.js';

// Dedicated public entry; keep account/federation/explicit-login routes in their
// original authenticated terminal. Never initialize TradingProvider for guests.
export default function PublicTerminalGate({children}) {
  const auth=useTraderAuth();
  const path=typeof window==='undefined'?'':window.location.pathname;
  const query=typeof window==='undefined'?'':window.location.search;
  if(!shouldUseGuestMarketWorkspace(path,query))return children;
  // Public samples can paint while the authoritative refresh is pending.
  // Only a verified session can mount the protected trading workspace.
  // Reauthentication retains the original secure recovery gate, never cached access.
  if(auth.authenticated || auth.status==='reauth-required')return children;
  return <GuestMarketWorkspace/>;
}
