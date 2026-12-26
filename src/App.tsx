import { useCallback, useEffect, useRef, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { MonochromeGalaxyBackdrop } from './components/MonochromeGalaxyBackdrop';
import { CursorSpaceship } from './components/CursorSpaceship';
import { LiquidMetalSplash } from './components/LiquidMetalSplash';
import { LensFlareOverlay } from './components/LensFlareOverlay';
import { HomeDashboard } from './components/HomeDashboard';
import { SubjectView } from './components/SubjectView';
import { StudyMode, type StudyBackCommand, type StudyBackOverlayState } from './components/StudyMode';
import { PastPapersHub } from './components/PastPapersHub';
import {
  PastPaperMcqMode,
  type McqBackCommand,
  type McqBackOverlayState,
} from './components/PastPaperMcqMode';
import { FirstLoginMediumModal } from './components/FirstLoginMediumModal';
import { McqModePickerModal } from './components/McqModePickerModal';
import { SettingsModal } from './components/SettingsModal';
import { StudySessionsLogModal } from './components/StudySessionsLogModal';
import { AuthScreen } from './components/AuthScreen';
import {
  WeekPlannerView,
  type PlannerBackCommand,
  type PlannerBackOverlayState,
} from './components/WeekPlannerView';
import { SUBJECT_MAP, SYLLABUS_UNITS } from './data/syllabus';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { useSpotifyAuth } from './hooks/useSpotify';
import { useSupabaseAuth } from './hooks/useSupabaseAuth';
import { Loader2 } from 'lucide-react';
import {
  isAdminToolsActive,
  readAdminModePreference,
  writeAdminModePreference,
} from './lib/adminAccess';
import {
  resolveAuthGateState,
  shouldPromptFirstLoginMedium,
} from './lib/authValidation';
import {
  predictNextBackNavSnapshot,
  registerCapacitorBackButton,
  resolveBackAction,
  shouldArmHistoryGuard,
  type BackNavSnapshot,
} from './lib/backNavigation';
import { loadMcqPaperDraft } from './lib/mcqDraft';
import {
  navigateWithSweep as runUnifiedSweep,
  subscribeSweepState,
  type SweepOriginInput,
} from './lib/monochromeSweep';
import {
  appendUniquePastPaperLog,
  buildExamModeScoreLogEntry,
} from './lib/paperPacks';
import {
  loadStoreState,
  saveFullStoreState,
  saveStoreSlice,
} from './lib/storage';
import {
  deleteRemoteRow,
  deleteStudySessionFromSupabase,
  fetchPaperPacks,
  fetchUserStudySessions,
  pushPrivateStoreToSupabase,
  syncAndMigrateStoreWithSupabase,
  upsertAppSettingsToSupabase,
  upsertPastPaperLogToSupabase,
  upsertStudySessionToSupabase,
  upsertUnitStatusToSupabase,
} from './lib/supabase';
import type { SessionFilterSubject } from './lib/studySessionsLog';
import { DEFAULT_EXAM_DATE, getColomboDateKey } from './lib/time';
import { plannerSubjectToAppSubject } from './lib/weekPlanner';
import { pushNativeWidgetSummary } from './lib/widgetBridge';
import { buildLiveWidgetPayloadFromStore } from './lib/widgetSummary';
import {
  applySubjectColorsMode,
  readSubjectColorsMode,
  writeSubjectColorsMode,
  type SubjectColorsMode,
} from './theme/subjectColors';
import type {
  AmbientPresetId,
  AppSettings,
  AudioSourceMode,
  LockInStoreState,
  McqSessionMode,
  MistakeEntry,
  PaperAttempt,
  PaperPack,
  PastPaperLog,
  ResourceLink,
  StudySession,
  SubjectId,
  TopicMedium,
  UnitProgressRecord,
  WeeklyPlanBlock,
} from './types/lockin';

type RouteState =
  | { view: 'home' }
  | { view: 'planner' }
  | { view: 'subject'; subject: SubjectId }
  | { view: 'study'; subject: SubjectId; unitId: string | null }
  | { view: 'papers'; subject: SubjectId }
  | {
      view: 'mcq-session';
      subject: SubjectId;
      pack: PaperPack;
      sessionMode: McqSessionMode;
      reviewAttempt: PaperAttempt | null;
      returnTo: 'subject' | 'papers';
    };

function isAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('autostart') === '1';
}

export default function App() {
  const [store, setStore] = useState<LockInStoreState>(() => loadStoreState());
  const [route, setRoute] = useState<RouteState>({ view: 'home' });
  const [splashDone, setSplashDone] = useState<boolean>(() => isAutostart());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [adminMode, setAdminMode] = useState<boolean>(() => readAdminModePreference());
  const [subjectColorsMode, setSubjectColorsMode] = useState<SubjectColorsMode>(() =>
    readSubjectColorsMode(),
  );
  const [sessionLogOpen, setSessionLogOpen] = useState(false);
  const [sessionLogInitialSubject, setSessionLogInitialSubject] =
    useState<SessionFilterSubject>('all');
  const [sessionLogLoading, setSessionLogLoading] = useState(false);
  const [isSweeping, setIsSweeping] = useState(false);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [pendingPaperLaunch, setPendingPaperLaunch] = useState<{
    pack: PaperPack;
    returnTo: 'subject' | 'papers';
    sourceEl: Element | null;
  } | null>(null);
  const [mcqBackState, setMcqBackState] = useState<McqBackOverlayState>({
    timeUpOpen: false,
    submitSheetOpen: false,
    jumpGridOpen: false,
    wiwaranaOpen: false,
  });
  const [studyBackState, setStudyBackState] = useState<StudyBackOverlayState>({
    exitPromptOpen: false,
    quickLogOpen: false,
    audioPopoverOpen: false,
    elapsedWorkSeconds: 0,
  });
  const [plannerBackState, setPlannerBackState] = useState<PlannerBackOverlayState>({
    blockModalOpen: false,
    targetPopoverOpen: false,
    copyPopoverOpen: false,
  });
  const [viewReveal, setViewReveal] = useState<{
    originX: number;
    originY: number;
    seq: number;
  } | null>(null);

  const [paperPacks, setPaperPacks] = useState<PaperPack[]>([]);
  const [paperPacksLoading, setPaperPacksLoading] = useState(false);

  const isTransitioningRef = useRef(false);
  const navSeqRef = useRef(0);
  const routeRef = useRef(route);
  routeRef.current = route;
  const mcqBackActionRef = useRef<((cmd: McqBackCommand) => void) | null>(null);
  const studyBackActionRef = useRef<((cmd: StudyBackCommand) => void) | null>(null);
  const plannerBackActionRef = useRef<((cmd: PlannerBackCommand) => void) | null>(null);
  const historyGuardArmedRef = useRef(false);
  const ignoringProgrammaticPopRef = useRef(false);
  const ignorePopResetTimerRef = useRef<number | null>(null);
  const capacitorBackRegisteredRef = useRef(false);
  const revealSeqRef = useRef(0);
  const storeRef = useRef(store);
  storeRef.current = store;
  const deletedSessionIdsRef = useRef<Set<string>>(new Set());
  const syncDebounceRef = useRef<number | null>(null);
  const [cloudSettingsHydratedUserId, setCloudSettingsHydratedUserId] = useState<string | null>(
    null,
  );
  const [cloudSpotifyRefreshToken, setCloudSpotifyRefreshToken] = useState<string | null>(null);
  const isOnline = useOnlineStatus();

  const refreshPaperPacks = useCallback(async () => {
    setPaperPacksLoading(true);
    try {
      const res = await fetchPaperPacks();
      setPaperPacks(res.packs);
    } finally {
      setPaperPacksLoading(false);
    }
  }, []);

  const handleSupabaseSignedIn = useCallback(
    async (userId: string) => {
      try {
        const synced = await syncAndMigrateStoreWithSupabase(userId, storeRef.current);
        if (synced) {
          saveFullStoreState(synced.state);
          setStore(synced.state);
          setCloudSpotifyRefreshToken(synced.spotifyRefreshToken);
          void pushNativeWidgetSummary(buildLiveWidgetPayloadFromStore(synced.state));
        } else {
          void pushNativeWidgetSummary(buildLiveWidgetPayloadFromStore(storeRef.current));
        }
        void refreshPaperPacks();
      } finally {
        setCloudSettingsHydratedUserId(userId);
      }
    },
    [refreshPaperPacks],
  );

  const getLiveWidgetSummary = useCallback(
    () => buildLiveWidgetPayloadFromStore(storeRef.current),
    [],
  );

  const supabaseAuth = useSupabaseAuth(handleSupabaseSignedIn, getLiveWidgetSummary);

  // Push live state directly to native Android Home Screen Widget whenever study sessions,
  // MCQ completions, manual logs, syllabus coverage, or to-dos change, or app backgrounds.
  useEffect(() => {
    if (!supabaseAuth.isNativeWidgetHost || !supabaseAuth.user) return;
    const timer = window.setTimeout(() => {
      void pushNativeWidgetSummary(buildLiveWidgetPayloadFromStore(storeRef.current));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [
    supabaseAuth.isNativeWidgetHost,
    supabaseAuth.user,
    store.study_sessions,
    store.unit_statuses,
    store.todos,
  ]);

  useEffect(() => {
    if (!supabaseAuth.isNativeWidgetHost || !supabaseAuth.user) return;
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void pushNativeWidgetSummary(buildLiveWidgetPayloadFromStore(storeRef.current));
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [supabaseAuth.isNativeWidgetHost, supabaseAuth.user]);
  const cloudSettingsLoadedForUser =
    Boolean(supabaseAuth.user) && cloudSettingsHydratedUserId === supabaseAuth.user?.id;
  const spotify = useSpotifyAuth({
    userId: supabaseAuth.user?.id ?? null,
    authLoading: supabaseAuth.loading,
    cloudRefreshToken: cloudSpotifyRefreshToken,
    cloudSettingsLoaded: cloudSettingsLoadedForUser,
    onCloudRefreshTokenChange: setCloudSpotifyRefreshToken,
  });

  // When signed out, immediately clear all active views/overlays and hydration markers without wiping per-user Spotify tokens.
  useEffect(() => {
    if (!supabaseAuth.user) {
      setRoute({ view: 'home' });
      setSettingsOpen(false);
      setInstallModalOpen(false);
      setSessionLogOpen(false);
      setPendingPaperLaunch(null);
      setOverlayOpen(false);
      setMcqBackState({
        timeUpOpen: false,
        submitSheetOpen: false,
        jumpGridOpen: false,
        wiwaranaOpen: false,
      });
      setStudyBackState({
        exitPromptOpen: false,
        quickLogOpen: false,
        audioPopoverOpen: false,
        elapsedWorkSeconds: 0,
      });
      setPlannerBackState({
        blockModalOpen: false,
        targetPopoverOpen: false,
        copyPopoverOpen: false,
      });
      setCloudSettingsHydratedUserId(null);
      setCloudSpotifyRefreshToken(null);
      setPaperPacks([]);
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

  // Apply Subject Colors mode immediately to document.documentElement (zero reload)
  useEffect(() => {
    applySubjectColorsMode(subjectColorsMode);
  }, [subjectColorsMode]);

  const handleChangeSubjectColorsMode = useCallback((nextMode: SubjectColorsMode) => {
    setSubjectColorsMode(nextMode);
    writeSubjectColorsMode(nextMode);
    applySubjectColorsMode(nextMode);
  }, []);

  // Strict fallback: guarantee the splash screen unmounts within 1200ms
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

  // Settings — immediately upsert app_settings to Supabase when signed in.
  const handleUpdateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      const normalizedPatch: Partial<AppSettings> = {
        ...(patch.topicMedium !== undefined ? { ...patch, hasSelectedMedium: true } : patch),
        examDate: DEFAULT_EXAM_DATE,
      };
      const nextSettings: AppSettings = {
        ...storeRef.current.app_settings,
        ...normalizedPatch,
        examDate: DEFAULT_EXAM_DATE,
      };
      updateSlice('app_settings', (prev) => ({
        ...prev,
        ...normalizedPatch,
        examDate: DEFAULT_EXAM_DATE,
      }));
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

  // Syllabus Units (Coverage Tracker ONLY: Not Started -> Revising -> Covered + Subtopic Checklists)
  const handleUpdateUnit = useCallback(
    (
      unitId: string,
      patch: Partial<Pick<UnitProgressRecord, 'status' | 'notes' | 'subtopicProgress'>>,
    ) => {
      const nowIso = new Date().toISOString();
      const prevRecord = storeRef.current.unit_statuses[unitId] ?? {
        unitId,
        status: 'Not Started' as const,
        notes: '',
        updatedAt: nowIso,
      };
      const nextRecord: UnitProgressRecord = {
        ...prevRecord,
        ...patch,
        updatedAt: nowIso,
      };

      updateSlice('unit_statuses', (prev) => {
        const current = prev[unitId] ?? {
          unitId,
          status: 'Not Started' as const,
          notes: '',
          updatedAt: nowIso,
        };
        return {
          ...prev,
          [unitId]: {
            ...current,
            ...patch,
            updatedAt: nowIso,
          },
        };
      });

      const uid = supabaseAuth.user?.id;
      if (uid && (patch.status !== undefined || patch.subtopicProgress !== undefined)) {
        void upsertUnitStatusToSupabase(uid, nextRecord);
      }
    },
    [supabaseAuth.user?.id, updateSlice],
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

  // Study Sessions Log — open, live refresh from Supabase, manual add, and confirmed delete
  const handleOpenSessionLog = useCallback(
    (initialSubject: SessionFilterSubject = 'all') => {
      setSessionLogInitialSubject(initialSubject);
      setSessionLogOpen(true);
      const uid = supabaseAuth.user?.id;
      if (!uid) return;
      setSessionLogLoading(true);
      void fetchUserStudySessions(uid)
        .then((res) => {
          if (!res.ok) return;
          setStore((prev) => {
            const remoteMap = new Map<string, StudySession>();
            for (const row of res.sessions) {
              if (!deletedSessionIdsRef.current.has(row.id)) {
                remoteMap.set(row.id, row);
              }
            }
            for (const localRow of prev.study_sessions) {
              if (!remoteMap.has(localRow.id) && !deletedSessionIdsRef.current.has(localRow.id)) {
                remoteMap.set(localRow.id, localRow);
              }
            }
            const nextSessions = Array.from(remoteMap.values());
            saveStoreSlice('study_sessions', nextSessions);
            return { ...prev, study_sessions: nextSessions };
          });
        })
        .finally(() => {
          setSessionLogLoading(false);
        });
    },
    [supabaseAuth.user?.id],
  );

  const handleAddManualStudySession = useCallback(
    (session: StudySession) => {
      deletedSessionIdsRef.current.delete(session.id);
      updateSlice('study_sessions', (prev) => [session, ...prev]);
      const uid = supabaseAuth.user?.id;
      if (uid) {
        void upsertStudySessionToSupabase(uid, session);
      }
    },
    [supabaseAuth.user?.id, updateSlice],
  );

  const handleDeleteStudySession = useCallback(
    (sessionId: string) => {
      deletedSessionIdsRef.current.add(sessionId);
      updateSlice('study_sessions', (prev) => prev.filter((s) => s.id !== sessionId));
      const uid = supabaseAuth.user?.id;
      if (uid) {
        void deleteStudySessionFromSupabase(uid, sessionId);
      }
    },
    [supabaseAuth.user?.id, updateSlice],
  );

  /**
   * Completes a Past Paper MCQ attempt:
   * 1. Saves PaperAttempt (no unit_id) to `paper_attempts` (idempotent by attempt.id).
   * 2. Logs elapsed time directly into `study_sessions` so Dashboard Worked Hours & Heatmap update automatically.
   * 3. For graded Exam Mode submissions ONLY, automatically appends a single Score Log entry into `past_paper_logs`
   *    (immediately synced to in-memory state, localStorage, and Supabase). Practice Mode and ungraded papers are never auto-logged.
   */
  const handleCompletePaperAttempt = useCallback(
    (attempt: PaperAttempt, startedAtIso: string, sessionMode: McqSessionMode) => {
      updateSlice('paper_attempts', (prev) =>
        prev.some((existing) => existing.id === attempt.id) ? prev : [attempt, ...prev],
      );

      const endedDate = new Date(attempt.completedAt);
      const colomboDateKey = getColomboDateKey(endedDate);

      if (attempt.durationSeconds > 0) {
        const session: StudySession = {
          id: `ses-mcq-${attempt.id}`,
          subject: attempt.subject,
          unitId: null,
          preset: 'mcq2h',
          intention: `${SUBJECT_MAP[attempt.subject].name} ${attempt.year} Paper I (MCQ)`,
          durationSeconds: attempt.durationSeconds,
          startedAt: startedAtIso,
          endedAt: attempt.completedAt,
          dateKey: colomboDateKey,
          source: 'mcq',
        };
        updateSlice('study_sessions', (prev) =>
          prev.some((existing) => existing.id === session.id) ? prev : [session, ...prev],
        );
      }

      const autoScoreLog = buildExamModeScoreLogEntry({
        attempt,
        sessionMode,
        dateKey: colomboDateKey,
      });
      if (autoScoreLog) {
        updateSlice('past_paper_logs', (prev) => appendUniquePastPaperLog(prev, autoScoreLog));
        const uid = supabaseAuth.user?.id;
        if (uid) {
          void upsertPastPaperLogToSupabase(uid, autoScoreLog);
        }
      }
    },
    [supabaseAuth.user?.id, updateSlice],
  );

  /**
   * ONE unified GPU-only radial view-transition controller for ALL major view switches:
   * Dashboard ↔ Subject, Subject ↔ Study Mode, Subject ↔ Past Papers Hub, Past Papers ↔ Fullscreen MCQ Mode.
   */
  const navigateWithSweep = useCallback(
    (nextView: RouteState, originEventOrRect?: SweepOriginInput) => {
      if (isTransitioningRef.current) return;
      const seq = ++navSeqRef.current;
      runUnifiedSweep({
        origin: originEventOrRect,
        onSwap: (resolved) => {
          if (navSeqRef.current !== seq) return;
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
    [],
  );

  const navigateBackToView = useCallback(
    (nextView: RouteState, originEventOrRect?: SweepOriginInput) => {
      if (isTransitioningRef.current) {
        navSeqRef.current += 1;
        setRoute(nextView);
        return;
      }
      navigateWithSweep(nextView, originEventOrRect);
    },
    [navigateWithSweep],
  );

  const exitStudyModeWithSweep = useCallback(
    (subject: SubjectId, session: StudySession | null, originEventOrRect?: SweepOriginInput) => {
      if (session) {
        updateSlice('study_sessions', (prev) => [session, ...prev]);
      }
      navigateBackToView({ view: 'subject', subject }, originEventOrRect);
    },
    [navigateBackToView, updateSlice],
  );

  const handleRequestStartPaper = useCallback(
    (pack: PaperPack, returnTo: 'subject' | 'papers', sourceEl: Element | null) => {
      if (!supabaseAuth.user) return;
      const existingDraft = loadMcqPaperDraft(
        supabaseAuth.user.id,
        pack.id,
        pack.totalQuestions,
      );
      if (existingDraft) {
        navigateWithSweep(
          {
            view: 'mcq-session',
            subject: pack.subject,
            pack,
            sessionMode: existingDraft.sessionMode ?? 'exam',
            reviewAttempt: null,
            returnTo,
          },
          sourceEl,
        );
        return;
      }
      setPendingPaperLaunch({ pack, returnTo, sourceEl });
    },
    [navigateWithSweep, supabaseAuth.user],
  );

  const handleStartPlannerBlock = useCallback(
    (block: WeeklyPlanBlock, sourceEl: Element | null) => {
      const appSubject = plannerSubjectToAppSubject(block.subject);

      // Paper blocks (or any block with linked_paper_id) jump straight into MCQ Mode
      if (block.linkedPaperId) {
        const matchedPack = paperPacks.find((p) => p.id === block.linkedPaperId);
        if (matchedPack) {
          handleRequestStartPaper(matchedPack, 'papers', sourceEl);
          return;
        }
      }
      if (block.blockType === 'paper' && appSubject) {
        navigateWithSweep({ view: 'papers', subject: appSubject }, sourceEl);
        return;
      }

      // Otherwise open Focus Timer (Study Mode) pre-selected to the block's subject & linked unit
      const targetSubject: SubjectId = appSubject ?? 'biology';
      let resolvedUnitId: string | null = null;
      if (block.linkedUnitId) {
        const directUnit = SYLLABUS_UNITS.find(
          (u) => u.subject === targetSubject && u.id === block.linkedUnitId,
        );
        if (directUnit) {
          resolvedUnitId = directUnit.id;
        } else {
          const parentUnit = SYLLABUS_UNITS.find(
            (u) =>
              u.subject === targetSubject &&
              u.subtopics.some((s) => s.id === block.linkedUnitId),
          );
          if (parentUnit) resolvedUnitId = parentUnit.id;
        }
      }
      navigateWithSweep({ view: 'study', subject: targetSubject, unitId: resolvedUnitId }, sourceEl);
    },
    [handleRequestStartPaper, navigateWithSweep, paperPacks],
  );

  const authGateState = resolveAuthGateState({
    loading: supabaseAuth.loading,
    hasUser: Boolean(supabaseAuth.user),
  });
  const isAuthenticated = authGateState === 'authenticated';

  // Centralized Android / browser back-navigation state snapshot (inactive unless authenticated)
  const backNavSnapshot: BackNavSnapshot = isAuthenticated
    ? {
        routeView: route.view,
        mcqReturnTo: route.view === 'mcq-session' ? route.returnTo : undefined,
        installModalOpen: settingsOpen && installModalOpen,
        settingsOpen,
        sessionLogOpen,
        authModalOpen: false,
        mcqModePickerOpen: Boolean(pendingPaperLaunch),
        mcqTimeUpOpen: route.view === 'mcq-session' && mcqBackState.timeUpOpen,
        mcqSubmitSheetOpen: route.view === 'mcq-session' && mcqBackState.submitSheetOpen,
        mcqJumpGridOpen: route.view === 'mcq-session' && mcqBackState.jumpGridOpen,
        mcqWiwaranaOpen: route.view === 'mcq-session' && mcqBackState.wiwaranaOpen,
        studyExitPromptOpen: route.view === 'study' && studyBackState.exitPromptOpen,
        studyQuickLogOpen: route.view === 'study' && studyBackState.quickLogOpen,
        studyAudioPopoverOpen: route.view === 'study' && studyBackState.audioPopoverOpen,
        studyElapsedWorkSeconds: route.view === 'study' ? studyBackState.elapsedWorkSeconds : 0,
        plannerBlockModalOpen: route.view === 'planner' && plannerBackState.blockModalOpen,
        plannerTargetPopoverOpen: route.view === 'planner' && plannerBackState.targetPopoverOpen,
        plannerCopyPopoverOpen: route.view === 'planner' && plannerBackState.copyPopoverOpen,
      }
    : {
        routeView: 'home',
        mcqReturnTo: undefined,
        installModalOpen: false,
        settingsOpen: false,
        sessionLogOpen: false,
        authModalOpen: false,
        mcqModePickerOpen: false,
        mcqTimeUpOpen: false,
        mcqSubmitSheetOpen: false,
        mcqJumpGridOpen: false,
        mcqWiwaranaOpen: false,
        studyExitPromptOpen: false,
        studyQuickLogOpen: false,
        studyAudioPopoverOpen: false,
        studyElapsedWorkSeconds: 0,
        plannerBlockModalOpen: false,
        plannerTargetPopoverOpen: false,
        plannerCopyPopoverOpen: false,
      };
  const backNavSnapshotRef = useRef<BackNavSnapshot>(backNavSnapshot);
  backNavSnapshotRef.current = backNavSnapshot;

  const executeBackNavigation = useCallback((): {
    handled: boolean;
    nextSnapshot: BackNavSnapshot;
  } => {
    const current = backNavSnapshotRef.current;
    const action = resolveBackAction(current);
    const nextSnapshot = predictNextBackNavSnapshot(current, action);

    if (action === 'allow-app-exit') {
      return { handled: false, nextSnapshot };
    }

    backNavSnapshotRef.current = nextSnapshot;

    switch (action) {
      case 'close-install-modal':
        setInstallModalOpen(false);
        break;
      case 'close-settings-modal':
        setInstallModalOpen(false);
        setSettingsOpen(false);
        break;
      case 'close-session-log-modal':
        setSessionLogOpen(false);
        break;
      case 'close-auth-modal':
        break;
      case 'close-mcq-mode-picker':
        setPendingPaperLaunch(null);
        break;
      case 'close-mcq-time-up':
      case 'close-mcq-submit-sheet':
      case 'close-mcq-jump-grid':
      case 'close-mcq-wiwarana':
        mcqBackActionRef.current?.(action);
        break;
      case 'close-planner-block-modal':
      case 'close-planner-target-popover':
      case 'close-planner-copy-popover':
        plannerBackActionRef.current?.(action);
        break;
      case 'exit-mcq':
        if (mcqBackActionRef.current) {
          mcqBackActionRef.current('exit-mcq');
        } else if (routeRef.current.view === 'mcq-session') {
          const cur = routeRef.current;
          navigateBackToView(
            cur.returnTo === 'papers'
              ? { view: 'papers', subject: cur.subject }
              : { view: 'subject', subject: cur.subject },
          );
        }
        break;
      case 'close-study-exit-prompt':
      case 'close-study-quick-log':
      case 'close-study-audio-popover':
      case 'prompt-study-exit':
      case 'exit-study-discard':
        if (studyBackActionRef.current) {
          studyBackActionRef.current(action);
        } else if (routeRef.current.view === 'study') {
          navigateBackToView({ view: 'subject', subject: routeRef.current.subject });
        }
        break;
      case 'exit-papers-to-subject':
        if (routeRef.current.view === 'papers') {
          navigateBackToView({ view: 'subject', subject: routeRef.current.subject });
        }
        break;
      case 'exit-subject-to-home':
      case 'exit-planner-to-home':
        navigateBackToView({ view: 'home' });
        break;
    }

    return { handled: true, nextSnapshot };
  }, [navigateBackToView]);

  // Register Capacitor native Android backButton listener when running inside a native APK
  useEffect(() => {
    const reg = registerCapacitorBackButton(() => executeBackNavigation().handled);
    capacitorBackRegisteredRef.current = reg.registered;
    return () => {
      capacitorBackRegisteredRef.current = false;
      reg.cleanup();
    };
  }, [executeBackNavigation]);

  // Browser / PWA / WebView history popstate listener so Android back gesture navigates in-app
  useEffect(() => {
    const onPopState = () => {
      if (ignoringProgrammaticPopRef.current) {
        ignoringProgrammaticPopRef.current = false;
        if (ignorePopResetTimerRef.current !== null) {
          window.clearTimeout(ignorePopResetTimerRef.current);
          ignorePopResetTimerRef.current = null;
        }
        return;
      }

      if (capacitorBackRegisteredRef.current) return;

      historyGuardArmedRef.current = false;
      const { handled, nextSnapshot } = executeBackNavigation();
      if (handled && shouldArmHistoryGuard(nextSnapshot)) {
        window.history.pushState({ lockinBackGuard: true }, '');
        historyGuardArmedRef.current = true;
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      if (ignorePopResetTimerRef.current !== null) {
        window.clearTimeout(ignorePopResetTimerRef.current);
        ignorePopResetTimerRef.current = null;
      }
    };
  }, [executeBackNavigation]);

  // Arm/disarm the single history guard entry as the user enters/leaves deeper views or overlays
  const shouldGuardBack = shouldArmHistoryGuard(backNavSnapshot);
  useEffect(() => {
    if (capacitorBackRegisteredRef.current) return;

    if (shouldGuardBack && !historyGuardArmedRef.current) {
      window.history.pushState({ lockinBackGuard: true }, '');
      historyGuardArmedRef.current = true;
    } else if (!shouldGuardBack && historyGuardArmedRef.current) {
      historyGuardArmedRef.current = false;
      ignoringProgrammaticPopRef.current = true;
      window.history.back();
      if (ignorePopResetTimerRef.current !== null) {
        window.clearTimeout(ignorePopResetTimerRef.current);
      }
      ignorePopResetTimerRef.current = window.setTimeout(() => {
        ignoringProgrammaticPopRef.current = false;
        ignorePopResetTimerRef.current = null;
      }, 150);
    }
  }, [shouldGuardBack]);

  const isFullscreenFocus =
    isAuthenticated && (route.view === 'study' || route.view === 'mcq-session');
  const cloudSettingsLoading =
    Boolean(supabaseAuth.user) && cloudSettingsHydratedUserId !== supabaseAuth.user?.id;
  const showFirstMediumModal = shouldPromptFirstLoginMedium({
    splashDone,
    isAuthenticated,
    authGateOpen: authGateState === 'auth',
    authLoading: authGateState === 'loading',
    cloudSettingsLoading,
    hasSelectedMedium: store.app_settings.hasSelectedMedium,
    isAutostart: isAutostart(),
  });

  if (authGateState === 'loading') {
    return (
      <MotionConfig reducedMotion="user">
        <div
          data-route="auth-loading"
          data-testid="auth-loading-screen"
          role="status"
          aria-live="polite"
          aria-label="Checking session"
          className="safe-auth-shell fixed inset-0 z-50 flex min-h-dvh w-full flex-col items-center justify-center bg-[#050507] text-white"
        >
          <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-[#71717A]">
            LockIn 27
          </p>
          <Loader2
            className="mt-4 h-5 w-5 animate-spin text-white/70"
            aria-hidden="true"
          />
        </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-route={isAuthenticated ? route.view : 'auth'}
        data-bg-mode="galaxy"
        data-sweeping={isSweeping ? 'true' : 'false'}
        className="relative min-h-dvh w-full bg-[#0A0A0C] text-white"
      >
        {/* Locked lightweight Monochrome Galaxy backdrop — pauses in Study Mode, Fullscreen MCQ Mode, & during sweeps/drawers */}
        <MonochromeGalaxyBackdrop
          paused={isFullscreenFocus}
          sweeping={isSweeping || overlayOpen || sessionLogOpen}
        />

        {/* Permanent desktop-only monochrome wireframe cursor spaceship (auto-hidden on touch, Study Mode & Fullscreen MCQ Mode) */}
        <CursorSpaceship
          enabled={true}
          routeView={isAuthenticated && route.view !== 'planner' ? route.view : 'home'}
          sweeping={isSweeping || overlayOpen || sessionLogOpen}
        />

        {/* Curved optical lens wave + brief horizontal lens flare */}
        <LensFlareOverlay />

        {/* Brief liquid-metal splash screen — unmounts cleanly after initial load */}
        {!splashDone && <LiquidMetalSplash onDone={handleSplashDone} />}

        {/* Strict Mandatory Auth Gate — render ONLY AuthScreen when unauthenticated */}
        {!isAuthenticated ? (
          <AuthScreen auth={supabaseAuth} />
        ) : (
          <div
            key={
              route.view === 'home'
                ? 'home'
                : route.view === 'planner'
                  ? 'planner'
                  : route.view === 'subject'
                    ? `subject-${route.subject}`
                    : route.view === 'study'
                      ? `study-${route.subject}`
                      : route.view === 'papers'
                        ? `papers-${route.subject}`
                        : `mcq-session-${route.pack.id}`
            }
            data-testid="active-view-stage"
            className={
              viewReveal && route.view !== 'mcq-session'
                ? 'relative z-10 animate-view-reveal'
                : undefined
            }
            style={
              viewReveal && route.view !== 'mcq-session'
                ? { transformOrigin: `${viewReveal.originX}px ${viewReveal.originY}px` }
                : undefined
            }
          >
            {route.view === 'home' && (
              <HomeDashboard
                displayName={supabaseAuth.displayName}
                sessions={store.study_sessions}
                unitStatuses={store.unit_statuses}
                todos={store.todos}
                homeCards={store.app_settings.homeCards}
                homeCardOrder={store.app_settings.homeCardOrder}
                spotifyTier={spotify.tier}
                spotifyConnecting={spotify.connecting}
                onConnectSpotify={() => {
                  if (spotify.configured) {
                    void spotify.connect();
                  } else {
                    setSettingsOpen(true);
                  }
                }}
                onAddTodo={handleAddTodo}
                onToggleTodo={handleToggleTodo}
                onDeleteTodo={handleDeleteTodo}
                onOpenSubject={(subject, sourceEl) =>
                  navigateWithSweep({ view: 'subject', subject }, sourceEl)
                }
                onOpenWeekPlanner={(sourceEl) =>
                  navigateWithSweep({ view: 'planner' }, sourceEl)
                }
                onOpenSessionLog={() => handleOpenSessionLog('all')}
                onOpenSettings={() => {
                  setSettingsOpen(true);
                }}
              />
            )}

            {route.view === 'planner' && supabaseAuth.user && (
              <WeekPlannerView
                userId={supabaseAuth.user.id}
                topicMedium={store.app_settings.topicMedium}
                subjectColorsMode={subjectColorsMode}
                localSessions={store.study_sessions}
                paperPacks={paperPacks}
                onBack={(sourceEl) => navigateWithSweep({ view: 'home' }, sourceEl)}
                onOpenSettings={() => {
                  setSettingsOpen(true);
                }}
                onStartBlock={handleStartPlannerBlock}
                onBackStateChange={setPlannerBackState}
                backActionRef={plannerBackActionRef}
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
                paperPacks={paperPacks}
                paperPacksLoading={paperPacksLoading}
                paperAttempts={store.paper_attempts}
                isAdmin={isAdminToolsActive({
                  supabaseConfigured: supabaseAuth.configured,
                  isAuthenticated: Boolean(supabaseAuth.user),
                  isAdmin: supabaseAuth.isAdmin,
                  adminModeEnabled: adminMode,
                })}
                userId={supabaseAuth.user?.id ?? null}
                supabaseConfigured={supabaseAuth.configured}
                isAuthenticated={Boolean(supabaseAuth.user)}
                onBack={(sourceEl) => navigateWithSweep({ view: 'home' }, sourceEl)}
                onOpenSessionLog={(subj) => handleOpenSessionLog(subj)}
                onOpenSettings={() => {
                  setSettingsOpen(true);
                }}
                onStartStudy={(unitId, sourceEl) =>
                  navigateWithSweep({ view: 'study', subject: route.subject, unitId }, sourceEl)
                }
                onOpenPapersHub={(sourceEl) =>
                  navigateWithSweep({ view: 'papers', subject: route.subject }, sourceEl)
                }
                onStartPaper={(pack, sourceEl) =>
                  handleRequestStartPaper(pack, 'subject', sourceEl)
                }
                onReviewPaper={(pack, attempt, sourceEl) =>
                  navigateWithSweep(
                    {
                      view: 'mcq-session',
                      subject: pack.subject,
                      pack,
                      sessionMode: 'exam',
                      reviewAttempt: attempt,
                      returnTo: 'subject',
                    },
                    sourceEl,
                  )
                }
                onRefreshPaperPacks={() => void refreshPaperPacks()}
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

            {route.view === 'papers' && (
              <PastPapersHub
                subject={route.subject}
                packs={paperPacks}
                loading={paperPacksLoading}
                attempts={store.paper_attempts}
                isAdmin={isAdminToolsActive({
                  supabaseConfigured: supabaseAuth.configured,
                  isAuthenticated: Boolean(supabaseAuth.user),
                  isAdmin: supabaseAuth.isAdmin,
                  adminModeEnabled: adminMode,
                })}
                userId={supabaseAuth.user?.id ?? null}
                supabaseConfigured={supabaseAuth.configured}
                isAuthenticated={Boolean(supabaseAuth.user)}
                onBack={(sourceEl) =>
                  navigateWithSweep({ view: 'subject', subject: route.subject }, sourceEl)
                }
                onOpenSettings={() => {
                  setSettingsOpen(true);
                }}
                onStartPaper={(pack, sourceEl) =>
                  handleRequestStartPaper(pack, 'papers', sourceEl)
                }
                onReviewPaper={(pack, attempt, sourceEl) =>
                  navigateWithSweep(
                    {
                      view: 'mcq-session',
                      subject: pack.subject,
                      pack,
                      sessionMode: 'exam',
                      reviewAttempt: attempt,
                      returnTo: 'papers',
                    },
                    sourceEl,
                  )
                }
                onRefreshPacks={() => void refreshPaperPacks()}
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
                onBackStateChange={setStudyBackState}
                backActionRef={studyBackActionRef}
              />
            )}

            {route.view === 'mcq-session' && (
              <PastPaperMcqMode
                pack={route.pack}
                userId={supabaseAuth.user?.id ?? null}
                sessionMode={route.sessionMode}
                initialReviewAttempt={route.reviewAttempt}
                invertImages={store.app_settings.mcqInvertImages}
                onToggleInvertImages={() =>
                  handleUpdateSettings({ mcqInvertImages: !store.app_settings.mcqInvertImages })
                }
                onCompleteAttempt={handleCompletePaperAttempt}
                onExit={(sourceEl) =>
                  navigateBackToView(
                    route.returnTo === 'papers'
                      ? { view: 'papers', subject: route.subject }
                      : { view: 'subject', subject: route.subject },
                    sourceEl,
                  )
                }
                onOverlayChange={setOverlayOpen}
                onBackStateChange={setMcqBackState}
                backActionRef={mcqBackActionRef}
              />
            )}
          </div>
        )}

        {/* Authenticated-only Modals & Overlays */}
        {isAuthenticated && (
          <>
            {/* Practice Mode vs Exam Mode chooser modal before opening fullscreen MCQ Mode */}
            <McqModePickerModal
              pack={pendingPaperLaunch?.pack ?? null}
              onClose={() => setPendingPaperLaunch(null)}
              onSelectMode={(selectedMode, buttonEl) => {
                if (!pendingPaperLaunch) return;
                const { pack, returnTo, sourceEl } = pendingPaperLaunch;
                setPendingPaperLaunch(null);
                navigateWithSweep(
                  {
                    view: 'mcq-session',
                    subject: pack.subject,
                    pack,
                    sessionMode: selectedMode,
                    reviewAttempt: null,
                    returnTo,
                  },
                  buttonEl ?? sourceEl,
                );
              }}
            />

            {/* First-open / first-login topicMedium picker modal */}
            <FirstLoginMediumModal
              open={showFirstMediumModal}
              onSelect={handleSelectInitialMedium}
            />

            {/* Study Sessions Log Modal (view, filter, delete, manually add study times) */}
            {sessionLogOpen && (
              <StudySessionsLogModal
                open={sessionLogOpen}
                initialSubject={sessionLogInitialSubject}
                sessions={store.study_sessions}
                loadingCloud={sessionLogLoading}
                onClose={() => setSessionLogOpen(false)}
                onAddManualSession={handleAddManualStudySession}
                onDeleteSession={handleDeleteStudySession}
              />
            )}

            {/* Settings Modal */}
            <SettingsModal
              open={settingsOpen}
              settings={store.app_settings}
              subjectColorsMode={subjectColorsMode}
              onChangeSubjectColorsMode={handleChangeSubjectColorsMode}
              pinnedPlaylists={store.pinned_playlists}
              spotify={spotify}
              supabaseAuth={supabaseAuth}
              adminMode={adminMode}
              onToggleAdminMode={(enabled) => {
                setAdminMode(enabled);
                writeAdminModePreference(enabled);
              }}
              onClose={() => {
                setInstallModalOpen(false);
                setSettingsOpen(false);
              }}
              onUpdateSettings={handleUpdateSettings}
              onAddPinnedPlaylist={handleAddPinnedPlaylist}
              onRemovePinnedPlaylist={handleRemovePinnedPlaylist}
              onReorderPinnedPlaylist={handleReorderPinnedPlaylist}
              installModalOpen={installModalOpen}
              onInstallModalOpenChange={setInstallModalOpen}
            />
          </>
        )}

        {/* Quiet pure-monochrome Offline PWA indicator when network is offline */}
        {!isOnline && (
          <div
            role="status"
            className="safe-offline-pill fixed z-50 rounded-full border border-white/15 bg-[#121215]/95 px-3.5 py-1.5 text-xs font-medium text-[#D4D4D8]"
          >
            {isAuthenticated ? 'Offline · Syncing paused' : 'Offline · Reconnect to sign in'}
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
