-- Human screening decisions and forwarding to evaluation.
-- An application keeps the version it was received under. Each decision
-- records the campaign's profile version at that moment, its screening version.

-- received -> deferred | shortlisted | rejected (any of them again later)
-- shortlisted -> forwarded, which ends screening.
alter table doxa.applications
  drop constraint applications_status_check,
  add constraint applications_status_check
    check (status in ('received', 'deferred', 'shortlisted', 'rejected', 'forwarded')),
  -- Increases with every decision and forward. Writers send the value they saw,
  -- so two recruiters cannot both decide on the same state.
  add column screening_version integer not null default 0 check (screening_version >= 0);

-- Append-only. The latest decision of an application is its screening status.
create table doxa.screening_decisions (
  id bigint generated always as identity primary key,
  application_id uuid not null references doxa.applications(id),
  -- The application's screening_version this decision produced.
  sequence integer not null check (sequence > 0),
  outcome text not null check (outcome in ('deferred', 'shortlisted', 'rejected')),
  -- Required to select or reject. A deferral may leave it empty.
  reason text check (char_length(btrim(reason)) between 1 and 2000),
  -- The campaign's current version when the decision was made.
  profile_version integer not null check (profile_version > 0),
  decided_by uuid not null references doxa.accounts(id),
  decided_at timestamptz not null default now(),
  event_id bigint unique not null references doxa.audit_events(id),
  unique (application_id, sequence),
  check (outcome = 'deferred' or reason is not null)
);

-- One forward per application. It points at the shortlisting it relied on and
-- never records a decision itself.
create table doxa.screening_forwards (
  application_id uuid primary key references doxa.applications(id),
  decision_id bigint not null unique references doxa.screening_decisions(id),
  forwarded_by uuid not null references doxa.accounts(id),
  forwarded_at timestamptz not null default now(),
  event_id bigint unique not null references doxa.audit_events(id)
);

create function doxa.reject_screening_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Screening records cannot be changed';
end
$$;
create trigger screening_decisions_immutable before update or delete or truncate
  on doxa.screening_decisions
  for each statement execute function doxa.reject_screening_change();
create trigger screening_forwards_immutable before update or delete or truncate
  on doxa.screening_forwards
  for each statement execute function doxa.reject_screening_change();

-- The database refuses a status change that skips the workflow.
create function doxa.check_application_status() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status is distinct from old.status and (
    new.status = 'received'
    or old.status = 'forwarded'
    or (new.status = 'forwarded' and old.status <> 'shortlisted')
  ) then
    raise exception 'An application cannot move from % to %', old.status, new.status;
  end if;
  return new;
end
$$;
create trigger applications_status_flow before update of status on doxa.applications
  for each row execute function doxa.check_application_status();

revoke all on doxa.screening_decisions, doxa.screening_forwards from public, anon, authenticated;
revoke all on function doxa.reject_screening_change(), doxa.check_application_status()
  from public, anon, authenticated;
