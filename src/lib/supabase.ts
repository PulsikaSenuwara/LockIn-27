import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AppSettings,
  LockInStoreState,
  McqOptionNumber,
  MistakeEntry,
  PaperAttempt,
  PaperPack,
  PastPaperLog,
  PinnedPlaylist,
  ResourceLink,
  StudySession,
  SubjectId,
  TodoItem,
  UnitProgressRecord,
} from '../types/lockin';
import { normalizeUnitStatus } from '../data/syllabus';
import {
  PAPER_PACKS_STORAGE_BUCKET,
  isSafePaperPackAssetPath,
  isWiwaranaAllowedForSubject,
  normalizePaperPack,
  parsePaperPackZip,
  sanitizeAnswersMap,
  type ParsedPaperPackZip,
  type ParsedZipImageAsset,
} from './paperPacks';
import {
  DEFAULT_MAX_RETRIES,
  DEFAULT_RETRY_DELAYS_MS,
  DEFAULT_UPLOAD_CONCURRENCY,
  runThrottledUploadQueue,
} from './uploadQueue';
import { hydrateStoreState, sanitizeHomeCardOrder } from './storage';
import {
  resolveStudySessionSource,
  sanitizeStudySessionSource,
} from './studySessionsLog';
import { DEFAULT_EXAM_DATE } from './time';
import { sanitizeSubtopicProgress } from './syllabusProgress';
import {
  type AppAdminEntry,
  canRevokeAdmin,
  mapAdminRpcError,
  normalizeAdminEntries,
  validateGrantAdminEmail,
} from './adminAccess';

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
    paper_attempts: mergeById(local.paper_attempts, remote.paper_attempts ?? []),
    past_paper_logs: mergeById(local.past_paper_logs, remote.past_paper_logs ?? []),
    mistakes: mergeById(local.mistakes, remote.mistakes ?? []),
    resources: mergeById(local.resources, remote.resources ?? []),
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
  mcq_invert_images?: unknown;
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
 * Preserves remote `topic_medium`, `home_cards`, `home_card_order`, `mcq_invert_images`, and `spotify_auto_sync` across devices.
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
        weekPlanner:
          typeof rawHomeCards.weekPlanner === 'boolean'
            ? rawHomeCards.weekPlanner
            : fallback.homeCards.weekPlanner,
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
    examDate: DEFAULT_EXAM_DATE,
    cursorShip: true,
    mcqInvertImages:
      typeof sRow.mcq_invert_images === 'boolean'
        ? sRow.mcq_invert_images
        : fallback.mcqInvertImages,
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
    exam_date: DEFAULT_EXAM_DATE,
    bg_mode: 'galaxy',
    sweep_tint: 'monochrome',
    cursor_ship: true,
    pinned_playlists: pinnedPlaylists,
    updated_at: new Date().toISOString(),
  };
  if (includeExtendedColumns) {
    base.home_cards = settings.homeCards;
    base.home_card_order = sanitizeHomeCardOrder(settings.homeCardOrder);
    base.spotify_auto_sync = settings.spotifyAutoSync;
    base.mcq_invert_images = settings.mcqInvertImages;
  }
  return base;
}

/**
 * Immediately upserts `app_settings` (including `topic_medium`, `home_cards`,
 * `home_card_order`, `mcq_invert_images`, `pinned_playlists`, and `spotify_auto_sync`) for `userId`.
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
      errText.includes('mcq_invert_images') ||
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

export async function listAppAdmins(
  currentUserId: string,
): Promise<{ admins: AppAdminEntry[]; error?: string }> {
  const client = getSupabaseClient();
  if (!client || !currentUserId) {
    return { admins: [], error: 'Admin authentication required.' };
  }
  try {
    const { data, error } = await client.rpc('list_app_admins');
    if (error) {
      return { admins: [], error: mapAdminRpcError(error.message) };
    }
    return { admins: normalizeAdminEntries(data, currentUserId) };
  } catch {
    return { admins: [], error: 'Network error while loading admin list.' };
  }
}

export async function grantAdminByEmail(
  rawEmail: string,
  currentUserId: string,
): Promise<{ admin: AppAdminEntry | null } | { error: string }> {
  const client = getSupabaseClient();
  if (!client || !currentUserId) {
    return { error: 'Admin authentication required.' };
  }
  const check = validateGrantAdminEmail(rawEmail);
  if (!check.valid) {
    return { error: check.error };
  }
  try {
    const { data, error } = await client.rpc('grant_admin_by_email', {
      target_email: check.email,
    });
    if (error) {
      return { error: mapAdminRpcError(error.message) };
    }
    const entries = normalizeAdminEntries(
      Array.isArray(data) ? data : data ? [data] : [],
      currentUserId,
    );
    return { admin: entries[0] ?? null };
  } catch {
    return { error: 'Network error while granting admin access.' };
  }
}

export async function revokeAppAdmin(
  targetUserId: string,
  currentUserId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = getSupabaseClient();
  if (!client || !currentUserId) {
    return { ok: false, error: 'Admin authentication required.' };
  }
  if (!canRevokeAdmin(currentUserId, targetUserId)) {
    return { ok: false, error: 'You cannot remove your own admin access.' };
  }
  try {
    const { error } = await client.rpc('revoke_admin', {
      target_user_id: targetUserId,
    });
    if (error) {
      return { ok: false, error: mapAdminRpcError(error.message) };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Network error while removing admin access.' };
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
    ] = await Promise.all([
      client.from('study_sessions').select('*').eq('user_id', userId),
      client.from('todos').select('*').eq('user_id', userId),
      client.from('unit_statuses').select('*').eq('user_id', userId),
      client.from('paper_attempts').select('*').eq('user_id', userId),
      client.from('past_paper_logs').select('*').eq('user_id', userId),
      client.from('mistakes').select('*').eq('user_id', userId),
      client.from('resources').select('*').eq('user_id', userId),
      client.from('app_settings').select('*').eq('user_id', userId).maybeSingle(),
    ]);

    const remoteSessions: StudySession[] = (sessionsRes.data ?? []).map((r) =>
      mapRemoteStudySessionRow(r as Record<string, unknown>),
    );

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
      const hasRemoteSubtopics =
        r.subtopic_progress !== undefined &&
        r.subtopic_progress !== null &&
        typeof r.subtopic_progress === 'object' &&
        !Array.isArray(r.subtopic_progress);
      remoteUnits[uid] = {
        unitId: uid,
        status: normalizeUnitStatus(r.status),
        notes: r.notes ?? '',
        ...(hasRemoteSubtopics
          ? { subtopicProgress: sanitizeSubtopicProgress(r.subtopic_progress) }
          : {}),
        updatedAt: r.updated_at,
      };
    }

    const remoteAttempts: PaperAttempt[] = (attemptsRes.data ?? []).map((r) => ({
      id: String(r.id),
      paperId: String(r.paper_id),
      subject: r.subject,
      year: Number(r.year),
      totalQuestions: Number(r.total_questions) || 50,
      answers: (sanitizeAnswersMap(r.answers) ?? {}) as Record<string, McqOptionNumber>,
      flaggedNumbers: Array.isArray(r.flagged_numbers)
        ? r.flagged_numbers.map(Number).filter(Number.isInteger)
        : [],
      wrongNumbers: Array.isArray(r.wrong_numbers)
        ? r.wrong_numbers.map(Number).filter(Number.isInteger)
        : [],
      score: typeof r.score === 'number' ? r.score : null,
      maxScore: typeof r.max_score === 'number' ? r.max_score : null,
      accuracyPercent: typeof r.accuracy_percent === 'number' ? r.accuracy_percent : null,
      graded: Boolean(r.graded),
      durationSeconds: Number(r.duration_seconds) || 0,
      completedAt: r.completed_at,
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
      paper_attempts: remoteAttempts,
      past_paper_logs: remoteLogs,
      mistakes: remoteMistakes,
      resources: remoteResources,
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
      tasks.push(upsertStudySessionsBatch(client, userId, state.study_sessions));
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
      tasks.push(upsertUnitStatusesBatch(client, userId, unitRows));
    }

    if (state.paper_attempts.length > 0) {
      tasks.push(
        client.from('paper_attempts').upsert(
          state.paper_attempts.map((a) => ({
            id: a.id,
            user_id: userId,
            paper_id: a.paperId,
            subject: a.subject,
            year: a.year,
            total_questions: a.totalQuestions,
            answers: a.answers,
            flagged_numbers: a.flaggedNumbers,
            wrong_numbers: a.wrongNumbers,
            score: a.score,
            max_score: a.maxScore,
            accuracy_percent: a.accuracyPercent,
            graded: a.graded,
            duration_seconds: a.durationSeconds,
            completed_at: a.completedAt,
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

function mapRemoteStudySessionRow(r: Record<string, unknown>): StudySession {
  const explicitSource = sanitizeStudySessionSource(r.source);
  return {
    id: String(r.id),
    subject: r.subject as SubjectId,
    unitId: typeof r.unit_id === 'string' && r.unit_id ? r.unit_id : null,
    preset: (typeof r.preset === 'string' ? r.preset : 'stopwatch') as StudySession['preset'],
    intention: typeof r.intention === 'string' ? r.intention : '',
    durationSeconds: Number(r.duration_seconds) || 0,
    startedAt: String(r.started_at ?? ''),
    endedAt: String(r.ended_at ?? ''),
    dateKey: String(r.date_key ?? ''),
    ...(explicitSource ? { source: explicitSource } : {}),
  };
}

function buildStudySessionRow(
  userId: string,
  s: StudySession,
  includeSource: boolean,
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: s.id,
    user_id: userId,
    subject: s.subject,
    unit_id: s.unitId,
    preset: s.preset,
    intention: s.intention,
    duration_seconds: Math.max(0, Math.round(s.durationSeconds)),
    started_at: s.startedAt,
    ended_at: s.endedAt,
    date_key: s.dateKey,
  };
  if (includeSource) {
    base.source = resolveStudySessionSource(s);
  }
  return base;
}

async function upsertStudySessionsBatch(
  client: SupabaseClient,
  userId: string,
  sessions: readonly StudySession[],
): Promise<{ ok: boolean; error?: string }> {
  if (sessions.length === 0) return { ok: true };
  try {
    const withSource = sessions.map((s) => buildStudySessionRow(userId, s, true));
    const { error } = await client
      .from('study_sessions')
      .upsert(withSource, { onConflict: 'id' });
    if (!error) return { ok: true };

    const errText = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase();
    const isMissingSourceColumn =
      errText.includes('pgrst204') ||
      errText.includes('42703') ||
      errText.includes('source') ||
      errText.includes('column');

    if (isMissingSourceColumn) {
      const legacyRows = sessions.map((s) => buildStudySessionRow(userId, s, false));
      const retry = await client
        .from('study_sessions')
        .upsert(legacyRows, { onConflict: 'id' });
      if (!retry.error) return { ok: true };
      return { ok: false, error: retry.error.message };
    }
    return { ok: false, error: error.message };
  } catch {
    return { ok: false, error: 'Network error while syncing study sessions.' };
  }
}

export async function fetchUserStudySessions(
  userId: string,
): Promise<{ sessions: StudySession[]; ok: boolean }> {
  const client = getSupabaseClient();
  if (!client || !userId) return { sessions: [], ok: false };
  try {
    const { data, error } = await client
      .from('study_sessions')
      .select('*')
      .eq('user_id', userId)
      .order('ended_at', { ascending: false });
    if (error || !data) return { sessions: [], ok: false };
    return {
      ok: true,
      sessions: data.map((r) => mapRemoteStudySessionRow(r as Record<string, unknown>)),
    };
  } catch {
    return { sessions: [], ok: false };
  }
}

export async function upsertStudySessionToSupabase(
  userId: string,
  session: StudySession,
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client || !userId) return { ok: false };
  return upsertStudySessionsBatch(client, userId, [session]);
}

export async function upsertPastPaperLogToSupabase(
  userId: string,
  log: PastPaperLog,
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client || !userId) return { ok: false };
  try {
    const { error } = await client.from('past_paper_logs').upsert(
      [
        {
          id: log.id,
          user_id: userId,
          subject: log.subject,
          year: log.year,
          paper_label: log.paperLabel ?? null,
          paper_type: log.paperType,
          score: log.score,
          max_score: log.maxScore,
          notes: log.notes,
          date_key: log.dateKey,
          created_at: log.createdAt,
        },
      ],
      { onConflict: 'id' },
    );
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Score log sync failed.' };
  }
}

export async function deleteStudySessionFromSupabase(
  userId: string,
  sessionId: string,
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client || !userId || !sessionId) return { ok: false };
  try {
    const { error } = await client
      .from('study_sessions')
      .delete()
      .eq('id', sessionId)
      .eq('user_id', userId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch {
    return { ok: false, error: 'Network error while deleting study session.' };
  }
}

function buildUnitStatusRow(
  userId: string,
  u: UnitProgressRecord,
  includeSubtopics: boolean,
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    user_id: userId,
    unit_id: u.unitId,
    status: normalizeUnitStatus(u.status),
    notes: u.notes,
    updated_at: u.updatedAt,
  };
  if (includeSubtopics) {
    base.subtopic_progress = sanitizeSubtopicProgress(u.subtopicProgress);
  }
  return base;
}

async function upsertUnitStatusesBatch(
  client: SupabaseClient,
  userId: string,
  records: readonly UnitProgressRecord[],
): Promise<{ ok: boolean; error?: string }> {
  if (records.length === 0) return { ok: true };
  try {
    const withSubtopics = records.map((u) => buildUnitStatusRow(userId, u, true));
    const { error } = await client
      .from('unit_statuses')
      .upsert(withSubtopics, { onConflict: 'user_id,unit_id' });
    if (!error) return { ok: true };

    const errText = `${error.code ?? ''} ${error.message ?? ''}`.toLowerCase();
    const isMissingColumn =
      errText.includes('pgrst204') ||
      errText.includes('42703') ||
      errText.includes('subtopic_progress') ||
      errText.includes('column');

    if (isMissingColumn) {
      const legacyRows = records.map((u) => buildUnitStatusRow(userId, u, false));
      const retry = await client
        .from('unit_statuses')
        .upsert(legacyRows, { onConflict: 'user_id,unit_id' });
      if (!retry.error) return { ok: true };
      return { ok: false, error: retry.error.message };
    }
    return { ok: false, error: error.message };
  } catch {
    return { ok: false, error: 'Network error while syncing syllabus progress.' };
  }
}

export async function upsertUnitStatusToSupabase(
  userId: string,
  record: UnitProgressRecord,
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client || !userId) return { ok: false };
  return upsertUnitStatusesBatch(client, userId, [record]);
}

// ============================================================================
// Private Image-Pack Past Papers (`paper-packs` Bucket & `paper_packs` Table)
// - Read: authenticated users via signed URLs
// - Upload / Replace / Delete: STRICTLY `app_admins` only (enforced by RLS + DB)
// - Wiwarana assets & metadata: STRICTLY `subject === 'physics'` only
// ============================================================================

export async function fetchPaperPacks(
  subject?: SubjectId,
): Promise<{ packs: PaperPack[]; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { packs: [] };
  }

  try {
    let query = client
      .from('paper_packs')
      .select('*')
      .order('year', { ascending: false });

    if (subject) {
      query = query.eq('subject', subject);
    }

    const { data, error } = await query;
    if (error) {
      return { packs: [], error: error.message };
    }

    const packs: PaperPack[] = [];
    for (const row of data ?? []) {
      const normalized = normalizePaperPack(row as Record<string, unknown>);
      if (normalized) {
        packs.push(normalized);
      }
    }
    return { packs };
  } catch {
    return { packs: [], error: 'Unable to fetch paper packs.' };
  }
}

export async function createPaperPackSignedUrl(
  storagePath: string,
  expiresInSeconds = 3600,
): Promise<{ url: string } | { error: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { error: 'Cloud storage is not configured in this environment.' };
  }
  const clean = storagePath.trim();
  if (!isSafePaperPackAssetPath(clean)) {
    return { error: 'Invalid paper pack asset path.' };
  }
  try {
    const { data, error } = await client.storage
      .from(PAPER_PACKS_STORAGE_BUCKET)
      .createSignedUrl(clean, expiresInSeconds);
    if (error || !data?.signedUrl) {
      return { error: error?.message || 'Unable to sign image URL.' };
    }
    return { url: data.signedUrl };
  } catch {
    return { error: 'Network error while signing image URL.' };
  }
}

export async function createPaperPackSignedUrls(
  storagePaths: readonly string[],
  expiresInSeconds = 3600,
): Promise<Record<string, string>> {
  const client = getSupabaseClient();
  if (!client || storagePaths.length === 0) return {};

  const safePaths = Array.from(
    new Set(storagePaths.map((p) => p.trim()).filter(isSafePaperPackAssetPath)),
  );
  if (safePaths.length === 0) return {};

  const out: Record<string, string> = {};
  try {
    const { data, error } = await client.storage
      .from(PAPER_PACKS_STORAGE_BUCKET)
      .createSignedUrls(safePaths, expiresInSeconds);
    if (!error && Array.isArray(data)) {
      for (const entry of data) {
        if (entry.path && entry.signedUrl) {
          out[entry.path] = entry.signedUrl;
        }
      }
      return out;
    }
  } catch {
    // Fall back to individual signing if batch signing is unavailable
  }

  // Fallback for single-path signing when batch endpoint fails partially
  const fallbackResults = await Promise.allSettled(
    safePaths.map(async (path) => {
      const res = await createPaperPackSignedUrl(path, expiresInSeconds);
      return 'url' in res ? ([path, res.url] as const) : null;
    }),
  );
  for (const r of fallbackResults) {
    if (r.status === 'fulfilled' && r.value) {
      out[r.value[0]] = r.value[1];
    }
  }
  return out;
}

export interface AdminUploadProgress {
  stage: 'validating' | 'uploading' | 'saving';
  completed: number;
  total: number;
  currentPath?: string;
}

export interface AdminUploadFailedAsset {
  storagePath: string;
  error: string;
}

export interface PendingAdminPaperPackUpload {
  pack: ParsedPaperPackZip;
  userId: string;
  totalAssets: number;
  succeededPaths: string[];
  failedAssets: ParsedZipImageAsset[];
}

export type AdminPaperPackUploadResult =
  | { pack: PaperPack; warnings: string[] }
  | {
      error: string;
      failedFiles?: AdminUploadFailedAsset[];
      pendingUpload?: PendingAdminPaperPackUpload;
    };

async function executeAdminPaperPackUpload(params: {
  pack: ParsedPaperPackZip;
  userId: string;
  assetsToUpload: readonly ParsedZipImageAsset[];
  alreadySucceededPaths: readonly string[];
  totalAssets: number;
  onProgress?: (progress: AdminUploadProgress) => void;
}): Promise<AdminPaperPackUploadResult> {
  const client = getSupabaseClient();
  if (!client) {
    return { error: 'Supabase is not configured.' };
  }
  if (!params.userId) {
    return { error: 'Admin authentication required.' };
  }

  const { pack, userId, assetsToUpload, alreadySucceededPaths, totalAssets } = params;
  const allowWiwarana = isWiwaranaAllowedForSubject(pack.subject);

  params.onProgress?.({
    stage: 'uploading',
    completed: alreadySucceededPaths.length,
    total: totalAssets,
  });

  const queueResult = await runThrottledUploadQueue({
    items: assetsToUpload,
    concurrency: DEFAULT_UPLOAD_CONCURRENCY,
    maxRetries: DEFAULT_MAX_RETRIES,
    retryDelaysMs: DEFAULT_RETRY_DELAYS_MS,
    initialCompletedCount: alreadySucceededPaths.length,
    totalCount: totalAssets,
    onProgress: (p) => {
      params.onProgress?.({
        stage: 'uploading',
        completed: p.completed,
        total: p.total,
        currentPath: p.currentPath,
      });
    },
    uploadFn: async (asset) => {
      const contentType = asset.mimeType === 'image/png' ? 'image/png' : 'image/webp';
      const blob = new Blob([asset.bytes.buffer as ArrayBuffer], { type: contentType });
      const { error } = await client.storage
        .from(PAPER_PACKS_STORAGE_BUCKET)
        .upload(asset.storagePath, blob, {
          contentType,
          upsert: true,
        });
      return { error: error ?? null };
    },
  });

  if (queueResult.failed.length > 0) {
    const succeededPaths = [
      ...alreadySucceededPaths,
      ...queueResult.succeeded.map((a) => a.storagePath),
    ];
    const failedFiles: AdminUploadFailedAsset[] = queueResult.failed.map((f) => ({
      storagePath: f.storagePath,
      error: f.error,
    }));

    return {
      error: `${failedFiles.length} of ${totalAssets} ${failedFiles.length === 1 ? 'file' : 'files'} failed after ${DEFAULT_MAX_RETRIES} retries. Already uploaded ${succeededPaths.length} / ${totalAssets}.`,
      failedFiles,
      pendingUpload: {
        pack,
        userId,
        totalAssets,
        succeededPaths,
        failedAssets: queueResult.failed.map((f) => f.item),
      },
    };
  }

  // Only upsert public.paper_packs once ALL required images have uploaded successfully
  params.onProgress?.({ stage: 'saving', completed: totalAssets, total: totalAssets });

  const nowIso = new Date().toISOString();
  const rowPayload = {
    id: pack.id,
    subject: pack.subject,
    year: pack.year,
    total_questions: pack.totalQuestions,
    question_paths: pack.questionPaths,
    wiwarana_paths: allowWiwarana ? pack.wiwaranaPaths : {},
    answers: pack.answers,
    has_answers: pack.hasAnswers,
    has_wiwarana: allowWiwarana ? pack.hasWiwarana : false,
    storage_prefix: pack.storagePrefix,
    uploaded_by: userId,
    updated_at: nowIso,
  };

  const { data, error: dbError } = await client
    .from('paper_packs')
    .upsert(rowPayload, { onConflict: 'id' })
    .select('*')
    .single();

  if (dbError || !data) {
    return {
      error: dbError?.message || 'Failed saving paper pack metadata. Admin permissions required.',
      pendingUpload: {
        pack,
        userId,
        totalAssets,
        succeededPaths: [
          ...alreadySucceededPaths,
          ...queueResult.succeeded.map((a) => a.storagePath),
        ],
        failedAssets: [],
      },
    };
  }

  const normalized = normalizePaperPack(data as Record<string, unknown>);
  if (!normalized) {
    return { error: 'Saved paper pack metadata could not be normalized.' };
  }

  return { pack: normalized, warnings: pack.warnings };
}

/**
 * Admin-only ZIP image-pack uploader.
 * Parses `lockin27-<subject>-<year>.zip`, validates images & optional JSON files,
 * strictly strips any Wiwarana entries for Biology/Chemistry, uploads images via
 * a throttled concurrency-2 queue with 3 exponential-backoff retries, and upserts
 * `public.paper_packs` only after all images succeed.
 */
export async function uploadAdminPaperPackZip(params: {
  file: File;
  userId: string;
  expectedSubject?: SubjectId;
  onProgress?: (progress: AdminUploadProgress) => void;
}): Promise<AdminPaperPackUploadResult> {
  const client = getSupabaseClient();
  if (!client) {
    return { error: 'Supabase is not configured.' };
  }
  if (!params.userId) {
    return { error: 'Admin authentication required.' };
  }

  params.onProgress?.({ stage: 'validating', completed: 0, total: 1 });

  let buffer: ArrayBuffer;
  try {
    buffer = await params.file.arrayBuffer();
  } catch {
    return { error: 'Unable to read selected ZIP file.' };
  }

  const parsed = await parsePaperPackZip({
    filename: params.file.name,
    data: buffer,
    expectedSubject: params.expectedSubject,
  });

  if (!parsed.ok) {
    return { error: parsed.error };
  }

  const { pack } = parsed;
  const allowWiwarana = isWiwaranaAllowedForSubject(pack.subject);
  const allAssets = allowWiwarana
    ? [...pack.questionAssets, ...pack.wiwaranaAssets]
    : [...pack.questionAssets];

  return executeAdminPaperPackUpload({
    pack,
    userId: params.userId,
    assetsToUpload: allAssets,
    alreadySucceededPaths: [],
    totalAssets: allAssets.length,
    onProgress: params.onProgress,
  });
}

/**
 * Resumes an incomplete Admin ZIP Pack upload by retrying ONLY the failed files
 * (never re-uploading already-succeeded images) and upserting `public.paper_packs`
 * once all required images succeed.
 */
export async function retryAdminPaperPackUpload(params: {
  pendingUpload: PendingAdminPaperPackUpload;
  onProgress?: (progress: AdminUploadProgress) => void;
}): Promise<AdminPaperPackUploadResult> {
  const { pendingUpload, onProgress } = params;
  return executeAdminPaperPackUpload({
    pack: pendingUpload.pack,
    userId: pendingUpload.userId,
    assetsToUpload: pendingUpload.failedAssets,
    alreadySucceededPaths: pendingUpload.succeededPaths,
    totalAssets: pendingUpload.totalAssets,
    onProgress,
  });
}

/**
 * Admin-only deletion of a paper pack (removes Storage images + `paper_packs` metadata row).
 */
export async function deleteAdminPaperPack(
  pack: PaperPack,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, error: 'Supabase is not configured.' };
  }

  const pathsToRemove = [
    ...pack.questionPaths,
    ...(isWiwaranaAllowedForSubject(pack.subject) ? Object.values(pack.wiwaranaPaths) : []),
  ].filter(isSafePaperPackAssetPath);

  try {
    if (pathsToRemove.length > 0) {
      const { error: storageError } = await client.storage
        .from(PAPER_PACKS_STORAGE_BUCKET)
        .remove(pathsToRemove);
      if (storageError) {
        return { ok: false, error: storageError.message || 'Storage delete denied.' };
      }
    }

    const { error: dbError } = await client.from('paper_packs').delete().eq('id', pack.id);
    if (dbError) {
      return { ok: false, error: dbError.message || 'Database delete denied.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Network error while deleting paper pack.' };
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
