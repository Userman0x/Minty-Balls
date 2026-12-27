import { ArrowRight, ExternalLink, RefreshCw, Rocket, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import {
  CURVE_TOKEN_SUPPLY,
  formatSol,
  formatTokenAmount,
  getFeeSplit,
  LIQUIDITY_TOKEN_RESERVE,
  quoteBuy,
  TOKEN_DECIMALS,
  TOTAL_SUPPLY,
  VIRTUAL_SOL_INIT,
  VIRTUAL_TOKEN_INIT,
} from '../lib/bondingCurve';
import { RAYDIUM_PROTOCOL_FEE_PERCENT } from '../lib/raydiumLaunchLab';
import { getExplorerAddressUrl, getExplorerTxUrl, isValidSolanaAddress, shortenAddress } from '../lib/solana';
import { NEWS_GENRES, type LaunchNetwork, type LaunchpadConfig, type NewsGenreFilter, type TokenProtocol, VALIDATION_LIMITS } from '../types';
import { TokenImage } from './TokenImage';

export interface DeployedNewsCoinResult {
  tokenId: string;
  name: string;
  ticker: string;
  headline: string;
  description: string;
  category: string;
  sourceUrl: string;
  sourceTitle: string;
  imageUrl: string;
  network: LaunchNetwork;
  protocol?: TokenProtocol;
  poolId?: string;
  platformId?: string;
  mintAddress: string;
  txSignature: string;
  solSent: number;
}

interface NewsDropViewProps {
  config: LaunchpadConfig;
  walletAddress: string;
  walletBalanceSol: number | null;
  isSignedIn: boolean;
  sandboxSolBalance: number;
  deploying: boolean;
  deployStep: string;
  lastResult: DeployedNewsCoinResult | null;
  onSendAndDeploy: (params: {
    amountSol: number;
    network: LaunchNetwork;
    category: NewsGenreFilter;
  }) => Promise<void>;
  onOpenToken: (tokenId: string) => void;
  onOpenWallet: () => void;
  onResetResult: () => void;
  onGoFees?: () => void;
  onOpenLegal?: () => void;
}

const ONCHAIN_RENT_BUFFER_SOL = 0.03;

export function NewsDropView({
  config,
  walletAddress,
  walletBalanceSol,
  isSignedIn,
  sandboxSolBalance,
  deploying,
  deployStep,
  lastResult,
  onSendAndDeploy,
  onOpenToken,
  onOpenWallet,
  onResetResult,
  onOpenLegal,
}: NewsDropViewProps) {
  const [network, setNetwork] = useState<LaunchNetwork>('sandbox');
  const [genre, setGenre] = useState<NewsGenreFilter>('All');
  const [extraBuyStr, setExtraBuyStr] = useState('0');
  const [acceptedFinal, setAcceptedFinal] = useState(false);
  const [error, setError] = useState('');

  const feeSplit = getFeeSplit(config.tradeFeePercent, config.creatorFeePercent);
  const exactPriceSol = config.launchFeeSol > 0 ? config.launchFeeSol : network === 'sandbox' ? 0.05 : 0;
  const maxTotalLaunchBuySol = Math.min(VALIDATION_LIMITS.MAX_TRADE_SOL, 80);
  const maxExtraSol = Math.max(0, Number((maxTotalLaunchBuySol - exactPriceSol).toFixed(6)));
  const trimmedExtra = extraBuyStr.trim();
  const parsedExtra = trimmedExtra === '' ? 0 : Number(trimmedExtra);
  const invalidExtraBuy =
    !Number.isFinite(parsedExtra) || parsedExtra < 0 || parsedExtra > maxExtraSol;
  const extraBuySol = !invalidExtraBuy && parsedExtra > 0 ? parsedExtra : 0;
  const totalInitialBuySol = Number((exactPriceSol + extraBuySol).toFixed(6));

  const isRealSolana = network === 'devnet' || network === 'mainnet-beta';
  const requiredOnChainSol = totalInitialBuySol + ONCHAIN_RENT_BUFFER_SOL;
  const customPlatformId =
    network === 'devnet'
      ? config.raydiumPlatformIdDevnet || ''
      : network === 'mainnet-beta'
        ? config.raydiumPlatformIdMainnet || ''
        : '';
  const usingCustomPlatform = Boolean(isRealSolana && customPlatformId && isValidSolanaAddress(customPlatformId));

  const estInitialTokens =
    totalInitialBuySol > 0
      ? quoteBuy(
          totalInitialBuySol,
          VIRTUAL_SOL_INIT,
          VIRTUAL_TOKEN_INIT,
          0,
          isRealSolana ? Math.max(config.tradeFeePercent, RAYDIUM_PROTOCOL_FEE_PERCENT) : config.tradeFeePercent
        ).tokenAmount
      : 0;
  const estSupplyPct = TOTAL_SUPPLY > 0 ? (estInitialTokens / TOTAL_SUPPLY) * 100 : 0;

  const lowOnChainBalance =
    isRealSolana && Boolean(walletAddress) && walletBalanceSol !== null && walletBalanceSol < requiredOnChainSol;
  const lowSandboxBalance = network === 'sandbox' && isSignedIn && sandboxSolBalance < totalInitialBuySol;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!acceptedFinal) {
      setError('Please confirm that this launch is final and non-refundable.');
      return;
    }
    if (invalidExtraBuy) {
      setError(`Enter a valid extra buy between 0 and ${formatSol(maxExtraSol, 3)} SOL (capped below the 85 SOL graduation limit).`);
      return;
    }
    if (!isSignedIn) {
      setError('Sign in with Google to publish the launched news coin.');
      onOpenWallet();
      return;
    }
    if (network === 'sandbox' && sandboxSolBalance < totalInitialBuySol) {
      setError(`Need ${formatSol(totalInitialBuySol, 3)} sandbox SOL. Grab +10 free test SOL in Wallet & Account.`);
      onOpenWallet();
      return;
    }
    if (isRealSolana && !walletAddress) {
      setError('Connect your Phantom or Solflare wallet first.');
      onOpenWallet();
      return;
    }
    if (lowOnChainBalance) {
      setError(
        `Insufficient SOL. Keep at least ${formatSol(requiredOnChainSol, 4)} SOL (${formatSol(totalInitialBuySol, 3)} initial buy + ~${ONCHAIN_RENT_BUFFER_SOL} SOL LaunchLab rent buffer).`
      );
      return;
    }

    try {
      await onSendAndDeploy({
        amountSol: totalInitialBuySol,
        network,
        category: genre,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not deploy a news coin right now.');
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-8 sm:px-6 lg:px-8">
      <div className="border-b-2 border-[#1c1917] pb-4">
        <h1 className="balance-text font-display text-3xl font-extrabold tracking-tight text-[#1c1917] sm:text-4xl">
          Launch from live news
        </h1>
        <p className="mt-1 text-sm text-[#44403c]">
          Pick a genre or roll random across 60+ live feeds · 1B supply · {feeSplit.creatorPct}% creator fee reward.
        </p>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        <form
          onSubmit={handleSubmit}
          className="space-y-5 border border-[#1c1917] bg-[#fbf9f4] p-4 sm:space-y-6 sm:p-6 lg:col-span-7"
        >
          {/* Network Mode (responsive short labels prevent narrow-phone overflow) */}
          <div>
            <label className="block font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#1c1917]">
              Network
            </label>
            <div className="mt-2 grid grid-cols-3 border border-[#1c1917] divide-x divide-[#1c1917]">
              {(
                [
                  { id: 'sandbox', short: 'Sandbox', full: 'Sandbox (Free)' },
                  { id: 'devnet', short: 'Devnet', full: 'Solana Devnet' },
                  { id: 'mainnet-beta', short: 'Mainnet', full: 'Solana Mainnet' },
                ] as { id: LaunchNetwork; short: string; full: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setNetwork(opt.id);
                    setError('');
                  }}
                  className={`min-h-[42px] px-2 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.04em] transition-colors whitespace-nowrap cursor-pointer ${
                    network === opt.id
                      ? 'bg-[#1c1917] text-[#fbf9f4]'
                      : 'bg-[#fbf9f4] text-[#44403c] hover:bg-[#ece6d8]'
                  }`}
                >
                  <span className="sm:hidden">{opt.short}</span>
                  <span className="hidden sm:inline">{opt.full}</span>
                </button>
              ))}
            </div>
          </div>

          {/* News Genre Picker (zero-scrollbar responsive grid) */}
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <label className="block font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#1c1917]">
                News Genre
              </label>
              <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#57534e]">
                {genre === 'All' ? 'Random across all beats' : `${genre} desk only`}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-1.5 min-[380px]:grid-cols-3 sm:grid-cols-5">
              {(['All', ...NEWS_GENRES] as NewsGenreFilter[]).map((g) => {
                const active = genre === g;
                return (
                  <button
                    key={g}
                    type="button"
                    disabled={deploying}
                    onClick={() => {
                      setGenre(g);
                      setError('');
                    }}
                    className={`min-h-[38px] border px-2 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.04em] transition-colors disabled:opacity-50 cursor-pointer ${
                      active
                        ? 'border-[#1c1917] bg-[#1c1917] text-[#fbf9f4]'
                        : 'border-[#cfc7b4] bg-[#fbf9f4] text-[#44403c] hover:border-[#1c1917] hover:bg-[#ece6d8]'
                    }`}
                  >
                    {g === 'All' ? 'Random' : g}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Exact Locked Price Slip with classic dotted leaders */}
          <div className="rule-double-y bg-[#ece6d8]/65 p-3.5 sm:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#44403c]">
                {isRealSolana ? 'Atomic Initial Buy (LaunchLab)' : 'Total Initial Buy (Sandbox)'}
              </span>
              <span className="font-mono text-xs text-[#44403c] tabular-nums">
                {network === 'sandbox'
                  ? `Bal: ${isSignedIn ? formatSol(sandboxSolBalance, 2) : '—'} SOL`
                  : walletAddress && walletBalanceSol !== null
                    ? `Bal: ${formatSol(walletBalanceSol, 4)} SOL`
                    : 'Wallet not connected'}
              </span>
            </div>

            <p className="mt-2 font-mono text-4xl font-bold tracking-tight text-[#1c1917] tabular-nums">
              {formatSol(totalInitialBuySol, 3)} <span className="text-lg font-medium text-[#57534e]">SOL</span>
            </p>
            <p className="mt-1 font-mono text-xs text-[#14532d] tabular-nums">
              {totalInitialBuySol > 0
                ? `Est. you receive at launch: ~${formatTokenAmount(estInitialTokens)} tokens (~${estSupplyPct.toFixed(2)}% of supply)`
                : 'No initial creator buy configured.'}
            </p>

            {/* Optional Extra Creator Buy */}
            <div className="mt-4 border-t border-[#cfc7b4] pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                <label htmlFor="extra-buy" className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#1c1917]">
                  Extra buy (optional)
                </label>
                <span className="font-mono text-[10px] text-[#57534e] tabular-nums">
                  Base {formatSol(exactPriceSol, 3)} + Extra {formatSol(extraBuySol, 3)}
                </span>
              </div>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  id="extra-buy"
                  type="number"
                  step="any"
                  min="0"
                  max={maxExtraSol}
                  disabled={deploying}
                  value={extraBuyStr}
                  onChange={(e) => {
                    setExtraBuyStr(e.target.value);
                    setError('');
                  }}
                  placeholder="0"
                  className="h-10 w-full border border-[#1c1917] bg-[#fbf9f4] px-3 font-mono text-sm font-bold text-[#1c1917] tabular-nums disabled:opacity-60 focus:outline-none sm:w-36"
                />
                <div className="grid flex-1 grid-cols-5 gap-1.5">
                  {['0', '0.1', '0.25', '0.5', '1'].map((val) => {
                    const active = !invalidExtraBuy && Number(trimmedExtra || 0) === Number(val);
                    return (
                      <button
                        key={val}
                        type="button"
                        disabled={deploying || Number(val) > maxExtraSol}
                        onClick={() => {
                          setExtraBuyStr(val);
                          setError('');
                        }}
                        className={`h-10 border font-mono text-[11px] font-semibold transition-colors disabled:opacity-45 cursor-pointer ${
                          active
                            ? 'border-[#1c1917] bg-[#1c1917] text-[#fbf9f4]'
                            : 'border-[#cfc7b4] bg-[#fbf9f4] text-[#1c1917] hover:border-[#1c1917] hover:bg-[#ece6d8]'
                        }`}
                      >
                        {val === '0' ? 'None' : `+${val}`}
                      </button>
                    );
                  })}
                </div>
              </div>
              {invalidExtraBuy ? (
                <p className="mt-1.5 text-[11px] font-medium text-[#991b1b]">
                  Extra buy must be between 0 and {formatSol(maxExtraSol, 3)} SOL (total launch buy capped at 80 SOL).
                </p>
              ) : (
                <p className="mt-1.5 text-[11px] leading-snug text-[#57534e]">
                  Bundled atomically inside the same launch transaction so you buy right at the starting curve price before anyone else.
                </p>
              )}
            </div>

            <div className="mt-4 space-y-2 border-t border-[#cfc7b4] pt-3 text-xs text-[#44403c]">
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0">Base launch buy</span>
                <span className="dotted-leader" aria-hidden="true" />
                <span className="shrink-0 text-right font-mono font-semibold text-[#1c1917] tabular-nums">
                  {formatSol(exactPriceSol, 3)} SOL
                </span>
              </div>
              {extraBuySol > 0 ? (
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 font-medium text-[#14532d]">Extra creator buy</span>
                  <span className="dotted-leader" aria-hidden="true" />
                  <span className="shrink-0 text-right font-mono font-semibold text-[#14532d] tabular-nums">
                    +{formatSol(extraBuySol, 3)} SOL
                  </span>
                </div>
              ) : null}
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0">Protocol</span>
                <span className="dotted-leader" aria-hidden="true" />
                <span className="shrink-0 text-right font-mono font-semibold text-[#1c1917]">
                  {isRealSolana ? 'LaunchLab ($0)' : 'Minty Sandbox'}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0">Total supply</span>
                <span className="dotted-leader" aria-hidden="true" />
                <span className="shrink-0 text-right font-mono font-semibold text-[#1c1917] tabular-nums">
                  <span className="sm:hidden">1B ({TOKEN_DECIMALS} dec)</span>
                  <span className="hidden sm:inline">{TOTAL_SUPPLY.toLocaleString('en-US')} ({TOKEN_DECIMALS} dec)</span>
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0">Curve / LP split</span>
                <span className="dotted-leader" aria-hidden="true" />
                <span className="shrink-0 text-right font-mono text-[#1c1917] tabular-nums">
                  {formatTokenAmount(CURVE_TOKEN_SUPPLY)} / {formatTokenAmount(LIQUIDITY_TOKEN_RESERVE)}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 font-semibold text-[#14532d]">LP at 85 SOL</span>
                <span className="dotted-leader" aria-hidden="true" />
                <span className="shrink-0 text-right font-mono font-bold text-[#14532d]">
                  {isRealSolana
                    ? usingCustomPlatform
                      ? '100% LP burned'
                      : 'Vault-locked'
                    : '100% LP burned'}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0">Trade fee</span>
                <span className="dotted-leader" aria-hidden="true" />
                <span className="shrink-0 text-right font-mono text-[#1c1917] tabular-nums">
                  {isRealSolana
                    ? `${RAYDIUM_PROTOCOL_FEE_PERCENT}% + plat + creator`
                    : `${feeSplit.totalPct}% (${feeSplit.platformPct}% plat)`}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 font-semibold text-[#14532d]">Creator reward</span>
                <span className="dotted-leader" aria-hidden="true" />
                <span className="shrink-0 text-right font-mono font-bold text-[#14532d] tabular-nums">
                  {feeSplit.creatorPct}% / trade
                </span>
              </div>
              {isRealSolana ? (
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0">Rent buffer</span>
                  <span className="dotted-leader" aria-hidden="true" />
                  <span className="shrink-0 text-right font-mono text-[#1c1917] tabular-nums">~0.02–0.03 SOL</span>
                </div>
              ) : null}
            </div>
          </div>

          {/* Direct Transfer Warning (NO copy button to discourage raw manual sends) */}
          <div className="flex items-start gap-2.5 border border-[#b45309] bg-[#f3ead6] px-3.5 py-3 text-xs leading-relaxed text-[#78350f]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#92400e]" aria-hidden="true" />
            <p>Use the button below only—never send SOL directly from your wallet app.</p>
          </div>

          {/* Explicit No-Refund Confirmation */}
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={acceptedFinal}
              onChange={(e) => setAcceptedFinal(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#1c1917]"
            />
            <span className="text-xs leading-relaxed text-[#1c1917]">
              I understand this launch is <strong>final and non-refundable</strong>. I am spending{' '}
              <span className="font-mono font-semibold">{formatSol(totalInitialBuySol, 3)} SOL</span> (
              {formatSol(exactPriceSol, 3)} base{extraBuySol > 0 ? ` + ${formatSol(extraBuySol, 3)} extra` : ''}) to launch and buy one random token from {genre === 'All' ? 'today’s news' : `today’s ${genre} news`}, with a{' '}
              <span className="font-mono font-semibold">{config.tradeFeePercent}%</span> trading fee on curve trades.
              {onOpenLegal ? (
                <>
                  {' '}I also agree to the{' '}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      onOpenLegal();
                    }}
                    className="font-semibold text-[#14532d] underline hover:text-[#1c1917] cursor-pointer"
                  >
                    Risk Disclaimer &amp; Terms
                  </button>
                  .
                </>
              ) : null}
            </span>
          </label>

          {lowOnChainBalance ? (
            <p className="border border-[#991b1b] bg-[#f9ecea] px-3.5 py-2.5 text-xs font-medium text-[#991b1b]">
              Wallet balance is too low. Keep at least {formatSol(requiredOnChainSol, 4)} SOL before signing.
            </p>
          ) : null}

          {lowSandboxBalance ? (
            <p className="border border-[#991b1b] bg-[#f9ecea] px-3.5 py-2.5 text-xs font-medium text-[#991b1b]">
              Sandbox balance is below {formatSol(totalInitialBuySol, 3)} SOL. Add +10 free test SOL in Wallet &amp; Account.
            </p>
          ) : null}

          {error ? (
            <div className="border border-[#991b1b] bg-[#f9ecea] px-3.5 py-2.5 text-sm text-[#991b1b]">
              {error}
            </div>
          ) : null}

          {deployStep ? (
            <div className="border border-[#14532d] bg-[#e9f0ea] px-3.5 py-2.5 font-mono text-xs text-[#14532d]">
              {deployStep}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={deploying || !acceptedFinal || invalidExtraBuy || lowOnChainBalance || lowSandboxBalance}
            className="flex h-12 w-full items-center justify-center gap-2 border border-[#1c1917] bg-[#1c1917] px-5 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#fbf9f4] transition-colors hover:bg-[#292524] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            {deploying ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                {isRealSolana ? 'Creating LaunchLab pool…' : 'Launching from live news…'}
              </>
            ) : (
              <>
                <Rocket className="h-4 w-4" aria-hidden="true" />
                {isRealSolana
                  ? `Launch on Raydium (${formatSol(totalInitialBuySol, 3)} SOL buy)`
                  : `Launch & Buy (${formatSol(totalInitialBuySol, 3)} SOL)`}
              </>
            )}
          </button>
        </form>

        {/* Right Column: Press Receipt or Bulletproof Guarantees */}
        <aside className="lg:col-span-5">
          {lastResult ? (
            <div className="border-2 border-[#1c1917] bg-[#fbf9f4] p-4 sm:p-6">
              <div className="flex items-center justify-between gap-2 border-b border-[#1c1917] pb-2 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#14532d]">
                <span>Launched · {lastResult.category}</span>
                <span className="shrink-0 tabular-nums">{formatSol(lastResult.solSent, 3)} SOL</span>
              </div>

              <div className="mt-4 flex items-start gap-4 sm:mt-5">
                <div className="editorial-plate shrink-0 p-[4px]">
                  <TokenImage
                    src={lastResult.imageUrl}
                    alt={lastResult.name}
                    ticker={lastResult.ticker}
                    fit="contain"
                    className="h-24 w-24"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#991b1b]">Live Now</p>
                  <h2 className="mt-0.5 font-display text-2xl font-extrabold leading-tight text-[#1c1917]">
                    {lastResult.name}
                  </h2>
                  <p className="mt-1 font-mono text-sm font-semibold text-[#14532d]">${lastResult.ticker}</p>
                </div>
              </div>

              {lastResult.headline ? (
                <div className="mt-5 border-t border-[#cfc7b4] pt-4">
                  <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#57534e]">Source Headline</p>
                  <p className="mt-1 font-display text-base font-bold leading-snug text-[#1c1917]">{lastResult.headline}</p>
                  {lastResult.sourceUrl ? (
                    <a
                      href={lastResult.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1.5 inline-flex items-center gap-1 font-mono text-xs font-medium text-[#14532d] hover:underline"
                    >
                      {lastResult.sourceTitle || 'Read source story'}
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              ) : null}

              <p className="mt-3 text-sm leading-relaxed text-[#44403c]">{lastResult.description}</p>

              {(lastResult.network === 'devnet' || lastResult.network === 'mainnet-beta') && lastResult.mintAddress ? (
                <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[#cfc7b4] pt-3 font-mono text-xs">
                  <a
                    href={getExplorerAddressUrl(lastResult.mintAddress, lastResult.network)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#1c1917] hover:underline"
                  >
                    Mint {shortenAddress(lastResult.mintAddress, 6)} <ExternalLink className="h-3 w-3" />
                  </a>
                  {lastResult.poolId ? (
                    <a
                      href={getExplorerAddressUrl(lastResult.poolId, lastResult.network)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#14532d] hover:underline"
                    >
                      Pool {shortenAddress(lastResult.poolId, 5)} <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                  {lastResult.txSignature ? (
                    <a
                      href={getExplorerTxUrl(lastResult.txSignature, lastResult.network)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#57534e] hover:text-[#1c1917] hover:underline"
                    >
                      View tx <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
              ) : null}

              <div className="mt-6 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => onOpenToken(lastResult.tokenId)}
                  className="flex h-11 w-full items-center justify-center gap-1.5 border border-[#14532d] bg-[#14532d] px-4 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#fbf9f4] hover:bg-[#166534] cursor-pointer"
                >
                  Trade ${lastResult.ticker} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAcceptedFinal(false);
                    onResetResult();
                  }}
                  className="flex h-10 w-full items-center justify-center border border-[#1c1917] bg-[#fbf9f4] px-4 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#1c1917] hover:bg-[#ece6d8] cursor-pointer"
                >
                  Launch Another Coin
                </button>
              </div>
            </div>
          ) : (
            <div className="border border-[#cfc7b4] bg-[#fbf9f4] p-5 space-y-3 text-xs leading-relaxed text-[#44403c]">
              <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#1c1917]">
                How it works
              </h2>
              <ul className="space-y-2.5 divide-y divide-[#cfc7b4]">
                <li className="pt-0">
                  <strong className="text-[#1c1917]">Atomic launch:</strong> Pool creation, metadata, and your initial buy execute in one all-or-nothing transaction.
                </li>
                <li className="pt-2.5">
                  <strong className="text-[#1c1917]">Blind news draw:</strong> One random unused story is fetched before signing. If it fails, no SOL leaves your wallet.
                </li>
                <li className="pt-2.5">
                  <strong className="text-[#14532d]">Same LP safety as pump.fun:</strong> Vault-locked to 85 SOL, then auto-migrated to Raydium CPMM with 100% LP burned permanently (creator launch buys are unvested).
                </li>
              </ul>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
