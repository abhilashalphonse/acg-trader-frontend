import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import AuthLayout, { Input } from './AuthLayout.jsx';
import { AUTH_PATHS, authModeForPath, navigateEntry } from '../landing/landing-routing.js';
import { useTraderAuth } from '../hooks/useTraderAuth.js';
import { SupabaseBrowserAuth, supabaseOnboardingEnabled } from '../auth/supabase-browser.js';

const isStrongEnough = password => typeof password === 'string' && password.length >= 12 && password.length <= 128;
const DEMO_RETRY_CODES = new Set([
  'PERSONAL_DEMO_LEDGER_UNAVAILABLE', 'PERSONAL_DEMO_UNAVAILABLE',
  'IDENTITY_CONFIRMATION_UNAVAILABLE', 'NETWORK_ERROR', 'REQUEST_TIMEOUT',
]);
const AUTH_FAILURE_MESSAGES = {
  signin: 'We couldn’t sign you in. Please try again.',
  signup: 'We couldn’t create your account. Please try again.',
  recover: 'We couldn’t send a recovery link. Please try again.',
  reset: 'We couldn’t update your password. Please try again or request a new recovery link.',
  callback: 'We couldn’t complete sign-in. Please start again.',
  google: 'We couldn’t start Google sign-in. Please try again or sign in with email.',
  setup: 'We couldn’t finish preparing your workspace. Please try again.',
  signout: 'We couldn’t sign you out. Please try again.',
};

function authFailureMessage(error, action) {
  if (error?.status === 429) return 'Too many attempts. Please wait a moment and try again.';
  if (action === 'callback' && error?.code === 'AUTH_LINK_SESSION_MISSING') {
    return 'This link can’t sign you in here. If your email is confirmed, log in with your password.';
  }
  if (action === 'callback' && ['AUTH_LINK_EXPIRED', 'otp_expired', 'flow_state_expired', 'flow_state_not_found'].includes(error?.code)) {
    return 'This link expired or was already used. If your email is confirmed, log in with your password.';
  }
  if (action === 'signin' && error?.code === 'invalid_credentials') return 'The email or password is incorrect.';
  if (action === 'signin' && error?.code === 'email_not_confirmed') return 'Check your email and confirm your address before signing in.';
  if (['signup', 'reset'].includes(action) && error?.code === 'weak_password') {
    return 'Choose a stronger password with at least 12 characters.';
  }
  if (action === 'reset' && error?.code === 'same_password') return 'Choose a password you haven’t used on this account.';
  return AUTH_FAILURE_MESSAGES[action];
}

function authMode() {
  return authModeForPath(window.location.pathname, window.location.search);
}

function GoogleMark() {
  return <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.09Z"/>
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.76c-.98.66-2.23 1.05-3.71 1.05-2.86 0-5.29-1.93-6.16-4.53H2.15v2.84A11 11 0 0 0 12 23Z"/>
    <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.15a11 11 0 0 0 0 9.88Z"/>
    <path fill="#EA4335" d="M12 5.37c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.58 10.58 0 0 0 12 1a11 11 0 0 0-9.85 6.06L5.84 9.9C6.71 7.3 9.14 5.37 12 5.37Z"/>
  </svg>;
}

function Button({ children, secondary = false, disabled = false, onClick, submit = false }) {
  return <button type={submit ? 'submit' : 'button'} onClick={onClick} disabled={disabled}
    className={'acg-auth-button'+(secondary?' acg-auth-button--secondary':'')}>{children}</button>;
}
export default function StandaloneAuthPage() {
  const auth = useTraderAuth();
  const browser = useMemo(() => new SupabaseBrowserAuth(), []);
  const [mode, setMode] = useState(authMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const enabled = supabaseOnboardingEnabled();

  const go = next => {
    setMode(next); setError(''); setPassword(''); setConfirmation('');
    window.history.pushState({}, '', AUTH_PATHS[next]);
  };

  // Keep the browser back/forward controls aligned with the visible form.
  useEffect(() => {
    const onPop = () => { setMode(authMode()); setError(''); setPassword(''); setConfirmation(''); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // The backend selects the ACG Trader-owned demo namespace. No tenant
  // IDs, partner grants, balances or platform calculations are passed here.
  const startContext = async () => {
    const token = await browser.currentAccessToken();
    if (!token) { go('signin'); return; }
    try {
      await auth.loginPersonalDemo(token);
      navigateEntry('/terminal');
    } catch (nextError) {
      if (DEMO_RETRY_CODES.has(nextError?.code)) setMode('setup');
      throw nextError;
    }
  };

  useEffect(() => {
    if (!enabled) {
      // A disabled onboarding feature must not leave OAuth codes or recovery
      // tokens in the browser address bar or history.
      if (window.location.pathname === '/auth/callback') {
        browser.clearCallbackUrl();
        browser.clearPkce();
      }
      return;
    }
    let active = true;
    const initialise = async () => {
      setBusy(true); setError('');
      try {
        if (window.location.pathname === '/auth/callback') {
          const result = await browser.consumeCallback();
          if (!active) return;
          if (result.kind === 'recovery') { setMode('reset'); return; }
          await startContext();
        } else if (browser.readSession()) {
          await startContext();
        }
      } catch (nextError) {
        if (!active) return;
        const retryable = DEMO_RETRY_CODES.has(nextError?.code);
        setError(authFailureMessage(nextError, retryable ? 'setup' : 'callback'));
        setMode(retryable ? 'setup' : 'signin');
      } finally { if (active) setBusy(false); }
    };
    void initialise();
    return () => { active = false; };
  }, [browser, enabled]);

  const handleSubmit = async event => {
    event.preventDefault();
    if (!enabled || busy) return;
    if (mode === 'signup' && !isStrongEnough(password)) {
      setError('Use a password of 12 to 128 characters.');
      return;
    }
    if (mode === 'reset' && (!isStrongEnough(password) || password !== confirmation)) {
      setError('Passwords must match and contain 12 to 128 characters.');
      return;
    }
    setBusy(true); setError('');
    try {
      if (mode === 'signin') {
        await browser.signInPassword(email, password);
        await startContext();
      } else if (mode === 'signup') {
        const session = await browser.signUp(email, password);
        if (session) await startContext();
        else setMode('verify');
      } else if (mode === 'recover') {
        await browser.recover(email);
        setMode('recovery-sent');
      } else if (mode === 'reset') {
        await browser.changePassword(password);
        setMode('reset-complete');
      }
    } catch (nextError) {
      setError(authFailureMessage(nextError, DEMO_RETRY_CODES.has(nextError?.code) ? 'setup' : mode));
    }
    finally { setBusy(false); }
  };

  const signOut = async () => {
    setBusy(true); setError('');
    try { await browser.signOut(); go('signin'); }
    catch (nextError) { setError(authFailureMessage(nextError, 'signout')); }
    finally { setBusy(false); }
  };

  const showBusy = busy && <Loader2 size={17} className="animate-spin" aria-hidden="true"/>;
  return <AuthLayout account={!enabled || mode === 'signin' ? 'personal' : null}
    security={<p>{enabled && <>Google sign-in redirects to Google. Never enter your Google password here. </>}
      <a href="/account-security.html">Account security</a></p>}>
    {!enabled ? <div className="acg-auth-status">
      <span className="acg-auth-panel-eyebrow">ACG TRADER / PREVIEW</span>
      <div className="acg-auth-status-icon"><ShieldCheck size={24}/></div>
      <h2>Personal access.<br/>Coming soon.</h2>
      <p>Standalone email and Google registration are not enabled in this build.
        You can still sign in with an issued trading account.</p>
      <div className="acg-auth-status-actions">
        <a href="/login/funded" className="acg-auth-button">Open existing login <ArrowUpRight size={16}/></a>
      </div>
    </div> : <>
      {['signin','signup','recover','reset'].includes(mode) && <>
        {mode === 'signin' ? <h2 className="sr-only">Welcome back.</h2> : <>
          <h2>{mode === 'signup' ? 'Create your account.' : mode === 'recover' ? 'Reset your password' : 'Set a new password'}</h2>
          <p className="acg-auth-panel-copy">
            {mode === 'signup' ? 'Sign up with email or Google to get a personal demo account.'
              : mode === 'recover' ? 'Enter your email. We’ll send you a secure password recovery link.'
                : 'Choose a new password to regain access.'}
          </p>
        </>}
        <form className="acg-auth-form" onSubmit={handleSubmit}>
          {mode!=='reset' && <Input label="Email" type="email"
            value={email} onChange={setEmail} autoComplete="email"/>}
          {mode!=='recover' && <Input label={mode==='reset'?'New password':'Password'} type="password"
            value={password}
            onChange={setPassword} minLength={mode==='signup'||mode==='reset'?12:undefined}
            autoComplete={mode==='signup'||mode==='reset'?'new-password':'current-password'}
            action={mode==='signin'?<button className="acg-auth-forgot" type="button"
              onClick={()=>go('recover')}>Forgot password?</button>:null}/>}
          {mode==='reset' && <Input label="Confirm new password" type="password"
            value={confirmation} onChange={setConfirmation} autoComplete="new-password"/>}
          {mode==='signup' && <p className="acg-auth-panel-form-note">
            Use at least 12 characters. Email confirmation may be required before your virtual demo is created.
          </p>}
          {error && <p role="alert" className="acg-auth-error">{error}</p>}
          <Button submit disabled={busy}>
            {showBusy}{mode==='signup'?'Create account':mode==='recover'?'Send recovery link'
              :mode==='reset'?'Update password':'Log in'}
            {!busy && <ArrowUpRight size={18} aria-hidden="true"/>}
          </Button>
          {['signin','signup'].includes(mode) && <>
            <div className="acg-auth-separator"><span>or</span></div>
            <button type="button" className="acg-auth-google" disabled={busy}
              onClick={async()=>{
                setBusy(true);setError('');
                try{await browser.signInGoogle();}
                catch(e){setError(authFailureMessage(e, 'google'));setBusy(false);}
              }}><GoogleMark/> Continue with Google</button>
          </>}
          <div className="acg-auth-actions">
            {mode==='signin' && <p>New here? <button type="button"
              onClick={()=>go('signup')}>Create an account</button></p>}
            {mode==='signup' && <p>Already have an account? <button type="button"
              onClick={()=>go('signin')}>Log in</button></p>}
            {!['signin','signup'].includes(mode) && <button type="button" onClick={()=>go('signin')}>
              <ArrowLeft size={13} style={{verticalAlign:'middle',marginRight:5}}/>Back to sign in
            </button>}
          </div>
        </form>
      </>}
      {mode==='callback' && <div className="acg-auth-status" role="status">
        <div className="acg-auth-status-icon"><Loader2 size={24} className="animate-spin"/></div>
        <h2>Completing sign in.</h2>
        <p>Securing your session and preparing your personal workspace.</p>
      </div>}
      {['verify','recovery-sent','reset-complete'].includes(mode) && <div className="acg-auth-status" role="status">
        <div className="acg-auth-status-icon"><CheckCircle2 size={25}/></div>
        <p className="acg-auth-panel-eyebrow">ACG TRADER / ACCOUNT ACCESS</p>
        <h2>{mode==='verify'?'Check your email.':mode==='recovery-sent'?'Check your inbox.':'Password updated.'}</h2>
        <p>{mode==='verify'
          ?'Open the verification link in this browser to sign in and set up your $100,000 virtual demo. If you confirm your email in a different browser or on another device, log in with your password.'
          :mode==='recovery-sent'?'If an account exists, you will receive a password recovery link.'
            :'Your password has been updated. Sign in to continue.'}</p>
        <div className="acg-auth-status-actions">
          <Button onClick={()=>go('signin')}>Back to sign in <ArrowRight size={16}/></Button>
        </div>
      </div>}
      {mode==='setup' && <div className="acg-auth-status" role="status">
        <div className="acg-auth-status-icon"><Loader2 size={25} className="animate-spin"/></div>
        <p className="acg-auth-panel-eyebrow">ACG TRADER / DEMO SETUP</p>
        <h2>Your workspace<br/>is almost ready.</h2>
        <p>We couldn’t finish setting up your $100,000 virtual demo. Retry safely—your account and
          opening balance will not be duplicated.</p>
        {error && <p className="acg-auth-error" role="alert">{error}</p>}
        <div className="acg-auth-status-actions">
          <Button disabled={busy} onClick={async()=>{
            setBusy(true);setError('');
            try{await startContext();}catch(e){setError(authFailureMessage(e, 'setup'));}
            finally{setBusy(false);}
          }}>{showBusy} Retry demo setup <ArrowRight size={16}/></Button>
          <Button secondary disabled={busy} onClick={()=>void signOut()}>Sign out</Button>
        </div>
      </div>}
    </>}
  </AuthLayout>;
}
