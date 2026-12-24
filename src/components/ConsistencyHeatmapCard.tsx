import { useMemo, useState } from 'react';
import { buildAllSubjectsHeatmap, type AllSubjectsHeatmapCell } from '../lib/subjectStats';
import { formatMinutesHuman, formatShortDateLabel } from '../lib/time';
import type { StudySession } from '../types/lockin';

interface ConsistencyHeatmapCardProps {
  sessions: readonly StudySession[];
}

const HEATMAP_LEVEL_CLASSES: Record<AllSubjectsHeatmapCell['level'], string> = {
  0: 'bg-white/[0.04] border-white/[0.06]',
  1: 'bg-white/[0.20] border-white/[0.14]',
  2: 'bg-white/[0.42] border-white/[0.26]',
  3: 'bg-white/[0.70] border-white/[0.45]',
  4: 'bg-white border-white/80',
};

const WEEKS = 12;
const DAYS_PER_WEEK = 7;

export function ConsistencyHeatmapCard({ sessions }: ConsistencyHeatmapCardProps) {
  const [hoveredCell, setHoveredCell] = useState<AllSubjectsHeatmapCell | null>(null);

  const summary = useMemo(
    () => buildAllSubjectsHeatmap(sessions, WEEKS * DAYS_PER_WEEK),
    [sessions],
  );

  // Organize 84 consecutive days into 12 vertical columns of 7 days (GitHub-style matrix)
  const columns = useMemo(() => {
    const cols: AllSubjectsHeatmapCell[][] = [];
    for (let w = 0; w < WEEKS; w += 1) {
      cols.push(summary.cells.slice(w * DAYS_PER_WEEK, (w + 1) * DAYS_PER_WEEK));
    }
    return cols;
  }, [summary.cells]);

  return (
    <section
      aria-label="Study Consistency Heatmap"
      data-testid="consistency-heatmap-card"
      className="obsidian-glass flex h-full flex-col justify-between rounded-[24px] p-5 sm:p-6"
    >
      {/* Header: title + quiet unboxed stats */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium tracking-[0.04em] text-[#A1A1AA]">Consistency</p>
          <div className="mt-1.5 flex items-baseline gap-2.5">
            <span className="text-2xl font-bold tracking-tight text-white tabular-nums sm:text-[1.75rem]">
              {summary.activeDays}
            </span>
            <span className="text-xs text-[#A1A1AA] tabular-nums">
              active days
              <span className="mx-1.5 text-[#52525B]" aria-hidden="true">
                ·
              </span>
              {summary.currentStreak}d streak
            </span>
          </div>
        </div>

        <span className="text-xs text-[#52525B] tabular-nums">
          {formatMinutesHuman(summary.totalMinutes)} / 12w
        </span>
      </div>

      {/* Hover / default status line */}
      <div className="mt-3 min-h-[20px] text-xs text-[#A1A1AA] tabular-nums">
        {hoveredCell ? (
          <span>
            <strong className="font-semibold text-white">
              {formatShortDateLabel(hoveredCell.dateKey)}
            </strong>
            <span className="mx-1.5 text-[#52525B]">·</span>
            {hoveredCell.minutes > 0 ? `${formatMinutesHuman(hoveredCell.minutes)} studied` : 'No sessions logged'}
          </span>
        ) : summary.activeDays === 0 ? (
          <span className="text-[#71717A]">
            All-subjects study streaks appear here as you log sessions.
          </span>
        ) : (
          <span>All subjects · Asia/Colombo (+05:30)</span>
        )}
      </div>

      {/* 12-week × 7-day monochrome GitHub-style matrix */}
      <div
        role="img"
        aria-label={`All-subjects study consistency heatmap over the last 12 weeks: ${summary.activeDays} active days`}
        className="mt-4 grid grid-cols-12 gap-1.5"
      >
        {columns.map((week, colIdx) => (
          <div key={`week-${colIdx}`} className="flex flex-col gap-1.5">
            {week.map((cell) => (
              <div
                key={cell.dateKey}
                tabIndex={0}
                onMouseEnter={() => setHoveredCell(cell)}
                onMouseLeave={() => setHoveredCell(null)}
                onFocus={() => setHoveredCell(cell)}
                onBlur={() => setHoveredCell(null)}
                aria-label={`${formatShortDateLabel(cell.dateKey)}: ${formatMinutesHuman(cell.minutes)}`}
                className={`aspect-square w-full rounded-[4px] border transition-opacity duration-[180ms] hover:opacity-100 focus-visible:opacity-100 ${HEATMAP_LEVEL_CLASSES[cell.level]}`}
              />
            ))}
          </div>
        ))}
      </div>

      {/* Quiet bottom legend */}
      <div className="mt-4 flex items-center justify-between text-[11px] text-[#52525B]">
        <span>12 weeks ago</span>
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span>Less</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              className={`h-2.5 w-2.5 rounded-[3px] border ${HEATMAP_LEVEL_CLASSES[lvl]}`}
            />
          ))}
          <span>More</span>
        </div>
        <span>Today</span>
      </div>
    </section>
  );
}
