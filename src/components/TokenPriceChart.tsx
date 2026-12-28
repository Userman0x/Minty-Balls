import { CandlestickChart, LineChart as LineChartIcon, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatSol,
  formatTokenAmount,
  getBondingProgressPct,
  getLiveSolUsdPrice,
  TOTAL_SUPPLY,
} from '../lib/bondingCurve';
import type { PricePoint, TradeRecord } from '../types';

type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1D';
type MetricMode = 'mcap' | 'price';
type CurrencyMode = 'usd' | 'sol';
type ChartStyle = 'candles' | 'line';

const TIMEFRAME_MS: Record<Timeframe, number> = {
  '1m': 60_000,
  '5m': 5 * 60_000,
  '15m': 15 * 60_000,
  '1h': 60 * 60_000,
  '4h': 4 * 60 * 60_000,
  '1D': 24 * 60 * 60_000,
};

const MAX_HISTORY_CANDLES = 240;
const DEFAULT_VISIBLE_CANDLES = 36;
const MIN_VISIBLE_CANDLES = 6;

interface RawEvent {
  t: number;
  priceSol: number;
  volumeSol: number;
  side: 'buy' | 'sell' | null;
}

interface CandleRow {
  idx: number;
  t: number;
  label: string;
  fullTime: string;
  open: number;
  high: number;
  low: number;
  close: number;
  range: [number, number];
  volumeSol: number;
  tradeCount: number;
  bullish: boolean;
  isFlat: boolean;
}

interface TokenPriceChartProps {
  ticker?: string;
  priceHistory: PricePoint[];
  trades: TradeRecord[];
  createdAtMs: number;
  currentPriceSol: number;
  currentMcapSol: number;
  effectiveRealSol: number;
  tradeCount: number;
}

function formatAxisLabel(tsMs: number, tf: Timeframe): string {
  const d = new Date(tsMs);
  if (!Number.isFinite(d.getTime())) return '';
  if (tf === '1D' || tf === '4h') {
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
}

function formatFullTime(tsMs: number, tf: Timeframe): string {
  const d = new Date(tsMs);
  if (!Number.isFinite(d.getTime())) return '';
  if (tf === '1D') {
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatCompactUsd(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '$0';
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(val >= 100_000 ? 0 : 1)}K`;
  if (val >= 1) return `$${val.toFixed(0)}`;
  if (val >= 0.01) return `$${val.toFixed(4)}`;
  if (val >= 0.00001) return `$${val.toFixed(6)}`;
  return `$${val.toFixed(8)}`;
}

function formatValue(val: number, metric: MetricMode, currency: CurrencyMode): string {
  if (!Number.isFinite(val)) return '—';
  if (metric === 'mcap') {
    if (currency === 'usd') return formatCompactUsd(val);
    return `${val >= 100 ? val.toFixed(1) : val.toFixed(2)} SOL`;
  }
  if (currency === 'usd') {
    if (val >= 0.01) return `$${val.toFixed(4)}`;
    if (val >= 0.000001) return `$${val.toFixed(7)}`;
    return `$${val.toExponential(2)}`;
  }
  if (val >= 0.001) return `${val.toFixed(5)} SOL`;
  if (val >= 0.000001) return `${val.toFixed(8)} SOL`;
  return `${val.toExponential(2)} SOL`;
}

function formatAxisTick(val: number, metric: MetricMode, currency: CurrencyMode): string {
  if (!Number.isFinite(val)) return '';
  if (metric === 'mcap') {
    if (currency === 'usd') return formatCompactUsd(val);
    return val >= 100 ? val.toFixed(0) : val.toFixed(1);
  }
  if (currency === 'usd') {
    if (val >= 0.01) return `$${val.toFixed(3)}`;
    if (val >= 0.00001) return `$${val.toFixed(6)}`;
    return val.toExponential(1);
  }
  if (val >= 0.001) return val.toFixed(4);
  if (val >= 0.000001) return val.toFixed(7);
  return val.toExponential(1);
}

interface CandleShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: CandleRow;
}

function CandlestickShape({ x = 0, y = 0, width = 0, height = 0, payload }: CandleShapeProps) {
  if (!payload) return <g />;
  const color = payload.bullish ? '#145a42' : '#991b1b';
  const cx = x + width / 2;
  const bodyWidth = Math.max(3, Math.min(18, width * 0.68));
  const bx = cx - bodyWidth / 2;

  const span = payload.high - payload.low;
  if (!Number.isFinite(span) || span <= 0) {
    return (
      <line
        x1={bx}
        x2={bx + bodyWidth}
        y1={y}
        y2={y}
        stroke={color}
        strokeWidth={1.5}
        opacity={0.75}
      />
    );
  }

  const py = (val: number) => y + ((payload.high - val) / span) * height;
  const openY = py(payload.open);
  const closeY = py(payload.close);
  const topY = Math.min(openY, closeY);
  const bodyHeight = Math.max(2, Math.abs(closeY - openY));

  return (
    <g>
      <line x1={cx} x2={cx} y1={y} y2={y + height} stroke={color} strokeWidth={1.25} />
      <rect x={bx} y={topY} width={bodyWidth} height={bodyHeight} fill={color} stroke={color} strokeWidth={0.5} />
    </g>
  );
}

type DragMode = 'pan-chart' | 'move-window' | 'resize-left' | 'resize-right';

export function TokenPriceChart({
  ticker = '',
  priceHistory,
  trades,
  createdAtMs,
  currentPriceSol,
  currentMcapSol,
  effectiveRealSol,
  tradeCount,
}: TokenPriceChartProps) {
  const [timeframe, setTimeframe] = useState<Timeframe>('1m');
  const [metric, setMetric] = useState<MetricMode>('mcap');
  const [currency, setCurrency] = useState<CurrencyMode>('usd');
  const [style, setStyle] = useState<ChartStyle>('candles');
  const [hoveredCandle, setHoveredCandle] = useState<CandleRow | null>(null);

  // Visible window over allCandles: null = pinned to latest DEFAULT_VISIBLE_CANDLES
  const [windowRange, setWindowRange] = useState<{ start: number; end: number } | null>(null);

  const chartBoxRef = useRef<HTMLDivElement | null>(null);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    mode: DragMode;
    startX: number;
    startIdx: number;
    endIdx: number;
    containerWidth: number;
  } | null>(null);

  const solUsd = getLiveSolUsdPrice();
  const bondedPct = getBondingProgressPct(effectiveRealSol);

  // Build full OHLCV history (up to MAX_HISTORY_CANDLES)
  const allCandles = useMemo(() => {
    const tfMs = TIMEFRAME_MS[timeframe];
    const mult = (metric === 'mcap' ? TOTAL_SUPPLY : 1) * (currency === 'usd' ? solUsd : 1);

    const events: RawEvent[] = [];
    for (const tr of trades) {
      if (Number.isFinite(tr.priceSol) && tr.priceSol > 0 && Number.isFinite(tr.createdAtMs)) {
        events.push({
          t: tr.createdAtMs,
          priceSol: tr.priceSol,
          volumeSol: Math.max(0, Number(tr.solAmount) || 0),
          side: tr.side,
        });
      }
    }

    if (Array.isArray(priceHistory)) {
      for (const p of priceHistory) {
        if (!Number.isFinite(p.priceSol) || p.priceSol <= 0 || !Number.isFinite(p.t)) continue;
        const hasCloseTrade = events.some(
          (ev) => Math.abs(ev.t - p.t) < 1000 && Math.abs(ev.priceSol - p.priceSol) < p.priceSol * 0.001
        );
        if (!hasCloseTrade) {
          events.push({ t: p.t, priceSol: p.priceSol, volumeSol: 0, side: null });
        }
      }
    }

    if (events.length === 0) {
      const basePrice = currentPriceSol > 0 ? currentPriceSol : currentMcapSol / TOTAL_SUPPLY;
      events.push({ t: createdAtMs || Date.now() - tfMs, priceSol: basePrice, volumeSol: 0, side: null });
    }

    events.sort((a, b) => a.t - b.t);

    const buckets = new Map<
      number,
      { open: number; high: number; low: number; close: number; volumeSol: number; trades: number }
    >();

    for (const ev of events) {
      const bucketTs = Math.floor(ev.t / tfMs) * tfMs;
      const val = ev.priceSol * mult;
      const existing = buckets.get(bucketTs);
      if (!existing) {
        buckets.set(bucketTs, {
          open: val,
          high: val,
          low: val,
          close: val,
          volumeSol: ev.volumeSol,
          trades: ev.volumeSol > 0 ? 1 : 0,
        });
      } else {
        existing.high = Math.max(existing.high, val);
        existing.low = Math.min(existing.low, val);
        existing.close = val;
        existing.volumeSol += ev.volumeSol;
        if (ev.volumeSol > 0) existing.trades += 1;
      }
    }

    const bucketKeys = Array.from(buckets.keys()).sort((a, b) => a - b);
    const liveVal = (metric === 'mcap' ? currentMcapSol : currentPriceSol) * (currency === 'usd' ? solUsd : 1);
    const latestEventTs = events[events.length - 1].t;
    const endBucket = Math.max(
      bucketKeys[bucketKeys.length - 1],
      Math.floor(Math.max(latestEventTs, Date.now()) / tfMs) * tfMs
    );
    const startBucket = Math.max(bucketKeys[0], endBucket - (MAX_HISTORY_CANDLES - 1) * tfMs);
    const minWindowStart = endBucket - (DEFAULT_VISIBLE_CANDLES - 1) * tfMs;
    const seriesStart = Math.min(startBucket, minWindowStart);

    let carry = buckets.get(bucketKeys[0])?.open ?? liveVal;
    for (const k of bucketKeys) {
      if (k < seriesStart) carry = buckets.get(k)!.close;
    }

    const rows: CandleRow[] = [];
    let idx = 0;
    for (let ts = seriesStart; ts <= endBucket && idx < MAX_HISTORY_CANDLES; ts += tfMs) {
      const b = buckets.get(ts);
      const isLast = ts === endBucket;
      if (b) {
        const closeVal = isLast && liveVal > 0 ? liveVal : b.close;
        const highVal = Math.max(b.high, closeVal, carry);
        const lowVal = Math.min(b.low, closeVal, carry);
        rows.push({
          idx,
          t: ts,
          label: formatAxisLabel(ts, timeframe),
          fullTime: formatFullTime(ts, timeframe),
          open: carry,
          high: highVal,
          low: lowVal,
          close: closeVal,
          range: [lowVal, highVal],
          volumeSol: Number(b.volumeSol.toFixed(4)),
          tradeCount: b.trades,
          bullish: closeVal >= carry,
          isFlat: highVal === lowVal,
        });
        carry = closeVal;
      } else {
        const closeVal = isLast && liveVal > 0 ? liveVal : carry;
        const hi = Math.max(carry, closeVal);
        const lo = Math.min(carry, closeVal);
        rows.push({
          idx,
          t: ts,
          label: formatAxisLabel(ts, timeframe),
          fullTime: formatFullTime(ts, timeframe),
          open: carry,
          high: hi,
          low: lo,
          close: closeVal,
          range: [lo, hi],
          volumeSol: 0,
          tradeCount: 0,
          bullish: closeVal >= carry,
          isFlat: hi === lo,
        });
        carry = closeVal;
      }
      idx++;
    }

    return rows;
  }, [priceHistory, trades, createdAtMs, currentPriceSol, currentMcapSol, timeframe, metric, currency, solUsd]);

  const totalCount = allCandles.length;
  const minSpan = Math.min(MIN_VISIBLE_CANDLES, totalCount);

  const clampRange = useCallback(
    (start: number, end: number) => {
      const s = Math.round(start);
      const e = Math.round(end);
      const span = Math.max(minSpan, Math.min(totalCount, e - s));
      let nextStart = Math.max(0, Math.min(totalCount - span, s));
      const nextEnd = nextStart + span;
      if (nextEnd > totalCount) {
        nextStart = Math.max(0, totalCount - span);
      }
      return { start: nextStart, end: Math.min(totalCount, nextStart + span) };
    },
    [minSpan, totalCount]
  );

  // Active visible slice
  const activeRange = useMemo(() => {
    if (!windowRange) {
      return {
        start: Math.max(0, totalCount - DEFAULT_VISIBLE_CANDLES),
        end: totalCount,
      };
    }
    return clampRange(windowRange.start, windowRange.end);
  }, [windowRange, totalCount, clampRange]);

  const visibleCandles = useMemo(
    () => allCandles.slice(activeRange.start, activeRange.end),
    [allCandles, activeRange]
  );

  const { yDomain, maxVolume, lastClose, firstOpen, overallChangePct, overallBullish } = useMemo(() => {
    const minLow = visibleCandles.reduce((m, r) => Math.min(m, r.low), visibleCandles[0]?.low ?? 0);
    const maxHigh = visibleCandles.reduce((m, r) => Math.max(m, r.high), visibleCandles[0]?.high ?? 1);
    const maxVol = visibleCandles.reduce((m, r) => Math.max(m, r.volumeSol), 0);
    const spread = maxHigh - minLow;
    const padBottom = spread > 0 ? spread * 0.28 : Math.max(maxHigh * 0.08, metric === 'price' ? 1e-8 : 1);
    const padTop = spread > 0 ? spread * 0.14 : Math.max(maxHigh * 0.08, metric === 'price' ? 1e-8 : 1);

    const openRef = visibleCandles[0]?.open ?? 0;
    const closeRef = visibleCandles[visibleCandles.length - 1]?.close ?? 0;
    const pct = openRef > 0 ? ((closeRef - openRef) / openRef) * 100 : 0;

    return {
      yDomain: [Math.max(0, minLow - padBottom), maxHigh + padTop] as [number, number],
      maxVolume: maxVol,
      lastClose: closeRef,
      firstOpen: openRef,
      overallChangePct: pct,
      overallBullish: pct >= -0.001,
    };
  }, [visibleCandles, metric]);

  // Zoom around a fraction [0..1] of the visible window
  const zoomBy = useCallback(
    (factor: number, anchorRatio = 0.75) => {
      if (totalCount <= minSpan) return;
      const curSpan = activeRange.end - activeRange.start;
      const nextSpan = Math.max(minSpan, Math.min(totalCount, Math.round(curSpan * factor)));
      if (nextSpan === curSpan) return;
      const anchor = activeRange.start + curSpan * anchorRatio;
      const nextStart = anchor - nextSpan * anchorRatio;
      setWindowRange(clampRange(nextStart, nextStart + nextSpan));
    },
    [activeRange, clampRange, minSpan, totalCount]
  );

  // Mouse-wheel zoom directly on the chart canvas (non-passive so page doesn't scroll)
  useEffect(() => {
    const el = chartBoxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (totalCount <= minSpan) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const ratio = rect.width > 0 ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) : 0.75;
      const factor = e.deltaY < 0 ? 0.8 : 1.25;
      zoomBy(factor, ratio);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [totalCount, minSpan, zoomBy]);

  // Pointer drag for panning on the chart or resizing/moving on the timeline scrubber
  const beginDrag = (mode: DragMode, e: React.PointerEvent, container: HTMLElement | null) => {
    if (!container || totalCount <= 1) return;
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = {
      mode,
      startX: e.clientX,
      startIdx: activeRange.start,
      endIdx: activeRange.end,
      containerWidth: Math.max(1, container.getBoundingClientRect().width),
    };
    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = ev.clientX - d.startX;
      if (d.mode === 'pan-chart') {
        const curSpan = d.endIdx - d.startIdx;
        const deltaCandles = -(dx / d.containerWidth) * curSpan;
        setWindowRange(clampRange(d.startIdx + deltaCandles, d.endIdx + deltaCandles));
      } else if (d.mode === 'move-window') {
        const deltaCandles = (dx / d.containerWidth) * totalCount;
        setWindowRange(clampRange(d.startIdx + deltaCandles, d.endIdx + deltaCandles));
      } else if (d.mode === 'resize-left') {
        const deltaCandles = (dx / d.containerWidth) * totalCount;
        const nextStart = Math.max(0, Math.min(d.endIdx - minSpan, Math.round(d.startIdx + deltaCandles)));
        setWindowRange({ start: nextStart, end: d.endIdx });
      } else if (d.mode === 'resize-right') {
        const deltaCandles = (dx / d.containerWidth) * totalCount;
        const nextEnd = Math.min(totalCount, Math.max(d.startIdx + minSpan, Math.round(d.endIdx + deltaCandles)));
        setWindowRange({ start: d.startIdx, end: nextEnd });
      }
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Click anywhere on the timeline track background to recenter the window there
  const handleTimelineTrackClick = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = timelineRef.current;
    if (!el || dragRef.current) return;
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const span = activeRange.end - activeRange.start;
    const center = frac * totalCount;
    setWindowRange(clampRange(center - span / 2, center + span / 2));
  };

  // Build lightweight SVG polyline for the timeline mini sparkline
  const sparklinePoints = useMemo(() => {
    if (allCandles.length < 2) return '';
    const vals = allCandles.map((c) => c.close);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || 1;
    return vals
      .map((v, i) => {
        const x = (i / (vals.length - 1)) * 100;
        const y = 90 - ((v - min) / span) * 78;
        return `${x.toFixed(2)},${y.toFixed(2)}`;
      })
      .join(' ');
  }, [allCandles]);

  const activeCandle = hoveredCandle ?? visibleCandles[visibleCandles.length - 1] ?? null;
  const activeChangePct =
    activeCandle && activeCandle.open > 0
      ? ((activeCandle.close - activeCandle.open) / activeCandle.open) * 100
      : 0;
  const lineColor = overallBullish ? '#145a42' : '#991b1b';

  const leftPct = totalCount > 0 ? (activeRange.start / totalCount) * 100 : 0;
  const widthPct = totalCount > 0 ? ((activeRange.end - activeRange.start) / totalCount) * 100 : 100;
  const isZoomedOrPanned = windowRange !== null;
  const canZoomIn = activeRange.end - activeRange.start > minSpan;
  const canZoomOut = activeRange.end - activeRange.start < totalCount;

  return (
    <div className="border border-[#16211c] bg-[#f5faf6] p-4 sm:p-5">
      {/* Pump.fun-style Chart Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#c2d2c6] pb-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Candle Intervals */}
          <div className="flex border border-[#16211c] divide-x divide-[#16211c]">
            {(['1m', '5m', '15m', '1h', '4h', '1D'] as Timeframe[]).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => {
                  setTimeframe(tf);
                  setWindowRange(null);
                  setHoveredCandle(null);
                }}
                className={`px-2 py-1 font-mono text-[10px] font-semibold cursor-pointer ${
                  timeframe === tf
                    ? 'bg-[#16211c] text-[#f5faf6]'
                    : 'bg-[#f5faf6] text-[#36453e] hover:bg-[#dfeae2]'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {/* Candles vs Line Toggle */}
          <div className="flex border border-[#c2d2c6] divide-x divide-[#c2d2c6]">
            <button
              type="button"
              onClick={() => setStyle('candles')}
              title="Candlesticks"
              className={`inline-flex items-center gap-1 px-2 py-1 font-mono text-[10px] font-semibold uppercase cursor-pointer ${
                style === 'candles'
                  ? 'bg-[#dce8df] text-[#145a42]'
                  : 'bg-[#f5faf6] text-[#53635b] hover:bg-[#eef5f0]'
              }`}
            >
              <CandlestickChart className="h-3 w-3" />
              <span className="hidden sm:inline">Candles</span>
            </button>
            <button
              type="button"
              onClick={() => setStyle('line')}
              title="Line"
              className={`inline-flex items-center gap-1 px-2 py-1 font-mono text-[10px] font-semibold uppercase cursor-pointer ${
                style === 'line'
                  ? 'bg-[#dce8df] text-[#145a42]'
                  : 'bg-[#f5faf6] text-[#53635b] hover:bg-[#eef5f0]'
              }`}
            >
              <LineChartIcon className="h-3 w-3" />
              <span className="hidden sm:inline">Line</span>
            </button>
          </div>

          {/* Timeline Zoom Controls */}
          <div className="flex border border-[#c2d2c6] divide-x divide-[#c2d2c6]">
            <button
              type="button"
              onClick={() => zoomBy(0.7, 0.8)}
              disabled={!canZoomIn}
              title="Zoom in timeline"
              aria-label="Zoom in timeline"
              className="inline-flex items-center px-1.5 py-1 text-[#36453e] hover:bg-[#eef5f0] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => zoomBy(1.4, 0.8)}
              disabled={!canZoomOut}
              title="Zoom out timeline"
              aria-label="Zoom out timeline"
              className="inline-flex items-center px-1.5 py-1 text-[#36453e] hover:bg-[#eef5f0] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            {isZoomedOrPanned ? (
              <button
                type="button"
                onClick={() => setWindowRange(null)}
                title="Reset timeline"
                aria-label="Reset timeline"
                className="inline-flex items-center px-1.5 py-1 text-[#145a42] hover:bg-[#dce8df] cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            ) : null}
          </div>
        </div>

        {/* MCap/Price & USD/SOL Toggles */}
        <div className="flex items-center gap-2">
          <div className="flex border border-[#c2d2c6] divide-x divide-[#c2d2c6]">
            {(
              [
                { id: 'mcap', label: 'MCap' },
                { id: 'price', label: 'Price' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMetric(m.id)}
                className={`px-2 py-1 font-mono text-[10px] font-semibold uppercase cursor-pointer ${
                  metric === m.id
                    ? 'bg-[#dce8df] text-[#145a42]'
                    : 'bg-[#f5faf6] text-[#53635b] hover:bg-[#eef5f0]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="flex border border-[#c2d2c6] divide-x divide-[#c2d2c6]">
            {(
              [
                { id: 'usd', label: 'USD' },
                { id: 'sol', label: 'SOL' },
              ] as const
            ).map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCurrency(c.id)}
                className={`px-2 py-1 font-mono text-[10px] font-semibold uppercase cursor-pointer ${
                  currency === c.id
                    ? 'bg-[#dce8df] text-[#145a42]'
                    : 'bg-[#f5faf6] text-[#53635b] hover:bg-[#eef5f0]'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live OHLCV Legend Strip */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 font-mono text-[10px] tabular-nums sm:text-[11px]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <span className="font-bold text-[#16211c]">
            {ticker ? `$${ticker}` : 'PAIR'}/{currency.toUpperCase()} · {timeframe}
          </span>
          {activeCandle ? (
            <>
              <span className="text-[#4d5e55]">
                O <span className="font-semibold text-[#16211c]">{formatValue(activeCandle.open, metric, currency)}</span>
              </span>
              <span className="text-[#4d5e55]">
                H <span className="font-semibold text-[#16211c]">{formatValue(activeCandle.high, metric, currency)}</span>
              </span>
              <span className="text-[#4d5e55]">
                L <span className="font-semibold text-[#16211c]">{formatValue(activeCandle.low, metric, currency)}</span>
              </span>
              <span className="text-[#4d5e55]">
                C{' '}
                <span className={`font-semibold ${activeCandle.bullish ? 'text-[#145a42]' : 'text-[#991b1b]'}`}>
                  {formatValue(activeCandle.close, metric, currency)}
                </span>
              </span>
              <span className={`font-semibold ${activeCandle.bullish ? 'text-[#145a42]' : 'text-[#991b1b]'}`}>
                {activeChangePct >= 0 ? '+' : ''}
                {activeChangePct.toFixed(2)}%
              </span>
              {activeCandle.volumeSol > 0 ? (
                <span className="text-[#4d5e55]">
                  Vol <span className="font-semibold text-[#16211c]">{formatSol(activeCandle.volumeSol, 3)} SOL</span>
                </span>
              ) : null}
            </>
          ) : null}
        </div>
        <div className="flex items-center gap-2 text-[#4d5e55]">
          <span className={`font-semibold ${overallBullish ? 'text-[#145a42]' : 'text-[#991b1b]'}`}>
            {overallChangePct >= 0 ? '+' : ''}
            {overallChangePct.toFixed(1)}% window
          </span>
          <span>·</span>
          <span>{tradeCount} trades</span>
        </div>
      </div>

      {/* Main Chart Canvas (scroll to zoom, drag to pan) */}
      <div
        ref={chartBoxRef}
        onPointerDown={(e) => beginDrag('pan-chart', e, chartBoxRef.current)}
        className="mt-3 h-72 w-full select-none cursor-grab active:cursor-grabbing sm:h-80"
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={visibleCandles}
            margin={{ top: 8, right: 6, left: 0, bottom: 2 }}
            onMouseMove={(state) => {
              const payload = (state as { activePayload?: Array<{ payload?: CandleRow }> })?.activePayload;
              const row = payload?.[0]?.payload;
              if (row) setHoveredCandle(row);
            }}
            onMouseLeave={() => setHoveredCandle(null)}
          >
            <defs>
              <linearGradient id="pumpLineUp" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#145a42" stopOpacity={0.22} />
                <stop offset="95%" stopColor="#145a42" stopOpacity={0.01} />
              </linearGradient>
              <linearGradient id="pumpLineDown" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#991b1b" stopOpacity={0.2} />
                <stop offset="95%" stopColor="#991b1b" stopOpacity={0.01} />
              </linearGradient>
            </defs>

            <CartesianGrid strokeDasharray="2 3" stroke="#d5e1d9" vertical={false} />

            <XAxis
              dataKey="label"
              minTickGap={34}
              tick={{ fill: '#4d5e55', fontSize: 10, fontFamily: 'JetBrains Mono' }}
              axisLine={{ stroke: '#16211c' }}
              tickLine={false}
            />

            <YAxis
              yAxisId="price"
              orientation="right"
              domain={yDomain}
              tick={{ fill: '#4d5e55', fontSize: 10, fontFamily: 'JetBrains Mono' }}
              axisLine={{ stroke: '#c2d2c6' }}
              tickLine={false}
              width={64}
              tickFormatter={(v) => formatAxisTick(Number(v), metric, currency)}
            />

            <YAxis yAxisId="vol" orientation="left" domain={[0, Math.max(maxVolume * 4.5, 1)]} hide />

            {lastClose > 0 ? (
              <ReferenceLine
                yAxisId="price"
                y={lastClose}
                stroke={lineColor}
                strokeDasharray="3 3"
                strokeWidth={1}
                strokeOpacity={0.75}
              />
            ) : null}

            {style === 'line' && firstOpen > 0 ? (
              <ReferenceLine
                yAxisId="price"
                y={firstOpen}
                stroke="#8aa093"
                strokeDasharray="4 4"
                strokeWidth={1}
              />
            ) : null}

            <Tooltip
              cursor={{ stroke: '#16211c', strokeWidth: 1, strokeDasharray: '2 2' }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0]?.payload as CandleRow | undefined;
                if (!row) return null;
                return (
                  <div className="border border-[#16211c] bg-[#f5faf6] px-2.5 py-2 font-mono text-[10px] text-[#16211c] shadow-sm">
                    <p className="border-b border-[#c2d2c6] pb-1 uppercase tracking-[0.06em] text-[#4d5e55]">
                      {row.fullTime}
                    </p>
                    <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 tabular-nums">
                      <span className="text-[#4d5e55]">O {formatValue(row.open, metric, currency)}</span>
                      <span className="text-[#4d5e55]">H {formatValue(row.high, metric, currency)}</span>
                      <span className="text-[#4d5e55]">L {formatValue(row.low, metric, currency)}</span>
                      <span className={`font-semibold ${row.bullish ? 'text-[#145a42]' : 'text-[#991b1b]'}`}>
                        C {formatValue(row.close, metric, currency)}
                      </span>
                    </div>
                    {row.volumeSol > 0 ? (
                      <p className={`mt-1 font-semibold tabular-nums ${row.bullish ? 'text-[#145a42]' : 'text-[#991b1b]'}`}>
                        Vol {formatSol(row.volumeSol, 3)} SOL ({row.tradeCount})
                      </p>
                    ) : null}
                  </div>
                );
              }}
            />

            {maxVolume > 0 ? (
              <Bar yAxisId="vol" dataKey="volumeSol" isAnimationActive={false}>
                {visibleCandles.map((entry) => (
                  <Cell
                    key={entry.idx}
                    fill={entry.bullish ? '#145a42' : '#991b1b'}
                    fillOpacity={entry.volumeSol > 0 ? 0.25 : 0}
                  />
                ))}
              </Bar>
            ) : null}

            {style === 'candles' ? (
              <Bar
                yAxisId="price"
                dataKey="range"
                shape={<CandlestickShape />}
                isAnimationActive={false}
              />
            ) : (
              <Area
                yAxisId="price"
                type="monotone"
                dataKey="close"
                stroke={lineColor}
                strokeWidth={2}
                fillOpacity={1}
                fill={overallBullish ? 'url(#pumpLineUp)' : 'url(#pumpLineDown)'}
                isAnimationActive={false}
                dot={(props) => {
                  const { cx, cy, index } = props;
                  if (index !== visibleCandles.length - 1 || typeof cx !== 'number' || typeof cy !== 'number') {
                    return <g key={index} />;
                  }
                  return <circle key={index} cx={cx} cy={cy} r={3.5} fill={lineColor} stroke="#f5faf6" strokeWidth={1.5} />;
                }}
                activeDot={{ r: 4, fill: lineColor, stroke: '#f5faf6', strokeWidth: 1.5 }}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Interactive Timeline Scrubber / Resizable Range Bar */}
      {totalCount > minSpan ? (
        <div className="mt-2 select-none">
          <div
            ref={timelineRef}
            onPointerDown={handleTimelineTrackClick}
            className="relative h-8 w-full overflow-hidden border border-[#c2d2c6] bg-[#eef5f0] touch-none cursor-pointer"
          >
            {/* Full-history faint mini sparkline */}
            {sparklinePoints ? (
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 h-full w-full"
              >
                <polyline
                  points={sparklinePoints}
                  fill="none"
                  stroke="#8aa093"
                  strokeWidth={1.2}
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
            ) : null}

            {/* Active resizable viewport window */}
            <div
              onPointerDown={(e) => beginDrag('move-window', e, timelineRef.current)}
              style={{ left: `${leftPct}%`, width: `${Math.max(4, widthPct)}%` }}
              className="absolute inset-y-0 border-x-2 border-[#16211c] bg-[#145a42]/15 cursor-grab active:cursor-grabbing"
            >
              {/* Left resize edge handle */}
              <div
                onPointerDown={(e) => beginDrag('resize-left', e, timelineRef.current)}
                title="Drag to resize timeline start"
                className="absolute -left-1.5 inset-y-0 flex w-3 items-center justify-center cursor-ew-resize"
              >
                <span className="h-3.5 w-1 bg-[#16211c]" />
              </div>
              {/* Right resize edge handle */}
              <div
                onPointerDown={(e) => beginDrag('resize-right', e, timelineRef.current)}
                title="Drag to resize timeline end"
                className="absolute -right-1.5 inset-y-0 flex w-3 items-center justify-center cursor-ew-resize"
              >
                <span className="h-3.5 w-1 bg-[#16211c]" />
              </div>
            </div>
          </div>
          <div className="mt-1 flex items-center justify-between font-mono text-[9px] uppercase tracking-[0.06em] text-[#53635b] tabular-nums">
            <span>{visibleCandles[0]?.fullTime || ''}</span>
            <span>Scroll to zoom · drag edges to resize</span>
            <span>{visibleCandles[visibleCandles.length - 1]?.fullTime || ''}</span>
          </div>
        </div>
      ) : null}

      {/* Bottom Info Footer */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#c2d2c6] pt-2 font-mono text-[10px] text-[#53635b] tabular-nums">
        <span>
          Bonding {bondedPct.toFixed(1)}% ({formatSol(effectiveRealSol, 2)} / 85 SOL)
        </span>
        <span>
          Supply {formatTokenAmount(TOTAL_SUPPLY)} · {currency === 'usd' ? `SOL ≈ $${solUsd.toFixed(0)}` : 'SOL quoted'}
        </span>
      </div>
    </div>
  );
}
