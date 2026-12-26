import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoWorkspace, DEMO_DISPLAY_NAME } from './demoData';
import { SYLLABUS_UNITS } from './syllabus';
import { getColomboDateKey } from '../lib/time';
import { getColomboWeekStart } from '../lib/weekPlanner';

test('createDemoWorkspace populates realistic Asia/Colombo-anchored demo data with zero School labels and Physics-only Wiwarana', () => {
  const fixedNow = new Date('2026-12-26T09:00:00+05:30');
  const todayKey = getColomboDateKey(fixedNow);
  const weekStart = getColomboWeekStart(todayKey);

  const demo = createDemoWorkspace(fixedNow);

  assert.equal(demo.displayName, DEMO_DISPLAY_NAME);
  assert.equal(demo.displayName, 'Demo');
  assert.equal(demo.store.app_settings.examDate, '2027-08-03');
  assert.equal(demo.store.app_settings.hasSelectedMedium, true);

  // Sessions cover all 3 subjects and never fall in the future
  const sessionSubjects = new Set(demo.store.study_sessions.map((s) => s.subject));
  assert.deepEqual([...sessionSubjects].sort(), ['biology', 'chemistry', 'physics']);
  assert.ok(demo.store.study_sessions.every((s) => s.dateKey <= todayKey));
  assert.ok(demo.store.study_sessions.some((s) => s.dateKey === todayKey));

  // Weekly Planner blocks include current week across all 4 subjects and NEVER use "School"
  const currentWeekBlocks = demo.weeklyPlanBlocks.filter((b) => b.weekStart === weekStart);
  assert.ok(currentWeekBlocks.length >= 12);
  const blockSubjects = new Set(currentWeekBlocks.map((b) => b.subject));
  assert.deepEqual([...blockSubjects].sort(), ['bio', 'chem', 'general', 'phys']);
  assert.ok(currentWeekBlocks.some((b) => b.blockType === 'class'));
  assert.ok(currentWeekBlocks.some((b) => b.blockType === 'study'));
  assert.ok(currentWeekBlocks.some((b) => b.blockType === 'paper'));
  assert.ok(demo.weeklyPlanBlocks.every((b) => !/school/i.test(b.title)));

  // Syllabus unit progress maps strictly to real SYLLABUS_UNITS including physics-practicals
  const validUnitIds = new Set(SYLLABUS_UNITS.map((u) => u.id));
  for (const unitId of Object.keys(demo.store.unit_statuses)) {
    assert.ok(validUnitIds.has(unitId), `Unknown demo unitId: ${unitId}`);
  }
  assert.ok(demo.store.unit_statuses['physics-practicals']);

  // Score logs include Physics 2023 (38/50), Chemistry 2022 (34/50), Biology 2023 (41/50)
  assert.ok(
    demo.store.past_paper_logs.some(
      (l) => l.subject === 'physics' && l.year === 2023 && l.score === 38 && l.maxScore === 50,
    ),
  );
  assert.ok(
    demo.store.past_paper_logs.some(
      (l) => l.subject === 'chemistry' && l.year === 2022 && l.score === 34 && l.maxScore === 50,
    ),
  );
  assert.ok(
    demo.store.past_paper_logs.some(
      (l) => l.subject === 'biology' && l.year === 2023 && l.score === 41 && l.maxScore === 50,
    ),
  );

  // Demo paper packs enforce Physics-only Wiwarana and hold no private storage URLs
  for (const pack of demo.paperPacks) {
    if (pack.subject !== 'physics') {
      assert.equal(pack.hasWiwarana, false);
    }
    assert.equal(pack.answers, null);
    assert.equal(pack.storagePrefix, '');
    assert.deepEqual(pack.questionPaths, []);
    assert.deepEqual(pack.wiwaranaPaths, {});
  }
});
