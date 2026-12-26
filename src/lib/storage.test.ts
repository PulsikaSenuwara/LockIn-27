import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_HOME_CARD_ORDER,
  hydrateStoreState,
  parseAndValidateBackupJson,
  reorderHomeCardSection,
  sanitizeAppSettings,
  sanitizeHomeCardOrder,
} from './storage';
import { buildPaperTrendSeries } from './subjectStats';

test('hydrateStoreState migrates legacy data and legacy unit statuses safely', () => {
  const hydrated = hydrateStoreState({
    study_sessions: [
      {
        id: 's1',
        subject: 'physics',
        unitId: 'phys-02',
        intention: 'Mechanics',
        startedAt: '2026-12-20T10:00:00.000Z',
        endedAt: '2026-12-20T11:00:00.000Z',
        durationSeconds: 3600,
        dateKey: '2026-12-20',
      },
    ],
    unit_statuses: {
      'bio-01': { unitId: 'bio-01', status: 'Solid', notes: 'Done', updatedAt: '2026-12-20T00:00:00.000Z' },
      'bio-02': { unitId: 'bio-02', status: 'Weak', notes: '', updatedAt: '2026-12-20T00:00:00.000Z' },
    },
    past_paper_logs: [
      {
        id: 'p1',
        subject: 'physics',
        year: 2023,
        paperType: 'Paper I (MCQ)',
        score: 41,
        maxScore: 50,
        notes: 'Phase 1 log',
        createdAt: '2026-12-19T08:00:00.000Z',
      },
    ],
    mistakes: [
      {
        id: 'm1',
        subject: 'physics',
        unitId: 'phys-02',
        title: 'Forgot negative sign on work done',
        details: '',
        resourceUrl: '',
        errorTag: 'Concept Gap',
        createdAt: '2026-12-19T09:00:00.000Z',
      },
    ],
    app_settings: {
      topicMedium: 'si',
      hasSelectedMedium: true,
      examDate: '2027-08-09',
      ambientPreset: 'rain',
      ambientVolume: 0.5,
    },
  });

  assert.equal(hydrated.unit_statuses['bio-01'].status, 'Covered');
  assert.equal(hydrated.unit_statuses['bio-02'].status, 'Not Started');
  assert.equal(hydrated.past_paper_logs.length, 1);
  assert.equal(hydrated.past_paper_logs[0].dateKey, '2026-12-19');
  assert.equal(hydrated.mistakes.length, 1);
  assert.equal(hydrated.mistakes[0].reviewed, false);
  assert.deepEqual(hydrated.resources, []);
  assert.deepEqual(hydrated.paper_attempts, []);
  assert.equal(hydrated.app_settings.topicMedium, 'si');
  assert.equal(hydrated.app_settings.cursorShip, true);
  assert.equal(hydrated.app_settings.mcqInvertImages, true);
  assert.deepEqual(hydrated.app_settings.homeCardOrder, [...DEFAULT_HOME_CARD_ORDER]);

  const trends = buildPaperTrendSeries(hydrated.past_paper_logs, 'physics');
  assert.equal(trends.paper1.length, 1);
  assert.equal(trends.paper1[0].percent, 82);
});

test('hydrateStoreState recovers cleanly from null, wrong types, and malformed entries', () => {
  const hydrated = hydrateStoreState({
    study_sessions: null,
    todos: { bad: true },
    unit_statuses: ['not', 'a', 'record'],
    paper_attempts: [null, 'corrupted', { subject: 'invalid' }],
    past_paper_logs: null,
    mistakes: [null, { subject: 'chemistry' }],
    resources: null,
    app_settings: null,
  });

  assert.deepEqual(hydrated.study_sessions, []);
  assert.deepEqual(hydrated.todos, []);
  assert.deepEqual(hydrated.unit_statuses, {});
  assert.deepEqual(hydrated.paper_attempts, []);
  assert.deepEqual(hydrated.past_paper_logs, []);
  assert.deepEqual(hydrated.mistakes, []);
  assert.deepEqual(hydrated.resources, []);
  assert.deepEqual(hydrated.app_settings, DEFAULT_APP_SETTINGS);
});

test('sanitizeAppSettings clamps and validates every enum and range', () => {
  const clean = sanitizeAppSettings({
    topicMedium: 'fr',
    hasSelectedMedium: 'yes',
    examDate: 'not-a-date',
    ambientPreset: 'techno',
    ambientVolume: 99,
    sweepTint: 'neon-pink',
    bgMode: 'matrix',
    cursorShip: 'true',
    mcqInvertImages: false,
  });

  assert.equal(clean.topicMedium, 'en');
  assert.equal(clean.hasSelectedMedium, false);
  assert.equal(clean.examDate, '2027-08-03');
  assert.equal(clean.ambientPreset, 'off');
  assert.equal(clean.ambientVolume, 1);
  assert.equal(clean.cursorShip, true);
  assert.equal(clean.mcqInvertImages, false);
  assert.equal('sweepTint' in clean, false);
  assert.equal('bgMode' in clean, false);
  assert.deepEqual(clean.homeCardOrder, ['weekPlanner', 'analytics', 'todos']);

  // Any previously saved custom examDate or cursorShip=false must be overridden
  const overridden = sanitizeAppSettings({ examDate: '2027-11-20', cursorShip: false });
  assert.equal(overridden.examDate, '2027-08-03');
  assert.equal(overridden.cursorShip, true);
});

test('parseAndValidateBackupJson safely hydrates v1 backup payloads and v4 paper_attempts', () => {
  const v1Json = JSON.stringify({
    version: 1,
    exportedAt: '2026-12-01T00:00:00.000Z',
    study_sessions: [],
    todos: [],
    unit_statuses: {},
    past_paper_logs: [
      {
        id: 'legacy-1',
        subject: 'biology',
        year: 2022,
        paperType: 'Paper II (Essay / Structured)',
        score: 74,
        maxScore: 100,
        notes: 'Essay ok',
        createdAt: '2026-12-01T12:00:00.000Z',
      },
    ],
    mistakes: [],
    app_settings: {
      topicMedium: 'en',
      hasSelectedMedium: true,
      examDate: '2027-08-09',
      ambientPreset: 'off',
      ambientVolume: 0.35,
    },
  });

  const parsed = parseAndValidateBackupJson(v1Json);
  assert.equal(parsed.valid, true);
  if (parsed.valid) {
    assert.equal(parsed.state.past_paper_logs[0].dateKey, '2026-12-01');
    assert.equal(parsed.state.app_settings.examDate, '2027-08-03');
    assert.deepEqual(parsed.state.resources, []);
    assert.deepEqual(parsed.state.paper_attempts, []);
    assert.deepEqual(parsed.state.pinned_playlists, []);
    assert.equal(parsed.state.app_settings.cursorShip, true);
    assert.equal(parsed.state.app_settings.mcqInvertImages, true);
    assert.equal(parsed.state.app_settings.audioSource, 'ambient');
    assert.equal(parsed.state.app_settings.spotifyAutoSync, false);
    assert.equal(parsed.state.app_settings.spotifyMonochromeArt, true);
    assert.deepEqual(parsed.state.app_settings.homeCardOrder, [
      'weekPlanner',
      'analytics',
      'todos',
    ]);
  }
});

test('hydrateStoreState and backup round-trip preserve valid pinned_playlists and strip unsafe IDs', () => {
  const hydrated = hydrateStoreState({
    pinned_playlists: [
      { id: 'p1', name: 'Deep Bio Focus', playlistId: '37i9dQZF1DX8Uebhn9wzrS', createdAt: '2026-12-24T00:00:00.000Z' },
      { id: 'p2', name: 'Duplicate ID', playlistId: '37i9dQZF1DX8Uebhn9wzrS', createdAt: '2026-12-24T00:00:00.000Z' },
      { id: 'p3', name: 'Bad Scheme', playlistId: 'javascript:alert(1)', createdAt: '2026-12-24T00:00:00.000Z' },
    ],
    app_settings: {
      audioSource: 'spotify',
      spotifyAutoSync: true,
      spotifyMonochromeArt: false,
    },
  });

  assert.equal(hydrated.pinned_playlists.length, 1);
  assert.equal(hydrated.pinned_playlists[0].name, 'Deep Bio Focus');
  assert.equal(hydrated.app_settings.audioSource, 'spotify');
  assert.equal(hydrated.app_settings.spotifyAutoSync, true);
  assert.equal(hydrated.app_settings.spotifyMonochromeArt, false);

  const backupJson = JSON.stringify({
    version: 4,
    exportedAt: '2026-12-24T00:00:00.000Z',
    study_sessions: [],
    todos: [],
    unit_statuses: {},
    paper_attempts: [],
    past_paper_logs: [],
    mistakes: [],
    resources: [],
    pinned_playlists: hydrated.pinned_playlists,
    app_settings: hydrated.app_settings,
  });

  const roundTrip = parseAndValidateBackupJson(backupJson);
  assert.equal(roundTrip.valid, true);
  if (roundTrip.valid) {
    assert.equal(roundTrip.state.pinned_playlists.length, 1);
    assert.equal(roundTrip.state.pinned_playlists[0].playlistId, '37i9dQZF1DX8Uebhn9wzrS');
    assert.equal(roundTrip.state.app_settings.audioSource, 'spotify');
    assert.equal(roundTrip.state.app_settings.spotifyAutoSync, true);
  }
});

test('sanitizeAppSettings defaults homeCards to all true and preserves partial boolean toggles', () => {
  const legacy = sanitizeAppSettings({ topicMedium: 'en' });
  assert.deepEqual(legacy.homeCards, {
    countdown: true,
    weekPlanner: true,
    workedHours: true,
    heatmap: true,
    todos: true,
  });

  const partial = sanitizeAppSettings({
    homeCards: { countdown: false, heatmap: false, workedHours: 'bad', todos: false },
  });
  assert.deepEqual(partial.homeCards, {
    countdown: false,
    weekPlanner: true,
    workedHours: true,
    heatmap: false,
    todos: false,
  });

  const weekPlannerOff = sanitizeAppSettings({
    homeCards: { countdown: true, weekPlanner: false, workedHours: true, heatmap: true, todos: true },
  });
  assert.equal(weekPlannerOff.homeCards.weekPlanner, false);
});

test('sanitizeHomeCardOrder, reorderHomeCardSection, and JSON backup migrate and preserve custom card order safely', () => {
  assert.deepEqual(sanitizeHomeCardOrder(null), ['weekPlanner', 'analytics', 'todos']);
  // Legacy saved layout without weekPlanner inserts weekPlanner right before analytics without resetting saved positions
  assert.deepEqual(sanitizeHomeCardOrder(['analytics', 'todos']), [
    'weekPlanner',
    'analytics',
    'todos',
  ]);
  assert.deepEqual(sanitizeHomeCardOrder(['todos', 'analytics']), [
    'todos',
    'weekPlanner',
    'analytics',
  ]);
  assert.deepEqual(sanitizeHomeCardOrder(['todos', 'todos', 'subjects', 'countdown']), [
    'todos',
    'weekPlanner',
    'analytics',
  ]);
  // Explicit user placement of weekPlanner is preserved untouched
  assert.deepEqual(sanitizeHomeCardOrder(['analytics', 'todos', 'weekPlanner']), [
    'analytics',
    'todos',
    'weekPlanner',
  ]);

  const movedDown = reorderHomeCardSection(
    ['weekPlanner', 'analytics', 'todos'],
    'weekPlanner',
    'down',
  );
  assert.deepEqual(movedDown, ['analytics', 'weekPlanner', 'todos']);
  const movedUp = reorderHomeCardSection(movedDown, 'todos', 'up');
  assert.deepEqual(movedUp, ['analytics', 'todos', 'weekPlanner']);
  assert.deepEqual(reorderHomeCardSection(movedUp, 'analytics', 'up'), [
    'analytics',
    'todos',
    'weekPlanner',
  ]);

  const backupJson = JSON.stringify({
    version: 4,
    exportedAt: '2026-12-24T00:00:00.000Z',
    study_sessions: [],
    todos: [],
    unit_statuses: {},
    paper_attempts: [],
    past_paper_logs: [],
    mistakes: [],
    resources: [],
    pinned_playlists: [],
    app_settings: {
      ...DEFAULT_APP_SETTINGS,
      homeCardOrder: ['todos', 'analytics'],
    },
  });
  const parsed = parseAndValidateBackupJson(backupJson);
  assert.equal(parsed.valid, true);
  if (parsed.valid) {
    assert.deepEqual(parsed.state.app_settings.homeCardOrder, [
      'todos',
      'weekPlanner',
      'analytics',
    ]);
    assert.equal(parsed.state.app_settings.homeCards.weekPlanner, true);
  }
});
