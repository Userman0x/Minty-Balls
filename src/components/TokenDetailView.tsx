import { ArrowLeft, Check, CheckCircle2, Copy, ExternalLink, RefreshCw, Share2, Star, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { parseBroadsheetMeta } from '../lib/textUtils';
import {
  fetchCpmmPoolSnapshot,
  getRaydiumSwapUrl,
  quoteCpmmSwapBaseIn,
  type CpmmQuote,
  type LiveCpmmPoolSnapshot,
} from '../lib/raydiumCpmm';
import {
  fetchLaunchLabCreatorVaultBalanceSol,
  fetchLaunchLabPoolSnapshot,
  fetchUserSplTokenBalance,
  quoteLaunchLabBuyExactIn,
  quoteLaunchLabSellExactIn,
  type LaunchLabQuote,
  type LiveLaunchLabPoolSnapshot,
} from '../lib/raydiumLaunchLab';
import { getLastClaimReceipt, recordClaimReceipt, type ClaimReceipt } from '../lib/claimLedger';
import {
  getExplorerTxUrl,
  getSolscanAccountUrl,
  getSolscanTokenUrl,
  getSolscanTxUrl,
  shortenAddress,
} from '../lib/solana';
import { loadWatchlist, toggleWatchlistId } from '../lib/watchlist';
import type { CommentRecord, LaunchpadConfig, SolanaNetwork, TokenRecord, TradeRecord } from '../types';
import { VALIDATION_LIMITS } from '../types';
import { TokenImage } from './TokenImage';
import { TokenPriceChart } from './TokenPriceChart';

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
  const recentTrades = useMemo(() => trades.slice(0, 10), [trades]);

  // Live Raydium LaunchLab & post-graduation CPMM on-chain state
  const [poolSnapshot, setPoolSnapshot] = useState<LiveLaunchLabPoolSnapshot | null>(null);
  const [cpmmSnapshot, setCpmmSnapshot] = useState<LiveCpmmPoolSnapshot | null>(null);
  const [poolLoading, setPoolLoading] = useState(false);
  const [poolError, setPoolError] = useState('');
  const [splBalance, setSplBalance] = useState<number>(0);
  const [claimingCreator, setClaimingCreator] = useState(false);
  const [creatorClaimMsg, setCreatorClaimMsg] = useState<{ kind: 'ok' | 'err'; text: string; url?: string } | null>(null);
  const [creatorVaultSol, setCreatorVaultSol] = useState<number | null>(null);
  const [creatorVaultLoading, setCreatorVaultLoading] = useState(false);
  const [creatorReceipt, setCreatorReceipt] = useState<ClaimReceipt | null>(null);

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

  const refreshCreatorVault = useCallback(async () => {
    if (!isOnChainCreator || !walletAddress) {
      setCreatorVaultSol(null);
      setCreatorReceipt(null);
      return;
    }
    setCreatorVaultLoading(true);
    try {
      const bal = await fetchLaunchLabCreatorVaultBalanceSol(walletAddress, solNet);
      setCreatorVaultSol(bal);
      setCreatorReceipt(getLastClaimReceipt('creator', solNet, walletAddress));
    } finally {
      setCreatorVaultLoading(false);
    }
  }, [isOnChainCreator, walletAddress, solNet]);

  useEffect(() => {
    refreshCreatorVault();
  }, [refreshCreatorVault]);

  const hasCreatorClaimable = creatorVaultSol !== null && creatorVaultSol > 0.000001;
  const creatorVaultEmpty = creatorVaultSol !== null && !hasCreatorClaimable;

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

  const handleCopyMint = () => {
    const value = token.mintAddress || token.id;
    if (!value) return;
    navigator.clipboard?.writeText(value);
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
    if (!onClaimCreatorFees || !walletAddress) return;
    setCreatorClaimMsg(null);
    setClaimingCreator(true);
    const amountBefore = creatorVaultSol ?? 0;
    try {
      const res = await onClaimCreatorFees(solNet);
      const receipt: ClaimReceipt = {
        kind: 'creator',
        network: solNet,
        address: walletAddress,
        amountSol: amountBefore,
        signature: res.signature,
        claimedAtMs: Date.now(),
      };
      recordClaimReceipt(receipt);
      setCreatorReceipt(receipt);
      setCreatorVaultSol(0);
      setCreatorClaimMsg({
        kind: 'ok',
        text:
          amountBefore > 0.000001
            ? `Claimed ${formatSol(amountBefore, 4)} SOL to your wallet.`
            : 'Creator fee vault withdrawn to your wallet.',
        url: getSolscanTxUrl(res.signature, solNet),
      });
      void refreshCreatorVault();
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
    <div className="@container mx-auto max-w-7xl px-4 pb-10 pt-6 sm:px-6 sm:pb-12 sm:pt-7 lg:px-7">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b8cabd] pb-2.5">
        <button
          type="button"
          onClick={onBack}
          className="letterpress-btn inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.09em] text-[#53635b] hover:text-[#121b17] cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Front Page
        </button>
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#53635b]">
          Page Four · Back Page
        </p>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-6 @4xl:grid-cols-12 @4xl:items-start @4xl:gap-8">
        {/* Main Column — token info comes first on the back page */}
        <div className="order-1 space-y-5 @4xl:col-span-8 @4xl:space-y-6">
          {/* Broadsheet Feature Header */}
          <div className="oxford-rule-bottom flex flex-col gap-5 pb-6 sm:flex-row sm:items-start">
            <div className="editorial-plate shrink-0 self-start p-[4px]">
              <TokenImage
                src={token.imageUrl}
                alt={`${token.name} engraving`}
                ticker={token.ticker}
                fit="contain"
                className="h-24 w-24 sm:h-28 sm:w-28"
              />
            </div>
            <div className="min-w-0 flex-1">
              {(() => {
                const meta = parseBroadsheetMeta(token.description || 'Published on Minty.News.');
                const dispatchCategory = meta.genre;
                const bodyDesc = meta.body || 'Published on Minty.News.';
                return (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7f1d1d]">
                        Special Edition Dispatch{dispatchCategory ? ` · ${dispatchCategory}` : ''}
                      </p>
                      {meta.isParody ? (
                        <span className="border border-[#7f1d1d] bg-[#f9ecea] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-[0.12em] text-[#7f1d1d]">
                          Parody
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-baseline gap-2.5">
                      <h1 className="font-display text-3xl font-bold tracking-tight text-[#121b17] sm:text-4xl">
                        {token.name}
                      </h1>
                      <span className="font-serif text-base italic text-[#53635b]">
                        (<span className="not-italic font-mono text-sm font-semibold text-[#121b17]">${token.ticker}</span>)
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] uppercase tracking-[0.05em] text-[#4d5e55]">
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
                    <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-[#36453e]">
                      {bodyDesc}
                    </p>
                    {meta.sourceHeadline ? (
                      <p className="mt-2 max-w-2xl font-serif text-[13px] italic leading-relaxed text-[#53635b]">
                        <span className="mr-1.5 not-italic font-mono text-[10px] font-semibold uppercase tracking-[0.09em] text-[#7f1d1d]">
                          Headline
                        </span>
                        “{meta.sourceHeadline}”
                      </p>
                    ) : null}
                  </>
                );
              })()}

              <div className="clear-both mt-3.5 flex flex-wrap items-center gap-4 font-mono text-xs">
                <button
                  type="button"
                  onClick={handleCopyMint}
                  title={token.mintAddress ? 'Copy contract address' : 'Copy issue ID'}
                  className="inline-flex items-center gap-1.5 text-[#4d5e55] underline decoration-[#b8cabd] underline-offset-4 hover:text-[#16211c] hover:decoration-[#16211c] cursor-pointer"
                >
                  {copiedMint ? <Check className="h-3.5 w-3.5 text-[#145a42]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedMint
                    ? 'Copied CA'
                    : token.mintAddress
                      ? shortenAddress(token.mintAddress, 6)
                      : `CA: ${shortenAddress(token.id, 5)}`}
                </button>
                <button
                  type="button"
                  onClick={handleShare}
                  className="inline-flex items-center gap-1 text-[#4d5e55] hover:text-[#16211c] cursor-pointer"
                >
                  {copiedShare ? <Check className="h-3.5 w-3.5 text-[#145a42]" /> : <Share2 className="h-3.5 w-3.5" />}
                  {copiedShare ? 'Link copied' : 'Share'}
                </button>
                <button
                  type="button"
                  onClick={handleToggleSave}
                  className="inline-flex items-center gap-1 text-[#4d5e55] hover:text-[#92400e] cursor-pointer"
                >
                  <Star className={`h-3.5 w-3.5 ${savedIds.includes(token.id) ? 'fill-[#b45309] text-[#b45309]' : ''}`} />
                  {savedIds.includes(token.id) ? 'Saved' : 'Save'}
                </button>
                {isRealSolana ? (
                  <a
                    href={getSolscanTokenUrl(token.mintAddress, token.network as 'devnet' | 'mainnet-beta')}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#145a42] hover:underline"
                  >
                    Solscan <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {isRealSolana && raydiumSwapUrl ? (
                  <a
                    href={raydiumSwapUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#145a42] hover:underline"
                  >
                    Raydium <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {isLaunchLab && token.poolId ? (
                  <a
                    href={getSolscanAccountUrl(token.poolId, solNet)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#4d5e55] hover:text-[#16211c] hover:underline"
                  >
                    Pool <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {token.txSignature && isRealSolana ? (
                  <a
                    href={getSolscanTxUrl(token.txSignature, token.network as 'devnet' | 'mainnet-beta')}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#4d5e55] hover:text-[#16211c] hover:underline"
                  >
                    Launch tx <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {token.websiteUrl ? (
                  <a
                    href={token.websiteUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#145a42] hover:underline"
                  >
                    Source article <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {token.twitterUrl ? (
                  <a
                    href={token.twitterUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#4d5e55] hover:text-[#16211c] hover:underline"
                  >
                    X / Twitter
                  </a>
                ) : null}
              </div>
            </div>
          </div>

          {/* 4-Metric End-User Strip */}
          <div className="rule-double-y grid grid-cols-2 divide-[#c2d2c6] sm:grid-cols-4 sm:divide-x">
            <div className="py-3 pr-3 sm:px-3 first:sm:pl-0">
              <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#4d5e55]">Price</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#16211c] tabular-nums">
                {formatPriceSol(effectivePriceSol)}
              </p>
            </div>
            <div className="border-l border-[#c2d2c6] py-3 pl-3 sm:px-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#4d5e55]">Market Cap</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#16211c] tabular-nums">
                {formatUsdFromSol(effectiveMcapSol)}
              </p>
            </div>
            <div className="border-t border-[#c2d2c6] py-3 pr-3 sm:border-t-0 sm:px-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#145a42]">Bonded</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#145a42] tabular-nums">
                {isGraduated ? '100%' : `${progressPct.toFixed(1)}%`}
              </p>
            </div>
            <div className="border-l border-t border-[#c2d2c6] py-3 pl-3 sm:border-t-0 sm:px-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#4d5e55]">Volume</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#16211c] tabular-nums">
                {formatSol(token.totalVolumeSol, 2)} SOL
              </p>
            </div>
          </div>

          {/* Chart */}
          <TokenPriceChart
            ticker={token.ticker}
            priceHistory={token.priceHistory}
            trades={trades}
            createdAtMs={token.createdAtMs}
            currentPriceSol={effectivePriceSol}
            currentMcapSol={effectiveMcapSol}
            effectiveRealSol={effectiveRealSol}
            tradeCount={token.tradeCount}
          />

          {/* Pump.fun Circulating Supply & Reserves */}
          <div className="border border-[#c2d2c6] bg-[#f5faf6] p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#c2d2c6] pb-3">
              <h2 className="font-display text-lg font-bold text-[#16211c]">
                Circulating Supply &amp; Reserves
              </h2>
              <span className="font-mono text-xs text-[#4d5e55] tabular-nums">
                {formatTokenAmount(TOTAL_SUPPLY)} total · {TOKEN_DECIMALS} decimals
              </span>
            </div>

            <div className="mt-4 flex h-3 w-full overflow-hidden border border-[#16211c] bg-[#dfeae2]">
              <div
                className="h-full bg-[#145a42]"
                style={{ width: `${(curveStats.curveSold / TOTAL_SUPPLY) * 100}%` }}
                title="Sold on bonding curve"
              />
              <div
                className="h-full bg-[#c2d2c6]"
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
                <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.06em] text-[#4d5e55]">
                  <span className="inline-block h-2 w-2 bg-[#145a42]" aria-hidden="true" />
                  Sold on Curve
                </p>
                <p className="mt-1 font-mono text-sm font-bold text-[#16211c] tabular-nums">
                  {formatTokenAmount(curveStats.curveSold)}
                </p>
                <p className="font-mono text-[10px] text-[#4d5e55] tabular-nums">
                  {((curveStats.curveSold / TOTAL_SUPPLY) * 100).toFixed(2)}% of total
                </p>
              </div>
              <div>
                <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.06em] text-[#4d5e55]">
                  <span className="inline-block h-2 w-2 border border-[#16211c] bg-[#c2d2c6]" aria-hidden="true" />
                  Curve Left
                </p>
                <p className="mt-1 font-mono text-sm font-bold text-[#16211c] tabular-nums">
                  {formatTokenAmount(curveStats.curveRemaining)}
                </p>
                <p className="font-mono text-[10px] text-[#4d5e55] tabular-nums">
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
                <p className="font-mono text-[10px] text-[#4d5e55] tabular-nums">
                  20.69% burned on grad
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#4d5e55]">
                  Creator Reward
                </p>
                <p className="mt-1 font-mono text-sm font-bold text-[#78350f] tabular-nums">
                  {feeSplit.creatorPct}% / trade
                </p>
                <p className="truncate font-sans text-[11px] italic text-[#4d5e55]" title={token.creatorName}>
                  to {token.creatorName}
                </p>
              </div>
            </div>

            <div className="mt-4 border-t border-[#c2d2c6] bg-[#dfeae2]/55 px-3.5 py-2.5 text-xs leading-relaxed text-[#36453e]">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#145a42]">
                LP Locked · Same Mechanism as pump.fun
              </span>{' '}
              — While bonding, liquidity stays inside {isLaunchLab ? 'Raydium LaunchLab’s audited program vaults' : 'the bonding-curve reserve'} and cannot be withdrawn. At 85 SOL, it migrates automatically to Raydium CPMM with <strong>100% of LP tokens permanently burned</strong> on custom platform launches (note: tokens bought by the creator at launch are held normally, unvested).
            </div>
          </div>

          {/* Trades / Reader Letters Tabs */}
          <div className="border border-[#c2d2c6] bg-[#f5faf6] p-5">
            <div className="flex items-center gap-6 border-b border-[#16211c] pb-3">
              <button
                type="button"
                onClick={() => setTab('trades')}
                className={`border-b-2 pb-1 font-mono text-xs font-semibold uppercase tracking-[0.08em] transition-colors cursor-pointer ${
                  tab === 'trades'
                    ? 'border-[#16211c] text-[#16211c]'
                    : 'border-transparent text-[#4d5e55] hover:text-[#16211c]'
                }`}
              >
                Trades ({recentTrades.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('comments')}
                className={`border-b-2 pb-1 font-mono text-xs font-semibold uppercase tracking-[0.08em] transition-colors cursor-pointer ${
                  tab === 'comments'
                    ? 'border-[#16211c] text-[#16211c]'
                    : 'border-transparent text-[#4d5e55] hover:text-[#16211c]'
                }`}
              >
                Comments ({comments.length})
              </button>
            </div>

            {tab === 'trades' ? (
              recentTrades.length === 0 ? (
                <p className="py-8 text-center text-sm italic text-[#4d5e55]">No trades recorded yet. Place the first order in the Order Ticket.</p>
              ) : (
                <div className="mt-3 overflow-x-hidden sm:overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#c2d2c6] bg-[#dfeae2]/60 font-mono text-[10px] uppercase tracking-[0.08em] text-[#36453e]">
                        <th className="py-2 pl-2 pr-2 sm:pr-3">Side</th>
                        <th className="py-2 pr-2 text-right sm:pr-3">SOL</th>
                        <th className="py-2 pr-2 text-right sm:pr-3">${token.ticker}</th>
                        <th className="hidden py-2 pr-3 sm:table-cell">Trader</th>
                        <th className="py-2 pr-2 text-right">When</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#c2d2c6]">
                      {recentTrades.map((tr) => {
                        return (
                          <tr key={tr.id} className="even:bg-[#dfeae2]/30 hover:bg-[#dfeae2]/60">
                            <td
                              className={`py-2.5 pl-2 pr-2 font-mono text-[11px] font-semibold uppercase sm:pr-3 ${
                                tr.side === 'buy' ? 'text-[#145a42]' : 'text-[#991b1b]'
                              }`}
                            >
                              {tr.side === 'buy' ? 'Buy' : 'Sell'}
                            </td>
                            <td className="py-2.5 pr-2 text-right font-mono text-xs text-[#16211c] tabular-nums sm:pr-3">
                              {formatSol(tr.solAmount, 3)}
                            </td>
                            <td className="py-2.5 pr-2 text-right font-mono text-xs text-[#36453e] tabular-nums sm:pr-3">
                              {formatTokenAmount(tr.tokenAmount)}
                            </td>
                            <td className="hidden py-2.5 pr-3 font-medium text-[#16211c] sm:table-cell">{tr.traderName}</td>
                            <td className="py-2.5 pr-2 text-right font-mono text-[11px] text-[#4d5e55] whitespace-nowrap">
                              {formatRelativeTime(tr.createdAtMs)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {trades.length > 10 && (
                    <p className="mt-2 text-right font-mono text-[10px] uppercase tracking-[0.08em] text-[#53635b]">
                      Showing last 10 trades
                    </p>
                  )}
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
                    className="h-11 flex-1 border border-[#c2d2c6] bg-[#eef5f0] px-3 text-base text-[#16211c] placeholder:text-[#53635b] focus:border-[#16211c] focus:outline-none sm:text-sm"
                  />
                  <button
                    type="submit"
                    disabled={postingComment}
                    className="h-11 shrink-0 border border-[#16211c] bg-[#16211c] px-5 font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#f5faf6] hover:bg-[#203029] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                  >
                    {currentUserId ? (postingComment ? 'Posting…' : 'Post') : 'Sign in'}
                  </button>
                </form>

                {comments.length === 0 ? (
                  <p className="py-6 text-center text-sm italic text-[#4d5e55]">No reader letters yet. Start the thread.</p>
                ) : (
                  <ul className="divide-y divide-[#c2d2c6]">
                    {comments.map((c) => {
                      const canDelete = isAdmin || (currentUserId && c.authorId === currentUserId);
                      return (
                        <li key={c.id} className="py-3.5">
                          <div className="flex items-center justify-between gap-2 text-xs text-[#4d5e55]">
                            <span>
                              <strong className="font-display font-bold text-[#16211c]">{c.authorName}</strong>{' '}
                              <span className="italic">· {formatRelativeTime(c.createdAtMs)}</span>
                            </span>
                            {canDelete ? (
                              <button
                                type="button"
                                onClick={() => onDeleteComment(c.id)}
                                aria-label="Delete comment"
                                className="text-[#53635b] hover:text-[#991b1b] cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                          </div>
                          <p className="mt-1.5 text-sm leading-relaxed text-[#16211c]">{c.text}</p>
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
        <aside className="order-2 @4xl:sticky @4xl:top-24 @4xl:col-span-4 space-y-4">
          <div className="border-2 border-[#16211c] bg-[#f5faf6] p-5">
            <div className="mb-4 flex items-baseline justify-between gap-2 border-b border-[#16211c] pb-2">
              <h2 className="font-display text-xl font-bold text-[#16211c]">Order Ticket</h2>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase text-[#145a42]">
                  {effectiveFeePct}% fee
                </span>
                {isLaunchLab ? (
                  <button
                    type="button"
                    onClick={refreshOnChainState}
                    disabled={poolLoading}
                    aria-label="Refresh on-chain pool"
                    className="text-[#4d5e55] hover:text-[#16211c] cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${poolLoading ? 'animate-spin' : ''}`} />
                  </button>
                ) : null}
              </div>
            </div>

            {isLaunchLab ? (
              <div className="mb-4 border border-[#c2d2c6] bg-[#dfeae2]/60 px-3 py-2 font-mono text-[10px] leading-relaxed text-[#36453e]">
                <span className="font-semibold text-[#145a42]">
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
                <div className="border border-[#16211c] bg-[#dfeae2] p-4">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#145a42]">
                    Graduated · 85 SOL Target Met
                  </p>
                  <p className="mt-1.5 font-display text-lg font-bold text-[#16211c]">
                    {isLaunchLab
                      ? poolLoading
                        ? 'Checking Raydium CPMM pool…'
                        : 'Migrated to Raydium CPMM'
                      : 'Bonding curve complete'}
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#36453e]">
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
                    className="flex h-11 w-full items-center justify-center gap-2 border border-[#16211c] bg-[#16211c] px-4 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#f5faf6] hover:bg-[#203029]"
                  >
                    Open on Raydium <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                ) : null}
                {effectiveHeldAmount > 0 ? (
                  <div className="flex items-baseline justify-between gap-2 border-t border-[#c2d2c6] pt-3 text-xs">
                    <span className="min-w-0 text-[#4d5e55]">Your balance</span>
                    <span className="dotted-leader" aria-hidden="true" />
                    <span className="shrink-0 text-right font-mono font-bold text-[#16211c] tabular-nums">
                      {formatTokenAmount(effectiveHeldAmount)} ${token.ticker}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 border border-[#16211c] divide-x divide-[#16211c]">
                  <button
                    type="button"
                    onClick={() => {
                      setSide('buy');
                      setAmountStr('0.5');
                      setTradeMsg(null);
                    }}
                    className={`min-h-[42px] font-mono text-xs font-semibold uppercase tracking-[0.08em] transition-colors cursor-pointer ${
                      side === 'buy'
                        ? 'bg-[#145a42] text-[#f5faf6]'
                        : 'bg-[#f5faf6] text-[#36453e] hover:bg-[#dfeae2]'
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
                        ? 'bg-[#991b1b] text-[#f5faf6]'
                        : 'bg-[#f5faf6] text-[#36453e] hover:bg-[#dfeae2]'
                    }`}
                  >
                    Sell
                  </button>
                </div>

                <form onSubmit={handleTradeSubmit} className="mt-5 space-y-4">
                  <div>
                    <div className="flex items-baseline justify-between text-xs">
                      <label htmlFor="trade-amount" className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#36453e]">
                        {side === 'buy' ? 'Amount (SOL)' : `Amount ($${token.ticker})`}
                      </label>
                      <span className="font-mono text-[11px] text-[#4d5e55] tabular-nums">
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
                      className="mt-1.5 h-12 w-full border border-[#16211c] bg-[#eef5f0] px-3.5 font-mono text-lg font-bold text-[#16211c] tabular-nums focus:outline-none"
                    />

                    <div className="mt-2 grid grid-cols-4 gap-1.5">
                      {side === 'buy'
                        ? ['0.1', '0.5', '1', '5'].map((val) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() => setAmountStr(val)}
                              className="h-9 border border-[#c2d2c6] bg-[#f5faf6] font-mono text-xs font-medium text-[#16211c] hover:border-[#16211c] hover:bg-[#dfeae2] cursor-pointer"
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
                              className="h-9 border border-[#c2d2c6] bg-[#f5faf6] font-mono text-xs font-medium text-[#16211c] hover:border-[#16211c] hover:bg-[#dfeae2] cursor-pointer"
                            >
                              {pct === 1 ? 'Max' : `${pct * 100}%`}
                            </button>
                          ))}
                    </div>
                  </div>

                  {isCpmmLive && cpmmQuote ? (
                    <div className="space-y-2 border-y border-[#c2d2c6] py-3 text-xs">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#4d5e55]">Raydium CPMM fee ({effectiveFeePct}%)</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono text-[#16211c] tabular-nums">
                          {formatSol(cpmmQuote.feeSol, 5)} SOL
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2 border-t border-[#c2d2c6] pt-2">
                        <span className="min-w-0 font-semibold text-[#16211c]">You receive (est.)</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono font-bold text-[#16211c] tabular-nums">
                          {side === 'buy'
                            ? `${formatTokenAmount(cpmmQuote.tokenAmount)} $${token.ticker}`
                            : `${formatSol(cpmmQuote.netSolAmount, 4)} SOL`}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#4d5e55]">Price impact / slippage</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono text-[#36453e] tabular-nums">
                          {cpmmQuote.priceImpactPct.toFixed(2)}% / 2.5%
                        </span>
                      </div>
                    </div>
                  ) : null}

                  {isLaunchLab && !isCpmmLive && llQuote ? (
                    <div className="space-y-2 border-y border-[#c2d2c6] py-3 text-xs">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#4d5e55]">Raydium protocol ({effectiveProtocolPct}%)</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono text-[#16211c] tabular-nums">
                          {formatSol(Number(llQuote.protocolFeeLamports) / 1e9, 5)} SOL
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#4d5e55]">Platform fee ({effectivePlatformPct}%)</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono font-semibold text-[#145a42] tabular-nums">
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
                      <div className="flex items-baseline justify-between gap-2 border-t border-[#c2d2c6] pt-2">
                        <span className="min-w-0 font-semibold text-[#16211c]">You receive (est.)</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono font-bold text-[#16211c] tabular-nums">
                          {side === 'buy'
                            ? `${formatTokenAmount(llQuote.tokenAmount)} $${token.ticker}`
                            : `${formatSol(llQuote.netSolAmount, 4)} SOL`}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#4d5e55]">Price impact / slippage</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono text-[#36453e] tabular-nums">
                          {llQuote.priceImpactPct.toFixed(2)}% / 2.5%
                        </span>
                      </div>
                    </div>
                  ) : null}

                  {!isLaunchLab && sandboxQuote ? (
                    <div className="space-y-2 border-y border-[#c2d2c6] py-3 text-xs">
                      {side === 'sell' ? (
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0 text-[#4d5e55]">Gross sell value</span>
                          <span className="dotted-leader" aria-hidden="true" />
                          <span className="shrink-0 text-right font-mono text-[#16211c] tabular-nums">
                            {formatSol(sandboxQuote.grossSolAmount, 4)} SOL
                          </span>
                        </div>
                      ) : null}
                      {side === 'buy' && sandboxQuote.refundSol > 0.0001 ? (
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0 font-medium text-[#145a42]">Refunded (past cap)</span>
                          <span className="dotted-leader" aria-hidden="true" />
                          <span className="shrink-0 text-right font-mono font-semibold text-[#145a42] tabular-nums">
                            +{formatSol(sandboxQuote.refundSol, 4)} SOL
                          </span>
                        </div>
                      ) : null}
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#4d5e55]">Platform fee ({feeSplit.platformPct}%)</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono font-semibold text-[#145a42] tabular-nums">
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
                      <div className="flex items-baseline justify-between gap-2 border-t border-[#c2d2c6] pt-2">
                        <span className="min-w-0 font-semibold text-[#16211c]">You receive</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono font-bold text-[#16211c] tabular-nums">
                          {side === 'buy'
                            ? `${formatTokenAmount(sandboxQuote.tokenAmount)} $${token.ticker}`
                            : `${formatSol(sandboxQuote.netSolAmount, 4)} SOL`}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 text-[#4d5e55]">Price impact</span>
                        <span className="dotted-leader" aria-hidden="true" />
                        <span className="shrink-0 text-right font-mono text-[#36453e] tabular-nums">
                          {sandboxQuote.priceImpactPct.toFixed(2)}%
                        </span>
                      </div>
                    </div>
                  ) : null}

                  {tradeMsg ? (
                    <div
                      className={`border px-3 py-2 text-xs font-medium ${
                        tradeMsg.kind === 'ok'
                          ? 'border-[#145a42] bg-[#d7eae0] text-[#145a42]'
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
                    className={`flex h-12 w-full items-center justify-center border font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#f5faf6] transition-colors disabled:opacity-60 cursor-pointer ${
                      side === 'buy'
                        ? 'border-[#145a42] bg-[#145a42] hover:bg-[#187153]'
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
                      className="flex h-10 w-full items-center justify-center gap-1.5 border border-[#16211c] bg-[#f5faf6] px-4 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#16211c] hover:bg-[#dfeae2]"
                    >
                      Open on Raydium <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ) : null}

                  <p className="text-center font-sans text-xs italic leading-relaxed text-[#4d5e55]">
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
            <div className="border border-[#78350f] bg-[#e3ede6] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#78350f]">
                  Creator Fee Vault
                </p>
                <button
                  type="button"
                  onClick={refreshCreatorVault}
                  disabled={creatorVaultLoading}
                  aria-label="Refresh creator fee vault"
                  className="text-[#4d5e55] hover:text-[#16211c] cursor-pointer"
                >
                  <RefreshCw className={`h-3 w-3 ${creatorVaultLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <div className="flex items-baseline justify-between gap-2 border-y border-[#c2d2c6] py-2 font-mono text-xs tabular-nums">
                <span className="text-[#4d5e55]">Claimable</span>
                <span className="font-bold text-[#16211c]">
                  {creatorVaultSol === null ? '…' : `${formatSol(creatorVaultSol, 4)} SOL`}
                </span>
              </div>
              {hasCreatorClaimable ? (
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#78350f]">
                  Unclaimed rewards ready
                </p>
              ) : creatorVaultEmpty && creatorReceipt ? (
                <p className="flex flex-wrap items-center gap-1 font-mono text-[10px] text-[#145a42]">
                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                  <span>
                    Claimed{' '}
                    {creatorReceipt.amountSol > 0.000001
                      ? `${formatSol(creatorReceipt.amountSol, 4)} SOL · `
                      : ''}
                    {formatRelativeTime(creatorReceipt.claimedAtMs)}
                  </span>
                  <a
                    href={getSolscanTxUrl(creatorReceipt.signature, creatorReceipt.network)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 underline"
                  >
                    Solscan <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                </p>
              ) : (
                <p className="text-xs leading-relaxed text-[#36453e]">
                  {creatorVaultEmpty
                    ? 'Vault is currently empty. New creator fees accumulate here on every trade.'
                    : 'Your connected wallet launched this LaunchLab pool. Withdraw accrued creator rewards directly on-chain.'}
                </p>
              )}
              <button
                type="button"
                onClick={handleClaimCreator}
                disabled={claimingCreator || creatorVaultEmpty}
                className={`flex h-10 w-full items-center justify-center border font-mono text-[11px] font-semibold uppercase tracking-[0.08em] cursor-pointer disabled:cursor-not-allowed ${
                  creatorVaultEmpty
                    ? 'border-[#b8cabd] bg-[#eef5f0] text-[#4d5e55]'
                    : 'border-[#78350f] bg-[#78350f] text-[#f5faf6] hover:bg-[#92400e] disabled:opacity-60'
                }`}
              >
                {claimingCreator
                  ? 'Claiming…'
                  : creatorVaultEmpty
                    ? creatorReceipt
                      ? 'All Claimed'
                      : 'Nothing to Claim'
                    : hasCreatorClaimable
                      ? `Claim ${formatSol(creatorVaultSol, 4)} SOL`
                      : 'Claim Creator Fees'}
              </button>
              {creatorClaimMsg ? (
                <div className={`flex flex-wrap items-center justify-between gap-2 text-xs ${creatorClaimMsg.kind === 'ok' ? 'text-[#145a42]' : 'text-[#991b1b]'}`}>
                  <span className="inline-flex items-center gap-1">
                    {creatorClaimMsg.kind === 'ok' ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> : null}
                    {creatorClaimMsg.text}
                  </span>
                  {creatorClaimMsg.url ? (
                    <a href={creatorClaimMsg.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-mono underline">
                      Solscan <ExternalLink className="h-2.5 w-2.5" />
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
