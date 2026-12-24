import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSpotifyDeepLinks,
  detectSpotifyTier,
  isPremiumRequiredError,
  isTokenExpiringSoon,
  isTrustedOAuthOrigin,
  normalizeDevices,
  normalizePlaybackState,
  parseSpotifyPlaylistInput,
} from './spotify';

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

test('detectSpotifyTier and isPremiumRequiredError detect Premium vs Free accurately', () => {
  assert.equal(detectSpotifyTier({ product: 'premium' }), 'premium');
  assert.equal(detectSpotifyTier({ product: 'free' }), 'free');
  assert.equal(detectSpotifyTier({ product: 'open' }), 'free');
  assert.equal(detectSpotifyTier(null), 'free');

  assert.equal(
    isPremiumRequiredError(403, { error: { status: 403, reason: 'PREMIUM_REQUIRED', message: 'Premium required' } }),
    true,
  );
  assert.equal(
    isPremiumRequiredError(403, { error: { status: 403, message: 'Player command failed: Premium required' } }),
    true,
  );
  assert.equal(isPremiumRequiredError(404, { error: { reason: 'NO_ACTIVE_DEVICE' } }), false);
  assert.equal(isPremiumRequiredError(401, { error: { message: 'Unauthorized' } }), false);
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
