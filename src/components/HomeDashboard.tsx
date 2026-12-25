import { useState, type ReactNode } from 'react';
import { ArrowUpRight, Music2, Settings, X } from 'lucide-react';
import { RollingNumber } from './RollingNumber';
import { WorkedHoursChart } from './WorkedHoursChart';
import { ConsistencyHeatmapCard } from './ConsistencyHeatmapCard';
import { TodoListCard } from './TodoListCard';
import { SUBJECT_LIST } from '../data/syllabus';
import {
  getColomboCurrentYearMonth,
  type YearMonth,
} from '../lib/monthlyAnalytics';
import {
  loadSpotifyBannerDismissed,
  saveSpotifyBannerDismissed,
  shouldShowSpotifyConnectBanner,
} from '../lib/spotify';
import { sanitizeHomeCardOrder } from '../lib/storage';
import type {
  HomeCardSectionId,
  HomeCardsConfig,
  SpotifyTier,
  StudySession,
  SubjectId,
  TodoItem,
} from '../types/lockin';
import { formatDashboardGreeting } from '../lib/authValidation';
import {
  PERMANENT_EXAM_DATE,
  formatMinutesHuman,
  getColomboDisplayStamp,
  getDaysUntilExam,
} from '../lib/time';

interface HomeDashboardProps {
  displayName: string | null;
  homeCards: HomeCardsConfig;
  homeCardOrder: readonly HomeCardSectionId[];
  sessions: readonly StudySession[];
  todos: readonly TodoItem[];
  spotifyTier: SpotifyTier;
  spotifyConnecting: boolean;
  onConnectSpotify: () => void;
  onAddTodo: (text: string) => void;
  onToggleTodo: (id: string) => void;
  onDeleteTodo: (id: string) => void;
  onOpenSubject: (subject: SubjectId, sourceEl: Element | null) => void;
  onOpenSessionLog: () => void;
  onOpenSettings: () => void;
}

export function HomeDashboard({
  displayName,
  homeCards,
  homeCardOrder,
  sessions,
  todos,
  spotifyTier,
  spotifyConnecting,
  onConnectSpotify,
  onAddTodo,
  onToggleTodo,
  onDeleteTodo,
  onOpenSubject,
  onOpenSessionLog,
  onOpenSettings,
}: HomeDashboardProps) {
  const [spotifyBannerDismissed, setSpotifyBannerDismissed] = useState<boolean>(() =>
    loadSpotifyBannerDismissed(),
  );
  const [analyticsMonth, setAnalyticsMonth] = useState<YearMonth>(() =>
    getColomboCurrentYearMonth(),
  );
  const daysLeft = getDaysUntilExam(PERMANENT_EXAM_DATE);
  const colomboStamp = getColomboDisplayStamp();
  const showSpotifyBanner = shouldShowSpotifyConnectBanner(spotifyTier, spotifyBannerDismissed);

  const handleDismissSpotifyBanner = () => {
    saveSpotifyBannerDismissed();
    setSpotifyBannerDismissed(true);
  };

  const subjectMinutes = (subject: SubjectId) =>
    sessions
      .filter((s) => s.subject === subject)
      .reduce((acc, s) => acc + s.durationSeconds / 60, 0);

  const showCountdown = homeCards.countdown;
  const showWorkedHours = homeCards.workedHours;
  const showHeatmap = homeCards.heatmap;
  const showAnalyticsRow = showWorkedHours || showHeatmap;
  const showBothAnalytics = showWorkedHours && showHeatmap;
  const orderedSections = sanitizeHomeCardOrder(homeCardOrder);

  const renderSection = (sectionId: HomeCardSectionId): ReactNode => {
    if (sectionId === 'analytics') {
      if (!showAnalyticsRow) return null;
      return (
        <section
          key="analytics"
          aria-label="Worked Hours and Consistency"
          data-testid="home-section-analytics"
          className={`mt-5 grid grid-cols-1 items-stretch gap-5 ${
            showBothAnalytics ? 'lg:grid-cols-12' : ''
          }`}
        >
          {showWorkedHours && (
            <div
              data-testid="home-worked-hours-slot"
              className={showBothAnalytics ? 'lg:col-span-7' : 'w-full'}
            >
              <WorkedHoursChart
                sessions={sessions}
                onOpenHistory={onOpenSessionLog}
                selectedMonth={analyticsMonth}
                onSelectMonth={setAnalyticsMonth}
              />
            </div>
          )}
          {showHeatmap && (
            <div
              data-testid="home-heatmap-slot"
              className={showBothAnalytics ? 'lg:col-span-5' : 'w-full'}
            >
              <ConsistencyHeatmapCard
                sessions={sessions}
                selectedMonth={analyticsMonth}
                onSelectMonth={setAnalyticsMonth}
              />
            </div>
          )}
        </section>
      );
    }

    if (!homeCards.todos) return null;
    return (
      <section
        key="todos"
        aria-label="To-Do"
        data-testid="home-section-todos"
        className="mt-5"
      >
        <TodoListCard
          todos={todos}
          onAdd={onAddTodo}
          onToggle={onToggleTodo}
          onDelete={onDeleteTodo}
        />
      </section>
    );
  };

  return (
    <main className="relative z-10 mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-5 pb-14 pt-5 sm:px-8 sm:pt-6">
      {/* Quiet top bar: LockIn 27 wordmark on left, single Settings gear on right */}
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <span className="text-sm font-bold tracking-[-0.02em] text-white whitespace-nowrap shrink-0">
            LockIn 27
          </span>
          <span className="hidden text-xs text-[#52525B] sm:inline" aria-hidden="true">
            ·
          </span>
          <span className="hidden text-xs text-[#A1A1AA] tabular-nums sm:inline">
            {colomboStamp}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open Settings"
          title="Settings"
          className="obsidian-glass-interactive inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#A1A1AA] hover:text-white"
        >
          <Settings className="h-[17px] w-[17px]" />
        </button>
      </header>

      {/* Subtle dismissible Connect Spotify banner (only when disconnected & not dismissed) */}
      {showSpotifyBanner && (
        <div
          role="region"
          aria-label="Connect Spotify"
          data-testid="home-spotify-banner"
          className="obsidian-glass mx-auto mt-4 flex w-full max-w-3xl items-center justify-between gap-3 rounded-2xl border border-white/10 px-4 py-2 sm:rounded-full"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Music2 className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" aria-hidden="true" />
            <p className="truncate text-xs text-[#D4D4D8]">
              Control Spotify directly inside Study Mode — connect your account.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={spotifyConnecting}
              onClick={onConnectSpotify}
              className="inline-flex h-7 items-center justify-center rounded-full bg-white px-3.5 text-xs font-semibold text-[#0A0A0C] whitespace-nowrap transition-colors duration-[180ms] hover:bg-[#E4E4E7] disabled:opacity-50"
            >
              {spotifyConnecting ? 'Connecting…' : 'Connect'}
            </button>
            <button
              type="button"
              onClick={handleDismissSpotifyBanner}
              aria-label="Dismiss Spotify banner"
              className="flex h-7 w-7 items-center justify-center rounded-full text-[#71717A] transition-colors duration-[180ms] hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 1. Pinned at very top: Minimal Greeting + Bare 2027 A/L Exam Countdown (compact scale for single-screen fit) */}
      <section
        aria-label="2027 A/L Exam Countdown"
        data-testid="home-countdown-pinned"
        className="mt-3 flex flex-col items-center justify-center py-2 text-center sm:mt-4 sm:py-2.5"
      >
        <p
          data-testid="home-greeting"
          className="text-sm font-medium tracking-[-0.01em] text-[#D4D4D8] sm:text-base"
        >
          {formatDashboardGreeting(displayName)}
        </p>
        {showCountdown && (
          <>
            <p className="mt-2 text-[11px] font-medium tracking-[0.2em] text-[#A1A1AA] uppercase">
              2027 G.C.E. A/L Countdown
            </p>
            <div className="mt-1.5 flex items-baseline justify-center gap-2.5 sm:gap-3">
              <RollingNumber
                value={daysLeft}
                ariaLabel={`${daysLeft} days until 2027 A/L exam`}
                className="text-5xl font-extrabold leading-none tracking-[-0.04em] text-white sm:text-6xl"
              />
              <span className="text-base font-medium tracking-tight text-[#A1A1AA] sm:text-xl">
                days
              </span>
            </div>
          </>
        )}
      </section>

      {/* 2. Pinned directly below Countdown: Three Big Subject Buttons — Biology · Chemistry · Physics */}
      <section
        aria-label="Subjects"
        data-testid="home-subjects-pinned"
        className="mt-4 sm:mt-5"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {SUBJECT_LIST.map((subject) => {
            const mins = subjectMinutes(subject.id);
            return (
              <button
                key={subject.id}
                type="button"
                onClick={(e) => onOpenSubject(subject.id, e.currentTarget)}
                className="obsidian-glass-interactive group relative flex min-h-[132px] w-full flex-col justify-between rounded-[24px] p-5 text-left sm:min-h-[144px] sm:p-6"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="text-xs font-medium tracking-[0.14em] text-[#71717A] transition-colors group-hover:text-[#A1A1AA]">
                    {subject.shortCode}
                  </span>
                  <ArrowUpRight className="h-5 w-5 text-[#52525B] transition-transform duration-[180ms] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white" />
                </div>

                <div>
                  <h2 className="text-2xl font-bold tracking-[-0.03em] text-white sm:text-[1.7rem]">
                    {subject.name}
                  </h2>
                  <p className="mt-1 text-xs text-[#A1A1AA] tabular-nums">
                    {subject.unitCount} units
                    <span className="mx-1.5 text-[#52525B]" aria-hidden="true">
                      ·
                    </span>
                    {formatMinutesHuman(mins)} logged
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. Reorderable dashboard sections below pinned Countdown & Subjects (Analytics · To-Do) */}
      <div data-testid="home-reorderable-sections">
        {orderedSections.map((sectionId) => renderSection(sectionId))}
      </div>
    </main>
  );
}
