-- Add a local development estate and gate after creating Supabase auth users and profiles.
-- This seed is safe to run repeatedly only if the estate name is unique.
insert into public.estates (name, address, timezone, status)
values ('Aburi Estate', 'Aburi, Ghana', 'Africa/Accra', 'active')
on conflict do nothing;

insert into public.gates (estate_id, name, gate_type, status)
select e.id, 'Main Entrance', 'main', 'active'
from public.estates e
where e.name = 'Aburi Estate'
on conflict (estate_id, name) do nothing;
