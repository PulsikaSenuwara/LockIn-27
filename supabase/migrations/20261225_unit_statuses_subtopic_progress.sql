-- ============================================================================
-- LockIn 27 — Syllabus Subtopics Progress Migration
-- Adds `subtopic_progress` jsonb column to public.unit_statuses and guarantees
-- authenticated grants + strict own-row RLS (`auth.uid() = user_id`).
-- Safe to run multiple times (idempotent).
-- ============================================================================

alter table public.unit_statuses
  add column if not exists subtopic_progress jsonb not null default '{}'::jsonb;

alter table public.unit_statuses enable row level security;

grant select, insert, update, delete on public.unit_statuses to authenticated;

drop policy if exists "unit_statuses_owner_all" on public.unit_statuses;
create policy "unit_statuses_owner_all"
  on public.unit_statuses
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
