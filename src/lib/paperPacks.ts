import JSZip from 'jszip';
import type {
  ErrorTag,
  LockInBackupPayload,
  McqAnswerKeyValue,
  McqOptionNumber,
  McqSessionMode,
  PaperAttempt,
  PaperPack,
  PastPaperLog,
  SubjectId,
} from '../types/lockin';

export const PAPER_PACKS_STORAGE_BUCKET = 'paper-packs';

export const ERROR_TAGS: readonly ErrorTag[] = [
  'Concept Gap',
  'Silly Mistake',
  'Time Pressure',
  'Calculation',
] as const;

export const STANDARD_PAPER_YEARS: readonly number[] = [
  2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019,
] as const;

export const MAX_ZIP_FILE_BYTES = 80 * 1024 * 1024; // 80 MB zip safety cap
export const MAX_ASSET_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per image safety cap
export const MAX_ZIP_ENTRIES = 160;
export const MAX_QUESTIONS_PER_PAPER = 50;

const ZIP_FILENAME_RE = /^lockin27-(biology|chemistry|physics)-(\d{4})\.zip$/i;
const QUESTION_ENTRY_RE = /^questions\/q(\d{1,2})\.(webp|png)$/i;
const WIWARANA_ENTRY_RE = /^wiwarana\/w(\d{1,2})\.(webp|png)$/i;
const SAFE_QUESTION_STORAGE_PATH_RE =
  /^(biology|chemistry|physics)\/\d{4}\/questions\/q\d{2}\.(webp|png)$/i;
const SAFE_WIWARANA_STORAGE_PATH_RE =
  /^physics\/\d{4}\/wiwarana\/w\d{2}\.(webp|png)$/i;

/**
 * STRICT PHYSICS-ONLY WIWARANA GATE.
 * Never enable Wiwarana parsing, storage, UI, drawers, badges, or keyboard shortcuts
 * for Biology or Chemistry anywhere in the application.
 */
export function isWiwaranaAllowedForSubject(subject: SubjectId): boolean {
  return subject === 'physics';
}

export function parsePaperPackZipFilename(
  filename: string,
): { subject: SubjectId; year: number } | null {
  const base = filename.split(/[\\/]/).pop()?.trim() ?? '';
  const match = ZIP_FILENAME_RE.exec(base);
  if (!match) return null;
  const subject = match[1].toLowerCase() as SubjectId;
  const year = Number(match[2]);
  if (!Number.isInteger(year) || year < 1990 || year > 2040) return null;
  return { subject, year };
}

export function buildPaperPackId(subject: SubjectId, year: number): string {
  return `${subject}-${year}`;
}

export function buildPaperPackStoragePrefix(subject: SubjectId, year: number): string {
  return `${subject}/${year}`;
}

export function isSafePaperPackAssetPath(path: string): boolean {
  const trimmed = path.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('..') || trimmed.includes('\\')) {
    return false;
  }
  return (
    SAFE_QUESTION_STORAGE_PATH_RE.test(trimmed) || SAFE_WIWARANA_STORAGE_PATH_RE.test(trimmed)
  );
}

export function isSafeWiwaranaAssetPath(path: string): boolean {
  const trimmed = path.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.includes('..') || trimmed.includes('\\')) {
    return false;
  }
  return SAFE_WIWARANA_STORAGE_PATH_RE.test(trimmed);
}

function normalizeOptionNumber(value: unknown): McqOptionNumber | null {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5) {
    return value as McqOptionNumber;
  }
  if (typeof value === 'string' && /^[1-5]$/.test(value.trim())) {
    return Number(value.trim()) as McqOptionNumber;
  }
  return null;
}

export function normalizeAnswerKeyValue(value: unknown): McqAnswerKeyValue | null {
  if (typeof value === 'string' && value.trim().toUpperCase() === 'ALL') {
    return 'ALL';
  }
  return normalizeOptionNumber(value);
}

export function sanitizeAnswersMap(
  raw: unknown,
  maxQuestionNumber: number = MAX_QUESTIONS_PER_PAPER,
): Record<string, McqOptionNumber> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: Record<string, McqOptionNumber> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const qNum = Number(k);
    if (!Number.isInteger(qNum) || qNum < 1 || qNum > maxQuestionNumber) continue;
    const opt = normalizeOptionNumber(v);
    if (opt !== null) {
      out[String(qNum)] = opt;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Sanitizes an official paper answer key map (`answers.json` or DB `paper_packs.answers`),
 * accepting options `1..5` as well as case-insensitive `"ALL"` (normalized to `'ALL'`).
 */
export function sanitizeAnswerKeyMap(
  raw: unknown,
  maxQuestionNumber: number = MAX_QUESTIONS_PER_PAPER,
): Record<string, McqAnswerKeyValue> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: Record<string, McqAnswerKeyValue> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const qNum = Number(k);
    if (!Number.isInteger(qNum) || qNum < 1 || qNum > maxQuestionNumber) continue;
    const keyVal = normalizeAnswerKeyValue(v);
    if (keyVal !== null) {
      out[String(qNum)] = keyVal;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

export type McqAnswerEvaluation =
  | 'ungraded'
  | 'unanswered'
  | 'all'
  | 'correct'
  | 'incorrect';

/**
 * Evaluates a user's chosen option against an official answer key value.
 * - `'ALL'` awards full credit (`'all'`) once answered (or in review).
 */
export function evaluateMcqAnswer(
  chosen: McqOptionNumber | null | undefined,
  correctKey: McqAnswerKeyValue | null | undefined,
): McqAnswerEvaluation {
  if (correctKey === null || correctKey === undefined) return 'ungraded';
  if (correctKey === 'ALL') {
    return chosen ? 'all' : 'all';
  }
  if (!chosen) return 'unanswered';
  return chosen === correctKey ? 'correct' : 'incorrect';
}

/**
 * Verifies PNG or WebP binary magic header so non-image payloads masquerading as .webp/.png are rejected.
 */
export function hasValidImageMagicBytes(bytes: Uint8Array, ext: 'webp' | 'png'): boolean {
  if (bytes.length < 12) return false;
  if (ext === 'png') {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  // WebP: RIFF....WEBP
  return (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}

export interface ParsedZipImageAsset {
  questionNumber: number;
  kind: 'question' | 'wiwarana';
  ext: 'webp' | 'png';
  mimeType: 'image/webp' | 'image/png';
  storagePath: string;
  bytes: Uint8Array;
}

export interface ParsedPaperPackZip {
  id: string;
  subject: SubjectId;
  year: number;
  totalQuestions: number;
  storagePrefix: string;
  questionAssets: ParsedZipImageAsset[];
  /** Always empty for Biology and Chemistry */
  wiwaranaAssets: ParsedZipImageAsset[];
  questionPaths: string[];
  /** Always `{}` for Biology and Chemistry */
  wiwaranaPaths: Record<string, string>;
  answers: Record<string, McqAnswerKeyValue> | null;
  hasAnswers: boolean;
  /** Always `false` for Biology and Chemistry */
  hasWiwarana: boolean;
  warnings: string[];
}

export type ParsePaperPackZipResult =
  | { ok: true; pack: ParsedPaperPackZip }
  | { ok: false; error: string };

/**
 * Validates and extracts a `lockin27-<subject>-<year>.zip` image pack.
 * - Enforces filename convention and optional expectedSubject match.
 * - Extracts `questions/q01.webp`..`q50.webp` (or `.png` fallback).
 * - Parses optional root `answers.json` and `manifest.json`.
 * - Strictly gates `wiwarana/w01.webp`..`w50.webp` behind `subject === 'physics'`.
 * - Rejects path traversal, invalid MIME magic bytes, and oversized zip bombs.
 */
export async function parsePaperPackZip(params: {
  filename: string;
  data: ArrayBuffer | Uint8Array;
  expectedSubject?: SubjectId;
}): Promise<ParsePaperPackZipResult> {
  const { filename, data, expectedSubject } = params;

  const byteLength = data instanceof Uint8Array ? data.byteLength : data.byteLength;
  if (byteLength === 0) {
    return { ok: false, error: 'ZIP file is empty.' };
  }
  if (byteLength > MAX_ZIP_FILE_BYTES) {
    return { ok: false, error: 'ZIP archive exceeds the 80 MB upload limit.' };
  }

  const parsedName = parsePaperPackZipFilename(filename);
  if (!parsedName) {
    return {
      ok: false,
      error:
        'Filename must match lockin27-<subject>-<year>.zip (e.g. lockin27-physics-2024.zip).',
    };
  }

  const { subject, year } = parsedName;
  if (expectedSubject && subject !== expectedSubject) {
    return {
      ok: false,
      error: `Archive subject "${subject}" does not match current subject "${expectedSubject}".`,
    };
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    return { ok: false, error: 'Unable to read ZIP archive. Please upload a valid .zip file.' };
  }

  const allEntries = Object.values(zip.files).filter((entry) => {
    if (entry.dir) return false;
    const normalized = entry.name.replace(/\\/g, '/');
    if (normalized.startsWith('__MACOSX/') || normalized.endsWith('/.DS_Store') || normalized === '.DS_Store') {
      return false;
    }
    return true;
  });

  if (allEntries.length === 0) {
    return { ok: false, error: 'ZIP archive contains no files.' };
  }
  if (allEntries.length > MAX_ZIP_ENTRIES) {
    return { ok: false, error: `ZIP archive contains too many entries (max ${MAX_ZIP_ENTRIES}).` };
  }

  // Reject unsafe paths BEFORE any wrapper-folder stripping (blocks ../ traversal attacks)
  for (const entry of allEntries) {
    const rawName = entry.name.replace(/\\/g, '/');
    if (
      !rawName ||
      rawName.startsWith('/') ||
      rawName.includes('..') ||
      rawName.split('/').some((seg) => seg === '..' || seg === '.')
    ) {
      return { ok: false, error: `Unsafe path detected inside ZIP: "${rawName}".` };
    }
  }

  // Detect optional single top-level wrapper folder (e.g. lockin27-physics-2024/questions/q01.webp)
  let stripPrefix = '';
  const firstSegments = new Set(
    allEntries.map((e) => e.name.replace(/\\/g, '/').split('/')[0] ?? ''),
  );
  if (
    firstSegments.size === 1 &&
    allEntries.every((e) => e.name.replace(/\\/g, '/').includes('/'))
  ) {
    const candidate = `${Array.from(firstSegments)[0]}/`;
    const candidateLower = candidate.toLowerCase();
    if (
      candidateLower !== 'questions/' &&
      candidateLower !== 'wiwarana/' &&
      !candidateLower.includes('..')
    ) {
      stripPrefix = candidate;
    }
  }

  const storagePrefix = buildPaperPackStoragePrefix(subject, year);
  const questionMap = new Map<number, ParsedZipImageAsset>();
  const wiwaranaMap = new Map<number, ParsedZipImageAsset>();
  let rawAnswersText: string | null = null;
  let rawManifestText: string | null = null;
  const warnings: string[] = [];
  let totalUncompressedBytes = 0;

  for (const entry of allEntries) {
    const rawName = entry.name.replace(/\\/g, '/');
    const relPath = stripPrefix && rawName.startsWith(stripPrefix)
      ? rawName.slice(stripPrefix.length)
      : rawName;

    if (!relPath || relPath.startsWith('/') || relPath.includes('..')) {
      return { ok: false, error: `Unsafe path detected inside ZIP: "${relPath}".` };
    }

    const lowerRel = relPath.toLowerCase();

    if (lowerRel === 'answers.json') {
      const bytes = await entry.async('uint8array');
      if (bytes.byteLength > 512 * 1024) {
        return { ok: false, error: 'answers.json is too large.' };
      }
      totalUncompressedBytes += bytes.byteLength;
      rawAnswersText = new TextDecoder().decode(bytes);
      continue;
    }

    if (lowerRel === 'manifest.json') {
      const bytes = await entry.async('uint8array');
      if (bytes.byteLength > 512 * 1024) {
        return { ok: false, error: 'manifest.json is too large.' };
      }
      totalUncompressedBytes += bytes.byteLength;
      rawManifestText = new TextDecoder().decode(bytes);
      continue;
    }

    const qMatch = QUESTION_ENTRY_RE.exec(relPath);
    if (qMatch) {
      const qNum = Number(qMatch[1]);
      if (!Number.isInteger(qNum) || qNum < 1 || qNum > MAX_QUESTIONS_PER_PAPER) {
        return {
          ok: false,
          error: `Question image "${relPath}" must be numbered between q01 and q50.`,
        };
      }
      const ext = qMatch[2].toLowerCase() as 'webp' | 'png';
      const bytes = await entry.async('uint8array');
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_ASSET_FILE_BYTES) {
        return {
          ok: false,
          error: `Question image "${relPath}" is empty or exceeds 10 MB.`,
        };
      }
      totalUncompressedBytes += bytes.byteLength;
      if (totalUncompressedBytes > MAX_ZIP_FILE_BYTES) {
        return { ok: false, error: 'Uncompressed ZIP contents exceed the 80 MB safety limit.' };
      }
      if (!hasValidImageMagicBytes(bytes, ext)) {
        return {
          ok: false,
          error: `Question image "${relPath}" is not a valid ${ext.toUpperCase()} image.`,
        };
      }

      // Prefer .webp if both .webp and .png exist for the same question number
      const existing = questionMap.get(qNum);
      if (existing && existing.ext === 'webp' && ext === 'png') {
        continue;
      }

      const padded = String(qNum).padStart(2, '0');
      const storagePath = `${storagePrefix}/questions/q${padded}.${ext}`;
      questionMap.set(qNum, {
        questionNumber: qNum,
        kind: 'question',
        ext,
        mimeType: ext === 'webp' ? 'image/webp' : 'image/png',
        storagePath,
        bytes,
      });
      continue;
    }

    const wMatch = WIWARANA_ENTRY_RE.exec(relPath);
    if (wMatch) {
      // STRICT PHYSICS-ONLY RULE: Ignore any wiwarana/* entries for Biology & Chemistry
      if (!isWiwaranaAllowedForSubject(subject)) {
        continue;
      }
      const qNum = Number(wMatch[1]);
      if (!Number.isInteger(qNum) || qNum < 1 || qNum > MAX_QUESTIONS_PER_PAPER) {
        continue;
      }
      const ext = wMatch[2].toLowerCase() as 'webp' | 'png';
      const bytes = await entry.async('uint8array');
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_ASSET_FILE_BYTES) {
        return {
          ok: false,
          error: `Wiwarana image "${relPath}" is empty or exceeds 10 MB.`,
        };
      }
      totalUncompressedBytes += bytes.byteLength;
      if (totalUncompressedBytes > MAX_ZIP_FILE_BYTES) {
        return { ok: false, error: 'Uncompressed ZIP contents exceed the 80 MB safety limit.' };
      }
      if (!hasValidImageMagicBytes(bytes, ext)) {
        return {
          ok: false,
          error: `Wiwarana image "${relPath}" is not a valid ${ext.toUpperCase()} image.`,
        };
      }

      const existing = wiwaranaMap.get(qNum);
      if (existing && existing.ext === 'webp' && ext === 'png') {
        continue;
      }

      const padded = String(qNum).padStart(2, '0');
      const storagePath = `${storagePrefix}/wiwarana/w${padded}.${ext}`;
      wiwaranaMap.set(qNum, {
        questionNumber: qNum,
        kind: 'wiwarana',
        ext,
        mimeType: ext === 'webp' ? 'image/webp' : 'image/png',
        storagePath,
        bytes,
      });
    }
  }

  if (questionMap.size === 0) {
    return {
      ok: false,
      error: 'No question images found. Expected questions/q01.webp (or .png) through q50.webp.',
    };
  }

  // Validate optional manifest.json if present
  if (rawManifestText !== null) {
    try {
      const manifest = JSON.parse(rawManifestText) as Record<string, unknown>;
      if (
        typeof manifest.subject === 'string' &&
        manifest.subject.toLowerCase() !== subject
      ) {
        return {
          ok: false,
          error: `manifest.json subject "${manifest.subject}" does not match filename subject "${subject}".`,
        };
      }
      if (manifest.year !== undefined && Number(manifest.year) !== year) {
        return {
          ok: false,
          error: `manifest.json year "${manifest.year}" does not match filename year "${year}".`,
        };
      }
    } catch {
      return { ok: false, error: 'manifest.json contains invalid JSON.' };
    }
  }

  // Validate optional answers.json if present
  let answers: Record<string, McqAnswerKeyValue> | null = null;
  if (rawAnswersText !== null) {
    try {
      const parsedAnswers = JSON.parse(rawAnswersText) as Record<string, unknown>;
      if (
        typeof parsedAnswers.subject === 'string' &&
        parsedAnswers.subject.toLowerCase() !== subject
      ) {
        return {
          ok: false,
          error: `answers.json subject "${parsedAnswers.subject}" does not match filename subject "${subject}".`,
        };
      }
      if (parsedAnswers.year !== undefined && Number(parsedAnswers.year) !== year) {
        return {
          ok: false,
          error: `answers.json year "${parsedAnswers.year}" does not match filename year "${year}".`,
        };
      }
      const rawMap = parsedAnswers.answers ?? parsedAnswers;
      answers = sanitizeAnswerKeyMap(rawMap, MAX_QUESTIONS_PER_PAPER);
      if (!answers) {
        return {
          ok: false,
          error: 'answers.json contains no valid 1–5 or "ALL" answers.',
        };
      }
    } catch {
      return { ok: false, error: 'answers.json contains invalid JSON.' };
    }
  }

  const sortedQuestions = Array.from(questionMap.values()).sort(
    (a, b) => a.questionNumber - b.questionNumber,
  );
  const totalQuestions = sortedQuestions.length;

  // Verify contiguous 1..N numbering or warn if sparse
  for (let i = 0; i < sortedQuestions.length; i += 1) {
    if (sortedQuestions[i].questionNumber !== i + 1) {
      warnings.push(
        `Question numbering has a gap near Q${String(sortedQuestions[i].questionNumber).padStart(2, '0')}.`,
      );
      break;
    }
  }

  const questionPaths = sortedQuestions.map((a) => a.storagePath);

  const wiwaranaAssets = isWiwaranaAllowedForSubject(subject)
    ? Array.from(wiwaranaMap.values()).sort((a, b) => a.questionNumber - b.questionNumber)
    : [];
  const wiwaranaPaths: Record<string, string> = {};
  if (isWiwaranaAllowedForSubject(subject)) {
    for (const asset of wiwaranaAssets) {
      wiwaranaPaths[String(asset.questionNumber)] = asset.storagePath;
    }
  }

  return {
    ok: true,
    pack: {
      id: buildPaperPackId(subject, year),
      subject,
      year,
      totalQuestions,
      storagePrefix,
      questionAssets: sortedQuestions,
      wiwaranaAssets,
      questionPaths,
      wiwaranaPaths,
      answers,
      hasAnswers: Boolean(answers && Object.keys(answers).length > 0),
      hasWiwarana: isWiwaranaAllowedForSubject(subject) && wiwaranaAssets.length > 0,
      warnings,
    },
  };
}

/**
 * Sanitizes a PaperPack row from Supabase, guaranteeing Biology/Chemistry NEVER expose Wiwarana paths/flags.
 */
export function normalizePaperPack(raw: Record<string, unknown>): PaperPack | null {
  const subject = raw.subject;
  if (subject !== 'biology' && subject !== 'chemistry' && subject !== 'physics') return null;
  const year = Number(raw.year);
  if (!Number.isInteger(year) || year < 1990 || year > 2040) return null;

  const rawQuestionPaths = Array.isArray(raw.question_paths ?? raw.questionPaths)
    ? ((raw.question_paths ?? raw.questionPaths) as unknown[])
        .filter((p): p is string => typeof p === 'string' && isSafePaperPackAssetPath(p))
    : [];
  if (rawQuestionPaths.length === 0) return null;

  const totalQuestions = Math.max(
    rawQuestionPaths.length,
    Number(raw.total_questions ?? raw.totalQuestions) || rawQuestionPaths.length,
  );

  const answers = sanitizeAnswerKeyMap(raw.answers, totalQuestions);
  const hasAnswers = Boolean(answers && Object.keys(answers).length > 0);

  const wiwaranaPaths: Record<string, string> = {};
  if (isWiwaranaAllowedForSubject(subject)) {
    const rawWiw = raw.wiwarana_paths ?? raw.wiwaranaPaths;
    if (rawWiw && typeof rawWiw === 'object' && !Array.isArray(rawWiw)) {
      for (const [k, v] of Object.entries(rawWiw as Record<string, unknown>)) {
        const qNum = Number(k);
        if (
          Number.isInteger(qNum) &&
          qNum >= 1 &&
          qNum <= MAX_QUESTIONS_PER_PAPER &&
          typeof v === 'string' &&
          isSafeWiwaranaAssetPath(v)
        ) {
          wiwaranaPaths[String(qNum)] = v;
        }
      }
    }
  }
  const hasWiwarana =
    isWiwaranaAllowedForSubject(subject) && Object.keys(wiwaranaPaths).length > 0;

  const nowIso = new Date().toISOString();
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : buildPaperPackId(subject, year),
    subject,
    year,
    totalQuestions: rawQuestionPaths.length,
    questionPaths: rawQuestionPaths,
    wiwaranaPaths,
    answers,
    hasAnswers,
    hasWiwarana,
    storagePrefix:
      typeof (raw.storage_prefix ?? raw.storagePrefix) === 'string'
        ? String(raw.storage_prefix ?? raw.storagePrefix)
        : buildPaperPackStoragePrefix(subject, year),
    uploadedBy: typeof raw.uploaded_by === 'string' ? raw.uploaded_by : null,
    createdAt: typeof raw.created_at === 'string' ? raw.created_at : nowIso,
    updatedAt: typeof raw.updated_at === 'string' ? raw.updated_at : nowIso,
  };
}

/**
 * Resolves the Physics-only Wiwarana storage path for a given 1-based question number.
 * Always returns `null` for Biology and Chemistry.
 */
export function getPhysicsWiwaranaPath(pack: PaperPack, questionNumber: number): string | null {
  if (!isWiwaranaAllowedForSubject(pack.subject)) return null;
  const path = pack.wiwaranaPaths[String(questionNumber)];
  if (!path || !isSafeWiwaranaAssetPath(path)) return null;
  return path;
}

/**
 * Grades a completed Past Paper attempt.
 * - If answers.json exists on the pack, auto-grades every keyed question and records wrong question numbers.
 * - If no answers.json exists, marks attempt as completed & ungraded (`graded: false`, `score: null`).
 */
export function gradePaperAttempt(params: {
  pack: PaperPack;
  userAnswers: Record<string, McqOptionNumber>;
  flaggedNumbers: readonly number[];
  durationSeconds: number;
  completedAt?: string;
}): PaperAttempt {
  const { pack, userAnswers, flaggedNumbers, durationSeconds } = params;
  const completedAt = params.completedAt ?? new Date().toISOString();

  const cleanAnswers: Record<string, McqOptionNumber> = {};
  for (let q = 1; q <= pack.totalQuestions; q += 1) {
    const chosen = userAnswers[String(q)];
    if (chosen === 1 || chosen === 2 || chosen === 3 || chosen === 4 || chosen === 5) {
      cleanAnswers[String(q)] = chosen;
    }
  }

  const cleanFlagged = Array.from(
    new Set(
      flaggedNumbers.filter(
        (n) => Number.isInteger(n) && n >= 1 && n <= pack.totalQuestions,
      ),
    ),
  ).sort((a, b) => a - b);

  const key = pack.hasAnswers ? pack.answers : null;
  if (!key || Object.keys(key).length === 0) {
    return {
      id: `pa-${pack.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      paperId: pack.id,
      subject: pack.subject,
      year: pack.year,
      totalQuestions: pack.totalQuestions,
      answers: cleanAnswers,
      flaggedNumbers: cleanFlagged,
      wrongNumbers: [],
      score: null,
      maxScore: null,
      accuracyPercent: null,
      graded: false,
      durationSeconds: Math.max(0, Math.round(durationSeconds)),
      completedAt,
    };
  }

  let score = 0;
  let maxScore = 0;
  const wrongNumbers: number[] = [];

  for (let q = 1; q <= pack.totalQuestions; q += 1) {
    const correct = key[String(q)];
    if (!correct) continue;
    maxScore += 1;
    const chosen = cleanAnswers[String(q)];
    if (correct === 'ALL' || chosen === correct) {
      score += 1;
    } else {
      wrongNumbers.push(q);
    }
  }

  const accuracyPercent = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;

  return {
    id: `pa-${pack.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    paperId: pack.id,
    subject: pack.subject,
    year: pack.year,
    totalQuestions: pack.totalQuestions,
    answers: cleanAnswers,
    flaggedNumbers: cleanFlagged,
    wrongNumbers,
    score,
    maxScore,
    accuracyPercent,
    graded: true,
    durationSeconds: Math.max(0, Math.round(durationSeconds)),
    completedAt,
  };
}

export const EXAM_MCQ_DURATION_SECONDS = 2 * 60 * 60; // Standard 2-hour G.C.E. A/L Paper I timer

/**
 * Formats an MCQ Exam Mode duration into a concise Score Log note
 * (e.g. "1h 52m", "45m", or "2h 08m · +8m overtime").
 */
export function formatExamScoreLogDurationNote(
  durationSeconds: number,
  examLimitSeconds: number = EXAM_MCQ_DURATION_SECONDS,
): string {
  const safeSeconds = Math.max(0, Math.round(durationSeconds));
  const totalMinutes = Math.floor(safeSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;

  let base: string;
  if (hours > 0) {
    const paddedMins = String(mins).padStart(2, '0');
    base = `${hours}h ${paddedMins}m`;
  } else if (totalMinutes > 0) {
    base = `${totalMinutes}m`;
  } else {
    base = `${Math.max(1, safeSeconds)}s`;
  }

  const overtimeSeconds = safeSeconds - examLimitSeconds;
  if (overtimeSeconds > 0) {
    const overtimeMinutes = Math.floor(overtimeSeconds / 60);
    if (overtimeMinutes >= 60) {
      const otHours = Math.floor(overtimeMinutes / 60);
      const otMins = overtimeMinutes % 60;
      const otLabel = otMins > 0 ? `${otHours}h ${otMins}m` : `${otHours}h`;
      return `${base} · +${otLabel} overtime`;
    }
    if (overtimeMinutes >= 1) {
      return `${base} · +${overtimeMinutes}m overtime`;
    }
    return `${base} · +${overtimeSeconds}s overtime`;
  }

  return base;
}

/**
 * Builds a deterministic Score Log (`PastPaperLog`) entry for a completed graded MCQ Exam Mode attempt.
 * Returns `null` for Practice Mode runs or ungraded papers (when answers.json is missing).
 */
export function buildExamModeScoreLogEntry(params: {
  attempt: PaperAttempt;
  sessionMode: McqSessionMode;
  dateKey: string;
}): PastPaperLog | null {
  const { attempt, sessionMode, dateKey } = params;
  if (sessionMode !== 'exam') return null;
  if (
    !attempt.graded ||
    typeof attempt.score !== 'number' ||
    typeof attempt.maxScore !== 'number' ||
    attempt.maxScore <= 0
  ) {
    return null;
  }

  return {
    id: `ppl-mcq-${attempt.id}`,
    subject: attempt.subject,
    year: attempt.year,
    paperLabel: `${attempt.year} Past Paper · MCQ Exam`,
    paperType: 'Paper I (MCQ)',
    score: attempt.score,
    maxScore: attempt.maxScore,
    notes: formatExamScoreLogDurationNote(attempt.durationSeconds),
    dateKey,
    createdAt: attempt.completedAt,
  };
}

/**
 * Idempotently prepends a PastPaperLog entry if its ID is not already present.
 * Prevents duplicate auto-logged entries across repeated submissions or refreshes.
 */
export function appendUniquePastPaperLog(
  existing: readonly PastPaperLog[],
  nextLog: PastPaperLog,
): PastPaperLog[] {
  if (existing.some((entry) => entry.id === nextLog.id)) {
    return [...existing];
  }
  return [nextLog, ...existing];
}

export type ReviewFilterMode = 'all' | 'wrong' | 'flagged';

export function filterReviewQuestionNumbers(
  totalQuestions: number,
  attempt: PaperAttempt,
  filter: ReviewFilterMode,
): number[] {
  if (filter === 'wrong') {
    return attempt.wrongNumbers.filter((n) => n >= 1 && n <= totalQuestions);
  }
  if (filter === 'flagged') {
    return attempt.flaggedNumbers.filter((n) => n >= 1 && n <= totalQuestions);
  }
  return Array.from({ length: totalQuestions }, (_, i) => i + 1);
}

export function getLatestPaperAttemptMap(
  attempts: readonly PaperAttempt[],
): Map<string, PaperAttempt> {
  const latest = new Map<string, PaperAttempt>();
  for (const att of attempts) {
    const prev = latest.get(att.paperId);
    if (!prev || att.completedAt >= prev.completedAt) {
      latest.set(att.paperId, att);
    }
  }
  return latest;
}

export function getPreloadQuestionIndex(currentIndex: number, totalQuestions: number): number | null {
  const next = currentIndex + 1;
  return next >= 0 && next < totalQuestions ? next : null;
}

/**
 * Validates LockIn 27 backup JSON payloads (supports legacy v1/v2/v3 backups as well as v4 image-pack backups).
 */
export function validateBackupPayload(
  raw: unknown,
): { valid: true; payload: LockInBackupPayload } | { valid: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, error: 'Backup must be a valid JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const requiredArrayKeys = [
    'study_sessions',
    'todos',
    'past_paper_logs',
    'mistakes',
  ] as const;
  for (const key of requiredArrayKeys) {
    if (!Array.isArray(obj[key])) {
      return { valid: false, error: `Missing or invalid "${key}" array in backup.` };
    }
  }
  const optionalArrayKeys = [
    'paper_attempts',
    'resources',
    'pinned_playlists',
  ] as const;
  for (const key of optionalArrayKeys) {
    if (obj[key] !== undefined && !Array.isArray(obj[key])) {
      return { valid: false, error: `Invalid "${key}" array in backup.` };
    }
  }
  if (
    !obj.unit_statuses ||
    typeof obj.unit_statuses !== 'object' ||
    Array.isArray(obj.unit_statuses)
  ) {
    return { valid: false, error: 'Missing or invalid "unit_statuses" object in backup.' };
  }
  if (
    !obj.app_settings ||
    typeof obj.app_settings !== 'object' ||
    Array.isArray(obj.app_settings)
  ) {
    return { valid: false, error: 'Missing or invalid "app_settings" object in backup.' };
  }
  return { valid: true, payload: raw as LockInBackupPayload };
}
