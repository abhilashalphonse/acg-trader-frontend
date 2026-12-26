import React, { useEffect, useState } from 'react';
import AuthLayout, { Input } from './AuthLayout.jsx';
import { ArrowRight, ArrowUpRight, CircleHelp, Loader2 } from 'lucide-react';
import { useTraderAuth } from '../hooks/useTraderAuth.js';
import ACGStartupLoader from './ACGStartupLoader.jsx';
import { approvedFundedUrl } from '../security/approvedAuthUrls.js';
import { isBrokerLogin, isNativeAccountLogin } from '../landing/landing-routing.js';

function presentAuthError(error) {
  if (!error) return '';

  const code = String(error.code || '').toUpperCase();
  const status = Number(error.status || 0);

  if (status === 401 || ['INVALID_CREDENTIALS', 'AUTH_INVALID', 'LOGIN_FAILED'].includes(code)) {
    return 'Trading Account ID or password is incorrect.';
  }

  if (status === 403 || ['ACCOUNT_ACCESS_FORBIDDEN', 'ACCOUNT_BLOCKED', 'ACCOUNT_LOCKED'].includes(code)) {
    return 'This trading account is not available for sign-in. Check its status with your provider.';
  }

  if (status === 429 || code === 'RATE_LIMITED') {
    return 'Too many sign-in attempts. Wait a moment and try again.';
  }

  if (code === 'REQUEST_TIMEOUT') {
    return 'Sign-in timed out. Check your connection and try again.';
  }

  if (code === 'NETWORK_ERROR') {
    return 'ACG Trader could not reach the server. Check your connection and try again.';
  }

  if (status >= 500) {
    return 'ACG Trader is temporarily unavailable. Try again shortly.';
  }

  // Do not reflect arbitrary API error text into a credential form.
  return 'Unable to sign in. Check your trading credentials and try again.';
}

export default function SessionGate({ children }) {
  const auth = useTraderAuth();
  // The new marketing entry is isolated from the legacy ACG Funded gate.
  // The existing backend native auth endpoint resolves tenant by slug.
  const connectProp = typeof window !== 'undefined'
    && isBrokerLogin(window.location.pathname,window.location.search);
  const configuredTenant = String(import.meta.env.VITE_ACG_TRADER_TENANT || 'acg-funded').trim();
  const fundedUrl = approvedFundedUrl(import.meta.env.VITE_ACG_FUNDED_URL || 'https://acgfunded.com');
  const [form, setForm] = useState({ tenant: '', login: '', password: '' });
  const tenant = connectProp ? form.tenant.trim() : configuredTenant;
  const [submitting, setSubmitting] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    if (auth.authenticated && isNativeAccountLogin(window.location.pathname)) {
      window.history.replaceState(window.history.state, '', '/terminal');
    }
  }, [auth.authenticated]);

  if (auth.status === 'bootstrapping' || auth.status === 'authenticating') {
    return <ACGStartupLoader />;
  }

  if (auth.authenticated) return children;

  const login = form.login.trim();
  const ready = Boolean(tenant && login && form.password);
  const errorMessage = localError || presentAuthError(auth.error);

  const submit = async event => {
    event.preventDefault();
    if (submitting) return;
    if (!ready) {
      setLocalError('Complete all fields to log in.');
      return;
    }

    setSubmitting(true);
    setLocalError('');

    try {
      await auth.login({ tenant, login, password: form.password });
    } catch (nextError) {
      setLocalError(presentAuthError(nextError));
    } finally {
      // Avoid keeping submitted credentials in React state after any attempt.
      setForm(current => ({ ...current, password: '' }));
      setSubmitting(false);
    }
  };

  return <AuthLayout account="broker"
    security={<>
      {connectProp && <p>Only connect an account issued by an organization explicitly integrated with ACG Trader.</p>}
      <p>Never enter a Google, email or banking password here. <a href="/account-security.html">About this sign-in</a></p>
      <p>Platform developed by ACG-MANAGEMENT, UNIPESSOAL LDA, Portugal.</p>
    </>}>
    {connectProp ? (
      <a className="acg-auth-provider" href="/login/funded">
        Log in with ACG Funded <ArrowRight size={17} aria-hidden="true"/>
      </a>
    ) : (
      <div className="acg-auth-provider">
        <h2>ACG Funded</h2>
        <a href="/login/broker">Change provider</a>
      </div>
    )}
    <form className="acg-auth-form" onSubmit={submit}>
      <Input label={connectProp ? 'Username or trading account ID' : 'Trading Account ID'}
        value={form.login} onChange={login => setForm(current => ({ ...current, login }))}
        autoComplete="username"/>
      <Input label="Password" type="password" maxLength={256}
        value={form.password} onChange={password => setForm(current => ({ ...current, password }))}
        autoComplete="current-password"/>
      {connectProp && <>
        <Input label="Provider ID"
          value={form.tenant} onChange={tenant => setForm(current => ({ ...current, tenant }))}
          autoComplete="organization"
          action={<button type="button" className="acg-auth-help" aria-label="Where to find your provider ID"
            aria-expanded={showHelp} aria-controls="tenant-help" onClick={() => setShowHelp(open => !open)}>
            <CircleHelp size={16} aria-hidden="true"/>
          </button>}/>
        <p id="tenant-help" hidden={!showHelp} className="acg-auth-panel-form-note">
          Enter the organization ID your broker or prop firm sent with your trading credentials.
          If it’s missing, ask your provider for its ACG Trader tenant ID.
        </p>
      </>}
      {errorMessage && <p role="alert" className="acg-auth-error">{errorMessage}</p>}
      <button type="submit" disabled={submitting} className="acg-auth-button">
        {submitting && <Loader2 size={16} className="animate-spin" aria-hidden="true"/>}
        {submitting ? 'Logging in…' : <>Log in <ArrowUpRight size={18} aria-hidden="true"/></>}
      </button>
      {connectProp && <p className="acg-auth-panel-form-note acg-auth-provider-note">
        Use only the trading credentials from your provider.
      </p>}
      {!connectProp && fundedUrl && <a href={fundedUrl} target="_blank" rel="noopener noreferrer"
        className="acg-auth-find">Find credentials in ACG Funded <ArrowUpRight size={14} aria-hidden="true"/></a>}
    </form>
  </AuthLayout>;
}
