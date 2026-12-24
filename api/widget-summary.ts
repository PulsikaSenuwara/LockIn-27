import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createClient } from '@supabase/supabase-js';
import { getColomboDateKey } from '../src/lib/time';
import { buildWidgetSummaryPayload, extractWidgetToken } from '../src/lib/widgetSummary';

interface VercelRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

interface VercelResponse extends ServerResponse {
  status: (code: number) => VercelResponse;
  json: (body: unknown) => void;
}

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

/**
 * Vercel Serverless Function: GET /api/widget-summary
 * - Authenticates via SHA-256 hash lookup in public.widget_tokens (revoked_at is null)
 * - Uses server-side SUPABASE_SERVICE_ROLE_KEY (never exposed to browser)
 * - Hardcodes Asia/Colombo (+05:30) date boundaries (zero geolocation)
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

  const rawToken = extractWidgetToken({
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

    const [settingsRes, sessionsRes, todosRes] = await Promise.all([
      adminClient
        .from('app_settings')
        .select('exam_date')
        .eq('user_id', userId)
        .maybeSingle(),
      adminClient
        .from('study_sessions')
        .select('subject, duration_seconds, date_key')
        .eq('user_id', userId)
        .eq('date_key', todayColombo),
      adminClient
        .from('todos')
        .select('text, completed')
        .eq('user_id', userId)
        .eq('completed', false)
        .order('created_at', { ascending: false })
        .limit(5),
    ]);

    const payload = buildWidgetSummaryPayload({
      examDate: settingsRes.data?.exam_date ? String(settingsRes.data.exam_date) : null,
      sessions: (sessionsRes.data ?? []).map((row) => ({
        subject: String(row.subject),
        duration_seconds: Number(row.duration_seconds) || 0,
        date_key: row.date_key ? String(row.date_key) : null,
      })),
      todos: (todosRes.data ?? []).map((row) => ({
        text: String(row.text ?? ''),
        completed: Boolean(row.completed),
      })),
      now,
    });

    res.setHeader('Cache-Control', 'private, max-age=300');
    sendJson(res, 200, payload);
  } catch {
    sendJson(res, 500, { error: 'Unable to compute widget summary.' });
  }
}
