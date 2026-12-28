import type { PricePoint } from '../types';

// Exact pump.fun circulating supply & constant-product bonding curve constants
export const TOTAL_SUPPLY = 1_000_000_000;
export const TOKEN_DECIMALS = 6;
export const CURVE_TOKEN_SUPPLY = 793_100_000; // 79.31% sold on the bonding curve
export const LIQUIDITY_TOKEN_RESERVE = TOTAL_SUPPLY - CURVE_TOKEN_SUPPLY; // 206,900,000 (20.69%) reserved for DEX LP
export const VIRTUAL_SOL_INIT = 30;
export const VIRTUAL_TOKEN_INIT = 1_073_000_000; // 279.9M virtual tail + 793.1M real curve supply
export const GRADUATION_SOL_TARGET = 85;
export const SOL_USD_REFERENCE = 185; // Fallback estimate before live price loads
let liveSolUsdReference = SOL_USD_REFERENCE;

export function setLiveSolUsdPrice(usd: number): void {
  if (Number.isFinite(usd) && usd > 0) {
    liveSolUsdReference = usd;
  }
}

export function getLiveSolUsdPrice(): number {
  return liveSolUsdReference;
}

// Default pump.fun bonding-curve fee split: 1.25% total (0.95% platform + 0.30% token creator)
export const DEFAULT_TOTAL_FEE_PERCENT = 1.25;
export const DEFAULT_CREATOR_FEE_PERCENT = 0.3;

export interface FeeSplitPct {
  totalPct: number;
  creatorPct: number;
  platformPct: number;
}

export interface FeeSplitSol {
  totalSol: number;
  creatorSol: number;
  platformSol: number;
}

export interface CirculatingStats {
  totalSupply: number;
  decimals: number;
  curveSupply: number;
  curveSold: number;
  curveRemaining: number;
  lpReserved: number;
  soldPctOfTotal: number;
}

export interface TradeQuote {
  tokenAmount: number;
  grossSolAmount: number;
  netSolAmount: number;
  feeSol: number;
  refundSol: number;
  newVirtualSolReserve: number;
  newVirtualTokenReserve: number;
  newRealSolRaised: number;
  newPriceSol: number;
  newMarketCapSol: number;
  priceImpactPct: number;
  graduated: boolean;
}

export function clampTradeFeePercent(feePercent: number): number {
  const numeric = Number(feePercent);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(5, numeric));
}

export function clampCreatorFeePercent(creatorFeePercent: number, totalFeePercent: number): number {
  const total = clampTradeFeePercent(totalFeePercent);
  const numeric = Number(creatorFeePercent);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(2, total, numeric));
}

export function getFeeSplit(totalFeePercent: number, creatorFeePercent: number): FeeSplitPct {
  const totalPct = clampTradeFeePercent(totalFeePercent);
  const creatorPct = clampCreatorFeePercent(creatorFeePercent, totalPct);
  const platformPct = Math.max(0, Number((totalPct - creatorPct).toFixed(4)));
  return { totalPct, creatorPct, platformPct };
}

export function estimateFeeSol(grossVolumeSol: number, feePercent: number): number {
  const vol = Math.max(0, Number(grossVolumeSol) || 0);
  return vol * (clampTradeFeePercent(feePercent) / 100);
}

export function estimateFeeSplitSol(
  grossVolumeSol: number,
  totalFeePercent: number,
  creatorFeePercent: number
): FeeSplitSol {
  const vol = Math.max(0, Number(grossVolumeSol) || 0);
  const { totalPct, creatorPct, platformPct } = getFeeSplit(totalFeePercent, creatorFeePercent);
  return {
    totalSol: vol * (totalPct / 100),
    creatorSol: vol * (creatorPct / 100),
    platformSol: vol * (platformPct / 100),
  };
}

export function splitFeeSol(
  feeSol: number,
  totalFeePercent: number,
  creatorFeePercent: number
): { creatorSol: number; platformSol: number } {
  const safeFee = Math.max(0, Number(feeSol) || 0);
  const { totalPct, creatorPct } = getFeeSplit(totalFeePercent, creatorFeePercent);
  if (totalPct <= 0 || safeFee <= 0) {
    return { creatorSol: 0, platformSol: 0 };
  }
  const creatorSol = safeFee * (creatorPct / totalPct);
  return {
    creatorSol,
    platformSol: Math.max(0, safeFee - creatorSol),
  };
}

/**
 * Reads stamped historical fee totals stored on a token when available,
 * falling back to an estimate using current config percentages only for legacy records.
 */
export function getTokenFeeTotals(
  token: { totalVolumeSol?: number; platformFeesSol?: number; creatorFeesSol?: number },
  fallbackTotalFeePercent: number,
  fallbackCreatorFeePercent: number
): FeeSplitSol {
  const hasStampedPlatform = typeof token.platformFeesSol === 'number' && Number.isFinite(token.platformFeesSol);
  const hasStampedCreator = typeof token.creatorFeesSol === 'number' && Number.isFinite(token.creatorFeesSol);
  if (hasStampedPlatform && hasStampedCreator) {
    const platformSol = Math.max(0, token.platformFeesSol!);
    const creatorSol = Math.max(0, token.creatorFeesSol!);
    return { totalSol: platformSol + creatorSol, platformSol, creatorSol };
  }
  return estimateFeeSplitSol(Number(token.totalVolumeSol) || 0, fallbackTotalFeePercent, fallbackCreatorFeePercent);
}

export function getCirculatingCurveStats(virtualTokenReserve: number): CirculatingStats {
  const safeVirtual = Math.max(0, Number(virtualTokenReserve) || VIRTUAL_TOKEN_INIT);
  const soldRaw = Math.max(0, VIRTUAL_TOKEN_INIT - safeVirtual);
  const curveSold = Math.min(CURVE_TOKEN_SUPPLY, soldRaw);
  const curveRemaining = Math.max(0, CURVE_TOKEN_SUPPLY - curveSold);
  return {
    totalSupply: TOTAL_SUPPLY,
    decimals: TOKEN_DECIMALS,
    curveSupply: CURVE_TOKEN_SUPPLY,
    curveSold,
    curveRemaining,
    lpReserved: LIQUIDITY_TOKEN_RESERVE,
    soldPctOfTotal: (curveSold / TOTAL_SUPPLY) * 100,
  };
}

export function getSpotPriceSol(virtualSol: number, virtualTokens: number): number {
  if (virtualTokens <= 0) return 0;
  return virtualSol / virtualTokens;
}

export function getMarketCapSol(virtualSol: number, virtualTokens: number): number {
  return getSpotPriceSol(virtualSol, virtualTokens) * TOTAL_SUPPLY;
}

export function getBondingProgressPct(realSolRaised: number): number {
  return Math.max(0, Math.min(100, (realSolRaised / GRADUATION_SOL_TARGET) * 100));
}

export function quoteBuy(
  solInput: number,
  virtualSolReserve: number,
  virtualTokenReserve: number,
  realSolRaised: number,
  feePercent: number
): TradeQuote {
  const safeSol = Math.max(0, Number(solInput) || 0);
  const feeRate = clampTradeFeePercent(feePercent) / 100;
  const rawNetSol = Math.max(0, safeSol * (1 - feeRate));

  const k = virtualSolReserve * virtualTokenReserve;
  const minVirtualTokenReserve = VIRTUAL_TOKEN_INIT - CURVE_TOKEN_SUPPLY; // keeps 206.9M LP reserve intact

  // If already at or past graduation cap, return a zero-fill quote with full refund
  if (realSolRaised >= GRADUATION_SOL_TARGET - 1e-9 || virtualTokenReserve <= minVirtualTokenReserve + 1e-3) {
    const spotPrice = getSpotPriceSol(virtualSolReserve, virtualTokenReserve);
    return {
      tokenAmount: 0,
      grossSolAmount: 0,
      netSolAmount: 0,
      feeSol: 0,
      refundSol: safeSol,
      newVirtualSolReserve: virtualSolReserve,
      newVirtualTokenReserve: virtualTokenReserve,
      newRealSolRaised: realSolRaised,
      newPriceSol: spotPrice,
      newMarketCapSol: spotPrice * TOTAL_SUPPLY,
      priceImpactPct: 0,
      graduated: true,
    };
  }

  // Cap net SOL so we neither eat into the 206.9M DEX LP reserve nor overshoot 85 SOL raised
  const maxNetSolByTokens = Math.max(0, k / minVirtualTokenReserve - virtualSolReserve);
  const maxNetSolByTarget = Math.max(0, GRADUATION_SOL_TARGET - realSolRaised);
  const maxNetSol = Math.min(maxNetSolByTokens, maxNetSolByTarget);

  const capped = rawNetSol > maxNetSol;
  const netSol = capped ? maxNetSol : rawNetSol;
  const grossSol = capped ? (feeRate < 1 ? netSol / (1 - feeRate) : 0) : safeSol;
  const feeSol = Math.max(0, grossSol - netSol);
  const refundSol = Math.max(0, safeSol - grossSol);

  const newVirtualSol = virtualSolReserve + netSol;
  const newVirtualTokens = Math.max(minVirtualTokenReserve, newVirtualSol > 0 ? k / newVirtualSol : virtualTokenReserve);
  const tokensOut = Math.max(0, virtualTokenReserve - newVirtualTokens);

  const oldPrice = getSpotPriceSol(virtualSolReserve, virtualTokenReserve);
  const newPrice = getSpotPriceSol(newVirtualSol, newVirtualTokens);
  const impact = oldPrice > 0 ? ((newPrice - oldPrice) / oldPrice) * 100 : 0;
  const newRealSol = Math.min(GRADUATION_SOL_TARGET, realSolRaised + netSol);
  const graduated =
    newRealSol >= GRADUATION_SOL_TARGET - 1e-6 || newVirtualTokens <= minVirtualTokenReserve + 1;

  return {
    tokenAmount: tokensOut,
    grossSolAmount: grossSol,
    netSolAmount: netSol,
    feeSol,
    refundSol,
    newVirtualSolReserve: newVirtualSol,
    newVirtualTokenReserve: newVirtualTokens,
    newRealSolRaised: newRealSol,
    newPriceSol: newPrice,
    newMarketCapSol: newPrice * TOTAL_SUPPLY,
    priceImpactPct: Math.max(0, impact),
    graduated,
  };
}

export function quoteSell(
  tokenInput: number,
  virtualSolReserve: number,
  virtualTokenReserve: number,
  realSolRaised: number,
  feePercent: number
): TradeQuote {
  const safeTokens = Math.max(0, Number(tokenInput) || 0);
  const feeRate = clampTradeFeePercent(feePercent) / 100;

  const k = virtualSolReserve * virtualTokenReserve;
  const newVirtualTokens = Math.min(VIRTUAL_TOKEN_INIT, virtualTokenReserve + safeTokens);
  const newVirtualSol = Math.max(VIRTUAL_SOL_INIT, newVirtualTokens > 0 ? k / newVirtualTokens : virtualSolReserve);
  const grossSolOut = Math.max(0, virtualSolReserve - newVirtualSol);
  const feeSol = grossSolOut * feeRate;
  const netSolOut = Math.max(0, grossSolOut - feeSol);

  const oldPrice = getSpotPriceSol(virtualSolReserve, virtualTokenReserve);
  const newPrice = getSpotPriceSol(newVirtualSol, newVirtualTokens);
  const impact = oldPrice > 0 ? Math.abs((newPrice - oldPrice) / oldPrice) * 100 : 0;
  const newRealSol = Math.max(0, realSolRaised - grossSolOut);

  return {
    tokenAmount: safeTokens,
    grossSolAmount: grossSolOut,
    netSolAmount: netSolOut,
    feeSol,
    refundSol: 0,
    newVirtualSolReserve: newVirtualSol,
    newVirtualTokenReserve: newVirtualTokens,
    newRealSolRaised: newRealSol,
    newPriceSol: newPrice,
    newMarketCapSol: newPrice * TOTAL_SUPPLY,
    priceImpactPct: impact,
    graduated: newRealSol >= GRADUATION_SOL_TARGET - 1e-6,
  };
}

export function appendPricePoint(history: PricePoint[], point: PricePoint, maxPoints = 40): PricePoint[] {
  const next = [...history, point];
  if (next.length <= maxPoints) return next;
  // Preserve genesis point + most recent samples for clean chart continuity
  return [next[0], ...next.slice(next.length - (maxPoints - 1))];
}

export function formatSol(value: number, decimals = 3): string {
  if (!Number.isFinite(value)) return '0';
  if (value === 0) return '0';
  if (value < 0.0001) return value.toExponential(2);
  if (value >= 100) return value.toLocaleString('en-US', { maximumFractionDigits: 1 });
  return value.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: decimals });
}

export function formatUsdFromSol(sol: number, customUsdPerSol?: number): string {
  const rate = customUsdPerSol && Number.isFinite(customUsdPerSol) && customUsdPerSol > 0 ? customUsdPerSol : liveSolUsdReference;
  const usd = sol * rate;
  if (!Number.isFinite(usd) || usd <= 0) return '$0';
  if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(2)}M`;
  if (usd >= 1_000) return `$${(usd / 1_000).toFixed(1)}K`;
  if (usd >= 1) return `$${usd.toFixed(0)}`;
  return `$${usd.toFixed(4)}`;
}

export function formatTokenAmount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return value.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

export function formatPriceSol(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0.00000000';
  if (value < 0.000001) return value.toFixed(9);
  if (value < 0.001) return value.toFixed(7);
  return value.toFixed(5);
}

export function formatRelativeTime(tsMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}
