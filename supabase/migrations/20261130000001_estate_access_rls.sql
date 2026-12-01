create or replace function public.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.profiles p
  where p.auth_user_id = auth.uid()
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
  where p.auth_user_id = auth.uid()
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
  where p.auth_user_id = auth.uid()
    and p.status = 'active'
  limit 1;
$$;

create or replace function public.is_estate_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_app_role() = 'estate_admin';
$$;

create or replace function public.is_security_guard()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_app_role() = 'security_guard';
$$;

revoke all on function public.current_profile_id() from public;
revoke all on function public.current_estate_id() from public;
revoke all on function public.current_app_role() from public;
revoke all on function public.is_estate_admin() from public;
revoke all on function public.is_security_guard() from public;
grant execute on function public.current_profile_id() to authenticated;
grant execute on function public.current_estate_id() to authenticated;
grant execute on function public.current_app_role() to authenticated;
grant execute on function public.is_estate_admin() to authenticated;
grant execute on function public.is_security_guard() to authenticated;

-- Estates
create policy estates_admin_read on public.estates for select to authenticated
  using (id = public.current_estate_id());
create policy estates_admin_manage on public.estates for update to authenticated
  using (public.is_estate_admin() and id = public.current_estate_id())
  with check (public.is_estate_admin() and id = public.current_estate_id());

-- Profiles
create policy profiles_own_read on public.profiles for select to authenticated
  using (id = public.current_profile_id());
create policy profiles_admin_read on public.profiles for select to authenticated
  using (public.is_estate_admin() and estate_id = public.current_estate_id());
create policy profiles_admin_manage on public.profiles for all to authenticated
  using (public.is_estate_admin() and estate_id = public.current_estate_id())
  with check (public.is_estate_admin() and estate_id = public.current_estate_id());

-- Houses
create policy houses_estate_read on public.houses for select to authenticated
  using (
    estate_id = public.current_estate_id()
  );
create policy houses_admin_manage on public.houses for all to authenticated
  using (public.is_estate_admin() and estate_id = public.current_estate_id())
  with check (public.is_estate_admin() and estate_id = public.current_estate_id());

-- Household memberships
create policy memberships_estate_read on public.household_memberships for select to authenticated
  using (
    public.is_estate_admin()
    and exists (
      select 1 from public.houses h
      where h.id = house_id and h.estate_id = public.current_estate_id()
    )
  );
create policy memberships_guard_read on public.household_memberships for select to authenticated
  using (
    public.is_security_guard()
    and exists (
      select 1 from public.houses h
      where h.id = house_id and h.estate_id = public.current_estate_id()
    )
  );
create policy memberships_resident_read on public.household_memberships for select to authenticated
  using (profile_id = public.current_profile_id());
create policy memberships_admin_manage on public.household_memberships for all to authenticated
  using (
    public.is_estate_admin()
    and exists (
      select 1 from public.houses h
      where h.id = house_id and h.estate_id = public.current_estate_id()
    )
  )
  with check (
    public.is_estate_admin()
    and exists (
      select 1 from public.houses h
      where h.id = house_id and h.estate_id = public.current_estate_id()
    )
  );

-- Vehicles
create policy vehicles_estate_read on public.vehicles for select to authenticated
  using (estate_id = public.current_estate_id());
create policy vehicles_resident_read on public.vehicles for select to authenticated
  using (
    exists (
      select 1
      from public.household_memberships hm
      where hm.house_id = vehicles.house_id
        and hm.profile_id = public.current_profile_id()
        and hm.status = 'active'
    )
  );
create policy vehicles_admin_manage on public.vehicles for all to authenticated
  using (public.is_estate_admin() and estate_id = public.current_estate_id())
  with check (public.is_estate_admin() and estate_id = public.current_estate_id());

-- Gates
create policy gates_estate_read on public.gates for select to authenticated
  using (estate_id = public.current_estate_id());
create policy gates_admin_manage on public.gates for all to authenticated
  using (public.is_estate_admin() and estate_id = public.current_estate_id())
  with check (public.is_estate_admin() and estate_id = public.current_estate_id());

-- Guards
create policy guards_own_read on public.guards for select to authenticated
  using (profile_id = public.current_profile_id());
create policy guards_admin_read on public.guards for select to authenticated
  using (public.is_estate_admin() and estate_id = public.current_estate_id());
create policy guards_admin_manage on public.guards for all to authenticated
  using (public.is_estate_admin() and estate_id = public.current_estate_id())
  with check (public.is_estate_admin() and estate_id = public.current_estate_id());

-- Shifts
create policy shifts_guard_read on public.guard_shifts for select to authenticated
  using (
    estate_id = public.current_estate_id()
    and exists (
      select 1 from public.guards g
      where g.id = guard_id and g.profile_id = public.current_profile_id()
    )
  );
create policy shifts_admin_manage on public.guard_shifts for all to authenticated
  using (public.is_estate_admin() and estate_id = public.current_estate_id())
  with check (public.is_estate_admin() and estate_id = public.current_estate_id());

-- Visitor requests
create policy visitor_requests_estate_read on public.visitor_requests for select to authenticated
  using (
    estate_id = public.current_estate_id()
    and (public.is_estate_admin() or public.is_security_guard())
  );
create policy visitor_requests_resident_read on public.visitor_requests for select to authenticated
  using (
    exists (
      select 1 from public.household_memberships hm
      where hm.house_id = visitor_requests.house_id
        and hm.profile_id = public.current_profile_id()
        and hm.status = 'active'
    )
  );

-- Access sessions
create policy access_sessions_estate_read on public.access_sessions for select to authenticated
  using (
    estate_id = public.current_estate_id()
    and (public.is_estate_admin() or public.is_security_guard())
  );
create policy access_sessions_resident_read on public.access_sessions for select to authenticated
  using (
    (
      vehicle_id is not null
      and exists (
        select 1
        from public.vehicles v
        join public.household_memberships hm on hm.house_id = v.house_id
        where v.id = access_sessions.vehicle_id
          and hm.profile_id = public.current_profile_id()
          and hm.status = 'active'
      )
    )
    or (
      visitor_request_id is not null
      and exists (
        select 1
        from public.visitor_requests vr
        join public.household_memberships hm on hm.house_id = vr.house_id
        where vr.id = access_sessions.visitor_request_id
          and hm.profile_id = public.current_profile_id()
          and hm.status = 'active'
      )
    )
  );

-- Access events
create policy access_events_estate_read on public.access_events for select to authenticated
  using (
    estate_id = public.current_estate_id()
    and (public.is_estate_admin() or public.is_security_guard())
  );
create policy access_events_resident_read on public.access_events for select to authenticated
  using (
    session_id is not null
    and exists (
      select 1
      from public.access_sessions s
      left join public.vehicles v on v.id = s.vehicle_id
      left join public.visitor_requests vr on vr.id = s.visitor_request_id
      join public.household_memberships hm
        on hm.house_id = coalesce(v.house_id, vr.house_id)
      where s.id = access_events.session_id
        and hm.profile_id = public.current_profile_id()
        and hm.status = 'active'
    )
  );

-- Audit logs are read-only for estate administrators.
create policy audit_logs_admin_read on public.audit_logs for select to authenticated
  using (public.is_estate_admin() and estate_id = public.current_estate_id());
