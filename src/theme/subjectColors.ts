import type { SubjectId, WeeklyPlanSubject } from '../types/lockin';

export type SubjectColorKey = 'bio' | 'chem' | 'phys';
export type SubjectColorsMode = 'off' | 'planner' | 'all';
export type SubjectColorsAttr = 'on' | 'off';

export const SUBJECT_COLORS_STORAGE_KEY = 'lockin27_subject_colors';
export const DEFAULT_SUBJECT_COLORS_MODE: SubjectColorsMode = 'planner';

export interface SubjectPaletteDefinition {
  accent: string;
  tint: string;
  border: string;
  text: string;
  classFill: string;
  classBorder: string;
  classText: string;
}

/**
 * Single source of truth for LockIn 27's toggleable Subject Colors token system.
 * Values mirror the CSS custom properties in src/index.css under
 * `[data-subject-colors="off"]` and `[data-subject-colors="on"]`.
 */
export const SUBJECT_COLOR_PALETTES: Record<
  SubjectColorsAttr,
  Record<SubjectColorKey, SubjectPaletteDefinition>
> = {
  off: {
    bio: {
      accent: '#E4E4E7',
      tint: 'rgba(255, 255, 255, 0.06)',
      border: 'rgba(255, 255, 255, 0.16)',
      text: '#F4F4F5',
      classFill: 'rgba(113, 113, 122, 0.14)',
      classBorder: 'rgba(113, 113, 122, 0.40)',
      classText: '#A1A1AA',
    },
    chem: {
      accent: '#D4D4D8',
      tint: 'rgba(255, 255, 255, 0.06)',
      border: 'rgba(255, 255, 255, 0.16)',
      text: '#E4E4E7',
      classFill: 'rgba(113, 113, 122, 0.14)',
      classBorder: 'rgba(113, 113, 122, 0.40)',
      classText: '#A1A1AA',
    },
    phys: {
      accent: '#A1A1AA',
      tint: 'rgba(255, 255, 255, 0.06)',
      border: 'rgba(255, 255, 255, 0.16)',
      text: '#E4E4E7',
      classFill: 'rgba(113, 113, 122, 0.14)',
      classBorder: 'rgba(113, 113, 122, 0.40)',
      classText: '#A1A1AA',
    },
  },
  on: {
    bio: {
      accent: '#86EFAC',
      tint: 'rgba(134, 239, 172, 0.14)',
      border: 'rgba(134, 239, 172, 0.25)',
      text: '#DCFCE7',
      classFill: 'rgba(79, 127, 99, 0.16)',
      classBorder: 'rgba(110, 155, 128, 0.45)',
      classText: '#A8C8B5',
    },
    chem: {
      accent: '#93C5FD',
      tint: 'rgba(147, 197, 253, 0.14)',
      border: 'rgba(147, 197, 253, 0.25)',
      text: '#DBEAFE',
      classFill: 'rgba(76, 107, 130, 0.18)',
      classBorder: 'rgba(110, 145, 170, 0.45)',
      classText: '#A9C2D4',
    },
    phys: {
      accent: '#FDE68A',
      tint: 'rgba(253, 230, 138, 0.14)',
      border: 'rgba(253, 230, 138, 0.25)',
      text: '#FEF3C7',
      classFill: 'rgba(138, 112, 66, 0.18)',
      classBorder: 'rgba(168, 138, 86, 0.45)',
      classText: '#D4C29F',
    },
  },
};

export interface SubjectColorClasses {
  key: SubjectColorKey;
  shortTag: 'BIO' | 'CHEM' | 'PHYS';
  pill: string;
  dot: string;
  bar: string;
  text: string;
  check: string;
  tabActive: string;
  stroke: string;
  accentVar: string;
}

const SUBJECT_COLOR_CLASS_MAP: Record<SubjectColorKey, SubjectColorClasses> = {
  bio: {
    key: 'bio',
    shortTag: 'BIO',
    pill: 'subj-pill-bio',
    dot: 'subj-dot-bio',
    bar: 'subj-bar-bio',
    text: 'subj-text-bio',
    check: 'subj-check-bio',
    tabActive: 'subj-tab-active-bio',
    stroke: 'subj-stroke-bio',
    accentVar: 'var(--subj-bio-accent)',
  },
  chem: {
    key: 'chem',
    shortTag: 'CHEM',
    pill: 'subj-pill-chem',
    dot: 'subj-dot-chem',
    bar: 'subj-bar-chem',
    text: 'subj-text-chem',
    check: 'subj-check-chem',
    tabActive: 'subj-tab-active-chem',
    stroke: 'subj-stroke-chem',
    accentVar: 'var(--subj-chem-accent)',
  },
  phys: {
    key: 'phys',
    shortTag: 'PHYS',
    pill: 'subj-pill-phys',
    dot: 'subj-dot-phys',
    bar: 'subj-bar-phys',
    text: 'subj-text-phys',
    check: 'subj-check-phys',
    tabActive: 'subj-tab-active-phys',
    stroke: 'subj-stroke-phys',
    accentVar: 'var(--subj-phys-accent)',
  },
};

export function toSubjectColorKey(
  subject: SubjectId | WeeklyPlanSubject,
): SubjectColorKey | null {
  switch (subject) {
    case 'biology':
    case 'bio':
      return 'bio';
    case 'chemistry':
    case 'chem':
      return 'chem';
    case 'physics':
    case 'phys':
      return 'phys';
    default:
      return null;
  }
}

export function getSubjectColorClasses(
  subject: SubjectId | SubjectColorKey,
): SubjectColorClasses {
  const key = toSubjectColorKey(subject) ?? 'bio';
  return SUBJECT_COLOR_CLASS_MAP[key];
}

export function sanitizeSubjectColorsMode(raw: unknown): SubjectColorsMode {
  if (raw === 'off' || raw === 'planner' || raw === 'all') {
    return raw;
  }
  return DEFAULT_SUBJECT_COLORS_MODE;
}

/**
 * Root `document.documentElement` attribute:
 * - "all" -> "on" (entire app picks up Option 1 subject tokens)
 * - "planner" | "off" -> "off" (app outside Week Planner stays pure monochrome)
 */
export function resolveRootSubjectColorsAttr(mode: SubjectColorsMode): SubjectColorsAttr {
  return mode === 'all' ? 'on' : 'off';
}

/**
 * Scoped Week Planner container attribute:
 * - "planner" | "all" -> "on"
 * - "off" -> "off" (even Week Planner becomes pure monochrome)
 */
export function resolvePlannerSubjectColorsAttr(mode: SubjectColorsMode): SubjectColorsAttr {
  return mode === 'off' ? 'off' : 'on';
}

export function readSubjectColorsMode(): SubjectColorsMode {
  if (typeof window === 'undefined') return DEFAULT_SUBJECT_COLORS_MODE;
  try {
    return sanitizeSubjectColorsMode(window.localStorage.getItem(SUBJECT_COLORS_STORAGE_KEY));
  } catch {
    return DEFAULT_SUBJECT_COLORS_MODE;
  }
}

export function writeSubjectColorsMode(mode: SubjectColorsMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SUBJECT_COLORS_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

export function applySubjectColorsMode(mode: SubjectColorsMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute(
    'data-subject-colors',
    resolveRootSubjectColorsAttr(mode),
  );
}
