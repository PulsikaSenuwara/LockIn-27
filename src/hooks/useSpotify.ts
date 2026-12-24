import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearSpotifyAuth,
  exchangeSpotifyCode,
  fetchSpotifyProfile,
  getStoredSpotifyTier,
  isSpotifyConfigured,
  isTrustedOAuthOrigin,
  loadSpotifyProfile,
  loadSpotifyToken,
  prepareSpotifyAuthUrl,
  subscribeSpotifyTier,
} from '../lib/spotify';
import type { SpotifyProfile, SpotifyTier } from '../types/lockin';

export interface UseSpotifyAuthResult {
  configured: boolean;
  tier: SpotifyTier;
  profile: SpotifyProfile | null;
  connecting: boolean;
  error: string | null;
  connect: () => Promise<void>;
  disconnect: () => void;
  refreshProfile: () => Promise<void>;
}

/**
 * Manages Spotify OAuth 2.0 PKCE connection state (popup inside iframe + top-level redirect fallback).
 * Strictly validates same-origin postMessage + single-use CSRF state before exchanging code.
 */
export function useSpotifyAuth(): UseSpotifyAuthResult {
  const configured = isSpotifyConfigured();
  const [tier, setTier] = useState<SpotifyTier>(() => getStoredSpotifyTier());
  const [profile, setProfile] = useState<SpotifyProfile | null>(() => loadSpotifyProfile());
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const syncFromStorage = useCallback(() => {
    setTier(getStoredSpotifyTier());
    setProfile(loadSpotifyProfile());
  }, []);

  // Subscribe to tier changes (e.g. automatic downgrade to Free on 403 PREMIUM_REQUIRED)
  useEffect(() => {
    const unsub = subscribeSpotifyTier((nextTier) => {
      setTier(nextTier);
      setProfile(loadSpotifyProfile());
    });
    const onStorage = (e: StorageEvent) => {
      if (e.key && e.key.includes('spotify')) {
        syncFromStorage();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsub();
      window.removeEventListener('storage', onStorage);
    };
  }, [syncFromStorage]);

  // Handle top-level OAuth PKCE redirect callback (standalone PWA or COOP-severed tab)
  useEffect(() => {
    if (typeof window === 'undefined') return;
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
      setConnecting(true);
      setError(null);
      void exchangeSpotifyCode(code, state).then((res) => {
        if (!active) return;
        setConnecting(false);
        if (res.ok) {
          setProfile(res.profile);
          setTier(res.profile.product);
        } else {
          setError(res.error);
        }
      });
      return () => {
        active = false;
      };
    }
  }, []);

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
        setError(null);
        void exchangeSpotifyCode(payload.code, payload.state).then((res) => {
          setConnecting(false);
          if (res.ok) {
            setProfile(res.profile);
            setTier(res.profile.product);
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
  }, [stopPolling]);

  const connect = useCallback(async () => {
    if (!configured) {
      setError(
        'Spotify Client ID not configured yet — offline ambient & deep-link launchers still work.',
      );
      return;
    }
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
        if (loadSpotifyToken()) {
          syncFromStorage();
        }
      }, 500);
    } catch (err) {
      setConnecting(false);
      setError(err instanceof Error ? err.message : 'Unable to start Spotify sign-in.');
    }
  }, [configured, stopPolling, syncFromStorage]);

  const disconnect = useCallback(() => {
    stopPolling();
    popupRef.current = null;
    clearSpotifyAuth();
    setTier('disconnected');
    setProfile(null);
    setError(null);
    setConnecting(false);
  }, [stopPolling]);

  const refreshProfile = useCallback(async () => {
    if (!loadSpotifyToken()) return;
    const res = await fetchSpotifyProfile();
    if (res.ok) {
      setProfile(res.data);
      setTier(res.data.product);
    }
  }, []);

  return {
    configured,
    tier,
    profile,
    connecting,
    error,
    connect,
    disconnect,
    refreshProfile,
  };
}
