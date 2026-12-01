do $$
declare
  v_estate_id uuid;
begin
  select id
  into v_estate_id
  from public.estates
  where name = 'Aburi Estate'
  order by created_at, id
  limit 1;

  if v_estate_id is null then
    insert into public.estates (name, address, timezone, status)
    values ('Aburi Estate', 'Aburi, Ghana', 'Africa/Accra', 'active')
    returning id into v_estate_id;
  end if;

  insert into public.gates (estate_id, name, gate_type, status)
  values (v_estate_id, 'Main Entrance', 'main', 'active')
  on conflict (estate_id, name) do nothing;

  insert into public.profiles (
    clerk_user_id,
    estate_id,
    role,
    full_name,
    email,
    status
  )
  values (
    'user_3Mrxlo4jkwl0mapWBp24eZ7kbQV',
    v_estate_id,
    'estate_admin',
    'Gerald Agyapong',
    'geraldagyapong2018@gmail.com',
    'active'
  )
  on conflict (clerk_user_id) where clerk_user_id is not null
  do update set
    estate_id = excluded.estate_id,
    role = excluded.role,
    full_name = excluded.full_name,
    email = excluded.email,
    status = excluded.status,
    updated_at = now();
end;
$$;
