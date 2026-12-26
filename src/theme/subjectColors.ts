import type { SubjectId, WeeklyPlanSubject } from '../types/lockin';

export type SubjectColorKey = 'bio' | 'chem' | 'phys';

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
 * Single source of truth for LockIn 27's permanent Option 1 pastel Subject Colors system.
 * Values mirror the permanent :root CSS custom properties in src/index.css.
 */
export const SUBJECT_COLOR_PALETTE: Record<SubjectColorKey, SubjectPaletteDefinition> = {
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
