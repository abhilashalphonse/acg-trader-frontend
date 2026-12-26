import React, { useId, useState } from 'react';
import { ChartNoAxesCombined, Eye, EyeOff, Landmark, ShieldCheck, UserRound } from 'lucide-react';
import './StandaloneAuthPage.css';
import './StandaloneAuthPage.editorial.css';

export function Input({ label, type = 'text', value, onChange, autoComplete, minLength, maxLength, action }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const isPassword = type === 'password';
  return <div className="acg-auth-field">
    <div className="acg-auth-field-heading">
      <label htmlFor={id}>{label}</label>
      {action}
    </div>
    <div className="acg-auth-input-wrap">
      <input id={id} className="acg-auth-input" required
        type={isPassword && visible ? 'text' : type} value={value}
        autoComplete={autoComplete} minLength={minLength} maxLength={maxLength}
        autoCapitalize="none" autoCorrect="off" spellCheck={false}
        onChange={event => onChange(event.target.value)}/>
      {isPassword && <button className="acg-auth-visibility" type="button"
        onClick={() => setVisible(current => !current)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}>
        {visible ? <EyeOff size={18} aria-hidden="true"/> : <Eye size={18} aria-hidden="true"/>}
      </button>}
    </div>
  </div>;
}

function AccountSwitch({ account }) {
  return <nav className="acg-auth-switch" aria-label="Log in with">
    <a href="/login" aria-current={account === 'personal' ? 'page' : undefined}>
      <UserRound size={17} aria-hidden="true"/> ACG Account
    </a>
    <a href="/login/broker" aria-current={account === 'broker' ? 'page' : undefined}>
      <Landmark size={17} aria-hidden="true"/> Broker / Prop
    </a>
  </nav>;
}

export default function AuthLayout({ account, children, security, fundedLink }) {
  return <main className="acg-auth">
    <div className="acg-auth-prism" aria-hidden="true"/>
    <div className="acg-auth-shade" aria-hidden="true"/>
    <header className="acg-auth-header">
      <a className="acg-auth-logo" href="/" aria-label="ACG Trader home">
        <img src="/acg-trader-wordmark.png" alt="ACG Trader" width="388" height="67"/>
      </a>
    </header>
    <div className="acg-auth-layout">
      <div className="acg-auth-story">
        <h1>Trading.<br/>And beyond.</h1>
        <p className="acg-auth-lead">Your markets. Your tools. Your workspace.</p>
      </div>
      <section className="acg-auth-panel" aria-label="ACG Trader account access">
        {account && <AccountSwitch account={account}/>}
        {children}
        <footer className="acg-auth-tools">
          <a href="/terminal">
            <ChartNoAxesCombined size={15} aria-hidden="true"/>
            {account === 'broker' || account === 'funded' ? 'Back to charts' : 'Continue as guest'}
          </a>
          {account ? fundedLink : <a href="/login/broker">Broker / Prop</a>}
          <details className="acg-auth-security">
            <summary><ShieldCheck size={15} aria-hidden="true"/> Security</summary>
            <div className="acg-auth-disclosure">{security}</div>
          </details>
        </footer>
      </section>
    </div>
  </main>;
}
