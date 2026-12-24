import type {
  BookPageIndexEntry,
  BookVaultEntry,
  ErrorTag,
  LockInBackupPayload,
  McqAttempt,
  McqOptionNumber,
  McqQuestion,
  SubjectId,
} from '../types/lockin';
import { getUnitsBySubject } from '../data/syllabus';

export type McqRunnerMode = 'classified' | 'full-year' | 'smart-retry';

export const ERROR_TAGS: readonly ErrorTag[] = [
  'Concept Gap',
  'Silly Mistake',
  'Time Pressure',
  'Calculation',
] as const;

export const STANDARD_PAPER_YEARS: readonly number[] = [
  2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019,
] as const;

export function getLatestAttemptMap(attempts: readonly McqAttempt[]): Map<string, McqAttempt> {
  const latest = new Map<string, McqAttempt>();
  for (const attempt of attempts) {
    const prev = latest.get(attempt.questionId);
    if (!prev || attempt.attemptedAt >= prev.attemptedAt) {
      latest.set(attempt.questionId, attempt);
    }
  }
  return latest;
}

export function filterMcqQuestions(params: {
  questions: readonly McqQuestion[];
  attempts: readonly McqAttempt[];
  subject: SubjectId;
  mode: McqRunnerMode;
  unitId?: string | 'all';
  year?: number | 'all';
}): McqQuestion[] {
  const { questions, attempts, subject, mode, unitId = 'all', year = 'all' } = params;
  const subjectQs = questions.filter((q) => q.subject === subject);

  if (mode === 'classified') {
    return subjectQs
      .filter((q) => (unitId === 'all' ? true : q.unitId === unitId))
      .sort((a, b) => b.year - a.year || a.questionNumber - b.questionNumber);
  }

  if (mode === 'full-year') {
    return subjectQs
      .filter((q) => (year === 'all' ? true : q.year === year))
      .sort((a, b) => a.questionNumber - b.questionNumber || b.year - a.year)
      .slice(0, 50);
  }

  // smart-retry: wrong or flagged on latest attempt
  const latest = getLatestAttemptMap(attempts);
  return subjectQs
    .filter((q) => {
      const a = latest.get(q.id);
      if (!a) return false;
      return !a.isCorrect || a.flagged;
    })
    .sort((a, b) => b.year - a.year || a.questionNumber - b.questionNumber);
}

export function gradeMcqSelection(question: McqQuestion, selectedOption: McqOptionNumber): boolean {
  return question.correctOption === selectedOption;
}

export interface ResolvedWiwaranaTarget {
  book: BookVaultEntry | null;
  pageOverride: BookPageIndexEntry | null;
  bookTitle: string;
  startPageOffset: number;
  resolvedPage: number;
  storageBucketPath: string;
  notes: string;
}

/**
 * Resolves Wiwarana book + page target from structured books_vault & books_page_index
 * with fallback to per-question wiwarana metadata (Phase 4 Supabase signed PDF ready).
 */
export function resolveWiwaranaMapping(params: {
  question: McqQuestion;
  booksVault: readonly BookVaultEntry[];
  booksPageIndex: readonly BookPageIndexEntry[];
  defaultBookTitle: string;
}): ResolvedWiwaranaTarget {
  const { question, booksVault, booksPageIndex, defaultBookTitle } = params;
  const book =
    booksVault.find(
      (b) => b.subject === question.subject && b.year === question.year,
    ) ?? null;

  const pageOverride = book
    ? booksPageIndex.find(
        (idx) => idx.bookId === book.id && idx.qNumber === question.questionNumber,
      ) ?? null
    : null;

  const startPageOffset =
    book?.startPageOffset ?? question.wiwarana?.pageOffset ?? 1;

  const resolvedPage =
    pageOverride?.pageNumber ??
    (book
      ? Math.max(1, book.startPageOffset + Math.max(0, question.questionNumber - 1))
      : Math.max(1, question.wiwarana?.pageOffset ?? 1));

  return {
    book,
    pageOverride,
    bookTitle: book?.bookTitle ?? question.wiwarana?.bookTitle ?? defaultBookTitle,
    startPageOffset,
    resolvedPage,
    storageBucketPath:
      book?.storageBucketPath ??
      question.wiwarana?.storageBucketPath ??
      `wiwarana/${question.subject}/${question.year}.pdf`,
    notes: pageOverride?.notes ?? question.wiwarana?.notes ?? '',
  };
}

export interface BulkImportResult {
  imported: McqQuestion[];
  errors: string[];
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function normalizeSubject(raw: string | undefined, fallback: SubjectId): SubjectId {
  const s = (raw ?? '').trim().toLowerCase();
  if (s === 'biology' || s === 'bio') return 'biology';
  if (s === 'chemistry' || s === 'chem') return 'chemistry';
  if (s === 'physics' || s === 'phys') return 'physics';
  return fallback;
}

function normalizeOptionNumber(val: unknown): McqOptionNumber | null {
  const n = Number(val);
  if (n === 1 || n === 2 || n === 3 || n === 4 || n === 5) return n;
  return null;
}

/**
 * Parses either a JSON array of MCQ objects or CSV rows in either format:
 * Format A (Phase 2): subject,year,q_number,unit_id,prompt,opt1,opt2,opt3,opt4,opt5,correct_option,explanation
 * Format B (Phase 1): year,questionNumber,unitId,stem,opt1,opt2,opt3,opt4,opt5,correctOption,explanation,wiwaranaBook,wiwaranaPage
 */
export function parseBulkMcqInput(raw: string, defaultSubject: SubjectId): BulkImportResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { imported: [], errors: ['Input is empty. Paste JSON or CSV rows to import.'] };
  }

  const nowIso = new Date().toISOString();
  const imported: McqQuestion[] = [];
  const errors: string[] = [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const items = Array.isArray(parsed) ? parsed : [parsed];
      items.forEach((item, index) => {
        if (!item || typeof item !== 'object') {
          errors.push(`Item #${index + 1} is not a valid object.`);
          return;
        }
        const rec = item as Record<string, unknown>;
        const subj = normalizeSubject(
          typeof rec.subject === 'string' ? rec.subject : undefined,
          defaultSubject,
        );
        const units = getUnitsBySubject(subj);
        const rawUnitId = typeof rec.unit_id === 'string' ? rec.unit_id : rec.unitId;
        const unitId =
          typeof rawUnitId === 'string' && units.some((u) => u.id === rawUnitId)
            ? rawUnitId
            : units[0].id;
        const year = Number(rec.year);
        const qNum = Number(rec.q_number ?? rec.questionNumber ?? rec.q ?? index + 1);
        const stem = String(rec.prompt ?? rec.stem ?? '').trim();

        let options: string[] = [];
        if (Array.isArray(rec.options)) {
          options = rec.options.map((o: unknown) => String(o ?? '').trim());
        } else if (rec.opt1 !== undefined) {
          options = [rec.opt1, rec.opt2, rec.opt3, rec.opt4, rec.opt5].map((o) =>
            String(o ?? '').trim(),
          );
        }

        const correct = normalizeOptionNumber(
          rec.correct_option ?? rec.correctOption ?? rec.answer,
        );
        if (
          !stem ||
          options.length !== 5 ||
          options.some((o) => !o) ||
          !correct ||
          Number.isNaN(year)
        ) {
          errors.push(
            `Item #${index + 1} requires valid year, prompt/stem, 5 non-empty options, and correct_option (1-5).`,
          );
          return;
        }

        const rawWiw = rec.wiwarana as Record<string, unknown> | undefined;
        imported.push({
          id: `mcq-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
          subject: subj,
          unitId,
          year,
          questionNumber: Number.isNaN(qNum) ? index + 1 : qNum,
          stem,
          options: options as [string, string, string, string, string],
          correctOption: correct,
          explanation:
            typeof rec.explanation === 'string' && rec.explanation.trim()
              ? rec.explanation.trim()
              : undefined,
          wiwarana:
            rawWiw && typeof rawWiw === 'object'
              ? {
                  bookTitle: String(rawWiw.bookTitle ?? 'Shared Wiwarana'),
                  year: Number(rawWiw.year ?? year),
                  questionNumber: Number(rawWiw.questionNumber ?? qNum),
                  pageOffset: Number(rawWiw.pageOffset ?? 1),
                  storageBucketPath: rawWiw.storageBucketPath
                    ? String(rawWiw.storageBucketPath)
                    : undefined,
                  notes: rawWiw.notes ? String(rawWiw.notes) : undefined,
                }
              : undefined,
          createdAt: nowIso,
        });
      });
      return { imported, errors };
    } catch {
      return {
        imported: [],
        errors: ['Invalid JSON syntax. Verify brackets, quotes, and commas.'],
      };
    }
  }

  // CSV path (auto-detects whether column 0 is subject or year)
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const firstLower = lines[0].toLowerCase();
  const hasSubjectHeader = firstLower.startsWith('subject,');
  const hasYearHeader = firstLower.startsWith('year,');
  const startIdx = hasSubjectHeader || hasYearHeader ? 1 : 0;

  for (let i = startIdx; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const firstCol = (cols[0] ?? '').toLowerCase();
    const rowHasSubject =
      hasSubjectHeader ||
      firstCol === 'biology' ||
      firstCol === 'bio' ||
      firstCol === 'chemistry' ||
      firstCol === 'chem' ||
      firstCol === 'physics' ||
      firstCol === 'phys';

    const offset = rowHasSubject ? 1 : 0;
    if (cols.length < 10 + offset) {
      errors.push(
        `Row ${i + 1}: expected at least ${10 + offset} columns (${
          rowHasSubject ? 'subject,' : ''
        }year,q_number,unit_id,prompt,opt1..opt5,correct_option).`,
      );
      continue;
    }

    const subj = rowHasSubject ? normalizeSubject(cols[0], defaultSubject) : defaultSubject;
    const units = getUnitsBySubject(subj);
    const year = Number(cols[offset]);
    const questionNumber = Number(cols[offset + 1]);
    const unitId = units.some((u) => u.id === cols[offset + 2]) ? cols[offset + 2] : units[0].id;
    const stem = cols[offset + 3];
    const options = cols.slice(offset + 4, offset + 9);
    const correctOption = normalizeOptionNumber(cols[offset + 9]);
    const explanation = cols[offset + 10] || undefined;
    const wiwaranaBook = cols[offset + 11] || '';
    const wiwaranaPage = Number(cols[offset + 12] || 1);

    if (
      !stem ||
      options.length !== 5 ||
      options.some((o) => !o) ||
      !correctOption ||
      Number.isNaN(year) ||
      Number.isNaN(questionNumber)
    ) {
      errors.push(
        `Row ${i + 1}: invalid year, question number, prompt, 5 options, or correct option (1-5).`,
      );
      continue;
    }

    imported.push({
      id: `mcq-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
      subject: subj,
      unitId,
      year,
      questionNumber,
      stem,
      options: options as [string, string, string, string, string],
      correctOption,
      explanation,
      wiwarana: wiwaranaBook
        ? {
            bookTitle: wiwaranaBook,
            year,
            questionNumber,
            pageOffset: Number.isNaN(wiwaranaPage) ? 1 : wiwaranaPage,
          }
        : undefined,
      createdAt: nowIso,
    });
  }

  return { imported, errors };
}

export function validateBackupPayload(
  raw: unknown,
): { valid: true; payload: LockInBackupPayload } | { valid: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Backup must be a valid JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const requiredArrayKeys = [
    'study_sessions',
    'todos',
    'mcq_questions',
    'mcq_attempts',
    'past_paper_logs',
    'mistakes',
  ] as const;
  for (const key of requiredArrayKeys) {
    if (!Array.isArray(obj[key])) {
      return { valid: false, error: `Missing or invalid "${key}" array in backup.` };
    }
  }
  // Phase 2/3 optional-on-legacy-v1 arrays — if present, must be arrays
  const optionalArrayKeys = [
    'resources',
    'books_vault',
    'books_page_index',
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
  if (!obj.app_settings || typeof obj.app_settings !== 'object' || Array.isArray(obj.app_settings)) {
    return { valid: false, error: 'Missing or invalid "app_settings" object in backup.' };
  }
  return { valid: true, payload: raw as LockInBackupPayload };
}
