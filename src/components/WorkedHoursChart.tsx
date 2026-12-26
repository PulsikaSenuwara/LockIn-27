import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { RollingNumber } from './RollingNumber';
import type { StudySession } from '../types/lockin';
import { SUBJECT_LIST } from '../data/syllabus';
import {
  buildMonthlyAnalytics,
  canNavigateNextMonth,
  formatMonthlyDayReadout,
  formatMonthlyHoursValue,
  getColomboCurrentYearMonth,
  shiftYearMonth,
  type MonthlyDayDatum,
  type YearMonth,
} from '../lib/monthlyAnalytics';
import { getSessionColomboDateKey } from '../lib/studySessionsLog';
import { formatMinutesHuman } from '../lib/time';
import { getSubjectColorClasses } from '../theme/subjectColors';

interface WorkedHoursChartProps {
  sessions: readonly StudySession[];
  onOpenHistory?: () => void;
  selectedMonth?: YearMonth;
  onSelectMonth?: (next: YearMonth) => void;
}

export function WorkedHoursChart({
  sessions,
  onOpenHistory,
  selectedMonth: controlledMonth,
  onSelectMonth,
}: WorkedHoursChartProps) {
  const currentMonth = useMemo(() => getColomboCurrentYearMonth(), []);
  const [internalMonth, setInternalMonth] = useState<YearMonth>(currentMonth);
  const [hoveredDateKey, setHoveredDateKey] = useState<string | null>(null);
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);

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
    () => buildMonthlyAnalytics(sessions, activeMonth),
    [sessions, activeMonth],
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

  const subjectBreakdown = useMemo(() => {
    const monthPrefix = `${activeMonth.year}-${String(activeMonth.month).padStart(2, '0')}`;
    const minutesBySubject: Record<'biology' | 'chemistry' | 'physics', number> = {
      biology: 0,
      chemistry: 0,
      physics: 0,
    };
    for (const s of sessions) {
      const dk = getSessionColomboDateKey(s);
      if (activeDatum) {
        if (dk !== activeDatum.dateKey) continue;
      } else if (!dk.startsWith(monthPrefix)) {
        continue;
      }
      if (s.subject in minutesBySubject) {
        minutesBySubject[s.subject] += Math.max(0, s.durationSeconds) / 60;
      }
    }
    const total =
      minutesBySubject.biology + minutesBySubject.chemistry + minutesBySubject.physics;
    return { minutesBySubject, total };
  }, [activeDatum, activeMonth.month, activeMonth.year, sessions]);

  return (
    <section
      aria-label="Monthly Worked Hours"
      data-testid="worked-hours-card"
      className="obsidian-glass flex h-full flex-col justify-between rounded-[24px] p-5 sm:p-6"
    >
      {/* Top group: Header + readout kept tight with no floating void */}
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium tracking-[0.04em] text-[#A1A1AA]">Worked Hours</p>
            <div className="mt-1 flex items-baseline gap-1">
              <RollingNumber
                value={monthlyHoursValue}
                className="text-3xl font-bold tracking-tight text-white tabular-nums"
                ariaLabel={`${monthlyHoursValue} hours worked in ${summary.monthLabel}`}
              />
              <span className="text-lg font-semibold tracking-tight text-[#A1A1AA]">h</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
          </div>
        </div>

        {/* Compact hover / tap readout strip (fixed height so layout never shifts) */}
        <div
          data-testid="worked-hours-day-readout"
          className="mt-3 flex min-h-[20px] items-center justify-between text-xs text-[#A1A1AA] tabular-nums"
        >
          {activeDatum ? (
            <div className="flex flex-wrap items-center gap-1.5 text-white">
              <span className="font-semibold">{activeDatum.shortLabel}</span>
              <span className="text-[#52525B]" aria-hidden="true">
                ·
              </span>
              <span>
                {activeDatum.totalMinutes > 0
                  ? formatMinutesHuman(activeDatum.totalMinutes)
                  : 'No sessions logged'}
              </span>
            </div>
          ) : (
            <span className="text-[#71717A]">
              {summary.totalMinutes === 0
                ? 'No sessions logged this month'
                : 'Hover or tap any day for exact hours'}
            </span>
          )}
        </div>
      </div>

      {/* Pure Monochrome Monthly Connected Scatter Plot (NO bars, NO sliders) */}
      <div
        className="relative mt-4 flex flex-1 items-end w-full"
        onMouseLeave={() => setHoveredDateKey(null)}
      >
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
