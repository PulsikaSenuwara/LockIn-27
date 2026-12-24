import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { Analytics } from '@vercel/analytics/react';
import { MonochromeBackdrop } from './components/MonochromeBackdrop';
import { MonochromeGalaxyBackdrop } from './components/MonochromeGalaxyBackdrop';
import { CursorSpaceship } from './components/CursorSpaceship';
import { LiquidMetalSplash } from './components/LiquidMetalSplash';
import { LensFlareOverlay } from './components/LensFlareOverlay';
import { HomeDashboard } from './components/HomeDashboard';
import { SubjectView } from './components/SubjectView';
import { StudyMode } from './components/StudyMode';
import { PastPaperRunner } from './components/PastPaperRunner';
import { FirstLoginMediumModal } from './components/FirstLoginMediumModal';
import { SettingsModal } from './components/SettingsModal';
import { AuthScreen } from './components/AuthScreen';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { useSpotifyAuth } from './hooks/useSpotify';
import { useSupabaseAuth } from './hooks/useSupabaseAuth';
import {
  shouldPromptFirstLoginMedium,
  shouldShowAuthGate,
} from './lib/authValidation';
import {
  applySweepTintCssVars,
  navigateWithSweep as runUnifiedSweep,
  subscribeSweepState,
  type SweepOriginInput,
} from './lib/monochromeSweep';
import {
  buildBackupPayload,
  loadStoreState,
  parseAndValidateBackupJson,
  saveFullStoreState,
  saveStoreSlice,
} from './lib/storage';
import {
  deleteRemoteRow,
  pushPrivateStoreToSupabase,
  syncAndMigrateStoreWithSupabase,
  upsertAppSettingsToSupabase,
} from './lib/supabase';
import { getColomboDateKey } from './lib/time';
import type {
  AmbientPresetId,
  AppSettings,
  AudioSourceMode,
  ErrorTag,
  LockInStoreState,
  McqAttempt,
  McqQuestion,
  MistakeEntry,
  PastPaperLog,
  ResourceLink,
  StudySession,
  SubjectId,
  TopicMedium,
  UnitProgressRecord,
} from './types/lockin';

type RouteState =
  | { view: 'home' }
  | { view: 'subject'; subject: SubjectId }
  | { view: 'study'; subject: SubjectId; unitId: string | null }
  | { view: 'mcq'; subject: SubjectId; unitId: string | 'all' };

function isAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('autostart') === '1';
}

export default function App() {
  const [store, setStore] = useState<LockInStoreState>(() => loadStoreState());
  const [route, setRoute] = useState<RouteState>({ view: 'home' });
  const [splashDone, setSplashDone] = useState<boolean>(() => isAutostart());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsFocusSection, setSettingsFocusSection] = useState<'homeCards' | null>(null);
  const [authScreenManualOpen, setAuthScreenManualOpen] = useState(false);
  const [continuedOffline, setContinuedOffline] = useState(false);
  const [isSweeping, setIsSweeping] = useState(false);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [viewReveal, setViewReveal] = useState<{
    originX: number;
    originY: number;
    seq: number;
  } | null>(null);

  const isTransitioningRef = useRef(false);
  const revealSeqRef = useRef(0);
  const storeRef = useRef(store);
  storeRef.current = store;
  const syncDebounceRef = useRef<number | null>(null);
  const [cloudSettingsHydratedUserId, setCloudSettingsHydratedUserId] = useState<string | null>(
    null,
  );
  const [cloudSpotifyRefreshToken, setCloudSpotifyRefreshToken] = useState<string | null>(null);
  const isOnline = useOnlineStatus();

  const handleSupabaseSignedIn = useCallback(async (userId: string) => {
    setAuthScreenManualOpen(false);
    setContinuedOffline(false);
    try {
      const synced = await syncAndMigrateStoreWithSupabase(userId, storeRef.current);
      if (synced) {
        saveFullStoreState(synced.state);
        setStore(synced.state);
        setCloudSpotifyRefreshToken(synced.spotifyRefreshToken);
      }
    } finally {
      setCloudSettingsHydratedUserId(userId);
    }
  }, []);

  const supabaseAuth = useSupabaseAuth(handleSupabaseSignedIn);
  const cloudSettingsLoadedForUser =
    Boolean(supabaseAuth.user) && cloudSettingsHydratedUserId === supabaseAuth.user?.id;
  const spotify = useSpotifyAuth({
    userId: supabaseAuth.user?.id ?? null,
    authLoading: supabaseAuth.loading,
    cloudRefreshToken: cloudSpotifyRefreshToken,
    cloudSettingsLoaded: cloudSettingsLoadedForUser,
    onCloudRefreshTokenChange: setCloudSpotifyRefreshToken,
  });

  // When signed out, clear hydration marker so the next sign-in always waits for cloud app_settings first
  // without wiping local preferences, pinned playlists, or per-user Spotify tokens.
  useEffect(() => {
    if (!supabaseAuth.user) {
      setCloudSettingsHydratedUserId(null);
      setCloudSpotifyRefreshToken(null);
      if (syncDebounceRef.current !== null) {
        window.clearTimeout(syncDebounceRef.current);
        syncDebounceRef.current = null;
      }
    }
  }, [supabaseAuth.user]);

  useEffect(() => {
    return () => {
      if (syncDebounceRef.current !== null) {
        window.clearTimeout(syncDebounceRef.current);
      }
    };
  }, []);

  // Keep dark monochrome root attributes locked & subscribe to global sweep active state
  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.setAttribute('data-theme', 'dark');
    return subscribeSweepState((state) => {
      isTransitioningRef.current = state.active;
      setIsSweeping(state.active);
      if (!state.active) {
        setViewReveal(null);
      }
    });
  }, []);

  // Strict fallback: guarantee the splash screen unmounts within 1200ms even if animations/WebGL fail
  const handleSplashDone = useCallback(() => {
    setSplashDone(true);
  }, []);

  useEffect(() => {
    if (splashDone) return;
    const hardFallback = window.setTimeout(() => {
      setSplashDone(true);
    }, 1200);
    return () => window.clearTimeout(hardFallback);
  }, [splashDone]);

  // Sync Sweep Transition Tint CSS custom properties immediately whenever setting changes
  useEffect(() => {
    applySweepTintCssVars(store.app_settings.sweepTint);
  }, [store.app_settings.sweepTint]);

  const scheduleCloudSync = useCallback(
    (nextState: LockInStoreState) => {
      const uid = supabaseAuth.user?.id;
      if (!uid) return;
      if (syncDebounceRef.current !== null) {
        window.clearTimeout(syncDebounceRef.current);
      }
      syncDebounceRef.current = window.setTimeout(() => {
        syncDebounceRef.current = null;
        void pushPrivateStoreToSupabase(uid, nextState);
      }, 650);
    },
    [supabaseAuth.user?.id],
  );

  const updateSlice = useCallback(
    <K extends keyof LockInStoreState>(
      key: K,
      updater: (prev: LockInStoreState[K]) => LockInStoreState[K],
    ) => {
      setStore((prev) => {
        const nextVal = updater(prev[key]);
        saveStoreSlice(key, nextVal);
        const nextState = { ...prev, [key]: nextVal };
        scheduleCloudSync(nextState);
        return nextState;
      });
    },
    [scheduleCloudSync],
  );

  // Settings — immediately upsert app_settings (topic_medium, exam_date, bg_mode, sweep_tint,
  // cursor_ship, home_cards, spotify_auto_sync, pinned_playlists) to Supabase when signed in.
  const handleUpdateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      const normalizedPatch: Partial<AppSettings> =
        patch.topicMedium !== undefined ? { ...patch, hasSelectedMedium: true } : patch;
      const nextSettings: AppSettings = {
        ...storeRef.current.app_settings,
        ...normalizedPatch,
      };
      updateSlice('app_settings', (prev) => ({ ...prev, ...normalizedPatch }));
      const uid = supabaseAuth.user?.id;
      if (uid) {
        void upsertAppSettingsToSupabase(uid, nextSettings, storeRef.current.pinned_playlists);
      }
    },
    [supabaseAuth.user?.id, updateSlice],
  );

  const handleSelectInitialMedium = useCallback(
    (medium: TopicMedium) => {
      handleUpdateSettings({ topicMedium: medium, hasSelectedMedium: true });
    },
    [handleUpdateSettings],
  );

  // Todos
  const handleAddTodo = useCallback(
    (text: string) => {
      updateSlice('todos', (prev) => [
        {
          id: `todo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          text,
          completed: false,
          createdAt: new Date().toISOString(),
          completedAt: null,
        },
        ...prev,
      ]);
    },
    [updateSlice],
  );

  const handleToggleTodo = useCallback(
    (id: string) => {
      updateSlice('todos', (prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                completed: !item.completed,
                completedAt: !item.completed ? new Date().toISOString() : null,
              }
            : item,
        ),
      );
    },
    [updateSlice],
  );

  const handleDeleteTodo = useCallback(
    (id: string) => {
      updateSlice('todos', (prev) => prev.filter((item) => item.id !== id));
      if (supabaseAuth.user) void deleteRemoteRow('todos', id);
    },
    [supabaseAuth.user, updateSlice],
  );

  // Syllabus Units
  const handleUpdateUnit = useCallback(
    (unitId: string, patch: Partial<Pick<UnitProgressRecord, 'status' | 'notes'>>) => {
      updateSlice('unit_statuses', (prev) => {
        const current = prev[unitId] ?? {
          unitId,
          status: 'Revising' as const,
          notes: '',
          updatedAt: new Date().toISOString(),
        };
        return {
          ...prev,
          [unitId]: {
            ...current,
            ...patch,
            updatedAt: new Date().toISOString(),
          },
        };
      });
    },
    [updateSlice],
  );

  // Past Paper Score Logs, Mistakes Bank & Resource Links Vault
  const handleAddPastPaperLog = useCallback(
    (entry: Omit<PastPaperLog, 'id' | 'createdAt'>) => {
      const now = new Date();
      updateSlice('past_paper_logs', (prev) => [
        {
          ...entry,
          id: `ppl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          dateKey: entry.dateKey || getColomboDateKey(now),
          createdAt: now.toISOString(),
        },
        ...prev,
      ]);
    },
    [updateSlice],
  );

  const handleUpdatePastPaperLog = useCallback(
    (id: string, patch: Partial<Omit<PastPaperLog, 'id' | 'subject' | 'createdAt'>>) => {
      updateSlice('past_paper_logs', (prev) =>
        prev.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      );
    },
    [updateSlice],
  );

  const handleDeletePastPaperLog = useCallback(
    (id: string) => {
      updateSlice('past_paper_logs', (prev) => prev.filter((l) => l.id !== id));
      if (supabaseAuth.user) void deleteRemoteRow('past_paper_logs', id);
    },
    [supabaseAuth.user, updateSlice],
  );

  const handleAddMistake = useCallback(
    (entry: Omit<MistakeEntry, 'id' | 'createdAt'>) => {
      updateSlice('mistakes', (prev) => [
        {
          ...entry,
          id: `mst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          reviewed: entry.reviewed ?? false,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
    },
    [updateSlice],
  );

  const handleToggleMistakeReviewed = useCallback(
    (id: string) => {
      updateSlice('mistakes', (prev) =>
        prev.map((m) => (m.id === id ? { ...m, reviewed: !m.reviewed } : m)),
      );
    },
    [updateSlice],
  );

  const handleDeleteMistake = useCallback(
    (id: string) => {
      updateSlice('mistakes', (prev) => prev.filter((m) => m.id !== id));
      if (supabaseAuth.user) void deleteRemoteRow('mistakes', id);
    },
    [supabaseAuth.user, updateSlice],
  );

  const handleAutoSaveMcqMistake = useCallback(
    (question: McqQuestion, errorTag: ErrorTag | null) => {
      updateSlice('mistakes', (prev) => {
        const existingIdx = prev.findIndex((m) => m.sourceQuestionId === question.id);
        if (!errorTag) {
          if (existingIdx === -1) return prev;
          return prev.map((m, idx) => (idx === existingIdx ? { ...m, errorTag: null } : m));
        }
        if (existingIdx !== -1) {
          return prev.map((m, idx) =>
            idx === existingIdx ? { ...m, errorTag, reviewed: false } : m,
          );
        }
        const trimmedStem =
          question.stem.length > 92 ? `${question.stem.slice(0, 92)}…` : question.stem;
        return [
          {
            id: `mst-mcq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            subject: question.subject,
            unitId: question.unitId,
            title: `${question.year} Q${String(question.questionNumber).padStart(2, '0')} · ${trimmedStem}`,
            details: question.explanation || `Correct option: (${question.correctOption})`,
            resourceUrl: '',
            errorTag,
            reviewed: false,
            sourceQuestionId: question.id,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ];
      });
    },
    [updateSlice],
  );

  const handleAddResource = useCallback(
    (entry: Omit<ResourceLink, 'id' | 'createdAt'>) => {
      updateSlice('resources', (prev) => [
        {
          ...entry,
          id: `res-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
    },
    [updateSlice],
  );

  const handleDeleteResource = useCallback(
    (id: string) => {
      updateSlice('resources', (prev) => prev.filter((r) => r.id !== id));
      if (supabaseAuth.user) void deleteRemoteRow('resources', id);
    },
    [supabaseAuth.user, updateSlice],
  );

  // Pinned Spotify Playlists (immediately synced to Supabase app_settings when signed in)
  const handleAddPinnedPlaylist = useCallback(
    (name: string, playlistId: string) => {
      const prev = storeRef.current.pinned_playlists;
      if (prev.some((p) => p.playlistId === playlistId)) return;
      const next = [
        ...prev,
        {
          id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: name.trim().slice(0, 80),
          playlistId,
          createdAt: new Date().toISOString(),
        },
      ];
      updateSlice('pinned_playlists', () => next);
      const uid = supabaseAuth.user?.id;
      if (uid) {
        void upsertAppSettingsToSupabase(uid, storeRef.current.app_settings, next);
      }
    },
    [supabaseAuth.user?.id, updateSlice],
  );

  const handleRemovePinnedPlaylist = useCallback(
    (id: string) => {
      const next = storeRef.current.pinned_playlists.filter((p) => p.id !== id);
      updateSlice('pinned_playlists', () => next);
      const uid = supabaseAuth.user?.id;
      if (uid) {
        void upsertAppSettingsToSupabase(uid, storeRef.current.app_settings, next);
      }
    },
    [supabaseAuth.user?.id, updateSlice],
  );

  const handleReorderPinnedPlaylist = useCallback(
    (id: string, direction: 'up' | 'down') => {
      const prev = storeRef.current.pinned_playlists;
      const idx = prev.findIndex((p) => p.id === id);
      if (idx === -1) return;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(targetIdx, 0, moved);
      updateSlice('pinned_playlists', () => next);
      const uid = supabaseAuth.user?.id;
      if (uid) {
        void upsertAppSettingsToSupabase(uid, storeRef.current.app_settings, next);
      }
    },
    [supabaseAuth.user?.id, updateSlice],
  );

  // MCQs & Wiwarana Books Vault / Page Index
  const handleAddQuestions = useCallback(
    (items: McqQuestion[]) => {
      updateSlice('mcq_questions', (prev) => [...items, ...prev]);
    },
    [updateSlice],
  );

  const handleRecordAttempt = useCallback(
    (attempt: McqAttempt) => {
      updateSlice('mcq_attempts', (prev) => [...prev, attempt]);
    },
    [updateSlice],
  );

  const handleUpdateAttempt = useCallback(
    (attemptId: string, patch: Partial<Pick<McqAttempt, 'flagged' | 'errorTag'>>) => {
      updateSlice('mcq_attempts', (prev) =>
        prev.map((a) => (a.id === attemptId ? { ...a, ...patch } : a)),
      );
    },
    [updateSlice],
  );

  const handleSaveWiwaranaMapping = useCallback(
    (params: {
      question: McqQuestion;
      bookTitle: string;
      startPageOffset: number;
      qPageOverride: number | null;
      notes: string;
    }) => {
      const { question, bookTitle, startPageOffset, qPageOverride, notes } = params;
      const nowIso = new Date().toISOString();
      const storagePath = `wiwarana/${question.subject}/${question.year}.pdf`;
      const existingBook = store.books_vault.find(
        (b) => b.subject === question.subject && b.year === question.year,
      );
      const bookId = existingBook?.id ?? `book-${question.subject}-${question.year}`;

      updateSlice('books_vault', (prev) => {
        const exists = prev.some((b) => b.id === bookId);
        const nextEntry = {
          id: bookId,
          subject: question.subject,
          year: question.year,
          bookTitle,
          startPageOffset,
          storageBucketPath: existingBook?.storageBucketPath ?? storagePath,
          updatedAt: nowIso,
        };
        return exists ? prev.map((b) => (b.id === bookId ? nextEntry : b)) : [nextEntry, ...prev];
      });

      updateSlice('books_page_index', (prev) => {
        const filtered = prev.filter(
          (idx) => !(idx.bookId === bookId && idx.qNumber === question.questionNumber),
        );
        if (qPageOverride === null && !notes) return filtered;
        const pageNumber =
          qPageOverride ?? Math.max(1, startPageOffset + Math.max(0, question.questionNumber - 1));
        return [
          {
            id: `bpi-${bookId}-q${question.questionNumber}`,
            bookId,
            qNumber: question.questionNumber,
            pageNumber,
            notes: notes || undefined,
            updatedAt: nowIso,
          },
          ...filtered,
        ];
      });

      updateSlice('mcq_questions', (prev) =>
        prev.map((q) =>
          q.id === question.id
            ? {
                ...q,
                wiwarana: {
                  bookTitle,
                  year: question.year,
                  questionNumber: question.questionNumber,
                  pageOffset:
                    qPageOverride ??
                    Math.max(1, startPageOffset + Math.max(0, question.questionNumber - 1)),
                  storageBucketPath: storagePath,
                  notes: notes || undefined,
                },
              }
            : q,
        ),
      );
    },
    [store.books_vault, updateSlice],
  );

  // Export / Import JSON backup
  const handleExportJson = useCallback(() => {
    const payload = buildBackupPayload(store);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lockin27-backup-${getColomboDateKey()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [store]);

  const handleImportJson = useCallback((rawJson: string) => {
    const res = parseAndValidateBackupJson(rawJson);
    if (!res.valid) return { valid: false, error: res.error };
    saveFullStoreState(res.state);
    setStore(res.state);
    return { valid: true };
  }, []);

  /**
   * ONE unified GPU-only radial view-transition controller for ALL major view switches:
   * Dashboard ↔ Subject, Subject ↔ Study Mode, Subject ↔ Past Paper Runner.
   * Warps directly from the clicked button's center (or viewport center if omitted).
   * Guarded by isTransitioningRef so double-taps can never stack or break sweeps.
   */
  const navigateWithSweep = useCallback(
    (nextView: RouteState, originEventOrRect?: SweepOriginInput) => {
      if (isTransitioningRef.current) return;
      runUnifiedSweep({
        origin: originEventOrRect,
        tint: store.app_settings.sweepTint,
        onSwap: (resolved) => {
          revealSeqRef.current += 1;
          setViewReveal({
            originX: resolved.originX,
            originY: resolved.originY,
            seq: revealSeqRef.current,
          });
          setRoute(nextView);
        },
      });
    },
    [store.app_settings.sweepTint],
  );

  const exitStudyModeWithSweep = useCallback(
    (subject: SubjectId, session: StudySession | null, originEventOrRect?: SweepOriginInput) => {
      if (isTransitioningRef.current) return;
      if (session) {
        updateSlice('study_sessions', (prev) => [session, ...prev]);
      }
      navigateWithSweep({ view: 'subject', subject }, originEventOrRect);
    },
    [navigateWithSweep, updateSlice],
  );

  const questionCountByUnit = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const q of store.mcq_questions) {
      counts[q.unitId] = (counts[q.unitId] ?? 0) + 1;
    }
    return counts;
  }, [store.mcq_questions]);

  const isStudyMode = route.view === 'study';
  const showAuthScreen = shouldShowAuthGate({
    configured: supabaseAuth.configured,
    loading: supabaseAuth.loading,
    hasUser: Boolean(supabaseAuth.user),
    continuedOffline,
    manualOpen: authScreenManualOpen,
  });
  const cloudSettingsLoading =
    Boolean(supabaseAuth.user) && cloudSettingsHydratedUserId !== supabaseAuth.user?.id;
  const showFirstMediumModal = shouldPromptFirstLoginMedium({
    splashDone,
    authGateOpen: showAuthScreen,
    authLoading: supabaseAuth.configured && supabaseAuth.loading,
    cloudSettingsLoading,
    hasSelectedMedium: store.app_settings.hasSelectedMedium,
    isAutostart: isAutostart(),
  });

  return (
    <MotionConfig reducedMotion="user">
        <div
          data-route={route.view}
          data-bg-mode={store.app_settings.bgMode}
          data-sweeping={isSweeping ? 'true' : 'false'}
          className="relative min-h-dvh w-full bg-[#0A0A0C] text-white"
        >
          {/* Ambient monochrome backdrop (fluid shader or deep-space galaxy) — pauses/dims in Study Mode AND throttles during sweepPage / drawers */}
          {store.app_settings.bgMode === 'galaxy' ? (
            <MonochromeGalaxyBackdrop
              paused={isStudyMode}
              sweeping={isSweeping || overlayOpen}
            />
          ) : (
            <MonochromeBackdrop
              paused={isStudyMode}
              sweeping={isSweeping || overlayOpen}
            />
          )}

          {/* Optional desktop-only monochrome wireframe cursor spaceship (behind glass UI, auto-hidden in Study Mode & Past Paper Runner) */}
          <CursorSpaceship
            enabled={store.app_settings.cursorShip}
            routeView={route.view}
            sweeping={isSweeping || overlayOpen}
          />

          {/* Curved optical lens wave + brief horizontal lens flare driven by --sweep-primary/--sweep-secondary */}
          <LensFlareOverlay />

          {/* Brief liquid-metal splash screen — unmounts cleanly after initial load */}
          {!splashDone && <LiquidMetalSplash onDone={handleSplashDone} />}

          {/* Centered Pure-Monochrome Supabase Auth Screen (auto-shown when configured & signed out, or opened from Settings) */}
          {showAuthScreen ? (
            <AuthScreen
              auth={supabaseAuth}
              onContinueOffline={() => {
                setContinuedOffline(true);
                setAuthScreenManualOpen(false);
              }}
              onAuthSuccess={() => {
                setContinuedOffline(false);
                setAuthScreenManualOpen(false);
              }}
            />
          ) : (
            <div
              key={
                route.view === 'home'
                  ? 'home'
                  : route.view === 'subject'
                    ? `subject-${route.subject}`
                    : route.view === 'study'
                      ? `study-${route.subject}`
                      : `mcq-${route.subject}`
              }
              data-testid="active-view-stage"
              className={viewReveal ? 'relative z-10 animate-view-reveal' : undefined}
              style={
                viewReveal
                  ? { transformOrigin: `${viewReveal.originX}px ${viewReveal.originY}px` }
                  : undefined
              }
            >
              {route.view === 'home' && (
              <HomeDashboard
                examDate={store.app_settings.examDate}
                sessions={store.study_sessions}
                todos={store.todos}
                homeCards={store.app_settings.homeCards}
                spotifyTier={spotify.tier}
                spotifyConnecting={spotify.connecting}
                onConnectSpotify={() => {
                  if (spotify.configured) {
                    void spotify.connect();
                  } else {
                    setSettingsFocusSection(null);
                    setSettingsOpen(true);
                  }
                }}
                onAddTodo={handleAddTodo}
                onToggleTodo={handleToggleTodo}
                onDeleteTodo={handleDeleteTodo}
                onOpenSubject={(subject, sourceEl) =>
                  navigateWithSweep({ view: 'subject', subject }, sourceEl)
                }
                onOpenCustomize={() => {
                  setSettingsFocusSection('homeCards');
                  setSettingsOpen(true);
                }}
                onOpenSettings={() => {
                  setSettingsFocusSection(null);
                  setSettingsOpen(true);
                }}
              />
            )}

            {route.view === 'subject' && (
              <SubjectView
                subject={route.subject}
                topicMedium={store.app_settings.topicMedium}
                unitStatuses={store.unit_statuses}
                sessions={store.study_sessions}
                pastPaperLogs={store.past_paper_logs}
                mistakes={store.mistakes}
                resources={store.resources}
                attempts={store.mcq_attempts}
                questionCountByUnit={questionCountByUnit}
                onBack={(sourceEl) => navigateWithSweep({ view: 'home' }, sourceEl)}
                onOpenSettings={() => {
                  setSettingsFocusSection(null);
                  setSettingsOpen(true);
                }}
                onStartStudy={(unitId, sourceEl) =>
                  navigateWithSweep({ view: 'study', subject: route.subject, unitId }, sourceEl)
                }
                onOpenMcq={(unitId, sourceEl) =>
                  navigateWithSweep({ view: 'mcq', subject: route.subject, unitId }, sourceEl)
                }
                onUpdateUnit={handleUpdateUnit}
                onAddPastPaperLog={handleAddPastPaperLog}
                onUpdatePastPaperLog={handleUpdatePastPaperLog}
                onDeletePastPaperLog={handleDeletePastPaperLog}
                onAddMistake={handleAddMistake}
                onToggleMistakeReviewed={handleToggleMistakeReviewed}
                onDeleteMistake={handleDeleteMistake}
                onAddResource={handleAddResource}
                onDeleteResource={handleDeleteResource}
              />
            )}

            {route.view === 'study' && (
              <StudyMode
                subject={route.subject}
                initialUnitId={route.unitId}
                topicMedium={store.app_settings.topicMedium}
                audioSource={store.app_settings.audioSource}
                onChangeAudioSource={(source: AudioSourceMode) =>
                  handleUpdateSettings({ audioSource: source })
                }
                ambientPreset={store.app_settings.ambientPreset}
                ambientVolume={store.app_settings.ambientVolume}
                onUpdateAmbient={(preset: AmbientPresetId, volume: number) =>
                  handleUpdateSettings({ ambientPreset: preset, ambientVolume: volume })
                }
                spotifyTier={spotify.tier}
                spotifyAutoSync={store.app_settings.spotifyAutoSync}
                spotifyMonochromeArt={store.app_settings.spotifyMonochromeArt}
                pinnedPlaylists={store.pinned_playlists}
                onQuickNote={(text, unitId) =>
                  handleAddMistake({
                    subject: route.subject,
                    unitId,
                    title: text,
                    details: 'Captured during Study Mode',
                    resourceUrl: '',
                    errorTag: null,
                    reviewed: false,
                  })
                }
                onFinishSession={(session, el) =>
                  exitStudyModeWithSweep(route.subject, session, el)
                }
                onExitDiscard={(el) => exitStudyModeWithSweep(route.subject, null, el)}
              />
            )}

            {route.view === 'mcq' && (
              <PastPaperRunner
                subject={route.subject}
                initialUnitId={route.unitId}
                topicMedium={store.app_settings.topicMedium}
                questions={store.mcq_questions}
                attempts={store.mcq_attempts}
                booksVault={store.books_vault}
                booksPageIndex={store.books_page_index}
                onBack={(sourceEl) =>
                  navigateWithSweep({ view: 'subject', subject: route.subject }, sourceEl)
                }
                onAddQuestions={handleAddQuestions}
                onRecordAttempt={handleRecordAttempt}
                onUpdateAttempt={handleUpdateAttempt}
                onAutoSaveMcqMistake={handleAutoSaveMcqMistake}
                onSaveWiwaranaMapping={handleSaveWiwaranaMapping}
                supabaseConfigured={supabaseAuth.configured}
                isAuthenticated={Boolean(supabaseAuth.user)}
                isAdmin={supabaseAuth.isAdmin}
                onOverlayChange={setOverlayOpen}
              />
            )}
            </div>
          )}

          {/* First-open / first-login topicMedium picker modal */}
          <FirstLoginMediumModal
            open={showFirstMediumModal}
            onSelect={handleSelectInitialMedium}
          />

          {/* Settings & Local Backup Modal */}
          <SettingsModal
            open={settingsOpen}
            focusSection={settingsFocusSection}
            settings={store.app_settings}
            pinnedPlaylists={store.pinned_playlists}
            spotify={spotify}
            supabaseAuth={supabaseAuth}
            onOpenAuthModal={() => setAuthScreenManualOpen(true)}
            onClose={() => {
              setSettingsOpen(false);
              setSettingsFocusSection(null);
            }}
            onUpdateSettings={handleUpdateSettings}
            onAddPinnedPlaylist={handleAddPinnedPlaylist}
            onRemovePinnedPlaylist={handleRemovePinnedPlaylist}
            onReorderPinnedPlaylist={handleReorderPinnedPlaylist}
            onExportJson={handleExportJson}
            onImportJson={handleImportJson}
          />

          {/* Quiet pure-monochrome Offline PWA indicator when network is offline */}
          {!isOnline && (
            <div
              role="status"
              className="fixed bottom-4 left-4 z-50 rounded-full border border-white/15 bg-[#121215]/95 px-3.5 py-1.5 text-xs font-medium text-[#D4D4D8]"
            >
              Offline · Local storage active
            </div>
          )}
        </div>
      <Analytics />
    </MotionConfig>
  );
}
