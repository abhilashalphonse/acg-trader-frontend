import { accountExposureState } from './accountCapabilities.js';
import { isInstantAccount } from './accountPresentation.js';
import { readInstantRiskSummary } from './accountRisk.js';

export function exposureAvailability({ account, connectionStatus, market, commandState } = {}) {
  if (commandState?.accountSwitching) return { allowed: false, code: 'ACCOUNT_SWITCHING', reason: commandState?.accountSwitchError || 'Switching account — loading valuation, positions, orders, history and risk state' };
  if (commandState?.uncertain) return { allowed: false, code: 'EXECUTION_RECONCILING', reason: 'Reconciling an execution with unknown transport status' };
  if (connectionStatus !== 'ready') return { allowed: false, code: 'REALTIME_UNAVAILABLE', reason: 'Trading temporarily unavailable' };
  if (!account?.id) return { allowed: false, code: 'ACCOUNT_LOADING', reason: 'Trading account is still loading' };
  if (String(account.status || '').toUpperCase() !== 'ACTIVE') return { allowed: false, code: 'ACCOUNT_NOT_ACTIVE', reason: `Account is ${String(account.status || 'unavailable').toLowerCase()}` };
  if (account.tradingEnabled !== true) return { allowed: false, code: 'ACCOUNT_TRADING_DISABLED', reason: 'Trading is paused for this account' };

  if (isInstantAccount(account) && readInstantRiskSummary(account).paused) {
    return { allowed: false, code: 'INSTANT_DAILY_LOSS_PAUSED', reason: 'New trades paused until 00:00 UTC.' };
  }

  const accountState = accountExposureState(account);
  if (!accountState.allowed) return accountState;

  if (String(account.valuationStatus || '').toUpperCase() !== 'LIVE') return { allowed: false, code: 'VALUATION_NOT_LIVE', reason: 'Trading temporarily unavailable' };
  if (!market?.symbol) return { allowed: false, code: 'SYMBOL_MISSING', reason: 'No instrument is selected' };
  if (market.executionEnabled === false) return { allowed: false, code: 'INSTRUMENT_EXECUTION_DISABLED', reason: 'Chart-only market — trading is not enabled yet' };
  const state = String(market.marketState || '').toUpperCase();
  if (market.sessionOpen === false || state === 'CLOSED') return { allowed: false, code: 'SESSION_CLOSED', reason: 'Market closed · trading resumes when the session opens.' };
  if (market.isStale === true) return { allowed: false, code: 'QUOTE_STALE', reason: 'Trading temporarily unavailable' };
  if (['WAITING', 'STALE', 'DISCONNECTED', 'ERROR', 'DISABLED', 'UNAVAILABLE', 'SUBSCRIPTION_ERROR'].includes(state)) return { allowed: false, code: 'MARKET_DATA_UNAVAILABLE', reason: 'Trading temporarily unavailable' };
  const bid = Number(market.bid);
  const ask = Number(market.ask);
  if (!Number.isFinite(bid) || bid <= 0 || !Number.isFinite(ask) || ask <= 0) return { allowed: false, code: 'QUOTE_UNAVAILABLE', reason: 'Trading temporarily unavailable' };
  if (ask < bid) return { allowed: false, code: 'QUOTE_CROSSED', reason: 'Trading temporarily unavailable' };
  return { allowed: true, code: 'READY', reason: '', capabilities: accountState.capabilities };
}
