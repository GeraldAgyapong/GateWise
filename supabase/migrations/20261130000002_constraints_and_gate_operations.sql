-- Keep estate relationships consistent even for trusted and direct database clients.
create or replace function public.validate_house_membership_estate()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1
    from public.houses h
    join public.profiles p on p.id = new.profile_id
    where h.id = new.house_id
      and h.estate_id = p.estate_id
  ) then
    raise exception 'House and profile must belong to the same estate';
  end if;
  return new;
end;
$$;

create trigger validate_house_membership_estate_trigger
before insert or update of house_id, profile_id on public.household_memberships
for each row execute function public.validate_house_membership_estate();

create or replace function public.validate_guard_relationship()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = new.profile_id
      and p.estate_id = new.estate_id
      and p.role = 'security_guard'
  ) then
    raise exception 'Guard profile and estate are invalid';
  end if;
  return new;
end;
$$;

create trigger validate_guard_relationship_trigger
before insert or update of profile_id, estate_id on public.guards
for each row execute function public.validate_guard_relationship();

create or replace function public.validate_vehicle_estate()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.houses h
    where h.id = new.house_id and h.estate_id = new.estate_id
  ) then
    raise exception 'Vehicle, house and estate do not match';
  end if;
  return new;
end;
$$;

create trigger validate_vehicle_estate_trigger
before insert or update of house_id, estate_id on public.vehicles
for each row execute function public.validate_vehicle_estate();

create or replace function public.validate_visitor_request_estate()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.houses h
    where h.id = new.house_id and h.estate_id = new.estate_id
  ) then
    raise exception 'Visitor house and estate do not match';
  end if;
  if not exists (
    select 1 from public.guards g
    where g.id = new.guard_id
      and g.estate_id = new.estate_id
      and g.status = 'active'
  ) then
    raise exception 'Visitor guard and estate do not match';
  end if;
  return new;
end;
$$;

create trigger validate_visitor_request_estate_trigger
before insert or update of house_id, guard_id, estate_id on public.visitor_requests
for each row execute function public.validate_visitor_request_estate();

create or replace function public.validate_access_session_estate()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.gates g
    where g.id = new.gate_id and g.estate_id = new.estate_id
  ) then
    raise exception 'Gate and estate do not match';
  end if;
  if new.vehicle_id is not null and not exists (
    select 1 from public.vehicles v
    where v.id = new.vehicle_id
      and v.estate_id = new.estate_id
      and v.status = 'active'
  ) then
    raise exception 'Resident vehicle is missing or not active';
  end if;
  if new.visitor_request_id is not null and not exists (
    select 1 from public.visitor_requests vr
    where vr.id = new.visitor_request_id
      and vr.estate_id = new.estate_id
      and vr.status = 'approved'
  ) then
    raise exception 'Visitor request is missing or not approved';
  end if;
  return new;
end;
$$;

create trigger validate_access_session_estate_trigger
before insert or update of gate_id, vehicle_id, visitor_request_id, estate_id on public.access_sessions
for each row execute function public.validate_access_session_estate();

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger estates_updated_at before update on public.estates
for each row execute function public.set_updated_at();
create trigger profiles_updated_at before update on public.profiles
for each row execute function public.set_updated_at();
create trigger houses_updated_at before update on public.houses
for each row execute function public.set_updated_at();
create trigger household_memberships_updated_at before update on public.household_memberships
for each row execute function public.set_updated_at();
create trigger vehicles_updated_at before update on public.vehicles
for each row execute function public.set_updated_at();
create trigger gates_updated_at before update on public.gates
for each row execute function public.set_updated_at();
create trigger guards_updated_at before update on public.guards
for each row execute function public.set_updated_at();
create trigger visitor_requests_updated_at before update on public.visitor_requests
for each row execute function public.set_updated_at();
create trigger access_sessions_updated_at before update on public.access_sessions
for each row execute function public.set_updated_at();

revoke update, delete on public.audit_logs from authenticated, anon;
revoke insert on public.access_events from authenticated, anon;
revoke insert, update, delete on public.visitor_requests from authenticated, anon;
revoke insert, update, delete on public.access_sessions from authenticated, anon;

create or replace function public.require_active_guard(p_gate_id uuid default null)
returns public.guards
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guard public.guards;
begin
  if not public.is_security_guard() then
    raise exception 'Only active security guards can perform gate operations';
  end if;

  select g.* into v_guard
  from public.guards g
  where g.profile_id = public.current_profile_id()
    and g.estate_id = public.current_estate_id()
    and g.status = 'active';

  if v_guard.id is null then
    raise exception 'No active guard account is assigned to this estate';
  end if;

  if p_gate_id is not null and not exists (
    select 1 from public.gates gate
    where gate.id = p_gate_id
      and gate.estate_id = v_guard.estate_id
      and gate.status = 'active'
  ) then
    raise exception 'Gate is invalid or inactive';
  end if;

  return v_guard;
end;
$$;

revoke all on function public.require_active_guard(uuid) from public, anon;
grant execute on function public.require_active_guard(uuid) to authenticated;

create or replace function public.search_resident_vehicle(p_registration text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_vehicle public.vehicles;
  v_house public.houses;
  v_primary public.profiles;
  v_normalized text;
begin
  perform public.require_active_guard();

  v_normalized := upper(regexp_replace(trim(coalesce(p_registration, '')), '[^a-zA-Z0-9]', '', 'g'));
  if v_normalized = '' then
    return jsonb_build_object('match', false, 'reason', 'EMPTY_REGISTRATION');
  end if;

  select v.* into v_vehicle
  from public.vehicles v
  where v.estate_id = public.current_estate_id()
    and v.normalized_registration_number = v_normalized;

  if v_vehicle.id is null then
    return jsonb_build_object('match', false, 'reason', 'NOT_FOUND');
  end if;

  select h.* into v_house
  from public.houses h
  where h.id = v_vehicle.house_id;

  select p.* into v_primary
  from public.household_memberships hm
  join public.profiles p on p.id = hm.profile_id
  where hm.house_id = v_house.id
    and hm.status = 'active'
    and hm.is_primary_contact = true
  limit 1;

  insert into public.access_events (estate_id, gate_id, actor_id, event_type, metadata)
  values (
    public.current_estate_id(),
    null,
    public.current_profile_id(),
    'RESIDENT_VEHICLE_IDENTIFIED',
    jsonb_build_object('vehicleId', v_vehicle.id, 'registration', v_normalized)
  );

  return jsonb_build_object(
    'match', true,
    'vehicle', jsonb_build_object(
      'id', v_vehicle.id,
      'registrationNumber', v_vehicle.registration_number,
      'make', v_vehicle.make,
      'model', v_vehicle.model,
      'colour', v_vehicle.colour,
      'status', v_vehicle.status
    ),
    'household', jsonb_build_object(
      'houseId', v_house.id,
      'houseNumber', v_house.house_number,
      'primaryContact', v_primary.full_name,
      'primaryContactPhone', v_primary.phone
    ),
    'accessDecision', case when v_vehicle.status = 'active' then 'resident_vehicle' else 'ineligible' end
  );
end;
$$;

revoke all on function public.search_resident_vehicle(text) from public, anon;
grant execute on function public.search_resident_vehicle(text) to authenticated;

create or replace function public.create_visitor_request(
  p_house_id uuid,
  p_gate_id uuid,
  p_visitor_name text default null,
  p_visitor_phone text default null,
  p_vehicle_registration text default null,
  p_vehicle_make text default null,
  p_vehicle_colour text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guard public.guards;
  v_house public.houses;
  v_primary public.profiles;
  v_request_id uuid;
begin
  v_guard := public.require_active_guard(p_gate_id);

  select h.* into v_house
  from public.houses h
  where h.id = p_house_id
    and h.estate_id = public.current_estate_id()
    and h.status = 'active';
  if v_house.id is null then
    raise exception 'Destination house is invalid or inactive';
  end if;

  select p.* into v_primary
  from public.household_memberships hm
  join public.profiles p on p.id = hm.profile_id
  where hm.house_id = v_house.id
    and hm.status = 'active'
    and hm.is_primary_contact = true
  limit 1;

  if v_primary.id is null or coalesce(trim(v_primary.phone), '') = '' then
    raise exception 'Destination house has no primary contact telephone';
  end if;

  if coalesce(trim(p_vehicle_registration), '') = '' then
    raise exception 'Vehicle registration is required';
  end if;

  insert into public.visitor_requests (
    estate_id, house_id, guard_id, visitor_name, visitor_phone,
    vehicle_registration, vehicle_make, vehicle_colour,
    contact_profile_id, contact_phone_snapshot, status
  ) values (
    public.current_estate_id(), v_house.id, v_guard.id, p_visitor_name, p_visitor_phone,
    trim(p_vehicle_registration), p_vehicle_make, p_vehicle_colour,
    v_primary.id, v_primary.phone, 'pending'
  ) returning id into v_request_id;

  insert into public.access_events (
    estate_id, session_id, gate_id, actor_id, event_type, metadata
  ) values (
    public.current_estate_id(), null, p_gate_id, public.current_profile_id(),
    'VISITOR_REQUEST_CREATED',
    jsonb_build_object(
      'visitorRequestId', v_request_id,
      'houseId', v_house.id,
      'houseNumber', v_house.house_number,
      'contactProfileId', v_primary.id,
      'contactPhoneSnapshot', v_primary.phone
    )
  );

  return v_request_id;
end;
$$;

revoke all on function public.create_visitor_request(uuid,uuid,text,text,text,text,text) from public, anon;
grant execute on function public.create_visitor_request(uuid,uuid,text,text,text,text,text) to authenticated;
