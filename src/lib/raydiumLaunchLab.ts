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
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  buildCreateAtaIdempotentIx,
  deriveAssociatedTokenAddress,
  getExplorerAddressUrl,
  getExplorerTxUrl,
  isValidSolanaAddress,
  RPC_ENDPOINTS,
  type SolanaWalletProvider,
  TOKEN_PROGRAM_ID,
} from './solana';

// Official Raydium LaunchLab addresses verified against @raydium-io/raydium-sdk-v2@0.2.89-alpha
export const LAUNCHLAB_CONFIG_BY_NETWORK: Record<
  SolanaNetwork,
  {
    programId: string;
    auth: string;
    defaultPlatformId: string;
    globalConfigId: string;
    cpmmConfigId: string;
    platformFeeVaultAuth: string;
    creatorFeeVaultAuth: string;
  }
> = {
  'mainnet-beta': {
    programId: 'LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj',
    auth: 'WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh',
    defaultPlatformId: '4Bu96XjU84XjPDSpveTVf6LYGCkfW5FK7SNkREWcEfV4',
    globalConfigId: '6s1xP3hpbAfFoNtUNF8mfHsjr2Bd97JxFJRWLbL6aHuX',
    cpmmConfigId: 'D4FPEruKEHrG5TenZ2mpDGEfu1iUvTiqBxvpU8HLBvC2',
    platformFeeVaultAuth: '56XVRVAsgWv6ADaxzoNnbL38LMoWKM5WiSAhrAWUbd2p',
    creatorFeeVaultAuth: '9sHpTfmVpCfP2zexRNK6j38NBchMv1RWpdXPK5NEcZan',
  },
  devnet: {
    programId: 'DRay6fNdQ5J82H7xV6uq2aV3mNrUZ1J4PgSKsWgptcm6',
    auth: '5xqNaZXX5eUi4p5HU4oz9i5QnwRNT2y6oN7yyn4qENeq',
    defaultPlatformId: '2Jx4KTDrVSdWNazuGpcA8n3ZLTRGGBDxAWhuKe2Xcj2a',
    globalConfigId: '7ZR4zD7PYfY2XxoG1Gxcy2EgEeGYrpxrwzPuwdUBssEt',
    cpmmConfigId: '5MxLgy9oPdTC3YgkiePHqr3EoCRD9uLVYRQS2ANAs7wy',
    platformFeeVaultAuth: '9JkxvRLjBnnjxmdQQ8iZVP3GUFfe4xtXNRigkPPZ8wyd',
    creatorFeeVaultAuth: 'AnWhtzWn6RxXXYAJW3UCMYvyvC7hGNWHUJzVWKfT2GBX',
  },
};

export const WSOL_MINT = new PublicKey('So11111111111111111111111111111111111111112');
export const METAPLEX_METADATA_PROGRAM_ID = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s');
export const SYSVAR_RENT_PUBKEY = new PublicKey('SysvarRent111111111111111111111111111111111');

// Raydium LaunchLab fee & curve constants
export const FEE_RATE_DENOMINATOR = 1_000_000n;
export const RAYDIUM_PROTOCOL_FEE_PERCENT = 0.25; // mandatory 0.25% (2,500 / 1,000,000)
export const LAUNCHLAB_TOTAL_SUPPLY_RAW = 1_000_000_000_000_000n; // 1B tokens * 10^6
export const LAUNCHLAB_CURVE_SELL_RAW = 793_100_000_000_000n; // 793.1M tokens * 10^6
export const LAUNCHLAB_FUNDRAISING_LAMPORTS = 85_000_000_000n; // 85 SOL
export const LAUNCHLAB_TOKEN_DECIMALS = 6;

// Verified Anchor instruction discriminators from @raydium-io/raydium-sdk-v2
const DISC = {
  initializeV2: Buffer.from([67, 153, 175, 39, 218, 16, 38, 32]),
  buyExactIn: Buffer.from([250, 234, 13, 123, 213, 156, 19, 236]),
  sellExactIn: Buffer.from([149, 39, 222, 155, 211, 124, 152, 26]),
  createPlatformConfig: Buffer.from([176, 90, 196, 175, 253, 113, 220, 20]),
  claimPlatformFeeFromVault: Buffer.from([117, 241, 198, 168, 248, 218, 80, 29]),
  claimCreatorFee: Buffer.from([26, 97, 138, 203, 132, 171, 141, 252]),
} as const;

const enc = new TextEncoder();

// --- Binary helpers (zero bn.js dependency) ---

function u8Buf(val: number): Buffer {
  const b = Buffer.alloc(1);
  b.writeUInt8(val, 0);
  return b;
}

function u64Buf(val: bigint): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(val, 0);
  return b;
}

function borshStrBuf(str: string): Buffer {
  const bytes = Buffer.from(enc.encode(str));
  const len = Buffer.alloc(4);
  len.writeUInt32LE(bytes.length, 0);
  return Buffer.concat([len, bytes]);
}

function readU64LE(data: Uint8Array, offset: number): bigint {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return view.getBigUint64(offset, true);
}

function readPubkey(data: Uint8Array, offset: number): PublicKey {
  return new PublicKey(data.slice(offset, offset + 32));
}

function readFixedUtf8(data: Uint8Array, offset: number, length: number): string {
  const slice = data.slice(offset, offset + length);
  const zeroIdx = slice.indexOf(0);
  const clean = zeroIdx >= 0 ? slice.slice(0, zeroIdx) : slice;
  return new TextDecoder().decode(clean).trim();
}

function ceilDiv(a: bigint, b: bigint): bigint {
  if (a <= 0n) return 0n;
  return (a + b - 1n) / b;
}

// --- SPL Token helper instructions ---

function buildSyncNativeIx(account: PublicKey): TransactionInstruction {
  return new TransactionInstruction({
    programId: TOKEN_PROGRAM_ID,
    keys: [{ pubkey: account, isSigner: false, isWritable: true }],
    data: Buffer.from([17]), // SyncNative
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
    data: Buffer.from([9]), // CloseAccount
  });
}

// --- Raydium LaunchLab PDA derivations ---

export async function getPdaLaunchpadAuth(programId: PublicKey): Promise<PublicKey> {
  const [pda] = await PublicKey.findProgramAddress([enc.encode('vault_auth_seed')], programId);
  return pda;
}

export async function getPdaCpiEvent(programId: PublicKey): Promise<PublicKey> {
  const [pda] = await PublicKey.findProgramAddress([enc.encode('__event_authority')], programId);
  return pda;
}

export async function getPdaLaunchpadPoolId(programId: PublicKey, mintA: PublicKey, mintB = WSOL_MINT): Promise<PublicKey> {
  const [pda] = await PublicKey.findProgramAddress(
    [enc.encode('pool'), mintA.toBytes(), mintB.toBytes()],
    programId
  );
  return pda;
}

export async function getPdaLaunchpadVaultId(programId: PublicKey, poolId: PublicKey, mint: PublicKey): Promise<PublicKey> {
  const [pda] = await PublicKey.findProgramAddress(
    [enc.encode('pool_vault'), poolId.toBytes(), mint.toBytes()],
    programId
  );
  return pda;
}

export async function getPdaPlatformId(programId: PublicKey, platformAdmin: PublicKey): Promise<PublicKey> {
  const [pda] = await PublicKey.findProgramAddress(
    [enc.encode('platform_config'), platformAdmin.toBytes()],
    programId
  );
  return pda;
}

export async function getPdaPlatformVault(programId: PublicKey, platformId: PublicKey, mintB = WSOL_MINT): Promise<PublicKey> {
  const [pda] = await PublicKey.findProgramAddress(
    [enc.encode('platform_fee_vault_seed'), platformId.toBytes(), mintB.toBytes()],
    programId
  );
  return pda;
}

export async function getPdaCreatorVault(programId: PublicKey, creator: PublicKey, mintB = WSOL_MINT): Promise<PublicKey> {
  const [pda] = await PublicKey.findProgramAddress(
    [enc.encode('creator_fee_vault_seed'), creator.toBytes(), mintB.toBytes()],
    programId
  );
  return pda;
}

export async function getPdaPlatformFeeVaultAuth(programId: PublicKey): Promise<PublicKey> {
  const [pda] = await PublicKey.findProgramAddress([enc.encode('platform_fee_vault_auth_seed')], programId);
  return pda;
}

export async function getPdaCreatorFeeVaultAuth(programId: PublicKey): Promise<PublicKey> {
  const [pda] = await PublicKey.findProgramAddress([enc.encode('creator_fee_vault_auth_seed')], programId);
  return pda;
}

export async function getPdaMetadata(mint: PublicKey): Promise<PublicKey> {
  const [pda] = await PublicKey.findProgramAddress(
    [enc.encode('metadata'), METAPLEX_METADATA_PROGRAM_ID.toBytes(), mint.toBytes()],
    METAPLEX_METADATA_PROGRAM_ID
  );
  return pda;
}

// --- Decoded On-Chain Account Interfaces ---

export interface DecodedLaunchLabConfig {
  tradeFeeRate: bigint; // out of 1_000_000
  migrateFee: bigint;
  mintB: PublicKey;
}

export interface DecodedLaunchLabPlatform {
  address: string;
  platformClaimFeeWallet: string;
  platformLockNftWallet: string;
  platformFeeRate: bigint; // out of 1_000_000
  creatorFeeRate: bigint; // out of 1_000_000
  burnScale: bigint;
  name: string;
  web: string;
}

export interface DecodedLaunchLabPool {
  poolId: string;
  status: number; // 0 = active bonding curve, 1+ = migrating / graduated
  mintDecimalsA: number;
  mintDecimalsB: number;
  supply: bigint;
  totalSellA: bigint;
  virtualA: bigint;
  virtualB: bigint;
  realA: bigint;
  realB: bigint;
  totalFundRaisingB: bigint;
  protocolFee: bigint;
  platformFee: bigint;
  migrateFee: bigint;
  configId: string;
  platformId: string;
  mintA: string;
  mintB: string;
  vaultA: string;
  vaultB: string;
  creator: string;
}

export interface LiveLaunchLabPoolSnapshot {
  pool: DecodedLaunchLabPool;
  protocolFeeRate: bigint;
  platformFeeRate: bigint;
  creatorFeeRate: bigint;
  totalFeePct: number;
  protocolFeePct: number;
  platformFeePct: number;
  creatorFeePct: number;
  virtualSolReserve: number;
  virtualTokenReserve: number;
  realSolRaised: number;
  graduationTargetSol: number;
  spotPriceSol: number;
  marketCapSol: number;
  graduated: boolean;
}

function decodeLaunchLabConfig(data: Uint8Array): DecodedLaunchLabConfig {
  return {
    migrateFee: readU64LE(data, 19),
    tradeFeeRate: readU64LE(data, 27),
    mintB: readPubkey(data, 83),
  };
}

function decodeLaunchLabPlatform(address: string, data: Uint8Array): DecodedLaunchLabPlatform {
  return {
    address,
    platformClaimFeeWallet: readPubkey(data, 16).toBase58(),
    platformLockNftWallet: readPubkey(data, 48).toBase58(),
    burnScale: readU64LE(data, 96),
    platformFeeRate: readU64LE(data, 104),
    name: readFixedUtf8(data, 112, 64),
    web: readFixedUtf8(data, 176, 256),
    creatorFeeRate: readU64LE(data, 720),
  };
}

function decodeLaunchLabPool(poolId: string, data: Uint8Array): DecodedLaunchLabPool {
  return {
    poolId,
    status: data[17],
    mintDecimalsA: data[18],
    mintDecimalsB: data[19],
    supply: readU64LE(data, 21),
    totalSellA: readU64LE(data, 29),
    virtualA: readU64LE(data, 37),
    virtualB: readU64LE(data, 45),
    realA: readU64LE(data, 53),
    realB: readU64LE(data, 61),
    totalFundRaisingB: readU64LE(data, 69),
    protocolFee: readU64LE(data, 77),
    platformFee: readU64LE(data, 85),
    migrateFee: readU64LE(data, 93),
    configId: readPubkey(data, 141).toBase58(),
    platformId: readPubkey(data, 173).toBase58(),
    mintA: readPubkey(data, 205).toBase58(),
    mintB: readPubkey(data, 237).toBase58(),
    vaultA: readPubkey(data, 269).toBase58(),
    vaultB: readPubkey(data, 301).toBase58(),
    creator: readPubkey(data, 333).toBase58(),
  };
}

// --- Live RPC Helpers ---

export async function fetchLaunchLabPlatformInfo(
  platformId: string,
  network: SolanaNetwork
): Promise<DecodedLaunchLabPlatform | null> {
  if (!platformId || !isValidSolanaAddress(platformId)) return null;
  const connection = new Connection(RPC_ENDPOINTS[network], 'confirmed');
  const info = await connection.getAccountInfo(new PublicKey(platformId));
  if (!info?.data || info.data.length < 728) return null;
  return decodeLaunchLabPlatform(platformId, new Uint8Array(info.data));
}

export async function fetchLaunchLabPoolSnapshot(
  poolId: string,
  network: SolanaNetwork
): Promise<LiveLaunchLabPoolSnapshot> {
  const connection = new Connection(RPC_ENDPOINTS[network], 'confirmed');
  const poolInfo = await connection.getAccountInfo(new PublicKey(poolId));
  if (!poolInfo?.data || poolInfo.data.length < 367) {
    throw new Error('LaunchLab pool account was not found on Solana.');
  }
  const pool = decodeLaunchLabPool(poolId, new Uint8Array(poolInfo.data));

  const [cfgInfo, platInfo] = await connection.getMultipleAccountsInfo([
    new PublicKey(pool.configId),
    new PublicKey(pool.platformId),
  ]);

  const protocolFeeRate = cfgInfo?.data && cfgInfo.data.length >= 35 ? decodeLaunchLabConfig(new Uint8Array(cfgInfo.data)).tradeFeeRate : 2_500n;
  const platformDecoded =
    platInfo?.data && platInfo.data.length >= 728
      ? decodeLaunchLabPlatform(pool.platformId, new Uint8Array(platInfo.data))
      : null;
  const platformFeeRate = platformDecoded?.platformFeeRate ?? 10_000n;
  const creatorFeeRate = platformDecoded?.creatorFeeRate ?? 0n;

  const totalFeeRate = protocolFeeRate + platformFeeRate + creatorFeeRate;
  const curVirtualTokenRaw = pool.virtualA - pool.realA;
  const curVirtualSolRaw = pool.virtualB + pool.realB;
  const virtualTokenReserve = Number(curVirtualTokenRaw) / 10 ** pool.mintDecimalsA;
  const virtualSolReserve = Number(curVirtualSolRaw) / 10 ** pool.mintDecimalsB;
  const realSolRaised = Number(pool.realB) / 10 ** pool.mintDecimalsB;
  const graduationTargetSol = Number(pool.totalFundRaisingB) / 10 ** pool.mintDecimalsB;
  const spotPriceSol = virtualTokenReserve > 0 ? virtualSolReserve / virtualTokenReserve : 0;
  const totalSupplyTokens = Number(pool.supply) / 10 ** pool.mintDecimalsA;

  return {
    pool,
    protocolFeeRate,
    platformFeeRate,
    creatorFeeRate,
    totalFeePct: Number(totalFeeRate) / 10_000,
    protocolFeePct: Number(protocolFeeRate) / 10_000,
    platformFeePct: Number(platformFeeRate) / 10_000,
    creatorFeePct: Number(creatorFeeRate) / 10_000,
    virtualSolReserve,
    virtualTokenReserve,
    realSolRaised,
    graduationTargetSol,
    spotPriceSol,
    marketCapSol: spotPriceSol * totalSupplyTokens,
    graduated: pool.status !== 0 || pool.realB >= pool.totalFundRaisingB,
  };
}

export async function fetchUserSplTokenBalance(
  ownerAddress: string,
  mintAddress: string,
  network: SolanaNetwork
): Promise<number> {
  if (!ownerAddress || !mintAddress || !isValidSolanaAddress(ownerAddress) || !isValidSolanaAddress(mintAddress)) {
    return 0;
  }
  try {
    const connection = new Connection(RPC_ENDPOINTS[network], 'confirmed');
    const ata = await deriveAssociatedTokenAddress(new PublicKey(ownerAddress), new PublicKey(mintAddress));
    const res = await connection.getTokenAccountBalance(ata);
    return Number(res.value.uiAmountString || res.value.uiAmount || 0);
  } catch {
    return 0;
  }
}

export async function fetchLaunchLabVaultBalanceSol(
  vaultAddress: string,
  network: SolanaNetwork
): Promise<number> {
  if (!vaultAddress || !isValidSolanaAddress(vaultAddress)) return 0;
  try {
    const connection = new Connection(RPC_ENDPOINTS[network], 'confirmed');
    const res = await connection.getTokenAccountBalance(new PublicKey(vaultAddress));
    return Number(res.value.uiAmountString || res.value.uiAmount || 0);
  } catch {
    return 0;
  }
}

export async function fetchLaunchLabCreatorVaultBalanceSol(
  creatorAddress: string,
  network: SolanaNetwork
): Promise<number> {
  if (!creatorAddress || !isValidSolanaAddress(creatorAddress)) return 0;
  try {
    const cfg = LAUNCHLAB_CONFIG_BY_NETWORK[network];
    const vaultPda = await getPdaCreatorVault(
      new PublicKey(cfg.programId),
      new PublicKey(creatorAddress),
      WSOL_MINT
    );
    return await fetchLaunchLabVaultBalanceSol(vaultPda.toBase58(), network);
  } catch {
    return 0;
  }
}

// --- Constant-Product On-Chain Quote Math (exact BigInt mirroring Raydium LaunchLab) ---

export interface LaunchLabQuote {
  amountInRaw: bigint;
  amountOutRaw: bigint;
  minAmountOutRaw: bigint;
  feeLamports: bigint;
  protocolFeeLamports: bigint;
  platformFeeLamports: bigint;
  creatorFeeLamports: bigint;
  tokenAmount: number;
  grossSolAmount: number;
  netSolAmount: number;
  priceImpactPct: number;
}

export function quoteLaunchLabBuyExactIn(
  snapshot: LiveLaunchLabPoolSnapshot,
  solAmountIn: number,
  slippageBps = 200
): LaunchLabQuote {
  const { pool, protocolFeeRate, platformFeeRate, creatorFeeRate } = snapshot;
  const amountB = BigInt(Math.max(0, Math.round(solAmountIn * LAMPORTS_PER_SOL)));
  const totalFeeRate = protocolFeeRate + platformFeeRate + creatorFeeRate;

  if (amountB <= 0n || snapshot.graduated) {
    return {
      amountInRaw: 0n,
      amountOutRaw: 0n,
      minAmountOutRaw: 0n,
      feeLamports: 0n,
      protocolFeeLamports: 0n,
      platformFeeLamports: 0n,
      creatorFeeLamports: 0n,
      tokenAmount: 0,
      grossSolAmount: 0,
      netSolAmount: 0,
      priceImpactPct: 0,
    };
  }

  const totalFee = ceilDiv(amountB * totalFeeRate, FEE_RATE_DENOMINATOR);
  const netAmountB = amountB > totalFee ? amountB - totalFee : 0n;
  const remainB = pool.totalFundRaisingB > pool.realB ? pool.totalFundRaisingB - pool.realB : 0n;
  const effectiveNetB = netAmountB > remainB ? remainB : netAmountB;

  const inputReserve = pool.virtualB + pool.realB;
  const outputReserve = pool.virtualA - pool.realA;
  const denom = inputReserve + effectiveNetB;
  const amountOut = denom > 0n ? (effectiveNetB * outputReserve) / denom : 0n;
  const minAmountOut = (amountOut * BigInt(Math.max(0, 10_000 - slippageBps))) / 10_000n;

  const platformFee = totalFeeRate > 0n ? (totalFee * platformFeeRate) / totalFeeRate : 0n;
  const creatorFee = totalFeeRate > 0n ? (totalFee * creatorFeeRate) / totalFeeRate : 0n;
  const protocolFee = totalFee > platformFee + creatorFee ? totalFee - platformFee - creatorFee : 0n;

  const oldPrice = outputReserve > 0n ? Number(inputReserve) / Number(outputReserve) : 0;
  const newOutReserve = outputReserve > amountOut ? outputReserve - amountOut : 1n;
  const newPrice = Number(inputReserve + effectiveNetB) / Number(newOutReserve);
  const priceImpactPct = oldPrice > 0 ? Math.max(0, ((newPrice - oldPrice) / oldPrice) * 100) : 0;

  return {
    amountInRaw: amountB,
    amountOutRaw: amountOut,
    minAmountOutRaw: minAmountOut,
    feeLamports: totalFee,
    protocolFeeLamports: protocolFee,
    platformFeeLamports: platformFee,
    creatorFeeLamports: creatorFee,
    tokenAmount: Number(amountOut) / 10 ** pool.mintDecimalsA,
    grossSolAmount: Number(amountB) / LAMPORTS_PER_SOL,
    netSolAmount: Number(effectiveNetB) / LAMPORTS_PER_SOL,
    priceImpactPct,
  };
}

export function quoteLaunchLabSellExactIn(
  snapshot: LiveLaunchLabPoolSnapshot,
  tokenAmountIn: number,
  slippageBps = 200
): LaunchLabQuote {
  const { pool, protocolFeeRate, platformFeeRate, creatorFeeRate } = snapshot;
  const amountA = BigInt(Math.max(0, Math.floor(tokenAmountIn * 10 ** pool.mintDecimalsA)));
  const totalFeeRate = protocolFeeRate + platformFeeRate + creatorFeeRate;

  if (amountA <= 0n || snapshot.graduated) {
    return {
      amountInRaw: 0n,
      amountOutRaw: 0n,
      minAmountOutRaw: 0n,
      feeLamports: 0n,
      protocolFeeLamports: 0n,
      platformFeeLamports: 0n,
      creatorFeeLamports: 0n,
      tokenAmount: 0,
      grossSolAmount: 0,
      netSolAmount: 0,
      priceImpactPct: 0,
    };
  }

  const inputReserve = pool.virtualA - pool.realA;
  const outputReserve = pool.virtualB + pool.realB;
  const denom = inputReserve + amountA;
  const grossSolOut = denom > 0n ? (amountA * outputReserve) / denom : 0n;
  const totalFee = ceilDiv(grossSolOut * totalFeeRate, FEE_RATE_DENOMINATOR);
  const netSolOut = grossSolOut > totalFee ? grossSolOut - totalFee : 0n;
  const minAmountOut = (netSolOut * BigInt(Math.max(0, 10_000 - slippageBps))) / 10_000n;

  const platformFee = totalFeeRate > 0n ? (totalFee * platformFeeRate) / totalFeeRate : 0n;
  const creatorFee = totalFeeRate > 0n ? (totalFee * creatorFeeRate) / totalFeeRate : 0n;
  const protocolFee = totalFee > platformFee + creatorFee ? totalFee - platformFee - creatorFee : 0n;

  const oldPrice = inputReserve > 0n ? Number(outputReserve) / Number(inputReserve) : 0;
  const newOutReserve = outputReserve > grossSolOut ? outputReserve - grossSolOut : 0n;
  const newPrice = Number(newOutReserve) / Number(inputReserve + amountA);
  const priceImpactPct = oldPrice > 0 ? Math.abs(((newPrice - oldPrice) / oldPrice) * 100) : 0;

  return {
    amountInRaw: amountA,
    amountOutRaw: netSolOut,
    minAmountOutRaw: minAmountOut,
    feeLamports: totalFee,
    protocolFeeLamports: protocolFee,
    platformFeeLamports: platformFee,
    creatorFeeLamports: creatorFee,
    tokenAmount: Number(amountA) / 10 ** pool.mintDecimalsA,
    grossSolAmount: Number(grossSolOut) / LAMPORTS_PER_SOL,
    netSolAmount: Number(netSolOut) / LAMPORTS_PER_SOL,
    priceImpactPct,
  };
}

// --- Raydium LaunchLab Instruction Builders ---

export async function buildLaunchLabInitializeV2Ix(params: {
  network: SolanaNetwork;
  payer: PublicKey;
  creator: PublicKey;
  platformId: PublicKey;
  poolId: PublicKey;
  mintA: PublicKey;
  name: string;
  symbol: string;
  uri: string;
}): Promise<TransactionInstruction> {
  const cfg = LAUNCHLAB_CONFIG_BY_NETWORK[params.network];
  const programId = new PublicKey(cfg.programId);
  const globalConfig = new PublicKey(cfg.globalConfigId);
  const auth = new PublicKey(cfg.auth);
  const eventAuthority = await getPdaCpiEvent(programId);
  const vaultA = await getPdaLaunchpadVaultId(programId, params.poolId, params.mintA);
  const vaultB = await getPdaLaunchpadVaultId(programId, params.poolId, WSOL_MINT);
  const metadataAccount = await getPdaMetadata(params.mintA);

  const keys = [
    { pubkey: params.payer, isSigner: true, isWritable: true },
    { pubkey: params.creator, isSigner: false, isWritable: false },
    { pubkey: globalConfig, isSigner: false, isWritable: false },
    { pubkey: params.platformId, isSigner: false, isWritable: false },
    { pubkey: auth, isSigner: false, isWritable: false },
    { pubkey: params.poolId, isSigner: false, isWritable: true },
    { pubkey: params.mintA, isSigner: true, isWritable: true },
    { pubkey: WSOL_MINT, isSigner: false, isWritable: false },
    { pubkey: vaultA, isSigner: false, isWritable: true },
    { pubkey: vaultB, isSigner: false, isWritable: true },
    { pubkey: metadataAccount, isSigner: false, isWritable: true },
    { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: METAPLEX_METADATA_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
    { pubkey: eventAuthority, isSigner: false, isWritable: false },
    { pubkey: programId, isSigner: false, isWritable: false },
  ];

  // Exact initializeV2 Borsh payload:
  // MintParams + CurveParams::Constant(0) + VestingParams + cpmmCreatorFeeOn(0 = OnlyQuote)
  const data = Buffer.concat([
    DISC.initializeV2,
    u8Buf(LAUNCHLAB_TOKEN_DECIMALS),
    borshStrBuf(params.name.slice(0, 32)),
    borshStrBuf(params.symbol.slice(0, 10)),
    borshStrBuf(params.uri.slice(0, 200)),
    u8Buf(0), // ConstantCurve
    u64Buf(LAUNCHLAB_TOTAL_SUPPLY_RAW),
    u64Buf(LAUNCHLAB_CURVE_SELL_RAW),
    u64Buf(LAUNCHLAB_FUNDRAISING_LAMPORTS),
    u8Buf(1), // migrateType = cpmm
    u64Buf(0n), // totalLockedAmount
    u64Buf(0n), // cliffPeriod
    u64Buf(0n), // unlockPeriod
    u8Buf(0), // cpmmCreatorFeeOn = 0 (OnlyB / SOL)
  ]);

  return new TransactionInstruction({ programId, keys, data });
}

export async function buildLaunchLabBuyExactInIx(params: {
  network: SolanaNetwork;
  owner: PublicKey;
  configId: PublicKey;
  platformId: PublicKey;
  poolId: PublicKey;
  userTokenAccountA: PublicKey;
  userTokenAccountB: PublicKey;
  vaultA: PublicKey;
  vaultB: PublicKey;
  mintA: PublicKey;
  creator: PublicKey;
  amountBLamports: bigint;
  minAmountARaw: bigint;
}): Promise<TransactionInstruction> {
  const cfg = LAUNCHLAB_CONFIG_BY_NETWORK[params.network];
  const programId = new PublicKey(cfg.programId);
  const auth = new PublicKey(cfg.auth);
  const eventAuthority = await getPdaCpiEvent(programId);
  const platformClaimFeeVault = await getPdaPlatformVault(programId, params.platformId, WSOL_MINT);
  const creatorClaimFeeVault = await getPdaCreatorVault(programId, params.creator, WSOL_MINT);

  const keys = [
    { pubkey: params.owner, isSigner: true, isWritable: true },
    { pubkey: auth, isSigner: false, isWritable: false },
    { pubkey: params.configId, isSigner: false, isWritable: false },
    { pubkey: params.platformId, isSigner: false, isWritable: false },
    { pubkey: params.poolId, isSigner: false, isWritable: true },
    { pubkey: params.userTokenAccountA, isSigner: false, isWritable: true },
    { pubkey: params.userTokenAccountB, isSigner: false, isWritable: true },
    { pubkey: params.vaultA, isSigner: false, isWritable: true },
    { pubkey: params.vaultB, isSigner: false, isWritable: true },
    { pubkey: params.mintA, isSigner: false, isWritable: false },
    { pubkey: WSOL_MINT, isSigner: false, isWritable: false },
    { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: eventAuthority, isSigner: false, isWritable: false },
    { pubkey: programId, isSigner: false, isWritable: false },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    { pubkey: platformClaimFeeVault, isSigner: false, isWritable: true },
    { pubkey: creatorClaimFeeVault, isSigner: false, isWritable: true },
  ];

  const data = Buffer.concat([
    DISC.buyExactIn,
    u64Buf(params.amountBLamports),
    u64Buf(params.minAmountARaw),
    u64Buf(0n), // shareFeeRate = 0
  ]);

  return new TransactionInstruction({ programId, keys, data });
}

export async function buildLaunchLabSellExactInIx(params: {
  network: SolanaNetwork;
  owner: PublicKey;
  configId: PublicKey;
  platformId: PublicKey;
  poolId: PublicKey;
  userTokenAccountA: PublicKey;
  userTokenAccountB: PublicKey;
  vaultA: PublicKey;
  vaultB: PublicKey;
  mintA: PublicKey;
  creator: PublicKey;
  amountARaw: bigint;
  minAmountBLamports: bigint;
}): Promise<TransactionInstruction> {
  const cfg = LAUNCHLAB_CONFIG_BY_NETWORK[params.network];
  const programId = new PublicKey(cfg.programId);
  const auth = new PublicKey(cfg.auth);
  const eventAuthority = await getPdaCpiEvent(programId);
  const platformClaimFeeVault = await getPdaPlatformVault(programId, params.platformId, WSOL_MINT);
  const creatorClaimFeeVault = await getPdaCreatorVault(programId, params.creator, WSOL_MINT);

  const keys = [
    { pubkey: params.owner, isSigner: true, isWritable: true },
    { pubkey: auth, isSigner: false, isWritable: false },
    { pubkey: params.configId, isSigner: false, isWritable: false },
    { pubkey: params.platformId, isSigner: false, isWritable: false },
    { pubkey: params.poolId, isSigner: false, isWritable: true },
    { pubkey: params.userTokenAccountA, isSigner: false, isWritable: true },
    { pubkey: params.userTokenAccountB, isSigner: false, isWritable: true },
    { pubkey: params.vaultA, isSigner: false, isWritable: true },
    { pubkey: params.vaultB, isSigner: false, isWritable: true },
    { pubkey: params.mintA, isSigner: false, isWritable: false },
    { pubkey: WSOL_MINT, isSigner: false, isWritable: false },
    { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
    { pubkey: eventAuthority, isSigner: false, isWritable: false },
    { pubkey: programId, isSigner: false, isWritable: false },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    { pubkey: platformClaimFeeVault, isSigner: false, isWritable: true },
    { pubkey: creatorClaimFeeVault, isSigner: false, isWritable: true },
  ];

  const data = Buffer.concat([
    DISC.sellExactIn,
    u64Buf(params.amountARaw),
    u64Buf(params.minAmountBLamports),
    u64Buf(0n), // shareFeeRate = 0
  ]);

  return new TransactionInstruction({ programId, keys, data });
}

// --- High-Level Wallet Execution Flows ---

export function getActiveLaunchLabPlatformId(
  network: SolanaNetwork,
  customDevnetId?: string,
  customMainnetId?: string
): string {
  const custom = network === 'devnet' ? customDevnetId : customMainnetId;
  if (custom && isValidSolanaAddress(custom)) return custom;
  return LAUNCHLAB_CONFIG_BY_NETWORK[network].defaultPlatformId;
}

export interface CreateLaunchLabPoolResult {
  mintAddress: string;
  poolId: string;
  platformId: string;
  signature: string;
  explorerUrl: string;
  txExplorerUrl: string;
  initialBuyTokens: number;
}

/**
 * Creates a real Raydium LaunchLab bonding-curve pool (initializeV2) on Devnet or Mainnet,
 * optionally executing the exact locked creator initial buy atomically inside the same tx.
 * Zero custom smart-contract deployment cost.
 */
export async function createLaunchLabPool(params: {
  provider: SolanaWalletProvider;
  payerAddress: string;
  network: SolanaNetwork;
  name: string;
  symbol: string;
  uri: string;
  platformId?: string;
  initialBuySol?: number;
}): Promise<CreateLaunchLabPoolResult> {
  const { provider, payerAddress, network, name, symbol, uri, initialBuySol = 0 } = params;
  const cfg = LAUNCHLAB_CONFIG_BY_NETWORK[network];
  const programId = new PublicKey(cfg.programId);
  const globalConfig = new PublicKey(cfg.globalConfigId);
  const platformId = new PublicKey(
    params.platformId && isValidSolanaAddress(params.platformId)
      ? params.platformId
      : cfg.defaultPlatformId
  );

  const connection = new Connection(RPC_ENDPOINTS[network], 'confirmed');
  const payer = new PublicKey(payerAddress);
  const mintKeypair = await Keypair.generate();
  const mintA = mintKeypair.publicKey;
  const poolId = await getPdaLaunchpadPoolId(programId, mintA, WSOL_MINT);
  const vaultA = await getPdaLaunchpadVaultId(programId, poolId, mintA);
  const vaultB = await getPdaLaunchpadVaultId(programId, poolId, WSOL_MINT);

  const tx = new Transaction();
  tx.add(
    await buildLaunchLabInitializeV2Ix({
      network,
      payer,
      creator: payer,
      platformId,
      poolId,
      mintA,
      name,
      symbol,
      uri,
    })
  );

  if (!Number.isFinite(initialBuySol) || initialBuySol < 0) {
    throw new Error('Initial buy amount must be a valid non-negative SOL amount.');
  }
  if (initialBuySol > 80) {
    throw new Error('Initial buy at launch is capped at 80 SOL (below the 85 SOL graduation limit).');
  }

  let initialBuyTokens = 0;
  const amountBLamports = BigInt(Math.floor(initialBuySol * LAMPORTS_PER_SOL));
  if (amountBLamports > 0n) {
    const userAtaA = await deriveAssociatedTokenAddress(payer, mintA);
    const userAtaB = await deriveAssociatedTokenAddress(payer, WSOL_MINT);
    tx.add(
      buildCreateAtaIdempotentIx(payer, userAtaA, payer, mintA),
      buildCreateAtaIdempotentIx(payer, userAtaB, payer, WSOL_MINT),
      SystemProgram.transfer({
        fromPubkey: payer,
        toPubkey: userAtaB,
        lamports: amountBLamports,
      }),
      buildSyncNativeIx(userAtaB),
      await buildLaunchLabBuyExactInIx({
        network,
        owner: payer,
        configId: globalConfig,
        platformId,
        poolId,
        userTokenAccountA: userAtaA,
        userTokenAccountB: userAtaB,
        vaultA,
        vaultB,
        mintA,
        creator: payer,
        amountBLamports,
        minAmountARaw: 1n,
      }),
      buildCloseTokenAccountIx(userAtaB, payer, payer)
    );
    // Conservative display estimate; exact reserves are immediately re-read from chain after confirm
    const estNetSol = Math.max(0, (Number(amountBLamports) / LAMPORTS_PER_SOL) * 0.985);
    initialBuyTokens = (estNetSol / (30 + estNetSol)) * 1_073_000_000;
  }

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = payer;
  await tx.partialSign(mintKeypair);

  const signedTx = await provider.signTransaction(tx);
  const rawTx = await signedTx.serialize();
  const signature = await connection.sendRawTransaction(rawTx, { skipPreflight: false });
  await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed');

  const mintAddress = mintA.toBase58();
  const poolAddress = poolId.toBase58();
  return {
    mintAddress,
    poolId: poolAddress,
    platformId: platformId.toBase58(),
    signature,
    explorerUrl: getExplorerAddressUrl(mintAddress, network),
    txExplorerUrl: getExplorerTxUrl(signature, network),
    initialBuyTokens,
  };
}

export async function executeLaunchLabTrade(params: {
  provider: SolanaWalletProvider;
  ownerAddress: string;
  network: SolanaNetwork;
  snapshot: LiveLaunchLabPoolSnapshot;
  side: 'buy' | 'sell';
  amountInput: number; // SOL for buy, tokens for sell
  slippageBps?: number;
}): Promise<{
  signature: string;
  quote: LaunchLabQuote;
  nextSnapshot: LiveLaunchLabPoolSnapshot;
}> {
  const { provider, ownerAddress, network, snapshot, side, amountInput, slippageBps = 200 } = params;
  const connection = new Connection(RPC_ENDPOINTS[network], 'confirmed');
  const owner = new PublicKey(ownerAddress);
  const pool = snapshot.pool;
  const configId = new PublicKey(pool.configId);
  const platformId = new PublicKey(pool.platformId);
  const poolId = new PublicKey(pool.poolId);
  const mintA = new PublicKey(pool.mintA);
  const vaultA = new PublicKey(pool.vaultA);
  const vaultB = new PublicKey(pool.vaultB);
  const creator = new PublicKey(pool.creator);
  const userAtaA = await deriveAssociatedTokenAddress(owner, mintA);
  const userAtaB = await deriveAssociatedTokenAddress(owner, WSOL_MINT);

  const tx = new Transaction();
  let quote: LaunchLabQuote;

  if (side === 'buy') {
    quote = quoteLaunchLabBuyExactIn(snapshot, amountInput, slippageBps);
    if (quote.amountInRaw <= 0n || quote.amountOutRaw <= 0n) {
      throw new Error('Order amount is too small or this curve has graduated.');
    }
    tx.add(
      buildCreateAtaIdempotentIx(owner, userAtaA, owner, mintA),
      buildCreateAtaIdempotentIx(owner, userAtaB, owner, WSOL_MINT),
      SystemProgram.transfer({
        fromPubkey: owner,
        toPubkey: userAtaB,
        lamports: quote.amountInRaw,
      }),
      buildSyncNativeIx(userAtaB),
      await buildLaunchLabBuyExactInIx({
        network,
        owner,
        configId,
        platformId,
        poolId,
        userTokenAccountA: userAtaA,
        userTokenAccountB: userAtaB,
        vaultA,
        vaultB,
        mintA,
        creator,
        amountBLamports: quote.amountInRaw,
        minAmountARaw: quote.minAmountOutRaw > 0n ? quote.minAmountOutRaw : 1n,
      }),
      buildCloseTokenAccountIx(userAtaB, owner, owner)
    );
  } else {
    quote = quoteLaunchLabSellExactIn(snapshot, amountInput, slippageBps);
    if (quote.amountInRaw <= 0n || quote.amountOutRaw <= 0n) {
      throw new Error('Order amount is too small or this curve has graduated.');
    }
    tx.add(
      buildCreateAtaIdempotentIx(owner, userAtaB, owner, WSOL_MINT),
      await buildLaunchLabSellExactInIx({
        network,
        owner,
        configId,
        platformId,
        poolId,
        userTokenAccountA: userAtaA,
        userTokenAccountB: userAtaB,
        vaultA,
        vaultB,
        mintA,
        creator,
        amountARaw: quote.amountInRaw,
        minAmountBLamports: quote.minAmountOutRaw,
      }),
      buildCloseTokenAccountIx(userAtaB, owner, owner)
    );
  }

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = owner;

  const signedTx = await provider.signTransaction(tx);
  const rawTx = await signedTx.serialize();
  const signature = await connection.sendRawTransaction(rawTx, { skipPreflight: false });
  await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed');

  const nextSnapshot = await fetchLaunchLabPoolSnapshot(pool.poolId, network).catch(() => snapshot);
  return { signature, quote, nextSnapshot };
}

/**
 * Registers the owner's custom Raydium LaunchLab Platform Config PDA on-chain.
 * One-time Solana account rent (~0.008 SOL) — $0 smart-contract deployment cost.
 */
export async function registerLaunchLabPlatformConfig(params: {
  provider: SolanaWalletProvider;
  adminAddress: string;
  payoutAddress: string;
  network: SolanaNetwork;
  platformFeePercent: number;
  creatorFeePercent: number;
  name?: string;
  web?: string;
  img?: string;
}): Promise<{ platformId: string; signature: string; explorerUrl: string }> {
  const { provider, adminAddress, payoutAddress, network } = params;
  const cfg = LAUNCHLAB_CONFIG_BY_NETWORK[network];
  const programId = new PublicKey(cfg.programId);
  const cpConfigId = new PublicKey(cfg.cpmmConfigId);
  const admin = new PublicKey(adminAddress);
  const payout = new PublicKey(isValidSolanaAddress(payoutAddress) ? payoutAddress : adminAddress);
  const platformId = await getPdaPlatformId(programId, admin);

  const feeRate = BigInt(Math.max(0, Math.min(50_000, Math.round(params.platformFeePercent * 10_000))));
  const creatorFeeRate = BigInt(Math.max(0, Math.min(20_000, Math.round(params.creatorFeePercent * 10_000))));

  const keys = [
    { pubkey: admin, isSigner: true, isWritable: true },
    { pubkey: payout, isSigner: false, isWritable: false },
    { pubkey: payout, isSigner: false, isWritable: false },
    { pubkey: platformId, isSigner: false, isWritable: true },
    { pubkey: cpConfigId, isSigner: false, isWritable: false },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    { pubkey: PublicKey.default, isSigner: false, isWritable: false }, // transferFeeExtensionAuth
    { pubkey: payout, isSigner: false, isWritable: false }, // platformVestingWallet
  ];

  const data = Buffer.concat([
    DISC.createPlatformConfig,
    u64Buf(0n), // platformScale
    u64Buf(0n), // creatorScale
    u64Buf(1_000_000n), // burnScale (100% LP burned on CPMM migration)
    u64Buf(feeRate),
    borshStrBuf((params.name || 'minty.news').slice(0, 64)),
    borshStrBuf((params.web || (typeof window !== 'undefined' ? window.location.origin : 'https://minty.news')).slice(0, 256)),
    borshStrBuf((params.img || '').slice(0, 256)),
    u64Buf(creatorFeeRate),
    u64Buf(0n), // platformVestingScale
  ]);

  const connection = new Connection(RPC_ENDPOINTS[network], 'confirmed');
  const tx = new Transaction();
  tx.add(new TransactionInstruction({ programId, keys, data }));

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = admin;

  const signedTx = await provider.signTransaction(tx);
  const rawTx = await signedTx.serialize();
  const signature = await connection.sendRawTransaction(rawTx, { skipPreflight: false });
  await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed');

  return {
    platformId: platformId.toBase58(),
    signature,
    explorerUrl: getExplorerAddressUrl(platformId.toBase58(), network),
  };
}

export async function claimLaunchLabPlatformFees(params: {
  provider: SolanaWalletProvider;
  payoutAddress: string;
  platformId: string;
  network: SolanaNetwork;
}): Promise<{ signature: string; txExplorerUrl: string }> {
  const { provider, payoutAddress, platformId, network } = params;
  const cfg = LAUNCHLAB_CONFIG_BY_NETWORK[network];
  const programId = new PublicKey(cfg.programId);
  const payout = new PublicKey(payoutAddress);
  const platformPubkey = new PublicKey(platformId);
  const feeAuth = await getPdaPlatformFeeVaultAuth(programId);
  const feeVault = await getPdaPlatformVault(programId, platformPubkey, WSOL_MINT);
  const recipientAta = await deriveAssociatedTokenAddress(payout, WSOL_MINT);

  const tx = new Transaction();
  tx.add(
    buildCreateAtaIdempotentIx(payout, recipientAta, payout, WSOL_MINT),
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: payout, isSigner: true, isWritable: true },
        { pubkey: feeAuth, isSigner: false, isWritable: false },
        { pubkey: platformPubkey, isSigner: false, isWritable: false },
        { pubkey: feeVault, isSigner: false, isWritable: true },
        { pubkey: recipientAta, isSigner: false, isWritable: true },
        { pubkey: WSOL_MINT, isSigner: false, isWritable: false },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: ASSOCIATED_TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
      data: DISC.claimPlatformFeeFromVault,
    }),
    buildCloseTokenAccountIx(recipientAta, payout, payout)
  );

  const connection = new Connection(RPC_ENDPOINTS[network], 'confirmed');
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = payout;

  const signedTx = await provider.signTransaction(tx);
  const rawTx = await signedTx.serialize();
  const signature = await connection.sendRawTransaction(rawTx, { skipPreflight: false });
  await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed');
  return { signature, txExplorerUrl: getExplorerTxUrl(signature, network) };
}

export async function claimLaunchLabCreatorFees(params: {
  provider: SolanaWalletProvider;
  creatorAddress: string;
  network: SolanaNetwork;
}): Promise<{ signature: string; txExplorerUrl: string }> {
  const { provider, creatorAddress, network } = params;
  const cfg = LAUNCHLAB_CONFIG_BY_NETWORK[network];
  const programId = new PublicKey(cfg.programId);
  const creator = new PublicKey(creatorAddress);
  const feeAuth = await getPdaCreatorFeeVaultAuth(programId);
  const feeVault = await getPdaCreatorVault(programId, creator, WSOL_MINT);
  const recipientAta = await deriveAssociatedTokenAddress(creator, WSOL_MINT);

  const tx = new Transaction();
  tx.add(
    buildCreateAtaIdempotentIx(creator, recipientAta, creator, WSOL_MINT),
    new TransactionInstruction({
      programId,
      keys: [
        { pubkey: creator, isSigner: true, isWritable: true },
        { pubkey: feeAuth, isSigner: false, isWritable: false },
        { pubkey: feeVault, isSigner: false, isWritable: true },
        { pubkey: recipientAta, isSigner: false, isWritable: true },
        { pubkey: WSOL_MINT, isSigner: false, isWritable: false },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: ASSOCIATED_TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
      data: DISC.claimCreatorFee,
    }),
    buildCloseTokenAccountIx(recipientAta, creator, creator)
  );

  const connection = new Connection(RPC_ENDPOINTS[network], 'confirmed');
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = creator;

  const signedTx = await provider.signTransaction(tx);
  const rawTx = await signedTx.serialize();
  const signature = await connection.sendRawTransaction(rawTx, { skipPreflight: false });
  await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed');
  return { signature, txExplorerUrl: getExplorerTxUrl(signature, network) };
}
