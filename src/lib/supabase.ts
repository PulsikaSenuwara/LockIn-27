import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AppSettings,
  BookPageIndexEntry,
  BookVaultEntry,
  LockInStoreState,
  McqAttempt,
  McqQuestion,
  MistakeEntry,
  PastPaperLog,
  PinnedPlaylist,
  ResourceLink,
  StudySession,
  SubjectId,
  TodoItem,
  UnitProgressRecord,
} from '../types/lockin';
import { hydrateStoreState, sanitizeHomeCardOrder } from './storage';

export const WIWARANA_STORAGE_BUCKET = 'wiwarana-pdfs';

export interface WidgetTokenSummary {
  id: string;
  label: string;
  createdAt: string;
  revokedAt: string | null;
}

interface SupabaseEnv {
  url: string;
  anonKey: string;
}

export function getSupabaseEnv(): SupabaseEnv {
  try {
    const env = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    const url = typeof env?.VITE_SUPABASE_URL === 'string' ? env.VITE_SUPABASE_URL.trim() : '';
    const anonKey =
      typeof env?.VITE_SUPABASE_ANON_KEY === 'string' ? env.VITE_SUPABASE_ANON_KEY.trim() : '';
    return { url, anonKey };
  } catch {
    return { url: '', anonKey: '' };
  }
}

export function isSupabaseConfigured(): boolean {
  const { url, anonKey } = getSupabaseEnv();
  return Boolean(url && anonKey && /^https?:\/\//i.test(url));
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient) {
    const { url, anonKey } = getSupabaseEnv();
    cachedClient = createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}

// ============================================================================
// Pure Helpers (Unit-Testable)
// ============================================================================

export function isSafeStoragePath(path: string): boolean {
  const trimmed = path.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('..') || trimmed.includes('\\')) {
    return false;
  }
  return /^[A-Za-z0-9/_.-]+\.pdf$/i.test(trimmed);
}

export function buildWiwaranaStoragePath(subject: SubjectId, year: number, title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const safeYear = Number.isFinite(year) ? Math.min(2035, Math.max(2000, Math.round(year))) : 2024;
  return `${subject}/${safeYear}/${slug || 'wiwarana'}.pdf`;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateRandomWidgetToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const encoded = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `li27_${encoded}`;
}

function mergeById<T extends { id: string }>(localItems: T[], remoteItems: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of remoteItems) {
    map.set(item.id, item);
  }
  for (const item of localItems) {
    if (!map.has(item.id)) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

/**
 * Pure merge helper used when signing into Supabase on a device that already has
 * local-first progress in localStorage. Preserves both cloud and local records without loss.
 */
export function mergeLocalAndRemoteStore(
  local: LockInStoreState,
  remote: Partial<LockInStoreState>,
): LockInStoreState {
  const mergedUnitStatuses: Record<string, UnitProgressRecord> = {
    ...(remote.unit_statuses ?? {}),
  };
  for (const [unitId, localRec] of Object.entries(local.unit_statuses)) {
    const remoteRec = mergedUnitStatuses[unitId];
    if (!remoteRec || localRec.updatedAt > remoteRec.updatedAt) {
      mergedUnitStatuses[unitId] = localRec;
    }
  }

  const remoteSettings = remote.app_settings;
  const mergedSettings: AppSettings = remoteSettings
    ? {
        ...local.app_settings,
        ...remoteSettings,
      }
    : { ...local.app_settings };

  const mergedPlaylistsMap = new Map<string, PinnedPlaylist>();
  for (const pl of remote.pinned_playlists ?? []) {
    mergedPlaylistsMap.set(pl.playlistId, pl);
  }
  for (const pl of local.pinned_playlists) {
    if (!mergedPlaylistsMap.has(pl.playlistId)) {
      mergedPlaylistsMap.set(pl.playlistId, pl);
    }
  }

  return hydrateStoreState({
    study_sessions: mergeById(local.study_sessions, remote.study_sessions ?? []),
    todos: mergeById(local.todos, remote.todos ?? []),
    unit_statuses: mergedUnitStatuses,
    mcq_questions: mergeById(local.mcq_questions, remote.mcq_questions ?? []),
    mcq_attempts: mergeById(local.mcq_attempts, remote.mcq_attempts ?? []),
    past_paper_logs: mergeById(local.past_paper_logs, remote.past_paper_logs ?? []),
    mistakes: mergeById(local.mistakes, remote.mistakes ?? []),
    resources: mergeById(local.resources, remote.resources ?? []),
    books_vault: mergeById(local.books_vault, remote.books_vault ?? []),
    books_page_index: mergeById(local.books_page_index, remote.books_page_index ?? []),
    pinned_playlists: Array.from(mergedPlaylistsMap.values()),
    app_settings: mergedSettings,
  });
}

export interface RemoteAppSettingsRow {
  topic_medium?: unknown;
  exam_date?: unknown;
  bg_mode?: unknown;
  sweep_tint?: unknown;
  cursor_ship?: unknown;
  home_cards?: unknown;
  home_card_order?: unknown;
  pinned_playlists?: unknown;
  spotify_auto_sync?: unknown;
  spotify_refresh_token?: unknown;
}

export function extractRemoteSpotifyRefreshToken(
  sRow: RemoteAppSettingsRow | null | undefined,
): string | null {
  if (!sRow || typeof sRow !== 'object') return null;
  const raw = sRow.spotify_refresh_token;
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : null;
}

/**
 * Pure mapper converting a Supabase `app_settings` row into partial local AppSettings.
 * Preserves remote `topic_medium`, `home_cards`, `home_card_order`, and `spotify_auto_sync` across devices.
 */
export function extractRemoteAppSettings(
  sRow: RemoteAppSettingsRow | null | undefined,
  fallback: AppSettings,
): Partial<AppSettings> | undefined {
  if (!sRow || typeof sRow !== 'object') return undefined;

  const hasRemoteMedium = sRow.topic_medium === 'en' || sRow.topic_medium === 'si';
  const rawHomeCards =
    sRow.home_cards && typeof sRow.home_cards === 'object' && !Array.isArray(sRow.home_cards)
      ? (sRow.home_cards as Record<string, unknown>)
      : null;

  const homeCards = rawHomeCards
    ? {
        countdown:
          typeof rawHomeCards.countdown === 'boolean'
            ? rawHomeCards.countdown
            : fallback.homeCards.countdown,
        workedHours:
          typeof rawHomeCards.workedHours === 'boolean'
            ? rawHomeCards.workedHours
            : fallback.homeCards.workedHours,
        heatmap:
          typeof rawHomeCards.heatmap === 'boolean'
            ? rawHomeCards.heatmap
            : fallback.homeCards.heatmap,
        todos:
          typeof rawHomeCards.todos === 'boolean'
            ? rawHomeCards.todos
            : fallback.homeCards.todos,
      }
    : fallback.homeCards;

  const homeCardOrder = Array.isArray(sRow.home_card_order)
    ? sanitizeHomeCardOrder(sRow.home_card_order)
    : fallback.homeCardOrder;

  return {
    topicMedium: hasRemoteMedium
      ? (sRow.topic_medium as AppSettings['topicMedium'])
      : fallback.topicMedium,
    hasSelectedMedium: hasRemoteMedium || fallback.hasSelectedMedium,
    examDate:
      typeof sRow.exam_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sRow.exam_date)
        ? sRow.exam_date
        : fallback.examDate,
    cursorShip:
      typeof sRow.cursor_ship === 'boolean' ? sRow.cursor_ship : fallback.cursorShip,
    homeCards,
    homeCardOrder,
    spotifyAutoSync:
      typeof sRow.spotify_auto_sync === 'boolean'
        ? sRow.spotify_auto_sync
        : fallback.spotifyAutoSync,
  };
}

export function buildAppSettingsUpsertPayload(
  userId: string,
  settings: AppSettings,
  pinnedPlaylists: PinnedPlaylist[],
  includeExtendedColumns = true,
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    user_id: userId,
    topic_medium: settings.hasSelectedMedium ? settings.topicMedium : null,
    exam_date: settings.examDate,
    bg_mode: 'galaxy',
    sweep_tint: 'monochrome',
    cursor_ship: settings.cursorShip,
    pinned_playlists: pinnedPlaylists,
    updated_at: new Date().toISOString(),
  };
  if (includeExtendedColumns) {
    base.home_cards = settings.homeCards;
    base.home_card_order = sanitizeHomeCardOrder(settings.homeCardOrder);
    base.spotify_auto_sync = settings.spotifyAutoSync;
  }
  return base;
}

/**
 * Immediately upserts `app_settings` (including `topic_medium`, `home_cards`,
 * `home_card_order`, `pinned_playlists`, and `spotify_auto_sync`) for `userId`.
 * Automatically falls back to core columns if an existing Supabase instance has not
 * yet applied the optional extended column ALTER TABLE migrations.
 */
export async function upsertAppSettingsToSupabase(
  userId: string,
  settings: AppSettings,
  pinnedPlaylists: PinnedPlaylist[],
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !userId) return false;

  try {
    const fullPayload = buildAppSettingsUpsertPayload(userId, settings, pinnedPlaylists, true);
    const { error } = await client
      .from('app_settings')
      .upsert(fullPayload, { onConflict: 'user_id' });

    if (!error) return true;

    const errText = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase();
    const isMissingColumn =
      errText.includes('pgrst204') ||
      errText.includes('42703') ||
      errText.includes('home_cards') ||
      errText.includes('home_card_order') ||
      errText.includes('spotify_auto_sync') ||
      errText.includes('column');

    if (isMissingColumn) {
      const corePayload = buildAppSettingsUpsertPayload(userId, settings, pinnedPlaylists, false);
      const retry = await client
        .from('app_settings')
        .upsert(corePayload, { onConflict: 'user_id' });
      return !retry.error;
    }

    return false;
  } catch {
    return false;
  }
}

/**
 * Saves or explicitly clears `app_settings.spotify_refresh_token` for the authenticated user
 * (protected by RLS `auth.uid() = user_id`).
 * - Pass a non-empty string when Spotify OAuth PKCE returns or rotates a refresh token.
 * - Pass `null` ONLY when the user explicitly clicks "Disconnect" in Settings -> Audio & Spotify.
 * - Never called on normal Sign Out.
 */
export async function saveCloudSpotifyRefreshToken(
  userId: string,
  refreshToken: string | null,
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !userId) return false;

  const cleanValue =
    typeof refreshToken === 'string' && refreshToken.trim().length > 0
      ? refreshToken.trim()
      : null;

  try {
    const nowIso = new Date().toISOString();
    const { data, error } = await client
      .from('app_settings')
      .update({
        spotify_refresh_token: cleanValue,
        updated_at: nowIso,
      })
      .eq('user_id', userId)
      .select('user_id')
      .maybeSingle();

    if (error) return false;
    if (data?.user_id) return true;

    const { error: upsertError } = await client.from('app_settings').upsert(
      {
        user_id: userId,
        spotify_refresh_token: cleanValue,
        updated_at: nowIso,
      },
      { onConflict: 'user_id' },
    );
    return !upsertError;
  } catch {
    return false;
  }
}

// ============================================================================
// Admin Check & Cloud Sync
// ============================================================================

export async function checkIsAppAdmin(userId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !userId) return false;
  try {
    const { data, error } = await client
      .from('app_admins')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) return false;
    return Boolean(data?.user_id);
  } catch {
    return false;
  }
}

export async function syncAndMigrateStoreWithSupabase(
  userId: string,
  localState: LockInStoreState,
): Promise<{
  state: LockInStoreState;
  hasRemoteSettings: boolean;
  spotifyRefreshToken: string | null;
} | null> {
  const client = getSupabaseClient();
  if (!client || !userId) return null;

  try {
    const [
      sessionsRes,
      todosRes,
      unitsRes,
      attemptsRes,
      logsRes,
      mistakesRes,
      resourcesRes,
      settingsRes,
      questionsRes,
      booksRes,
      pageIndexRes,
    ] = await Promise.all([
      client.from('study_sessions').select('*').eq('user_id', userId),
      client.from('todos').select('*').eq('user_id', userId),
      client.from('unit_statuses').select('*').eq('user_id', userId),
      client.from('mcq_attempts').select('*').eq('user_id', userId),
      client.from('past_paper_logs').select('*').eq('user_id', userId),
      client.from('mistakes').select('*').eq('user_id', userId),
      client.from('resources').select('*').eq('user_id', userId),
      client.from('app_settings').select('*').eq('user_id', userId).maybeSingle(),
      client.from('mcq_questions').select('*'),
      client.from('books_vault').select('*'),
      client.from('books_page_index').select('*'),
    ]);

    const remoteSessions: StudySession[] = (sessionsRes.data ?? []).map((r) => ({
      id: String(r.id),
      subject: r.subject,
      unitId: r.unit_id ?? null,
      preset: r.preset ?? 'stopwatch',
      intention: r.intention ?? '',
      durationSeconds: Number(r.duration_seconds) || 0,
      startedAt: r.started_at,
      endedAt: r.ended_at,
      dateKey: r.date_key,
    }));

    const remoteTodos: TodoItem[] = (todosRes.data ?? []).map((r) => ({
      id: String(r.id),
      text: String(r.text ?? ''),
      completed: Boolean(r.completed),
      createdAt: r.created_at,
      completedAt: r.completed_at ?? null,
    }));

    const remoteUnits: Record<string, UnitProgressRecord> = {};
    for (const r of unitsRes.data ?? []) {
      const uid = String(r.unit_id);
      remoteUnits[uid] = {
        unitId: uid,
        status: r.status,
        notes: r.notes ?? '',
        updatedAt: r.updated_at,
      };
    }

    const remoteAttempts: McqAttempt[] = (attemptsRes.data ?? []).map((r) => ({
      id: String(r.id),
      questionId: String(r.question_id),
      subject: r.subject,
      unitId: String(r.unit_id ?? ''),
      selectedOption: Number(r.selected_option) as McqAttempt['selectedOption'],
      isCorrect: Boolean(r.is_correct),
      flagged: Boolean(r.flagged),
      errorTag: r.error_tag ?? null,
      attemptedAt: r.attempted_at,
    }));

    const remoteLogs: PastPaperLog[] = (logsRes.data ?? []).map((r) => ({
      id: String(r.id),
      subject: r.subject,
      year: Number(r.year),
      paperLabel: r.paper_label ?? undefined,
      paperType: r.paper_type,
      score: Number(r.score) || 0,
      maxScore: Number(r.max_score) || 50,
      notes: r.notes ?? '',
      dateKey: r.date_key,
      createdAt: r.created_at,
    }));

    const remoteMistakes: MistakeEntry[] = (mistakesRes.data ?? []).map((r) => ({
      id: String(r.id),
      subject: r.subject,
      unitId: r.unit_id ?? null,
      title: String(r.title ?? ''),
      details: r.details ?? '',
      resourceUrl: r.resource_url ?? '',
      errorTag: r.error_tag ?? null,
      reviewed: Boolean(r.reviewed),
      sourceQuestionId: r.source_question_id ?? undefined,
      createdAt: r.created_at,
    }));

    const remoteResources: ResourceLink[] = (resourcesRes.data ?? []).map((r) => ({
      id: String(r.id),
      subject: r.subject,
      unitId: r.unit_id ?? null,
      title: String(r.title ?? ''),
      url: String(r.url ?? ''),
      createdAt: r.created_at,
    }));

    const remoteQuestions: McqQuestion[] = (questionsRes.data ?? []).map((r) => ({
      id: String(r.id),
      subject: r.subject,
      unitId: String(r.unit_id ?? ''),
      year: Number(r.year),
      questionNumber: Number(r.question_number),
      stem: String(r.stem ?? ''),
      options: (Array.isArray(r.options) ? r.options : ['', '', '', '', '']) as McqQuestion['options'],
      correctOption: Number(r.correct_option) as McqQuestion['correctOption'],
      explanation: r.explanation ?? undefined,
      wiwarana: r.wiwarana ?? undefined,
      createdAt: r.created_at,
    }));

    const remoteBooks: BookVaultEntry[] = (booksRes.data ?? []).map((r) => ({
      id: String(r.id),
      subject: r.subject,
      year: Number(r.year ?? 2024),
      bookTitle: String(r.title ?? ''),
      startPageOffset: Number(r.start_page_offset ?? 1),
      storageBucketPath: r.storage_path ?? undefined,
      updatedAt: r.created_at ?? new Date().toISOString(),
    }));

    const remotePageIndex: BookPageIndexEntry[] = [];
    for (const row of pageIndexRes.data ?? []) {
      const overrides =
        row.q_overrides && typeof row.q_overrides === 'object'
          ? (row.q_overrides as Record<string, { pageNumber?: number; notes?: string } | number>)
          : {};
      for (const [qKey, val] of Object.entries(overrides)) {
        const qNum = Number(qKey);
        if (!Number.isFinite(qNum)) continue;
        const pageNumber = typeof val === 'number' ? val : Number(val?.pageNumber ?? 1);
        const notes = typeof val === 'object' && val ? val.notes : undefined;
        remotePageIndex.push({
          id: `bpi-${row.book_id}-q${qNum}`,
          bookId: String(row.book_id),
          qNumber: qNum,
          pageNumber: Math.max(1, pageNumber),
          notes,
          updatedAt: row.updated_at ?? new Date().toISOString(),
        });
      }
    }

    const sRow = settingsRes.data as RemoteAppSettingsRow | null;
    const hasRemoteSettings = Boolean(sRow);
    const remoteSettings = extractRemoteAppSettings(sRow, localState.app_settings);
    const spotifyRefreshToken = extractRemoteSpotifyRefreshToken(sRow);

    const remotePlaylists: PinnedPlaylist[] = Array.isArray(sRow?.pinned_playlists)
      ? (sRow.pinned_playlists as PinnedPlaylist[])
      : [];

    const merged = mergeLocalAndRemoteStore(localState, {
      study_sessions: remoteSessions,
      todos: remoteTodos,
      unit_statuses: remoteUnits,
      mcq_questions: remoteQuestions,
      mcq_attempts: remoteAttempts,
      past_paper_logs: remoteLogs,
      mistakes: remoteMistakes,
      resources: remoteResources,
      books_vault: remoteBooks,
      books_page_index: remotePageIndex,
      pinned_playlists: remotePlaylists,
      app_settings: remoteSettings
        ? { ...localState.app_settings, ...remoteSettings }
        : undefined,
    });

    // Migrate local-only private progress up to Supabase without overwriting existing cloud data
    await pushPrivateStoreToSupabase(userId, merged);

    return { state: merged, hasRemoteSettings, spotifyRefreshToken };
  } catch {
    return null;
  }
}

export async function pushPrivateStoreToSupabase(
  userId: string,
  state: LockInStoreState,
): Promise<void> {
  const client = getSupabaseClient();
  if (!client || !userId) return;

  try {
    const tasks: PromiseLike<unknown>[] = [];

    tasks.push(
      upsertAppSettingsToSupabase(userId, state.app_settings, state.pinned_playlists),
    );

    if (state.study_sessions.length > 0) {
      tasks.push(
        client.from('study_sessions').upsert(
          state.study_sessions.map((s) => ({
            id: s.id,
            user_id: userId,
            subject: s.subject,
            unit_id: s.unitId,
            preset: s.preset,
            intention: s.intention,
            duration_seconds: s.durationSeconds,
            started_at: s.startedAt,
            ended_at: s.endedAt,
            date_key: s.dateKey,
          })),
          { onConflict: 'id' },
        ),
      );
    }

    if (state.todos.length > 0) {
      tasks.push(
        client.from('todos').upsert(
          state.todos.map((t) => ({
            id: t.id,
            user_id: userId,
            text: t.text,
            completed: t.completed,
            created_at: t.createdAt,
            completed_at: t.completedAt,
          })),
          { onConflict: 'id' },
        ),
      );
    }

    const unitRows = Object.values(state.unit_statuses);
    if (unitRows.length > 0) {
      tasks.push(
        client.from('unit_statuses').upsert(
          unitRows.map((u) => ({
            user_id: userId,
            unit_id: u.unitId,
            status: u.status,
            notes: u.notes,
            updated_at: u.updatedAt,
          })),
          { onConflict: 'user_id,unit_id' },
        ),
      );
    }

    if (state.mcq_attempts.length > 0) {
      tasks.push(
        client.from('mcq_attempts').upsert(
          state.mcq_attempts.map((a) => ({
            id: a.id,
            user_id: userId,
            question_id: a.questionId,
            subject: a.subject,
            unit_id: a.unitId,
            selected_option: a.selectedOption,
            is_correct: a.isCorrect,
            flagged: a.flagged,
            error_tag: a.errorTag,
            attempted_at: a.attemptedAt,
          })),
          { onConflict: 'id' },
        ),
      );
    }

    if (state.past_paper_logs.length > 0) {
      tasks.push(
        client.from('past_paper_logs').upsert(
          state.past_paper_logs.map((l) => ({
            id: l.id,
            user_id: userId,
            subject: l.subject,
            year: l.year,
            paper_label: l.paperLabel ?? null,
            paper_type: l.paperType,
            score: l.score,
            max_score: l.maxScore,
            notes: l.notes,
            date_key: l.dateKey,
            created_at: l.createdAt,
          })),
          { onConflict: 'id' },
        ),
      );
    }

    if (state.mistakes.length > 0) {
      tasks.push(
        client.from('mistakes').upsert(
          state.mistakes.map((m) => ({
            id: m.id,
            user_id: userId,
            subject: m.subject,
            unit_id: m.unitId,
            title: m.title,
            details: m.details,
            resource_url: m.resourceUrl,
            error_tag: m.errorTag,
            reviewed: Boolean(m.reviewed),
            source_question_id: m.sourceQuestionId ?? null,
            created_at: m.createdAt,
          })),
          { onConflict: 'id' },
        ),
      );
    }

    if (state.resources.length > 0) {
      tasks.push(
        client.from('resources').upsert(
          state.resources.map((r) => ({
            id: r.id,
            user_id: userId,
            subject: r.subject,
            unit_id: r.unitId,
            title: r.title,
            url: r.url,
            created_at: r.createdAt,
          })),
          { onConflict: 'id' },
        ),
      );
    }

    await Promise.allSettled(tasks);
  } catch {
    // Non-blocking background sync — localStorage remains authoritative offline
  }
}

export async function deleteRemoteRow(table: string, id: string): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.from(table).delete().eq('id', id);
  } catch {
    // Ignore transient offline delete errors
  }
}

// ============================================================================
// Private Wiwarana Storage (wiwarana-pdfs) — Signed URLs & Admin Upload
// ============================================================================

export async function createWiwaranaSignedUrl(
  storagePath: string,
): Promise<{ url: string } | { error: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { error: 'Supabase is not configured in this environment.' };
  }
  const cleanPath = storagePath.replace(/^wiwarana\//, '').trim();
  if (!isSafeStoragePath(cleanPath)) {
    return { error: 'Invalid Wiwarana PDF storage path.' };
  }
  try {
    const { data, error } = await client.storage
      .from(WIWARANA_STORAGE_BUCKET)
      .createSignedUrl(cleanPath, 3600);
    if (error || !data?.signedUrl) {
      return { error: error?.message || 'PDF not uploaded to private Wiwarana vault yet.' };
    }
    return { url: data.signedUrl };
  } catch {
    return { error: 'Unable to load signed PDF URL.' };
  }
}

export async function uploadAdminWiwaranaPdf(params: {
  file: File;
  subject: SubjectId;
  year: number;
  bookTitle: string;
  authorNote?: string;
  startPageOffset: number;
}): Promise<{ storagePath: string; bookId: string } | { error: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { error: 'Supabase is not configured.' };
  }
  if (params.file.type !== 'application/pdf' && !params.file.name.toLowerCase().endsWith('.pdf')) {
    return { error: 'Please select a valid PDF file.' };
  }
  if (params.file.size > 50 * 1024 * 1024) {
    return { error: 'PDF exceeds the 50 MB upload limit.' };
  }

  const storagePath = buildWiwaranaStoragePath(params.subject, params.year, params.bookTitle);
  const bookId = `book-${params.subject}-${params.year}`;

  try {
    const { error: uploadError } = await client.storage
      .from(WIWARANA_STORAGE_BUCKET)
      .upload(storagePath, params.file, {
        contentType: 'application/pdf',
        upsert: true,
      });

    if (uploadError) {
      return { error: uploadError.message || 'Admin storage upload denied.' };
    }

    const { error: dbError } = await client.from('books_vault').upsert(
      {
        id: bookId,
        subject: params.subject,
        year: params.year,
        title: params.bookTitle.trim(),
        author_note: (params.authorNote ?? 'Self-authored original Wiwarana PDF').trim(),
        storage_path: storagePath,
        start_page_offset: Math.max(1, params.startPageOffset),
      },
      { onConflict: 'id' },
    );

    if (dbError) {
      return { error: dbError.message || 'Uploaded PDF, but failed saving books_vault metadata.' };
    }

    return { storagePath, bookId };
  } catch {
    return { error: 'Network error while uploading Wiwarana PDF.' };
  }
}

// ============================================================================
// Android Widget API Token Management (SHA-256 Hash Stored in Supabase)
// ============================================================================

export async function listUserWidgetTokens(userId: string): Promise<WidgetTokenSummary[]> {
  const client = getSupabaseClient();
  if (!client || !userId) return [];
  try {
    const { data, error } = await client
      .from('widget_tokens')
      .select('id, label, created_at, revoked_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error || !data) return [];
    return data.map((row) => ({
      id: String(row.id),
      label: String(row.label ?? 'Android Widget'),
      createdAt: String(row.created_at),
      revokedAt: row.revoked_at ? String(row.revoked_at) : null,
    }));
  } catch {
    return [];
  }
}

export async function createUserWidgetToken(
  userId: string,
  label: string,
): Promise<{ rawToken: string; summary: WidgetTokenSummary } | { error: string }> {
  const client = getSupabaseClient();
  if (!client || !userId) {
    return { error: 'Sign in with Supabase to generate a Widget API token.' };
  }
  const cleanLabel = label.trim().slice(0, 60) || 'Android Home Widget';
  const rawToken = generateRandomWidgetToken();
  const tokenHash = await sha256Hex(rawToken);

  try {
    const { data, error } = await client
      .from('widget_tokens')
      .insert({
        user_id: userId,
        token_hash: tokenHash,
        label: cleanLabel,
      })
      .select('id, label, created_at, revoked_at')
      .single();

    if (error || !data) {
      return { error: error?.message || 'Failed to save widget token.' };
    }

    return {
      rawToken,
      summary: {
        id: String(data.id),
        label: String(data.label),
        createdAt: String(data.created_at),
        revokedAt: data.revoked_at ? String(data.revoked_at) : null,
      },
    };
  } catch {
    return { error: 'Network error while generating widget token.' };
  }
}

export async function revokeUserWidgetToken(
  userId: string,
  tokenId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = getSupabaseClient();
  if (!client || !userId) {
    return { ok: false, error: 'Not authenticated.' };
  }
  try {
    const { error } = await client
      .from('widget_tokens')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', tokenId)
      .eq('user_id', userId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch {
    return { ok: false, error: 'Failed to revoke widget token.' };
  }
}
