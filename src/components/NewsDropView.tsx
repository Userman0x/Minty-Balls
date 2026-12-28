import { ArrowRight, Check, Copy, ExternalLink, RefreshCw, Rocket, ShieldCheck } from 'lucide-react';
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
import { getRaydiumSwapUrl } from '../lib/raydiumCpmm';
import { RAYDIUM_PROTOCOL_FEE_PERCENT } from '../lib/raydiumLaunchLab';
import {
  getSolscanAccountUrl,
  getSolscanTokenUrl,
  getSolscanTxUrl,
  isValidSolanaAddress,
  shortenAddress,
} from '../lib/solana';
import { decodeHtmlEntities } from '../lib/textUtils';
import { NEWS_GENRES, type LaunchNetwork, type LaunchpadConfig, type NewsGenre, type TokenProtocol, VALIDATION_LIMITS } from '../types';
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
  parody?: boolean;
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
    categories: NewsGenre[];
    excludeCategories: NewsGenre[];
    keyword: string;
    parody: boolean;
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
  const [beatMode, setBeatMode] = useState<'include' | 'exclude'>('include');
  const [includedGenres, setIncludedGenres] = useState<NewsGenre[]>([]);
  const [excludedGenres, setExcludedGenres] = useState<NewsGenre[]>([]);
  const [keyword, setKeyword] = useState('');
  const [parody, setParody] = useState(false);
  const [extraBuyStr, setExtraBuyStr] = useState('0');
  const [acceptedFinal, setAcceptedFinal] = useState(false);
  const [error, setError] = useState('');
  const [copiedMint, setCopiedMint] = useState(false);

  const handleCopyMint = (mintAddress: string) => {
    navigator.clipboard?.writeText(mintAddress);
    setCopiedMint(true);
    window.setTimeout(() => setCopiedMint(false), 1800);
  };

  const allowedCount = (includedGenres.length > 0 ? includedGenres : NEWS_GENRES).filter(
    (g) => !excludedGenres.includes(g)
  ).length;

  const filterSummary = (() => {
    const parts: string[] = [];
    if (includedGenres.length > 0) {
      parts.push(includedGenres.join(', '));
    } else if (excludedGenres.length > 0) {
      parts.push(`all except ${excludedGenres.join(', ')}`);
    } else {
      parts.push('all beats');
    }
    const kw = keyword.trim();
    if (kw) parts.push(`matching "${kw}"`);
    return parts.join(' · ');
  })();

  const toggleBeat = (g: NewsGenre) => {
    setError('');
    if (beatMode === 'include') {
      setExcludedGenres((prev) => prev.filter((x) => x !== g));
      setIncludedGenres((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));
    } else {
      setIncludedGenres((prev) => prev.filter((x) => x !== g));
      setExcludedGenres((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));
    }
  };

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

    if (allowedCount === 0) {
      setError('Every news beat is blocked. Allow at least one beat first.');
      return;
    }

    try {
      await onSendAndDeploy({
        amountSol: totalInitialBuySol,
        network,
        categories: includedGenres,
        excludeCategories: excludedGenres,
        keyword: keyword.trim().slice(0, 80),
        parody,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not deploy a news coin right now.');
    }
  };

  return (
    <div className="@container mx-auto max-w-7xl px-4 pb-10 pt-6 sm:px-6 sm:pb-12 sm:pt-8 lg:px-7">
      <div className="oxford-rule-bottom pb-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#53635b]">
          Page Three · Typesetting &amp; Issues
        </p>
        <h1 className="balance-text mt-1 font-display text-3xl font-bold tracking-tight text-[#121b17] sm:text-4xl">
          Mint Desk
        </h1>
        <p className="mt-1 font-serif text-sm italic text-[#36453e]">
          Draw one random live news article, mint it on Solana, and become its developer · {feeSplit.creatorPct}% creator royalty.
        </p>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 @4xl:mt-8 @4xl:grid-cols-12 @4xl:gap-8 @4xl:items-start">
        <form
          onSubmit={handleSubmit}
          className="space-y-5 border border-[#16211c] bg-[#f5faf6] p-4 sm:space-y-6 sm:p-6 @4xl:col-span-7"
        >
          {/* Network Mode (responsive short labels prevent narrow-phone overflow) */}
          <div>
            <label className="block font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#16211c]">
              Network
            </label>
            <div className="mt-2 grid grid-cols-3 border border-[#16211c] divide-x divide-[#16211c]">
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
                      ? 'bg-[#16211c] text-[#f5faf6]'
                      : 'bg-[#f5faf6] text-[#36453e] hover:bg-[#dfeae2]'
                  }`}
                >
                  <span className="@lg:hidden">{opt.short}</span>
                  <span className="hidden @lg:inline">{opt.full}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Customisable News Beat Picker (multi-select + block + optional keyword) */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#16211c]">
                News Beats
              </label>
              <div className="flex items-center gap-2">
                {includedGenres.length > 0 || excludedGenres.length > 0 || keyword.trim() ? (
                  <button
                    type="button"
                    disabled={deploying}
                    onClick={() => {
                      setIncludedGenres([]);
                      setExcludedGenres([]);
                      setKeyword('');
                      setError('');
                    }}
                    className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#53635b] underline underline-offset-2 hover:text-[#121b17] cursor-pointer"
                  >
                    Reset
                  </button>
                ) : null}
                <div className="inline-flex border border-[#16211c] divide-x divide-[#16211c]">
                  <button
                    type="button"
                    disabled={deploying}
                    onClick={() => setBeatMode('include')}
                    className={`px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] cursor-pointer ${
                      beatMode === 'include'
                        ? 'bg-[#16211c] text-[#f5faf6]'
                        : 'bg-[#f5faf6] text-[#36453e] hover:bg-[#dfeae2]'
                    }`}
                  >
                    Pick
                  </button>
                  <button
                    type="button"
                    disabled={deploying}
                    onClick={() => setBeatMode('exclude')}
                    className={`px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] cursor-pointer ${
                      beatMode === 'exclude'
                        ? 'bg-[#7f1d1d] text-[#f5faf6]'
                        : 'bg-[#f5faf6] text-[#36453e] hover:bg-[#f9ecea]'
                    }`}
                  >
                    Block
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 @md:grid-cols-5">
              {NEWS_GENRES.map((g) => {
                const isIncluded = includedGenres.includes(g);
                const isExcluded = excludedGenres.includes(g);
                return (
                  <button
                    key={g}
                    type="button"
                    disabled={deploying}
                    onClick={() => toggleBeat(g)}
                    className={`min-h-[38px] border px-2 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.04em] transition-colors disabled:opacity-50 cursor-pointer ${
                      isExcluded
                        ? 'border-[#7f1d1d] bg-[#f9ecea] text-[#7f1d1d] line-through'
                        : isIncluded
                          ? 'border-[#16211c] bg-[#16211c] text-[#f5faf6]'
                          : 'border-[#c2d2c6] bg-[#f5faf6] text-[#36453e] hover:border-[#16211c] hover:bg-[#dfeae2]'
                    }`}
                  >
                    {g}
                  </button>
                );
              })}
            </div>

            <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#53635b]">
              {beatMode === 'exclude'
                ? 'Tap beats to block them from your random draw'
                : 'Tap one or more beats, or leave empty for all 9'}
              {` · Active: ${filterSummary}`}
            </p>

            {/* Optional keyword filter */}
            <div>
              <label
                htmlFor="news-keyword"
                className="block font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#36453e]"
              >
                Keyword filter <span className="font-normal normal-case tracking-normal text-[#53635b]">(optional, comma-separated)</span>
              </label>
              <input
                id="news-keyword"
                type="text"
                maxLength={80}
                value={keyword}
                disabled={deploying}
                onChange={(e) => {
                  setKeyword(e.target.value);
                  setError('');
                }}
                placeholder="e.g. bitcoin, AI, mars, pizza"
                className="mt-1.5 h-10 w-full border border-[#b8cabd] bg-[#f5faf6] px-3 font-mono text-base text-[#121b17] placeholder:text-[#53635b]/60 focus:border-[#16211c] focus:outline-none disabled:opacity-50 sm:text-xs"
              />
            </div>
          </div>

          {/* Parody Edition Switch */}
          <div className="flex items-center justify-between gap-4 border border-[#c2d2c6] bg-[#eaf2ec]/60 px-3.5 py-3">
            <div className="min-w-0">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#16211c]">
                Parody Mode
              </p>
              <p className="mt-0.5 font-serif text-xs italic text-[#4d5e55]">
                {parody
                  ? 'Satirical spoof edition — deadpan absurd take on the headline.'
                  : 'Standard dry broadsheet commentary.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={parody}
              aria-label="Toggle parody mode"
              disabled={deploying}
              onClick={() => setParody((prev) => !prev)}
              className={`relative inline-flex h-7 w-13 shrink-0 items-center border transition-colors disabled:opacity-50 cursor-pointer ${
                parody
                  ? 'border-[#7f1d1d] bg-[#7f1d1d]'
                  : 'border-[#16211c] bg-[#f5faf6]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 border transition-transform ${
                  parody
                    ? 'translate-x-[26px] border-[#eaf2ec] bg-[#eaf2ec]'
                    : 'translate-x-[3px] border-[#16211c] bg-[#16211c]'
                }`}
              />
            </button>
          </div>

          {/* Exact Locked Price Slip with classic dotted leaders */}
          <div className="rule-double-y bg-[#dfeae2]/65 p-3.5 sm:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#36453e]">
                {isRealSolana ? 'Atomic Initial Buy (LaunchLab)' : 'Total Initial Buy (Sandbox)'}
              </span>
              <span className="font-mono text-xs text-[#36453e] tabular-nums">
                {network === 'sandbox'
                  ? `Bal: ${isSignedIn ? formatSol(sandboxSolBalance, 2) : '—'} SOL`
                  : walletAddress && walletBalanceSol !== null
                    ? `Bal: ${formatSol(walletBalanceSol, 4)} SOL`
                    : 'Wallet not connected'}
              </span>
            </div>

            <p className="mt-2 font-mono text-4xl font-bold tracking-tight text-[#16211c] tabular-nums">
              {formatSol(totalInitialBuySol, 3)} <span className="text-lg font-medium text-[#4d5e55]">SOL</span>
            </p>
            <p className="mt-1 font-mono text-xs text-[#145a42] tabular-nums">
              {totalInitialBuySol > 0
                ? `Est. you receive at launch: ~${formatTokenAmount(estInitialTokens)} tokens (~${estSupplyPct.toFixed(2)}% of supply)`
                : 'No initial creator buy configured.'}
            </p>

            {/* Optional Extra Creator Buy */}
            <div className="mt-4 border-t border-[#c2d2c6] pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                <label htmlFor="extra-buy" className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#16211c]">
                  Extra buy (optional)
                </label>
                <span className="font-mono text-[10px] text-[#4d5e55] tabular-nums">
                  Base {formatSol(exactPriceSol, 3)} + Extra {formatSol(extraBuySol, 3)}
                </span>
              </div>
              <div className="mt-2 flex flex-col gap-2 @lg:flex-row">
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
                  className="h-10 w-full border border-[#16211c] bg-[#f5faf6] px-3 font-mono text-base font-bold text-[#16211c] tabular-nums disabled:opacity-60 focus:outline-none @lg:w-36 @lg:text-sm"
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
                            ? 'border-[#16211c] bg-[#16211c] text-[#f5faf6]'
                            : 'border-[#c2d2c6] bg-[#f5faf6] text-[#16211c] hover:border-[#16211c] hover:bg-[#dfeae2]'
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
                <p className="mt-1.5 text-[11px] leading-snug text-[#4d5e55]">
                  Bundled atomically inside the same launch transaction so you buy right at the starting curve price before anyone else.
                </p>
              )}
            </div>

            <div className="mt-4 space-y-2 border-t border-[#c2d2c6] pt-3 text-xs text-[#36453e]">
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0">Base launch buy</span>
                <span className="dotted-leader" aria-hidden="true" />
                <span className="shrink-0 text-right font-mono font-semibold text-[#16211c] tabular-nums">
                  {formatSol(exactPriceSol, 3)} SOL
                </span>
              </div>
              {extraBuySol > 0 ? (
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 font-medium text-[#145a42]">Extra creator buy</span>
                  <span className="dotted-leader" aria-hidden="true" />
                  <span className="shrink-0 text-right font-mono font-semibold text-[#145a42] tabular-nums">
                    +{formatSol(extraBuySol, 3)} SOL
                  </span>
                </div>
              ) : null}
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0">Protocol</span>
                <span className="dotted-leader" aria-hidden="true" />
                <span className="shrink-0 text-right font-mono font-semibold text-[#16211c]">
                  {isRealSolana ? 'LaunchLab ($0)' : 'Minty Sandbox'}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0">Total supply</span>
                <span className="dotted-leader" aria-hidden="true" />
                <span className="shrink-0 text-right font-mono font-semibold text-[#16211c] tabular-nums">
                  <span className="@md:hidden">1B ({TOKEN_DECIMALS} dec)</span>
                  <span className="hidden @md:inline">{TOTAL_SUPPLY.toLocaleString('en-US')} ({TOKEN_DECIMALS} dec)</span>
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0">Curve / LP split</span>
                <span className="dotted-leader" aria-hidden="true" />
                <span className="shrink-0 text-right font-mono text-[#16211c] tabular-nums">
                  {formatTokenAmount(CURVE_TOKEN_SUPPLY)} / {formatTokenAmount(LIQUIDITY_TOKEN_RESERVE)}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 font-semibold text-[#145a42]">LP at 85 SOL</span>
                <span className="dotted-leader" aria-hidden="true" />
                <span className="shrink-0 text-right font-mono font-bold text-[#145a42]">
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
                <span className="shrink-0 text-right font-mono text-[#16211c] tabular-nums">
                  {isRealSolana
                    ? `${RAYDIUM_PROTOCOL_FEE_PERCENT}% + plat + creator`
                    : `${feeSplit.totalPct}% (${feeSplit.platformPct}% plat)`}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 font-semibold text-[#145a42]">Creator reward</span>
                <span className="dotted-leader" aria-hidden="true" />
                <span className="shrink-0 text-right font-mono font-bold text-[#145a42] tabular-nums">
                  {feeSplit.creatorPct}% / trade
                </span>
              </div>
              {isRealSolana ? (
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0">Rent buffer</span>
                  <span className="dotted-leader" aria-hidden="true" />
                  <span className="shrink-0 text-right font-mono text-[#16211c] tabular-nums">~0.02–0.03 SOL</span>
                </div>
              ) : null}
            </div>
          </div>

          {/* Direct Transfer Warning (NO copy button to discourage raw manual sends) */}
          <div className="flex items-start gap-2.5 border border-[#b45309] bg-[#e3ede6] px-3.5 py-3 text-xs leading-relaxed text-[#78350f]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#92400e]" aria-hidden="true" />
            <p>Use the button below only—never send SOL directly from your wallet app.</p>
          </div>

          {/* Explicit No-Refund Confirmation */}
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={acceptedFinal}
              onChange={(e) => setAcceptedFinal(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#16211c]"
            />
            <span className="text-xs leading-relaxed text-[#16211c]">
              I understand this launch is <strong>final and non-refundable</strong>. I am spending{' '}
              <span className="font-mono font-semibold">{formatSol(totalInitialBuySol, 3)} SOL</span> (
              {formatSol(exactPriceSol, 3)} base{extraBuySol > 0 ? ` + ${formatSol(extraBuySol, 3)} extra` : ''}) to mint and buy one random token from {filterSummary}, with a{' '}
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
                    className="font-semibold text-[#145a42] underline hover:text-[#16211c] cursor-pointer"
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
            <div className="border border-[#145a42] bg-[#d7eae0] px-3.5 py-2.5 font-mono text-xs text-[#145a42]">
              {deployStep}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={deploying || !acceptedFinal || invalidExtraBuy || lowOnChainBalance || lowSandboxBalance}
            className="flex h-12 w-full items-center justify-center gap-2 border border-[#16211c] bg-[#16211c] px-5 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#f5faf6] transition-colors hover:bg-[#203029] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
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
                  ? `Mint on Raydium (${formatSol(totalInitialBuySol, 3)} SOL buy)`
                  : `Mint & Buy (${formatSol(totalInitialBuySol, 3)} SOL)`}
              </>
            )}
          </button>
        </form>

        {/* Right Column: Press Receipt or Bulletproof Guarantees */}
        <aside className="@4xl:col-span-5">
          {lastResult ? (
            <div className="border-2 border-[#16211c] bg-[#f5faf6] p-4 sm:p-6">
              <div className="flex items-center justify-between gap-2 border-b border-[#16211c] pb-2 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#145a42]">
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
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#991b1b]">
                    Live Now{lastResult.parody ? ' · Parody Edition' : ''}
                  </p>
                  <h2 className="mt-0.5 font-display text-2xl font-extrabold leading-tight text-[#16211c]">
                    {lastResult.name}
                  </h2>
                  <p className="mt-1 font-mono text-sm font-semibold text-[#145a42]">${lastResult.ticker}</p>
                </div>
              </div>

              {lastResult.headline ? (
                <div className="mt-5 border-t border-[#c2d2c6] pt-4">
                  <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#4d5e55]">Source Headline</p>
                  <p className="mt-1 font-display text-base font-bold leading-snug text-[#16211c]">{decodeHtmlEntities(lastResult.headline)}</p>
                  {lastResult.sourceUrl ? (
                    <a
                      href={lastResult.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1.5 inline-flex items-center gap-1 font-mono text-xs font-medium text-[#145a42] hover:underline"
                    >
                      {lastResult.sourceTitle || 'Read source story'}
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              ) : null}

              <p className="mt-3 text-sm leading-relaxed text-[#36453e]">{decodeHtmlEntities(lastResult.description)}</p>

              {(lastResult.network === 'devnet' || lastResult.network === 'mainnet-beta') && lastResult.mintAddress ? (
                <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[#c2d2c6] pt-3 font-mono text-xs">
                  <button
                    type="button"
                    onClick={() => handleCopyMint(lastResult.mintAddress)}
                    title="Copy mint address"
                    className="inline-flex items-center gap-1 text-[#4d5e55] underline decoration-[#b8cabd] underline-offset-4 hover:text-[#16211c] hover:decoration-[#16211c] cursor-pointer"
                  >
                    {copiedMint ? <Check className="h-3 w-3 text-[#145a42]" /> : <Copy className="h-3 w-3" />}
                    {copiedMint ? 'Copied CA' : shortenAddress(lastResult.mintAddress, 6)}
                  </button>
                  <a
                    href={getSolscanTokenUrl(lastResult.mintAddress, lastResult.network)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#145a42] hover:underline"
                  >
                    Solscan <ExternalLink className="h-3 w-3" />
                  </a>
                  <a
                    href={getRaydiumSwapUrl(lastResult.mintAddress)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#145a42] hover:underline"
                  >
                    Raydium <ExternalLink className="h-3 w-3" />
                  </a>
                  {lastResult.poolId ? (
                    <a
                      href={getSolscanAccountUrl(lastResult.poolId, lastResult.network)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#4d5e55] hover:text-[#16211c] hover:underline"
                    >
                      Pool <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                  {lastResult.txSignature ? (
                    <a
                      href={getSolscanTxUrl(lastResult.txSignature, lastResult.network)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#4d5e55] hover:text-[#16211c] hover:underline"
                    >
                      Launch tx <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
              ) : null}

              <div className="mt-6 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => onOpenToken(lastResult.tokenId)}
                  className="flex h-11 w-full items-center justify-center gap-1.5 border border-[#145a42] bg-[#145a42] px-4 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#f5faf6] hover:bg-[#187153] cursor-pointer"
                >
                  Trade ${lastResult.ticker} <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAcceptedFinal(false);
                    onResetResult();
                  }}
                  className="flex h-10 w-full items-center justify-center border border-[#16211c] bg-[#f5faf6] px-4 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#16211c] hover:bg-[#dfeae2] cursor-pointer"
                >
                  Mint Another Article
                </button>
              </div>
            </div>
          ) : (
            <div className="border border-[#c2d2c6] bg-[#f5faf6] p-5 space-y-3 text-xs leading-relaxed text-[#36453e]">
              <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#16211c]">
                How it works
              </h2>
              <ul className="space-y-2.5 divide-y divide-[#c2d2c6]">
                <li className="pt-0">
                  <strong className="text-[#16211c]">Atomic launch:</strong> Pool creation, metadata, and your initial buy execute in one all-or-nothing transaction.
                </li>
                <li className="pt-2.5">
                  <strong className="text-[#16211c]">Blind news draw:</strong> One random unused story is fetched before signing. If it fails, no SOL leaves your wallet.
                </li>
                <li className="pt-2.5">
                  <strong className="text-[#145a42]">Same LP safety as pump.fun:</strong> Vault-locked to 85 SOL, then auto-migrated to Raydium CPMM with 100% LP burned permanently (creator launch buys are unvested).
                </li>
              </ul>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
