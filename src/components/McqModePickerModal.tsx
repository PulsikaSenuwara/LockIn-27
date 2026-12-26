import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, CheckCircle2, Timer, X } from 'lucide-react';
import { SUBJECT_MAP } from '../data/syllabus';
import { isWiwaranaAllowedForSubject } from '../lib/paperPacks';
import type { McqSessionMode, PaperPack } from '../types/lockin';

interface McqModePickerModalProps {
  pack: PaperPack | null;
  onSelectMode: (mode: McqSessionMode, sourceEl: Element | null) => void;
  onClose: () => void;
}

/**
 * Obsidian-glass Practice Mode vs Exam Mode chooser shown before entering fullscreen MCQ Mode.
 * - Strictly gates any Wiwarana copy behind `subject === 'physics'`.
 * - Pure monochrome surface with zero heavy backdrop-filter for crisp 60fps rendering.
 */
export function McqModePickerModal({
  pack,
  onSelectMode,
  onClose,
}: McqModePickerModalProps) {
  useEffect(() => {
    if (!pack) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pack, onClose]);

  if (!pack || typeof document === 'undefined') return null;

  const subjectMeta = SUBJECT_MAP[pack.subject];
  const allowWiwarana = isWiwaranaAllowedForSubject(pack.subject);
  const practiceSubtext = allowWiwarana
    ? 'Instant feedback & Wiwarana after each answer'
    : 'Instant feedback after each answer';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mcq-mode-picker-title"
      data-testid="mcq-mode-picker-modal"
      className="safe-modal-backdrop fixed inset-0 z-[9998] flex items-center justify-center bg-black/80"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-xl rounded-2xl border border-white/14 bg-[#0B0B0E] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.85)] sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#71717A]">
              {subjectMeta.name} {pack.year} · Paper I (MCQ)
            </p>
            <h2
              id="mcq-mode-picker-title"
              className="mt-1 text-lg font-semibold tracking-tight text-white"
            >
              Choose Session Mode
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close mode chooser"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-[#A1A1AA] transition-colors hover:border-white/25 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {/* Practice Mode */}
          <button
            type="button"
            data-testid="mcq-mode-practice-btn"
            onClick={(e) => onSelectMode('practice', e.currentTarget)}
            className="group flex flex-col justify-between rounded-xl border border-white/12 bg-white/[0.03] p-4 text-left transition-colors duration-[180ms] hover:border-white/35 hover:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/12 bg-white/[0.05] text-white">
                  <CheckCircle2 className="h-4 w-4" />
                </span>
                <ArrowRight className="h-4 w-4 text-[#71717A] transition-transform duration-[180ms] group-hover:translate-x-0.5 group-hover:text-white" />
              </div>

              <p className="mt-3.5 text-sm font-semibold text-white">Practice Mode</p>
              <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
                {practiceSubtext}
              </p>
            </div>

            <p className="mt-4 border-t border-white/[0.07] pt-3 font-mono text-[10px] uppercase tracking-[0.1em] text-[#71717A]">
              Untimed · Logged silently
            </p>
          </button>

          {/* Exam Mode */}
          <button
            type="button"
            data-testid="mcq-mode-exam-btn"
            onClick={(e) => onSelectMode('exam', e.currentTarget)}
            className="group flex flex-col justify-between rounded-xl border border-white/12 bg-white/[0.03] p-4 text-left transition-colors duration-[180ms] hover:border-white/35 hover:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/12 bg-white/[0.05] text-white">
                  <Timer className="h-4 w-4" />
                </span>
                <ArrowRight className="h-4 w-4 text-[#71717A] transition-transform duration-[180ms] group-hover:translate-x-0.5 group-hover:text-white" />
              </div>

              <p className="mt-3.5 text-sm font-semibold text-white">Exam Mode</p>
              <p className="mt-1.5 text-xs leading-relaxed text-[#A1A1AA]">
                Auto 2-hour timer · Results revealed after finishing
              </p>
            </div>

            <p className="mt-4 border-t border-white/[0.07] pt-3 font-mono text-[10px] uppercase tracking-[0.1em] text-[#71717A]">
              02:00:00 · Exam conditions
            </p>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
