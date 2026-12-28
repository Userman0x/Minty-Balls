import type { SolanaNetwork } from '../types';

export type ClaimKind = 'creator' | 'platform';

export interface ClaimReceipt {
  kind: ClaimKind;
  network: SolanaNetwork;
  address: string;
  amountSol: number;
  signature: string;
  claimedAtMs: number;
}

const STORAGE_KEY = 'minty_claim_receipts_v1';

function makeKey(kind: ClaimKind, network: SolanaNetwork, address: string): string {
  return `${kind}:${network}:${address}`;
}

function readAll(): Record<string, ClaimReceipt> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, ClaimReceipt>;
  } catch {
    return {};
  }
}

export function getLastClaimReceipt(
  kind: ClaimKind,
  network: SolanaNetwork,
  address: string
): ClaimReceipt | null {
  if (!address) return null;
  const all = readAll();
  return all[makeKey(kind, network, address)] || null;
}

export function recordClaimReceipt(receipt: ClaimReceipt): void {
  if (typeof window === 'undefined' || !receipt.address) return;
  try {
    const all = readAll();
    all[makeKey(receipt.kind, receipt.network, receipt.address)] = receipt;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}
