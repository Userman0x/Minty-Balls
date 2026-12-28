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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#121b17]/55 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="sheet-unfold w-full max-w-md border-2 border-[#121b17] bg-[#f5faf6] p-6 shadow-[0_24px_60px_rgba(22,19,17,0.28)]">
        <div className="oxford-rule-bottom flex items-center justify-between gap-4 pb-3.5">
          <div>
            <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#53635b]">Subscribers’ Desk</p>
            <h2 id="wallet-modal-title" className="font-display text-2xl font-bold text-[#121b17]">
              Wallet &amp; Account
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-10 w-10 items-center justify-center border border-transparent text-[#53635b] hover:border-[#121b17] hover:text-[#121b17] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-3 text-sm text-[#36453e]">
          Connect a Solana wallet to mint real SPL tokens. Sign in to save sandbox trades and letters.
        </p>

        {/* Solana Wallet Section */}
        <div className="mt-5 border-t border-[#c2d2c6] pt-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#16211c]">
              Solana Wallet
            </h3>
            <div className="flex items-center border border-[#16211c] divide-x divide-[#16211c]">
              {(['devnet', 'mainnet-beta'] as SolanaNetwork[]).map((net) => (
                <button
                  key={net}
                  type="button"
                  onClick={() => onChangeNetwork(net)}
                  className={`px-2.5 py-1 font-mono text-[10px] font-semibold uppercase transition-colors whitespace-nowrap cursor-pointer ${
                    solanaNetwork === net ? 'bg-[#16211c] text-[#f5faf6]' : 'bg-[#f5faf6] text-[#36453e] hover:bg-[#dfeae2]'
                  }`}
                >
                  {net === 'devnet' ? 'Devnet' : 'Mainnet'}
                </button>
              ))}
            </div>
          </div>

          {walletAddress ? (
            <div className="mt-3 border border-[#c2d2c6] bg-[#dfeae2]/50 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-[#36453e]">
                  {walletName || 'Solana Wallet'} · {solanaNetwork === 'devnet' ? 'Devnet' : 'Mainnet-beta'}
                </span>
                <button
                  type="button"
                  onClick={onRefreshBalance}
                  aria-label="Refresh balance"
                  className="text-[#36453e] hover:text-[#16211c] cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${walletLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="font-mono text-sm font-semibold text-[#16211c]">{shortenAddress(walletAddress, 6)}</span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={copyAddress}
                    className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[#36453e] hover:text-[#16211c] cursor-pointer"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-[#145a42]" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <a
                    href={getExplorerAddressUrl(walletAddress, solanaNetwork)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[#145a42] hover:underline"
                  >
                    Explorer <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
              <div className="mt-3 flex items-baseline justify-between border-t border-[#c2d2c6] pt-3">
                <span className="font-mono text-[11px] text-[#4d5e55]">On-chain balance</span>
                <span className="font-mono text-base font-bold text-[#16211c] tabular-nums">
                  {walletBalanceSol === null ? '—' : `${formatSol(walletBalanceSol, 4)} SOL`}
                </span>
              </div>
              <button
                type="button"
                onClick={onDisconnectSolana}
                className="mt-3 w-full border border-[#16211c] bg-[#f5faf6] py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#16211c] hover:bg-[#dfeae2] cursor-pointer"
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
                className="flex w-full min-h-[44px] items-center justify-center gap-2 border border-[#16211c] bg-[#16211c] px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#f5faf6] hover:bg-[#203029] disabled:opacity-60 cursor-pointer"
              >
                <Wallet className="h-4 w-4" aria-hidden="true" />
                {walletLoading ? 'Connecting…' : 'Connect Phantom / Solflare'}
              </button>
              {walletError ? <p className="mt-2 text-xs text-[#991b1b]">{walletError}</p> : null}
              <p className="mt-2 text-xs text-[#4d5e55]">
                No wallet installed yet? You can test everything free with Sandbox mode below.
              </p>
            </div>
          )}
        </div>

        {/* Account & Free Sandbox Section */}
        <div className="mt-5 border-t border-[#c2d2c6] pt-4">
          <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#16211c]">
            Account &amp; Free Sandbox
          </h3>
          {user ? (
            <div className="mt-3 space-y-3">
              <div className="flex items-center justify-between gap-3 border border-[#c2d2c6] bg-[#dfeae2]/50 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[#16211c]">{user.displayName || 'Signed-in Trader'}</p>
                  <p className="truncate font-mono text-[11px] text-[#4d5e55]">{user.email}</p>
                </div>
                <button
                  type="button"
                  onClick={onSignOutGoogle}
                  className="inline-flex shrink-0 items-center gap-1 border border-[#c2d2c6] bg-[#f5faf6] px-2.5 py-1.5 font-mono text-[11px] font-medium text-[#16211c] hover:border-[#16211c] cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign out
                </button>
              </div>
              <div className="flex items-center justify-between gap-3 border border-[#c2d2c6] bg-[#f5faf6] px-4 py-3">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#4d5e55]">Sandbox Balance</p>
                  <p className="font-mono text-base font-bold text-[#16211c] tabular-nums">
                    {formatSol(sandboxSolBalance, 2)} SOL
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onTopUpSandbox}
                  disabled={toppingUp}
                  className="border border-[#145a42] bg-[#145a42] px-3 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#f5faf6] hover:bg-[#187153] disabled:opacity-60 whitespace-nowrap cursor-pointer"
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
                className="mt-3 flex w-full min-h-[44px] items-center justify-center border border-[#16211c] bg-[#f5faf6] px-4 py-2.5 font-mono text-xs font-semibold uppercase tracking-[0.06em] text-[#16211c] hover:bg-[#dfeae2] disabled:opacity-60 cursor-pointer"
              >
                {authLoading ? 'Signing in…' : 'Sign in with Google'}
              </button>
              {authError ? <p className="mt-2 text-xs text-[#991b1b]">{authError}</p> : null}
            </div>
          )}
        </div>

        {isAdmin && onOpenAdmin ? (
          <div className="mt-4 border-t border-[#c2d2c6] pt-3 text-right">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAdmin();
              }}
              className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#4d5e55] underline hover:text-[#16211c] cursor-pointer"
            >
              Owner settings →
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
