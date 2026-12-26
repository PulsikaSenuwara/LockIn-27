import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Loader2 } from 'lucide-react';
import { WeekTimetableGrid } from './WeekTimetableGrid';
import { WeekPlannerBlockModal, type BlockModalDraftInit } from './WeekPlannerBlockModal';
import { getColomboDateKey } from '../lib/time';
import { getColomboWeekStart } from '../lib/weekPlanner';
import {
  deleteWeeklyPlanBlock,
  fetchWeeklyPlansForWeek,
  upsertWeeklyPlanBlock,
} from '../lib/weekPlannerApi';
import { getSubjectColorClasses } from '../theme/subjectColors';
import type { PaperPack, TopicMedium, WeeklyPlanBlock } from '../types/lockin';

interface DashboardThisWeekCardProps {
  userId: string | null;
  isDemoMode?: boolean;
  demoBlocks?: readonly WeeklyPlanBlock[];
  onDemoSaveBlock?: (block: WeeklyPlanBlock, isNew: boolean) => void;
  onDemoDeleteBlock?: (blockId: string) => void;
  topicMedium: TopicMedium;
  paperPacks: readonly PaperPack[];
  onOpenWeekPlanner: (sourceEl: Element | null) => void;
  onStartBlock: (block: WeeklyPlanBlock, sourceEl: Element | null) => void;
}

export function DashboardThisWeekCard({
  userId,
  isDemoMode = false,
  demoBlocks,
  onDemoSaveBlock,
  onDemoDeleteBlock,
  topicMedium,
  paperPacks,
  onOpenWeekPlanner,
  onStartBlock,
}: DashboardThisWeekCardProps) {
  const weekStart = getColomboWeekStart(getColomboDateKey());
  const [remoteBlocks, setRemoteBlocks] = useState<WeeklyPlanBlock[]>([]);
  const [loading, setLoading] = useState<boolean>(!isDemoMode && Boolean(userId));
  const [modalOpen, setModalOpen] = useState<boolean>(false);
  const [modalInit, setModalInit] = useState<BlockModalDraftInit | null>(null);
  const [toastError, setToastError] = useState<string | null>(null);

  const blocks = isDemoMode
    ? (demoBlocks ?? []).filter((b) => b.weekStart === weekStart)
    : remoteBlocks;

  const bio = getSubjectColorClasses('bio');
  const chem = getSubjectColorClasses('chem');
  const phys = getSubjectColorClasses('phys');

  const showError = useCallback((msg: string) => {
    setToastError(msg);
    window.setTimeout(() => {
      setToastError((prev) => (prev === msg ? null : prev));
    }, 4000);
  }, []);

  // Fetch ONLY the active current week's blocks from public.weekly_plans (skipped completely in Demo Mode)
  useEffect(() => {
    if (isDemoMode || !userId) {
      setRemoteBlocks([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void fetchWeeklyPlansForWeek(userId, weekStart).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setRemoteBlocks(res.blocks);
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isDemoMode, userId, weekStart]);

  const nextSortOrderForDay = useCallback(
    (dayOfWeek: number) => {
      const dayItems = blocks.filter((b) => b.dayOfWeek === dayOfWeek);
      if (dayItems.length === 0) return 0;
      return Math.max(...dayItems.map((b) => b.sortOrder)) + 1;
    },
    [blocks],
  );

  const handleSelectBlock = useCallback((block: WeeklyPlanBlock) => {
    setModalInit({ mode: 'edit', block });
    setModalOpen(true);
  }, []);

  const handleSaveBlock = useCallback(
    (block: WeeklyPlanBlock, isNew: boolean) => {
      setModalOpen(false);
      if (isDemoMode) {
        onDemoSaveBlock?.(block, isNew);
        return;
      }
      if (!userId) return;
      const snapshot = remoteBlocks;
      setRemoteBlocks((prev) =>
        isNew ? [...prev, block] : prev.map((b) => (b.id === block.id ? block : b)),
      );
      void upsertWeeklyPlanBlock(userId, block).then((res) => {
        if (!res.ok) {
          setRemoteBlocks(snapshot);
          showError(res.error || 'Could not save block.');
        }
      });
    },
    [isDemoMode, onDemoSaveBlock, remoteBlocks, showError, userId],
  );

  const handleDeleteBlock = useCallback(
    (blockId: string) => {
      setModalOpen(false);
      if (isDemoMode) {
        onDemoDeleteBlock?.(blockId);
        return;
      }
      if (!userId) return;
      const snapshot = remoteBlocks;
      setRemoteBlocks((prev) => prev.filter((b) => b.id !== blockId));
      void deleteWeeklyPlanBlock(userId, blockId).then((res) => {
        if (!res.ok) {
          setRemoteBlocks(snapshot);
          showError(res.error || 'Could not delete block.');
        }
      });
    },
    [isDemoMode, onDemoDeleteBlock, remoteBlocks, showError, userId],
  );

  return (
    <section
      aria-label="This Week Timetable"
      data-testid="dashboard-this-week-card"
      className="mt-5 overflow-hidden rounded-[24px] border border-white/[0.12] bg-[#0A0A0E] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_20px_50px_-24px_rgba(0,0,0,0.85)]"
    >
      {/* Minimal Header: Left "This Week" | Right "Open Planner ->" ONLY */}
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3 sm:px-5">
        <h2 className="text-sm font-semibold tracking-[-0.01em] text-white">This Week</h2>
        <button
          type="button"
          data-testid="dashboard-open-planner-link"
          onClick={(e) => onOpenWeekPlanner(e.currentTarget)}
          className="inline-flex items-center gap-1 text-xs font-medium text-[#A1A1AA] transition-colors duration-[180ms] hover:text-white whitespace-nowrap"
        >
          <span>Open Planner</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Compact 7-Column Timetable Grid (Capped scrollable viewport) */}
      {loading ? (
        <div className="flex h-[320px] items-center justify-center md:h-[360px]">
          <div className="flex items-center gap-2 text-xs text-[#71717A]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Loading timetable…</span>
          </div>
        </div>
      ) : (
        <WeekTimetableGrid
          mode="compact"
          weekStart={weekStart}
          blocks={blocks}
          onSelectBlock={handleSelectBlock}
          onStartBlock={onStartBlock}
        />
      )}

      {/* Single Tiny Bottom Legend Row */}
      <div
        data-testid="dashboard-this-week-legend"
        className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] px-4 py-2 sm:px-5"
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#A1A1AA]">
          <span className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${bio.dot}`} aria-hidden="true" />
            <span>Bio</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${chem.dot}`} aria-hidden="true" />
            <span>Chem</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${phys.dot}`} aria-hidden="true" />
            <span>Phys</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-3.5 rounded-[3px] border border-dashed border-white/40 bg-white/[0.04]"
              aria-hidden="true"
            />
            <span>Class</span>
          </span>
        </div>

        {toastError && (
          <span role="alert" className="text-[11px] text-[#E4E4E7]">
            {toastError}
          </span>
        )}
      </div>

      {/* Edit / Start Modal triggered when tapping any timetable block */}
      {userId && (
        <WeekPlannerBlockModal
          open={modalOpen}
          init={modalInit}
          userId={userId}
          weekStart={weekStart}
          topicMedium={topicMedium}
          paperPacks={paperPacks}
          nextSortOrderForDay={nextSortOrderForDay}
          onSave={handleSaveBlock}
          onDelete={handleDeleteBlock}
          onStartBlock={onStartBlock}
          onClose={() => setModalOpen(false)}
        />
      )}
    </section>
  );
}
