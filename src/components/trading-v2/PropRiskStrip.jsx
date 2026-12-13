import React, { useMemo } from 'react';
import { Activity, ShieldAlert, Target, TrendingDown } from 'lucide-react';
import { calculateAccountRiskSummary, readInstantRiskSummary } from '../../utils/accountRisk.js';
import { accountLimitsUnavailableCopy, accountRiskTitle, isInstantAccount, isMasterAccount } from '../../utils/accountPresentation.js';
import { deriveAccountCapabilities } from '../../utils/accountCapabilities.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function money(value, currency = 'USD') {
  if (value === null || value === undefined || value === '') return '—';
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(number);
  } catch {
    return `${number.toFixed(0)} ${currency}`;
  }
}

function Meter({ label, value, limit, headline, tone = 'neutral', currency = 'USD', embedded = false }) {
  const percent = limit > 0 ? clamp((value / limit) * 100, 0, 100) : 0;
  const barClass = tone === 'danger' ? 'bg-[#ff6370]' : tone === 'success' ? 'bg-[#39d7a1]' : 'bg-[#0C1013]';
  return (
    <div className="min-w-0 flex-1">
      <div className={`flex items-center justify-between gap-2 uppercase ${embedded ? 'text-[7px] font-semibold tracking-[0.08em] text-[#77777D]' : 'text-[8px] font-semibold tracking-[0.07em] text-[#68686E]'}`}>
        <span>{label}</span>
        <span className={embedded ? 'font-mono tabular-nums text-[#9a9aa0]' : 'text-[#A0A0A6]'}>{headline}</span>
      </div>
      <div className={`${embedded ? 'mt-1 h-px bg-white/[0.07]' : 'mt-1 h-1.5 rounded-full bg-[#0C1013]'} overflow-hidden`}>
        <div className={`${embedded ? 'h-px' : 'h-full rounded-full'} ${barClass}`} style={{ width: `${percent}%` }} />
      </div>
      <div className={`${embedded ? 'mt-1 text-[7px]' : 'mt-1 text-[8px]'} flex items-center justify-between gap-1 font-medium text-[#68686E]`}>
        <span className="truncate font-mono tabular-nums">{money(value, currency)} / {money(limit, currency)}</span>
        <span className="shrink-0 font-mono tabular-nums">{percent.toFixed(0)}% used</span>
      </div>
    </div>
  );
}

export const calculateRiskSummary = calculateAccountRiskSummary;

export default function PropRiskStrip({ account, plannedRisk = 0, compact = false, embedded = false }) {
  const risk = useMemo(() => calculateAccountRiskSummary(account, plannedRisk), [account, plannedRisk]);
  const hasChallengeRules = risk.dailyLossLimit > 0 || risk.maxLossLimit > 0 || risk.profitTarget > 0;
  const riskWarning = risk.dailyLossLimit > 0 && plannedRisk > 0 && (!risk.riskAvailabilityLive || plannedRisk >= risk.remainingDaily * 0.75);
  const currency = account?.currency || 'USD';
  const valuation = String(account?.valuationStatus || 'WAITING').toUpperCase();
  const master = isMasterAccount(account);
  const riskTitle = accountRiskTitle(account);
  const capabilities = deriveAccountCapabilities(account);
  const usedMargin = Number(account?.usedMargin);
  const marginLevel = Number(account?.marginLevel);
  const marginLevelText = Number.isFinite(usedMargin) && usedMargin <= 0
    ? '—'
    : Number.isFinite(marginLevel)
      ? `${marginLevel.toFixed(1)}%`
      : '—';
  const stopOutText = `${Number(capabilities.marginStopOutLevelPercent || 50).toFixed(0)}%`;

  if (isInstantAccount(account)) {
    const instant = readInstantRiskSummary(account);
    const formatter = new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 2 });
    const show = value => value === null ? '—' : formatter.format(value);
    return (
      <section aria-label="Instant trading limits" className={`border-y border-white/[0.06] bg-[#0d0d10] ${compact ? 'px-2 py-1' : 'px-3 py-2.5'}`}>
        <div className="flex flex-wrap justify-between gap-1 text-[9px] text-[#A0A0A6]">
          <strong className="text-[#E6EDF3]">Instant trading limits</strong>
          {account.status === 'ACTIVE' && instant.paused && <span role="status" className="text-[#E7BD58]">Daily pause until 00:00 UTC</span>}
          {account.riskPolicy?.maxMarginUsagePercent && <span>Margin ceiling {account.riskPolicy.maxMarginUsagePercent}%</span>}
          {instant.drawdownRoom === null && <span>Live risk data pending</span>}
        </div>
        <div className="mt-1.5 grid grid-cols-3 gap-2">
          <HealthStat label={'Trailing floor · ' + show(instant.floor)} value={show(instant.drawdownRoom) + ' room'} />
          <HealthStat label="Daily loss" value={show(instant.dailyLoss) + ' / ' + show(instant.dailyLimit)} />
          <HealthStat label="Floating loss" value={show(instant.floatingLoss) + ' / ' + show(instant.floatingLimit)} />
        </div>
      </section>
    );
  }

  if (!hasChallengeRules) {
    if (compact) {
      return (
        <div className="flex h-10 items-center gap-4 border-y border-white/[0.06] bg-[#07090B] px-3 text-[9px]">
          <span className="flex items-center gap-1 font-bold text-[#68686E]"><Activity size={11}/>Valuation <b className={valuation === 'LIVE' ? 'text-[#42D7A1]' : valuation === 'STALE' ? 'text-[#E7BD58]' : 'text-[#A0A0A6]'}>{valuation}</b></span>
          <span className="text-[#68686E]">Free <b className="text-[#E6EDF3]">{money(account?.freeMargin, currency)}</b></span>
          <span className="text-[#68686E]">Used <b className="text-[#E6EDF3]">{money(account?.usedMargin, currency)}</b></span>
          <span className={capabilities.marginStopOutActive ? 'ml-auto font-bold text-[#FF6F7A]' : 'ml-auto text-[#68686E]'}>Margin <b className={capabilities.marginStopOutActive ? 'text-[#FF6F7A]' : 'text-[#E6EDF3]'}>{marginLevelText}</b>{capabilities.marginStopOutActive ? ' · STOP-OUT' : ''}</span>
        </div>
      );
    }

    return (
      <section className={`${embedded ? 'bg-[#0d0d10] px-3 py-2.5' : 'mt-2.5 border-y border-white/[0.06] bg-black px-1 py-3'}`}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0"><div className="flex items-center gap-1.5"><Activity size={13} className="text-[#195be1]"/><b className="text-[12px] font-semibold text-[#E6EDF3]">Account Health</b></div><p className="mt-1 text-[9px] text-[#68686E]">Live account valuation</p></div>
          <div className="text-right"><span className="block text-[8px] uppercase tracking-[0.08em] text-[#68686E]">Valuation</span><b className={`mt-0.5 block text-[11px] ${valuation === 'LIVE' ? 'text-[#42D7A1]' : valuation === 'STALE' ? 'text-[#E7BD58]' : 'text-[#A0A0A6]'}`}>{valuation}</b></div>
        </div>
        <div className="mt-2.5 grid grid-cols-4 gap-2"><HealthStat label="Equity" value={money(account?.equity, currency)}/><HealthStat label="Free margin" value={money(account?.freeMargin, currency)}/><HealthStat label="Margin level" value={marginLevelText}/><HealthStat label="Stop-out" value={stopOutText}/></div>
        {capabilities.marginStopOutActive && <div className="mt-2 border-t border-[#5d2b34] pt-2 text-[8px] font-semibold text-[#FF6F7A]">Margin stop-out in progress · new exposure is disabled while risk-reducing closes remain available.</div>}
        {plannedRisk > 0 && <div className="mt-2.5 border-t border-white/[0.06] px-0 py-2 text-[8px] font-semibold text-[#A0A0A6]">Estimated ticket risk <b className="text-[#e6edf3]">{money(plannedRisk, currency)}</b>. {accountLimitsUnavailableCopy(account)}</div>}
      </section>
    );
  }

  if (compact) {
    return (
      <div className="flex h-9 items-center gap-3 border-y border-white/[0.06] bg-[#07090B] px-3 text-[8px]">
        <span className="flex items-center gap-1 font-bold text-[#68686E]"><ShieldAlert size={11}/>Daily <b className={riskWarning ? 'text-[#FF6F7A]' : 'text-[#E6EDF3]'}>{money(risk.remainingDaily, currency)}</b></span>
        <span className="text-[#68686E]">Max <b className="text-[#E6EDF3]">{money(risk.remainingMax, currency)}</b></span>
        {!master && risk.profitTarget > 0 && <span className="text-[#68686E]">Target <b className="text-[#42D7A1]">{money(risk.profit, currency)} / {money(risk.profitTarget, currency)}</b></span>}
        {plannedRisk > 0 && <span className={`font-bold ${riskWarning ? 'text-[#FF6F7A]' : 'text-[#195be1]'}`}>After SL {money(risk.postTradeDaily, currency)}</span>}
        <span className={capabilities.marginStopOutActive ? 'ml-auto font-bold text-[#FF6F7A]' : 'ml-auto text-[#68686E]'}>Margin <b className={capabilities.marginStopOutActive ? 'text-[#FF6F7A]' : 'text-[#E6EDF3]'}>{marginLevelText}</b>{capabilities.marginStopOutActive ? ' · STOP-OUT' : ''}</span>
      </div>
    );
  }

  return (
    <section className={`${embedded ? 'bg-[#0d0d10] px-2.5 py-2' : 'mt-2.5 border-y border-white/[0.06] bg-black px-1 py-3'}`}>
      <div className={`flex items-center justify-between gap-3 ${embedded ? 'pb-1.5' : ''}`}>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <ShieldAlert size={embedded ? 11 : 13} className={embedded ? 'text-[#77777d]' : 'text-[#195be1]'}/>
            <b className={embedded ? 'text-[9px] font-semibold text-[#f1f1f2]' : 'text-[10px] text-[#E6EDF3]'}>{riskTitle}</b>
          </div>
          <p className={`${embedded ? 'mt-0.5 text-[7px]' : 'mt-1 text-[8px]'} text-[#68686E]`}>
            {risk.riskAvailabilityLive ? (master ? 'Current loss room and account risk' : 'Current loss room and target progress') : 'Risk availability is paused until account valuation is live'}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <span className={`${embedded ? 'text-[6px]' : 'text-[7px]'} block uppercase tracking-[0.09em] text-[#68686E]`}>Available today</span>
          <b className={`${embedded ? 'mt-0.5 text-[12px]' : 'mt-0.5 text-[14px]'} block font-mono font-semibold tabular-nums ${riskWarning ? 'text-[#FF6F7A]' : 'text-[#e7eef4]'}`}>{money(risk.remainingDaily, currency)}</b>
        </div>
      </div>

      <div className={`${embedded ? 'mt-1.5 gap-2' : 'mt-2.5 gap-3'} grid ${master || risk.profitTarget <= 0 ? 'grid-cols-2' : 'grid-cols-3'}`}>
        <Meter
          label="Daily loss"
          value={risk.dailyLossUsed}
          limit={risk.dailyLossLimit}
          headline={`${risk.dailyLossPercent.toFixed(2)}%`}
          tone={risk.dailyLimitUsedPercent > 70 ? 'danger' : 'neutral'}
          currency={currency}
          embedded={embedded}
        />
        <Meter
          label="Max loss"
          value={risk.maxLossUsed}
          limit={risk.maxLossLimit}
          headline={`${risk.maxLossPercent.toFixed(2)}%`}
          tone={risk.maxLimitUsedPercent > 70 ? 'danger' : 'neutral'}
          currency={currency}
          embedded={embedded}
        />
        {!master && risk.profitTarget > 0 && (
          <Meter
            label="Profit target"
            value={risk.profit}
            limit={risk.profitTarget}
            headline={`${risk.profitProgressPercent.toFixed(0)}%`}
            tone="success"
            currency={currency}
            embedded={embedded}
          />
        )}
      </div>

      <div className={`${embedded ? 'mt-2 py-1.5 text-[7px]' : 'mt-2.5 py-2 text-[8px]'} flex items-center justify-between border-t px-0 ${capabilities.marginStopOutActive ? 'border-[#5d2b34]' : 'border-white/[0.06]'}`}>
        <span className={capabilities.marginStopOutActive ? 'font-semibold text-[#FF6F7A]' : 'text-[#68686E]'}>Margin level <b className={capabilities.marginStopOutActive ? 'text-[#FF6F7A]' : 'text-[#E6EDF3]'}>{marginLevelText}</b></span>
        <span className="text-[#68686E]">Stop-out <b className="text-[#E6EDF3]">{stopOutText}</b></span>
        {capabilities.marginStopOutActive && <span className="font-bold text-[#FF6F7A]">STOP-OUT ACTIVE</span>}
      </div>

      {plannedRisk > 0 && (
        <div className={`${embedded ? 'mt-1 py-1.5 text-[7px]' : 'mt-1.5 py-2 text-[8px]'} flex items-center justify-between border-t px-0 ${riskWarning ? 'border-[#5d2b34] bg-transparent' : 'border-white/[0.06] bg-transparent'}`}>
          <span className={`flex items-center gap-1.5 font-semibold ${riskWarning ? 'text-[#FF6F7A]' : 'text-[#A0A0A6]'}`}><TrendingDown size={embedded ? 10 : 12}/>Risk at SL <b className="font-mono tabular-nums text-[#e6edf3]">{money(plannedRisk, currency)}</b></span>
          <span className="flex items-center gap-1 text-[#68686E]"><Target size={embedded ? 9 : 11}/>Remaining <b className={`font-mono tabular-nums ${riskWarning ? 'text-[#FF6F7A]' : 'text-[#42D7A1]'}`}>{money(risk.postTradeDaily, currency)}</b></span>
        </div>
      )}
    </section>
  );
}

function HealthStat({ label, value }) {
  return <div className="border-t border-white/[0.06] px-0 py-2"><span className="block text-[7px] font-bold uppercase tracking-[0.08em] text-[#68686E]">{label}</span><b className="mt-1 block truncate text-[9px] text-[#E6EDF3]">{value}</b></div>;
}
