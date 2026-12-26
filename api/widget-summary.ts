import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createClient } from '@supabase/supabase-js';

interface VercelRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (body: unknown) => void;
}

type SubjectId = 'biology' | 'chemistry' | 'physics';

const PERMANENT_EXAM_DATE = '2027-08-03';
const COLOMBO_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const MS_PER_DAY = 86_400_000;
const TOTAL_SYLLABUS_UNITS = 36;

function sendJson(res: VercelResponse, statusCode: number, body: unknown): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    res.status(statusCode).json(body);
    return;
  }
  res.statusCode = statusCode;
  res.end(JSON.stringify(body));
}

function hashTokenSha256(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function getColomboDateKey(date: Date = new Date()): string {
  const shifted = new Date(date.getTime() + COLOMBO_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDaysUntilExam(now: Date = new Date()): number {
  const todayKey = getColomboDateKey(now);
  const [ty, tm, td] = todayKey.split('-').map(Number);
  const [ey, em, ed] = PERMANENT_EXAM_DATE.split('-').map(Number);
  const todayUtc = Date.UTC(ty, (tm || 1) - 1, td || 1);
  const examUtc = Date.UTC(ey, (em || 1) - 1, ed || 1);
  return Math.max(0, Math.round((examUtc - todayUtc) / MS_PER_DAY));
}

function shiftDateKeyByDays(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1) + deltaDays * MS_PER_DAY);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatHoursMinutes(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return `${hours}h ${mins}m`;
}

function extractToken(params: {
  queryToken?: string | string[];
  authorizationHeader?: string;
}): string | null {
  const auth = params.authorizationHeader?.trim();
  if (auth && /^bearer\s+/i.test(auth)) {
    const token = auth.replace(/^bearer\s+/i, '').trim();
    if (token.length >= 16) return token;
  }

  const rawQuery = Array.isArray(params.queryToken) ? params.queryToken[0] : params.queryToken;
  const trimmed = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  if (trimmed.length >= 16) return trimmed;
  return null;
}

function computeStreakDays(activeDays: ReadonlySet<string>, todayColombo: string): number {
  if (activeDays.size === 0) return 0;
  let cursor = activeDays.has(todayColombo)
    ? todayColombo
    : shiftDateKeyByDays(todayColombo, -1);
  if (!activeDays.has(cursor)) return 0;

  let streak = 0;
  while (activeDays.has(cursor) && streak < 3650) {
    streak += 1;
    cursor = shiftDateKeyByDays(cursor, -1);
  }
  return streak;
}

function computeCoverageSummary(
  rows: ReadonlyArray<{
    status?: unknown;
    subtopic_progress?: unknown;
  }>,
): { coveredUnits: number; totalUnits: number; coveragePercent: number } {
  let coveredUnits = 0;
  let weightedSum = 0;

  for (const row of rows) {
    const status = String(row.status ?? '');
    if (status === 'Covered') coveredUnits += 1;

    const progress =
      row.subtopic_progress && typeof row.subtopic_progress === 'object'
        ? (row.subtopic_progress as Record<string, unknown>)
        : null;
    const keys = progress ? Object.keys(progress) : [];

    if (keys.length > 0) {
      let coveredCount = 0;
      for (const key of keys) {
        if (progress![key] === true) coveredCount += 1;
      }
      weightedSum += coveredCount / keys.length;
    } else if (status === 'Covered') {
      weightedSum += 1;
    } else if (status === 'Revising') {
      weightedSum += 0.5;
    }
  }

  const clampedCovered = Math.min(TOTAL_SYLLABUS_UNITS, coveredUnits);
  const percent = Math.min(
    100,
    Math.max(0, Math.round((weightedSum / TOTAL_SYLLABUS_UNITS) * 100)),
  );
  return {
    coveredUnits: clampedCovered,
    totalUnits: TOTAL_SYLLABUS_UNITS,
    coveragePercent: percent,
  };
}

/**
 * Vercel Serverless Function: GET /api/widget-summary
 * - Self-contained (zero cross-folder relative ESM imports for Node ESM reliability on Vercel)
 * - Authenticates via SHA-256 hash lookup in public.widget_tokens (revoked_at is null)
 * - Uses server-side SUPABASE_SERVICE_ROLE_KEY (never exposed to browser)
 * - Permanently targets 2027-08-03 silently in Asia/Colombo (+05:30)
 * - Aggregates Study Mode, MCQ Mode, and manual entries from public.study_sessions
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (!supabaseUrl || !serviceRoleKey) {
    sendJson(res, 503, { error: 'Widget summary API is not configured on the server.' });
    return;
  }

  let queryToken: string | string[] | undefined = req.query?.token;
  if (!queryToken && req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      queryToken = parsed.searchParams.get('token') ?? undefined;
    } catch {
      // Ignore malformed URL
    }
  }

  const rawToken = extractToken({
    queryToken,
    authorizationHeader:
      typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
  });

  if (!rawToken) {
    sendJson(res, 401, { error: 'Missing or invalid widget token.' });
    return;
  }

  const tokenHash = hashTokenSha256(rawToken);
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const { data: tokenRow, error: tokenErr } = await adminClient
      .from('widget_tokens')
      .select('user_id')
      .eq('token_hash', tokenHash)
      .is('revoked_at', null)
      .maybeSingle();

    if (tokenErr || !tokenRow?.user_id) {
      sendJson(res, 401, { error: 'Unauthorized or revoked widget token.' });
      return;
    }

    const userId = String(tokenRow.user_id);
    const now = new Date();
    const todayColombo = getColomboDateKey(now);
    const monthPrefix = todayColombo.slice(0, 7);

    const [sessionsRes, todosRes, unitStatusesRes] = await Promise.all([
      adminClient
        .from('study_sessions')
        .select('subject, duration_seconds, date_key, started_at, ended_at')
        .eq('user_id', userId)
        .order('ended_at', { ascending: false })
        .limit(2000),
      adminClient
        .from('todos')
        .select('text, completed')
        .eq('user_id', userId)
        .eq('completed', false)
        .order('created_at', { ascending: false })
        .limit(5),
      adminClient
        .from('unit_statuses')
        .select('unit_id, status, subtopic_progress')
        .eq('user_id', userId),
    ]);

    let unitRows: Array<{ status?: unknown; subtopic_progress?: unknown }> =
      (unitStatusesRes.data as Array<{ status?: unknown; subtopic_progress?: unknown }> | null) ??
      [];

    // Graceful fallback if subtopic_progress column hasn't been migrated yet
    if (unitStatusesRes.error) {
      const fallbackUnits = await adminClient
        .from('unit_statuses')
        .select('unit_id, status')
        .eq('user_id', userId);
      unitRows =
        (fallbackUnits.data as Array<{ status?: unknown; subtopic_progress?: unknown }> | null) ??
        [];
    }

    const secondsBySubjectToday: Record<SubjectId, number> = {
      biology: 0,
      chemistry: 0,
      physics: 0,
    };
    let monthTotalSeconds = 0;
    const activeDays = new Set<string>();

    for (const row of sessionsRes.data ?? []) {
      const secs = Math.max(0, Number(row.duration_seconds) || 0);
      if (secs <= 0) continue;

      let dateKey =
        typeof row.date_key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.date_key)
          ? row.date_key
          : '';
      if (!dateKey) {
        const iso = row.ended_at || row.started_at;
        if (iso) {
          const parsed = new Date(String(iso));
          if (!Number.isNaN(parsed.getTime())) {
            dateKey = getColomboDateKey(parsed);
          }
        }
      }
      if (!dateKey) dateKey = todayColombo;

      activeDays.add(dateKey);

      if (dateKey.startsWith(monthPrefix)) {
        monthTotalSeconds += secs;
      }
      if (dateKey === todayColombo) {
        const subj = String(row.subject ?? '');
        if (subj === 'biology' || subj === 'chemistry' || subj === 'physics') {
          secondsBySubjectToday[subj] += secs;
        }
      }
    }

    const bioMinutes = Math.round(secondsBySubjectToday.biology / 60);
    const chemMinutes = Math.round(secondsBySubjectToday.chemistry / 60);
    const physMinutes = Math.round(secondsBySubjectToday.physics / 60);
    const todayTotalMinutes = bioMinutes + chemMinutes + physMinutes;
    const monthTotalMinutes = Math.round(monthTotalSeconds / 60);
    const streakDays = computeStreakDays(activeDays, todayColombo);
    const coverage = computeCoverageSummary(unitRows);

    const firstTodo = (todosRes.data ?? []).find(
      (t) => !t.completed && typeof t.text === 'string' && t.text.trim().length > 0,
    );
    const nextTodo = firstTodo ? String(firstTodo.text).trim().slice(0, 120) : 'All clear for today';

    const payload = {
      daysLeft: getDaysUntilExam(now),
      todayDateKey: todayColombo,
      todayTotalFormatted: formatHoursMinutes(todayTotalMinutes),
      todayTotalMinutes,
      monthTotalFormatted: formatHoursMinutes(monthTotalMinutes),
      monthTotalMinutes,
      coveragePercent: coverage.coveragePercent,
      coveredUnits: coverage.coveredUnits,
      totalUnits: coverage.totalUnits,
      streakDays,
      subjects: [
        {
          code: 'BIO',
          minutes: bioMinutes,
          formatted: formatHoursMinutes(bioMinutes),
          color: '#FFFFFF',
        },
        {
          code: 'CHEM',
          minutes: chemMinutes,
          formatted: formatHoursMinutes(chemMinutes),
          color: '#A1A1AA',
        },
        {
          code: 'PHYS',
          minutes: physMinutes,
          formatted: formatHoursMinutes(physMinutes),
          color: '#52525B',
        },
      ],
      nextTodo,
      updatedAt: now.toISOString(),
    };

    res.setHeader('Cache-Control', 'private, max-age=60');
    sendJson(res, 200, payload);
  } catch {
    sendJson(res, 500, { error: 'Unable to compute widget summary.' });
  }
}
