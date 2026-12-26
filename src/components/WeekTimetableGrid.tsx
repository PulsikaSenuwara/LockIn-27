import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Play, Repeat } from 'lucide-react';
import { getColomboDateKey } from '../lib/time';
import {
  computeDynamicTimetableRange,
  formatBlockTimeRange,
  formatDurationCompact,
  formatHourAxisLabel,
  formatMinutesTo12Hour,
  getColomboCurrentTimeMinutes,
  getOption1BlockTheme,
  getWeekDayColumns,
  layoutTimedBlocksForDay,
  sortDayBlocks,
  type PositionedTimelineBlock,
} from '../lib/weekPlanner';
import type { WeeklyPlanBlock } from '../types/lockin';

export type WeekTimetableMode = 'compact' | 'full';

interface WeekTimetableGridProps {
  mode: WeekTimetableMode;
  weekStart: string;
  blocks: readonly WeeklyPlanBlock[];
  onSelectBlock: (block: WeeklyPlanBlock, sourceEl: Element | null) => void;
  onStartBlock?: (block: WeeklyPlanBlock, sourceEl: Element | null) => void;
  onToggleComplete?: (block: WeeklyPlanBlock) => void;
  onEmptySlotClick?: (dayOfWeek: number, startTime: string) => void;
}

const COMPACT_BAND_PX = 76; // Roomy 2-hour bands (76px per 2h = 38px/hr) inside capped scrollable viewport
const FULL_HOUR_PX = 60; // 17 hourly rows (6 AM – 11 PM) => 1020px total body height
const COMPACT_AXIS_W = 52;
const FULL_AXIS_W = 64;

export function WeekTimetableGrid({
  mode,
  weekStart,
  blocks,
  onSelectBlock,
  onStartBlock,
  onToggleComplete,
  onEmptySlotClick,
}: WeekTimetableGridProps) {
  const isCompact = mode === 'compact';
  const todayDateKey = getColomboDateKey();
  const [nowMinutes, setNowMinutes] = useState<number>(() => getColomboCurrentTimeMinutes());
  const [unscheduledCollapsed, setUnscheduledCollapsed] = useState<boolean>(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const todayHeaderRef = useRef<HTMLDivElement | null>(null);
  const didAutoScrollRef = useRef<string | null>(null);

  // Refresh live Asia/Colombo "now" indicator every 60 seconds (silently, zero timezone labels)
  useEffect(() => {
    const tick = () => setNowMinutes(getColomboCurrentTimeMinutes());
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const dayColumns = useMemo(
    () => getWeekDayColumns(weekStart, todayDateKey),
    [weekStart, todayDateKey],
  );

  const hasTodayColumn = useMemo(() => dayColumns.some((col) => col.isToday), [dayColumns]);

  const dynamicRange = useMemo(
    () =>
      computeDynamicTimetableRange({
        mode,
        blocks,
        nowMinutes,
        hasTodayColumn,
      }),
    [blocks, hasTodayColumn, mode, nowMinutes],
  );

  const rangeStartMinutes = dynamicRange.startMinutes;
  const rangeEndMinutes = dynamicRange.endMinutes;
  const rangeTotalMinutes = dynamicRange.totalMinutes;
  const rowHours = dynamicRange.rowHours;
  const rowPx = isCompact ? COMPACT_BAND_PX : FULL_HOUR_PX;
  const axisWidthPx = isCompact ? COMPACT_AXIS_W : FULL_AXIS_W;
  const bodyHeightPx = rowHours.length * rowPx;

  const blocksByDay = useMemo(() => {
    const grouped: WeeklyPlanBlock[][] = Array.from({ length: 7 }, () => []);
    for (const block of blocks) {
      if (block.dayOfWeek >= 0 && block.dayOfWeek <= 6) {
        grouped[block.dayOfWeek].push(block);
      }
    }
    return grouped.map((list) => sortDayBlocks(list));
  }, [blocks]);

  const timedLayoutByDay = useMemo<PositionedTimelineBlock[][]>(
    () =>
      blocksByDay.map((dayList) =>
        layoutTimedBlocksForDay(dayList, rangeStartMinutes, rangeEndMinutes),
      ),
    [blocksByDay, rangeEndMinutes, rangeStartMinutes],
  );

  const unscheduledBlocks = useMemo(
    () => (isCompact ? [] : blocksByDay.flatMap((list) => list.filter((b) => b.startTime === null))),
    [blocksByDay, isCompact],
  );

  const nowLineVisible = nowMinutes >= rangeStartMinutes && nowMinutes <= rangeEndMinutes;
  const nowTopPct = nowLineVisible
    ? ((nowMinutes - rangeStartMinutes) / rangeTotalMinutes) * 100
    : 0;
  const nowTimeLabel = formatMinutesTo12Hour(nowMinutes);

  // Auto-scroll on mount & week switch:
  // - Horizontally on mobile (<md) to today's column right beside the sticky left time axis.
  // - Vertically in BOTH mode="compact" and mode="full" toward live current time (or 07:00 AM if outside window).
  useEffect(() => {
    const autoKey = `${mode}:${weekStart}`;
    if (didAutoScrollRef.current === autoKey) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    didAutoScrollRef.current = autoKey;

    const rafId = window.requestAnimationFrame(() => {
      const isHorizontalScrollable = container.scrollWidth > container.clientWidth + 4;
      const targetLeft =
        isHorizontalScrollable && todayHeaderRef.current
          ? Math.max(0, todayHeaderRef.current.offsetLeft - axisWidthPx)
          : container.scrollLeft;

      const targetMinutes =
        nowMinutes >= rangeStartMinutes && nowMinutes <= rangeEndMinutes
          ? Math.max(rangeStartMinutes, nowMinutes - 60)
          : Math.max(rangeStartMinutes, 7 * 60); // 07:00 AM
      const ratio = (targetMinutes - rangeStartMinutes) / rangeTotalMinutes;
      const targetTop = Math.max(0, Math.round(ratio * bodyHeightPx) - (isCompact ? 36 : 24));

      container.scrollTo({
        left: targetLeft,
        top: targetTop,
        behavior: isCompact ? 'auto' : 'smooth',
      });
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [
    axisWidthPx,
    bodyHeightPx,
    isCompact,
    mode,
    nowMinutes,
    rangeEndMinutes,
    rangeStartMinutes,
    rangeTotalMinutes,
    weekStart,
  ]);

  const gridColsClass = isCompact
    ? 'grid-cols-[52px_repeat(7,128px)] md:grid-cols-[52px_repeat(7,minmax(0,1fr))]'
    : 'grid-cols-[64px_repeat(7,128px)] md:grid-cols-[64px_repeat(7,minmax(0,1fr))]';

  const renderCompactBlock = (item: PositionedTimelineBlock, renderedHeightPx: number) => {
    const { block } = item;
    const theme = getOption1BlockTheme(block.subject, block.blockType);
    const isCompletedNonClass = block.completed && !theme.isClassStyle;
    const showPlayButton =
      !block.completed &&
      block.blockType !== 'class' &&
      Boolean(onStartBlock) &&
      block.durationMinutes >= 45 &&
      renderedHeightPx >= 24;
    const showTagRow = renderedHeightPx >= 54;
    const isTwoRow = renderedHeightPx >= 36;
    const timeRangeLabel = formatBlockTimeRange(block.startTime, block.durationMinutes);

    const playIconBtn = showPlayButton ? (
      <button
        type="button"
        aria-label="Start"
        title="Start"
        data-testid={`compact-start-block-${block.id}`}
        onClick={(e) => {
          e.stopPropagation();
          onStartBlock?.(block, e.currentTarget);
        }}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-black shadow-sm transition-colors duration-150 hover:bg-[#E4E4E7] active:scale-95"
      >
        <Play className="h-3 w-3 translate-x-[0.5px] fill-current" aria-hidden="true" />
      </button>
    ) : null;

    const completedCheckBadge = isCompletedNonClass ? (
      <span
        aria-label="Completed"
        className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-white text-[#0A0A0E]"
      >
        <Check className="h-2.5 w-2.5" strokeWidth={3} aria-hidden="true" />
      </span>
    ) : null;

    return (
      <div
        key={block.id}
        role="button"
        tabIndex={0}
        data-testid={`compact-block-${block.id}`}
        onClick={(e) => onSelectBlock(block, e.currentTarget)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectBlock(block, e.currentTarget);
          }
        }}
        title={`${block.title} · ${timeRangeLabel}`}
        className={`group flex h-full w-full cursor-pointer flex-col overflow-hidden rounded-[9px] px-2 text-left transition-opacity duration-150 hover:brightness-110 active:opacity-90 ${
          isTwoRow ? 'justify-between py-1.5' : 'justify-center py-0.5'
        } ${theme.surfaceClass} ${isCompletedNonClass ? 'opacity-45' : ''}`}
      >
        {showTagRow ? (
          <>
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-1">
                <div className="flex min-w-0 items-center gap-1">
                  <span className="inline-flex shrink-0 items-center rounded border border-current/25 bg-black/25 px-1 py-[0.5px] text-[8.5px] font-bold tracking-[0.07em] uppercase">
                    {theme.tagLabel}
                  </span>
                  {block.isRecurring && (
                    <Repeat className="h-2.5 w-2.5 shrink-0 opacity-70" aria-label="Repeats weekly" />
                  )}
                </div>
                {completedCheckBadge}
              </div>
              <p
                className={`mt-0.5 truncate text-[11px] font-semibold leading-tight ${
                  isCompletedNonClass ? 'line-through' : ''
                }`}
              >
                {block.title}
              </p>
            </div>
            <div className="flex min-w-0 items-center justify-between gap-1.5">
              <span className="truncate text-[9.5px] leading-tight opacity-80 tabular-nums">
                {timeRangeLabel}
              </span>
              {playIconBtn}
            </div>
          </>
        ) : isTwoRow ? (
          <>
            <div className="flex min-w-0 items-center justify-between gap-1">
              <span
                className={`min-w-0 flex-1 truncate text-[11px] font-semibold leading-tight ${
                  isCompletedNonClass ? 'line-through' : ''
                }`}
              >
                {block.title}
              </span>
              {completedCheckBadge}
            </div>
            <div className="flex min-w-0 items-center justify-between gap-1">
              <span className="truncate text-[9.5px] leading-tight opacity-80 tabular-nums">
                {formatDurationCompact(block.durationMinutes)}
              </span>
              {playIconBtn}
            </div>
          </>
        ) : (
          <div className="flex min-w-0 items-center justify-between gap-1">
            <span
              className={`min-w-0 flex-1 truncate text-[10.5px] font-semibold leading-tight ${
                isCompletedNonClass ? 'line-through' : ''
              }`}
            >
              {block.title}
            </span>
            {completedCheckBadge ?? playIconBtn}
          </div>
        )}
      </div>
    );
  };

  const renderFullBlock = (block: WeeklyPlanBlock, surface: 'timeline' | 'unscheduled') => {
    const theme = getOption1BlockTheme(block.subject, block.blockType);
    const showCheckbox = block.blockType !== 'class' && Boolean(onToggleComplete);
    const showStart =
      !block.completed && block.blockType !== 'class' && Boolean(onStartBlock);
    const isShort = surface === 'timeline' && block.durationMinutes <= 45;
    const timeRangeLabel = formatBlockTimeRange(block.startTime, block.durationMinutes);
    const dayCol = dayColumns[block.dayOfWeek];

    const playIconBtn = showStart ? (
      <button
        type="button"
        aria-label="Start"
        title="Start"
        data-testid={`wp-start-block-${block.id}`}
        onClick={(e) => {
          e.stopPropagation();
          onStartBlock?.(block, e.currentTarget);
        }}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-black shadow-sm transition-colors duration-150 hover:bg-[#E4E4E7] active:scale-95"
      >
        <Play className="h-3 w-3 translate-x-[0.5px] fill-current" aria-hidden="true" />
      </button>
    ) : null;

    return (
      <div
        key={block.id}
        data-testid={`wp-block-${block.id}`}
        role="button"
        tabIndex={0}
        onClick={(e) => onSelectBlock(block, e.currentTarget)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectBlock(block, e.currentTarget);
          }
        }}
        className={`group relative flex w-full cursor-pointer flex-col justify-between overflow-hidden rounded-[12px] text-left transition-opacity duration-150 ${theme.surfaceClass} ${
          block.completed && !theme.isClassStyle ? 'opacity-45' : 'opacity-100'
        } ${
          surface === 'timeline' ? 'h-full px-2 py-1.5' : 'px-3 py-2'
        }`}
      >
        <div className="flex min-w-0 items-start justify-between gap-1.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1">
              <span className="inline-flex shrink-0 items-center rounded border border-current/25 bg-black/25 px-1.5 py-[1px] text-[9px] font-bold tracking-[0.08em] uppercase">
                {theme.tagLabel}
              </span>
              {surface === 'unscheduled' && dayCol && (
                <span className="text-[10px] font-medium opacity-75">{dayCol.shortLabel}</span>
              )}
              {block.isRecurring && (
                <Repeat
                  className="h-2.5 w-2.5 shrink-0 opacity-70"
                  aria-label="Repeats weekly"
                />
              )}
            </div>

            <p
              className={`mt-1 truncate font-semibold leading-snug ${
                isShort ? 'text-[11px]' : 'text-xs'
              } ${block.completed && !theme.isClassStyle ? 'line-through' : ''}`}
            >
              {block.title}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {isShort && playIconBtn}
            {showCheckbox && (
              <button
                type="button"
                aria-label={block.completed ? `Mark ${block.title} incomplete` : `Mark ${block.title} complete`}
                aria-pressed={block.completed}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleComplete?.(block);
                }}
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                  block.completed
                    ? 'border-white bg-white text-[#0A0A0E]'
                    : 'border-current/45 bg-black/25 text-transparent hover:border-white'
                }`}
              >
                <Check className="h-3 w-3" strokeWidth={2.75} />
              </button>
            )}
          </div>
        </div>

        {!isShort && (
          <div className="mt-1.5 flex items-center justify-between gap-1.5">
            <span className="truncate text-[10px] opacity-80 tabular-nums">{timeRangeLabel}</span>
            {playIconBtn}
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      data-testid={isCompact ? 'week-timetable-grid-compact' : 'week-timetable-grid-full'}
      className="flex flex-1 flex-col"
    >
      {/* Collapsible Unscheduled Strip — Full Week Planner ONLY (omitted quietly in compact mode) */}
      {!isCompact && unscheduledBlocks.length > 0 && (
        <div
          data-testid="wp-unscheduled-strip"
          className="border-b border-white/[0.10] bg-white/[0.02] px-3.5 py-2.5 sm:px-4"
        >
          <button
            type="button"
            onClick={() => setUnscheduledCollapsed((v) => !v)}
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A1A1AA]">
              Unscheduled ({unscheduledBlocks.length})
            </span>
            {unscheduledCollapsed ? (
              <ChevronDown className="h-3.5 w-3.5 text-[#71717A]" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5 text-[#71717A]" />
            )}
          </button>
          {!unscheduledCollapsed && (
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {unscheduledBlocks.map((b) => renderFullBlock(b, 'unscheduled'))}
            </div>
          )}
        </div>
      )}

      {/* Unified Responsive Scroll Container:
          - Desktop (md+): all 7 columns Mon–Sun side by side with equal flexible widths
          - Mobile (<md): horizontal swipe (min-w-[128px] per day), sticky left time axis,
            sticky top header, sticky top-left corner, scroll-snap-x proximity, overscroll-x contain
          - Compact mode: clean capped viewport height (h-[320px] md:h-[360px]) with smooth vertical scroll */}
      <div
        ref={scrollContainerRef}
        className={`relative w-full overflow-auto [scroll-snap-type:x_proximity] [overscroll-behavior-x:contain] ${
          isCompact
            ? 'h-[320px] md:h-[360px]'
            : 'max-h-[70dvh] min-h-[460px] flex-1'
        }`}
      >
        <div className={`grid w-full ${gridColsClass}`}>
          {/* Row 1: Sticky Top-Left Corner + Sticky 7 Day Headers */}
          <div
            aria-hidden="true"
            className="sticky left-0 top-0 z-30 border-b border-r border-white/[0.10] bg-[#0A0A0E]"
          />

          {dayColumns.map((col) => (
            <div
              key={`hdr-${col.dateKey}`}
              ref={col.isToday ? todayHeaderRef : undefined}
              className={`sticky top-0 z-[15] flex snap-start flex-col items-center justify-center border-b border-r border-white/[0.08] bg-[#0A0A0E] last:border-r-0 ${
                isCompact ? 'py-1.5' : 'py-2.5'
              } ${col.isToday ? 'border-t-2 border-t-white' : ''}`}
            >
              <div className="flex items-center gap-1">
                <span
                  className={`font-semibold uppercase tracking-[0.08em] ${
                    isCompact ? 'text-[10px]' : 'text-[11px]'
                  } ${col.isToday ? 'text-white' : 'text-[#A1A1AA]'}`}
                >
                  {col.shortLabel}
                </span>
                {col.isToday && !isCompact && (
                  <span className="rounded-full bg-white px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-[0.06em] text-[#0A0A0E]">
                    TODAY
                  </span>
                )}
                {isCompact && (
                  <span
                    className={`text-[10px] font-bold tabular-nums ${
                      col.isToday
                        ? 'rounded-full bg-white px-1.5 py-[0.5px] text-[#0A0A0E]'
                        : 'text-[#D4D4D8]'
                    }`}
                  >
                    {col.dayNumber}
                  </span>
                )}
              </div>
              {!isCompact && (
                <span className="mt-0.5 text-sm font-bold text-white tabular-nums">
                  {col.dayNumber}
                </span>
              )}
            </div>
          ))}

          {/* Row 2: Sticky Left Time Axis + 7 Day Columns */}
          <div
            className="sticky left-0 z-20 border-r border-white/[0.10] bg-[#0A0A0E]"
            style={{ height: `${bodyHeightPx}px` }}
          >
            {rowHours.map((hour) => (
              <div
                key={`axis-${hour}`}
                className={`flex items-start justify-end border-b border-white/[0.06] last:border-b-0 ${
                  isCompact ? 'pr-1.5 pt-0.5' : 'pr-2.5 pt-1'
                }`}
                style={{ height: `${rowPx}px` }}
              >
                <span
                  className={`font-medium text-[#71717A] tabular-nums whitespace-nowrap ${
                    isCompact ? 'text-[9px]' : 'text-[10px]'
                  }`}
                >
                  {formatHourAxisLabel(hour)}
                </span>
              </div>
            ))}
          </div>

          {dayColumns.map((col) => {
            const positioned = timedLayoutByDay[col.dayOfWeek];
            return (
              <div
                key={`col-${col.dateKey}`}
                className={`relative snap-start border-r border-white/[0.06] last:border-r-0 ${
                  col.isToday ? 'bg-white/[0.018]' : ''
                }`}
                style={{ height: `${bodyHeightPx}px` }}
              >
                {/* Background Band / Hour Grid Lines (Clickable in full mode) */}
                {rowHours.map((hour) => {
                  const slotTime = `${String(hour).padStart(2, '0')}:00`;
                  if (!isCompact && onEmptySlotClick) {
                    return (
                      <button
                        key={`slot-${hour}`}
                        type="button"
                        aria-label={`Add block on ${col.fullLabel} at ${formatHourAxisLabel(hour)}`}
                        onClick={() => onEmptySlotClick(col.dayOfWeek, slotTime)}
                        className="block w-full border-b border-white/[0.06] transition-colors last:border-b-0 hover:bg-white/[0.03] active:bg-white/[0.05]"
                        style={{ height: `${rowPx}px` }}
                      />
                    );
                  }
                  return (
                    <div
                      key={`band-${hour}`}
                      aria-hidden="true"
                      className="w-full border-b border-white/[0.06] last:border-b-0"
                      style={{ height: `${rowPx}px` }}
                    />
                  );
                })}

                {/* Positioned Timed Blocks (proportional top/height + side-by-side overlap split) */}
                {positioned.map((item) => {
                  const compactMinPx =
                    !item.block.completed &&
                    item.block.blockType !== 'class' &&
                    item.block.durationMinutes >= 45
                      ? 28
                      : 22;
                  const minHeightPct =
                    ((isCompact ? compactMinPx : 26) / Math.max(1, bodyHeightPx)) * 100;
                  const effectiveHeightPct = Math.min(100, Math.max(item.heightPct, minHeightPct));
                  const effectiveTopPct = Math.min(
                    item.topPct,
                    Math.max(0, 100 - effectiveHeightPct),
                  );
                  const renderedHeightPx = (effectiveHeightPct / 100) * bodyHeightPx;
                  return (
                    <div
                      key={item.block.id}
                      className={`absolute z-10 ${isCompact ? 'p-[1.5px]' : 'p-[2px]'}`}
                      style={{
                        top: `${effectiveTopPct}%`,
                        height: `${effectiveHeightPct}%`,
                        left: `${item.leftPct}%`,
                        width: `${item.widthPct}%`,
                      }}
                    >
                      {isCompact
                        ? renderCompactBlock(item, renderedHeightPx)
                        : renderFullBlock(item.block, 'timeline')}
                    </div>
                  );
                })}

                {/* Live White "Now" Indicator Line across Today's Column */}
                {col.isToday && nowLineVisible && (
                  <div
                    data-testid="timetable-now-line"
                    aria-label={`Current time ${nowTimeLabel}`}
                    className="pointer-events-none absolute inset-x-0 z-[12] flex items-center"
                    style={{ top: `${nowTopPct}%` }}
                  >
                    <span
                      className={`shrink-0 rounded-full bg-white ${
                        isCompact ? '-ml-[3px] h-1.5 w-1.5' : '-ml-1 h-2 w-2'
                      }`}
                    />
                    <div className="h-[1.5px] flex-1 bg-white/90" />
                    {!isCompact && (
                      <span className="mr-1 rounded-full bg-white px-1.5 py-[1px] text-[9px] font-bold text-[#0A0A0E] tabular-nums">
                        {nowTimeLabel}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
