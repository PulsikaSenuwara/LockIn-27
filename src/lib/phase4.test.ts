import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWiwaranaStoragePath,
  isSafeStoragePath,
  mergeLocalAndRemoteStore,
  sha256Hex,
} from './supabase';
import { createEmptyStoreState } from './storage';
import {
  buildWidgetSummaryPayload,
  extractWidgetToken,
  formatWidgetHoursMinutes,
} from './widgetSummary';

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

  assert.equal(payload.todayTotalMinutes, 135);
  assert.equal(payload.todayTotalFormatted, '2h 15m');
  assert.equal(payload.nextTodo, 'Revise Chemistry Unit 08');
  assert.deepEqual(payload.subjects, [
    { code: 'BIO', minutes: 60, formatted: '1h 0m', color: '#FFFFFF' },
    { code: 'CHEM', minutes: 45, formatted: '0h 45m', color: '#A1A1AA' },
    { code: 'PHYS', minutes: 30, formatted: '0h 30m', color: '#52525B' },
  ]);
  assert.equal(formatWidgetHoursMinutes(0), '0h 0m');
});

test('isSafeStoragePath and buildWiwaranaStoragePath enforce safe PDF storage keys', () => {
  assert.equal(isSafeStoragePath('physics/2024/mechanics-notes.pdf'), true);
  assert.equal(isSafeStoragePath('../secret.pdf'), false);
  assert.equal(isSafeStoragePath('/etc/passwd.pdf'), false);
  assert.equal(isSafeStoragePath('physics/2024/script.js'), false);

  assert.equal(
    buildWiwaranaStoragePath('biology', 2024, 'My Original Bio Wiwarana!'),
    'biology/2024/my-original-bio-wiwarana.pdf',
  );
});

test('mergeLocalAndRemoteStore preserves local progress and cloud records without loss', () => {
  const local = createEmptyStoreState();
  local.todos = [
    { id: 't-local', text: 'Local task', completed: false, createdAt: '2026-12-24T01:00:00Z', completedAt: null },
  ];
  local.unit_statuses = {
    'bio-01': { unitId: 'bio-01', status: 'Solid', notes: 'Local newer', updatedAt: '2026-12-24T05:00:00Z' },
  };
  local.pinned_playlists = [
    { id: 'pl-1', name: 'Local Study Mix', playlistId: '37i9dQZF1DX8Uebhn9wzrS', createdAt: '2026-12-24T01:00:00Z' },
  ];

  const merged = mergeLocalAndRemoteStore(local, {
    todos: [
      { id: 't-cloud', text: 'Cloud task', completed: false, createdAt: '2026-12-24T02:00:00Z', completedAt: null },
    ],
    unit_statuses: {
      'bio-01': { unitId: 'bio-01', status: 'Weak', notes: 'Cloud older', updatedAt: '2026-12-24T03:00:00Z' },
      'phys-02': { unitId: 'phys-02', status: 'Revising', notes: 'Cloud only', updatedAt: '2026-12-24T04:00:00Z' },
    },
  });

  assert.equal(merged.todos.length, 2);
  assert.equal(merged.unit_statuses['bio-01'].status, 'Solid');
  assert.equal(merged.unit_statuses['phys-02'].status, 'Revising');
  assert.equal(merged.pinned_playlists.length, 1);
});

test('sha256Hex produces deterministic 64-character lowercase hex digest', async () => {
  const h1 = await sha256Hex('lockin27-test-token');
  const h2 = await sha256Hex('lockin27-test-token');
  assert.equal(h1, h2);
  assert.match(h1, /^[0-9a-f]{64}$/);
});
