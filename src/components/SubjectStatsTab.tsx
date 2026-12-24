import { useMemo, useState } from 'react';
import { MonochromeTabs } from './MonochromeTabs';
import { SUBJECT_MAP, getUnitById, getUnitTitle, getUnitsBySubject } from '../data/syllabus';
import {
  buildErrorTypeBreakdown,
  buildPaperTrendSeries,
  buildStudyTimeByUnit,
  buildStudyTimeByWeek,
  buildSubjectHeatmap,
} from '../lib/subjectStats';
import { formatMinutesHuman } from '../lib/time';
import type {
  McqAttempt,
  MistakeEntry,
  PastPaperLog,
  StudySession,
  SubjectId,
  TopicMedium,
} from '../types/lockin';

interface SubjectStatsTabProps {
  subject: SubjectId;
  topicMedium: TopicMedium;
  sessions: readonly StudySession[];
  pastPaperLogs: readonly PastPaperLog[];
  mistakes: readonly MistakeEntry[];
  attempts: readonly McqAttempt[];
}

export function SubjectStatsTab({
  subject,
  topicMedium,
  sessions,
  pastPaperLogs,
  mistakes,
  attempts,
}: SubjectStatsTabProps) {
  const [breakdownMode, setBreakdownMode] = useState<'unit' | 'week'>('unit');
  const [hoveredTrendIdx, setHoveredTrendIdx] = useState<number | null>(null);

  const meta = SUBJECT_MAP[subject];
  const units = useMemo(() => getUnitsBySubject(subject), [subject]);

  const subjectSessions = useMemo(
    () =>
      sessions
        .filter((s) => s.subject === subject)
        .sort((a, b) => b.endedAt.localeCompare(a.endedAt)),
    [sessions, subject],
  );

  const unitBars = useMemo(
    () => buildStudyTimeByUnit(sessions, subject, units),
    [sessions, subject, units],
  );
  const weekBars = useMemo(() => buildStudyTimeByWeek(sessions, subject, 6), [sessions, subject]);

  const heatmap = useMemo(() => buildSubjectHeatmap(sessions, subject, 35), [sessions, subject]);
  const trends = useMemo(
    () => buildPaperTrendSeries(pastPaperLogs, subject),
    [pastPaperLogs, subject],
  );
  const errorBreakdown = useMemo(
    () => buildErrorTypeBreakdown(attempts, mistakes, subject),
    [attempts, mistakes, subject],
  );

  const activeUnitBars = useMemo(
    () => unitBars.filter((u) => u.minutes > 0),
    [unitBars],
  );
  const maxUnitMin = Math.max(...activeUnitBars.map((u) => u.minutes), 30);
  const maxWeekMin = Math.max(...weekBars.map((w) => w.minutes), 30);
  const maxErrorCount = Math.max(...errorBreakdown.map((e) => e.count), 1);
  const totalErrors = errorBreakdown.reduce((sum, e) => sum + e.count, 0);

  // Build smooth monochrome SVG polyline points for Paper I & Paper II Trends
  const chartW = 440;
  const chartH = 148;
  const padL = 30;
  const padR = 14;
  const padT = 14;
  const padB = 22;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const chronoCount = trends.allChrono.length;
  const xForIndex = (idx: number) =>
    chronoCount <= 1 ? padL + plotW / 2 : padL + (idx / (chronoCount - 1)) * plotW;
  const yForPct = (pct: number) => padT + plotH - (Math.min(100, Math.max(0, pct)) / 100) * plotH;

  const indexById = useMemo(() => {
    const m = new Map<string, number>();
    trends.allChrono.forEach((p, i) => m.set(p.id, i));
    return m;
  }, [trends.allChrono]);

  const p1Coords = trends.paper1.map((p) => ({
    ...p,
    x: xForIndex(indexById.get(p.id) ?? 0),
    y: yForPct(p.percent),
  }));
  const p2Coords = trends.paper2.map((p) => ({
    ...p,
    x: xForIndex(indexById.get(p.id) ?? 0),
    y: yForPct(p.percent),
  }));

  const toPolyline = (pts: readonly { x: number; y: number }[]) =>
    pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const hoveredTrend =
    hoveredTrendIdx !== null ? trends.allChrono[hoveredTrendIdx] ?? null : null;

  return (
    <div className="mt-6 space-y-6">
      {/* Row 1: Study Time Breakdown (By Unit / By Week) + Consistency Heatmap */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="obsidian-glass rounded-[22px] p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Study Time Breakdown</h2>
            <MonochromeTabs
              aria-label="Study time grouping"
              value={breakdownMode}
              onValueChange={(v) => setBreakdownMode(v as 'unit' | 'week')}
              size="sm"
              options={[
                { value: 'unit', label: 'By Unit' },
                { value: 'week', label: 'By Week' },
              ]}
            />
          </div>

          {breakdownMode === 'unit' ? (
            activeUnitBars.length === 0 ? (
              <p className="mt-6 text-xs text-[#52525B]">
                No {meta.name} study sessions logged yet — complete a Study Mode session to populate
                unit totals.
              </p>
            ) : (
              <div className="mt-5 space-y-2.5">
                {activeUnitBars.slice(0, 8).map((bar) => {
                  const pct = Math.max(6, Math.round((bar.minutes / maxUnitMin) * 100));
                  const label = topicMedium === 'si' ? bar.labelSi : bar.labelEn;
                  return (
                    <div key={bar.unitId} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span
                          className={`truncate text-[#A1A1AA] ${
                            topicMedium === 'si' ? 'font-sinhala' : ''
                          }`}
                        >
                          {bar.order < 99 ? `${String(bar.order).padStart(2, '0')}. ` : ''}
                          {label}
                        </span>
                        <span className="shrink-0 font-medium text-white tabular-nums">
                          {formatMinutesHuman(bar.minutes)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          style={{ width: `${pct}%` }}
                          className="h-full rounded-full bg-white/85"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="mt-5">
              <div className="flex h-36 items-end gap-2">
                {weekBars.map((w) => {
                  const pct = w.minutes > 0 ? Math.max(8, Math.round((w.minutes / maxWeekMin) * 100)) : 3;
                  return (
                    <div
                      key={w.weekStart}
                      title={`${w.label}: ${formatMinutesHuman(w.minutes)}`}
                      className="flex h-full flex-1 flex-col items-center justify-end gap-1.5"
                    >
                      <span className="text-[10px] text-[#A1A1AA] tabular-nums">
                        {w.minutes > 0 ? formatMinutesHuman(w.minutes) : '0m'}
                      </span>
                      <div className="flex h-24 w-full items-end overflow-hidden rounded-t-md bg-white/[0.04]">
                        <div
                          style={{ height: `${pct}%` }}
                          className={`w-full rounded-t-md ${
                            w.minutes > 0 ? 'bg-white/85' : 'bg-white/[0.08]'
                          }`}
                        />
                      </div>
                      <span className="text-[10px] text-[#52525B] tabular-nums">{w.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Consistency Heatmap (Pure Monochrome Intensity Steps) */}
        <div className="obsidian-glass rounded-[22px] p-5 sm:p-6">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Consistency Heatmap (35D)</h2>
            <span className="text-[11px] text-[#A1A1AA] tabular-nums">
              {heatmap.filter((d) => d.minutes > 0).length}/35 active days
            </span>
          </div>
          <div className="mt-4 grid grid-cols-7 gap-2">
            {heatmap.map((cell) => {
              const bg =
                cell.level === 0
                  ? 'bg-white/[0.04] border-white/[0.06]'
                  : cell.level === 1
                    ? 'bg-white/25 border-white/20'
                    : cell.level === 2
                      ? 'bg-white/55 border-white/35'
                      : 'bg-white/95 border-white';
              return (
                <div
                  key={cell.dateKey}
                  title={`${cell.dateKey}: ${formatMinutesHuman(cell.minutes)}`}
                  className={`aspect-square rounded-md border ${bg}`}
                />
              );
            })}
          </div>
          <div className="mt-3 flex items-center justify-end gap-1.5 text-[10px] text-[#52525B]">
            <span>Less</span>
            <span className="h-2.5 w-2.5 rounded-sm border border-white/[0.06] bg-white/[0.04]" />
            <span className="h-2.5 w-2.5 rounded-sm bg-white/25" />
            <span className="h-2.5 w-2.5 rounded-sm bg-white/55" />
            <span className="h-2.5 w-2.5 rounded-sm bg-white/95" />
            <span>More</span>
          </div>
        </div>
      </div>

      {/* Row 2: Paper I vs Paper II Trends (Monochrome Line Chart) + Error-Type Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="obsidian-glass rounded-[22px] p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Paper I vs Paper II Trends</h2>
            <div className="flex items-center gap-3 text-[11px] text-[#A1A1AA]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-[2px] w-3.5 bg-white" />
                Paper I
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-[2px] w-3.5 border-t border-dashed border-[#A1A1AA]" />
                Paper II
              </span>
            </div>
          </div>

          {trends.allChrono.length === 0 ? (
            <p className="mt-6 text-xs text-[#52525B]">
              No paper scores logged yet — add Paper I or Paper II marks in Mistakes &amp; Scores to
              plot trends.
            </p>
          ) : (
            <div className="mt-4">
              <div className="h-5 text-[11px] text-[#A1A1AA] tabular-nums">
                {hoveredTrend
                  ? `${hoveredTrend.label} (${hoveredTrend.paperType}) · ${hoveredTrend.score}/${hoveredTrend.maxScore} (${hoveredTrend.percent}%) · ${hoveredTrend.dateKey}`
                  : `${trends.allChrono.length} logged paper${trends.allChrono.length === 1 ? '' : 's'} · hover points for details`}
              </div>
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                role="img"
                aria-label="Paper I vs Paper II score percentage trend chart"
                className="mt-1 h-40 w-full overflow-visible"
              >
                {[0, 50, 100].map((tick) => {
                  const y = yForPct(tick);
                  return (
                    <g key={tick}>
                      <line
                        x1={padL}
                        x2={chartW - padR}
                        y1={y}
                        y2={y}
                        stroke="rgba(255,255,255,0.08)"
                        strokeDasharray={tick === 0 ? undefined : '3 3'}
                      />
                      <text
                        x={padL - 6}
                        y={y + 3}
                        textAnchor="end"
                        fill="#52525B"
                        fontSize="10"
                        className="tabular-nums"
                      >
                        {tick}%
                      </text>
                    </g>
                  );
                })}

                {p2Coords.length >= 2 && (
                  <polyline
                    fill="none"
                    stroke="#A1A1AA"
                    strokeWidth="1.75"
                    strokeDasharray="4 4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={toPolyline(p2Coords)}
                  />
                )}
                {p1Coords.length >= 2 && (
                  <polyline
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={toPolyline(p1Coords)}
                  />
                )}

                {trends.allChrono.map((pt, idx) => {
                  const cx = xForIndex(idx);
                  const cy = yForPct(pt.percent);
                  const isP1 = pt.paperType === 'Paper I';
                  return (
                    <g
                      key={pt.id}
                      onMouseEnter={() => setHoveredTrendIdx(idx)}
                      onMouseLeave={() => setHoveredTrendIdx(null)}
                      className="cursor-pointer"
                    >
                      <circle cx={cx} cy={cy} r={10} fill="transparent" />
                      <circle
                        cx={cx}
                        cy={cy}
                        r={hoveredTrendIdx === idx ? 4.5 : 3.2}
                        fill={isP1 ? '#FFFFFF' : '#121215'}
                        stroke={isP1 ? '#FFFFFF' : '#A1A1AA'}
                        strokeWidth="1.75"
                      />
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        {/* Error-Type Breakdown (Compact Horizontal Monochrome Bars) */}
        <div className="obsidian-glass rounded-[22px] p-5 sm:p-6">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Error-Type Breakdown</h2>
            <span className="text-[11px] text-[#A1A1AA] tabular-nums">
              {totalErrors} tagged error{totalErrors === 1 ? '' : 's'}
            </span>
          </div>

          <div className="mt-5 space-y-3.5">
            {errorBreakdown.map((row) => {
              const pct =
                row.count > 0 ? Math.max(8, Math.round((row.count / maxErrorCount) * 100)) : 0;
              return (
                <div key={row.tag} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#A1A1AA]">{row.tag}</span>
                    <span className="font-semibold text-white tabular-nums">{row.count}</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      style={{ width: `${pct}%` }}
                      className="h-full rounded-full bg-white/85"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Row 3: Session History Timeline */}
      <div className="obsidian-glass rounded-[22px] p-5 sm:p-6">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-white">Session History Timeline</h2>
          <span className="text-[11px] text-[#A1A1AA] tabular-nums">
            {subjectSessions.length} session{subjectSessions.length === 1 ? '' : 's'}
          </span>
        </div>

        {subjectSessions.length === 0 ? (
          <p className="mt-4 text-xs text-[#52525B]">
            No completed {meta.name} sessions yet — finish a Study Mode session to start your
            timeline.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-white/[0.06]">
            {subjectSessions.map((s) => {
              const unit = getUnitById(s.unitId);
              return (
                <li key={s.id} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-white">
                      {s.intention || 'Focused study session'}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#A1A1AA] tabular-nums">
                      {s.dateKey}
                      {unit ? (
                        <span className={topicMedium === 'si' ? 'font-sinhala' : ''}>
                          {' · '}
                          {getUnitTitle(unit, topicMedium)}
                        </span>
                      ) : (
                        ` · General ${meta.name}`
                      )}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-white/12 bg-white/[0.04] px-3 py-1 text-xs font-semibold text-white tabular-nums">
                    {formatMinutesHuman(s.durationSeconds / 60)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
