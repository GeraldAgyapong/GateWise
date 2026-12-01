create or replace function public.record_visitor_decision(
  p_visitor_request_id uuid,
  p_gate_id uuid,
  p_decision text,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guard public.guards;
  v_request public.visitor_requests;
  v_primary_profile_id uuid;
begin
  v_guard := public.require_active_guard(p_gate_id);

  if p_decision not in ('approved', 'rejected', 'no_answer') then
    raise exception 'Invalid visitor decision';
  end if;

  select * into v_request
  from public.visitor_requests vr
  where vr.id = p_visitor_request_id
    and vr.estate_id = public.current_estate_id();

  if v_request.id is null then
    raise exception 'Visitor request not found';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'Visitor request is no longer pending';
  end if;

  select hm.profile_id into v_primary_profile_id
  from public.household_memberships hm
  where hm.house_id = v_request.house_id
    and hm.status = 'active'
    and hm.is_primary_contact = true
  limit 1;

  if v_primary_profile_id is null or v_primary_profile_id is distinct from v_request.contact_profile_id then
    raise exception 'Primary household contact changed since this request was created';
  end if;

  update public.visitor_requests
  set status = p_decision,
      decision_at = now(),
      expires_at = case when p_decision = 'approved' then now() + interval '24 hours' else null end,
      updated_at = now()
  where id = v_request.id;

  insert into public.access_events (
    estate_id, gate_id, actor_id, event_type, metadata
  ) values (
    public.current_estate_id(), p_gate_id, public.current_profile_id(),
    case p_decision
      when 'approved' then 'RESIDENT_APPROVED'
      when 'rejected' then 'RESIDENT_REJECTED'
      else 'RESIDENT_NO_ANSWER'
    end,
    jsonb_build_object(
      'visitorRequestId', v_request.id,
      'decision', p_decision,
      'notes', p_notes,
      'primaryContactProfileId', v_primary_profile_id
    )
  );

  insert into public.audit_logs (
    estate_id, actor_id, action, entity_type, entity_id, old_values, new_values
  ) values (
    public.current_estate_id(), public.current_profile_id(),
    'visitor.decision.recorded', 'visitor_request', v_request.id,
    jsonb_build_object('status', v_request.status),
    jsonb_build_object('status', p_decision, 'notes', p_notes)
  );

  return jsonb_build_object(
    'id', v_request.id,
    'status', p_decision,
    'decisionAt', now(),
    'expiresAt', case when p_decision = 'approved' then now() + interval '24 hours' else null end
  );
end;
$$;

revoke all on function public.record_visitor_decision(uuid,uuid,text,text) from public, anon;
grant execute on function public.record_visitor_decision(uuid,uuid,text,text) to authenticated;

create or replace function public.record_resident_entry(
  p_vehicle_id uuid,
  p_gate_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guard public.guards;
  v_vehicle public.vehicles;
  v_session_id uuid;
begin
  v_guard := public.require_active_guard(p_gate_id);

  select * into v_vehicle
  from public.vehicles v
  where v.id = p_vehicle_id
    and v.estate_id = public.current_estate_id()
    and v.status = 'active';
  if v_vehicle.id is null then
    raise exception 'Resident vehicle is not active';
  end if;

  if exists (
    select 1 from public.access_sessions s
    where s.estate_id = public.current_estate_id()
      and s.vehicle_id = v_vehicle.id
      and s.status = 'inside'
  ) then
    raise exception 'This resident vehicle is already recorded inside the estate';
  end if;

  insert into public.access_sessions (
    estate_id, gate_id, vehicle_id, visitor_request_id,
    registration_snapshot, entry_at, entry_guard_id, status
  ) values (
    public.current_estate_id(), p_gate_id, v_vehicle.id, null,
    v_vehicle.registration_number, now(), v_guard.id, 'inside'
  ) returning id into v_session_id;

  insert into public.access_events (
    estate_id, session_id, gate_id, actor_id, event_type, metadata
  ) values (
    public.current_estate_id(), v_session_id, p_gate_id, public.current_profile_id(),
    'VEHICLE_ENTERED', jsonb_build_object('vehicleId', v_vehicle.id, 'type', 'resident')
  );

  insert into public.audit_logs (
    estate_id, actor_id, action, entity_type, entity_id, new_values
  ) values (
    public.current_estate_id(), public.current_profile_id(),
    'access.entry.recorded', 'access_session', v_session_id,
    jsonb_build_object('vehicleId', v_vehicle.id, 'gateId', p_gate_id, 'type', 'resident')
  );

  return v_session_id;
end;
$$;

revoke all on function public.record_resident_entry(uuid,uuid) from public, anon;
grant execute on function public.record_resident_entry(uuid,uuid) to authenticated;

create or replace function public.record_visitor_entry(
  p_visitor_request_id uuid,
  p_gate_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guard public.guards;
  v_request public.visitor_requests;
  v_session_id uuid;
begin
  v_guard := public.require_active_guard(p_gate_id);

  select * into v_request
  from public.visitor_requests vr
  where vr.id = p_visitor_request_id
    and vr.estate_id = public.current_estate_id()
    and vr.status = 'approved';

  if v_request.id is null then
    raise exception 'Approved visitor request not found';
  end if;
  if v_request.expires_at is not null and v_request.expires_at < now() then
    update public.visitor_requests set status = 'expired', updated_at = now() where id = v_request.id;
    raise exception 'Visitor approval has expired';
  end if;

  if exists (
    select 1 from public.access_sessions s
    where s.visitor_request_id = v_request.id
      and s.status = 'inside'
  ) then
    raise exception 'This approved visitor is already recorded inside the estate';
  end if;

  insert into public.access_sessions (
    estate_id, gate_id, vehicle_id, visitor_request_id,
    registration_snapshot, entry_at, entry_guard_id, status
  ) values (
    public.current_estate_id(), p_gate_id, null, v_request.id,
    v_request.vehicle_registration, now(), v_guard.id, 'inside'
  ) returning id into v_session_id;

  insert into public.access_events (
    estate_id, session_id, gate_id, actor_id, event_type, metadata
  ) values (
    public.current_estate_id(), v_session_id, p_gate_id, public.current_profile_id(),
    'VEHICLE_ENTERED', jsonb_build_object('visitorRequestId', v_request.id, 'type', 'visitor')
  );

  insert into public.audit_logs (
    estate_id, actor_id, action, entity_type, entity_id, new_values
  ) values (
    public.current_estate_id(), public.current_profile_id(),
    'access.entry.recorded', 'access_session', v_session_id,
    jsonb_build_object('visitorRequestId', v_request.id, 'gateId', p_gate_id, 'type', 'visitor')
  );

  return v_session_id;
end;
$$;

revoke all on function public.record_visitor_entry(uuid,uuid) from public, anon;
grant execute on function public.record_visitor_entry(uuid,uuid) to authenticated;

create or replace function public.record_vehicle_exit(
  p_session_id uuid,
  p_gate_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_guard public.guards;
  v_session public.access_sessions;
begin
  v_guard := public.require_active_guard(p_gate_id);

  select * into v_session
  from public.access_sessions s
  where s.id = p_session_id
    and s.estate_id = public.current_estate_id()
    and s.status = 'inside';

  if v_session.id is null then
    raise exception 'Active access session not found';
  end if;

  update public.access_sessions
  set exit_at = now(),
      exit_guard_id = v_guard.id,
      status = 'exited',
      updated_at = now()
  where id = v_session.id;

  insert into public.access_events (
    estate_id, session_id, gate_id, actor_id, event_type, metadata
  ) values (
    public.current_estate_id(), v_session.id, p_gate_id, public.current_profile_id(),
    'VEHICLE_EXITED', jsonb_build_object('registration', v_session.registration_snapshot)
  );

  insert into public.audit_logs (
    estate_id, actor_id, action, entity_type, entity_id, old_values, new_values
  ) values (
    public.current_estate_id(), public.current_profile_id(),
    'access.exit.recorded', 'access_session', v_session.id,
    jsonb_build_object('status', v_session.status),
    jsonb_build_object('status', 'exited', 'gateId', p_gate_id)
  );

  return jsonb_build_object(
    'id', v_session.id,
    'status', 'exited',
    'exitAt', now()
  );
end;
$$;

revoke all on function public.record_vehicle_exit(uuid,uuid) from public, anon;
grant execute on function public.record_vehicle_exit(uuid,uuid) to authenticated;
