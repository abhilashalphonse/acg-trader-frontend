import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { authApi } from '../api/auth.js';
import { ApiError } from '../api/client.js';
import { SESSION_STORAGE_KEY } from '../api/config.js';
import { SupabaseBrowserAuth } from './supabase-browser.js';
import { setReturningSessionHint } from '../landing/landing-routing.js';
import { canRenderTraderWorkspace } from './sessionAuthorization.js';

export const AuthContext = createContext(null);

const REFRESH_EARLY_MS = 2 * 60 * 1000;
const WAKE_REFRESH_WINDOW_MS = 5 * 60 * 1000;
const NETWORK_RETRY_MS = 15 * 1000;
const ACCOUNT_GRANT_REFRESH_MS = 45 * 1000;

function sessionFromAuthResponse(response) {
  if (!response?.accessToken || !response?.expiresAt || !response?.session) {
    throw new ApiError('Authentication response is missing session data', { code: 'INVALID_AUTH_RESPONSE' });
  }
  return {
    accessToken: response.accessToken,
    expiresAt: response.expiresAt,
    refreshExpiresAt: response.refreshExpiresAt || null,
    principal: {
      sessionId: response.session.id,
      tenantId: response.session.tenantId,
      ownerExternalRef: response.session.ownerExternalRef ?? null,
      fundedCustomerEmail: response.session.fundedCustomerEmail ?? null,
      accountIds: Array.isArray(response.session.accountIds) ? response.session.accountIds.map(String) : [],
      selectedAccountId: response.session.selectedAccountId ? String(response.session.selectedAccountId) : null,
      authMethod: response.session.authMethod,
      userId: response.session.userId || null,
      expiresAt: response.expiresAt,
      refreshExpiresAt: response.refreshExpiresAt || null,
    },
  };
}

function federationTicketFromUrl() {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  return url.searchParams.get('ticket') || url.searchParams.get('acg_ticket');
}

function clearFederationTicketFromUrl() {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const hadTicket = url.searchParams.has('ticket') || url.searchParams.has('acg_ticket');
  if (!hadTicket) return;
  url.searchParams.delete('ticket');
  url.searchParams.delete('acg_ticket');
  window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
}

function readLegacyStoredSession() {
  if (typeof window === 'undefined') return null;
  try {
    const parsed = JSON.parse(window.sessionStorage.getItem(SESSION_STORAGE_KEY) || 'null');
    if (!parsed?.accessToken || !parsed?.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

function clearLegacyStoredSession() {
  if (typeof window === 'undefined') return;
  try { window.sessionStorage.removeItem(SESSION_STORAGE_KEY); } catch { /* storage unavailable */ }
}

function sleep(ms) {
  return new Promise(resolve => window.setTimeout(resolve, ms));
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [status, setStatus] = useState('bootstrapping');
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const sessionRef = useRef(null);
  const authMutationEpochRef=useRef(0);
  const refreshPromiseRef = useRef(null);
  const refreshRetryRef = useRef(null);
  const retryTimerRef = useRef(null);
  const grantRefreshPromiseRef = useRef(null);

  const commitSession = useCallback(next => {
    sessionRef.current = next;
    setSession(next);
    setStatus(next ? 'authenticated' : 'anonymous');
    setError(null);
    if (next) {
      clearLegacyStoredSession();
      setReturningSessionHint(true);
    }
  }, []);

  const hardClearSession = useCallback((reason = null) => {
    sessionRef.current = null;
    setSession(null);
    setStatus('anonymous');
    setError(reason ? (reason instanceof Error ? reason : new Error(String(reason))) : null);
    clearLegacyStoredSession();
    setReturningSessionHint(false);
  }, []);

  const markReauthRequired = useCallback(reason => {
    const current = sessionRef.current;
    if (current?.principal) {
      const next = { ...current, accessToken: null, expiresAt: null };
      sessionRef.current = next;
      setSession(next);
      setStatus('reauth-required');
      setError(reason ? (reason instanceof Error ? reason : new Error(String(reason))) : null);
      return;
    }
    hardClearSession(reason);
  }, [hardClearSession]);

  const refreshSession = useCallback(async () => {
    if (refreshPromiseRef.current) return refreshPromiseRef.current;

    const scheduleRetry = () => {
      if (typeof window === 'undefined' || retryTimerRef.current) return;
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        void refreshRetryRef.current?.().catch(() => {});
      }, NETWORK_RETRY_MS);
    };

    const task = (async () => {
      setRefreshing(true);
      const legacyAccessToken = sessionRef.current?.accessToken || readLegacyStoredSession()?.accessToken || null;

      let response;
      try {
        response = await authApi.refresh(legacyAccessToken);
      } catch (firstError) {
        if (firstError?.status === 401) {
          // A second tab may have rotated the shared refresh cookie a moment
          // earlier. Retry once so the browser can apply that Set-Cookie first.
          await sleep(220);
          try {
            response = await authApi.refresh(legacyAccessToken);
          } catch (secondError) {
            if (secondError?.status === 401) {
              markReauthRequired(secondError);
              throw secondError;
            }
            setError(secondError);
            scheduleRetry();
            throw secondError;
          }
        } else {
          setError(firstError);
          scheduleRetry();
          throw firstError;
        }
      }

      const current = sessionRef.current;
      const next = sessionFromAuthResponse(response);
      const currentSelected = current?.principal?.selectedAccountId ? String(current.principal.selectedAccountId) : null;
      const refreshedAccountIds = Array.isArray(next?.principal?.accountIds) ? next.principal.accountIds.map(String) : [];
      if (currentSelected && refreshedAccountIds.includes(currentSelected)) {
        next.principal.selectedAccountId = currentSelected;
      }
      if (current?.principal?.accountGrants && ['FEDERATED', 'SUPABASE'].includes(next?.principal?.authMethod)) {
        next.principal.accountGrants = current.principal.accountGrants;
        next.principal.grantsRefreshedAt = current.principal.grantsRefreshedAt || null;
      }
      commitSession(next);
      return next;
    })().finally(() => {
      setRefreshing(false);
      refreshPromiseRef.current = null;
    });

    refreshPromiseRef.current = task;
    return task;
  }, [commitSession, markReauthRequired]);

  useEffect(() => {
    refreshRetryRef.current = refreshSession;
  }, [refreshSession]);

  const ensureFreshAccessToken = useCallback(async ({ minValidityMs = 30_000 } = {}) => {
    const inFlight = refreshPromiseRef.current;
    if (inFlight) {
      const renewed = await inFlight;
      return renewed?.accessToken || sessionRef.current?.accessToken || null;
    }

    const current = sessionRef.current;
    const expiresAtMs = current?.expiresAt ? new Date(current.expiresAt).getTime() : 0;
    const remainingMs = Number.isFinite(expiresAtMs) ? expiresAtMs - Date.now() : 0;
    const requiredValidityMs = Math.max(0, Number(minValidityMs) || 0);
    if (current?.accessToken && remainingMs > requiredValidityMs) return current.accessToken;

    const renewed = await refreshSession();
    return renewed?.accessToken || sessionRef.current?.accessToken || null;
  }, [refreshSession]);

  const refreshAccountGrants = useCallback(async () => {
    if (grantRefreshPromiseRef.current) return grantRefreshPromiseRef.current;

    const task = (async () => {
      let token = await ensureFreshAccessToken({ minValidityMs: 30_000 });
      if (!token) return null;

      let response;
      try {
        response = await authApi.accounts(token);
      } catch (firstError) {
        if (firstError?.status !== 401) throw firstError;
        const renewed = await refreshSession();
        token = renewed?.accessToken || null;
        if (!token) throw firstError;
        response = await authApi.accounts(token);
      }

      const accounts = Array.isArray(response?.accounts) ? response.accounts : [];
      const accountIds = accounts.map(item => String(item?.id || '')).filter(Boolean);
      const current = sessionRef.current;
      if (!current?.principal) return null;

      const currentSelected = current.principal.selectedAccountId ? String(current.principal.selectedAccountId) : null;
      const serverSelected = response?.selectedAccountId ? String(response.selectedAccountId) : null;
      const selectedAccountId = accountIds.includes(currentSelected)
        ? currentSelected
        : accountIds.includes(serverSelected)
          ? serverSelected
          : accountIds[0] || null;

      const principal = {
        ...current.principal,
        accountIds,
        selectedAccountId,
        accountGrants: accounts,
        grantsRefreshedAt: new Date().toISOString(),
      };
      const next = { ...current, principal };
      commitSession(next);
      return { accounts, selectedAccountId, principal };
    })().catch(nextError => {
      setError(nextError);
      throw nextError;
    }).finally(() => {
      grantRefreshPromiseRef.current = null;
    });

    grantRefreshPromiseRef.current = task;
    return task;
  }, [commitSession, ensureFreshAccessToken, refreshSession]);

  const exchangeTicket = useCallback(async ticket => {
    authMutationEpochRef.current++;
    setStatus('authenticating');
    setError(null);
    try {
      const response = await authApi.exchangeFederationTicket(ticket);
      const next = sessionFromAuthResponse(response);
      commitSession(next);
      return next;
    } catch (nextError) {
      hardClearSession(nextError);
      throw nextError;
    }
  }, [commitSession, hardClearSession]);

  const login = useCallback(async credentials => {
    authMutationEpochRef.current++;
    setStatus('authenticating');
    setError(null);
    try {
      const response = await authApi.login(credentials);
      const next = sessionFromAuthResponse(response);
      commitSession(next);
      return next;
    } catch (nextError) {
      setStatus('anonymous');
      setError(nextError);
      throw nextError;
    }
  }, [commitSession]);

  const loginPersonalDemo = useCallback(async identityToken => {
    authMutationEpochRef.current++;
    setStatus('authenticating');
    setError(null);
    try {
      const response = await authApi.createPersonalDemo(identityToken);
      const next = sessionFromAuthResponse(response);
      if (next?.principal?.authMethod !== 'SUPABASE' ||
          !next?.principal?.accountIds?.length) {
        throw new ApiError('Personal demo session is missing authorized trading access', {
          code: 'INVALID_PERSONAL_DEMO_RESPONSE',
        });
      }
      commitSession(next);
      return { ...next, personalDemo: response.personalDemo };
    } catch (nextError) {
      setStatus('anonymous');
      setError(nextError);
      throw nextError;
    }
  }, [commitSession]);

  const logout = useCallback(async () => {
    authMutationEpochRef.current++;
    const token = sessionRef.current?.accessToken || null;
    const wasSupabase = sessionRef.current?.principal?.authMethod === 'SUPABASE';
    // Do not present a successful logout while the HttpOnly refresh cookie
    // may still restore the session. A failed server revoke keeps the current
    // session available so the user can retry.
    await authApi.logout(token);
    if (wasSupabase) await new SupabaseBrowserAuth().signOut();
    hardClearSession(null);
  }, [hardClearSession]);

  const refreshPrincipal = useCallback(async () => {
    let token = sessionRef.current?.accessToken || null;
    if (!token) {
      const renewed = await refreshSession();
      token = renewed?.accessToken || null;
    }
    if (!token) return null;

    try {
      const response = await authApi.me(token);
      const principal = response?.principal;
      if (!principal) throw new ApiError('Session response is missing principal data', { code: 'INVALID_AUTH_RESPONSE' });
      const current = sessionRef.current;
      const currentSelected = current?.principal?.selectedAccountId ? String(current.principal.selectedAccountId) : null;
      const refreshedAccountIds = Array.isArray(principal.accountIds) ? principal.accountIds.map(String) : [];
      const mergedPrincipal = {
        ...principal,
        selectedAccountId: currentSelected && refreshedAccountIds.includes(currentSelected)
          ? currentSelected
          : principal.selectedAccountId || null,
        accountGrants: current?.principal?.accountGrants || principal.accountGrants || [],
        grantsRefreshedAt: current?.principal?.grantsRefreshedAt || principal.grantsRefreshedAt || null,
      };
      const next = {
        ...current,
        expiresAt: principal.expiresAt || current?.expiresAt || null,
        refreshExpiresAt: principal.refreshExpiresAt || current?.refreshExpiresAt || null,
        principal: mergedPrincipal,
      };
      commitSession(next);
      return principal;
    } catch (nextError) {
      if (nextError?.status === 401) {
        const renewed = await refreshSession();
        return renewed?.principal || null;
      }
      setError(nextError);
      throw nextError;
    }
  }, [commitSession, refreshSession]);

  const setSelectedAccountId = useCallback(nextAccountId => {
    const target = String(nextAccountId || '').trim();
    const current = sessionRef.current;
    if (!current?.principal || !target) return null;

    const accountIds = (current.principal.accountIds || []).map(String);
    if (!accountIds.includes(target)) {
      throw new ApiError('Trading session does not grant access to this account', {
        status: 403,
        code: 'ACCOUNT_ACCESS_FORBIDDEN',
      });
    }
    if (String(current.principal.selectedAccountId || '') === target) return target;

    const next = {
      ...current,
      principal: { ...current.principal, selectedAccountId: target },
    };
    sessionRef.current = next;
    setSession(next);
    return target;
  }, []);

  const invalidateSession = useCallback((reason = null) => {
    markReauthRequired(reason || new Error('Trading session needs authentication'));
  }, [markReauthRequired]);

  useEffect(() => {
    const controller = new AbortController();
    const epoch=authMutationEpochRef.current;
    const obsolete=()=>controller.signal.aborted||epoch!==authMutationEpochRef.current;
    const timer = window.setTimeout(() => {
      void (async () => {
        if(obsolete())return;
        const ticket = federationTicketFromUrl();
        if (ticket) {
          clearFederationTicketFromUrl();
          try {
            const response = await authApi.exchangeFederationTicket(ticket, controller.signal);
            if (obsolete()) return;
            commitSession(sessionFromAuthResponse(response));
            // Legacy root federation launches end at the canonical terminal.
            if (window.location.pathname === '/') {
              const current = new URL(window.location.href);
              window.history.replaceState(window.history.state, '', '/terminal' + current.search + current.hash);
            }
          } catch (nextError) {
            if (obsolete()) return;
            hardClearSession(nextError);
          }
          return;
        }

        const legacy = readLegacyStoredSession();
        try {
          const response = await authApi.refresh(legacy?.accessToken || null, controller.signal);
          if (obsolete()) return;
          commitSession(sessionFromAuthResponse(response));
        } catch (nextError) {
          if (obsolete()) return;
          if (nextError?.status === 401) {
            hardClearSession(null);
          } else {
            // Never present the protected terminal as authenticated when the
            // backend cannot verify the session, including legacy access tokens.
            // A network outage must fail closed rather than trusting cached JSON.
            clearLegacyStoredSession();
            setStatus('anonymous');
            setError(nextError);
          }
        }
      })();
    }, 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [commitSession, hardClearSession]);

  useEffect(() => {
    if (!session?.accessToken || !session?.expiresAt || status !== 'authenticated') return undefined;
    const expiresAtMs = new Date(session.expiresAt).getTime();
    const delay = Math.max(0, expiresAtMs - Date.now() - REFRESH_EARLY_MS);
    const timer = window.setTimeout(() => {
      void refreshSession().catch(() => {});
    }, delay);
    return () => window.clearTimeout(timer);
  }, [refreshSession, session?.accessToken, session?.expiresAt, status]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const refreshAfterWake = () => {
      const current = sessionRef.current;
      if (!current?.principal) return;
      const remaining = current.expiresAt ? new Date(current.expiresAt).getTime() - Date.now() : 0;
      if (!current.accessToken || remaining <= WAKE_REFRESH_WINDOW_MS) {
        void refreshSession().then(next => {
          if (['FEDERATED', 'SUPABASE'].includes(next?.principal?.authMethod)) void refreshAccountGrants().catch(() => {});
        }).catch(() => {});
        return;
      }
      if (['FEDERATED', 'SUPABASE'].includes(current.principal.authMethod)) void refreshAccountGrants().catch(() => {});
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshAfterWake();
    };

    window.addEventListener('online', refreshAfterWake);
    window.addEventListener('focus', refreshAfterWake);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.removeEventListener('online', refreshAfterWake);
      window.removeEventListener('focus', refreshAfterWake);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refreshAccountGrants, refreshSession]);

  useEffect(() => {
    if (status !== 'authenticated' || !['FEDERATED', 'SUPABASE'].includes(session?.principal?.authMethod)) return undefined;

    let active = true;
    const refresh = () => {
      if (!active) return;
      void refreshAccountGrants().catch(() => {});
    };
    const initial = window.setTimeout(refresh, 0);
    const interval = window.setInterval(refresh, ACCOUNT_GRANT_REFRESH_MS);

    return () => {
      active = false;
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [refreshAccountGrants, session?.principal?.authMethod, status]);

  useEffect(() => () => {
    if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
  }, []);

  const value = useMemo(() => ({
    accessToken: session?.accessToken || null,
    principal: session?.principal || null,
    expiresAt: session?.expiresAt || null,
    refreshExpiresAt: session?.refreshExpiresAt || null,
    // A revoked, expired or reauthentication-required session may retain UI
    // metadata for recovery, but must never expose the protected workspace.
    authenticated: canRenderTraderWorkspace(status, session),
    accessReady: status === 'authenticated' && Boolean(session?.accessToken),
    status,
    error,
    refreshing,
    login,
    loginPersonalDemo,
    exchangeTicket,
    logout,
    refreshPrincipal,
    refreshAccountGrants,
    refreshSession,
    ensureFreshAccessToken,
    setSelectedAccountId,
    invalidateSession,
  }), [
    error,
    exchangeTicket,
    invalidateSession,
    login,
    loginPersonalDemo,
    logout,
    refreshPrincipal,
    refreshAccountGrants,
    refreshSession,
    ensureFreshAccessToken,
    setSelectedAccountId,
    refreshing,
    session,
    status,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
