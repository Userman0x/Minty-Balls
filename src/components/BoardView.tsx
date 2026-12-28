import { ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, ExternalLink, Rocket, Search, Star } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatRelativeTime,
  formatSol,
  formatUsdFromSol,
  getBondingProgressPct,
  getFeeSplit,
} from '../lib/bondingCurve';
import { shortenAddress } from '../lib/solana';
import { parseBroadsheetMeta } from '../lib/textUtils';
import { loadWatchlist, toggleWatchlistId } from '../lib/watchlist';
import {
  NEWS_GENRES,
  type LaunchpadConfig,
  type NewsGenre,
  type NewsGenreFilter,
  type PricePoint,
  type SortOption,
  type TokenRecord,
} from '../types';
import { MintLeafLogo } from './MintLeafLogo';
import { TokenImage } from './TokenImage';

interface BoardViewProps {
  tokens: TokenRecord[];
  config: LaunchpadConfig;
  solPriceUsd: number | null;
  solChange24h: number | null;
  loading: boolean;
  error: string;
  onSelectToken: (tokenId: string) => void;
  onGoLaunch: () => void;
  onSeedSamples: () => void;
  seeding: boolean;
}

type BoardTab = SortOption | 'saved';
type FlashKind = 'buy' | 'sell' | 'launch';

function formatBroadsheetDate(date: Date): string {
  return date.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function toRoman(num: number): string {
  const map: Array<[number, string]> = [
    [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
  ];
  let n = Math.max(1, num);
  let out = '';
  for (const [val, sym] of map) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

function inferTokenGenre(token: TokenRecord): NewsGenre | '' {
  const meta = parseBroadsheetMeta(token.description);
  if (meta.genre) {
    const found = NEWS_GENRES.find((g) => g.toLowerCase() === meta.genre.toLowerCase());
    if (found) return found;
  }
  const url = (token.websiteUrl || '').toLowerCase();
  if (!url) return '';
  if (/(coindesk|cointelegraph|decrypt\.co|theblock\.co|bitcoinmagazine|cryptoslate)/.test(url)) return 'Crypto';
  if (/(cnbc\.com|marketwatch|dowjones|finance\.yahoo|investing\.com|bbc\..*business|guardian\..*business|npr\.org.*business)/.test(url)) return 'Finance';
  if (/(arstechnica|theverge|techcrunch|wired\.com|engadget|technologyreview|ycombinator|bbc\..*technology)/.test(url)) return 'Tech';
  if (/(nasa\.gov|sciencedaily|phys\.org|livescience|space\.com|guardian\.com\/science|bbc\..*science)/.test(url)) return 'Science';
  if (/(espn\.com|skysports|sports\.yahoo|cbssports|bbc\..*sport|guardian\..*sport)/.test(url)) return 'Sports';
  if (/(variety\.com|rollingstone|indiewire|smithsonianmag|bbc\..*entertainment|guardian\..*culture)/.test(url)) return 'Culture';
  if (/(mongabay|grist\.org|e360\.yale|carbonbrief|guardian\..*environment)/.test(url)) return 'Environment';
  if (/(atlasobscura|boingboing|odditycentral|mentalfloss|futurism\.com|laughingsquid)/.test(url)) return 'Weird';
  if (/(bbc\..*world|aljazeera|dw\.com|france24|cbc\.ca|news\.un\.org|abcnews|guardian\.com\/world|npr\.org)/.test(url)) return 'World';
  return '';
}

function getSourceHostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return 'Source';
  }
}

function getNetworkShort(token: TokenRecord): string {
  if (token.network === 'sandbox') return 'Sandbox';
  return token.network === 'devnet' ? 'Devnet' : 'Mainnet';
}

function getLastActiveMs(token: TokenRecord): number {
  const hist = token.priceHistory;
  const lastPointMs =
    Array.isArray(hist) && hist.length > 0 ? Number(hist[hist.length - 1]?.t) || 0 : 0;
  return Math.max(token.createdAtMs || 0, lastPointMs);
}

// Scales naturally from low traffic (fresh launches stay visible) to high traffic (latest surging volume leads)
function computeLatestVolumeScore(token: TokenRecord, nowMs: number): number {
  const lastActiveMs = getLastActiveMs(token);
  const ageHours = Math.max(0, (nowMs - lastActiveMs) / 3_600_000);
  const vol = Math.max(0.02, Number(token.totalVolumeSol) || 0);
  const trades = Math.max(0, Number(token.tradeCount) || 0);
  const activityBoost = 1 + Math.min(2.5, Math.log1p(trades) * 0.55);
  return (vol * activityBoost) / Math.pow(ageHours + 1.5, 0.72);
}

function MiniSparkline({ points, className = '' }: { points: PricePoint[]; className?: string }) {
  const safePoints = points && points.length >= 2 ? points : null;
  if (!safePoints) {
    return (
      <svg viewBox="0 0 80 24" className={className} aria-hidden="true">
        <line x1="2" y1="16" x2="78" y2="16" stroke="#9db2a3" strokeWidth="1.2" strokeDasharray="3 3" />
      </svg>
    );
  }
  const values = safePoints.map((p) => p.marketCapSol);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const coords = values.map((v, i) => {
    const x = 2 + (i / (values.length - 1)) * 76;
    const y = 21 - ((v - min) / span) * 17;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const rising = values[values.length - 1] >= values[0];
  const stroke = rising ? '#13503b' : '#7f1d1d';

  return (
    <svg viewBox="0 0 80 24" className={className} aria-hidden="true">
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.6"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={coords.join(' ')}
      />
    </svg>
  );
}

export function BoardView({
  tokens,
  config,
  solPriceUsd,
  solChange24h,
  loading,
  error,
  onSelectToken,
  onGoLaunch,
  onSeedSamples,
  seeding,
}: BoardViewProps) {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<BoardTab>('trending');
  const [genreFilter, setGenreFilter] = useState<NewsGenreFilter>('All');
  const [currentPage, setCurrentPage] = useState(1);
  const [watchlist, setWatchlist] = useState<string[]>(() => loadWatchlist());
  const [copiedId, setCopiedId] = useState<string>('');
  const [flashMap, setFlashMap] = useState<Record<string, FlashKind>>({});

  const boardIndexRef = useRef<HTMLElement | null>(null);
  const prevSnapRef = useRef<Map<string, { volume: number; trades: number; realSol: number }> | null>(null);
  const flashTimersRef = useRef<Map<string, number>>(new Map());
  const editionDate = useMemo(() => formatBroadsheetDate(new Date()), []);

  // Reset to page 1 whenever filters or sort change
  useEffect(() => {
    setCurrentPage(1);
  }, [search, sortBy, genreFilter]);

  // Live wet-ink flash animations driven by the existing Firestore snapshot (0 extra queries)
  useEffect(() => {
    if (loading) return;
    const nextSnap = new Map<string, { volume: number; trades: number; realSol: number }>();
    const prevSnap = prevSnapRef.current;
    const newFlashes: Array<[string, FlashKind]> = [];

    for (const t of tokens) {
      nextSnap.set(t.id, {
        volume: t.totalVolumeSol || 0,
        trades: t.tradeCount || 0,
        realSol: t.realSolRaised || 0,
      });
      if (!prevSnap) continue;
      const old = prevSnap.get(t.id);
      if (!old) {
        newFlashes.push([t.id, 'launch']);
      } else if (t.realSolRaised > old.realSol + 0.00001) {
        newFlashes.push([t.id, 'buy']);
      } else if (t.realSolRaised < old.realSol - 0.00001) {
        newFlashes.push([t.id, 'sell']);
      } else if (t.tradeCount > old.trades || t.totalVolumeSol > old.volume + 0.00001) {
        newFlashes.push([t.id, 'buy']);
      }
    }

    prevSnapRef.current = nextSnap;
    if (newFlashes.length === 0) return;

    setFlashMap((prev) => {
      const copy = { ...prev };
      for (const [id, kind] of newFlashes) copy[id] = kind;
      return copy;
    });

    for (const [id] of newFlashes) {
      const prevTimer = flashTimersRef.current.get(id);
      if (prevTimer) window.clearTimeout(prevTimer);
      const timer = window.setTimeout(() => {
        setFlashMap((prev) => {
          if (!(id in prev)) return prev;
          const copy = { ...prev };
          delete copy[id];
          return copy;
        });
        flashTimersRef.current.delete(id);
      }, 2400);
      flashTimersRef.current.set(id, timer);
    }
  }, [tokens, loading]);

  useEffect(() => {
    const timers = flashTimersRef.current;
    return () => {
      for (const timer of timers.values()) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  const feeSplit = useMemo(
    () => getFeeSplit(config.tradeFeePercent, config.creatorFeePercent),
    [config.tradeFeePercent, config.creatorFeePercent]
  );

  const stats = useMemo(() => {
    const graduated = tokens.filter((t) => t.status === 'graduated').length;
    const volumeSol = tokens.reduce((sum, t) => sum + (Number(t.totalVolumeSol) || 0), 0);
    return { total: tokens.length, graduated, volumeSol };
  }, [tokens]);

  // Tick periodically so dynamic recency decay stays fresh without reloading
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Precompute dynamic latest-volume momentum score once per snapshot/tick
  const scoreMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of tokens) {
      map.set(t.id, computeLatestVolumeScore(t, nowTick));
    }
    return map;
  }, [tokens, nowTick]);

  // Lead Dispatch: highest dynamic latest-volume momentum among active issues
  const kingToken = useMemo(() => {
    if (tokens.length === 0) return null;
    const active = tokens.filter((t) => t.status !== 'graduated');
    const pool = active.length > 0 ? active : tokens;
    return [...pool].sort((a, b) => {
      const diff = (scoreMap.get(b.id) || 0) - (scoreMap.get(a.id) || 0);
      if (Math.abs(diff) > 1e-6) return diff;
      return getLastActiveMs(b) - getLastActiveMs(a);
    })[0];
  }, [tokens, scoreMap]);

  // Latest tape items ordered by most recent trade/launch activity + live flashes
  const wireTokens = useMemo(() => {
    if (tokens.length === 0) return [];
    return [...tokens]
      .sort((a, b) => {
        const aFlash = flashMap[a.id] ? 1 : 0;
        const bFlash = flashMap[b.id] ? 1 : 0;
        if (bFlash !== aFlash) return bFlash - aFlash;
        return getLastActiveMs(b) - getLastActiveMs(a);
      })
      .slice(0, 8);
  }, [tokens, flashMap]);

  const shouldMarquee = wireTokens.length >= 4;

  const filteredTokens = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = tokens.filter((t) => {
      if (sortBy === 'graduated' && t.status !== 'graduated') return false;
      if (sortBy === 'saved' && !watchlist.includes(t.id)) return false;
      if (genreFilter !== 'All' && inferTokenGenre(t) !== genreFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.ticker.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        (t.mintAddress || '').toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    if (sortBy === 'newest') {
      sorted.sort((a, b) => b.createdAtMs - a.createdAtMs);
    } else if (sortBy === 'graduating') {
      sorted.sort((a, b) => {
        if (a.status === 'graduated' && b.status !== 'graduated') return 1;
        if (a.status !== 'graduated' && b.status === 'graduated') return -1;
        return b.realSolRaised - a.realSolRaised;
      });
    } else {
      sorted.sort((a, b) => {
        const diff = (scoreMap.get(b.id) || 0) - (scoreMap.get(a.id) || 0);
        if (Math.abs(diff) > 1e-6) return diff;
        return getLastActiveMs(b) - getLastActiveMs(a);
      });
    }
    return sorted;
  }, [tokens, search, sortBy, genreFilter, watchlist, scoreMap]);

  const handleToggleWatchlist = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setWatchlist(toggleWatchlistId(id));
  };

  const handleCopyMint = (e: React.MouseEvent, token: TokenRecord) => {
    e.stopPropagation();
    const copyVal = token.mintAddress || token.id;
    if (!copyVal) return;
    navigator.clipboard?.writeText(copyVal);
    setCopiedId(token.id);
    window.setTimeout(() => setCopiedId((curr) => (curr === token.id ? '' : curr)), 1600);
  };

  const sortOptions: { id: BoardTab; short: string; label: string }[] = [
    { id: 'trending', short: 'Hot', label: 'Latest Volume' },
    { id: 'newest', short: 'New', label: 'Latest Press' },
    { id: 'graduating', short: 'Rising', label: 'Rising' },
    { id: 'graduated', short: 'Grad', label: 'Graduated' },
    { id: 'saved', short: '★', label: `Clippings (${watchlist.length})` },
  ];

  const CARDS_PER_PAGE = 15;
  const hasKingSlot = Boolean(
    kingToken && !search.trim() && genreFilter === 'All' && sortBy === 'trending'
  );
  const allGridTokens = hasKingSlot && kingToken
    ? filteredTokens.filter((t) => t.id !== kingToken.id)
    : filteredTokens;
  const totalPages = Math.max(1, Math.ceil(allGridTokens.length / CARDS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const showKing = hasKingSlot && safePage === 1;
  const pageStartIdx = (safePage - 1) * CARDS_PER_PAGE;
  const pageGridTokens = allGridTokens.slice(pageStartIdx, pageStartIdx + CARDS_PER_PAGE);

  const visibleCountStart = filteredTokens.length === 0 ? 0 : hasKingSlot ? (safePage === 1 ? 1 : pageStartIdx + 2) : pageStartIdx + 1;
  const visibleCountEnd = hasKingSlot ? Math.min(filteredTokens.length, pageStartIdx + pageGridTokens.length + 1) : Math.min(filteredTokens.length, pageStartIdx + pageGridTokens.length);

  const goToPage = (page: number) => {
    const clamped = Math.max(1, Math.min(totalPages, page));
    setCurrentPage(clamped);
    boardIndexRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const pageNumbers = useMemo(() => {
    if (totalPages <= 5) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages = new Set<number>([1, totalPages, safePage, safePage - 1, safePage + 1]);
    return Array.from(pages)
      .filter((p) => p >= 1 && p <= totalPages)
      .sort((a, b) => a - b);
  }, [totalPages, safePage]);

  const columnRows: TokenRecord[][] = [];
  for (let i = 0; i < pageGridTokens.length; i += 3) {
    columnRows.push(pageGridTokens.slice(i, i + 3));
  }

  return (
    <div className="sheet-unfold mx-auto max-w-7xl px-4 pb-24 pt-6 sm:px-6 lg:px-10 lg:pt-8">
      {/* Classic Posh Broadsheet Masthead with Corner Ears */}
      <header className="text-center">
        <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12">
          {/* Left Newspaper Ear */}
          <div className="hidden lg:col-span-2 lg:block">
            <div className="masthead-ear px-3 py-2.5 text-center">
              <p className="font-display text-[11px] font-bold uppercase tracking-[0.14em] text-[#121b17]">
                Est. MMXXVI
              </p>
              <div className="mx-auto my-1.5 h-px w-8 bg-[#748b7b]" />
              <p className="font-serif text-[11px] italic leading-tight text-[#36453e]">
                Printed Live on Solana
              </p>
            </div>
          </div>

          {/* Center Masthead Nameplate */}
          <div className="lg:col-span-8">
            <div className="mb-1.5 flex items-center justify-center gap-2.5 text-[#13503b]">
              <span className="h-px w-8 bg-[#9db2a3]" aria-hidden="true" />
              <MintLeafLogo className="h-5 w-5 shrink-0" />
              <span className="h-px w-8 bg-[#9db2a3]" aria-hidden="true" />
            </div>
            <p className="font-display text-[11px] italic tracking-[0.1em] text-[#53635b] sm:text-xs">
              The World’s Headlines, Minted
            </p>
            <h1 className="font-masthead mt-1 text-[clamp(2.55rem,6.6vw,4.9rem)] leading-[0.98] text-[#121b17] balance-text">
              Minty.News
            </h1>
          </div>

          {/* Right Newspaper Ear: Live Solana Price as the Price of the Paper */}
          <div className="hidden lg:col-span-2 lg:block">
            <div className="masthead-ear px-3 py-2 text-center">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#53635b]">
                Price · 1 SOL
              </p>
              <div className="mx-auto my-1 h-px w-8 bg-[#748b7b]" />
              <p className="font-display text-base font-bold leading-tight text-[#121b17] tabular-nums">
                {solPriceUsd ? `$${solPriceUsd.toFixed(2)}` : '—'}
              </p>
              {solChange24h !== null ? (
                <p
                  className={`mt-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                    solChange24h >= 0 ? 'text-[#13503b]' : 'text-[#7f1d1d]'
                  }`}
                >
                  {solChange24h >= 0 ? '+' : ''}
                  {solChange24h.toFixed(2)}% (24h)
                </p>
              ) : null}
            </div>
          </div>
        </div>

        {/* Classic Oxford Double-Rule Dateline Bar (compact & clean on mobile) */}
        <div className="oxford-rule-top oxford-rule-bottom rule-sweep mt-4 flex flex-col items-center gap-2 py-2 sm:mt-5 sm:flex-row sm:justify-between sm:gap-4">
          <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 sm:w-auto sm:justify-start sm:gap-4">
            <span className="font-display text-xs font-semibold tracking-[0.03em] text-[#121b17] whitespace-nowrap sm:text-[13px]">
              {editionDate}
            </span>
            <span className="font-mono text-[10px] font-semibold text-[#121b17] tabular-nums whitespace-nowrap lg:hidden">
              {solPriceUsd ? `Price $${solPriceUsd.toFixed(2)}` : 'SOL —'}
            </span>
            <span className="hidden text-[#9db2a3] md:inline" aria-hidden="true">·</span>
            <span className="hidden font-mono text-[10px] uppercase tracking-[0.08em] text-[#53635b] tabular-nums whitespace-nowrap md:inline">
              {stats.total} Issues · {formatSol(stats.volumeSol, 1)} SOL Vol{stats.graduated > 0 ? ` · ${stats.graduated} Grad` : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={onGoLaunch}
            className="letterpress-btn inline-flex min-h-[36px] w-full shrink-0 items-center justify-center gap-1.5 border border-[#121b17] bg-[#121b17] px-4 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#f5faf6] hover:bg-[#203029] whitespace-nowrap cursor-pointer sm:min-h-[34px] sm:w-auto"
          >
            <Rocket className="h-3 w-3" aria-hidden="true" />
            Mint the News
          </button>
        </div>

        {/* Slim single-line Breaking News strap (flush with dateline & Latest bar) */}
        <button
          type="button"
          onClick={onGoLaunch}
          className="flex w-full items-center justify-center gap-2 border-b border-[#b8cabd] py-2 text-center transition-colors hover:bg-[#f5faf6]/45 cursor-pointer sm:justify-between sm:text-left"
        >
          <p className="truncate font-display text-[12.5px] leading-snug text-[#121b17] sm:text-[13px]">
            <span className="mr-2 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#7f1d1d]">
              Breaking
            </span>
            Draw a random live headline, mint it into your own Solana token, and earn creator royalties.
          </p>
          <span className="hidden shrink-0 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#53635b] whitespace-nowrap lg:inline">
            1B Supply · 85 SOL · LP Burned
          </span>
        </button>
      </header>

      {/* Latest Tape (clean edge separation + soft fade mask, pause on hover) */}
      {wireTokens.length > 0 ? (
        <div className="flex items-center border-b border-[#121b17] py-1.5">
          <span className="relative z-10 mr-1 shrink-0 border-r border-[#748b7b] pr-3.5 font-mono text-[10px] font-bold uppercase leading-none tracking-[0.14em] text-[#13503b]">
            Latest
          </span>
          <div className="city-wire-viewport min-w-0 flex-1 overflow-hidden">
            <div className={shouldMarquee ? 'city-wire-track' : 'flex flex-wrap items-center gap-x-4 gap-y-1 pl-3'}>
              {(shouldMarquee ? [...wireTokens, ...wireTokens] : wireTokens).map((t, idx) => {
                const flash = flashMap[t.id];
                return (
                  <button
                    key={`${t.id}-${idx}`}
                    type="button"
                    onClick={() => onSelectToken(t.id)}
                    className={`inline-flex shrink-0 items-center gap-1.5 px-3 font-mono text-[11px] leading-none transition-colors whitespace-nowrap cursor-pointer ${
                      flash === 'buy'
                        ? 'flash-buy font-bold text-[#13503b]'
                        : flash === 'sell'
                          ? 'flash-sell font-bold text-[#7f1d1d]'
                          : flash === 'launch'
                            ? 'flash-launch font-bold text-[#854d0e]'
                            : 'text-[#121b17] hover:text-[#13503b]'
                    }`}
                  >
                    <span className="font-bold">${t.ticker}</span>
                    <span className="text-[#53635b] tabular-nums">{formatUsdFromSol(t.marketCapSol, solPriceUsd ?? undefined)}</span>
                    <span className="pl-2 text-[#b8cabd]" aria-hidden="true">◆</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* Editorial Section Index, Desk Filter & Search */}
      <section ref={boardIndexRef} className="mt-4 scroll-mt-16 flex flex-col gap-3 border-b border-[#b8cabd] lg:flex-row lg:items-end lg:justify-between lg:gap-6">
        <div className="grid grid-cols-5 border-b border-[#b8cabd] sm:flex sm:items-stretch sm:gap-6 lg:border-b-0">
          {sortOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSortBy(opt.id)}
              className={`-mb-px flex min-h-[42px] items-center justify-center border-b-2 px-1 text-center font-display text-xs font-semibold tracking-[0.04em] transition-colors whitespace-nowrap cursor-pointer sm:h-[44px] sm:px-0 sm:pb-2 sm:text-[13px] ${
                sortBy === opt.id
                  ? 'border-[#121b17] text-[#121b17]'
                  : 'border-transparent text-[#53635b] hover:text-[#121b17]'
              }`}
            >
              <span className="sm:hidden">{opt.short}</span>
              <span className="hidden sm:inline">{opt.label}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 pb-2.5 sm:flex-row sm:items-center lg:pb-2">
          <div className="relative sm:w-40">
            <select
              value={genreFilter}
              onChange={(e) => setGenreFilter(e.target.value as NewsGenreFilter)}
              aria-label="Filter by news desk"
              className="h-9 w-full appearance-none border border-[#748b7b] bg-[#f5faf6] pl-2.5 pr-8 font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-[#121b17] focus:border-[#121b17] focus:outline-none cursor-pointer"
            >
              <option value="All">All Desks</option>
              {NEWS_GENRES.map((genre) => (
                <option key={genre} value={genre}>
                  {genre}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#53635b]"
              aria-hidden="true"
            />
          </div>

          <div className="relative w-full sm:w-56">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#53635b]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search issue, ticker, CA"
              aria-label="Search tokens"
              className="h-9 w-full border border-[#748b7b] bg-[#f5faf6] pl-8 pr-3 font-serif text-sm text-[#121b17] placeholder:italic placeholder:text-[#53635b] focus:border-[#121b17] focus:outline-none"
            />
          </div>
        </div>
      </section>

      {error ? (
        <div className="mt-6 border border-[#7f1d1d] bg-[#f8ecea] px-4 py-3 text-sm text-[#7f1d1d]">{error}</div>
      ) : null}

      {/* Loading Skeletons */}
      {loading ? (
        <div className="mt-8 space-y-6">
          <div className="h-72 animate-pulse border-b border-[#b8cabd] bg-[#dce8df]/60" />
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="h-44 animate-pulse bg-[#dce8df]/60" />
            ))}
          </div>
        </div>
      ) : filteredTokens.length === 0 ? (
        <div className="mt-8 border border-[#121b17] bg-[#f5faf6] px-6 py-16 text-center">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#53635b]">Pressroom Notice</p>
          <h2 className="mt-2 font-display text-3xl font-bold text-[#121b17]">
            {tokens.length === 0
              ? 'First Edition Awaits Copy'
              : sortBy === 'saved'
                ? 'No Clippings Saved Yet'
                : 'No Matching Dispatches'}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm italic leading-relaxed text-[#36453e]">
            {tokens.length === 0
              ? 'Commission the first live news issue, or typeset five sample coins to inspect the exchange.'
              : sortBy === 'saved'
                ? 'Select the star on any issue to clip it to your reading folder.'
                : 'Try another search term, news desk, or section.'}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {tokens.length === 0 ? (
              <>
                <button
                  type="button"
                  onClick={onGoLaunch}
                  className="letterpress-btn inline-flex min-h-[42px] items-center gap-2 border border-[#121b17] bg-[#121b17] px-5 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.09em] text-[#f5faf6] hover:bg-[#203029] cursor-pointer"
                >
                  <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
                  Launch First Issue
                </button>
                <button
                  type="button"
                  onClick={onSeedSamples}
                  disabled={seeding}
                  className="letterpress-btn inline-flex min-h-[42px] items-center gap-2 border border-[#121b17] bg-[#f5faf6] px-5 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.09em] text-[#121b17] hover:bg-[#dce8df] disabled:opacity-60 cursor-pointer"
                >
                  {seeding ? 'Typesetting…' : 'Load 5 Sample Coins'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setSortBy('trending');
                  setGenreFilter('All');
                }}
                className="letterpress-btn inline-flex min-h-[42px] items-center border border-[#121b17] bg-[#f5faf6] px-4 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#121b17] hover:bg-[#dce8df] cursor-pointer"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-7">
          {/* Lead Front-Page Story */}
          {showKing && kingToken ? (() => {
            const pct = getBondingProgressPct(kingToken.realSolRaised);
            const isGrad = kingToken.status === 'graduated';
            const flash = flashMap[kingToken.id];
            const genre = inferTokenGenre(kingToken);
            const saved = watchlist.includes(kingToken.id);
            const meta = parseBroadsheetMeta(kingToken.description);
            const cleanDesc = meta.body;
            const isParody = meta.isParody;
            const hasSource = Boolean(kingToken.websiteUrl && /^https?:\/\//i.test(kingToken.websiteUrl));
            return (
              <article
                onClick={() => onSelectToken(kingToken.id)}
                className={`group paper-lift -mx-2 border-b border-[#121b17] px-2 pb-9 pt-2 cursor-pointer sm:-mx-3 sm:px-3 ${
                  flash === 'buy'
                    ? 'flash-buy'
                    : flash === 'sell'
                      ? 'flash-sell'
                      : flash === 'launch'
                        ? 'flash-launch'
                        : ''
                }`}
              >
                <div className="grid w-full grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
                  <figure className="lg:col-span-5">
                    <div className="mx-auto max-w-[390px] lg:mx-0 lg:max-w-none">
                      <div className="editorial-plate">
                        <TokenImage
                          src={kingToken.imageUrl}
                          alt={`${kingToken.name} engraving`}
                          ticker={kingToken.ticker}
                          fit="contain"
                          className="aspect-square w-full border border-[#b8cabd]"
                        />
                      </div>
                      <figcaption className="mt-2 flex items-center justify-between gap-2 font-serif text-[11px] italic text-[#53635b]">
                        <span>Plate I — {kingToken.name} (${kingToken.ticker})</span>
                        <span>{isGrad ? 'Graduated' : `${pct.toFixed(0)}% Bonded`}</span>
                      </figcaption>
                    </div>
                  </figure>

                  <div className="flex flex-col lg:col-span-7 lg:pl-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#b8cabd] pb-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#7f1d1d]">
                          Lead Dispatch
                          {genre ? ` · ${genre}` : ''}
                          {' · '}
                          {isGrad ? 'Graduated' : `${pct.toFixed(0)}% Bonded`}
                        </p>
                        {isParody ? (
                          <span className="border border-[#7f1d1d] bg-[#f9ecea] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-[0.12em] text-[#7f1d1d]">
                            Parody
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-3">
                        {flash ? (
                          <span
                            className={`font-mono text-[10px] font-bold uppercase tracking-[0.08em] ${
                              flash === 'sell'
                                ? 'text-[#7f1d1d]'
                                : flash === 'launch'
                                  ? 'text-[#854d0e]'
                                  : 'text-[#13503b]'
                            }`}
                          >
                            {flash === 'buy' ? 'New Bid' : flash === 'sell' ? 'New Ask' : 'Fresh Press'}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={(e) => handleToggleWatchlist(e, kingToken.id)}
                          aria-label={saved ? 'Remove clipping' : 'Clip article'}
                          className="p-1 text-[#53635b] hover:text-[#854d0e] cursor-pointer"
                        >
                          <Star className={`h-4 w-4 ${saved ? 'fill-[#854d0e] text-[#854d0e]' : ''}`} />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 flex items-start justify-between gap-4">
                      <h2 className="balance-text font-display text-[clamp(2.1rem,3.9vw,3.3rem)] font-bold leading-[1.04] tracking-[-0.015em] text-[#121b17] group-hover:underline decoration-1 underline-offset-4">
                        {kingToken.name}
                      </h2>
                      <MiniSparkline points={kingToken.priceHistory} className="mt-2 hidden h-9 w-28 shrink-0 sm:block" />
                    </div>

                    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-display text-sm italic text-[#36453e]">
                      <span>
                        <strong className="not-italic font-mono text-[13px] text-[#121b17]">${kingToken.ticker}</strong>
                      </span>
                      <span className="text-[#748b7b]" aria-hidden="true">·</span>
                      <span>By {kingToken.creatorName || 'Minty Desk'}</span>
                      <span className="text-[#748b7b]" aria-hidden="true">·</span>
                      <span>{getNetworkShort(kingToken)}</span>
                      <span className="text-[#748b7b]" aria-hidden="true">·</span>
                      <span>{formatRelativeTime(kingToken.createdAtMs)}</span>
                      {hasSource ? (
                        <>
                          <span className="text-[#748b7b]" aria-hidden="true">·</span>
                          <a
                            href={kingToken.websiteUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="not-italic inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[#13503b] hover:underline"
                          >
                            {getSourceHostLabel(kingToken.websiteUrl)}
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        </>
                      ) : null}
                    </p>

                    {cleanDesc ? (
                      <p className="mt-4 line-clamp-6 text-[16px] leading-[1.68] text-[#29231d]">
                        {cleanDesc}
                      </p>
                    ) : null}

                    <div className="mt-6 grid grid-cols-2 divide-x divide-[#b8cabd] border-y border-[#121b17] py-3 sm:grid-cols-4">
                      <div className="pr-3">
                        <p className="font-mono text-[10px] uppercase tracking-[0.09em] text-[#53635b]">Valuation</p>
                        <p className="mt-0.5 font-display text-lg font-bold text-[#121b17] tabular-nums sm:text-xl">
                          {formatUsdFromSol(kingToken.marketCapSol, solPriceUsd ?? undefined)}
                        </p>
                      </div>
                      <div className="pl-3 sm:px-4">
                        <p className="font-mono text-[10px] uppercase tracking-[0.09em] text-[#53635b]">Turnover</p>
                        <p className="mt-0.5 font-display text-lg font-bold text-[#121b17] tabular-nums sm:text-xl">
                          {formatSol(kingToken.totalVolumeSol, 2)}{' '}
                          <span className="font-mono text-[11px] font-medium text-[#53635b]">SOL</span>
                        </p>
                      </div>
                      <div className="border-t border-[#b8cabd] pr-3 pt-2.5 sm:border-t-0 sm:px-4 sm:pt-0">
                        <p className="font-mono text-[10px] uppercase tracking-[0.09em] text-[#53635b]">Trades</p>
                        <p className="mt-0.5 font-display text-lg font-bold text-[#121b17] tabular-nums sm:text-xl">
                          {kingToken.tradeCount || 0}
                        </p>
                      </div>
                      <div className="border-t border-[#b8cabd] pl-3 pt-2.5 sm:border-t-0 sm:pl-4 sm:pt-0">
                        <p className="font-mono text-[10px] uppercase tracking-[0.09em] text-[#13503b]">Royalty</p>
                        <p className="mt-0.5 font-display text-lg font-bold text-[#13503b] tabular-nums sm:text-xl">
                          {feeSplit.creatorPct}%
                        </p>
                      </div>
                    </div>

                    <div className="mt-4">
                      <div className="h-2 w-full border border-[#121b17] bg-[#dce8df]">
                        <div
                          className={`h-full transition-all duration-500 ${isGrad ? 'bg-[#121b17]' : 'bg-[#13503b]'}`}
                          style={{ width: `${Math.max(3, pct)}%` }}
                        />
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-3 font-mono text-[#53635b] tabular-nums">
                          <span>{formatSol(kingToken.realSolRaised, 2)} / 85 SOL raised</span>
                          <button
                            type="button"
                            onClick={(e) => handleCopyMint(e, kingToken)}
                            title={kingToken.mintAddress ? 'Copy contract address' : 'Copy issue ID'}
                            className="inline-flex items-center gap-1 underline decoration-[#b8cabd] underline-offset-4 hover:text-[#121b17] hover:decoration-[#121b17] cursor-pointer"
                          >
                            {copiedId === kingToken.id ? (
                              <>
                                <Check className="h-3 w-3 text-[#13503b]" />
                                Copied CA
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                {kingToken.mintAddress
                                  ? shortenAddress(kingToken.mintAddress, 4)
                                  : `CA ${shortenAddress(kingToken.id, 4)}`}
                              </>
                            )}
                          </button>
                        </div>
                        <span className="inline-flex items-center gap-1.5 border-b border-[#121b17] pb-0.5 font-display text-xs font-bold uppercase tracking-[0.1em] text-[#121b17] group-hover:border-[#13503b] group-hover:text-[#13503b]">
                          Read &amp; Trade <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            );
          })() : null}

          {/* Broadsheet Dispatches in Ruled 3-Column Rows */}
          {columnRows.length > 0 ? (
            <div className="mt-2">
              {columnRows.map((row, rowIdx) => (
                <div key={rowIdx}>
                  {rowIdx > 0 ? (
                    <div className="ornament-divider my-2 font-serif text-[11px]" aria-hidden="true">
                      ◆
                    </div>
                  ) : null}
                  <div className="grid grid-cols-1 divide-y divide-[#b8cabd] py-2 md:grid-cols-3 md:divide-x md:divide-y-0 md:py-6">
                    {row.map((token, colIdx) => {
                      const pct = getBondingProgressPct(token.realSolRaised);
                      const isGrad = token.status === 'graduated';
                      const flash = flashMap[token.id];
                      const genre = inferTokenGenre(token);
                      const saved = watchlist.includes(token.id);
                      const meta = parseBroadsheetMeta(token.description);
                      const cleanDesc = meta.body;
                      const isParody = meta.isParody;
                      const plateNum = toRoman((hasKingSlot ? 2 : 1) + pageStartIdx + rowIdx * 3 + colIdx);
                      return (
                        <article
                          key={token.id}
                          onClick={() => onSelectToken(token.id)}
                          className={`group paper-lift flex h-full flex-col py-5 text-left cursor-pointer md:px-6 md:first:pl-0 md:last:pr-0 md:py-1 ${
                            flash === 'buy'
                              ? 'flash-buy px-2 md:px-6'
                              : flash === 'sell'
                                ? 'flash-sell px-2 md:px-6'
                                : flash === 'launch'
                                  ? 'flash-launch px-2 md:px-6'
                                  : ''
                          }`}
                        >
                          <div className="mb-2 flex items-center justify-between gap-2 border-b border-[#c6d6ca] pb-1">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="truncate font-mono text-[10px] uppercase tracking-[0.09em] text-[#53635b]">
                                No. {plateNum}
                                {genre ? ` · ${genre}` : ''}
                                {' · '}
                                {getNetworkShort(token)}
                              </span>
                              {isParody ? (
                                <span className="shrink-0 border border-[#7f1d1d] bg-[#f9ecea] px-1 py-px font-mono text-[8.5px] font-bold uppercase tracking-[0.1em] text-[#7f1d1d]">
                                  Parody
                                </span>
                              ) : null}
                            </div>
                            <button
                              type="button"
                              onClick={(e) => handleToggleWatchlist(e, token.id)}
                              aria-label={saved ? 'Remove clipping' : 'Clip article'}
                              className="shrink-0 p-0.5 text-[#53635b] hover:text-[#854d0e] cursor-pointer"
                            >
                              <Star className={`h-3.5 w-3.5 ${saved ? 'fill-[#854d0e] text-[#854d0e]' : ''}`} />
                            </button>
                          </div>

                          <div className="flex items-start gap-3.5">
                            <div className="editorial-plate shrink-0 p-[3px]">
                              <TokenImage
                                src={token.imageUrl}
                                alt={`${token.name} plate`}
                                ticker={token.ticker}
                                fit="contain"
                                className="h-20 w-20"
                              />
                            </div>

                            <div className="min-w-0 flex-1">
                              <h3 className="truncate font-display text-xl font-bold leading-tight text-[#121b17] group-hover:underline decoration-1 underline-offset-2">
                                {token.name}
                              </h3>
                              <p className="mt-0.5 font-serif text-xs italic text-[#36453e]">
                                <strong className="not-italic font-mono text-[11px] text-[#121b17]">${token.ticker}</strong>
                                {' · '}
                                {formatRelativeTime(token.createdAtMs)}
                              </p>

                              <div className="mt-2 flex items-center justify-between gap-2">
                                {flash ? (
                                  <span
                                    className={`font-mono text-[10px] font-bold uppercase tracking-[0.07em] ${
                                      flash === 'sell'
                                        ? 'text-[#7f1d1d]'
                                        : flash === 'launch'
                                          ? 'text-[#854d0e]'
                                          : 'text-[#13503b]'
                                    }`}
                                  >
                                    {flash === 'buy' ? 'New Bid' : flash === 'sell' ? 'New Ask' : 'Fresh Press'}
                                  </span>
                                ) : (
                                  <MiniSparkline points={token.priceHistory} className="h-5 w-20 shrink-0" />
                                )}
                              </div>
                            </div>
                          </div>

                          {cleanDesc ? (
                            <p className="mt-3 line-clamp-3 text-[13.5px] leading-[1.65] text-[#352f28]">
                              {cleanDesc}
                            </p>
                          ) : null}

                          <div className="mt-auto pt-4">
                            <div className="flex items-baseline justify-between gap-2 font-mono text-[11px] tabular-nums">
                              <span className="text-[#53635b]">
                                {isGrad ? 'Graduated' : `${pct.toFixed(0)}% bonded`}
                              </span>
                              <span className="font-bold text-[#121b17]">
                                {formatUsdFromSol(token.marketCapSol, solPriceUsd ?? undefined)}
                              </span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full border border-[#121b17] bg-[#dce8df]">
                              <div
                                className={`h-full transition-all duration-500 ${isGrad ? 'bg-[#121b17]' : 'bg-[#13503b]'}`}
                                style={{ width: `${Math.max(3, pct)}%` }}
                              />
                            </div>
                            <div className="mt-2.5 flex items-center justify-between gap-2 font-mono text-[11px] text-[#53635b]">
                              <span className="tabular-nums">Vol {formatSol(token.totalVolumeSol, 1)} SOL</span>
                              <div className="flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={(e) => handleCopyMint(e, token)}
                                  title={token.mintAddress ? 'Copy contract address' : 'Copy issue ID'}
                                  className="inline-flex items-center gap-1 underline decoration-[#b8cabd] underline-offset-4 hover:text-[#121b17] hover:decoration-[#121b17] cursor-pointer"
                                >
                                  {copiedId === token.id ? (
                                    <>
                                      <Check className="h-3 w-3 text-[#13503b]" />
                                      Copied
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" />
                                      CA
                                    </>
                                  )}
                                </button>
                                <span className="inline-flex items-center gap-1 font-display font-bold uppercase tracking-[0.06em] text-[#121b17] group-hover:text-[#13503b]">
                                  Trade <ArrowRight className="h-3 w-3" aria-hidden="true" />
                                </span>
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* Clear Broadsheet Page Navigation */}
          {totalPages > 1 ? (
            <nav
              aria-label="Front page editions"
              className="mt-6 flex flex-col items-center justify-between gap-3 border-y border-[#121b17] bg-[#f5faf6]/70 px-4 py-3.5 sm:flex-row"
            >
              <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#53635b] tabular-nums">
                Showing <strong className="text-[#121b17]">{visibleCountStart}–{visibleCountEnd}</strong> of{' '}
                <strong className="text-[#121b17]">{filteredTokens.length}</strong> issues · Page {safePage} of {totalPages}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => goToPage(safePage - 1)}
                  className="letterpress-btn inline-flex h-9 items-center gap-1 border border-[#121b17] bg-[#f5faf6] px-3 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#121b17] hover:bg-[#dce8df] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Prev
                </button>

                {pageNumbers.map((num, idx) => {
                  const prev = pageNumbers[idx - 1];
                  const showGap = prev !== undefined && num - prev > 1;
                  return (
                    <span key={num} className="inline-flex items-center gap-1.5">
                      {showGap ? (
                        <span className="px-1 font-mono text-xs text-[#53635b]" aria-hidden="true">…</span>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => goToPage(num)}
                        aria-current={num === safePage ? 'page' : undefined}
                        className={`h-9 min-w-[36px] border px-2 font-mono text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                          num === safePage
                            ? 'border-[#121b17] bg-[#121b17] text-[#f5faf6]'
                            : 'border-[#b8cabd] bg-[#f5faf6] text-[#121b17] hover:border-[#121b17] hover:bg-[#dce8df]'
                        }`}
                      >
                        {num}
                      </button>
                    </span>
                  );
                })}

                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => goToPage(safePage + 1)}
                  className="letterpress-btn inline-flex h-9 items-center gap-1 border border-[#121b17] bg-[#121b17] px-3.5 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[#f5faf6] hover:bg-[#203029] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                >
                  Next Page
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </nav>
          ) : null}

          <div className="ornament-divider mt-6 font-serif text-xs" aria-hidden="true">
            ◆
          </div>
          <p className="mt-3 text-center font-serif text-xs italic text-[#53635b]">
            Printed continuously · 1B fixed supply · 85 SOL graduation · 100% LP burned · {feeSplit.totalPct}% trade fee ({feeSplit.creatorPct}% creator royalty)
          </p>
        </div>
      )}
    </div>
  );
}
