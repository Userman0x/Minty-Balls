import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  appendPricePoint,
  clampCreatorFeePercent,
  DEFAULT_CREATOR_FEE_PERCENT,
  DEFAULT_TOTAL_FEE_PERCENT,
  getMarketCapSol,
  getSpotPriceSol,
  quoteBuy,
  quoteSell,
  splitFeeSol,
  VIRTUAL_SOL_INIT,
  VIRTUAL_TOKEN_INIT,
} from './bondingCurve';
import { db, handleFirestoreError, OperationType } from './firebase';
import { buildStarterTokens } from './seedData';
import type {
  CommentRecord,
  HoldingRecord,
  LaunchNetwork,
  LaunchpadConfig,
  TokenProtocol,
  TokenRecord,
  TradeRecord,
  UserProfile,
} from '../types';
import { VALIDATION_LIMITS } from '../types';

export const DEFAULT_CONFIG: LaunchpadConfig = {
  feeWalletAddress: '',
  launchFeeSol: 0.05,
  tradeFeePercent: DEFAULT_TOTAL_FEE_PERCENT,
  creatorFeePercent: DEFAULT_CREATOR_FEE_PERCENT,
  raydiumPlatformIdDevnet: '',
  raydiumPlatformIdMainnet: '',
  updatedBy: '',
};

const STARTING_SANDBOX_SOL = 10;

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now()}-${rand}`;
}

export function subscribePublicTokens(
  onUpdate: (tokens: TokenRecord[]) => void,
  onError: (err: unknown) => void
): () => void {
  const path = 'tokens';
  const q = query(collection(db, path), where('visibility', '==', 'public'), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      const items: TokenRecord[] = snap.docs
        .map((d) => ({
          ...(d.data() as Omit<TokenRecord, 'id'>),
          id: d.id,
        }))
        .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
      onUpdate(items);
    },
    (error) => {
      onError(error);
    }
  );
}

export function subscribeTokenTrades(
  tokenId: string,
  onUpdate: (trades: TradeRecord[]) => void,
  onError: (err: unknown) => void
): () => void {
  const path = `tokens/${tokenId}/trades`;
  const q = query(collection(db, path), where('visibility', '==', 'public'), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as Omit<TradeRecord, 'id'>), id: d.id }))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onUpdate(items);
    },
    (error) => onError(error)
  );
}

export function subscribeTokenComments(
  tokenId: string,
  onUpdate: (comments: CommentRecord[]) => void,
  onError: (err: unknown) => void
): () => void {
  const path = `tokens/${tokenId}/comments`;
  const q = query(collection(db, path), where('visibility', '==', 'public'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({ ...(d.data() as Omit<CommentRecord, 'id'>), id: d.id }))
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onUpdate(items);
    },
    (error) => onError(error)
  );
}

export async function fetchLaunchpadConfig(): Promise<LaunchpadConfig> {
  const path = 'config/launchpad';
  try {
    const snap = await getDoc(doc(db, 'config', 'launchpad'));
    if (!snap.exists()) return DEFAULT_CONFIG;
    const data = snap.data();
    const tradeFeePercent =
      typeof data.tradeFeePercent === 'number' ? data.tradeFeePercent : DEFAULT_TOTAL_FEE_PERCENT;
    const rawCreatorFee =
      typeof data.creatorFeePercent === 'number'
        ? data.creatorFeePercent
        : Math.min(DEFAULT_CREATOR_FEE_PERCENT, tradeFeePercent);
    return {
      feeWalletAddress: typeof data.feeWalletAddress === 'string' ? data.feeWalletAddress : '',
      launchFeeSol: typeof data.launchFeeSol === 'number' ? data.launchFeeSol : 0.05,
      tradeFeePercent,
      creatorFeePercent: clampCreatorFeePercent(rawCreatorFee, tradeFeePercent),
      raydiumPlatformIdDevnet: typeof data.raydiumPlatformIdDevnet === 'string' ? data.raydiumPlatformIdDevnet : '',
      raydiumPlatformIdMainnet: typeof data.raydiumPlatformIdMainnet === 'string' ? data.raydiumPlatformIdMainnet : '',
      updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : '',
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export async function saveLaunchpadConfig(uid: string, next: Omit<LaunchpadConfig, 'updatedBy' | 'updatedAt'>): Promise<void> {
  const path = 'config/launchpad';
  const safeTradeFee = Math.max(0, Math.min(VALIDATION_LIMITS.MAX_FEE_PERCENT, Number(next.tradeFeePercent) || 0));
  const safeCreatorFee = clampCreatorFeePercent(next.creatorFeePercent, safeTradeFee);
  try {
    await setDoc(doc(db, 'config', 'launchpad'), {
      feeWalletAddress: next.feeWalletAddress.trim().slice(0, VALIDATION_LIMITS.WALLET_MAX),
      launchFeeSol: Math.max(0, Math.min(VALIDATION_LIMITS.MAX_FEE_SOL, Number(next.launchFeeSol) || 0)),
      tradeFeePercent: safeTradeFee,
      creatorFeePercent: safeCreatorFee,
      raydiumPlatformIdDevnet: (next.raydiumPlatformIdDevnet || '').trim().slice(0, VALIDATION_LIMITS.WALLET_MAX),
      raydiumPlatformIdMainnet: (next.raydiumPlatformIdMainnet || '').trim().slice(0, VALIDATION_LIMITS.WALLET_MAX),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureUserProfile(uid: string, rawDisplayName: string): Promise<UserProfile> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const cleanName = (rawDisplayName || 'Solana Trader').trim().slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX) || 'Solana Trader';
    const profile: UserProfile = {
      uid,
      displayName: cleanName,
      sandboxSolBalance: STARTING_SANDBOX_SOL,
      preferredWallet: '',
    };
    await setDoc(ref, {
      ...profile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function topUpSandboxSol(uid: string, amount = 10): Promise<void> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const current = snap.exists() ? Number(snap.data().sandboxSolBalance) || 0 : 0;
      const next = Math.min(1000, current + Math.max(0, Math.min(100, amount)));
      if (!snap.exists()) {
        tx.set(ref, {
          uid,
          displayName: 'Solana Trader',
          sandboxSolBalance: next,
          preferredWallet: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(ref, {
          sandboxSolBalance: next,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserProfile(
  uid: string,
  onUpdate: (profile: UserProfile | null) => void,
  onError: (err: unknown) => void
): () => void {
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as UserProfile) : null);
    },
    (error) => onError(error)
  );
}

export function subscribeUserHoldings(
  uid: string,
  onUpdate: (holdings: HoldingRecord[]) => void,
  onError: (err: unknown) => void
): () => void {
  const q = query(collection(db, 'users', uid, 'holdings'), limit(250));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({
          tokenId: d.id,
          amount: Number(d.data().amount) || 0,
          totalCostSol: Number(d.data().totalCostSol) || 0,
          updatedAt: d.data().updatedAt,
        }))
        .filter((h) => h.amount > 0.01);
      onUpdate(items);
    },
    (error) => onError(error)
  );
}

export async function seedStarterTokens(uid: string, creatorName: string): Promise<number> {
  const path = 'tokens';
  try {
    const existing = await getDocs(query(collection(db, path), where('visibility', '==', 'public'), limit(1)));
    if (!existing.empty) return 0;

    const cleanName = (creatorName || 'Minty Starter').trim().slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX) || 'Minty Starter';
    const starters = buildStarterTokens(uid, cleanName);
    const batch = writeBatch(db);
    for (const token of starters) {
      batch.set(doc(db, path, token.id), {
        name: token.name,
        ticker: token.ticker,
        description: token.description,
        imageUrl: token.imageUrl,
        network: token.network,
        mintAddress: token.mintAddress,
        txSignature: token.txSignature,
        mintAuthorityRevoked: token.mintAuthorityRevoked,
        creatorId: uid,
        creatorName: token.creatorName,
        creatorWallet: token.creatorWallet,
        websiteUrl: token.websiteUrl,
        twitterUrl: token.twitterUrl,
        virtualSolReserve: token.virtualSolReserve,
        virtualTokenReserve: token.virtualTokenReserve,
        realSolRaised: token.realSolRaised,
        totalVolumeSol: token.totalVolumeSol,
        currentPriceSol: token.currentPriceSol,
        marketCapSol: token.marketCapSol,
        tradeCount: token.tradeCount,
        commentCount: 0,
        status: token.status,
        visibility: 'public',
        priceHistory: token.priceHistory,
        createdAtMs: token.createdAtMs,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return starters.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface LaunchTokenInput {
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
  initialBuySol: number;
  tradeFeePercent: number;
  creatorFeePercent: number;
}

export async function launchTokenRecord(input: LaunchTokenInput): Promise<string> {
  const tokenId = makeId('tkn');
  const path = `tokens/${tokenId}`;
  const nowMs = Date.now();
  const initialPrice = getSpotPriceSol(VIRTUAL_SOL_INIT, VIRTUAL_TOKEN_INIT);
  const initialMcap = getMarketCapSol(VIRTUAL_SOL_INIT, VIRTUAL_TOKEN_INIT);

  const safeName = input.name.trim().slice(0, VALIDATION_LIMITS.NAME_MAX);
  const safeTicker = input.ticker.trim().toUpperCase().slice(0, VALIDATION_LIMITS.TICKER_MAX);
  const safeDesc = input.description.trim().slice(0, VALIDATION_LIMITS.DESCRIPTION_MAX);
  const safeImage = input.imageUrl.trim().slice(0, VALIDATION_LIMITS.IMAGE_URL_MAX);
  const safeCreatorName = (input.creatorName || 'Creator').trim().slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const safeWallet = (input.creatorWallet || 'Sandbox Wallet').trim().slice(0, VALIDATION_LIMITS.WALLET_MAX);
  const safeWebsite = input.websiteUrl.trim().slice(0, VALIDATION_LIMITS.LINK_MAX);
  const safeTwitter = input.twitterUrl.trim().slice(0, VALIDATION_LIMITS.LINK_MAX);
  const safeMint = input.mintAddress.trim().slice(0, VALIDATION_LIMITS.WALLET_MAX);
  const safeSig = input.txSignature.trim().slice(0, VALIDATION_LIMITS.SIGNATURE_MAX);

  try {
    await runTransaction(db, async (tx) => {
      const tokenRef = doc(db, 'tokens', tokenId);
      const userRef = doc(db, 'users', input.creatorId);
      const userSnap = await tx.get(userRef);

      let virtualSol = VIRTUAL_SOL_INIT;
      let virtualTokens = VIRTUAL_TOKEN_INIT;
      let realSol = 0;
      let volume = 0;
      let price = initialPrice;
      let mcap = initialMcap;
      let tradeCount = 0;
      let status: 'bonding' | 'graduated' = 'bonding';
      let priceHistory = [{ t: nowMs, priceSol: initialPrice, marketCapSol: initialMcap }];

      const initialBuy = Math.max(0, Math.min(VALIDATION_LIMITS.MAX_TRADE_SOL, Number(input.initialBuySol) || 0));
      let buyQuote = null;
      let initFeeSplit = { platformSol: 0, creatorSol: 0 };

      if (initialBuy > 0) {
        const balance = userSnap.exists() ? Number(userSnap.data().sandboxSolBalance) || 0 : STARTING_SANDBOX_SOL;
        if (input.network === 'sandbox' && initialBuy > balance) {
          throw new Error('Not enough sandbox SOL for your initial buy.');
        }
        buyQuote = quoteBuy(initialBuy, virtualSol, virtualTokens, realSol, input.tradeFeePercent);
        initFeeSplit = splitFeeSol(buyQuote.feeSol, input.tradeFeePercent, input.creatorFeePercent);
        const chargedSol = buyQuote.grossSolAmount;
        virtualSol = buyQuote.newVirtualSolReserve;
        virtualTokens = buyQuote.newVirtualTokenReserve;
        realSol = buyQuote.newRealSolRaised;
        volume = chargedSol;
        price = buyQuote.newPriceSol;
        mcap = buyQuote.newMarketCapSol;
        tradeCount = 1;
        status = buyQuote.graduated ? 'graduated' : 'bonding';
        priceHistory = appendPricePoint(priceHistory, { t: nowMs + 1, priceSol: price, marketCapSol: mcap });

        if (!userSnap.exists()) {
          tx.set(userRef, {
            uid: input.creatorId,
            displayName: safeCreatorName,
            sandboxSolBalance: input.network === 'sandbox' ? Math.max(0, STARTING_SANDBOX_SOL - chargedSol) : STARTING_SANDBOX_SOL,
            preferredWallet: safeWallet,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else if (input.network === 'sandbox') {
          tx.update(userRef, {
            sandboxSolBalance: Math.max(0, balance - chargedSol),
            updatedAt: serverTimestamp(),
          });
        }
      }

      const protocol: TokenProtocol =
        input.protocol || (input.network === 'sandbox' ? 'sandbox' : 'spl-direct');
      const isLaunchLab = protocol === 'raydium-launchlab';

      tx.set(tokenRef, {
        name: safeName,
        ticker: safeTicker,
        description: safeDesc,
        imageUrl: safeImage,
        network: input.network,
        protocol,
        poolId: (input.poolId || '').trim().slice(0, VALIDATION_LIMITS.WALLET_MAX),
        platformId: (input.platformId || '').trim().slice(0, VALIDATION_LIMITS.WALLET_MAX),
        mintAddress: safeMint,
        txSignature: safeSig,
        mintAuthorityRevoked: Boolean(input.mintAuthorityRevoked),
        creatorId: input.creatorId,
        creatorName: safeCreatorName,
        creatorWallet: safeWallet,
        websiteUrl: safeWebsite,
        twitterUrl: safeTwitter,
        virtualSolReserve: virtualSol,
        virtualTokenReserve: virtualTokens,
        realSolRaised: realSol,
        totalVolumeSol: volume,
        platformFeesSol: initFeeSplit.platformSol,
        creatorFeesSol: initFeeSplit.creatorSol,
        currentPriceSol: price,
        marketCapSol: mcap,
        tradeCount,
        commentCount: 0,
        status,
        visibility: 'public',
        priceHistory,
        createdAtMs: nowMs,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (buyQuote && buyQuote.grossSolAmount > 0 && buyQuote.tokenAmount > 0) {
        const tradeRef = doc(db, 'tokens', tokenId, 'trades', makeId('trd'));
        tx.set(tradeRef, {
          tokenId,
          side: 'buy',
          solAmount: buyQuote.grossSolAmount,
          feeSol: buyQuote.feeSol,
          platformFeeSol: initFeeSplit.platformSol,
          creatorFeeSol: initFeeSplit.creatorSol,
          tokenAmount: buyQuote.tokenAmount,
          priceSol: buyQuote.newPriceSol,
          traderId: input.creatorId,
          traderName: safeCreatorName,
          traderWallet: safeWallet,
          txSignature: safeSig,
          visibility: 'public',
          createdAtMs: nowMs + 1,
          createdAt: serverTimestamp(),
        });

        // For real Raydium LaunchLab pools, holdings live directly in the user's SPL token account
        if (!isLaunchLab) {
          const holdingRef = doc(db, 'users', input.creatorId, 'holdings', tokenId);
          tx.set(holdingRef, {
            ownerId: input.creatorId,
            tokenId,
            amount: buyQuote.tokenAmount,
            totalCostSol: buyQuote.grossSolAmount,
            updatedAt: serverTimestamp(),
          });
        }
      }
    });

    return tokenId;
  } catch (error) {
    if (error instanceof Error && error.message.includes('Not enough sandbox SOL')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface ExecuteTradeParams {
  tokenId: string;
  side: 'buy' | 'sell';
  amountInput: number; // SOL for buy, tokens for sell
  feePercent: number;
  creatorFeePercent: number;
  traderId: string;
  traderName: string;
  traderWallet: string;
}

export async function executeCurveTrade(
  params: ExecuteTradeParams
): Promise<{ solAmount: number; tokenAmount: number; refundSol: number; graduated: boolean }> {
  const { tokenId, side, amountInput, feePercent, creatorFeePercent, traderId, traderName, traderWallet } = params;
  const path = `tokens/${tokenId}`;
  const cleanName = (traderName || 'Trader').trim().slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const cleanWallet = (traderWallet || 'Sandbox Wallet').trim().slice(0, VALIDATION_LIMITS.WALLET_MAX);

  try {
    return await runTransaction(db, async (tx) => {
      const tokenRef = doc(db, 'tokens', tokenId);
      const userRef = doc(db, 'users', traderId);
      const holdingRef = doc(db, 'users', traderId, 'holdings', tokenId);

      const [tokenSnap, userSnap, holdingSnap] = await Promise.all([
        tx.get(tokenRef),
        tx.get(userRef),
        tx.get(holdingRef),
      ]);

      if (!tokenSnap.exists()) {
        throw new Error('This token no longer exists.');
      }

      const token = tokenSnap.data() as TokenRecord;
      if (token.status === 'graduated') {
        throw new Error('This edition has graduated at 85 SOL. Bonding curve trading is closed.');
      }

      const balance = userSnap.exists() ? Number(userSnap.data().sandboxSolBalance) || 0 : STARTING_SANDBOX_SOL;
      const heldTokens = holdingSnap.exists() ? Number(holdingSnap.data().amount) || 0 : 0;
      const heldCost = holdingSnap.exists() ? Number(holdingSnap.data().totalCostSol) || 0 : 0;

      const nowMs = Date.now();
      let solAmount = 0;
      let grossSolVolume = 0;
      let tokenAmount = 0;
      let feeSol = 0;
      let refundSol = 0;
      let newVirtualSol = token.virtualSolReserve;
      let newVirtualTokens = token.virtualTokenReserve;
      let newRealSol = token.realSolRaised;
      let newPrice = token.currentPriceSol;
      let newMcap = token.marketCapSol;
      let newBalance = balance;
      let newHeldTokens = heldTokens;
      let newHeldCost = heldCost;
      let graduated = false;

      if (side === 'buy') {
        const requestedSol = Math.max(0, Math.min(VALIDATION_LIMITS.MAX_TRADE_SOL, amountInput));
        if (requestedSol <= 0) throw new Error('Enter an amount greater than 0 SOL.');
        if (requestedSol > balance) throw new Error('Insufficient sandbox SOL balance. Use the free top-up button.');

        const q = quoteBuy(requestedSol, token.virtualSolReserve, token.virtualTokenReserve, token.realSolRaised, feePercent);
        if (q.grossSolAmount <= 0 || q.tokenAmount <= 0) {
          throw new Error('This edition has reached its 85 SOL graduation cap. Bonding curve trading is closed.');
        }

        // Only charge the capped effective gross amount; excess SOL stays in the buyer's balance
        solAmount = q.grossSolAmount;
        refundSol = q.refundSol;
        grossSolVolume = q.grossSolAmount;
        tokenAmount = q.tokenAmount;
        feeSol = q.feeSol;
        newVirtualSol = q.newVirtualSolReserve;
        newVirtualTokens = q.newVirtualTokenReserve;
        newRealSol = q.newRealSolRaised;
        newPrice = q.newPriceSol;
        newMcap = q.newMarketCapSol;
        graduated = q.graduated;
        newBalance = Math.max(0, balance - solAmount);
        newHeldTokens = heldTokens + tokenAmount;
        newHeldCost = heldCost + solAmount;
      } else {
        tokenAmount = Math.max(0, Math.min(heldTokens, amountInput));
        if (tokenAmount <= 0) throw new Error('You do not hold enough tokens to sell.');

        const q = quoteSell(tokenAmount, token.virtualSolReserve, token.virtualTokenReserve, token.realSolRaised, feePercent);
        grossSolVolume = q.grossSolAmount;
        solAmount = q.netSolAmount;
        feeSol = q.feeSol;
        newVirtualSol = q.newVirtualSolReserve;
        newVirtualTokens = q.newVirtualTokenReserve;
        newRealSol = q.newRealSolRaised;
        newPrice = q.newPriceSol;
        newMcap = q.newMarketCapSol;
        graduated = q.graduated;
        newBalance = balance + solAmount;
        const sellRatio = heldTokens > 0 ? Math.min(1, tokenAmount / heldTokens) : 1;
        newHeldTokens = Math.max(0, heldTokens - tokenAmount);
        newHeldCost = Math.max(0, heldCost * (1 - sellRatio));
      }

      const feeSplit = splitFeeSol(feeSol, feePercent, creatorFeePercent);
      const prevVolume = Number(token.totalVolumeSol) || 0;
      const hasStampedPlatform = typeof token.platformFeesSol === 'number' && Number.isFinite(token.platformFeesSol);
      const hasStampedCreator = typeof token.creatorFeesSol === 'number' && Number.isFinite(token.creatorFeesSol);
      const legacyBase =
        !hasStampedPlatform || !hasStampedCreator
          ? splitFeeSol(prevVolume * (Math.max(0, feePercent) / 100), feePercent, creatorFeePercent)
          : { platformSol: 0, creatorSol: 0 };
      const nextPlatformFeesSol = (hasStampedPlatform ? token.platformFeesSol! : legacyBase.platformSol) + feeSplit.platformSol;
      const nextCreatorFeesSol = (hasStampedCreator ? token.creatorFeesSol! : legacyBase.creatorSol) + feeSplit.creatorSol;

      const nextHistory = appendPricePoint(
        Array.isArray(token.priceHistory) ? token.priceHistory : [],
        { t: nowMs, priceSol: newPrice, marketCapSol: newMcap },
        VALIDATION_LIMITS.PRICE_HISTORY_MAX
      );

      tx.update(tokenRef, {
        virtualSolReserve: newVirtualSol,
        virtualTokenReserve: newVirtualTokens,
        realSolRaised: newRealSol,
        totalVolumeSol: prevVolume + grossSolVolume,
        platformFeesSol: nextPlatformFeesSol,
        creatorFeesSol: nextCreatorFeesSol,
        currentPriceSol: newPrice,
        marketCapSol: newMcap,
        tradeCount: (Number(token.tradeCount) || 0) + 1,
        status: graduated ? 'graduated' : 'bonding',
        priceHistory: nextHistory,
        updatedAt: serverTimestamp(),
      });

      const tradeRef = doc(db, 'tokens', tokenId, 'trades', makeId('trd'));
      tx.set(tradeRef, {
        tokenId,
        side,
        solAmount,
        feeSol,
        platformFeeSol: feeSplit.platformSol,
        creatorFeeSol: feeSplit.creatorSol,
        tokenAmount,
        priceSol: newPrice,
        traderId,
        traderName: cleanName,
        traderWallet: cleanWallet,
        txSignature: '',
        visibility: 'public',
        createdAtMs: nowMs,
        createdAt: serverTimestamp(),
      });

      if (!userSnap.exists()) {
        tx.set(userRef, {
          uid: traderId,
          displayName: cleanName,
          sandboxSolBalance: newBalance,
          preferredWallet: cleanWallet,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(userRef, {
          sandboxSolBalance: newBalance,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(holdingRef, {
        ownerId: traderId,
        tokenId,
        amount: newHeldTokens,
        totalCostSol: newHeldCost,
        updatedAt: serverTimestamp(),
      });

      return { solAmount, tokenAmount, refundSol, graduated };
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Insufficient') ||
        error.message.includes('Enter an amount') ||
        error.message.includes('do not hold') ||
        error.message.includes('graduated') ||
        error.message.includes('graduation cap'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface RecordOnChainTradeParams {
  tokenId: string;
  side: 'buy' | 'sell';
  solAmount: number;
  grossSolVolume: number;
  tokenAmount: number;
  feeSol: number;
  platformFeeSol: number;
  creatorFeeSol: number;
  txSignature: string;
  traderId: string;
  traderName: string;
  traderWallet: string;
  virtualSolReserve: number;
  virtualTokenReserve: number;
  realSolRaised: number;
  spotPriceSol: number;
  marketCapSol: number;
  graduated: boolean;
}

/**
 * Syncs a confirmed on-chain Raydium LaunchLab swap into Firestore's public token board
 * and immutable trade ledger without modifying sandbox balances or sandbox holdings.
 */
export async function recordOnChainTrade(params: RecordOnChainTradeParams): Promise<void> {
  const path = `tokens/${params.tokenId}`;
  const cleanName = (params.traderName || 'Trader').trim().slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  const cleanWallet = (params.traderWallet || '').trim().slice(0, VALIDATION_LIMITS.WALLET_MAX);
  const cleanSig = params.txSignature.trim().slice(0, VALIDATION_LIMITS.SIGNATURE_MAX);
  const safeSol = Math.max(0.000001, Math.min(VALIDATION_LIMITS.MAX_TRADE_SOL, Number(params.solAmount) || 0.000001));
  const safeVolume = Math.max(0, Math.min(VALIDATION_LIMITS.MAX_TRADE_SOL, Number(params.grossSolVolume) || safeSol));
  const safeTokens = Math.max(0.000001, Math.min(1_073_000_000, Number(params.tokenAmount) || 0.000001));
  const safeFee = Math.max(0, Math.min(25, Number(params.feeSol) || 0));
  const safePlatFee = Math.max(0, Math.min(25, Number(params.platformFeeSol) || 0));
  const safeCreatorFee = Math.max(0, Math.min(25, Number(params.creatorFeeSol) || 0));
  const safePrice = Math.max(0, Math.min(1000, Number(params.spotPriceSol) || 0));
  const safeMcap = Math.max(0, Math.min(1_000_000_000, Number(params.marketCapSol) || 0));
  const nowMs = Date.now();

  try {
    await runTransaction(db, async (tx) => {
      const tokenRef = doc(db, 'tokens', params.tokenId);
      const tokenSnap = await tx.get(tokenRef);
      if (!tokenSnap.exists()) return;
      const token = tokenSnap.data() as TokenRecord;

      if (token.status !== 'graduated') {
        const nextHistory = appendPricePoint(
          Array.isArray(token.priceHistory) ? token.priceHistory : [],
          { t: nowMs, priceSol: safePrice, marketCapSol: safeMcap },
          VALIDATION_LIMITS.PRICE_HISTORY_MAX
        );
        tx.update(tokenRef, {
          virtualSolReserve: Math.max(0, Math.min(1_000_000, Number(params.virtualSolReserve) || token.virtualSolReserve)),
          virtualTokenReserve: Math.max(0, Math.min(2_000_000_000, Number(params.virtualTokenReserve) || token.virtualTokenReserve)),
          realSolRaised: Math.max(0, Math.min(1_000_000, Number(params.realSolRaised) || token.realSolRaised)),
          totalVolumeSol: (Number(token.totalVolumeSol) || 0) + safeVolume,
          platformFeesSol: (Number(token.platformFeesSol) || 0) + safePlatFee,
          creatorFeesSol: (Number(token.creatorFeesSol) || 0) + safeCreatorFee,
          currentPriceSol: safePrice,
          marketCapSol: safeMcap,
          tradeCount: (Number(token.tradeCount) || 0) + 1,
          status: params.graduated ? 'graduated' : 'bonding',
          priceHistory: nextHistory,
          updatedAt: serverTimestamp(),
        });
      }

      const tradeRef = doc(db, 'tokens', params.tokenId, 'trades', makeId('trd'));
      tx.set(tradeRef, {
        tokenId: params.tokenId,
        side: params.side,
        solAmount: safeSol,
        feeSol: safeFee,
        platformFeeSol: safePlatFee,
        creatorFeeSol: safeCreatorFee,
        tokenAmount: safeTokens,
        priceSol: safePrice,
        traderId: params.traderId,
        traderName: cleanName,
        traderWallet: cleanWallet,
        txSignature: cleanSig,
        visibility: 'public',
        createdAtMs: nowMs,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function postComment(params: {
  tokenId: string;
  authorId: string;
  authorName: string;
  text: string;
}): Promise<void> {
  const commentId = makeId('cmt');
  const path = `tokens/${params.tokenId}/comments/${commentId}`;
  const cleanText = params.text.trim().slice(0, VALIDATION_LIMITS.COMMENT_MAX);
  const cleanAuthor = (params.authorName || 'Trader').trim().slice(0, VALIDATION_LIMITS.DISPLAY_NAME_MAX);
  if (!cleanText) return;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'tokens', params.tokenId, 'comments', commentId), {
      tokenId: params.tokenId,
      authorId: params.authorId,
      authorName: cleanAuthor,
      text: cleanText,
      visibility: 'public',
      createdAtMs: Date.now(),
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'tokens', params.tokenId), {
      commentCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeComment(tokenId: string, commentId: string): Promise<void> {
  const path = `tokens/${tokenId}/comments/${commentId}`;
  try {
    await deleteDoc(doc(db, 'tokens', tokenId, 'comments', commentId));
    await updateDoc(doc(db, 'tokens', tokenId), {
      commentCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearAllTokens(): Promise<number> {
  const path = 'tokens';
  let deletedTotal = 0;
  try {
    // Bounded chunks keep each batch well below Firestore's 500-write limit
    for (let round = 0; round < 20; round++) {
      const snap = await getDocs(
        query(collection(db, 'tokens'), where('visibility', '==', 'public'), limit(100))
      );
      if (snap.empty) break;
      const batch = writeBatch(db);
      for (const d of snap.docs) {
        batch.delete(d.ref);
      }
      await batch.commit();
      deletedTotal += snap.size;
      if (snap.size < 100) break;
    }
    return deletedTotal;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
