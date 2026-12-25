import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  WEEKDAY_LABELS,
  buildMonthlyAnalytics,
  canNavigateNextMonth,
  formatMonthlyDayReadout,
  getColomboCurrentYearMonth,
  shiftYearMonth,
  type MonthlyDayDatum,
  type MonthlyIntensityLevel,
  type YearMonth,
} from '../lib/monthlyAnalytics';
import { formatMinutesHuman } from '../lib/time';
import type { StudySession } from '../types/lockin';

interface ConsistencyHeatmapCardProps {
  sessions: readonly StudySession[];
  selectedMonth?: YearMonth;
  onSelectMonth?: (next: YearMonth) => void;
}

const TILE_LEVEL_CLASSES: Record<MonthlyIntensityLevel, string> = {
  0: 'bg-white/[0.03] border-white/[0.08] text-[#71717A] hover:border-white/25 hover:text-[#D4D4D8]',
  1: 'bg-white/[0.15] border-white/[0.22] text-[#E4E4E7] hover:border-white/40',
  2: 'bg-white/[0.34] border-white/[0.42] text-white font-medium hover:border-white/65',
  3: 'bg-white/[0.66] border-white/[0.72] text-[#0A0A0C] font-semibold hover:border-white',
  4: 'bg-white border-white text-[#0A0A0C] font-bold',
};

const LEGEND_SWATCH_CLASSES: Record<MonthlyIntensityLevel, string> = {
  0: 'bg-white/[0.03] border-white/[0.10]',
  1: 'bg-white/[0.15] border-white/[0.22]',
  2: 'bg-white/[0.34] border-white/[0.42]',
  3: 'bg-white/[0.66] border-white/[0.72]',
  4: 'bg-white border-white',
};

export function ConsistencyHeatmapCard({
  sessions,
  selectedMonth: controlledMonth,
  onSelectMonth,
}: ConsistencyHeatmapCardProps) {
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

  return (
    <section
      aria-label="Study Consistency Calendar"
      data-testid="consistency-heatmap-card"
      className="obsidian-glass flex h-full flex-col justify-between rounded-[24px] p-5 sm:p-6"
    >
      {/* Header: Consistency label + Month & Year chevron switcher */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-medium tracking-[0.04em] text-[#A1A1AA]">Consistency</p>
            <p className="mt-1 text-xs text-[#71717A] tabular-nums">
              <span className="font-semibold text-white">{summary.activeDays}</span> active{' '}
              {summary.activeDays === 1 ? 'day' : 'days'}
            </p>
          </div>

          <div
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] px-1 py-1"
            role="group"
            aria-label="Consistency month navigation"
          >
            <button
              type="button"
              data-testid="consistency-prev-month"
              onClick={() => handleChangeMonth(-1)}
              aria-label="Previous month"
              className="flex h-6 w-6 items-center justify-center rounded-full text-[#A1A1AA] transition-colors duration-150 hover:bg-white/[0.08] hover:text-white"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span
              data-testid="consistency-month-label"
              className="min-w-[104px] px-1 text-center text-xs font-medium text-white tabular-nums"
            >
              {summary.monthLabel}
            </span>
            <button
              type="button"
              data-testid="consistency-next-month"
              disabled={!canGoNext}
              onClick={() => handleChangeMonth(1)}
              aria-label="Next month"
              className="flex h-6 w-6 items-center justify-center rounded-full text-[#A1A1AA] transition-colors duration-150 hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-[#A1A1AA]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Compact monochrome readout row (fixed height so layout never shifts) */}
        <div
          data-testid="consistency-day-readout"
          className="mt-3 flex min-h-[20px] items-center text-xs text-[#A1A1AA] tabular-nums"
        >
          {activeDatum ? (
            <span>
              <strong className="font-semibold text-white">{activeDatum.shortLabel}</strong>
              <span className="mx-1.5 text-[#52525B]" aria-hidden="true">
                ·
              </span>
              {activeDatum.totalMinutes > 0
                ? formatMinutesHuman(activeDatum.totalMinutes)
                : 'No sessions logged'}
            </span>
          ) : summary.activeDays === 0 ? (
            <span className="text-[#71717A]">No sessions logged this month</span>
          ) : (
            <span className="text-[#71717A]">Tap or hover a day for details</span>
          )}
        </div>

        {/* 7-column Weekday Header Row (Mon-Sun) */}
        <div
          className="mt-3 grid grid-cols-7 gap-1.5 text-center text-[10px] font-medium tracking-[0.04em] text-[#71717A]"
          aria-hidden="true"
        >
          {WEEKDAY_LABELS.map((dayName) => (
            <span key={dayName}>{dayName}</span>
          ))}
        </div>

        {/* 7-column Calendar Month Grid */}
        <div
          data-testid="consistency-calendar-grid"
          role="grid"
          aria-label={`Study consistency calendar for ${summary.monthLabel}`}
          className="mt-1.5 grid grid-cols-7 gap-1.5"
          onMouseLeave={() => setHoveredDateKey(null)}
        >
          {summary.calendarSlots.map((slot) => {
            if (slot.kind === 'empty') {
              return (
                <div
                  key={slot.key}
                  aria-hidden="true"
                  className="aspect-square w-full rounded-[8px] border border-transparent"
                />
              );
            }

            const { datum } = slot;
            const isSelected = selectedDateKey === datum.dateKey;
            const isHovered = hoveredDateKey === datum.dateKey;

            const baseLevelClass =
              datum.isFuture && datum.level === 0
                ? 'bg-white/[0.015] border-white/[0.05] text-[#52525B] hover:border-white/15'
                : TILE_LEVEL_CLASSES[datum.level];

            const todayRingClass = datum.isToday
              ? 'ring-1 ring-white/80 ring-offset-1 ring-offset-[#0A0A0C]'
              : '';

            const activeFocusClass =
              isSelected || isHovered
                ? 'border-white/70'
                : '';

            return (
              <button
                key={slot.key}
                type="button"
                data-testid={`consistency-day-${datum.dateKey}`}
                data-today={datum.isToday ? 'true' : undefined}
                data-level={datum.level}
                aria-label={formatMonthlyDayReadout(datum)}
                aria-pressed={isSelected}
                onMouseEnter={() => setHoveredDateKey(datum.dateKey)}
                onFocus={() => setHoveredDateKey(datum.dateKey)}
                onBlur={() =>
                  setHoveredDateKey((prev) => (prev === datum.dateKey ? null : prev))
                }
                onClick={() =>
                  setSelectedDateKey((prev) => (prev === datum.dateKey ? null : datum.dateKey))
                }
                className={`flex aspect-square w-full items-center justify-center rounded-[8px] border text-[11px] tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white sm:text-xs ${baseLevelClass} ${todayRingClass} ${activeFocusClass}`}
              >
                {datum.day}
              </button>
            );
          })}
        </div>
      </div>

      {/* Quiet bottom intensity legend */}
      <div className="mt-4 flex items-center justify-between text-[11px] text-[#52525B]">
        <span className="tabular-nums">{formatMinutesHuman(summary.totalMinutes)} total</span>
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span>Less</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              className={`h-2.5 w-2.5 rounded-[3px] border ${LEGEND_SWATCH_CLASSES[lvl]}`}
            />
          ))}
          <span>More</span>
        </div>
      </div>
    </section>
  );
}
