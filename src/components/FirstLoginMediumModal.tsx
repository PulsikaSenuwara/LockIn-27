import { AnimatePresence, motion } from 'framer-motion';
import {
  BACKDROP_VARIANTS,
  MODAL_VARIANTS,
  TRANSITION_PANEL,
} from '../lib/motion';
import type { TopicMedium } from '../types/lockin';

interface FirstLoginMediumModalProps {
  open: boolean;
  onSelect: (medium: TopicMedium) => void;
}

export function FirstLoginMediumModal({ open, onSelect }: FirstLoginMediumModalProps) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="first-login-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="medium-modal-title"
          variants={BACKDROP_VARIANTS}
          initial="hidden"
          animate="visible"
          exit="hidden"
          transition={TRANSITION_PANEL}
          className="safe-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/82"
        >
          <motion.div
            key="first-login-panel"
            variants={MODAL_VARIANTS}
            initial="hidden"
            animate="visible"
            exit="exit"
            transition={TRANSITION_PANEL}
            className="obsidian-glass w-full max-w-md rounded-[28px] p-6 sm:p-7 will-change-transform"
          >
            <p className="text-xs font-medium tracking-[0.16em] text-[#A1A1AA] uppercase">
              LockIn 27
            </p>
            <h2
              id="medium-modal-title"
              className="mt-2 text-2xl font-bold tracking-[-0.03em] text-white"
            >
              Choose Syllabus Unit Medium
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#A1A1AA]">
              The interface stays 100% English. Only the official G.C.E. A/L Bio Science syllabus
              unit and practical titles will display in your chosen medium. You can switch anytime in
              Settings.
            </p>

            <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => onSelect('en')}
                className="obsidian-glass-interactive flex min-h-[88px] flex-col justify-between rounded-2xl p-4 text-left"
              >
                <span className="text-xs text-[#A1A1AA]">English Medium</span>
                <span className="text-base font-semibold text-white">English Units</span>
              </button>

              <button
                type="button"
                onClick={() => onSelect('si')}
                className="obsidian-glass-interactive flex min-h-[88px] flex-col justify-between rounded-2xl p-4 text-left"
              >
                <span className="text-xs text-[#A1A1AA]">Sinhala Medium</span>
                <span className="font-sinhala text-base font-semibold text-white">
                  සිංහල ඒකක
                </span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
