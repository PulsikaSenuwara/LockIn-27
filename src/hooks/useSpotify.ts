import { useCallback, useEffect, useRef, useState } from 'react';
import {
  SPOTIFY_AUTH_KEY_PREFIX,
  checkSpotifyTierAndDevices,
  clearSpotifyAuth,
  exchangeSpotifyCode,
  getStoredSpotifyTier,
  isSpotifyConfigured,
  isTokenExpiringSoon,
  isTrustedOAuthOrigin,
  loadSpotifyDiagnostic,
  loadSpotifyProfile,
  loadSpotifyToken,
  prepareSpotifyAuthUrl,
  refreshSpotifyAccessToken,
  restoreSpotifyFromCloudRefreshToken,
  setActiveSpotifyUserId,
  subscribeSpotifyDiagnostic,
  subscribeSpotifyRefreshToken,
  subscribeSpotifyTier,
  type SpotifyCheckDiagnostic,
} from '../lib/spotify';
import { saveCloudSpotifyRefreshToken } from '../lib/supabase';
import type { SpotifyProfile, SpotifyTier } from '../types/lockin';

export interface UseSpotifyAuthOptions {
  userId?: string | null;
  authLoading?: boolean;
  cloudRefreshToken?: string | null;
  cloudSettingsLoaded?: boolean;
  onCloudRefreshTokenChange?: (token: string | null) => void;
}

export interface UseSpotifyAuthResult {
  configured: boolean;
  tier: SpotifyTier;
  profile: SpotifyProfile | null;
  connecting: boolean;
  checking: boolean;
  lastCheck: SpotifyCheckDiagnostic | null;
  error: string | null;
  connect: () => Promise<void>;
  disconnect: () => void;
  refreshProfile: () => Promise<void>;
  recheckTier: () => Promise<void>;
}

/**
 * Manages Spotify OAuth 2.0 PKCE connection state (popup inside iframe + top-level redirect fallback).
 * - Scopes tokens per Supabase `user.id` (`lockin_spotify_auth_${userId}`) so Sign Out -> Sign In
 *   restores immediately without losing tokens.
 * - Syncs `refresh_token` securely to the user's private RLS-protected `app_settings.spotify_refresh_token`
 *   so connecting once on PC automatically stays connected on mobile browsers and the Android APK.
 * - Clears `app_settings.spotify_refresh_token` ONLY on explicit user "Disconnect" click.
 */
export function useSpotifyAuth(options: UseSpotifyAuthOptions = {}): UseSpotifyAuthResult {
  const {
    userId = null,
    authLoading = false,
    cloudRefreshToken = null,
    cloudSettingsLoaded = false,
    onCloudRefreshTokenChange,
  } = options;

  // Keep module scope synchronized immediately so all Spotify API calls target the active user key
  setActiveSpotifyUserId(userId);

  const configured = isSpotifyConfigured();
  const [tier, setTier] = useState<SpotifyTier>(() => getStoredSpotifyTier(userId));
  const [profile, setProfile] = useState<SpotifyProfile | null>(() => loadSpotifyProfile(userId));
  const [lastCheck, setLastCheck] = useState<SpotifyCheckDiagnostic | null>(() =>
    loadSpotifyDiagnostic(userId),
  );
  const [connecting, setConnecting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const restoredCloudKeyRef = useRef<string | null>(null);
  const uploadedLocalKeyRef = useRef<string | null>(null);
  const onCloudTokenChangeRef = useRef(onCloudRefreshTokenChange);
  onCloudTokenChangeRef.current = onCloudRefreshTokenChange;

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const syncFromStorage = useCallback(() => {
    setTier(getStoredSpotifyTier(userId));
    setProfile(loadSpotifyProfile(userId));
    setLastCheck(loadSpotifyDiagnostic(userId));
  }, [userId]);

  // Subscribe to PKCE refresh_token emissions (initial OAuth exchange + refresh rotations)
  // and persist them immediately to the user's private Supabase `app_settings.spotify_refresh_token`.
  useEffect(() => {
    return subscribeSpotifyRefreshToken((nextRefreshToken, tokenUserId) => {
      const targetUid = tokenUserId ?? userId;
      if (!targetUid || !nextRefreshToken) return;
      onCloudTokenChangeRef.current?.(nextRefreshToken);
      void saveCloudSpotifyRefreshToken(targetUid, nextRefreshToken);
    });
  }, [userId]);

  // Whenever the signed-in Supabase user changes (e.g., Sign Out -> Sign In), restore that user's
  // scoped Spotify session immediately and silently refresh expired access tokens via refresh_token.
  useEffect(() => {
    setActiveSpotifyUserId(userId);
    setError(null);
    restoredCloudKeyRef.current = null;
    uploadedLocalKeyRef.current = null;
    syncFromStorage();

    if (authLoading) return;
    const storedToken = loadSpotifyToken(userId);
    if (!storedToken) return;

    let active = true;
    if (isTokenExpiringSoon(storedToken) && storedToken.refreshToken) {
      void refreshSpotifyAccessToken().then(() => {
        if (!active) return;
        syncFromStorage();
      });
    }
    return () => {
      active = false;
    };
  }, [userId, authLoading, syncFromStorage]);

  // Cross-device cloud sync:
  // 1) If signed in on a new device (or local token is missing/expired) and `app_settings.spotify_refresh_token`
  //    exists, automatically exchange it via PKCE refresh_token for a fresh access token.
  // 2) If local already has a refresh token but cloud doesn't yet, upload it once to Supabase.
  useEffect(() => {
    if (!userId || authLoading || !cloudSettingsLoaded || !configured) return;

    const localToken = loadSpotifyToken(userId);

    if (cloudRefreshToken) {
      if (localToken && !isTokenExpiringSoon(localToken)) {
        return;
      }
      const attemptKey = `${userId}:${cloudRefreshToken}`;
      if (restoredCloudKeyRef.current === attemptKey) {
        return;
      }
      restoredCloudKeyRef.current = attemptKey;

      let active = true;
      setActiveSpotifyUserId(userId);
      void restoreSpotifyFromCloudRefreshToken(cloudRefreshToken, userId).then((restored) => {
        if (!active || !restored) return;
        syncFromStorage();
        if (!loadSpotifyProfile(userId)) {
          void checkSpotifyTierAndDevices().then(() => {
            if (!active) return;
            syncFromStorage();
          });
        }
      });
      return () => {
        active = false;
      };
    }

    // Local device already has a valid refresh_token while cloud row is empty -> back it up to Supabase
    if (localToken?.refreshToken) {
      const uploadKey = `${userId}:${localToken.refreshToken}`;
      if (uploadedLocalKeyRef.current !== uploadKey) {
        uploadedLocalKeyRef.current = uploadKey;
        onCloudTokenChangeRef.current?.(localToken.refreshToken);
        void saveCloudSpotifyRefreshToken(userId, localToken.refreshToken);
      }
    }
  }, [userId, authLoading, cloudSettingsLoaded, cloudRefreshToken, configured, syncFromStorage]);

  // Subscribe to tier & diagnostic changes (e.g. 200 OK /v1/me check or explicit 403 PREMIUM_REQUIRED)
  useEffect(() => {
    const unsubTier = subscribeSpotifyTier((nextTier) => {
      setTier(nextTier);
      setProfile(loadSpotifyProfile(userId));
    });
    const unsubDiag = subscribeSpotifyDiagnostic((nextDiag) => {
      setLastCheck(nextDiag);
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key && (e.key.includes('spotify') || e.key.startsWith(SPOTIFY_AUTH_KEY_PREFIX))) {
        syncFromStorage();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsubTier();
      unsubDiag();
      window.removeEventListener('storage', onStorage);
    };
  }, [userId, syncFromStorage]);

  // Handle top-level OAuth PKCE redirect callback (standalone PWA or COOP-severed tab).
  // Waits until Supabase authLoading finishes so tokens save directly under lockin_spotify_auth_${user.id}.
  useEffect(() => {
    if (typeof window === 'undefined' || authLoading) return;
    if (window.opener && window.opener !== window) return;

    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    const oauthError = params.get('error');

    if (!code && !oauthError) return;
    if (!state) return;

    // Strip OAuth query parameters immediately so refresh never replays code
    const cleanUrl = `${window.location.pathname}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);

    if (oauthError) {
      setError(
        oauthError === 'access_denied'
          ? 'Spotify authorization was cancelled.'
          : `Spotify authorization error: ${oauthError}`,
      );
      return;
    }

    if (code) {
      let active = true;
      setActiveSpotifyUserId(userId);
      setConnecting(true);
      setError(null);
      void exchangeSpotifyCode(code, state).then((res) => {
        if (!active) return;
        setConnecting(false);
        if (res.ok) {
          if (res.profile) {
            setProfile(res.profile);
            setTier(res.profile.product);
          } else {
            syncFromStorage();
          }
          setLastCheck(loadSpotifyDiagnostic(userId));
        } else {
          setError(res.error);
        }
      });
      return () => {
        active = false;
      };
    }
  }, [userId, authLoading, syncFromStorage]);

  // Listen for popup PKCE callback message from exact same origin & popup window
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin, window.location.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      const payload = event.data as
        | { type?: string; code?: string | null; state?: string | null; error?: string | null }
        | undefined;
      if (!payload || payload.type !== 'SPOTIFY_PKCE_CALLBACK') return;

      stopPolling();
      popupRef.current = null;

      if (payload.error) {
        setConnecting(false);
        setError(
          payload.error === 'access_denied'
            ? 'Spotify authorization was cancelled.'
            : `Spotify error: ${payload.error}`,
        );
        return;
      }

      if (payload.code && payload.state) {
        setActiveSpotifyUserId(userId);
        setError(null);
        void exchangeSpotifyCode(payload.code, payload.state).then((res) => {
          setConnecting(false);
          if (res.ok) {
            if (res.profile) {
              setProfile(res.profile);
              setTier(res.profile.product);
            } else {
              syncFromStorage();
            }
            setLastCheck(loadSpotifyDiagnostic(userId));
          } else {
            setError(res.error);
          }
        });
      } else {
        setConnecting(false);
        setError('Incomplete Spotify callback response.');
      }
    };

    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      stopPolling();
    };
  }, [userId, stopPolling, syncFromStorage]);

  const connect = useCallback(async () => {
    if (!configured) {
      setError(
        'Spotify Client ID not configured yet — offline ambient & deep-link launchers still work.',
      );
      return;
    }
    setActiveSpotifyUserId(userId);
    setError(null);
    setConnecting(true);
    try {
      const authUrl = await prepareSpotifyAuthUrl();
      const inIframe = window.self !== window.top;
      const popup = window.open(authUrl, 'lockin27_spotify_oauth', 'width=520,height=720');

      if (!popup) {
        if (!inIframe) {
          // Standalone PWA fallback when popups are blocked
          window.location.assign(authUrl);
          return;
        }
        setConnecting(false);
        setError('Please allow popups for this site to connect Spotify.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(() => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        // Re-check localStorage in case COOP severed window.opener
        const token = loadSpotifyToken(userId);
        if (token) {
          syncFromStorage();
          if (userId && token.refreshToken) {
            onCloudTokenChangeRef.current?.(token.refreshToken);
            void saveCloudSpotifyRefreshToken(userId, token.refreshToken);
          }
        }
      }, 500);
    } catch (err) {
      setConnecting(false);
      setError(err instanceof Error ? err.message : 'Unable to start Spotify sign-in.');
    }
  }, [configured, userId, stopPolling, syncFromStorage]);

  const disconnect = useCallback(() => {
    stopPolling();
    popupRef.current = null;
    clearSpotifyAuth(userId);
    restoredCloudKeyRef.current = null;
    uploadedLocalKeyRef.current = null;
    onCloudTokenChangeRef.current?.(null);
    if (userId) {
      void saveCloudSpotifyRefreshToken(userId, null);
    }
    setTier('disconnected');
    setProfile(null);
    setLastCheck(null);
    setError(null);
    setConnecting(false);
    setChecking(false);
  }, [userId, stopPolling]);

  const recheckTier = useCallback(async () => {
    setActiveSpotifyUserId(userId);
    if (!loadSpotifyToken(userId)) return;
    setChecking(true);
    setError(null);
    try {
      const res = await checkSpotifyTierAndDevices();
      if (res.ok) {
        setProfile(res.data.profile);
        setTier(res.data.profile.product);
        setLastCheck(res.data.diagnostic);
      } else {
        // Keep existing stored tier intact on non-200 errors; surface exact diagnostic
        setLastCheck(loadSpotifyDiagnostic(userId));
      }
    } finally {
      setChecking(false);
    }
  }, [userId]);

  return {
    configured,
    tier,
    profile,
    connecting,
    checking,
    lastCheck,
    error,
    connect,
    disconnect,
    refreshProfile: recheckTier,
    recheckTier,
  };
}
