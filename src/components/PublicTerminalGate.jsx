import React from 'react';
import {useTraderAuth} from '../hooks/useTraderAuth.js';
import ACGStartupLoader from './ACGStartupLoader.jsx';
import GuestMarketWorkspace from './public/GuestMarketWorkspace.jsx';
import {shouldUseGuestMarketWorkspace,hasReturningSessionHint} from '../landing/landing-routing.js';

// Dedicated public entry; keep account/federation/explicit-login routes in their
// original authenticated terminal. Never initialize TradingProvider for guests.
export default function PublicTerminalGate({children}) {
  const auth=useTraderAuth();
  const path=typeof window==='undefined'?'':window.location.pathname;
  const query=typeof window==='undefined'?'':window.location.search;
  if(!shouldUseGuestMarketWorkspace(path,query))return children;
  // Public market access can start while authoritative session refresh is pending.
  // Only a verified session can mount the protected trading workspace.
  // Reauthentication retains the original secure recovery gate, never cached access.
  if(auth.authenticated || auth.status==='reauth-required')return children;
  const returning=hasReturningSessionHint();
  if(returning && (auth.status==='bootstrapping'||auth.status==='authenticating'))return <ACGStartupLoader/>;
  if(returning && auth.error && auth.status==='anonymous')return (
    <main className="grid min-h-dvh place-items-center bg-black px-6 text-center text-white">
      <div className="max-w-[360px]">
        <img src="/acg-logo.png" alt="ACG Trader" className="mx-auto mb-6 w-24"/>
        <h1 className="text-xl font-semibold">Reconnect to your workspace</h1>
        <p className="mt-2 text-sm text-neutral-400">Your session could not be verified. Reconnect to restore your account securely.</p>
        <button type="button" onClick={()=>window.location.reload()} className="mt-5 min-h-11 w-full rounded-md bg-white text-sm font-semibold text-black">Reconnect</button>
        <a href="/login" className="mt-4 inline-block min-h-11 text-sm text-neutral-300">Sign in</a>
      </div>
    </main>
  );
  return <GuestMarketWorkspace/>;
}
