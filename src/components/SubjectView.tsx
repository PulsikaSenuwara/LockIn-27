import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Play,
  Settings,
} from 'lucide-react';
import { MonochromeTabs } from './MonochromeTabs';
import { SubjectLogsTab } from './SubjectLogsTab';
import { SubjectStatsTab } from './SubjectStatsTab';
import { SPRING_UI } from '../lib/motion';
import {
  SUBJECT_MAP,
  cycleUnitStatus,
  getUnitTitle,
  getUnitsBySubject,
} from '../data/syllabus';
import { formatMinutesHuman } from '../lib/time';
import type {
  McqAttempt,
  MistakeEntry,
  PastPaperLog,
  ResourceLink,
  StudySession,
  SubjectId,
  TopicMedium,
  UnitProgressRecord,
  UnitStatus,
} from '../types/lockin';

type SubjectSubTab = 'syllabus' | 'logs' | 'stats';

interface SubjectViewProps {
  subject: SubjectId;
  topicMedium: TopicMedium;
  unitStatuses: Record<string, UnitProgressRecord>;
  sessions: readonly StudySession[];
  pastPaperLogs: readonly PastPaperLog[];
  mistakes: readonly MistakeEntry[];
  resources: readonly ResourceLink[];
  attempts: readonly McqAttempt[];
  questionCountByUnit: Record<string, number>;
  onBack: (sourceEl: Element | null) => void;
  onOpenSettings: () => void;
  onStartStudy: (unitId: string | null, sourceEl: Element | null) => void;
  onOpenMcq: (unitId: string | 'all', sourceEl: Element | null) => void;
  onUpdateUnit: (
    unitId: string,
    patch: Partial<Pick<UnitProgressRecord, 'status' | 'notes'>>,
  ) => void;
  onAddPastPaperLog: (entry: Omit<PastPaperLog, 'id' | 'createdAt'>) => void;
  onUpdatePastPaperLog: (
    id: string,
    patch: Partial<Omit<PastPaperLog, 'id' | 'subject' | 'createdAt'>>,
  ) => void;
  onDeletePastPaperLog: (id: string) => void;
  onAddMistake: (entry: Omit<MistakeEntry, 'id' | 'createdAt'>) => void;
  onToggleMistakeReviewed: (id: string) => void;
  onDeleteMistake: (id: string) => void;
  onAddResource: (entry: Omit<ResourceLink, 'id' | 'createdAt'>) => void;
  onDeleteResource: (id: string) => void;
}

const STATUS_STYLE: Record<UnitStatus, string> = {
  Weak: 'border-white/10 bg-white/[0.03] text-[#71717A] font-normal',
  Rusty: 'border-white/16 bg-white/[0.06] text-[#A1A1AA] font-medium',
  Revising: 'border-white/24 bg-white/[0.11] text-[#E4E4E7] font-medium',
  Solid: 'border-white/50 bg-white text-[#0A0A0C] font-semibold',
};

export function SubjectView({
  subject,
  topicMedium,
  unitStatuses,
  sessions,
  pastPaperLogs,
  mistakes,
  resources,
  attempts,
  questionCountByUnit,
  onBack,
  onOpenSettings,
  onStartStudy,
  onOpenMcq,
  onUpdateUnit,
  onAddPastPaperLog,
  onUpdatePastPaperLog,
  onDeletePastPaperLog,
  onAddMistake,
  onToggleMistakeReviewed,
  onDeleteMistake,
  onAddResource,
  onDeleteResource,
}: SubjectViewProps) {
  const [activeTab, setActiveTab] = useState<SubjectSubTab>('syllabus');
  const [expandedUnitId, setExpandedUnitId] = useState<string | null>(null);

  const meta = SUBJECT_MAP[subject];
  const units = useMemo(() => getUnitsBySubject(subject), [subject]);

  const subjectSessions = useMemo(
    () =>
      sessions
        .filter((s) => s.subject === subject)
        .sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? '')),
    [sessions, subject],
  );

  const subjectPaperLogs = useMemo(
    () =>
      pastPaperLogs
        .filter((l) => l.subject === subject)
        .sort(
          (a, b) =>
            (b.dateKey ?? '').localeCompare(a.dateKey ?? '') ||
            (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
        ),
    [pastPaperLogs, subject],
  );

  const subjectMistakes = useMemo(
    () =>
      mistakes
        .filter((m) => m.subject === subject)
        .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')),
    [mistakes, subject],
  );

  const subjectResources = useMemo(
    () =>
      resources
        .filter((r) => r.subject === subject)
        .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')),
    [resources, subject],
  );

  const totalSubjectMinutes = useMemo(
    () => subjectSessions.reduce((sum, s) => sum + s.durationSeconds / 60, 0),
    [subjectSessions],
  );

  const solidCount = useMemo(
    () =>
      units.filter((u) => (unitStatuses[u.id]?.status ?? u.defaultStatus) === 'Solid').length,
    [units, unitStatuses],
  );

  return (
    <main className="relative z-10 mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-5 pb-16 pt-6 sm:px-8 sm:pt-8">
      {/* Minimal monochrome top header: <- Dashboard on left, tiny Settings gear on right */}
      <header className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={(e) => onBack(e.currentTarget)}
          className="obsidian-glass-interactive inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium text-[#A1A1AA] hover:text-white whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Dashboard</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open Settings"
          title="Settings"
          className="obsidian-glass-interactive inline-flex h-10 w-10 items-center justify-center rounded-full text-[#A1A1AA] hover:text-white shrink-0"
        >
          <Settings className="h-[17px] w-[17px]" />
        </button>
      </header>

      {/* Centered large bare white Subject title directly over the background */}
      <section className="mx-auto mt-10 flex w-full max-w-3xl flex-col items-center text-center sm:mt-14">
        <h1 className="text-[clamp(2.5rem,6vw,4.25rem)] font-extrabold leading-none tracking-[-0.045em] text-white">
          {meta.name}
        </h1>
        <p className="mt-3 text-xs font-medium tracking-[0.04em] text-[#A1A1AA] tabular-nums">
          {units.length} Syllabus Units
          <span className="mx-2 text-[#52525B]" aria-hidden="true">
            ·
          </span>
          {solidCount}/{units.length} solid
          {totalSubjectMinutes > 0 && (
            <>
              <span className="mx-2 text-[#52525B]" aria-hidden="true">
                ·
              </span>
              {formatMinutesHuman(totalSubjectMinutes)} logged
            </>
          )}
        </p>

        {/* Two large side-by-side tactile primary action buttons directly below */}
        <div className="mt-8 grid w-full grid-cols-1 gap-4 sm:grid-cols-2">
          {/* Left: Frosted white-tinted monochrome button with dark play icon and text */}
          <button
            type="button"
            onClick={(e) => onStartStudy(null, e.currentTarget)}
            className="group flex min-h-[104px] w-full items-center justify-between rounded-[24px] border border-white/45 bg-[#F4F4F5] px-6 py-5 text-left text-[#0A0A0C] shadow-[inset_0_1px_0_rgba(255,255,255,0.92),0_20px_48px_-26px_rgba(0,0,0,0.9)] transition-[background-color,transform] duration-[180ms] hover:bg-white active:scale-[0.985] sm:px-7"
          >
            <div>
              <span className="block text-lg font-bold tracking-[-0.02em] text-[#0A0A0C] sm:text-xl">
                Start Study Mode
              </span>
              <span className="mt-1 block text-xs font-medium text-[#52525B]">
                Focus timer · Offline ambient
              </span>
            </div>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0A0A0C] text-white transition-transform duration-[180ms] group-hover:scale-105">
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            </span>
          </button>

          {/* Right: Dark matte-obsidian button with subtle subtitle */}
          <button
            type="button"
            onClick={(e) => onOpenMcq('all', e.currentTarget)}
            className="obsidian-glass-interactive group flex min-h-[104px] w-full items-center justify-between rounded-[24px] px-6 py-5 text-left sm:px-7"
          >
            <div>
              <span className="block text-lg font-bold tracking-[-0.02em] text-white sm:text-xl">
                Past Paper Questions
              </span>
              <span className="mt-1 block text-xs font-medium text-[#A1A1AA]">
                Classified MCQs · Wiwarana
              </span>
            </div>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/14 bg-white/[0.06] text-white transition-colors duration-[180ms] group-hover:bg-white/14">
              <BookOpen className="h-4 w-4" />
            </span>
          </button>
        </div>
      </section>

      {/* Quietly tucked below with generous breathing room: one clean matte-obsidian panel */}
      <section
        aria-label="Subject workspace"
        className="obsidian-glass mt-12 rounded-[28px] p-5 sm:mt-14 sm:p-7"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-5">
          <MonochromeTabs
            aria-label="Subject sections"
            value={activeTab}
            onValueChange={(v) => setActiveTab(v as SubjectSubTab)}
            size="sm"
            options={[
              { value: 'syllabus', label: 'Syllabus Units' },
              { value: 'logs', label: 'Mistakes & Scores' },
              { value: 'stats', label: 'Stats' },
            ]}
          />
          <span className="text-xs text-[#71717A] tabular-nums">
            {activeTab === 'syllabus'
              ? 'Tap status to cycle · Tap row for notes'
              : activeTab === 'logs'
                ? `${subjectPaperLogs.length} scores · ${subjectMistakes.length} mistakes · ${subjectResources.length} links`
                : `${subjectSessions.length} completed sessions`}
          </span>
        </div>

        {/* TAB 1: Official Bilingual Syllabus Units (hairline-divided rows inside the single matte-obsidian panel) */}
        {activeTab === 'syllabus' && (
          <div className="mt-2 divide-y divide-white/[0.07]">
            {units.map((unit) => {
              const record = unitStatuses[unit.id];
              const status: UnitStatus = record?.status ?? unit.defaultStatus;
              const notes = record?.notes ?? '';
              const expanded = expandedUnitId === unit.id;
              const qCount = questionCountByUnit[unit.id] ?? 0;
              const title = getUnitTitle(unit, topicMedium);

              return (
                <div key={unit.id} className="py-3.5 first:pt-4 last:pb-1">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setExpandedUnitId(expanded ? null : unit.id)}
                      aria-expanded={expanded}
                      className="flex min-w-0 flex-1 items-center gap-4 text-left transition-colors duration-[180ms] hover:text-white"
                    >
                      <span className="w-6 shrink-0 font-mono text-xs font-medium text-[#52525B] tabular-nums">
                        {String(unit.order).padStart(2, '0')}
                      </span>
                      <span
                        className={`min-w-0 flex-1 text-sm font-medium text-white sm:text-[15px] ${
                          topicMedium === 'si' ? 'font-sinhala leading-relaxed' : ''
                        }`}
                      >
                        {title}
                      </span>
                      {expanded ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-[#71717A]" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-[#52525B]" />
                      )}
                    </button>

                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => onOpenMcq(unit.id, e.currentTarget)}
                        className="inline-flex h-8 items-center rounded-full border border-white/10 bg-white/[0.03] px-3 text-xs font-medium text-[#A1A1AA] transition-colors duration-[180ms] hover:border-white/22 hover:text-white whitespace-nowrap tabular-nums"
                      >
                        MCQs{qCount > 0 ? ` (${qCount})` : ''}
                      </button>

                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.94 }}
                        transition={SPRING_UI}
                        onClick={() =>
                          onUpdateUnit(unit.id, { status: cycleUnitStatus(status) })
                        }
                        aria-label={`Cycle mastery status for ${unit.title_en}, currently ${status}`}
                        className={`inline-flex h-8 min-w-[80px] items-center justify-center rounded-full border px-3 text-xs transition-colors duration-[180ms] whitespace-nowrap ${STATUS_STYLE[status]}`}
                      >
                        {status}
                      </motion.button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="mt-3.5 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 sm:ml-10">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#71717A]">
                        <span>{topicMedium === 'si' ? unit.title_en : unit.title_si}</span>
                        <button
                          type="button"
                          onClick={(e) => onStartStudy(unit.id, e.currentTarget)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-white hover:underline"
                        >
                          <Play className="h-3 w-3 fill-current" />
                          <span>Study this unit</span>
                        </button>
                      </div>
                      <label htmlFor={`unit-notes-${unit.id}`} className="sr-only">
                        Notes for {unit.title_en}
                      </label>
                      <textarea
                        id={`unit-notes-${unit.id}`}
                        rows={3}
                        value={notes}
                        onChange={(e) => onUpdateUnit(unit.id, { notes: e.target.value })}
                        placeholder="Add key formulas, weak subtopics, or past paper reminders for this unit..."
                        className="mt-2.5 w-full rounded-xl border border-white/10 bg-[#0A0A0C]/70 px-3.5 py-2.5 text-sm text-white placeholder:text-[#52525B] focus:border-white/25 focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 2: Mistakes & Scores (+ Resource Links Vault) */}
        {activeTab === 'logs' && (
          <div className="mt-5">
            <SubjectLogsTab
              subject={subject}
              topicMedium={topicMedium}
              pastPaperLogs={subjectPaperLogs}
              mistakes={subjectMistakes}
              resources={subjectResources}
              onAddPastPaperLog={onAddPastPaperLog}
              onUpdatePastPaperLog={onUpdatePastPaperLog}
              onDeletePastPaperLog={onDeletePastPaperLog}
              onAddMistake={onAddMistake}
              onToggleMistakeReviewed={onToggleMistakeReviewed}
              onDeleteMistake={onDeleteMistake}
              onAddResource={onAddResource}
              onDeleteResource={onDeleteResource}
            />
          </div>
        )}

        {/* TAB 3: Subject Stats (Pure Monochrome, ZERO Sliders) */}
        {activeTab === 'stats' && (
          <div className="mt-5">
            <SubjectStatsTab
              subject={subject}
              topicMedium={topicMedium}
              sessions={sessions}
              pastPaperLogs={pastPaperLogs}
              mistakes={mistakes}
              attempts={attempts}
            />
          </div>
        )}
      </section>
    </main>
  );
}
