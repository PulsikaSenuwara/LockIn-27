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

const SPOTIFY_TOKEN_KEY = 'lockin27:v1:spotify_tokens';
const SPOTIFY_PROFILE_KEY = 'lockin27:v1:spotify_profile';
const SPOTIFY_PKCE_KEY = 'lockin27:v1:spotify_pkce';
const PKCE_TTL_MS = 15 * 60 * 1000;

const SAFE_PLAYLIST_ID_RE = /^[A-Za-z0-9]{10,40}$/;
const STRICT_BASE62_PLAYLIST_ID_RE = /^[A-Za-z0-9]{22}$/;

interface PkcePendingRecord {
  codeVerifier: string;
  state: string;
  createdAt: number;
}

export type SpotifyApiResult<T = void> =
  | { ok: true; data: T }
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
    return typeof raw === 'string' ? raw.trim() : '';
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

export function detectSpotifyTier(mePayload: unknown): 'premium' | 'free' {
  if (!mePayload || typeof mePayload !== 'object') return 'free';
  const product = (mePayload as { product?: unknown }).product;
  return typeof product === 'string' && product.toLowerCase() === 'premium' ? 'premium' : 'free';
}

export function isPremiumRequiredError(status: number, body: unknown): boolean {
  if (status !== 403) return false;
  if (!body || typeof body !== 'object') return true;
  const errObj = (body as { error?: { reason?: unknown; message?: unknown } }).error;
  if (!errObj || typeof errObj !== 'object') return true;
  if (typeof errObj.reason === 'string' && errObj.reason.toUpperCase() === 'PREMIUM_REQUIRED') {
    return true;
  }
  if (typeof errObj.message === 'string' && errObj.message.toLowerCase().includes('premium')) {
    return true;
  }
  return false;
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
// Local Storage Helpers (Tokens, Profile, Single-Use PKCE Verifier/State)
// ============================================================================

export function loadSpotifyToken(): SpotifyTokenRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SPOTIFY_TOKEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SpotifyTokenRecord>;
    if (typeof parsed.accessToken !== 'string' || !parsed.accessToken) return null;
    if (typeof parsed.expiresAt !== 'number' || !Number.isFinite(parsed.expiresAt)) return null;
    return {
      accessToken: parsed.accessToken,
      refreshToken: typeof parsed.refreshToken === 'string' ? parsed.refreshToken : undefined,
      expiresAt: parsed.expiresAt,
      scope: typeof parsed.scope === 'string' ? parsed.scope : undefined,
      tokenType: typeof parsed.tokenType === 'string' ? parsed.tokenType : 'Bearer',
    };
  } catch {
    return null;
  }
}

function saveSpotifyToken(record: SpotifyTokenRecord): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SPOTIFY_TOKEN_KEY, JSON.stringify(record));
  } catch {
    // Ignore restricted storage
  }
}

export function loadSpotifyProfile(): SpotifyProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SPOTIFY_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SpotifyProfile>;
    if (typeof parsed.id !== 'string' || !parsed.id) return null;
    return {
      id: parsed.id,
      displayName: typeof parsed.displayName === 'string' && parsed.displayName ? parsed.displayName : 'Spotify User',
      product: parsed.product === 'premium' ? 'premium' : 'free',
    };
  } catch {
    return null;
  }
}

export function saveSpotifyProfile(profile: SpotifyProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SPOTIFY_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore restricted storage
  }
}

export function getStoredSpotifyTier(): SpotifyTier {
  const token = loadSpotifyToken();
  if (!token) return 'disconnected';
  const profile = loadSpotifyProfile();
  return profile?.product === 'premium' ? 'premium' : 'free';
}

export function clearSpotifyAuth(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SPOTIFY_TOKEN_KEY);
    window.localStorage.removeItem(SPOTIFY_PROFILE_KEY);
    window.localStorage.removeItem(SPOTIFY_PKCE_KEY);
  } catch {
    // Ignore restricted storage
  }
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
): Promise<{ ok: true; profile: SpotifyProfile } | { ok: false; error: string }> {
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

    const profileRes = await fetchSpotifyProfile();
    if (profileRes.ok) {
      return { ok: true, profile: profileRes.data };
    }

    // Fallback free profile if /v1/me is temporarily unreachable
    const fallbackProfile: SpotifyProfile = {
      id: 'spotify-user',
      displayName: 'Spotify Account',
      product: 'free',
    };
    saveSpotifyProfile(fallbackProfile);
    return { ok: true, profile: fallbackProfile };
  } catch {
    return { ok: false, error: 'Network error while connecting to Spotify.' };
  }
}

let inFlightRefresh: Promise<SpotifyTokenRecord | null> | null = null;

export async function refreshSpotifyAccessToken(): Promise<SpotifyTokenRecord | null> {
  if (inFlightRefresh) return inFlightRefresh;

  inFlightRefresh = (async () => {
    const clientId = getSpotifyClientId();
    const current = loadSpotifyToken();
    if (!clientId || !current?.refreshToken) {
      return null;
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
          refresh_token: current.refreshToken,
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        scope?: string;
        token_type?: string;
      };

      if (!resp.ok || !data.access_token) {
        if (resp.status === 400 || resp.status === 401) {
          clearSpotifyAuth();
        }
        return null;
      }

      const updated: SpotifyTokenRecord = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token ?? current.refreshToken,
        expiresAt: Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000,
        scope: data.scope ?? current.scope,
        tokenType: data.token_type || 'Bearer',
      };
      saveSpotifyToken(updated);
      return updated;
    } catch {
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

async function getValidAccessToken(): Promise<string | null> {
  const token = loadSpotifyToken();
  if (!token) return null;
  if (!isTokenExpiringSoon(token)) {
    return token.accessToken;
  }
  const refreshed = await refreshSpotifyAccessToken();
  return refreshed?.accessToken ?? null;
}

// ============================================================================
// Tier Downgrade Event Bus (e.g., on 403 PREMIUM_REQUIRED)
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

export function downgradeStoredTierToFree(): void {
  const existing = loadSpotifyProfile();
  if (existing && existing.product !== 'free') {
    saveSpotifyProfile({ ...existing, product: 'free' });
  }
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
    return { ok: false, reason: 'unauthenticated' };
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
      return { ok: true, data: undefined as T };
    }

    if (resp.status === 401 && !retried) {
      const refreshed = await refreshSpotifyAccessToken();
      if (refreshed) {
        return spotifyApiFetch<T>(endpoint, init, true);
      }
      clearSpotifyAuth();
      notifyTierChange('disconnected');
      return { ok: false, reason: 'unauthenticated', status: 401 };
    }

    const body = await resp.json().catch(() => null);

    if (resp.status === 403 && isPremiumRequiredError(resp.status, body)) {
      downgradeStoredTierToFree();
      return { ok: false, reason: 'premium_required', status: 403 };
    }

    if (resp.status === 404) {
      return { ok: false, reason: 'no_device', status: 404 };
    }

    if (resp.status === 429) {
      return { ok: false, reason: 'rate_limited', status: 429 };
    }

    if (!resp.ok) {
      const errMsg =
        body && typeof body === 'object' && 'error' in body
          ? String((body as { error?: { message?: unknown } }).error?.message ?? 'Spotify API error')
          : 'Spotify API error';
      return { ok: false, reason: 'api_error', status: resp.status, message: errMsg };
    }

    return { ok: true, data: body as T };
  } catch {
    return { ok: false, reason: 'network' };
  }
}

export async function fetchSpotifyProfile(): Promise<SpotifyApiResult<SpotifyProfile>> {
  const res = await spotifyApiFetch<Record<string, unknown>>('/me');
  if (!res.ok) return res;

  const raw = res.data;
  const profile: SpotifyProfile = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : 'spotify-user',
    displayName:
      typeof raw.display_name === 'string' && raw.display_name.trim()
        ? raw.display_name.trim()
        : 'Spotify Account',
    product: detectSpotifyTier(raw),
  };
  saveSpotifyProfile(profile);
  notifyTierChange(profile.product);
  return { ok: true, data: profile };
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
