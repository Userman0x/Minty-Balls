import { Buffer } from 'buffer';
import {
  Connection,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from '@solana/web3.js';
import type { SolanaNetwork } from '../types';
import {
  FEE_RATE_DENOMINATOR,
  LAUNCHLAB_CONFIG_BY_NETWORK,
  LAUNCHLAB_TOKEN_DECIMALS,
  WSOL_MINT,
} from './raydiumLaunchLab';
import {
  buildCreateAtaIdempotentIx,
  deriveAssociatedTokenAddress,
  RPC_ENDPOINTS,
  type SolanaWalletProvider,
  TOKEN_PROGRAM_ID,
} from './solana';

// Official Raydium CPMM (raydium-cp-swap) program IDs
export const CPMM_PROGRAM_ID_BY_NETWORK: Record<SolanaNetwork, string> = {
  'mainnet-beta': 'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C',
  devnet: 'DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb',
};

// Verified Anchor discriminator for swap_base_input = sha256("global:swap_base_input")[0..8]
const SWAP_BASE_INPUT_DISC = Buffer.from([143, 190, 90, 218, 196, 172, 192, 115]);
const enc = new TextEncoder();

function u64Buf(val: bigint): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(val, 0);
  return b;
}

function readU64LE(data: Uint8Array, offset: number): bigint {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return view.getBigUint64(offset, true);
}

function readPubkey(data: Uint8Array, offset: number): PublicKey {
  return new PublicKey(data.slice(offset, offset + 32));
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

function ceilDiv(a: bigint, b: bigint): bigint {
  if (a <= 0n) return 0n;
  return (a + b - 1n) / b;
}

function buildSyncNativeIx(account: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [{ pubkey: account, isSigner: false, isWritable: true }],
    data: Buffer.from([17]),
  });
}

function buildCloseTokenAccountIx(account: PublicKey, destination: PublicKey, owner: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: account, isSigner: false, isWritable: true },
      { pubkey: destination, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
    ],
    data: Buffer.from([9]),
  });
}

export function getRaydiumSwapUrl(mintAddress: string): string {
  return `https://raydium.io/swap/?inputMint=sol&outputMint=${encodeURIComponent(mintAddress)}`;
}

export async function getCpmmAuthority(programId: PublicKey): Promise<PublicKey> {
  const [pda] = await PublicKey.findProgramAddress([enc.encode('vault_and_lp_mint_auth_seed')], programId);
  return pda;
}

export async function deriveCpmmPoolId(
  network: SolanaNetwork,
  mintA: PublicKey,
  mintB = WSOL_MINT
): Promise<PublicKey> {
  const programId = new PublicKey(CPMM_PROGRAM_ID_BY_NETWORK[network]);
  const ammConfig = new PublicKey(LAUNCHLAB_CONFIG_BY_NETWORK[network].cpmmConfigId);
  const bytesA = mintA.toBytes();
  const bytesB = mintB.toBytes();
  const [token0, token1] = compareBytes(bytesA, bytesB) < 0 ? [bytesA, bytesB] : [bytesB, bytesA];
  const [poolId] = await PublicKey.findProgramAddress(
    [enc.encode('pool'), ammConfig.toBytes(), token0, token1],
    programId
  );
  return poolId;
}

export interface LiveCpmmPoolSnapshot {
  poolId: string;
  network: SolanaNetwork;
  programId: string;
  ammConfig: string;
  token0Vault: string;
  token1Vault: string;
  token0Mint: string;
  token1Mint: string;
  token0Program: string;
  token1Program: string;
  observationKey: string;
  tokenMint: string;
  tokenDecimals: number;
  tokenIs0: boolean;
  reserveTokenRaw: bigint;
  reserveSolLamports: bigint;
  tradeFeeRate: bigint; // / 1_000_000
  creatorFeeRate: bigint; // / 1_000_000
  enableCreatorFee: boolean;
  creatorFeeOn: number; // 0 = Both, 1 = OnlyToken0, 2 = OnlyToken1
  totalFeePct: number;
  spotPriceSol: number;
  marketCapSol: number;
}

export interface CpmmQuote {
  side: 'buy' | 'sell';
  amountInRaw: bigint;
  amountOutRaw: bigint;
  minAmountOutRaw: bigint;
  feePct: number;
  tokenAmount: number;
  grossSolAmount: number;
  netSolAmount: number;
  feeSol: number;
  priceImpactPct: number;
}

export async function fetchCpmmPoolSnapshot(
  tokenMintAddress: string,
  network: SolanaNetwork
): Promise<LiveCpmmPoolSnapshot | null> {
  const connection = new Connection(RPC_ENDPOINTS[network], 'confirmed');
  const programId = new PublicKey(CPMM_PROGRAM_ID_BY_NETWORK[network]);
  const tokenMint = new PublicKey(tokenMintAddress);
  const poolId = await deriveCpmmPoolId(network, tokenMint, WSOL_MINT);

  const poolInfo = await connection.getAccountInfo(poolId);
  if (!poolInfo || !poolInfo.data || poolInfo.data.length < 413) {
    return null;
  }

  const d = poolInfo.data;
  const ammConfig = readPubkey(d, 8);
  const token0Vault = readPubkey(d, 72);
  const token1Vault = readPubkey(d, 104);
  const token0Mint = readPubkey(d, 168);
  const token1Mint = readPubkey(d, 200);
  const token0Program = readPubkey(d, 232);
  const token1Program = readPubkey(d, 264);
  const observationKey = readPubkey(d, 296);
  const mint0Decimals = d[331];
  const mint1Decimals = d[332];
  const protocolFees0 = readU64LE(d, 341);
  const protocolFees1 = readU64LE(d, 349);
  const fundFees0 = readU64LE(d, 357);
  const fundFees1 = readU64LE(d, 365);
  const creatorFeeOn = d[389];
  const enableCreatorFee = d[390] === 1;
  const creatorFees0 = readU64LE(d, 397);
  const creatorFees1 = readU64LE(d, 405);

  const [cfgInfo, v0Bal, v1Bal] = await Promise.all([
    connection.getAccountInfo(ammConfig),
    connection.getTokenAccountBalance(token0Vault),
    connection.getTokenAccountBalance(token1Vault),
  ]);

  let tradeFeeRate = 2500n; // 0.25% Raydium standard fallback
  let creatorFeeRate = 0n;
  if (cfgInfo && cfgInfo.data && cfgInfo.data.length >= 116) {
    tradeFeeRate = readU64LE(cfgInfo.data, 12);
    creatorFeeRate = readU64LE(cfgInfo.data, 108);
  }

  const v0Raw = BigInt(v0Bal.value.amount);
  const v1Raw = BigInt(v1Bal.value.amount);
  const r0Raw = v0Raw > protocolFees0 + fundFees0 + creatorFees0 ? v0Raw - protocolFees0 - fundFees0 - creatorFees0 : 0n;
  const r1Raw = v1Raw > protocolFees1 + fundFees1 + creatorFees1 ? v1Raw - protocolFees1 - fundFees1 - creatorFees1 : 0n;

  const tokenIs0 = token0Mint.toBase58() === tokenMint.toBase58();
  const reserveTokenRaw = tokenIs0 ? r0Raw : r1Raw;
  const reserveSolLamports = tokenIs0 ? r1Raw : r0Raw;
  const tokenDecimals = tokenIs0 ? mint0Decimals : mint1Decimals || LAUNCHLAB_TOKEN_DECIMALS;

  const solRes = Number(reserveSolLamports) / LAMPORTS_PER_SOL;
  const tokRes = Number(reserveTokenRaw) / 10 ** tokenDecimals;
  const spotPriceSol = tokRes > 0 ? solRes / tokRes : 0;
  const totalFeePct = Number(tradeFeeRate + (enableCreatorFee ? creatorFeeRate : 0n)) / 10_000;

  return {
    poolId: poolId.toBase58(),
    network,
    programId: programId.toBase58(),
    ammConfig: ammConfig.toBase58(),
    token0Vault: token0Vault.toBase58(),
    token1Vault: token1Vault.toBase58(),
    token0Mint: token0Mint.toBase58(),
    token1Mint: token1Mint.toBase58(),
    token0Program: token0Program.toBase58(),
    token1Program: token1Program.toBase58(),
    observationKey: observationKey.toBase58(),
    tokenMint: tokenMint.toBase58(),
    tokenDecimals,
    tokenIs0,
    reserveTokenRaw,
    reserveSolLamports,
    tradeFeeRate,
    creatorFeeRate: enableCreatorFee ? creatorFeeRate : 0n,
    enableCreatorFee,
    creatorFeeOn,
    totalFeePct,
    spotPriceSol,
    marketCapSol: spotPriceSol * 1_000_000_000,
  };
}

export function quoteCpmmSwapBaseIn(
  snapshot: LiveCpmmPoolSnapshot,
  side: 'buy' | 'sell',
  amountInput: number,
  slippageBps = 250
): CpmmQuote {
  const safeInput = Math.max(0, amountInput);
  const scale = 10 ** snapshot.tokenDecimals;
  const isInput0 = side === 'buy' ? !snapshot.tokenIs0 : snapshot.tokenIs0;

  const amountInRaw =
    side === 'buy'
      ? BigInt(Math.floor(safeInput * LAMPORTS_PER_SOL))
      : BigInt(Math.floor(safeInput * scale));

  const resIn = side === 'buy' ? snapshot.reserveSolLamports : snapshot.reserveTokenRaw;
  const resOut = side === 'buy' ? snapshot.reserveTokenRaw : snapshot.reserveSolLamports;

  if (amountInRaw <= 0n || resIn <= 0n || resOut <= 0n) {
    return {
      side,
      amountInRaw: 0n,
      amountOutRaw: 0n,
      minAmountOutRaw: 0n,
      feePct: snapshot.totalFeePct,
      tokenAmount: 0,
      grossSolAmount: side === 'buy' ? safeInput : 0,
      netSolAmount: 0,
      feeSol: 0,
      priceImpactPct: 0,
    };
  }

  const creatorOnInput =
    snapshot.enableCreatorFee &&
    snapshot.creatorFeeRate > 0n &&
    (snapshot.creatorFeeOn === 0 || (snapshot.creatorFeeOn === 1 && isInput0) || (snapshot.creatorFeeOn === 2 && !isInput0));

  const creatorOnOutput =
    snapshot.enableCreatorFee &&
    snapshot.creatorFeeRate > 0n &&
    !creatorOnInput &&
    ((snapshot.creatorFeeOn === 1 && !isInput0) || (snapshot.creatorFeeOn === 2 && isInput0));

  const tradeFee = ceilDiv(amountInRaw * snapshot.tradeFeeRate, FEE_RATE_DENOMINATOR);
  const inputCreatorFee = creatorOnInput ? ceilDiv(amountInRaw * snapshot.creatorFeeRate, FEE_RATE_DENOMINATOR) : 0n;
  const effectiveIn = amountInRaw > tradeFee + inputCreatorFee ? amountInRaw - tradeFee - inputCreatorFee : 0n;

  let amountOutRaw = effectiveIn > 0n ? (effectiveIn * resOut) / (resIn + effectiveIn) : 0n;
  let outputCreatorFee = 0n;
  if (creatorOnOutput && amountOutRaw > 0n) {
    outputCreatorFee = ceilDiv(amountOutRaw * snapshot.creatorFeeRate, FEE_RATE_DENOMINATOR);
    amountOutRaw = amountOutRaw > outputCreatorFee ? amountOutRaw - outputCreatorFee : 0n;
  }

  const minAmountOutRaw = amountOutRaw > 0n ? (amountOutRaw * BigInt(Math.max(1, 10_000 - slippageBps))) / 10_000n : 1n;

  const grossSolAmount =
    side === 'buy'
      ? Number(amountInRaw) / LAMPORTS_PER_SOL
      : Number(amountOutRaw) / LAMPORTS_PER_SOL / Math.max(0.01, 1 - snapshot.totalFeePct / 100);
  const netSolAmount = side === 'buy' ? Number(amountInRaw) / LAMPORTS_PER_SOL : Number(amountOutRaw) / LAMPORTS_PER_SOL;
  const feeSol =
    side === 'buy'
      ? Number(tradeFee + inputCreatorFee) / LAMPORTS_PER_SOL
      : grossSolAmount * (snapshot.totalFeePct / 100);
  const tokenAmount = side === 'buy' ? Number(amountOutRaw) / scale : Number(amountInRaw) / scale;

  const spotPrice = Number(resOut) / Number(resIn);
  const execPrice = Number(amountOutRaw) / Number(effectiveIn > 0n ? effectiveIn : 1n);
  const priceImpactPct = spotPrice > 0 ? Math.max(0, Math.min(100, ((spotPrice - execPrice) / spotPrice) * 100)) : 0;

  return {
    side,
    amountInRaw,
    amountOutRaw,
    minAmountOutRaw,
    feePct: snapshot.totalFeePct,
    tokenAmount,
    grossSolAmount,
    netSolAmount,
    feeSol,
    priceImpactPct,
  };
}

/**
 * Executes a zero-extra-cost direct swap on a graduated Raydium CPMM pool.
 * Wraps/unwraps WSOL atomically in the same transaction; user pays only standard Solana gas + Raydium pool fee.
 */
export async function executeCpmmSwap(params: {
  provider: SolanaWalletProvider;
  ownerAddress: string;
  snapshot: LiveCpmmPoolSnapshot;
  side: 'buy' | 'sell';
  amountInput: number;
  slippageBps?: number;
}): Promise<{ signature: string; quote: CpmmQuote; nextSnapshot: LiveCpmmPoolSnapshot | null }> {
  const { provider, ownerAddress, snapshot, side, amountInput, slippageBps = 250 } = params;
  const quote = quoteCpmmSwapBaseIn(snapshot, side, amountInput, slippageBps);
  if (quote.amountInRaw <= 0n || quote.amountOutRaw <= 0n) {
    throw new Error('Enter a valid amount greater than zero.');
  }

  const programId = new PublicKey(snapshot.programId);
  const authority = await getCpmmAuthority(programId);
  const owner = new PublicKey(ownerAddress);
  const tokenMint = new PublicKey(snapshot.tokenMint);
  const tokenProg = new PublicKey(snapshot.tokenIs0 ? snapshot.token0Program : snapshot.token1Program);
  const wsolProg = new PublicKey(snapshot.tokenIs0 ? snapshot.token1Program : snapshot.token0Program);
  const tokenVault = new PublicKey(snapshot.tokenIs0 ? snapshot.token0Vault : snapshot.token1Vault);
  const wsolVault = new PublicKey(snapshot.tokenIs0 ? snapshot.token1Vault : snapshot.token0Vault);

  const userTokenAta = await deriveAssociatedTokenAddress(owner, tokenMint);
  const userWsolAta = await deriveAssociatedTokenAddress(owner, WSOL_MINT);

  const inputAccount = side === 'buy' ? userWsolAta : userTokenAta;
  const outputAccount = side === 'buy' ? userTokenAta : userWsolAta;
  const inputVault = side === 'buy' ? wsolVault : tokenVault;
  const outputVault = side === 'buy' ? tokenVault : wsolVault;
  const inputProg = side === 'buy' ? wsolProg : tokenProg;
  const outputProg = side === 'buy' ? tokenProg : wsolProg;
  const inputMint = side === 'buy' ? WSOL_MINT : tokenMint;
  const outputMint = side === 'buy' ? tokenMint : WSOL_MINT;

  const tx = new Transaction();
  tx.add(
    buildCreateAtaIdempotentIx(owner, userTokenAta, owner, tokenMint),
    buildCreateAtaIdempotentIx(owner, userWsolAta, owner, WSOL_MINT)
  );

  if (side === 'buy') {
    tx.add(
      SystemProgram.transfer({
        fromPubkey: owner,
        toPubkey: userWsolAta,
        lamports: quote.amountInRaw,
      }),
      buildSyncNativeIx(userWsolAta)
    );
  }

  const swapData = Buffer.concat([
    SWAP_BASE_INPUT_DISC,
    u64Buf(quote.amountInRaw),
    u64Buf(quote.minAmountOutRaw),
  ]);

  tx.add(
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: owner, isSigner: true, isWritable: false },
        { pubkey: authority, isSigner: false, isWritable: false },
        { pubkey: new PublicKey(snapshot.ammConfig), isSigner: false, isWritable: false },
        { pubkey: new PublicKey(snapshot.poolId), isSigner: false, isWritable: true },
        { pubkey: inputAccount, isSigner: false, isWritable: true },
        { pubkey: outputAccount, isSigner: false, isWritable: true },
        { pubkey: inputVault, isSigner: false, isWritable: true },
        { pubkey: outputVault, isSigner: false, isWritable: true },
        { pubkey: inputProg, isSigner: false, isWritable: false },
        { pubkey: outputProg, isSigner: false, isWritable: false },
        { pubkey: inputMint, isSigner: false, isWritable: false },
        { pubkey: outputMint, isSigner: false, isWritable: false },
        { pubkey: new PublicKey(snapshot.observationKey), isSigner: false, isWritable: true },
      ],
      data: swapData,
    }),
    buildCloseTokenAccountIx(userWsolAta, owner, owner)
  );

  const connection = new Connection(RPC_ENDPOINTS[snapshot.network], 'confirmed');
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = owner;

  const signedTx = await provider.signTransaction(tx);
  const rawTx = await signedTx.serialize();
  const signature = await connection.sendRawTransaction(rawTx, { skipPreflight: false });
  await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed');

  const nextSnapshot = await fetchCpmmPoolSnapshot(snapshot.tokenMint, snapshot.network).catch(() => snapshot);
  return { signature, quote, nextSnapshot };
}
