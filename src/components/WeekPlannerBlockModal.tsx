import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Play, Repeat, Trash2, X } from 'lucide-react';
import { getUnitCodeLabel, getUnitTitle, getUnitsBySubject } from '../data/syllabus';
import { BACKDROP_VARIANTS, MODAL_VARIANTS, TRANSITION_PANEL } from '../lib/motion';
import {
  DURATION_PRESET_CHIPS,
  WEEK_DAYS_SHORT,
  generateWeeklyPlanId,
  getOption1BlockTheme,
  normalizeStartTime,
  plannerSubjectToAppSubject,
} from '../lib/weekPlanner';
import type {
  PaperPack,
  TopicMedium,
  WeeklyPlanBlock,
  WeeklyPlanBlockType,
  WeeklyPlanSubject,
} from '../types/lockin';

export interface BlockModalDraftInit {
  mode: 'create' | 'edit';
  block?: WeeklyPlanBlock;
  defaultDayOfWeek?: number;
  defaultStartTime?: string | null;
}

interface WeekPlannerBlockModalProps {
  open: boolean;
  init: BlockModalDraftInit | null;
  userId: string;
  weekStart: string;
  topicMedium: TopicMedium;
  paperPacks: readonly PaperPack[];
  nextSortOrderForDay: (dayOfWeek: number) => number;
  onSave: (block: WeeklyPlanBlock, isNew: boolean) => void;
  onDelete: (blockId: string) => void;
  onStartBlock?: (block: WeeklyPlanBlock, sourceEl: Element | null) => void;
  onClose: () => void;
}

const BLOCK_TYPE_OPTIONS: readonly { value: WeeklyPlanBlockType; label: string }[] = [
  { value: 'study', label: 'Study' },
  { value: 'paper', label: 'Paper' },
  { value: 'class', label: 'Class' },
  { value: 'task', label: 'Task' },
] as const;

const SUBJECT_OPTIONS: readonly { value: WeeklyPlanSubject; label: string; short: string }[] = [
  { value: 'bio', label: 'Biology', short: 'BIO' },
  { value: 'chem', label: 'Chemistry', short: 'CHEM' },
  { value: 'phys', label: 'Physics', short: 'PHYS' },
  { value: 'general', label: 'General', short: 'GEN' },
] as const;

export function WeekPlannerBlockModal({
  open,
  init,
  userId,
  weekStart,
  topicMedium,
  paperPacks,
  nextSortOrderForDay,
  onSave,
  onDelete,
  onStartBlock,
  onClose,
}: WeekPlannerBlockModalProps) {
  const isEdit = init?.mode === 'edit' && Boolean(init.block);
  const editingBlock = isEdit ? init?.block : undefined;

  const [title, setTitle] = useState('');
  const [blockType, setBlockType] = useState<WeeklyPlanBlockType>('study');
  const [subject, setSubject] = useState<WeeklyPlanSubject>('bio');
  const [dayOfWeek, setDayOfWeek] = useState<number>(0);
  const [unscheduled, setUnscheduled] = useState<boolean>(false);
  const [startTime, setStartTime] = useState<string>('08:00');
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [customMinutesInput, setCustomMinutesInput] = useState<string>('60');
  const [linkedUnitId, setLinkedUnitId] = useState<string>('');
  const [linkedPaperId, setLinkedPaperId] = useState<string>('');
  const [isRecurring, setIsRecurring] = useState<boolean>(false);
  const [notes, setNotes] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);

  // Hydrate modal fields whenever opened
  useEffect(() => {
    if (!open || !init) return;
    setError(null);
    setConfirmDelete(false);
    if (init.mode === 'edit' && init.block) {
      const b = init.block;
      setTitle(b.title);
      setBlockType(b.blockType);
      setSubject(b.subject);
      setDayOfWeek(b.dayOfWeek);
      setUnscheduled(b.startTime === null);
      setStartTime(b.startTime ?? '08:00');
      setDurationMinutes(b.durationMinutes);
      setCustomMinutesInput(String(b.durationMinutes));
      setLinkedUnitId(b.linkedUnitId ?? '');
      setLinkedPaperId(b.linkedPaperId ?? '');
      setIsRecurring(b.isRecurring);
      setNotes(b.notes ?? '');
    } else {
      const initTime = normalizeStartTime(init.defaultStartTime);
      setTitle('');
      setBlockType('study');
      setSubject('bio');
      setDayOfWeek(init.defaultDayOfWeek ?? 0);
      setUnscheduled(init.defaultStartTime === null);
      setStartTime(initTime ?? '08:00');
      setDurationMinutes(60);
      setCustomMinutesInput('60');
      setLinkedUnitId('');
      setLinkedPaperId('');
      setIsRecurring(false);
      setNotes('');
    }
  }, [init, open]);

  // Escape key closes modal cleanly
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  const appSubject = plannerSubjectToAppSubject(subject);

  // Syllabus units & subtopics for the selected subject (includes Physics Practicals for Physics)
  const subjectUnits = useMemo(() => {
    if (!appSubject) return [];
    return getUnitsBySubject(appSubject);
  }, [appSubject]);

  // Available past paper packs for the selected subject (strictly no Wiwarana labels on Bio/Chem)
  const subjectPaperPacks = useMemo(() => {
    if (!appSubject) return [];
    return paperPacks
      .filter((p) => p.subject === appSubject)
      .sort((a, b) => b.year - a.year);
  }, [appSubject, paperPacks]);

  // Clear stale unit/paper links if subject changes to one that doesn't contain them
  const handleSubjectChange = (next: WeeklyPlanSubject) => {
    setSubject(next);
    setLinkedUnitId('');
    setLinkedPaperId('');
  };

  const handleBlockTypeChange = (next: WeeklyPlanBlockType) => {
    setBlockType(next);
    if (next === 'paper') {
      setLinkedUnitId('');
    } else {
      setLinkedPaperId('');
    }
    if (next === 'class' && !isEdit) {
      setIsRecurring(true);
    }
  };

  const handleSelectPresetDuration = (mins: number) => {
    setDurationMinutes(mins);
    setCustomMinutesInput(String(mins));
    setError(null);
  };

  const handleCustomMinutesChange = (raw: string) => {
    setCustomMinutesInput(raw);
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 720) {
      setDurationMinutes(Math.round(parsed));
    }
    if (error) setError(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanedTitle = title.trim();
    if (!cleanedTitle) {
      setError('Enter a block title.');
      return;
    }

    const parsedDuration = Math.round(Number(customMinutesInput));
    if (!Number.isFinite(parsedDuration) || parsedDuration < 5 || parsedDuration > 720) {
      setError('Duration must be between 5 and 720 minutes.');
      return;
    }

    const resolvedStartTime = unscheduled ? null : normalizeStartTime(startTime);
    if (!unscheduled && !resolvedStartTime) {
      setError('Choose a valid start time or mark as unscheduled.');
      return;
    }

    const block: WeeklyPlanBlock = {
      id: editingBlock ? editingBlock.id : generateWeeklyPlanId(),
      userId,
      weekStart: editingBlock ? editingBlock.weekStart : weekStart,
      dayOfWeek,
      startTime: resolvedStartTime,
      durationMinutes: parsedDuration,
      title: cleanedTitle,
      blockType,
      subject,
      completed: blockType === 'class' ? false : (editingBlock?.completed ?? false),
      isRecurring,
      sortOrder: editingBlock ? editingBlock.sortOrder : nextSortOrderForDay(dayOfWeek),
      linkedUnitId: blockType !== 'paper' && appSubject && linkedUnitId ? linkedUnitId : null,
      linkedPaperId: blockType === 'paper' && appSubject && linkedPaperId ? linkedPaperId : null,
      notes: notes.trim(),
    };

    onSave(block, !isEdit);
  };

  const previewTheme = getOption1BlockTheme(subject, blockType);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="wp-block-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wp-block-modal-title"
          variants={BACKDROP_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="hidden"
          transition={TRANSITION_PANEL}
          className="safe-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/85"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            key="wp-block-modal-panel"
            data-testid="wp-block-modal"
            variants={MODAL_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            transition={TRANSITION_PANEL}
            className="flex max-h-[min(92dvh,100%)] w-full max-w-xl flex-col overflow-hidden rounded-[26px] border border-white/14 bg-[#0A0A0E] shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_24px_60px_-24px_rgba(0,0,0,0.95)] will-change-transform"
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between gap-4 border-b border-white/[0.12] px-5 py-4 sm:px-6">
              <div className="flex items-center gap-2.5 min-w-0">
                <h2
                  id="wp-block-modal-title"
                  className="text-lg font-bold tracking-tight text-white truncate"
                >
                  {isEdit ? 'Edit Block' : 'Add Block'}
                </h2>
                <span
                  className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${previewTheme.surfaceClass}`}
                >
                  {previewTheme.tagLabel}
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close block editor"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-[#A1A1AA] transition-colors duration-[180ms] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <form
              onSubmit={handleSubmit}
              noValidate
              className="flex flex-1 flex-col overflow-hidden"
            >
              <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
                {/* 1. Title */}
                <div>
                  <label htmlFor="wp-title-input" className="block text-xs font-medium text-[#D4D4D8]">
                    Title
                  </label>
                  <input
                    id="wp-title-input"
                    data-testid="wp-title-input"
                    type="text"
                    required
                    maxLength={160}
                    autoFocus
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={
                      blockType === 'paper'
                        ? 'e.g. 2024 Physics Paper I (MCQ)'
                        : blockType === 'class'
                          ? 'e.g. Chemistry Theory Tuition'
                          : 'e.g. Organic Reactions Revision'
                    }
                    className="mt-1.5 h-11 w-full rounded-xl border border-white/14 bg-white/[0.04] px-3.5 text-sm text-white placeholder:text-[#52525B] transition-colors duration-[180ms] focus:border-white/35 focus:outline-none"
                  />
                </div>

                {/* 2. Block Type & Subject */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <span className="block text-xs font-medium text-[#D4D4D8]">Block Type</span>
                    <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                      {BLOCK_TYPE_OPTIONS.map((opt) => {
                        const active = blockType === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => handleBlockTypeChange(opt.value)}
                            className={`h-10 rounded-xl border text-xs font-semibold transition-colors duration-[150ms] ${
                              active
                                ? 'border-white/35 bg-white text-[#0A0A0E]'
                                : 'border-white/10 bg-white/[0.03] text-[#A1A1AA] hover:border-white/20 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-[#D4D4D8]">Subject</span>
                    <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                      {SUBJECT_OPTIONS.map((opt) => {
                        const active = subject === opt.value;
                        const chipTheme = getOption1BlockTheme(opt.value, blockType);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => handleSubjectChange(opt.value)}
                            className={`h-10 rounded-xl px-2.5 text-xs font-semibold transition-colors duration-[150ms] truncate ${
                              active
                                ? chipTheme.surfaceClass
                                : 'border border-white/10 bg-white/[0.03] text-[#A1A1AA] hover:border-white/20 hover:text-white'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* 3. Day of Week */}
                <div>
                  <span className="block text-xs font-medium text-[#D4D4D8]">Day of Week</span>
                  <div className="mt-1.5 grid grid-cols-7 gap-1.5">
                    {WEEK_DAYS_SHORT.map((label, idx) => {
                      const active = dayOfWeek === idx;
                      return (
                        <button
                          key={label}
                          type="button"
                          onClick={() => setDayOfWeek(idx)}
                          className={`h-10 rounded-xl border text-xs font-semibold transition-colors duration-[150ms] ${
                            active
                              ? 'border-white/35 bg-white text-[#0A0A0E]'
                              : 'border-white/10 bg-white/[0.03] text-[#A1A1AA] hover:border-white/20 hover:text-white'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4. Optional Start Time + Unscheduled Toggle */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="wp-start-time"
                      className="block text-xs font-medium text-[#D4D4D8]"
                    >
                      Start Time
                    </label>
                    <input
                      id="wp-start-time"
                      type="time"
                      disabled={unscheduled}
                      value={startTime}
                      onChange={(e) => {
                        setStartTime(e.target.value);
                        if (error) setError(null);
                      }}
                      className="mt-1.5 h-11 w-full rounded-xl border border-white/14 bg-white/[0.04] px-3.5 text-sm text-white tabular-nums transition-colors duration-[180ms] focus:border-white/35 focus:outline-none disabled:opacity-40"
                    />
                  </div>

                  <div className="flex items-end">
                    <label className="flex h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/12 bg-white/[0.03] px-3.5">
                      <span className="text-xs font-medium text-[#D4D4D8]">
                        Unscheduled / no fixed time
                      </span>
                      <input
                        type="checkbox"
                        checked={unscheduled}
                        onChange={(e) => setUnscheduled(e.target.checked)}
                        className="h-4 w-4 accent-white"
                      />
                    </label>
                  </div>
                </div>

                {/* 5. Duration Quick Chips + Custom Minutes */}
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#D4D4D8]">Duration</span>
                    <span className="text-[11px] text-[#71717A] tabular-nums">
                      {durationMinutes} min
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {DURATION_PRESET_CHIPS.map((chip) => {
                      const active = durationMinutes === chip.minutes;
                      return (
                        <button
                          key={chip.minutes}
                          type="button"
                          onClick={() => handleSelectPresetDuration(chip.minutes)}
                          className={`h-9 rounded-xl border px-3 text-xs font-semibold tabular-nums transition-colors duration-[150ms] ${
                            active
                              ? 'border-white/35 bg-white text-[#0A0A0E]'
                              : 'border-white/10 bg-white/[0.03] text-[#A1A1AA] hover:border-white/20 hover:text-white'
                          }`}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={5}
                        max={720}
                        step={5}
                        aria-label="Custom duration in minutes"
                        value={customMinutesInput}
                        onChange={(e) => handleCustomMinutesChange(e.target.value)}
                        className="h-9 w-20 rounded-xl border border-white/14 bg-white/[0.04] px-2.5 text-xs text-white tabular-nums focus:border-white/35 focus:outline-none"
                      />
                      <span className="text-xs text-[#71717A]">min</span>
                    </div>
                  </div>
                </div>

                {/* 6. Optional Link (Syllabus Unit/Subtopic OR Paper Pack when block_type = 'paper') */}
                {appSubject && blockType === 'paper' && (
                  <div>
                    <label
                      htmlFor="wp-linked-paper"
                      className="block text-xs font-medium text-[#D4D4D8]"
                    >
                      Linked Past Paper (optional)
                    </label>
                    <select
                      id="wp-linked-paper"
                      value={linkedPaperId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLinkedPaperId(val);
                        if (val && !title.trim()) {
                          const pack = subjectPaperPacks.find((p) => p.id === val);
                          if (pack) {
                            const subjLabel =
                              SUBJECT_OPTIONS.find((s) => s.value === subject)?.label ?? '';
                            setTitle(`${pack.year} ${subjLabel} Paper I (MCQ)`);
                          }
                        }
                      }}
                      className="mt-1.5 h-11 w-full rounded-xl border border-white/14 bg-[#121217] px-3 text-xs text-white focus:border-white/35 focus:outline-none"
                    >
                      <option value="">No specific paper linked</option>
                      {subjectPaperPacks.map((pack) => (
                        <option key={pack.id} value={pack.id}>
                          {pack.year} Past Paper · {pack.totalQuestions} Qs
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {appSubject && blockType !== 'paper' && (
                  <div>
                    <label
                      htmlFor="wp-linked-unit"
                      className="block text-xs font-medium text-[#D4D4D8]"
                    >
                      Linked Syllabus Unit / Subtopic (optional)
                    </label>
                    <select
                      id="wp-linked-unit"
                      value={linkedUnitId}
                      onChange={(e) => setLinkedUnitId(e.target.value)}
                      className="mt-1.5 h-11 w-full rounded-xl border border-white/14 bg-[#121217] px-3 text-xs text-white focus:border-white/35 focus:outline-none"
                    >
                      <option value="">No syllabus unit linked</option>
                      {subjectUnits.map((unit) => {
                        const code = getUnitCodeLabel(unit);
                        const unitTitle = getUnitTitle(unit, topicMedium);
                        return (
                          <optgroup key={unit.id} label={`${code} · ${unitTitle}`}>
                            <option value={unit.id}>
                              {code} · {unitTitle} (Full unit)
                            </option>
                            {unit.subtopics.map((sub) => (
                              <option key={sub.id} value={sub.id}>
                                {code}.{sub.order} · {topicMedium === 'si' ? sub.title_si : sub.title_en}
                              </option>
                            ))}
                          </optgroup>
                        );
                      })}
                    </select>
                  </div>
                )}

                {/* 7. Repeat Weekly Toggle */}
                <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-white/12 bg-white/[0.03] px-3.5 py-2.5">
                  <div className="flex items-center gap-2.5">
                    <Repeat className="h-4 w-4 text-[#A1A1AA]" />
                    <div>
                      <span className="block text-xs font-medium text-white">Repeat weekly</span>
                      <span className="block text-[11px] text-[#71717A]">
                        Include when copying recurring classes to next week
                      </span>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={isRecurring}
                    onChange={(e) => setIsRecurring(e.target.checked)}
                    className="h-4 w-4 accent-white"
                  />
                </label>

                {/* 8. Optional Notes */}
                <div>
                  <label htmlFor="wp-notes-input" className="block text-xs font-medium text-[#D4D4D8]">
                    Notes (optional)
                  </label>
                  <textarea
                    id="wp-notes-input"
                    rows={2}
                    maxLength={500}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Key pages, target questions, or class reminder…"
                    className="mt-1.5 w-full resize-none rounded-xl border border-white/14 bg-white/[0.04] px-3.5 py-2.5 text-xs text-white placeholder:text-[#52525B] focus:border-white/35 focus:outline-none"
                  />
                </div>

                {error && (
                  <p
                    role="alert"
                    className="rounded-xl border border-white/15 bg-white/[0.05] px-3.5 py-2.5 text-xs text-[#E4E4E7]"
                  >
                    {error}
                  </p>
                )}
              </div>

              {/* Sticky Footer Actions */}
              <div className="flex shrink-0 items-center justify-between gap-3 border-t border-white/[0.12] px-5 py-4 sm:px-6">
                {isEdit && editingBlock ? (
                  confirmDelete ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onDelete(editingBlock.id)}
                        className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Confirm Delete</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="inline-flex h-10 items-center justify-center rounded-xl border border-white/12 bg-white/[0.03] px-3 text-xs font-medium text-[#A1A1AA] transition-colors hover:border-white/25 hover:text-white"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.03] px-3.5 text-xs font-medium text-[#A1A1AA] transition-colors hover:border-rose-500/35 hover:bg-rose-500/10 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  )
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  {isEdit &&
                    editingBlock &&
                    onStartBlock &&
                    (editingBlock.blockType === 'study' || editingBlock.blockType === 'paper') && (
                      <button
                        type="button"
                        data-testid="wp-modal-start-block-btn"
                        onClick={(e) => {
                          onClose();
                          onStartBlock(editingBlock, e.currentTarget);
                        }}
                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/18"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>Start</span>
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex h-10 items-center justify-center rounded-xl border border-white/12 bg-white/[0.03] px-4 text-xs font-medium text-[#D4D4D8] transition-colors hover:border-white/25 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    data-testid="wp-save-block-btn"
                    className="inline-flex h-10 items-center justify-center rounded-xl bg-white px-5 text-xs font-semibold text-[#0A0A0E] transition-colors hover:bg-[#E4E4E7]"
                  >
                    {isEdit ? 'Save Changes' : 'Add Block'}
                  </button>
                </div>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
