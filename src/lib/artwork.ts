/**
 * Renders a crisp broadsheet press-plate engraving emblem directly in the browser
 * as a compact JPEG data URL (<50KB) so every news-launched coin looks typeset on the same press.
 */
function drawPressPlate(
  size: number,
  params: {
    ticker: string;
    symbol: string;
    category: string;
    palette: { primary: string; secondary: string; ink: string };
  },
  quality: number
): string {
  const { ticker, symbol, category, palette } = params;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const ink = '#1c1917';
  const paper = '#f5efe2';

  // Warm archival paper fill
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, size, size);

  // Subtle horizontal woodcut engraving lines in background
  ctx.strokeStyle = 'rgba(28, 25, 23, 0.055)';
  ctx.lineWidth = Math.max(1, size / 384);
  const step = Math.round(size / 42);
  for (let y = step; y < size; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  // Outer press border & inner hairline mat frame
  const outer = Math.round(size * 0.055);
  const inner = Math.round(size * 0.075);
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(2, size / 128);
  ctx.strokeRect(outer, outer, size - outer * 2, size - outer * 2);

  ctx.lineWidth = Math.max(1, size / 384);
  ctx.strokeRect(inner, inner, size - inner * 2, size - inner * 2);

  // Top category masthead bar
  const topLineY = Math.round(size * 0.175);
  ctx.fillStyle = palette.primary || ink;
  ctx.font = `700 ${Math.round(size * 0.045)}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`· ${(category || 'WORLD').toUpperCase().slice(0, 14)} ·`, size / 2, Math.round(size * 0.128));

  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(1, size / 256);
  ctx.beginPath();
  ctx.moveTo(inner + Math.round(size * 0.04), topLineY);
  ctx.lineTo(size - inner - Math.round(size * 0.04), topLineY);
  ctx.stroke();

  // Central tinted engraving medallion
  const cx = size / 2;
  const cy = Math.round(size * 0.485);
  const r = Math.round(size * 0.22);

  ctx.fillStyle = palette.secondary || '#e8e0cf';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(2, size / 160);
  ctx.stroke();

  ctx.strokeStyle = palette.primary || ink;
  ctx.lineWidth = Math.max(1, size / 320);
  ctx.beginPath();
  ctx.arc(cx, cy, r - Math.round(size * 0.024), 0, Math.PI * 2);
  ctx.stroke();

  // Centered symbol/emoji inside medallion
  ctx.font = `${Math.round(size * 0.21)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  ctx.fillStyle = palette.ink || ink;
  ctx.fillText(symbol || '🌍', cx, cy + Math.round(size * 0.01));

  // Bottom rule & ticker plate
  const botLineY = Math.round(size * 0.775);
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(1, size / 256);
  ctx.beginPath();
  ctx.moveTo(inner + Math.round(size * 0.04), botLineY);
  ctx.lineTo(size - inner - Math.round(size * 0.04), botLineY);
  ctx.stroke();

  ctx.fillStyle = ink;
  ctx.font = `700 ${Math.round(size * 0.095)}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.fillText(`$${(ticker || 'NEWS').toUpperCase().slice(0, 8)}`, cx, Math.round(size * 0.855));

  return canvas.toDataURL('image/jpeg', quality);
}

export function renderNewsCoinArtwork(params: {
  ticker: string;
  symbol: string;
  category: string;
  palette: { primary: string; secondary: string; ink: string };
}): string {
  const highRes = drawPressPlate(384, params, 0.82);
  if (highRes.length <= 55000) return highRes;
  const fallback = drawPressPlate(256, params, 0.72);
  return fallback;
}
