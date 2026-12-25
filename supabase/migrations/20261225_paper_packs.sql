-- ============================================================================
-- LockIn 27 — Image-Pack Past Paper MCQ Migration (2026-12-25)
-- - Creates `public.paper_packs` (admin-only write/delete, authenticated read,
--   strict Physics-only Wiwarana CHECK constraint)
-- - Creates `public.paper_attempts` (own-row RLS, zero unit_id dependency)
-- - Adds `mcq_invert_images` to `public.app_settings`
-- - Migrates `public.unit_statuses` to 3 neutral monochrome states:
--   'Not Started' | 'Revising' | 'Covered'
-- - Provisions private Storage bucket `paper-packs` with strict admin-only
--   upload/update/delete policies and authenticated read policies.
-- ============================================================================

-- 1. Settings: Dark-Mode Invert toggle persistence for MCQ Mode
alter table public.app_settings
  add column if not exists mcq_invert_images boolean not null default true;

-- 2. Syllabus Unit Coverage States: Not Started -> Revising -> Covered
do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.unit_statuses'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.unit_statuses drop constraint if exists %I', c_name);
  end loop;
end $$;

update public.unit_statuses
set status = case
  when status in ('Solid', 'Covered') then 'Covered'
  when status = 'Revising' then 'Revising'
  else 'Not Started'
end
where status not in ('Not Started', 'Revising', 'Covered');

alter table public.unit_statuses
  add constraint unit_statuses_status_check
  check (status in ('Not Started', 'Revising', 'Covered'));

update public.syllabus_units
set default_status = 'Not Started'
where default_status <> 'Not Started';

-- 3. Shared Image-Pack Past Papers Table (Admin-Only Write, Authenticated Read)
create table if not exists public.paper_packs (
  id text primary key,
  subject text not null check (subject in ('biology', 'chemistry', 'physics')),
  year integer not null check (year between 1990 and 2040),
  total_questions integer not null check (total_questions between 1 and 50),
  question_paths jsonb not null default '[]'::jsonb,
  wiwarana_paths jsonb not null default '{}'::jsonb,
  answers jsonb,
  has_answers boolean not null default false,
  has_wiwarana boolean not null default false,
  storage_prefix text not null,
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint paper_packs_unique_subject_year unique (subject, year),
  -- STRICT PHYSICS-ONLY WIWARANA ENFORCEMENT AT DATABASE LEVEL
  constraint paper_packs_physics_only_wiwarana check (
    subject = 'physics'
    or (has_wiwarana = false and wiwarana_paths = '{}'::jsonb)
  )
);

create index if not exists idx_paper_packs_subject_year
  on public.paper_packs (subject, year desc);

alter table public.paper_packs enable row level security;

grant select, insert, update, delete on public.paper_packs to authenticated;

drop policy if exists "paper_packs_select_auth" on public.paper_packs;
create policy "paper_packs_select_auth"
  on public.paper_packs
  for select
  to authenticated
  using (true);

drop policy if exists "paper_packs_admin_insert" on public.paper_packs;
create policy "paper_packs_admin_insert"
  on public.paper_packs
  for insert
  to authenticated
  with check (exists (select 1 from public.app_admins where user_id = auth.uid()));

drop policy if exists "paper_packs_admin_update" on public.paper_packs;
create policy "paper_packs_admin_update"
  on public.paper_packs
  for update
  to authenticated
  using (exists (select 1 from public.app_admins where user_id = auth.uid()))
  with check (exists (select 1 from public.app_admins where user_id = auth.uid()));

drop policy if exists "paper_packs_admin_delete" on public.paper_packs;
create policy "paper_packs_admin_delete"
  on public.paper_packs
  for delete
  to authenticated
  using (exists (select 1 from public.app_admins where user_id = auth.uid()));

-- 4. Private Per-User Past Paper Attempts (No unit_id Classification)
create table if not exists public.paper_attempts (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  paper_id text not null,
  subject text not null check (subject in ('biology', 'chemistry', 'physics')),
  year integer not null check (year between 1990 and 2040),
  total_questions integer not null check (total_questions between 1 and 50),
  answers jsonb not null default '{}'::jsonb,
  flagged_numbers jsonb not null default '[]'::jsonb,
  wrong_numbers jsonb not null default '[]'::jsonb,
  score integer,
  max_score integer,
  accuracy_percent integer,
  graded boolean not null default false,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  completed_at timestamptz not null default now()
);

create index if not exists idx_paper_attempts_user_subject
  on public.paper_attempts (user_id, subject, completed_at desc);

alter table public.paper_attempts enable row level security;

grant select, insert, update, delete on public.paper_attempts to authenticated;

drop policy if exists "paper_attempts_owner_all" on public.paper_attempts;
create policy "paper_attempts_owner_all"
  on public.paper_attempts
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 5. Private Storage Bucket `paper-packs` & Strict Admin-Only Storage RLS
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'paper-packs',
  'paper-packs',
  false,
  10485760,
  array['image/webp', 'image/png']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = array['image/webp', 'image/png'];

drop policy if exists "paper_packs_storage_select_auth" on storage.objects;
create policy "paper_packs_storage_select_auth"
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'paper-packs');

drop policy if exists "paper_packs_storage_admin_insert" on storage.objects;
create policy "paper_packs_storage_admin_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'paper-packs'
    and exists (select 1 from public.app_admins where user_id = auth.uid())
  );

drop policy if exists "paper_packs_storage_admin_update" on storage.objects;
create policy "paper_packs_storage_admin_update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'paper-packs'
    and exists (select 1 from public.app_admins where user_id = auth.uid())
  )
  with check (
    bucket_id = 'paper-packs'
    and exists (select 1 from public.app_admins where user_id = auth.uid())
  );

drop policy if exists "paper_packs_storage_admin_delete" on storage.objects;
create policy "paper_packs_storage_admin_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'paper-packs'
    and exists (select 1 from public.app_admins where user_id = auth.uid())
  );
