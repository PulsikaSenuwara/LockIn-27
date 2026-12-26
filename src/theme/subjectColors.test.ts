import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SUBJECT_COLORS_MODE,
  SUBJECT_COLOR_PALETTES,
  getSubjectColorClasses,
  resolvePlannerSubjectColorsAttr,
  resolveRootSubjectColorsAttr,
  sanitizeSubjectColorsMode,
  toSubjectColorKey,
} from './subjectColors';

test('sanitizeSubjectColorsMode defaults safely to planner and accepts off/planner/all', () => {
  assert.equal(DEFAULT_SUBJECT_COLORS_MODE, 'planner');
  assert.equal(sanitizeSubjectColorsMode('off'), 'off');
  assert.equal(sanitizeSubjectColorsMode('planner'), 'planner');
  assert.equal(sanitizeSubjectColorsMode('all'), 'all');
  assert.equal(sanitizeSubjectColorsMode(null), 'planner');
  assert.equal(sanitizeSubjectColorsMode('neon'), 'planner');
  assert.equal(sanitizeSubjectColorsMode(undefined), 'planner');
});

test('root and planner data-subject-colors attributes resolve cleanly for Off, Planner, and All modes', () => {
  assert.equal(resolveRootSubjectColorsAttr('off'), 'off');
  assert.equal(resolvePlannerSubjectColorsAttr('off'), 'off');

  assert.equal(resolveRootSubjectColorsAttr('planner'), 'off');
  assert.equal(resolvePlannerSubjectColorsAttr('planner'), 'on');

  assert.equal(resolveRootSubjectColorsAttr('all'), 'on');
  assert.equal(resolvePlannerSubjectColorsAttr('all'), 'on');
});

test('subject color helpers map app and planner subjects to centralized CSS token classes', () => {
  assert.equal(toSubjectColorKey('biology'), 'bio');
  assert.equal(toSubjectColorKey('chemistry'), 'chem');
  assert.equal(toSubjectColorKey('physics'), 'phys');
  assert.equal(toSubjectColorKey('general'), null);

  const bio = getSubjectColorClasses('biology');
  assert.equal(bio.shortTag, 'BIO');
  assert.equal(bio.pill, 'subj-pill-bio');
  assert.equal(bio.bar, 'subj-bar-bio');
  assert.equal(bio.check, 'subj-check-bio');
  assert.equal(bio.accentVar, 'var(--subj-bio-accent)');

  const chem = getSubjectColorClasses('chemistry');
  assert.equal(chem.shortTag, 'CHEM');
  assert.equal(chem.pill, 'subj-pill-chem');

  const phys = getSubjectColorClasses('physics');
  assert.equal(phys.shortTag, 'PHYS');
  assert.equal(phys.pill, 'subj-pill-phys');

  // Verify exact Option 1 pastel hexes match the spec
  assert.equal(SUBJECT_COLOR_PALETTES.on.bio.accent, '#86EFAC');
  assert.equal(SUBJECT_COLOR_PALETTES.on.chem.accent, '#93C5FD');
  assert.equal(SUBJECT_COLOR_PALETTES.on.phys.accent, '#FDE68A');
  assert.equal(SUBJECT_COLOR_PALETTES.off.bio.accent, '#E4E4E7');
  assert.equal(SUBJECT_COLOR_PALETTES.off.chem.accent, '#D4D4D8');
  assert.equal(SUBJECT_COLOR_PALETTES.off.phys.accent, '#A1A1AA');
});
