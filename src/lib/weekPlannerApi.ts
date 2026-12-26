import { getSupabaseClient } from './supabase';
import { shiftDateKey } from './time';
import {
  DEFAULT_WEEKLY_PLAN_TARGETS,
  normalizeStartTime,
  sanitizeTargetHours,
} from './weekPlanner';
import type {
  StudySession,
  StudySessionSource,
  SubjectId,
  WeeklyPlanBlock,
  WeeklyPlanBlockType,
  WeeklyPlanSubject,
  WeeklyPlanTargets,
} from '../types/lockin';

const VALID_BLOCK_TYPES = new Set<WeeklyPlanBlockType>(['study', 'paper', 'class', 'task']);
const VALID_SUBJECTS = new Set<WeeklyPlanSubject>(['bio', 'chem', 'phys', 'general']);
const VALID_APP_SUBJECTS = new Set<SubjectId>(['biology', 'chemistry', 'physics']);

type TargetsColumnStyle = 'hours' | 'target_hours';
let detectedTargetsStyle: TargetsColumnStyle | null = null;
const strippedPlanColumns = new Set<string>();

function extractUnknownColumnName(errorMessage: string | undefined): string | null {
  if (!errorMessage) return null;
  // PostgREST PGRST204: "Could not find the 'notes' column of 'weekly_plans' in the schema cache"
  const pgrst = errorMessage.match(/Could not find the '([a-zA-Z0-9_]+)' column/i);
  if (pgrst?.[1]) return pgrst[1];
  // Postgres 42703: column "notes" of relation "weekly_plans" does not exist
  const pg = errorMessage.match(/column "([a-zA-Z0-9_]+)" (?:of relation "[^"]+" )?does not exist/i);
  if (pg?.[1]) return pg[1];
  return null;
}

function mapRemoteWeeklyPlanRow(raw: Record<string, unknown>, fallbackUserId: string): WeeklyPlanBlock {
  const rawType = String(raw.block_type ?? 'study') as WeeklyPlanBlockType;
  const rawSubject = String(raw.subject ?? 'general') as WeeklyPlanSubject;
  const dow = Number(raw.day_of_week);
  const duration = Number(raw.duration_minutes);
  const sortOrder = Number(raw.sort_order);

  const linkedUnit =
    typeof raw.linked_unit_id === 'string' && raw.linked_unit_id.trim()
      ? raw.linked_unit_id.trim()
      : typeof raw.linked_subtopic_id === 'string' && raw.linked_subtopic_id.trim()
        ? raw.linked_subtopic_id.trim()
        : typeof raw.unit_id === 'string' && raw.unit_id.trim()
          ? raw.unit_id.trim()
          : null;

  const linkedPaper =
    typeof raw.linked_paper_id === 'string' && raw.linked_paper_id.trim()
      ? raw.linked_paper_id.trim()
      : null;

  return {
    id: String(raw.id),
    userId: typeof raw.user_id === 'string' ? raw.user_id : fallbackUserId,
    weekStart: String(raw.week_start ?? '').slice(0, 10),
    dayOfWeek: Number.isInteger(dow) && dow >= 0 && dow <= 6 ? dow : 0,
    startTime: normalizeStartTime(raw.start_time),
    durationMinutes: Number.isFinite(duration) && duration > 0 ? Math.round(duration) : 60,
    title: String(raw.title ?? '').trim() || 'Untitled Block',
    blockType: VALID_BLOCK_TYPES.has(rawType) ? rawType : 'study',
    subject: VALID_SUBJECTS.has(rawSubject) ? rawSubject : 'general',
    completed: Boolean(raw.completed),
    isRecurring: Boolean(raw.is_recurring),
    sortOrder: Number.isFinite(sortOrder) ? Math.round(sortOrder) : 0,
    linkedUnitId: linkedUnit,
    linkedPaperId: linkedPaper,
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    createdAt: typeof raw.created_at === 'string' ? raw.created_at : undefined,
    updatedAt: typeof raw.updated_at === 'string' ? raw.updated_at : undefined,
  };
}

function buildPlanWritePayload(userId: string, block: WeeklyPlanBlock): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: block.id,
    user_id: userId,
    week_start: block.weekStart,
    day_of_week: Math.max(0, Math.min(6, Math.round(block.dayOfWeek))),
    start_time: normalizeStartTime(block.startTime),
    duration_minutes: Math.max(5, Math.min(720, Math.round(block.durationMinutes))),
    title: block.title.trim().slice(0, 160),
    block_type: VALID_BLOCK_TYPES.has(block.blockType) ? block.blockType : 'study',
    subject: VALID_SUBJECTS.has(block.subject) ? block.subject : 'general',
    completed: Boolean(block.completed),
    is_recurring: Boolean(block.isRecurring),
    sort_order: Math.round(block.sortOrder || 0),
    linked_unit_id: block.linkedUnitId ?? null,
    linked_paper_id: block.linkedPaperId ?? null,
    notes: block.notes.trim().slice(0, 500),
  };

  for (const col of strippedPlanColumns) {
    delete payload[col];
  }
  return payload;
}

export async function fetchWeeklyPlansForWeek(
  userId: string,
  weekStart: string,
): Promise<{ ok: true; blocks: WeeklyPlanBlock[] } | { ok: false; blocks: WeeklyPlanBlock[]; error: string }> {
  const client = getSupabaseClient();
  if (!client || !userId) {
    return { ok: false, blocks: [], error: 'Not signed in.' };
  }
  try {
    const { data, error } = await client
      .from('weekly_plans')
      .select('*')
      .eq('user_id', userId)
      .eq('week_start', weekStart)
      .order('day_of_week', { ascending: true })
      .order('sort_order', { ascending: true });

    if (error) {
      return { ok: false, blocks: [], error: error.message };
    }
    const blocks = (data ?? []).map((row) =>
      mapRemoteWeeklyPlanRow(row as Record<string, unknown>, userId),
    );
    return { ok: true, blocks };
  } catch (err) {
    return {
      ok: false,
      blocks: [],
      error: err instanceof Error ? err.message : 'Failed to load weekly plan.',
    };
  }
}

export async function fetchStudySessionsForWeek(
  userId: string,
  weekStart: string,
): Promise<{ ok: true; sessions: StudySession[] } | { ok: false; sessions: StudySession[]; error: string }> {
  const client = getSupabaseClient();
  if (!client || !userId) {
    return { ok: false, sessions: [], error: 'Not signed in.' };
  }
  const weekEnd = shiftDateKey(weekStart, 6);
  try {
    const { data, error } = await client
      .from('study_sessions')
      .select('*')
      .eq('user_id', userId)
      .gte('date_key', weekStart)
      .lte('date_key', weekEnd)
      .order('ended_at', { ascending: false });

    if (error) {
      return { ok: false, sessions: [], error: error.message };
    }

    const sessions: StudySession[] = [];
    for (const raw of data ?? []) {
      const r = raw as Record<string, unknown>;
      const subj = String(r.subject ?? '') as SubjectId;
      if (!VALID_APP_SUBJECTS.has(subj)) continue;
      const sourceRaw = typeof r.source === 'string' ? r.source : undefined;
      const source: StudySessionSource | undefined =
        sourceRaw === 'study' || sourceRaw === 'mcq' || sourceRaw === 'manual'
          ? sourceRaw
          : undefined;
      sessions.push({
        id: String(r.id),
        subject: subj,
        unitId: typeof r.unit_id === 'string' ? r.unit_id : null,
        preset: (typeof r.preset === 'string' ? r.preset : 'stopwatch') as StudySession['preset'],
        intention: typeof r.intention === 'string' ? r.intention : '',
        durationSeconds: Math.max(0, Number(r.duration_seconds) || 0),
        startedAt: String(r.started_at ?? ''),
        endedAt: String(r.ended_at ?? ''),
        dateKey: String(r.date_key ?? ''),
        source,
      });
    }
    return { ok: true, sessions };
  } catch (err) {
    return {
      ok: false,
      sessions: [],
      error: err instanceof Error ? err.message : 'Failed to load weekly study sessions.',
    };
  }
}

export async function fetchWeeklyPlanTargets(
  userId: string,
): Promise<{ ok: true; targets: WeeklyPlanTargets } | { ok: false; targets: WeeklyPlanTargets; error: string }> {
  const client = getSupabaseClient();
  if (!client || !userId) {
    return { ok: false, targets: DEFAULT_WEEKLY_PLAN_TARGETS, error: 'Not signed in.' };
  }
  try {
    const { data, error } = await client
      .from('weekly_plan_targets')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      return { ok: false, targets: DEFAULT_WEEKLY_PLAN_TARGETS, error: error.message };
    }
    if (!data) {
      return { ok: true, targets: DEFAULT_WEEKLY_PLAN_TARGETS };
    }

    const r = data as Record<string, unknown>;
    if ('bio_target_hours' in r || 'chem_target_hours' in r || 'phys_target_hours' in r) {
      detectedTargetsStyle = 'target_hours';
    } else if ('bio_hours' in r || 'chem_hours' in r || 'phys_hours' in r) {
      detectedTargetsStyle = 'hours';
    }

    const targets: WeeklyPlanTargets = {
      bioHours: sanitizeTargetHours(
        r.bio_hours ?? r.bio_target_hours ?? r.bio,
        DEFAULT_WEEKLY_PLAN_TARGETS.bioHours,
      ),
      chemHours: sanitizeTargetHours(
        r.chem_hours ?? r.chem_target_hours ?? r.chem,
        DEFAULT_WEEKLY_PLAN_TARGETS.chemHours,
      ),
      physHours: sanitizeTargetHours(
        r.phys_hours ?? r.phys_target_hours ?? r.phys,
        DEFAULT_WEEKLY_PLAN_TARGETS.physHours,
      ),
    };
    return { ok: true, targets };
  } catch (err) {
    return {
      ok: false,
      targets: DEFAULT_WEEKLY_PLAN_TARGETS,
      error: err instanceof Error ? err.message : 'Failed to load weekly targets.',
    };
  }
}

export async function upsertWeeklyPlanTargets(
  userId: string,
  targets: WeeklyPlanTargets,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = getSupabaseClient();
  if (!client || !userId) {
    return { ok: false, error: 'Not signed in.' };
  }

  const clean: WeeklyPlanTargets = {
    bioHours: sanitizeTargetHours(targets.bioHours, DEFAULT_WEEKLY_PLAN_TARGETS.bioHours),
    chemHours: sanitizeTargetHours(targets.chemHours, DEFAULT_WEEKLY_PLAN_TARGETS.chemHours),
    physHours: sanitizeTargetHours(targets.physHours, DEFAULT_WEEKLY_PLAN_TARGETS.physHours),
  };

  const stylesToTry: TargetsColumnStyle[] =
    detectedTargetsStyle === 'target_hours'
      ? ['target_hours', 'hours']
      : ['hours', 'target_hours'];

  let lastError = 'Failed to save weekly targets.';

  for (const style of stylesToTry) {
    const baseRow: Record<string, unknown> =
      style === 'target_hours'
        ? {
            user_id: userId,
            bio_target_hours: clean.bioHours,
            chem_target_hours: clean.chemHours,
            phys_target_hours: clean.physHours,
          }
        : {
            user_id: userId,
            bio_hours: clean.bioHours,
            chem_hours: clean.chemHours,
            phys_hours: clean.physHours,
          };

    try {
      const { error } = await client
        .from('weekly_plan_targets')
        .upsert(baseRow, { onConflict: 'user_id' });
      if (!error) {
        detectedTargetsStyle = style;
        return { ok: true };
      }
      lastError = error.message;
      const missingCol = extractUnknownColumnName(error.message);
      if (!missingCol) {
        return { ok: false, error: error.message };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error saving targets.';
    }
  }

  return { ok: false, error: lastError };
}

export async function upsertWeeklyPlanBlocks(
  userId: string,
  blocks: readonly WeeklyPlanBlock[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = getSupabaseClient();
  if (!client || !userId) {
    return { ok: false, error: 'Not signed in.' };
  }
  if (blocks.length === 0) return { ok: true };

  // Retry up to 3 times if an optional column needs to be stripped for schema compatibility
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const payloads = blocks.map((b) => buildPlanWritePayload(userId, b));
    try {
      const { error } = await client
        .from('weekly_plans')
        .upsert(payloads, { onConflict: 'id' });
      if (!error) return { ok: true };

      const missingCol = extractUnknownColumnName(error.message);
      if (
        missingCol &&
        (missingCol === 'linked_unit_id' ||
          missingCol === 'linked_paper_id' ||
          missingCol === 'notes' ||
          missingCol === 'sort_order') &&
        !strippedPlanColumns.has(missingCol)
      ) {
        strippedPlanColumns.add(missingCol);
        continue;
      }
      return { ok: false, error: error.message };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to save weekly block.',
      };
    }
  }

  return { ok: false, error: 'Failed to save weekly block.' };
}

export async function upsertWeeklyPlanBlock(
  userId: string,
  block: WeeklyPlanBlock,
): Promise<{ ok: true } | { ok: false; error: string }> {
  return upsertWeeklyPlanBlocks(userId, [block]);
}

export async function updateWeeklyPlanBlockCompletion(
  userId: string,
  blockId: string,
  completed: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = getSupabaseClient();
  if (!client || !userId) {
    return { ok: false, error: 'Not signed in.' };
  }
  try {
    const { error } = await client
      .from('weekly_plans')
      .update({ completed })
      .eq('id', blockId)
      .eq('user_id', userId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to update block status.',
    };
  }
}

export async function deleteWeeklyPlanBlock(
  userId: string,
  blockId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = getSupabaseClient();
  if (!client || !userId) {
    return { ok: false, error: 'Not signed in.' };
  }
  try {
    const { error } = await client
      .from('weekly_plans')
      .delete()
      .eq('id', blockId)
      .eq('user_id', userId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to delete block.',
    };
  }
}

export async function applyWeeklyPlanRolloverUpdates(
  userId: string,
  updates: readonly { id: string; weekStart: string; dayOfWeek: number }[],
): Promise<{ ok: true } | { ok: false; error: string }> {
  const client = getSupabaseClient();
  if (!client || !userId) {
    return { ok: false, error: 'Not signed in.' };
  }
  if (updates.length === 0) return { ok: true };
  try {
    const results = await Promise.all(
      updates.map((u) =>
        client
          .from('weekly_plans')
          .update({ week_start: u.weekStart, day_of_week: u.dayOfWeek })
          .eq('id', u.id)
          .eq('user_id', userId),
      ),
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) {
      return { ok: false, error: failed.error.message };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to roll over unfinished blocks.',
    };
  }
}
