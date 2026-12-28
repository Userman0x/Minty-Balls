import { PublicKey } from '@solana/web3.js';
import { CheckCircle2, ExternalLink, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  formatRelativeTime,
  formatSol,
  formatUsdFromSol,
  getFeeSplit,
  getTokenFeeTotals,
} from '../lib/bondingCurve';
import { getLastClaimReceipt, recordClaimReceipt, type ClaimReceipt } from '../lib/claimLedger';
import {
  fetchLaunchLabPlatformInfo,
  fetchLaunchLabVaultBalanceSol,
  getActiveLaunchLabPlatformId,
  getPdaPlatformVault,
  LAUNCHLAB_CONFIG_BY_NETWORK,
  RAYDIUM_PROTOCOL_FEE_PERCENT,
  WSOL_MINT,
  type DecodedLaunchLabPlatform,
} from '../lib/raydiumLaunchLab';
import {
  getSolscanAccountUrl,
  getSolscanTxUrl,
  isValidSolanaAddress,
  shortenAddress,
} from '../lib/solana';
import type { LaunchpadConfig, SolanaNetwork, TokenRecord } from '../types';
import { VALIDATION_LIMITS } from '../types';

interface FeesViewProps {
  config: LaunchpadConfig;
  tokens: TokenRecord[];
  isAdmin: boolean;
  walletAddress: string;
  walletBalanceSol?: number | null;
  solanaNetwork?: SolanaNetwork;
  onSaveConfig: (next: {
    feeWalletAddress: string;
    launchFeeSol: number;
    tradeFeePercent: number;
    creatorFeePercent: number;
    raydiumPlatformIdDevnet?: string;
    raydiumPlatformIdMainnet?: string;
  }) => Promise<void>;
  onRegisterPlatformConfig?: (params: {
    network: SolanaNetwork;
    payoutAddress: string;
    platformFeePercent: number;
    creatorFeePercent: number;
  }) => Promise<{ platformId: string; signature: string; explorerUrl: string }>;
  onClaimPlatformFees?: (params: {
    network: SolanaNetwork;
    platformId: string;
  }) => Promise<{ signature: string; txExplorerUrl: string }>;
  onClearAllTokens?: () => Promise<number>;
  onOpenWallet: () => void;
}

export function FeesView({
  config,
  tokens,
  isAdmin,
  walletAddress,
  walletBalanceSol = null,
  solanaNetwork = 'devnet',
  onSaveConfig,
  onRegisterPlatformConfig,
  onClaimPlatformFees,
  onClearAllTokens,
  onOpenWallet,
}: FeesViewProps) {
  const [feeWallet, setFeeWallet] = useState(config.feeWalletAddress);
  const [launchFee, setLaunchFee] = useState(String(config.launchFeeSol));
  const [tradeFee, setTradeFee] = useState(String(config.tradeFeePercent));
  const [creatorFee, setCreatorFee] = useState(String(config.creatorFeePercent));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [clearMsg, setClearMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [llNet, setLlNet] = useState<SolanaNetwork>(solanaNetwork);
  const [llPlatformInfo, setLlPlatformInfo] = useState<DecodedLaunchLabPlatform | null>(null);
  const [llVaultSol, setLlVaultSol] = useState<number>(0);
  const [llVaultLoaded, setLlVaultLoaded] = useState(false);
  const [llLoading, setLlLoading] = useState(false);
  const [llBusy, setLlBusy] = useState(false);
  const [llMsg, setLlMsg] = useState<{ kind: 'ok' | 'err'; text: string; url?: string } | null>(null);
  const [lastPlatformReceipt, setLastPlatformReceipt] = useState<ClaimReceipt | null>(null);

  const customLlPlatformId =
    llNet === 'devnet' ? config.raydiumPlatformIdDevnet || '' : config.raydiumPlatformIdMainnet || '';
  const isCustomLlPlatform = Boolean(customLlPlatformId && isValidSolanaAddress(customLlPlatformId));
  const activeLlPlatformId = getActiveLaunchLabPlatformId(
    llNet,
    config.raydiumPlatformIdDevnet,
    config.raydiumPlatformIdMainnet
  );

  const refreshLaunchLabDesk = useCallback(async () => {
    setLlLoading(true);
    try {
      const cfg = LAUNCHLAB_CONFIG_BY_NETWORK[llNet];
      const [info, vaultPda] = await Promise.all([
        fetchLaunchLabPlatformInfo(activeLlPlatformId, llNet),
        getPdaPlatformVault(new PublicKey(cfg.programId), new PublicKey(activeLlPlatformId), WSOL_MINT),
      ]);
      setLlPlatformInfo(info);
      setLlVaultSol(await fetchLaunchLabVaultBalanceSol(vaultPda.toBase58(), llNet));
      setLastPlatformReceipt(getLastClaimReceipt('platform', llNet, activeLlPlatformId));
      setLlVaultLoaded(true);
    } catch {
      setLlPlatformInfo(null);
      setLlVaultSol(0);
      setLlVaultLoaded(false);
    } finally {
      setLlLoading(false);
    }
  }, [llNet, activeLlPlatformId]);

  useEffect(() => {
    refreshLaunchLabDesk();
  }, [refreshLaunchLabDesk]);

  useEffect(() => {
    setFeeWallet(config.feeWalletAddress);
    setLaunchFee(String(config.launchFeeSol));
    setTradeFee(String(config.tradeFeePercent));
    setCreatorFee(String(config.creatorFeePercent));
  }, [config]);

  const savedSplit = useMemo(
    () => getFeeSplit(config.tradeFeePercent, config.creatorFeePercent),
    [config.tradeFeePercent, config.creatorFeePercent]
  );

  const liveMetrics = useMemo(() => {
    const totalVolumeSol = tokens.reduce((sum, t) => sum + (Number(t.totalVolumeSol) || 0), 0);
    const totalTrades = tokens.reduce((sum, t) => sum + (Number(t.tradeCount) || 0), 0);
    let platformFeesSol = 0;
    let creatorFeesSol = 0;
    for (const t of tokens) {
      const fee = getTokenFeeTotals(t, config.tradeFeePercent, config.creatorFeePercent);
      platformFeesSol += fee.platformSol;
      creatorFeesSol += fee.creatorSol;
    }
    return { totalVolumeSol, totalTrades, platformFeesSol, creatorFeesSol };
  }, [tokens, config.tradeFeePercent, config.creatorFeePercent]);

  const handleRegisterPda = async () => {
    if (!onRegisterPlatformConfig) return;
    setLlMsg(null);
    setLlBusy(true);
    try {
      const split = getFeeSplit(Number(tradeFee) || config.tradeFeePercent, Number(creatorFee) || config.creatorFeePercent);
      const res = await onRegisterPlatformConfig({
        network: llNet,
        payoutAddress: feeWallet.trim() || walletAddress,
        platformFeePercent: split.platformPct,
        creatorFeePercent: split.creatorPct,
      });
      setLlMsg({
        kind: 'ok',
        text: `Platform PDA registered: ${shortenAddress(res.platformId, 6)}.`,
        url: res.explorerUrl,
      });
      refreshLaunchLabDesk();
    } catch (err) {
      setLlMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Platform PDA registration failed.' });
    } finally {
      setLlBusy(false);
    }
  };

  const hasClaimableVault = llVaultSol > 0.000001;
  const vaultConfirmedEmpty = llVaultLoaded && !hasClaimableVault;

  const handleClaimVault = async () => {
    if (!onClaimPlatformFees) return;
    setLlMsg(null);
    setLlBusy(true);
    const amountBefore = llVaultSol;
    try {
      const res = await onClaimPlatformFees({
        network: llNet,
        platformId: activeLlPlatformId,
      });
      const receipt: ClaimReceipt = {
        kind: 'platform',
        network: llNet,
        address: activeLlPlatformId,
        amountSol: amountBefore,
        signature: res.signature,
        claimedAtMs: Date.now(),
      };
      recordClaimReceipt(receipt);
      setLastPlatformReceipt(receipt);
      setLlVaultSol(0);
      setLlMsg({
        kind: 'ok',
        text:
          amountBefore > 0.000001
            ? `Claimed ${formatSol(amountBefore, 4)} SOL from vault to your wallet.`
            : 'Vault fees claimed to your connected wallet.',
        url: getSolscanTxUrl(res.signature, llNet),
      });
      refreshLaunchLabDesk();
    } catch (err) {
      setLlMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Could not claim platform fees.' });
    } finally {
      setLlBusy(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const trimmed = feeWallet.trim();
    if (trimmed && !isValidSolanaAddress(trimmed)) {
      setNotice({ kind: 'err', text: 'Enter a valid Solana wallet address.' });
      return;
    }
    const lf = Math.max(0, Math.min(VALIDATION_LIMITS.MAX_FEE_SOL, Number(launchFee) || 0));
    const tf = Math.max(0, Math.min(VALIDATION_LIMITS.MAX_FEE_PERCENT, Number(tradeFee) || 0));
    const cf = Math.max(0, Math.min(VALIDATION_LIMITS.MAX_CREATOR_FEE_PERCENT, tf, Number(creatorFee) || 0));

    setSaving(true);
    try {
      await onSaveConfig({ feeWalletAddress: trimmed, launchFeeSol: lf, tradeFeePercent: tf, creatorFeePercent: cf });
      setCreatorFee(String(cf));
      setNotice({ kind: 'ok', text: `Saved: ${tf}% total (${Number((tf - cf).toFixed(4))}% platform + ${cf}% creator).` });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Could not save settings.' });
    } finally {
      setSaving(false);
    }
  };

  const activeTradeFeeNum = Number.isFinite(Number(tradeFee))
    ? Math.max(0, Math.min(VALIDATION_LIMITS.MAX_FEE_PERCENT, Number(tradeFee)))
    : config.tradeFeePercent;
  const previewSplit = getFeeSplit(activeTradeFeeNum, Number(creatorFee) || config.creatorFeePercent);

  return (
    <div className="mx-auto max-w-5xl px-4 pb-24 pt-8 sm:px-6 lg:px-8">
      <div className="oxford-rule-bottom pb-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#53635b]">
          Proprietor’s Desk · Treasury &amp; Splits
        </p>
        <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#121b17] sm:text-4xl">
          Fees &amp; Payouts
        </h1>
        <p className="mt-1 font-serif text-sm italic text-[#36453e]">
          {savedSplit.totalPct}% trade fee ({savedSplit.platformPct}% platform + {savedSplit.creatorPct}% creator) · Raydium LaunchLab charges {RAYDIUM_PROTOCOL_FEE_PERCENT}% on-chain.
        </p>
      </div>

      {/* Live Totals */}
      <section className="rule-double-bottom grid grid-cols-2 divide-[#c2d2c6] border-x border-[#c2d2c6] bg-[#f5faf6] sm:grid-cols-4 sm:divide-x">
        <div className="p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#4d5e55]">Fee Split</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#16211c] tabular-nums">{savedSplit.totalPct}%</p>
          <p className="font-mono text-[10px] text-[#4d5e55] tabular-nums">
            {savedSplit.platformPct}% plat · {savedSplit.creatorPct}% crtr
          </p>
        </div>
        <div className="border-l border-[#c2d2c6] p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#4d5e55]">Volume</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#16211c] tabular-nums">
            {formatSol(liveMetrics.totalVolumeSol, 2)} SOL
          </p>
          <p className="font-mono text-[10px] text-[#4d5e55] tabular-nums">{liveMetrics.totalTrades} trades</p>
        </div>
        <div className="border-t border-[#c2d2c6] p-4 sm:border-t-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#145a42]">Platform Fees</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#145a42] tabular-nums">
            {formatSol(liveMetrics.platformFeesSol, 4)} SOL
          </p>
          <p className="font-mono text-[10px] text-[#4d5e55] tabular-nums">≈ {formatUsdFromSol(liveMetrics.platformFeesSol)}</p>
        </div>
        <div className="border-l border-t border-[#c2d2c6] p-4 sm:border-t-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#78350f]">Creator Rewards</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#78350f] tabular-nums">
            {formatSol(liveMetrics.creatorFeesSol, 4)} SOL
          </p>
          <p className="font-mono text-[10px] text-[#4d5e55] tabular-nums">≈ {formatUsdFromSol(liveMetrics.creatorFeesSol)}</p>
        </div>
      </section>

      {/* Raydium LaunchLab Platform Desk */}
      <section className="mt-7 border-2 border-[#16211c] bg-[#f5faf6] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#16211c] pb-3.5">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#16211c]">Raydium LaunchLab Vault</h2>
            <p className="text-xs text-[#36453e]">
              Register your Platform PDA (~0.008 SOL rent) to enforce 100% LP burn and collect on-chain fees.
            </p>
          </div>
          <div className="flex items-center border border-[#16211c] divide-x divide-[#16211c]">
            {(['devnet', 'mainnet-beta'] as SolanaNetwork[]).map((net) => (
              <button
                key={net}
                type="button"
                onClick={() => {
                  setLlNet(net);
                  setLlMsg(null);
                }}
                className={`px-3 py-1.5 font-mono text-[11px] font-semibold uppercase cursor-pointer ${
                  llNet === net ? 'bg-[#16211c] text-[#f5faf6]' : 'bg-[#f5faf6] text-[#36453e] hover:bg-[#dfeae2]'
                }`}
              >
                {net === 'devnet' ? 'Devnet' : 'Mainnet'}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="border border-[#c2d2c6] bg-[#eef5f0] p-3.5">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#4d5e55]">Program ({llNet})</p>
            <a
              href={getSolscanAccountUrl(LAUNCHLAB_CONFIG_BY_NETWORK[llNet].programId, llNet)}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#16211c] hover:underline"
            >
              {shortenAddress(LAUNCHLAB_CONFIG_BY_NETWORK[llNet].programId, 6)}
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <div className="border border-[#c2d2c6] bg-[#eef5f0] p-3.5">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#4d5e55]">
              Platform PDA {isCustomLlPlatform ? '(Custom)' : '(Default)'}
            </p>
            <a
              href={getSolscanAccountUrl(activeLlPlatformId, llNet)}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#145a42] hover:underline"
            >
              {shortenAddress(activeLlPlatformId, 6)}
              <ExternalLink className="h-3 w-3" />
            </a>
            {llPlatformInfo ? (
              <p className="mt-0.5 font-mono text-[10px] text-[#4d5e55]">
                {(Number(llPlatformInfo.platformFeeRate) / 10_000).toFixed(2)}% plat ·{' '}
                {(Number(llPlatformInfo.creatorFeeRate) / 10_000).toFixed(2)}% crtr
              </p>
            ) : null}
          </div>
          <div className="border border-[#c2d2c6] bg-[#eef5f0] p-3.5">
            <div className="flex items-center justify-between">
              <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#4d5e55]">Claimable</p>
              <button
                type="button"
                onClick={refreshLaunchLabDesk}
                disabled={llLoading}
                aria-label="Refresh LaunchLab vault"
                className="text-[#4d5e55] hover:text-[#16211c] cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${llLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
            <p className="mt-1 font-mono text-lg font-bold text-[#145a42] tabular-nums">
              {formatSol(llVaultSol, 4)} SOL
            </p>
            {hasClaimableVault ? (
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#78350f]">
                Unclaimed
              </p>
            ) : vaultConfirmedEmpty && lastPlatformReceipt ? (
              <p className="mt-0.5 flex flex-wrap items-center gap-1 font-mono text-[10px] text-[#145a42]">
                <CheckCircle2 className="h-3 w-3 shrink-0" />
                <span>Claimed {formatRelativeTime(lastPlatformReceipt.claimedAtMs)}</span>
                <a
                  href={getSolscanTxUrl(lastPlatformReceipt.signature, lastPlatformReceipt.network)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 underline"
                >
                  Solscan <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </p>
            ) : vaultConfirmedEmpty ? (
              <p className="font-mono text-[10px] text-[#4d5e55]">Vault empty</p>
            ) : null}
            {walletBalanceSol !== null && walletAddress ? (
              <p className="mt-0.5 font-mono text-[10px] text-[#4d5e55]">Wallet: {formatSol(walletBalanceSol, 3)} SOL</p>
            ) : null}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleRegisterPda}
            disabled={llBusy || !isAdmin || !walletAddress || !onRegisterPlatformConfig}
            className="min-h-[42px] border border-[#16211c] bg-[#16211c] px-5 py-2 font-mono text-xs font-semibold uppercase tracking-[0.07em] text-[#f5faf6] hover:bg-[#203029] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            {llBusy ? 'Working…' : isCustomLlPlatform ? 'Update Platform PDA' : 'Register Platform PDA'}
          </button>

          <button
            type="button"
            onClick={handleClaimVault}
            disabled={llBusy || !isCustomLlPlatform || !walletAddress || !onClaimPlatformFees || vaultConfirmedEmpty}
            className={`min-h-[42px] border px-5 py-2 font-mono text-xs font-semibold uppercase tracking-[0.07em] cursor-pointer disabled:cursor-not-allowed ${
              vaultConfirmedEmpty
                ? 'border-[#b8cabd] bg-[#eef5f0] text-[#4d5e55]'
                : 'border-[#145a42] bg-[#145a42] text-[#f5faf6] hover:bg-[#187153] disabled:opacity-45'
            }`}
          >
            {vaultConfirmedEmpty
              ? lastPlatformReceipt
                ? 'All Claimed'
                : 'Nothing to Claim'
              : hasClaimableVault
                ? `Claim ${formatSol(llVaultSol, 4)} SOL`
                : 'Claim Vault Fees'}
          </button>

          {!walletAddress ? (
            <button
              type="button"
              onClick={onOpenWallet}
              className="font-mono text-xs font-semibold uppercase text-[#145a42] underline cursor-pointer"
            >
              Connect Wallet
            </button>
          ) : null}
        </div>

        {llMsg ? (
          <div
            className={`mt-4 border px-3.5 py-2.5 text-xs font-medium ${
              llMsg.kind === 'ok'
                ? 'border-[#145a42] bg-[#d7eae0] text-[#145a42]'
                : 'border-[#991b1b] bg-[#f9ecea] text-[#991b1b]'
            }`}
          >
            <p className="inline-flex items-center gap-1.5">
              {llMsg.kind === 'ok' ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> : null}
              {llMsg.text}
            </p>
            {llMsg.url ? (
              <a href={llMsg.url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 font-mono underline">
                Solscan <ExternalLink className="h-3 w-3" />
              </a>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Owner Settings */}
      <section className="mt-7 border border-[#16211c] bg-[#f5faf6] p-5">
        <h2 className="border-b border-[#c2d2c6] pb-2.5 font-display text-2xl font-bold text-[#16211c]">
          Payout &amp; Fee Settings
        </h2>

        <form onSubmit={handleSave} className="mt-4 space-y-4">
          <div>
            <label htmlFor="fee-wallet" className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#16211c]">
              Solana Payout Wallet
            </label>
            <input
              id="fee-wallet"
              type="text"
              value={feeWallet}
              onChange={(e) => setFeeWallet(e.target.value)}
              disabled={!isAdmin}
              placeholder="Public Solana address"
              className="mt-1.5 h-11 w-full border border-[#c2d2c6] bg-[#eef5f0] px-3 font-mono text-base text-[#16211c] placeholder:text-[#53635b] disabled:opacity-60 focus:border-[#16211c] focus:outline-none sm:text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="launch-fee" className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#16211c]">
                Base Launch Buy (SOL)
              </label>
              <input
                id="launch-fee"
                type="number"
                step="0.001"
                min="0"
                max={VALIDATION_LIMITS.MAX_FEE_SOL}
                value={launchFee}
                onChange={(e) => setLaunchFee(e.target.value)}
                disabled={!isAdmin}
                className="mt-1.5 h-11 w-full border border-[#c2d2c6] bg-[#eef5f0] px-3 font-mono text-base text-[#16211c] tabular-nums disabled:opacity-60 focus:border-[#16211c] focus:outline-none sm:text-sm"
              />
            </div>

            <div>
              <label htmlFor="trade-fee" className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#16211c]">
                Total Trade Fee (%)
              </label>
              <input
                id="trade-fee"
                type="number"
                step="0.05"
                min="0"
                max={VALIDATION_LIMITS.MAX_FEE_PERCENT}
                value={tradeFee}
                onChange={(e) => setTradeFee(e.target.value)}
                disabled={!isAdmin}
                className="mt-1.5 h-11 w-full border border-[#c2d2c6] bg-[#eef5f0] px-3 font-mono text-base text-[#16211c] tabular-nums disabled:opacity-60 focus:border-[#16211c] focus:outline-none sm:text-sm"
              />
            </div>

            <div>
              <label htmlFor="creator-fee" className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#78350f]">
                Creator Cut (%)
              </label>
              <input
                id="creator-fee"
                type="number"
                step="0.05"
                min="0"
                max={Math.min(VALIDATION_LIMITS.MAX_CREATOR_FEE_PERCENT, activeTradeFeeNum)}
                value={creatorFee}
                onChange={(e) => setCreatorFee(e.target.value)}
                disabled={!isAdmin}
                className="mt-1.5 h-11 w-full border border-[#c2d2c6] bg-[#eef5f0] px-3 font-mono text-base text-[#16211c] tabular-nums disabled:opacity-60 focus:border-[#16211c] focus:outline-none sm:text-sm"
              />
              <p className="mt-1 font-mono text-[10px] font-semibold text-[#145a42]">
                Platform keeps {previewSplit.platformPct}%
              </p>
            </div>
          </div>

          {notice ? (
            <p
              className={`border px-3.5 py-2 text-xs font-medium ${
                notice.kind === 'ok'
                  ? 'border-[#145a42] bg-[#d7eae0] text-[#145a42]'
                  : 'border-[#991b1b] bg-[#f9ecea] text-[#991b1b]'
              }`}
            >
              {notice.text}
            </p>
          ) : null}

          {isAdmin ? (
            <button
              type="submit"
              disabled={saving}
              className="min-h-[42px] border border-[#16211c] bg-[#16211c] px-6 py-2 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#f5faf6] hover:bg-[#203029] disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving…' : 'Save Settings'}
            </button>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 border border-[#c2d2c6] bg-[#dfeae2]/60 px-4 py-2.5 text-xs text-[#36453e]">
              <span>Admin account required to change settings.</span>
              <button
                type="button"
                onClick={onOpenWallet}
                className="font-mono font-semibold uppercase text-[#145a42] underline cursor-pointer"
              >
                Sign in
              </button>
            </div>
          )}
        </form>
      </section>

      {isAdmin && onClearAllTokens ? (
        <section className="mt-8 border border-[#991b1b] bg-[#f9ecea]/55 p-6">
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7f1d1d]">
            Reset Board · Clear All Issues
          </h2>
          <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-[#36453e]">
            Permanently deletes all <strong className="font-mono text-[#121b17]">{tokens.length}</strong> published issue documents from Firestore so you can mint a fresh edition from scratch.
          </p>

          {clearMsg ? (
            <p
              className={`mt-3 border px-3.5 py-2 text-xs font-medium ${
                clearMsg.kind === 'ok'
                  ? 'border-[#145a42] bg-[#d7eae0] text-[#145a42]'
                  : 'border-[#991b1b] bg-[#f9ecea] text-[#991b1b]'
              }`}
            >
              {clearMsg.text}
            </p>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {!confirmClear ? (
              <button
                type="button"
                disabled={clearingAll || tokens.length === 0}
                onClick={() => {
                  setClearMsg(null);
                  setConfirmClear(true);
                }}
                className="min-h-[40px] border border-[#991b1b] bg-[#f5faf6] px-5 py-2 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#991b1b] hover:bg-[#7f1d1d] hover:text-[#f5faf6] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                Clear All Issues ({tokens.length})
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={clearingAll}
                  onClick={async () => {
                    setClearingAll(true);
                    setClearMsg(null);
                    try {
                      const count = await onClearAllTokens();
                      setConfirmClear(false);
                      setClearMsg({ kind: 'ok', text: `Cleared ${count} issue${count === 1 ? '' : 's'}. Your front page is ready for a fresh start.` });
                    } catch (err) {
                      setClearMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Could not clear issues.' });
                    } finally {
                      setClearingAll(false);
                    }
                  }}
                  className="min-h-[40px] border border-[#7f1d1d] bg-[#7f1d1d] px-5 py-2 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#f5faf6] hover:bg-[#991b1b] disabled:opacity-60 cursor-pointer"
                >
                  {clearingAll ? 'Clearing…' : `Confirm Delete All (${tokens.length})`}
                </button>
                <button
                  type="button"
                  disabled={clearingAll}
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[40px] border border-[#16211c] bg-[#f5faf6] px-4 py-2 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#16211c] hover:bg-[#dfeae2] cursor-pointer"
                >
                  Cancel
                </button>
              </>
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
