import { normalizeVolumeToStep } from './tradingCommandNormalization.js';
import { convertFreshFx } from './verifiedFxConversion.js';

function accountCurrencyOf(accountCurrency) {
  return String(accountCurrency || '').trim().toUpperCase();
}

function pnlCurrencyOf(instrument) {
  return String(instrument?.pnlCurrency || instrument?.quoteCurrency || '').trim().toUpperCase();
}

export function riskSizingSupported(instrument, accountCurrency) {
  const account = accountCurrencyOf(accountCurrency);
  const pnl = pnlCurrencyOf(instrument);
  const contractSize = Number(instrument?.contractSize);
  return Boolean(account && pnl && account === pnl && Number.isFinite(contractSize) && contractSize > 0);
}

export function lossPerLotAtStop(plan, instrument, accountCurrency) {
  if (!plan || !riskSizingSupported(instrument, accountCurrency)) return null;
  const entry = Number(plan.entry);
  const stopLoss = Number(plan.sl);
  const contractSize = Number(instrument.contractSize);
  if (![entry, stopLoss, contractSize].every(Number.isFinite) || entry === stopLoss) return null;
  return Math.abs(entry - stopLoss) * contractSize;
}

export function calculateRiskSizedLots(plan, riskPercent, equity, instrument, accountCurrency) {
  const lossPerLot = lossPerLotAtStop(plan, instrument, accountCurrency);
  const numericEquity = Number(equity);
  const numericRisk = Number(riskPercent);
  if (!Number.isFinite(lossPerLot) || lossPerLot <= 0 || !Number.isFinite(numericEquity) || numericEquity <= 0 || !Number.isFinite(numericRisk) || numericRisk <= 0) return null;
  return (numericEquity * numericRisk / 100) / lossPerLot;
}

export function estimateStopRisk(plan, lots, instrument, accountCurrency) {
  const lossPerLot = lossPerLotAtStop(plan, instrument, accountCurrency);
  const numericLots = Number(lots);
  if (!Number.isFinite(lossPerLot) || !Number.isFinite(numericLots) || numericLots <= 0) return null;
  return lossPerLot * numericLots;
}


export function effectiveLeverage(account, instrument) {
  const accountLeverage = finitePositive(account?.leverage);
  const instrumentLeverage = finitePositive(instrument?.defaultLeverage);
  if (!accountLeverage || !instrumentLeverage) return null;
  const gold = account?.capabilities?.exposureVersion === 'ACG_2STEP_V3'
    && String(instrument?.symbol).toUpperCase() === 'XAUUSD';
  const leverageCeiling = Math.min(accountLeverage, instrumentLeverage, gold ? 25 : Infinity);
  const marginRate = finitePositive(instrument?.marginRate);
  // An explicit margin rate may increase required collateral, never bypass the
  // market/account leverage ceiling. Mirrors server execution-planner.
  return marginRate ? Math.min(leverageCeiling, 1 / marginRate) : leverageCeiling;
}

export function estimateRequiredMargin(price, lots, instrument, account) {
  const numericPrice = finitePositive(price);
  const numericLots = finitePositive(lots);
  const contractSize = finitePositive(instrument?.contractSize);
  const accountCurrency = accountCurrencyOf(account?.currency);
  const marginCurrency = String(instrument?.marginCurrency || instrument?.quoteCurrency || '').trim().toUpperCase();
  if (!numericPrice || !numericLots || !contractSize || !accountCurrency || !marginCurrency) return null;

  const notional = numericPrice * contractSize * numericLots;
  const leverage = effectiveLeverage(account, instrument);
  const margin = leverage ? notional / leverage : null;
  if (!Number.isFinite(margin)) return null;
  return accountCurrency === marginCurrency ? margin
    : convertFreshFx(margin,marginCurrency,accountCurrency,account?.conversionMarkets);
}

export function estimateCommission(price, lots, instrument, account) {
  const numericPrice = finitePositive(price);
  const numericLots = finitePositive(lots);
  const contractSize = finitePositive(instrument?.contractSize);
  const accountCurrency = accountCurrencyOf(account?.currency);
  const quoteCurrency = String(instrument?.quoteCurrency || '').trim().toUpperCase();
  if (!numericLots || !accountCurrency) return null;

  const perLot = Math.max(0, Number(instrument?.commissionPerLotPerSide ?? instrument?.commissionPerLot) || 0);
  let commission = perLot * numericLots;

  const rate = Math.max(0, Number(instrument?.commissionRate) || 0);
  if (rate > 0) {
    if (!numericPrice || !contractSize || !quoteCurrency) return null;
    const rateCharge = numericPrice * contractSize * numericLots * rate;
    const converted = quoteCurrency === accountCurrency ? rateCharge
      : convertFreshFx(rateCharge,quoteCurrency,accountCurrency,account?.conversionMarkets);
    if (!Number.isFinite(converted)) return null;
    commission += converted;
  }

  return Number.isFinite(commission) ? commission : null;
}

export function estimateOpeningRequirement(price, lots, instrument, account) {
  const margin = estimateRequiredMargin(price, lots, instrument, account);
  const commission = estimateCommission(price, lots, instrument, account);
  if (!Number.isFinite(margin) || !Number.isFinite(commission)) return null;
  return margin + commission;
}

// Includes both estimated sides of commission; the SL-distance estimate alone
// understates the budget consumed by fee-bearing instruments.
export function estimateLossAtStopWithCosts(plan, lots, instrument, account) {
  const priceLoss = estimateStopRisk(plan, lots, instrument, account?.currency);
  const openingFee = estimateCommission(plan?.entry, lots, instrument, account);
  const closingFee = estimateCommission(plan?.sl, lots, instrument, account);
  if (![priceLoss, openingFee, closingFee].every(Number.isFinite)) return null;
  return priceLoss + openingFee + closingFee;
}

export function calculateRiskOrderSizing(plan, riskPercent, account, instrument) {
  const equity = Number(account?.equity);
  const percentage = Number(riskPercent);
  const riskBudget = equity * percentage / 100;
  const perLotRisk = estimateLossAtStopWithCosts(plan, 1, instrument, account);
  const requestedRaw = Number.isFinite(riskBudget) && riskBudget > 0
    && Number.isFinite(perLotRisk) && perLotRisk > 0
    ? riskBudget / perLotRisk
    : null;
  if (!Number.isFinite(requestedRaw) || requestedRaw <= 0) return null;

  const step = finitePositive(instrument?.volumeStep) || 0.01;
  const minVolume = finitePositive(instrument?.minVolume) || step;
  const maxVolume = finitePositive(instrument?.maxVolume) || Number.POSITIVE_INFINITY;
  const stepText = String(step);
  const stepDigits = Math.min(12, stepText.includes('e-') ? Number(stepText.split('e-')[1]) : (stepText.split('.')[1] || '').length);
  const floorToStep = value => Number((Math.floor((value + step * 1e-8) / step) * step).toFixed(stepDigits));

  const belowMinimum = requestedRaw < minVolume - step * 1e-8;
  const aboveMaximum = requestedRaw > maxVolume + step * 1e-8;
  const requestedLots = belowMinimum
    ? minVolume
    : Math.max(minVolume, Math.min(maxVolume, floorToStep(requestedRaw)));

  const requiredMargin = estimateRequiredMargin(plan?.entry, requestedLots, instrument, account);
  const commission = estimateCommission(plan?.entry, requestedLots, instrument, account);
  const totalRequirement = estimateOpeningRequirement(plan?.entry, requestedLots, instrument, account);
  const freeMargin = Number(account?.freeMargin);
  const marginKnown = Number.isFinite(totalRequirement) && Number.isFinite(freeMargin);
  const marginLimited = marginKnown && totalRequirement > freeMargin + 1e-8;

  const perLotRequirement = estimateOpeningRequirement(plan?.entry, 1, instrument, account);
  let maxMarginLots = null;
  if (Number.isFinite(perLotRequirement) && perLotRequirement > 0 && Number.isFinite(freeMargin)) {
    maxMarginLots = Math.max(0, Math.min(maxVolume, floorToStep(Math.max(0, freeMargin) / perLotRequirement)));
  }

  const actualRisk = estimateLossAtStopWithCosts(plan, requestedLots, instrument, account);
  const actualRiskPercent = Number.isFinite(actualRisk) && Number.isFinite(equity) && equity > 0
    ? actualRisk / equity * 100
    : null;

  let blockReason = null;
  if (belowMinimum) blockReason = 'MIN_VOLUME';
  else if (aboveMaximum) blockReason = 'MAX_VOLUME';
  else if (marginLimited) blockReason = 'INSUFFICIENT_MARGIN';

  return {
    requestedRaw,
    riskBudget,
    requestedLots,
    requiredMargin,
    commission,
    totalRequirement,
    freeMargin: Number.isFinite(freeMargin) ? freeMargin : null,
    maxMarginLots,
    effectiveLeverage: effectiveLeverage(account, instrument),
    actualRisk,
    actualRiskPercent,
    belowMinimum,
    aboveMaximum,
    marginLimited,
    blockReason,
    canExecute: !blockReason,
  };
}

export function resolveExecutionSizing(plan, riskPercent, manualLots, account, instrument) {
  const mode = String(plan?.sizingMode || 'lots').toLowerCase() === 'risk' ? 'risk' : 'lots';

  if (mode === 'lots') {
    const lots = normalizeVolumeToStep(plan?.manualLots ?? manualLots, instrument, { rounding: 'nearest' });
    return {
      mode,
      lots,
      requestedLots: lots,
      canExecute: Number.isFinite(lots) && lots > 0,
      blockReason: Number.isFinite(lots) && lots > 0 ? null : 'INVALID_VOLUME',
      riskSizing: null,
    };
  }

  if (!riskSizingSupported(instrument, account?.currency)) {
    return {
      mode,
      lots: null,
      requestedLots: null,
      canExecute: false,
      blockReason: 'UNSUPPORTED_RISK_CURRENCY',
      riskSizing: null,
    };
  }

  const riskSizing = calculateRiskOrderSizing(plan, riskPercent, account, instrument);
  if (!riskSizing) {
    return {
      mode,
      lots: null,
      requestedLots: null,
      canExecute: false,
      blockReason: 'SIZING_UNAVAILABLE',
      riskSizing: null,
    };
  }

  return {
    mode,
    lots: Number.isFinite(Number(riskSizing.requestedLots)) ? Number(riskSizing.requestedLots) : null,
    requestedLots: Number.isFinite(Number(riskSizing.requestedLots)) ? Number(riskSizing.requestedLots) : null,
    canExecute: riskSizing.canExecute === true,
    blockReason: riskSizing.blockReason || null,
    riskSizing,
  };
}

export function evaluateRiskToolSetup({ plan, riskPercent, account, instrument }) {
  const side = String(plan?.side || '').toLowerCase();
  const entry = Number(plan?.entry);
  const sl = Number(plan?.sl);
  const tp = Number(plan?.tp);

  if (!['buy', 'sell'].includes(side) || ![entry, sl, tp].every(Number.isFinite)) {
    return { canCreateOrder: false, code: 'INVALID_SETUP', message: 'Entry, stop and target are required.', sizing: null };
  }

  const geometryValid = side === 'buy'
    ? sl < entry && tp > entry
    : sl > entry && tp < entry;
  if (!geometryValid) {
    return { canCreateOrder: false, code: 'INVALID_GEOMETRY', message: side === 'buy' ? 'Long setup requires SL below entry and TP above entry.' : 'Short setup requires SL above entry and TP below entry.', sizing: null };
  }

  if (!riskSizingSupported(instrument, account?.currency)) {
    return { canCreateOrder: false, code: 'UNSUPPORTED_RISK_CURRENCY', message: 'Risk sizing unavailable: instrument P&L currency does not match the account currency.', sizing: null };
  }

  const sizing = calculateRiskOrderSizing(plan, riskPercent, account, instrument);
  if (!sizing) {
    return { canCreateOrder: false, code: 'SIZING_UNAVAILABLE', message: 'Risk sizing is unavailable for this setup.', sizing: null };
  }

  if (!Number.isFinite(sizing.requiredMargin) || !Number.isFinite(sizing.totalRequirement) || !Number.isFinite(sizing.freeMargin)) {
    return { canCreateOrder: false, code: 'MARGIN_UNAVAILABLE', message: 'Opening margin and commission requirement cannot be verified for this instrument/account currency.', sizing };
  }

  if (sizing.blockReason === 'MIN_VOLUME') {
    return { canCreateOrder: false, code: 'MIN_VOLUME', message: `Requested risk is below the minimum tradable volume of ${Number(instrument?.minVolume || instrument?.volumeStep || 0.01)} lots.`, sizing };
  }
  if (sizing.blockReason === 'MAX_VOLUME') {
    return { canCreateOrder: false, code: 'MAX_VOLUME', message: `Requested risk requires more than the maximum volume of ${Number(instrument?.maxVolume || 0)} lots.`, sizing };
  }
  if (sizing.blockReason === 'INSUFFICIENT_MARGIN') {
    const maxLots = Number.isFinite(sizing.maxMarginLots) ? sizing.maxMarginLots : null;
    return { canCreateOrder: false, code: 'INSUFFICIENT_MARGIN', message: maxLots != null ? `Insufficient free margin. Maximum affordable size is about ${maxLots.toFixed(2)} lots.` : 'Insufficient free margin for this risk setup.', sizing };
  }

  return { canCreateOrder: true, code: 'READY', message: 'Risk sizing ready.', sizing };
}

export function defaultPlannerStopDistance(instrument, entryPrice) {
  const entry = finitePositive(entryPrice);
  if (!entry) return null;
  const pip = finitePositive(instrument?.pipSize) || finitePositive(instrument?.tickSize) || entry * 0.0001;
  const assetClass = String(instrument?.assetClass || '').toUpperCase();
  const percentage = ({
    CRYPTO: 0.005,
    METAL: 0.0025,
    INDEX: 0.0035,
    EQUITY: 0.01,
    ENERGY: 0.005,
    OTHER: 0.005,
  })[assetClass];

  if (assetClass === 'FOREX') return Math.max(10 * pip, entry * 0.0005);
  return Math.max(10 * pip, entry * (percentage || 0.005));
}


function finitePositive(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

export function positionDistancePips(position, targetPrice, instrument) {
  const entry = Number(position?.entry ?? position?.entryPrice);
  const target = Number(targetPrice);
  const pipSize = finitePositive(instrument?.pipSize) || finitePositive(instrument?.tickSize);
  if (!Number.isFinite(entry) || !Number.isFinite(target) || !pipSize) return null;
  return Math.abs(target - entry) / pipSize;
}

export function estimatePositionPnlAtPrice(position, targetPrice, instrument) {
  const entry = Number(position?.entry ?? position?.entryPrice);
  const target = Number(targetPrice);
  const volume = Number(position?.volume ?? position?.lots);
  if (![entry, target, volume].every(Number.isFinite) || volume <= 0) return null;

  const side = String(position?.side || '').toUpperCase();
  if (side !== 'BUY' && side !== 'SELL') return null;

  const signedMove = side === 'BUY' ? target - entry : entry - target;
  const tickSize = finitePositive(instrument?.tickSize);
  const tickValue = finitePositive(instrument?.tickValue);
  if (tickSize && tickValue) return (signedMove / tickSize) * tickValue * volume;

  const contractSize = finitePositive(instrument?.contractSize);
  if (contractSize) return signedMove * contractSize * volume;

  return null;
}
