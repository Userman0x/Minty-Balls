import { ArrowLeft, Check, Copy, ExternalLink, RefreshCw, Share2, Star, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatPriceSol,
  formatRelativeTime,
  formatSol,
  formatTokenAmount,
  formatUsdFromSol,
  getBondingProgressPct,
  getCirculatingCurveStats,
  getFeeSplit,
  quoteBuy,
  quoteSell,
  splitFeeSol,
  TOKEN_DECIMALS,
  TOTAL_SUPPLY,
} from '../lib/bondingCurve';
import {
  fetchCpmmPoolSnapshot,
  getRaydiumSwapUrl,
  quoteCpmmSwapBaseIn,
  type CpmmQuote,
  type LiveCpmmPoolSnapshot,
} from '../lib/raydiumCpmm';
import {
  fetchLaunchLabPoolSnapshot,
  fetchUserSplTokenBalance,
  quoteLaunchLabBuyExactIn,
  quoteLaunchLabSellExactIn,
  type LaunchLabQuote,
  type LiveLaunchLabPoolSnapshot,
} from '../lib/raydiumLaunchLab';
import { getExplorerAddressUrl, getExplorerTxUrl, shortenAddress } from '../lib/solana';
import { loadWatchlist, toggleWatchlistId } from '../lib/watchlist';
import type { CommentRecord, LaunchpadConfig, SolanaNetwork, TokenRecord, TradeRecord } from '../types';
import { VALIDATION_LIMITS } from '../types';
import { TokenImage } from './TokenImage';

interface TokenDetailViewProps {
  token: TokenRecord;
  trades: TradeRecord[];
  comments: CommentRecord[];
  config: LaunchpadConfig;
  heldAmount: number;
  sandboxSolBalance: number;
  walletAddress?: string;
  walletBalanceSol?: number | null;
  currentUserId: string;
  isAdmin: boolean;
  onBack: () => void;
  onTrade: (
    side: 'buy' | 'sell',
    amount: number
  ) => Promise<{ solAmount: number; tokenAmount: number; refundSol: number; graduated: boolean } | undefined>;
  onLaunchLabTrade?: (params: {
    snapshot: LiveLaunchLabPoolSnapshot;
    side: 'buy' | 'sell';
    amountInput: number;
  }) => Promise<{ signature: string; nextSnapshot: LiveLaunchLabPoolSnapshot; quote: LaunchLabQuote }>;
  onCpmmTrade?: (params: {
    snapshot: LiveCpmmPoolSnapshot;
    side: 'buy' | 'sell';
    amountInput: number;
  }) => Promise<{ signature: string; nextSnapshot: LiveCpmmPoolSnapshot; quote: CpmmQuote }>;
  onClaimCreatorFees?: (network: SolanaNetwork) => Promise<{ signature: string; txExplorerUrl: string }>;
  onPostComment: (text: string) => Promise<void>;
  onDeleteComment: (commentId: string) => Promise<void>;
  onOpenWallet: () => void;
}

export function TokenDetailView({
  token,
  trades,
  comments,
  config,
  heldAmount,
  sandboxSolBalance,
  walletAddress = '',
  walletBalanceSol = null,
  currentUserId,
  isAdmin,
  onBack,
  onTrade,
  onLaunchLabTrade,
  onCpmmTrade,
  onClaimCreatorFees,
  onPostComment,
  onDeleteComment,
  onOpenWallet,
}: TokenDetailViewProps) {
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [amountStr, setAmountStr] = useState('0.5');
  const [trading, setTrading] = useState(false);
  const [tradeMsg, setTradeMsg] = useState<{ kind: 'ok' | 'err'; text: string; txUrl?: string } | null>(null);
  const [tab, setTab] = useState<'trades' | 'comments'>('trades');
  const [commentText, setCommentText] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [copiedMint, setCopiedMint] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [savedIds, setSavedIds] = useState<string[]>(() => loadWatchlist());

  // Live Raydium LaunchLab & post-graduation CPMM on-chain state
  const [poolSnapshot, setPoolSnapshot] = useState<LiveLaunchLabPoolSnapshot | null>(null);
  const [cpmmSnapshot, setCpmmSnapshot] = useState<LiveCpmmPoolSnapshot | null>(null);
  const [poolLoading, setPoolLoading] = useState(false);
  const [poolError, setPoolError] = useState('');
  const [splBalance, setSplBalance] = useState<number>(0);
  const [claimingCreator, setClaimingCreator] = useState(false);
  const [creatorClaimMsg, setCreatorClaimMsg] = useState<{ kind: 'ok' | 'err'; text: string; url?: string } | null>(null);

  const isRealSolana = token.network === 'devnet' || token.network === 'mainnet-beta';
  const isLaunchLab = isRealSolana && token.protocol === 'raydium-launchlab' && Boolean(token.poolId);
  const solNet = (isRealSolana ? token.network : 'devnet') as SolanaNetwork;

  const refreshOnChainState = useCallback(async () => {
    if (!isLaunchLab || !token.poolId) return;
    setPoolLoading(true);
    setPoolError('');
    try {
      const snap = await fetchLaunchLabPoolSnapshot(token.poolId, solNet);
      setPoolSnapshot(snap);
      const shouldCheckCpmm = snap.graduated || token.status === 'graduated';
      if (shouldCheckCpmm) {
        const cpmm = await fetchCpmmPoolSnapshot(token.mintAddress, solNet).catch(() => null);
        setCpmmSnapshot(cpmm);
      } else {
        setCpmmSnapshot(null);
      }
      if (walletAddress) {
        const bal = await fetchUserSplTokenBalance(walletAddress, snap.pool.mintA, solNet);
        setSplBalance(bal);
      } else {
        setSplBalance(0);
      }
    } catch (err) {
      if (token.status === 'graduated') {
        const cpmm = await fetchCpmmPoolSnapshot(token.mintAddress, solNet).catch(() => null);
        setCpmmSnapshot(cpmm);
        if (cpmm && walletAddress) {
          const bal = await fetchUserSplTokenBalance(walletAddress, token.mintAddress, solNet).catch(() => 0);
          setSplBalance(bal);
        }
        if (!cpmm) {
          setPoolError(err instanceof Error ? err.message : 'Could not read on-chain pool state.');
        }
      } else {
        setPoolError(err instanceof Error ? err.message : 'Could not read LaunchLab pool state from Solana RPC.');
      }
    } finally {
      setPoolLoading(false);
    }
  }, [isLaunchLab, token.poolId, token.status, token.mintAddress, solNet, walletAddress]);

  useEffect(() => {
    if (isLaunchLab) {
      refreshOnChainState();
    } else {
      setPoolSnapshot(null);
      setCpmmSnapshot(null);
      setSplBalance(0);
      setPoolError('');
    }
  }, [isLaunchLab, refreshOnChainState]);

  const amountNum = Math.max(0, Number(amountStr) || 0);
  const isGraduated = poolSnapshot ? poolSnapshot.graduated : token.status === 'graduated';
  const isCpmmLive = Boolean(isLaunchLab && isGraduated && cpmmSnapshot);
  const raydiumSwapUrl = isRealSolana ? getRaydiumSwapUrl(token.mintAddress) : '';
  const effectiveRealSol = isGraduated ? 85 : poolSnapshot ? poolSnapshot.realSolRaised : token.realSolRaised;
  const effectivePriceSol = cpmmSnapshot
    ? cpmmSnapshot.spotPriceSol
    : poolSnapshot
      ? poolSnapshot.spotPriceSol
      : token.currentPriceSol;
  const effectiveMcapSol = cpmmSnapshot
    ? cpmmSnapshot.marketCapSol
    : poolSnapshot
      ? poolSnapshot.marketCapSol
      : token.marketCapSol;
  const effectiveVirtualTokenReserve = poolSnapshot ? poolSnapshot.virtualTokenReserve : token.virtualTokenReserve;
  const progressPct = getBondingProgressPct(effectiveRealSol);
  const feeSplit = getFeeSplit(config.tradeFeePercent, config.creatorFeePercent);
  const effectiveFeePct = cpmmSnapshot
    ? Number(cpmmSnapshot.totalFeePct.toFixed(2))
    : poolSnapshot
      ? Number(poolSnapshot.totalFeePct.toFixed(2))
      : feeSplit.totalPct;
  const effectivePlatformPct = poolSnapshot ? Number(poolSnapshot.platformFeePct.toFixed(2)) : feeSplit.platformPct;
  const effectiveCreatorPct = poolSnapshot ? Number(poolSnapshot.creatorFeePct.toFixed(2)) : feeSplit.creatorPct;
  const effectiveProtocolPct = poolSnapshot ? Number(poolSnapshot.protocolFeePct.toFixed(2)) : 0;
  const curveStats = getCirculatingCurveStats(effectiveVirtualTokenReserve);
  const effectiveHeldAmount = isLaunchLab ? splBalance : heldAmount;
  const isOnChainCreator = Boolean(
    isLaunchLab && walletAddress && poolSnapshot?.pool.creator && walletAddress === poolSnapshot.pool.creator
  );

  const sandboxQuote = useMemo(() => {
    if (isLaunchLab || amountNum <= 0) return null;
    if (side === 'buy') {
      return quoteBuy(amountNum, token.virtualSolReserve, token.virtualTokenReserve, token.realSolRaised, config.tradeFeePercent);
    }
    return quoteSell(
      Math.min(amountNum, heldAmount),
      token.virtualSolReserve,
      token.virtualTokenReserve,
      token.realSolRaised,
      config.tradeFeePercent
    );
  }, [isLaunchLab, amountNum, side, token, config.tradeFeePercent, heldAmount]);

  const llQuote = useMemo(() => {
    if (!isLaunchLab || isGraduated || !poolSnapshot || amountNum <= 0) return null;
    if (side === 'buy') {
      return quoteLaunchLabBuyExactIn(poolSnapshot, amountNum, 250);
    }
    return quoteLaunchLabSellExactIn(poolSnapshot, Math.min(amountNum, splBalance), 250);
  }, [isLaunchLab, isGraduated, poolSnapshot, amountNum, side, splBalance]);

  const cpmmQuote = useMemo(() => {
    if (!isCpmmLive || !cpmmSnapshot || amountNum <= 0) return null;
    return quoteCpmmSwapBaseIn(
      cpmmSnapshot,
      side,
      side === 'sell' ? Math.min(amountNum, splBalance) : amountNum,
      250
    );
  }, [isCpmmLive, cpmmSnapshot, side, amountNum, splBalance]);

  const quoteSplit = sandboxQuote
    ? splitFeeSol(sandboxQuote.feeSol, config.tradeFeePercent, config.creatorFeePercent)
    : null;

  const chartData = useMemo(() => {
    const pts = Array.isArray(token.priceHistory) && token.priceHistory.length > 0
      ? token.priceHistory
      : [{ t: token.createdAtMs, priceSol: token.currentPriceSol, marketCapSol: token.marketCapSol }];
    if (pts.length === 1) {
      return [
        { label: 'Launch', mcap: Number(pts[0].marketCapSol.toFixed(2)), price: pts[0].priceSol },
        { label: 'Now', mcap: Number(token.marketCapSol.toFixed(2)), price: token.currentPriceSol },
      ];
    }
    return pts.map((p, idx) => ({
      label: idx === 0 ? 'Launch' : idx === pts.length - 1 ? 'Now' : `#${idx}`,
      mcap: Number(p.marketCapSol.toFixed(2)),
      price: p.priceSol,
    }));
  }, [token]);

  const handleCopyMint = () => {
    navigator.clipboard?.writeText(token.mintAddress);
    setCopiedMint(true);
    setTimeout(() => setCopiedMint(false), 1800);
  };

  const handleShare = () => {
    navigator.clipboard?.writeText(window.location.href);
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 1800);
  };

  const handleToggleSave = () => {
    setSavedIds(toggleWatchlistId(token.id));
  };

  const handleTradeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTradeMsg(null);
    if (!currentUserId) {
      onOpenWallet();
      return;
    }
    if (amountNum <= 0) {
      setTradeMsg({ kind: 'err', text: 'Enter an amount greater than 0.' });
      return;
    }

    if (isLaunchLab) {
      if (!walletAddress) {
        onOpenWallet();
        setTradeMsg({ kind: 'err', text: 'Connect your Solana wallet to swap.' });
        return;
      }
      if (side === 'sell' && amountNum > splBalance) {
        setTradeMsg({ kind: 'err', text: 'Insufficient token balance in your wallet.' });
        return;
      }

      if (isCpmmLive && cpmmSnapshot && onCpmmTrade) {
        setTrading(true);
        try {
          const res = await onCpmmTrade({ snapshot: cpmmSnapshot, side, amountInput: amountNum });
          setCpmmSnapshot(res.nextSnapshot);
          const bal = await fetchUserSplTokenBalance(walletAddress, res.nextSnapshot.tokenMint, solNet);
          setSplBalance(bal);
          const txUrl = getExplorerTxUrl(res.signature, solNet);
          setTradeMsg({
            kind: 'ok',
            text:
              side === 'buy'
                ? `Swapped ${formatSol(res.quote.grossSolAmount, 3)} SOL for ~${formatTokenAmount(res.quote.tokenAmount)} $${token.ticker} on Raydium CPMM.`
                : `Sold ${formatTokenAmount(res.quote.tokenAmount)} $${token.ticker} for ~${formatSol(res.quote.netSolAmount, 4)} SOL on Raydium CPMM.`,
            txUrl,
          });
          if (side === 'sell') setAmountStr('');
        } catch (err) {
          setTradeMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Raydium CPMM swap failed.' });
        } finally {
          setTrading(false);
        }
        return;
      }

      if (!poolSnapshot || !onLaunchLabTrade) {
        setTradeMsg({ kind: 'err', text: 'Wait for the live on-chain pool state to finish loading.' });
        return;
      }
      setTrading(true);
      try {
        const res = await onLaunchLabTrade({
          snapshot: poolSnapshot,
          side,
          amountInput: amountNum,
        });
        setPoolSnapshot(res.nextSnapshot);
        const bal = await fetchUserSplTokenBalance(walletAddress, res.nextSnapshot.pool.mintA, solNet);
        setSplBalance(bal);
        const txUrl = getExplorerTxUrl(res.signature, solNet);
        setTradeMsg({
          kind: 'ok',
          text:
            side === 'buy'
              ? `Swapped ${formatSol(res.quote.grossSolAmount, 3)} SOL for ~${formatTokenAmount(res.quote.tokenAmount)} $${token.ticker} on-chain.`
              : `Sold ${formatTokenAmount(res.quote.tokenAmount)} $${token.ticker} for ~${formatSol(res.quote.netSolAmount, 4)} SOL on-chain.`,
          txUrl,
        });
        if (side === 'sell') setAmountStr('');
      } catch (err) {
        setTradeMsg({ kind: 'err', text: err instanceof Error ? err.message : 'On-chain swap failed.' });
      } finally {
        setTrading(false);
      }
      return;
    }

    setTrading(true);
    try {
      const res = await onTrade(side, amountNum);
      if (side === 'buy') {
        const parts = [`Bought $${token.ticker}`];
        if (res && res.refundSol > 0.0001) {
          parts.push(`(excess ${formatSol(res.refundSol, 4)} SOL kept in your balance)`);
        }
        if (res?.graduated) {
          parts.push('— graduated at 85 SOL!');
        }
        setTradeMsg({ kind: 'ok', text: parts.join(' ') });
      } else {
        setTradeMsg({ kind: 'ok', text: `Sold $${token.ticker} for SOL.` });
        setAmountStr('');
      }
    } catch (err) {
      setTradeMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Trade failed.' });
    } finally {
      setTrading(false);
    }
  };

  const handleClaimCreator = async () => {
    if (!onClaimCreatorFees) return;
    setCreatorClaimMsg(null);
    setClaimingCreator(true);
    try {
      const res = await onClaimCreatorFees(solNet);
      setCreatorClaimMsg({ kind: 'ok', text: 'Creator fee vault withdrawn to your wallet.', url: res.txExplorerUrl });
    } catch (err) {
      setCreatorClaimMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Could not claim creator fees.' });
    } finally {
      setClaimingCreator(false);
    }
  };

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserId) {
      onOpenWallet();
      return;
    }
    if (!commentText.trim()) return;
    setPostingComment(true);
    try {
      await onPostComment(commentText.trim());
      setCommentText('');
    } finally {
      setPostingComment(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 pb-24 pt-7 sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#57534e] hover:text-[#1c1917] cursor-pointer"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back to Board
      </button>

      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start lg:gap-8">
        {/* Main Left Column (below Order Ticket on mobile for instant trading) */}
        <div className="order-2 space-y-5 lg:order-1 lg:col-span-8 lg:space-y-6">
          {/* Masthead Token Header */}
          <div className="flex flex-col gap-5 border-b-2 border-[#1c1917] pb-6 sm:flex-row sm:items-start">
            <div className="editorial-plate shrink-0 self-start p-[4px]">
              <TokenImage
                src={token.imageUrl}
                alt={`${token.name} artwork`}
                ticker={token.ticker}
                fit="contain"
                className="h-24 w-24 sm:h-28 sm:w-28"
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#1c1917] sm:text-4xl">
                  {token.name}
                </h1>
                <span className="font-mono text-base font-semibold text-[#57534e]">${token.ticker}</span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] uppercase tracking-[0.05em] text-[#57534e]">
                <span>
                  {token.network === 'sandbox'
                    ? 'Sandbox curve'
                    : isLaunchLab
                      ? `Raydium LaunchLab · ${token.network === 'devnet' ? 'Devnet' : 'Mainnet'}`
                      : token.network === 'devnet'
                        ? 'Solana Devnet SPL'
                        : 'Solana Mainnet SPL'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{isGraduated ? 'Graduated' : 'Bonding'}</span>
                <span aria-hidden="true">·</span>
                <span>By {token.creatorName}</span>
                <span aria-hidden="true">·</span>
                <span>{formatRelativeTime(token.createdAtMs)}</span>
                {token.mintAuthorityRevoked ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Mint locked</span>
                  </>
                ) : null}
              </div>
              <p className="drop-cap mt-3 max-w-2xl text-sm leading-relaxed text-[#44403c]">
                {token.description || `Published on The Minty Gazette.`}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-4 font-mono text-xs">
                <button
                  type="button"
                  onClick={handleCopyMint}
                  className="inline-flex items-center gap-1.5 text-[#57534e] hover:text-[#1c1917] cursor-pointer"
                >
                  {copiedMint ? <Check className="h-3.5 w-3.5 text-[#14532d]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedMint ? 'Copied CA' : shortenAddress(token.mintAddress, 6)}
                </button>
                <button
                  type="button"
                  onClick={handleShare}
                  className="inline-flex items-center gap-1 text-[#57534e] hover:text-[#1c1917] cursor-pointer"
                >
                  {copiedShare ? <Check className="h-3.5 w-3.5 text-[#14532d]" /> : <Share2 className="h-3.5 w-3.5" />}
                  {copiedShare ? 'Link copied' : 'Share'}
                </button>
                <button
                  type="button"
                  onClick={handleToggleSave}
                  className="inline-flex items-center gap-1 text-[#57534e] hover:text-[#92400e] cursor-pointer"
                >
                  <Star className={`h-3.5 w-3.5 ${savedIds.includes(token.id) ? 'fill-[#b45309] text-[#b45309]' : ''}`} />
                  {savedIds.includes(token.id) ? 'Saved' : 'Save'}
                </button>
                {isRealSolana ? (
                  <a
                    href={getExplorerAddressUrl(token.mintAddress, token.network as 'devnet' | 'mainnet-beta')}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#14532d] hover:underline"
                  >
                    Mint Explorer <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {isLaunchLab && token.poolId ? (
                  <a
                    href={getExplorerAddressUrl(token.poolId, solNet)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#14532d] hover:underline"
                  >
                    LaunchLab Pool <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {token.txSignature && isRealSolana ? (
                  <a
                    href={getExplorerTxUrl(token.txSignature, token.network as 'devnet' | 'mainnet-beta')}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#57534e] hover:text-[#1c1917] hover:underline"
                  >
                    Launch tx <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {token.websiteUrl ? (
                  <a
                    href={token.websiteUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#14532d] hover:underline"
                  >
                    Source article <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {token.twitterUrl ? (
                  <a
                    href={token.twitterUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#57534e] hover:text-[#1c1917] hover:underline"
                  >
                    X / Twitter
                  </a>
                ) : null}
              </div>
            </div>
          </div>

          {/* 4-Metric End-User Strip */}
          <div className="rule-double-y grid grid-cols-2 divide-[#cfc7b4] sm:grid-cols-4 sm:divide-x">
            <div className="py-3 pr-3 sm:px-3 first:sm:pl-0">
              <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#57534e]">Price</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#1c1917] tabular-nums">
                {formatPriceSol(effectivePriceSol)}
              </p>
            </div>
            <div className="border-l border-[#cfc7b4] py-3 pl-3 sm:px-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#57534e]">Market Cap</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#1c1917] tabular-nums">
                {formatUsdFromSol(effectiveMcapSol)}
              </p>
            </div>
            <div className="border-t border-[#cfc7b4] py-3 pr-3 sm:border-t-0 sm:px-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#14532d]">Bonded</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#14532d] tabular-nums">
                {isGraduated ? '100%' : `${progressPct.toFixed(1)}%`}
              </p>
            </div>
            <div className="border-l border-t border-[#cfc7b4] py-3 pl-3 sm:border-t-0 sm:px-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#57534e]">Volume</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#1c1917] tabular-nums">
                {formatSol(token.totalVolumeSol, 2)} SOL
              </p>
            </div>
          </div>

          {/* Chart */}
          <div className="border border-[#1c1917] bg-[#fbf9f4] p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#cfc7b4] pb-3">
              <h2 className="font-display text-lg font-bold text-[#1c1917]">
                Price Chart <span className="font-sans text-sm font-normal italic text-[#57534e]">(market cap in SOL)</span>
              </h2>
              <span className="font-mono text-xs text-[#57534e] tabular-nums">
                {formatSol(effectiveRealSol, 2)} / 85 SOL · Supply {formatTokenAmount(TOTAL_SUPPLY)}
              </span>
            </div>
            <div className="mt-4 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="curveFillInk" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#14532d" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#14532d" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="2 3" stroke="#cfc7b4" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: '#57534e', fontSize: 11, fontFamily: 'JetBrains Mono' }} axisLine={{ stroke: '#1c1917' }} tickLine={false} />
                  <YAxis
                    tick={{ fill: '#57534e', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                    tickFormatter={(v) => `${v}`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#fbf9f4',
                      borderColor: '#1c1917',
                      borderRadius: '0px',
                      fontSize: '12px',
                      fontFamily: 'JetBrains Mono',
                      color: '#1c1917',
                    }}
                    formatter={(val: unknown) => [`${Number(val).toFixed(2)} SOL`, 'Market cap']}
                  />
                  <Area
                    type="monotone"
                    dataKey="mcap"
                    stroke="#14532d"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#curveFillInk)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Pump.fun Circulating Supply & Reserves */}
          <div className="border border-[#cfc7b4] bg-[#fbf9f4] p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#cfc7b4] pb-3">
              <h2 className="font-display text-lg font-bold text-[#1c1917]">
                Circulating Supply &amp; Reserves
              </h2>
              <span className="font-mono text-xs text-[#57534e] tabular-nums">
                {formatTokenAmount(TOTAL_SUPPLY)} total · {TOKEN_DECIMALS} decimals
              </span>
            </div>

            <div className="mt-4 flex h-3 w-full overflow-hidden border border-[#1c1917] bg-[#ece6d8]">
              <div
                className="h-full bg-[#14532d]"
                style={{ width: `${(curveStats.curveSold / TOTAL_SUPPLY) * 100}%` }}
                title="Sold on bonding curve"
              />
              <div
                className="h-full bg-[#cfc7b4]"
                style={{ width: `${(curveStats.curveRemaining / TOTAL_SUPPLY) * 100}%` }}
                title="Remaining on bonding curve"
              />
              <div
                className="h-full bg-[#78350f]"
                style={{ width: `${(curveStats.lpReserved / TOTAL_SUPPLY) * 100}%` }}
                title="Reserved for DEX LP migration"
              />
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.06em] text-[#57534e]">
                  <span className="inline-block h-2 w-2 bg-[#14532d]" aria-hidden="true" />
                  Sold on Curve
                </p>
                <p className="mt-1 font-mono text-sm font-bold text-[#1c1917] tabular-nums">
                  {formatTokenAmount(curveStats.curveSold)}
                </p>
                <p className="font-mono text-[10px] text-[#57534e] tabular-nums">
                  {((curveStats.curveSold / TOTAL_SUPPLY) * 100).toFixed(2)}% of total
                </p>
              </div>
              <div>
                <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.06em] text-[#57534e]">
                  <span className="inline-block h-2 w-2 border border-[#1c1917] bg-[#cfc7b4]" aria-hidden="true" />
                  Curve Left
                </p>
                <p className="mt-1 font-mono text-sm font-bold text-[#1c1917] tabular-nums">
                  {formatTokenAmount(curveStats.curveRemaining)}
                </p>
                <p className="font-mono text-[10px] text-[#57534e] tabular-nums">
                  {((curveStats.curveRemaining / TOTAL_SUPPLY) * 100).toFixed(2)}% of total
                </p>
              </div>
              <div>
                <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.06em] text-[#78350f]">
                  <span className="inline-block h-2 w-2 bg-[#78350f]" aria-hidden="true" />
                  DEX LP Reserve
                </p>
                <p className="mt-1 font-mono text-sm font-bold text-[#78350f] tabular-nums">
                  {formatTokenAmount(curveStats.lpReserved)}
                </p>
                <p className="font-mono text-[10px] text-[#57534e] tabular-nums">
                  20.69% burned on grad
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#57534e]">
                  Creator Reward
                </p>
                <p className="mt-1 font-mono text-sm font-bold text-[#78350f] tabular-nums">
                  {feeSplit.creatorPct}% / trade
                </p>
                <p className="truncate font-sans text-[11px] italic text-[#57534e]" title={token.creatorName}>
                  to {token.creatorName}
                </p>
              </div>
            </div>

            <div className="mt-4 border-t border-[#cfc7b4] bg-[#ece6d8]/55 px-3.5 py-2.5 text-xs leading-relaxed text-[#44403c]">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#14532d]">
                LP Locked · Same Mechanism as pump.fun
              </span>{' '}
              — While bonding, liquidity stays inside {isLaunchLab ? 'Raydium LaunchLab’s audited program vaults' : 'the bonding-curve reserve'} and cannot be withdrawn. At 85 SOL, it migrates automatically to Raydium CPMM with <strong>100% of LP tokens permanently burned</strong> on custom platform launches (note: tokens bought by the creator at launch are held normally, unvested).
            </div>
          </div>

          {/* Trades / Reader Letters Tabs */}
          <div className="border border-[#cfc7b4] bg-[#fbf9f4] p-5">
            <div className="flex items-center gap-6 border-b border-[#1c1917] pb-3">
              <button
                type="button"
                onClick={() => setTab('trades')}
                className={`border-b-2 pb-1 font-mono text-xs font-semibold uppercase tracking-[0.08em] transition-colors cursor-pointer ${
                  tab === 'trades'
                    ? 'border-[#1c1917] text-[#1c1917]'
                    : 'border-transparent text-[#57534e] hover:text-[#1c1917]'
                }`}
              >
                Trades ({trades.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('comments')}
                className={`border-b-2 pb-1 font-mono text-xs font-semibold uppercase tracking-[0.08em] transition-colors cursor-pointer ${
                  tab === 'comments'
                    ? 'border-[#1c1917] text-[#1c1917]'
                    : 'border-transparent text-[#57534e] hover:text-[#1c1917]'
                }`}
              >
                Comments ({comments.length})
              </button>
            </div>

            {tab === 'trades' ? (
              trades.length === 0 ? (
                <p className="py-8 text-center text-sm italic text-[#57534e]">No trades recorded yet. Place the first order on the right.</p>
              ) : (
                <div className="mt-3 overflow-x-hidden sm:overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#cfc7b4] bg-[#ece6d8]/60 font-mono text-[10px] uppercase tracking-[0.08em] text-[#44403c]">
                        <th className="py-2 pl-2 pr-2 sm:pr-3">Side</th>
                        <th className="py-2 pr-2 text-right sm:pr-3">SOL</th>
                        <th className="py-2 pr-2 text-right sm:pr-3">${token.ticker}</th>
                        <th className="hidden py-2 pr-3 sm:table-cell">Trader</th>
                        <th className="py-2 pr-2 text-right">When</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#cfc7b4]">
                      {trades.map((tr) => {
                        return (
                          <tr key={tr.id} className="even:bg-[#ece6d8]/30 hover:bg-[#ece6d8]/60">
                            <td
                              className={`py-2.5 pl-2 pr-2 font-mono text-[11px] font-semibold uppercase sm:pr-3 ${
                                tr.side === 'buy' ? 'text-[#14532d]' : 'text-[#991b1b]'
                              }`}
                            >
                              {tr.side === 'buy' ? 'Buy' : 'Sell'}
                            </td>
                            <td className="py-2.5 pr-2 text-right font-mono text-xs text-[#1c1917] tabular-nums sm:pr-3">
                              {formatSol(tr.solAmount, 3)}
                            </td>
                            <td className="py-2.5 pr-2 text-right font-mono text-xs text-[#44403c] tabular-nums sm:pr-3">
                              {formatTokenAmount(tr.tokenAmount)}
                            </td>
                            <td className="hidden py-2.5 pr-3 font-medium text-[#1c1917] sm:table-cell">{tr.traderName}</td>
                            <td className="py-2.5 pr-2 text-right font-mono text-[11px] text-[#57534e] whitespace-nowrap">
                              {formatRelativeTime(tr.createdAtMs)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )
            ) : (
              <div className="mt-4 space-y-5">
                <form onSubmit={handleCommentSubmit} className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    maxLength={VALIDATION_LIMITS.COMMENT_MAX}
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder={currentUserId ? 'Write a comment about this coin…' : 'Sign in to post a comment'}
                    className="h-11 flex-1 border border-[#cfc7b4] bg-[#f6f1e6] px-3 text-sm text-[#1c1917] placeholder:text-[#78716c] focus:border-[#1c1917] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={postingComment}
                    className="h-11 shrink-0 border border-[#1c1917] bg-[#1c1917] px-5 font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#fbf9f4] hover:bg-[#292524] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                  >
                    {currentUserId ? (postingComment ? 'Posting…' : 'Post') : 'Sign in'}
                  </button>
                </form>

                {comments.length === 0 ? (
                  <p className="py-6 text-center text-sm italic text-[#57534e]">No reader letters yet. Start the thread.</p>
                ) : (
                  <ul className="divide-y divide-[#cfc7b4]">
                    {comments.map((c) => {
                      const canDelete = isAdmin || (currentUserId && c.authorId === currentUserId);
                      return (
                        <li key={c.id} className="py-3.5">
                          <div className="flex items-center justify-between gap-2 text-xs text-[#57534e]">
                            <span>
                              <strong className="font-display font-bold text-[#1c1917]">{c.authorName}</strong>{' '}
                              <span className="italic">· {formatRelativeTime(c.createdAtMs)}</span>
                            </span>
                            {canDelete ? (
                              <button
                                type="button"
                                onClick={() => onDeleteComment(c.id)}
                                aria-label="Delete comment"
                                className="text-[#78716c] hover:text-[#991b1b] cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                          </div>
                          <p className="mt-1.5 text-sm leading-relaxed text-[#1c1917]">{c.text}</p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Sticky Newspaper Order Ticket */}
        <aside className="order-1 lg:order-2 lg:sticky lg:top-24 lg:col-span-4 space-y-4">
          <div className="border-2 border-[#1c1917] bg-[#fbf9f4] p-5">
            <div className="mb-4 flex items-baseline justify-between gap-2 border-b border-[#1c1917] pb-2">
              <h2 className="font-display text-xl font-bold text-[#1c1917]">Order Ticket</h2>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase text-[#14532d]">
                  {effectiveFeePct}% fee
                </span>
                {isLaunchLab ? (
                  <button
                    type="button"
                    onClick={refreshOnChainState}
                    disabled={poolLoading}
                    aria-label="Refresh on-chain pool"
                    className="text-[#57534e] hover:text-[#1c1917] cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${poolLoading ? 'animate-spin' : ''}`} />
                  </button>
                ) : null}
              </div>
            </div>

            {isLaunchLab ? (
              <div className="mb-4 border border-[#cfc7b4] bg-[#ece6d8]/60 px-3 py-2 font-mono text-[10px] leading-relaxed text-[#44403c]">
                <span className="font-semibold text-[#14532d]">
                  {isCpmmLive ? 'LIVE RAYDIUM CPMM (GRADUATED)' : 'LIVE RAYDIUM LAUNCHLAB'}
                </span>{' '}
                ·{' '}
                {poolLoading
                  ? 'Reading pool state…'
                  : isCpmmLive && cpmmSnapshot
                    ? `${effectiveFeePct}% pool fee · LP burned`
                    : poolSnapshot
                      ? `${effectiveProtocolPct}% Raydium + ${effectivePlatformPct}% platform + ${effectiveCreatorPct}% creator`
                      : poolError || 'Ready'}
              </div>
            ) : null}

            {isGraduated && !isCpmmLive ? (
              <div className="space-y-4">
                <div className="border border-[#1c1917] bg-[#ece6d8] p-4">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#14532d]">
                    Graduated · 85 SOL Target Met
                  </p>
                  <p className="mt-1.5 font-display text-lg font-bold text-[#1c1917]">
                    {isLaunchLab
                      ? poolLoading
                        ? 'Checking Raydium CPMM pool…'
                        : 'Migrated to Raydium CPMM'
                      : 'Bonding curve complete'}
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#44403c]">
                    {isLaunchLab
                      ? 'The bonding curve closed at 85 SOL and moved to Raydium CPMM with LP permanently burned. If migration just finished, refresh in a moment or trade directly on Raydium.'
                      : 'All 793.1M curve tokens sold. In live mode, graduated coins stay tradable via Raydium CPMM with LP permanently burned.'}
                  </p>
                </div>
                {raydiumSwapUrl ? (
                  <a
                    href={raydiumSwapUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex h-11 w-full items-center justify-center gap-2 border border-[#1c1917] bg-[#1c1917] px-4 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#fbf9f4] hover:bg-[#292524]"
                  >
                    Open on Raydium <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ) : null}
                {effectiveHeldAmount > 0 ? (
                  <div className="flex items-baseline justify-between gap-2 border-t border-[#cfc7b4] pt-3 text-xs">
                    <span className="min-w-0 text-[#57534e]">Your balance</span>
                    <span className="dotted-leader" aria-hidden="true" />
                    <span className="shrink-0 text-right font-mono font-bold text-[#1c1917] tabular-nums">
                      {formatTokenAmount(effectiveHeldAmount)} ${token.ticker}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 border border-[#1c1917] divide-x divide-[#1c1917]">
                  <button
                    type="button"
                    onClick={() => {
                      setSide('buy');
                      setAmountStr('0.5');
                      setTradeMsg(null);
                    }}
                    className={`min-h-[42px] font-mono text-xs font-semibold uppercase tracking-[0.08em] transition-colors cursor-pointer ${
                      side === 'buy'
                        ? 'bg-[#14532d] text-[#fbf9f4]'
                        : 'bg-[#fbf9f4] text-[#44403c] hover:bg-[#ece6d8]'
                    }`}
                  >
                    Buy
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSide('sell');
                      setAmountStr(effectiveHeldAmount > 0 ? String(Math.floor(effectiveHeldAmount)) : '');
                      setTradeMsg(null);
                    }}
                    className={`min-h-[42px] font-mono text-xs font-semibold uppercase tracking-[0.08em] transition-colors cursor-pointer ${
                      side === 'sell'
                        ? 'bg-[#991b1b] text-[#fbf9f4]'
                        : 'bg-[#fbf9f4] text-[#44403c] hover:bg-[#ece6d8]'
                    }`}
                  >
                    Sell
                  </button>
                </div>

                <form onSubmit={handleTradeSubmit} className="mt-5 space-y-4">
                  <div>
                    <div className="flex items-baseline justify-between text-xs">
                      <label htmlFor="trade-amount" className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#44403c]">
                        {side === 'buy' ? 'Amount (SOL)' : `Amount ($${token.ticker})`}
                      </label>
                      <span className="font-mono text-[11px] text-[#57534e] tabular-nums">
                        {side === 'buy'
                          ? isLaunchLab
                            ? walletAddress && walletBalanceSol !== null
                              ? `Bal: ${formatSol(walletBalanceSol, 3)} SOL`
                              : 'Connect wallet'
                            : `Bal: ${formatSol(sandboxSolBalance, 2)} SOL`
                          : `Held: ${formatTokenAmount(effectiveHeldAmount)}`}
                      </span>
                    </div>
                    <input
                      id="trade-amount"
                      type="number"
                      step="any"
                      min="0"
                      value={amountStr}
                      onChange={(e) => setAmountStr(e.target.value)}
                      placeholder="0"
                      className="mt-1.5 h-12 w-full border border-[#1c1917] bg-[#f6f1e6] px-3.5 font-mono text-lg font-bold text-[#1c1917] tabular-nums focus:outline-none"
                    />

                    <div className="mt-2 grid grid-cols-4 gap-1.5">
                      {side === 'buy'
                        ? ['0.1', '0.5', '1', '5'].map((val) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() => setAmountStr(val)}
                              className="h-9 border border-[#cfc7b4] bg-[#fbf9f4] font-mono text-xs font-medium text-[#1c1917] hover:border-[#1c1917] hover:bg-[#ece6d8] cursor-pointer"
                            >
                              {val}
                            </button>
                          ))
                        : [0.25, 0.5, 0.75, 1].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() =>
                                setAmountStr(effectiveHeldAmount > 0 ? String(Math.floor(effectiveHeldAmount * pct)) : '0')
                              }
                              className="h-9 border border-[#cfc7b4] bg-[#fbf9f4] font-mono text-xs font-medium text-[#1c1917] hover:border-[#1c1917] hover:bg-[#ece6d8] cursor-pointer"
                            >
                              {pct === 1 ? 'Max' : `${pct * 100}%`}
                            </button>
                          ))}
                    </div>
                  </div>

                  {isCpmmLive && cpmmQuote ? (
                    <div className="space-y-2 border-y border-[#cfc7b4] py-3 text-xs">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#57534e]">Raydium CPMM fee ({effectiveFeePct}%)</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono text-[#1c1917] tabular-nums">
                          {formatSol(cpmmQuote.feeSol, 5)} SOL
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 border-t border-[#cfc7b4] pt-2">
                        <span className="min-w-0 font-semibold text-[#1c1917]">You receive (est.)</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono font-bold text-[#1c1917] tabular-nums">
                          {side === 'buy'
                            ? `${formatTokenAmount(cpmmQuote.tokenAmount)} $${token.ticker}`
                            : `${formatSol(cpmmQuote.netSolAmount, 4)} SOL`}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#57534e]">Price impact / slippage</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono text-[#44403c] tabular-nums">
                          {cpmmQuote.priceImpactPct.toFixed(2)}% / 2.5%
                        </span>
                      </div>
                    </div>
                  ) : null}

                  {isLaunchLab && !isCpmmLive && llQuote ? (
                    <div className="space-y-2 border-y border-[#cfc7b4] py-3 text-xs">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#57534e]">Raydium protocol ({effectiveProtocolPct}%)</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono text-[#1c1917] tabular-nums">
                          {formatSol(Number(llQuote.protocolFeeLamports) / 1e9, 5)} SOL
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#57534e]">Platform fee ({effectivePlatformPct}%)</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono font-semibold text-[#14532d] tabular-nums">
                          {formatSol(Number(llQuote.platformFeeLamports) / 1e9, 5)} SOL
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#78350f]">Creator reward ({effectiveCreatorPct}%)</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono font-semibold text-[#78350f] tabular-nums">
                          {formatSol(Number(llQuote.creatorFeeLamports) / 1e9, 5)} SOL
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 border-t border-[#cfc7b4] pt-2">
                        <span className="min-w-0 font-semibold text-[#1c1917]">You receive (est.)</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono font-bold text-[#1c1917] tabular-nums">
                          {side === 'buy'
                            ? `${formatTokenAmount(llQuote.tokenAmount)} $${token.ticker}`
                            : `${formatSol(llQuote.netSolAmount, 4)} SOL`}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#57534e]">Price impact / slippage</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono text-[#44403c] tabular-nums">
                          {llQuote.priceImpactPct.toFixed(2)}% / 2.5%
                        </span>
                      </div>
                    </div>
                  ) : null}

                  {!isLaunchLab && sandboxQuote ? (
                    <div className="space-y-2 border-y border-[#cfc7b4] py-3 text-xs">
                      {side === 'sell' ? (
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0 text-[#57534e]">Gross sell value</span>
                          <span className="dotted-leader" aria-hidden="true" />
                          <span className="shrink-0 text-right font-mono text-[#1c1917] tabular-nums">
                            {formatSol(sandboxQuote.grossSolAmount, 4)} SOL
                          </span>
                        </div>
                      ) : null}
                      {side === 'buy' && sandboxQuote.refundSol > 0.0001 ? (
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0 font-medium text-[#14532d]">Refunded (past cap)</span>
                          <span className="dotted-leader" aria-hidden="true" />
                          <span className="shrink-0 text-right font-mono font-semibold text-[#14532d] tabular-nums">
                            +{formatSol(sandboxQuote.refundSol, 4)} SOL
                          </span>
                        </div>
                      ) : null}
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#57534e]">Platform fee ({feeSplit.platformPct}%)</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono font-semibold text-[#14532d] tabular-nums">
                          {formatSol(quoteSplit?.platformSol ?? 0, 4)} SOL
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#78350f]">Creator reward ({feeSplit.creatorPct}%)</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono font-semibold text-[#78350f] tabular-nums">
                          {formatSol(quoteSplit?.creatorSol ?? 0, 4)} SOL
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 border-t border-[#cfc7b4] pt-2">
                        <span className="min-w-0 font-semibold text-[#1c1917]">You receive</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono font-bold text-[#1c1917] tabular-nums">
                          {side === 'buy'
                            ? `${formatTokenAmount(sandboxQuote.tokenAmount)} $${token.ticker}`
                            : `${formatSol(sandboxQuote.netSolAmount, 4)} SOL`}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#57534e]">Price impact</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono text-[#44403c] tabular-nums">
                          {sandboxQuote.priceImpactPct.toFixed(2)}%
                        </span>
                      </div>
                    </div>
                  ) : null}

                  {tradeMsg ? (
                    <div
                      className={`border px-3 py-2 text-xs font-medium ${
                        tradeMsg.kind === 'ok'
                          ? 'border-[#14532d] bg-[#e9f0ea] text-[#14532d]'
                          : 'border-[#991b1b] bg-[#f9ecea] text-[#991b1b]'
                      }`}
                    >
                      <p>{tradeMsg.text}</p>
                      {tradeMsg.txUrl ? (
                        <a
                          href={tradeMsg.txUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-flex items-center gap-1 font-mono underline"
                        >
                          View Solana tx <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null}
                    </div>
                  ) : null}

                  <button
                    type="submit"
                    disabled={trading || (isLaunchLab && poolLoading)}
                    className={`flex h-12 w-full items-center justify-center border font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#fbf9f4] transition-colors disabled:opacity-60 cursor-pointer ${
                      side === 'buy'
                        ? 'border-[#14532d] bg-[#14532d] hover:bg-[#166534]'
                        : 'border-[#991b1b] bg-[#991b1b] hover:bg-[#7f1d1d]'
                    }`}
                  >
                    {!currentUserId
                      ? 'Sign in to trade'
                      : isLaunchLab && !walletAddress
                        ? 'Connect wallet to swap'
                        : trading
                          ? isLaunchLab
                            ? 'Confirm in wallet…'
                            : 'Confirming…'
                          : side === 'buy'
                            ? `${isLaunchLab ? 'Swap Buy' : 'Buy'} $${token.ticker}`
                            : `${isLaunchLab ? 'Swap Sell' : 'Sell'} $${token.ticker}`}
                  </button>

                  {raydiumSwapUrl && isGraduated ? (
                    <a
                      href={raydiumSwapUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex h-10 w-full items-center justify-center gap-1.5 border border-[#1c1917] bg-[#fbf9f4] px-4 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#1c1917] hover:bg-[#ece6d8]"
                    >
                      Open on Raydium <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ) : null}

                  <p className="text-center font-sans text-xs italic leading-relaxed text-[#57534e]">
                    {isCpmmLive
                      ? `Swaps execute directly on Raydium CPMM (${token.network}). Standard Solana gas + pool fee only.`
                      : isLaunchLab
                        ? `Executed directly on Raydium LaunchLab (${token.network}). ${effectiveFeePct}% total fee includes Raydium’s 0.25% protocol fee.`
                        : `${feeSplit.totalPct}% total fee: ${feeSplit.platformPct}% platform + ${feeSplit.creatorPct}% creator reward to ${token.creatorName}.`}
                  </p>
                </form>
              </>
            )}
          </div>

          {isOnChainCreator && onClaimCreatorFees ? (
            <div className="border border-[#78350f] bg-[#f3ead6] p-4 space-y-2.5">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78350f]">
                Creator Fee Vault
              </p>
              <p className="text-xs leading-relaxed text-[#44403c]">
                Your connected wallet launched this LaunchLab pool. Withdraw accrued creator rewards directly on-chain.
              </p>
              <button
                type="button"
                onClick={handleClaimCreator}
                disabled={claimingCreator}
                className="flex h-10 w-full items-center justify-center border border-[#78350f] bg-[#78350f] font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#fbf9f4] hover:bg-[#92400e] disabled:opacity-60 cursor-pointer"
              >
                {claimingCreator ? 'Claiming…' : 'Claim Creator Fees'}
              </button>
              {creatorClaimMsg ? (
                <div className={`text-xs ${creatorClaimMsg.kind === 'ok' ? 'text-[#14532d]' : 'text-[#991b1b]'}`}>
                  <p>{creatorClaimMsg.text}</p>
                  {creatorClaimMsg.url ? (
                    <a href={creatorClaimMsg.url} target="_blank" rel="noreferrer" className="font-mono underline">
                      View tx
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
