import { Buffer } from 'buffer';
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from '@solana/web3.js';
import type { SolanaNetwork } from '../types';
import { SOLANA_ADDRESS_PATTERN } from '../types';

export const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
const MINT_ACCOUNT_SIZE = 82;
const DEFAULT_DECIMALS = 6;
const TOTAL_SUPPLY_WHOLE = 1_000_000_000n;

export const RPC_ENDPOINTS: Record<SolanaNetwork, string> = {
  devnet: 'https://api.devnet.solana.com',
  'mainnet-beta': 'https://api.mainnet-beta.solana.com',
};

export interface SolanaWalletProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  isBackpack?: boolean;
  publicKey?: PublicKey | null;
  connect: () => Promise<{ publicKey: PublicKey }>;
  disconnect: () => Promise<void>;
  signTransaction: (tx: Transaction) => Promise<Transaction>;
}

export type DetectedWalletName = 'Phantom' | 'Solflare' | 'Backpack' | 'Solana Wallet';

declare global {
  interface Window {
    phantom?: { solana?: SolanaWalletProvider };
    solflare?: SolanaWalletProvider;
    backpack?: { solana?: SolanaWalletProvider };
    solana?: SolanaWalletProvider;
  }
}

export function detectWallet(): { name: DetectedWalletName; provider: SolanaWalletProvider } | null {
  if (typeof window === 'undefined') return null;
  if (window.phantom?.solana?.isPhantom) {
    return { name: 'Phantom', provider: window.phantom.solana };
  }
  if (window.solflare?.isSolflare) {
    return { name: 'Solflare', provider: window.solflare };
  }
  if (window.backpack?.solana) {
    return { name: 'Backpack', provider: window.backpack.solana };
  }
  if (window.solana && typeof window.solana.connect === 'function') {
    const name: DetectedWalletName = window.solana.isPhantom ? 'Phantom' : 'Solana Wallet';
    return { name, provider: window.solana };
  }
  return null;
}

export function isValidSolanaAddress(address: string): boolean {
  if (!address || !SOLANA_ADDRESS_PATTERN.test(address.trim())) return false;
  try {
    new PublicKey(address.trim());
    return true;
  } catch {
    return false;
  }
}

export function shortenAddress(address: string, chars = 4): string {
  if (!address) return '';
  if (address.length <= chars * 2 + 3) return address;
  return `${address.slice(0, chars)}…${address.slice(-chars)}`;
}

export function getExplorerAddressUrl(address: string, network: SolanaNetwork): string {
  const cluster = network === 'devnet' ? '?cluster=devnet' : '';
  return `https://explorer.solana.com/address/${address}${cluster}`;
}

export function getExplorerTxUrl(signature: string, network: SolanaNetwork): string {
  const cluster = network === 'devnet' ? '?cluster=devnet' : '';
  return `https://explorer.solana.com/tx/${signature}${cluster}`;
}

export function getSolscanTokenUrl(address: string, network: SolanaNetwork): string {
  const cluster = network === 'devnet' ? '?cluster=devnet' : '';
  return `https://solscan.io/token/${address}${cluster}`;
}

export function getSolscanAccountUrl(address: string, network: SolanaNetwork): string {
  const cluster = network === 'devnet' ? '?cluster=devnet' : '';
  return `https://solscan.io/account/${address}${cluster}`;
}

export function getSolscanTxUrl(signature: string, network: SolanaNetwork): string {
  const cluster = network === 'devnet' ? '?cluster=devnet' : '';
  return `https://solscan.io/tx/${signature}${cluster}`;
}

export async function fetchWalletBalanceSol(address: string, network: SolanaNetwork): Promise<number> {
  const connection = new Connection(RPC_ENDPOINTS[network], 'confirmed');
  const lamports = await connection.getBalance(new PublicKey(address));
  return Number(lamports) / LAMPORTS_PER_SOL;
}

export async function deriveAssociatedTokenAddress(owner: PublicKey, mint: PublicKey): Promise<PublicKey> {
  const [ata] = await PublicKey.findProgramAddress(
    [owner.toBytes(), TOKEN_PROGRAM_ID.toBytes(), mint.toBytes()],
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  return ata;
}

// Raw SPL Token instructions keep the browser bundle clean without WASM/bigint-buffer pitfalls
function buildInitializeMint2Ix(mint: PublicKey, decimals: number, mintAuthority: PublicKey): TransactionInstruction {
  const data = Buffer.alloc(1 + 1 + 32 + 1);
  data.writeUInt8(20, 0); // InitializeMint2 discriminator
  data.writeUInt8(decimals, 1);
  data.set(mintAuthority.toBytes(), 2);
  data.writeUInt8(0, 34); // freezeAuthority = COption::None
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [{ pubkey: mint, isSigner: false, isWritable: true }],
    data,
  });
}

export function buildCreateAtaIdempotentIx(payer: PublicKey, ata: PublicKey, owner: PublicKey, mint: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: false, isWritable: false },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data: Buffer.from([1]), // CreateIdempotent discriminator
  });
}

function buildMintToIx(mint: PublicKey, destination: PublicKey, authority: PublicKey, amountRaw: bigint): TransactionInstruction {
  const data = Buffer.alloc(9);
  data.writeUInt8(7, 0); // MintTo discriminator
  data.writeBigUInt64LE(amountRaw, 1);
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: authority, isSigner: true, isWritable: false },
    ],
    data,
  });
}

function buildRevokeMintAuthorityIx(mint: PublicKey, currentAuthority: PublicKey): TransactionInstruction {
  const data = Buffer.from([6, 0, 0]); // SetAuthority, MintTokens(0), COption::None(0)
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: mint, isSigner: false, isWritable: true },
      { pubkey: currentAuthority, isSigner: true, isWritable: false },
    ],
    data,
  });
}

export interface RealMintParams {
  provider: SolanaWalletProvider;
  payerAddress: string;
  network: SolanaNetwork;
  revokeMintAuthority: boolean;
  feeWalletAddress?: string;
  launchFeeSol?: number;
}

export interface RealMintResult {
  mintAddress: string;
  signature: string;
  explorerUrl: string;
}

/**
 * Mints a real SPL token directly from the creator's connected Solana wallet.
 * The creator pays network rent (~0.003-0.01 SOL) so hosting costs remain zero.
 */
export async function createRealSplToken(params: RealMintParams): Promise<RealMintResult> {
  const { provider, payerAddress, network, revokeMintAuthority, feeWalletAddress, launchFeeSol = 0 } = params;
  const connection = new Connection(RPC_ENDPOINTS[network], 'confirmed');
  const payer = new PublicKey(payerAddress);
  const mintKeypair = await Keypair.generate();
  const mintRentLamports = await connection.getMinimumBalanceForRentExemption(MINT_ACCOUNT_SIZE);
  const ata = await deriveAssociatedTokenAddress(payer, mintKeypair.publicKey);
  const supplyRaw = TOTAL_SUPPLY_WHOLE * 10n ** BigInt(DEFAULT_DECIMALS);

  const tx = new Transaction();
  tx.add(
    SystemProgram.createAccount({
      fromPubkey: payer,
      newAccountPubkey: mintKeypair.publicKey,
      space: MINT_ACCOUNT_SIZE,
      lamports: mintRentLamports,
      programId: TOKEN_PROGRAM_ID,
    }),
    buildInitializeMint2Ix(mintKeypair.publicKey, DEFAULT_DECIMALS, payer),
    buildCreateAtaIdempotentIx(payer, ata, payer, mintKeypair.publicKey),
    buildMintToIx(mintKeypair.publicKey, ata, payer, supplyRaw)
  );

  if (revokeMintAuthority) {
    tx.add(buildRevokeMintAuthorityIx(mintKeypair.publicKey, payer));
  }

  // Optional zero-overhead launch fee routed straight to the platform owner's Solana wallet
  if (feeWalletAddress && launchFeeSol > 0 && isValidSolanaAddress(feeWalletAddress) && feeWalletAddress !== payerAddress) {
    const lamports = Math.round(launchFeeSol * LAMPORTS_PER_SOL);
    if (lamports > 0) {
      tx.add(
        SystemProgram.transfer({
          fromPubkey: payer,
          toPubkey: new PublicKey(feeWalletAddress),
          lamports,
        })
      );
    }
  }

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = payer;
  await tx.partialSign(mintKeypair);

  const signedTx = await provider.signTransaction(tx);
  const rawTx = await signedTx.serialize();
  const signature = await connection.sendRawTransaction(rawTx, { skipPreflight: false });
  await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed');

  const mintAddress = mintKeypair.publicKey.toBase58();
  return {
    mintAddress,
    signature,
    explorerUrl: getExplorerAddressUrl(mintAddress, network),
  };
}
