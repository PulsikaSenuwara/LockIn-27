import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SPOTIFY_BANNER_DISMISSED_KEY,
  SPOTIFY_SCOPES,
  buildSpotifyDeepLinks,
  checkSpotifyTierAndDevices,
  clearSpotifyAuth,
  detectSpotifyTier,
  formatSpotifyDiagnostic,
  getSpotifyAuthStorageKey,
  getStoredSpotifyTier,
  isPremiumRequiredError,
  isSpotifyPlaybackControlRequest,
  isTokenExpiringSoon,
  isTrustedOAuthOrigin,
  loadSpotifyBannerDismissed,
  loadSpotifyDiagnostic,
  loadSpotifyProfile,
  loadSpotifyToken,
  normalizeDevices,
  normalizePlaybackState,
  parseSpotifyPlaylistInput,
  refreshSpotifyAccessToken,
  restoreSpotifyFromCloudRefreshToken,
  saveSpotifyBannerDismissed,
  saveSpotifyProfile,
  saveSpotifyToken,
  setActiveSpotifyUserId,
  shouldShowSpotifyConnectBanner,
  spotifyNext,
  spotifyPause,
  spotifyPlay,
  spotifySetVolume,
  subscribeSpotifyRefreshToken,
} from './spotify';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

function withMockBrowserEnv(
  fetchImpl: typeof fetch,
  run: () => Promise<void>,
): Promise<void> {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevFetch = globalThis.fetch;
  const prevClientId = process.env.VITE_SPOTIFY_CLIENT_ID;

  const storage = createMemoryStorage();
  (globalThis as Record<string, unknown>).window = {
    localStorage: storage,
    location: { origin: 'https://lockin27.vercel.app' },
  };
  globalThis.fetch = fetchImpl;
  process.env.VITE_SPOTIFY_CLIENT_ID = 'test-spotify-client-id';

  return run().finally(() => {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
    globalThis.fetch = prevFetch;
    if (prevClientId === undefined) {
      delete process.env.VITE_SPOTIFY_CLIENT_ID;
    } else {
      process.env.VITE_SPOTIFY_CLIENT_ID = prevClientId;
    }
  });
}

test('SPOTIFY_SCOPES contains the exact 4 required PKCE scopes', () => {
  assert.equal(
    SPOTIFY_SCOPES,
    'user-read-private user-read-playback-state user-modify-playback-state user-read-currently-playing',
  );
});

test('parseSpotifyPlaylistInput parses open.spotify.com URLs, localized paths, URIs, and raw 22-char IDs', () => {
  assert.equal(
    parseSpotifyPlaylistInput('https://open.spotify.com/playlist/37i9dQZF1DX8Uebhn9wzrS?si=abc123def'),
    '37i9dQZF1DX8Uebhn9wzrS',
  );
  assert.equal(
    parseSpotifyPlaylistInput('https://open.spotify.com/intl-en/playlist/37i9dQZF1DX8Uebhn9wzrS/'),
    '37i9dQZF1DX8Uebhn9wzrS',
  );
  assert.equal(
    parseSpotifyPlaylistInput('spotify:playlist:37i9dQZF1DX8Uebhn9wzrS'),
    '37i9dQZF1DX8Uebhn9wzrS',
  );
  assert.equal(
    parseSpotifyPlaylistInput('spotify:user:someone:playlist:37i9dQZF1DX8Uebhn9wzrS'),
    '37i9dQZF1DX8Uebhn9wzrS',
  );
  assert.equal(
    parseSpotifyPlaylistInput('37i9dQZF1DX8Uebhn9wzrS'),
    '37i9dQZF1DX8Uebhn9wzrS',
  );
});

test('parseSpotifyPlaylistInput rejects malicious, non-Spotify, and non-playlist inputs', () => {
  assert.equal(parseSpotifyPlaylistInput(''), null);
  assert.equal(parseSpotifyPlaylistInput('javascript:alert(1)'), null);
  assert.equal(parseSpotifyPlaylistInput('https://evil.example/playlist/37i9dQZF1DX8Uebhn9wzrS'), null);
  assert.equal(parseSpotifyPlaylistInput('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT'), null);
  assert.equal(parseSpotifyPlaylistInput('spotify:track:4cOdK2wGLETKBW3PvgPWqT'), null);
  assert.equal(parseSpotifyPlaylistInput('not-a-valid-id'), null);
});

test('buildSpotifyDeepLinks builds safe native and web links and rejects unsafe IDs', () => {
  assert.deepEqual(buildSpotifyDeepLinks('37i9dQZF1DX8Uebhn9wzrS'), {
    appUri: 'spotify:playlist:37i9dQZF1DX8Uebhn9wzrS',
    webUrl: 'https://open.spotify.com/playlist/37i9dQZF1DX8Uebhn9wzrS',
  });
  assert.equal(buildSpotifyDeepLinks('javascript:alert(1)'), null);
  assert.equal(buildSpotifyDeepLinks('../etc/passwd'), null);
});

test('detectSpotifyTier ignores removed product field and playback control guard strictly gates PREMIUM_REQUIRED', () => {
  // Spotify Feb 2026 update: data.product is undefined even for Premium accounts
  assert.equal(detectSpotifyTier({ id: 'u1', display_name: 'Pulsika' }), 'premium');
  assert.equal(detectSpotifyTier({ id: 'u1', product: undefined }), 'premium');
  assert.equal(detectSpotifyTier({ product: 'premium' }), 'premium');
  assert.equal(detectSpotifyTier({ product: 'free' }), 'premium');

  // Playback control request matching (only write controls, never GET /me or GET /me/player)
  assert.equal(isSpotifyPlaybackControlRequest('/me/player/play?device_id=abc', 'PUT'), true);
  assert.equal(isSpotifyPlaybackControlRequest('/me/player/pause', 'PUT'), true);
  assert.equal(isSpotifyPlaybackControlRequest('/me/player/next', 'POST'), true);
  assert.equal(isSpotifyPlaybackControlRequest('/me/player/previous', 'POST'), true);
  assert.equal(isSpotifyPlaybackControlRequest('/me/player/volume?volume_percent=50', 'PUT'), true);
  assert.equal(isSpotifyPlaybackControlRequest('/me/player', 'PUT'), true);
  assert.equal(isSpotifyPlaybackControlRequest('/me/player', 'GET'), false);
  assert.equal(isSpotifyPlaybackControlRequest('/me/player/devices', 'GET'), false);
  assert.equal(isSpotifyPlaybackControlRequest('/me', 'GET'), false);

  // ONLY explicit 403 + error.reason === "PREMIUM_REQUIRED" triggers downgrade
  assert.equal(
    isPremiumRequiredError(403, { error: { status: 403, reason: 'PREMIUM_REQUIRED', message: 'Premium required' } }),
    true,
  );
  // Generic 403 without explicit reason === "PREMIUM_REQUIRED" must NOT downgrade
  assert.equal(isPremiumRequiredError(403, null), false);
  assert.equal(isPremiumRequiredError(403, { error: { status: 403, message: 'User not registered in the Developer Dashboard' } }), false);
  assert.equal(isPremiumRequiredError(403, { error: { status: 403, message: 'Insufficient client scope' } }), false);
  assert.equal(isPremiumRequiredError(403, { error: { status: 403, reason: 'UNKNOWN', message: 'Premium error' } }), false);
  assert.equal(isPremiumRequiredError(404, { error: { reason: 'NO_ACTIVE_DEVICE' } }), false);
  assert.equal(isPremiumRequiredError(401, { error: { message: 'Unauthorized' } }), false);
});

test('formatSpotifyDiagnostic formats 200 OK Remote enabled, HTTP error, and network error cleanly', () => {
  assert.equal(
    formatSpotifyDiagnostic({
      status: 200,
      statusText: 'OK',
      remoteEnabled: true,
      deviceCount: 2,
      errorMessage: null,
      checkedAt: '2026-12-24T00:00:00.000Z',
    }),
    'API: 200 OK · Remote enabled · devices: 2',
  );
  assert.equal(
    formatSpotifyDiagnostic({
      status: 403,
      errorMessage: 'User not registered in the Developer Dashboard',
      checkedAt: '2026-12-24T00:00:00.000Z',
    }),
    'API: 403 · User not registered in the Developer Dashboard',
  );
  assert.equal(
    formatSpotifyDiagnostic({
      status: null,
      errorMessage: 'Failed to fetch',
      checkedAt: '2026-12-24T00:00:00.000Z',
    }),
    'API: Network error · Failed to fetch',
  );
});

test('GET /v1/me 200 OK without product field defaults tier to premium immediately', async () => {
  await withMockBrowserEnv(
    (async (url: string | URL) => {
      const u = String(url);
      if (u.endsWith('/me')) {
        // Spotify Feb 2026 response: no `product` field at all
        return new Response(
          JSON.stringify({ id: 'u1', display_name: 'Pulsika' }),
          { status: 200, statusText: 'OK' },
        );
      }
      if (u.endsWith('/me/player/devices')) {
        return new Response(
          JSON.stringify({
            devices: [
              { id: 'd1', name: 'Desktop', type: 'Computer', is_active: true },
              { id: 'd2', name: 'Pixel', type: 'Smartphone', is_active: false },
            ],
          }),
          { status: 200, statusText: 'OK' },
        );
      }
      return new Response('', { status: 204 });
    }) as typeof fetch,
    async () => {
      window.localStorage.setItem(
        'lockin27:v1:spotify_tokens',
        JSON.stringify({
          accessToken: 'valid-token',
          refreshToken: 'valid-refresh',
          expiresAt: Date.now() + 3_600_000,
          tokenType: 'Bearer',
        }),
      );

      const res = await checkSpotifyTierAndDevices();
      assert.equal(res.ok, true);
      assert.equal(getStoredSpotifyTier(), 'premium');
      assert.equal(loadSpotifyProfile()?.product, 'premium');
      assert.equal(
        formatSpotifyDiagnostic(loadSpotifyDiagnostic()),
        'API: 200 OK · Remote enabled · devices: 2',
      );
    },
  );
});

test('generic 403/404/204/network errors never downgrade stored premium tier to free', async () => {
  await withMockBrowserEnv(
    (async (url: string | URL) => {
      const u = String(url);
      if (u.endsWith('/me')) {
        return new Response(
          JSON.stringify({ error: { status: 403, message: 'Forbidden: generic error' } }),
          { status: 403, statusText: 'Forbidden' },
        );
      }
      if (u.includes('/me/player/play')) {
        return new Response(
          JSON.stringify({ error: { status: 404, reason: 'NO_ACTIVE_DEVICE', message: 'No active device' } }),
          { status: 404, statusText: 'Not Found' },
        );
      }
      if (u.includes('/me/player/pause')) {
        return new Response(null, { status: 204 });
      }
      if (u.includes('/me/player/next')) {
        throw new TypeError('Failed to fetch');
      }
      return new Response('', { status: 500 });
    }) as typeof fetch,
    async () => {
      window.localStorage.setItem(
        'lockin27:v1:spotify_tokens',
        JSON.stringify({
          accessToken: 'valid-token',
          refreshToken: 'valid-refresh',
          expiresAt: Date.now() + 3_600_000,
          tokenType: 'Bearer',
        }),
      );
      saveSpotifyProfile({ id: 'u1', displayName: 'Pulsika', product: 'premium' });

      const checkRes = await checkSpotifyTierAndDevices();
      assert.equal(checkRes.ok, false);
      assert.equal(getStoredSpotifyTier(), 'premium');
      assert.equal(
        formatSpotifyDiagnostic(loadSpotifyDiagnostic()),
        'API: 403 · Forbidden: generic error',
      );

      // 404 NO_ACTIVE_DEVICE on playback keeps premium intact
      const playRes = await spotifyPlay(null);
      assert.equal(playRes.ok, false);
      assert.equal(getStoredSpotifyTier(), 'premium');

      // 204 on pause keeps premium intact
      const pauseRes = await spotifyPause(null);
      assert.equal(pauseRes.ok, true);
      assert.equal(getStoredSpotifyTier(), 'premium');

      // Network/CORS error on next keeps premium intact
      const nextRes = await spotifyNext(null);
      assert.equal(nextRes.ok, false);
      assert.equal(getStoredSpotifyTier(), 'premium');
    },
  );
});

test('401 auto-refreshes access token via refresh_token and retries once cleanly', async () => {
  let meCalls = 0;
  let refreshCalls = 0;

  await withMockBrowserEnv(
    (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.includes('/api/token')) {
        refreshCalls += 1;
        const bodyStr = String(init?.body ?? '');
        assert.ok(bodyStr.includes('grant_type=refresh_token'));
        assert.ok(bodyStr.includes('refresh_token=ref-123'));
        return new Response(
          JSON.stringify({
            access_token: 'fresh-access-token',
            expires_in: 3600,
            token_type: 'Bearer',
          }),
          { status: 200 },
        );
      }
      if (u.endsWith('/me')) {
        meCalls += 1;
        const authHeader = (init?.headers as Record<string, string>)?.Authorization;
        if (meCalls === 1) {
          assert.equal(authHeader, 'Bearer stale-token');
          return new Response(
            JSON.stringify({ error: { status: 401, message: 'The access token expired' } }),
            { status: 401, statusText: 'Unauthorized' },
          );
        }
        assert.equal(authHeader, 'Bearer fresh-access-token');
        return new Response(
          JSON.stringify({ id: 'u1', display_name: 'Pulsika' }),
          { status: 200 },
        );
      }
      if (u.endsWith('/me/player/devices')) {
        return new Response(
          JSON.stringify({
            devices: [{ id: 'dev-1', name: 'Desktop', type: 'Computer', is_active: true }],
          }),
          { status: 200 },
        );
      }
      return new Response('', { status: 404 });
    }) as typeof fetch,
    async () => {
      window.localStorage.setItem(
        'lockin27:v1:spotify_tokens',
        JSON.stringify({
          accessToken: 'stale-token',
          refreshToken: 'ref-123',
          expiresAt: Date.now() + 3_600_000,
          tokenType: 'Bearer',
        }),
      );

      const res = await checkSpotifyTierAndDevices();
      assert.equal(res.ok, true);
      assert.equal(refreshCalls, 1);
      assert.equal(meCalls, 2);
      assert.equal(getStoredSpotifyTier(), 'premium');
      assert.equal(
        formatSpotifyDiagnostic(loadSpotifyDiagnostic()),
        'API: 200 OK · Remote enabled · devices: 1',
      );
    },
  );
});

test('tier downgrades to free ONLY when a playback control request returns 403 PREMIUM_REQUIRED', async () => {
  await withMockBrowserEnv(
    (async (url: string | URL) => {
      const u = String(url);
      if (u.includes('/me/player/volume')) {
        return new Response(
          JSON.stringify({
            error: { status: 403, reason: 'PREMIUM_REQUIRED', message: 'Player command failed: Premium required' },
          }),
          { status: 403 },
        );
      }
      return new Response('', { status: 204 });
    }) as typeof fetch,
    async () => {
      window.localStorage.setItem(
        'lockin27:v1:spotify_tokens',
        JSON.stringify({
          accessToken: 'valid-token',
          refreshToken: 'valid-refresh',
          expiresAt: Date.now() + 3_600_000,
          tokenType: 'Bearer',
        }),
      );
      saveSpotifyProfile({ id: 'u1', displayName: 'User', product: 'premium' });

      const volRes = await spotifySetVolume(50, null);
      assert.equal(volRes.ok, false);
      if (!volRes.ok) {
        assert.equal(volRes.reason, 'premium_required');
      }
      assert.equal(getStoredSpotifyTier(), 'free');
    },
  );
});

test('isTokenExpiringSoon honors expiry buffer cleanly', () => {
  const now = 1_700_000_000_000;
  assert.equal(isTokenExpiringSoon(null, now), true);
  assert.equal(
    isTokenExpiringSoon({ accessToken: 'tok', expiresAt: now + 30_000, tokenType: 'Bearer' }, now),
    true,
  );
  assert.equal(
    isTokenExpiringSoon({ accessToken: 'tok', expiresAt: now + 180_000, tokenType: 'Bearer' }, now),
    false,
  );
});

test('normalizePlaybackState and normalizeDevices sanitize Spotify Web API responses', () => {
  const state = normalizePlaybackState({
    is_playing: true,
    progress_ms: 42000,
    device: { id: 'dev-1', name: 'MacBook Pro', volume_percent: 64 },
    item: {
      id: 'trk-1',
      name: 'Weightless',
      duration_ms: 480000,
      artists: [{ name: 'Marconi Union' }],
      album: {
        name: 'Ambient Works',
        images: [
          { url: 'https://i.scdn.co/image/large', width: 640 },
          { url: 'https://i.scdn.co/image/small', width: 64 },
        ],
      },
    },
  });

  assert.ok(state);
  assert.equal(state.isPlaying, true);
  assert.equal(state.trackName, 'Weightless');
  assert.equal(state.artistName, 'Marconi Union');
  assert.equal(state.albumArtUrl, 'https://i.scdn.co/image/small');
  assert.equal(state.deviceId, 'dev-1');
  assert.equal(state.volumePercent, 64);

  // Reject unsafe non-https album art URL
  const unsafeArt = normalizePlaybackState({
    is_playing: false,
    item: {
      id: 'trk-2',
      name: 'Focus',
      artists: [{ name: 'Artist' }],
      album: { images: [{ url: 'javascript:alert(1)' }] },
    },
  });
  assert.equal(unsafeArt?.albumArtUrl, null);

  const devices = normalizeDevices({
    devices: [
      { id: 'd1', name: 'Pixel 9', type: 'Smartphone', is_active: true, is_restricted: false, volume_percent: 80 },
      { id: '', name: 'Broken', type: 'Computer' },
    ],
  });
  assert.equal(devices.length, 1);
  assert.equal(devices[0].name, 'Pixel 9');
  assert.equal(devices[0].isActive, true);
});

test('isTrustedOAuthOrigin strictly checks exact origin equality', () => {
  assert.equal(isTrustedOAuthOrigin('https://app.run.app', 'https://app.run.app'), true);
  assert.equal(isTrustedOAuthOrigin('https://evil.run.app', 'https://app.run.app'), false);
  assert.equal(isTrustedOAuthOrigin('', 'https://app.run.app'), false);
});

test('Connect Spotify banner shows only when disconnected & undismissed, and persists spotifyBannerDismissed', async () => {
  assert.equal(shouldShowSpotifyConnectBanner('disconnected', false), true);
  assert.equal(shouldShowSpotifyConnectBanner('disconnected', true), false);
  assert.equal(shouldShowSpotifyConnectBanner('premium', false), false);
  assert.equal(shouldShowSpotifyConnectBanner('free', false), false);

  await withMockBrowserEnv(
    (async () => new Response('', { status: 204 })) as typeof fetch,
    async () => {
      assert.equal(loadSpotifyBannerDismissed(), false);
      saveSpotifyBannerDismissed();
      assert.equal(window.localStorage.getItem(SPOTIFY_BANNER_DISMISSED_KEY), 'true');
      assert.equal(loadSpotifyBannerDismissed(), true);
    },
  );
});

test('Spotify auth is scoped per Supabase user.id, persists across Sign Out -> Sign In, auto-refreshes expired tokens, and only clears on explicit disconnect', async () => {
  assert.equal(getSpotifyAuthStorageKey('user-123'), 'lockin_spotify_auth_user-123');
  assert.equal(getSpotifyAuthStorageKey(null), 'lockin_spotify_auth_local');

  let refreshCount = 0;
  await withMockBrowserEnv(
    (async (url: string | URL) => {
      if (String(url).includes('accounts.spotify.com/api/token')) {
        refreshCount += 1;
        return new Response(
          JSON.stringify({
            access_token: 'fresh-restored-token',
            refresh_token: 'rotated-refresh-token',
            expires_in: 3600,
            token_type: 'Bearer',
          }),
          { status: 200, statusText: 'OK' },
        );
      }
      return new Response('', { status: 204 });
    }) as typeof fetch,
    async () => {
      try {
        // User A connects Spotify
        setActiveSpotifyUserId('user-A');
        saveSpotifyToken({
          accessToken: 'expired-access-token',
          refreshToken: 'user-A-refresh-token',
          expiresAt: Date.now() - 10_000, // expired while signed out
          tokenType: 'Bearer',
        });
        saveSpotifyProfile({
          id: 'sp-a',
          displayName: 'Pulsika',
          product: 'premium',
        });
        assert.ok(window.localStorage.getItem('lockin_spotify_auth_user-A'));
        assert.equal(getStoredSpotifyTier(), 'premium');

        // Simulate Supabase Sign Out -> active scope becomes null, user-A's key stays intact!
        setActiveSpotifyUserId(null);
        assert.equal(getStoredSpotifyTier(), 'disconnected');
        assert.ok(window.localStorage.getItem('lockin_spotify_auth_user-A'));

        // Different account User B is isolated and does not inherit User A's Spotify session
        setActiveSpotifyUserId('user-B');
        assert.equal(getStoredSpotifyTier(), 'disconnected');

        // Simulate User A signing back in -> session restores immediately & auto-refreshes expired token
        setActiveSpotifyUserId('user-A');
        assert.equal(getStoredSpotifyTier(), 'premium');
        assert.equal(loadSpotifyProfile()?.displayName, 'Pulsika');

        const refreshed = await refreshSpotifyAccessToken();
        assert.equal(refreshCount, 1);
        assert.equal(refreshed?.accessToken, 'fresh-restored-token');
        assert.equal(loadSpotifyToken()?.accessToken, 'fresh-restored-token');

        // Explicit Disconnect clears ONLY User A's scoped Spotify auth
        clearSpotifyAuth('user-A');
        assert.equal(window.localStorage.getItem('lockin_spotify_auth_user-A'), null);
        assert.equal(getStoredSpotifyTier(), 'disconnected');
      } finally {
        setActiveSpotifyUserId(null);
      }
    },
  );
});

test('restoreSpotifyFromCloudRefreshToken exchanges cloud refresh_token on new devices, emits rotated tokens, and skips when local token is valid', async () => {
  let tokenPostCount = 0;
  let lastFormBody = '';
  const emittedRotations: Array<{ token: string; userId: string | null }> = [];

  await withMockBrowserEnv(
    (async (url: string | URL, init?: RequestInit) => {
      if (String(url).includes('accounts.spotify.com/api/token')) {
        tokenPostCount += 1;
        lastFormBody = String(init?.body ?? '');
        return new Response(
          JSON.stringify({
            access_token: 'mobile-fresh-access-token',
            refresh_token: 'mobile-rotated-refresh-token',
            expires_in: 3600,
            token_type: 'Bearer',
          }),
          { status: 200, statusText: 'OK' },
        );
      }
      return new Response('', { status: 204 });
    }) as typeof fetch,
    async () => {
      const unsub = subscribeSpotifyRefreshToken((token, userId) => {
        emittedRotations.push({ token, userId });
      });
      try {
        // Brand new device (mobile/APK): local storage is completely empty for user-mobile
        setActiveSpotifyUserId('user-mobile');
        assert.equal(getStoredSpotifyTier('user-mobile'), 'disconnected');

        const restored = await restoreSpotifyFromCloudRefreshToken(
          'pc-cloud-refresh-token',
          'user-mobile',
        );
        assert.ok(restored);
        assert.equal(tokenPostCount, 1);
        assert.match(lastFormBody, /grant_type=refresh_token/);
        assert.match(lastFormBody, /client_id=test-spotify-client-id/);
        assert.match(lastFormBody, /refresh_token=pc-cloud-refresh-token/);
        assert.equal(lastFormBody.includes('client_secret'), false);

        assert.equal(restored.accessToken, 'mobile-fresh-access-token');
        assert.equal(restored.refreshToken, 'mobile-rotated-refresh-token');
        assert.equal(getStoredSpotifyTier('user-mobile'), 'premium');
        assert.deepEqual(emittedRotations, [
          { token: 'mobile-rotated-refresh-token', userId: 'user-mobile' },
        ]);

        // Subsequent call while local access token is still valid -> skips network call
        const cached = await restoreSpotifyFromCloudRefreshToken(
          'mobile-rotated-refresh-token',
          'user-mobile',
        );
        assert.equal(tokenPostCount, 1);
        assert.equal(cached?.accessToken, 'mobile-fresh-access-token');
      } finally {
        unsub();
        setActiveSpotifyUserId(null);
      }
    },
  );
});

