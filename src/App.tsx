import { onAuthStateChanged, type User } from 'firebase/auth';
import { Newspaper, Rocket, Wallet } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BoardView } from './components/BoardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FeesView } from './components/FeesView';
import { Header } from './components/Header';
import { LegalView } from './components/LegalView';
import { MintLeafLogo } from './components/MintLeafLogo';
import { NewsDropView, type DeployedNewsCoinResult } from './components/NewsDropView';
import { PortfolioView } from './components/PortfolioView';
import { TokenDetailView } from './components/TokenDetailView';
import { WalletModal } from './components/WalletModal';
import { renderNewsCoinArtwork } from './lib/artwork';
import {
  getMarketCapSol,
  getSpotPriceSol,
  quoteBuy,
  setLiveSolUsdPrice,
  VIRTUAL_SOL_INIT,
  VIRTUAL_TOKEN_INIT,
} from './lib/bondingCurve';
import {
  ADMIN_EMAIL,
  auth,
  formatFriendlyAuthError,
  formatFriendlyFirestoreError,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from './lib/firebase';
import {
  executeCpmmSwap,
  type LiveCpmmPoolSnapshot,
} from './lib/raydiumCpmm';
import {
  claimLaunchLabCreatorFees,
  claimLaunchLabPlatformFees,
  createLaunchLabPool,
  executeLaunchLabTrade,
  getActiveLaunchLabPlatformId,
  registerLaunchLabPlatformConfig,
  type LiveLaunchLabPoolSnapshot,
} from './lib/raydiumLaunchLab';
import {
  detectWallet,
  fetchWalletBalanceSol,
  shortenAddress,
  type SolanaWalletProvider,
} from './lib/solana';
import {
  clearAllTokens,
  DEFAULT_CONFIG,
  ensureUserProfile,
  executeCurveTrade,
  fetchLaunchpadConfig,
  launchTokenRecord,
  postComment,
  recordOnChainTrade,
  removeComment,
  saveLaunchpadConfig,
  seedStarterTokens,
  subscribePublicTokens,
  subscribeTokenComments,
  subscribeTokenTrades,
  subscribeUserHoldings,
  subscribeUserProfile,
  topUpSandboxSol,
} from './lib/store';
import type {
  AppView,
  CommentRecord,
  HoldingRecord,
  LaunchNetwork,
  LaunchpadConfig,
  SolanaNetwork,
  TokenProtocol,
  TokenRecord,
  TradeRecord,
  UserProfile,
} from './types';

function MintyApp() {
  const [activeView, setActiveView] = useState<AppView>('board');
  const [pageFx, setPageFx] = useState<{
    kind: 'none' | 'open-to-mint' | 'open-to-ledger' | 'close-from-mint' | 'close-from-ledger';
    id: number;
    targetView?: AppView;
  }>({ kind: 'none', id: 0 });
  const pageFxTimerRef = useRef<number | undefined>(undefined);
  const [selectedTokenId, setSelectedTokenId] = useState<string>('');
  const [walletModalOpen, setWalletModalOpen] = useState(false);

  // Auth & profile
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [holdings, setHoldings] = useState<HoldingRecord[]>([]);

  // Solana wallet
  const walletProviderRef = useRef<SolanaWalletProvider | null>(null);
  const [walletAddress, setWalletAddress] = useState('');
  const [walletName, setWalletName] = useState('');
  const [solanaNetwork, setSolanaNetwork] = useState<SolanaNetwork>('devnet');
  const [walletBalanceSol, setWalletBalanceSol] = useState<number | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState('');

  // Launchpad data
  const [tokens, setTokens] = useState<TokenRecord[]>([]);
  const [tokensLoading, setTokensLoading] = useState(true);
  const [tokensError, setTokensError] = useState('');
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const [comments, setComments] = useState<CommentRecord[]>([]);
  const [config, setConfig] = useState<LaunchpadConfig>(DEFAULT_CONFIG);

  // Actions state
  const [seeding, setSeeding] = useState(false);
  const [newsDeploying, setNewsDeploying] = useState(false);
  const [newsDeployStep, setNewsDeployStep] = useState('');
  const [lastNewsResult, setLastNewsResult] = useState<DeployedNewsCoinResult | null>(null);
  const [toppingUp, setToppingUp] = useState(false);
  const [toast, setToast] = useState<string>('');
  const [solPriceUsd, setSolPriceUsd] = useState<number | null>(null);
  const [solChange24h, setSolChange24h] = useState<number | null>(null);
  const [isTyping, setIsTyping] = useState(false);

  // Hide the fixed mobile bottom nav and bring focused text fields clearly into view above the keyboard
  useEffect(() => {
    const isTextField = (el: EventTarget | null): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag === 'INPUT') {
        const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
        return !['checkbox', 'radio', 'range', 'button', 'submit', 'file'].includes(type);
      }
      return false;
    };

    let blurTimer: number | undefined;
    let scrollTimer: number | undefined;

    const onFocusIn = (e: FocusEvent) => {
      if (!isTextField(e.target)) return;
      if (blurTimer) window.clearTimeout(blurTimer);
      setIsTyping(true);
      const target = e.target;
      if (window.innerWidth < 768) {
        if (scrollTimer) window.clearTimeout(scrollTimer);
        scrollTimer = window.setTimeout(() => {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 180);
      }
    };

    const onFocusOut = () => {
      if (blurTimer) window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(() => {
        setIsTyping(isTextField(document.activeElement));
      }, 80);
    };

    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      if (blurTimer) window.clearTimeout(blurTimer);
      if (scrollTimer) window.clearTimeout(scrollTimer);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  // Live SOL/USD price used as the "price of the paper" and USD valuation formatter
  useEffect(() => {
    let cancelled = false;
    const loadPrice = async () => {
      try {
        const resp = await fetch('/api/sol-price');
        if (!resp.ok) return;
        const data = await resp.json();
        const usd = Number(data?.usd);
        if (!cancelled && Number.isFinite(usd) && usd > 0) {
          setLiveSolUsdPrice(usd);
          setSolPriceUsd(usd);
          const chg = Number(data?.change24hPct);
          setSolChange24h(Number.isFinite(chg) ? chg : null);
        }
      } catch {
        // Keep last valid price
      }
    };
    loadPrice();
    const timer = window.setInterval(loadPrice, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? '' : curr)), 3200);
  }, []);

  const isAdmin = Boolean(user?.email && user.emailVerified && user.email === ADMIN_EMAIL);
  const sandboxSolBalance = profile?.sandboxSolBalance ?? 10;

  // Startup probe + config load + auth subscription
  useEffect(() => {
    testConnection();
    fetchLaunchpadConfig().then(setConfig).catch(() => {});

    const unsubAuth = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (u && u.emailVerified) {
        ensureUserProfile(u.uid, u.displayName || u.email?.split('@')[0] || 'Trader').catch(() => {});
      } else {
        setProfile(null);
        setHoldings([]);
      }
    });
    return unsubAuth;
  }, []);

  // Public tokens listener
  useEffect(() => {
    const unsub = subscribePublicTokens(
      (list) => {
        setTokens(list);
        setTokensLoading(false);
        setTokensError('');
      },
      (err) => {
        setTokensLoading(false);
        setTokensError(formatFriendlyFirestoreError(err));
      }
    );
    return unsub;
  }, []);

  // User profile & holdings listeners
  const uid = user?.uid || '';
  useEffect(() => {
    if (!uid) return;
    const unsubProfile = subscribeUserProfile(
      uid,
      (p) => setProfile(p),
      () => {}
    );
    const unsubHoldings = subscribeUserHoldings(
      uid,
      (h) => setHoldings(h),
      () => {}
    );
    return () => {
      unsubProfile();
      unsubHoldings();
    };
  }, [uid]);

  // Selected token trades & comments listeners
  useEffect(() => {
    if (activeView !== 'token' || !selectedTokenId) {
      setTrades([]);
      setComments([]);
      return;
    }
    const unsubTrades = subscribeTokenTrades(
      selectedTokenId,
      (list) => setTrades(list),
      () => {}
    );
    const unsubComments = subscribeTokenComments(
      selectedTokenId,
      (list) => setComments(list),
      () => {}
    );
    return () => {
      unsubTrades();
      unsubComments();
    };
  }, [activeView, selectedTokenId]);

  const refreshSolanaBalance = useCallback(async (addr = walletAddress, net = solanaNetwork) => {
    if (!addr) return;
    setWalletLoading(true);
    try {
      const bal = await fetchWalletBalanceSol(addr, net);
      setWalletBalanceSol(bal);
    } catch {
      setWalletBalanceSol(null);
    } finally {
      setWalletLoading(false);
    }
  }, [walletAddress, solanaNetwork]);

  useEffect(() => {
    if (walletAddress) {
      refreshSolanaBalance(walletAddress, solanaNetwork);
    }
  }, [walletAddress, solanaNetwork, refreshSolanaBalance]);

  const handleConnectSolana = async () => {
    setWalletError('');
    const detected = detectWallet();
    if (!detected) {
      setWalletError('No Solana wallet detected. Install Phantom, Solflare, or Backpack in your browser.');
      return;
    }
    setWalletLoading(true);
    try {
      const res = await detected.provider.connect();
      const addr = res.publicKey.toBase58();
      walletProviderRef.current = detected.provider;
      setWalletAddress(addr);
      setWalletName(detected.name);
      showToast(`Connected ${detected.name} (${shortenAddress(addr, 4)})`);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Wallet connection canceled.');
    } finally {
      setWalletLoading(false);
    }
  };

  const handleDisconnectSolana = async () => {
    try {
      await walletProviderRef.current?.disconnect();
    } catch {
      // ignore disconnect errors from extensions
    }
    walletProviderRef.current = null;
    setWalletAddress('');
    setWalletName('');
    setWalletBalanceSol(null);
  };

  const handleSignInGoogle = async () => {
    setAuthError('');
    setAuthLoading(true);
    try {
      await signInWithGoogle();
      setAuthError('');
      showToast('Signed in successfully.');
    } catch (err) {
      const msg = formatFriendlyAuthError(err);
      setAuthError(msg);
      showToast(msg);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOutGoogle = async () => {
    await signOutUser();
    showToast('Signed out.');
  };

  const handleTopUpSandbox = async () => {
    if (!uid) {
      setWalletModalOpen(true);
      return;
    }
    setToppingUp(true);
    try {
      await topUpSandboxSol(uid, 10);
      showToast('Added 10 test SOL to your sandbox balance.');
    } catch (err) {
      showToast(formatFriendlyFirestoreError(err));
    } finally {
      setToppingUp(false);
    }
  };

  const handleSeedSamples = async () => {
    if (!uid) {
      setWalletModalOpen(true);
      showToast('Sign in first to load sample tokens.');
      return;
    }
    setSeeding(true);
    try {
      const count = await seedStarterTokens(uid, user?.displayName || 'Minty Starter');
      showToast(count > 0 ? `Loaded ${count} starter tokens.` : 'Tokens already exist on the board.');
    } catch (err) {
      showToast(formatFriendlyFirestoreError(err));
    } finally {
      setSeeding(false);
    }
  };

  const handleClearAllTokens = async (): Promise<number> => {
    if (!isAdmin) {
      throw new Error('Admin sign-in is required to clear all issues.');
    }
    const count = await clearAllTokens();
    setTokens([]);
    setSelectedTokenId('');
    setLastNewsResult(null);
    showToast(`Cleared ${count} issue${count === 1 ? '' : 's'}.`);
    return count;
  };

  const handleSendAndDeployNews = async (params: {
    amountSol: number;
    network: LaunchNetwork;
    categories?: string[];
    excludeCategories?: string[];
    keyword?: string;
    parody?: boolean;
  }) => {
    if (!uid) {
      setWalletModalOpen(true);
      throw new Error('Sign in with Google first.');
    }
    if (!Number.isFinite(params.amountSol) || params.amountSol < 0 || params.amountSol > 80) {
      throw new Error('Launch buy amount must be between 0 and 80 SOL.');
    }
    const safeAmountSol = Number(params.amountSol.toFixed(6));
    const categories = params.categories || [];
    const excludeCategories = params.excludeCategories || [];
    const keyword = (params.keyword || '').trim().slice(0, 80);
    const isParody = Boolean(params.parody);

    const scopeLabel = keyword
      ? `matching "${keyword}"`
      : categories.length > 0
        ? `${categories.join(', ')}`
        : 'live';

    setNewsDeploying(true);
    setNewsDeployStep(
      isParody
        ? `Typesetting parody edition from ${scopeLabel} news…`
        : `Scanning ${scopeLabel} news…`
    );

    try {
      const response = await fetch('/api/news-coin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          categories,
          excludeCategories,
          keyword,
          parody: isParody,
          excludeTickers: tokens.slice(0, 50).map((t) => t.ticker),
          excludeUrls: tokens
            .map((t) => t.websiteUrl)
            .filter((u): u is string => Boolean(u && u.startsWith('http')))
            .slice(0, 100),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Could not fetch today’s world news.');
      }

      const fallbackImage = renderNewsCoinArtwork({
        ticker: data.ticker,
        symbol: data.symbol,
        category: data.category,
        palette: data.palette,
      });

      const resolveUsableNewsImage = async (remoteUrl: unknown): Promise<string> => {
        if (typeof remoteUrl !== 'string' || !/^https?:\/\//i.test(remoteUrl)) return '';
        return new Promise((resolve) => {
          const img = new Image();
          img.referrerPolicy = 'no-referrer';
          const timer = setTimeout(() => {
            img.onload = null;
            img.onerror = null;
            resolve('');
          }, 3500);
          img.onload = () => {
            clearTimeout(timer);
            const w = img.naturalWidth;
            const h = img.naturalHeight;
            const ratio = h > 0 ? w / h : 99;
            // Reject tiny icons/placeholders and ultra-thin banner strips
            if (w >= 200 && h >= 120 && ratio <= 3.5 && ratio >= 0.3) {
              resolve(remoteUrl);
            } else {
              resolve('');
            }
          };
          img.onerror = () => {
            clearTimeout(timer);
            resolve('');
          };
          img.src = remoteUrl;
        });
      };

      const newsPhotoUrl = await resolveUsableNewsImage(data.imageUrl);
      const imageUrl = newsPhotoUrl || fallbackImage;

      let mintAddress = '';
      let txSignature = '';
      let poolId = '';
      let platformId = '';
      let protocol: TokenProtocol = 'sandbox';

      if (params.network === 'devnet' || params.network === 'mainnet-beta') {
        const provider = walletProviderRef.current;
        if (!provider || !walletAddress) {
          throw new Error('Connect your Phantom or Solflare wallet first.');
        }
        platformId = getActiveLaunchLabPlatformId(
          params.network,
          config.raydiumPlatformIdDevnet,
          config.raydiumPlatformIdMainnet
        );
        const metaParams = new URLSearchParams({
          n: String(data.name || '').slice(0, 32),
          d: String(data.description || '').slice(0, 90),
        });
        const metadataUri = `${window.location.origin}/api/token-meta/${encodeURIComponent(data.ticker)}.json?${metaParams.toString()}`.slice(0, 200);

        setNewsDeployStep(
          safeAmountSol > 0
            ? `Approve Raydium LaunchLab pool + ${safeAmountSol} SOL initial buy in your wallet…`
            : 'Approve Raydium LaunchLab pool creation in your wallet…'
        );
        const poolRes = await createLaunchLabPool({
          provider,
          payerAddress: walletAddress,
          network: params.network,
          name: data.name,
          symbol: data.ticker,
          uri: metadataUri,
          platformId,
          initialBuySol: safeAmountSol,
        });
        mintAddress = poolRes.mintAddress;
        txSignature = poolRes.signature;
        poolId = poolRes.poolId;
        platformId = poolRes.platformId;
        protocol = 'raydium-launchlab';
        setSolanaNetwork(params.network);
        refreshSolanaBalance(walletAddress, params.network);
      }

      setNewsDeployStep('Publishing your new coin to the live board…');
      const genrePrefix = isParody
        ? data.category
          ? `[Parody · ${data.category}]`
          : '[Parody]'
        : data.category
          ? `[${data.category}]`
          : '';
      const fullPitch = [genrePrefix, data.description]
        .filter(Boolean)
        .join(' ')
        .slice(0, 240);

      const recordPayload = {
        name: data.name,
        ticker: data.ticker,
        description: fullPitch,
        imageUrl,
        network: params.network,
        protocol,
        poolId,
        platformId,
        websiteUrl: data.sourceUrl || '',
        twitterUrl: '',
        initialBuySol: safeAmountSol,
        mintAuthorityRevoked: true,
        mintAddress,
        txSignature,
        creatorId: uid,
        creatorName: user?.displayName || user?.email?.split('@')[0] || 'News Deployer',
        creatorWallet: walletAddress ? shortenAddress(walletAddress, 4) : 'Sandbox Deployer',
        tradeFeePercent: config.tradeFeePercent,
        creatorFeePercent: config.creatorFeePercent,
      };

      let tokenId = '';
      try {
        tokenId = await launchTokenRecord(recordPayload);
      } catch (saveErr) {
        // Retry once so an already-confirmed on-chain pool is always recorded on the board
        tokenId = await launchTokenRecord(recordPayload).catch(() => {
          if (mintAddress) {
            throw new Error(
              `LaunchLab pool created on-chain (${shortenAddress(poolId || mintAddress, 6)}), but saving to the board failed. Check Solana Explorer for your pool.`
            );
          }
          throw saveErr;
        });
      }

      const launchedNowMs = Date.now();
      setTokens((prev) => {
        if (prev.some((t) => t.id === tokenId)) return prev;
        const initPrice = getSpotPriceSol(VIRTUAL_SOL_INIT, VIRTUAL_TOKEN_INIT);
        const initMcap = getMarketCapSol(VIRTUAL_SOL_INIT, VIRTUAL_TOKEN_INIT);
        const estQuote =
          safeAmountSol > 0
            ? quoteBuy(safeAmountSol, VIRTUAL_SOL_INIT, VIRTUAL_TOKEN_INIT, 0, config.tradeFeePercent)
            : null;
        const optimistic: TokenRecord = {
          id: tokenId,
          name: recordPayload.name,
          ticker: recordPayload.ticker,
          description: recordPayload.description,
          imageUrl: recordPayload.imageUrl,
          network: recordPayload.network,
          protocol: recordPayload.protocol,
          poolId: recordPayload.poolId,
          platformId: recordPayload.platformId,
          mintAddress: recordPayload.mintAddress,
          txSignature: recordPayload.txSignature,
          mintAuthorityRevoked: true,
          creatorId: recordPayload.creatorId,
          creatorName: recordPayload.creatorName,
          creatorWallet: recordPayload.creatorWallet,
          websiteUrl: recordPayload.websiteUrl,
          twitterUrl: recordPayload.twitterUrl,
          virtualSolReserve: estQuote ? estQuote.newVirtualSolReserve : VIRTUAL_SOL_INIT,
          virtualTokenReserve: estQuote ? estQuote.newVirtualTokenReserve : VIRTUAL_TOKEN_INIT,
          realSolRaised: estQuote ? estQuote.newRealSolRaised : 0,
          totalVolumeSol: estQuote ? estQuote.grossSolAmount : 0,
          currentPriceSol: estQuote ? estQuote.newPriceSol : initPrice,
          marketCapSol: estQuote ? estQuote.newMarketCapSol : initMcap,
          tradeCount: estQuote ? 1 : 0,
          commentCount: 0,
          status: estQuote?.graduated ? 'graduated' : 'bonding',
          visibility: 'public',
          priceHistory: [
            {
              t: launchedNowMs,
              priceSol: estQuote ? estQuote.newPriceSol : initPrice,
              marketCapSol: estQuote ? estQuote.newMarketCapSol : initMcap,
            },
          ],
          createdAtMs: launchedNowMs,
        };
        return [optimistic, ...prev];
      });

      setLastNewsResult({
        tokenId,
        name: data.name,
        ticker: data.ticker,
        headline: data.headline,
        description: data.description,
        category: data.category,
        sourceUrl: data.sourceUrl || '',
        sourceTitle: data.sourceTitle || '',
        imageUrl,
        network: params.network,
        protocol,
        poolId,
        platformId,
        mintAddress,
        txSignature,
        solSent: safeAmountSol,
        parody: Boolean(data.parody ?? isParody),
      });

      showToast(
        protocol === 'raydium-launchlab'
          ? `Launched $${data.ticker} on Raydium LaunchLab!`
          : `Deployed $${data.ticker} from today’s news!`
      );
    } finally {
      setNewsDeploying(false);
      setNewsDeployStep('');
    }
  };

  const selectedToken = useMemo(
    () => tokens.find((t) => t.id === selectedTokenId) || null,
    [tokens, selectedTokenId]
  );

  const selectedHolding = useMemo(
    () => holdings.find((h) => h.tokenId === selectedTokenId)?.amount || 0,
    [holdings, selectedTokenId]
  );

  const handleTrade = async (side: 'buy' | 'sell', amount: number) => {
    if (!uid || !selectedToken) return undefined;
    return await executeCurveTrade({
      tokenId: selectedToken.id,
      side,
      amountInput: amount,
      feePercent: config.tradeFeePercent,
      creatorFeePercent: config.creatorFeePercent,
      traderId: uid,
      traderName: user?.displayName || user?.email?.split('@')[0] || 'Trader',
      traderWallet: walletAddress ? shortenAddress(walletAddress, 4) : 'Sandbox Wallet',
    });
  };

  const handlePostComment = async (text: string) => {
    if (!uid || !selectedToken) return;
    await postComment({
      tokenId: selectedToken.id,
      authorId: uid,
      authorName: user?.displayName || user?.email?.split('@')[0] || 'Trader',
      text,
    });
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!selectedToken) return;
    await removeComment(selectedToken.id, commentId);
  };

  const handleLaunchLabTrade = async (params: {
    snapshot: LiveLaunchLabPoolSnapshot;
    side: 'buy' | 'sell';
    amountInput: number;
  }) => {
    if (!uid || !selectedToken) {
      throw new Error('Sign in with Google first.');
    }
    const provider = walletProviderRef.current;
    if (!provider || !walletAddress) {
      setWalletModalOpen(true);
      throw new Error('Connect your Phantom or Solflare wallet first.');
    }
    const net = selectedToken.network as SolanaNetwork;
    const res = await executeLaunchLabTrade({
      provider,
      ownerAddress: walletAddress,
      network: net,
      snapshot: params.snapshot,
      side: params.side,
      amountInput: params.amountInput,
      slippageBps: 250,
    });

    const feeSol = Number(res.quote.feeLamports) / 1e9;
    const platformFeeSol = Number(res.quote.platformFeeLamports) / 1e9;
    const creatorFeeSol = Number(res.quote.creatorFeeLamports) / 1e9;

    // Best-effort sync to Firestore ledger after on-chain confirmation
    await recordOnChainTrade({
      tokenId: selectedToken.id,
      side: params.side,
      solAmount: params.side === 'buy' ? res.quote.grossSolAmount : res.quote.netSolAmount,
      grossSolVolume: res.quote.grossSolAmount,
      tokenAmount: res.quote.tokenAmount,
      feeSol,
      platformFeeSol,
      creatorFeeSol,
      txSignature: res.signature,
      traderId: uid,
      traderName: user?.displayName || user?.email?.split('@')[0] || 'Trader',
      traderWallet: shortenAddress(walletAddress, 4),
      virtualSolReserve: res.nextSnapshot.virtualSolReserve,
      virtualTokenReserve: res.nextSnapshot.virtualTokenReserve,
      realSolRaised: res.nextSnapshot.realSolRaised,
      spotPriceSol: res.nextSnapshot.spotPriceSol,
      marketCapSol: res.nextSnapshot.marketCapSol,
      graduated: res.nextSnapshot.graduated,
    }).catch(() => {});

    refreshSolanaBalance(walletAddress, net);
    return res;
  };

  const handleCpmmTrade = async (params: {
    snapshot: LiveCpmmPoolSnapshot;
    side: 'buy' | 'sell';
    amountInput: number;
  }) => {
    if (!uid || !selectedToken) {
      throw new Error('Sign in with Google first.');
    }
    const provider = walletProviderRef.current;
    if (!provider || !walletAddress) {
      setWalletModalOpen(true);
      throw new Error('Connect your Phantom or Solflare wallet first.');
    }
    const net = selectedToken.network as SolanaNetwork;
    const res = await executeCpmmSwap({
      provider,
      ownerAddress: walletAddress,
      snapshot: params.snapshot,
      side: params.side,
      amountInput: params.amountInput,
      slippageBps: 250,
    });

    const next = res.nextSnapshot || params.snapshot;
    await recordOnChainTrade({
      tokenId: selectedToken.id,
      side: params.side,
      solAmount: params.side === 'buy' ? res.quote.grossSolAmount : res.quote.netSolAmount,
      grossSolVolume: res.quote.grossSolAmount,
      tokenAmount: res.quote.tokenAmount,
      feeSol: res.quote.feeSol,
      platformFeeSol: 0,
      creatorFeeSol: next.enableCreatorFee ? res.quote.feeSol * (Number(next.creatorFeeRate) / Math.max(1, Number(next.tradeFeeRate + next.creatorFeeRate))) : 0,
      txSignature: res.signature,
      traderId: uid,
      traderName: user?.displayName || user?.email?.split('@')[0] || 'Trader',
      traderWallet: shortenAddress(walletAddress, 4),
      virtualSolReserve: Number(next.reserveSolLamports) / 1e9,
      virtualTokenReserve: Number(next.reserveTokenRaw) / 10 ** next.tokenDecimals,
      realSolRaised: 85,
      spotPriceSol: next.spotPriceSol,
      marketCapSol: next.marketCapSol,
      graduated: true,
    }).catch(() => {});

    refreshSolanaBalance(walletAddress, net);
    return { signature: res.signature, quote: res.quote, nextSnapshot: next };
  };

  const handleClaimCreatorFees = async (network: SolanaNetwork) => {
    const provider = walletProviderRef.current;
    if (!provider || !walletAddress) {
      setWalletModalOpen(true);
      throw new Error('Connect your creator Solana wallet first.');
    }
    const res = await claimLaunchLabCreatorFees({
      provider,
      creatorAddress: walletAddress,
      network,
    });
    refreshSolanaBalance(walletAddress, network);
    showToast('Creator fees claimed to your wallet!');
    return res;
  };

  const handleRegisterPlatformConfig = async (params: {
    network: SolanaNetwork;
    payoutAddress: string;
    platformFeePercent: number;
    creatorFeePercent: number;
  }) => {
    if (!uid || !isAdmin) {
      throw new Error('Sign in with the launchpad owner account first.');
    }
    const provider = walletProviderRef.current;
    if (!provider || !walletAddress) {
      setWalletModalOpen(true);
      throw new Error('Connect your Phantom or Solflare wallet first.');
    }
    const res = await registerLaunchLabPlatformConfig({
      provider,
      adminAddress: walletAddress,
      payoutAddress: params.payoutAddress || walletAddress,
      network: params.network,
      platformFeePercent: params.platformFeePercent,
      creatorFeePercent: params.creatorFeePercent,
      name: 'minty.news',
      web: window.location.origin,
    });

    const nextCfg = {
      feeWalletAddress: config.feeWalletAddress || params.payoutAddress || walletAddress,
      launchFeeSol: config.launchFeeSol,
      tradeFeePercent: config.tradeFeePercent,
      creatorFeePercent: config.creatorFeePercent,
      raydiumPlatformIdDevnet:
        params.network === 'devnet' ? res.platformId : config.raydiumPlatformIdDevnet || '',
      raydiumPlatformIdMainnet:
        params.network === 'mainnet-beta' ? res.platformId : config.raydiumPlatformIdMainnet || '',
    };
    await saveLaunchpadConfig(uid, nextCfg);
    setConfig({ ...nextCfg, updatedBy: uid });
    refreshSolanaBalance(walletAddress, params.network);
    showToast(`Registered LaunchLab Platform PDA on ${params.network}!`);
    return res;
  };

  const handleClaimPlatformFees = async (params: {
    network: SolanaNetwork;
    platformId: string;
  }) => {
    const provider = walletProviderRef.current;
    if (!provider || !walletAddress) {
      setWalletModalOpen(true);
      throw new Error('Connect your payout Solana wallet first.');
    }
    const res = await claimLaunchLabPlatformFees({
      provider,
      payoutAddress: walletAddress,
      platformId: params.platformId,
      network: params.network,
    });
    refreshSolanaBalance(walletAddress, params.network);
    showToast('Platform fees claimed to your wallet!');
    return res;
  };

  const handleSaveConfig = async (next: {
    feeWalletAddress: string;
    launchFeeSol: number;
    tradeFeePercent: number;
    creatorFeePercent: number;
    raydiumPlatformIdDevnet?: string;
    raydiumPlatformIdMainnet?: string;
  }) => {
    if (!uid) return;
    const merged = {
      ...next,
      raydiumPlatformIdDevnet: next.raydiumPlatformIdDevnet ?? config.raydiumPlatformIdDevnet ?? '',
      raydiumPlatformIdMainnet: next.raydiumPlatformIdMainnet ?? config.raydiumPlatformIdMainnet ?? '',
    };
    await saveLaunchpadConfig(uid, merged);
    setConfig({ ...merged, updatedBy: uid });
  };

  const isOpenSpread = activeView === 'news' || activeView === 'portfolio';

  const spreadSide: 'cover' | 'left' | 'right' =
    activeView === 'news'
      ? 'left'
      : activeView === 'portfolio' || activeView === 'fees'
        ? 'right'
        : 'cover';

  useEffect(() => {
    return () => {
      if (pageFxTimerRef.current) window.clearTimeout(pageFxTimerRef.current);
    };
  }, []);

  const finishPageFx = useCallback((fxId: number, targetView?: AppView) => {
    if (pageFxTimerRef.current) {
      window.clearTimeout(pageFxTimerRef.current);
      pageFxTimerRef.current = undefined;
    }
    setPageFx((curr) => {
      if (curr.id !== fxId) return curr;
      return { kind: 'none', id: curr.id };
    });
    if (targetView) {
      setActiveView(targetView);
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const navigate = (view: AppView) => {
    if (view === activeView && pageFx.kind === 'none') return;

    const wasSpread = activeView === 'news' || activeView === 'portfolio';
    const nextIsSpread = view === 'news' || view === 'portfolio';

    if (pageFxTimerRef.current) {
      window.clearTimeout(pageFxTimerRef.current);
      pageFxTimerRef.current = undefined;
    }

    if (view === 'board' && activeView !== 'board') {
      // Fold Mint Desk (with [front] printed on its back) back right over Ledger!
      const nextId = pageFx.id + 1;
      const closeKind = activeView === 'news' ? 'close-from-mint' : 'close-from-ledger';
      setPageFx({ kind: closeKind, id: nextId, targetView: 'board' });
      pageFxTimerRef.current = window.setTimeout(() => {
        finishPageFx(nextId, 'board');
      }, 1080);
      return;
    }

    if (activeView === 'board' && (view === 'news' || view === 'portfolio')) {
      // Unfold the newspaper: [front] flips left revealing Ledger on right & Mint Desk on left,
      // and smoothly slides right into Mint Desk (or settles on Ledger)!
      const nextId = pageFx.id + 1;
      const openKind = view === 'news' ? 'open-to-mint' : 'open-to-ledger';
      setActiveView(view);
      setPageFx({ kind: openKind, id: nextId });
      window.scrollTo({ top: 0, behavior: 'auto' });
      pageFxTimerRef.current = window.setTimeout(() => {
        finishPageFx(nextId);
      }, 1120);
      return;
    }

    // Sliding smoothly across the open two-page spread (Mint Desk <-> Ledger) or switching inner views
    if (!(wasSpread && nextIsSpread)) {
      setPageFx((curr) => (curr.kind === 'none' ? curr : { kind: 'none', id: curr.id }));
    }
    setActiveView(view);
    if (window.scrollY > 120) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const pageTurnKey = isOpenSpread
    ? 'open-spread'
    : activeView === 'token'
      ? `token-${selectedTokenId}`
      : activeView;

  const isCoverFlipping = pageFx.kind !== 'none';
  const isOpening = pageFx.kind === 'open-to-mint' || pageFx.kind === 'open-to-ledger';
  const trackFxClass =
    pageFx.kind === 'open-to-mint'
      ? 'book-fold-track--open-mint'
      : pageFx.kind === 'open-to-ledger'
        ? 'book-fold-track--open-ledger'
        : pageFx.kind === 'close-from-mint'
          ? 'book-fold-track--close-mint'
          : 'book-fold-track--close-ledger';

  return (
    <div className="min-h-screen overflow-x-clip px-1.5 pt-1.5 sm:px-4 sm:py-4 lg:px-8 lg:py-0 xl:px-12">
      <div
        data-spread-side={spreadSide}
        data-spread-active={isOpenSpread ? 'true' : 'false'}
        data-cover-flipping={isCoverFlipping ? 'true' : 'false'}
        className="broadsheet-sheet relative mx-auto flex min-h-[calc(100vh-0.375rem)] max-w-[1320px] flex-col text-[#121b17] sm:min-h-[calc(100vh-2rem)] lg:min-h-[calc(100vh-2.75rem)]"
      >
        {/* True 3D book-fold opening/closing spread:
            [ front ] is printed on the back of Mint Desk (left page), lying folded over Ledger (right page). */}
        {isCoverFlipping && (
          <div key={`book-${pageFx.id}`} className="book-fold-stage" aria-hidden="true">
            <div className="book-fold-viewport">
              <div
                className={`book-fold-track ${trackFxClass}`}
                onAnimationEnd={(e) => {
                  if (e.target !== e.currentTarget) return;
                  finishPageFx(pageFx.id, pageFx.targetView);
                }}
              >
                {/* LEFT LEAF: Mint Desk on the inside, real Front Page on the outside back */}
                <div
                  className={`book-fold-page book-fold-left ${
                    isOpening ? 'book-fold-left--open' : 'book-fold-left--close'
                  }`}
                >
                  {/* Inside face (visible when open): real MINT DESK */}
                  <div className="book-fold-face book-fold-face--mint">
                    <Header
                      activeView="news"
                      onNavigate={() => {}}
                      walletAddress={walletAddress}
                      userDisplayName={user?.displayName || ''}
                      onOpenWallet={() => {}}
                    />
                    <NewsDropView
                      config={config}
                      walletAddress={walletAddress}
                      walletBalanceSol={walletBalanceSol}
                      isSignedIn={Boolean(uid)}
                      sandboxSolBalance={sandboxSolBalance}
                      deploying={false}
                      deployStep=""
                      lastResult={null}
                      onSendAndDeploy={async () => {}}
                      onOpenToken={() => {}}
                      onOpenWallet={() => {}}
                      onResetResult={() => {}}
                    />
                    <div className="book-face-shade book-face-shade--mint" />
                  </div>

                  {/* Outside face (visible when folded closed): real [ front ] COVER */}
                  <div className="book-fold-face book-fold-face--front">
                    <Header
                      activeView="board"
                      onNavigate={() => {}}
                      walletAddress={walletAddress}
                      userDisplayName={user?.displayName || ''}
                      onOpenWallet={() => {}}
                    />
                    <BoardView
                      tokens={tokens}
                      config={config}
                      solPriceUsd={solPriceUsd}
                      solChange24h={solChange24h}
                      loading={tokensLoading}
                      error={tokensError}
                      onSelectToken={() => {}}
                      onGoLaunch={() => {}}
                      onSeedSamples={() => {}}
                      seeding={false}
                    />
                    <div className="book-face-shade book-face-shade--front" />
                  </div>
                </div>

                {/* RIGHT PAGE: real LEDGER lying flat underneath the folding cover */}
                <div className="book-fold-page book-fold-right">
                  <Header
                    activeView="portfolio"
                    onNavigate={() => {}}
                    walletAddress={walletAddress}
                    userDisplayName={user?.displayName || ''}
                    onOpenWallet={() => {}}
                  />
                  <PortfolioView
                    tokens={tokens}
                    holdings={holdings}
                    config={config}
                    currentUserId={uid}
                    sandboxSolBalance={sandboxSolBalance}
                    walletAddress={walletAddress}
                    walletBalanceSol={walletBalanceSol}
                    solanaNetwork={solanaNetwork}
                    toppingUp={false}
                    onTopUpSandbox={() => {}}
                    onOpenWallet={() => {}}
                    onSelectToken={() => {}}
                    onGoLaunch={() => {}}
                  />
                  <div
                    className={`book-cast-shadow ${
                      isOpening ? 'book-cast-shadow--open' : 'book-cast-shadow--close'
                    }`}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        <div className={isCoverFlipping ? 'invisible' : ''}>
          <Header
            activeView={activeView}
            onNavigate={navigate}
            walletAddress={walletAddress}
            userDisplayName={user?.displayName || ''}
            onOpenWallet={() => setWalletModalOpen(true)}
          />
        </div>

        <main className={`page-turn-stage relative flex-1 overflow-x-clip ${isCoverFlipping ? 'invisible' : ''}`}>
          <div key={pageTurnKey}>
            {activeView === 'board' && (
              <BoardView
                tokens={tokens}
                config={config}
                solPriceUsd={solPriceUsd}
                solChange24h={solChange24h}
                loading={tokensLoading}
                error={tokensError}
                onSelectToken={(id) => {
                  setSelectedTokenId(id);
                  navigate('token');
                }}
                onGoLaunch={() => navigate('news')}
                onSeedSamples={handleSeedSamples}
                seeding={seeding}
              />
            )}

            {isOpenSpread && (
              <div className="open-spread-viewport">
                <div
                  className="open-spread-track"
                  data-active-page={activeView === 'portfolio' ? 'right' : 'left'}
                >
                  {/* LEFT PAGE: Mint Desk (with real Ledger visibly peeking on the right across the center crease) */}
                  <section
                    aria-label="Mint Desk"
                    className={`open-spread-page open-spread-page--left ${
                      activeView !== 'news' ? 'open-spread-page--inactive' : ''
                    }`}
                  >
                    {activeView !== 'news' && (
                      <button
                        type="button"
                        onClick={() => navigate('news')}
                        aria-label="Slide left to Mint Desk"
                        className="open-spread-peek-hit open-spread-peek-hit--left"
                      />
                    )}
                    <div aria-hidden={activeView !== 'news'}>
                      <NewsDropView
                        config={config}
                        walletAddress={walletAddress}
                        walletBalanceSol={walletBalanceSol}
                        isSignedIn={Boolean(uid)}
                        sandboxSolBalance={sandboxSolBalance}
                        deploying={newsDeploying}
                        deployStep={newsDeployStep}
                        lastResult={lastNewsResult}
                        onSendAndDeploy={handleSendAndDeployNews}
                        onOpenToken={(id) => {
                          setSelectedTokenId(id);
                          navigate('token');
                        }}
                        onOpenWallet={() => setWalletModalOpen(true)}
                        onResetResult={() => setLastNewsResult(null)}
                        onGoFees={() => navigate('fees')}
                        onOpenLegal={() => navigate('legal')}
                      />
                    </div>
                  </section>

                  {/* RIGHT PAGE: Ledger (with real Mint Desk visibly peeking on the left across the center crease) */}
                  <section
                    aria-label="Ledger"
                    className={`open-spread-page open-spread-page--right ${
                      activeView !== 'portfolio' ? 'open-spread-page--inactive' : ''
                    }`}
                  >
                    {activeView !== 'portfolio' && (
                      <button
                        type="button"
                        onClick={() => navigate('portfolio')}
                        aria-label="Slide right to Ledger"
                        className="open-spread-peek-hit open-spread-peek-hit--right"
                      />
                    )}
                    <div aria-hidden={activeView !== 'portfolio'}>
                      <PortfolioView
                        tokens={tokens}
                        holdings={holdings}
                        config={config}
                        currentUserId={uid}
                        sandboxSolBalance={sandboxSolBalance}
                        walletAddress={walletAddress}
                        walletBalanceSol={walletBalanceSol}
                        solanaNetwork={solanaNetwork}
                        toppingUp={toppingUp}
                        onTopUpSandbox={handleTopUpSandbox}
                        onOpenWallet={() => setWalletModalOpen(true)}
                        onSelectToken={(id) => {
                          setSelectedTokenId(id);
                          navigate('token');
                        }}
                        onGoLaunch={() => navigate('news')}
                        onClaimCreatorFees={handleClaimCreatorFees}
                      />
                    </div>
                  </section>
                </div>
              </div>
            )}

            {activeView === 'token' && selectedToken && (
              <TokenDetailView
                token={selectedToken}
                trades={trades}
                comments={comments}
                config={config}
                heldAmount={selectedHolding}
                sandboxSolBalance={sandboxSolBalance}
                walletAddress={walletAddress}
                walletBalanceSol={walletBalanceSol}
                currentUserId={uid}
                isAdmin={isAdmin}
                onBack={() => navigate('board')}
                onTrade={handleTrade}
                onLaunchLabTrade={handleLaunchLabTrade}
                onCpmmTrade={handleCpmmTrade}
                onClaimCreatorFees={handleClaimCreatorFees}
                onPostComment={handlePostComment}
                onDeleteComment={handleDeleteComment}
                onOpenWallet={() => setWalletModalOpen(true)}
              />
            )}

            {activeView === 'token' && !selectedToken && (
              <div className="mx-auto max-w-3xl px-4 py-20 text-center">
                <h1 className="font-display text-3xl font-bold text-[#16211c]">Edition not found</h1>
                <button
                  type="button"
                  onClick={() => navigate('board')}
                  className="mt-4 border border-[#16211c] bg-[#16211c] px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#f5faf6] hover:bg-[#203029] cursor-pointer"
                >
                  Back to Front Page
                </button>
              </div>
            )}

            {activeView === 'fees' && isAdmin && (
              <FeesView
                config={config}
                tokens={tokens}
                isAdmin={isAdmin}
                walletAddress={walletAddress}
                walletBalanceSol={walletBalanceSol}
                solanaNetwork={solanaNetwork}
                onSaveConfig={handleSaveConfig}
                onRegisterPlatformConfig={handleRegisterPlatformConfig}
                onClaimPlatformFees={handleClaimPlatformFees}
                onClearAllTokens={handleClearAllTokens}
                onOpenWallet={() => setWalletModalOpen(true)}
              />
            )}
            {activeView === 'fees' && !isAdmin && (
              <PortfolioView
                tokens={tokens}
                holdings={holdings}
                config={config}
                currentUserId={uid}
                sandboxSolBalance={sandboxSolBalance}
                walletAddress={walletAddress}
                walletBalanceSol={walletBalanceSol}
                solanaNetwork={solanaNetwork}
                toppingUp={toppingUp}
                onTopUpSandbox={handleTopUpSandbox}
                onOpenWallet={() => setWalletModalOpen(true)}
                onSelectToken={(id) => {
                  setSelectedTokenId(id);
                  navigate('token');
                }}
                onGoLaunch={() => navigate('news')}
                onClaimCreatorFees={handleClaimCreatorFees}
              />
            )}
            {activeView === 'legal' && (
              <LegalView config={config} onBack={() => navigate('board')} />
            )}
          </div>
        </main>

      <footer
        className={`oxford-rule-top bg-[#eaf2ec] pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0 ${
          isCoverFlipping ? 'invisible' : ''
        }`}
      >
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-10">
          <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <MintLeafLogo className="h-5 w-5 shrink-0 text-[#13503b]" />
              <p className="font-masthead text-2xl leading-none text-[#121b17]">
                Minty.News
              </p>
              <span className="ml-0.5 self-baseline font-mono text-[11px] tracking-[0.06em] text-[#53635b]">
                minty.news · Est. MMXXVI
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 font-display text-[11px] uppercase tracking-[0.09em] text-[#36453e]">
              <button type="button" onClick={() => navigate('board')} className="hover:text-[#121b17] cursor-pointer">
                Front Page
              </button>
              <button type="button" onClick={() => navigate('news')} className="hover:text-[#121b17] cursor-pointer">
                Mint Desk
              </button>
              <button type="button" onClick={() => navigate('portfolio')} className="hover:text-[#121b17] cursor-pointer">
                Ledger
              </button>
              <button
                type="button"
                onClick={() => navigate('legal')}
                className="font-semibold text-[#7f1d1d] underline underline-offset-2 hover:text-[#121b17] cursor-pointer"
              >
                Notices &amp; Terms
              </button>
            </div>
          </div>

          <div className="mt-3.5 flex flex-col gap-1.5 border-t border-[#b8cabd] pt-3 text-[11px] leading-relaxed text-[#53635b] sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-3xl italic">
              <strong className="not-italic font-semibold text-[#121b17]">Colophon &amp; Risk:</strong> High volatility—only commit funds you can afford to lose. Non-custodial software, not financial advice. 18+.
            </p>
            <button
              type="button"
              onClick={() => navigate('legal')}
              className="shrink-0 self-start font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#121b17] underline underline-offset-2 hover:text-[#7f1d1d] sm:self-auto cursor-pointer"
            >
              Terms &amp; Privacy →
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Nav */}
      <nav
        aria-label="Mobile navigation"
        className={`fixed bottom-0 inset-x-0 z-30 min-h-14 items-stretch justify-around border-t-2 border-[#121b17] bg-[#f5faf6] pb-[env(safe-area-inset-bottom)] md:hidden ${
          isTyping ? 'hidden' : 'flex'
        }`}
      >
        {(
          [
            { id: 'board', label: 'Front', icon: Newspaper },
            { id: 'news', label: 'Mint', icon: Rocket },
            { id: 'portfolio', label: 'Ledger', icon: Wallet },
          ] as { id: AppView; label: string; icon: typeof Newspaper }[]
        ).map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id || (item.id === 'board' && activeView === 'token');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.id)}
              className={`flex min-w-[64px] flex-1 flex-col items-center justify-center gap-0.5 border-t-2 font-display text-[10px] font-semibold uppercase tracking-[0.06em] cursor-pointer ${
                active ? 'border-[#121b17] bg-[#dce8df]/70 text-[#121b17]' : 'border-transparent text-[#53635b]'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <WalletModal
        open={walletModalOpen}
        onClose={() => {
          setAuthError('');
          setWalletModalOpen(false);
        }}
        user={user}
        authLoading={authLoading}
        authError={authError}
        onSignInGoogle={handleSignInGoogle}
        onSignOutGoogle={handleSignOutGoogle}
        walletAddress={walletAddress}
        walletName={walletName}
        walletBalanceSol={walletBalanceSol}
        walletLoading={walletLoading}
        walletError={walletError}
        solanaNetwork={solanaNetwork}
        onChangeNetwork={setSolanaNetwork}
        onConnectSolana={handleConnectSolana}
        onDisconnectSolana={handleDisconnectSolana}
        onRefreshBalance={() => refreshSolanaBalance()}
        sandboxSolBalance={sandboxSolBalance}
        onTopUpSandbox={handleTopUpSandbox}
        toppingUp={toppingUp}
        isAdmin={isAdmin}
        onOpenAdmin={() => navigate('fees')}
      />

      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-4 bottom-20 z-50 flex justify-center md:bottom-6"
        >
          <div className="toast-enter pointer-events-auto max-w-md border border-[#121b17] bg-[#121b17] px-4 py-2.5 text-center font-mono text-xs font-medium text-[#f5faf6]">
            {toast}
          </div>
        </div>
      ) : null}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MintyApp />
    </ErrorBoundary>
  );
}
