import type { User } from 'firebase/auth';
import { Check, Copy, ExternalLink, LogOut, RefreshCw, Wallet, X } from 'lucide-react';
import { useState } from 'react';
import { formatSol } from '../lib/bondingCurve';
import { getExplorerAddressUrl, shortenAddress } from '../lib/solana';
import type { SolanaNetwork } from '../types';

interface WalletModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  authLoading: boolean;
  authError?: string;
  onSignInGoogle: () => void;
  onSignOutGoogle: () => void;
  walletAddress: string;
  walletName: string;
  walletBalanceSol: number | null;
  walletLoading: boolean;
  walletError: string;
  solanaNetwork: SolanaNetwork;
  onChangeNetwork: (n: SolanaNetwork) => void;
  onConnectSolana: () => void;
  onDisconnectSolana: () => void;
  onRefreshBalance: () => void;
  sandboxSolBalance: number;
  onTopUpSandbox: () => void;
  toppingUp: boolean;
  isAdmin?: boolean;
  onOpenAdmin?: () => void;
}

export function WalletModal({
  open,
  onClose,
  user,
  authLoading,
  authError = '',
  onSignInGoogle,
  onSignOutGoogle,
  walletAddress,
  walletName,
  walletBalanceSol,
  walletLoading,
  walletError,
  solanaNetwork,
  onChangeNetwork,
  onConnectSolana,
  onDisconnectSolana,
  onRefreshBalance,
  sandboxSolBalance,
  onTopUpSandbox,
  toppingUp,
  isAdmin = false,
  onOpenAdmin,
}: WalletModalProps) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const copyAddress = () => {
    if (!walletAddress) return;
    navigator.clipboard?.writeText(walletAddress);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1c1917]/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md border-2 border-[#1c1917] bg-[#fbf9f4] p-6">
        <div className="flex items-center justify-between gap-4 border-b border-[#1c1917] pb-3">
          <h2 id="wallet-modal-title" className="font-display text-2xl font-bold text-[#1c1917]">
            Wallet &amp; Account
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-10 w-10 items-center justify-center border border-transparent text-[#57534e] hover:border-[#1c1917] hover:text-[#1c1917] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-3 text-sm text-[#44403c]">
          Connect a Solana wallet to mint real SPL tokens. Sign in to save sandbox trades and letters.
        </p>

        {/* Solana Wallet Section */}
        <div className="mt-5 border-t border-[#cfc7b4] pt-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#1c1917]">
              Solana Wallet
            </h3>
            <div className="flex items-center border border-[#1c1917] divide-x divide-[#1c1917]">
              {(['devnet', 'mainnet-beta'] as SolanaNetwork[]).map((net) => (
                <button
                  key={net}
                  type="button"
                  onClick={() => onChangeNetwork(net)}
                  className={`px-2.5 py-1 font-mono text-[10px] font-semibold uppercase transition-colors whitespace-nowrap cursor-pointer ${
                    solanaNetwork === net ? 'bg-[#1c1917] text-[#fbf9f4]' : 'bg-[#fbf9f4] text-[#44403c] hover:bg-[#ece6d8]'
                  }`}
                >
                  {net === 'devnet' ? 'Devnet' : 'Mainnet'}
                </button>
              ))}
            </div>
          </div>

          {walletAddress ? (
            <div className="mt-3 border border-[#cfc7b4] bg-[#ece6d8]/50 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-[#44403c]">
                  {walletName || 'Solana Wallet'} · {solanaNetwork === 'devnet' ? 'Devnet' : 'Mainnet-beta'}
                </span>
                <button
                  type="button"
                  onClick={onRefreshBalance}
                  aria-label="Refresh balance"
                  className="text-[#44403c] hover:text-[#1c1917] cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${walletLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="font-mono text-sm font-semibold text-[#1c1917]">{shortenAddress(walletAddress, 6)}</span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={copyAddress}
                    className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[#44403c] hover:text-[#1c1917] cursor-pointer"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-[#14532d]" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <a
                    href={getExplorerAddressUrl(walletAddress, solanaNetwork)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[#14532d] hover:underline"
                  >
                    Explorer <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
              <div className="mt-3 flex items-baseline justify-between border-t border-[#cfc7b4] pt-3">
                <span className="font-mono text-[11px] text-[#57534e]">On-chain balance</span>
                <span className="font-mono text-base font-bold text-[#1c1917] tabular-nums">
                  {walletBalanceSol === null ? '—' : `${formatSol(walletBalanceSol, 4)} SOL`}
                </span>
              </div>
              <button
                type="button"
                onClick={onDisconnectSolana}
                className="mt-3 w-full border border-[#1c1917] bg-[#fbf9f4] py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#1c1917] hover:bg-[#ece6d8] cursor-pointer"
              >
                Disconnect Solana Wallet
              </button>
            </div>
          ) : (
            <div className="mt-3">
              <button
                type="button"
                onClick={onConnectSolana}
                disabled={walletLoading}
                className="flex w-full min-h-[44px] items-center justify-center gap-2 border border-[#1c1917] bg-[#1c1917] px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#fbf9f4] hover:bg-[#292524] disabled:opacity-60 cursor-pointer"
              >
                <Wallet className="h-4 w-4" aria-hidden="true" />
                {walletLoading ? 'Connecting…' : 'Connect Phantom / Solflare'}
              </button>
              {walletError ? <p className="mt-2 text-xs text-[#991b1b]">{walletError}</p> : null}
              <p className="mt-2 text-xs text-[#57534e]">
                No wallet installed yet? You can test everything free with Sandbox mode below.
              </p>
            </div>
          )}
        </div>

        {/* Account & Free Sandbox Section */}
        <div className="mt-5 border-t border-[#cfc7b4] pt-4">
          <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#1c1917]">
            Account &amp; Free Sandbox
          </h3>
          {user ? (
            <div className="mt-3 space-y-3">
              <div className="flex items-center justify-between gap-3 border border-[#cfc7b4] bg-[#ece6d8]/50 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#1c1917]">{user.displayName || 'Signed-in Trader'}</p>
                  <p className="truncate font-mono text-[11px] text-[#57534e]">{user.email}</p>
                </div>
                <button
                  type="button"
                  onClick={onSignOutGoogle}
                  className="inline-flex shrink-0 items-center gap-1 border border-[#cfc7b4] bg-[#fbf9f4] px-2.5 py-1.5 font-mono text-[11px] font-medium text-[#1c1917] hover:border-[#1c1917] cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign out
                </button>
              </div>
              <div className="flex items-center justify-between gap-3 border border-[#cfc7b4] bg-[#fbf9f4] px-4 py-3">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#57534e]">Sandbox Balance</p>
                  <p className="font-mono text-base font-bold text-[#1c1917] tabular-nums">
                    {formatSol(sandboxSolBalance, 2)} SOL
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onTopUpSandbox}
                  disabled={toppingUp}
                  className="border border-[#14532d] bg-[#14532d] px-3 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#fbf9f4] hover:bg-[#166534] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                >
                  {toppingUp ? 'Adding…' : '+10 Test SOL'}
                </button>
              </div>
            </div>
          ) : (
            <div>
              <button
                type="button"
                onClick={onSignInGoogle}
                disabled={authLoading}
                className="mt-3 flex w-full min-h-[44px] items-center justify-center border border-[#1c1917] bg-[#fbf9f4] px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#1c1917] hover:bg-[#ece6d8] disabled:opacity-60 cursor-pointer"
              >
                {authLoading ? 'Signing in…' : 'Sign in with Google'}
              </button>
              {authError ? <p className="mt-2 text-xs text-[#991b1b]">{authError}</p> : null}
            </div>
          )}
        </div>

        {isAdmin && onOpenAdmin ? (
          <div className="mt-4 border-t border-[#cfc7b4] pt-3 text-right">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAdmin();
              }}
              className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#57534e] underline hover:text-[#1c1917] cursor-pointer"
            >
              Owner settings →
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
