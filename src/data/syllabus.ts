import type {
  SubjectId,
  SyllabusSubtopic,
  SyllabusUnit,
  TopicMedium,
  UnitStatus,
} from '../types/lockin';

export const SUBJECT_LIST: readonly {
  id: SubjectId;
  name: string;
  shortCode: string;
  unitCount: number;
}[] = [
  { id: 'biology', name: 'Biology', shortCode: 'BIO', unitCount: 10 },
  { id: 'chemistry', name: 'Chemistry', shortCode: 'CHEM', unitCount: 14 },
  { id: 'physics', name: 'Physics', shortCode: 'PHYS', unitCount: 12 },
] as const;

export const SUBJECT_MAP: Record<
  SubjectId,
  { id: SubjectId; name: string; shortCode: string; unitCount: number }
> = {
  biology: SUBJECT_LIST[0],
  chemistry: SUBJECT_LIST[1],
  physics: SUBJECT_LIST[2],
};

export const UNIT_STATUS_ORDER: readonly UnitStatus[] = [
  'Not Started',
  'Revising',
  'Covered',
] as const;

export function normalizeUnitStatus(raw: unknown): UnitStatus {
  if (raw === 'Covered' || raw === 'Solid') return 'Covered';
  if (raw === 'Revising') return 'Revising';
  return 'Not Started';
}

export function cycleUnitStatus(current: UnitStatus): UnitStatus {
  const normalized = normalizeUnitStatus(current);
  const idx = UNIT_STATUS_ORDER.indexOf(normalized);
  return UNIT_STATUS_ORDER[(idx + 1) % UNIT_STATUS_ORDER.length];
}

export function getUnitTitle(unit: SyllabusUnit, medium: TopicMedium): string {
  return medium === 'si' ? unit.title_si : unit.title_en;
}

export function getUnitCodeLabel(unit: Pick<SyllabusUnit, 'order' | 'codeLabel'>): string {
  return unit.codeLabel ?? String(unit.order).padStart(2, '0');
}

function buildSubtopics(
  unitId: string,
  pairs: readonly (readonly [string, string])[],
): readonly SyllabusSubtopic[] {
  return pairs.map(([title_si, title_en], idx) => ({
    id: `${unitId}-s${String(idx + 1).padStart(2, '0')}`,
    order: idx + 1,
    title_si,
    title_en,
  }));
}

/**
 * Official Sri Lanka G.C.E. A/L Bio Science Syllabus Units (36 total)
 * with finalized bilingual (Sinhala + English) subtopic checklists.
 * Biology (10) · Chemistry (14) · Physics (Practicals + 11 Units = 12)
 */
export const SYLLABUS_UNITS: readonly SyllabusUnit[] = [
  // =========================================================================
  // BIOLOGY (ජීව විද්‍යාව) — 10 Units
  // =========================================================================
  {
    id: 'bio-01',
    subject: 'biology',
    order: 1,
    title_si: 'ජීව විද්‍යාව හැඳින්වීම',
    title_en: 'Introduction to Biology',
    defaultStatus: 'Not Started',
    subtopics: [],
  },
  {
    id: 'bio-02',
    subject: 'biology',
    order: 2,
    title_si: 'ජීවයේ රසායනික හා සෛලීය පදනම',
    title_en: 'Chemical and Cellular Basis of Life',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('bio-02', [
      ['ජීවීන්ගේ රසායනික සංයුතිය', 'Chemical makeup of organisms'],
      ['ජලය', 'Water'],
      ['ප්‍රධාන කාබනික සංයෝග', 'Main organic compounds'],
      ['අන්වීක්ෂ', 'Microscopes'],
      ['සෛල ව්‍යුහය', 'Cell structure'],
      ['සෛල චක්‍රය', 'Cell cycle'],
      ['සෛල විභාජනය', 'Cell division'],
      ['එන්සයිම', 'Enzymes'],
      ['පරිවෘත්තීය ක්‍රියා', 'Metabolism'],
      ['ප්‍රභාසංශ්ලේෂණය', 'Photosynthesis'],
      ['සෛලීය ශ්වසනය', 'Cellular respiration'],
    ]),
  },
  {
    id: 'bio-03',
    subject: 'biology',
    order: 3,
    title_si: 'පරිණාමය සහ ජීවීන්ගේ විවිධත්වය',
    title_en: 'Evolution and Diversity of Organisms',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('bio-03', [
      ['ජීවයේ සම්භවය හා ස්වාභාවික වරණය', 'Origin of life & natural selection'],
      ['ජීවීන් වර්ගීකරණය', 'Classification of organisms'],
      ['බැක්ටීරියා විවිධත්වය', 'Diversity of bacteria'],
      ['ප්‍රොටිස්ටාවන්ගේ විවිධත්වය', 'Diversity of protists'],
      ['ශාක විවිධත්වය', 'Diversity of plants'],
      ['දිලීර විවිධත්වය', 'Diversity of fungi'],
      ['සත්ත්ව විවිධත්වය — කෝඩේටාවන් ඇතුළුව', 'Diversity of animals, including chordates'],
    ]),
  },
  {
    id: 'bio-04',
    subject: 'biology',
    order: 4,
    title_si: 'ශාක ආකාරය හා ක්‍රියාකාරිත්වය',
    title_en: 'Plant Form and Function',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('bio-04', [
      ['ශාක පටක', 'Plant tissues'],
      ['වර්ධනය හා විකසනය', 'Growth & development'],
      ['ආලෝක ග්‍රහණය හා වායු හුවමාරුව', 'Light capture & gas exchange'],
      ['ජලය, ඛනිජ හා ආහාර අවශෝෂණය හා පරිවහනය', 'Uptake & transport of water, minerals & food'],
      ['ශාක පෝෂණය', 'Plant nutrition'],
      ['සපුෂ්ප ශාකවල ජීවන චක්‍ර හා ප්‍රජනනය', 'Life cycles & reproduction in flowering plants'],
      ['උත්තේජ හා ආතතිවලට ශාක දක්වන ප්‍රතිචාර', 'Responses to stimuli & stress'],
    ]),
  },
  {
    id: 'bio-05',
    subject: 'biology',
    order: 5,
    title_si: 'සත්ත්ව ආකාරය හා ක්‍රියාකාරිත්වය (කොටස් I හා II)',
    title_en: 'Animal Form and Function (Parts I & II)',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('bio-05', [
      ['සත්ත්ව පටක', 'Animal tissues'],
      ['ආහාර ජීරණ පද්ධතිය', 'Digestive system'],
      ['සංසරණ පද්ධතිය', 'Circulatory system'],
      ['ශ්වසන පද්ධතිය', 'Respiratory system'],
      ['ප්‍රතිශක්තිකරණ පද්ධතිය', 'Immune system'],
      ['බහිස්ස්‍රාවී පද්ධතිය', 'Excretory system'],
      ['ස්නායු පද්ධතිය', 'Nervous system'],
      ['සංවේදක පද්ධතිය', 'Sensory system'],
      ['අන්තරාසර්ග පද්ධතිය', 'Endocrine system'],
      ['ප්‍රජනක පද්ධතිය', 'Reproductive system'],
      ['අස්ථි පද්ධතිය', 'Skeletal system'],
      ['සම හා සමස්ථිතිය', 'Skin & homeostasis'],
    ]),
  },
  {
    id: 'bio-06',
    subject: 'biology',
    order: 6,
    title_si: 'ප්‍රවේණිය',
    title_en: 'Genetics',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('bio-06', [
      ['මෙන්ඩල්ගේ පරීක්ෂණ', "Mendel's experiments"],
      ['මිනිසා තුළ ප්‍රවේණි රටා', 'Patterns of inheritance in humans'],
      ['මෙන්ඩල්ගේ නියමවලින් වූ අපගමන', "Deviations from Mendel's laws"],
      ['ජාන සංඛ්‍යාත හා පරිණාමය', 'Gene frequencies & evolution'],
      ['ශාක හා සත්ත්ව අභිජනනයේ මූලික කරුණු', 'Basics of plant & animal breeding'],
    ]),
  },
  {
    id: 'bio-07',
    subject: 'biology',
    order: 7,
    title_si: 'අණුක ජීව විද්‍යාව හා ප්‍රතිසංයෝජිත DNA තාක්ෂණය',
    title_en: 'Molecular Biology and Recombinant DNA Technology',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('bio-07', [
      ['ප්‍රවේණි ද්‍රව්‍යයේ ව්‍යුහය හා කෘත්‍යය', 'Structure & function of genetic material'],
      ['ජාන ප්‍රකාශනය / ජාන ක්‍රියා කරන ආකාරය', 'Gene expression & how genes work'],
      ['විකෘති', 'Mutations'],
      [
        'ජාන තාක්ෂණය හා DNA විශ්ලේෂණයේ මෙවලම්, ශිල්ප ක්‍රම හා යෙදීම්',
        'Tools, techniques & applications of gene technology & DNA analysis',
      ],
    ]),
  },
  {
    id: 'bio-08',
    subject: 'biology',
    order: 8,
    title_si: 'පාරිසරික ජීව විද්‍යාව',
    title_en: 'Environmental Biology',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('bio-08', [
      ['පරිසර පද්ධතිවල සංරචක හා ක්‍රියාවලි', 'Components & processes of ecosystems'],
      ['ලෝක බයෝම හා ශ්‍රී ලංකාවේ පරිසර පද්ධති', 'World biomes & ecosystems of Sri Lanka'],
      ['ජෛව විවිධත්වය හා එයට ඇති තර්ජන', 'Biodiversity & threats'],
      ['ගෝලීය පාරිසරික ගැටලු', 'Global environmental problems'],
      ['සංරක්ෂණය', 'Conservation'],
    ]),
  },
  {
    id: 'bio-09',
    subject: 'biology',
    order: 9,
    title_si: 'ක්ෂුද්‍ර ජීව විද්‍යාව',
    title_en: 'Microbiology',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('bio-09', [
      ['ක්ෂුද්‍ර ජීවීන්ගේ විවිධත්වය', 'Diversity of microorganisms'],
      ['මූලික රසායනාගාර ශිල්ප ක්‍රම', 'Basic laboratory techniques'],
      ['බෝවන රෝග', 'Infectious diseases'],
      ['ක්ෂුද්‍ර ජීවී ගහන පාලනය', 'Controlling microbial populations'],
      [
        'කර්මාන්ත, කෘෂිකර්මය, පස, ජලය හා අපද්‍රව්‍ය කළමනාකරණයේ ක්ෂුද්‍ර ජීවීන්',
        'Microorganisms in industry, agriculture, soil, water & waste management',
      ],
      ['ආහාර නරක් වීම', 'Food spoilage'],
    ]),
  },
  {
    id: 'bio-10',
    subject: 'biology',
    order: 10,
    title_si: 'ව්‍යවහාරික ජීව විද්‍යාව',
    title_en: 'Applied Biology',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('bio-10', [
      ['විසිතුරු මසුන් වගාව', 'Ornamental fish culture'],
      ['උද්‍යාන විද්‍යාව', 'Horticulture'],
      ['වාහක මගින් බෝවන රෝග', 'Vector-borne diseases'],
      ['ආහාර සංරක්ෂණය හා පසු අස්වනු හානි', 'Food preservation & postharvest losses'],
      ['ජීව විද්‍යාවේ නව තාක්ෂණයන්', 'Emerging technologies in biology'],
    ]),
  },

  // =========================================================================
  // CHEMISTRY (රසායන විද්‍යාව) — 14 Units
  // =========================================================================
  {
    id: 'chem-01',
    subject: 'chemistry',
    order: 1,
    title_si: 'පරමාණුක ව්‍යුහය',
    title_en: 'Atomic Structure',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('chem-01', [['හයිඩ්‍රජන් වර්ණාවලිය', 'Hydrogen spectrum']]),
  },
  {
    id: 'chem-02',
    subject: 'chemistry',
    order: 2,
    title_si: 'ව්‍යුහය සහ බන්ධන',
    title_en: 'Structure and Bonding',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('chem-02', [
      ['අයනික, සහසංයුජ හා ලෝහමය බන්ධන', 'Ionic, covalent & metallic bonding'],
      ['අණුක හැඩ', 'Molecular shapes'],
      ['අන්තර් අණුක බල', 'Intermolecular forces'],
      ['ව්‍යුහය හා ගුණ අතර සම්බන්ධතාව', 'Structure & properties relationships'],
    ]),
  },
  {
    id: 'chem-03',
    subject: 'chemistry',
    order: 3,
    title_si: 'රසායනික ගණනය',
    title_en: 'Chemical Calculations',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('chem-03', [
      ['මවුල සංකල්පය හා ස්ටොයිකියොමිතිය', 'Mole concept & stoichiometry'],
      ['ආනුභවික හා අණුක සූත්‍ර', 'Empirical & molecular formulae'],
      ['සාන්ද්‍රණ හා ද්‍රාවණ පිළියෙළ කිරීම', 'Concentrations & preparing solutions'],
    ]),
  },
  {
    id: 'chem-04',
    subject: 'chemistry',
    order: 4,
    title_si: 'පදාර්ථයේ වායු අවස්ථාව',
    title_en: 'Gaseous State of Matter',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('chem-04', [
      ['වායු නියම', 'Gas laws'],
      ['චාලක අණුක වාදය', 'Kinetic theory'],
      ['පරිපූර්ණ හා තාත්වික වායු සහ ගණනය කිරීම්', 'Ideal & real gases & calculations'],
    ]),
  },
  {
    id: 'chem-05',
    subject: 'chemistry',
    order: 5,
    title_si: 'ශක්ති විද්‍යාව',
    title_en: 'Energetics',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('chem-05', [
      ['එන්තැල්පි විපර්යාස', 'Enthalpy changes'],
      ['හෙස් නියමය', "Hess's law"],
      ['බන්ධන ශක්ති', 'Bond energies'],
      ['රසායනික ප්‍රතික්‍රියාවල ශක්ති පැතිකඩ', 'Energy profiles of chemical reactions'],
    ]),
  },
  {
    id: 'chem-06',
    subject: 'chemistry',
    order: 6,
    title_si: 's, p සහ d ගොනු මූලද්‍රව්‍යවල රසායනය',
    title_en: 'Chemistry of s, p, and d Block Elements',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('chem-06', [
      ['ආවර්තිතා ප්‍රවණතා', 'Periodic trends'],
      ['s ගොනුවේ මූලද්‍රව්‍ය', 's-block elements'],
      ['p ගොනුවේ මූලද්‍රව්‍ය', 'p-block elements'],
      ['d ගොනුවේ මූලද්‍රව්‍ය — 4 වන ආවර්තය', 'd-block elements — fourth period'],
    ]),
  },
  {
    id: 'chem-07',
    subject: 'chemistry',
    order: 7,
    title_si: 'කාබනික රසායනයේ මූලික සංකල්ප',
    title_en: 'Basic Concepts of Organic Chemistry',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('chem-07', [
      ['ක්‍රියාකාරී කාණ්ඩ', 'Functional groups'],
      ['නාමකරණය', 'Nomenclature'],
      ['සමාවයවිකතාව', 'Isomerism'],
    ]),
  },
  {
    id: 'chem-08',
    subject: 'chemistry',
    order: 8,
    title_si: 'හයිඩ්‍රොකාබන හා හැලජනීකෘත හයිඩ්‍රොකාබන',
    title_en: 'Hydrocarbons and Halohydrocarbons',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('chem-08', [
      ['ඇල්කේන', 'Alkanes'],
      ['ඇල්කීන', 'Alkenes'],
      ['ඇල්කයින', 'Alkynes'],
      ['ඇරොමැටික හයිඩ්‍රොකාබන', 'Aromatic hydrocarbons'],
      ['හැලෝහයිඩ්‍රොකාබන — පිළියෙළ කිරීම හා ප්‍රතික්‍රියා', 'Halohydrocarbons — preparation & reactions'],
    ]),
  },
  {
    id: 'chem-09',
    subject: 'chemistry',
    order: 9,
    title_si: 'ඔක්සිජන් අඩංගු කාබනික සංයෝග',
    title_en: 'Oxygen-Containing Organic Compounds',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('chem-09', [
      ['ඇල්කොහොල්', 'Alcohols'],
      ['ෆීනෝල්', 'Phenols'],
      ['ඇල්ඩිහයිඩ හා කීටෝන', 'Aldehydes & ketones'],
      ['කාබොක්සිලික් අම්ල', 'Carboxylic acids'],
      [
        'අම්ල ව්‍යුත්පන්න — එස්ටර, අම්ල ක්ලෝරයිඩ, ඇමයිඩ',
        'Acid derivatives — esters, acid chlorides, amides',
      ],
    ]),
  },
  {
    id: 'chem-10',
    subject: 'chemistry',
    order: 10,
    title_si: 'නයිට්‍රජන් අඩංගු කාබනික සංයෝග',
    title_en: 'Nitrogen-Containing Organic Compounds',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('chem-10', [
      ['ඇමීන', 'Amines'],
      ['ඇමයිඩ', 'Amides'],
      ['අනෙකුත් නයිට්‍රජන් අඩංගු කාබනික සංයෝග', 'Other nitrogen-containing organic compounds'],
    ]),
  },
  {
    id: 'chem-11',
    subject: 'chemistry',
    order: 11,
    title_si: 'රසායනික චාලක විද්‍යාව',
    title_en: 'Chemical Kinetics',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('chem-11', [
      ['ප්‍රතික්‍රියා සීඝ්‍රතාව හා බලපාන සාධක', 'Rates of reaction & factors affecting rate'],
      ['සීඝ්‍රතා සමීකරණ', 'Rate equations'],
      ['සක්‍රියන ශක්තිය හා උත්ප්‍රේරණය', 'Activation energy & catalysis'],
    ]),
  },
  {
    id: 'chem-12',
    subject: 'chemistry',
    order: 12,
    title_si: 'සමතුලිතතාව',
    title_en: 'Equilibrium',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('chem-12', [
      ['ගතික සමතුලිතතාව හා සමතුලිතතා නියත', 'Dynamic equilibrium & equilibrium constants'],
      ['ලේ චැටලියර් මූලධර්මය', "Le Chatelier's principle"],
      ['Kc සහ Kp ගණනය කිරීම්', 'Kc and Kp calculations'],
    ]),
  },
  {
    id: 'chem-13',
    subject: 'chemistry',
    order: 13,
    title_si: 'විද්‍යුත් රසායනය',
    title_en: 'Electrochemistry',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('chem-13', [
      ['රෙඩොක්ස් ප්‍රතික්‍රියා හා ඉලෙක්ට්‍රෝඩ විභව', 'Redox reactions & electrode potentials'],
      ['විද්‍යුත් රසායනික කෝෂ', 'Electrochemical cells'],
      ['විද්‍යුත් විච්ඡේදනය හා ෆැරඩේ නියම', "Electrolysis & Faraday's laws"],
    ]),
  },
  {
    id: 'chem-14',
    subject: 'chemistry',
    order: 14,
    title_si: 'කර්මාන්ත රසායනය හා පරිසර දූෂණය',
    title_en: 'Industrial Chemistry and Environmental Pollution',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('chem-14', [
      ['කාර්මික ක්‍රියාවලි — හේබර් හා ස්පර්ශ ක්‍රම', 'Industrial processes — Haber & Contact processes'],
      ['බහුඅවයවික', 'Polymers'],
      ['පරිසර දූෂණය හා පාලනය', 'Environmental pollution & control'],
    ]),
  },

  // =========================================================================
  // PHYSICS (භෞතික විද්‍යාව) — Practicals (42) + 11 Units
  // =========================================================================
  {
    id: 'physics-practicals',
    subject: 'physics',
    order: 0,
    codeLabel: 'P',
    title_si: 'ප්‍රායෝගික පරීක්ෂණ',
    title_en: 'Practicals',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('physics-practicals', [
      ['වර්නියර් කැලිපරය', 'Vernier Callipers'],
      ['මයික්‍රෝමීටර ඉස්කුරුප්පු ආමානය', 'Micrometer Screw Gauge'],
      ['ගෝලමානය', 'Spherometer'],
      ['චල අණ්වීක්ෂය', 'Travelling Microscope'],
      ['බල සමාන්තරාස්‍ර නියමය', 'Parallelogram of Forces'],
      ['ඝූර්ණ මූලධර්මය', 'Principle of Moments'],
      ['U නළයෙන් සාපේක්ෂ ඝනත්වය', 'Relative Density using U-Tube'],
      ['හෙයාර් උපකරණය', "Hare's Apparatus (Relative Density)"],
      ['බර යෙදූ පරීක්ෂා නළය', 'Weighted Test Tube (Density of a Liquid)'],
      ['සරල අවලම්බය', 'Simple Pendulum (finding g)'],
      ['හෙලික්සීය දුන්න', 'Helical Spring'],
      ['ධ්වනිමානය (1) — සංඛ්‍යාතය සෙවීම', 'Sonometer (finding frequency of a tuning fork)'],
      ['ධ්වනිමානය (2) — තන්තුවේ දිග හා සංඛ්‍යාතය', 'Sonometer (verifying vibrating length relation)'],
      ['අනුනාද නළය (1) — ශබ්දයේ වේගය', 'Resonance Tube (speed of sound)'],
      ['අනුනාද නළය (2) — අන්ත ශෝධනය', 'Resonance Tube (end correction)'],
      ['වීදුරුවල වර්තන අංකය (චල අණ්වීක්ෂයෙන්)', 'Refractive Index of Glass (Travelling Microscope)'],
      ['ප්‍රිස්මයක අවම අපගමනය', 'Prism Minimum Deviation'],
      ['අවධි කෝණ ක්‍රමය', 'Critical Angle Method (Refractive Index of a Prism)'],
      ['වර්ණාවලිමානය (1) — ප්‍රිස්ම කෝණය', 'Spectrometer (prism angle)'],
      ['වර්ණාවලිමානය (2) — වර්තන අංකය', 'Spectrometer (refractive index)'],
      ['කාචවල නාභිය දුර', 'Focal Length of Lenses (Convex & Concave, No-Parallax)'],
      ['ක්විල් නළය', 'Quill Tube (Atmospheric Pressure)'],
      ['චාල්ස් නියමය', "Gas Volume and Temperature (Charles's Law)"],
      ['පීඩන නියමය', 'Gas Pressure and Temperature (Pressure Law)'],
      ['මිශ්‍රණ ක්‍රමයෙන් විශිෂ්ට තාප ධාරිතාව', 'Specific Heat Capacity of a Solid (Method of Mixtures)'],
      ['සිසිලන ක්‍රමයෙන් විශිෂ්ට තාප ධාරිතාව', 'Specific Heat Capacity of a Liquid (Method of Cooling)'],
      ['අයිස් විලයනයේ විශිෂ්ට ගුප්ත තාපය', 'Specific Latent Heat of Fusion of Ice'],
      ['ජලයේ වාෂ්පීකරණ විශිෂ්ට ගුප්ත තාපය', 'Specific Latent Heat of Vaporisation of Water'],
      ['සාපේක්ෂ ආර්ද්‍රතාව (ඔප දැමූ කැලරිමීටරය)', 'Relative Humidity (Polished Calorimeter)'],
      ['සර්ල් ක්‍රමයෙන් තාප සන්නායකතාව', "Thermal Conductivity by Searle's Method"],
      ['වියළි කෝෂයේ වි.ගා.බ. හා අභ්‍යන්තර ප්‍රතිරෝධය', 'E.M.F. & Internal Resistance of a Dry Cell'],
      ['ප්‍රතිරෝධයේ උෂ්ණත්ව සංගුණකය (මීටර් සේතුව)', 'Temperature Coefficient of Resistance (Metre Bridge)'],
      ['විභවමානය — වි.ගා.බ. සංසන්දනය', 'Potentiometer: Comparing E.M.F.s'],
      ['විභවමානය — කෝෂයක අභ්‍යන්තර ප්‍රතිරෝධය', 'Potentiometer: Internal Resistance of a Cell'],
      ['ඩයෝඩයේ I-V වක්‍රය', 'Diode I-V Characteristic Curve'],
      ['ට්‍රාන්සිස්ටරයේ IB-IC වක්‍රය', 'Transistor IB-IC Transfer Characteristic'],
      ['තාර්කික ද්වාර', 'Logic Gates (Truth Tables)'],
      ['යං මාපාංකය', "Young's Modulus of a Steel Wire"],
      ['දුස්ස්‍රාවිතාව (පොයිසේයිල් ක්‍රමය)', "Viscosity by Capillary Flow (Poiseuille's Method)"],
      ['පෘෂ්ඨික ආතතිය (අණ්වීක්ෂ කදාව)', 'Surface Tension (Microscope Slide)'],
      ['කේශික උද්ගමනය', 'Surface Tension by Capillary Rise'],
      ['ජේගර් ක්‍රමය', "Surface Tension by Jaeger's Method"],
    ]),
  },
  {
    id: 'phys-01',
    subject: 'physics',
    order: 1,
    title_si: 'මිනුම්',
    title_en: 'Measurement',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('phys-01', [
      ['විද්‍යාත්මක ක්‍රමය හා භෞතික රාශි', 'Scientific method & physical quantities'],
      ['SI ඒකක හා මාන', 'SI units & dimensions'],
      ['මිනුම් උපකරණ', 'Measuring instruments'],
      ['අදිශ හා දෛශික', 'Scalars & vectors'],
    ]),
  },
  {
    id: 'phys-02',
    subject: 'physics',
    order: 2,
    title_si: 'යාන්ත්‍ර විද්‍යාව',
    title_en: 'Mechanics',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('phys-02', [
      ['රේඛීය චලිතය', 'Linear motion'],
      ['සම්ප්‍රයුක්ත බල හා ඝූර්ණ', 'Resultant forces & moments'],
      ['නිව්ටන් නියම හා සමතුලිතතාව', "Newton's laws & equilibrium"],
      ['කාර්යය, ශක්තිය හා ක්ෂමතාව', 'Work, energy & power'],
      ['භ්‍රමණ හා වෘත්තාකාර චලිතය', 'Rotational & circular motion'],
      ['නිශ්චල හා චලනය වන තරල', 'Fluids at rest & in motion'],
    ]),
  },
  {
    id: 'phys-03',
    subject: 'physics',
    order: 3,
    title_si: 'දෝලන හා තරංග',
    title_en: 'Oscillations and Waves',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('phys-03', [
      ['දෝලන හා තරංග චලිතය', 'Oscillations & wave motion'],
      ['තරංගවල ගුණ', 'Properties of waves'],
      ['තන්තු හා වායු කඳන්වල කම්පන', 'Vibrations of strings & air columns'],
      ['ඩොප්ලර් ආචරණය හා ධ්වනිය', 'Doppler effect & sound'],
      ['විද්‍යුත් චුම්භක තරංග', 'Electromagnetic waves'],
      ['ආලෝක වර්තනය', 'Refraction of light'],
      ['කාච හා ප්‍රකාශ උපකරණ', 'Lenses & optical instruments'],
    ]),
  },
  {
    id: 'phys-04',
    subject: 'physics',
    order: 4,
    title_si: 'තාප භෞතික විද්‍යාව',
    title_en: 'Thermal Physics',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('phys-04', [
      ['උෂ්ණත්වය හා උෂ්ණත්වමාන', 'Temperature & thermometers'],
      ['ඝන හා ද්‍රව ප්‍රසාරණය', 'Expansion of solids & liquids'],
      ['වායු නියම හා චාලක අණුක වාදය', 'Gas laws & kinetic theory'],
      ['තාප ධාරිතාව හා අවස්ථා විපර්යාස', 'Heat capacity & change of state'],
      ['ජල වාෂ්ප හා ආර්ද්‍රතාව', 'Water vapour & humidity'],
      ['තාප ගති විද්‍යාව', 'Thermodynamics'],
      ['තාප සංක්‍රමණය', 'Heat transfer'],
    ]),
  },
  {
    id: 'phys-05',
    subject: 'physics',
    order: 5,
    title_si: 'ගුරුත්වාකර්ෂණ ක්ෂේත්‍ර',
    title_en: 'Gravitational Field',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('phys-05', [
      ['නිව්ටන්ගේ ගුරුත්වාකර්ෂණ නියමය', "Newton's law of gravitation"],
      ['ගුරුත්වාකර්ෂණ බලය හා ක්ෂේත්‍රය', 'Gravitational force & field'],
      ['පෘථිවියේ ගුරුත්වාකර්ෂණ ක්ෂේත්‍රය හා යෙදීම්', "Earth's gravitational field & uses"],
    ]),
  },
  {
    id: 'phys-06',
    subject: 'physics',
    order: 6,
    title_si: 'ස්ථිති විද්‍යුත් ක්ෂේත්‍ර',
    title_en: 'Electrostatic Field',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('phys-06', [
      ['කූලෝම් නියමය', "Coulomb's law"],
      ['විද්‍යුත් ක්ෂේත්‍රය හා ස්‍රාවය', 'Electric field & flux'],
      ['විද්‍යුත් විභවය හා විභව ශක්තිය', 'Electric potential & potential energy'],
      ['පරිපථවල ධාරිත්‍රක', 'Capacitors in circuits'],
    ]),
  },
  {
    id: 'phys-07',
    subject: 'physics',
    order: 7,
    title_si: 'චුම්භක ක්ෂේත්‍ර',
    title_en: 'Magnetic Field',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('phys-07', [
      [
        'ධාරාවක් ගෙන යන සන්නායකයක් හා චලනය වන ආරෝපණයක් මත බලය',
        'Force on current-carrying conductor & moving charge',
      ],
      ['ධාරා මගින් ඇති වන චුම්භක ක්ෂේත්‍ර', 'Magnetic fields produced by currents'],
      ['ධාරා පුඩුවක් මත භ්‍රමණ ආචරණය', 'Turning effect on a current loop'],
    ]),
  },
  {
    id: 'phys-08',
    subject: 'physics',
    order: 8,
    title_si: 'ධාරා විද්‍යුතය',
    title_en: 'Current Electricity',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('phys-08', [
      ['ධාරාව හා ප්‍රතිරෝධය', 'Current & resistance'],
      ['DC පරිපථවල ශක්තිය හා ක්ෂමතාව', 'Energy & power in DC circuits'],
      ['විද්‍යුත් ගාමක බලය හා පරිපථ නියම', 'Electromotive force & circuit laws'],
      ['විද්‍යුත් මිනුම් උපකරණ', 'Electrical measuring instruments'],
      ['විද්‍යුත් චුම්භක ප්‍රේරණය', 'Electromagnetic induction'],
    ]),
  },
  {
    id: 'phys-09',
    subject: 'physics',
    order: 9,
    title_si: 'ඉලෙක්ට්‍රොනික විද්‍යාව',
    title_en: 'Electronics',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('phys-09', [
      ['අර්ධ සන්නායක හා ඩයෝඩ', 'Semiconductors & diodes'],
      ['ට්‍රාන්සිස්ටර', 'Transistors'],
      ['කාරකාරක වර්ධක', 'Operational amplifiers'],
      ['තර්ක ද්වාර හා අංකිත පරිපථ', 'Logic gates & digital circuits'],
    ]),
  },
  {
    id: 'phys-10',
    subject: 'physics',
    order: 10,
    title_si: 'පදාර්ථයේ යාන්ත්‍රික ගුණ',
    title_en: 'Mechanical Properties of Matter',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('phys-10', [
      ['ප්‍රත්‍යස්ථතාව', 'Elasticity'],
      ['දුස්ස්‍රාවිතාව', 'Viscosity'],
      ['පෘෂ්ඨික ආතතිය හා එදිනෙදා ජීවිතයේ යෙදීම්', 'Surface tension & daily-life applications'],
    ]),
  },
  {
    id: 'phys-11',
    subject: 'physics',
    order: 11,
    title_si: 'පදාර්ථය හා විකිරණ',
    title_en: 'Matter and Radiation',
    defaultStatus: 'Not Started',
    subtopics: buildSubtopics('phys-11', [
      ['කෘෂ්ණ වස්තු විකිරණය', 'Black body radiation'],
      ['ප්‍රකාශ විද්‍යුත් ආචරණය', 'Photoelectric effect'],
      ['තරංග-අංශු ද්වෛතතාව හා X-කිරණ', 'Wave-particle duality & X-rays'],
      ['විකිරණශීලීතාව හා න්‍යෂ්ටික ශක්තිය', 'Radioactivity & nuclear energy'],
      ['පදාර්ථයේ මූලික අංශු', 'Fundamental particles of matter'],
    ]),
  },
] as const;

export function getUnitsBySubject(subject: SubjectId): SyllabusUnit[] {
  return SYLLABUS_UNITS.filter((unit) => unit.subject === subject).sort(
    (a, b) => a.order - b.order,
  );
}

export function getUnitById(unitId: string | null | undefined): SyllabusUnit | undefined {
  if (!unitId) return undefined;
  return SYLLABUS_UNITS.find((u) => u.id === unitId);
}
