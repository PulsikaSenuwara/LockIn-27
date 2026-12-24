import type {
  AmbientPresetId,
  AppSettings,
  AudioSourceMode,
  BookPageIndexEntry,
  BookVaultEntry,
  ErrorTag,
  HomeCardSectionId,
  LockInBackupPayload,
  LockInStoreState,
  McqAttempt,
  McqOptionNumber,
  McqQuestion,
  MistakeEntry,
  PaperLogType,
  PastPaperLog,
  PinnedPlaylist,
  ResourceLink,
  StudyPresetId,
  StudySession,
  SubjectId,
  TodoItem,
  TopicMedium,
  UnitProgressRecord,
  UnitStatus,
} from '../types/lockin';
import { DEFAULT_EXAM_DATE, getColomboDateKey } from './time';
import { validateBackupPayload } from './mcq';

const STORAGE_PREFIX = 'lockin27:v1:';

export const STORAGE_KEYS = {
  study_sessions: `${STORAGE_PREFIX}study_sessions`,
  todos: `${STORAGE_PREFIX}todos`,
  unit_statuses: `${STORAGE_PREFIX}unit_statuses`,
  mcq_questions: `${STORAGE_PREFIX}mcq_questions`,
  mcq_attempts: `${STORAGE_PREFIX}mcq_attempts`,
  past_paper_logs: `${STORAGE_PREFIX}past_paper_logs`,
  mistakes: `${STORAGE_PREFIX}mistakes`,
  resources: `${STORAGE_PREFIX}resources`,
  books_vault: `${STORAGE_PREFIX}books_vault`,
  books_page_index: `${STORAGE_PREFIX}books_page_index`,
  pinned_playlists: `${STORAGE_PREFIX}pinned_playlists`,
  app_settings: `${STORAGE_PREFIX}app_settings`,
} as const;

export const DEFAULT_HOME_CARD_ORDER: readonly HomeCardSectionId[] = [
  'countdown',
  'analytics',
  'todos',
] as const;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  topicMedium: 'en',
  hasSelectedMedium: false,
  examDate: DEFAULT_EXAM_DATE,
  ambientPreset: 'off',
  ambientVolume: 0.35,
  audioSource: 'ambient',
  spotifyAutoSync: false,
  spotifyMonochromeArt: true,
  cursorShip: false,
  homeCards: {
    countdown: true,
    workedHours: true,
    heatmap: true,
    todos: true,
  },
  homeCardOrder: [...DEFAULT_HOME_CARD_ORDER],
};

const VALID_SUBJECTS = new Set<SubjectId>(['biology', 'chemistry', 'physics']);
const VALID_MEDIUMS = new Set<TopicMedium>(['en', 'si']);
const VALID_AMBIENT = new Set<AmbientPresetId>(['off', 'rain', 'brown', 'hum']);
const VALID_AUDIO_SOURCES = new Set<AudioSourceMode>(['ambient', 'spotify']);
const VALID_STUDY_PRESETS = new Set<StudyPresetId>([
  'stopwatch',
  'pomo25',
  'pomo50',
  'mcq2h',
  'essay3h',
]);
const VALID_HOME_CARD_SECTIONS = new Set<HomeCardSectionId>(DEFAULT_HOME_CARD_ORDER);
const VALID_UNIT_STATUSES = new Set<UnitStatus>(['Weak', 'Rusty', 'Revising', 'Solid']);
const VALID_ERROR_TAGS = new Set<ErrorTag>([
  'Concept Gap',
  'Silly Mistake',
  'Time Pressure',
  'Calculation',
]);
const VALID_PAPER_TYPES = new Set<PaperLogType>([
  'Paper I (MCQ)',
  'Paper II (Essay / Structured)',
]);

export function sanitizeHomeCardOrder(raw: unknown): HomeCardSectionId[] {
  const out: HomeCardSectionId[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (
        typeof item === 'string' &&
        VALID_HOME_CARD_SECTIONS.has(item as HomeCardSectionId) &&
        !out.includes(item as HomeCardSectionId)
      ) {
        out.push(item as HomeCardSectionId);
      }
    }
  }
  for (const fallbackId of DEFAULT_HOME_CARD_ORDER) {
    if (!out.includes(fallbackId)) {
      out.push(fallbackId);
    }
  }
  return out;
}

export function reorderHomeCardSection(
  order: readonly HomeCardSectionId[],
  id: HomeCardSectionId,
  direction: 'up' | 'down',
): HomeCardSectionId[] {
  const normalized = sanitizeHomeCardOrder(order);
  const idx = normalized.indexOf(id);
  if (idx === -1) return normalized;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= normalized.length) return normalized;
  const next = [...normalized];
  const [moved] = next.splice(idx, 1);
  next.splice(targetIdx, 0, moved);
  return next;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asSubject(value: unknown): SubjectId | null {
  return typeof value === 'string' && VALID_SUBJECTS.has(value as SubjectId)
    ? (value as SubjectId)
    : null;
}

function asIsoString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim().length > 0 ? value : fallback;
}

function asDateKey(value: unknown, fallbackIso?: string): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  if (typeof fallbackIso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(fallbackIso)) {
    return fallbackIso.slice(0, 10);
  }
  return getColomboDateKey();
}

export function sanitizeAppSettings(raw: unknown): AppSettings {
  const rec = isRecord(raw) ? raw : {};
  const topicMedium: TopicMedium = VALID_MEDIUMS.has(rec.topicMedium as TopicMedium)
    ? (rec.topicMedium as TopicMedium)
    : DEFAULT_APP_SETTINGS.topicMedium;
  const hasSelectedMedium =
    typeof rec.hasSelectedMedium === 'boolean'
      ? rec.hasSelectedMedium
      : DEFAULT_APP_SETTINGS.hasSelectedMedium;
  const examDate =
    typeof rec.examDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.examDate)
      ? rec.examDate
      : DEFAULT_APP_SETTINGS.examDate;
  const ambientPreset: AmbientPresetId = VALID_AMBIENT.has(rec.ambientPreset as AmbientPresetId)
    ? (rec.ambientPreset as AmbientPresetId)
    : DEFAULT_APP_SETTINGS.ambientPreset;
  const rawVolume = Number(rec.ambientVolume);
  const ambientVolume = Number.isFinite(rawVolume)
    ? Math.min(1, Math.max(0, rawVolume))
    : DEFAULT_APP_SETTINGS.ambientVolume;
  const cursorShip =
    typeof rec.cursorShip === 'boolean' ? rec.cursorShip : DEFAULT_APP_SETTINGS.cursorShip;
  const audioSource: AudioSourceMode = VALID_AUDIO_SOURCES.has(rec.audioSource as AudioSourceMode)
    ? (rec.audioSource as AudioSourceMode)
    : DEFAULT_APP_SETTINGS.audioSource;
  const spotifyAutoSync =
    typeof rec.spotifyAutoSync === 'boolean'
      ? rec.spotifyAutoSync
      : DEFAULT_APP_SETTINGS.spotifyAutoSync;
  const spotifyMonochromeArt =
    typeof rec.spotifyMonochromeArt === 'boolean'
      ? rec.spotifyMonochromeArt
      : DEFAULT_APP_SETTINGS.spotifyMonochromeArt;

  const rawHomeCards = isRecord(rec.homeCards) ? rec.homeCards : {};
  const homeCards = {
    countdown:
      typeof rawHomeCards.countdown === 'boolean'
        ? rawHomeCards.countdown
        : DEFAULT_APP_SETTINGS.homeCards.countdown,
    workedHours:
      typeof rawHomeCards.workedHours === 'boolean'
        ? rawHomeCards.workedHours
        : DEFAULT_APP_SETTINGS.homeCards.workedHours,
    heatmap:
      typeof rawHomeCards.heatmap === 'boolean'
        ? rawHomeCards.heatmap
        : DEFAULT_APP_SETTINGS.homeCards.heatmap,
    todos:
      typeof rawHomeCards.todos === 'boolean'
        ? rawHomeCards.todos
        : DEFAULT_APP_SETTINGS.homeCards.todos,
  };
  const homeCardOrder = sanitizeHomeCardOrder(rec.homeCardOrder);

  return {
    topicMedium,
    hasSelectedMedium,
    examDate,
    ambientPreset,
    ambientVolume,
    audioSource,
    spotifyAutoSync,
    spotifyMonochromeArt,
    cursorShip,
    homeCards,
    homeCardOrder,
  };
}

function sanitizeStudySessions(raw: unknown): StudySession[] {
  if (!Array.isArray(raw)) return [];
  const nowIso = new Date().toISOString();
  const out: StudySession[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const subject = asSubject(item.subject);
    if (!subject) continue;
    const duration = Number(item.durationSeconds);
    const endedAt = asIsoString(item.endedAt, nowIso);
    const startedAt = asIsoString(item.startedAt, endedAt);
    const preset: StudyPresetId = VALID_STUDY_PRESETS.has(item.preset as StudyPresetId)
      ? (item.preset as StudyPresetId)
      : 'stopwatch';
    out.push({
      id: asIsoString(item.id, `sess-migrated-${i}`),
      subject,
      unitId: typeof item.unitId === 'string' && item.unitId ? item.unitId : null,
      preset,
      intention: typeof item.intention === 'string' ? item.intention : '',
      startedAt,
      endedAt,
      durationSeconds: Number.isFinite(duration) && duration >= 0 ? duration : 0,
      dateKey: asDateKey(item.dateKey, endedAt),
    });
  }
  return out;
}

function sanitizeTodos(raw: unknown): TodoItem[] {
  if (!Array.isArray(raw)) return [];
  const nowIso = new Date().toISOString();
  const out: TodoItem[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!text) continue;
    out.push({
      id: asIsoString(item.id, `todo-migrated-${i}`),
      text,
      completed: Boolean(item.completed),
      createdAt: asIsoString(item.createdAt, nowIso),
      completedAt: typeof item.completedAt === 'string' ? item.completedAt : null,
    });
  }
  return out;
}

function sanitizeUnitStatuses(raw: unknown): Record<string, UnitProgressRecord> {
  if (!isRecord(raw)) return {};
  const nowIso = new Date().toISOString();
  const out: Record<string, UnitProgressRecord> = {};
  for (const [unitId, value] of Object.entries(raw)) {
    if (!isRecord(value)) continue;
    const status: UnitStatus = VALID_UNIT_STATUSES.has(value.status as UnitStatus)
      ? (value.status as UnitStatus)
      : 'Revising';
    out[unitId] = {
      unitId: typeof value.unitId === 'string' && value.unitId ? value.unitId : unitId,
      status,
      notes: typeof value.notes === 'string' ? value.notes : '',
      updatedAt: asIsoString(value.updatedAt, nowIso),
    };
  }
  return out;
}

function sanitizeMcqQuestions(raw: unknown): McqQuestion[] {
  if (!Array.isArray(raw)) return [];
  const nowIso = new Date().toISOString();
  const out: McqQuestion[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const subject = asSubject(item.subject);
    if (!subject) continue;
    const stem = typeof item.stem === 'string' ? item.stem.trim() : '';
    if (!stem) continue;
    const rawOpts = Array.isArray(item.options) ? item.options : [];
    const options: [string, string, string, string, string] = [
      String(rawOpts[0] ?? ''),
      String(rawOpts[1] ?? ''),
      String(rawOpts[2] ?? ''),
      String(rawOpts[3] ?? ''),
      String(rawOpts[4] ?? ''),
    ];
    const correctNum = Number(item.correctOption);
    const correctOption: McqOptionNumber =
      correctNum >= 1 && correctNum <= 5 && Number.isInteger(correctNum)
        ? (correctNum as McqOptionNumber)
        : 1;
    const year = Number(item.year);
    const qNum = Number(item.questionNumber);

    let wiwarana: McqQuestion['wiwarana'] = undefined;
    if (isRecord(item.wiwarana) && typeof item.wiwarana.bookTitle === 'string') {
      wiwarana = {
        bookTitle: item.wiwarana.bookTitle,
        year: Number.isFinite(Number(item.wiwarana.year)) ? Number(item.wiwarana.year) : Number.isFinite(year) ? year : 2024,
        questionNumber: Number.isFinite(Number(item.wiwarana.questionNumber))
          ? Number(item.wiwarana.questionNumber)
          : Number.isFinite(qNum)
            ? qNum
            : i + 1,
        pageOffset: Math.max(1, Number(item.wiwarana.pageOffset) || 1),
        storageBucketPath:
          typeof item.wiwarana.storageBucketPath === 'string'
            ? item.wiwarana.storageBucketPath
            : undefined,
        notes: typeof item.wiwarana.notes === 'string' ? item.wiwarana.notes : undefined,
      };
    }

    out.push({
      id: asIsoString(item.id, `mcq-migrated-${i}`),
      subject,
      unitId: typeof item.unitId === 'string' ? item.unitId : '',
      year: Number.isFinite(year) ? year : 2024,
      questionNumber: Number.isFinite(qNum) ? qNum : i + 1,
      stem,
      options,
      correctOption,
      explanation: typeof item.explanation === 'string' ? item.explanation : undefined,
      wiwarana,
      createdAt: asIsoString(item.createdAt, nowIso),
    });
  }
  return out;
}

function sanitizeMcqAttempts(raw: unknown): McqAttempt[] {
  if (!Array.isArray(raw)) return [];
  const nowIso = new Date().toISOString();
  const out: McqAttempt[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const subject = asSubject(item.subject);
    if (!subject || typeof item.questionId !== 'string') continue;
    const sel = Number(item.selectedOption);
    const selectedOption: McqOptionNumber =
      sel >= 1 && sel <= 5 && Number.isInteger(sel) ? (sel as McqOptionNumber) : 1;
    const errorTag: ErrorTag | null = VALID_ERROR_TAGS.has(item.errorTag as ErrorTag)
      ? (item.errorTag as ErrorTag)
      : null;
    out.push({
      id: asIsoString(item.id, `att-migrated-${i}`),
      questionId: item.questionId,
      subject,
      unitId: typeof item.unitId === 'string' ? item.unitId : '',
      selectedOption,
      isCorrect: Boolean(item.isCorrect),
      flagged: Boolean(item.flagged),
      errorTag,
      attemptedAt: asIsoString(item.attemptedAt, nowIso),
    });
  }
  return out;
}

function sanitizePastPaperLogs(raw: unknown): PastPaperLog[] {
  if (!Array.isArray(raw)) return [];
  const nowIso = new Date().toISOString();
  const out: PastPaperLog[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const subject = asSubject(item.subject);
    if (!subject) continue;
    const createdAt = asIsoString(item.createdAt, nowIso);
    const year = Number(item.year);
    const score = Number(item.score);
    const maxScore = Number(item.maxScore);
    const paperType: PaperLogType = VALID_PAPER_TYPES.has(item.paperType as PaperLogType)
      ? (item.paperType as PaperLogType)
      : 'Paper I (MCQ)';
    out.push({
      id: asIsoString(item.id, `ppl-migrated-${i}`),
      subject,
      year: Number.isFinite(year) ? year : 2024,
      paperLabel: typeof item.paperLabel === 'string' && item.paperLabel.trim() ? item.paperLabel : undefined,
      paperType,
      score: Number.isFinite(score) && score >= 0 ? score : 0,
      maxScore: Number.isFinite(maxScore) && maxScore > 0 ? maxScore : paperType === 'Paper I (MCQ)' ? 50 : 100,
      notes: typeof item.notes === 'string' ? item.notes : '',
      dateKey: asDateKey(item.dateKey, createdAt),
      createdAt,
    });
  }
  return out;
}

function sanitizeMistakes(raw: unknown): MistakeEntry[] {
  if (!Array.isArray(raw)) return [];
  const nowIso = new Date().toISOString();
  const out: MistakeEntry[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const subject = asSubject(item.subject);
    if (!subject) continue;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!title) continue;
    const errorTag: ErrorTag | null = VALID_ERROR_TAGS.has(item.errorTag as ErrorTag)
      ? (item.errorTag as ErrorTag)
      : null;
    out.push({
      id: asIsoString(item.id, `mst-migrated-${i}`),
      subject,
      unitId: typeof item.unitId === 'string' && item.unitId ? item.unitId : null,
      title,
      details: typeof item.details === 'string' ? item.details : '',
      resourceUrl: typeof item.resourceUrl === 'string' ? item.resourceUrl : '',
      errorTag,
      reviewed: Boolean(item.reviewed),
      sourceQuestionId:
        typeof item.sourceQuestionId === 'string' ? item.sourceQuestionId : undefined,
      createdAt: asIsoString(item.createdAt, nowIso),
    });
  }
  return out;
}

function sanitizeResources(raw: unknown): ResourceLink[] {
  if (!Array.isArray(raw)) return [];
  const nowIso = new Date().toISOString();
  const out: ResourceLink[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const subject = asSubject(item.subject);
    if (!subject) continue;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const url = typeof item.url === 'string' ? item.url.trim() : '';
    if (!title || !url) continue;
    out.push({
      id: asIsoString(item.id, `res-migrated-${i}`),
      subject,
      unitId: typeof item.unitId === 'string' && item.unitId ? item.unitId : null,
      title,
      url,
      createdAt: asIsoString(item.createdAt, nowIso),
    });
  }
  return out;
}

function sanitizeBooksVault(raw: unknown): BookVaultEntry[] {
  if (!Array.isArray(raw)) return [];
  const nowIso = new Date().toISOString();
  const out: BookVaultEntry[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const subject = asSubject(item.subject);
    if (!subject) continue;
    const bookTitle = typeof item.bookTitle === 'string' ? item.bookTitle.trim() : '';
    if (!bookTitle) continue;
    const year = Number(item.year);
    const startPageOffset = Math.max(1, Number(item.startPageOffset) || 1);
    out.push({
      id: asIsoString(item.id, `book-migrated-${i}`),
      subject,
      year: Number.isFinite(year) ? year : 2024,
      bookTitle,
      startPageOffset,
      storageBucketPath:
        typeof item.storageBucketPath === 'string'
          ? item.storageBucketPath
          : `wiwarana/${subject}/${Number.isFinite(year) ? year : 2024}.pdf`,
      updatedAt: asIsoString(item.updatedAt, nowIso),
    });
  }
  return out;
}

function sanitizeBooksPageIndex(raw: unknown): BookPageIndexEntry[] {
  if (!Array.isArray(raw)) return [];
  const nowIso = new Date().toISOString();
  const out: BookPageIndexEntry[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const bookId = typeof item.bookId === 'string' ? item.bookId : '';
    if (!bookId) continue;
    const qNumber = Number(item.qNumber);
    const pageNumber = Number(item.pageNumber);
    if (!Number.isFinite(qNumber) || !Number.isFinite(pageNumber)) continue;
    out.push({
      id: asIsoString(item.id, `bpi-migrated-${i}`),
      bookId,
      qNumber,
      pageNumber: Math.max(1, pageNumber),
      notes: typeof item.notes === 'string' ? item.notes : undefined,
      updatedAt: asIsoString(item.updatedAt, nowIso),
    });
  }
  return out;
}

const SAFE_SPOTIFY_ID_RE = /^[A-Za-z0-9]{10,40}$/;

function sanitizePinnedPlaylists(raw: unknown): PinnedPlaylist[] {
  if (!Array.isArray(raw)) return [];
  const nowIso = new Date().toISOString();
  const out: PinnedPlaylist[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const playlistId = typeof item.playlistId === 'string' ? item.playlistId.trim() : '';
    if (!name || !SAFE_SPOTIFY_ID_RE.test(playlistId)) continue;
    if (seenIds.has(playlistId)) continue;
    seenIds.add(playlistId);
    out.push({
      id: asIsoString(item.id, `pl-migrated-${i}`),
      name: name.slice(0, 80),
      playlistId,
      createdAt: asIsoString(item.createdAt, nowIso),
    });
  }
  return out;
}

export function createEmptyStoreState(): LockInStoreState {
  return {
    study_sessions: [],
    todos: [],
    unit_statuses: {},
    mcq_questions: [],
    mcq_attempts: [],
    past_paper_logs: [],
    mistakes: [],
    resources: [],
    books_vault: [],
    books_page_index: [],
    pinned_playlists: [],
    app_settings: { ...DEFAULT_APP_SETTINGS },
  };
}

/**
 * Pure migration & hydration function: safely normalizes arbitrary or legacy Phase 1/2
 * parsed slices into a guaranteed valid Phase 3 LockInStoreState.
 */
export function hydrateStoreState(
  rawSlices: Partial<Record<keyof LockInStoreState, unknown>>,
): LockInStoreState {
  return {
    study_sessions: sanitizeStudySessions(rawSlices.study_sessions),
    todos: sanitizeTodos(rawSlices.todos),
    unit_statuses: sanitizeUnitStatuses(rawSlices.unit_statuses),
    mcq_questions: sanitizeMcqQuestions(rawSlices.mcq_questions),
    mcq_attempts: sanitizeMcqAttempts(rawSlices.mcq_attempts),
    past_paper_logs: sanitizePastPaperLogs(rawSlices.past_paper_logs),
    mistakes: sanitizeMistakes(rawSlices.mistakes),
    resources: sanitizeResources(rawSlices.resources),
    books_vault: sanitizeBooksVault(rawSlices.books_vault),
    books_page_index: sanitizeBooksPageIndex(rawSlices.books_page_index),
    pinned_playlists: sanitizePinnedPlaylists(rawSlices.pinned_playlists),
    app_settings: sanitizeAppSettings(rawSlices.app_settings),
  };
}

function safeReadRawJson(key: string): unknown {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return undefined;
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Quota or private browsing fallback
  }
}

export function loadStoreState(): LockInStoreState {
  return hydrateStoreState({
    study_sessions: safeReadRawJson(STORAGE_KEYS.study_sessions),
    todos: safeReadRawJson(STORAGE_KEYS.todos),
    unit_statuses: safeReadRawJson(STORAGE_KEYS.unit_statuses),
    mcq_questions: safeReadRawJson(STORAGE_KEYS.mcq_questions),
    mcq_attempts: safeReadRawJson(STORAGE_KEYS.mcq_attempts),
    past_paper_logs: safeReadRawJson(STORAGE_KEYS.past_paper_logs),
    mistakes: safeReadRawJson(STORAGE_KEYS.mistakes),
    resources: safeReadRawJson(STORAGE_KEYS.resources),
    books_vault: safeReadRawJson(STORAGE_KEYS.books_vault),
    books_page_index: safeReadRawJson(STORAGE_KEYS.books_page_index),
    pinned_playlists: safeReadRawJson(STORAGE_KEYS.pinned_playlists),
    app_settings: safeReadRawJson(STORAGE_KEYS.app_settings),
  });
}

export function clearAllStoreData(): void {
  if (typeof window === 'undefined') return;
  try {
    (Object.values(STORAGE_KEYS) as string[]).forEach((k) => {
      window.localStorage.removeItem(k);
    });
  } catch {
    // Ignore restricted storage environments
  }
}

export function saveStoreSlice<K extends keyof LockInStoreState>(
  key: K,
  value: LockInStoreState[K],
): void {
  safeWriteJson(STORAGE_KEYS[key], value);
}

export function saveFullStoreState(state: LockInStoreState): void {
  (Object.keys(STORAGE_KEYS) as (keyof LockInStoreState)[]).forEach((k) => {
    safeWriteJson(STORAGE_KEYS[k], state[k]);
  });
}

export function buildBackupPayload(state: LockInStoreState): LockInBackupPayload {
  return {
    version: 3,
    exportedAt: new Date().toISOString(),
    study_sessions: state.study_sessions,
    todos: state.todos,
    unit_statuses: state.unit_statuses,
    mcq_questions: state.mcq_questions,
    mcq_attempts: state.mcq_attempts,
    past_paper_logs: state.past_paper_logs,
    mistakes: state.mistakes,
    resources: state.resources,
    books_vault: state.books_vault,
    books_page_index: state.books_page_index,
    pinned_playlists: state.pinned_playlists,
    app_settings: state.app_settings,
  };
}

export function parseAndValidateBackupJson(
  jsonText: string,
): { valid: true; state: LockInStoreState } | { valid: false; error: string } {
  try {
    const parsed = JSON.parse(jsonText);
    const result = validateBackupPayload(parsed);
    if (!result.valid) return result;
    const p = result.payload;
    return {
      valid: true,
      state: hydrateStoreState({
        study_sessions: p.study_sessions,
        todos: p.todos,
        unit_statuses: p.unit_statuses,
        mcq_questions: p.mcq_questions,
        mcq_attempts: p.mcq_attempts,
        past_paper_logs: p.past_paper_logs,
        mistakes: p.mistakes,
        resources: p.resources,
        books_vault: p.books_vault,
        books_page_index: p.books_page_index,
        pinned_playlists: p.pinned_playlists,
        app_settings: p.app_settings,
      }),
    };
  } catch {
    return {
      valid: false,
      error: 'Invalid JSON file. Please choose a LockIn 27 backup JSON.',
    };
  }
}
