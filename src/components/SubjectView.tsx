import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Play,
  Settings,
} from 'lucide-react';
import { MonochromeTabs } from './MonochromeTabs';
import { PastPaperLibrary } from './PastPaperLibrary';
import { SubjectLogsTab } from './SubjectLogsTab';
import { SubjectStatsTab } from './SubjectStatsTab';
import { SPRING_UI } from '../lib/motion';
import {
  SUBJECT_MAP,
  cycleUnitStatus,
  getUnitCodeLabel,
  getUnitTitle,
  getUnitsBySubject,
  normalizeUnitStatus,
} from '../data/syllabus';
import { isWiwaranaAllowedForSubject } from '../lib/paperPacks';
import {
  computeManualUnitStatusPatch,
  computeSubjectCoverage,
  computeSubtopicTogglePatch,
  getUnitSubtopicStats,
} from '../lib/syllabusProgress';
import { formatMinutesHuman } from '../lib/time';
import { getSubjectColorClasses } from '../theme/subjectColors';
import type {
  MistakeEntry,
  PaperAttempt,
  PaperPack,
  PastPaperLog,
  ResourceLink,
  StudySession,
  SubjectId,
  TopicMedium,
  UnitProgressRecord,
  UnitStatus,
} from '../types/lockin';

type SubjectSubTab = 'syllabus' | 'papers' | 'logs' | 'stats';

interface SubjectViewProps {
  subject: SubjectId;
  topicMedium: TopicMedium;
  unitStatuses: Record<string, UnitProgressRecord>;
  sessions: readonly StudySession[];
  pastPaperLogs: readonly PastPaperLog[];
  mistakes: readonly MistakeEntry[];
  resources: readonly ResourceLink[];
  paperPacks: readonly PaperPack[];
  paperPacksLoading: boolean;
  paperAttempts: readonly PaperAttempt[];
  isAdmin: boolean;
  isDemoMode?: boolean;
  userId: string | null;
  supabaseConfigured: boolean;
  isAuthenticated: boolean;
  onBack: (sourceEl: Element | null) => void;
  onOpenSessionLog: (subject: SubjectId) => void;
  onOpenSettings: () => void;
  onStartStudy: (unitId: string | null, sourceEl: Element | null) => void;
  onOpenPapersHub: (sourceEl: Element | null) => void;
  onStartPaper: (pack: PaperPack, sourceEl: Element | null) => void;
  onReviewPaper: (pack: PaperPack, attempt: PaperAttempt, sourceEl: Element | null) => void;
  onRefreshPaperPacks: () => void;
  onAdminUploadingChange?: (uploading: boolean) => void;
  onUpdateUnit: (
    unitId: string,
    patch: Partial<Pick<UnitProgressRecord, 'status' | 'notes' | 'subtopicProgress'>>,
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
  'Not Started': 'border-white/10 bg-white/[0.03] text-[#71717A] font-normal',
  Revising: 'border-white/24 bg-white/[0.11] text-[#E4E4E7] font-medium',
  Covered: 'border-white/50 bg-white text-[#0A0A0C] font-semibold',
};

export function SubjectView({
  subject,
  topicMedium,
  unitStatuses,
  sessions,
  pastPaperLogs,
  mistakes,
  resources,
  paperPacks,
  paperPacksLoading,
  paperAttempts,
  isAdmin,
  isDemoMode = false,
  userId,
  supabaseConfigured,
  isAuthenticated,
  onBack,
  onOpenSessionLog,
  onOpenSettings,
  onStartStudy,
  onOpenPapersHub,
  onStartPaper,
  onReviewPaper,
  onRefreshPaperPacks,
  onAdminUploadingChange,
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
  const subjColors = getSubjectColorClasses(subject);
  const allowWiwarana = isWiwaranaAllowedForSubject(subject);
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

  const subjectPacksCount = useMemo(
    () => paperPacks.filter((p) => p.subject === subject).length,
    [paperPacks, subject],
  );

  const totalSubjectMinutes = useMemo(
    () => subjectSessions.reduce((sum, s) => sum + s.durationSeconds / 60, 0),
    [subjectSessions],
  );

  const coverageStats = useMemo(
    () => computeSubjectCoverage(units, unitStatuses),
    [units, unitStatuses],
  );

  return (
    <main className="safe-page-lg relative z-10 mx-auto flex min-h-dvh w-full max-w-5xl flex-col">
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

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="subject-history-btn"
            onClick={() => onOpenSessionLog(subject)}
            aria-label={`Open ${meta.name} study sessions history`}
            className="obsidian-glass-interactive inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-[#A1A1AA] hover:text-white whitespace-nowrap"
          >
            <History className="h-3.5 w-3.5" />
            <span>History</span>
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
        </div>
      </header>

      {/* Centered large bare white Subject title directly over the background */}
      <section className="mx-auto mt-10 flex w-full max-w-3xl flex-col items-center text-center sm:mt-14">
        <span
          data-testid="subject-header-badge"
          className={`mb-3 inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-[10px] font-bold tracking-[0.14em] uppercase ${subjColors.pill}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${subjColors.dot}`} aria-hidden="true" />
          <span>{subjColors.shortTag}</span>
        </span>
        <h1 className="text-[clamp(2.5rem,6vw,4.25rem)] font-extrabold leading-none tracking-[-0.045em] text-white">
          {meta.name}
        </h1>
        <p className="mt-3 text-xs font-medium tracking-[0.04em] text-[#A1A1AA] tabular-nums">
          {units.length} Syllabus Units
          <span className="mx-2 text-[#52525B]" aria-hidden="true">
            ·
          </span>
          {coverageStats.coveredUnits}/{coverageStats.totalUnits} covered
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
                Focus timer · Ambient music
              </span>
            </div>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0A0A0C] text-white transition-transform duration-[180ms] group-hover:scale-105">
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            </span>
          </button>

          {/* Right: Dark matte-obsidian Start MCQ Mode CTA (Wiwarana mentioned strictly for Physics ONLY) */}
          <button
            type="button"
            onClick={(e) => onOpenPapersHub(e.currentTarget)}
            className="obsidian-glass-interactive group flex min-h-[104px] w-full items-center justify-between rounded-[24px] px-6 py-5 text-left sm:px-7"
          >
            <div>
              <span className="block text-lg font-bold tracking-[-0.02em] text-white sm:text-xl">
                Start MCQ Mode
              </span>
              <span className="mt-1 block text-xs font-medium text-[#A1A1AA]">
                {allowWiwarana ? 'Past paper MCQs with Wiwarana' : 'Past paper MCQs'}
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
        className="obsidian-glass mt-12 rounded-[28px] p-4 sm:mt-14 sm:p-7"
      >
        <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-4">
          <MonochromeTabs
            aria-label="Subject sections"
            value={activeTab}
            onValueChange={(v) => setActiveTab(v as SubjectSubTab)}
            activePillClassName={subjColors.tabActive}
            size="sm"
            fitMobile
            options={[
              { value: 'syllabus', label: 'Syllabus Units' },
              { value: 'papers', label: 'Past Papers' },
              { value: 'logs', label: 'Mistakes & Scores' },
              { value: 'stats', label: 'Stats' },
            ]}
          />
          <span className="text-xs text-[#71717A] tabular-nums">
            {activeTab === 'syllabus'
              ? 'Tap status to cycle · Tap row for notes'
              : activeTab === 'papers'
                ? `${subjectPacksCount} paper pack${subjectPacksCount === 1 ? '' : 's'}`
                : activeTab === 'logs'
                  ? `${subjectPaperLogs.length} scores · ${subjectMistakes.length} mistakes · ${subjectResources.length} links`
                  : `${subjectSessions.length} completed sessions`}
          </span>
        </div>

        {/* TAB 1: Official Bilingual NIE Syllabus Units — Coverage Tracker & Subtopics ONLY */}
        {activeTab === 'syllabus' && (
          <div className="mt-4">
            {/* Compact monochrome coverage progress bar + count */}
            <div
              data-testid="syllabus-coverage-summary"
              className="mb-3 rounded-2xl border border-white/[0.07] bg-white/[0.02] px-4 py-3"
            >
              <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
                <span className="min-w-0 flex-1 font-medium leading-relaxed text-white">
                  {coverageStats.coveredUnits} / {coverageStats.totalUnits} Covered
                  {coverageStats.revisingUnits > 0 ? (
                    <span className="ml-2 font-normal text-[#A1A1AA]">
                      · {coverageStats.revisingUnits} Revising
                    </span>
                  ) : null}
                  {coverageStats.totalSubtopics > 0 ? (
                    <span className="ml-2 font-normal text-[#71717A]">
                      · {coverageStats.coveredSubtopics}/{coverageStats.totalSubtopics} subtopics
                    </span>
                  ) : null}
                </span>
                <span
                  data-testid="syllabus-coverage-percent"
                  className="shrink-0 font-mono text-[#A1A1AA]"
                >
                  {coverageStats.percent}%
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${subjColors.bar}`}
                  style={{ width: `${coverageStats.percent}%` }}
                />
              </div>
            </div>

            <div className="divide-y divide-white/[0.07]">
              {units.map((unit) => {
                const record = unitStatuses[unit.id];
                const status: UnitStatus = normalizeUnitStatus(
                  record?.status ?? unit.defaultStatus,
                );
                const notes = record?.notes ?? '';
                const expanded = expandedUnitId === unit.id;
                const title = getUnitTitle(unit, topicMedium);
                const subtopicStats = getUnitSubtopicStats(unit, record);
                const hasSubtopics = subtopicStats.totalCount > 0;

                return (
                  <div
                    key={unit.id}
                    data-testid={`syllabus-unit-row-${unit.id}`}
                    className="py-3.5 first:pt-2 last:pb-1"
                  >
                    <div className="flex items-center justify-between gap-2.5 sm:gap-3">
                      <button
                        type="button"
                        onClick={() => setExpandedUnitId(expanded ? null : unit.id)}
                        aria-expanded={expanded}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left transition-colors duration-[180ms] hover:text-white sm:gap-4"
                      >
                        <span className="w-5 shrink-0 font-mono text-xs font-medium text-[#52525B] tabular-nums sm:w-6">
                          {getUnitCodeLabel(unit)}
                        </span>
                        <span
                          className={`min-w-0 flex-1 break-words text-sm font-medium text-white sm:text-[15px] ${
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
                        {hasSubtopics && (
                          <span
                            data-testid={`unit-subtopic-count-${unit.id}`}
                            className={`font-mono text-[11px] tabular-nums ${
                              subtopicStats.coveredCount === subtopicStats.totalCount
                                ? 'text-white'
                                : subtopicStats.coveredCount > 0
                                  ? 'text-[#D4D4D8]'
                                  : 'text-[#71717A]'
                            }`}
                          >
                            {subtopicStats.coveredCount}/{subtopicStats.totalCount}
                          </span>
                        )}

                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.94 }}
                          transition={SPRING_UI}
                          data-testid={`unit-status-pill-${unit.id}`}
                          onClick={() => {
                            const nextStatus = cycleUnitStatus(status);
                            const patch = computeManualUnitStatusPatch(unit, record, nextStatus);
                            onUpdateUnit(unit.id, patch);
                          }}
                          aria-label={`Cycle coverage status for ${unit.title_en}, currently ${status}`}
                          className={`inline-flex h-8 min-w-[88px] shrink-0 items-center justify-center rounded-full border px-2.5 text-[11px] transition-colors duration-[180ms] whitespace-nowrap sm:min-w-[96px] sm:px-3 sm:text-xs ${STATUS_STYLE[status]}`}
                        >
                          {status}
                        </motion.button>
                      </div>
                    </div>

                    {expanded && (
                      <div
                        data-testid={`unit-expanded-${unit.id}`}
                        className="mt-3.5 overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3 sm:ml-10 sm:p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#71717A]">
                          <p className="min-w-0 break-words">
                            {topicMedium === 'si' ? unit.title_en : unit.title_si}
                          </p>
                          {hasSubtopics && (
                            <span className="shrink-0 font-mono text-[11px] text-[#A1A1AA] tabular-nums">
                              {subtopicStats.coveredCount}/{subtopicStats.totalCount} covered
                            </span>
                          )}
                        </div>

                        {hasSubtopics && (
                          <div
                            data-testid={`unit-subtopics-list-${unit.id}`}
                            className={`mt-3 divide-y divide-white/[0.06] overflow-x-hidden rounded-xl border border-white/[0.08] bg-[#0A0A0C]/45 ${
                              unit.subtopics.length > 12
                                ? 'max-h-[420px] overflow-y-auto overscroll-contain'
                                : 'overflow-hidden'
                            }`}
                          >
                            {unit.subtopics.map((subtopic) => {
                              const checked = Boolean(subtopicStats.progressMap[subtopic.id]);
                              return (
                                <button
                                  key={subtopic.id}
                                  type="button"
                                  role="checkbox"
                                  aria-checked={checked}
                                  data-testid={`subtopic-toggle-${subtopic.id}`}
                                  onClick={() => {
                                    const patch = computeSubtopicTogglePatch(
                                      unit,
                                      record,
                                      subtopic.id,
                                    );
                                    onUpdateUnit(unit.id, patch);
                                  }}
                                  className="flex w-full items-start gap-3 px-3 py-2.5 text-left transition-colors duration-[160ms] hover:bg-white/[0.04] active:bg-white/[0.06]"
                                >
                                  <span
                                    aria-hidden="true"
                                    className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[6px] border transition-colors duration-[160ms] ${
                                      checked
                                        ? subjColors.check
                                        : 'border-white/25 bg-white/[0.03] text-transparent'
                                    }`}
                                  >
                                    <Check className="h-3 w-3 stroke-[2.75]" />
                                  </span>
                                  <span
                                    className={`min-w-0 flex-1 break-words text-[13px] leading-snug sm:text-sm ${
                                      topicMedium === 'si' ? 'font-sinhala' : ''
                                    } ${checked ? 'text-[#A1A1AA]' : 'text-white'}`}
                                  >
                                    {topicMedium === 'si' ? subtopic.title_si : subtopic.title_en}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <label htmlFor={`unit-notes-${unit.id}`} className="sr-only">
                          Notes for {unit.title_en}
                        </label>
                        <textarea
                          id={`unit-notes-${unit.id}`}
                          rows={3}
                          value={notes}
                          onChange={(e) => onUpdateUnit(unit.id, { notes: e.target.value })}
                          placeholder="Add key formulas, weak subtopics, or revision notes for this unit..."
                          className="mt-3 w-full rounded-xl border border-white/10 bg-[#0A0A0C]/70 px-3.5 py-2.5 text-sm text-white placeholder:text-[#52525B] focus:border-white/25 focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: Year-Grouped Image-Pack Past Papers Library */}
        {activeTab === 'papers' && (
          <div className="mt-5">
            <PastPaperLibrary
              subject={subject}
              packs={paperPacks}
              loading={paperPacksLoading}
              attempts={paperAttempts}
              isAdmin={isAdmin}
              isDemoMode={isDemoMode}
              userId={userId}
              supabaseConfigured={supabaseConfigured}
              isAuthenticated={isAuthenticated}
              onStartPaper={onStartPaper}
              onReviewPaper={onReviewPaper}
              onPacksChanged={onRefreshPaperPacks}
              onUploadingChange={onAdminUploadingChange}
            />
          </div>
        )}

        {/* TAB 3: Mistakes & Scores (+ Resource Links Vault) */}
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

        {/* TAB 4: Subject Stats (Pure Monochrome, ZERO Sliders) */}
        {activeTab === 'stats' && (
          <div className="mt-5">
            <SubjectStatsTab
              subject={subject}
              topicMedium={topicMedium}
              sessions={sessions}
              pastPaperLogs={pastPaperLogs}
              mistakes={mistakes}
            />
          </div>
        )}
      </section>
    </main>
  );
}
