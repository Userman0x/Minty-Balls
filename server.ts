import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.use(express.json({ limit: '1mb' }));

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const PALETTES: Array<{ primary: string; secondary: string; ink: string }> = [
  { primary: '#0F766E', secondary: '#CCFBF1', ink: '#FFFFFF' },
  { primary: '#1E293B', secondary: '#E2E8F0', ink: '#FFFFFF' },
  { primary: '#B45309', secondary: '#FEF3C7', ink: '#FFFFFF' },
  { primary: '#BE123C', secondary: '#FFE4E6', ink: '#FFFFFF' },
  { primary: '#1D4ED8', secondary: '#DBEAFE', ink: '#FFFFFF' },
  { primary: '#15803D', secondary: '#DCFCE7', ink: '#FFFFFF' },
  { primary: '#4338CA', secondary: '#E0E7FF', ink: '#FFFFFF' },
  { primary: '#0E7490', secondary: '#CFFAFE', ink: '#FFFFFF' },
];

interface FeedSource {
  url: string;
  sourceTitle: string;
}

const FEEDS_BY_TOPIC: Record<string, FeedSource[]> = {
  World: [
    { url: 'https://feeds.bbci.co.uk/news/world/rss.xml', sourceTitle: 'BBC World' },
    { url: 'https://feeds.npr.org/1004/rss.xml', sourceTitle: 'NPR World' },
    { url: 'https://www.theguardian.com/world/rss', sourceTitle: 'The Guardian World' },
    { url: 'https://www.aljazeera.com/xml/rss/all.xml', sourceTitle: 'Al Jazeera' },
    { url: 'https://rss.dw.com/xml/rss-en-world', sourceTitle: 'DW World' },
    { url: 'https://www.france24.com/en/rss', sourceTitle: 'France 24' },
    { url: 'https://www.cbc.ca/webfeed/rss/rss-world', sourceTitle: 'CBC World' },
    { url: 'https://news.un.org/feed/subscribe/en/news/all/rss.xml', sourceTitle: 'UN News' },
    { url: 'https://abcnews.go.com/abcnews/internationalheadlines', sourceTitle: 'ABC News World' },
  ],
  Tech: [
    { url: 'https://feeds.bbci.co.uk/news/technology/rss.xml', sourceTitle: 'BBC Tech' },
    { url: 'https://feeds.arstechnica.com/arstechnica/index', sourceTitle: 'Ars Technica' },
    { url: 'https://www.theverge.com/rss/index.xml', sourceTitle: 'The Verge' },
    { url: 'https://techcrunch.com/feed/', sourceTitle: 'TechCrunch' },
    { url: 'https://www.wired.com/feed/rss', sourceTitle: 'Wired' },
    { url: 'https://www.engadget.com/rss.xml', sourceTitle: 'Engadget' },
    { url: 'https://www.technologyreview.com/feed/', sourceTitle: 'MIT Tech Review' },
    { url: 'https://hnrss.org/frontpage', sourceTitle: 'Hacker News' },
  ],
  Finance: [
    { url: 'https://feeds.bbci.co.uk/news/business/rss.xml', sourceTitle: 'BBC Business' },
    { url: 'https://www.theguardian.com/uk/business/rss', sourceTitle: 'The Guardian Business' },
    { url: 'https://feeds.npr.org/1006/rss.xml', sourceTitle: 'NPR Business' },
    { url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html', sourceTitle: 'CNBC Top News' },
    { url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories', sourceTitle: 'MarketWatch' },
    { url: 'https://finance.yahoo.com/news/rssindex', sourceTitle: 'Yahoo Finance' },
    { url: 'https://www.investing.com/rss/news.rss', sourceTitle: 'Investing.com' },
  ],
  Crypto: [
    { url: 'https://www.coindesk.com/arc/outboundfeeds/rss/', sourceTitle: 'CoinDesk' },
    { url: 'https://cointelegraph.com/rss', sourceTitle: 'Cointelegraph' },
    { url: 'https://decrypt.co/feed', sourceTitle: 'Decrypt' },
    { url: 'https://www.theblock.co/rss.xml', sourceTitle: 'The Block' },
    { url: 'https://bitcoinmagazine.com/feed', sourceTitle: 'Bitcoin Magazine' },
    { url: 'https://cryptoslate.com/feed/', sourceTitle: 'CryptoSlate' },
  ],
  Science: [
    { url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml', sourceTitle: 'BBC Science' },
    { url: 'https://www.theguardian.com/science/rss', sourceTitle: 'The Guardian Science' },
    { url: 'https://www.nasa.gov/news-release/feed/', sourceTitle: 'NASA News' },
    { url: 'https://www.sciencedaily.com/rss/all.xml', sourceTitle: 'ScienceDaily' },
    { url: 'https://phys.org/rss-feed/', sourceTitle: 'Phys.org' },
    { url: 'https://www.livescience.com/feeds/all', sourceTitle: 'Live Science' },
    { url: 'https://www.space.com/feeds/all', sourceTitle: 'Space.com' },
  ],
  Sports: [
    { url: 'https://feeds.bbci.co.uk/sport/rss.xml', sourceTitle: 'BBC Sport' },
    { url: 'https://www.theguardian.com/uk/sport/rss', sourceTitle: 'The Guardian Sport' },
    { url: 'https://www.espn.com/espn/rss/news', sourceTitle: 'ESPN' },
    { url: 'https://www.skysports.com/rss/12040', sourceTitle: 'Sky Sports' },
    { url: 'https://sports.yahoo.com/rss/', sourceTitle: 'Yahoo Sports' },
    { url: 'https://www.cbssports.com/rss/headlines/', sourceTitle: 'CBS Sports' },
  ],
  Culture: [
    { url: 'https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml', sourceTitle: 'BBC Culture' },
    { url: 'https://feeds.npr.org/1008/rss.xml', sourceTitle: 'NPR Culture' },
    { url: 'https://www.theguardian.com/us/culture/rss', sourceTitle: 'The Guardian Culture' },
    { url: 'https://variety.com/feed/', sourceTitle: 'Variety' },
    { url: 'https://www.rollingstone.com/feed/', sourceTitle: 'Rolling Stone' },
    { url: 'https://www.indiewire.com/feed/', sourceTitle: 'IndieWire' },
    { url: 'https://www.smithsonianmag.com/rss/latest_articles/', sourceTitle: 'Smithsonian' },
  ],
  Environment: [
    { url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml', sourceTitle: 'BBC Environment' },
    { url: 'https://www.theguardian.com/uk/environment/rss', sourceTitle: 'The Guardian Environment' },
    { url: 'https://news.mongabay.com/feed/', sourceTitle: 'Mongabay' },
    { url: 'https://grist.org/feed/', sourceTitle: 'Grist' },
    { url: 'https://e360.yale.edu/feed.xml', sourceTitle: 'Yale E360' },
    { url: 'https://www.carbonbrief.org/feed/', sourceTitle: 'Carbon Brief' },
  ],
  Weird: [
    { url: 'https://www.atlasobscura.com/feeds/latest', sourceTitle: 'Atlas Obscura' },
    { url: 'https://boingboing.net/feed', sourceTitle: 'Boing Boing' },
    { url: 'https://www.odditycentral.com/feed', sourceTitle: 'Oddity Central' },
    { url: 'https://www.mentalfloss.com/rss.xml', sourceTitle: 'Mental Floss' },
    { url: 'https://futurism.com/feed', sourceTitle: 'Futurism' },
    { url: 'https://laughingsquid.com/feed/', sourceTitle: 'Laughing Squid' },
  ],
};

const NEWS_TOPICS = Object.keys(FEEDS_BY_TOPIC);

function resolveRequestedGenre(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || cleaned === 'all' || cleaned === 'random') return '';
  return NEWS_TOPICS.find((t) => t.toLowerCase() === cleaned) || '';
}

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with',
  'by', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'has', 'have', 'had',
  'will', 'would', 'could', 'should', 'may', 'might', 'says', 'said', 'new', 'after',
  'over', 'into', 'out', 'up', 'about', 'more', 'how', 'why', 'what', 'when', 'who',
  'its', 'their', 'this', 'that', 'these', 'those', 'not', 'no', 'can', 'just', 'now',
]);

interface HeadlineItem {
  title: string;
  description: string;
  link: string;
  canonicalUrl: string;
  imageUrl: string;
  tokens: string[];
  sourceTitle: string;
  category: string;
}

interface FeedCacheEntry {
  fetchedAt: number;
  items: HeadlineItem[];
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const KEYWORD_CACHE_TTL_MS = 5 * 60 * 1000;
const feedCache = new Map<string, FeedCacheEntry>();
const keywordCache = new Map<string, FeedCacheEntry>();
const recentCanonicalUrls: string[] = [];
const recentTokenSets: string[][] = [];
let lastSourceTitle = '';

const TOPIC_SEARCH_TERMS: Record<string, string> = {
  World: '(world OR global OR international)',
  Tech: '(technology OR software OR tech OR AI)',
  Finance: '(finance OR market OR economy OR stocks)',
  Crypto: '(crypto OR bitcoin OR solana OR blockchain)',
  Science: '(science OR research OR space OR discovery)',
  Sports: '(sports OR football OR basketball OR soccer)',
  Culture: '(culture OR film OR music OR art)',
  Environment: '(climate OR environment OR nature OR energy)',
  Weird: '(weird OR bizarre OR unusual OR quirky)',
};

function buildKeywordRegex(kw: string): RegExp {
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const startsWord = /^[a-z0-9]/i.test(kw);
  const endsWord = /[a-z0-9]$/i.test(kw);
  const prefix = startsWord ? '\\b' : '(?:^|\\s)';
  const suffix = endsWord ? "(?:'s|s)?\\b" : '(?:$|\\s|[.,!?;:])';
  return new RegExp(`${prefix}${escaped}${suffix}`, 'i');
}

function getLeadSummary(description: string, maxChars = 260): string {
  const cleaned = (description || '').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxChars) return cleaned;
  const slice = cleaned.slice(0, maxChars);
  const lastBoundary = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf(' '));
  return lastBoundary > 120 ? slice.slice(0, lastBoundary) : slice;
}

async function fetchGoogleNewsKeywordQuery(
  query: string,
  categoryLabel: string,
  keywordRegexes: RegExp[]
): Promise<HeadlineItem[]> {
  const cacheKey = `${categoryLabel}::${query.toLowerCase()}`;
  const cached = keywordCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < KEYWORD_CACHE_TTL_MS && cached.items.length > 0) {
    return cached.items;
  }

  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
  try {
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'MintyNewsBot/1.0 (+https://minty.news)' },
      signal: AbortSignal.timeout(6000),
    });
    if (!resp.ok) return [];
    const xml = await resp.text();
    const blocks = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
    const items: HeadlineItem[] = [];

    for (const block of blocks.slice(0, 25)) {
      const rawTitle = extractTag(block, 'title');
      const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);
      const sourceTitle = sourceMatch ? decodeEntities(sourceMatch[1]) : 'Google News';
      const sourceUrlMatch = block.match(/<source[^>]*url=["']([^"']+)["']/i);
      const sourceHomeUrl = sourceUrlMatch ? decodeUrlEntities(sourceUrlMatch[1]) : '';
      const rawLink = extractTag(block, 'link');
      // Google News redirect links often exceed the 160-char URL cap; fall back to the publisher URL so links never truncate
      const link =
        rawLink && /^https?:\/\//i.test(rawLink) && rawLink.length <= 160
          ? rawLink
          : sourceHomeUrl && /^https?:\/\//i.test(sourceHomeUrl) && sourceHomeUrl.length <= 160
            ? sourceHomeUrl
            : '';
      if (!rawTitle || !link) continue;

      let title = rawTitle;
      const suffix = ` - ${sourceTitle}`;
      if (sourceTitle && title.endsWith(suffix)) {
        title = title.slice(0, -suffix.length).trim();
      }
      if (!title || BLOCKED_HEADLINE_WORDS.test(title)) continue;
      if (!keywordRegexes.some((re) => re.test(title))) continue;

      items.push({
        title,
        description: '',
        link,
        canonicalUrl: canonicalizeUrl(rawLink || link),
        imageUrl: '',
        tokens: tokenizeHeadline(title),
        sourceTitle,
        category: categoryLabel,
      });
    }

    const deduped = deduplicateItems(items);
    if (deduped.length > 0) {
      keywordCache.set(cacheKey, { fetchedAt: Date.now(), items: deduped });
    }
    return deduped;
  } catch {
    return [];
  }
}

async function fetchKeywordWireHeadlines(
  keywords: string[],
  includedGenres: string[],
  keywordRegexes: RegExp[]
): Promise<HeadlineItem[]> {
  const kwClause = keywords.length === 1 ? keywords[0] : `(${keywords.join(' OR ')})`;
  const categoryLabel = includedGenres.length === 1 ? includedGenres[0] : 'Wire';

  if (includedGenres.length > 0 && includedGenres.length <= 2) {
    const topicHint = includedGenres
      .map((g) => TOPIC_SEARCH_TERMS[g])
      .filter(Boolean)
      .join(' OR ');
    if (topicHint) {
      const scoped = await fetchGoogleNewsKeywordQuery(
        `${kwClause} (${topicHint})`,
        categoryLabel,
        keywordRegexes
      );
      if (scoped.length > 0) return scoped;
    }
  }

  return fetchGoogleNewsKeywordQuery(kwClause, categoryLabel, keywordRegexes);
}

const BLOCKED_HEADLINE_WORDS =
  /\b(kill(ed|s|ing)?|dead|death|deaths|die(d|s)?|missile|missiles|bomb(s|ed|ing)?|airstrike|strike(s)?|war|attack(s|ed)?|shooting|shot|stab(bed|bing)?|murder|hostage|terror|earthquake|tsunami|hurricane|flood(s|ed|ing)?|wildfire|crash(ed|es)?|fatal|victim|victims|casualties|genocide|massacre|tragedy)\b/i;

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201C',
  rdquo: '\u201D',
  ndash: '\u2013',
  mdash: '\u2014',
  hellip: '\u2026',
};

function decodeHtmlEntities(raw: string): string {
  // Run up to 2 passes to catch double-encoded feeds (e.g. &amp;#x2019;)
  let text = raw;
  for (let i = 0; i < 2; i++) {
    const next = text
      .replace(/&#x([0-9a-fA-F]+);/g, (m, hex) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
      })
      .replace(/&#(\d+);/g, (m, dec) => {
        const code = parseInt(dec, 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
      })
      .replace(/&([a-zA-Z]+);/g, (m, name) => NAMED_HTML_ENTITIES[name.toLowerCase()] ?? m);
    if (next === text) break;
    text = next;
  }
  return text;
}

function decodeEntities(raw: string): string {
  const withoutCdata = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  const decoded = decodeHtmlEntities(withoutCdata.replace(/<\/?[a-zA-Z][^>]*>/g, ' '));
  return decoded
    .replace(/<\/?[a-zA-Z][^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? decodeEntities(match[1]) : '';
}

function extractAtomLink(block: string): string {
  const hrefMatch =
    block.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i) ||
    block.match(/<link[^>]*href=["']([^"']+)["']/i);
  if (hrefMatch) return decodeEntities(hrefMatch[1]);
  return extractTag(block, 'link');
}

function canonicalizeUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    u.hash = '';
    u.search = ''; // Strip tracking params (utm_*, at_medium=RSS, etc.)
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = u.pathname.replace(/\/+$/, '').toLowerCase();
    return `${host}${pathname}`;
  } catch {
    return rawUrl.trim().toLowerCase().replace(/\/+$/, '');
  }
}

function tokenizeHeadline(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
    )
  );
}

function decodeUrlEntities(raw: string): string {
  return decodeHtmlEntities((raw || '').trim()).trim();
}

function isPublicHttpUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '::1' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80:')
    ) {
      return false;
    }
    const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4) {
      const a = Number(ipv4[1]);
      const b = Number(ipv4[2]);
      if (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168)
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

const PLACEHOLDER_IMAGE_PATTERNS =
  /(placeholder|no[-_]?image|default[-_]?(og|img|image|card|share|social|thumb|banner|news)?|fallback|blank|spacer|pixel|1x1|transparent|favicon|sprite|site[-_]?logo|masthead|brand[-_]?logo|wordmark|watermark|newsletter[-_]?banner|breaking[-_]?news[-_]?card|og[-_]?default|social[-_]?default|bbc[-_]?news[-_]?logo|bbc[-_]?logo|br[-_]?social|aj[-_]?logo|aljazeera[-_]?logo|npr[-_]?logo|npr[-_]?social|guardian[-_]?logo|dw[-_]?logo|verge[-_]?default|tc[-_]?logo|techcrunch[-_]?logo|arstechnica[-_]?logo|sd[-_]?logo|nasa[-_]?logo|\/logo[s]?[\/._-]|[-_.]logo\.(png|jpe?g|webp)|\/avatar[s]?[\/._-]|\/icon[s]?[\/._-]|\/badge[s]?[\/._-])/i;

function isPlaceholderNewsImage(rawUrl: string, width?: number, height?: number): boolean {
  if (!rawUrl || !isPublicHttpUrl(rawUrl)) return true;
  if (width && width > 0 && width < 200) return true;
  if (height && height > 0 && height < 140) return true;

  try {
    const u = new URL(rawUrl);
    const pathname = u.pathname.toLowerCase();
    if (/\.(svg|ico|gif)$/i.test(pathname)) return true;
    if (PLACEHOLDER_IMAGE_PATTERNS.test(u.pathname) || PLACEHOLDER_IMAGE_PATTERNS.test(rawUrl)) {
      return true;
    }

    // Reject explicit tiny thumbnail dimensions embedded in CDN query strings
    for (const key of ['w', 'width', 'h', 'height']) {
      const v = u.searchParams.get(key);
      if (v && /^\d+$/.test(v)) {
        const n = Number(v);
        if (n > 0 && n < 200) return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

function getXmlAttr(tag: string, attr: string): string {
  const match = tag.match(new RegExp(`\\b${attr}=["']([^"']+)["']`, 'i'));
  return match ? decodeUrlEntities(match[1]) : '';
}

function extractFeedItemImage(block: string): string {
  const candidates: Array<{ url: string; score: number }> = [];

  // 1. <media:content ...> and <media:thumbnail ...>
  const mediaTags = block.match(/<media:(?:content|thumbnail)\b[^>]*>/gi) || [];
  for (const tag of mediaTags) {
    const url = getXmlAttr(tag, 'url');
    const type = getXmlAttr(tag, 'type').toLowerCase();
    const medium = getXmlAttr(tag, 'medium').toLowerCase();
    if (type && !type.startsWith('image/')) continue;
    if (medium && medium !== 'image') continue;
    const width = Number(getXmlAttr(tag, 'width')) || 0;
    const height = Number(getXmlAttr(tag, 'height')) || 0;
    if (isPlaceholderNewsImage(url, width, height)) continue;
    candidates.push({ url, score: width > 0 ? width : 500 });
  }

  // 2. <enclosure ... type="image/..." url="...">
  const enclosureTags = block.match(/<enclosure\b[^>]*>/gi) || [];
  for (const tag of enclosureTags) {
    const type = getXmlAttr(tag, 'type').toLowerCase();
    const url = getXmlAttr(tag, 'url');
    if (type && !type.startsWith('image/')) continue;
    if (!url || (!type && !/\.(jpe?g|png|webp)(\?|$)/i.test(url))) continue;
    if (isPlaceholderNewsImage(url)) continue;
    candidates.push({ url, score: 450 });
  }

  // 3. Inline <img> inside description / content / summary HTML (CDATA or escaped)
  const unescaped = block
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"');
  const imgTags = unescaped.match(/<img\b[^>]*>/gi) || [];
  for (const tag of imgTags) {
    const url = getXmlAttr(tag, 'src');
    const width = Number(getXmlAttr(tag, 'width')) || 0;
    const height = Number(getXmlAttr(tag, 'height')) || 0;
    if (isPlaceholderNewsImage(url, width, height)) continue;
    candidates.push({ url, score: width > 0 ? width : 300 });
  }

  if (candidates.length === 0) return '';
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].url;
}

async function fetchOgImageFromArticle(articleUrl: string): Promise<string> {
  if (!isPublicHttpUrl(articleUrl)) return '';
  try {
    const resp = await fetch(articleUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MintyNewsBot/1.0; +https://minty.news)',
        Accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(3500),
    });
    if (!resp.ok) return '';
    const html = (await resp.text()).slice(0, 120_000);
    const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
    for (const key of ['og:image', 'twitter:image', 'twitter:image:src']) {
      for (const tag of metaTags) {
        const prop = (getXmlAttr(tag, 'property') || getXmlAttr(tag, 'name')).toLowerCase();
        if (prop !== key) continue;
        const rawContent = getXmlAttr(tag, 'content');
        if (!rawContent) continue;
        let resolved = rawContent;
        try {
          resolved = new URL(rawContent, articleUrl).toString();
        } catch {
          continue;
        }
        if (!isPlaceholderNewsImage(resolved)) {
          return resolved;
        }
      }
    }
    return '';
  } catch {
    return '';
  }
}

async function verifyNewsImageUrl(imageUrl: string): Promise<string> {
  if (isPlaceholderNewsImage(imageUrl)) return '';
  try {
    let resp = await fetch(imageUrl, {
      method: 'HEAD',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MintyNewsBot/1.0; +https://minty.news)' },
      redirect: 'follow',
      signal: AbortSignal.timeout(3000),
    });
    if (resp.status === 405) {
      resp = await fetch(imageUrl, {
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; MintyNewsBot/1.0; +https://minty.news)',
          Range: 'bytes=0-0',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(3000),
      });
    }
    if (resp.status === 404 || resp.status === 410 || resp.status >= 500) return '';
    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    if (contentType && !contentType.startsWith('image/')) return '';
    if (contentType.includes('svg') || contentType.includes('icon') || contentType.includes('gif')) return '';
    const lengthHeader = resp.headers.get('content-length');
    if (lengthHeader && /^\d+$/.test(lengthHeader)) {
      const bytes = Number(lengthHeader);
      // Skip tiny logos/spacers/placeholder icons under 8KB
      if (bytes > 0 && bytes < 8000) return '';
    }
    return imageUrl;
  } catch {
    return '';
  }
}

// Jaccard keyword overlap catches the same story covered by different outlets
function isSimilarStory(tokensA: string[], tokensB: string[], threshold = 0.45): boolean {
  if (tokensA.length === 0 || tokensB.length === 0) return false;
  const setB = new Set(tokensB);
  let shared = 0;
  for (const t of tokensA) {
    if (setB.has(t)) shared++;
  }
  const unionSize = tokensA.length + tokensB.length - shared;
  if (unionSize === 0) return false;
  return shared / unionSize >= threshold || (shared >= 3 && shared / Math.min(tokensA.length, tokensB.length) >= 0.6);
}

function parseFeedItems(xml: string, sourceTitle: string, category: string): HeadlineItem[] {
  const items: HeadlineItem[] = [];

  // RSS 2.0 <item> entries
  const rssMatches = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
  for (const block of rssMatches.slice(0, 25)) {
    const title = extractTag(block, 'title');
    const link = extractTag(block, 'link');
    const description = extractTag(block, 'description');
    if (title && link && /^https?:\/\//i.test(link)) {
      items.push({
        title,
        description,
        link,
        canonicalUrl: canonicalizeUrl(link),
        imageUrl: extractFeedItemImage(block),
        tokens: tokenizeHeadline(title),
        sourceTitle,
        category,
      });
    }
  }

  // Atom <entry> entries (e.g. The Verge)
  if (items.length === 0) {
    const atomMatches = xml.match(/<entry[\s\S]*?<\/entry>/gi) || [];
    for (const block of atomMatches.slice(0, 25)) {
      const title = extractTag(block, 'title');
      const link = extractAtomLink(block);
      const description = extractTag(block, 'summary') || extractTag(block, 'content');
      if (title && link && /^https?:\/\//i.test(link)) {
        items.push({
          title,
          description,
          link,
          canonicalUrl: canonicalizeUrl(link),
          imageUrl: extractFeedItemImage(block),
          tokens: tokenizeHeadline(title),
          sourceTitle,
          category,
        });
      }
    }
  }

  return items;
}

function deduplicateItems(rawItems: HeadlineItem[]): HeadlineItem[] {
  const seenUrls = new Set<string>();
  const unique: HeadlineItem[] = [];

  for (const item of rawItems) {
    if (seenUrls.has(item.canonicalUrl)) continue;
    const isDupStory = unique.some((existing) => isSimilarStory(existing.tokens, item.tokens));
    if (isDupStory) continue;
    seenUrls.add(item.canonicalUrl);
    unique.push(item);
  }
  return unique;
}

async function getHeadlinesForCategory(category: string): Promise<HeadlineItem[]> {
  const cached = feedCache.get(category);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS && cached.items.length > 0) {
    return cached.items;
  }

  const sources = FEEDS_BY_TOPIC[category] || FEEDS_BY_TOPIC.World;
  const results = await Promise.allSettled(
    sources.map(async (src) => {
      const resp = await fetch(src.url, {
        headers: { 'User-Agent': 'MintyNewsBot/1.0 (+https://minty.news)' },
        signal: AbortSignal.timeout(7000),
      });
      if (!resp.ok) throw new Error(`RSS ${resp.status}`);
      const xml = await resp.text();
      return parseFeedItems(xml, src.sourceTitle, category);
    })
  );

  const rawItems: HeadlineItem[] = [];
  for (const r of results) {
    if (r.status === 'fulfilled') rawItems.push(...r.value);
  }

  const deduped = deduplicateItems(rawItems);
  if (deduped.length > 0) {
    feedCache.set(category, { fetchedAt: Date.now(), items: deduped });
  }
  return deduped;
}

function pickFreshHeadline(items: HeadlineItem[], excludeCanonicalUrls: Set<string>): HeadlineItem {
  const safeItems = items.filter((i) => !BLOCKED_HEADLINE_WORDS.test(i.title));
  const safePool = safeItems.length > 0 ? safeItems : items;

  // Exclude already-launched URLs from Firestore AND recently rolled stories in memory
  const unseen = safePool.filter(
    (item) =>
      !excludeCanonicalUrls.has(item.canonicalUrl) &&
      !recentCanonicalUrls.includes(item.canonicalUrl) &&
      !recentTokenSets.some((prevTokens) => isSimilarStory(prevTokens, item.tokens))
  );

  const pool = unseen.length > 0 ? unseen : safePool.filter((i) => !excludeCanonicalUrls.has(i.canonicalUrl));
  const finalPool = pool.length > 0 ? pool : safePool;

  // Rotate outlets so consecutive drops come from different publishers
  const differentOutlet = finalPool.filter((i) => i.sourceTitle !== lastSourceTitle);
  const pickFrom = differentOutlet.length > 0 ? differentOutlet : finalPool;

  const chosen = pickFrom[Math.floor(Math.random() * pickFrom.length)];
  lastSourceTitle = chosen.sourceTitle;
  recentCanonicalUrls.push(chosen.canonicalUrl);
  recentTokenSets.push(chosen.tokens);
  if (recentCanonicalUrls.length > 60) recentCanonicalUrls.shift();
  if (recentTokenSets.length > 60) recentTokenSets.shift();
  return chosen;
}

function cleanTicker(raw: string): string {
  const cleaned = (raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10);
  if (cleaned.length >= 2) return cleaned;
  return `NEWS${Math.floor(10 + Math.random() * 89)}`;
}

function cleanName(raw: string): string {
  const trimmed = (raw || '').trim().replace(/\s+/g, ' ').slice(0, 32);
  return trimmed.length >= 2 ? trimmed : 'Breaking Coin';
}

function extractFirstJsonObject(text: string): Record<string, unknown> | null {
  const stripped = text.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return JSON.parse(stripped) as Record<string, unknown>;
  } catch {
    const start = stripped.indexOf('{');
    const end = stripped.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(stripped.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
}

const TOPIC_SYMBOLS: Record<string, string> = {
  World: '🌍',
  Tech: '💻',
  Finance: '📈',
  Crypto: '🪙',
  Science: '🔬',
  Sports: '🏆',
  Culture: '🎭',
  Environment: '🌿',
  Weird: '🦑',
};

const COPY_FILLER_WORDS = new Set([
  ...STOP_WORDS,
  // Broadcast / newsroom filler
  'report', 'reports', 'reported', 'breaking', 'live', 'watch', 'video', 'videos',
  'update', 'updates', 'latest', 'today', 'yesterday', 'tomorrow', 'week', 'month',
  'year', 'years', 'first', 'most', 'more', 'less', 'also', 'here', 'heres', 'there',
  'being', 'amid', 'back', 'down', 'says', 'tell', 'tells', 'find', 'finds', 'found',
  'show', 'shows', 'need', 'needs', 'needed', 'like', 'very', 'some', 'many', 'much',
  'still', 'just', 'next', 'last', 'every', 'ever', 'never', 'always', 'only', 'even',
  // Listicle / clickbait filler
  'fact', 'facts', 'reason', 'reasons', 'thing', 'things', 'way', 'ways', 'tip', 'tips',
  'trick', 'tricks', 'secret', 'secrets', 'sign', 'signs', 'myth', 'myths', 'truth',
  'truths', 'lesson', 'lessons', 'rule', 'rules', 'question', 'questions', 'guide',
  'explained', 'shock', 'shocked', 'shocking', 'unhinged', 'bizarre', 'crazy', 'wild',
  'hilarious', 'amazing', 'incredible', 'unbelievable', 'insane', 'mind', 'blowing',
  'best', 'worst', 'top', 'must', 'everything', 'nothing', 'something', 'anything',
  'anyone', 'everyone', 'nobody', 'somebody', 'really', 'actually', 'literally',
  'absolutely', 'completely', 'totally', 'definitely', 'probably',
  'weird', 'strange', 'simple', 'easy', 'ultimate', 'complete', 'know', 'knows',
  'want', 'wants', 'wanted', 'make', 'makes', 'made', 'take', 'takes', 'taken',
  'talk', 'talks', 'talking', 'talked', 'use', 'uses', 'used', 'using', 'come',
  'comes', 'coming', 'came', 'goes', 'going', 'gone', 'get', 'gets', 'getting', 'got',
  'look', 'looks', 'looking', 'seem', 'seems', 'seen', 'see', 'sees', 'give', 'gives',
  'given', 'keep', 'keeps', 'put', 'puts', 'putting', 'try', 'tries', 'trying', 'turn', 'turns',
  'turned', 'call', 'calls', 'called', 'help', 'helps', 'believe', 'should', 'could',
  'would', 'do', 'does', 'did', 'done', 'doing', 'gave', 'buy', 'buys', 'buying',
  'celebrate', 'celebrates', 'wacky', 'away',
  // Question / pronoun / preposition filler
  'where', 'which', 'while', 'whom', 'whose', 'you', 'your', 'yours', 'me', 'my',
  'mine', 'we', 'us', 'our', 'ours', 'they', 'them', 'theirs', 'he', 'him', 'his',
  'she', 'her', 'hers', 'it', 'its', 'then', 'than', 'around', 'between', 'before',
  'during', 'without', 'against', 'across', 'among', 'under', 'toward', 'towards',
  'within', 'since', 'until', 'through', 'off', 'again', 'once', 'twice', 'both',
  'each', 'other', 'others', 'another', 'such', 'same', 'own', 'so', 'too',
  'because', 'though', 'although', 'unless', 'whether', 'nearly', 'almost',
  'already', 'maybe',
]);

// Words that are fine in a coin title (e.g. "Great Tits") but weak as standalone tickers (e.g. "$GREAT")
const TICKER_GENERIC_WORDS = new Set([
  'great', 'good', 'bad', 'big', 'small', 'large', 'huge', 'tiny', 'long', 'short',
  'high', 'low', 'fast', 'slow', 'real', 'true', 'fake', 'full', 'open', 'free',
  'hard', 'soft', 'old', 'young', 'early', 'late', 'part', 'parts', 'time', 'times',
  'world', 'life', 'work', 'works', 'home', 'back', 'side', 'left', 'right', 'main',
  'deep', 'dark', 'hot', 'cold', 'dead', 'live', 'news', 'story', 'stories', 'read',
  'word', 'words', 'name', 'names', 'place', 'point', 'case', 'cases', 'area', 'days',
  'week', 'month', 'years', 'hour', 'hours', 'line', 'lines', 'list', 'plan', 'plans',
  'kind', 'sort', 'type', 'form', 'rate', 'rates', 'level', 'move', 'moves', 'says',
  'makes', 'turns', 'hits', 'gets', 'takes', 'finds', 'shows', 'gives', 'keeps',
  'wins', 'loses', 'falls', 'rises', 'jumps', 'drops', 'starts', 'stops', 'ends',
  'leads', 'faces', 'heads', 'looks', 'feels', 'needs', 'wants', 'likes', 'loves',
  'hates', 'knows', 'means', 'seems', 'goes', 'comes', 'plays', 'runs',
]);

function pickSymbolForHeadline(headline: HeadlineItem): string {
  const text = `${headline.title} ${headline.description}`.toLowerCase();
  if (/\b(mars|moon|nasa|rocket|orbit|space|asteroid|comet|galaxy)\b/.test(text)) return '🚀';
  if (/\b(cat|cats|kitten|feline)\b/.test(text)) return '🐱';
  if (/\b(dog|dogs|puppy|shiba|hound|wolf)\b/.test(text)) return '🐶';
  if (/\b(frog|toad)\b/.test(text)) return '🐸';
  if (/\b(ai|robot|robots|chip|chips|gpu|quantum)\b/.test(text)) return '🤖';
  if (/\b(gold|bank|banks|fed|rate|rates|treasury|dollar)\b/.test(text)) return '🏛️';
  if (/\b(bitcoin|btc|ethereum|eth|solana|sol|token|coin)\b/.test(text)) return '⚡';
  if (/\b(ocean|sea|whale|shark|fish|squid|coral|river)\b/.test(text)) return '🌊';
  if (/\b(climate|forest|tree|trees|solar|wind|energy|planet)\b/.test(text)) return '🌿';
  if (/\b(film|movie|music|album|book|art|museum|theater|theatre)\b/.test(text)) return '🎭';
  if (/\b(goal|match|cup|olympic|tennis|football|soccer|basketball|race)\b/.test(text)) return '🏆';
  return TOPIC_SYMBOLS[headline.category] || '🗞️';
}

function toTitleCase(word: string): string {
  if (!word) return '';
  if (word.length <= 5 && /^[A-Z0-9]+$/.test(word)) return word;
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

function isNumericToken(word: string): boolean {
  return /^\d+(st|nd|rd|th|s|k|m|b)?$/i.test(word);
}

const PARODY_OPENERS = [
  'Sources confirm this accomplishes remarkably little:',
  'In a bold victory for wishful thinking,',
  'A committee has been convened to stare solemnly at news that',
  'Experts advise pretending you saw this coming as',
  'Against every sensible expectation,',
];

function extractHeadlineSubject(coreTitle: string): string {
  // Handle listicle headlines like "12 Unhinged Facts About Great Tits That Will Shock You"
  let subject = coreTitle;
  const aboutMatch = subject.match(
    /\b(?:facts?|reasons?|things?|ways?|tips?|tricks?|secrets?|signs?|myths?|truths?|lies?|lessons?|rules?|questions?|stories?|photos?|pictures?|images?|videos?|mistakes?|habits?|trends?|surprises?|details?)\s+about\s+(.+)/i
  );
  if (aboutMatch?.[1]) {
    subject = aboutMatch[1].trim();
  }
  // Trim trailing clickbait clauses
  const trimmed = subject
    .replace(/\s+(?:that|which)\s+(?:will|would|could|might|can|are|is)\b.*$/i, '')
    .replace(/\s+(?:and\s+)?here(?:'s|s|\s+is)\s+(?:why|what|how)\b.*$/i, '')
    .replace(/\s+you\s+(?:need|should|won'?t|never|didn'?t|don'?t)\b.*$/i, '')
    .trim();
  return trimmed.length >= 4 ? trimmed : subject;
}

function buildCoinFromHeadline(
  headline: HeadlineItem,
  excludeTickers: string[],
  parody = false
): { name: string; ticker: string; description: string; symbol: string } {
  const excluded = new Set(excludeTickers.map((t) => cleanTicker(t)));

  // Strip trailing publisher tags like " - BBC News" or " | Reuters"
  const coreTitle = headline.title
    .replace(/\s+[-–—|]\s+[^-–—|]{2,36}$/g, '')
    .replace(/["'“”‘’]/g, '')
    .trim();

  const subjectPhrase = extractHeadlineSubject(coreTitle);

  const tokenize = (text: string) =>
    text
      .replace(/[^a-zA-Z0-9\s-]/g, ' ')
      .split(/\s+/)
      .map((w) => w.replace(/^-+|-+$/g, ''))
      .filter((w) => w.length >= 2 && !isNumericToken(w) && !COPY_FILLER_WORDS.has(w.toLowerCase()));

  const subjectWords = tokenize(subjectPhrase);
  const fullWords = tokenize(coreTitle);
  const contentWords = subjectWords.length >= 1 ? subjectWords : fullWords;

  const fallbackWords = coreTitle
    .replace(/[^a-zA-Z\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w.toLowerCase()));

  const chosenWords = (contentWords.length >= 1 ? contentWords : fallbackWords)
    .slice(0, 3)
    .map(toTitleCase);

  const rawName = chosenWords.join(' ').trim() || headline.category || 'Breaking Issue';
  const name = cleanName(rawName);

  // Build candidate whole-word uppercase tickers — never random initialisms or leading digits
  const toAlphaUpper = (w: string) => w.toUpperCase().replace(/[^A-Z]/g, '');
  const chosenAlpha = chosenWords.map(toAlphaUpper).filter((w) => w.length >= 3);
  const allAlpha = [...new Set([...chosenAlpha, ...fullWords.map(toAlphaUpper).filter((w) => w.length >= 3)])];

  // Preserve real short uppercase acronyms explicitly present in the headline (e.g. NASA, FBI, BTC, AI)
  const headlineAcronyms = coreTitle
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => /^[A-Z]{2,6}$/.test(w) && !STOP_WORDS.has(w.toLowerCase()) && !COPY_FILLER_WORDS.has(w.toLowerCase()));

  const strongSubjectWords = chosenAlpha.filter(
    (w) => w.length >= 3 && w.length <= 10 && !TICKER_GENERIC_WORDS.has(w.toLowerCase())
  );
  const strongAllWords = allAlpha.filter(
    (w) => w.length >= 3 && w.length <= 10 && !TICKER_GENERIC_WORDS.has(w.toLowerCase())
  );

  const candidates: string[] = [];
  // 1. Prefer clear, recognizable whole words from the core subject
  for (const w of strongSubjectWords) candidates.push(w);
  // 2. Real uppercase acronyms from the headline (e.g. NASA, SEC, GPU, AI)
  for (const ac of headlineAcronyms) candidates.push(ac);
  // 3. Other strong whole words from the full headline
  for (const w of strongAllWords) candidates.push(w);
  // 4. Short combined pair of subject words (e.g. GREATTITS)
  if (chosenAlpha.length >= 2) {
    const pair = `${chosenAlpha[0]}${chosenAlpha[1]}`;
    if (pair.length >= 4 && pair.length <= 10) candidates.push(pair);
  }
  // 5. Any remaining clean alphabetic whole word from the headline (3-10 chars)
  for (const w of allAlpha) {
    if (w.length >= 3 && w.length <= 10) candidates.push(w);
  }
  // 6. Clean category word fallback before ever appending digits
  const categoryWord = headline.category.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 10);
  if (categoryWord.length >= 3) candidates.push(categoryWord);
  candidates.push(`${(categoryWord || 'NEWS').slice(0, 6)}${Math.floor(10 + Math.random() * 89)}`);

  let ticker = '';
  for (const cand of candidates) {
    const cleaned = cleanTicker(cand).slice(0, 10);
    if (cleaned.length >= 2 && !excluded.has(cleaned)) {
      ticker = cleaned;
      break;
    }
  }
  if (!ticker) {
    ticker = cleanTicker(`${(categoryWord || 'NEWS').slice(0, 6)}${Math.floor(10 + Math.random() * 89)}`).slice(0, 10);
  }

  // Prefer the first clean sentence of the RSS summary, otherwise the headline itself
  const rawSummary = (headline.description || '').replace(/\s+/g, ' ').trim();
  const firstSentence = rawSummary.split(/(?<=[.!?])\s+/)[0] || '';
  const rawBasePitch =
    firstSentence.length >= 28 && firstSentence.length <= 165
      ? firstSentence
      : rawSummary.length >= 28
        ? rawSummary
        : `${coreTitle} (${headline.sourceTitle}).`;

  const basePitch = parody
    ? `${PARODY_OPENERS[Math.floor(Math.random() * PARODY_OPENERS.length)]} ${coreTitle.charAt(0).toLowerCase()}${coreTitle.slice(1)}.`
    : rawBasePitch;

  const description =
    basePitch.length <= 168
      ? basePitch
      : `${basePitch.slice(0, 165).replace(/\s+\S*$/, '').trim()}…`;

  return {
    name,
    ticker,
    description,
    symbol: pickSymbolForHeadline(headline),
  };
}

async function generateCoinCopy(
  ai: GoogleGenAI,
  headline: HeadlineItem,
  excludeTickers: string[],
  parody = false
): Promise<{ name: string; ticker: string; description: string; symbol: string }> {
  const systemInstruction = [
    parody
      ? 'You are a deadpan satirical columnist writing parody editions for a classic broadsheet newspaper (think The Onion meets Private Eye).'
      : 'You are a sharp, dry copy editor for a classic broadsheet newspaper.',
    parody
      ? 'Given a real breaking news headline, invent a cheeky, absurdly overstated or mock-serious parody name, ticker, and satirical one-sentence subhead clearly spoofing the story.'
      : 'Given a real breaking news headline, invent a clever, memorable name, ticker, and one-sentence deck/subhead inspired by the story.',
    parody
      ? 'Keep the satire sharp, funny, and unmistakably parody—never cruel. Don’t be afraid of profanity or swearing when it makes the joke hit harder.'
      : 'Write like an understated, witty newspaper caption—never like crypto hype. Don’t be afraid of profanity or swearing when it fits the headline or makes the line funnier.',
    'NEVER mention Solana, crypto, blockchain, tokens, gains, moon, pump, bags, hodl, wagmi, degen, or investing slogans.',
    'Keep real people, artist, brand, and place names accurate to the headline.',
    'For "ticker" (2-10 uppercase letters): pick EITHER a complete, recognizable word from the coin name or core subject (for example, "TITS", "BITCOIN", "REGRET", "SONY", "REVOLT") OR a genuinely clever/funny acronym from the initials of the coin name (for example, "Australian Super Sandwich" -> "ASS"). Never mix digits from listicle numbers (like "12") into an acronym (never "1UF") and never use random truncated word fragments that make no sense on their own (never "NOST" for "nostalgia").',
    'Respond ONLY with valid JSON matching the schema.',
  ].join(' ');

  const prompt = [
    `Mode: ${parody ? 'PARODY / SATIRE EDITION' : 'Classic broadsheet edition'}`,
    `Category: ${headline.category}`,
    `Source: ${headline.sourceTitle}`,
    `Headline: ${headline.title}`,
    headline.description ? `Summary: ${headline.description.slice(0, 260)}` : '',
    excludeTickers.length > 0 ? `Avoid these tickers: ${excludeTickers.join(', ')}.` : '',
    parody
      ? 'Make "name" (2-30 chars) a witty satirical spoof title, "ticker" strictly 2-10 uppercase letters (a clear whole word tied to the subject or a genuinely clever/funny acronym of the name initials—never a random fragment and never listicle digits like 1UF), "symbol" one fitting emoji, and "description" a sharp deadpan satirical 1-sentence spoof line under 160 chars with no exclamation marks and no mention of Solana or crypto.'
      : 'Keep "name" between 2 and 30 characters, "ticker" strictly 2-10 uppercase letters (a clear full word matching the name/story or a genuinely crisp acronym of the name initials—never a random chopped-up fragment and never listicle digits like 1UF), "symbol" a single fitting emoji, and "description" a crisp, dry 1-sentence newspaper-style note under 160 characters with no exclamation marks and no mention of Solana or crypto.',
  ]
    .filter(Boolean)
    .join('\n');

  const request = {
    model: 'gemini-3.5-flash-lite',
    input: prompt,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: 'minimal' as const },
    response_format: {
      type: 'text' as const,
      mime_type: 'application/json' as const,
      schema: {
        type: 'object' as const,
        properties: {
          name: { type: 'string' as const, description: 'Short witty title inspired by the story, 2 to 30 chars' },
          ticker: { type: 'string' as const, description: '2 to 10 uppercase letters: a clear recognizable word tied to the subject/name or a genuinely clever acronym of the coin name initials; never a cryptic fragment or digits from listicle numbers' },
          description: { type: 'string' as const, description: 'Dry, understated 1-sentence newspaper-style line under 160 chars; no crypto slang, no Solana, no exclamation marks' },
          symbol: { type: 'string' as const, description: 'One single emoji representing the story' },
        },
        required: ['name', 'ticker', 'description', 'symbol'],
      },
    },
    store: false,
  };

  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const interaction = await ai.interactions.create(request);
      const parsed = extractFirstJsonObject(interaction.output_text?.trim() || '');
      if (!parsed) throw new Error('Invalid JSON response from model.');
      return {
        name: cleanName(String(parsed.name || '')),
        ticker: cleanTicker(String(parsed.ticker || '')),
        description: decodeHtmlEntities(String(parsed.description || '')).trim().slice(0, 180),
        symbol: String(parsed.symbol || '🌍').trim().slice(0, 4) || '🌍',
      };
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('503')) {
        await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

app.get('/api/news-genres', (_req, res) => {
  const sourceCounts: Record<string, number> = {};
  let totalSources = 0;
  for (const topic of NEWS_TOPICS) {
    const count = FEEDS_BY_TOPIC[topic].length;
    sourceCounts[topic] = count;
    totalSources += count;
  }
  res.json({ genres: NEWS_TOPICS, sourceCounts, totalSources });
});

app.post('/api/news-coin', async (req, res) => {
  const ai = getAiClient();

  const parody = Boolean(req.body?.parody);
  const rawCategories: unknown[] = Array.isArray(req.body?.categories)
    ? req.body.categories
    : typeof req.body?.category === 'string' && req.body.category !== 'All'
      ? [req.body.category]
      : [];
  const includedGenres: string[] = Array.from(
    new Set(
      rawCategories
        .map((c: unknown) => resolveRequestedGenre(c))
        .filter((c: string): c is string => Boolean(c))
    )
  );
  const rawExcluded: unknown[] = Array.isArray(req.body?.excludeCategories) ? req.body.excludeCategories : [];
  const excludedGenres = new Set<string>(
    rawExcluded
      .map((c: unknown) => resolveRequestedGenre(c))
      .filter((c: string): c is string => Boolean(c))
  );

  const allowedCategories: string[] = (includedGenres.length > 0 ? includedGenres : NEWS_TOPICS).filter(
    (g: string) => !excludedGenres.has(g)
  );
  if (allowedCategories.length === 0) {
    res.status(400).json({ error: 'Every news beat is blocked. Allow at least one beat and try again.' });
    return;
  }

  const rawKeyword: string = typeof req.body?.keyword === 'string' ? req.body.keyword.trim().slice(0, 80) : '';
  const keywords: string[] = rawKeyword
    .split(',')
    .map((k: string) => k.trim().toLowerCase())
    .filter((k: string) => k.length >= 2)
    .slice(0, 6);

  const excludeTickers = Array.isArray(req.body?.excludeTickers)
    ? req.body.excludeTickers.filter((t: unknown): t is string => typeof t === 'string').slice(0, 50)
    : [];

  const excludeCanonicalUrls = new Set<string>(
    Array.isArray(req.body?.excludeUrls)
      ? req.body.excludeUrls
          .filter((u: unknown): u is string => typeof u === 'string' && u.length > 0)
          .slice(0, 100)
          .map(canonicalizeUrl)
      : []
  );

  // When a keyword is provided or multiple beats are explicitly selected, scan all allowed beats in parallel
  const fetchAllAllowed = keywords.length > 0 || includedGenres.length > 1;
  const targets = fetchAllAllowed
    ? allowedCategories
    : [allowedCategories[Math.floor(Math.random() * allowedCategories.length)]];

  let headlines: HeadlineItem[] = [];
  let fallbackUsed = false;
  try {
    const settled = await Promise.allSettled(targets.map((cat) => getHeadlinesForCategory(cat)));
    const combined: HeadlineItem[] = [];
    for (const r of settled) {
      if (r.status === 'fulfilled') combined.push(...r.value);
    }
    headlines = deduplicateItems(combined);

    if (headlines.length === 0 && !fetchAllAllowed && allowedCategories.length > 1) {
      const otherCat = allowedCategories.find((c) => c !== targets[0]);
      if (otherCat) {
        headlines = await getHeadlinesForCategory(otherCat);
        fallbackUsed = headlines.length > 0;
      }
    }
  } catch (feedErr) {
    console.error('RSS feed fetch error:', feedErr);
  }

  if (headlines.length === 0) {
    res.status(502).json({ error: 'Could not reach live news feeds right now. Please try again.' });
    return;
  }

  if (keywords.length > 0) {
    const keywordRegexes = keywords.map(buildKeywordRegex);

    // Tier 1: exact whole-word headline match in curated beats
    const titleMatches = headlines.filter((item) =>
      keywordRegexes.some((re) => re.test(item.title))
    );

    let matched = titleMatches;

    // Tier 2: whole-word match in the short lead summary (first ~260 chars only, avoiding buried body mentions)
    if (matched.length === 0) {
      matched = headlines.filter((item) =>
        keywordRegexes.some((re) => re.test(getLeadSummary(item.description, 260)))
      );
    }

    // Tier 3: live Google News RSS keyword wire search when curated feeds lack a matching story right now
    if (matched.length === 0) {
      const wireMatches = await fetchKeywordWireHeadlines(keywords, includedGenres, keywordRegexes);
      if (wireMatches.length > 0) {
        matched = wireMatches;
        fallbackUsed = true;
      }
    }

    if (matched.length === 0) {
      res.status(404).json({
        error: `No live news matched "${rawKeyword}" right now. Try a slightly broader word or different beats.`,
      });
      return;
    }
    headlines = matched;
  }

  const chosen = pickFreshHeadline(headlines, excludeCanonicalUrls);

  try {
    const [coin, candidateImage] = await Promise.all([
      ai
        ? generateCoinCopy(ai, chosen, excludeTickers, parody)
        : Promise.resolve(buildCoinFromHeadline(chosen, excludeTickers, parody)),
      (async () => {
        const rssOrOg = chosen.imageUrl || (await fetchOgImageFromArticle(chosen.link));
        if (!rssOrOg) return '';
        return verifyNewsImageUrl(rssOrOg);
      })(),
    ]);
    const palette = PALETTES[Math.floor(Math.random() * PALETTES.length)];
    res.json({
      name: coin.name,
      ticker: coin.ticker,
      headline: chosen.title.slice(0, 140),
      description: coin.description,
      category: chosen.category,
      parody,
      fallbackUsed,
      copySource: ai ? 'ai' : 'rss',
      sourceUrl: chosen.link.slice(0, 160),
      sourceTitle: chosen.sourceTitle.slice(0, 80),
      imageUrl: candidateImage,
      symbol: coin.symbol,
      palette,
    });
  } catch (err) {
    console.error('News coin generation error:', err);
    const message = err instanceof Error ? err.message : 'Upstream generation failed.';
    if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
      res.status(403).json({ error: 'Please check your API key in Settings > Secrets and try again.' });
      return;
    }
    if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
      res.status(429).json({
        error: 'The AI quota is temporarily busy. Wait a few seconds and try again, or upgrade your key in Settings > Secrets.',
      });
      return;
    }
    res.status(502).json({ error: 'Could not generate a coin from the latest headline right now. Please try again.' });
  }
});

// Serves lightweight Metaplex-compatible JSON metadata for Raydium LaunchLab pools
app.get('/api/token-meta/:ticker.json', (req, res) => {
  const rawTicker = String(req.params.ticker || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'TOKEN';
  const rawName = typeof req.query.n === 'string' ? req.query.n.trim().slice(0, 32) : rawTicker;
  const rawDesc =
    typeof req.query.d === 'string' && req.query.d.trim()
      ? req.query.d.trim().slice(0, 200)
      : `Blind world-news token launched on minty.news via Raydium LaunchLab.`;
  const rawExt = typeof req.query.u === 'string' ? req.query.u.trim().slice(0, 200) : '';
  const externalUrl = /^https?:\/\//i.test(rawExt) ? rawExt : '';
  const rawImg = typeof req.query.i === 'string' ? req.query.i.trim().slice(0, 240) : '';
  const image = /^https?:\/\//i.test(rawImg) ? rawImg : '';

  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.json({
    name: rawName || rawTicker,
    symbol: rawTicker,
    description: rawDesc,
    image,
    external_url: externalUrl,
    attributes: [{ trait_type: 'Protocol', value: 'Raydium LaunchLab' }],
  });
});

interface SolPriceCache {
  usd: number;
  change24hPct: number | null;
  source: string;
  updatedAtMs: number;
}

const SOL_PRICE_CACHE_TTL_MS = 60 * 1000;
let solPriceCache: SolPriceCache | null = null;

async function fetchLiveSolPrice(): Promise<SolPriceCache | null> {
  if (solPriceCache && Date.now() - solPriceCache.updatedAtMs < SOL_PRICE_CACHE_TTL_MS) {
    return solPriceCache;
  }

  // Primary: CoinGecko (includes 24h change)
  try {
    const resp = await fetch(
      'https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd&include_24hr_change=true',
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(4000) }
    );
    if (resp.ok) {
      const data = await resp.json();
      const usd = Number(data?.solana?.usd);
      if (Number.isFinite(usd) && usd > 0) {
        const rawChange = Number(data?.solana?.usd_24h_change);
        solPriceCache = {
          usd,
          change24hPct: Number.isFinite(rawChange) ? rawChange : null,
          source: 'coingecko',
          updatedAtMs: Date.now(),
        };
        return solPriceCache;
      }
    }
  } catch {
    // Fall through to secondary feed
  }

  // Secondary: Coinbase spot
  try {
    const resp = await fetch('https://api.coinbase.com/v2/prices/SOL-USD/spot', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (resp.ok) {
      const data = await resp.json();
      const usd = Number(data?.data?.amount);
      if (Number.isFinite(usd) && usd > 0) {
        solPriceCache = {
          usd,
          change24hPct: solPriceCache?.change24hPct ?? null,
          source: 'coinbase',
          updatedAtMs: Date.now(),
        };
        return solPriceCache;
      }
    }
  } catch {
    // Fall through to tertiary feed
  }

  // Tertiary: Kraken ticker
  try {
    const resp = await fetch('https://api.kraken.com/0/public/Ticker?pair=SOLUSD', {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (resp.ok) {
      const data = await resp.json();
      const usd = Number(data?.result?.SOLUSD?.c?.[0]);
      if (Number.isFinite(usd) && usd > 0) {
        solPriceCache = {
          usd,
          change24hPct: solPriceCache?.change24hPct ?? null,
          source: 'kraken',
          updatedAtMs: Date.now(),
        };
        return solPriceCache;
      }
    }
  } catch {
    // Return stale cache if available
  }

  return solPriceCache;
}

app.get('/api/sol-price', async (_req, res) => {
  const latest = await fetchLiveSolPrice();
  if (!latest) {
    res.status(503).json({ error: 'SOL price temporarily unavailable.' });
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=30');
  res.json(latest);
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distPath, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Minty server running on http://localhost:${PORT}`);
  });
}

startServer();
