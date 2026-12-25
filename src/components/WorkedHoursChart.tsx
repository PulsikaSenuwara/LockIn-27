import { useMemo, useState } from 'react';
import { MonochromeTabs } from './MonochromeTabs';
import { RollingNumber } from './RollingNumber';
import type { StudySession } from '../types/lockin';
import {
  buildDailyWorkedSeries,
  formatHoursDecimal,
  formatMinutesHuman,
} from '../lib/time';

type WindowOption = '7' | '14' | '30';

interface WorkedHoursChartProps {
  sessions: readonly StudySession[];
  onOpenHistory?: () => void;
}

export function WorkedHoursChart({ sessions, onOpenHistory }: WorkedHoursChartProps) {
  const [windowKey, setWindowKey] = useState<WindowOption>('7');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const windowDays = Number(windowKey) as 7 | 14 | 30;

  const series = useMemo(
    () => buildDailyWorkedSeries(sessions, windowDays),
    [sessions, windowDays],
  );

  const totalMinutes = useMemo(
    () => series.reduce((sum, b) => sum + b.totalMinutes, 0),
    [series],
  );

  const maxMinutes = useMemo(() => {
    const peak = Math.max(...series.map((b) => b.totalMinutes), 0);
    return peak > 0 ? Math.max(peak * 1.15, 30) : 60;
  }, [series]);

  const activeBucket = hoveredIdx !== null ? series[hoveredIdx] : null;

  // Smooth SVG path coordinates
  const chartW = 720;
  const chartH = 160;
  const padX = 14;
  const padTop = 16;
  const padBottom = 10;
  const usableW = chartW - padX * 2;
  const usableH = chartH - padTop - padBottom;

  const points = useMemo(() => {
    const count = series.length;
    return series.map((bucket, idx) => {
      const x = count === 1 ? chartW / 2 : padX + (idx / (count - 1)) * usableW;
      const ratio = bucket.totalMinutes / maxMinutes;
      const y = padTop + usableH - ratio * usableH;
      return { x, y, bucket };
    });
  }, [series, maxMinutes, usableW, usableH]);

  const linePath = useMemo(() => {
    if (points.length === 0) return '';
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i += 1) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const cx = (p0.x + p1.x) / 2;
      d += ` C ${cx.toFixed(1)} ${p0.y.toFixed(1)}, ${cx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return d;
  }, [points]);

  const areaPath = useMemo(() => {
    if (!linePath || points.length === 0) return '';
    const last = points[points.length - 1];
    const first = points[0];
    const baseY = padTop + usableH;
    return `${linePath} L ${last.x.toFixed(1)} ${baseY} L ${first.x.toFixed(1)} ${baseY} Z`;
  }, [linePath, points, usableH]);

  return (
    <div className="obsidian-glass flex h-full flex-col justify-between rounded-[24px] p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium tracking-wide text-[#A1A1AA]">Worked Hours</p>
          <div className="mt-1 flex items-baseline gap-2.5">
            <RollingNumber
              value={formatHoursDecimal(totalMinutes)}
              className="text-3xl font-bold tracking-tight text-white"
              ariaLabel={`${formatHoursDecimal(totalMinutes)} hours worked`}
            />
            <span className="text-sm font-medium text-[#A1A1AA]">
              hrs <span className="text-[#52525B]">·</span>{' '}
              <span className="tabular-nums">{formatMinutesHuman(totalMinutes)}</span>
            </span>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {onOpenHistory && (
            <button
              type="button"
              data-testid="worked-hours-history-btn"
              onClick={onOpenHistory}
              className="inline-flex h-8 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] px-3 text-[11px] font-medium text-[#A1A1AA] transition-colors duration-[180ms] hover:border-white/24 hover:bg-white/[0.09] hover:text-white whitespace-nowrap"
            >
              History / Manage
            </button>
          )}
          <MonochromeTabs
            aria-label="Worked hours window"
            value={windowKey}
            onValueChange={(v) => {
              setWindowKey(v as WindowOption);
              setHoveredIdx(null);
            }}
            size="sm"
            options={[
              { value: '7', label: '7D' },
              { value: '14', label: '14D' },
              { value: '30', label: '30D' },
            ]}
          />
        </div>
      </div>

      {/* Tooltip / hover readout strip (fixed height so layout never shifts) */}
      <div className="mt-3 flex h-5 items-center justify-between text-xs text-[#A1A1AA] tabular-nums">
        {activeBucket ? (
          <div className="flex flex-wrap items-center gap-2 text-white">
            <span className="font-semibold">{activeBucket.label}</span>
            <span className="text-[#52525B]" aria-hidden="true">·</span>
            <span>{formatMinutesHuman(activeBucket.totalMinutes)}</span>
            {activeBucket.totalMinutes > 0 && (
              <span className="hidden text-[#A1A1AA] sm:inline">
                (Bio {Math.round(activeBucket.bySubject.biology)}m · Chem{' '}
                {Math.round(activeBucket.bySubject.chemistry)}m · Phys{' '}
                {Math.round(activeBucket.bySubject.physics)}m)
              </span>
            )}
          </div>
        ) : (
          <span>
            {totalMinutes === 0
              ? `No sessions logged in the last ${windowDays} days yet — finish a Study Mode session to populate.`
              : `Hover or focus any day across the last ${windowDays} days for exact minutes.`}
          </span>
        )}
      </div>

      {/* Pure monochrome SVG smooth area + subtle bar columns — ZERO sliders */}
      <div
        className="relative mt-2 w-full"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        <svg
          viewBox={`0 0 ${chartW} ${chartH}`}
          className="h-40 w-full overflow-visible"
          role="img"
          aria-label={`Daily worked hours chart over ${windowDays} days`}
        >
          <defs>
            <linearGradient id="monoAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Subtle horizontal hairline grid with quiet Y-axis labels */}
          {[
            { frac: 0, label: formatMinutesHuman(maxMinutes) },
            { frac: 0.5, label: formatMinutesHuman(maxMinutes / 2) },
            { frac: 1, label: '0m' },
          ].map((tick) => {
            const y = padTop + usableH * tick.frac;
            return (
              <g key={tick.frac}>
                <line
                  x1={padX}
                  x2={chartW - padX}
                  y1={y}
                  y2={y}
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="1"
                />
                <text
                  x={chartW - padX}
                  y={y - 4}
                  textAnchor="end"
                  fill="rgba(161,161,170,0.45)"
                  fontSize="10"
                  className="tabular-nums"
                >
                  {tick.label}
                </text>
              </g>
            );
          })}

          {/* Soft translucent bars under the line for immediate daily legibility */}
          {points.map((pt, idx) => {
            const barW = Math.max(4, Math.min(18, usableW / series.length - 6));
            const barH = Math.max(pt.bucket.totalMinutes > 0 ? 4 : 2, padTop + usableH - pt.y);
            const isHovered = hoveredIdx === idx;
            return (
              <rect
                key={pt.bucket.dateKey}
                x={pt.x - barW / 2}
                y={padTop + usableH - barH}
                width={barW}
                height={barH}
                rx={barW / 2}
                fill={
                  pt.bucket.totalMinutes > 0
                    ? isHovered
                      ? 'rgba(255,255,255,0.42)'
                      : 'rgba(255,255,255,0.14)'
                    : isHovered
                      ? 'rgba(255,255,255,0.16)'
                      : 'rgba(255,255,255,0.05)'
                }
              />
            );
          })}

          {/* Smooth monochrome area & stroke */}
          <path d={areaPath} fill="url(#monoAreaGrad)" />
          <path
            d={linePath}
            fill="none"
            stroke="#FFFFFF"
            strokeOpacity={totalMinutes > 0 ? 0.9 : 0.25}
            strokeWidth="2"
            strokeLinecap="round"
          />

          {/* Interactive hit zones + hover dot */}
          {points.map((pt, idx) => {
            const isHovered = hoveredIdx === idx;
            const slotW = usableW / Math.max(1, series.length);
            return (
              <g key={`hit-${pt.bucket.dateKey}`}>
                {isHovered && (
                  <>
                    <line
                      x1={pt.x}
                      x2={pt.x}
                      y1={padTop}
                      y2={padTop + usableH}
                      stroke="rgba(255,255,255,0.28)"
                      strokeDasharray="3 3"
                      strokeWidth="1"
                    />
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r="4.5"
                      fill="#FFFFFF"
                      stroke="#0A0A0C"
                      strokeWidth="2"
                    />
                  </>
                )}
                <rect
                  x={pt.x - slotW / 2}
                  y={0}
                  width={slotW}
                  height={chartH}
                  fill="transparent"
                  className="cursor-pointer outline-none"
                  tabIndex={0}
                  aria-label={`${pt.bucket.label}: ${formatMinutesHuman(pt.bucket.totalMinutes)}`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onFocus={() => setHoveredIdx(idx)}
                  onBlur={() => setHoveredIdx((prev) => (prev === idx ? null : prev))}
                />
              </g>
            );
          })}
        </svg>

        {/* Sparse X-axis labels */}
        <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-[#52525B] tabular-nums">
          <span>{series[0]?.label}</span>
          <span>{series[Math.floor(series.length / 2)]?.label}</span>
          <span className="text-[#A1A1AA]">Today</span>
        </div>
      </div>
    </div>
  );
}
