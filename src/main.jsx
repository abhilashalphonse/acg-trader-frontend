import React, {useEffect,useState} from 'react';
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
import { canonicalLegacyEntry, resolveEntrySurface, canNavigateWithinEntry, ENTRY_NAVIGATION_EVENT } from './landing/landing-routing.js';

// The static marketing page and OAuth/federation launches retain normal
// document navigation. Plain, same-origin auth/terminal links reuse the
// existing React root and AuthProvider (no new routing dependency).
function EntryWorkspace(){
  const [entry,setEntry]=useState(()=>resolveEntrySurface(window.location.pathname,window.location.search));
  const [route,setRoute]=useState(()=>window.location.pathname);
  useEffect(()=>{
    const sync=()=>{
      const next=resolveEntrySurface(window.location.pathname,window.location.search);
      if(next==='landing'){window.location.reload();return;}
      setEntry(next);setRoute(window.location.pathname);
    };
    const follow=event=>{
      if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      const link=event.target instanceof Element?event.target.closest('a[href]'):null;
      if(!link||link.hasAttribute('download')||(link.target&&link.target!=='_self'))return;
      const from=new URL(window.location.href),to=new URL(link.href);
      if(!canNavigateWithinEntry(from,to)||from.href===to.href)return;
      event.preventDefault();
      window.history.pushState({},'',to.pathname);
      sync();window.scrollTo(0,0);
    };
    document.addEventListener('click',follow);
    window.addEventListener('popstate',sync);
    window.addEventListener(ENTRY_NAVIGATION_EVENT,sync);
    return()=>{document.removeEventListener('click',follow);window.removeEventListener('popstate',sync);window.removeEventListener(ENTRY_NAVIGATION_EVENT,sync);};
  },[]);
  if(entry==='personal-auth')return <StandaloneAuthPage/>;
  return <PublicTerminalGate key={route}>
    <TradingProvider><SessionGate><App/></SessionGate></TradingProvider>
  </PublicTerminalGate>;
}

const legacyEntry = canonicalLegacyEntry(window.location.pathname, window.location.search, window.location.hash);
if (legacyEntry) window.history.replaceState(window.history.state, '', legacyEntry);
const entry = resolveEntrySurface(window.location.pathname, window.location.search);
if (import.meta.env.VITE_ACG_PUBLIC_DOCK_PREVIEW === 'true') {
  window.location.replace('/v4-dock-preview.html');
} else if (entry === 'landing') {
  window.location.replace('/acg-landing-v6.html' + window.location.search + window.location.hash);
} else {
  createRoot(document.getElementById('root')).render(
    <AppErrorBoundary><AuthProvider><EntryWorkspace/></AuthProvider></AppErrorBoundary>,
  );
}
