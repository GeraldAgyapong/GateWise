alter table public.profiles
  add column clerk_user_id text;

create unique index profiles_clerk_user_id_unique
  on public.profiles (clerk_user_id)
  where clerk_user_id is not null;

create or replace function public.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.profiles p
  where (
      p.clerk_user_id = (select auth.jwt() ->> 'sub')
      or p.auth_user_id::text = (select auth.jwt() ->> 'sub')
    )
    and p.status = 'active'
  limit 1;
$$;

create or replace function public.current_estate_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.estate_id
  from public.profiles p
  where (
      p.clerk_user_id = (select auth.jwt() ->> 'sub')
      or p.auth_user_id::text = (select auth.jwt() ->> 'sub')
    )
    and p.status = 'active'
  limit 1;
$$;

create or replace function public.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  where (
      p.clerk_user_id = (select auth.jwt() ->> 'sub')
      or p.auth_user_id::text = (select auth.jwt() ->> 'sub')
    )
    and p.status = 'active'
  limit 1;
$$;
