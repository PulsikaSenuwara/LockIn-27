import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudUpload,
  ExternalLink,
  FileText,
  FileUp,
  Flag,
  Lock,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import { MonochromeTabs } from './MonochromeTabs';
import {
  BACKDROP_VARIANTS,
  DRAWER_RIGHT_VARIANTS,
  MODAL_VARIANTS,
  SPRING_UI,
  TRANSITION_PANEL,
} from '../lib/motion';
import { SUBJECT_MAP, getUnitById, getUnitTitle, getUnitsBySubject } from '../data/syllabus';
import {
  ERROR_TAGS,
  STANDARD_PAPER_YEARS,
  filterMcqQuestions,
  getLatestAttemptMap,
  gradeMcqSelection,
  parseBulkMcqInput,
  resolveWiwaranaMapping,
  type McqRunnerMode,
} from '../lib/mcq';
import { createWiwaranaSignedUrl, uploadAdminWiwaranaPdf } from '../lib/supabase';
import { formatTimerClock } from '../lib/time';
import type {
  BookPageIndexEntry,
  BookVaultEntry,
  ErrorTag,
  McqAttempt,
  McqOptionNumber,
  McqQuestion,
  SubjectId,
  TopicMedium,
} from '../types/lockin';

interface PastPaperRunnerProps {
  subject: SubjectId;
  initialUnitId: string | 'all';
  topicMedium: TopicMedium;
  questions: readonly McqQuestion[];
  attempts: readonly McqAttempt[];
  booksVault: readonly BookVaultEntry[];
  booksPageIndex: readonly BookPageIndexEntry[];
  onBack: (sourceEl: Element | null) => void;
  onAddQuestions: (questions: McqQuestion[]) => void;
  onRecordAttempt: (attempt: McqAttempt) => void;
  onUpdateAttempt: (
    attemptId: string,
    patch: Partial<Pick<McqAttempt, 'flagged' | 'errorTag'>>,
  ) => void;
  onAutoSaveMcqMistake: (question: McqQuestion, errorTag: ErrorTag | null) => void;
  onSaveWiwaranaMapping: (params: {
    question: McqQuestion;
    bookTitle: string;
    startPageOffset: number;
    qPageOverride: number | null;
    notes: string;
  }) => void;
  supabaseConfigured?: boolean;
  isAuthenticated?: boolean;
  isAdmin?: boolean;
  onOverlayChange?: (open: boolean) => void;
}

const OPTION_NUMBERS: readonly McqOptionNumber[] = [1, 2, 3, 4, 5];
const TWO_HOUR_SECONDS = 2 * 60 * 60;

export function PastPaperRunner({
  subject,
  initialUnitId,
  topicMedium,
  questions,
  attempts,
  booksVault,
  booksPageIndex,
  onBack,
  onAddQuestions,
  onRecordAttempt,
  onUpdateAttempt,
  onAutoSaveMcqMistake,
  onSaveWiwaranaMapping,
  supabaseConfigured = false,
  isAuthenticated = false,
  isAdmin = false,
  onOverlayChange,
}: PastPaperRunnerProps) {
  const [mode, setMode] = useState<McqRunnerMode>('classified');
  const [selectedUnitId, setSelectedUnitId] = useState<string | 'all'>(initialUnitId);
  const [selectedYear, setSelectedYear] = useState<number | 'all'>('all');
  const [currentIdx, setCurrentIdx] = useState(0);

  // Optional 2h MCQ Countdown Timer for Full-Year Paper Mode
  const [timerEnabled, setTimerEnabled] = useState(false);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerRemaining, setTimerRemaining] = useState(TWO_HOUR_SECONDS);

  // Modals & Wiwarana Drawer
  const [showAddModal, setShowAddModal] = useState(false);
  const [addModalTab, setAddModalTab] = useState<'single' | 'bulk'>('single');
  const [showWiwarana, setShowWiwarana] = useState(false);
  const [wiwaranaSavedNotice, setWiwaranaSavedNotice] = useState(false);
  const [mistakeSyncNotice, setMistakeSyncNotice] = useState<string | null>(null);

  // Local PDF preview + Phase 4 Supabase private signed URL / Admin PDF upload
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const adminPdfInputRef = useRef<HTMLInputElement | null>(null);
  const mistakeNoticeTimerRef = useRef<number | null>(null);
  const wiwaranaNoticeTimerRef = useRef<number | null>(null);
  const [localPdfUrl, setLocalPdfUrl] = useState<string | null>(null);
  const [localPdfName, setLocalPdfName] = useState<string | null>(null);
  const [signedPdfUrl, setSignedPdfUrl] = useState<string | null>(null);
  const [signedPdfLoading, setSignedPdfLoading] = useState(false);
  const [vaultFeedback, setVaultFeedback] = useState<string | null>(null);
  const [adminAuthorNote, setAdminAuthorNote] = useState('Self-authored original Wiwarana notes');
  const [adminUploading, setAdminUploading] = useState(false);

  // Single Add Question form
  const units = useMemo(() => getUnitsBySubject(subject), [subject]);
  const [qYear, setQYear] = useState('2024');
  const [qNum, setQNum] = useState('1');
  const [qUnit, setQUnit] = useState(
    initialUnitId !== 'all' ? initialUnitId : units[0]?.id ?? '',
  );
  const [qStem, setQStem] = useState('');
  const [qOpts, setQOpts] = useState<[string, string, string, string, string]>([
    '',
    '',
    '',
    '',
    '',
  ]);
  const [qCorrect, setQCorrect] = useState<McqOptionNumber>(1);
  const [qExplanation, setQExplanation] = useState('');
  const [qWiwBook, setQWiwBook] = useState('');
  const [qWiwPage, setQWiwPage] = useState('');

  // Bulk import state + live preview
  const [bulkInput, setBulkInput] = useState('');

  // Wiwarana drawer edit form (backed by books_vault + books_page_index)
  const [wiwBookEdit, setWiwBookEdit] = useState('');
  const [wiwStartPageEdit, setWiwStartPageEdit] = useState('1');
  const [wiwOverridePageEdit, setWiwOverridePageEdit] = useState('');
  const [wiwNoteEdit, setWiwNoteEdit] = useState('');

  const meta = SUBJECT_MAP[subject];

  // Notify parent when drawer/modal is open so background canvas can pause for 60fps
  useEffect(() => {
    onOverlayChange?.(showWiwarana || showAddModal);
    return () => onOverlayChange?.(false);
  }, [showWiwarana, showAddModal, onOverlayChange]);

  // Clean up object URL on unmount or replacement
  useEffect(() => {
    return () => {
      if (localPdfUrl) URL.revokeObjectURL(localPdfUrl);
    };
  }, [localPdfUrl]);

  // Clean up notice timers on unmount
  useEffect(() => {
    return () => {
      if (mistakeNoticeTimerRef.current !== null) {
        window.clearTimeout(mistakeNoticeTimerRef.current);
      }
      if (wiwaranaNoticeTimerRef.current !== null) {
        window.clearTimeout(wiwaranaNoticeTimerRef.current);
      }
    };
  }, []);

  const availableYears = useMemo(() => {
    const set = new Set<number>(STANDARD_PAPER_YEARS);
    questions.filter((q) => q.subject === subject).forEach((q) => set.add(q.year));
    return Array.from(set).sort((a, b) => b - a);
  }, [questions, subject]);

  const filtered = useMemo(
    () =>
      filterMcqQuestions({
        questions,
        attempts,
        subject,
        mode,
        unitId: selectedUnitId,
        year: selectedYear,
      }),
    [questions, attempts, subject, mode, selectedUnitId, selectedYear],
  );

  useEffect(() => {
    setCurrentIdx(0);
  }, [mode, selectedUnitId, selectedYear, subject]);

  useEffect(() => {
    if (currentIdx >= filtered.length && filtered.length > 0) {
      setCurrentIdx(filtered.length - 1);
    }
  }, [currentIdx, filtered.length]);

  useEffect(() => {
    if (!timerEnabled || !timerRunning) return;
    const id = window.setInterval(() => {
      setTimerRemaining((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerEnabled, timerRunning]);

  const latestAttempts = useMemo(() => getLatestAttemptMap(attempts), [attempts]);
  const activeQuestion = filtered[currentIdx] ?? null;
  const activeAttempt = activeQuestion ? latestAttempts.get(activeQuestion.id) ?? null : null;

  const resolvedWiwarana = useMemo(() => {
    if (!activeQuestion) return null;
    const defaultTitle =
      subject === 'physics'
        ? `Rosa Sir Physics Wiwarana (${activeQuestion.year})`
        : `${meta.name} Wiwarana (${activeQuestion.year})`;
    return resolveWiwaranaMapping({
      question: activeQuestion,
      booksVault,
      booksPageIndex,
      defaultBookTitle: defaultTitle,
    });
  }, [activeQuestion, booksVault, booksPageIndex, meta.name, subject]);

  useEffect(() => {
    if (!resolvedWiwarana) return;
    setWiwBookEdit(resolvedWiwarana.bookTitle);
    setWiwStartPageEdit(String(resolvedWiwarana.startPageOffset));
    setWiwOverridePageEdit(
      resolvedWiwarana.pageOverride ? String(resolvedWiwarana.pageOverride.pageNumber) : '',
    );
    setWiwNoteEdit(resolvedWiwarana.notes);
    setWiwaranaSavedNotice(false);
  }, [resolvedWiwarana]);

  // Live preview of bulk CSV / JSON input before saving to localStorage
  const bulkPreview = useMemo(() => {
    if (!bulkInput.trim()) return null;
    return parseBulkMcqInput(bulkInput, subject);
  }, [bulkInput, subject]);

  // Map full-year 1..50 question numbers to filtered index for navigator grid
  const fullYearByNumber = useMemo(() => {
    const map = new Map<number, { index: number; question: McqQuestion }>();
    filtered.forEach((q, index) => {
      if (!map.has(q.questionNumber)) {
        map.set(q.questionNumber, { index, question: q });
      }
    });
    return map;
  }, [filtered]);

  const handleSelectOption = (optionNum: McqOptionNumber) => {
    if (!activeQuestion) return;
    const isCorrect = gradeMcqSelection(activeQuestion, optionNum);
    onRecordAttempt({
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      questionId: activeQuestion.id,
      subject: activeQuestion.subject,
      unitId: activeQuestion.unitId,
      selectedOption: optionNum,
      isCorrect,
      flagged: activeAttempt?.flagged ?? false,
      errorTag: activeAttempt?.errorTag ?? null,
      attemptedAt: new Date().toISOString(),
    });
  };

  const handleToggleFlag = () => {
    if (!activeQuestion) return;
    if (activeAttempt) {
      onUpdateAttempt(activeAttempt.id, { flagged: !activeAttempt.flagged });
    } else {
      onRecordAttempt({
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        questionId: activeQuestion.id,
        subject: activeQuestion.subject,
        unitId: activeQuestion.unitId,
        selectedOption: activeQuestion.correctOption,
        isCorrect: false,
        flagged: true,
        errorTag: null,
        attemptedAt: new Date().toISOString(),
      });
    }
  };

  const handleSetErrorTag = (tag: ErrorTag) => {
    if (!activeQuestion || !activeAttempt) return;
    const nextTag = activeAttempt.errorTag === tag ? null : tag;
    onUpdateAttempt(activeAttempt.id, { errorTag: nextTag });
    onAutoSaveMcqMistake(activeQuestion, nextTag);
    setMistakeSyncNotice(
      nextTag ? `Saved "${nextTag}" to ${meta.name} Mistakes Bank` : 'Error tag cleared',
    );
    if (mistakeNoticeTimerRef.current !== null) {
      window.clearTimeout(mistakeNoticeTimerRef.current);
    }
    mistakeNoticeTimerRef.current = window.setTimeout(() => {
      mistakeNoticeTimerRef.current = null;
      setMistakeSyncNotice(null);
    }, 2400);
  };

  const handleCreateSingle = (e: FormEvent) => {
    e.preventDefault();
    const yr = Number(qYear);
    const num = Number(qNum);
    const stem = qStem.trim();
    const cleanOpts = qOpts.map((o) => o.trim());
    if (!stem || cleanOpts.some((o) => !o) || Number.isNaN(yr) || Number.isNaN(num)) return;

    const created: McqQuestion = {
      id: `mcq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      subject,
      unitId: qUnit || units[0].id,
      year: yr,
      questionNumber: num,
      stem,
      options: cleanOpts as [string, string, string, string, string],
      correctOption: qCorrect,
      explanation: qExplanation.trim() || undefined,
      wiwarana: qWiwBook.trim()
        ? {
            bookTitle: qWiwBook.trim(),
            year: yr,
            questionNumber: num,
            pageOffset: Number(qWiwPage) || 1,
          }
        : undefined,
      createdAt: new Date().toISOString(),
    };
    onAddQuestions([created]);
    setQStem('');
    setQOpts(['', '', '', '', '']);
    setQExplanation('');
    setQNum(String(num + 1));
    setShowAddModal(false);
  };

  const handleBulkSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!bulkPreview || bulkPreview.imported.length === 0) return;
    onAddQuestions(bulkPreview.imported);
    if (bulkPreview.errors.length === 0) {
      setBulkInput('');
      setShowAddModal(false);
    }
  };

  const handleSaveWiwarana = (e: FormEvent) => {
    e.preventDefault();
    if (!activeQuestion) return;
    const startOffset = Math.max(1, Number(wiwStartPageEdit) || 1);
    const overrideParsed = wiwOverridePageEdit.trim()
      ? Math.max(1, Number(wiwOverridePageEdit) || 1)
      : null;
    onSaveWiwaranaMapping({
      question: activeQuestion,
      bookTitle:
        wiwBookEdit.trim() ||
        (subject === 'physics'
          ? `Rosa Sir Physics Wiwarana (${activeQuestion.year})`
          : `${meta.name} Wiwarana (${activeQuestion.year})`),
      startPageOffset: startOffset,
      qPageOverride: overrideParsed,
      notes: wiwNoteEdit.trim(),
    });
    setWiwaranaSavedNotice(true);
    if (wiwaranaNoticeTimerRef.current !== null) {
      window.clearTimeout(wiwaranaNoticeTimerRef.current);
    }
    wiwaranaNoticeTimerRef.current = window.setTimeout(() => {
      wiwaranaNoticeTimerRef.current = null;
      setWiwaranaSavedNotice(false);
    }, 2000);
  };

  const handleLocalPdfUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (localPdfUrl) URL.revokeObjectURL(localPdfUrl);
    const nextUrl = URL.createObjectURL(file);
    setLocalPdfUrl(nextUrl);
    setLocalPdfName(file.name);
    if (pdfInputRef.current) pdfInputRef.current.value = '';
  };

  const unitForActive = getUnitById(activeQuestion?.unitId);

  return (
    <main className="relative z-10 mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-5 pb-16 pt-6 sm:px-8 sm:pt-8">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={(e) => onBack(e.currentTarget)}
          className="obsidian-glass-interactive inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-medium text-[#A1A1AA] hover:text-white whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{meta.name}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'full-year' && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (!timerEnabled) {
                    setTimerEnabled(true);
                    setTimerRunning(true);
                  } else {
                    setTimerRunning((r) => !r);
                  }
                }}
                aria-label={
                  !timerEnabled
                    ? 'Start 2h MCQ timer'
                    : timerRunning
                      ? 'Pause 2h MCQ timer'
                      : 'Resume 2h MCQ timer'
                }
                className={`inline-flex h-10 items-center gap-2 rounded-full border px-3.5 text-xs font-medium tabular-nums transition-colors duration-[180ms] ${
                  timerEnabled && timerRunning
                    ? 'border-white/35 bg-white text-[#0A0A0C]'
                    : 'obsidian-glass-interactive text-white'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                <span>{timerEnabled ? formatTimerClock(timerRemaining) : '2h MCQ Timer'}</span>
              </button>
              {timerEnabled && (
                <button
                  type="button"
                  onClick={() => {
                    setTimerRunning(false);
                    setTimerRemaining(TWO_HOUR_SECONDS);
                  }}
                  aria-label="Reset 2h MCQ timer"
                  className="obsidian-glass-interactive flex h-10 w-10 items-center justify-center rounded-full text-[#A1A1AA] hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setAddModalTab('single');
              setShowAddModal(true);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7] whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add / Import MCQs</span>
          </button>
        </div>
      </header>

      {/* Runner Title & Mode Switcher */}
      <section className="mt-7">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium tracking-[0.16em] text-[#52525B] uppercase">
              {meta.name} Past Paper Runner
            </p>
            <h1 className="mt-1 text-3xl font-extrabold tracking-[-0.03em] text-white">
              Classified &amp; Full-Year MCQs
            </h1>
          </div>

          <MonochromeTabs
            aria-label="MCQ runner mode"
            value={mode}
            onValueChange={(v) => setMode(v as McqRunnerMode)}
            size="sm"
            options={[
              { value: 'classified', label: 'Classified by Unit' },
              { value: 'full-year', label: 'Full-Year Paper' },
              { value: 'smart-retry', label: 'Smart Retry' },
            ]}
          />
        </div>

        {/* Context Filter Bar */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
          {mode === 'classified' && (
            <div className="flex items-center gap-2">
              <label htmlFor="mcq-unit-filter" className="text-xs text-[#A1A1AA]">
                Syllabus Unit
              </label>
              <select
                id="mcq-unit-filter"
                value={selectedUnitId}
                onChange={(e) => setSelectedUnitId(e.target.value)}
                className={`h-9 max-w-[320px] rounded-xl border border-white/12 bg-[#121215] px-3 text-xs text-white focus:border-white/30 focus:outline-none ${
                  topicMedium === 'si' ? 'font-sinhala' : ''
                }`}
              >
                <option value="all">All {meta.name} Units</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {String(u.order).padStart(2, '0')}. {getUnitTitle(u, topicMedium)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {mode === 'full-year' && (
            <div className="flex items-center gap-2">
              <label htmlFor="mcq-year-filter" className="text-xs text-[#A1A1AA]">
                Paper Year
              </label>
              <select
                id="mcq-year-filter"
                value={String(selectedYear)}
                onChange={(e) =>
                  setSelectedYear(e.target.value === 'all' ? 'all' : Number(e.target.value))
                }
                className="h-9 rounded-xl border border-white/12 bg-[#121215] px-3 text-xs text-white tabular-nums focus:border-white/30 focus:outline-none"
              >
                <option value="all">All Years</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>
          )}

          {mode === 'smart-retry' && (
            <p className="text-xs text-[#A1A1AA]">
              Auto-collected wrong or flagged questions for targeted re-drills.
            </p>
          )}

          <span className="text-xs text-[#A1A1AA] tabular-nums">
            {filtered.length === 0
              ? '0 questions'
              : `Question ${currentIdx + 1} of ${filtered.length}`}
          </span>
        </div>
      </section>

      {/* Full-Year Monochrome Question Navigator Grid (1-50) */}
      {mode === 'full-year' && filtered.length > 0 && (
        <section
          aria-label="Full-Year Question Navigator"
          className="obsidian-glass mt-5 rounded-[20px] p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#A1A1AA]">
            <span className="font-medium text-white">
              Question Navigator {selectedYear !== 'all' ? `· ${selectedYear}` : ''}
            </span>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-white" />
                Answered
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-white/70 bg-white/15" />
                Flagged
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-white/15 bg-white/[0.03]" />
                Unanswered
              </span>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-10 gap-1.5 sm:grid-cols-10 md:grid-cols-[repeat(25,minmax(0,1fr))]">
            {Array.from({ length: 50 }, (_, idx) => {
              const qNumSlot = idx + 1;
              const entry = fullYearByNumber.get(qNumSlot);
              const att = entry ? latestAttempts.get(entry.question.id) : undefined;
              const isCurrent = Boolean(entry && entry.index === currentIdx);
              const isFlagged = Boolean(att?.flagged);
              const isAnswered = Boolean(att && !(!att.isCorrect && att.flagged && att.selectedOption === entry?.question.correctOption));

              let slotStyle =
                'border-white/[0.06] bg-white/[0.015] text-[#52525B]/60 cursor-default';
              if (entry) {
                if (isCurrent) {
                  slotStyle =
                    'border-white bg-white text-[#0A0A0C] font-bold';
                } else if (isFlagged) {
                  slotStyle =
                    'border-dashed border-white/60 bg-white/[0.12] text-white font-medium';
                } else if (isAnswered) {
                  slotStyle =
                    'border-white/30 bg-white/25 text-white font-medium';
                } else {
                  slotStyle =
                    'border-white/12 bg-white/[0.04] text-[#A1A1AA] hover:border-white/30 hover:text-white';
                }
              }

              return (
                <button
                  key={qNumSlot}
                  type="button"
                  disabled={!entry}
                  onClick={() => {
                    if (entry) setCurrentIdx(entry.index);
                  }}
                  aria-label={
                    entry
                      ? `Jump to Question ${qNumSlot}${isFlagged ? ', flagged' : isAnswered ? ', answered' : ', unanswered'}`
                      : `Question ${qNumSlot} not imported`
                  }
                  className={`flex h-7 items-center justify-center rounded-lg border text-[11px] tabular-nums transition-colors duration-[180ms] ${slotStyle}`}
                >
                  {qNumSlot}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Main Question Stage or Clean Monochrome Empty State */}
      {!activeQuestion ? (
        <div className="obsidian-glass mt-6 flex flex-col items-center justify-center rounded-[24px] px-6 py-14 text-center">
          <p className="text-base font-semibold text-white">
            {mode === 'smart-retry'
              ? 'No wrong or flagged questions queued for retry.'
              : 'No past papers logged yet — import JSON/CSV or add a question.'}
          </p>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#A1A1AA]">
            Add {meta.name} MCQs one by one or bulk-import a year&apos;s paper via CSV or JSON.
            Every question supports options 1–5, instant neutral grading, error tagging, and
            Wiwarana page mapping.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setAddModalTab('single');
                setShowAddModal(true);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-5 text-xs font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Question</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAddModalTab('bulk');
                setShowAddModal(true);
              }}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-5 text-xs font-semibold text-white transition-colors duration-[180ms] hover:bg-white/12"
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>Bulk CSV / JSON Import</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="obsidian-glass mt-6 rounded-[24px] p-5 sm:p-7">
          {/* Question Meta Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA] tabular-nums">
              <span className="font-semibold text-white">
                {activeQuestion.year} · Q{String(activeQuestion.questionNumber).padStart(2, '0')}
              </span>
              {unitForActive && (
                <>
                  <span className="text-[#52525B]" aria-hidden="true">
                    ·
                  </span>
                  <span className={topicMedium === 'si' ? 'font-sinhala' : ''}>
                    {getUnitTitle(unitForActive, topicMedium)}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleFlag}
                aria-pressed={Boolean(activeAttempt?.flagged)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors duration-[180ms] ${
                  activeAttempt?.flagged
                    ? 'border-white/40 bg-white text-[#0A0A0C]'
                    : 'border-white/12 bg-white/[0.04] text-[#A1A1AA] hover:text-white'
                }`}
              >
                <Flag className="h-3.5 w-3.5" />
                <span>{activeAttempt?.flagged ? 'Flagged' : 'Flag'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowWiwarana(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3.5 text-xs font-medium text-white transition-colors duration-[180ms] hover:bg-white/14"
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>View Wiwarana</span>
              </button>
            </div>
          </div>

          {/* Stem */}
          <p className="mt-5 text-base font-medium leading-relaxed text-white sm:text-lg">
            {activeQuestion.stem}
          </p>

          {/* 5 Sri Lanka A/L Options (1–5) — Strictly Neutral Monochrome Grading */}
          <div className="mt-6 space-y-2.5" role="radiogroup" aria-label="Answer options">
            {OPTION_NUMBERS.map((num, idx) => {
              const text = activeQuestion.options[idx];
              const isSelected = activeAttempt?.selectedOption === num;
              const isCorrectOption = activeQuestion.correctOption === num;
              const graded = Boolean(activeAttempt);

              let style =
                'border-white/10 bg-white/[0.03] text-white hover:border-white/25 hover:bg-white/[0.06]';
              let statusLabel = '';

              if (graded) {
                if (isCorrectOption) {
                  style = 'border-white/80 bg-white/[0.12] text-white font-semibold';
                  statusLabel = isSelected ? 'Correct' : 'Answer';
                } else if (isSelected) {
                  style =
                    'border-dashed border-white/35 bg-white/[0.04] text-[#A1A1AA]';
                  statusLabel = 'Incorrect';
                } else {
                  style = 'border-white/[0.06] bg-white/[0.015] text-[#52525B]';
                }
              }

              return (
                <button
                  key={num}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => handleSelectOption(num)}
                  className={`flex min-h-[50px] w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left text-sm transition-colors duration-[180ms] ${style}`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold tabular-nums ${
                        graded && isCorrectOption
                          ? 'border-white bg-white text-[#0A0A0C]'
                          : graded && isSelected
                            ? 'border-dashed border-white/40 bg-white/[0.06] text-[#A1A1AA]'
                            : 'border-white/15 bg-white/[0.05] text-current'
                      }`}
                    >
                      {num}
                    </span>
                    <span className="break-words">{text}</span>
                  </div>
                  {statusLabel && (
                    <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold tracking-wide uppercase">
                      {isCorrectOption ? (
                        <Check className="h-3.5 w-3.5 text-white" strokeWidth={2.4} />
                      ) : (
                        <X className="h-3.5 w-3.5 text-[#A1A1AA]" strokeWidth={2.2} />
                      )}
                      <span>{statusLabel}</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Instant Grading Feedback + 1-Click Neutral Error Tagging (Auto-Saves to Mistakes Bank) */}
          {activeAttempt && (
            <div className="mt-6 border-t border-white/[0.08] pt-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="inline-flex items-center gap-2 text-sm font-semibold text-white">
                  {activeAttempt.isCorrect ? (
                    <>
                      <Check className="h-4 w-4 text-white" strokeWidth={2.4} />
                      <span>Marked Correct</span>
                    </>
                  ) : (
                    <>
                      <X className="h-4 w-4 text-[#A1A1AA]" strokeWidth={2.2} />
                      <span>
                        Marked Incorrect · Correct option is ({activeQuestion.correctOption})
                      </span>
                    </>
                  )}
                </p>

                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Error tags">
                  {ERROR_TAGS.map((tag) => {
                    const active = activeAttempt.errorTag === tag;
                    return (
                      <motion.button
                        key={tag}
                        type="button"
                        whileTap={{ scale: 0.94 }}
                        transition={SPRING_UI}
                        onClick={() => handleSetErrorTag(tag)}
                        aria-pressed={active}
                        className={`h-8 rounded-full border px-3 text-xs transition-colors duration-[180ms] whitespace-nowrap ${
                          active
                            ? 'border-white bg-white text-[#0A0A0C] font-semibold'
                            : 'border-white/12 bg-white/[0.03] text-[#A1A1AA] hover:border-white/25 hover:text-white'
                        }`}
                      >
                        {tag}
                      </motion.button>
                    );
                  })}
                </div>
              </div>

              {mistakeSyncNotice && (
                <p role="status" className="mt-2 text-[11px] text-[#D4D4D8]">
                  {mistakeSyncNotice}
                </p>
              )}

              {activeQuestion.explanation && (
                <p className="mt-3 text-xs leading-relaxed text-[#A1A1AA]">
                  {activeQuestion.explanation}
                </p>
              )}
            </div>
          )}

          {/* Prev / Next Navigation */}
          <div className="mt-6 flex items-center justify-between border-t border-white/[0.08] pt-4">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-4 text-xs font-medium text-white transition-colors duration-[180ms] hover:bg-white/10 disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Previous</span>
            </button>

            <button
              type="button"
              disabled={currentIdx >= filtered.length - 1}
              onClick={() => setCurrentIdx((i) => Math.min(filtered.length - 1, i + 1))}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] px-4 text-xs font-medium text-white transition-colors duration-[180ms] hover:bg-white/10 disabled:opacity-35"
            >
              <span>Next</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Add Question & Bulk CSV/JSON Import Modal (with Live Preview) */}
      <AnimatePresence>
        {showAddModal && (
          <motion.div
            key="add-mcq-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-mcq-title"
            variants={BACKDROP_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="hidden"
            transition={TRANSITION_PANEL}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowAddModal(false);
            }}
          >
            <motion.div
              key="add-mcq-panel"
              variants={MODAL_VARIANTS}
              initial="hidden"
              animate="visible"
              exit="exit"
              transition={TRANSITION_PANEL}
              className="obsidian-glass max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-[28px] p-6 will-change-transform"
            >
              <div className="flex items-center justify-between gap-4">
                <h2 id="add-mcq-title" className="text-lg font-bold text-white">
                  Add {meta.name} Past Paper Questions
                </h2>
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  aria-label="Close Add Question modal"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-[#A1A1AA] transition-colors duration-[180ms] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4">
                <MonochromeTabs
                  aria-label="Add MCQ method"
                  value={addModalTab}
                  onValueChange={(v) => setAddModalTab(v as 'single' | 'bulk')}
                  size="sm"
                  options={[
                    { value: 'single', label: 'Single Question' },
                    { value: 'bulk', label: 'Bulk CSV / JSON' },
                  ]}
                />
              </div>

              {addModalTab === 'single' ? (
                <form onSubmit={handleCreateSingle} className="mt-5 space-y-3.5">
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label htmlFor="mcq-year" className="block text-[11px] text-[#A1A1AA]">
                        Year
                      </label>
                      <input
                        id="mcq-year"
                        type="number"
                        value={qYear}
                        onChange={(e) => setQYear(e.target.value)}
                        required
                        className="mt-1 h-10 w-full rounded-xl border border-white/12 bg-white/[0.03] px-3 text-sm text-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="mcq-qnum" className="block text-[11px] text-[#A1A1AA]">
                        Question #
                      </label>
                      <input
                        id="mcq-qnum"
                        type="number"
                        min={1}
                        max={50}
                        value={qNum}
                        onChange={(e) => setQNum(e.target.value)}
                        required
                        className="mt-1 h-10 w-full rounded-xl border border-white/12 bg-white/[0.03] px-3 text-sm text-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="mcq-correct" className="block text-[11px] text-[#A1A1AA]">
                        Correct (1–5)
                      </label>
                      <select
                        id="mcq-correct"
                        value={qCorrect}
                        onChange={(e) => setQCorrect(Number(e.target.value) as McqOptionNumber)}
                        className="mt-1 h-10 w-full rounded-xl border border-white/12 bg-[#121215] px-3 text-sm text-white tabular-nums"
                      >
                        {OPTION_NUMBERS.map((n) => (
                          <option key={n} value={n}>
                            Option {n}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="mcq-unit" className="block text-[11px] text-[#A1A1AA]">
                      Syllabus Unit
                    </label>
                    <select
                      id="mcq-unit"
                      value={qUnit}
                      onChange={(e) => setQUnit(e.target.value)}
                      className={`mt-1 h-10 w-full rounded-xl border border-white/12 bg-[#121215] px-3 text-xs text-white ${
                        topicMedium === 'si' ? 'font-sinhala' : ''
                      }`}
                    >
                      {units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {String(u.order).padStart(2, '0')}. {getUnitTitle(u, topicMedium)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="mcq-stem" className="block text-[11px] text-[#A1A1AA]">
                      Question Prompt
                    </label>
                    <textarea
                      id="mcq-stem"
                      rows={3}
                      value={qStem}
                      onChange={(e) => setQStem(e.target.value)}
                      required
                      placeholder="Enter the past paper MCQ statement..."
                      className="mt-1 w-full rounded-xl border border-white/12 bg-white/[0.03] px-3 py-2 text-sm text-white placeholder:text-[#52525B]"
                    />
                  </div>

                  <div className="space-y-2">
                    <span className="block text-[11px] text-[#A1A1AA]">Options 1 to 5</span>
                    {OPTION_NUMBERS.map((num, idx) => (
                      <input
                        key={num}
                        type="text"
                        required
                        value={qOpts[idx]}
                        onChange={(e) => {
                          const copy = [...qOpts] as [string, string, string, string, string];
                          copy[idx] = e.target.value;
                          setQOpts(copy);
                        }}
                        placeholder={`Option (${num})`}
                        aria-label={`Option ${num}`}
                        className="h-9 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-sm text-white placeholder:text-[#52525B]"
                      />
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="mcq-wiw-book" className="block text-[11px] text-[#A1A1AA]">
                        Wiwarana Book (optional)
                      </label>
                      <input
                        id="mcq-wiw-book"
                        type="text"
                        value={qWiwBook}
                        onChange={(e) => setQWiwBook(e.target.value)}
                        placeholder="e.g. Rosa Sir Physics 2024"
                        className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-xs text-white placeholder:text-[#52525B]"
                      />
                    </div>
                    <div>
                      <label htmlFor="mcq-wiw-page" className="block text-[11px] text-[#A1A1AA]">
                        Page Offset (optional)
                      </label>
                      <input
                        id="mcq-wiw-page"
                        type="number"
                        min={1}
                        value={qWiwPage}
                        onChange={(e) => setQWiwPage(e.target.value)}
                        placeholder="e.g. 14"
                        className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-xs text-white tabular-nums placeholder:text-[#52525B]"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="mcq-expl" className="block text-[11px] text-[#A1A1AA]">
                      Short Explanation (optional)
                    </label>
                    <input
                      id="mcq-expl"
                      type="text"
                      value={qExplanation}
                      onChange={(e) => setQExplanation(e.target.value)}
                      placeholder="Key step or formula..."
                      className="mt-1 h-9 w-full rounded-xl border border-white/10 bg-white/[0.03] px-3 text-xs text-white placeholder:text-[#52525B]"
                    />
                  </div>

                  <button
                    type="submit"
                    className="h-11 w-full rounded-xl bg-white text-sm font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7]"
                  >
                    Save Question
                  </button>
                </form>
              ) : (
                <form onSubmit={handleBulkSubmit} className="mt-5 space-y-3.5">
                  <p className="text-xs leading-relaxed text-[#A1A1AA]">
                    Paste a JSON array or CSV rows:{' '}
                    <span className="font-mono text-[11px] text-white">
                      subject,year,q_number,unit_id,prompt,opt1,opt2,opt3,opt4,opt5,correct_option,explanation
                    </span>
                  </p>
                  <textarea
                    rows={7}
                    value={bulkInput}
                    onChange={(e) => setBulkInput(e.target.value)}
                    aria-label="Bulk CSV or JSON MCQ input"
                    placeholder={`${subject},2024,1,${units[0]?.id ?? 'phys-01'},"Question prompt here",Option 1,Option 2,Option 3,Option 4,Option 5,3,"Key step"`}
                    className="w-full rounded-xl border border-white/12 bg-white/[0.03] p-3 font-mono text-xs text-white placeholder:text-[#52525B] focus:border-white/30 focus:outline-none"
                  />

                  {/* Live Preview before saving to localStorage */}
                  {bulkPreview && (
                    <div
                      aria-label="Bulk import live preview"
                      className="rounded-2xl border border-white/12 bg-white/[0.03] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between text-xs tabular-nums">
                        <span className="font-semibold text-white">
                          Live Preview · {bulkPreview.imported.length} ready
                        </span>
                        {bulkPreview.errors.length > 0 && (
                          <span className="text-[#A1A1AA]">
                            {bulkPreview.errors.length} warning
                            {bulkPreview.errors.length === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>

                      {bulkPreview.imported.length > 0 && (
                        <ul className="space-y-1.5 max-h-36 overflow-y-auto">
                          {bulkPreview.imported.slice(0, 5).map((q, idx) => (
                            <li
                              key={idx}
                              className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2 text-[11px] text-[#A1A1AA] tabular-nums">
                                <span>
                                  {q.year} · Q{String(q.questionNumber).padStart(2, '0')} · {q.unitId}
                                </span>
                                <span className="text-white font-medium">
                                  Ans ({q.correctOption})
                                </span>
                              </div>
                              <p className="mt-0.5 truncate text-white">{q.stem}</p>
                            </li>
                          ))}
                          {bulkPreview.imported.length > 5 && (
                            <li className="text-center text-[11px] text-[#A1A1AA] tabular-nums">
                              +{bulkPreview.imported.length - 5} more questions parsed
                            </li>
                          )}
                        </ul>
                      )}

                      {bulkPreview.errors.length > 0 && (
                        <div className="rounded-xl border border-dashed border-white/20 bg-white/[0.02] p-2.5 text-[11px] text-[#A1A1AA] space-y-1">
                          {bulkPreview.errors.slice(0, 4).map((err, i) => (
                            <p key={i}>{err}</p>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={!bulkPreview || bulkPreview.imported.length === 0}
                    className="h-11 w-full rounded-xl bg-white text-sm font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7] disabled:opacity-40"
                  >
                    {bulkPreview && bulkPreview.imported.length > 0
                      ? `Save ${bulkPreview.imported.length} Question${bulkPreview.imported.length === 1 ? '' : 's'}`
                      : 'Import Questions'}
                  </button>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Monochrome Glass Slide-Over Drawer: View Wiwarana (books_vault + books_page_index + Local PDF Preview) */}
      <AnimatePresence>
        {showWiwarana && activeQuestion && resolvedWiwarana && (
          <motion.div
            key="wiwarana-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="wiwarana-drawer-title"
            variants={BACKDROP_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="hidden"
            transition={TRANSITION_PANEL}
            className="fixed inset-0 z-50 flex justify-end bg-black/76"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowWiwarana(false);
            }}
          >
            <motion.div
              key="wiwarana-panel"
              variants={DRAWER_RIGHT_VARIANTS}
              initial="hidden"
              animate="visible"
              exit="exit"
              transition={TRANSITION_PANEL}
              className="obsidian-glass flex h-full w-full max-w-lg flex-col border-l border-white/14 p-6 overflow-y-auto will-change-transform"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-medium tracking-[0.16em] text-[#A1A1AA] uppercase">
                    Wiwarana Reference Drawer
                  </p>
                  <h2
                    id="wiwarana-drawer-title"
                    className="mt-1 text-lg font-bold text-white tabular-nums"
                  >
                    {activeQuestion.year} · Question{' '}
                    {String(activeQuestion.questionNumber).padStart(2, '0')}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowWiwarana(false)}
                  aria-label="Close Wiwarana drawer"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-[#A1A1AA] transition-colors duration-[180ms] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Structured books_vault + books_page_index Metadata Bridge */}
              <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-[#A1A1AA]">Book Vault</span>
                  <span className="truncate font-medium text-white">
                    {resolvedWiwarana.bookTitle}
                  </span>
                </div>
                <div className="flex justify-between tabular-nums">
                  <span className="text-[#A1A1AA]">Year &amp; Q#</span>
                  <span className="font-medium text-white">
                    {activeQuestion.year} · Q{activeQuestion.questionNumber}
                  </span>
                </div>
                <div className="flex justify-between tabular-nums">
                  <span className="text-[#A1A1AA]">Resolved Page</span>
                  <span className="font-semibold text-white">
                    p. {resolvedWiwarana.resolvedPage}
                    {resolvedWiwarana.pageOverride ? ' (Q override)' : ' (from start offset)'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#A1A1AA]">Private Storage Path</span>
                  <span className="truncate font-mono text-[11px] text-[#A1A1AA]">
                    {resolvedWiwarana.storageBucketPath}
                  </span>
                </div>
              </div>

              {/* PDF Preview Slot: Private Supabase Signed URL (1h) OR Local Device PDF */}
              <div className="mt-4 rounded-2xl border border-white/12 bg-[#0A0A0C]/80 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="h-4 w-4 shrink-0 text-[#A1A1AA]" />
                    <span className="truncate text-xs font-medium text-white">
                      {localPdfName ??
                        (signedPdfUrl ? 'Signed Vault PDF (1h URL)' : 'Wiwarana PDF Viewer')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {supabaseConfigured && isAuthenticated && (
                      <button
                        type="button"
                        disabled={signedPdfLoading}
                        onClick={async () => {
                          setSignedPdfLoading(true);
                          setVaultFeedback(null);
                          const res = await createWiwaranaSignedUrl(
                            resolvedWiwarana.storageBucketPath,
                          );
                          setSignedPdfLoading(false);
                          if ('url' in res) {
                            setSignedPdfUrl(res.url);
                          } else {
                            setVaultFeedback(res.error);
                          }
                        }}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-[11px] font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7] disabled:opacity-50"
                      >
                        <Lock className="h-3 w-3" />
                        <span>{signedPdfLoading ? 'Signing…' : 'Open Vault PDF'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => pdfInputRef.current?.click()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 text-[11px] font-medium text-white transition-colors duration-[180ms] hover:bg-white/14"
                    >
                      <FileUp className="h-3 w-3" />
                      <span>{localPdfUrl ? 'Switch Local PDF' : 'Load Local PDF'}</span>
                    </button>

                    {(localPdfUrl || signedPdfUrl) && (
                      <button
                        type="button"
                        onClick={() => {
                          if (localPdfUrl) URL.revokeObjectURL(localPdfUrl);
                          setLocalPdfUrl(null);
                          setLocalPdfName(null);
                          setSignedPdfUrl(null);
                          setVaultFeedback(null);
                        }}
                        aria-label="Clear PDF preview"
                        className="inline-flex h-8 items-center rounded-full border border-white/10 px-2.5 text-[11px] text-[#A1A1AA] hover:text-white"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <input
                    ref={pdfInputRef}
                    type="file"
                    accept="application/pdf"
                    onChange={handleLocalPdfUpload}
                    aria-label="Upload local Wiwarana PDF for preview"
                    className="hidden"
                  />
                </div>

                {vaultFeedback && (
                  <p role="status" className="mt-2.5 text-xs text-[#D4D4D8]">
                    {vaultFeedback}
                  </p>
                )}

                {localPdfUrl || signedPdfUrl ? (
                  <div className="mt-3 space-y-2">
                    <div className="overflow-hidden rounded-xl border border-white/10 bg-[#121215]">
                      <iframe
                        title={`Wiwarana PDF Preview page ${resolvedWiwarana.resolvedPage}`}
                        src={`${localPdfUrl ?? signedPdfUrl}#page=${resolvedWiwarana.resolvedPage}`}
                        className="h-64 w-full bg-[#121215]"
                      />
                    </div>
                    {signedPdfUrl && !localPdfUrl && (
                      <a
                        href={`${signedPdfUrl}#page=${resolvedWiwarana.resolvedPage}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-[11px] text-[#A1A1AA] transition-colors duration-[180ms] hover:text-white"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Open signed PDF in new tab (p. {resolvedWiwarana.resolvedPage})</span>
                      </a>
                    )}
                  </div>
                ) : (
                  <p className="mt-2.5 text-xs leading-relaxed text-[#A1A1AA]">
                    {supabaseConfigured && isAuthenticated
                      ? `Open the uploaded original Wiwarana PDF via a 1-hour private signed URL or load a local PDF from your device at page ${resolvedWiwarana.resolvedPage}.`
                      : `Load a local PDF from your device for instant page ${resolvedWiwarana.resolvedPage} preview, or sign in with Supabase to open shared original Wiwarana PDFs via signed URLs.`}
                  </p>
                )}

                {/* Admin-only Private Storage PDF Upload (enforced by app_admins RLS) */}
                {isAdmin && supabaseConfigured && (
                  <div className="mt-4 border-t border-white/10 pt-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-white">
                        Admin Vault Upload
                      </p>
                      <span className="rounded-full border border-white/20 px-2 py-0.5 text-[10px] text-[#D4D4D8]">
                        wiwarana-pdfs
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#A1A1AA]">
                      Upload your own self-authored original Wiwarana PDF for{' '}
                      {SUBJECT_MAP[subject].name} ({activeQuestion.year}).
                    </p>
                    <input
                      type="text"
                      value={adminAuthorNote}
                      onChange={(e) => setAdminAuthorNote(e.target.value)}
                      placeholder="Author note (e.g. Self-authored 2024 notes)"
                      aria-label="Original Wiwarana PDF author note"
                      className="mt-2 h-9 w-full rounded-xl border border-white/12 bg-white/[0.03] px-3 text-xs text-white placeholder:text-[#52525B]"
                    />
                    <input
                      ref={adminPdfInputRef}
                      type="file"
                      accept="application/pdf"
                      className="hidden"
                      aria-label="Upload original Wiwarana PDF to private storage"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        setAdminUploading(true);
                        setVaultFeedback(null);
                        const res = await uploadAdminWiwaranaPdf({
                          file,
                          subject,
                          year: activeQuestion.year,
                          bookTitle: wiwBookEdit.trim() || resolvedWiwarana.bookTitle,
                          authorNote: adminAuthorNote,
                          startPageOffset: Math.max(1, Number(wiwStartPageEdit) || 1),
                        });
                        setAdminUploading(false);
                        if (adminPdfInputRef.current) adminPdfInputRef.current.value = '';
                        if ('storagePath' in res) {
                          onSaveWiwaranaMapping({
                            question: activeQuestion,
                            bookTitle: wiwBookEdit.trim() || resolvedWiwarana.bookTitle,
                            startPageOffset: Math.max(1, Number(wiwStartPageEdit) || 1),
                            qPageOverride: wiwOverridePageEdit.trim()
                              ? Number(wiwOverridePageEdit)
                              : null,
                            notes: wiwNoteEdit.trim(),
                          });
                          setVaultFeedback(`Uploaded to private vault: ${res.storagePath}`);
                        } else {
                          setVaultFeedback(res.error);
                        }
                      }}
                    />
                    <button
                      type="button"
                      disabled={adminUploading}
                      onClick={() => adminPdfInputRef.current?.click()}
                      className="mt-2.5 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-semibold text-white transition-colors duration-[180ms] hover:bg-white/16 disabled:opacity-50"
                    >
                      <CloudUpload className="h-3.5 w-3.5" />
                      <span>
                        {adminUploading
                          ? 'Uploading PDF…'
                          : 'Upload Original Wiwarana PDF (Admin)'}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* Editable books_vault + books_page_index Mapping Config */}
              <form onSubmit={handleSaveWiwarana} className="mt-5 space-y-3">
                <p className="text-xs font-semibold text-white">
                  Book Vault &amp; Page Index Mapping
                </p>

                <div>
                  <label htmlFor="wiw-book-edit" className="block text-[11px] text-[#A1A1AA]">
                    Book Title ({activeQuestion.year})
                  </label>
                  <input
                    id="wiw-book-edit"
                    type="text"
                    value={wiwBookEdit}
                    onChange={(e) => setWiwBookEdit(e.target.value)}
                    placeholder="e.g. Original Physics Wiwarana Notes (2024)"
                    className="mt-1 h-10 w-full rounded-xl border border-white/12 bg-white/[0.03] px-3 text-xs text-white placeholder:text-[#52525B]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="wiw-start-offset" className="block text-[11px] text-[#A1A1AA]">
                      Start Page Offset (Q1)
                    </label>
                    <input
                      id="wiw-start-offset"
                      type="number"
                      min={1}
                      value={wiwStartPageEdit}
                      onChange={(e) => setWiwStartPageEdit(e.target.value)}
                      className="mt-1 h-10 w-full rounded-xl border border-white/12 bg-white/[0.03] px-3 text-xs text-white tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="wiw-q-override" className="block text-[11px] text-[#A1A1AA]">
                      Q{activeQuestion.questionNumber} Page Override
                    </label>
                    <input
                      id="wiw-q-override"
                      type="number"
                      min={1}
                      value={wiwOverridePageEdit}
                      onChange={(e) => setWiwOverridePageEdit(e.target.value)}
                      placeholder={`Auto (p. ${resolvedWiwarana.resolvedPage})`}
                      className="mt-1 h-10 w-full rounded-xl border border-white/12 bg-white/[0.03] px-3 text-xs text-white tabular-nums placeholder:text-[#52525B]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="wiw-note-edit" className="block text-[11px] text-[#A1A1AA]">
                    Summary / Step Notes
                  </label>
                  <textarea
                    id="wiw-note-edit"
                    rows={3}
                    value={wiwNoteEdit}
                    onChange={(e) => setWiwNoteEdit(e.target.value)}
                    placeholder="Key explanation excerpt or shortcut..."
                    className="mt-1 w-full rounded-xl border border-white/12 bg-white/[0.03] p-3 text-xs text-white placeholder:text-[#52525B]"
                  />
                </div>

                <button
                  type="submit"
                  className="h-10 w-full rounded-xl bg-white text-xs font-semibold text-[#0A0A0C] transition-colors duration-[180ms] hover:bg-[#E4E4E7]"
                >
                  Save Page Mapping
                </button>

                {wiwaranaSavedNotice && (
                  <p role="status" className="text-center text-[11px] text-[#D4D4D8]">
                    Saved to Book Vault &amp; Page Index.
                  </p>
                )}
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
