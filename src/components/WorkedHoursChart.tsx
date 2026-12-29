import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { RollingNumber } from './RollingNumber';
import type { StudySession } from '../types/lockin';
import { SUBJECT_LIST } from '../data/syllabus';
import {
  buildMonthlyAnalytics,
  canNavigateNextMonth,
  computeDailyStudyBreakdown,
  computeWorkedHoursTooltipPlacement,
  formatMonthlyDayReadout,
  formatMonthlyHoursValue,
  formatTooltipDuration,
  formatWeekdayShortDateLabel,
  getColomboCurrentYearMonth,
  shiftYearMonth,
  type MonthlyDayDatum,
  type YearMonth,
} from '../lib/monthlyAnalytics';
import { getSessionColomboDateKey } from '../lib/studySessionsLog';
import { formatMinutesHuman, getColomboDateKey } from '../lib/time';
import { getSubjectColorClasses } from '../theme/subjectColors';

interface WorkedHoursChartProps {
  sessions: readonly StudySession[];
  selectedMonth?: YearMonth;
  onSelectMonth?: (next: YearMonth) => void;
}

export function WorkedHoursChart({
  sessions,
  selectedMonth: controlledMonth,
  onSelectMonth,
}: WorkedHoursChartProps) {
  const [todayDateKey, setTodayDateKey] = useState<string>(() => getColomboDateKey());
  const currentMonth = useMemo(() => {
    const [y, m] = todayDateKey.split('-').map(Number);
    return Number.isInteger(y) && Number.isInteger(m)
      ? { year: y, month: m }
      : getColomboCurrentYearMonth();
  }, [todayDateKey]);
  const [internalMonth, setInternalMonth] = useState<YearMonth>(currentMonth);
  const [hoveredDateKey, setHoveredDateKey] = useState<string | null>(null);
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const plotContainerRef = useRef<HTMLDivElement | null>(null);

  // Keep Asia/Colombo "today" anchored cleanly across midnight boundaries
  useEffect(() => {
    const syncToday = () => {
      const nextKey = getColomboDateKey();
      setTodayDateKey((prev) => (prev === nextKey ? prev : nextKey));
    };
    const intervalId = window.setInterval(syncToday, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncToday();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // Tapping outside the scatter plot cleanly closes any pinned mobile tooltip
  useEffect(() => {
    if (!selectedDateKey) return;
    const handlePointerDownOutside = (e: PointerEvent) => {
      if (plotContainerRef.current && !plotContainerRef.current.contains(e.target as Node)) {
        setSelectedDateKey(null);
      }
    };
    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDownOutside);
    };
  }, [selectedDateKey]);

  const activeMonth = controlledMonth ?? internalMonth;
  const canGoNext = canNavigateNextMonth(activeMonth, currentMonth);

  const handleChangeMonth = (delta: -1 | 1) => {
    if (delta === 1 && !canGoNext) return;
    const next = shiftYearMonth(activeMonth, delta);
    setHoveredDateKey(null);
    setSelectedDateKey(null);
    if (onSelectMonth) {
      onSelectMonth(next);
    } else {
      setInternalMonth(next);
    }
  };

  const summary = useMemo(
    () => buildMonthlyAnalytics(sessions, activeMonth, todayDateKey),
    [sessions, activeMonth, todayDateKey],
  );

  const todayBreakdown = useMemo(
    () => computeDailyStudyBreakdown(sessions, todayDateKey),
    [sessions, todayDateKey],
  );

  const activeDateKey = hoveredDateKey ?? selectedDateKey;
  const activeDatum: MonthlyDayDatum | null = useMemo(() => {
    if (!activeDateKey) return null;
    return summary.days.find((d) => d.dateKey === activeDateKey) ?? null;
  }, [activeDateKey, summary.days]);

  // Connected scatter plot coordinate geometry (balanced aspect ratio for crisp labels on mobile & desktop)
  const chartW = 460;
  const chartH = 210;
  const padLeft = 32;
  const padRight = 12;
  const padTop = 16;
  const padBottom = 26;
  const usableW = chartW - padLeft - padRight;
  const usableH = chartH - padTop - padBottom;

  const points = useMemo(() => {
    const count = summary.days.length;
    return summary.days.map((datum, idx) => {
      const x = count <= 1 ? padLeft + usableW / 2 : padLeft + (idx / (count - 1)) * usableW;
      const clampedHours = Math.min(summary.yAxisMaxHours, Math.max(0, datum.totalHours));
      const y = padTop + usableH - (clampedHours / summary.yAxisMaxHours) * usableH;
      return { x, y, datum };
    });
  }, [summary.days, summary.yAxisMaxHours, usableW, usableH]);

  // Split connecting polyline into observed days (up to today / last logged day) and quiet future baseline
  const { solidLinePoints, futureLinePoints } = useMemo(() => {
    if (points.length === 0) {
      return { solidLinePoints: '', futureLinePoints: '' };
    }
    let lastSolidIdx = points.length - 1;
    const firstFutureIdx = points.findIndex((p) => p.datum.isFuture);
    if (firstFutureIdx !== -1) {
      lastSolidIdx = Math.max(0, firstFutureIdx - 1);
    }

    const solidPts = points.slice(0, lastSolidIdx + 1);
    const solidStr = solidPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

    if (firstFutureIdx !== -1 && lastSolidIdx < points.length - 1) {
      const futurePts = points.slice(lastSolidIdx);
      const futureStr = futurePts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      return { solidLinePoints: solidStr, futureLinePoints: futureStr };
    }

    return { solidLinePoints: solidStr, futureLinePoints: '' };
  }, [points]);

  const xTickSet = useMemo(() => new Set(summary.xAxisTickDays), [summary.xAxisTickDays]);
  const monthlyHoursValue = formatMonthlyHoursValue(summary.totalMinutes);

  // Header readout: Hero = today (or currently hovered/selected day), inline = selected month total
  const heroMinutes = activeDatum ? activeDatum.totalMinutes : todayBreakdown.totalMinutes;
  const heroHoursValue = formatMonthlyHoursValue(heroMinutes);
  const heroDayLabel = activeDatum
    ? activeDatum.isToday
      ? 'today'
      : activeDatum.shortLabel
    : 'today';

  const activePoint = useMemo(() => {
    if (!activeDatum) return null;
    return points.find((p) => p.datum.dateKey === activeDatum.dateKey) ?? null;
  }, [activeDatum, points]);

  const tooltipPlacement = useMemo(() => {
    if (!activePoint) return null;
    return computeWorkedHoursTooltipPlacement(activePoint.x / chartW, activePoint.y / chartH);
  }, [activePoint]);

  // Bottom monthly BIO/CHEM/PHYS progress bars remain anchored to the displayed month
  const subjectBreakdown = useMemo(() => {
    const monthPrefix = `${activeMonth.year}-${String(activeMonth.month).padStart(2, '0')}`;
    const minutesBySubject: Record<'biology' | 'chemistry' | 'physics', number> = {
      biology: 0,
      chemistry: 0,
      physics: 0,
    };
    for (const s of sessions) {
      const dk = getSessionColomboDateKey(s);
      if (!dk.startsWith(`${monthPrefix}-`)) continue;
      if (s.subject in minutesBySubject) {
        minutesBySubject[s.subject] += Math.max(0, s.durationSeconds) / 60;
      }
    }
    const total =
      minutesBySubject.biology + minutesBySubject.chemistry + minutesBySubject.physics;
    return { minutesBySubject, total };
  }, [activeMonth.month, activeMonth.year, sessions]);

  return (
    <section
      aria-label="Monthly Worked Hours"
      data-testid="worked-hours-card"
      className="obsidian-glass flex h-full flex-col justify-between rounded-[24px] p-5 sm:p-6"
    >
      {/* Top group: Header (Hero = Day, Inline = Month) + Month Switcher */}
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium tracking-[0.04em] text-[#A1A1AA]">Worked Hours</p>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <div className="flex items-baseline gap-1">
                <RollingNumber
                  value={heroHoursValue}
                  className="text-3xl font-bold tracking-tight text-white tabular-nums"
                  ariaLabel={`${heroHoursValue} hours worked ${heroDayLabel}`}
                />
                <span className="text-lg font-semibold tracking-tight text-[#A1A1AA]">h</span>
              </div>
              <span
                data-testid="worked-hours-inline-month"
                className="text-xs text-[#A1A1AA] tabular-nums"
              >
                {heroDayLabel}
                <span className="mx-1 text-[#52525B]" aria-hidden="true">
                  ·
                </span>
                {monthlyHoursValue}h month
              </span>
            </div>
          </div>

          <div
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] px-1 py-1"
            role="group"
            aria-label="Worked hours month navigation"
          >
            <button
              type="button"
              data-testid="worked-hours-prev-month"
              onClick={() => handleChangeMonth(-1)}
              aria-label="Previous month"
              className="flex h-6 w-6 items-center justify-center rounded-full text-[#A1A1AA] transition-colors duration-150 hover:bg-white/[0.08] hover:text-white"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span
              data-testid="worked-hours-month-label"
              className="min-w-[104px] px-1 text-center text-xs font-medium text-white tabular-nums"
            >
              {summary.monthLabel}
            </span>
            <button
              type="button"
              data-testid="worked-hours-next-month"
              disabled={!canGoNext}
              onClick={() => handleChangeMonth(1)}
              aria-label="Next month"
              className="flex h-6 w-6 items-center justify-center rounded-full text-[#A1A1AA] transition-colors duration-150 hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-[#A1A1AA]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Pure Monochrome Monthly Connected Scatter Plot + Daily Per-Subject Breakdown Tooltip */}
      <div
        ref={plotContainerRef}
        className="relative mt-4 flex flex-1 items-end w-full"
        onMouseLeave={() => setHoveredDateKey(null)}
      >
        {activeDatum && tooltipPlacement && (
          <div
            role="tooltip"
            data-testid="worked-hours-day-tooltip"
            className={`pointer-events-none absolute z-20 w-[164px] rounded-lg border border-white/15 bg-[#111116] px-3 py-2.5 shadow-[0_12px_32px_rgba(0,0,0,0.65)] ${
              tooltipPlacement.verticalPosition === 'top' ? 'top-1' : 'bottom-8'
            } ${
              tooltipPlacement.horizontalAlign === 'left'
                ? 'left-1'
                : tooltipPlacement.horizontalAlign === 'right'
                  ? 'right-1'
                  : '-translate-x-1/2'
            }`}
            style={
              tooltipPlacement.horizontalAlign === 'center' &&
              tooltipPlacement.leftPercent !== null
                ? { left: `${tooltipPlacement.leftPercent.toFixed(2)}%` }
                : undefined
            }
          >
            <p className="text-[11px] leading-tight text-zinc-400">
              {formatWeekdayShortDateLabel(activeDatum.dateKey)}
            </p>
            <p className="mt-0.5 text-xs font-bold leading-snug text-white tabular-nums">
              Total · {formatTooltipDuration(activeDatum.totalMinutes)}
            </p>
            <div className="mt-2 space-y-1 border-t border-white/[0.08] pt-1.5">
              {SUBJECT_LIST.map((subject) => {
                const colors = getSubjectColorClasses(subject.id);
                const dayMins = activeDatum.bySubject[subject.id] ?? 0;
                return (
                  <div
                    key={subject.id}
                    className="flex items-center justify-between gap-2 text-[11px] tabular-nums"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium tracking-[0.04em] text-zinc-300">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${colors.dot}`}
                        aria-hidden="true"
                      />
                      <span>{colors.shortTag}</span>
                    </span>
                    <span className={dayMins > 0 ? 'font-medium text-white' : 'text-zinc-500'}>
                      {formatTooltipDuration(dayMins)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <svg
          viewBox={`0 0 ${chartW} ${chartH}`}
          data-testid="worked-hours-scatter-svg"
          className="h-auto max-h-[260px] w-full overflow-visible"
          role="img"
          aria-label={`Monthly worked hours connected scatter plot for ${summary.monthLabel}`}
        >
          {/* Subtle horizontal gridlines + quiet Y-axis scale in hours */}
          {summary.yAxisTicksHours.map((tickHour) => {
            const frac = tickHour / summary.yAxisMaxHours;
            const y = padTop + usableH - frac * usableH;
            return (
              <g key={`y-${tickHour}`}>
                <line
                  x1={padLeft}
                  x2={chartW - padRight}
                  y1={y}
                  y2={y}
                  stroke={tickHour === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.07)'}
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="rgba(161,161,170,0.62)"
                  fontSize="11"
                  className="tabular-nums"
                >
                  {tickHour}h
                </text>
              </g>
            );
          })}

          {/* Clean thin monochrome line connecting consecutive days */}
          {futureLinePoints && (
            <polyline
              points={futureLinePoints}
              fill="none"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="1.25"
              strokeDasharray="2 3"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          {solidLinePoints && (
            <polyline
              data-testid="worked-hours-scatter-line"
              points={solidLinePoints}
              fill="none"
              stroke="rgba(255,255,255,0.52)"
              strokeWidth="1.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Subtle vertical hover/selection hairline */}
          {activeDatum && (() => {
            const activePt = points.find((p) => p.datum.dateKey === activeDatum.dateKey);
            if (!activePt) return null;
            return (
              <line
                x1={activePt.x}
                x2={activePt.x}
                y1={padTop}
                y2={padTop + usableH}
                stroke="rgba(255,255,255,0.22)"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
            );
          })()}

          {/* Crisp monochrome circular scatter points + interactive touch/hover columns */}
          {points.map((pt) => {
            const { datum } = pt;
            const isActive = activeDateKey === datum.dateKey;
            const hasHours = datum.totalMinutes > 0;
            const slotW = usableW / Math.max(1, points.length);

            return (
              <g key={datum.dateKey}>
                {/* Subtle monochrome ring highlight for today's date */}
                {datum.isToday && (
                  <circle
                    data-testid="worked-hours-today-ring"
                    cx={pt.x}
                    cy={pt.y}
                    r="6.5"
                    fill="none"
                    stroke="rgba(255,255,255,0.65)"
                    strokeWidth="1.25"
                  />
                )}

                {/* Outer subtle ring when hovered or tapped */}
                {isActive && (
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r="8.5"
                    fill="none"
                    stroke="rgba(255,255,255,0.34)"
                    strokeWidth="1"
                  />
                )}

                {/* Daily circular data point */}
                <circle
                  data-testid={`worked-hours-point-${datum.dateKey}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={isActive ? 4.4 : hasHours ? 3.3 : datum.isFuture ? 1.9 : 2.3}
                  fill={
                    isActive
                      ? '#FFFFFF'
                      : hasHours
                        ? '#FFFFFF'
                        : '#0A0A0C'
                  }
                  stroke={
                    isActive
                      ? '#0A0A0C'
                      : hasHours
                        ? '#0A0A0C'
                        : datum.isFuture
                          ? 'rgba(255,255,255,0.18)'
                          : 'rgba(255,255,255,0.42)'
                  }
                  strokeWidth={isActive ? 1.6 : 1.2}
                />

                {/* Sparse X-axis day labels (1, 5, 10, 15, 20, 25, last day) */}
                {xTickSet.has(datum.day) && (
                  <text
                    x={pt.x}
                    y={chartH - 6}
                    textAnchor={
                      datum.day === 1
                        ? 'start'
                        : datum.day === summary.daysInMonth
                          ? 'end'
                          : 'middle'
                    }
                    fill={
                      datum.isToday
                        ? 'rgba(255,255,255,0.9)'
                        : 'rgba(161,161,170,0.62)'
                    }
                    fontSize="11"
                    className="tabular-nums"
                  >
                    {datum.day}
                  </text>
                )}

                {/* Full-height accessible interactive hit target for hover + mobile tap */}
                <rect
                  x={pt.x - slotW / 2}
                  y={padTop - 8}
                  width={slotW}
                  height={usableH + 22}
                  fill="transparent"
                  role="button"
                  tabIndex={0}
                  aria-label={formatMonthlyDayReadout(datum)}
                  className="cursor-pointer outline-none"
                  onMouseEnter={() => setHoveredDateKey(datum.dateKey)}
                  onFocus={() => setHoveredDateKey(datum.dateKey)}
                  onBlur={() =>
                    setHoveredDateKey((prev) => (prev === datum.dateKey ? null : prev))
                  }
                  onClick={() =>
                    setSelectedDateKey((prev) => (prev === datum.dateKey ? null : datum.dateKey))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedDateKey((prev) =>
                        prev === datum.dateKey ? null : datum.dateKey,
                      );
                    }
                  }}
                />
              </g>
            );
          })}
        </svg>
      </div>

      {/* Compact subject breakdown (dots + tiny bar fills using centralized subject tokens) */}
      <div
        data-testid="worked-hours-subject-breakdown"
        className="mt-3 grid grid-cols-3 gap-2.5 border-t border-white/[0.07] pt-3"
      >
        {SUBJECT_LIST.map((subject) => {
          const mins = subjectBreakdown.minutesBySubject[subject.id];
          const pct =
            subjectBreakdown.total > 0
              ? Math.round((mins / subjectBreakdown.total) * 100)
              : 0;
          const colors = getSubjectColorClasses(subject.id);
          return (
            <div key={subject.id} className="min-w-0">
              <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums">
                <span className="flex items-center gap-1.5 font-semibold tracking-[0.06em] text-[#D4D4D8]">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${colors.dot}`}
                    aria-hidden="true"
                  />
                  <span>{colors.shortTag}</span>
                </span>
                <span className="truncate text-[#A1A1AA]">
                  {mins > 0 ? formatMinutesHuman(mins) : '0m'}
                </span>
              </div>
              <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${colors.bar}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
