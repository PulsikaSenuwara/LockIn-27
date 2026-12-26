import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAppSettingsUpsertPayload,
  extractRemoteAppSettings,
  extractRemoteSpotifyRefreshToken,
  mergeLocalAndRemoteStore,
  sha256Hex,
} from './supabase';
import { isSafePaperPackAssetPath, buildPaperPackStoragePrefix } from './paperPacks';
import { DEFAULT_APP_SETTINGS, createEmptyStoreState } from './storage';
import {
  buildLiveWidgetPayloadFromStore,
  buildWidgetSummaryPayload,
  computeStudyStreakDays,
  extractWidgetToken,
  formatWidgetHoursMinutes,
} from './widgetSummary';
import {
  ANDROID_HOME_WIDGET_LABEL,
  DEFAULT_WIDGET_API_BASE_URL,
  WIDGET_TOKEN_SYNCED_USER_KEY,
  clearSyncedWidgetTokenUserId,
  ensureNativeWidgetTokenProvisioned,
  getSyncedWidgetTokenUserId,
  resolveWidgetApiBaseUrl,
  type LockInWidgetConfig,
  type StorageLike,
} from './widgetBridge';
import { DEFAULT_APK_DOWNLOAD_URL, resolveApkDownloadUrl } from './installApp';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('extractWidgetToken supports Authorization Bearer and query token while rejecting short/missing tokens', () => {
  assert.equal(
    extractWidgetToken({ authorizationHeader: 'Bearer li27_abcdefghijklmnop1234' }),
    'li27_abcdefghijklmnop1234',
  );
  assert.equal(
    extractWidgetToken({ queryToken: 'li27_querytoken_1234567890' }),
    'li27_querytoken_1234567890',
  );
  assert.equal(extractWidgetToken({ queryToken: 'short' }), null);
  assert.equal(extractWidgetToken({}), null);
});

test('buildWidgetSummaryPayload computes exact Asia/Colombo today breakdown and monochrome colors', () => {
  // 2026-12-24 19:00 UTC == 2026-12-25 00:30 Asia/Colombo (+05:30)!
  const now = new Date('2026-12-24T19:00:00.000Z');
  const payload = buildWidgetSummaryPayload({
    examDate: '2027-08-09',
    now,
    sessions: [
      { subject: 'biology', duration_seconds: 3600, date_key: '2026-12-25' },
      { subject: 'chemistry', duration_seconds: 2700, date_key: '2026-12-25' },
      { subject: 'physics', duration_seconds: 1800, date_key: '2026-12-25' },
      // Yesterday in Colombo — must be excluded
      { subject: 'biology', duration_seconds: 7200, date_key: '2026-12-24' },
    ],
    todos: [
      { text: 'Completed task', completed: true },
      { text: 'Revise Chemistry Unit 08', completed: false },
    ],
  });

  // 2026-12-25 to 2027-08-03 is 221 days (ignores legacy 2027-08-09 input)
  assert.equal(payload.daysLeft, 221);
  assert.equal(payload.todayDateKey, '2026-12-25');
  assert.equal(payload.todayTotalMinutes, 135);
  assert.equal(payload.todayTotalFormatted, '2h 15m');
  assert.equal(payload.monthTotalMinutes, 255);
  assert.equal(payload.monthTotalFormatted, '4h 15m');
  assert.equal(payload.streakDays, 2);
  assert.equal(payload.totalUnits, 36);
  assert.equal(payload.nextTodo, 'Revise Chemistry Unit 08');
  assert.deepEqual(payload.subjects, [
    { code: 'BIO', minutes: 60, formatted: '1h 0m', color: '#FFFFFF' },
    { code: 'CHEM', minutes: 45, formatted: '0h 45m', color: '#A1A1AA' },
    { code: 'PHYS', minutes: 30, formatted: '0h 30m', color: '#52525B' },
  ]);
  assert.equal(formatWidgetHoursMinutes(0), '0h 0m');
});

test('buildLiveWidgetPayloadFromStore aggregates Study Mode, MCQ Mode, manual sessions, coverage, and streak', () => {
  const store = createEmptyStoreState();
  const now = new Date('2026-12-25T10:00:00.000Z'); // 2026-12-25 15:30 Colombo
  store.study_sessions = [
    {
      id: 's1',
      subject: 'biology',
      unitId: null,
      preset: 'pomo50',
      intention: 'Cell Bio',
      durationSeconds: 3000,
      startedAt: '2026-12-25T08:00:00.000Z',
      endedAt: '2026-12-25T08:50:00.000Z',
      dateKey: '2026-12-25',
      source: 'study',
    },
    {
      id: 's2',
      subject: 'physics',
      unitId: null,
      preset: 'mcq2h',
      intention: 'Physics 2023 Paper I',
      durationSeconds: 3600,
      startedAt: '2026-12-25T06:00:00.000Z',
      endedAt: '2026-12-25T07:00:00.000Z',
      dateKey: '2026-12-25',
      source: 'mcq',
    },
    {
      id: 's3',
      subject: 'chemistry',
      unitId: null,
      preset: 'stopwatch',
      intention: 'Past paper revision',
      durationSeconds: 1800,
      startedAt: '2026-12-24T10:00:00.000Z',
      endedAt: '2026-12-24T10:30:00.000Z',
      dateKey: '2026-12-24',
      source: 'manual',
    },
  ];
  store.unit_statuses = {
    'bio-01': {
      unitId: 'bio-01',
      status: 'Covered',
      notes: '',
      updatedAt: '2026-12-25T08:00:00.000Z',
    },
  };
  store.todos = [
    {
      id: 'td-1',
      text: 'Finish Physics 2023 Wiwarana',
      completed: false,
      createdAt: '2026-12-25T08:00:00.000Z',
      completedAt: null,
    },
  ];

  const payload = buildLiveWidgetPayloadFromStore(store, now);
  assert.equal(payload.daysLeft, 221);
  assert.equal(payload.todayTotalMinutes, 110);
  assert.equal(payload.monthTotalMinutes, 140);
  assert.equal(payload.streakDays, 2);
  assert.equal(payload.coveredUnits, 1);
  assert.equal(payload.coveragePercent, 3); // 1 / 36 ~= 3%
  assert.equal(payload.nextTodo, 'Finish Physics 2023 Wiwarana');

  // Streak preserved when yesterday was active even before today's first session
  assert.equal(
    computeStudyStreakDays(new Set(['2026-12-24', '2026-12-23', '2026-12-22']), '2026-12-25'),
    3,
  );
  assert.equal(computeStudyStreakDays(new Set(['2026-12-22']), '2026-12-25'), 0);
});

test('resolveWidgetApiBaseUrl falls back to https://lockin27.vercel.app for localhost, capacitor://, or insecure origins', () => {
  assert.equal(resolveWidgetApiBaseUrl('https://lockin27.vercel.app/'), 'https://lockin27.vercel.app');
  assert.equal(resolveWidgetApiBaseUrl('https://custom.lockin.app/'), 'https://custom.lockin.app');
  assert.equal(resolveWidgetApiBaseUrl('https://localhost'), DEFAULT_WIDGET_API_BASE_URL);
  assert.equal(resolveWidgetApiBaseUrl('http://localhost:3000'), DEFAULT_WIDGET_API_BASE_URL);
  assert.equal(resolveWidgetApiBaseUrl('capacitor://localhost'), DEFAULT_WIDGET_API_BASE_URL);
  assert.equal(resolveWidgetApiBaseUrl(''), DEFAULT_WIDGET_API_BASE_URL);
});

test('isSafePaperPackAssetPath and buildPaperPackStoragePrefix enforce safe image storage keys', () => {
  assert.equal(isSafePaperPackAssetPath('physics/2024/questions/q01.webp'), true);
  assert.equal(isSafePaperPackAssetPath('physics/2024/wiwarana/w01.webp'), true);
  assert.equal(isSafePaperPackAssetPath('biology/2024/wiwarana/w01.webp'), false);
  assert.equal(isSafePaperPackAssetPath('../secret.webp'), false);
  assert.equal(isSafePaperPackAssetPath('/etc/passwd.webp'), false);
  assert.equal(isSafePaperPackAssetPath('physics/2024/script.js'), false);

  assert.equal(buildPaperPackStoragePrefix('biology', 2024), 'biology/2024');
});

test('mergeLocalAndRemoteStore preserves local progress and cloud records without loss', () => {
  const local = createEmptyStoreState();
  local.todos = [
    { id: 't-local', text: 'Local task', completed: false, createdAt: '2026-12-24T01:00:00Z', completedAt: null },
  ];
  local.unit_statuses = {
    'bio-01': { unitId: 'bio-01', status: 'Covered', notes: 'Local newer', updatedAt: '2026-12-24T05:00:00Z' },
  };
  local.pinned_playlists = [
    { id: 'pl-1', name: 'Local Study Mix', playlistId: '37i9dQZF1DX8Uebhn9wzrS', createdAt: '2026-12-24T01:00:00Z' },
  ];

  const merged = mergeLocalAndRemoteStore(local, {
    todos: [
      { id: 't-cloud', text: 'Cloud task', completed: false, createdAt: '2026-12-24T02:00:00Z', completedAt: null },
    ],
    unit_statuses: {
      'bio-01': { unitId: 'bio-01', status: 'Not Started', notes: 'Cloud older', updatedAt: '2026-12-24T03:00:00Z' },
      'phys-02': { unitId: 'phys-02', status: 'Revising', notes: 'Cloud only', updatedAt: '2026-12-24T04:00:00Z' },
    },
  });

  assert.equal(merged.todos.length, 2);
  assert.equal(merged.unit_statuses['bio-01'].status, 'Covered');
  assert.equal(merged.unit_statuses['phys-02'].status, 'Revising');
  assert.equal(merged.pinned_playlists.length, 1);
});

test('sha256Hex produces deterministic 64-character lowercase hex digest', async () => {
  const h1 = await sha256Hex('lockin27-test-token');
  const h2 = await sha256Hex('lockin27-test-token');
  assert.equal(h1, h2);
  assert.match(h1, /^[0-9a-f]{64}$/);
});

test('ensureNativeWidgetTokenProvisioned skips on normal web browsers without touching storage', async () => {
  const storage = createMemoryStorage();
  let createCalls = 0;
  let saveCalls = 0;

  const res = await ensureNativeWidgetTokenProvisioned({
    userId: 'user-1',
    isNative: false,
    isOnline: true,
    apiBaseUrl: 'https://lockin27.vercel.app',
    storage,
    createToken: async () => {
      createCalls += 1;
      return { rawToken: 'li27_should_not_be_created' };
    },
    saveConfig: async () => {
      saveCalls += 1;
      return true;
    },
  });

  assert.equal(res.status, 'skipped_web');
  assert.equal(createCalls, 0);
  assert.equal(saveCalls, 0);
  assert.equal(storage.getItem(WIDGET_TOKEN_SYNCED_USER_KEY), null);
});

test('ensureNativeWidgetTokenProvisioned auto-provisions once per account, prevents duplicates, and re-provisions on account switch or sign-out', async () => {
  const storage = createMemoryStorage();
  const createdLabels: string[] = [];
  const savedConfigs: LockInWidgetConfig[] = [];
  let tokenCounter = 0;

  const createToken = async (_userId: string, label: string) => {
    tokenCounter += 1;
    createdLabels.push(label);
    return { rawToken: `li27_secret_token_${tokenCounter}` };
  };

  const saveConfig = async (cfg: LockInWidgetConfig) => {
    savedConfigs.push(cfg);
    return true;
  };

  // First login on Android APK
  const first = await ensureNativeWidgetTokenProvisioned({
    userId: 'user-alpha',
    isNative: true,
    isOnline: true,
    apiBaseUrl: 'https://lockin27.vercel.app/',
    storage,
    createToken,
    saveConfig,
  });
  assert.equal(first.status, 'provisioned');
  assert.deepEqual(createdLabels, [ANDROID_HOME_WIDGET_LABEL]);
  assert.deepEqual(savedConfigs, [
    { apiBaseUrl: 'https://lockin27.vercel.app', token: 'li27_secret_token_1' },
  ]);
  assert.equal(getSyncedWidgetTokenUserId(storage), 'user-alpha');

  // Subsequent app launch for same user — must NOT create duplicate token
  const second = await ensureNativeWidgetTokenProvisioned({
    userId: 'user-alpha',
    isNative: true,
    isOnline: true,
    apiBaseUrl: 'https://lockin27.vercel.app',
    storage,
    createToken,
    saveConfig,
  });
  assert.equal(second.status, 'already_synced');
  assert.equal(tokenCounter, 1);

  // Signing into a different account — must provision a fresh token automatically
  const switched = await ensureNativeWidgetTokenProvisioned({
    userId: 'user-beta',
    isNative: true,
    isOnline: true,
    apiBaseUrl: 'https://lockin27.vercel.app',
    storage,
    createToken,
    saveConfig,
  });
  assert.equal(switched.status, 'provisioned');
  assert.equal(tokenCounter, 2);
  assert.equal(getSyncedWidgetTokenUserId(storage), 'user-beta');

  // Sign out clears synced user key so re-login provisions cleanly
  clearSyncedWidgetTokenUserId(storage);
  assert.equal(getSyncedWidgetTokenUserId(storage), null);
});

test('ensureNativeWidgetTokenProvisioned fails silently when offline or when Supabase fails so next online launch retries', async () => {
  const storage = createMemoryStorage();
  let createCalls = 0;

  const offlineRes = await ensureNativeWidgetTokenProvisioned({
    userId: 'user-offline',
    isNative: true,
    isOnline: false,
    apiBaseUrl: 'https://lockin27.vercel.app',
    storage,
    createToken: async () => {
      createCalls += 1;
      return { rawToken: 'li27_unused' };
    },
    saveConfig: async () => true,
  });
  assert.equal(offlineRes.status, 'offline');
  assert.equal(createCalls, 0);
  assert.equal(getSyncedWidgetTokenUserId(storage), null);

  const errorRes = await ensureNativeWidgetTokenProvisioned({
    userId: 'user-offline',
    isNative: true,
    isOnline: true,
    apiBaseUrl: 'https://lockin27.vercel.app',
    storage,
    createToken: async () => ({ error: 'Network timeout' }),
    saveConfig: async () => true,
  });
  assert.equal(errorRes.status, 'failed');
  assert.equal(getSyncedWidgetTokenUserId(storage), null);

  // Next online launch succeeds cleanly
  const retryRes = await ensureNativeWidgetTokenProvisioned({
    userId: 'user-offline',
    isNative: true,
    isOnline: true,
    apiBaseUrl: 'https://lockin27.vercel.app',
    storage,
    createToken: async () => ({ rawToken: 'li27_retry_success_token' }),
    saveConfig: async () => true,
  });
  assert.equal(retryRes.status, 'provisioned');
  assert.equal(getSyncedWidgetTokenUserId(storage), 'user-offline');
});

test('extractRemoteAppSettings and buildAppSettingsUpsertPayload persist topic_medium, home_cards, home_card_order, pinned_playlists, and spotify_auto_sync across devices', () => {
  const remote = extractRemoteAppSettings(
    {
      topic_medium: 'si',
      exam_date: '2027-08-12',
      bg_mode: 'fluid',
      sweep_tint: 'blue',
      cursor_ship: true,
      home_cards: { countdown: false, workedHours: true, heatmap: false, todos: true },
      home_card_order: ['todos', 'countdown', 'analytics'],
      spotify_auto_sync: true,
    },
    DEFAULT_APP_SETTINGS,
  );

  assert.ok(remote);
  assert.equal(remote.topicMedium, 'si');
  assert.equal(remote.hasSelectedMedium, true);
  // Remote legacy exam_date must be overridden to permanent August 3, 2027
  assert.equal(remote.examDate, '2027-08-03');
  assert.equal(remote.cursorShip, true);
  assert.deepEqual(remote.homeCards, {
    countdown: false,
    weekPlanner: true,
    workedHours: true,
    heatmap: false,
    todos: true,
  });
  assert.deepEqual(remote.homeCardOrder, ['todos', 'weekPlanner', 'analytics']);
  assert.equal(remote.spotifyAutoSync, true);

  const playlists = [
    {
      id: 'pl-1',
      name: 'Deep Focus',
      playlistId: '37i9dQZF1DX8Uebhn9wzrS',
      createdAt: '2026-12-24T00:00:00Z',
    },
  ];
  const fullPayload = buildAppSettingsUpsertPayload(
    'user-1',
    { ...DEFAULT_APP_SETTINGS, ...remote },
    playlists,
    true,
  );
  assert.equal(fullPayload.user_id, 'user-1');
  assert.equal(fullPayload.topic_medium, 'si');
  assert.equal(fullPayload.exam_date, '2027-08-03');
  assert.equal(fullPayload.bg_mode, 'galaxy');
  assert.equal(fullPayload.sweep_tint, 'monochrome');
  assert.equal(fullPayload.spotify_auto_sync, true);
  assert.deepEqual(fullPayload.home_cards, {
    countdown: false,
    weekPlanner: true,
    workedHours: true,
    heatmap: false,
    todos: true,
  });
  assert.deepEqual(fullPayload.home_card_order, ['todos', 'weekPlanner', 'analytics']);
  assert.deepEqual(fullPayload.pinned_playlists, playlists);

  const fallbackPayload = buildAppSettingsUpsertPayload(
    'user-1',
    { ...DEFAULT_APP_SETTINGS, ...remote },
    playlists,
    false,
  );
  assert.equal(fallbackPayload.topic_medium, 'si');
  assert.equal(fallbackPayload.bg_mode, 'galaxy');
  assert.equal(fallbackPayload.sweep_tint, 'monochrome');
  assert.equal('home_cards' in fallbackPayload, false);
  assert.equal('home_card_order' in fallbackPayload, false);
  assert.equal('spotify_auto_sync' in fallbackPayload, false);
  // Normal settings upserts must NEVER overwrite spotify_refresh_token
  assert.equal('spotify_refresh_token' in fullPayload, false);
  assert.equal('spotify_refresh_token' in fallbackPayload, false);

  assert.equal(
    extractRemoteSpotifyRefreshToken({ spotify_refresh_token: '  sp_refresh_abc  ' }),
    'sp_refresh_abc',
  );
  assert.equal(extractRemoteSpotifyRefreshToken({ spotify_refresh_token: '' }), null);
  assert.equal(extractRemoteSpotifyRefreshToken(null), null);
});

test('resolveApkDownloadUrl defaults to GitHub latest release, supports VITE_APK_DOWNLOAD_URL override, and rejects unsafe schemes', () => {
  assert.equal(
    resolveApkDownloadUrl(),
    DEFAULT_APK_DOWNLOAD_URL,
  );
  assert.equal(
    resolveApkDownloadUrl('https://cdn.example.com/releases/LockIn27-v2.apk'),
    'https://cdn.example.com/releases/LockIn27-v2.apk',
  );
  assert.equal(resolveApkDownloadUrl('javascript:alert(1)'), DEFAULT_APK_DOWNLOAD_URL);
  assert.equal(resolveApkDownloadUrl('http://insecure.example/app.apk'), DEFAULT_APK_DOWNLOAD_URL);
});
