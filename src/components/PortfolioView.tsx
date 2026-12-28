import { CheckCircle2, ExternalLink, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatRelativeTime,
  formatSol,
  formatTokenAmount,
  formatUsdFromSol,
  getFeeSplit,
  getTokenFeeTotals,
  quoteSell,
} from '../lib/bondingCurve';
import { getLastClaimReceipt, recordClaimReceipt, type ClaimReceipt } from '../lib/claimLedger';
import { fetchLaunchLabCreatorVaultBalanceSol } from '../lib/raydiumLaunchLab';
import { getSolscanTxUrl, shortenAddress } from '../lib/solana';
import type { HoldingRecord, LaunchpadConfig, SolanaNetwork, TokenRecord } from '../types';
import { TokenImage } from './TokenImage';

interface PortfolioViewProps {
  tokens: TokenRecord[];
  holdings: HoldingRecord[];
  config: LaunchpadConfig;
  currentUserId: string;
  sandboxSolBalance: number;
  walletAddress: string;
  walletBalanceSol: number | null;
  solanaNetwork: SolanaNetwork;
  toppingUp: boolean;
  onTopUpSandbox: () => void;
  onOpenWallet: () => void;
  onSelectToken: (tokenId: string) => void;
  onGoLaunch: () => void;
  onClaimCreatorFees?: (network: SolanaNetwork) => Promise<{ signature: string; txExplorerUrl: string }>;
}

export function PortfolioView({
  tokens,
  holdings,
  config,
  currentUserId,
  sandboxSolBalance,
  walletAddress,
  walletBalanceSol,
  solanaNetwork,
  toppingUp,
  onTopUpSandbox,
  onOpenWallet,
  onSelectToken,
  onGoLaunch,
  onClaimCreatorFees,
}: PortfolioViewProps) {
  const [claiming, setClaiming] = useState(false);
  const [claimMsg, setClaimMsg] = useState<{ kind: 'ok' | 'err'; text: string; url?: string } | null>(null);
  const [claimableSol, setClaimableSol] = useState<number | null>(null);
  const [vaultLoading, setVaultLoading] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<ClaimReceipt | null>(null);

  const feeSplit = getFeeSplit(config.tradeFeePercent, config.creatorFeePercent);
  const tokenMap = new Map(tokens.map((t) => [t.id, t]));
  const enrichedHoldings = holdings
    .map((h) => {
      const token = tokenMap.get(h.tokenId);
      if (!token) return null;
      const valueSol = quoteSell(
        h.amount,
        token.virtualSolReserve,
        token.virtualTokenReserve,
        token.realSolRaised,
        config.tradeFeePercent
      ).netSolAmount;
      return { holding: h, token, valueSol, pnlSol: valueSol - h.totalCostSol };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const createdTokens = currentUserId ? tokens.filter((t) => t.creatorId === currentUserId) : [];
  const hasOnChainLaunches = createdTokens.some((t) => t.protocol === 'raydium-launchlab');
  const totalCreatorRewardsSol = createdTokens.reduce(
    (sum, t) => sum + getTokenFeeTotals(t, config.tradeFeePercent, config.creatorFeePercent).creatorSol,
    0
  );

  const refreshCreatorVault = useCallback(async () => {
    if (!walletAddress || !hasOnChainLaunches) {
      setClaimableSol(null);
      setLastReceipt(walletAddress ? getLastClaimReceipt('creator', solanaNetwork, walletAddress) : null);
      return;
    }
    setVaultLoading(true);
    try {
      const bal = await fetchLaunchLabCreatorVaultBalanceSol(walletAddress, solanaNetwork);
      setClaimableSol(bal);
      setLastReceipt(getLastClaimReceipt('creator', solanaNetwork, walletAddress));
    } finally {
      setVaultLoading(false);
    }
  }, [walletAddress, solanaNetwork, hasOnChainLaunches]);

  useEffect(() => {
    refreshCreatorVault();
  }, [refreshCreatorVault]);

  const hasClaimable = claimableSol !== null && claimableSol > 0.000001;
  const vaultConfirmedEmpty = claimableSol !== null && !hasClaimable;

  const handleClaim = async () => {
    if (!onClaimCreatorFees || !walletAddress) return;
    setClaimMsg(null);
    setClaiming(true);
    const amountBefore = claimableSol ?? 0;
    try {
      const res = await onClaimCreatorFees(solanaNetwork);
      const receipt: ClaimReceipt = {
        kind: 'creator',
        network: solanaNetwork,
        address: walletAddress,
        amountSol: amountBefore,
        signature: res.signature,
        claimedAtMs: Date.now(),
      };
      recordClaimReceipt(receipt);
      setLastReceipt(receipt);
      setClaimableSol(0);
      setClaimMsg({
        kind: 'ok',
        text:
          amountBefore > 0.000001
            ? `Claimed ${formatSol(amountBefore, 4)} SOL to your wallet.`
            : 'Creator rewards claimed to your wallet.',
        url: getSolscanTxUrl(res.signature, solanaNetwork),
      });
      void refreshCreatorVault();
    } catch (err) {
      setClaimMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Nothing claimable or claim failed.' });
    } finally {
      setClaiming(false);
    }
  };

  return (
    <div className="@container mx-auto max-w-7xl px-4 pb-10 pt-6 sm:px-6 sm:pb-12 sm:pt-8 lg:px-7">
      <div className="oxford-rule-bottom flex flex-wrap items-end justify-between gap-3 pb-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#53635b]">
            Page Two · Accounts &amp; Royalties
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-[#121b17] sm:text-4xl">
            Private Ledger
          </h1>
          <p className="mt-1 font-serif text-sm italic text-[#36453e]">
            Your balances, holdings, and accrued creator royalties.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenWallet}
          className="letterpress-btn min-h-[38px] shrink-0 border border-[#121b17] bg-[#f5faf6] px-4 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#121b17] hover:bg-[#dce8df] cursor-pointer"
        >
          Wallet
        </button>
      </div>

      {/* Personal Balances & Creator Payouts */}
      <div className="rule-double-bottom grid grid-cols-1 divide-y divide-[#c2d2c6] border-x border-[#c2d2c6] bg-[#f5faf6] @2xl:grid-cols-3 @2xl:divide-x @2xl:divide-y-0">
        <div className="p-4 sm:p-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#4d5e55]">
            Wallet ({solanaNetwork === 'devnet' ? 'Devnet' : 'Mainnet'})
          </p>
          <p className="mt-1 font-mono text-xl font-bold text-[#16211c] tabular-nums sm:text-2xl">
            {walletAddress ? `${walletBalanceSol === null ? '—' : formatSol(walletBalanceSol, 3)} SOL` : 'Not connected'}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-[#4d5e55]">
            {walletAddress ? shortenAddress(walletAddress, 5) : 'Connect to trade live'}
          </p>
        </div>

        <div className="flex items-center justify-between gap-3 p-4 sm:p-5">
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#4d5e55]">Sandbox SOL</p>
            <p className="mt-1 font-mono text-xl font-bold text-[#16211c] tabular-nums sm:text-2xl">
              {currentUserId ? formatSol(sandboxSolBalance, 2) : 'Sign in'}
            </p>
            <p className="mt-0.5 text-[11px] text-[#4d5e55]">Free play balance</p>
          </div>
          {currentUserId ? (
            <button
              type="button"
              onClick={onTopUpSandbox}
              disabled={toppingUp}
              className="shrink-0 border border-[#145a42] bg-[#145a42] px-3 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#f5faf6] hover:bg-[#187153] disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              {toppingUp ? '…' : '+10'}
            </button>
          ) : null}
        </div>

        <div className="flex flex-col justify-between gap-2 bg-[#d7eae0]/60 p-4 sm:p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#145a42]">
                Creator Payouts ({feeSplit.creatorPct}%)
              </p>
              {hasOnChainLaunches && walletAddress ? (
                <button
                  type="button"
                  onClick={refreshCreatorVault}
                  disabled={vaultLoading}
                  aria-label="Refresh creator vault balance"
                  className="text-[#4d5e55] hover:text-[#16211c] cursor-pointer"
                >
                  <RefreshCw className={`h-3 w-3 ${vaultLoading ? 'animate-spin' : ''}`} />
                </button>
              ) : null}
            </div>
            <p className="mt-1 font-mono text-xl font-bold text-[#145a42] tabular-nums sm:text-2xl">
              {currentUserId
                ? hasOnChainLaunches && claimableSol !== null
                  ? `${formatSol(claimableSol, 4)} SOL`
                  : `${formatSol(totalCreatorRewardsSol, 4)} SOL`
                : '—'}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-[#36453e] tabular-nums">
              {!currentUserId
                ? 'Earn on coins you launch'
                : hasOnChainLaunches && walletAddress
                  ? vaultLoading && claimableSol === null
                    ? 'Checking on-chain vault…'
                    : hasClaimable
                      ? `Unclaimed in vault · Est. total ${formatSol(totalCreatorRewardsSol, 4)}`
                      : vaultConfirmedEmpty && lastReceipt
                        ? `Claimed · Vault empty`
                        : `Vault empty · Est. total ${formatSol(totalCreatorRewardsSol, 4)}`
                  : `≈ ${formatUsdFromSol(totalCreatorRewardsSol)}`}
            </p>
            {lastReceipt && walletAddress && hasOnChainLaunches ? (
              <p className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-[#145a42]">
                <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>
                  {lastReceipt.amountSol > 0.000001
                    ? `Last claimed ${formatSol(lastReceipt.amountSol, 4)} SOL`
                    : 'Claimed'}{' '}
                  · {formatRelativeTime(lastReceipt.claimedAtMs)}
                </span>
                <a
                  href={getSolscanTxUrl(lastReceipt.signature, lastReceipt.network)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 underline hover:text-[#16211c]"
                >
                  Solscan <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </p>
            ) : null}
          </div>
          {hasOnChainLaunches && onClaimCreatorFees ? (
            <button
              type="button"
              onClick={handleClaim}
              disabled={claiming || !walletAddress || vaultConfirmedEmpty}
              className={`mt-1 min-h-[34px] w-full border px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.07em] cursor-pointer disabled:cursor-not-allowed ${
                vaultConfirmedEmpty
                  ? 'border-[#b8cabd] bg-[#eef5f0] text-[#4d5e55]'
                  : 'border-[#145a42] bg-[#145a42] text-[#f5faf6] hover:bg-[#187153] disabled:opacity-50'
              }`}
            >
              {claiming
                ? 'Claiming…'
                : !walletAddress
                  ? 'Connect Wallet to Claim'
                  : vaultConfirmedEmpty
                    ? lastReceipt
                      ? 'All Claimed'
                      : 'Nothing to Claim'
                    : hasClaimable
                      ? `Claim ${formatSol(claimableSol, 4)} SOL`
                      : `Claim (${solanaNetwork})`}
            </button>
          ) : null}
        </div>
      </div>

      {claimMsg ? (
        <div
          className={`mt-3 flex flex-wrap items-center justify-between gap-2 border px-3.5 py-2 text-xs font-medium ${
            claimMsg.kind === 'ok'
              ? 'border-[#145a42] bg-[#d7eae0] text-[#145a42]'
              : 'border-[#991b1b] bg-[#f9ecea] text-[#991b1b]'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            {claimMsg.kind === 'ok' ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> : null}
            {claimMsg.text}
          </span>
          {claimMsg.url ? (
            <a
              href={claimMsg.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono underline"
            >
              Solscan <ExternalLink className="h-3 w-3" />
            </a>
          ) : null}
        </div>
      ) : null}

      {/* Holdings */}
      <section className="mt-8">
        <div className="mb-3 border-b border-[#16211c] pb-1.5">
          <h2 className="font-display text-xl font-bold text-[#16211c]">Holdings</h2>
        </div>
        {!currentUserId ? (
          <div className="border border-[#c2d2c6] bg-[#f5faf6] px-5 py-10 text-center">
            <p className="text-sm text-[#36453e]">Sign in to view your positions.</p>
            <button
              type="button"
              onClick={onOpenWallet}
              className="mt-4 min-h-[40px] border border-[#16211c] bg-[#16211c] px-5 py-2 font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#f5faf6] cursor-pointer"
            >
              Sign in
            </button>
          </div>
        ) : enrichedHoldings.length === 0 ? (
          <p className="border border-[#c2d2c6] bg-[#f5faf6] px-5 py-8 text-center text-sm italic text-[#4d5e55]">
            No positions yet.
          </p>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="space-y-2.5 @xl:hidden">
              {enrichedHoldings.map(({ holding, token, valueSol, pnlSol }) => (
                <button
                  key={holding.tokenId}
                  type="button"
                  onClick={() => onSelectToken(token.id)}
                  className="flex w-full items-center justify-between gap-3 border border-[#16211c] bg-[#f5faf6] p-3.5 text-left cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="editorial-plate shrink-0 p-[2px]">
                      <TokenImage src={token.imageUrl} alt={token.name} ticker={token.ticker} fit="contain" className="h-10 w-10" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-display text-base font-bold text-[#16211c]">{token.name}</p>
                      <p className="font-mono text-[11px] text-[#4d5e55]">
                        {formatTokenAmount(holding.amount)} ${token.ticker}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <p className="text-xs font-bold text-[#16211c]">{formatSol(valueSol, 3)} SOL</p>
                    <p className={`text-[11px] font-semibold ${pnlSol >= 0 ? 'text-[#145a42]' : 'text-[#991b1b]'}`}>
                      {pnlSol >= 0 ? '+' : ''}
                      {formatSol(pnlSol, 3)}
                    </p>
                  </div>
                </button>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-x-auto border border-[#16211c] bg-[#f5faf6] @xl:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#16211c] bg-[#dfeae2] font-mono text-[10px] uppercase tracking-[0.08em] text-[#36453e]">
                    <th className="px-4 py-2.5">Coin</th>
                    <th className="px-4 py-2.5 text-right">Amount</th>
                    <th className="px-4 py-2.5 text-right">Value</th>
                    <th className="px-4 py-2.5 text-right">P&amp;L</th>
                    <th className="px-4 py-2.5 text-right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#c2d2c6]">
                  {enrichedHoldings.map(({ holding, token, valueSol, pnlSol }) => (
                    <tr key={holding.tokenId} className="even:bg-[#dfeae2]/30 hover:bg-[#dfeae2]/70">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="editorial-plate shrink-0 p-[2px]">
                            <TokenImage src={token.imageUrl} alt={token.name} ticker={token.ticker} fit="contain" className="h-9 w-9" />
                          </div>
                          <div>
                            <p className="font-display font-bold text-[#16211c]">{token.name}</p>
                            <p className="font-mono text-[11px] text-[#4d5e55]">${token.ticker}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-[#16211c] tabular-nums">
                        {formatTokenAmount(holding.amount)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#16211c] tabular-nums">
                        {formatSol(valueSol, 3)} SOL
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums ${
                          pnlSol >= 0 ? 'text-[#145a42]' : 'text-[#991b1b]'
                        }`}
                      >
                        {pnlSol >= 0 ? '+' : ''}
                        {formatSol(pnlSol, 3)} SOL
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => onSelectToken(token.id)}
                          className="font-mono text-[11px] font-semibold uppercase text-[#145a42] hover:underline cursor-pointer"
                        >
                          Trade →
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Your Launches & Payouts */}
      <section className="mt-8">
        <div className="mb-3 flex items-baseline justify-between border-b border-[#16211c] pb-1.5">
          <h2 className="font-display text-xl font-bold text-[#16211c]">Your Launches</h2>
          <button
            type="button"
            onClick={onGoLaunch}
            className="font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#145a42] hover:underline cursor-pointer"
          >
            Launch Coin
          </button>
        </div>
        {createdTokens.length === 0 ? (
          <p className="text-sm italic text-[#4d5e55]">
            Coins you launch appear here and earn {feeSplit.creatorPct}% on every trade.
          </p>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="space-y-2.5 @xl:hidden">
              {createdTokens.map((t) => {
                const rewardSol = getTokenFeeTotals(t, config.tradeFeePercent, config.creatorFeePercent).creatorSol;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onSelectToken(t.id)}
                    className="flex w-full items-center justify-between gap-3 border border-[#16211c] bg-[#f5faf6] p-3.5 text-left cursor-pointer"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="editorial-plate shrink-0 p-[2px]">
                        <TokenImage src={t.imageUrl} alt={t.name} ticker={t.ticker} fit="contain" className="h-10 w-10" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-display text-base font-bold text-[#16211c]">{t.name}</p>
                        <p className="font-mono text-[11px] text-[#4d5e55]">
                          ${t.ticker} · Vol {formatSol(t.totalVolumeSol, 1)}
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono tabular-nums">
                      <p className="text-xs font-bold text-[#145a42]">+{formatSol(rewardSol, 4)}</p>
                      <p className="text-[10px] text-[#4d5e55]">SOL</p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-x-auto border border-[#16211c] bg-[#f5faf6] @xl:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#16211c] bg-[#dfeae2] font-mono text-[10px] uppercase tracking-[0.08em] text-[#36453e]">
                    <th className="px-4 py-2.5">Coin</th>
                    <th className="px-4 py-2.5 text-right">Trades</th>
                    <th className="px-4 py-2.5 text-right">Volume</th>
                    <th className="px-4 py-2.5 text-right">Earned ({feeSplit.creatorPct}%)</th>
                    <th className="px-4 py-2.5 text-right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#c2d2c6]">
                  {createdTokens.map((t) => {
                    const rewardSol = getTokenFeeTotals(t, config.tradeFeePercent, config.creatorFeePercent).creatorSol;
                    return (
                      <tr key={t.id} className="even:bg-[#dfeae2]/30 hover:bg-[#dfeae2]/70">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <div className="editorial-plate shrink-0 p-[2px]">
                              <TokenImage src={t.imageUrl} alt={t.name} ticker={t.ticker} fit="contain" className="h-9 w-9" />
                            </div>
                            <div>
                              <p className="font-display font-bold text-[#16211c]">{t.name}</p>
                              <p className="font-mono text-[11px] text-[#4d5e55]">
                                ${t.ticker} · {t.status === 'graduated' ? 'Graduated' : `${formatSol(t.realSolRaised, 1)} / 85 SOL`}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-[#16211c] tabular-nums">{t.tradeCount}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-[#16211c] tabular-nums">
                          {formatSol(t.totalVolumeSol, 2)} SOL
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-bold text-[#145a42] tabular-nums">
                          +{formatSol(rewardSol, 4)} SOL
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => onSelectToken(t.id)}
                            className="font-mono text-[11px] font-semibold uppercase text-[#145a42] hover:underline cursor-pointer"
                          >
                            Open →
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
