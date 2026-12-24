import type { SweepTint } from '../types/lockin';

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

export interface SweepTintSpec {
  id: SweepTint;
  label: string;
  primary: string;
  secondary: string;
  core: string;
  waveColors: readonly [string, string, string, string];
  flareGlowPrimary: string;
  flareGlowSecondary: string;
  veilTint: string;
}

export const SWEEP_TINT_PRESETS: Record<SweepTint, SweepTintSpec> = {
  monochrome: {
    id: 'monochrome',
    label: 'Monochrome',
    primary: '#FFFFFF',
    secondary: '#A1A1AA',
    core: '#FFFFFF',
    waveColors: ['#18181B', '#71717A', '#D4D4D8', '#FFFFFF'],
    flareGlowPrimary: 'rgba(255, 255, 255, 0.28)',
    flareGlowSecondary: 'rgba(161, 161, 170, 0.16)',
    veilTint: 'rgba(255, 255, 255, 0.14)',
  },
  blue: {
    id: 'blue',
    label: 'Blue Lens',
    primary: '#38BDF8',
    secondary: '#0EA5E9',
    core: '#FFFFFF',
    waveColors: ['#0C4A6E', '#0EA5E9', '#38BDF8', '#FFFFFF'],
    flareGlowPrimary: 'rgba(56, 189, 248, 0.34)',
    flareGlowSecondary: 'rgba(14, 165, 233, 0.18)',
    veilTint: 'rgba(56, 189, 248, 0.16)',
  },
} as const;
