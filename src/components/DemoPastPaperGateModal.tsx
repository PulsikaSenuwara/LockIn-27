import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Lock, X } from 'lucide-react';
import {
  BACKDROP_VARIANTS,
  MODAL_VARIANTS,
  TRANSITION_PANEL,
} from '../lib/motion';
import type { SubjectId } from '../types/lockin';

interface DemoPastPaperGateModalProps {
  open: boolean;
  /** Subject context to enforce the strict Physics-only Wiwarana wording rule */
  subject: SubjectId | 'generic' | null;
  onCreateAccount: () => void;
  onClose: () => void;
}

/**
 * High-contrast opaque gate modal shown whenever a Demo Mode visitor attempts
 * to open MCQ Mode, tap a past paper pack, or start a paper block.
 * Never fetches from the private `paper-packs` Supabase Storage bucket.
 */
export function DemoPastPaperGateModal({
  open,
  subject,
  onCreateAccount,
  onClose,
}: DemoPastPaperGateModalProps) {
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
  }, [open, onClose]);

  const suppressWiwarana = subject === 'biology' || subject === 'chemistry';
  const bodyCopy = suppressWiwarana
    ? 'Past paper MCQ packs and automatic score tracking are unlocked with a free LockIn 27 account.'
    : 'Past paper MCQ packs, Physics Wiwarana solutions, and automatic score tracking are unlocked with a free LockIn 27 account.';

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="demo-paper-gate-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="demo-paper-gate-title"
          data-testid="demo-paper-gate-modal"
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
            key="demo-paper-gate-panel"
            variants={MODAL_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            transition={TRANSITION_PANEL}
            className="w-full max-w-md rounded-[26px] border border-white/20 bg-[#0A0A0E] p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_28px_70px_-20px_rgba(0,0,0,0.96)] sm:p-7 will-change-transform"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/16 bg-white/[0.06] text-white">
                <Lock className="h-4 w-4" aria-hidden="true" />
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-[#A1A1AA] transition-colors duration-[180ms] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <h2
              id="demo-paper-gate-title"
              className="mt-4 text-lg font-bold tracking-tight text-white sm:text-xl"
            >
              Create a free account to open past papers
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-[#A1A1AA]">{bodyCopy}</p>

            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                data-testid="demo-paper-gate-signup-btn"
                onClick={onCreateAccount}
                className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-white px-4 text-sm font-semibold text-black transition-colors duration-[180ms] hover:bg-[#E4E4E7]"
              >
                Create Free Account
              </button>
              <button
                type="button"
                data-testid="demo-paper-gate-back-btn"
                onClick={onClose}
                className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-white/18 bg-white/[0.03] px-4 text-sm font-medium text-[#D4D4D8] transition-colors duration-[180ms] hover:border-white/30 hover:text-white"
              >
                Back to Demo
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
