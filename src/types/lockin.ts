export type SubjectId = 'biology' | 'chemistry' | 'physics';

export type TopicMedium = 'en' | 'si';

export type UnitStatus = 'Not Started' | 'Revising' | 'Covered';

export type StudyPresetId = 'stopwatch' | 'pomo25' | 'pomo50' | 'mcq2h' | 'essay3h';

export type AmbientPresetId = 'off' | 'rain' | 'brown' | 'hum';

export type AudioSourceMode = 'ambient' | 'spotify';

export type SpotifyTier = 'premium' | 'free' | 'disconnected';

export type ErrorTag = 'Concept Gap' | 'Silly Mistake' | 'Time Pressure' | 'Calculation';

export type McqOptionNumber = 1 | 2 | 3 | 4 | 5;

export interface PinnedPlaylist {
  id: string;
  name: string;
  /** Validated Spotify base62 playlist ID (e.g. 22-char ID) */
  playlistId: string;
  createdAt: string;
}

export interface SpotifyTokenRecord {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  scope?: string;
  tokenType: string;
}

export interface SpotifyProfile {
  id: string;
  displayName: string;
  product: 'premium' | 'free';
}

export interface SpotifyDevice {
  id: string;
  name: string;
  type: string;
  isActive: boolean;
  isRestricted: boolean;
  volumePercent: number | null;
}

export interface SpotifyPlaybackState {
  isPlaying: boolean;
  trackId: string | null;
  trackName: string;
  artistName: string;
  albumName: string;
  albumArtUrl: string | null;
  progressMs: number;
  durationMs: number;
  deviceId: string | null;
  deviceName: string | null;
  volumePercent: number | null;
}

export interface SyllabusSubtopic {
  id: string;
  order: number;
  title_si: string;
  title_en: string;
}

export interface SyllabusUnit {
  id: string;
  subject: SubjectId;
  order: number;
  /** Optional custom short code badge (e.g. 'P' for Physics Practicals); defaults to 2-digit padded order */
  codeLabel?: string;
  title_si: string;
  title_en: string;
  defaultStatus: UnitStatus;
  subtopics: readonly SyllabusSubtopic[];
}

export interface UnitProgressRecord {
  unitId: string;
  status: UnitStatus;
  notes: string;
  subtopicProgress?: Record<string, boolean>;
  updatedAt: string;
}

export type StudySessionSource = 'study' | 'mcq' | 'manual';

export interface StudySession {
  id: string;
  subject: SubjectId;
  unitId: string | null;
  preset: StudyPresetId;
  intention: string;
  durationSeconds: number;
  startedAt: string;
  endedAt: string;
  /** YYYY-MM-DD in Asia/Colombo (+05:30) */
  dateKey: string;
  /** Session origin: Study Mode, MCQ Mode, or Manual entry (optional for legacy rows) */
  source?: StudySessionSource;
}

export interface TodoItem {
  id: string;
  text: string;
  completed: boolean;
  createdAt: string;
  completedAt: string | null;
}

export type McqSessionMode = 'practice' | 'exam';

/** Official answer key value for a question: option 1..5 or 'ALL' (official full credit). */
export type McqAnswerKeyValue = McqOptionNumber | 'ALL';

/**
 * Metadata for an admin-uploaded image-pack Past Paper stored in private Supabase Storage (`paper-packs`).
 * Wiwarana fields are strictly Physics-only (`subject === 'physics'`).
 */
export interface PaperPack {
  /** Deterministic pack ID, e.g. "physics-2024" */
  id: string;
  subject: SubjectId;
  year: number;
  totalQuestions: number;
  /** Ordered storage paths for questions 1..totalQuestions (e.g. "physics/2024/questions/q01.webp") */
  questionPaths: string[];
  /** Physics-only map of 1-based question number string ("1".."50") -> storage path ("physics/2024/wiwarana/w01.webp"). Always empty `{}` for Biology & Chemistry. */
  wiwaranaPaths: Record<string, string>;
  /** Optional answer key map: 1-based question number string ("1".."50") -> option 1..5 or 'ALL' */
  answers: Record<string, McqAnswerKeyValue> | null;
  hasAnswers: boolean;
  /** Strictly Physics-only flag (always false for biology and chemistry) */
  hasWiwarana: boolean;
  /** Storage folder prefix inside `paper-packs` bucket (e.g. "physics/2024") */
  storagePrefix: string;
  uploadedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Completed Past Paper MCQ attempt (no unit_id classification).
 */
export interface PaperAttempt {
  id: string;
  paperId: string;
  subject: SubjectId;
  year: number;
  totalQuestions: number;
  /** User answers map: 1-based question number ("1".."50") -> 1..5 */
  answers: Record<string, McqOptionNumber>;
  /** Sorted 1-based flagged question numbers */
  flaggedNumbers: number[];
  /** Sorted 1-based wrong question numbers (empty when ungraded) */
  wrongNumbers: number[];
  score: number | null;
  maxScore: number | null;
  accuracyPercent: number | null;
  graded: boolean;
  durationSeconds: number;
  completedAt: string;
}

export type PaperLogType = 'Paper I (MCQ)' | 'Paper II (Essay / Structured)' | 'Paper II (Essay)';

export interface PastPaperLog {
  id: string;
  subject: SubjectId;
  year: number;
  paperLabel?: string;
  paperType: PaperLogType;
  score: number;
  maxScore: number;
  notes: string;
  dateKey: string;
  createdAt: string;
}

export interface MistakeEntry {
  id: string;
  subject: SubjectId;
  unitId: string | null;
  title: string;
  details: string;
  resourceUrl: string;
  errorTag: ErrorTag | null;
  reviewed?: boolean;
  createdAt: string;
}

export interface ResourceLink {
  id: string;
  subject: SubjectId;
  unitId: string | null;
  title: string;
  url: string;
  createdAt: string;
}

export type HomeCardSectionId = 'weekPlanner' | 'analytics' | 'todos';

export interface HomeCardsConfig {
  countdown: boolean;
  weekPlanner: boolean;
  workedHours: boolean;
  heatmap: boolean;
  todos: boolean;
}

export interface AppSettings {
  topicMedium: TopicMedium;
  hasSelectedMedium: boolean;
  /** YYYY-MM-DD, permanently locked to 2027-08-03 (August 3, 2027) */
  examDate: string;
  ambientPreset: AmbientPresetId;
  ambientVolume: number;
  /** Preferred Study Mode audio source */
  audioSource: AudioSourceMode;
  /** Spotify Premium only: auto-pause/resume Spotify with Study Mode timer */
  spotifyAutoSync: boolean;
  /** Render Spotify album art desaturated monochrome inside Study Mode pill */
  spotifyMonochromeArt: boolean;
  /** Optional desktop-only monochrome wireframe cursor spaceship */
  cursorShip: boolean;
  /** Dark-Mode Invert CSS filter on Past Paper question & Physics Wiwarana images */
  mcqInvertImages: boolean;
  /** Visibility toggles for Home Dashboard cards */
  homeCards: HomeCardsConfig;
  /** Custom display order for reorderable Home Dashboard sections below pinned Countdown & Subjects */
  homeCardOrder: HomeCardSectionId[];
}

export interface LockInBackupPayload {
  version: 1 | 2 | 3 | 4;
  exportedAt: string;
  study_sessions: StudySession[];
  todos: TodoItem[];
  unit_statuses: Record<string, UnitProgressRecord>;
  paper_attempts?: PaperAttempt[];
  past_paper_logs: PastPaperLog[];
  mistakes: MistakeEntry[];
  resources?: ResourceLink[];
  pinned_playlists?: PinnedPlaylist[];
  app_settings: AppSettings;
}

export interface LockInStoreState {
  study_sessions: StudySession[];
  todos: TodoItem[];
  unit_statuses: Record<string, UnitProgressRecord>;
  paper_attempts: PaperAttempt[];
  past_paper_logs: PastPaperLog[];
  mistakes: MistakeEntry[];
  resources: ResourceLink[];
  pinned_playlists: PinnedPlaylist[];
  app_settings: AppSettings;
}

// ============================================================================
// Week Planner (Supabase: public.weekly_plans & public.weekly_plan_targets)
// ============================================================================

export type WeeklyPlanBlockType = 'study' | 'paper' | 'class' | 'task';

export type WeeklyPlanSubject = 'bio' | 'chem' | 'phys' | 'general';

export interface WeeklyPlanBlock {
  id: string;
  userId: string;
  /** YYYY-MM-DD of Monday (Asia/Colombo) */
  weekStart: string;
  /** 0 = Monday .. 6 = Sunday */
  dayOfWeek: number;
  /** Optional 24h HH:MM start time; null for unscheduled blocks */
  startTime: string | null;
  durationMinutes: number;
  title: string;
  blockType: WeeklyPlanBlockType;
  subject: WeeklyPlanSubject;
  completed: boolean;
  isRecurring: boolean;
  sortOrder: number;
  /** Optional linked syllabus unit or subtopic ID */
  linkedUnitId: string | null;
  /** Optional linked past paper pack ID (e.g. "physics-2024") */
  linkedPaperId: string | null;
  notes: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface WeeklyPlanTargets {
  bioHours: number;
  chemHours: number;
  physHours: number;
}
