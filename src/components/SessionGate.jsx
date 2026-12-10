import React, { useEffect, useState } from 'react';
import { ArrowUpRight, Eye, EyeOff, Loader2, ShieldCheck } from 'lucide-react';
import { useTraderAuth } from '../hooks/useTraderAuth.js';
import ACGStartupLoader from './ACGStartupLoader.jsx';
import { approvedFundedUrl } from '../security/approvedAuthUrls.js';

function presentAuthError(error) {
  if (!error) return '';

  const code = String(error.code || '').toUpperCase();
  const status = Number(error.status || 0);

  if (status === 401 || ['INVALID_CREDENTIALS', 'AUTH_INVALID', 'LOGIN_FAILED'].includes(code)) {
    return 'Trading Account ID or password is incorrect.';
  }

  if (status === 403 || ['ACCOUNT_ACCESS_FORBIDDEN', 'ACCOUNT_BLOCKED', 'ACCOUNT_LOCKED'].includes(code)) {
    return 'This trading account is not available for sign-in. Check its status in ACG Funded.';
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
    && (window.location.pathname === '/login/broker' || new URLSearchParams(window.location.search).get('acg_connect_prop') === '1');
  const configuredTenant = String(import.meta.env.VITE_ACG_TRADER_TENANT || 'acg-funded').trim();
  const fundedUrl = approvedFundedUrl(import.meta.env.VITE_ACG_FUNDED_URL || 'https://acgfunded.com');
  const [form, setForm] = useState({ tenant: '', login: '', password: '' });
  const tenant = connectProp ? form.tenant.trim() : configuredTenant;
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (auth.authenticated && ['/login/funded','/login/broker'].includes(window.location.pathname)) {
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
    if (!ready) return;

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

  return (
    <main className="relative min-h-dvh overflow-x-hidden overflow-y-auto bg-black text-white">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hidden lg:block"
        style={{
          backgroundImage: [
            'radial-gradient(circle at 50% 46%, rgba(25,91,225,0.07), transparent 30%)',
            'linear-gradient(rgba(255,255,255,0.018) 1px, transparent 1px)',
            'linear-gradient(90deg, rgba(255,255,255,0.018) 1px, transparent 1px)',
          ].join(','),
          backgroundSize: 'auto, 42px 42px, 42px 42px',
        }}
      />

      <div className="relative mx-auto flex min-h-dvh w-full max-w-[520px] flex-col px-5 pb-[max(28px,env(safe-area-inset-bottom))] pt-[max(24px,calc(env(safe-area-inset-top)+16px))] sm:px-7 lg:max-w-none lg:items-center lg:justify-center lg:px-6 lg:py-10">
        <form
          onSubmit={submit}
          className="w-full lg:max-w-[460px] lg:rounded-[26px] lg:border lg:border-white/[0.09] lg:bg-[#0b0b0c] lg:p-8 lg:shadow-[0_32px_90px_rgba(0,0,0,.5)]"
        >
          <nav aria-label="Account access navigation" className="mb-5 flex flex-wrap items-center justify-between gap-3 text-[12px] font-semibold text-[#b8b8bc]">
            <a href="/terminal" className="inline-flex min-h-11 items-center gap-1 hover:text-white">Back to charts <ArrowUpRight size={13} aria-hidden="true"/></a>
            <a href="/login" className="inline-flex min-h-11 items-center hover:text-white">Personal account</a>
          </nav>
          <header>
            <img
              src="/acg-logo.png"
              alt="ACG"
              className="h-auto w-[82px] select-none lg:w-[92px]"
              draggable="false"
            />
            <h1 className="mt-7 text-[30px] font-black leading-none tracking-[-0.045em] text-white lg:mt-6">
              {connectProp ? 'Connect your account' : 'ACG Funded sign in'}
            </h1>
            <p className="mt-3 max-w-[360px] text-[14px] leading-6 text-[#8b8d93] lg:text-[13px] lg:leading-5">
              {connectProp
                ? 'Only connect an account issued by an organization explicitly integrated with ACG Trader. Enter the tenant ID and trading credentials your provider gave you.'
                : 'Access your trading workspace with the credentials issued from your ACG Funded account.'}
            </p>
          </header>

          <div className="mt-9 space-y-5 lg:mt-8 lg:space-y-4">
            {connectProp && (
              <Field
                label="Tenant ID / identifier"
                value={form.tenant}
                onChange={value => setForm(current => ({ ...current, tenant: value }))}
                autoComplete="organization"
                placeholder="Enter your organization's tenant identifier"
              />
            )}
            <Field
              label={connectProp ? 'Username / Trading Account ID' : 'Trading Account ID'}
              value={form.login}
              onChange={value => setForm(current => ({ ...current, login: value }))}
              autoComplete="username"
              placeholder="Enter trading account ID"
            />
            <PasswordField
              value={form.password}
              onChange={value => setForm(current => ({ ...current, password: value }))}
              visible={showPassword}
              onToggle={() => setShowPassword(current => !current)}
            />
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mt-4 rounded-[14px] border border-[#4b252b] bg-[#1b0f12] px-4 py-3 text-[12px] font-semibold leading-5 text-[#ff9da6]"
            >
              {errorMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !ready}
            className={[
              'mt-6 flex h-14 w-full items-center justify-center gap-2 rounded-[14px] border text-[14px] font-extrabold transition duration-150 lg:h-[52px] lg:text-[13px]',
              ready && !submitting
                ? 'border-[#316df0] bg-[#195be1] text-white shadow-[0_10px_30px_rgba(25,91,225,.18)] hover:bg-[#1d63f2] active:translate-y-px'
                : 'cursor-not-allowed border-[#24262b] bg-[#111214] text-[#656870]',
            ].join(' ')}
          >
            {submitting && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>

          {connectProp && (
            <p className="mt-4 text-center text-[12px] leading-5 text-[#8c8f96]">
              Have an ACG Funded trading account?{' '}
              <a href="/login/funded" className="font-semibold text-[#e4e5e8] underline underline-offset-2 hover:text-white">
                Use ACG Funded sign in
              </a>
            </p>
          )}

          {!connectProp && fundedUrl && (
            <a
              href={fundedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl text-[13px] font-semibold text-[#8c8f96] transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#195be1]"
            >
              Find credentials in ACG Funded
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          )}

          <div className="mt-8 flex items-center justify-center gap-2 border-t border-white/[0.06] pt-5 text-[11px] font-medium text-[#5f6269] lg:mt-7">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>ACG Trader · Authorized trading-account access</span>
          </div>
          <p className="mt-3 text-center text-[11px] leading-5 text-[#777b82]">
            Use only the trading-account credentials issued by ACG Funded or your authorized provider.
            Never enter a Google, email or banking password here.{' '}
            <a href="/account-security.html" className="underline underline-offset-2 hover:text-white">About this sign-in</a>
          </p>
          <p className="mt-3 text-center text-[10px] leading-4 text-[#777b82]">
            Platform developed by ACG-MANAGEMENT, UNIPESSOAL LDA, Portugal.
          </p>
        </form>
      </div>
    </main>
  );
}

function Field({ label, value, onChange, autoComplete, placeholder }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[11px] font-extrabold uppercase tracking-[0.11em] text-[#858890]">
        {label}
      </span>
      <input
        type="text"
        autoComplete={autoComplete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck="false"
        value={value}
        placeholder={placeholder}
        onChange={event => onChange(event.target.value)}
        className="h-14 w-full rounded-[14px] border border-[#292b30] bg-[#0c0d0f] px-4 text-[16px] font-semibold text-white outline-none transition placeholder:text-[#4f5259] focus:border-[#195be1] focus:ring-2 focus:ring-[#195be1]/20 lg:h-[52px] lg:text-[14px]"
      />
    </label>
  );
}

function PasswordField({ value, onChange, visible, onToggle }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[11px] font-extrabold uppercase tracking-[0.11em] text-[#858890]">
        Password
      </span>
      <span className="relative block">
        <input
          type={visible ? 'text' : 'password'}
          autoComplete="current-password"
          maxLength={256}
          value={value}
          placeholder="Enter password"
          onChange={event => onChange(event.target.value)}
          className="h-14 w-full rounded-[14px] border border-[#292b30] bg-[#0c0d0f] px-4 pr-14 text-[16px] font-semibold text-white outline-none transition placeholder:text-[#4f5259] focus:border-[#195be1] focus:ring-2 focus:ring-[#195be1]/20 lg:h-[52px] lg:text-[14px]"
        />
        <button
          type="button"
          onClick={onToggle}
          aria-label={visible ? 'Hide password' : 'Show password'}
          className="absolute inset-y-0 right-0 grid w-14 place-items-center rounded-r-[14px] text-[#777a82] transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#195be1]"
        >
          {visible ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
        </button>
      </span>
    </label>
  );
}
