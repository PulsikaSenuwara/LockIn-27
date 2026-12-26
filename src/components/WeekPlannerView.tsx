import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerDownRight,
  Loader2,
  Pencil,
  Play,
  Plus,
  Repeat,
  Settings,
  X,
} from 'lucide-react';
import { MonochromeTabs } from './MonochromeTabs';
import { WeekPlannerBlockModal, type BlockModalDraftInit } from './WeekPlannerBlockModal';
import { WeekTimetableGrid } from './WeekTimetableGrid';
import { getColomboDateKey } from '../lib/time';
import {
  DEFAULT_WEEKLY_PLAN_TARGETS,
  buildCopiedWeekBlocks,
  computeRolloverUpdates,
  computeWeeklyPlannerSummary,
  formatBlockTimeRange,
  formatDurationCompact,
  formatHoursCompact,
  formatWeekRangeLabel,
  getColomboCurrentTimeMinutes,
  getColomboWeekStart,
  getDayOfWeekIndex,
  getOption1BlockTheme,
  getWeekDayColumns,
  sanitizeTargetHours,
  shiftWeekStart,
  sortDayBlocks,
  type CopyWeekMode,
} from '../lib/weekPlanner';
import {
  applyWeeklyPlanRolloverUpdates,
  deleteWeeklyPlanBlock,
  fetchStudySessionsForWeek,
  fetchWeeklyPlanTargets,
  fetchWeeklyPlansForWeek,
  updateWeeklyPlanBlockCompletion,
  upsertWeeklyPlanBlock,
  upsertWeeklyPlanBlocks,
  upsertWeeklyPlanTargets,
} from '../lib/weekPlannerApi';
import { getSubjectColorClasses } from '../theme/subjectColors';
import type {
  PaperPack,
  StudySession,
  TopicMedium,
  WeeklyPlanBlock,
  WeeklyPlanTargets,
} from '../types/lockin';

export interface PlannerBackOverlayState {
  blockModalOpen: boolean;
  targetPopoverOpen: boolean;
  copyPopoverOpen: boolean;
}

export type PlannerBackCommand =
  | 'close-planner-block-modal'
  | 'close-planner-target-popover'
  | 'close-planner-copy-popover';

type PlannerViewMode = 'timeline' | 'board';

interface WeekPlannerViewProps {
  userId: string;
  isDemoMode?: boolean;
  demoBlocks?: readonly WeeklyPlanBlock[];
  demoTargets?: WeeklyPlanTargets;
  onDemoBlocksChange?: (updater: (prev: WeeklyPlanBlock[]) => WeeklyPlanBlock[]) => void;
  onDemoTargetsChange?: (targets: WeeklyPlanTargets) => void;
  topicMedium: TopicMedium;
  localSessions: readonly StudySession[];
  paperPacks: readonly PaperPack[];
  onBack: (sourceEl: Element | null) => void;
  onOpenSettings: () => void;
  onStartBlock: (block: WeeklyPlanBlock, sourceEl: Element | null) => void;
  onBackStateChange?: (state: PlannerBackOverlayState) => void;
  backActionRef?: MutableRefObject<((cmd: PlannerBackCommand) => void) | null>;
}

export function WeekPlannerView({
  userId,
  isDemoMode = false,
  demoBlocks,
  demoTargets,
  onDemoBlocksChange,
  onDemoTargetsChange,
  topicMedium,
  localSessions,
  paperPacks,
  onBack,
  onOpenSettings,
  onStartBlock,
  onBackStateChange,
  backActionRef,
}: WeekPlannerViewProps) {
  const todayDateKey = getColomboDateKey();
  const currentColomboWeekStart = getColomboWeekStart(todayDateKey);
  const todayDow = getDayOfWeekIndex(todayDateKey);

  const [weekStart, setWeekStart] = useState<string>(currentColomboWeekStart);
  const [viewMode, setViewMode] = useState<PlannerViewMode>('timeline');
  const [selectedMobileDay, setSelectedMobileDay] = useState<number>(todayDow);

  const [remoteBlocks, setRemoteBlocks] = useState<WeeklyPlanBlock[]>([]);
  const [weekSessions, setWeekSessions] = useState<StudySession[] | null>(null);
  const [remoteTargets, setRemoteTargets] = useState<WeeklyPlanTargets>(DEFAULT_WEEKLY_PLAN_TARGETS);
  const [loadingWeek, setLoadingWeek] = useState<boolean>(!isDemoMode);

  const blocks = useMemo(
    () =>
      isDemoMode
        ? (demoBlocks ?? []).filter((b) => b.weekStart === weekStart)
        : remoteBlocks,
    [demoBlocks, isDemoMode, remoteBlocks, weekStart],
  );
  const targets = isDemoMode ? (demoTargets ?? DEFAULT_WEEKLY_PLAN_TARGETS) : remoteTargets;

  // Modals & Popovers
  const [blockModalOpen, setBlockModalOpen] = useState<boolean>(false);
  const [blockModalInit, setBlockModalInit] = useState<BlockModalDraftInit | null>(null);
  const [targetPopoverOpen, setTargetPopoverOpen] = useState<boolean>(false);
  const [targetDraft, setTargetDraft] = useState<{ bio: string; chem: string; phys: string }>({
    bio: String(DEFAULT_WEEKLY_PLAN_TARGETS.bioHours),
    chem: String(DEFAULT_WEEKLY_PLAN_TARGETS.chemHours),
    phys: String(DEFAULT_WEEKLY_PLAN_TARGETS.physHours),
  });
  const [copyPopoverOpen, setCopyPopoverOpen] = useState<boolean>(false);
  const [prevWeekBlocks, setPrevWeekBlocks] = useState<WeeklyPlanBlock[] | null>(null);
  const [loadingPrevWeek, setLoadingPrevWeek] = useState<boolean>(false);

  // Toast feedback
  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Current Asia/Colombo minutes (used for late-evening rollover destination)
  const [nowMinutes, setNowMinutes] = useState<number>(() => getColomboCurrentTimeMinutes());

  const showToast = useCallback((message: string, isError = false) => {
    setToast({ message, isError });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, isError ? 4200 : 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Refresh Colombo "now" line every minute
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMinutes(getColomboCurrentTimeMinutes());
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Report modal/popover states to App.tsx for Android back gesture
  useEffect(() => {
    onBackStateChange?.({
      blockModalOpen,
      targetPopoverOpen,
      copyPopoverOpen,
    });
  }, [blockModalOpen, copyPopoverOpen, onBackStateChange, targetPopoverOpen]);

  // Register back command handler
  useEffect(() => {
    if (!backActionRef) return;
    backActionRef.current = (cmd) => {
      if (cmd === 'close-planner-block-modal') {
        setBlockModalOpen(false);
      } else if (cmd === 'close-planner-target-popover') {
        setTargetPopoverOpen(false);
      } else if (cmd === 'close-planner-copy-popover') {
        setCopyPopoverOpen(false);
      }
    };
    return () => {
      backActionRef.current = null;
    };
  }, [backActionRef]);

  // Fetch weekly targets once per user (skipped completely in Demo Mode)
  useEffect(() => {
    if (isDemoMode) return;
    let active = true;
    void fetchWeeklyPlanTargets(userId).then((res) => {
      if (!active) return;
      if (res.ok) {
        setRemoteTargets(res.targets);
      }
    });
    return () => {
      active = false;
    };
  }, [isDemoMode, userId]);

  // Fetch weekly_plans AND 7-day study_sessions for active week_start ONLY (skipped completely in Demo Mode)
  useEffect(() => {
    setCopyPopoverOpen(false);
    setPrevWeekBlocks(null);

    if (isDemoMode) {
      setWeekSessions(null);
      setLoadingWeek(false);
      return;
    }

    let active = true;
    setLoadingWeek(true);

    void Promise.all([
      fetchWeeklyPlansForWeek(userId, weekStart),
      fetchStudySessionsForWeek(userId, weekStart),
    ]).then(([plansRes, sessionsRes]) => {
      if (!active) return;
      if (plansRes.ok) {
        setRemoteBlocks(plansRes.blocks);
      } else {
        setRemoteBlocks([]);
        showToast(`Could not load week plan: ${plansRes.error}`, true);
      }
      if (sessionsRes.ok) {
        setWeekSessions(sessionsRes.sessions);
      } else {
        setWeekSessions(null);
      }
      setLoadingWeek(false);
    });

    return () => {
      active = false;
    };
  }, [isDemoMode, showToast, userId, weekStart]);

  // Merge fetched 7-day study_sessions with live localSessions so newly completed sessions show immediately
  const effectiveSessions = useMemo(() => {
    const map = new Map<string, StudySession>();
    if (weekSessions) {
      for (const s of weekSessions) map.set(s.id, s);
    }
    for (const s of localSessions) {
      if (!map.has(s.id)) map.set(s.id, s);
    }
    return Array.from(map.values());
  }, [localSessions, weekSessions]);

  const dayColumns = useMemo(
    () => getWeekDayColumns(weekStart, todayDateKey),
    [todayDateKey, weekStart],
  );

  const summary = useMemo(
    () =>
      computeWeeklyPlannerSummary({
        blocks,
        sessions: effectiveSessions,
        weekStart,
        targets,
      }),
    [blocks, effectiveSessions, targets, weekStart],
  );

  // Blocks grouped by dayOfWeek (0..6)
  const blocksByDay = useMemo(() => {
    const grouped: WeeklyPlanBlock[][] = [[], [], [], [], [], [], []];
    for (const b of blocks) {
      if (b.dayOfWeek >= 0 && b.dayOfWeek <= 6) {
        grouped[b.dayOfWeek].push(b);
      }
    }
    return grouped.map((list) => sortDayBlocks(list));
  }, [blocks]);

  const rolloverPlan = useMemo(
    () =>
      computeRolloverUpdates({
        blocks,
        activeWeekStart: weekStart,
        todayDateKey,
        preferTomorrow: nowMinutes >= 21 * 60,
      }),
    [blocks, nowMinutes, todayDateKey, weekStart],
  );

  const isViewingCurrentWeek = weekStart === currentColomboWeekStart;

  const nextSortOrderForDay = useCallback(
    (dayOfWeek: number) => {
      const existing = blocks.filter((b) => b.dayOfWeek === dayOfWeek);
      if (existing.length === 0) return 0;
      return Math.max(...existing.map((b) => b.sortOrder)) + 1;
    },
    [blocks],
  );

  // =========================================================================
  // CRUD Handlers (Optimistic UI + Supabase Sync + Clean Error Rollback)
  // =========================================================================

  const openCreateModal = useCallback(
    (defaultDayOfWeek: number, defaultStartTime: string | null = '08:00') => {
      setTargetPopoverOpen(false);
      setCopyPopoverOpen(false);
      setBlockModalInit({
        mode: 'create',
        defaultDayOfWeek,
        defaultStartTime,
      });
      setBlockModalOpen(true);
    },
    [],
  );

  const openEditModal = useCallback((block: WeeklyPlanBlock) => {
    setTargetPopoverOpen(false);
    setCopyPopoverOpen(false);
    setBlockModalInit({
      mode: 'edit',
      block,
    });
    setBlockModalOpen(true);
  }, []);

  const handleSaveBlock = useCallback(
    (saved: WeeklyPlanBlock, isNew: boolean) => {
      setBlockModalOpen(false);

      if (isDemoMode) {
        onDemoBlocksChange?.((prev) =>
          isNew ? [...prev, saved] : prev.map((b) => (b.id === saved.id ? saved : b)),
        );
        return;
      }

      const snapshot = remoteBlocks;
      if (saved.weekStart === weekStart) {
        setRemoteBlocks((prev) =>
          isNew ? [...prev, saved] : prev.map((b) => (b.id === saved.id ? saved : b)),
        );
      }

      void upsertWeeklyPlanBlock(userId, saved).then((res) => {
        if (!res.ok) {
          setRemoteBlocks(snapshot);
          showToast(`Failed to save block: ${res.error}`, true);
        }
      });
    },
    [isDemoMode, onDemoBlocksChange, remoteBlocks, showToast, userId, weekStart],
  );

  const handleToggleCompleted = useCallback(
    (block: WeeklyPlanBlock) => {
      if (block.blockType === 'class') return;
      const nextCompleted = !block.completed;

      if (isDemoMode) {
        onDemoBlocksChange?.((prev) =>
          prev.map((b) => (b.id === block.id ? { ...b, completed: nextCompleted } : b)),
        );
        return;
      }

      const snapshot = remoteBlocks;
      setRemoteBlocks((prev) =>
        prev.map((b) => (b.id === block.id ? { ...b, completed: nextCompleted } : b)),
      );

      void updateWeeklyPlanBlockCompletion(userId, block.id, nextCompleted).then((res) => {
        if (!res.ok) {
          setRemoteBlocks(snapshot);
          showToast(`Could not update completion: ${res.error}`, true);
        }
      });
    },
    [isDemoMode, onDemoBlocksChange, remoteBlocks, showToast, userId],
  );

  const handleDeleteBlock = useCallback(
    (blockId: string) => {
      setBlockModalOpen(false);

      if (isDemoMode) {
        onDemoBlocksChange?.((prev) => prev.filter((b) => b.id !== blockId));
        return;
      }

      const snapshot = remoteBlocks;
      setRemoteBlocks((prev) => prev.filter((b) => b.id !== blockId));

      void deleteWeeklyPlanBlock(userId, blockId).then((res) => {
        if (!res.ok) {
          setRemoteBlocks(snapshot);
          showToast(`Failed to delete block: ${res.error}`, true);
        }
      });
    },
    [isDemoMode, onDemoBlocksChange, remoteBlocks, showToast, userId],
  );

  const openTargetEditor = useCallback(() => {
    setCopyPopoverOpen(false);
    setTargetDraft({
      bio: String(targets.bioHours),
      chem: String(targets.chemHours),
      phys: String(targets.physHours),
    });
    setTargetPopoverOpen(true);
  }, [targets]);

  const handleSaveTargets = useCallback(() => {
    const nextTargets: WeeklyPlanTargets = {
      bioHours: sanitizeTargetHours(targetDraft.bio, targets.bioHours),
      chemHours: sanitizeTargetHours(targetDraft.chem, targets.chemHours),
      physHours: sanitizeTargetHours(targetDraft.phys, targets.physHours),
    };
    setTargetPopoverOpen(false);

    if (isDemoMode) {
      onDemoTargetsChange?.(nextTargets);
      showToast('Weekly targets updated');
      return;
    }

    const prevTargets = remoteTargets;
    setRemoteTargets(nextTargets);

    void upsertWeeklyPlanTargets(userId, nextTargets).then((res) => {
      if (!res.ok) {
        setRemoteTargets(prevTargets);
        showToast(`Failed to save targets: ${res.error}`, true);
      } else {
        showToast('Weekly targets updated');
      }
    });
  }, [isDemoMode, onDemoTargetsChange, remoteTargets, showToast, targetDraft, targets, userId]);

  const handleToggleCopyPopover = useCallback(() => {
    setTargetPopoverOpen(false);
    if (copyPopoverOpen) {
      setCopyPopoverOpen(false);
      return;
    }
    setCopyPopoverOpen(true);
    const prevWeekStart = shiftWeekStart(weekStart, -1);

    if (isDemoMode) {
      setLoadingPrevWeek(false);
      setPrevWeekBlocks((demoBlocks ?? []).filter((b) => b.weekStart === prevWeekStart));
      return;
    }

    setLoadingPrevWeek(true);
    void fetchWeeklyPlansForWeek(userId, prevWeekStart).then((res) => {
      setLoadingPrevWeek(false);
      if (res.ok) {
        setPrevWeekBlocks(res.blocks);
      } else {
        setPrevWeekBlocks([]);
        showToast(`Could not fetch last week: ${res.error}`, true);
      }
    });
  }, [copyPopoverOpen, demoBlocks, isDemoMode, showToast, userId, weekStart]);

  const handleExecuteCopyLastWeek = useCallback(
    (mode: CopyWeekMode) => {
      setCopyPopoverOpen(false);
      const source = prevWeekBlocks ?? [];
      const toInsert = buildCopiedWeekBlocks({
        sourceBlocks: source,
        existingTargetBlocks: blocks,
        targetWeekStart: weekStart,
        userId,
        mode,
      });

      if (toInsert.length === 0) {
        showToast(
          mode === 'recurring_classes'
            ? 'No new recurring classes to copy from last week'
            : 'No new blocks to copy from last week',
        );
        return;
      }

      if (isDemoMode) {
        onDemoBlocksChange?.((prev) => [...prev, ...toInsert]);
        showToast(`Copied ${toInsert.length} ${toInsert.length === 1 ? 'block' : 'blocks'} from last week`);
        return;
      }

      const snapshot = remoteBlocks;
      setRemoteBlocks((prev) => [...prev, ...toInsert]);

      void upsertWeeklyPlanBlocks(userId, toInsert).then((res) => {
        if (!res.ok) {
          setRemoteBlocks(snapshot);
          showToast(`Failed to copy blocks: ${res.error}`, true);
        } else {
          showToast(`Copied ${toInsert.length} ${toInsert.length === 1 ? 'block' : 'blocks'} from last week`);
        }
      });
    },
    [blocks, isDemoMode, onDemoBlocksChange, prevWeekBlocks, remoteBlocks, showToast, userId, weekStart],
  );

  const handleRolloverUnfinished = useCallback(() => {
    if (rolloverPlan.updates.length === 0) return;
    const updateMap = new Map(rolloverPlan.updates.map((u) => [u.id, u]));

    if (isDemoMode) {
      onDemoBlocksChange?.((prev) =>
        prev.map((b) => {
          const upd = updateMap.get(b.id);
          if (!upd) return b;
          return { ...b, weekStart: upd.weekStart, dayOfWeek: upd.dayOfWeek };
        }),
      );
      const count = rolloverPlan.updates.length;
      showToast(
        `Moved ${count} unfinished ${count === 1 ? 'block' : 'blocks'} to ${rolloverPlan.destinationLabel}`,
      );
      return;
    }

    const snapshot = remoteBlocks;
    setRemoteBlocks((prev) =>
      prev
        .map((b) => {
          const upd = updateMap.get(b.id);
          if (!upd) return b;
          return { ...b, weekStart: upd.weekStart, dayOfWeek: upd.dayOfWeek };
        })
        .filter((b) => b.weekStart === weekStart),
    );

    void applyWeeklyPlanRolloverUpdates(userId, rolloverPlan.updates).then((res) => {
      if (!res.ok) {
        setRemoteBlocks(snapshot);
        showToast(`Roll over failed: ${res.error}`, true);
      } else {
        const count = rolloverPlan.updates.length;
        showToast(
          `Moved ${count} unfinished ${count === 1 ? 'block' : 'blocks'} to ${rolloverPlan.destinationLabel}`,
        );
      }
    });
  }, [isDemoMode, onDemoBlocksChange, remoteBlocks, rolloverPlan, showToast, userId, weekStart]);

  const handleShiftWeek = (deltaWeeks: number) => {
    setWeekStart((prev) => shiftWeekStart(prev, deltaWeeks));
  };

  // =========================================================================
  // Shared Block Card Renderer (Timeline compact vs Board/List full card)
  // =========================================================================

  const renderBlockCard = (
    block: WeeklyPlanBlock,
    variant: 'timeline' | 'board' | 'unscheduled',
    showDayBadge = false,
  ) => {
    const theme = getOption1BlockTheme(block.subject, block.blockType);
    const canCheck = block.blockType !== 'class';
    const canStart = !block.completed && block.blockType !== 'class';
    const timeLabel = formatBlockTimeRange(block.startTime, block.durationMinutes);
    const isShortTimeline = variant === 'timeline' && block.durationMinutes <= 45;

    return (
      <div
        key={block.id}
        data-testid={`wp-block-${block.id}`}
        role="button"
        tabIndex={0}
        onClick={() => openEditModal(block)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openEditModal(block);
          }
        }}
        className={`group relative flex h-full w-full cursor-pointer flex-col justify-between overflow-hidden rounded-[12px] text-left transition-opacity duration-[150ms] hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50 ${
          theme.surfaceClass
        } ${block.completed ? 'opacity-55' : 'opacity-100'} ${
          variant === 'timeline'
            ? isShortTimeline
              ? 'px-2 py-1'
              : 'px-2.5 py-1.5'
            : variant === 'unscheduled'
              ? 'px-3 py-2'
              : 'px-3 py-2.5'
        }`}
      >
        <div className="min-w-0">
          {/* Top metadata row: Tag pill + Checkbox / Recurring */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                className="inline-flex shrink-0 items-center rounded px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-[0.08em]"
                style={{
                  backgroundColor: 'rgba(10, 10, 14, 0.42)',
                  color: theme.accentColor,
                }}
              >
                {theme.tagLabel}
              </span>
              {showDayBadge && (
                <span className="text-[10px] font-medium opacity-75">
                  {dayColumns[block.dayOfWeek]?.shortLabel}
                </span>
              )}
              {block.isRecurring && (
                <Repeat className="h-2.5 w-2.5 shrink-0 opacity-70" aria-label="Repeats weekly" />
              )}
            </div>

            {canCheck && (
              <button
                type="button"
                aria-label={block.completed ? `Mark "${block.title}" incomplete` : `Mark "${block.title}" complete`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleCompleted(block);
                }}
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                  block.completed
                    ? 'border-white/70 bg-white text-[#0A0A0E]'
                    : 'border-current/45 bg-black/25 hover:border-current'
                }`}
              >
                {block.completed && <Check className="h-3 w-3 stroke-[3]" />}
              </button>
            )}
          </div>

          {/* Title */}
          <p
            className={`mt-1 font-semibold leading-snug ${
              isShortTimeline ? 'truncate text-[11px]' : 'line-clamp-2 text-xs'
            } ${block.completed ? 'line-through' : ''}`}
          >
            {block.title}
          </p>
        </div>

        {/* Bottom row: Time range / duration + compact circular Play button */}
        {!isShortTimeline && (
          <div className="mt-1.5 flex items-center justify-between gap-1.5">
            <span className="truncate text-[10px] opacity-80 tabular-nums">{timeLabel}</span>
            {canStart && (
              <button
                type="button"
                aria-label="Start"
                title="Start"
                data-testid={`wp-board-start-block-${block.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onStartBlock(block, e.currentTarget);
                }}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-black shadow-sm transition-colors duration-150 hover:bg-[#E4E4E7] active:scale-95"
              >
                <Play className="h-3 w-3 translate-x-[0.5px] fill-current" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  // =========================================================================
  // Progress Bars Metadata (Strictly Option 1 Light Pastel Accents)
  // =========================================================================

  const subjectBars = [
    {
      key: 'bio' as const,
      label: 'BIO',
      actual: summary.actualHours.bio,
      target: targets.bioHours,
      tokens: getSubjectColorClasses('bio'),
    },
    {
      key: 'chem' as const,
      label: 'CHEM',
      actual: summary.actualHours.chem,
      target: targets.chemHours,
      tokens: getSubjectColorClasses('chem'),
    },
    {
      key: 'phys' as const,
      label: 'PHYS',
      actual: summary.actualHours.phys,
      target: targets.physHours,
      tokens: getSubjectColorClasses('phys'),
    },
  ];

  const prevRecurringCount = useMemo(
    () => (prevWeekBlocks ?? []).filter((b) => b.isRecurring && b.blockType === 'class').length,
    [prevWeekBlocks],
  );
  const prevAllCount = (prevWeekBlocks ?? []).length;

  return (
    <main
      data-testid="week-planner-view"
      className={`safe-page relative z-10 mx-auto flex min-h-dvh w-full max-w-[1380px] flex-col ${
        rolloverPlan.updates.length > 0 ? 'pb-24 md:pb-12' : ''
      }`}
    >
      {/* 1. Top Navigation Row */}
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={(e) => onBack(e.currentTarget)}
            className="obsidian-glass-interactive inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-3.5 text-xs font-medium text-[#A1A1AA] hover:text-white whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Dashboard</span>
          </button>
          <h1 className="truncate text-lg font-bold tracking-[-0.02em] text-white sm:text-xl">
            Week Planner
          </h1>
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

      {/* 2. Planner Controls Row: Week Switcher · View Toggle · Copy Last Week · + Add Block */}
      <section
        aria-label="Week Planner Controls"
        className="mt-4 flex flex-wrap items-center justify-between gap-3"
      >
        {/* Left: Week Switcher */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-10 items-center rounded-full border border-white/12 bg-[#0A0A0E] p-1">
            <button
              type="button"
              onClick={() => handleShiftWeek(-1)}
              aria-label="Previous week"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#A1A1AA] transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span
              data-testid="wp-week-range-label"
              className="px-2.5 text-xs font-semibold text-white tabular-nums whitespace-nowrap sm:text-[13px]"
            >
              {formatWeekRangeLabel(weekStart)}
            </span>
            <button
              type="button"
              onClick={() => handleShiftWeek(1)}
              aria-label="Next week"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#A1A1AA] transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {!isViewingCurrentWeek && (
            <button
              type="button"
              onClick={() => {
                setWeekStart(currentColomboWeekStart);
                setSelectedMobileDay(todayDow);
              }}
              className="inline-flex h-9 items-center rounded-full border border-white/15 bg-white/[0.05] px-3 text-xs font-medium text-[#D4D4D8] transition-colors hover:border-white/30 hover:text-white"
            >
              Today
            </button>
          )}
        </div>

        {/* Right: View Toggle + Copy Last Week + Add Block */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Desktop view toggle: Board | Timeline */}
          <div className="hidden md:block">
            <MonochromeTabs
              aria-label="Desktop planner view"
              value={viewMode}
              onValueChange={setViewMode}
              size="sm"
              options={[
                { value: 'board', label: 'Board' },
                { value: 'timeline', label: 'Timeline' },
              ]}
            />
          </div>

          {/* Mobile view toggle: List | Timeline */}
          <div className="md:hidden">
            <MonochromeTabs
              aria-label="Mobile planner view"
              value={viewMode}
              onValueChange={setViewMode}
              size="sm"
              options={[
                { value: 'board', label: 'List' },
                { value: 'timeline', label: 'Timeline' },
              ]}
            />
          </div>

          {/* Copy Last Week Popover Trigger */}
          <div className="relative">
            <button
              type="button"
              data-testid="wp-copy-last-week-btn"
              onClick={handleToggleCopyPopover}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/16 bg-[#0A0A0E] px-3.5 text-xs font-medium text-[#D4D4D8] transition-colors hover:border-white/30 hover:text-white whitespace-nowrap"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Copy Last Week</span>
            </button>

            {copyPopoverOpen && (
              <div
                role="dialog"
                aria-label="Copy from last week"
                className="absolute right-0 top-12 z-40 w-64 rounded-2xl border border-white/15 bg-[#0A0A0E] p-3 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.95)]"
              >
                <div className="flex items-center justify-between gap-2 pb-2">
                  <p className="text-xs font-semibold text-white">Copy from previous week</p>
                  <button
                    type="button"
                    onClick={() => setCopyPopoverOpen(false)}
                    aria-label="Close copy options"
                    className="flex h-6 w-6 items-center justify-center rounded-full text-[#71717A] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {loadingPrevWeek ? (
                  <div className="flex items-center gap-2 py-3 text-xs text-[#A1A1AA]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Checking previous week…</span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => handleExecuteCopyLastWeek('recurring_classes')}
                      className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-left text-xs font-medium text-white transition-colors hover:border-white/25 hover:bg-white/[0.08]"
                    >
                      <span>Recurring classes only</span>
                      <span className="text-[11px] text-[#A1A1AA] tabular-nums">
                        {prevRecurringCount}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExecuteCopyLastWeek('all')}
                      className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-left text-xs font-medium text-white transition-colors hover:border-white/25 hover:bg-white/[0.08]"
                    >
                      <span>All blocks</span>
                      <span className="text-[11px] text-[#A1A1AA] tabular-nums">
                        {prevAllCount}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Primary White + Add Block Pill Button */}
          <button
            type="button"
            data-testid="wp-add-block-btn"
            onClick={() => openCreateModal(isViewingCurrentWeek ? todayDow : selectedMobileDay, '08:00')}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#0A0A0E] transition-colors hover:bg-[#E4E4E7] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Add Block</span>
          </button>
        </div>
      </section>

      {/* 3. Slim Weekly Progress Summary Card */}
      <section
        aria-label="Weekly Progress Summary"
        data-testid="wp-summary-card"
        className="relative mt-4 rounded-[22px] border border-white/[0.12] bg-[#0A0A0E] px-4 py-3.5 sm:px-5 sm:py-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 tabular-nums">
            <p className="text-sm font-semibold text-white">
              {formatHoursCompact(summary.plannedStudyHours)} / {formatHoursCompact(summary.weeklyGoalHours)}{' '}
              <span className="font-normal text-[#A1A1AA]">planned</span>
            </p>
            <span className="text-xs text-[#52525B]" aria-hidden="true">
              ·
            </span>
            <p className="text-xs text-[#A1A1AA]">
              {formatHoursCompact(summary.actualHours.total)} logged this week
            </p>
          </div>

          <div className="flex items-center gap-2">
            {/* Desktop Roll Over Unfinished Button */}
            {rolloverPlan.updates.length > 0 && (
              <button
                type="button"
                data-testid="wp-rollover-desktop-btn"
                onClick={handleRolloverUnfinished}
                className="hidden h-8 items-center gap-1.5 rounded-full border border-white/14 bg-white/[0.04] px-3 text-[11px] font-medium text-[#D4D4D8] transition-colors hover:border-white/30 hover:text-white md:inline-flex"
              >
                <CornerDownRight className="h-3.5 w-3.5" />
                <span>
                  Roll over unfinished ({rolloverPlan.updates.length} →{' '}
                  {rolloverPlan.destinationLabel})
                </span>
              </button>
            )}

            <button
              type="button"
              data-testid="wp-edit-targets-btn"
              onClick={openTargetEditor}
              aria-label="Edit weekly subject targets"
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.03] px-3 text-[11px] font-medium text-[#A1A1AA] transition-colors hover:border-white/25 hover:text-white"
            >
              <Pencil className="h-3 w-3" />
              <span>Targets</span>
            </button>
          </div>
        </div>

        {/* 3 Compact Pastel Subject Progress Bars (BIO / CHEM / PHYS) */}
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-4">
          {subjectBars.map((bar) => {
            const pct =
              bar.target > 0 ? Math.min(100, Math.round((bar.actual / bar.target) * 100)) : 0;
            return (
              <button
                key={bar.key}
                type="button"
                onClick={openTargetEditor}
                className="group flex flex-col gap-1.5 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-left transition-colors hover:border-white/[0.16] hover:bg-white/[0.04]"
              >
                <div className="flex items-baseline justify-between gap-2 tabular-nums">
                  <span
                    className={`text-[11px] font-bold tracking-[0.08em] ${bar.tokens.text}`}
                  >
                    {bar.label}
                  </span>
                  <span className="text-[11px] text-[#D4D4D8]">
                    {formatHoursCompact(bar.actual)}{' '}
                    <span className="text-[#71717A]">/ {formatHoursCompact(bar.target)}</span>
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ${bar.tokens.bar}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>

        {/* Inline Target Editor Popover */}
        {targetPopoverOpen && (
          <div
            role="dialog"
            aria-label="Edit Weekly Targets"
            data-testid="wp-targets-popover"
            className="absolute right-4 top-14 z-40 w-72 rounded-2xl border border-white/16 bg-[#0A0A0E] p-4 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.96)]"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-white">Weekly Study Targets (hours)</p>
              <button
                type="button"
                onClick={() => setTargetPopoverOpen(false)}
                aria-label="Close targets editor"
                className="flex h-6 w-6 items-center justify-center rounded-full text-[#71717A] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-3 space-y-2.5">
              {(
                [
                  { id: 'bio', label: 'Biology', dotClass: getSubjectColorClasses('bio').dot },
                  { id: 'chem', label: 'Chemistry', dotClass: getSubjectColorClasses('chem').dot },
                  { id: 'phys', label: 'Physics', dotClass: getSubjectColorClasses('phys').dot },
                ] as const
              ).map((item) => (
                <label
                  key={item.id}
                  className="flex items-center justify-between gap-3 text-xs font-medium text-[#D4D4D8]"
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={`h-2 w-2 rounded-full ${item.dotClass}`}
                      aria-hidden="true"
                    />
                    {item.label}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={80}
                      step={0.5}
                      value={targetDraft[item.id]}
                      onChange={(e) =>
                        setTargetDraft((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      className="h-9 w-20 rounded-lg border border-white/14 bg-white/[0.05] px-2.5 text-right text-xs text-white tabular-nums focus:border-white/35 focus:outline-none"
                    />
                    <span className="text-[11px] text-[#71717A]">h</span>
                  </div>
                </label>
              ))}
            </div>
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setTargetPopoverOpen(false)}
                className="h-9 rounded-xl px-3 text-xs text-[#A1A1AA] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveTargets}
                className="h-9 rounded-xl bg-white px-4 text-xs font-semibold text-[#0A0A0E] hover:bg-[#E4E4E7]"
              >
                Save Targets
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 4. Mobile 7-Day Horizontal Strip (<md, List view only — Timeline renders full horizontally scrollable 7-column grid) */}
      {viewMode === 'board' && (
        <section aria-label="Select day of week" className="mt-4 md:hidden">
          <div className="grid grid-cols-7 gap-1.5 rounded-2xl border border-white/[0.10] bg-[#0A0A0E] p-1.5">
            {dayColumns.map((col) => {
              const selected = selectedMobileDay === col.dayOfWeek;
              const hasBlocks = blocksByDay[col.dayOfWeek].length > 0;
              return (
                <button
                  key={col.dateKey}
                  type="button"
                  onClick={() => setSelectedMobileDay(col.dayOfWeek)}
                  className={`flex min-h-[54px] flex-col items-center justify-center rounded-xl py-1.5 transition-colors ${
                    selected
                      ? 'bg-white text-[#0A0A0E]'
                      : col.isToday
                        ? 'border border-white/30 bg-white/[0.05] text-white'
                        : 'text-[#A1A1AA] hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <span className="text-[10px] font-semibold uppercase tracking-[0.06em]">
                    {col.shortLabel}
                  </span>
                  <span className="mt-0.5 text-sm font-bold tabular-nums">{col.dayNumber}</span>
                  <span
                    aria-hidden="true"
                    className={`mt-1 h-1 w-1 rounded-full ${
                      hasBlocks
                        ? selected
                          ? 'bg-[#0A0A0E]'
                          : 'bg-white/70'
                        : 'bg-transparent'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 5. Main Planner Canvas (Timeline OR Board/List) */}
      {loadingWeek ? (
        <div className="mt-4 flex flex-1 items-center justify-center rounded-[22px] border border-white/[0.10] bg-[#0A0A0E] py-20">
          <div className="flex items-center gap-2.5 text-xs text-[#A1A1AA]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading week plan…</span>
          </div>
        </div>
      ) : viewMode === 'timeline' ? (
        <section
          aria-label="Weekly Timeline"
          data-testid="wp-timeline-view"
          className="mt-4 flex flex-1 flex-col overflow-hidden rounded-[22px] border border-white/[0.12] bg-[#0A0A0E]"
        >
          <WeekTimetableGrid
            mode="full"
            weekStart={weekStart}
            blocks={blocks}
            onSelectBlock={(block) => openEditModal(block)}
            onStartBlock={onStartBlock}
            onToggleComplete={handleToggleCompleted}
            onEmptySlotClick={(dayOfWeek, startTime) => openCreateModal(dayOfWeek, startTime)}
          />
        </section>
      ) : (
        /* BOARD VIEW (Desktop 7-col) / LIST VIEW (Mobile selected day agenda) */
        <section
          aria-label="Weekly Board and Agenda"
          data-testid="wp-board-view"
          className="mt-4 flex-1"
        >
          {/* Desktop 7-Column Board */}
          <div className="hidden gap-3 md:grid md:grid-cols-7">
            {dayColumns.map((col) => {
              const dayList = blocksByDay[col.dayOfWeek];
              const dayStudyMins = dayList
                .filter((b) => b.blockType !== 'class')
                .reduce((acc, b) => acc + b.durationMinutes, 0);
              return (
                <div
                  key={col.dateKey}
                  className={`flex min-h-[440px] flex-col rounded-[20px] border bg-[#0A0A0E] p-2.5 ${
                    col.isToday
                      ? 'border-white/25 border-t-2 border-t-white'
                      : 'border-white/[0.10]'
                  }`}
                >
                  {/* Column Header */}
                  <div className="flex items-baseline justify-between gap-1 border-b border-white/[0.08] pb-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-white">{col.shortLabel}</span>
                        <span className="text-xs text-[#71717A] tabular-nums">{col.dayNumber}</span>
                      </div>
                      {dayStudyMins > 0 && (
                        <p className="mt-0.5 text-[10px] text-[#71717A] tabular-nums">
                          {formatDurationCompact(dayStudyMins)} study
                        </p>
                      )}
                    </div>
                    {col.isToday && (
                      <span className="rounded-full bg-white px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-[0.06em] text-[#0A0A0E]">
                        TODAY
                      </span>
                    )}
                  </div>

                  {/* Day Cards */}
                  <div className="mt-2.5 flex flex-1 flex-col gap-2">
                    {dayList.length === 0 ? (
                      <p className="py-6 text-center text-[11px] text-[#52525B]">No blocks</p>
                    ) : (
                      dayList.map((block) => (
                        <div key={block.id} className="shrink-0">
                          {renderBlockCard(block, 'board')}
                        </div>
                      ))
                    )}
                  </div>

                  {/* Subtle + Add Block footer button */}
                  <button
                    type="button"
                    onClick={() => openCreateModal(col.dayOfWeek, '08:00')}
                    className="mt-3 inline-flex h-9 w-full items-center justify-center gap-1 rounded-xl border border-dashed border-white/[0.14] text-[11px] font-medium text-[#A1A1AA] transition-colors hover:border-white/30 hover:bg-white/[0.04] hover:text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Block</span>
                  </button>
                </div>
              );
            })}
          </div>

          {/* Mobile Single-Day Agenda List (<md) */}
          <div className="rounded-[22px] border border-white/[0.12] bg-[#0A0A0E] p-4 md:hidden">
            {(() => {
              const col = dayColumns[selectedMobileDay] ?? dayColumns[0];
              const dayList = blocksByDay[col.dayOfWeek];
              return (
                <>
                  <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-bold text-white">
                        {col.fullLabel} {col.dayNumber}
                      </h2>
                      {col.isToday && (
                        <span className="rounded-full bg-white px-2 py-[1px] text-[10px] font-bold uppercase tracking-[0.06em] text-[#0A0A0E]">
                          TODAY
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => openCreateModal(col.dayOfWeek, '08:00')}
                      className="inline-flex h-9 items-center gap-1 rounded-full border border-white/15 bg-white/[0.05] px-3 text-xs font-medium text-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add</span>
                    </button>
                  </div>

                  <div className="mt-3 space-y-2.5">
                    {dayList.length === 0 ? (
                      <div className="py-10 text-center">
                        <p className="text-xs text-[#71717A]">Nothing planned for {col.fullLabel}.</p>
                        <button
                          type="button"
                          onClick={() => openCreateModal(col.dayOfWeek, '08:00')}
                          className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#0A0A0E]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Add Block</span>
                        </button>
                      </div>
                    ) : (
                      dayList.map((block) => (
                        <div key={block.id}>{renderBlockCard(block, 'board')}</div>
                      ))
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </section>
      )}

      {/* 6. Mobile Bottom Roll Over Unfinished Bar (appears cleanly above gesture pill when items exist) */}
      {rolloverPlan.updates.length > 0 && (
        <div
          data-testid="wp-rollover-mobile-bar"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.12] bg-[#0A0A0E]/96 px-4 pt-3 md:hidden"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.75rem)' }}
        >
          <button
            type="button"
            onClick={handleRolloverUnfinished}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-white/20 bg-white/[0.08] px-4 text-xs font-semibold text-white active:bg-white/15"
          >
            <CornerDownRight className="h-4 w-4" />
            <span>
              Roll over unfinished ({rolloverPlan.updates.length} → {rolloverPlan.destinationLabel})
            </span>
          </button>
        </div>
      )}

      {/* 7. Add / Edit Block Modal */}
      <WeekPlannerBlockModal
        open={blockModalOpen}
        init={blockModalInit}
        userId={userId}
        weekStart={weekStart}
        topicMedium={topicMedium}
        paperPacks={paperPacks}
        nextSortOrderForDay={nextSortOrderForDay}
        onSave={handleSaveBlock}
        onDelete={handleDeleteBlock}
        onStartBlock={onStartBlock}
        onClose={() => setBlockModalOpen(false)}
      />

      {/* 8. Clean Monochrome Toast for Errors / Confirmations */}
      {toast && (
        <div
          role={toast.isError ? 'alert' : 'status'}
          className="fixed bottom-5 right-5 z-50 flex max-w-sm items-center gap-2.5 rounded-2xl border border-white/20 bg-[#0A0A0E] px-4 py-3 text-xs font-medium text-white shadow-[0_16px_40px_-10px_rgba(0,0,0,0.95)]"
          style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 1.25rem)' }}
        >
          <span className="leading-snug">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="text-[#71717A] hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </main>
  );
}
