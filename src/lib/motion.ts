/**
 * Single Motion Token System for LockIn 27.
 * All UI animations, springs, panels, and full-screen sweeps reference these tokens.
 * Strictly animates compositor-only properties (transform & opacity).
 */
export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

export const SPRING_UI = {
  type: 'spring' as const,
  stiffness: 360,
  damping: 32,
  mass: 0.9,
} as const;

export const DURATION_MICRO = 0.18;
export const DURATION_PANEL = 0.28;
export const DURATION_SWEEP = 0.52;

export const SWEEP_MIDPOINT_MS = 220;
export const SWEEP_TOTAL_MS = Math.round(DURATION_SWEEP * 1000);
export const SWEEP_REVEAL_MS = SWEEP_TOTAL_MS - SWEEP_MIDPOINT_MS;

export const TRANSITION_MICRO = {
  duration: DURATION_MICRO,
  ease: EASE_OUT,
} as const;

export const TRANSITION_PANEL = {
  duration: DURATION_PANEL,
  ease: EASE_OUT,
} as const;

export const BACKDROP_VARIANTS = {
  hidden: { opacity: 0 },
  visible: { opacity: 1 },
} as const;

export const MODAL_VARIANTS = {
  hidden: { opacity: 0, scale: 0.96, y: 10 },
  visible: { opacity: 1, scale: 1, y: 0 },
  exit: { opacity: 0, scale: 0.97, y: 8 },
} as const;

export const DRAWER_RIGHT_VARIANTS = {
  hidden: { opacity: 0, x: 36 },
  visible: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: 28 },
} as const;

export const MONOCHROME_SWEEP_PALETTE = {
  primary: '#FFFFFF',
  secondary: '#A1A1AA',
  core: '#FFFFFF',
  flareGlowPrimary: 'rgba(255, 255, 255, 0.28)',
  flareGlowSecondary: 'rgba(161, 161, 170, 0.16)',
  veilTint: 'rgba(255, 255, 255, 0.14)',
} as const;
