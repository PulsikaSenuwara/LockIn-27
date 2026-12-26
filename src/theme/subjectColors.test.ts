import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SUBJECT_COLOR_PALETTE,
  getSubjectColorClasses,
  toSubjectColorKey,
} from './subjectColors';

test('permanent Option 1 Subject Colors palette matches exact Mint/Sky/Butter pastel tokens', () => {
  assert.equal(SUBJECT_COLOR_PALETTE.bio.accent, '#86EFAC');
  assert.equal(SUBJECT_COLOR_PALETTE.bio.text, '#DCFCE7');
  assert.equal(SUBJECT_COLOR_PALETTE.bio.classText, '#A8C8B5');

  assert.equal(SUBJECT_COLOR_PALETTE.chem.accent, '#93C5FD');
  assert.equal(SUBJECT_COLOR_PALETTE.chem.text, '#DBEAFE');
  assert.equal(SUBJECT_COLOR_PALETTE.chem.classText, '#A9C2D4');

  assert.equal(SUBJECT_COLOR_PALETTE.phys.accent, '#FDE68A');
  assert.equal(SUBJECT_COLOR_PALETTE.phys.text, '#FEF3C7');
  assert.equal(SUBJECT_COLOR_PALETTE.phys.classText, '#D4C29F');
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
});
