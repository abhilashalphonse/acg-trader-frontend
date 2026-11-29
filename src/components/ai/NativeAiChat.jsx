import React,{useEffect,useRef,useState} from 'react';
import {ChevronLeft,MessageSquarePlus,Sparkles,X} from 'lucide-react';
import {chartContextLabel} from './aiPreview.js';
import {workspaceContext} from './workspaceReport.js';
import './nativeAiChat.css';
import StaffWorkspaceChat from './StaffWorkspaceChat.jsx';
import StaffLivePilotPanel from './StaffLivePilotPanel.jsx';
import IsolatedConversationPanel from './IsolatedConversationPanel.jsx';

// Development-only isolated fixtures remain explicitly gated.
function IsolatedScopedChat({client,chart}){
  const [consent,setConsent]=useState(false);
  return <IsolatedConversationPanel key={consent?'chart':'education'} client={client} chart={chart}
    workspace={workspaceContext(chart.symbol,chart.timeframe,consent)} onConsentChange={setConsent}/>;
}

// No legacy draft UI. A missing or unknown runtime uses the same modern
// workspace shell, in a disabled state. Never synthesize an entitlement.
export default function NativeAiChat({symbol,timeframe,market,onClose,mobile=false,reportFixture=null,isolatedClient=null,staffRuntime=null,agentDrawingPort=null}){
  const chart=chartContextLabel(symbol,timeframe);
  const [generation,setGeneration]=useState(0);
  const rootRef=useRef(null);
  const authorized=Boolean(staffRuntime?.token&&staffRuntime.accountId&&staffRuntime.sessionId);
  const workspace=authorized&&staffRuntime.runtimeMode==='WORKSPACE_CHAT';
  const restricted=authorized&&['EDUCATION_ONLY','HISTORICAL_REFERENCE_ONLY'].includes(staffRuntime.runtimeMode);
  const isolated=import.meta.env.DEV&&isolatedClient&&!workspace&&!restricted;
  const key=JSON.stringify([generation,workspace||restricted?staffRuntime.sessionId:null,workspace||restricted?staffRuntime.accountId:null,workspace||restricted?staffRuntime.runtimeMode:null,chart.symbol,chart.timeframe]);
  useEffect(()=>{
    if(mobile)return;
    const previous=document.activeElement;
    rootRef.current?.focus({preventScroll:true});
    return ()=>{if(previous instanceof HTMLElement&&previous.isConnected)previous.focus({preventScroll:true});};
  },[mobile]);
  return <section ref={rootRef} tabIndex={-1} className={'acg-ai-chat'+(mobile?' acg-ai-chat-mobile':'')+(!restricted&&!isolated?' acg-ai-workspace-purple':'')} aria-label="ACG AI assistant preview" data-ai-chat-preview onKeyDown={e=>{
    if(e.key==='Escape'){e.stopPropagation();onClose();}
  }}>
    <header className="aic-header">
      {mobile&&<button className="aic-icon" type="button" onClick={onClose} aria-label="Back to chart"><ChevronLeft size={19}/></button>}
      <Sparkles size={16} strokeWidth={1.7}/><h2>ACG AI</h2>{workspace?<span className="aic-preview">Staff</span>:restricted?<span className="aic-preview">Staff pilot</span>:null}
      <button type="button" className="aic-icon aic-new" onClick={()=>setGeneration(v=>v+1)} title="New chat" aria-label="New chat draft"><MessageSquarePlus size={17}/></button>
      {!mobile&&<button type="button" className="aic-icon" onClick={onClose} aria-label="Close AI assistant"><X size={17}/></button>}
    </header>
    {restricted?<StaffLivePilotPanel key={key} runtime={staffRuntime} symbol={symbol} timeframe={timeframe}/>:isolated?<IsolatedScopedChat key={key} client={isolatedClient} chart={chart}/>:<StaffWorkspaceChat key={key} runtime={workspace?staffRuntime:null} symbol={symbol} timeframe={timeframe} market={market} agentDrawingPort={workspace?agentDrawingPort:null} reportFixture={import.meta.env.DEV&&!workspace?reportFixture:null}/>}
  </section>;
}
