'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { TrendingUp, Loader2, Landmark } from 'lucide-react';

const TIMEFRAMES = ['1M', '3M', '6M', '1Y', '3Y', '5Y', 'ALL'] as const;
type Timeframe = (typeof TIMEFRAMES)[number];

import { apiFetch } from '@/lib/apiClient';
import { useChartPointer } from '@/hooks/useChartPointer';

interface BenchmarkSummary {
  name: string;
  ticker: string;
  changePercent: number;
  alpha: number;
}

interface InvestmentGraphWidgetProps {
  accounts?: any[];
  onOpenPlaid?: () => void;
}

export const InvestmentGraphWidget: React.FC<InvestmentGraphWidgetProps> = ({
  accounts,
  onOpenPlaid,
}) => {
  const [selectedTimeframe, setSelectedTimeframe] = useState<Timeframe>('1Y');
  const [portfolioData, setPortfolioData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Benchmark toggle states
  const [showSp500, setShowSp500] = useState<boolean>(true);
  const [showUsStocks, setShowUsStocks] = useState<boolean>(true);
  const [showUsBonds, setShowUsBonds] = useState<boolean>(true);

  const [hoveredPoint, setHoveredPoint] = useState<{
    date: string;
    value: number;
    percent: number;
    sp500Percent: number | null;
    usStocksPercent: number | null;
    usBondsPercent: number | null;
    x: number;
    y: number;
  } | null>(null);

  // Check user's live tracked investment accounts
  const investAccounts = useMemo(() => {
    if (!accounts) return null;
    return accounts.filter((a: any) => a.type === 'investment' && !a.isHidden);
  }, [accounts]);

  const liveInvestmentTotal = useMemo(() => {
    if (!investAccounts) return null;
    return investAccounts.reduce(
      (sum: number, a: any) => sum + (Number(a.currentBalance) || 0),
      0,
    );
  }, [investAccounts]);

  const fetchPortfolio = useCallback(async (tf: Timeframe) => {
    if (investAccounts !== null && investAccounts.length === 0) {
      setPortfolioData({
        timeframe: tf,
        currentValue: 0,
        startingValue: 0,
        changeAmount: 0,
        changePercent: 0,
        hasInvestments: false,
        history: [],
      });
      setIsLoading(false);
      return;
    }

    try {
      setIsLoading(true);
      const data = await apiFetch<any>(`/stocks/portfolio?timeframe=${tf}`);
      setPortfolioData(data);
    } catch (err) {
      console.warn('Failed to load portfolio history:', err);
    } finally {
      setIsLoading(false);
    }
  }, [investAccounts]);

  useEffect(() => {
    fetchPortfolio(selectedTimeframe);
  }, [selectedTimeframe, fetchPortfolio]);

  const history = portfolioData?.history || [];
  const currentValue =
    liveInvestmentTotal !== null && liveInvestmentTotal > 0
      ? liveInvestmentTotal
      : portfolioData?.currentValue || 0;
  const changeAmount = portfolioData?.changeAmount || 0;
  const changePercent = portfolioData?.changePercent || 0;
  const isPositive = changePercent >= 0;
  const activeTimeframe = (portfolioData?.timeframe as Timeframe) || selectedTimeframe;
  const hasInvestments =
    (investAccounts !== null ? investAccounts.length > 0 : portfolioData?.hasInvestments) &&
    currentValue > 0;

  const benchmarks: {
    sp500: BenchmarkSummary | null;
    usStocks: BenchmarkSummary | null;
    usBonds: BenchmarkSummary | null;
  } = {
    sp500: portfolioData?.benchmarks?.sp500 ?? null,
    usStocks: portfolioData?.benchmarks?.usStocks ?? null,
    usBonds: portfolioData?.benchmarks?.usBonds ?? null,
  };
  const hasAnyBenchmark = Boolean(
    benchmarks.sp500 || benchmarks.usStocks || benchmarks.usBonds,
  );

  // Calculate SVG curve paths based on Growth Percentage (%) across active lines
  const svgGeometry = useMemo(() => {
    if (!history || history.length < 2) return null;

    const toNullableNumber = (value: unknown): number | null =>
      typeof value === 'number' && Number.isFinite(value) ? value : null;

    const portfolioValues = history.map((p: any) => Number(p.percent) || 0);
    const sp500Values: Array<number | null> = history.map((p: any) =>
      toNullableNumber(p.sp500Percent),
    );
    const usStocksValues: Array<number | null> = history.map((p: any) =>
      toNullableNumber(p.usStocksPercent),
    );
    const usBondsValues: Array<number | null> = history.map((p: any) =>
      toNullableNumber(p.usBondsPercent),
    );

    const allActiveValues = [...portfolioValues];
    if (showSp500) {
      for (const v of sp500Values) if (v !== null) allActiveValues.push(v);
    }
    if (showUsStocks) {
      for (const v of usStocksValues) if (v !== null) allActiveValues.push(v);
    }
    if (showUsBonds) {
      for (const v of usBondsValues) if (v !== null) allActiveValues.push(v);
    }

    const rawMin = Math.min(...allActiveValues);
    const rawMax = Math.max(...allActiveValues);
    const minVal = Math.min(0, rawMin);
    const maxVal = Math.max(5, rawMax);
    const valRange = maxVal - minVal || 1;

    const width = 800;
    const height = 200;
    const padding = 20;
    const zeroY =
      height - padding - ((0 - minVal) / valRange) * (height - padding * 2);

    const xForIndex = (idx: number) =>
      (idx / (history.length - 1)) * (width - padding * 2) + padding;
    const yForPercent = (pct: number) =>
      height - padding - ((pct - minVal) / valRange) * (height - padding * 2);

    const coords = history.map((p: any, idx: number) => {
      const x = xForIndex(idx);
      const pct = portfolioValues[idx];
      const y = yForPercent(pct);

      let formattedDate = p.timestamp;
      try {
        const d = new Date(
          p.timestamp.includes('T') ? p.timestamp : `${p.timestamp}T12:00:00`,
        );
        formattedDate = d.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
      } catch {
        // fallback
      }

      return {
        x,
        y,
        date: formattedDate,
        rawDate: p.timestamp,
        percent: pct,
        sp500Percent: sp500Values[idx],
        usStocksPercent: usStocksValues[idx],
        usBondsPercent: usBondsValues[idx],
        value: p.value,
      };
    });

    const buildPath = (pts: Array<{ x: number; y: number }>) =>
      pts
        .map(
          (c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`,
        )
        .join(' ');

    const buildNullableSeriesPath = (values: Array<number | null>): string | null => {
      const segments: string[] = [];
      let validCount = 0;
      let inSegment = false;
      values.forEach((pct, idx) => {
        if (pct === null) {
          inSegment = false;
          return;
        }
        validCount++;
        const cmd = inSegment ? 'L' : 'M';
        segments.push(`${cmd} ${xForIndex(idx).toFixed(1)} ${yForPercent(pct).toFixed(1)}`);
        inSegment = true;
      });
      return validCount >= 2 ? segments.join(' ') : null;
    };

    const linePath = buildPath(coords);
    const sp500LinePath = buildNullableSeriesPath(sp500Values);
    const usStocksLinePath = buildNullableSeriesPath(usStocksValues);
    const usBondsLinePath = buildNullableSeriesPath(usBondsValues);

    const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${height} L ${
      coords[0].x.toFixed(1)
    } ${height} Z`;

    return {
      linePath,
      areaPath,
      sp500LinePath,
      usStocksLinePath,
      usBondsLinePath,
      coords,
      width,
      height,
      zeroY,
      minVal,
      maxVal,
    };
  }, [history, showSp500, showUsStocks, showUsBonds]);

  const handleChartIndexChange = useCallback(
    (idx: number | null) => {
      if (idx === null || !svgGeometry) {
        setHoveredPoint(null);
        return;
      }
      setHoveredPoint(svgGeometry.coords[idx] ?? null);
    },
    [svgGeometry],
  );

  const { pointerHandlers, touchStyle } = useChartPointer({
    pointCount: svgGeometry?.coords.length ?? 0,
    onIndexChange: handleChartIndexChange,
  });

  return (
    <div className="glass-panel glass-panel-hover rounded-2xl p-4 sm:p-6 flex flex-col justify-between relative overflow-visible hover:z-20 min-w-0 max-w-full">
      {/* Top Header & Metrics */}
      <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4 mb-3 min-w-0">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-400 mb-1">
            <TrendingUp className="w-4 h-4 text-emerald-500 dark:text-emerald-400 shrink-0" />
            <span className="truncate">Portfolio Growth Rate vs Benchmarks</span>
          </div>

          <div className="flex flex-wrap items-baseline gap-2 sm:gap-3">
            <div
              className={`text-3xl sm:text-4xl font-extrabold tracking-tight shrink-0 ${
                isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {isPositive ? '+' : ''}
              {changePercent.toFixed(2)}%
            </div>

            {hasInvestments && (
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full font-medium">
                  <span className="text-slate-500">Period:</span>
                  <span>{activeTimeframe}</span>
                </div>

                {portfolioData?.totalUnrealizedGainPercent != null && (
                  <div
                    className={`flex items-center gap-1.5 text-[11px] sm:text-xs px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full font-bold border ${
                      portfolioData.totalUnrealizedGainPercent >= 0
                        ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                        : 'text-rose-600 dark:text-rose-400 bg-rose-500/10 border-rose-500/20'
                    }`}
                  >
                    <span>
                      All-Time:{' '}
                      {portfolioData.totalUnrealizedGainPercent >= 0 ? '+' : ''}
                      {portfolioData.totalUnrealizedGainPercent}%
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="text-xs text-slate-500 font-medium mt-1">
            {hasInvestments
              ? activeTimeframe === 'ALL' && portfolioData?.earliestHistoryDate
                ? `Cumulative growth since ${new Date(
                    portfolioData.earliestHistoryDate + 'T12:00:00',
                  ).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}`
                : `Normalized cumulative growth from 0.0% (${activeTimeframe})`
              : 'No investment accounts currently connected'}
          </div>
        </div>

        {/* Timeframe Controls */}
        <div className="flex flex-wrap items-center bg-slate-200/80 dark:bg-slate-900/90 p-1 rounded-xl border border-slate-300/80 dark:border-slate-800 self-start sm:self-auto gap-0.5">
          {(portfolioData?.availableTimeframes || ['1M', '3M', '6M', '1Y', 'ALL']).map(
            (tf: string) => (
              <button
                key={tf}
                type="button"
                onClick={() => setSelectedTimeframe(tf as Timeframe)}
                className={`px-2 sm:px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  activeTimeframe === tf
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tf}
              </button>
            ),
          )}
        </div>
      </div>

      {/* Benchmark Series Toggle Bar */}
      {hasInvestments && (
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 my-2 min-w-0">
          <span className="text-[11px] text-slate-500 font-medium mr-1">Compare:</span>

          {/* Portfolio Pill (Always Active) */}
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>Portfolio ({changePercent >= 0 ? '+' : ''}{changePercent.toFixed(2)}%)</span>
          </div>

          {/* S&P 500 Toggle */}
          {benchmarks.sp500 && (
            <button
              type="button"
              aria-pressed={showSp500}
              onClick={() => setShowSp500(!showSp500)}
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg text-xs font-semibold transition-all border cursor-pointer ${
                showSp500
                  ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30 shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-900/60 text-slate-600 dark:text-slate-500 border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-slate-300'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${showSp500 ? 'bg-sky-500' : 'bg-slate-400 dark:bg-slate-600'}`} />
              <span>S&P 500 ({benchmarks.sp500.changePercent >= 0 ? '+' : ''}{benchmarks.sp500.changePercent.toFixed(2)}%)</span>
            </button>
          )}

          {/* US Stocks Toggle */}
          {benchmarks.usStocks && (
            <button
              type="button"
              aria-pressed={showUsStocks}
              onClick={() => setShowUsStocks(!showUsStocks)}
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg text-xs font-semibold transition-all border cursor-pointer ${
                showUsStocks
                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-900/60 text-slate-600 dark:text-slate-500 border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-slate-300'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${showUsStocks ? 'bg-amber-500' : 'bg-slate-400 dark:bg-slate-600'}`} />
              <span>US Stocks ({benchmarks.usStocks.changePercent >= 0 ? '+' : ''}{benchmarks.usStocks.changePercent.toFixed(2)}%)</span>
            </button>
          )}

          {/* US Bonds Toggle */}
          {benchmarks.usBonds && (
            <button
              type="button"
              aria-pressed={showUsBonds}
              onClick={() => setShowUsBonds(!showUsBonds)}
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg text-xs font-semibold transition-all border cursor-pointer ${
                showUsBonds
                  ? 'bg-violet-500/15 text-violet-600 dark:text-violet-400 border-violet-500/30 shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-900/60 text-slate-600 dark:text-slate-500 border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-slate-300'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${showUsBonds ? 'bg-violet-500' : 'bg-slate-400 dark:bg-slate-600'}`} />
              <span>US Bonds ({benchmarks.usBonds.changePercent >= 0 ? '+' : ''}{benchmarks.usBonds.changePercent.toFixed(2)}%)</span>
            </button>
          )}
        </div>
      )}

      {/* Main Chart Area */}
      <div className="relative w-full h-48 mt-1 overflow-visible rounded-xl">
        {isLoading ? (
          <div className="w-full h-full flex items-center justify-center">
            <Loader2 className="w-6 h-6 text-indigo-400 animate-spin" />
          </div>
        ) : !hasInvestments ? (
          <div className="w-full h-full flex flex-col items-center justify-center text-center p-4 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/60 dark:bg-slate-950/30">
            <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-500 mb-2">
              <Landmark className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
            </div>
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              No Investment Accounts Linked
            </div>
            <p className="text-[11px] text-slate-500 max-w-xs mt-0.5">
              Connect a Fidelity, Schwab, or Vanguard account via Plaid to see your live portfolio growth.
            </p>
          </div>
        ) : !svgGeometry ? (
          <div className="w-full h-full flex flex-col items-center justify-center text-center p-4 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/60 dark:bg-slate-950/30">
            <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-500 mb-2">
              <TrendingUp className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
            </div>
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Building Portfolio History
            </div>
            <p className="text-[11px] text-slate-500 max-w-xs mt-0.5">
              Daily portfolio snapshots are being recorded. Check back once multiple days of data are available.
            </p>
          </div>
        ) : (
          <>
            <svg
              viewBox={`0 0 ${svgGeometry.width} ${svgGeometry.height}`}
              className="w-full h-full overflow-visible"
              preserveAspectRatio="none"
              style={touchStyle}
              {...pointerHandlers}
            >
              <defs>
                <linearGradient id="invGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={isPositive ? '#10b981' : '#f43f5e'}
                    stopOpacity="0.22"
                  />
                  <stop
                    offset="100%"
                    stopColor={isPositive ? '#10b981' : '#f43f5e'}
                    stopOpacity="0.0"
                  />
                </linearGradient>
              </defs>

              {/* Zero-baseline dashed guide */}
              <line
                x1={svgGeometry.coords[0].x}
                y1={svgGeometry.zeroY}
                x2={svgGeometry.coords[svgGeometry.coords.length - 1].x}
                y2={svgGeometry.zeroY}
                stroke="#334155"
                strokeDasharray="4 4"
                strokeWidth="1"
              />

              {/* Baseline 0% text */}
              <text
                x={svgGeometry.coords[0].x + 4}
                y={svgGeometry.zeroY - 4}
                fill="#64748b"
                fontSize="10"
                fontFamily="monospace"
              >
                0.0%
              </text>

              {/* Area fill for Portfolio */}
              <path d={svgGeometry.areaPath} fill="url(#invGradient)" />

              {/* Benchmark: S&P 500 dashed line */}
              {showSp500 && svgGeometry.sp500LinePath && (
                <path
                  d={svgGeometry.sp500LinePath}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="1.8"
                  strokeDasharray="4 3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="transition-opacity duration-300"
                />
              )}

              {/* Benchmark: US Total Stocks dashed line */}
              {showUsStocks && svgGeometry.usStocksLinePath && (
                <path
                  d={svgGeometry.usStocksLinePath}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth="1.8"
                  strokeDasharray="5 4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="transition-opacity duration-300"
                />
              )}

              {/* Benchmark: US Bonds dashed line */}
              {showUsBonds && svgGeometry.usBondsLinePath && (
                <path
                  d={svgGeometry.usBondsLinePath}
                  fill="none"
                  stroke="#a855f7"
                  strokeWidth="1.8"
                  strokeDasharray="3 3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="transition-opacity duration-300"
                />
              )}

              {/* Portfolio Primary Stroke line */}
              <path
                d={svgGeometry.linePath}
                fill="none"
                stroke={isPositive ? '#10b981' : '#f43f5e'}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Interactive Hover Point Zones */}
              {svgGeometry.coords.map((pt: any, i: number) => (
                <circle
                  key={i}
                  cx={pt.x}
                  cy={pt.y}
                  r="6"
                  className="fill-transparent hover:fill-emerald-400/40 cursor-pointer transition-all"
                  onMouseEnter={() => setHoveredPoint(pt)}
                />
              ))}

              {/* Active Hover Dot for Portfolio */}
              {hoveredPoint && (
                <circle
                  cx={hoveredPoint.x}
                  cy={hoveredPoint.y}
                  r="5"
                  className={`${
                    isPositive ? 'fill-emerald-300' : 'fill-rose-300'
                  } stroke-2 stroke-slate-950`}
                />
              )}
            </svg>

            {/* Multi-Series Hover Tooltip */}
            {hoveredPoint && (
              <div
                className={`absolute pointer-events-none -translate-x-1/2 ${
                  hoveredPoint.y / svgGeometry.height < 0.45
                    ? 'translate-y-3'
                    : '-translate-y-full -mt-3'
                } bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 rounded-xl shadow-lg z-30 min-w-[160px] max-w-[220px]`}
                style={{
                  left: `${Math.min(82, Math.max(18, (hoveredPoint.x / svgGeometry.width) * 100))}%`,
                  top: `${(hoveredPoint.y / svgGeometry.height) * 100}%`,
                }}
              >
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-medium mb-1.5 border-b border-slate-200 dark:border-slate-800 pb-1">
                  {hoveredPoint.date}
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                      Portfolio:
                    </span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-300">
                      {hoveredPoint.percent >= 0 ? '+' : ''}{hoveredPoint.percent.toFixed(2)}%
                    </span>
                  </div>

                  {showSp500 && hoveredPoint.sp500Percent != null && (
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="flex items-center gap-1.5 text-sky-600 dark:text-sky-400 font-medium">
                        <span className="w-1.5 h-1.5 rounded-full bg-sky-500 dark:bg-sky-400" />
                        S&P 500:
                      </span>
                      <span className="font-bold text-sky-700 dark:text-sky-300">
                        {hoveredPoint.sp500Percent >= 0 ? '+' : ''}{hoveredPoint.sp500Percent.toFixed(2)}%
                      </span>
                    </div>
                  )}

                  {showUsStocks && hoveredPoint.usStocksPercent != null && (
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-medium">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 dark:bg-amber-400" />
                        US Stocks:
                      </span>
                      <span className="font-bold text-amber-700 dark:text-amber-300">
                        {hoveredPoint.usStocksPercent >= 0 ? '+' : ''}{hoveredPoint.usStocksPercent.toFixed(2)}%
                      </span>
                    </div>
                  )}

                  {showUsBonds && hoveredPoint.usBondsPercent != null && (
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="flex items-center gap-1.5 text-violet-600 dark:text-violet-400 font-medium">
                        <span className="w-1.5 h-1.5 rounded-full bg-violet-500 dark:bg-violet-400" />
                        US Bonds:
                      </span>
                      <span className="font-bold text-violet-700 dark:text-violet-300">
                        {hoveredPoint.usBondsPercent >= 0 ? '+' : ''}{hoveredPoint.usBondsPercent.toFixed(2)}%
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Benchmark Comparison Stats Cards */}
      {hasInvestments && (
        <div className="mt-4 pt-4 border-t border-slate-200/80 dark:border-slate-800/80">
          {hasAnyBenchmark ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {benchmarks.sp500 && (
                <button
                  type="button"
                  aria-pressed={showSp500}
                  onClick={() => setShowSp500(!showSp500)}
                  className={`w-full text-left p-3 rounded-xl border cursor-pointer transition-all ${
                    showSp500
                      ? 'bg-sky-50 dark:bg-sky-950/20 border-sky-300 dark:border-sky-500/30 hover:border-sky-400 dark:hover:border-sky-500/50'
                      : 'bg-slate-100/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800/60 opacity-60 hover:opacity-100'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-sky-600 dark:text-sky-400 flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${showSp500 ? 'bg-sky-500' : 'bg-slate-400 dark:bg-slate-600'}`} />
                      S&P 500 ({benchmarks.sp500.ticker})
                    </span>
                    <span className="text-xs font-bold text-sky-700 dark:text-sky-300">
                      {benchmarks.sp500.changePercent >= 0 ? '+' : ''}{benchmarks.sp500.changePercent.toFixed(2)}%
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center justify-between">
                    <span>vs Portfolio:</span>
                    <span className={benchmarks.sp500.alpha >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
                      {benchmarks.sp500.alpha >= 0 ? `+${benchmarks.sp500.alpha.toFixed(2)}% alpha` : `${benchmarks.sp500.alpha.toFixed(2)}%`}
                    </span>
                  </div>
                </button>
              )}

              {benchmarks.usStocks && (
                <button
                  type="button"
                  aria-pressed={showUsStocks}
                  onClick={() => setShowUsStocks(!showUsStocks)}
                  className={`w-full text-left p-3 rounded-xl border cursor-pointer transition-all ${
                    showUsStocks
                      ? 'bg-amber-50 dark:bg-amber-950/20 border-amber-300 dark:border-amber-500/30 hover:border-amber-400 dark:hover:border-amber-500/50'
                      : 'bg-slate-100/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800/60 opacity-60 hover:opacity-100'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${showUsStocks ? 'bg-amber-500' : 'bg-slate-400 dark:bg-slate-600'}`} />
                      US Stocks ({benchmarks.usStocks.ticker})
                    </span>
                    <span className="text-xs font-bold text-amber-700 dark:text-amber-300">
                      {benchmarks.usStocks.changePercent >= 0 ? '+' : ''}{benchmarks.usStocks.changePercent.toFixed(2)}%
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center justify-between">
                    <span>vs Portfolio:</span>
                    <span className={benchmarks.usStocks.alpha >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
                      {benchmarks.usStocks.alpha >= 0 ? `+${benchmarks.usStocks.alpha.toFixed(2)}% alpha` : `${benchmarks.usStocks.alpha.toFixed(2)}%`}
                    </span>
                  </div>
                </button>
              )}

              {benchmarks.usBonds && (
                <button
                  type="button"
                  aria-pressed={showUsBonds}
                  onClick={() => setShowUsBonds(!showUsBonds)}
                  className={`w-full text-left p-3 rounded-xl border cursor-pointer transition-all ${
                    showUsBonds
                      ? 'bg-violet-50 dark:bg-violet-950/20 border-violet-300 dark:border-violet-500/30 hover:border-violet-400 dark:hover:border-violet-500/50'
                      : 'bg-slate-100/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800/60 opacity-60 hover:opacity-100'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-violet-600 dark:text-violet-400 flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${showUsBonds ? 'bg-violet-500' : 'bg-slate-400 dark:bg-slate-600'}`} />
                      US Bonds ({benchmarks.usBonds.ticker})
                    </span>
                    <span className="text-xs font-bold text-violet-700 dark:text-violet-300">
                      {benchmarks.usBonds.changePercent >= 0 ? '+' : ''}{benchmarks.usBonds.changePercent.toFixed(2)}%
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center justify-between">
                    <span>vs Portfolio:</span>
                    <span className={benchmarks.usBonds.alpha >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
                      {benchmarks.usBonds.alpha >= 0 ? `+${benchmarks.usBonds.alpha.toFixed(2)}% alpha` : `${benchmarks.usBonds.alpha.toFixed(2)}%`}
                    </span>
                  </div>
                </button>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Market benchmarks (S&amp;P 500, US Stocks, US Bonds) require{' '}
              <code className="font-mono text-[11px]">POLYGON_API_KEY</code>.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
