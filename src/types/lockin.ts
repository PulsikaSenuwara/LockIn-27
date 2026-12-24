export type SubjectId = 'biology' | 'chemistry' | 'physics';

export type TopicMedium = 'en' | 'si';

export type UnitStatus = 'Weak' | 'Revising' | 'Rusty' | 'Solid';

export type StudyPresetId = 'stopwatch' | 'pomo25' | 'pomo50' | 'mcq2h' | 'essay3h';

export type AmbientPresetId = 'off' | 'rain' | 'brown' | 'hum';

export type AudioSourceMode = 'ambient' | 'spotify';

export type SpotifyTier = 'premium' | 'free' | 'disconnected';

export type SweepTint = 'monochrome' | 'blue';

export type BackgroundMode = 'fluid' | 'galaxy';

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

export interface SyllabusUnit {
  id: string;
  subject: SubjectId;
  order: number;
  title_si: string;
  title_en: string;
  defaultStatus: UnitStatus;
}

export interface UnitProgressRecord {
  unitId: string;
  status: UnitStatus;
  notes: string;
  updatedAt: string;
}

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
}

export interface TodoItem {
  id: string;
  text: string;
  completed: boolean;
  createdAt: string;
  completedAt: string | null;
}

export interface WiwaranaMeta {
  bookTitle: string;
  year: number;
  questionNumber: number;
  pageOffset: number;
  /** Prepared for Phase 4 private Supabase Storage signed PDF URLs */
  storageBucketPath?: string;
  notes?: string;
}

export interface McqQuestion {
  id: string;
  subject: SubjectId;
  unitId: string;
  year: number;
  questionNumber: number;
  stem: string;
  options: [string, string, string, string, string];
  correctOption: McqOptionNumber;
  explanation?: string;
  wiwarana?: WiwaranaMeta;
  createdAt: string;
}

export interface McqAttempt {
  id: string;
  questionId: string;
  subject: SubjectId;
  unitId: string;
  selectedOption: McqOptionNumber;
  isCorrect: boolean;
  flagged: boolean;
  errorTag: ErrorTag | null;
  attemptedAt: string;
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
  /** Present when auto-captured from an MCQ error tag inside PastPaperRunner */
  sourceQuestionId?: string;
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

export interface BookVaultEntry {
  id: string;
  subject: SubjectId;
  year: number;
  bookTitle: string;
  startPageOffset: number;
  /** Prepared for Phase 4 private Supabase Storage signed PDF URLs */
  storageBucketPath?: string;
  updatedAt: string;
}

export interface BookPageIndexEntry {
  id: string;
  bookId: string;
  qNumber: number;
  pageNumber: number;
  notes?: string;
  updatedAt: string;
}

export interface HomeCardsConfig {
  workedHours: boolean;
  heatmap: boolean;
  todos: boolean;
}

export interface AppSettings {
  topicMedium: TopicMedium;
  hasSelectedMedium: boolean;
  /** YYYY-MM-DD, defaults to 2027-08-09 */
  examDate: string;
  ambientPreset: AmbientPresetId;
  ambientVolume: number;
  /** Preferred Study Mode audio source */
  audioSource: AudioSourceMode;
  /** Spotify Premium only: auto-pause/resume Spotify with Study Mode timer */
  spotifyAutoSync: boolean;
  /** Render Spotify album art desaturated monochrome inside Study Mode pill */
  spotifyMonochromeArt: boolean;
  /** Full-screen sweepPage transition tint: defaults to monochrome */
  sweepTint: SweepTint;
  /** Ambient background mode: defaults to fluid monochrome shader */
  bgMode: BackgroundMode;
  /** Optional desktop-only monochrome wireframe cursor spaceship */
  cursorShip: boolean;
  /** Visibility toggles for Home Dashboard cards */
  homeCards: HomeCardsConfig;
}

export interface LockInBackupPayload {
  version: 1 | 2 | 3;
  exportedAt: string;
  study_sessions: StudySession[];
  todos: TodoItem[];
  unit_statuses: Record<string, UnitProgressRecord>;
  mcq_questions: McqQuestion[];
  mcq_attempts: McqAttempt[];
  past_paper_logs: PastPaperLog[];
  mistakes: MistakeEntry[];
  resources?: ResourceLink[];
  books_vault?: BookVaultEntry[];
  books_page_index?: BookPageIndexEntry[];
  pinned_playlists?: PinnedPlaylist[];
  app_settings: AppSettings;
}

export interface LockInStoreState {
  study_sessions: StudySession[];
  todos: TodoItem[];
  unit_statuses: Record<string, UnitProgressRecord>;
  mcq_questions: McqQuestion[];
  mcq_attempts: McqAttempt[];
  past_paper_logs: PastPaperLog[];
  mistakes: MistakeEntry[];
  resources: ResourceLink[];
  books_vault: BookVaultEntry[];
  books_page_index: BookPageIndexEntry[];
  pinned_playlists: PinnedPlaylist[];
  app_settings: AppSettings;
}
