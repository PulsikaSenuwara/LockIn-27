import { SYLLABUS_UNITS } from './syllabus';
import { DEFAULT_EXAM_DATE, getColomboDateKey, shiftDateKey } from '../lib/time';
import { DEFAULT_HOME_CARD_ORDER } from '../lib/storage';
import {
  DEFAULT_WEEKLY_PLAN_TARGETS,
  getColomboWeekStart,
  getDayOfWeekIndex,
  shiftWeekStart,
} from '../lib/weekPlanner';
import type {
  LockInStoreState,
  MistakeEntry,
  PaperPack,
  PastPaperLog,
  ResourceLink,
  StudySession,
  SubjectId,
  TodoItem,
  UnitProgressRecord,
  WeeklyPlanBlock,
  WeeklyPlanTargets,
} from '../types/lockin';

export const DEMO_USER_ID = 'demo-user';
export const DEMO_DISPLAY_NAME = 'Demo';

export interface DemoWorkspaceSeed {
  displayName: string;
  store: LockInStoreState;
  weeklyPlanBlocks: WeeklyPlanBlock[];
  weeklyPlanTargets: WeeklyPlanTargets;
  paperPacks: PaperPack[];
}

function makeColomboIso(dateKey: string, hour24: number, minute = 0): string {
  const hh = String(Math.max(0, Math.min(23, hour24))).padStart(2, '0');
  const mm = String(Math.max(0, Math.min(59, minute))).padStart(2, '0');
  return new Date(`${dateKey}T${hh}:${mm}:00+05:30`).toISOString();
}

function buildUnitSubtopicMap(unitId: string, checkedCount: number): Record<string, boolean> {
  const unit = SYLLABUS_UNITS.find((u) => u.id === unitId);
  if (!unit || unit.subtopics.length === 0) return {};
  const map: Record<string, boolean> = {};
  unit.subtopics.forEach((sub, idx) => {
    map[sub.id] = idx < checkedCount;
  });
  return map;
}

function buildDemoUnitStatuses(nowIso: string): Record<string, UnitProgressRecord> {
  const covered = (unitId: string, notes = ''): UnitProgressRecord => {
    const unit = SYLLABUS_UNITS.find((u) => u.id === unitId);
    const total = unit?.subtopics.length ?? 0;
    return {
      unitId,
      status: 'Covered',
      notes,
      updatedAt: nowIso,
      ...(total > 0 ? { subtopicProgress: buildUnitSubtopicMap(unitId, total) } : {}),
    };
  };

  const revising = (unitId: string, checkedCount: number, notes = ''): UnitProgressRecord => ({
    unitId,
    status: 'Revising',
    notes,
    updatedAt: nowIso,
    subtopicProgress: buildUnitSubtopicMap(unitId, checkedCount),
  });

  return {
    // Biology
    'bio-01': covered('bio-01', 'Completed introductory hierarchy & scientific method summary.'),
    'bio-02': covered('bio-02', 'Revised enzyme kinetics, ATP yield, and Calvin cycle steps.'),
    'bio-03': covered('bio-03', 'Taxonomy comparison tables completed.'),
    'bio-04': revising('bio-04', 4, 'Review cohesion-tension mechanism and phloem translocation.'),
    'bio-05': revising('bio-05', 5, 'Next up: immune response & nephron osmoregulation.'),

    // Chemistry
    'chem-01': covered('chem-01', 'Atomic orbitals & ionization energy trend exceptions.'),
    'chem-02': covered('chem-02', 'VSEPR geometry and hybridization drills done.'),
    'chem-03': covered('chem-03', 'Titration stoichiometry and back-titration practice.'),
    'chem-04': revising('chem-04', 3, 'Practice ideal gas vs van der Waals deviations.'),
    'chem-05': revising('chem-05', 4, 'Hess law cycles & Born-Haber lattice enthalpy checks.'),
    'chem-07': revising('chem-07', 2, 'Nucleophilic addition & elimination conditions.'),

    // Physics + Practicals
    'physics-practicals': revising(
      'physics-practicals',
      16,
      'Completed vernier, micrometer, resonance tube, and optics practical setups.',
    ),
    'phys-01': covered('phys-01', 'Dimensional analysis & uncertainty propagation rules.'),
    'phys-02': covered('phys-02', 'Projectile motion, work-energy theorem, and rotational torque.'),
    'phys-03': revising('phys-03', 4, 'Standing waves in pipes and Doppler shift cases.'),
    'phys-04': revising('phys-04', 3, 'Specific latent heat & Newton law of cooling graphs.'),
  };
}

function buildDemoStudySessions(todayDateKey: string): StudySession[] {
  const [yearStr, monthStr, dayStr] = todayDateKey.split('-');
  const currentDayNum = Number(dayStr) || 15;
  const monthPrefix = `${yearStr}-${monthStr}`;
  const weekStart = getColomboWeekStart(todayDateKey);

  interface SessionSpec {
    dateKey: string;
    subject: SubjectId;
    unitId: string | null;
    minutes: number;
    startHour: number;
    intention: string;
    preset: StudySession['preset'];
    source: 'study' | 'mcq' | 'manual';
  }

  const specs: SessionSpec[] = [];

  // Ensure a healthy active streak ending today (last 5 days including today)
  const streakTemplates: Omit<SessionSpec, 'dateKey'>[] = [
    {
      subject: 'physics',
      unitId: 'phys-03',
      minutes: 75,
      startHour: 7,
      intention: 'Oscillations & Waves problem set',
      preset: 'pomo50',
      source: 'study',
    },
    {
      subject: 'biology',
      unitId: 'bio-04',
      minutes: 60,
      startHour: 17,
      intention: 'Plant Transport & Transpiration notes',
      preset: 'pomo50',
      source: 'study',
    },
    {
      subject: 'chemistry',
      unitId: 'chem-05',
      minutes: 90,
      startHour: 19,
      intention: 'Energetics Hess Cycles drill',
      preset: 'pomo50',
      source: 'study',
    },
    {
      subject: 'physics',
      unitId: null,
      minutes: 115,
      startHour: 16,
      intention: 'Physics 2023 Paper I (MCQ)',
      preset: 'mcq2h',
      source: 'mcq',
    },
    {
      subject: 'biology',
      unitId: 'bio-05',
      minutes: 85,
      startHour: 8,
      intention: 'Circulatory & Respiratory systems',
      preset: 'pomo50',
      source: 'study',
    },
  ];

  streakTemplates.forEach((tpl, offset) => {
    const dk = shiftDateKey(todayDateKey, -offset);
    specs.push({ ...tpl, dateKey: dk });
  });

  // Add a second session on today so Today's Study Time and Weekly Progress feel rich
  specs.push({
    dateKey: todayDateKey,
    subject: 'chemistry',
    unitId: 'chem-07',
    minutes: 55,
    startHour: 14,
    intention: 'Organic functional group mechanisms',
    preset: 'pomo50',
    source: 'study',
  });

  // Add earlier sessions within the current Asia/Colombo month so the monthly scatter plot
  // and Consistency calendar look genuinely populated without ever adding future dates.
  const earlierPool: Omit<SessionSpec, 'dateKey'>[] = [
    {
      subject: 'biology',
      unitId: 'bio-02',
      minutes: 95,
      startHour: 18,
      intention: 'Photosynthesis & Cellular Respiration',
      preset: 'pomo50',
      source: 'study',
    },
    {
      subject: 'chemistry',
      unitId: 'chem-03',
      minutes: 70,
      startHour: 16,
      intention: 'Stoichiometry & back-titration drills',
      preset: 'pomo50',
      source: 'study',
    },
    {
      subject: 'physics',
      unitId: 'phys-02',
      minutes: 105,
      startHour: 19,
      intention: 'Mechanics momentum & impulse past Qs',
      preset: 'pomo50',
      source: 'study',
    },
    {
      subject: 'biology',
      unitId: null,
      minutes: 110,
      startHour: 15,
      intention: 'Biology 2023 Paper I (MCQ)',
      preset: 'mcq2h',
      source: 'mcq',
    },
    {
      subject: 'chemistry',
      unitId: null,
      minutes: 118,
      startHour: 17,
      intention: 'Chemistry 2022 Paper I (MCQ)',
      preset: 'mcq2h',
      source: 'mcq',
    },
    {
      subject: 'physics',
      unitId: 'physics-practicals',
      minutes: 65,
      startHour: 20,
      intention: 'Resonance tube & spectrometer practicals',
      preset: 'pomo50',
      source: 'manual',
    },
    {
      subject: 'biology',
      unitId: 'bio-03',
      minutes: 80,
      startHour: 18,
      intention: 'Evolution & Chordate diversity tables',
      preset: 'pomo50',
      source: 'study',
    },
    {
      subject: 'chemistry',
      unitId: 'chem-04',
      minutes: 60,
      startHour: 16,
      intention: 'Gaseous state & partial pressures',
      preset: 'pomo25',
      source: 'study',
    },
    {
      subject: 'physics',
      unitId: 'phys-04',
      minutes: 85,
      startHour: 19,
      intention: 'Thermal physics calorimetry problems',
      preset: 'pomo50',
      source: 'study',
    },
  ];

  const existingDates = new Set(specs.map((s) => s.dateKey));
  const candidateDays: number[] = [];
  for (let d = currentDayNum - 6; d >= 1; d -= 2) {
    candidateDays.push(d);
  }
  // If we are early in the month (e.g. day 1..5), still include earlier days of the current week
  if (candidateDays.length < 3) {
    for (let dow = 0; dow < getDayOfWeekIndex(todayDateKey); dow++) {
      const wkDate = shiftDateKey(weekStart, dow);
      if (wkDate < todayDateKey && !existingDates.has(wkDate)) {
        const poolItem = earlierPool[dow % earlierPool.length];
        specs.push({ ...poolItem, dateKey: wkDate });
        existingDates.add(wkDate);
      }
    }
  } else {
    candidateDays.slice(0, earlierPool.length).forEach((dayNum, idx) => {
      const dk = `${monthPrefix}-${String(dayNum).padStart(2, '0')}`;
      if (!existingDates.has(dk) && dk <= todayDateKey) {
        specs.push({ ...earlierPool[idx], dateKey: dk });
        existingDates.add(dk);
      }
    });
  }

  return specs
    .map((spec, idx): StudySession => {
      const startedAt = makeColomboIso(spec.dateKey, spec.startHour, 0);
      const endedMs = new Date(startedAt).getTime() + spec.minutes * 60_000;
      return {
        id: `demo-ses-${idx + 1}`,
        subject: spec.subject,
        unitId: spec.unitId,
        preset: spec.preset,
        intention: spec.intention,
        durationSeconds: spec.minutes * 60,
        startedAt,
        endedAt: new Date(endedMs).toISOString(),
        dateKey: spec.dateKey,
        source: spec.source,
      };
    })
    .sort((a, b) => b.endedAt.localeCompare(a.endedAt));
}

function buildDemoWeeklyPlanBlocks(todayDateKey: string): WeeklyPlanBlock[] {
  const weekStart = getColomboWeekStart(todayDateKey);
  const prevWeekStart = shiftWeekStart(weekStart, -1);
  const todayDow = getDayOfWeekIndex(todayDateKey);

  const mk = (
    id: string,
    wk: string,
    dayOfWeek: number,
    startTime: string | null,
    durationMinutes: number,
    title: string,
    blockType: WeeklyPlanBlock['blockType'],
    subject: WeeklyPlanBlock['subject'],
    opts?: {
      completed?: boolean;
      isRecurring?: boolean;
      linkedUnitId?: string | null;
      linkedPaperId?: string | null;
      notes?: string;
      sortOrder?: number;
    },
  ): WeeklyPlanBlock => ({
    id,
    userId: DEMO_USER_ID,
    weekStart: wk,
    dayOfWeek,
    startTime,
    durationMinutes,
    title,
    blockType,
    subject,
    completed: opts?.completed ?? false,
    isRecurring: opts?.isRecurring ?? false,
    sortOrder: opts?.sortOrder ?? 0,
    linkedUnitId: opts?.linkedUnitId ?? null,
    linkedPaperId: opts?.linkedPaperId ?? null,
    notes: opts?.notes ?? '',
  });

  const isPastDay = (dow: number) => dow < todayDow;

  const currentWeekBlocks: WeeklyPlanBlock[] = [
    // Monday (0)
    mk('demo-wp-mon-1', weekStart, 0, '08:00', 120, 'Plant Form & Transport', 'study', 'bio', {
      completed: isPastDay(0),
      linkedUnitId: 'bio-04',
      notes: 'Focus on xylem cohesion-tension diagrams.',
    }),
    mk('demo-wp-mon-2', weekStart, 0, '15:30', 120, 'Physics Theory Class', 'class', 'phys', {
      isRecurring: true,
      notes: 'Waves & superposition lecture.',
    }),
    mk('demo-wp-mon-3', weekStart, 0, '19:30', 90, 'Energetics Hess Drills', 'study', 'chem', {
      completed: isPastDay(0),
      linkedUnitId: 'chem-05',
    }),

    // Tuesday (1)
    mk('demo-wp-tue-1', weekStart, 1, '07:30', 90, 'Mechanics Past Qs', 'study', 'phys', {
      completed: isPastDay(1),
      linkedUnitId: 'phys-02',
    }),
    mk('demo-wp-tue-2', weekStart, 1, '14:30', 120, 'Biology Theory Class', 'class', 'bio', {
      isRecurring: true,
    }),
    mk('demo-wp-tue-3', weekStart, 1, '18:30', 120, '2022 Chemistry MCQ Paper', 'paper', 'chem', {
      completed: isPastDay(1),
      linkedPaperId: 'demo-pack-chem-2022',
    }),

    // Wednesday (2)
    mk('demo-wp-wed-1', weekStart, 2, '08:00', 120, 'Organic Reaction Map', 'study', 'chem', {
      completed: isPastDay(2),
      linkedUnitId: 'chem-07',
    }),
    mk('demo-wp-wed-2', weekStart, 2, '14:00', 90, 'General Study Hall', 'class', 'general', {
      isRecurring: true,
      notes: 'Quiet library review block.',
    }),
    mk('demo-wp-wed-3', weekStart, 2, '19:00', 90, 'Animal Circulation Notes', 'study', 'bio', {
      completed: isPastDay(2),
      linkedUnitId: 'bio-05',
    }),

    // Thursday (3)
    mk('demo-wp-thu-1', weekStart, 3, '08:30', 90, 'Physics Practicals Review', 'study', 'phys', {
      completed: isPastDay(3),
      linkedUnitId: 'physics-practicals',
    }),
    mk('demo-wp-thu-2', weekStart, 3, '15:30', 120, 'Chemistry Revision Class', 'class', 'chem', {
      isRecurring: true,
    }),
    mk('demo-wp-thu-3', weekStart, 3, '19:30', 60, 'Organize Mistake Notes', 'task', 'general', {
      completed: isPastDay(3),
    }),

    // Friday (4)
    mk('demo-wp-fri-1', weekStart, 4, '08:00', 120, '2023 Physics MCQ Paper', 'paper', 'phys', {
      completed: isPastDay(4),
      linkedPaperId: 'demo-pack-phys-2023',
    }),
    mk('demo-wp-fri-2', weekStart, 4, '16:00', 90, 'Enzyme Kinetics Flashcards', 'study', 'bio', {
      completed: isPastDay(4),
      linkedUnitId: 'bio-02',
    }),

    // Saturday (5)
    mk('demo-wp-sat-1', weekStart, 5, '08:30', 120, '2023 Biology MCQ Paper', 'paper', 'bio', {
      completed: isPastDay(5),
      linkedPaperId: 'demo-pack-bio-2023',
    }),
    mk('demo-wp-sat-2', weekStart, 5, '14:00', 120, 'Physics Paper Class', 'class', 'phys', {
      isRecurring: true,
    }),
    mk('demo-wp-sat-3', weekStart, 5, '19:00', 90, 'Thermal Physics Graphs', 'study', 'phys', {
      completed: isPastDay(5),
      linkedUnitId: 'phys-04',
    }),

    // Sunday (6)
    mk('demo-wp-sun-1', weekStart, 6, '09:00', 90, 'Gaseous State Equations', 'study', 'chem', {
      linkedUnitId: 'chem-04',
    }),
    mk('demo-wp-sun-2', weekStart, 6, '15:00', 90, 'Weekly Syllabus Check-in', 'task', 'general', {
      notes: 'Review weekly hours and set next week targets.',
    }),
    mk('demo-wp-sun-3', weekStart, 6, null, 45, 'Re-check Equilibrium Graphs', 'task', 'chem', {
      sortOrder: 1,
    }),
  ];

  // Recurring class blocks from previous week so "Copy Last Week" works cleanly in Demo Mode
  const prevWeekBlocks: WeeklyPlanBlock[] = [
    mk('demo-wp-prev-1', prevWeekStart, 0, '15:30', 120, 'Physics Theory Class', 'class', 'phys', {
      isRecurring: true,
    }),
    mk('demo-wp-prev-2', prevWeekStart, 1, '14:30', 120, 'Biology Theory Class', 'class', 'bio', {
      isRecurring: true,
    }),
    mk('demo-wp-prev-3', prevWeekStart, 2, '14:00', 90, 'General Study Hall', 'class', 'general', {
      isRecurring: true,
    }),
    mk('demo-wp-prev-4', prevWeekStart, 3, '15:30', 120, 'Chemistry Revision Class', 'class', 'chem', {
      isRecurring: true,
    }),
    mk('demo-wp-prev-5', prevWeekStart, 5, '14:00', 120, 'Physics Paper Class', 'class', 'phys', {
      isRecurring: true,
    }),
  ];

  return [...currentWeekBlocks, ...prevWeekBlocks];
}

function buildDemoPaperPacks(nowIso: string): PaperPack[] {
  const mkPack = (
    id: string,
    subject: SubjectId,
    year: number,
    hasWiwarana: boolean,
  ): PaperPack => ({
    id,
    subject,
    year,
    totalQuestions: 50,
    hasAnswers: true,
    hasWiwarana: subject === 'physics' && hasWiwarana,
    questionPaths: [],
    wiwaranaPaths: {},
    answers: null,
    storagePrefix: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  return [
    mkPack('demo-pack-phys-2023', 'physics', 2023, true),
    mkPack('demo-pack-phys-2022', 'physics', 2022, true),
    mkPack('demo-pack-chem-2023', 'chemistry', 2023, false),
    mkPack('demo-pack-chem-2022', 'chemistry', 2022, false),
    mkPack('demo-pack-bio-2023', 'biology', 2023, false),
    mkPack('demo-pack-bio-2022', 'biology', 2022, false),
  ];
}

function buildDemoPastPaperLogs(todayDateKey: string, nowIso: string): PastPaperLog[] {
  return [
    {
      id: 'demo-ppl-phys-2023',
      subject: 'physics',
      year: 2023,
      paperType: 'Paper I (MCQ)',
      score: 38,
      maxScore: 50,
      notes: '1h 54m · Strong on Mechanics, review standing waves.',
      dateKey: shiftDateKey(todayDateKey, -2),
      createdAt: nowIso,
    },
    {
      id: 'demo-ppl-phys-2022',
      subject: 'physics',
      year: 2022,
      paperType: 'Paper I (MCQ)',
      score: 35,
      maxScore: 50,
      notes: '1h 58m · Check ray diagram sign conventions.',
      dateKey: shiftDateKey(todayDateKey, -9),
      createdAt: nowIso,
    },
    {
      id: 'demo-ppl-chem-2022',
      subject: 'chemistry',
      year: 2022,
      paperType: 'Paper I (MCQ)',
      score: 34,
      maxScore: 50,
      notes: '1h 56m · Re-drill Hess cycle enthalpy signs.',
      dateKey: shiftDateKey(todayDateKey, -4),
      createdAt: nowIso,
    },
    {
      id: 'demo-ppl-chem-2023',
      subject: 'chemistry',
      year: 2023,
      paperType: 'Paper I (MCQ)',
      score: 37,
      maxScore: 50,
      notes: '1h 49m · Improved organic mechanism speed.',
      dateKey: shiftDateKey(todayDateKey, -11),
      createdAt: nowIso,
    },
    {
      id: 'demo-ppl-bio-2023',
      subject: 'biology',
      year: 2023,
      paperType: 'Paper I (MCQ)',
      score: 41,
      maxScore: 50,
      notes: '1h 46m · Solid on Cell Biology and Genetics.',
      dateKey: shiftDateKey(todayDateKey, -3),
      createdAt: nowIso,
    },
    {
      id: 'demo-ppl-bio-2022',
      subject: 'biology',
      year: 2022,
      paperType: 'Paper I (MCQ)',
      score: 39,
      maxScore: 50,
      notes: '1h 52m · Review plant hormone interactions.',
      dateKey: shiftDateKey(todayDateKey, -10),
      createdAt: nowIso,
    },
  ];
}

function buildDemoMistakes(nowIso: string): MistakeEntry[] {
  return [
    {
      id: 'demo-mst-phys-1',
      subject: 'physics',
      unitId: 'phys-03',
      title: 'Closed organ pipe only produces odd harmonics',
      details: 'Used f = nv / 2L instead of f = (2n - 1)v / 4L for a pipe closed at one end.',
      resourceUrl: '',
      errorTag: 'Calculation',
      reviewed: false,
      createdAt: nowIso,
    },
    {
      id: 'demo-mst-phys-2',
      subject: 'physics',
      unitId: 'phys-02',
      title: 'Friction direction on rolling wheel accelerating uphill',
      details: 'Static friction opposes impending slip at the contact point, not motion of the center of mass.',
      resourceUrl: '',
      errorTag: 'Concept Gap',
      reviewed: true,
      createdAt: nowIso,
    },
    {
      id: 'demo-mst-chem-1',
      subject: 'chemistry',
      unitId: 'chem-05',
      title: 'Bond enthalpy equation order (broken minus formed)',
      details: 'Swapped reactants and products sign when calculating ΔH from average bond energies.',
      resourceUrl: '',
      errorTag: 'Calculation',
      reviewed: false,
      createdAt: nowIso,
    },
    {
      id: 'demo-mst-chem-2',
      subject: 'chemistry',
      unitId: 'chem-07',
      title: 'Markovnikov addition with peroxides (HBr only)',
      details: 'Anti-Markovnikov radical pathway applies specifically to HBr + ROOR, not HCl or HI.',
      resourceUrl: '',
      errorTag: 'Concept Gap',
      reviewed: false,
      createdAt: nowIso,
    },
    {
      id: 'demo-mst-bio-1',
      subject: 'biology',
      unitId: 'bio-04',
      title: 'Water potential is always zero or negative in open cells',
      details: 'Adding solutes lowers ψs (more negative), so water moves from higher (less negative) to lower ψ.',
      resourceUrl: '',
      errorTag: 'Concept Gap',
      reviewed: false,
      createdAt: nowIso,
    },
    {
      id: 'demo-mst-bio-2',
      subject: 'biology',
      unitId: 'bio-02',
      title: 'Photolysis of water happens at Photosystem II',
      details: 'Confused PS I cyclic electron flow with PS II non-cyclic oxygen release.',
      resourceUrl: '',
      errorTag: 'Silly Mistake',
      reviewed: true,
      createdAt: nowIso,
    },
  ];
}

function buildDemoResources(nowIso: string): ResourceLink[] {
  return [
    {
      id: 'demo-res-bio-1',
      subject: 'biology',
      unitId: 'bio-02',
      title: 'NIE G.C.E. A/L Biology Resource Book — Unit 02',
      url: 'https://nie.lk',
      createdAt: nowIso,
    },
    {
      id: 'demo-res-chem-1',
      subject: 'chemistry',
      unitId: 'chem-05',
      title: 'NIE G.C.E. A/L Chemistry Resource Book — Energetics',
      url: 'https://nie.lk',
      createdAt: nowIso,
    },
    {
      id: 'demo-res-phys-1',
      subject: 'physics',
      unitId: 'physics-practicals',
      title: 'NIE Physics Practicals Handbook (42 Experiments)',
      url: 'https://nie.lk',
      createdAt: nowIso,
    },
  ];
}

function buildDemoTodos(nowIso: string): TodoItem[] {
  return [
    {
      id: 'demo-todo-1',
      text: 'Finish Physics Unit 03 standing waves derivations',
      completed: false,
      createdAt: nowIso,
      completedAt: null,
    },
    {
      id: 'demo-todo-2',
      text: 'Memorize Organic Chemistry reagent summary sheet',
      completed: false,
      createdAt: nowIso,
      completedAt: null,
    },
    {
      id: 'demo-todo-3',
      text: 'Review Plant Transport & Xylem diagrams (Bio Unit 04)',
      completed: false,
      createdAt: nowIso,
      completedAt: null,
    },
    {
      id: 'demo-todo-4',
      text: 'Log 2023 Physics MCQ score & mistakes',
      completed: true,
      createdAt: nowIso,
      completedAt: nowIso,
    },
    {
      id: 'demo-todo-5',
      text: 'Complete Resonance Tube practical graph check',
      completed: true,
      createdAt: nowIso,
      completedAt: nowIso,
    },
  ];
}

/**
 * Creates a fresh, completely isolated in-memory Demo Mode workspace anchored
 * dynamically to the current Asia/Colombo date/week/month (zero visible timezone labels).
 */
export function createDemoWorkspace(now: Date = new Date()): DemoWorkspaceSeed {
  const todayDateKey = getColomboDateKey(now);
  const nowIso = now.toISOString();

  const store: LockInStoreState = {
    app_settings: {
      examDate: DEFAULT_EXAM_DATE,
      topicMedium: 'en',
      hasSelectedMedium: true,
      audioSource: 'ambient',
      ambientPreset: 'rain',
      ambientVolume: 0.45,
      spotifyAutoSync: true,
      spotifyMonochromeArt: false,
      cursorShip: true,
      mcqInvertImages: false,
      homeCards: {
        countdown: true,
        weekPlanner: true,
        workedHours: true,
        heatmap: true,
        todos: true,
      },
      homeCardOrder: [...DEFAULT_HOME_CARD_ORDER],
    },
    study_sessions: buildDemoStudySessions(todayDateKey),
    unit_statuses: buildDemoUnitStatuses(nowIso),
    todos: buildDemoTodos(nowIso),
    past_paper_logs: buildDemoPastPaperLogs(todayDateKey, nowIso),
    mistakes: buildDemoMistakes(nowIso),
    resources: buildDemoResources(nowIso),
    pinned_playlists: [],
    paper_attempts: [],
  };

  return {
    displayName: DEMO_DISPLAY_NAME,
    store,
    weeklyPlanBlocks: buildDemoWeeklyPlanBlocks(todayDateKey),
    weeklyPlanTargets: { ...DEFAULT_WEEKLY_PLAN_TARGETS },
    paperPacks: buildDemoPaperPacks(nowIso),
  };
}
