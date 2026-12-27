const WATCHLIST_KEY = 'minty_watchlist_v1';

export function loadWatchlist(): string[] {
  try {
    const raw = window.localStorage.getItem(WATCHLIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function toggleWatchlistId(id: string): string[] {
  const current = loadWatchlist();
  const next = current.includes(id) ? current.filter((x) => x !== id) : [id, ...current].slice(0, 100);
  try {
    window.localStorage.setItem(WATCHLIST_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}
