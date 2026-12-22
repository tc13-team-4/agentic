-- The time a candidate confirmed for one interview, and their requests for
-- another. An interview keeps every appointment it had and has one active at
-- most. Offered times stay in doxa.interview_slots: a withdrawn one can no
-- longer be chosen.

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

alter table doxa.interview_slots add column withdrawn_at timestamptz;
-- A withdrawn time can be offered again.
alter table doxa.interview_slots drop constraint interview_slots_interview_id_starts_at_key;
create unique index interview_slots_offered on doxa.interview_slots(interview_id, starts_at)
  where withdrawn_at is null;
create index interview_slots_interview on doxa.interview_slots(interview_id);

-- As before, and a confirmed interview takes new offers. An offer is never
-- edited, only withdrawn once.
create or replace function doxa.guard_interview_slot_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and not exists (
    select from doxa.interviews i where i.id = old.interview_id and i.status <> 'proposed'
  ) then
    return old;
  end if;
  if tg_op = 'INSERT' and exists (
    select from doxa.interviews i
    where i.id = new.interview_id and i.status in ('proposed', 'confirmed')
  ) then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.withdrawn_at is null and new.withdrawn_at is not null
    and (new.id, new.interview_id, new.starts_at, new.ends_at)
      is not distinct from (old.id, old.interview_id, old.starts_at, old.ends_at) then
    return new;
  end if;
  raise exception 'The slots of a confirmed interview cannot be changed here'
    using errcode = 'insufficient_privilege';
end
$$;

create table doxa.appointments (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid not null references doxa.interviews(id),
  application_id uuid not null references doxa.applications(id),
  assessor_id uuid not null references doxa.accounts(id),
  -- Missing for an application without a known candidate account.
  candidate_id uuid references doxa.accounts(id),
  -- Who must not be double-booked: the candidate across all their
  -- applications, or the application when the candidate is unknown.
  attendee_id uuid not null generated always as (coalesce(candidate_id, application_id)) stored,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'active' check (status in ('active', 'superseded', 'canceled')),
  set_by uuid not null references doxa.accounts(id),
  event_id bigint unique not null references doxa.audit_events(id),
  -- The event that superseded or canceled it.
  ended_event_id bigint references doxa.audit_events(id),
  check (ends_at > starts_at),
  check ((status = 'active') = (ended_event_id is null)),
  constraint appointments_assessor_free exclude using gist (
    assessor_id extensions.gist_uuid_ops with =, tstzrange(starts_at, ends_at) with &&
  ) where (status = 'active'),
  constraint appointments_attendee_free exclude using gist (
    attendee_id extensions.gist_uuid_ops with =, tstzrange(starts_at, ends_at) with &&
  ) where (status = 'active')
);
create unique index appointments_one_active on doxa.appointments(interview_id)
  where status = 'active';
create index appointments_interview on doxa.appointments(interview_id);

-- An appointment starts active on a confirmed interview, for that interview's
-- people. It then ends once and stays as history.
create function doxa.guard_appointment_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.status = 'active' and exists (
    select from doxa.interviews i join doxa.applications p on p.id = i.application_id
    where i.id = new.interview_id and i.status = 'confirmed'
      and i.assessor_id = new.assessor_id and i.application_id = new.application_id
      and p.candidate_id is not distinct from new.candidate_id
  ) then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'active' and new.status <> 'active'
    and (new.id, new.interview_id, new.application_id, new.assessor_id, new.candidate_id,
      new.starts_at, new.ends_at, new.set_by, new.event_id) is not distinct from (old.id,
      old.interview_id, old.application_id, old.assessor_id, old.candidate_id,
      old.starts_at, old.ends_at, old.set_by, old.event_id) then
    return new;
  end if;
  raise exception 'Appointments are history and cannot be changed'
    using errcode = 'insufficient_privilege';
end
$$;
create trigger appointments_guarded before insert or update or delete on doxa.appointments
  for each row execute function doxa.guard_appointment_change();
create trigger appointments_no_truncate before truncate on doxa.appointments
  for each statement execute function doxa.guard_appointment_change();

-- The candidate's message asking for another time, open until new times are
-- offered or the candidate confirms one.
create table doxa.appointment_requests (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid not null references doxa.interviews(id),
  message text not null check (char_length(btrim(message)) between 1 and 500),
  requested_by uuid not null references doxa.accounts(id),
  event_id bigint unique not null references doxa.audit_events(id),
  resolved_event_id bigint references doxa.audit_events(id)
);
create unique index appointment_requests_open on doxa.appointment_requests(interview_id)
  where resolved_event_id is null;

create function doxa.guard_appointment_request_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.resolved_event_id is null and new.resolved_event_id is not null
    and (new.id, new.interview_id, new.message, new.requested_by, new.event_id)
      is not distinct from (old.id, old.interview_id, old.message, old.requested_by,
      old.event_id) then
    return new;
  end if;
  raise exception 'Requests for another time are append-only'
    using errcode = 'insufficient_privilege';
end
$$;
create trigger appointment_requests_guarded before update or delete on doxa.appointment_requests
  for each row execute function doxa.guard_appointment_request_change();
create trigger appointment_requests_no_truncate before truncate on doxa.appointment_requests
  for each statement execute function doxa.guard_appointment_request_change();

-- The times an interview may still take place: its active appointment and any
-- offers that can be chosen instead.
create view doxa.interview_times with (security_invoker = true) as
select interview_id, starts_at, ends_at from doxa.appointments where status = 'active'
union
select interview_id, starts_at, ends_at from doxa.interview_slots where withdrawn_at is null;

revoke all on doxa.appointments, doxa.appointment_requests, doxa.interview_times
  from public, anon, authenticated;
revoke all on function doxa.guard_appointment_change(), doxa.guard_appointment_request_change()
  from public, anon, authenticated;
