import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { DURATION_PANEL, DURATION_SWEEP, EASE_OUT } from '../lib/motion';

interface LiquidMetalSplashProps {
  onDone: () => void;
}

/**
 * Brief liquid-metal loading splash inspired by collidingScopes/liquid-logo,
 * rendering pure monochrome silver/chrome refraction ripples around "LockIn 27"
 * and unmounting cleanly right after initial load (strictly <= 1200ms).
 */
export function LiquidMetalSplash({ onDone }: LiquidMetalSplashProps) {
  const [visible, setVisible] = useState(true);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    let reduced = false;
    try {
      reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      reduced = false;
    }

    const hideMs = reduced ? 120 : 760;
    const doneMs = reduced ? 180 : Math.min(1150, hideMs + Math.round(DURATION_PANEL * 1000) + 40);

    let completed = false;
    const finish = () => {
      if (completed) return;
      completed = true;
      onDoneRef.current();
    };

    const hideTimer = window.setTimeout(() => {
      setVisible(false);
    }, hideMs);

    const doneTimer = window.setTimeout(finish, doneMs);

    return () => {
      window.clearTimeout(hideTimer);
      window.clearTimeout(doneTimer);
    };
  }, []);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="lockin-splash"
          data-testid="liquid-metal-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.02 }}
          transition={{ duration: DURATION_PANEL, ease: EASE_OUT }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#0A0A0C] select-none"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: DURATION_PANEL, ease: EASE_OUT }}
            className="relative flex flex-col items-center"
          >
            <div className="relative mb-6 flex h-16 w-16 items-center justify-center">
              <motion.div
                animate={{ rotate: 360 }}
                transition={{ duration: 3.2, ease: 'linear', repeat: Infinity }}
                className="absolute inset-0 rounded-full will-change-transform"
                style={{
                  background:
                    'conic-gradient(from 0deg, rgba(255,255,255,0.92), rgba(113,113,122,0.18), rgba(228,228,231,0.75), rgba(39,39,42,0.12), rgba(255,255,255,0.92))',
                  WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 2px))',
                  mask: 'radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 2px))',
                }}
              />
              <span className="text-sm font-bold tracking-tight text-white tabular-nums">27</span>
            </div>

            <h1
              className="bg-clip-text text-3xl font-extrabold tracking-[-0.04em] text-transparent sm:text-4xl"
              style={{
                backgroundImage:
                  'linear-gradient(110deg, #71717A 12%, #FFFFFF 45%, #A1A1AA 68%, #FFFFFF 92%)',
              }}
            >
              LockIn 27
            </h1>
            <div className="mt-4 h-[1px] w-28 overflow-hidden bg-white/10">
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: '100%' }}
                transition={{ duration: DURATION_SWEEP, ease: EASE_OUT }}
                className="h-full w-full bg-gradient-to-r from-transparent via-white to-transparent will-change-transform"
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
