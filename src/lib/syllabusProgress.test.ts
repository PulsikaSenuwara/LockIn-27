import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SYLLABUS_UNITS, getUnitById, getUnitsBySubject } from '../data/syllabus';
import {
  computeManualUnitStatusPatch,
  computeSubjectCoverage,
  computeSubtopicTogglePatch,
  getUnitSubtopicStats,
  sanitizeSubtopicProgress,
} from './syllabusProgress';
import type { UnitProgressRecord } from '../types/lockin';

describe('Syllabus Subtopics Seed & Coverage Logic', () => {
  it('seeds exact finalized bilingual subtopic counts across all 36 Biology, Chemistry, and Physics units (including 42 Physics practicals)', () => {
    const expectedCounts: Record<string, number> = {
      'bio-01': 0,
      'bio-02': 11,
      'bio-03': 7,
      'bio-04': 7,
      'bio-05': 12,
      'bio-06': 5,
      'bio-07': 4,
      'bio-08': 5,
      'bio-09': 6,
      'bio-10': 5,
      'chem-01': 1,
      'chem-02': 4,
      'chem-03': 3,
      'chem-04': 3,
      'chem-05': 4,
      'chem-06': 4,
      'chem-07': 3,
      'chem-08': 5,
      'chem-09': 5,
      'chem-10': 3,
      'chem-11': 3,
      'chem-12': 3,
      'chem-13': 3,
      'chem-14': 3,
      'physics-practicals': 42,
      'phys-01': 4,
      'phys-02': 6,
      'phys-03': 7,
      'phys-04': 7,
      'phys-05': 3,
      'phys-06': 4,
      'phys-07': 3,
      'phys-08': 5,
      'phys-09': 4,
      'phys-10': 3,
      'phys-11': 5,
    };

    const seenIds = new Set<string>();
    for (const unit of SYLLABUS_UNITS) {
      assert.equal(
        unit.subtopics.length,
        expectedCounts[unit.id],
        `Unexpected subtopic count for ${unit.id}`,
      );
      for (const s of unit.subtopics) {
        assert.ok(s.title_si.trim().length > 0, `Empty Sinhala title on ${s.id}`);
        assert.ok(s.title_en.trim().length > 0, `Empty English title on ${s.id}`);
        assert.equal(seenIds.has(s.id), false, `Duplicate subtopic ID ${s.id}`);
        seenIds.add(s.id);
      }
    }

    // Spot-check critical requirements
    const bio01 = getUnitById('bio-01')!;
    assert.equal(bio01.subtopics.length, 0);

    const chem01 = getUnitById('chem-01')!;
    assert.equal(chem01.subtopics.length, 1);
    assert.equal(chem01.subtopics[0].title_si, 'හයිඩ්‍රජන් වර්ණාවලිය');
    assert.equal(chem01.subtopics[0].title_en, 'Hydrogen spectrum');
  });

  it('auto-syncs unit status when toggling subtopics (partial -> Revising, all -> Covered, none -> Not Started)', () => {
    const phys01 = getUnitById('phys-01')!;
    let rec: UnitProgressRecord = {
      unitId: phys01.id,
      status: 'Not Started',
      notes: '',
      updatedAt: '2026-12-25T00:00:00.000Z',
    };

    // Toggle 1 of 4 -> Revising
    const p1 = computeSubtopicTogglePatch(phys01, rec, phys01.subtopics[0].id);
    assert.equal(p1.status, 'Revising');
    assert.equal(Object.keys(p1.subtopicProgress).length, 1);
    rec = { ...rec, ...p1 };

    // Toggle remaining 3 -> Covered
    for (let i = 1; i < phys01.subtopics.length; i += 1) {
      const next = computeSubtopicTogglePatch(phys01, rec, phys01.subtopics[i].id);
      rec = { ...rec, ...next };
    }
    assert.equal(rec.status, 'Covered');
    assert.equal(getUnitSubtopicStats(phys01, rec).coveredCount, 4);

    // Uncheck 1 -> drops back to Revising
    const pBack = computeSubtopicTogglePatch(phys01, rec, phys01.subtopics[0].id);
    assert.equal(pBack.status, 'Revising');
    assert.equal(Object.keys(pBack.subtopicProgress).length, 3);
  });

  it('syncs subtopics on manual unit status cycling (Covered checks all, Not Started unchecks all)', () => {
    const bio02 = getUnitById('bio-02')!;
    const coveredPatch = computeManualUnitStatusPatch(bio02, undefined, 'Covered');
    assert.equal(coveredPatch.status, 'Covered');
    assert.equal(Object.keys(coveredPatch.subtopicProgress).length, 11);

    const resetPatch = computeManualUnitStatusPatch(
      bio02,
      {
        unitId: bio02.id,
        status: 'Covered',
        notes: '',
        subtopicProgress: coveredPatch.subtopicProgress,
        updatedAt: '2026-12-25T00:00:00.000Z',
      },
      'Not Started',
    );
    assert.equal(resetPatch.status, 'Not Started');
    assert.equal(Object.keys(resetPatch.subtopicProgress).length, 0);
  });

  it('smoothly computes overall subject coverage from both subtopics and no-subtopic units', () => {
    const bioUnits = getUnitsBySubject('biology');
    const emptyCoverage = computeSubjectCoverage(bioUnits, {});
    assert.equal(emptyCoverage.percent, 0);
    assert.equal(emptyCoverage.coveredUnits, 0);
    assert.equal(emptyCoverage.totalSubtopics, 62);

    // Check 5 of 11 in Bio 02 + mark Bio 01 Covered
    const bio02 = getUnitById('bio-02')!;
    const subMap: Record<string, boolean> = {};
    for (let i = 0; i < 5; i += 1) subMap[bio02.subtopics[i].id] = true;

    const partial = computeSubjectCoverage(bioUnits, {
      'bio-01': {
        unitId: 'bio-01',
        status: 'Covered',
        notes: '',
        updatedAt: '2026-12-25T00:00:00.000Z',
      },
      'bio-02': {
        unitId: 'bio-02',
        status: 'Revising',
        notes: '',
        subtopicProgress: subMap,
        updatedAt: '2026-12-25T00:00:00.000Z',
      },
    });
    assert.equal(partial.coveredUnits, 1);
    assert.equal(partial.revisingUnits, 1);
    assert.equal(partial.coveredSubtopics, 5);
    // (1 + 5/11) / 10 = 14.54% -> 15%
    assert.equal(partial.percent, 15);
  });

  it('auto-syncs and tracks coverage across all 42 Physics practicals', () => {
    const practicals = getUnitById('physics-practicals')!;
    assert.equal(practicals.subtopics.length, 42);

    // Checking 1 practical -> Revising
    const p1 = computeSubtopicTogglePatch(practicals, undefined, practicals.subtopics[0].id);
    assert.equal(p1.status, 'Revising');
    assert.equal(Object.keys(p1.subtopicProgress).length, 1);

    // Manually cycling to Covered -> checks all 42 practicals
    const covered = computeManualUnitStatusPatch(practicals, undefined, 'Covered');
    assert.equal(covered.status, 'Covered');
    assert.equal(Object.keys(covered.subtopicProgress).length, 42);

    // Included cleanly in Physics overall coverage (12 units total)
    const physUnits = getUnitsBySubject('physics');
    const physCoverage = computeSubjectCoverage(physUnits, {
      'physics-practicals': {
        unitId: 'physics-practicals',
        status: covered.status,
        notes: '',
        subtopicProgress: covered.subtopicProgress,
        updatedAt: '2026-12-26T00:00:00.000Z',
      },
    });
    assert.equal(physCoverage.totalUnits, 12);
    assert.equal(physCoverage.coveredUnits, 1);
    assert.equal(physCoverage.coveredSubtopics, 42);
    assert.equal(physCoverage.percent, 8); // 1 / 12 ~= 8%
  });

  it('sanitizes untrusted subtopicProgress maps safely', () => {
    const clean = sanitizeSubtopicProgress(
      {
        'chem-01-s01': true,
        'chem-01-s02': false,
        __proto__: true,
        constructor: true,
        bad: 'yes',
      },
      new Set(['chem-01-s01']),
    );
    assert.deepEqual(clean, { 'chem-01-s01': true });
  });
});
