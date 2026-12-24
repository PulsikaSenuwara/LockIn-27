import type {
  SpotifyDevice,
  SpotifyPlaybackState,
  SpotifyProfile,
  SpotifyTier,
  SpotifyTokenRecord,
} from '../types/lockin';

export const SPOTIFY_SCOPES = [
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
  'user-read-currently-playing',
].join(' ');

const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';

export const SPOTIFY_AUTH_KEY_PREFIX = 'lockin_spotify_auth_';
const LEGACY_SPOTIFY_TOKEN_KEY = 'lockin27:v1:spotify_tokens';
const LEGACY_SPOTIFY_PROFILE_KEY = 'lockin27:v1:spotify_profile';
const SPOTIFY_PKCE_KEY = 'lockin27:v1:spotify_pkce';
const LEGACY_SPOTIFY_LAST_CHECK_KEY = 'lockin27:v1:spotify_last_check';
export const SPOTIFY_BANNER_DISMISSED_KEY = 'spotifyBannerDismissed';
const PKCE_TTL_MS = 15 * 60 * 1000;

let activeSpotifyUserId: string | null = null;

export function getSpotifyAuthStorageKey(userId: string | null): string {
  const clean = typeof userId === 'string' ? userId.trim() : '';
  return clean ? `${SPOTIFY_AUTH_KEY_PREFIX}${clean}` : `${SPOTIFY_AUTH_KEY_PREFIX}local`;
}

export function setActiveSpotifyUserId(userId: string | null): void {
  activeSpotifyUserId = typeof userId === 'string' && userId.trim() ? userId.trim() : null;
}

export function getActiveSpotifyUserId(): string | null {
  return activeSpotifyUserId;
}

const SAFE_PLAYLIST_ID_RE = /^[A-Za-z0-9]{10,40}$/;
const STRICT_BASE62_PLAYLIST_ID_RE = /^[A-Za-z0-9]{22}$/;

interface PkcePendingRecord {
  codeVerifier: string;
  state: string;
  createdAt: number;
}

export interface SpotifyCheckDiagnostic {
  status: number | null;
  statusText?: string | null;
  remoteEnabled?: boolean | null;
  deviceCount?: number | null;
  errorMessage?: string | null;
  checkedAt: string;
}

export type SpotifyApiResult<T = void> =
  | { ok: true; data: T; status?: number }
  | {
      ok: false;
      reason:
        | 'unauthenticated'
        | 'premium_required'
        | 'no_device'
        | 'rate_limited'
        | 'network'
        | 'api_error';
      status?: number;
      message?: string;
    };

// ============================================================================
// Pure, Unit-Testable Helpers
// ============================================================================

export function getSpotifyClientId(): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
    const raw = env?.VITE_SPOTIFY_CLIENT_ID;
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
    if (typeof process !== 'undefined' && typeof process.env?.VITE_SPOTIFY_CLIENT_ID === 'string') {
      return process.env.VITE_SPOTIFY_CLIENT_ID.trim();
    }
    return '';
  } catch {
    return '';
  }
}

export function isSpotifyConfigured(): boolean {
  return getSpotifyClientId().length > 0;
}

export function getSpotifyRedirectUri(): string {
  if (typeof window === 'undefined') return 'http://localhost:3000/';
  return `${window.location.origin}/`;
}

export function isTrustedOAuthOrigin(origin: string, expectedOrigin: string): boolean {
  return Boolean(origin) && Boolean(expectedOrigin) && origin === expectedOrigin;
}

/**
 * Parses a Spotify playlist ID from:
 * - https://open.spotify.com/playlist/{id}?si=...
 * - https://open.spotify.com/intl-en/playlist/{id}
 * - spotify:playlist:{id}
 * - spotify:user:{user}:playlist:{id}
 * - Raw 22-character base62 playlist ID
 * Rejects non-Spotify domains, non-playlist URIs, and unsafe strings.
 */
export function parseSpotifyPlaylistInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Raw 22-char base62 ID
  if (STRICT_BASE62_PLAYLIST_ID_RE.test(trimmed)) {
    return trimmed;
  }

  // spotify:playlist:{id} or spotify:user:{user}:playlist:{id}
  if (trimmed.toLowerCase().startsWith('spotify:')) {
    const parts = trimmed.split(':').filter(Boolean);
    const playlistIdx = parts.findIndex((p) => p.toLowerCase() === 'playlist');
    if (playlistIdx !== -1 && playlistIdx + 1 === parts.length - 1) {
      const candidate = parts[playlistIdx + 1];
      if (SAFE_PLAYLIST_ID_RE.test(candidate)) {
        return candidate;
      }
    }
    return null;
  }

  // https://open.spotify.com/.../playlist/{id}
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const host = url.hostname.toLowerCase();
    if (host !== 'open.spotify.com' && host !== 'play.spotify.com') {
      return null;
    }
    const segments = url.pathname.split('/').filter(Boolean);
    const playlistIdx = segments.findIndex((seg) => seg.toLowerCase() === 'playlist');
    if (playlistIdx === -1 || playlistIdx + 1 >= segments.length) {
      return null;
    }
    const candidate = segments[playlistIdx + 1];
    if (SAFE_PLAYLIST_ID_RE.test(candidate)) {
      return candidate;
    }
    return null;
  } catch {
    return null;
  }
}

export function buildSpotifyDeepLinks(
  playlistId: string,
): { appUri: string; webUrl: string } | null {
  const clean = playlistId.trim();
  if (!SAFE_PLAYLIST_ID_RE.test(clean)) return null;
  return {
    appUri: `spotify:playlist:${clean}`,
    webUrl: `https://open.spotify.com/playlist/${clean}`,
  };
}

/**
 * Spotify removed the `product` field from GET /v1/me in the February 2026 Web API update,
 * so `data.product` is `undefined` even for Premium accounts.
 * Always default any valid 200 OK /v1/me profile response to "premium" so remote controls
 * are enabled immediately, and only downgrade on explicit playback 403 PREMIUM_REQUIRED.
 */
export function detectSpotifyTier(mePayload: unknown): 'premium' | 'free' {
  if (!mePayload || typeof mePayload !== 'object') return 'premium';
  return 'premium';
}

/**
 * Strictly returns true ONLY when Spotify returns HTTP 403 with explicit
 * `error.reason === "PREMIUM_REQUIRED"`.
 * Never treats generic 403/401/404/network responses (or empty/non-JSON bodies) as Free.
 */
export function isPremiumRequiredError(status: number, body: unknown): boolean {
  if (status !== 403) return false;
  if (!body || typeof body !== 'object') return false;
  const errObj = (body as { error?: { reason?: unknown } }).error;
  if (!errObj || typeof errObj !== 'object') return false;
  return typeof errObj.reason === 'string' && errObj.reason.trim().toUpperCase() === 'PREMIUM_REQUIRED';
}

/**
 * True only for real playback control mutation requests (play, pause, next, previous, volume,
 * device transfer). Read-only endpoints (GET /me, GET /me/player, GET /me/player/devices)
 * must never downgrade the user's tier.
 */
export function isSpotifyPlaybackControlRequest(endpoint: string, method?: string): boolean {
  const verb = (method ?? 'GET').toUpperCase();
  if (verb !== 'PUT' && verb !== 'POST') return false;
  const pathOnly = endpoint.split('?')[0];
  return (
    pathOnly === '/me/player' ||
    pathOnly === '/me/player/play' ||
    pathOnly === '/me/player/pause' ||
    pathOnly === '/me/player/next' ||
    pathOnly === '/me/player/previous' ||
    pathOnly === '/me/player/volume'
  );
}

export function extractSpotifyErrorMessage(body: unknown, statusText?: string): string {
  if (body && typeof body === 'object') {
    const rec = body as {
      error?: { message?: unknown; reason?: unknown } | string;
      error_description?: unknown;
      message?: unknown;
    };
    if (rec.error && typeof rec.error === 'object') {
      const msg = typeof rec.error.message === 'string' ? rec.error.message.trim() : '';
      const reason = typeof rec.error.reason === 'string' ? rec.error.reason.trim() : '';
      if (msg && reason && !msg.toUpperCase().includes(reason.toUpperCase())) {
        return `${msg} (${reason})`;
      }
      if (msg) return msg;
      if (reason) return reason;
    }
    if (typeof rec.error_description === 'string' && rec.error_description.trim()) {
      return rec.error_description.trim();
    }
    if (typeof rec.error === 'string' && rec.error.trim()) {
      return rec.error.trim();
    }
    if (typeof rec.message === 'string' && rec.message.trim()) {
      return rec.message.trim();
    }
  }
  return statusText?.trim() || 'Spotify API error';
}

export function formatSpotifyDiagnostic(diag: SpotifyCheckDiagnostic | null): string {
  if (!diag) return 'API: not checked yet';
  if (diag.status === 200) {
    const modeLabel = diag.remoteEnabled === false ? 'Free account' : 'Remote enabled';
    const devicesLabel = typeof diag.deviceCount === 'number' ? String(diag.deviceCount) : '0';
    return `API: 200 OK · ${modeLabel} · devices: ${devicesLabel}`;
  }
  if (typeof diag.status === 'number') {
    const detail = diag.errorMessage?.trim() || diag.statusText?.trim() || 'Request failed';
    return `API: ${diag.status} · ${detail}`;
  }
  const netMsg = diag.errorMessage?.trim() || 'Network unreachable';
  return `API: Network error · ${netMsg}`;
}

export function isTokenExpiringSoon(
  token: SpotifyTokenRecord | null,
  nowMs = Date.now(),
  bufferMs = 60_000,
): boolean {
  if (!token || !token.accessToken) return true;
  return token.expiresAt <= nowMs + bufferMs;
}

function isSafeHttpsImageUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const u = new URL(value);
    if (u.protocol === 'https:') return u.toString();
    return null;
  } catch {
    return null;
  }
}

export function normalizePlaybackState(raw: unknown): SpotifyPlaybackState | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const item = rec.item;
  if (!item || typeof item !== 'object') return null;
  const track = item as Record<string, unknown>;

  const trackName = typeof track.name === 'string' ? track.name.trim() : '';
  if (!trackName) return null;

  let artistName = '';
  if (Array.isArray(track.artists)) {
    artistName = track.artists
      .map((a) => (a && typeof a === 'object' ? String((a as { name?: unknown }).name ?? '') : ''))
      .filter(Boolean)
      .join(', ');
  } else if (track.show && typeof track.show === 'object') {
    artistName = String((track.show as { name?: unknown }).name ?? '');
  }

  let albumName = '';
  let albumArtUrl: string | null = null;
  if (track.album && typeof track.album === 'object') {
    const album = track.album as { name?: unknown; images?: unknown[] };
    albumName = typeof album.name === 'string' ? album.name : '';
    if (Array.isArray(album.images) && album.images.length > 0) {
      // Pick smallest/medium thumbnail for low bandwidth & crisp 32px rendering
      const sorted = [...album.images].filter(
        (img): img is { url?: unknown; width?: unknown } => Boolean(img) && typeof img === 'object',
      );
      const preferred = sorted[sorted.length - 1] ?? sorted[0];
      albumArtUrl = isSafeHttpsImageUrl(preferred?.url);
    }
  } else if (Array.isArray(track.images) && track.images.length > 0) {
    const first = track.images[track.images.length - 1] as { url?: unknown } | undefined;
    albumArtUrl = isSafeHttpsImageUrl(first?.url);
  }

  const device = rec.device && typeof rec.device === 'object' ? (rec.device as Record<string, unknown>) : null;
  const volNum = device ? Number(device.volume_percent) : Number.NaN;

  return {
    isPlaying: Boolean(rec.is_playing),
    trackId: typeof track.id === 'string' ? track.id : null,
    trackName,
    artistName: artistName || 'Spotify',
    albumName,
    albumArtUrl,
    progressMs: Math.max(0, Number(rec.progress_ms) || 0),
    durationMs: Math.max(0, Number(track.duration_ms) || 0),
    deviceId: device && typeof device.id === 'string' ? device.id : null,
    deviceName: device && typeof device.name === 'string' ? device.name : null,
    volumePercent: Number.isFinite(volNum) ? Math.min(100, Math.max(0, Math.round(volNum))) : null,
  };
}

export function normalizeDevices(raw: unknown): SpotifyDevice[] {
  if (!raw || typeof raw !== 'object') return [];
  const devices = (raw as { devices?: unknown }).devices;
  if (!Array.isArray(devices)) return [];
  const out: SpotifyDevice[] = [];
  for (const item of devices) {
    if (!item || typeof item !== 'object') continue;
    const d = item as Record<string, unknown>;
    if (typeof d.id !== 'string' || !d.id || typeof d.name !== 'string' || !d.name) continue;
    const vol = Number(d.volume_percent);
    out.push({
      id: d.id,
      name: d.name,
      type: typeof d.type === 'string' ? d.type : 'Device',
      isActive: Boolean(d.is_active),
      isRestricted: Boolean(d.is_restricted),
      volumePercent: Number.isFinite(vol) ? Math.min(100, Math.max(0, Math.round(vol))) : null,
    });
  }
  return out;
}

// ============================================================================
// Per-User Scoped Local Storage Helpers (lockin_spotify_auth_${userId})
// ============================================================================

interface ScopedSpotifyAuthRecord {
  token?: SpotifyTokenRecord | null;
  profile?: SpotifyProfile | null;
  lastCheck?: SpotifyCheckDiagnostic | null;
}

function sanitizeTokenRecord(raw: unknown): SpotifyTokenRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<SpotifyTokenRecord>;
  if (typeof parsed.accessToken !== 'string' || !parsed.accessToken) return null;
  if (typeof parsed.expiresAt !== 'number' || !Number.isFinite(parsed.expiresAt)) return null;
  return {
    accessToken: parsed.accessToken,
    refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : undefined,
    expiresAt: parsed.expiresAt,
    scope: typeof parsed.scope === 'string' ? parsed.scope : undefined,
    tokenType: typeof parsed.tokenType === 'string' ? parsed.tokenType : 'Bearer',
  };
}

function sanitizeProfileRecord(raw: unknown): SpotifyProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<SpotifyProfile>;
  if (typeof parsed.id !== 'string' || !parsed.id) return null;
  return {
    id: parsed.id,
    displayName:
      typeof parsed.displayName === 'string' && parsed.displayName
        ? parsed.displayName
        : 'Spotify User',
    product: parsed.product === 'premium' ? 'premium' : 'free',
  };
}

function sanitizeDiagnosticRecord(raw: unknown): SpotifyCheckDiagnostic | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<SpotifyCheckDiagnostic>;
  if (typeof parsed.checkedAt !== 'string') return null;
  return {
    status: typeof parsed.status === 'number' ? parsed.status : null,
    statusText: typeof parsed.statusText === 'string' ? parsed.statusText : null,
    remoteEnabled: typeof parsed.remoteEnabled === 'boolean' ? parsed.remoteEnabled : null,
    deviceCount: typeof parsed.deviceCount === 'number' ? parsed.deviceCount : null,
    errorMessage: typeof parsed.errorMessage === 'string' ? parsed.errorMessage : null,
    checkedAt: parsed.checkedAt,
  };
}

function migrateLegacySpotifyAuthIfPresent(targetKey: string): ScopedSpotifyAuthRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const rawToken = window.localStorage.getItem(LEGACY_SPOTIFY_TOKEN_KEY);
    const rawProfile = window.localStorage.getItem(LEGACY_SPOTIFY_PROFILE_KEY);
    const rawCheck = window.localStorage.getItem(LEGACY_SPOTIFY_LAST_CHECK_KEY);
    if (!rawToken && !rawProfile && !rawCheck) return null;

    const record: ScopedSpotifyAuthRecord = {
      token: rawToken ? sanitizeTokenRecord(JSON.parse(rawToken)) : null,
      profile: rawProfile ? sanitizeProfileRecord(JSON.parse(rawProfile)) : null,
      lastCheck: rawCheck ? sanitizeDiagnosticRecord(JSON.parse(rawCheck)) : null,
    };

    if (record.token || record.profile || record.lastCheck) {
      window.localStorage.setItem(targetKey, JSON.stringify(record));
    }
    window.localStorage.removeItem(LEGACY_SPOTIFY_TOKEN_KEY);
    window.localStorage.removeItem(LEGACY_SPOTIFY_PROFILE_KEY);
    window.localStorage.removeItem(LEGACY_SPOTIFY_LAST_CHECK_KEY);
    return record;
  } catch {
    return null;
  }
}

function readScopedSpotifyAuth(userId: string | null = activeSpotifyUserId): ScopedSpotifyAuthRecord {
  if (typeof window === 'undefined') return {};
  const key = getSpotifyAuthStorageKey(userId);
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ScopedSpotifyAuthRecord>;
      if (parsed && typeof parsed === 'object') {
        return {
          token: sanitizeTokenRecord(parsed.token),
          profile: sanitizeProfileRecord(parsed.profile),
          lastCheck: sanitizeDiagnosticRecord(parsed.lastCheck),
        };
      }
    }
    const migrated = migrateLegacySpotifyAuthIfPresent(key);
    return migrated ?? {};
  } catch {
    return {};
  }
}

function writeScopedSpotifyAuth(
  patch: Partial<ScopedSpotifyAuthRecord>,
  userId: string | null = activeSpotifyUserId,
): void {
  if (typeof window === 'undefined') return;
  const key = getSpotifyAuthStorageKey(userId);
  try {
    const current = readScopedSpotifyAuth(userId);
    const next: ScopedSpotifyAuthRecord = {
      ...current,
      ...patch,
    };
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Ignore restricted storage
  }
}

export function loadSpotifyToken(userId: string | null = activeSpotifyUserId): SpotifyTokenRecord | null {
  return readScopedSpotifyAuth(userId).token ?? null;
}

export function saveSpotifyToken(
  record: SpotifyTokenRecord,
  userId: string | null = activeSpotifyUserId,
): void {
  writeScopedSpotifyAuth({ token: record }, userId);
}

export function loadSpotifyProfile(userId: string | null = activeSpotifyUserId): SpotifyProfile | null {
  return readScopedSpotifyAuth(userId).profile ?? null;
}

export function saveSpotifyProfile(
  profile: SpotifyProfile,
  userId: string | null = activeSpotifyUserId,
): void {
  writeScopedSpotifyAuth({ profile }, userId);
}

export function getStoredSpotifyTier(userId: string | null = activeSpotifyUserId): SpotifyTier {
  const token = loadSpotifyToken(userId);
  if (!token) return 'disconnected';
  const profile = loadSpotifyProfile(userId);
  return profile?.product === 'free' ? 'free' : 'premium';
}

export function loadSpotifyDiagnostic(
  userId: string | null = activeSpotifyUserId,
): SpotifyCheckDiagnostic | null {
  return readScopedSpotifyAuth(userId).lastCheck ?? null;
}

function saveSpotifyDiagnostic(
  diag: SpotifyCheckDiagnostic,
  userId: string | null = activeSpotifyUserId,
): void {
  writeScopedSpotifyAuth({ lastCheck: diag }, userId);
}

/**
 * Clears Spotify auth ONLY for the active scope when the user explicitly clicks
 * "Disconnect" in Settings -> Audio & Spotify (or when Spotify revokes the refresh token).
 * Never called during Supabase signOut().
 */
export function clearSpotifyAuth(userId: string | null = activeSpotifyUserId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getSpotifyAuthStorageKey(userId));
    window.localStorage.removeItem(SPOTIFY_PKCE_KEY);
    if (!userId) {
      window.localStorage.removeItem(LEGACY_SPOTIFY_TOKEN_KEY);
      window.localStorage.removeItem(LEGACY_SPOTIFY_PROFILE_KEY);
      window.localStorage.removeItem(LEGACY_SPOTIFY_LAST_CHECK_KEY);
    }
  } catch {
    // Ignore restricted storage
  }
}

export function loadSpotifyBannerDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SPOTIFY_BANNER_DISMISSED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveSpotifyBannerDismissed(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SPOTIFY_BANNER_DISMISSED_KEY, 'true');
  } catch {
    // Ignore restricted storage
  }
}

export function shouldShowSpotifyConnectBanner(tier: SpotifyTier, dismissed: boolean): boolean {
  return tier === 'disconnected' && !dismissed;
}

// ============================================================================
// Browser PKCE + OAuth 2.0 Flow
// ============================================================================

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateCryptoRandomString(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function computePkceChallenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

export async function prepareSpotifyAuthUrl(): Promise<string> {
  const clientId = getSpotifyClientId();
  if (!clientId) {
    throw new Error('VITE_SPOTIFY_CLIENT_ID is not configured.');
  }

  const codeVerifier = generateCryptoRandomString(48); // 64 base64url chars
  const state = generateCryptoRandomString(24); // 32 base64url chars
  const codeChallenge = await computePkceChallenge(codeVerifier);

  const pending: PkcePendingRecord = {
    codeVerifier,
    state,
    createdAt: Date.now(),
  };

  try {
    window.localStorage.setItem(SPOTIFY_PKCE_KEY, JSON.stringify(pending));
  } catch {
    throw new Error('Unable to store OAuth PKCE state in localStorage.');
  }

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: SPOTIFY_SCOPES,
    redirect_uri: getSpotifyRedirectUri(),
    state,
    code_challenge_method: 'S256',
    code_challenge: codeChallenge,
  });

  return `${SPOTIFY_AUTHORIZE_URL}?${params.toString()}`;
}

function consumePkceSession(incomingState: string | null): string | null {
  if (typeof window === 'undefined' || !incomingState) return null;
  try {
    const raw = window.localStorage.getItem(SPOTIFY_PKCE_KEY);
    window.localStorage.removeItem(SPOTIFY_PKCE_KEY); // Always single-use
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PkcePendingRecord>;
    if (
      typeof parsed.state !== 'string' ||
      typeof parsed.codeVerifier !== 'string' ||
      typeof parsed.createdAt !== 'number'
    ) {
      return null;
    }
    if (Date.now() - parsed.createdAt > PKCE_TTL_MS) {
      return null;
    }
    if (parsed.state !== incomingState) {
      return null;
    }
    return parsed.codeVerifier;
  } catch {
    return null;
  }
}

export async function exchangeSpotifyCode(
  code: string,
  incomingState: string | null,
): Promise<{ ok: true; profile: SpotifyProfile | null } | { ok: false; error: string }> {
  const clientId = getSpotifyClientId();
  if (!clientId) {
    return { ok: false, error: 'Spotify Client ID not configured.' };
  }
  const codeVerifier = consumePkceSession(incomingState);
  if (!codeVerifier) {
    return { ok: false, error: 'Invalid or expired Spotify authorization state. Please try again.' };
  }

  try {
    const resp = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'authorization_code',
        code,
        redirect_uri: getSpotifyRedirectUri(),
        code_verifier: codeVerifier,
      }),
    });

    const data = (await resp.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
      token_type?: string;
      error_description?: string;
      error?: string;
    };

    if (!resp.ok || !data.access_token) {
      return {
        ok: false,
        error: data.error_description || data.error || 'Spotify token exchange failed.',
      };
    }

    const tokenRecord: SpotifyTokenRecord = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000,
      scope: data.scope,
      tokenType: data.token_type || 'Bearer',
    };
    saveSpotifyToken(tokenRecord);
    if (tokenRecord.refreshToken) {
      notifyRefreshTokenChange(tokenRecord.refreshToken, activeSpotifyUserId);
    }

    // Run real GET /v1/me + GET /v1/me/player/devices check.
    // Never fabricate or overwrite with a "free" profile when /v1/me fails.
    const checkRes = await checkSpotifyTierAndDevices();
    if (checkRes.ok) {
      return { ok: true, profile: checkRes.data.profile };
    }

    return { ok: true, profile: loadSpotifyProfile() };
  } catch {
    return { ok: false, error: 'Network error while connecting to Spotify.' };
  }
}

type RefreshResult =
  | { ok: true; token: SpotifyTokenRecord }
  | { ok: false; revoked: boolean; status?: number; message?: string };

let inFlightRefresh: Promise<RefreshResult> | null = null;

async function exchangeSpotifyRefreshTokenDirect(
  refreshToken: string,
  targetUserId: string | null,
  clearOnRevoked: boolean,
): Promise<RefreshResult> {
  const clientId = getSpotifyClientId();
  const cleanRefresh = refreshToken.trim();
  if (!cleanRefresh) {
    return { ok: false, revoked: false, message: 'No refresh token provided.' };
  }
  if (!clientId) {
    return { ok: false, revoked: false, message: 'Spotify Client ID not configured.' };
  }

  try {
    const resp = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: cleanRefresh,
      }),
    });

    const data = (await resp.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
      token_type?: string;
      error?: string;
      error_description?: string;
    };

    if (!resp.ok || !data.access_token) {
      const revoked = resp.status === 400 || resp.status === 401;
      if (revoked && clearOnRevoked) {
        clearSpotifyAuth(targetUserId);
      }
      return {
        ok: false,
        revoked,
        status: resp.status,
        message: extractSpotifyErrorMessage(data, resp.statusText),
      };
    }

    const existing = loadSpotifyToken(targetUserId);
    const nextRefreshToken = data.refresh_token?.trim() || cleanRefresh;
    const updated: SpotifyTokenRecord = {
      accessToken: data.access_token,
      refreshToken: nextRefreshToken,
      expiresAt: Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000,
      scope: data.scope ?? existing?.scope,
      tokenType: data.token_type || 'Bearer',
    };
    saveSpotifyToken(updated, targetUserId);
    if (data.refresh_token && data.refresh_token.trim()) {
      notifyRefreshTokenChange(nextRefreshToken, targetUserId);
    }
    return { ok: true, token: updated };
  } catch {
    return { ok: false, revoked: false, message: 'Network error refreshing token.' };
  }
}

async function refreshSpotifyAccessTokenDetailed(): Promise<RefreshResult> {
  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async (): Promise<RefreshResult> => {
    const targetUserId = activeSpotifyUserId;
    const current = loadSpotifyToken(targetUserId);
    if (!current?.refreshToken) {
      return { ok: false, revoked: false, message: 'No refresh token stored.' };
    }
    try {
      return await exchangeSpotifyRefreshTokenDirect(current.refreshToken, targetUserId, true);
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

export async function refreshSpotifyAccessToken(): Promise<SpotifyTokenRecord | null> {
  const res = await refreshSpotifyAccessTokenDetailed();
  return res.ok ? res.token : null;
}

/**
 * Restores a Spotify session on any device (PC, mobile browser, Capacitor Android APK)
 * using the user's cloud-synced `app_settings.spotify_refresh_token` via public PKCE
 * `grant_type=refresh_token` (uses only public `VITE_SPOTIFY_CLIENT_ID`).
 * - Skips network call if a valid, non-expiring local access token already exists.
 * - If Spotify rotates the refresh token, automatically emits it so Supabase stays up to date.
 */
export async function restoreSpotifyFromCloudRefreshToken(
  cloudRefreshToken: string,
  userId: string | null = activeSpotifyUserId,
): Promise<SpotifyTokenRecord | null> {
  const cleanCloudToken = cloudRefreshToken.trim();
  if (!cleanCloudToken) return null;

  const localToken = loadSpotifyToken(userId);
  if (localToken && !isTokenExpiringSoon(localToken)) {
    return localToken;
  }

  // If a different local refresh token exists (e.g., rotated slightly more recently), try it first
  if (localToken?.refreshToken && localToken.refreshToken !== cleanCloudToken) {
    const localAttempt = await exchangeSpotifyRefreshTokenDirect(
      localToken.refreshToken,
      userId,
      false,
    );
    if (localAttempt.ok) {
      notifyTierChange(getStoredSpotifyTier(userId));
      return localAttempt.token;
    }
  }

  const cloudAttempt = await exchangeSpotifyRefreshTokenDirect(cleanCloudToken, userId, false);
  if (!cloudAttempt.ok) {
    return null;
  }

  notifyTierChange(getStoredSpotifyTier(userId));
  return cloudAttempt.token;
}

async function getValidAccessToken(): Promise<string | null> {
  const token = loadSpotifyToken();
  if (!token) return null;
  if (!isTokenExpiringSoon(token)) {
    return token.accessToken;
  }
  const refreshed = await refreshSpotifyAccessTokenDetailed();
  if (refreshed.ok) {
    return refreshed.token.accessToken;
  }
  // If refresh failed only due to transient network error, still try the current token
  // rather than clearing auth or downgrading tier.
  return refreshed.revoked ? null : token.accessToken;
}

// ============================================================================
// Tier & Diagnostic Event Buses
// ============================================================================

type TierListener = (tier: SpotifyTier) => void;
const tierListeners = new Set<TierListener>();

export function subscribeSpotifyTier(listener: TierListener): () => void {
  tierListeners.add(listener);
  return () => {
    tierListeners.delete(listener);
  };
}

function notifyTierChange(tier: SpotifyTier): void {
  tierListeners.forEach((fn) => fn(tier));
}

type DiagnosticListener = (diag: SpotifyCheckDiagnostic | null) => void;
const diagnosticListeners = new Set<DiagnosticListener>();

export function subscribeSpotifyDiagnostic(listener: DiagnosticListener): () => void {
  diagnosticListeners.add(listener);
  return () => {
    diagnosticListeners.delete(listener);
  };
}

function recordDiagnostic(diag: SpotifyCheckDiagnostic): void {
  saveSpotifyDiagnostic(diag);
  diagnosticListeners.forEach((fn) => fn(diag));
}

type RefreshTokenListener = (refreshToken: string, userId: string | null) => void;
const refreshTokenListeners = new Set<RefreshTokenListener>();

export function subscribeSpotifyRefreshToken(listener: RefreshTokenListener): () => void {
  refreshTokenListeners.add(listener);
  return () => {
    refreshTokenListeners.delete(listener);
  };
}

function notifyRefreshTokenChange(refreshToken: string, userId: string | null): void {
  refreshTokenListeners.forEach((fn) => fn(refreshToken, userId));
}

export function downgradeStoredTierToFree(): void {
  const existing = loadSpotifyProfile();
  saveSpotifyProfile({
    id: existing?.id ?? 'spotify-user',
    displayName: existing?.displayName ?? 'Spotify Account',
    product: 'free',
  });
  notifyTierChange('free');
}

// ============================================================================
// Spotify Web API Requests
// ============================================================================

async function spotifyApiFetch<T>(
  endpoint: string,
  init: RequestInit = {},
  retried = false,
): Promise<SpotifyApiResult<T>> {
  const accessToken = await getValidAccessToken();
  if (!accessToken) {
    return {
      ok: false,
      reason: 'unauthenticated',
      status: 401,
      message: 'Spotify session expired. Reconnect Spotify.',
    };
  }

  try {
    const resp = await fetch(`${SPOTIFY_API_BASE}${endpoint}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
    });

    if (resp.status === 204) {
      return { ok: true, data: undefined as T, status: 204 };
    }

    if (resp.status === 401 && !retried) {
      const refreshed = await refreshSpotifyAccessTokenDetailed();
      if (refreshed.ok) {
        return spotifyApiFetch<T>(endpoint, init, true);
      }
      if (refreshed.revoked) {
        notifyTierChange('disconnected');
      }
      return {
        ok: false,
        reason: 'unauthenticated',
        status: 401,
        message: refreshed.message || 'Access token expired (401).',
      };
    }

    const rawText = await resp.text().catch(() => '');
    let body: unknown = null;
    if (rawText) {
      try {
        body = JSON.parse(rawText);
      } catch {
        body = { message: rawText.slice(0, 180) };
      }
    }

    if (resp.status === 401) {
      return {
        ok: false,
        reason: 'unauthenticated',
        status: 401,
        message: extractSpotifyErrorMessage(body, resp.statusText || 'Unauthorized'),
      };
    }

    // ONLY downgrade stored tier to "free" on real playback control requests
    // (play, pause, next, previous, volume, device transfer) when Spotify
    // explicitly returns HTTP 403 with error.reason === "PREMIUM_REQUIRED".
    if (
      resp.status === 403 &&
      isSpotifyPlaybackControlRequest(endpoint, init.method) &&
      isPremiumRequiredError(resp.status, body)
    ) {
      const errMsg = extractSpotifyErrorMessage(body, 'Premium required');
      downgradeStoredTierToFree();
      recordDiagnostic({
        status: 403,
        statusText: resp.statusText || 'Forbidden',
        remoteEnabled: false,
        deviceCount: null,
        errorMessage: errMsg,
        checkedAt: new Date().toISOString(),
      });
      return { ok: false, reason: 'premium_required', status: 403, message: errMsg };
    }

    if (resp.status === 404) {
      return {
        ok: false,
        reason: 'no_device',
        status: 404,
        message: extractSpotifyErrorMessage(body, 'No active Spotify device'),
      };
    }

    if (resp.status === 429) {
      return {
        ok: false,
        reason: 'rate_limited',
        status: 429,
        message: extractSpotifyErrorMessage(body, 'Rate limited'),
      };
    }

    if (!resp.ok) {
      return {
        ok: false,
        reason: 'api_error',
        status: resp.status,
        message: extractSpotifyErrorMessage(body, resp.statusText || 'Spotify API error'),
      };
    }

    return { ok: true, data: body as T, status: resp.status };
  } catch (err) {
    return {
      ok: false,
      reason: 'network',
      message: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export async function fetchSpotifyProfile(): Promise<SpotifyApiResult<SpotifyProfile>> {
  const res = await spotifyApiFetch<Record<string, unknown>>('/me');
  if (!res.ok) {
    // Do NOT overwrite stored "premium" tier on 403/401/404/network errors!
    return res;
  }

  const raw = res.data;
  if (!raw || typeof raw !== 'object') {
    return {
      ok: false,
      reason: 'api_error',
      status: res.status ?? 200,
      message: 'Empty /v1/me profile response.',
    };
  }

  // Spotify removed `product` from GET /v1/me in Feb 2026 — default any 200 OK
  // profile response to "premium" so full Spotify Connect remote controls are enabled.
  const profile: SpotifyProfile = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : 'spotify-user',
    displayName:
      typeof raw.display_name === 'string' && raw.display_name.trim()
        ? raw.display_name.trim()
        : 'Spotify Account',
    product: 'premium',
  };
  saveSpotifyProfile(profile);
  notifyTierChange(profile.product);
  return { ok: true, data: profile, status: 200 };
}

export interface SpotifyTierCheckPayload {
  profile: SpotifyProfile;
  deviceCount: number;
  diagnostic: SpotifyCheckDiagnostic;
}

/**
 * Performs a real check against GET /v1/me (and GET /v1/me/player/devices on 200 OK).
 * Defaults to "premium" (Remote enabled) on 200 OK without checking the removed `product`
 * field, and records a clean diagnostic snapshot e.g.:
 *   "API: 200 OK · Remote enabled · devices: 2"
 */
export async function checkSpotifyTierAndDevices(): Promise<
  SpotifyApiResult<SpotifyTierCheckPayload>
> {
  const meRes = await spotifyApiFetch<Record<string, unknown>>('/me');
  const checkedAt = new Date().toISOString();

  if (!meRes.ok) {
    recordDiagnostic({
      status: meRes.status ?? null,
      statusText: null,
      remoteEnabled: null,
      deviceCount: null,
      errorMessage: meRes.message || meRes.reason,
      checkedAt,
    });
    return meRes;
  }

  const raw = meRes.data;
  if (!raw || typeof raw !== 'object') {
    const diag: SpotifyCheckDiagnostic = {
      status: meRes.status ?? 200,
      statusText: 'OK',
      remoteEnabled: null,
      deviceCount: null,
      errorMessage: 'Empty /v1/me response',
      checkedAt,
    };
    recordDiagnostic(diag);
    return { ok: false, reason: 'api_error', status: 200, message: 'Empty /v1/me response' };
  }

  const profile: SpotifyProfile = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : 'spotify-user',
    displayName:
      typeof raw.display_name === 'string' && raw.display_name.trim()
        ? raw.display_name.trim()
        : 'Spotify Account',
    product: 'premium',
  };
  saveSpotifyProfile(profile);
  notifyTierChange(profile.product);

  // Count available Spotify Connect devices (204/404 simply means 0 active devices)
  const devicesRes = await fetchSpotifyDevices();
  const deviceCount = devicesRes.ok ? devicesRes.data.length : 0;

  const diagnostic: SpotifyCheckDiagnostic = {
    status: 200,
    statusText: 'OK',
    remoteEnabled: true,
    deviceCount,
    errorMessage: null,
    checkedAt,
  };
  recordDiagnostic(diagnostic);

  return {
    ok: true,
    data: { profile, deviceCount, diagnostic },
    status: 200,
  };
}

export async function fetchSpotifyPlayback(): Promise<
  SpotifyApiResult<SpotifyPlaybackState | null>
> {
  const res = await spotifyApiFetch<unknown>('/me/player');
  if (!res.ok) return res;
  if (res.data === undefined) {
    return { ok: true, data: null };
  }
  return { ok: true, data: normalizePlaybackState(res.data) };
}

export async function fetchSpotifyDevices(): Promise<SpotifyApiResult<SpotifyDevice[]>> {
  const res = await spotifyApiFetch<unknown>('/me/player/devices');
  if (!res.ok) return res;
  return { ok: true, data: normalizeDevices(res.data) };
}

export async function spotifyPlay(
  deviceId?: string | null,
  contextUri?: string,
): Promise<SpotifyApiResult<void>> {
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  const body = contextUri ? JSON.stringify({ context_uri: contextUri }) : undefined;
  return spotifyApiFetch<void>(`/me/player/play${query}`, {
    method: 'PUT',
    body,
  });
}

export async function spotifyPause(deviceId?: string | null): Promise<SpotifyApiResult<void>> {
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  return spotifyApiFetch<void>(`/me/player/pause${query}`, { method: 'PUT' });
}

export async function spotifyNext(deviceId?: string | null): Promise<SpotifyApiResult<void>> {
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  return spotifyApiFetch<void>(`/me/player/next${query}`, { method: 'POST' });
}

export async function spotifyPrevious(deviceId?: string | null): Promise<SpotifyApiResult<void>> {
  const query = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : '';
  return spotifyApiFetch<void>(`/me/player/previous${query}`, { method: 'POST' });
}

export async function spotifySetVolume(
  volumePercent: number,
  deviceId?: string | null,
): Promise<SpotifyApiResult<void>> {
  const clamped = Math.min(100, Math.max(0, Math.round(volumePercent)));
  const params = new URLSearchParams({ volume_percent: String(clamped) });
  if (deviceId) params.set('device_id', deviceId);
  return spotifyApiFetch<void>(`/me/player/volume?${params.toString()}`, { method: 'PUT' });
}

export async function spotifyTransferDevice(
  deviceId: string,
  play = true,
): Promise<SpotifyApiResult<void>> {
  return spotifyApiFetch<void>('/me/player', {
    method: 'PUT',
    body: JSON.stringify({ device_ids: [deviceId], play }),
  });
}

/**
 * Launches a Spotify playlist via native deep link (`spotify:playlist:{id}`),
 * automatically falling back to `https://open.spotify.com/playlist/{id}` in a new tab
 * if the browser stays focused (native app not installed or protocol blocked).
 */
export function launchSpotifyPlaylistDeepLink(playlistId: string): () => void {
  const links = buildSpotifyDeepLinks(playlistId);
  if (!links || typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  // Trigger native protocol URI via temporary anchor click (never navigates top-level iframe away)
  const link = document.createElement('a');
  link.href = links.appUri;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();

  let settled = false;
  const onBlur = () => {
    settled = true;
    cleanup();
  };
  const onVis = () => {
    if (document.hidden) {
      settled = true;
      cleanup();
    }
  };

  const timerId = window.setTimeout(() => {
    cleanup();
    if (!settled && !document.hidden) {
      const webLink = document.createElement('a');
      webLink.href = links.webUrl;
      webLink.target = '_blank';
      webLink.rel = 'noopener noreferrer';
      webLink.style.display = 'none';
      document.body.appendChild(webLink);
      webLink.click();
      webLink.remove();
    }
  }, 950);

  const cleanup = () => {
    window.clearTimeout(timerId);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVis);
  };

  window.addEventListener('blur', onBlur, { once: true });
  document.addEventListener('visibilitychange', onVis);
  return cleanup;
}
