create table doxa.staffing_requests (
  id uuid primary key,
  manager_id uuid not null references doxa.accounts(id),
  status text not null default 'draft' check (status in ('draft', 'submitted')),
  -- Incremented on each save so a stale tab cannot overwrite newer work.
  version integer not null default 1 check (version > 0),
  draft jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index staffing_requests_manager_idx
  on doxa.staffing_requests (manager_id, updated_at desc);

create table doxa.staffing_request_revisions (
  request_id uuid not null references doxa.staffing_requests(id),
  revision integer not null check (revision > 0),
  content jsonb not null,
  submitted_by uuid not null references doxa.accounts(id),
  submitted_at timestamptz not null default now(),
  primary key (request_id, revision)
);
create index staffing_request_revisions_submitted_by_idx
  on doxa.staffing_request_revisions (submitted_by);

create function doxa.reject_staffing_revision_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Submitted staffing revisions cannot be changed';
end
$$;
create trigger staffing_request_revisions_immutable
  before update or delete or truncate on doxa.staffing_request_revisions
  for each statement execute function doxa.reject_staffing_revision_change();

revoke all on doxa.staffing_requests, doxa.staffing_request_revisions
  from public, anon, authenticated;
revoke all on function doxa.reject_staffing_revision_change()
  from public, anon, authenticated;
