-- One interview per required skill of a forwarded application, each with one
-- assessor. The coordinator proposes it with offered slots, then confirms the
-- invitation once. Confirming grants the assessor time-limited access to that
-- application's documents through doxa.application_assignments.

-- What an assessor can evaluate. skill_key is the skill in NFC, lowercase,
-- with single spaces, as Axum computes it, so "French" covers " french ".
create table doxa.assessor_skills (
  account_id uuid not null references doxa.accounts(id),
  skill text not null check (char_length(btrim(skill)) between 1 and 80),
  skill_key text not null check (char_length(skill_key) between 1 and 80),
  primary key (account_id, skill_key)
);

-- Weekly hours in Algiers time, ISO weekday 1 (Monday) to 7.
create table doxa.assessor_availability (
  id bigint generated always as identity primary key,
  account_id uuid not null references doxa.accounts(id),
  weekday smallint not null check (weekday between 1 and 7),
  starts time not null,
  ends time not null,
  check (ends > starts)
);
create index assessor_availability_account on doxa.assessor_availability(account_id, weekday);

create table doxa.interviews (
  id uuid primary key,
  application_id uuid not null references doxa.applications(id),
  -- As written in the posting's essential skills.
  skill text not null check (char_length(skill) between 1 and 200),
  skill_key text not null check (char_length(skill_key) between 1 and 200),
  -- The campaign's approved version when it was planned. Its rubric applies.
  profile_version integer not null check (profile_version > 0),
  assessor_id uuid not null references doxa.accounts(id),
  duration_minutes integer not null check (duration_minutes between 15 and 240),
  format text not null check (format in ('in_person', 'video')),
  -- An address, or an https meeting link for a video interview.
  location text not null check (char_length(btrim(location)) between 1 and 500),
  preparation text check (char_length(preparation) between 1 and 2000),
  status text not null default 'proposed' check (status in ('proposed', 'confirmed')),
  proposed_by uuid not null references doxa.accounts(id),
  proposed_event_id bigint unique not null references doxa.audit_events(id),
  confirmed_by uuid references doxa.accounts(id),
  confirmed_event_id bigint unique references doxa.audit_events(id),
  assignment_id bigint unique references doxa.application_assignments(id),
  check (
    (status = 'confirmed') = (confirmed_event_id is not null)
    and (confirmed_event_id is null) = (confirmed_by is null)
    and (confirmed_event_id is null) = (assignment_id is null)
  )
);
-- One open interview per skill and application. Later statuses, such as a
-- cancellation, leave room for a new one.
create unique index interviews_one_per_skill on doxa.interviews(application_id, skill_key)
  where status in ('proposed', 'confirmed');
create index interviews_assessor on doxa.interviews(assessor_id);

-- Times offered to the candidate. They end duration_minutes after they start.
create table doxa.interview_slots (
  id bigint generated always as identity primary key,
  interview_id uuid not null references doxa.interviews(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  check (ends_at > starts_at),
  unique (interview_id, starts_at)
);

-- A proposal can be discarded. A confirmation is written once, and a confirmed
-- interview keeps its details and slots.
create function doxa.guard_interview_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and old.status = 'proposed' then
    return old;
  end if;
  if tg_op = 'UPDATE' and old.status = 'proposed' and new.status = 'confirmed'
    and (new.id, new.application_id, new.skill, new.skill_key, new.profile_version,
      new.assessor_id, new.duration_minutes, new.format, new.location, new.preparation,
      new.proposed_by, new.proposed_event_id) is not distinct from (old.id,
      old.application_id, old.skill, old.skill_key, old.profile_version, old.assessor_id,
      old.duration_minutes, old.format, old.location, old.preparation, old.proposed_by,
      old.proposed_event_id) then
    return new;
  end if;
  raise exception 'A confirmed interview cannot be changed here'
    using errcode = 'insufficient_privilege';
end
$$;
create trigger interviews_guarded before update or delete on doxa.interviews
  for each row execute function doxa.guard_interview_change();

-- Slots go with their proposal. A discarded proposal removes them by cascade,
-- when the interview row is already gone.
create function doxa.guard_interview_slot_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and not exists (
    select from doxa.interviews i where i.id = old.interview_id and i.status <> 'proposed'
  ) then
    return old;
  end if;
  if tg_op = 'INSERT' and exists (
    select from doxa.interviews i where i.id = new.interview_id and i.status = 'proposed'
  ) then
    return new;
  end if;
  raise exception 'The slots of a confirmed interview cannot be changed here'
    using errcode = 'insufficient_privilege';
end
$$;
create trigger interview_slots_guarded before insert or update or delete on doxa.interview_slots
  for each row execute function doxa.guard_interview_slot_change();
create function doxa.reject_interview_truncate() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Interviews cannot be truncated' using errcode = 'insufficient_privilege';
end
$$;
create trigger interviews_no_truncate before truncate on doxa.interviews
  for each statement execute function doxa.reject_interview_truncate();
create trigger interview_slots_no_truncate before truncate on doxa.interview_slots
  for each statement execute function doxa.reject_interview_truncate();

revoke all on doxa.assessor_skills, doxa.assessor_availability, doxa.interviews,
  doxa.interview_slots from public, anon, authenticated;
revoke all on function doxa.guard_interview_change(), doxa.guard_interview_slot_change(),
  doxa.reject_interview_truncate() from public, anon, authenticated;
