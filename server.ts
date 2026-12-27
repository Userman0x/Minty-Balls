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

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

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
const feedCache = new Map<string, FeedCacheEntry>();
const recentCanonicalUrls: string[] = [];
const recentTokenSets: string[][] = [];
let lastSourceTitle = '';

const BLOCKED_HEADLINE_WORDS =
  /\b(kill(ed|s|ing)?|dead|death|deaths|die(d|s)?|missile|missiles|bomb(s|ed|ing)?|airstrike|strike(s)?|war|attack(s|ed)?|shooting|shot|stab(bed|bing)?|murder|hostage|terror|earthquake|tsunami|hurricane|flood(s|ed|ing)?|wildfire|crash(ed|es)?|fatal|victim|victims|casualties|genocide|massacre|tragedy)\b/i;

function decodeEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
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
  return (raw || '')
    .trim()
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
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
        'User-Agent': 'Mozilla/5.0 (compatible; MintyNewsBot/1.0)',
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
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MintyNewsBot/1.0)' },
      redirect: 'follow',
      signal: AbortSignal.timeout(3000),
    });
    if (resp.status === 405) {
      resp = await fetch(imageUrl, {
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; MintyNewsBot/1.0)',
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
        headers: { 'User-Agent': 'MintyNewsBot/1.0 (+https://minty.local)' },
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

async function generateCoinCopy(
  headline: HeadlineItem,
  excludeTickers: string[]
): Promise<{ name: string; ticker: string; description: string; symbol: string }> {
  const systemInstruction = [
    'You are a witty, playful meme-coin namer for a lighthearted Solana launchpad.',
    'Given a real breaking news headline, invent a catchy, memorable, family-friendly meme coin inspired by it.',
    'Avoid graphic violence or hate speech; keep the tone clever, fun, and concise.',
    'Respond ONLY with valid JSON matching the schema.',
  ].join(' ');

  const prompt = [
    `Category: ${headline.category}`,
    `Source: ${headline.sourceTitle}`,
    `Headline: ${headline.title}`,
    headline.description ? `Summary: ${headline.description.slice(0, 260)}` : '',
    excludeTickers.length > 0 ? `Avoid these tickers: ${excludeTickers.join(', ')}.` : '',
    'Keep "name" between 2 and 30 characters, "ticker" strictly 2-8 uppercase letters/numbers, "symbol" a single fitting emoji, and "description" a punchy 1-sentence coin pitch under 170 characters.',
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
          name: { type: 'string' as const, description: 'Catchy meme coin name, 2 to 30 chars' },
          ticker: { type: 'string' as const, description: 'Uppercase ticker symbol, 2 to 8 alphanumeric chars' },
          description: { type: 'string' as const, description: 'Short playful 1-sentence coin pitch under 170 chars' },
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
        description: String(parsed.description || '').trim().slice(0, 180),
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
  if (!process.env.GEMINI_API_KEY) {
    res.status(500).json({ error: 'GEMINI_API_KEY is not configured in Settings > Secrets.' });
    return;
  }

  // Respect an allowed user-selected genre, or pick randomly across all beats
  const explicitGenre = resolveRequestedGenre(req.body?.category);
  const requestedCategory = explicitGenre || NEWS_TOPICS[Math.floor(Math.random() * NEWS_TOPICS.length)];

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

  let headlines: HeadlineItem[] = [];
  let fallbackUsed = false;
  try {
    headlines = await getHeadlinesForCategory(requestedCategory);
    if (headlines.length === 0 && requestedCategory !== 'World') {
      headlines = await getHeadlinesForCategory('World');
      fallbackUsed = headlines.length > 0;
    }
  } catch (feedErr) {
    console.error('RSS feed fetch error:', feedErr);
  }

  if (headlines.length === 0) {
    res.status(502).json({ error: 'Could not reach live news feeds right now. Please try again.' });
    return;
  }

  const chosen = pickFreshHeadline(headlines, excludeCanonicalUrls);

  try {
    const [coin, candidateImage] = await Promise.all([
      generateCoinCopy(chosen, excludeTickers),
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
      fallbackUsed,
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
      : `Blind world-news token launched on The Minty Gazette via Raydium LaunchLab.`;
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
