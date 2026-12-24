import { useState, type ReactNode } from 'react';
import { ArrowUpRight, Music2, Settings, SlidersHorizontal, X } from 'lucide-react';
import { RollingNumber } from './RollingNumber';
import { WorkedHoursChart } from './WorkedHoursChart';
import { ConsistencyHeatmapCard } from './ConsistencyHeatmapCard';
import { TodoListCard } from './TodoListCard';
import { SUBJECT_LIST } from '../data/syllabus';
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
import {
  formatMinutesHuman,
  getColomboDisplayStamp,
  getDaysUntilExam,
} from '../lib/time';

interface HomeDashboardProps {
  examDate: string;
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
  onOpenSettings: () => void;
  onOpenCustomize: () => void;
}

export function HomeDashboard({
  examDate,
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
  onOpenSettings,
  onOpenCustomize,
}: HomeDashboardProps) {
  const [spotifyBannerDismissed, setSpotifyBannerDismissed] = useState<boolean>(() =>
    loadSpotifyBannerDismissed(),
  );
  const daysLeft = getDaysUntilExam(examDate);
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
    if (sectionId === 'countdown') {
      if (!showCountdown) return null;
      return (
        <section
          key="countdown"
          aria-label="2027 A/L Exam Countdown"
          data-testid="home-section-countdown"
          className="mt-6 flex flex-col items-center justify-center py-6 text-center sm:py-9"
        >
          <p className="text-[11px] font-medium tracking-[0.2em] text-[#A1A1AA] uppercase">
            2027 G.C.E. A/L Countdown
          </p>
          <div className="mt-3 flex items-baseline justify-center gap-3 sm:gap-4">
            <RollingNumber
              value={daysLeft}
              ariaLabel={`${daysLeft} days until 2027 A/L exam`}
              className="text-[clamp(4.75rem,13vw,8.75rem)] font-extrabold leading-none tracking-[-0.05em] text-white"
            />
            <span className="text-lg font-medium tracking-tight text-[#A1A1AA] sm:text-2xl">
              days
            </span>
          </div>
          <p className="mt-3.5 text-xs text-[#52525B] tabular-nums">
            Target {examDate} · Asia/Colombo (+05:30)
          </p>
        </section>
      );
    }

    if (sectionId === 'analytics') {
      if (!showAnalyticsRow) return null;
      return (
        <section
          key="analytics"
          aria-label="Worked Hours and Consistency"
          data-testid="home-section-analytics"
          className={`mt-6 grid grid-cols-1 items-stretch gap-5 ${
            showBothAnalytics ? 'lg:grid-cols-12' : ''
          }`}
        >
          {showWorkedHours && (
            <div
              data-testid="home-worked-hours-slot"
              className={showBothAnalytics ? 'lg:col-span-7' : 'w-full'}
            >
              <WorkedHoursChart sessions={sessions} />
            </div>
          )}
          {showHeatmap && (
            <div
              data-testid="home-heatmap-slot"
              className={showBothAnalytics ? 'lg:col-span-5' : 'w-full'}
            >
              <ConsistencyHeatmapCard sessions={sessions} />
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
        className="mt-6"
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
    <main className="relative z-10 mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-5 pb-16 pt-6 sm:px-8 sm:pt-8">
      {/* Quiet top bar: LockIn 27 wordmark on left, Customize icon + Settings gear on right */}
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

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenCustomize}
            aria-label="Customize Home Dashboard Cards"
            title="Customize Home Dashboard Cards"
            className="obsidian-glass-interactive inline-flex h-10 w-10 items-center justify-center rounded-full text-[#A1A1AA] hover:text-white"
          >
            <SlidersHorizontal className="h-[16px] w-[16px]" />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open Settings"
            title="Settings"
            className="obsidian-glass-interactive inline-flex h-10 w-10 items-center justify-center rounded-full text-[#A1A1AA] hover:text-white"
          >
            <Settings className="h-[17px] w-[17px]" />
          </button>
        </div>
      </header>

      {/* Subtle dismissible Connect Spotify banner (only when disconnected & not dismissed) */}
      {showSpotifyBanner && (
        <div
          role="region"
          aria-label="Connect Spotify"
          data-testid="home-spotify-banner"
          className="obsidian-glass mx-auto mt-5 flex w-full max-w-3xl items-center justify-between gap-3 rounded-2xl border border-white/10 px-4 py-2.5 sm:rounded-full"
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

      {/* Permanently pinned at top: Three Big Subject Buttons — Biology · Chemistry · Physics */}
      <section
        aria-label="Subjects"
        data-testid="home-subjects-pinned"
        className="mt-7 sm:mt-9"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {SUBJECT_LIST.map((subject) => {
            const mins = subjectMinutes(subject.id);
            return (
              <button
                key={subject.id}
                type="button"
                onClick={(e) => onOpenSubject(subject.id, e.currentTarget)}
                className="obsidian-glass-interactive group relative flex min-h-[148px] w-full flex-col justify-between rounded-[24px] p-6 text-left sm:min-h-[164px] sm:p-7"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="text-xs font-medium tracking-[0.14em] text-[#71717A] transition-colors group-hover:text-[#A1A1AA]">
                    {subject.shortCode}
                  </span>
                  <ArrowUpRight className="h-5 w-5 text-[#52525B] transition-transform duration-[180ms] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white" />
                </div>

                <div>
                  <h2 className="text-2xl font-bold tracking-[-0.03em] text-white sm:text-[1.75rem]">
                    {subject.name}
                  </h2>
                  <p className="mt-1.5 text-xs text-[#A1A1AA] tabular-nums">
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

      {/* Reorderable dashboard sections below pinned Subjects (Countdown · Analytics · To-Do) */}
      <div data-testid="home-reorderable-sections">
        {orderedSections.map((sectionId) => renderSection(sectionId))}
      </div>
    </main>
  );
}
