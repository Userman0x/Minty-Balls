export type LaunchNetwork = 'sandbox' | 'devnet' | 'mainnet-beta';
export type SolanaNetwork = 'devnet' | 'mainnet-beta';
export type TokenProtocol = 'sandbox' | 'spl-direct' | 'raydium-launchlab';
export type TokenStatus = 'bonding' | 'graduated';
export type AppView = 'board' | 'news' | 'token' | 'portfolio' | 'fees' | 'legal';
export type SortOption = 'trending' | 'newest' | 'graduating' | 'graduated';

export const NEWS_GENRES = [
  'World',
  'Tech',
  'Finance',
  'Crypto',
  'Science',
  'Sports',
  'Culture',
  'Environment',
  'Weird',
] as const;

export type NewsGenre = (typeof NEWS_GENRES)[number];
export type NewsGenreFilter = 'All' | NewsGenre;

// Shared validation boundaries mirrored verbatim in firebase-blueprint.json and firestore.rules
export const VALIDATION_LIMITS = {
  NAME_MIN: 2,
  NAME_MAX: 32,
  TICKER_MIN: 2,
  TICKER_MAX: 10,
  DESCRIPTION_MAX: 240,
  IMAGE_URL_MAX: 65000, // supports safe resized JPEG data URLs or https/relative image paths
  LINK_MAX: 160,
  COMMENT_MIN: 1,
  COMMENT_MAX: 400,
  WALLET_MAX: 64,
  SIGNATURE_MAX: 128,
  DISPLAY_NAME_MAX: 40,
  MAX_TRADE_SOL: 500,
  MAX_FEE_SOL: 1,
  MAX_FEE_PERCENT: 5,
  MAX_CREATOR_FEE_PERCENT: 2,
  PRICE_HISTORY_MAX: 40,
} as const;

export const TICKER_PATTERN = /^[A-Z0-9]{2,10}$/;
export const SOLANA_ADDRESS_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export interface PricePoint {
  t: number; // unix ms
  priceSol: number;
  marketCapSol: number;
}

export interface TokenRecord {
  id: string;
  name: string;
  ticker: string;
  description: string;
  imageUrl: string;
  network: LaunchNetwork;
  protocol?: TokenProtocol;
  poolId?: string;
  platformId?: string;
  mintAddress: string;
  txSignature: string;
  mintAuthorityRevoked: boolean;
  creatorId: string;
  creatorName: string;
  creatorWallet: string;
  websiteUrl: string;
  twitterUrl: string;
  virtualSolReserve: number;
  virtualTokenReserve: number;
  realSolRaised: number;
  totalVolumeSol: number;
  platformFeesSol?: number;
  creatorFeesSol?: number;
  currentPriceSol: number;
  marketCapSol: number;
  tradeCount: number;
  commentCount: number;
  status: TokenStatus;
  visibility: 'public';
  priceHistory: PricePoint[];
  createdAtMs: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TradeRecord {
  id: string;
  tokenId: string;
  side: 'buy' | 'sell';
  solAmount: number;
  feeSol: number;
  platformFeeSol?: number;
  creatorFeeSol?: number;
  tokenAmount: number;
  priceSol: number;
  traderId: string;
  traderName: string;
  traderWallet: string;
  txSignature: string;
  visibility: 'public';
  createdAtMs: number;
  createdAt?: unknown;
}

export interface CommentRecord {
  id: string;
  tokenId: string;
  authorId: string;
  authorName: string;
  text: string;
  visibility: 'public';
  createdAtMs: number;
  createdAt?: unknown;
}

export interface HoldingRecord {
  tokenId: string;
  amount: number;
  totalCostSol: number;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  sandboxSolBalance: number;
  preferredWallet: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LaunchpadConfig {
  feeWalletAddress: string;
  launchFeeSol: number;
  tradeFeePercent: number;
  creatorFeePercent: number;
  raydiumPlatformIdDevnet?: string;
  raydiumPlatformIdMainnet?: string;
  updatedBy: string;
  updatedAt?: unknown;
}
