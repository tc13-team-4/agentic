create schema doxa;
revoke all on schema doxa from public, anon, authenticated;

create type doxa.workspace_role as enum (
  'manager', 'hr', 'recruiter', 'coordinator', 'assessor', 'candidate'
);

create table doxa.departments (
  id bigint generated always as identity primary key,
  name text unique not null
);

create table doxa.accounts (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  role doxa.workspace_role not null,
  department_id bigint references doxa.departments(id),
  constraint manager_has_department check (role <> 'manager' or department_id is not null)
);

create table doxa.audit_events (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id uuid not null,
  actor_role doxa.workspace_role not null,
  action text not null,
  resource_type text not null,
  resource_id uuid not null,
  revision integer,
  reason text
);

revoke all on all tables in schema doxa from public, anon, authenticated;
