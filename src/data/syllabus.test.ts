import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SYLLABUS_UNITS,
  cycleUnitStatus,
  getUnitTitle,
  getUnitsBySubject,
  normalizeUnitStatus,
} from './syllabus';

test('SYLLABUS_UNITS contains exactly 35 verbatim Sri Lanka A/L Bio Science units', () => {
  assert.equal(SYLLABUS_UNITS.length, 35);
  assert.equal(getUnitsBySubject('biology').length, 10);
  assert.equal(getUnitsBySubject('chemistry').length, 14);
  assert.equal(getUnitsBySubject('physics').length, 11);

  // Spot check verbatim bilingual pairs
  const bio5 = SYLLABUS_UNITS.find((u) => u.id === 'bio-05');
  assert.equal(bio5?.title_si, 'සත්ත්ව ආකාරය හා ක්‍රියාකාරිත්වය (කොටස් I හා II)');
  assert.equal(bio5?.title_en, 'Animal Form and Function (Parts I & II)');

  const chem6 = SYLLABUS_UNITS.find((u) => u.id === 'chem-06');
  assert.equal(chem6?.title_si, 's, p සහ d ගොනු මූලද්‍රව්‍යවල රසායනය');
  assert.equal(chem6?.title_en, 'Chemistry of s, p, and d Block Elements');

  const phys11 = SYLLABUS_UNITS.find((u) => u.id === 'phys-11');
  assert.equal(phys11?.title_si, 'පදාර්ථය හා විකිරණ');
  assert.equal(phys11?.title_en, 'Matter and Radiation');
});

test('cycleUnitStatus cycles cleanly through Not Started -> Revising -> Covered -> Not Started and migrates legacy values', () => {
  assert.equal(cycleUnitStatus('Not Started'), 'Revising');
  assert.equal(cycleUnitStatus('Revising'), 'Covered');
  assert.equal(cycleUnitStatus('Covered'), 'Not Started');

  assert.equal(normalizeUnitStatus('Weak'), 'Not Started');
  assert.equal(normalizeUnitStatus('Rusty'), 'Not Started');
  assert.equal(normalizeUnitStatus('Solid'), 'Covered');
  assert.equal(normalizeUnitStatus('Revising'), 'Revising');
  assert.equal(normalizeUnitStatus('Covered'), 'Covered');
});

test('getUnitTitle switches only between title_si and title_en', () => {
  const unit = SYLLABUS_UNITS[0];
  assert.equal(getUnitTitle(unit, 'en'), 'Introduction to Biology');
  assert.equal(getUnitTitle(unit, 'si'), 'ජීව විද්‍යාව හැඳින්වීම');
});
