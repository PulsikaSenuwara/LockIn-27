import type { SubjectId, SyllabusUnit, TopicMedium, UnitStatus } from '../types/lockin';

export const SUBJECT_LIST: readonly {
  id: SubjectId;
  name: string;
  shortCode: string;
  unitCount: number;
}[] = [
  { id: 'biology', name: 'Biology', shortCode: 'BIO', unitCount: 10 },
  { id: 'chemistry', name: 'Chemistry', shortCode: 'CHEM', unitCount: 14 },
  { id: 'physics', name: 'Physics', shortCode: 'PHYS', unitCount: 11 },
] as const;

export const SUBJECT_MAP: Record<SubjectId, { id: SubjectId; name: string; shortCode: string; unitCount: number }> = {
  biology: SUBJECT_LIST[0],
  chemistry: SUBJECT_LIST[1],
  physics: SUBJECT_LIST[2],
};

export const UNIT_STATUS_ORDER: readonly UnitStatus[] = ['Weak', 'Revising', 'Rusty', 'Solid'] as const;

export function cycleUnitStatus(current: UnitStatus): UnitStatus {
  const idx = UNIT_STATUS_ORDER.indexOf(current);
  return UNIT_STATUS_ORDER[(idx + 1) % UNIT_STATUS_ORDER.length];
}

export function getUnitTitle(unit: SyllabusUnit, medium: TopicMedium): string {
  return medium === 'si' ? unit.title_si : unit.title_en;
}

/**
 * Exact 35 Official Sri Lanka G.C.E. A/L Bio Science Syllabus Units
 * Biology (10) · Chemistry (14) · Physics (11)
 */
export const SYLLABUS_UNITS: readonly SyllabusUnit[] = [
  // Biology (10)
  {
    id: 'bio-01',
    subject: 'biology',
    order: 1,
    title_si: 'ජීව විද්‍යාව හැඳින්වීම',
    title_en: 'Introduction to Biology',
    defaultStatus: 'Revising',
  },
  {
    id: 'bio-02',
    subject: 'biology',
    order: 2,
    title_si: 'ජීවයේ රසායනික හා සෛලීය පදනම',
    title_en: 'Chemical and Cellular Basis of Life',
    defaultStatus: 'Revising',
  },
  {
    id: 'bio-03',
    subject: 'biology',
    order: 3,
    title_si: 'පරිණාමය සහ ජීවීන්ගේ විවිධත්වය',
    title_en: 'Evolution and Diversity of Organisms',
    defaultStatus: 'Revising',
  },
  {
    id: 'bio-04',
    subject: 'biology',
    order: 4,
    title_si: 'ශාක ආකාරය හා ක්‍රියාකාරිත්වය',
    title_en: 'Plant Form and Function',
    defaultStatus: 'Revising',
  },
  {
    id: 'bio-05',
    subject: 'biology',
    order: 5,
    title_si: 'සත්ත්ව ආකාරය හා ක්‍රියාකාරිත්වය (කොටස් I හා II)',
    title_en: 'Animal Form and Function (Parts I & II)',
    defaultStatus: 'Revising',
  },
  {
    id: 'bio-06',
    subject: 'biology',
    order: 6,
    title_si: 'ප්‍රවේණිය',
    title_en: 'Genetics',
    defaultStatus: 'Revising',
  },
  {
    id: 'bio-07',
    subject: 'biology',
    order: 7,
    title_si: 'අණුක ජීව විද්‍යාව හා ප්‍රතිසංයෝජිත DNA තාක්ෂණය',
    title_en: 'Molecular Biology and Recombinant DNA Technology',
    defaultStatus: 'Revising',
  },
  {
    id: 'bio-08',
    subject: 'biology',
    order: 8,
    title_si: 'පාරිසරික ජීව විද්‍යාව',
    title_en: 'Environmental Biology',
    defaultStatus: 'Revising',
  },
  {
    id: 'bio-09',
    subject: 'biology',
    order: 9,
    title_si: 'ක්ෂුද්‍ර ජීව විද්‍යාව',
    title_en: 'Microbiology',
    defaultStatus: 'Revising',
  },
  {
    id: 'bio-10',
    subject: 'biology',
    order: 10,
    title_si: 'ව්‍යවහාරික ජීව විද්‍යාව',
    title_en: 'Applied Biology',
    defaultStatus: 'Revising',
  },

  // Chemistry (14)
  {
    id: 'chem-01',
    subject: 'chemistry',
    order: 1,
    title_si: 'පරමාණුක ව්‍යුහය',
    title_en: 'Atomic Structure',
    defaultStatus: 'Revising',
  },
  {
    id: 'chem-02',
    subject: 'chemistry',
    order: 2,
    title_si: 'ව්‍යුහය සහ බන්ධන',
    title_en: 'Structure and Bonding',
    defaultStatus: 'Revising',
  },
  {
    id: 'chem-03',
    subject: 'chemistry',
    order: 3,
    title_si: 'රසායනික ගණනය',
    title_en: 'Chemical Calculations',
    defaultStatus: 'Revising',
  },
  {
    id: 'chem-04',
    subject: 'chemistry',
    order: 4,
    title_si: 'පදාර්ථයේ වායු අවස්ථාව',
    title_en: 'Gaseous State of Matter',
    defaultStatus: 'Revising',
  },
  {
    id: 'chem-05',
    subject: 'chemistry',
    order: 5,
    title_si: 'ශක්ති විද්‍යාව',
    title_en: 'Energetics',
    defaultStatus: 'Revising',
  },
  {
    id: 'chem-06',
    subject: 'chemistry',
    order: 6,
    title_si: 's, p සහ d ගොනු මූලද්‍රව්‍යවල රසායනය',
    title_en: 'Chemistry of s, p, and d Block Elements',
    defaultStatus: 'Revising',
  },
  {
    id: 'chem-07',
    subject: 'chemistry',
    order: 7,
    title_si: 'කාබනික රසායනයේ මූලික සංකල්ප',
    title_en: 'Basic Concepts of Organic Chemistry',
    defaultStatus: 'Revising',
  },
  {
    id: 'chem-08',
    subject: 'chemistry',
    order: 8,
    title_si: 'හයිඩ්‍රොකාබන හා හැලජනීකෘත හයිඩ්‍රොකාබන',
    title_en: 'Hydrocarbons and Halohydrocarbons',
    defaultStatus: 'Revising',
  },
  {
    id: 'chem-09',
    subject: 'chemistry',
    order: 9,
    title_si: 'ඔක්සිජන් අඩංගු කාබනික සංයෝග',
    title_en: 'Oxygen-Containing Organic Compounds',
    defaultStatus: 'Revising',
  },
  {
    id: 'chem-10',
    subject: 'chemistry',
    order: 10,
    title_si: 'නයිට්‍රජන් අඩංගු කාබනික සංයෝග',
    title_en: 'Nitrogen-Containing Organic Compounds',
    defaultStatus: 'Revising',
  },
  {
    id: 'chem-11',
    subject: 'chemistry',
    order: 11,
    title_si: 'රසායනික චාලක විද්‍යාව',
    title_en: 'Chemical Kinetics',
    defaultStatus: 'Revising',
  },
  {
    id: 'chem-12',
    subject: 'chemistry',
    order: 12,
    title_si: 'සමතුලිතතාව',
    title_en: 'Equilibrium',
    defaultStatus: 'Revising',
  },
  {
    id: 'chem-13',
    subject: 'chemistry',
    order: 13,
    title_si: 'විද්‍යුත් රසායනය',
    title_en: 'Electrochemistry',
    defaultStatus: 'Revising',
  },
  {
    id: 'chem-14',
    subject: 'chemistry',
    order: 14,
    title_si: 'කර්මාන්ත රසායනය හා පරිසර දූෂණය',
    title_en: 'Industrial Chemistry and Environmental Pollution',
    defaultStatus: 'Revising',
  },

  // Physics (11)
  {
    id: 'phys-01',
    subject: 'physics',
    order: 1,
    title_si: 'මිනුම්',
    title_en: 'Measurement',
    defaultStatus: 'Revising',
  },
  {
    id: 'phys-02',
    subject: 'physics',
    order: 2,
    title_si: 'යාන්ත්‍ර විද්‍යාව',
    title_en: 'Mechanics',
    defaultStatus: 'Revising',
  },
  {
    id: 'phys-03',
    subject: 'physics',
    order: 3,
    title_si: 'දෝලන හා තරංග',
    title_en: 'Oscillations and Waves',
    defaultStatus: 'Revising',
  },
  {
    id: 'phys-04',
    subject: 'physics',
    order: 4,
    title_si: 'තාප භෞතික විද්‍යාව',
    title_en: 'Thermal Physics',
    defaultStatus: 'Revising',
  },
  {
    id: 'phys-05',
    subject: 'physics',
    order: 5,
    title_si: 'ගුරුත්වාකර්ෂණ ක්ෂේත්‍ර',
    title_en: 'Gravitational Field',
    defaultStatus: 'Revising',
  },
  {
    id: 'phys-06',
    subject: 'physics',
    order: 6,
    title_si: 'ස්ථිති විද්‍යුත් ක්ෂේත්‍ර',
    title_en: 'Electrostatic Field',
    defaultStatus: 'Revising',
  },
  {
    id: 'phys-07',
    subject: 'physics',
    order: 7,
    title_si: 'චුම්බක ක්ෂේත්‍ර',
    title_en: 'Magnetic Field',
    defaultStatus: 'Revising',
  },
  {
    id: 'phys-08',
    subject: 'physics',
    order: 8,
    title_si: 'ධාරා විද්‍යුතය',
    title_en: 'Current Electricity',
    defaultStatus: 'Revising',
  },
  {
    id: 'phys-09',
    subject: 'physics',
    order: 9,
    title_si: 'ඉලෙක්ට්‍රොනික විද්‍යාව',
    title_en: 'Electronics',
    defaultStatus: 'Revising',
  },
  {
    id: 'phys-10',
    subject: 'physics',
    order: 10,
    title_si: 'පදාර්ථයේ යාන්ත්‍රික ගුණ',
    title_en: 'Mechanical Properties of Matter',
    defaultStatus: 'Revising',
  },
  {
    id: 'phys-11',
    subject: 'physics',
    order: 11,
    title_si: 'පදාර්ථය හා විකිරණ',
    title_en: 'Matter and Radiation',
    defaultStatus: 'Revising',
  },
] as const;

export function getUnitsBySubject(subject: SubjectId): SyllabusUnit[] {
  return SYLLABUS_UNITS.filter((unit) => unit.subject === subject).sort((a, b) => a.order - b.order);
}

export function getUnitById(unitId: string | null | undefined): SyllabusUnit | undefined {
  if (!unitId) return undefined;
  return SYLLABUS_UNITS.find((u) => u.id === unitId);
}
