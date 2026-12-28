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

export function decodeHtmlEntities(raw: string): string {
  if (!raw || !raw.includes('&')) return raw;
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

export interface BroadsheetCopyMeta {
  isParody: boolean;
  genre: string;
  body: string;
  sourceHeadline: string;
}

/**
 * Extracts optional `[Parody · Category]` or `[Category]` prefix, decodes HTML
 * entities, and separates any trailing `News: "..."` headline reference so
 * preview cards can show only `body` while detail pages can show both.
 */
export function parseBroadsheetMeta(raw: string): BroadsheetCopyMeta {
  const decoded = decodeHtmlEntities(raw || '').trim();
  const match = decoded.match(/^\[([^\]]+)\]\s*([\s\S]*)$/);
  let isParody = false;
  let genre = '';
  let rest = decoded;

  if (match) {
    const tagParts = match[1].split(/[·|/-]/).map((p) => p.trim()).filter(Boolean);
    const parodyPart = tagParts.some((p) => /^parody$/i.test(p));
    const genrePart = tagParts.find((p) => !/^parody$/i.test(p)) || '';
    if (parodyPart || /^[A-Za-z]+$/.test(genrePart)) {
      isParody = parodyPart;
      genre = genrePart;
      rest = match[2];
    }
  }

  const newsMatch = rest.match(/\s*\bNews:\s*([\s\S]*)$/i);
  const body = (newsMatch ? rest.slice(0, newsMatch.index) : rest).trim();
  const sourceHeadline = newsMatch
    ? newsMatch[1].trim().replace(/^["'\u201C\u2018]+/, '').replace(/["'\u201D\u2019]+$/, '').trim()
    : '';

  return { isParody, genre, body, sourceHeadline };
}

/**
 * Decodes HTML entities, removes leading [Category] / [Parody · Category] tags,
 * and strips trailing `News: "..."` suffixes (including ones truncated mid-quote).
 */
export function cleanBroadsheetCopy(raw: string): string {
  return parseBroadsheetMeta(raw).body;
}
