import { PublicKey } from '@solana/web3.js';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  formatSol,
  formatUsdFromSol,
  getFeeSplit,
  getTokenFeeTotals,
} from '../lib/bondingCurve';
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
import { getExplorerAddressUrl, isValidSolanaAddress, shortenAddress } from '../lib/solana';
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
  onOpenWallet,
}: FeesViewProps) {
  const [feeWallet, setFeeWallet] = useState(config.feeWalletAddress);
  const [launchFee, setLaunchFee] = useState(String(config.launchFeeSol));
  const [tradeFee, setTradeFee] = useState(String(config.tradeFeePercent));
  const [creatorFee, setCreatorFee] = useState(String(config.creatorFeePercent));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [llNet, setLlNet] = useState<SolanaNetwork>(solanaNetwork);
  const [llPlatformInfo, setLlPlatformInfo] = useState<DecodedLaunchLabPlatform | null>(null);
  const [llVaultSol, setLlVaultSol] = useState<number>(0);
  const [llLoading, setLlLoading] = useState(false);
  const [llBusy, setLlBusy] = useState(false);
  const [llMsg, setLlMsg] = useState<{ kind: 'ok' | 'err'; text: string; url?: string } | null>(null);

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
    } catch {
      setLlPlatformInfo(null);
      setLlVaultSol(0);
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

  const handleClaimVault = async () => {
    if (!onClaimPlatformFees) return;
    setLlMsg(null);
    setLlBusy(true);
    try {
      const res = await onClaimPlatformFees({
        network: llNet,
        platformId: activeLlPlatformId,
      });
      setLlMsg({
        kind: 'ok',
        text: 'Vault fees claimed to your connected wallet.',
        url: res.txExplorerUrl,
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
      <div className="border-b-2 border-[#1c1917] pb-4">
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-[#1c1917] sm:text-4xl">
          Fees &amp; Payouts
        </h1>
        <p className="mt-1 text-sm text-[#44403c]">
          {savedSplit.totalPct}% trade fee ({savedSplit.platformPct}% platform + {savedSplit.creatorPct}% creator) · Raydium LaunchLab charges {RAYDIUM_PROTOCOL_FEE_PERCENT}% on-chain.
        </p>
      </div>

      {/* Live Totals */}
      <section className="rule-double-bottom grid grid-cols-2 divide-[#cfc7b4] border-x border-[#cfc7b4] bg-[#fbf9f4] sm:grid-cols-4 sm:divide-x">
        <div className="p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#57534e]">Fee Split</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#1c1917] tabular-nums">{savedSplit.totalPct}%</p>
          <p className="font-mono text-[10px] text-[#57534e] tabular-nums">
            {savedSplit.platformPct}% plat · {savedSplit.creatorPct}% crtr
          </p>
        </div>
        <div className="border-l border-[#cfc7b4] p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#57534e]">Volume</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#1c1917] tabular-nums">
            {formatSol(liveMetrics.totalVolumeSol, 2)} SOL
          </p>
          <p className="font-mono text-[10px] text-[#57534e] tabular-nums">{liveMetrics.totalTrades} trades</p>
        </div>
        <div className="border-t border-[#cfc7b4] p-4 sm:border-t-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#14532d]">Platform Fees</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#14532d] tabular-nums">
            {formatSol(liveMetrics.platformFeesSol, 4)} SOL
          </p>
          <p className="font-mono text-[10px] text-[#57534e] tabular-nums">≈ {formatUsdFromSol(liveMetrics.platformFeesSol)}</p>
        </div>
        <div className="border-l border-t border-[#cfc7b4] p-4 sm:border-t-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#78350f]">Creator Rewards</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#78350f] tabular-nums">
            {formatSol(liveMetrics.creatorFeesSol, 4)} SOL
          </p>
          <p className="font-mono text-[10px] text-[#57534e] tabular-nums">≈ {formatUsdFromSol(liveMetrics.creatorFeesSol)}</p>
        </div>
      </section>

      {/* Raydium LaunchLab Platform Desk */}
      <section className="mt-7 border-2 border-[#1c1917] bg-[#fbf9f4] p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1c1917] pb-3.5">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#1c1917]">Raydium LaunchLab Vault</h2>
            <p className="text-xs text-[#44403c]">
              Register your Platform PDA (~0.008 SOL rent) to enforce 100% LP burn and collect on-chain fees.
            </p>
          </div>
          <div className="flex items-center border border-[#1c1917] divide-x divide-[#1c1917]">
            {(['devnet', 'mainnet-beta'] as SolanaNetwork[]).map((net) => (
              <button
                key={net}
                type="button"
                onClick={() => {
                  setLlNet(net);
                  setLlMsg(null);
                }}
                className={`px-3 py-1.5 font-mono text-[11px] font-semibold uppercase cursor-pointer ${
                  llNet === net ? 'bg-[#1c1917] text-[#fbf9f4]' : 'bg-[#fbf9f4] text-[#44403c] hover:bg-[#ece6d8]'
                }`}
              >
                {net === 'devnet' ? 'Devnet' : 'Mainnet'}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="border border-[#cfc7b4] bg-[#f6f1e6] p-3.5">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#57534e]">Program ({llNet})</p>
            <a
              href={getExplorerAddressUrl(LAUNCHLAB_CONFIG_BY_NETWORK[llNet].programId, llNet)}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#1c1917] hover:underline"
            >
              {shortenAddress(LAUNCHLAB_CONFIG_BY_NETWORK[llNet].programId, 6)}
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <div className="border border-[#cfc7b4] bg-[#f6f1e6] p-3.5">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#57534e]">
              Platform PDA {isCustomLlPlatform ? '(Custom)' : '(Default)'}
            </p>
            <a
              href={getExplorerAddressUrl(activeLlPlatformId, llNet)}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#14532d] hover:underline"
            >
              {shortenAddress(activeLlPlatformId, 6)}
              <ExternalLink className="h-3 w-3" />
            </a>
            {llPlatformInfo ? (
              <p className="mt-0.5 font-mono text-[10px] text-[#57534e]">
                {(Number(llPlatformInfo.platformFeeRate) / 10_000).toFixed(2)}% plat ·{' '}
                {(Number(llPlatformInfo.creatorFeeRate) / 10_000).toFixed(2)}% crtr
              </p>
            ) : null}
          </div>
          <div className="border border-[#cfc7b4] bg-[#f6f1e6] p-3.5">
            <div className="flex items-center justify-between">
              <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#57534e]">Claimable</p>
              <button
                type="button"
                onClick={refreshLaunchLabDesk}
                disabled={llLoading}
                aria-label="Refresh LaunchLab vault"
                className="text-[#57534e] hover:text-[#1c1917] cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${llLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
            <p className="mt-1 font-mono text-lg font-bold text-[#14532d] tabular-nums">
              {formatSol(llVaultSol, 4)} SOL
            </p>
            {walletBalanceSol !== null && walletAddress ? (
              <p className="font-mono text-[10px] text-[#57534e]">Wallet: {formatSol(walletBalanceSol, 3)} SOL</p>
            ) : null}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleRegisterPda}
            disabled={llBusy || !isAdmin || !walletAddress || !onRegisterPlatformConfig}
            className="min-h-[42px] border border-[#1c1917] bg-[#1c1917] px-5 py-2 font-mono text-xs font-semibold uppercase tracking-[0.07em] text-[#fbf9f4] hover:bg-[#292524] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            {llBusy ? 'Working…' : isCustomLlPlatform ? 'Update Platform PDA' : 'Register Platform PDA'}
          </button>

          <button
            type="button"
            onClick={handleClaimVault}
            disabled={llBusy || !isCustomLlPlatform || !walletAddress || !onClaimPlatformFees}
            className="min-h-[42px] border border-[#14532d] bg-[#14532d] px-5 py-2 font-mono text-xs font-semibold uppercase tracking-[0.07em] text-[#fbf9f4] hover:bg-[#166534] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
          >
            Claim Vault Fees
          </button>

          {!walletAddress ? (
            <button
              type="button"
              onClick={onOpenWallet}
              className="font-mono text-xs font-semibold uppercase text-[#14532d] underline cursor-pointer"
            >
              Connect Wallet
            </button>
          ) : null}
        </div>

        {llMsg ? (
          <div
            className={`mt-4 border px-3.5 py-2.5 text-xs font-medium ${
              llMsg.kind === 'ok'
                ? 'border-[#14532d] bg-[#e9f0ea] text-[#14532d]'
                : 'border-[#991b1b] bg-[#f9ecea] text-[#991b1b]'
            }`}
          >
            <p>{llMsg.text}</p>
            {llMsg.url ? (
              <a href={llMsg.url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 font-mono underline">
                Explorer <ExternalLink className="h-3 w-3" />
              </a>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Owner Settings */}
      <section className="mt-7 border border-[#1c1917] bg-[#fbf9f4] p-5">
        <h2 className="border-b border-[#cfc7b4] pb-2.5 font-display text-2xl font-bold text-[#1c1917]">
          Payout &amp; Fee Settings
        </h2>

        <form onSubmit={handleSave} className="mt-4 space-y-4">
          <div>
            <label htmlFor="fee-wallet" className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#1c1917]">
              Solana Payout Wallet
            </label>
            <input
              id="fee-wallet"
              type="text"
              value={feeWallet}
              onChange={(e) => setFeeWallet(e.target.value)}
              disabled={!isAdmin}
              placeholder="Public Solana address"
              className="mt-1.5 h-11 w-full border border-[#cfc7b4] bg-[#f6f1e6] px-3 font-mono text-sm text-[#1c1917] placeholder:text-[#78716c] disabled:opacity-60 focus:border-[#1c1917] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="launch-fee" className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#1c1917]">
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
                className="mt-1.5 h-11 w-full border border-[#cfc7b4] bg-[#f6f1e6] px-3 font-mono text-sm text-[#1c1917] tabular-nums disabled:opacity-60 focus:border-[#1c1917] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="trade-fee" className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#1c1917]">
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
                className="mt-1.5 h-11 w-full border border-[#cfc7b4] bg-[#f6f1e6] px-3 font-mono text-sm text-[#1c1917] tabular-nums disabled:opacity-60 focus:border-[#1c1917] focus:outline-none"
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
                className="mt-1.5 h-11 w-full border border-[#cfc7b4] bg-[#f6f1e6] px-3 font-mono text-sm text-[#1c1917] tabular-nums disabled:opacity-60 focus:border-[#1c1917] focus:outline-none"
              />
              <p className="mt-1 font-mono text-[10px] font-semibold text-[#14532d]">
                Platform keeps {previewSplit.platformPct}%
              </p>
            </div>
          </div>

          {notice ? (
            <p
              className={`border px-3.5 py-2 text-xs font-medium ${
                notice.kind === 'ok'
                  ? 'border-[#14532d] bg-[#e9f0ea] text-[#14532d]'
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
              className="min-h-[42px] border border-[#1c1917] bg-[#1c1917] px-6 py-2 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#fbf9f4] hover:bg-[#292524] disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving…' : 'Save Settings'}
            </button>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 border border-[#cfc7b4] bg-[#ece6d8]/60 px-4 py-2.5 text-xs text-[#44403c]">
              <span>Admin account required to change settings.</span>
              <button
                type="button"
                onClick={onOpenWallet}
                className="font-mono font-semibold uppercase text-[#14532d] underline cursor-pointer"
              >
                Sign in
              </button>
            </div>
          )}
        </form>
      </section>
    </div>
  );
}
