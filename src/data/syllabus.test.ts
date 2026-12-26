import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SYLLABUS_UNITS,
  cycleUnitStatus,
  getUnitCodeLabel,
  getUnitTitle,
  getUnitsBySubject,
  normalizeUnitStatus,
} from './syllabus';

test('SYLLABUS_UNITS contains 36 units (Bio 10, Chem 14, Physics Practicals + Units 01-11)', () => {
  assert.equal(SYLLABUS_UNITS.length, 36);
  const bioUnits = getUnitsBySubject('biology');
  const chemUnits = getUnitsBySubject('chemistry');
  const physUnits = getUnitsBySubject('physics');

  assert.equal(bioUnits.length, 10);
  assert.equal(chemUnits.length, 14);
  assert.equal(physUnits.length, 12);

  // Practicals appears ONLY in Physics, placed directly before Unit 01
  assert.equal(bioUnits.some((u) => u.id === 'physics-practicals'), false);
  assert.equal(chemUnits.some((u) => u.id === 'physics-practicals'), false);
  assert.equal(physUnits[0].id, 'physics-practicals');
  assert.equal(physUnits[0].title_si, 'ප්‍රායෝගික පරීක්ෂණ');
  assert.equal(physUnits[0].title_en, 'Practicals');
  assert.equal(getUnitCodeLabel(physUnits[0]), 'P');
  assert.equal(physUnits[0].subtopics.length, 42);
  assert.equal(physUnits[0].subtopics[0].title_si, 'වර්නියර් කැලිපරය');
  assert.equal(physUnits[0].subtopics[0].title_en, 'Vernier Callipers');
  assert.equal(physUnits[0].subtopics[41].title_si, 'ජේගර් ක්‍රමය');
  assert.equal(physUnits[0].subtopics[41].title_en, "Surface Tension by Jaeger's Method");

  // Existing Physics Units 01-11 stay intact and numbered 01-11
  assert.equal(physUnits[1].id, 'phys-01');
  assert.equal(getUnitCodeLabel(physUnits[1]), '01');
  assert.equal(physUnits[11].id, 'phys-11');
  assert.equal(getUnitCodeLabel(physUnits[11]), '11');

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
