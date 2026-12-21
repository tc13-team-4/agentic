-- Each approved need has a single handoff, pinned to one staffing revision.
-- Its two authors save independently. Absence means work has not started.
alter table doxa.recruiter_handoffs add unique(request_id,revision);
create table doxa.preparations (
  request_id uuid not null,
  revision integer not null,
  kind text not null check (kind in ('posting','rubric')),
  owner_id uuid not null references doxa.accounts(id),
  version integer not null check (version > 0),
  content jsonb not null,
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  event_id bigint unique not null references doxa.audit_events(id),
  primary key(request_id,kind),
  foreign key(request_id,revision) references doxa.recruiter_handoffs(request_id,revision)
);
revoke all on doxa.preparations from public, anon, authenticated;
create trigger submitted_preparation_immutable before update or delete on doxa.preparations
  for each row when (old.submitted_at is not null)
  execute function doxa.reject_staffing_revision_change();
create trigger preparation_history_immutable before truncate on doxa.preparations
  for each statement execute function doxa.reject_staffing_revision_change();
