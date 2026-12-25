-- ============================================================================
-- LockIn 27 — Study Sessions Log Migration
-- Adds optional `source` origin column ('study' | 'mcq' | 'manual') to
-- public.study_sessions and guarantees authenticated grants + strict own-row RLS.
-- Safe to run multiple times (idempotent).
-- ============================================================================

alter table public.study_sessions
  add column if not exists source text not null default 'study';

alter table public.study_sessions
  drop constraint if exists study_sessions_source_check;

alter table public.study_sessions
  add constraint study_sessions_source_check
  check (source in ('study', 'mcq', 'manual'));

create index if not exists idx_study_sessions_user_ended
  on public.study_sessions (user_id, ended_at desc);

alter table public.study_sessions enable row level security;

grant select, insert, update, delete on public.study_sessions to authenticated;

drop policy if exists "study_sessions_owner_all" on public.study_sessions;
create policy "study_sessions_owner_all"
  on public.study_sessions
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
