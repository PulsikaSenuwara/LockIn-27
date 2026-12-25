-- ============================================================================
-- LockIn 27 — Production Supabase Schema, Strict RLS & Private Paper Packs
-- Run once in Supabase Dashboard -> SQL Editor.
-- After running, promote your own account to admin:
--   insert into public.app_admins (user_id) values ('YOUR-AUTH-USER-UUID');
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Admin Table (Controls write access to shared syllabus & paper packs)
-- ----------------------------------------------------------------------------
create table if not exists public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.app_admins enable row level security;

grant select on public.app_admins to authenticated;

drop policy if exists "app_admins_select_self" on public.app_admins;
create policy "app_admins_select_self"
  on public.app_admins
  for select
  to authenticated
  using (auth.uid() = user_id);

create or replace function public.list_app_admins()
returns table (
  user_id uuid,
  email text,
  display_name text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if auth.uid() is null
     or not exists (
       select 1 from public.app_admins a where a.user_id = auth.uid()
     ) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  return query
  select
    a.user_id,
    u.email::text,
    nullif(
      btrim(
        coalesce(
          u.raw_user_meta_data ->> 'display_name',
          u.raw_user_meta_data ->> 'full_name',
          ''
        )
      ),
      ''
    )::text as display_name,
    a.created_at
  from public.app_admins a
  join auth.users u on u.id = a.user_id
  order by a.created_at asc, lower(u.email) asc;
end;
$$;

create or replace function public.grant_admin_by_email(target_email text)
returns table (
  user_id uuid,
  email text,
  display_name text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_clean_email text;
  v_target_id uuid;
begin
  if auth.uid() is null
     or not exists (
       select 1 from public.app_admins a where a.user_id = auth.uid()
     ) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  v_clean_email := lower(btrim(coalesce(target_email, '')));
  if v_clean_email = '' then
    raise exception 'INVALID_EMAIL' using errcode = '22023';
  end if;

  select u.id
    into v_target_id
  from auth.users u
  where lower(u.email) = v_clean_email
  limit 1;

  if v_target_id is null then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0002';
  end if;

  insert into public.app_admins (user_id)
  values (v_target_id)
  on conflict (user_id) do nothing;

  return query
  select
    a.user_id,
    u.email::text,
    nullif(
      btrim(
        coalesce(
          u.raw_user_meta_data ->> 'display_name',
          u.raw_user_meta_data ->> 'full_name',
          ''
        )
      ),
      ''
    )::text as display_name,
    a.created_at
  from public.app_admins a
  join auth.users u on u.id = a.user_id
  where a.user_id = v_target_id;
end;
$$;

create or replace function public.revoke_admin(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if auth.uid() is null
     or not exists (
       select 1 from public.app_admins a where a.user_id = auth.uid()
     ) then
    raise exception 'NOT_AUTHORIZED' using errcode = '42501';
  end if;

  if target_user_id is null or target_user_id = auth.uid() then
    raise exception 'CANNOT_REVOKE_SELF' using errcode = '22023';
  end if;

  delete from public.app_admins
  where user_id = target_user_id
    and user_id <> auth.uid();
end;
$$;

revoke all on function public.list_app_admins() from public, anon;
revoke all on function public.grant_admin_by_email(text) from public, anon;
revoke all on function public.revoke_admin(uuid) from public, anon;

grant execute on function public.list_app_admins() to authenticated;
grant execute on function public.grant_admin_by_email(text) to authenticated;
grant execute on function public.revoke_admin(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Private Per-User Tables (Strict RLS: auth.uid() = user_id)
-- ----------------------------------------------------------------------------

create table if not exists public.app_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  topic_medium text check (topic_medium in ('en', 'si')),
  exam_date date not null default date '2027-08-03',
  bg_mode text not null default 'galaxy' check (bg_mode in ('fluid', 'galaxy')),
  sweep_tint text not null default 'monochrome' check (sweep_tint in ('monochrome', 'blue')),
  cursor_ship boolean not null default false,
  mcq_invert_images boolean not null default true,
  home_cards jsonb not null default '{"countdown":true,"workedHours":true,"heatmap":true,"todos":true}'::jsonb,
  home_card_order jsonb not null default '["analytics","todos"]'::jsonb,
  pinned_playlists jsonb not null default '[]'::jsonb,
  spotify_auto_sync boolean not null default false,
  spotify_refresh_token text,
  updated_at timestamptz not null default now()
);

alter table public.app_settings
  add column if not exists home_cards jsonb not null default '{"countdown":true,"workedHours":true,"heatmap":true,"todos":true}'::jsonb;

alter table public.app_settings
  add column if not exists home_card_order jsonb not null default '["analytics","todos"]'::jsonb;

alter table public.app_settings
  add column if not exists spotify_auto_sync boolean not null default false;

alter table public.app_settings
  add column if not exists spotify_refresh_token text;

alter table public.app_settings
  add column if not exists mcq_invert_images boolean not null default true;

alter table public.app_settings enable row level security;
grant select, insert, update, delete on public.app_settings to authenticated;

drop policy if exists "app_settings_owner_all" on public.app_settings;
create policy "app_settings_owner_all"
  on public.app_settings
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.study_sessions (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null check (subject in ('biology', 'chemistry', 'physics')),
  unit_id text,
  preset text not null default 'stopwatch',
  intention text not null default '',
  duration_seconds integer not null check (duration_seconds >= 0),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  date_key text not null,
  source text not null default 'study' check (source in ('study', 'mcq', 'manual')),
  created_at timestamptz not null default now()
);

alter table public.study_sessions
  add column if not exists source text not null default 'study';

create index if not exists idx_study_sessions_user_date
  on public.study_sessions (user_id, date_key);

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

create table if not exists public.todos (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  text text not null,
  completed boolean not null default false,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists idx_todos_user_completed
  on public.todos (user_id, completed, created_at desc);

alter table public.todos enable row level security;
grant select, insert, update, delete on public.todos to authenticated;

drop policy if exists "todos_owner_all" on public.todos;
create policy "todos_owner_all"
  on public.todos
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.unit_statuses (
  user_id uuid not null references auth.users(id) on delete cascade,
  unit_id text not null,
  status text not null check (status in ('Not Started', 'Revising', 'Covered')),
  notes text not null default '',
  subtopic_progress jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, unit_id)
);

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

create table if not exists public.past_paper_logs (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null check (subject in ('biology', 'chemistry', 'physics')),
  year integer not null,
  paper_label text,
  paper_type text not null,
  score numeric not null check (score >= 0),
  max_score numeric not null check (max_score > 0),
  notes text not null default '',
  date_key text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_past_paper_logs_user_subject
  on public.past_paper_logs (user_id, subject, year desc);

alter table public.past_paper_logs enable row level security;
grant select, insert, update, delete on public.past_paper_logs to authenticated;

drop policy if exists "past_paper_logs_owner_all" on public.past_paper_logs;
create policy "past_paper_logs_owner_all"
  on public.past_paper_logs
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.mistakes (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null check (subject in ('biology', 'chemistry', 'physics')),
  unit_id text,
  title text not null,
  details text not null default '',
  resource_url text not null default '',
  error_tag text check (error_tag in ('Concept Gap', 'Silly Mistake', 'Time Pressure', 'Calculation')),
  reviewed boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_mistakes_user_subject
  on public.mistakes (user_id, subject, created_at desc);

alter table public.mistakes enable row level security;
grant select, insert, update, delete on public.mistakes to authenticated;

drop policy if exists "mistakes_owner_all" on public.mistakes;
create policy "mistakes_owner_all"
  on public.mistakes
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.resources (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject text not null check (subject in ('biology', 'chemistry', 'physics')),
  unit_id text,
  title text not null,
  url text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_resources_user_subject
  on public.resources (user_id, subject, created_at desc);

alter table public.resources enable row level security;
grant select, insert, update, delete on public.resources to authenticated;

drop policy if exists "resources_owner_all" on public.resources;
create policy "resources_owner_all"
  on public.resources
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.widget_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  label text not null default 'Android Home Widget',
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index if not exists idx_widget_tokens_hash_active
  on public.widget_tokens (token_hash)
  where revoked_at is null;

alter table public.widget_tokens enable row level security;
grant select, insert, update, delete on public.widget_tokens to authenticated;

drop policy if exists "widget_tokens_owner_all" on public.widget_tokens;
create policy "widget_tokens_owner_all"
  on public.widget_tokens
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 3. Shared Library Tables
--    SELECT: any authenticated user
--    INSERT / UPDATE / DELETE: ONLY users present in public.app_admins
-- ----------------------------------------------------------------------------

create table if not exists public.syllabus_units (
  id text primary key,
  subject text not null check (subject in ('biology', 'chemistry', 'physics')),
  unit_order integer not null,
  title_si text not null,
  title_en text not null,
  default_status text not null default 'Not Started'
);

alter table public.syllabus_units enable row level security;
grant select, insert, update, delete on public.syllabus_units to authenticated;

drop policy if exists "syllabus_units_select_auth" on public.syllabus_units;
create policy "syllabus_units_select_auth"
  on public.syllabus_units
  for select
  to authenticated
  using (true);

drop policy if exists "syllabus_units_admin_write" on public.syllabus_units;
create policy "syllabus_units_admin_write"
  on public.syllabus_units
  for all
  to authenticated
  using (exists (select 1 from public.app_admins where user_id = auth.uid()))
  with check (exists (select 1 from public.app_admins where user_id = auth.uid()));

-- Admin-uploaded image-pack Past Papers (Wiwarana strictly Physics-only)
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

-- ----------------------------------------------------------------------------
-- 4. Seed All 35 Official NIE Sri Lanka G.C.E. A/L Bio Science Bilingual Units
--    Biology (10) · Chemistry (14) · Physics (11)
-- ----------------------------------------------------------------------------
insert into public.syllabus_units (id, subject, unit_order, title_si, title_en, default_status)
values
  -- Biology (10)
  ('bio-01', 'biology', 1, 'ජීව විද්‍යාව හැඳින්වීම', 'Introduction to Biology', 'Not Started'),
  ('bio-02', 'biology', 2, 'ජීවයේ රසායනික හා සෛලීය පදනම', 'Chemical and Cellular Basis of Life', 'Not Started'),
  ('bio-03', 'biology', 3, 'පරිණාමය සහ ජීවීන්ගේ විවිධත්වය', 'Evolution and Diversity of Organisms', 'Not Started'),
  ('bio-04', 'biology', 4, 'ශාක ආකාරය හා ක්‍රියාකාරිත්වය', 'Plant Form and Function', 'Not Started'),
  ('bio-05', 'biology', 5, 'සත්ත්ව ආකාරය හා ක්‍රියාකාරිත්වය (කොටස් I හා II)', 'Animal Form and Function (Parts I & II)', 'Not Started'),
  ('bio-06', 'biology', 6, 'ප්‍රවේණිය', 'Genetics', 'Not Started'),
  ('bio-07', 'biology', 7, 'අණුක ජීව විද්‍යාව හා ප්‍රතිසංයෝජිත DNA තාක්ෂණය', 'Molecular Biology and Recombinant DNA Technology', 'Not Started'),
  ('bio-08', 'biology', 8, 'පාරිසරික ජීව විද්‍යාව', 'Environmental Biology', 'Not Started'),
  ('bio-09', 'biology', 9, 'ක්ෂුද්‍ර ජීව විද්‍යාව', 'Microbiology', 'Not Started'),
  ('bio-10', 'biology', 10, 'ව්‍යවහාරික ජීව විද්‍යාව', 'Applied Biology', 'Not Started'),

  -- Chemistry (14)
  ('chem-01', 'chemistry', 1, 'පරමාණුක ව්‍යුහය', 'Atomic Structure', 'Not Started'),
  ('chem-02', 'chemistry', 2, 'ව්‍යුහය සහ බන්ධන', 'Structure and Bonding', 'Not Started'),
  ('chem-03', 'chemistry', 3, 'රසායනික ගණනය', 'Chemical Calculations', 'Not Started'),
  ('chem-04', 'chemistry', 4, 'පදාර්ථයේ වායු අවස්ථාව', 'Gaseous State of Matter', 'Not Started'),
  ('chem-05', 'chemistry', 5, 'ශක්ති විද්‍යාව', 'Energetics', 'Not Started'),
  ('chem-06', 'chemistry', 6, 's, p සහ d ගොනු මූලද්‍රව්‍යවල රසායනය', 'Chemistry of s, p, and d Block Elements', 'Not Started'),
  ('chem-07', 'chemistry', 7, 'කාබනික රසායනයේ මූලික සංකල්ප', 'Basic Concepts of Organic Chemistry', 'Not Started'),
  ('chem-08', 'chemistry', 8, 'හයිඩ්‍රොකාබන හා හැලජනීකෘත හයිඩ්‍රොකාබන', 'Hydrocarbons and Halohydrocarbons', 'Not Started'),
  ('chem-09', 'chemistry', 9, 'ඔක්සිජන් අඩංගු කාබනික සංයෝග', 'Oxygen-Containing Organic Compounds', 'Not Started'),
  ('chem-10', 'chemistry', 10, 'නයිට්‍රජන් අඩංගු කාබනික සංයෝග', 'Nitrogen-Containing Organic Compounds', 'Not Started'),
  ('chem-11', 'chemistry', 11, 'රසායනික චාලක විද්‍යාව', 'Chemical Kinetics', 'Not Started'),
  ('chem-12', 'chemistry', 12, 'සමතුලිතතාව', 'Equilibrium', 'Not Started'),
  ('chem-13', 'chemistry', 13, 'විද්‍යුත් රසායනය', 'Electrochemistry', 'Not Started'),
  ('chem-14', 'chemistry', 14, 'කර්මාන්ත රසායනය හා පරිසර දූෂණය', 'Industrial Chemistry and Environmental Pollution', 'Not Started'),

  -- Physics (11)
  ('phys-01', 'physics', 1, 'මිනුම්', 'Measurement', 'Not Started'),
  ('phys-02', 'physics', 2, 'යාන්ත්‍ර විද්‍යාව', 'Mechanics', 'Not Started'),
  ('phys-03', 'physics', 3, 'දෝලන හා තරංග', 'Oscillations and Waves', 'Not Started'),
  ('phys-04', 'physics', 4, 'තාප භෞතික විද්‍යාව', 'Thermal Physics', 'Not Started'),
  ('phys-05', 'physics', 5, 'ගුරුත්වාකර්ෂණ ක්ෂේත්‍ර', 'Gravitational Field', 'Not Started'),
  ('phys-06', 'physics', 6, 'ස්ථිති විද්‍යුත් ක්ෂේත්‍ර', 'Electrostatic Field', 'Not Started'),
  ('phys-07', 'physics', 7, 'චුම්බක ක්ෂේත්‍ර', 'Magnetic Field', 'Not Started'),
  ('phys-08', 'physics', 8, 'ධාරා විද්‍යුතය', 'Current Electricity', 'Not Started'),
  ('phys-09', 'physics', 9, 'ඉලෙක්ට්‍රොනික විද්‍යාව', 'Electronics', 'Not Started'),
  ('phys-10', 'physics', 10, 'පදාර්ථයේ යාන්ත්‍රික ගුණ', 'Mechanical Properties of Matter', 'Not Started'),
  ('phys-11', 'physics', 11, 'පදාර්ථය හා විකිරණ', 'Matter and Radiation', 'Not Started')
on conflict (id) do update
set
  subject = excluded.subject,
  unit_order = excluded.unit_order,
  title_si = excluded.title_si,
  title_en = excluded.title_en,
  default_status = excluded.default_status;

-- ----------------------------------------------------------------------------
-- 5. Private Storage Bucket (`paper-packs`) & Strict Storage RLS Policies
--    - SELECT (read / signed URLs): any authenticated user
--    - INSERT / UPDATE / DELETE: ONLY users in public.app_admins
-- ----------------------------------------------------------------------------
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
