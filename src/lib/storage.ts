import type {
  AmbientPresetId,
  AppSettings,
  AudioSourceMode,
  ErrorTag,
  HomeCardSectionId,
  LockInBackupPayload,
  LockInStoreState,
  McqOptionNumber,
  MistakeEntry,
  PaperAttempt,
  PaperLogType,
  PastPaperLog,
  PinnedPlaylist,
  ResourceLink,
  StudyPresetId,
  StudySession,
  StudySessionSource,
  SubjectId,
  TodoItem,
  TopicMedium,
  UnitProgressRecord,
} from '../types/lockin';
import { normalizeUnitStatus } from '../data/syllabus';
import { DEFAULT_EXAM_DATE, getColomboDateKey } from './time';
import { sanitizeAnswersMap, validateBackupPayload } from './paperPacks';
import { sanitizeSubtopicProgress } from './syllabusProgress';

const STORAGE_PREFIX = 'lockin27:v1:';

export const STORAGE_KEYS = {
  study_sessions: `${STORAGE_PREFIX}study_sessions`,
  todos: `${STORAGE_PREFIX}todos`,
  unit_statuses: `${STORAGE_PREFIX}unit_statuses`,
  paper_attempts: `${STORAGE_PREFIX}paper_attempts`,
  past_paper_logs: `${STORAGE_PREFIX}past_paper_logs`,
  mistakes: `${STORAGE_PREFIX}mistakes`,
  resources: `${STORAGE_PREFIX}resources`,
  pinned_playlists: `${STORAGE_PREFIX}pinned_playlists`,
  app_settings: `${STORAGE_PREFIX}app_settings`,
} as const;

export const DEFAULT_HOME_CARD_ORDER: readonly HomeCardSectionId[] = [
  'weekPlanner',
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
  cursorShip: true,
  mcqInvertImages: true,
  homeCards: {
    countdown: true,
    weekPlanner: true,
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
const VALID_SESSION_SOURCES = new Set<StudySessionSource>(['study', 'mcq', 'manual']);
const VALID_HOME_CARD_SECTIONS = new Set<HomeCardSectionId>(DEFAULT_HOME_CARD_ORDER);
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
    if (fallbackId !== 'weekPlanner' && !out.includes(fallbackId)) {
      out.push(fallbackId);
    }
  }
  // Clean migration: if a previously saved order lacks 'weekPlanner', insert it right before 'analytics'
  // without resetting any other saved card positions.
  if (!out.includes('weekPlanner')) {
    const analyticsIdx = out.indexOf('analytics');
    if (analyticsIdx !== -1) {
      out.splice(analyticsIdx, 0, 'weekPlanner');
    } else {
      out.unshift('weekPlanner');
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
  // Exam date is permanently locked to August 3, 2027 (ignore any legacy saved value).
  const examDate = DEFAULT_EXAM_DATE;
  const ambientPreset: AmbientPresetId = VALID_AMBIENT.has(rec.ambientPreset as AmbientPresetId)
    ? (rec.ambientPreset as AmbientPresetId)
    : DEFAULT_APP_SETTINGS.ambientPreset;
  const rawVolume = Number(rec.ambientVolume);
  const ambientVolume = Number.isFinite(rawVolume)
    ? Math.min(1, Math.max(0, rawVolume))
    : DEFAULT_APP_SETTINGS.ambientVolume;
  // Spaceship cursor is permanently enabled on pointer devices (ignore legacy saved false).
  const cursorShip = true;
  const mcqInvertImages =
    typeof rec.mcqInvertImages === 'boolean'
      ? rec.mcqInvertImages
      : DEFAULT_APP_SETTINGS.mcqInvertImages;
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
    weekPlanner:
      typeof rawHomeCards.weekPlanner === 'boolean'
        ? rawHomeCards.weekPlanner
        : DEFAULT_APP_SETTINGS.homeCards.weekPlanner,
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
    mcqInvertImages,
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
    const source: StudySessionSource | undefined = VALID_SESSION_SOURCES.has(
      item.source as StudySessionSource,
    )
      ? (item.source as StudySessionSource)
      : undefined;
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
      ...(source ? { source } : {}),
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
    const hasSubtopicMap =
      value.subtopicProgress !== undefined &&
      isRecord(value.subtopicProgress);
    out[unitId] = {
      unitId: typeof value.unitId === 'string' && value.unitId ? value.unitId : unitId,
      status: normalizeUnitStatus(value.status),
      notes: typeof value.notes === 'string' ? value.notes : '',
      ...(hasSubtopicMap
        ? { subtopicProgress: sanitizeSubtopicProgress(value.subtopicProgress) }
        : {}),
      updatedAt: asIsoString(value.updatedAt, nowIso),
    };
  }
  return out;
}

function sanitizeIntList(raw: unknown, maxVal: number): number[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= maxVal),
    ),
  ).sort((a, b) => a - b);
}

function sanitizePaperAttempts(raw: unknown): PaperAttempt[] {
  if (!Array.isArray(raw)) return [];
  const nowIso = new Date().toISOString();
  const out: PaperAttempt[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const subject = asSubject(item.subject);
    const paperId = typeof item.paperId === 'string' ? item.paperId.trim() : '';
    if (!subject || !paperId) continue;
    const year = Number(item.year);
    const totalQuestions = Math.min(50, Math.max(1, Number(item.totalQuestions) || 50));
    const answers = sanitizeAnswersMap(item.answers, totalQuestions) ?? ({} as Record<string, McqOptionNumber>);
    const graded = Boolean(item.graded);
    const rawScore = Number(item.score);
    const rawMax = Number(item.maxScore);
    const rawAcc = Number(item.accuracyPercent);
    const durationSeconds = Math.max(0, Math.round(Number(item.durationSeconds) || 0));

    out.push({
      id: asIsoString(item.id, `pa-migrated-${i}`),
      paperId,
      subject,
      year: Number.isFinite(year) ? year : 2024,
      totalQuestions,
      answers,
      flaggedNumbers: sanitizeIntList(item.flaggedNumbers, totalQuestions),
      wrongNumbers: graded ? sanitizeIntList(item.wrongNumbers, totalQuestions) : [],
      score: graded && Number.isFinite(rawScore) ? Math.max(0, Math.round(rawScore)) : null,
      maxScore: graded && Number.isFinite(rawMax) && rawMax > 0 ? Math.round(rawMax) : null,
      accuracyPercent:
        graded && Number.isFinite(rawAcc) ? Math.min(100, Math.max(0, Math.round(rawAcc))) : null,
      graded,
      durationSeconds,
      completedAt: asIsoString(item.completedAt, nowIso),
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
      paperLabel:
        typeof item.paperLabel === 'string' && item.paperLabel.trim() ? item.paperLabel : undefined,
      paperType,
      score: Number.isFinite(score) && score >= 0 ? score : 0,
      maxScore:
        Number.isFinite(maxScore) && maxScore > 0
          ? maxScore
          : paperType === 'Paper I (MCQ)'
            ? 50
            : 100,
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
    paper_attempts: [],
    past_paper_logs: [],
    mistakes: [],
    resources: [],
    pinned_playlists: [],
    app_settings: { ...DEFAULT_APP_SETTINGS },
  };
}

/**
 * Pure migration & hydration function: safely normalizes arbitrary or legacy
 * parsed slices into a guaranteed valid LockInStoreState.
 */
export function hydrateStoreState(
  rawSlices: Partial<Record<keyof LockInStoreState, unknown>>,
): LockInStoreState {
  return {
    study_sessions: sanitizeStudySessions(rawSlices.study_sessions),
    todos: sanitizeTodos(rawSlices.todos),
    unit_statuses: sanitizeUnitStatuses(rawSlices.unit_statuses),
    paper_attempts: sanitizePaperAttempts(rawSlices.paper_attempts),
    past_paper_logs: sanitizePastPaperLogs(rawSlices.past_paper_logs),
    mistakes: sanitizeMistakes(rawSlices.mistakes),
    resources: sanitizeResources(rawSlices.resources),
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
    paper_attempts: safeReadRawJson(STORAGE_KEYS.paper_attempts),
    past_paper_logs: safeReadRawJson(STORAGE_KEYS.past_paper_logs),
    mistakes: safeReadRawJson(STORAGE_KEYS.mistakes),
    resources: safeReadRawJson(STORAGE_KEYS.resources),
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
    version: 4,
    exportedAt: new Date().toISOString(),
    study_sessions: state.study_sessions,
    todos: state.todos,
    unit_statuses: state.unit_statuses,
    paper_attempts: state.paper_attempts,
    past_paper_logs: state.past_paper_logs,
    mistakes: state.mistakes,
    resources: state.resources,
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
        paper_attempts: p.paper_attempts,
        past_paper_logs: p.past_paper_logs,
        mistakes: p.mistakes,
        resources: p.resources,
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
