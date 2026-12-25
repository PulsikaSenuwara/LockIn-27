-- ============================================================================
-- LockIn 27 — Admin Access Management RPCs (SECURITY DEFINER)
-- Allows verified `public.app_admins` users to list, grant by email, and revoke
-- other admins directly from Settings without opening `auth.users` or
-- relaxing RLS on `public.app_admins`.
-- ============================================================================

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

notify pgrst, 'reload schema';
