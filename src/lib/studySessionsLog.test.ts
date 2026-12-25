import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSessionDayHeading,
  getStudySessionSourceLabel,
  groupSessionsByColomboDay,
  resolveStudySessionSource,
  validateAndBuildManualSession,
} from './studySessionsLog';
import { getColomboDateKey } from './time';
import type { StudySession } from '../types/lockin';

// Fixed reference instant: 2026-12-25 14:30:00 +05:30 (2026-12-25T09:00:00.000Z)
const REF_NOW = new Date('2026-12-25T09:00:00.000Z');

describe('Study Sessions Log pure logic', () => {
  it('resolves explicit sources and gracefully falls back for legacy rows', () => {
    assert.equal(
      resolveStudySessionSource({ id: 'sess-1', preset: 'pomo25', source: undefined }),
      'study',
    );
    assert.equal(
      resolveStudySessionSource({ id: 'ses-mcq-123', preset: 'mcq2h', source: undefined }),
      'mcq',
    );
    assert.equal(
      resolveStudySessionSource({ id: 'ses-manual-456', preset: 'stopwatch', source: undefined }),
      'manual',
    );
    assert.equal(
      resolveStudySessionSource({ id: 'sess-custom', preset: 'stopwatch', source: 'manual' }),
      'manual',
    );

    assert.equal(getStudySessionSourceLabel('study'), 'Study Mode');
    assert.equal(getStudySessionSourceLabel('mcq'), 'MCQ Mode');
    assert.equal(getStudySessionSourceLabel('manual'), 'Manual');
  });

  it('rejects invalid manual session inputs (0m, negative, >24h, future Colombo date, bad calendar date)', () => {
    const zero = validateAndBuildManualSession(
      { subject: 'biology', dateKey: '2026-12-25', hours: 0, minutes: 0 },
      REF_NOW,
    );
    assert.equal(zero.ok, false);

    const negative = validateAndBuildManualSession(
      { subject: 'biology', dateKey: '2026-12-25', hours: -1, minutes: 30 },
      REF_NOW,
    );
    assert.equal(negative.ok, false);

    const tooLong = validateAndBuildManualSession(
      { subject: 'physics', dateKey: '2026-12-25', hours: 25, minutes: 0 },
      REF_NOW,
    );
    assert.equal(tooLong.ok, false);

    const future = validateAndBuildManualSession(
      { subject: 'chemistry', dateKey: '2026-12-26', hours: 1, minutes: 0 },
      REF_NOW,
    );
    assert.equal(future.ok, false);

    const impossibleDate = validateAndBuildManualSession(
      { subject: 'biology', dateKey: '2026-02-30', hours: 1, minutes: 0 },
      REF_NOW,
    );
    assert.equal(impossibleDate.ok, false);
  });

  it('builds a valid manual StudySession anchored cleanly to Asia/Colombo date', () => {
    const todayRes = validateAndBuildManualSession(
      {
        subject: 'biology',
        dateKey: '2026-12-25',
        hours: '1',
        minutes: '25',
        note: '  Cell respiration essay practice  ',
      },
      REF_NOW,
    );
    assert.equal(todayRes.ok, true);
    if (!todayRes.ok) return;

    assert.equal(todayRes.session.subject, 'biology');
    assert.equal(todayRes.session.durationSeconds, 85 * 60);
    assert.equal(todayRes.session.dateKey, '2026-12-25');
    assert.equal(todayRes.session.source, 'manual');
    assert.equal(todayRes.session.intention, 'Cell respiration essay practice');
    assert.equal(getColomboDateKey(new Date(todayRes.session.endedAt)), '2026-12-25');

    const pastRes = validateAndBuildManualSession(
      {
        subject: 'physics',
        dateKey: '2026-12-20',
        hours: '0',
        minutes: '45',
        note: '',
      },
      REF_NOW,
    );
    assert.equal(pastRes.ok, true);
    if (!pastRes.ok) return;

    assert.equal(pastRes.session.durationSeconds, 45 * 60);
    assert.equal(pastRes.session.dateKey, '2026-12-20');
    assert.equal(getColomboDateKey(new Date(pastRes.session.endedAt)), '2026-12-20');
  });

  it('groups sessions newest-first by Asia/Colombo day with subject filtering and zero timezone labels', () => {
    const sample: StudySession[] = [
      {
        id: 's-old',
        subject: 'chemistry',
        unitId: null,
        preset: 'stopwatch',
        intention: 'Energetics notes',
        durationSeconds: 3600,
        startedAt: '2026-12-23T06:00:00.000Z',
        endedAt: '2026-12-23T07:00:00.000Z',
        dateKey: '2026-12-23',
      },
      {
        id: 's-yest',
        subject: 'physics',
        unitId: null,
        preset: 'mcq2h',
        intention: 'Physics 2024 Paper I',
        durationSeconds: 2700,
        startedAt: '2026-12-24T06:00:00.000Z',
        endedAt: '2026-12-24T06:45:00.000Z',
        dateKey: '2026-12-24',
        source: 'mcq',
      },
      {
        id: 's-today-1',
        subject: 'biology',
        unitId: null,
        preset: 'stopwatch',
        intention: 'Genetics',
        durationSeconds: 1800,
        startedAt: '2026-12-25T05:00:00.000Z',
        endedAt: '2026-12-25T05:30:00.000Z',
        dateKey: '2026-12-25',
        source: 'manual',
      },
      {
        id: 's-today-2',
        subject: 'biology',
        unitId: null,
        preset: 'pomo50',
        intention: 'Plant Form',
        durationSeconds: 3000,
        startedAt: '2026-12-25T07:00:00.000Z',
        endedAt: '2026-12-25T07:50:00.000Z',
        dateKey: '2026-12-25',
        source: 'study',
      },
    ];

    const allGroups = groupSessionsByColomboDay(sample, 'all', REF_NOW);
    assert.equal(allGroups.length, 3);
    assert.equal(allGroups[0].label, 'Today');
    assert.equal(allGroups[0].sessions.map((s) => s.id).join(','), 's-today-2,s-today-1');
    assert.equal(allGroups[0].totalMinutes, 80);
    assert.equal(allGroups[1].label, 'Yesterday');
    assert.equal(allGroups[2].label, '23 Dec 2026');

    for (const g of allGroups) {
      assert.doesNotMatch(g.label, /colombo|\+05:30|lkt|utc|gmt/i);
    }

    const physOnly = groupSessionsByColomboDay(sample, 'physics', REF_NOW);
    assert.equal(physOnly.length, 1);
    assert.equal(physOnly[0].sessions[0].id, 's-yest');

    assert.equal(formatSessionDayHeading('2026-12-25', REF_NOW), 'Today');
    assert.equal(formatSessionDayHeading('2026-12-24', REF_NOW), 'Yesterday');
    assert.equal(formatSessionDayHeading('2026-12-20', REF_NOW), '20 Dec 2026');
  });
});
