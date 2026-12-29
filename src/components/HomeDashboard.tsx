import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowUpRight,
  Bell,
  CalendarRange,
  History,
  Music2,
  Settings,
  Smartphone,
  X,
} from 'lucide-react';
import { RollingNumber } from './RollingNumber';
import { DashboardThisWeekCard } from './DashboardThisWeekCard';
import { WorkedHoursChart } from './WorkedHoursChart';
import { ConsistencyHeatmapCard } from './ConsistencyHeatmapCard';
import { TodoListCard } from './TodoListCard';
import { SUBJECT_LIST, getUnitsBySubject } from '../data/syllabus';
import {
  ANDROID_APK_DOWNLOAD_URL,
  isAndroidWebEnvironment,
} from '../lib/androidAppBanner';
import {
  computeDailyStudyBreakdown,
  getColomboCurrentYearMonth,
  type YearMonth,
} from '../lib/monthlyAnalytics';
import {
  loadSpotifyBannerDismissed,
  saveSpotifyBannerDismissed,
  shouldShowSpotifyConnectBanner,
} from '../lib/spotify';
import { sanitizeHomeCardOrder } from '../lib/storage';
import {
  resolveLiveStudyNotificationBanner,
  studyNotificationBridge,
  type StudyNotificationStatus,
} from '../lib/studyNotificationBridge';
import { computeSubjectCoverage } from '../lib/syllabusProgress';
import { subscribeToAppResume } from '../lib/wallClockTimer';
import { isCapacitorAndroid } from '../lib/widgetBridge';
import { getSubjectColorClasses } from '../theme/subjectColors';
import type {
  HomeCardSectionId,
  HomeCardsConfig,
  PaperPack,
  SpotifyTier,
  StudySession,
  SubjectId,
  TodoItem,
  TopicMedium,
  UnitProgressRecord,
  WeeklyPlanBlock,
} from '../types/lockin';
import { formatDashboardGreeting } from '../lib/authValidation';
import {
  PERMANENT_EXAM_DATE,
  formatMinutesHuman,
  getColomboDateKey,
  getColomboDisplayStamp,
  getDaysUntilExam,
} from '../lib/time';

interface HomeDashboardProps {
  userId: string | null;
  isDemoMode?: boolean;
  demoBlocks?: readonly WeeklyPlanBlock[];
  onDemoSaveBlock?: (block: WeeklyPlanBlock, isNew: boolean) => void;
  onDemoDeleteBlock?: (blockId: string) => void;
  displayName: string | null;
  topicMedium: TopicMedium;
  homeCards: HomeCardsConfig;
  homeCardOrder: readonly HomeCardSectionId[];
  sessions: readonly StudySession[];
  unitStatuses: Record<string, UnitProgressRecord>;
  paperPacks: readonly PaperPack[];
  todos: readonly TodoItem[];
  spotifyTier: SpotifyTier;
  spotifyConnecting: boolean;
  onConnectSpotify: () => void;
  onAddTodo: (text: string) => void;
  onToggleTodo: (id: string) => void;
  onDeleteTodo: (id: string) => void;
  onOpenSubject: (subject: SubjectId, sourceEl: Element | null) => void;
  onOpenWeekPlanner: (sourceEl: Element | null) => void;
  onStartPlannerBlock: (block: WeeklyPlanBlock, sourceEl: Element | null) => void;
  onOpenSessionLog: () => void;
  onOpenSettings: () => void;
}

export function HomeDashboard({
  userId,
  isDemoMode = false,
  demoBlocks,
  onDemoSaveBlock,
  onDemoDeleteBlock,
  displayName,
  topicMedium,
  homeCards,
  homeCardOrder,
  sessions,
  unitStatuses,
  paperPacks,
  todos,
  spotifyTier,
  spotifyConnecting,
  onConnectSpotify,
  onAddTodo,
  onToggleTodo,
  onDeleteTodo,
  onOpenSubject,
  onOpenWeekPlanner,
  onStartPlannerBlock,
  onOpenSessionLog,
  onOpenSettings,
}: HomeDashboardProps) {
  const [spotifyBannerDismissed, setSpotifyBannerDismissed] = useState<boolean>(() =>
    isDemoMode ? true : loadSpotifyBannerDismissed(),
  );
  // Session-only dismiss state (no localStorage — reappears on next page reload)
  const [androidBannerDismissed, setAndroidBannerDismissed] = useState<boolean>(false);
  const [androidBannerEligible] = useState<boolean>(() => isAndroidWebEnvironment());
  // Native Android APK-only live study notification banner (session-only dismiss via React state)
  const [isAndroidApk] = useState<boolean>(() => isCapacitorAndroid());
  const [liveNotifBannerDismissed, setLiveNotifBannerDismissed] = useState<boolean>(false);
  const [liveNotifStatus, setLiveNotifStatus] = useState<StudyNotificationStatus | null>(null);
  const [analyticsMonth, setAnalyticsMonth] = useState<YearMonth>(() =>
    getColomboCurrentYearMonth(),
  );
  const [todayDateKey, setTodayDateKey] = useState<string>(() => getColomboDateKey());

  // Automatically roll over today's counters at Asia/Colombo midnight without needing a reload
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

  // Native Android APK only: check live study notification permission/promotion status & re-check on resume
  useEffect(() => {
    if (!isAndroidApk || isDemoMode) return;
    let active = true;
    const refreshStatus = () => {
      void studyNotificationBridge.getStatus().then((res) => {
        if (active) setLiveNotifStatus(res);
      });
    };
    refreshStatus();
    const unsubscribeResume = subscribeToAppResume(refreshStatus);
    return () => {
      active = false;
      unsubscribeResume();
    };
  }, [isAndroidApk, isDemoMode]);

  const daysLeft = getDaysUntilExam(PERMANENT_EXAM_DATE);
  const colomboStamp = getColomboDisplayStamp();
  const showSpotifyBanner =
    !isDemoMode && shouldShowSpotifyConnectBanner(spotifyTier, spotifyBannerDismissed);
  const showAndroidApkBanner = androidBannerEligible && !androidBannerDismissed;
  const liveNotifBanner = resolveLiveStudyNotificationBanner({
    isAndroidApk,
    isDemoMode,
    dismissed: liveNotifBannerDismissed,
    status: liveNotifStatus,
  });

  const todayBreakdown = useMemo(
    () => computeDailyStudyBreakdown(sessions, todayDateKey),
    [sessions, todayDateKey],
  );

  const handleDismissSpotifyBanner = () => {
    if (!isDemoMode) {
      saveSpotifyBannerDismissed();
    }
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
    if (sectionId === 'weekPlanner') {
      if (!homeCards.weekPlanner) return null;
      return (
        <div key="weekPlanner" data-testid="home-section-week-planner">
          <DashboardThisWeekCard
            userId={userId}
            isDemoMode={isDemoMode}
            demoBlocks={demoBlocks}
            onDemoSaveBlock={onDemoSaveBlock}
            onDemoDeleteBlock={onDemoDeleteBlock}
            topicMedium={topicMedium}
            paperPacks={paperPacks}
            onOpenWeekPlanner={onOpenWeekPlanner}
            onStartBlock={onStartPlannerBlock}
          />
        </div>
      );
    }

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
    <main className="safe-page relative z-10 mx-auto flex min-h-dvh w-full max-w-5xl flex-col">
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

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="home-week-planner-btn"
            onClick={(e) => onOpenWeekPlanner(e.currentTarget)}
            className="obsidian-glass-interactive inline-flex h-10 items-center gap-2 rounded-full px-3.5 text-xs font-medium text-[#D4D4D8] hover:text-white whitespace-nowrap shrink-0"
          >
            <CalendarRange className="h-3.5 w-3.5 text-[#A1A1AA]" aria-hidden="true" />
            <span>Week Planner</span>
          </button>

          <button
            type="button"
            data-testid="home-history-btn"
            onClick={onOpenSessionLog}
            aria-label="History / Manage"
            title="History / Manage"
            className="obsidian-glass-interactive inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/5 text-xs font-medium text-[#D4D4D8] hover:text-white whitespace-nowrap shrink-0 sm:w-auto sm:gap-2 sm:px-3.5"
          >
            <History className="h-3.5 w-3.5 text-[#A1A1AA]" aria-hidden="true" />
            <span className="hidden sm:inline">History</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open Settings"
            title="Settings"
            className="obsidian-glass-interactive inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#A1A1AA] hover:text-white"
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

      {/* Compact dismissible Install native Android app banner (Android browser & PWA only; never inside Capacitor APK, desktop, or iOS) */}
      {showAndroidApkBanner && (
        <div
          role="region"
          aria-label="Install native Android app"
          data-testid="home-android-apk-banner"
          className={`mx-auto flex w-full max-w-3xl items-center justify-between gap-3 rounded-xl border border-white/15 bg-[#0A0A0E] px-4 py-2 ${
            showSpotifyBanner ? 'mt-2.5' : 'mt-4'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Smartphone className="h-4 w-4 shrink-0 text-[#A1A1AA]" aria-hidden="true" />
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold leading-snug text-white">
                Install native Android app
              </p>
              <p className="truncate text-[11px] leading-snug text-[#A1A1AA]">
                Home-screen widget &amp; faster native feel
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <a
              href={ANDROID_APK_DOWNLOAD_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="home-android-apk-download-btn"
              className="inline-flex h-7 items-center justify-center rounded-full bg-white px-3.5 text-xs font-semibold text-[#0A0A0C] whitespace-nowrap transition-colors duration-[180ms] hover:bg-[#E4E4E7]"
            >
              Download APK
            </a>
            <button
              type="button"
              onClick={() => setAndroidBannerDismissed(true)}
              aria-label="Dismiss native Android app banner"
              data-testid="home-android-apk-dismiss-btn"
              className="flex h-7 w-7 items-center justify-center rounded-full text-[#71717A] transition-colors duration-[180ms] hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Compact dismissible Enable Live Study Notifications banner (native Android APK only; hidden on web/PWA/desktop & Demo Mode) */}
      {liveNotifBanner.visible && liveNotifBanner.action && (
        <div
          role="region"
          aria-label="Enable Live Study Notifications"
          data-testid="home-live-notif-banner"
          className={`mx-auto flex w-full max-w-3xl items-center justify-between gap-3 rounded-xl border border-white/15 bg-[#0A0A0E] px-4 py-2 ${
            showSpotifyBanner || showAndroidApkBanner ? 'mt-2.5' : 'mt-4'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Bell className="h-4 w-4 shrink-0 text-[#A1A1AA]" aria-hidden="true" />
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold leading-snug text-white">
                {liveNotifBanner.title}
              </p>
              <p className="truncate text-[11px] leading-snug text-[#A1A1AA]">
                {liveNotifBanner.subtext}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-testid="home-live-notif-enable-btn"
              onClick={() => {
                if (liveNotifBanner.action === 'openNotificationSettings') {
                  void studyNotificationBridge.openNotificationSettings();
                } else {
                  void studyNotificationBridge.openPromotionSettings();
                }
              }}
              className="inline-flex h-7 items-center justify-center rounded-full bg-white px-3.5 text-xs font-semibold text-[#0A0A0C] whitespace-nowrap transition-colors duration-[180ms] hover:bg-[#E4E4E7]"
            >
              Enable
            </button>
            <button
              type="button"
              onClick={() => setLiveNotifBannerDismissed(true)}
              aria-label="Dismiss live study notification banner"
              data-testid="home-live-notif-dismiss-btn"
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
        <div
          data-testid="home-worked-today-pill"
          className="mt-3 inline-flex items-center justify-center rounded-full border border-white/12 bg-white/5 px-3 py-1 text-xs text-zinc-300 tabular-nums"
        >
          {formatMinutesHuman(todayBreakdown.totalMinutes)} Worked Today
        </div>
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
            const todayMins = todayBreakdown.bySubject[subject.id];
            const coverage = computeSubjectCoverage(getUnitsBySubject(subject.id), unitStatuses);
            const subjColors = getSubjectColorClasses(subject.id);
            return (
              <button
                key={subject.id}
                type="button"
                onClick={(e) => onOpenSubject(subject.id, e.currentTarget)}
                className="obsidian-glass-interactive group relative flex min-h-[132px] w-full flex-col justify-between rounded-[24px] p-5 text-left sm:min-h-[144px] sm:p-6"
              >
                <div className="flex items-start justify-between gap-3">
                  <span
                    data-testid={`dashboard-subject-pill-${subject.id}`}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold tracking-[0.12em] uppercase ${subjColors.pill}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${subjColors.dot}`}
                      aria-hidden="true"
                    />
                    <span>{subjColors.shortTag}</span>
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      data-testid={`dashboard-subject-today-${subject.id}`}
                      className={
                        todayMins > 0
                          ? `text-xs font-medium tabular-nums ${subjColors.text}`
                          : 'text-xs text-zinc-500 tabular-nums'
                      }
                    >
                      {todayMins > 0 ? `${formatMinutesHuman(todayMins)} today` : '0m today'}
                    </span>
                    <ArrowUpRight className="h-5 w-5 text-[#52525B] transition-transform duration-[180ms] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white" />
                  </div>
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
                  <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
                    <div
                      className={`h-full rounded-full transition-[width] duration-300 ${subjColors.bar}`}
                      style={{ width: `${coverage.percent}%` }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. Reorderable dashboard sections below pinned Countdown & Subjects (Week Planner · Analytics · To-Do) */}
      <div data-testid="home-reorderable-sections">
        {orderedSections.map((sectionId) => renderSection(sectionId))}
      </div>
    </main>
  );
}
