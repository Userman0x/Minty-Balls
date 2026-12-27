import { ArrowRight, Check, Copy, Rocket, Search, Star } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatRelativeTime,
  formatSol,
  formatUsdFromSol,
  getBondingProgressPct,
  getFeeSplit,
} from '../lib/bondingCurve';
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
import { TokenImage } from './TokenImage';

interface BoardViewProps {
  tokens: TokenRecord[];
  config: LaunchpadConfig;
  loading: boolean;
  error: string;
  onSelectToken: (tokenId: string) => void;
  onGoLaunch: () => void;
  onSeedSamples: () => void;
  seeding: boolean;
}

type BoardTab = SortOption | 'saved';
type FlashKind = 'buy' | 'sell' | 'launch';

function inferTokenGenre(token: TokenRecord): NewsGenre | '' {
  const tagMatch = token.description.match(/^\[([A-Za-z]+)\]\s/);
  if (tagMatch) {
    const found = NEWS_GENRES.find((g) => g.toLowerCase() === tagMatch[1].toLowerCase());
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

function cleanCardDescription(raw: string): string {
  return (raw || '').replace(/^\[[A-Za-z]+\]\s*/, '').trim();
}

function getNetworkShort(token: TokenRecord): string {
  if (token.network === 'sandbox') return 'Sandbox';
  return token.network === 'devnet' ? 'Devnet' : 'Mainnet';
}

function MiniSparkline({ points, className = '' }: { points: PricePoint[]; className?: string }) {
  const safePoints = points && points.length >= 2 ? points : null;
  if (!safePoints) {
    return (
      <svg viewBox="0 0 80 24" className={className} aria-hidden="true">
        <line x1="2" y1="16" x2="78" y2="16" stroke="#b7ae9c" strokeWidth="1.5" strokeDasharray="3 3" />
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
  const stroke = rising ? '#14532d' : '#991b1b';

  return (
    <svg viewBox="0 0 80 24" className={className} aria-hidden="true">
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.8"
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
  const [watchlist, setWatchlist] = useState<string[]>(() => loadWatchlist());
  const [copiedId, setCopiedId] = useState<string>('');
  const [flashMap, setFlashMap] = useState<Record<string, FlashKind>>({});

  const prevSnapRef = useRef<Map<string, { volume: number; trades: number; realSol: number }> | null>(null);
  const flashTimersRef = useRef<Map<string, number>>(new Map());

  // Real-time buy/sell/launch flash animations driven 100% by the existing Firestore snapshot (0 extra calls)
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

  // King of the Hill lead story: highest-bonded active coin (falls back to top volume if all graduated)
  const kingToken = useMemo(() => {
    if (tokens.length === 0) return null;
    const active = tokens.filter((t) => t.status !== 'graduated');
    const pool = active.length > 0 ? active : tokens;
    return [...pool].sort((a, b) => {
      if (b.realSolRaised !== a.realSolRaised) return b.realSolRaised - a.realSolRaised;
      return b.totalVolumeSol - a.totalVolumeSol;
    })[0];
  }, [tokens]);

  // Live wire strip (100% from already-loaded tokens — zero extra queries)
  const recentPulseTokens = useMemo(() => {
    if (tokens.length === 0) return [];
    return [...tokens]
      .sort((a, b) => {
        const aFlash = flashMap[a.id] ? 1 : 0;
        const bFlash = flashMap[b.id] ? 1 : 0;
        if (bFlash !== aFlash) return bFlash - aFlash;
        return b.createdAtMs - a.createdAtMs;
      })
      .slice(0, 4);
  }, [tokens, flashMap]);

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
      sorted.sort((a, b) => b.totalVolumeSol - a.totalVolumeSol);
    }
    return sorted;
  }, [tokens, search, sortBy, genreFilter, watchlist]);

  const handleToggleWatchlist = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setWatchlist(toggleWatchlistId(id));
  };

  const handleCopyMint = (e: React.MouseEvent, token: TokenRecord) => {
    e.stopPropagation();
    if (!token.mintAddress) return;
    navigator.clipboard?.writeText(token.mintAddress);
    setCopiedId(token.id);
    window.setTimeout(() => setCopiedId((curr) => (curr === token.id ? '' : curr)), 1600);
  };

  const sortOptions: { id: BoardTab; short: string; label: string }[] = [
    { id: 'trending', short: 'Top', label: 'Top' },
    { id: 'newest', short: 'New', label: 'New' },
    { id: 'graduating', short: 'Rising', label: 'Rising' },
    { id: 'graduated', short: 'Grad', label: 'Graduated' },
    { id: 'saved', short: '★', label: `Saved (${watchlist.length})` },
  ];

  const showKing = Boolean(
    kingToken && !search.trim() && genreFilter === 'All' && sortBy === 'trending'
  );
  const columnTokens = showKing && kingToken
    ? filteredTokens.filter((t) => t.id !== kingToken.id)
    : filteredTokens;

  // Group into clean 3-column broadsheet rows with authentic hairline column & row rules
  const columnRows: TokenRecord[][] = [];
  for (let i = 0; i < columnTokens.length; i += 3) {
    columnRows.push(columnTokens.slice(i, i + 3));
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pb-24 pt-5 sm:px-6 lg:px-8">
      {/* Classic Broadsheet Masthead */}
      <header className="flex flex-col items-start justify-between gap-4 border-b-2 border-[#1c1917] pb-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-[clamp(2.15rem,4.6vw,3.5rem)] font-extrabold leading-none tracking-[-0.025em] text-[#1c1917]">
            The Minty Gazette
          </h1>
          <p className="mt-1.5 font-mono text-[11px] uppercase tracking-[0.07em] text-[#57534e]">
            Live news coins · 1B supply · 85 SOL grad · 100% LP burned
          </p>
        </div>

        <button
          type="button"
          onClick={onGoLaunch}
          className="inline-flex min-h-[42px] shrink-0 items-center gap-2 border border-[#1c1917] bg-[#1c1917] px-5 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.09em] text-[#fbf9f4] transition-colors hover:bg-[#292524] whitespace-nowrap cursor-pointer"
        >
          <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
          Launch Coin
        </button>
      </header>

      {/* Newspaper Live Wire Strip (real coins only, 0 extra queries) */}
      {recentPulseTokens.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-[#cfc7b4] py-2">
          <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#14532d]">
            <span className="live-dot h-2 w-2 rounded-full bg-[#15803d]" aria-hidden="true" />
            Live Wire
          </span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 divide-x divide-[#cfc7b4]">
            {recentPulseTokens.map((t, i) => {
              const flash = flashMap[t.id];
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectToken(t.id)}
                  className={`inline-flex items-center gap-1.5 font-mono text-[11px] transition-colors cursor-pointer ${
                    i > 0 ? 'pl-4' : ''
                  } ${
                    flash === 'buy'
                      ? 'flash-buy px-1.5 text-[#14532d] font-bold'
                      : flash === 'sell'
                        ? 'flash-sell px-1.5 text-[#991b1b] font-bold'
                        : flash === 'launch'
                          ? 'flash-launch px-1.5 text-[#78350f] font-bold'
                          : 'text-[#1c1917] hover:text-[#14532d]'
                  }`}
                >
                  <span className="font-bold">${t.ticker}</span>
                  <span className="text-[#57534e] tabular-nums">{formatUsdFromSol(t.marketCapSol)}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Ruled 3-Stat Band */}
      <section className="rule-double-y mt-0 grid grid-cols-3 divide-x divide-[#cfc7b4]">
        <div className="py-2.5 pr-2 sm:px-4 first:sm:pl-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#57534e]">Coins</p>
          <p className="mt-0.5 font-mono text-lg font-bold text-[#1c1917] tabular-nums sm:text-2xl">{stats.total}</p>
        </div>
        <div className="px-3 py-2.5 sm:px-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#57534e]">Volume</p>
          <p className="mt-0.5 font-mono text-lg font-bold text-[#1c1917] tabular-nums sm:text-2xl">
            {formatSol(stats.volumeSol, 1)} <span className="text-[11px] font-medium text-[#57534e] sm:text-xs">SOL</span>
          </p>
        </div>
        <div className="py-2.5 pl-3 sm:px-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#14532d]">Graduated</p>
          <p className="mt-0.5 font-mono text-lg font-bold text-[#14532d] tabular-nums sm:text-2xl">{stats.graduated}</p>
        </div>
      </section>

      {/* Zero-Scrollbar Section Index, Genre Filter & Search */}
      <section className="mt-5 flex flex-col gap-3 border-b border-[#cfc7b4] pb-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid grid-cols-5 border-b border-[#cfc7b4] sm:flex sm:items-center sm:gap-6 sm:border-b-0">
          {sortOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSortBy(opt.id)}
              className={`min-h-[36px] border-b-2 px-1 pb-1.5 text-center font-mono text-[11px] font-semibold uppercase tracking-[0.06em] transition-colors whitespace-nowrap cursor-pointer sm:px-0 sm:pb-1 sm:tracking-[0.08em] ${
                sortBy === opt.id
                  ? 'border-[#1c1917] text-[#1c1917]'
                  : 'border-transparent text-[#57534e] hover:text-[#1c1917]'
              }`}
            >
              <span className="sm:hidden">{opt.short}</span>
              <span className="hidden sm:inline">{opt.label}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <select
            value={genreFilter}
            onChange={(e) => setGenreFilter(e.target.value as NewsGenreFilter)}
            aria-label="Filter by news genre"
            className="h-10 border border-[#cfc7b4] bg-[#fbf9f4] px-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.05em] text-[#1c1917] focus:border-[#1c1917] focus:outline-none sm:w-36 cursor-pointer"
          >
            <option value="All">All Genres</option>
            {NEWS_GENRES.map((genre) => (
              <option key={genre} value={genre}>
                {genre}
              </option>
            ))}
          </select>

          <div className="relative w-full sm:w-56">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#666058]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search coin, ticker, CA"
              aria-label="Search tokens"
              className="h-10 w-full border border-[#cfc7b4] bg-[#fbf9f4] pl-9 pr-3 text-sm text-[#1c1917] placeholder:text-[#78716c] focus:border-[#1c1917] focus:outline-none"
            />
          </div>
        </div>
      </section>

      {error ? (
        <div className="mt-6 border border-[#991b1b] bg-[#f9ecea] px-4 py-3 text-sm text-[#991b1b]">{error}</div>
      ) : null}

      {/* Loading Skeletons */}
      {loading ? (
        <div className="mt-8 space-y-6">
          <div className="h-72 animate-pulse border-b border-[#cfc7b4] bg-[#ece6d8]/60" />
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="h-44 animate-pulse bg-[#ece6d8]/60" />
            ))}
          </div>
        </div>
      ) : filteredTokens.length === 0 ? (
        <div className="mt-8 border border-[#1c1917] bg-[#fbf9f4] px-6 py-16 text-center">
          <h2 className="font-display text-3xl font-bold text-[#1c1917]">
            {tokens.length === 0
              ? 'No coins launched yet'
              : sortBy === 'saved'
                ? 'No saved coins yet'
                : 'No matching coins'}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#57534e]">
            {tokens.length === 0
              ? 'Launch the first live news coin, or load 5 sample coins to test trading right away.'
              : sortBy === 'saved'
                ? 'Tap the star on any coin to save it here.'
                : 'Try a different search, genre, or tab.'}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {tokens.length === 0 ? (
              <>
                <button
                  type="button"
                  onClick={onGoLaunch}
                  className="inline-flex min-h-[44px] items-center gap-2 border border-[#1c1917] bg-[#1c1917] px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#fbf9f4] hover:bg-[#292524] cursor-pointer"
                >
                  <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
                  Launch First Coin
                </button>
                <button
                  type="button"
                  onClick={onSeedSamples}
                  disabled={seeding}
                  className="inline-flex min-h-[44px] items-center gap-2 border border-[#1c1917] bg-[#fbf9f4] px-5 py-2.5 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#1c1917] hover:bg-[#ece6d8] disabled:opacity-60 cursor-pointer"
                >
                  {seeding ? 'Loading samples…' : 'Load 5 Sample Coins'}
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
                className="inline-flex min-h-[44px] items-center border border-[#1c1917] bg-[#fbf9f4] px-4 py-2 font-mono text-xs font-semibold uppercase tracking-[0.08em] text-[#1c1917] hover:bg-[#ece6d8] cursor-pointer"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-7">
          {/* Front-Page Lead Story = King of the Hill (open broadsheet, no boxed card) */}
          {showKing && kingToken ? (() => {
            const pct = getBondingProgressPct(kingToken.realSolRaised);
            const isGrad = kingToken.status === 'graduated';
            const flash = flashMap[kingToken.id];
            const genre = inferTokenGenre(kingToken);
            const saved = watchlist.includes(kingToken.id);
            const cleanDesc = cleanCardDescription(kingToken.description);
            return (
              <article
                onClick={() => onSelectToken(kingToken.id)}
                className={`group -mx-2 border-b-2 border-[#1c1917] px-2 pb-8 pt-2 transition-colors cursor-pointer sm:-mx-3 sm:px-3 ${
                  flash === 'buy'
                    ? 'flash-buy'
                    : flash === 'sell'
                      ? 'flash-sell'
                      : flash === 'launch'
                        ? 'flash-launch'
                        : ''
                }`}
              >
                <div className="grid w-full grid-cols-1 gap-7 lg:grid-cols-12 lg:items-center">
                  <div className="lg:col-span-5">
                    <div className="mx-auto max-w-[380px] lg:mx-0 lg:max-w-none">
                      <div className="editorial-plate">
                        <TokenImage
                          src={kingToken.imageUrl}
                          alt={`${kingToken.name} artwork`}
                          ticker={kingToken.ticker}
                          fit="contain"
                          className="aspect-square w-full border border-[#cfc7b4]"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col lg:col-span-7">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-[#991b1b]">
                        <span className="live-dot h-2 w-2 rounded-full bg-[#991b1b]" aria-hidden="true" />
                        Breaking News
                        {genre ? ` · ${genre}` : ''}
                        {' · '}
                        {isGrad ? 'Graduated' : `${pct.toFixed(0)}% Bonded`}
                      </span>
                      <div className="flex items-center gap-2">
                        {flash ? (
                          <span
                            className={`font-mono text-[10px] font-bold uppercase ${
                              flash === 'sell'
                                ? 'text-[#991b1b]'
                                : flash === 'launch'
                                  ? 'text-[#92400e]'
                                  : 'text-[#14532d]'
                            }`}
                          >
                            {flash === 'buy' ? '● Buy' : flash === 'sell' ? '● Sell' : '● New'}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={(e) => handleToggleWatchlist(e, kingToken.id)}
                          aria-label={saved ? 'Remove from saved' : 'Save coin'}
                          className="p-1 text-[#57534e] hover:text-[#92400e] cursor-pointer"
                        >
                          <Star className={`h-4 w-4 ${saved ? 'fill-[#b45309] text-[#b45309]' : ''}`} />
                        </button>
                      </div>
                    </div>

                    <div className="mt-2 flex items-start justify-between gap-3">
                      <h2 className="font-display text-[clamp(2rem,3.6vw,3rem)] font-extrabold leading-[1.06] tracking-tight text-[#1c1917] group-hover:underline">
                        {kingToken.name}{' '}
                        <span className="align-middle font-mono text-xl font-semibold text-[#57534e]">
                          ${kingToken.ticker}
                        </span>
                      </h2>
                      <MiniSparkline points={kingToken.priceHistory} className="mt-2 hidden h-8 w-28 shrink-0 sm:block" />
                    </div>

                    <p className="mt-1 font-mono text-[11px] uppercase tracking-[0.05em] text-[#57534e]">
                      {getNetworkShort(kingToken)} · {formatRelativeTime(kingToken.createdAtMs)}
                      {kingToken.tradeCount > 0 ? ` · ${kingToken.tradeCount} trades` : ''}
                    </p>

                    {cleanDesc ? (
                      <p className="drop-cap mt-4 line-clamp-3 text-base leading-relaxed text-[#44403c]">
                        {cleanDesc}
                      </p>
                    ) : null}

                    <div className="mt-5 grid grid-cols-3 divide-x divide-[#cfc7b4] border-y border-[#1c1917] py-3">
                      <div className="pr-2 sm:pr-3">
                        <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#57534e]">MCap</p>
                        <p className="mt-0.5 font-mono text-base font-bold text-[#1c1917] tabular-nums sm:text-lg">
                          {formatUsdFromSol(kingToken.marketCapSol)}
                        </p>
                      </div>
                      <div className="px-2.5 sm:px-5">
                        <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#57534e]">Volume</p>
                        <p className="mt-0.5 font-mono text-base font-bold text-[#1c1917] tabular-nums sm:text-lg">
                          {formatSol(kingToken.totalVolumeSol, 1)} <span className="text-[11px] font-medium">SOL</span>
                        </p>
                      </div>
                      <div className="pl-2.5 sm:pl-5">
                        <p className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#14532d]">Creator Fee</p>
                        <p className="mt-0.5 font-mono text-base font-bold text-[#14532d] tabular-nums sm:text-lg">
                          {feeSplit.creatorPct}%
                        </p>
                      </div>
                    </div>

                    <div className="mt-4">
                      <div className="h-2.5 w-full border border-[#1c1917] bg-[#ece6d8]">
                        <div
                          className={`h-full transition-all duration-500 ${isGrad ? 'bg-[#1c1917]' : 'bg-[#14532d]'}`}
                          style={{ width: `${Math.max(3, pct)}%` }}
                        />
                      </div>
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-3 font-mono text-[#57534e] tabular-nums">
                          <span>{formatSol(kingToken.realSolRaised, 2)} / 85 SOL</span>
                          {kingToken.mintAddress ? (
                            <button
                              type="button"
                              onClick={(e) => handleCopyMint(e, kingToken)}
                              className="inline-flex items-center gap-1 hover:text-[#1c1917] cursor-pointer"
                            >
                              {copiedId === kingToken.id ? (
                                <>
                                  <Check className="h-3 w-3 text-[#14532d]" />
                                  Copied CA
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  Copy CA
                                </>
                              )}
                            </button>
                          ) : null}
                        </div>
                        <span className="inline-flex items-center gap-1.5 border-b border-[#1c1917] pb-0.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#1c1917] group-hover:border-[#14532d] group-hover:text-[#14532d]">
                          Trade <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            );
          })() : null}

          {/* Broadsheet Column Rows (authentic hairline vertical & horizontal newspaper rules, no boxes) */}
          {columnRows.length > 0 ? (
            <div className="divide-y divide-[#cfc7b4]">
              {columnRows.map((row, rowIdx) => (
                <div
                  key={rowIdx}
                  className="grid grid-cols-1 divide-y divide-[#cfc7b4] py-2 md:grid-cols-3 md:divide-x md:divide-y-0 md:py-6"
                >
                  {row.map((token) => {
                    const pct = getBondingProgressPct(token.realSolRaised);
                    const isGrad = token.status === 'graduated';
                    const flash = flashMap[token.id];
                    const genre = inferTokenGenre(token);
                    const saved = watchlist.includes(token.id);
                    const cleanDesc = cleanCardDescription(token.description);
                    return (
                      <article
                        key={token.id}
                        onClick={() => onSelectToken(token.id)}
                        className={`group flex h-full flex-col py-5 text-left transition-colors cursor-pointer md:px-6 md:first:pl-0 md:last:pr-0 md:py-1 ${
                          flash === 'buy'
                            ? 'flash-buy px-2 md:px-6'
                            : flash === 'sell'
                              ? 'flash-sell px-2 md:px-6'
                              : flash === 'launch'
                                ? 'flash-launch px-2 md:px-6'
                                : ''
                        }`}
                      >
                        <div className="flex items-start gap-3.5">
                          <div className="editorial-plate shrink-0 p-[3px]">
                            <TokenImage
                              src={token.imageUrl}
                              alt={`${token.name} artwork`}
                              ticker={token.ticker}
                              fit="contain"
                              className="h-20 w-20"
                            />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-1.5">
                              <p className="truncate font-mono text-[10px] uppercase tracking-[0.07em] text-[#57534e]">
                                {genre ? `${genre} · ` : ''}
                                {getNetworkShort(token)}
                              </p>
                              <button
                                type="button"
                                onClick={(e) => handleToggleWatchlist(e, token.id)}
                                aria-label={saved ? 'Remove from saved' : 'Save coin'}
                                className="shrink-0 p-0.5 text-[#78716c] hover:text-[#92400e] cursor-pointer"
                              >
                                <Star className={`h-3.5 w-3.5 ${saved ? 'fill-[#b45309] text-[#b45309]' : ''}`} />
                              </button>
                            </div>

                            <h3 className="mt-0.5 truncate font-display text-xl font-bold leading-tight text-[#1c1917] group-hover:underline">
                              {token.name}
                            </h3>
                            <p className="mt-0.5 font-mono text-xs text-[#57534e]">
                              <strong className="text-[#1c1917]">${token.ticker}</strong> · {formatRelativeTime(token.createdAtMs)}
                            </p>

                            <div className="mt-1.5 flex items-center justify-between gap-2">
                              {flash ? (
                                <span
                                  className={`font-mono text-[10px] font-bold uppercase ${
                                    flash === 'sell'
                                      ? 'text-[#991b1b]'
                                      : flash === 'launch'
                                        ? 'text-[#92400e]'
                                        : 'text-[#14532d]'
                                  }`}
                                >
                                  {flash === 'buy' ? '● Live Buy' : flash === 'sell' ? '● Live Sell' : '● New'}
                                </span>
                              ) : (
                                <MiniSparkline points={token.priceHistory} className="h-5 w-20 shrink-0" />
                              )}
                            </div>
                          </div>
                        </div>

                        {cleanDesc ? (
                          <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-[#44403c]">{cleanDesc}</p>
                        ) : null}

                        <div className="mt-auto pt-4">
                          <div className="flex items-baseline justify-between gap-2 font-mono text-xs tabular-nums">
                            <span className="text-[#57534e]">
                              {isGrad ? 'Graduated' : `${pct.toFixed(0)}% bonded`}
                            </span>
                            <span className="font-bold text-[#1c1917]">
                              {formatUsdFromSol(token.marketCapSol)}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full border border-[#1c1917] bg-[#ece6d8]">
                            <div
                              className={`h-full transition-all duration-500 ${isGrad ? 'bg-[#1c1917]' : 'bg-[#14532d]'}`}
                              style={{ width: `${Math.max(3, pct)}%` }}
                            />
                          </div>
                          <div className="mt-2.5 flex items-center justify-between gap-2 font-mono text-[11px] text-[#57534e]">
                            <span className="tabular-nums">Vol {formatSol(token.totalVolumeSol, 1)} SOL</span>
                            <div className="flex items-center gap-3">
                              {token.mintAddress ? (
                                <button
                                  type="button"
                                  onClick={(e) => handleCopyMint(e, token)}
                                  className="inline-flex items-center gap-1 hover:text-[#1c1917] cursor-pointer"
                                >
                                  {copiedId === token.id ? (
                                    <>
                                      <Check className="h-3 w-3 text-[#14532d]" />
                                      CA
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" />
                                      CA
                                    </>
                                  )}
                                </button>
                              ) : null}
                              <span className="inline-flex items-center gap-1 font-semibold uppercase text-[#1c1917] group-hover:text-[#14532d]">
                                Trade <ArrowRight className="h-3 w-3" aria-hidden="true" />
                              </span>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ))}
            </div>
          ) : null}

          <p className="mt-4 border-t border-[#cfc7b4] pt-4 text-center font-mono text-[11px] text-[#57534e]">
            1B supply · 85 SOL grad · 100% LP burned · {feeSplit.totalPct}% trade fee ({feeSplit.creatorPct}% creator)
          </p>
        </div>
      )}
    </div>
  );
}
