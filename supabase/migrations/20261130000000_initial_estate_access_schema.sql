create extension if not exists "pgcrypto";

create type public.app_role as enum ('estate_admin', 'security_guard', 'resident');
create type public.entity_status as enum ('active', 'inactive', 'suspended', 'revoked');

create table public.estates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  timezone text not null default 'Africa/Accra',
  status public.entity_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  estate_id uuid not null references public.estates(id) on delete restrict,
  role public.app_role not null,
  full_name text not null,
  phone text,
  email text,
  status public.entity_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.houses (
  id uuid primary key default gen_random_uuid(),
  estate_id uuid not null references public.estates(id) on delete restrict,
  house_number text not null,
  normalized_house_number text generated always as (
    upper(regexp_replace(trim(house_number), '[^a-zA-Z0-9]', '', 'g'))
  ) stored,
  status public.entity_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (estate_id, normalized_house_number)
);

create table public.household_memberships (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses(id) on delete restrict,
  profile_id uuid not null references public.profiles(id) on delete restrict,
  relationship text not null,
  is_primary_contact boolean not null default false,
  start_date date not null default current_date,
  end_date date,
  status public.entity_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint household_membership_dates_valid check (end_date is null or end_date >= start_date)
);

create unique index household_one_active_primary
  on public.household_memberships (house_id)
  where is_primary_contact and status = 'active';

create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  estate_id uuid not null references public.estates(id) on delete restrict,
  house_id uuid not null references public.houses(id) on delete restrict,
  registration_number text not null,
  normalized_registration_number text generated always as (
    upper(regexp_replace(trim(registration_number), '[^a-zA-Z0-9]', '', 'g'))
  ) stored,
  make text,
  model text,
  colour text,
  status public.entity_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (estate_id, normalized_registration_number),
  constraint vehicle_house_in_estate check (house_id is not null)
);

create table public.gates (
  id uuid primary key default gen_random_uuid(),
  estate_id uuid not null references public.estates(id) on delete restrict,
  name text not null,
  gate_type text not null default 'main',
  status public.entity_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (estate_id, name)
);

create table public.guards (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null unique references public.profiles(id) on delete restrict,
  estate_id uuid not null references public.estates(id) on delete restrict,
  employee_reference text,
  status public.entity_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.guard_shifts (
  id uuid primary key default gen_random_uuid(),
  guard_id uuid not null references public.guards(id) on delete restrict,
  gate_id uuid not null references public.gates(id) on delete restrict,
  estate_id uuid not null references public.estates(id) on delete restrict,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  status public.entity_status not null default 'active',
  created_at timestamptz not null default now(),
  constraint guard_shift_ended_after_started check (ended_at is null or ended_at >= started_at)
);

create table public.visitor_requests (
  id uuid primary key default gen_random_uuid(),
  estate_id uuid not null references public.estates(id) on delete restrict,
  house_id uuid not null references public.houses(id) on delete restrict,
  guard_id uuid not null references public.guards(id) on delete restrict,
  visitor_name text,
  visitor_phone text,
  vehicle_registration text not null,
  normalized_vehicle_registration text generated always as (
    upper(regexp_replace(trim(vehicle_registration), '[^a-zA-Z0-9]', '', 'g'))
  ) stored,
  vehicle_make text,
  vehicle_colour text,
  contact_profile_id uuid references public.profiles(id) on delete set null,
  contact_phone_snapshot text,
  status text not null default 'pending',
  decision_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint visitor_request_status check (status in ('pending', 'approved', 'rejected', 'no_answer', 'expired'))
);

create table public.access_sessions (
  id uuid primary key default gen_random_uuid(),
  estate_id uuid not null references public.estates(id) on delete restrict,
  gate_id uuid not null references public.gates(id) on delete restrict,
  vehicle_id uuid references public.vehicles(id) on delete restrict,
  visitor_request_id uuid references public.visitor_requests(id) on delete restrict,
  registration_snapshot text not null,
  normalized_registration_snapshot text generated always as (
    upper(regexp_replace(trim(registration_snapshot), '[^a-zA-Z0-9]', '', 'g'))
  ) stored,
  entry_at timestamptz,
  exit_at timestamptz,
  entry_guard_id uuid references public.guards(id) on delete restrict,
  exit_guard_id uuid references public.guards(id) on delete restrict,
  status text not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint access_session_source check (
    (vehicle_id is not null and visitor_request_id is null)
    or (vehicle_id is null and visitor_request_id is not null)
  ),
  constraint access_session_status check (status in ('active', 'inside', 'exited', 'cancelled')),
  constraint access_session_exit_after_entry check (exit_at is null or entry_at is null or exit_at >= entry_at)
);

create table public.access_events (
  id uuid primary key default gen_random_uuid(),
  estate_id uuid not null references public.estates(id) on delete restrict,
  session_id uuid references public.access_sessions(id) on delete restrict,
  gate_id uuid references public.gates(id) on delete restrict,
  actor_id uuid not null references public.profiles(id) on delete restrict,
  event_type text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint access_event_type check (event_type in (
    'RESIDENT_VEHICLE_IDENTIFIED', 'VISITOR_REQUEST_CREATED',
    'RESIDENT_APPROVED', 'RESIDENT_REJECTED', 'RESIDENT_NO_ANSWER',
    'VEHICLE_ENTERED', 'VEHICLE_EXITED', 'ACCESS_OVERRIDE',
    'VISITOR_REQUEST_EXPIRED'
  ))
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  estate_id uuid not null references public.estates(id) on delete restrict,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  old_values jsonb,
  new_values jsonb,
  created_at timestamptz not null default now()
);

create index houses_estate_status_idx on public.houses (estate_id, status);
create index vehicles_estate_normalized_idx on public.vehicles (estate_id, normalized_registration_number);
create index vehicles_house_idx on public.vehicles (house_id);
create index visitor_requests_estate_status_idx on public.visitor_requests (estate_id, status);
create index visitor_requests_house_created_idx on public.visitor_requests (house_id, created_at desc);
create index access_sessions_estate_status_idx on public.access_sessions (estate_id, status);
create index access_sessions_plate_idx on public.access_sessions (estate_id, normalized_registration_snapshot);
create index access_events_session_created_idx on public.access_events (session_id, created_at desc);
create index audit_logs_estate_created_idx on public.audit_logs (estate_id, created_at desc);

alter table public.estates enable row level security;
alter table public.profiles enable row level security;
alter table public.houses enable row level security;
alter table public.household_memberships enable row level security;
alter table public.vehicles enable row level security;
alter table public.gates enable row level security;
alter table public.guards enable row level security;
alter table public.guard_shifts enable row level security;
alter table public.visitor_requests enable row level security;
alter table public.access_sessions enable row level security;
alter table public.access_events enable row level security;
alter table public.audit_logs enable row level security;
