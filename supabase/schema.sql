-- ============================================================================
-- LockIn 27 — Production Supabase Schema, Strict RLS & Private Wiwarana Vault
-- Run once in Supabase Dashboard -> SQL Editor.
-- After running, promote your own account to admin:
--   insert into public.app_admins (user_id) values ('YOUR-AUTH-USER-UUID');
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Admin Table (Controls write access to shared syllabus, MCQs & PDF vault)
-- ----------------------------------------------------------------------------
create table if not exists public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.app_admins enable row level security;

drop policy if exists "app_admins_select_self" on public.app_admins;
create policy "app_admins_select_self"
  on public.app_admins
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Helper predicate (inline in policies for transparency and plan stability)
-- exists (select 1 from public.app_admins where user_id = auth.uid())

-- ----------------------------------------------------------------------------
-- 2. Private Per-User Tables (Strict RLS: auth.uid() = user_id)
-- ----------------------------------------------------------------------------

create table if not exists public.app_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  topic_medium text check (topic_medium in ('en', 'si')),
  exam_date date not null default date '2027-08-09',
  bg_mode text not null default 'galaxy' check (bg_mode in ('fluid', 'galaxy')),
  sweep_tint text not null default 'monochrome' check (sweep_tint in ('monochrome', 'blue')),
  cursor_ship boolean not null default false,
  home_cards jsonb not null default '{"countdown":true,"workedHours":true,"heatmap":true,"todos":true}'::jsonb,
  home_card_order jsonb not null default '["countdown","analytics","todos"]'::jsonb,
  pinned_playlists jsonb not null default '[]'::jsonb,
  spotify_auto_sync boolean not null default false,
  spotify_refresh_token text,
  updated_at timestamptz not null default now()
);

alter table public.app_settings
  add column if not exists home_cards jsonb not null default '{"countdown":true,"workedHours":true,"heatmap":true,"todos":true}'::jsonb;

alter table public.app_settings
  add column if not exists home_card_order jsonb not null default '["countdown","analytics","todos"]'::jsonb;

alter table public.app_settings
  add column if not exists spotify_auto_sync boolean not null default false;

alter table public.app_settings
  add column if not exists spotify_refresh_token text;

alter table public.app_settings enable row level security;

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
  created_at timestamptz not null default now()
);

create index if not exists idx_study_sessions_user_date
  on public.study_sessions (user_id, date_key);

alter table public.study_sessions enable row level security;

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
  status text not null check (status in ('Weak', 'Revising', 'Rusty', 'Solid')),
  notes text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, unit_id)
);

alter table public.unit_statuses enable row level security;

drop policy if exists "unit_statuses_owner_all" on public.unit_statuses;
create policy "unit_statuses_owner_all"
  on public.unit_statuses
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.mcq_attempts (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id text not null,
  subject text not null check (subject in ('biology', 'chemistry', 'physics')),
  unit_id text not null default '',
  selected_option smallint not null check (selected_option between 1 and 5),
  is_correct boolean not null default false,
  flagged boolean not null default false,
  error_tag text check (error_tag in ('Concept Gap', 'Silly Mistake', 'Time Pressure', 'Calculation')),
  attempted_at timestamptz not null default now()
);

create index if not exists idx_mcq_attempts_user_subject
  on public.mcq_attempts (user_id, subject, attempted_at desc);

alter table public.mcq_attempts enable row level security;

drop policy if exists "mcq_attempts_owner_all" on public.mcq_attempts;
create policy "mcq_attempts_owner_all"
  on public.mcq_attempts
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
  source_question_id text,
  created_at timestamptz not null default now()
);

create index if not exists idx_mistakes_user_subject
  on public.mistakes (user_id, subject, created_at desc);

alter table public.mistakes enable row level security;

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
  default_status text not null default 'Revising'
);

alter table public.syllabus_units enable row level security;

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

create table if not exists public.mcq_questions (
  id text primary key,
  subject text not null check (subject in ('biology', 'chemistry', 'physics')),
  unit_id text not null references public.syllabus_units(id),
  year integer not null,
  question_number integer not null,
  stem text not null,
  options jsonb not null,
  correct_option smallint not null check (correct_option between 1 and 5),
  explanation text,
  wiwarana jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_mcq_questions_subject_year
  on public.mcq_questions (subject, year, question_number);

alter table public.mcq_questions enable row level security;

drop policy if exists "mcq_questions_select_auth" on public.mcq_questions;
create policy "mcq_questions_select_auth"
  on public.mcq_questions
  for select
  to authenticated
  using (true);

drop policy if exists "mcq_questions_admin_write" on public.mcq_questions;
create policy "mcq_questions_admin_write"
  on public.mcq_questions
  for all
  to authenticated
  using (exists (select 1 from public.app_admins where user_id = auth.uid()))
  with check (exists (select 1 from public.app_admins where user_id = auth.uid()));

-- Metadata for self-authored original Wiwarana PDFs stored in private bucket `wiwarana-pdfs`
create table if not exists public.books_vault (
  id text primary key,
  subject text not null check (subject in ('biology', 'chemistry', 'physics')),
  year integer not null default 2024,
  title text not null,
  author_note text not null default '',
  storage_path text not null,
  start_page_offset integer not null default 1 check (start_page_offset >= 1),
  created_at timestamptz not null default now()
);

alter table public.books_vault enable row level security;

drop policy if exists "books_vault_select_auth" on public.books_vault;
create policy "books_vault_select_auth"
  on public.books_vault
  for select
  to authenticated
  using (true);

drop policy if exists "books_vault_admin_write" on public.books_vault;
create policy "books_vault_admin_write"
  on public.books_vault
  for all
  to authenticated
  using (exists (select 1 from public.app_admins where user_id = auth.uid()))
  with check (exists (select 1 from public.app_admins where user_id = auth.uid()));

create table if not exists public.books_page_index (
  id text primary key,
  book_id text not null references public.books_vault(id) on delete cascade,
  year integer not null,
  start_page_offset integer not null default 1 check (start_page_offset >= 1),
  q_overrides jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.books_page_index enable row level security;

drop policy if exists "books_page_index_select_auth" on public.books_page_index;
create policy "books_page_index_select_auth"
  on public.books_page_index
  for select
  to authenticated
  using (true);

drop policy if exists "books_page_index_admin_write" on public.books_page_index;
create policy "books_page_index_admin_write"
  on public.books_page_index
  for all
  to authenticated
  using (exists (select 1 from public.app_admins where user_id = auth.uid()))
  with check (exists (select 1 from public.app_admins where user_id = auth.uid()));

-- ----------------------------------------------------------------------------
-- 4. Seed All 35 Official NIE Sri Lanka G.C.E. A/L Bio Science Bilingual Units
--    Biology (10) · Chemistry (14) · Physics (11)
-- ----------------------------------------------------------------------------
insert into public.syllabus_units (id, subject, unit_order, title_si, title_en, default_status)
values
  -- Biology (10)
  ('bio-01', 'biology', 1, 'ජීව විද්‍යාව හැඳින්වීම', 'Introduction to Biology', 'Revising'),
  ('bio-02', 'biology', 2, 'ජීවයේ රසායනික හා සෛලීය පදනම', 'Chemical and Cellular Basis of Life', 'Revising'),
  ('bio-03', 'biology', 3, 'පරිණාමය සහ ජීවීන්ගේ විවිධත්වය', 'Evolution and Diversity of Organisms', 'Revising'),
  ('bio-04', 'biology', 4, 'ශාක ආකාරය හා ක්‍රියාකාරිත්වය', 'Plant Form and Function', 'Revising'),
  ('bio-05', 'biology', 5, 'සත්ත්ව ආකාරය හා ක්‍රියාකාරිත්වය (කොටස් I හා II)', 'Animal Form and Function (Parts I & II)', 'Revising'),
  ('bio-06', 'biology', 6, 'ප්‍රවේණිය', 'Genetics', 'Revising'),
  ('bio-07', 'biology', 7, 'අණුක ජීව විද්‍යාව හා ප්‍රතිසංයෝජිත DNA තාක්ෂණය', 'Molecular Biology and Recombinant DNA Technology', 'Revising'),
  ('bio-08', 'biology', 8, 'පාරිසරික ජීව විද්‍යාව', 'Environmental Biology', 'Revising'),
  ('bio-09', 'biology', 9, 'ක්ෂුද්‍ර ජීව විද්‍යාව', 'Microbiology', 'Revising'),
  ('bio-10', 'biology', 10, 'ව්‍යවහාරික ජීව විද්‍යාව', 'Applied Biology', 'Revising'),

  -- Chemistry (14)
  ('chem-01', 'chemistry', 1, 'පරමාණුක ව්‍යුහය', 'Atomic Structure', 'Revising'),
  ('chem-02', 'chemistry', 2, 'ව්‍යුහය සහ බන්ධන', 'Structure and Bonding', 'Revising'),
  ('chem-03', 'chemistry', 3, 'රසායනික ගණනය', 'Chemical Calculations', 'Revising'),
  ('chem-04', 'chemistry', 4, 'පදාර්ථයේ වායු අවස්ථාව', 'Gaseous State of Matter', 'Revising'),
  ('chem-05', 'chemistry', 5, 'ශක්ති විද්‍යාව', 'Energetics', 'Revising'),
  ('chem-06', 'chemistry', 6, 's, p සහ d ගොනු මූලද්‍රව්‍යවල රසායනය', 'Chemistry of s, p, and d Block Elements', 'Revising'),
  ('chem-07', 'chemistry', 7, 'කාබනික රසායනයේ මූලික සංකල්ප', 'Basic Concepts of Organic Chemistry', 'Revising'),
  ('chem-08', 'chemistry', 8, 'හයිඩ්‍රොකාබන හා හැලජනීකෘත හයිඩ්‍රොකාබන', 'Hydrocarbons and Halohydrocarbons', 'Revising'),
  ('chem-09', 'chemistry', 9, 'ඔක්සිජන් අඩංගු කාබනික සංයෝග', 'Oxygen-Containing Organic Compounds', 'Revising'),
  ('chem-10', 'chemistry', 10, 'නයිට්‍රජන් අඩංගු කාබනික සංයෝග', 'Nitrogen-Containing Organic Compounds', 'Revising'),
  ('chem-11', 'chemistry', 11, 'රසායනික චාලක විද්‍යාව', 'Chemical Kinetics', 'Revising'),
  ('chem-12', 'chemistry', 12, 'සමතුලිතතාව', 'Equilibrium', 'Revising'),
  ('chem-13', 'chemistry', 13, 'විද්‍යුත් රසායනය', 'Electrochemistry', 'Revising'),
  ('chem-14', 'chemistry', 14, 'කර්මාන්ත රසායනය හා පරිසර දූෂණය', 'Industrial Chemistry and Environmental Pollution', 'Revising'),

  -- Physics (11)
  ('phys-01', 'physics', 1, 'මිනුම්', 'Measurement', 'Revising'),
  ('phys-02', 'physics', 2, 'යාන්ත්‍ර විද්‍යාව', 'Mechanics', 'Revising'),
  ('phys-03', 'physics', 3, 'දෝලන හා තරංග', 'Oscillations and Waves', 'Revising'),
  ('phys-04', 'physics', 4, 'තාප භෞතික විද්‍යාව', 'Thermal Physics', 'Revising'),
  ('phys-05', 'physics', 5, 'ගුරුත්වාකර්ෂණ ක්ෂේත්‍ර', 'Gravitational Field', 'Revising'),
  ('phys-06', 'physics', 6, 'ස්ථිති විද්‍යුත් ක්ෂේත්‍ර', 'Electrostatic Field', 'Revising'),
  ('phys-07', 'physics', 7, 'චුම්බක ක්ෂේත්‍ර', 'Magnetic Field', 'Revising'),
  ('phys-08', 'physics', 8, 'ධාරා විද්‍යුතය', 'Current Electricity', 'Revising'),
  ('phys-09', 'physics', 9, 'ඉලෙක්ට්‍රොනික විද්‍යාව', 'Electronics', 'Revising'),
  ('phys-10', 'physics', 10, 'පදාර්ථයේ යාන්ත්‍රික ගුණ', 'Mechanical Properties of Matter', 'Revising'),
  ('phys-11', 'physics', 11, 'පදාර්ථය හා විකිරණ', 'Matter and Radiation', 'Revising')
on conflict (id) do update
set
  subject = excluded.subject,
  unit_order = excluded.unit_order,
  title_si = excluded.title_si,
  title_en = excluded.title_en;

-- ----------------------------------------------------------------------------
-- 5. Private Storage Bucket (`wiwarana-pdfs`) & Strict Storage RLS Policies
--    For self-authored original Wiwarana PDFs only.
--    - SELECT (read / signed URLs): any authenticated user
--    - INSERT / UPDATE / DELETE: ONLY users in public.app_admins
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'wiwarana-pdfs',
  'wiwarana-pdfs',
  false,
  52428800,
  array['application/pdf']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 52428800,
  allowed_mime_types = array['application/pdf'];

drop policy if exists "wiwarana_pdfs_select_auth" on storage.objects;
create policy "wiwarana_pdfs_select_auth"
  on storage.objects
  for select
  to authenticated
  using (bucket_id = 'wiwarana-pdfs');

drop policy if exists "wiwarana_pdfs_admin_insert" on storage.objects;
create policy "wiwarana_pdfs_admin_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'wiwarana-pdfs'
    and exists (select 1 from public.app_admins where user_id = auth.uid())
  );

drop policy if exists "wiwarana_pdfs_admin_update" on storage.objects;
create policy "wiwarana_pdfs_admin_update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'wiwarana-pdfs'
    and exists (select 1 from public.app_admins where user_id = auth.uid())
  )
  with check (
    bucket_id = 'wiwarana-pdfs'
    and exists (select 1 from public.app_admins where user_id = auth.uid())
  );

drop policy if exists "wiwarana_pdfs_admin_delete" on storage.objects;
create policy "wiwarana_pdfs_admin_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'wiwarana-pdfs'
    and exists (select 1 from public.app_admins where user_id = auth.uid())
  );
