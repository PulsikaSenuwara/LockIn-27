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

test('hydrateStoreState migrates Phase 1 legacy data with missing Phase 2 fields safely', () => {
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
    // Legacy Phase 1 PastPaperLog without dateKey!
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
    // Legacy Phase 1 MistakeEntry without reviewed boolean!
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
    // Legacy Phase 1 app_settings missing sweepTint, bgMode, cursorShip
    app_settings: {
      topicMedium: 'si',
      hasSelectedMedium: true,
      examDate: '2027-08-09',
      ambientPreset: 'rain',
      ambientVolume: 0.5,
    },
    // Missing resources, books_vault, books_page_index, mcq_questions, mcq_attempts
  });

  assert.equal(hydrated.past_paper_logs.length, 1);
  assert.equal(hydrated.past_paper_logs[0].dateKey, '2026-12-19');
  assert.equal(hydrated.mistakes.length, 1);
  assert.equal(hydrated.mistakes[0].reviewed, false);
  assert.deepEqual(hydrated.resources, []);
  assert.deepEqual(hydrated.books_vault, []);
  assert.deepEqual(hydrated.books_page_index, []);
  assert.deepEqual(hydrated.mcq_questions, []);
  assert.deepEqual(hydrated.mcq_attempts, []);
  assert.equal(hydrated.app_settings.topicMedium, 'si');
  assert.equal(hydrated.app_settings.cursorShip, false);
  assert.deepEqual(hydrated.app_settings.homeCardOrder, [...DEFAULT_HOME_CARD_ORDER]);

  // Also ensure Phase 2 paper trend chart handles migrated logs cleanly
  const trends = buildPaperTrendSeries(hydrated.past_paper_logs, 'physics');
  assert.equal(trends.paper1.length, 1);
  assert.equal(trends.paper1[0].percent, 82);
});

test('hydrateStoreState recovers cleanly from null, wrong types, and malformed entries', () => {
  const hydrated = hydrateStoreState({
    study_sessions: null,
    todos: { bad: true },
    unit_statuses: ['not', 'a', 'record'],
    mcq_questions: [null, 42, { subject: 'invalid' }, { subject: 'biology', stem: 'Valid?', options: ['A', 'B'] }],
    mcq_attempts: 'corrupted',
    past_paper_logs: null,
    mistakes: [null, { subject: 'chemistry' }],
    resources: null,
    books_vault: undefined,
    books_page_index: 123,
    app_settings: null,
  });

  assert.deepEqual(hydrated.study_sessions, []);
  assert.deepEqual(hydrated.todos, []);
  assert.deepEqual(hydrated.unit_statuses, {});
  assert.equal(hydrated.mcq_questions.length, 1);
  assert.equal(hydrated.mcq_questions[0].options.length, 5);
  assert.equal(hydrated.mcq_questions[0].correctOption, 1);
  assert.deepEqual(hydrated.mcq_attempts, []);
  assert.deepEqual(hydrated.past_paper_logs, []);
  assert.deepEqual(hydrated.mistakes, []);
  assert.deepEqual(hydrated.resources, []);
  assert.deepEqual(hydrated.books_vault, []);
  assert.deepEqual(hydrated.books_page_index, []);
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
  });

  assert.equal(clean.topicMedium, 'en');
  assert.equal(clean.hasSelectedMedium, false);
  assert.equal(clean.examDate, DEFAULT_APP_SETTINGS.examDate);
  assert.equal(clean.ambientPreset, 'off');
  assert.equal(clean.ambientVolume, 1);
  assert.equal(clean.cursorShip, false);
  assert.equal('sweepTint' in clean, false);
  assert.equal('bgMode' in clean, false);
  assert.deepEqual(clean.homeCardOrder, ['countdown', 'analytics', 'todos']);
});

test('parseAndValidateBackupJson safely hydrates v1 backup payloads missing Phase 2 collections', () => {
  const v1Json = JSON.stringify({
    version: 1,
    exportedAt: '2026-12-01T00:00:00.000Z',
    study_sessions: [],
    todos: [],
    unit_statuses: {},
    mcq_questions: [],
    mcq_attempts: [],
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
    assert.deepEqual(parsed.state.resources, []);
    assert.deepEqual(parsed.state.books_vault, []);
    assert.deepEqual(parsed.state.books_page_index, []);
    assert.deepEqual(parsed.state.pinned_playlists, []);
    assert.equal(parsed.state.app_settings.cursorShip, false);
    assert.equal(parsed.state.app_settings.audioSource, 'ambient');
    assert.equal(parsed.state.app_settings.spotifyAutoSync, false);
    assert.equal(parsed.state.app_settings.spotifyMonochromeArt, true);
    assert.deepEqual(parsed.state.app_settings.homeCardOrder, ['countdown', 'analytics', 'todos']);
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
    version: 3,
    exportedAt: '2026-12-24T00:00:00.000Z',
    study_sessions: [],
    todos: [],
    unit_statuses: {},
    mcq_questions: [],
    mcq_attempts: [],
    past_paper_logs: [],
    mistakes: [],
    resources: [],
    books_vault: [],
    books_page_index: [],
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
    workedHours: true,
    heatmap: true,
    todos: true,
  });

  const partial = sanitizeAppSettings({
    homeCards: { countdown: false, heatmap: false, workedHours: 'bad', todos: false },
  });
  assert.deepEqual(partial.homeCards, {
    countdown: false,
    workedHours: true,
    heatmap: false,
    todos: false,
  });
});

test('sanitizeHomeCardOrder, reorderHomeCardSection, and JSON backup preserve custom card order safely', () => {
  assert.deepEqual(sanitizeHomeCardOrder(null), ['countdown', 'analytics', 'todos']);
  assert.deepEqual(sanitizeHomeCardOrder(['todos', 'todos', 'subjects', 'countdown']), [
    'todos',
    'countdown',
    'analytics',
  ]);

  const movedUp = reorderHomeCardSection(['countdown', 'analytics', 'todos'], 'todos', 'up');
  assert.deepEqual(movedUp, ['countdown', 'todos', 'analytics']);
  const movedTop = reorderHomeCardSection(movedUp, 'todos', 'up');
  assert.deepEqual(movedTop, ['todos', 'countdown', 'analytics']);
  // Boundary clamp at index 0
  assert.deepEqual(reorderHomeCardSection(movedTop, 'todos', 'up'), [
    'todos',
    'countdown',
    'analytics',
  ]);
  const movedDown = reorderHomeCardSection(movedTop, 'todos', 'down');
  assert.deepEqual(movedDown, ['countdown', 'todos', 'analytics']);

  const backupJson = JSON.stringify({
    version: 3,
    exportedAt: '2026-12-24T00:00:00.000Z',
    study_sessions: [],
    todos: [],
    unit_statuses: {},
    mcq_questions: [],
    mcq_attempts: [],
    past_paper_logs: [],
    mistakes: [],
    resources: [],
    books_vault: [],
    books_page_index: [],
    pinned_playlists: [],
    app_settings: {
      ...DEFAULT_APP_SETTINGS,
      homeCardOrder: ['todos', 'analytics', 'countdown'],
    },
  });
  const parsed = parseAndValidateBackupJson(backupJson);
  assert.equal(parsed.valid, true);
  if (parsed.valid) {
    assert.deepEqual(parsed.state.app_settings.homeCardOrder, [
      'todos',
      'analytics',
      'countdown',
    ]);
  }
});

