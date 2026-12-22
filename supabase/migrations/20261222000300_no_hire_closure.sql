-- Closing a campaign without finalists. HR and the request's manager approve
-- the same no-hire proposal version, then HR alone records the closure.
-- A campaign is closed once doxa.campaigns.closed_at is set. It never reopens.

alter table doxa.campaigns add column closed_at timestamptz;

-- Screening as it stands, one row per campaign. Closing without finalists
-- needs every application rejected: none unresolved and none forwarded.
-- A status added later counts against closure until this view knows it.
create view doxa.screening_summaries with (security_invoker = true) as
select c.id as campaign_id,
  count(p.id) as total,
  count(p.id) filter (where p.status = 'received') as received,
  count(p.id) filter (where p.status = 'deferred') as deferred,
  count(p.id) filter (where p.status = 'shortlisted') as shortlisted,
  count(p.id) filter (where p.status = 'rejected' and f.application_id is null) as rejected,
  count(p.id) filter (where p.status = 'forwarded' or f.application_id is not null) as forwarded,
  count(p.id) filter (
    where p.status in ('received', 'deferred', 'shortlisted') and f.application_id is null
  ) as unresolved,
  count(p.id) filter (where p.status <> 'rejected' or f.application_id is not null) = 0
    as closable
from doxa.campaigns c
left join doxa.applications p on p.campaign_id = c.id
left join doxa.screening_forwards f on f.application_id = p.id
group by c.id;

-- Each change is a new version. Approvals bind to one version, so a newer
-- version leaves earlier approvals behind: only the latest version counts.
create table doxa.no_hire_proposals (
  campaign_id uuid not null references doxa.campaigns(id),
  version integer not null check (version > 0),
  reason text not null check (char_length(btrim(reason)) between 1 and 2000),
  -- Vacancies of the request left unfilled when the proposal was made.
  vacancies integer not null check (vacancies > 0),
  proposed_by uuid not null references doxa.accounts(id),
  event_id bigint unique not null references doxa.audit_events(id),
  primary key (campaign_id, version)
);

-- One approval per role and version: HR and the request's manager.
create table doxa.no_hire_approvals (
  campaign_id uuid not null,
  version integer not null,
  role text not null check (role in ('hr', 'manager')),
  approved_by uuid not null references doxa.accounts(id),
  event_id bigint unique not null references doxa.audit_events(id),
  primary key (campaign_id, version, role),
  foreign key (campaign_id, version) references doxa.no_hire_proposals
);

-- The closure names the proposal version it applied. The foreign keys require
-- both approvals of that version. The API also checks it is the latest one.
create table doxa.campaign_closures (
  campaign_id uuid primary key references doxa.campaigns(id),
  version integer not null,
  closed_by uuid not null references doxa.accounts(id),
  event_id bigint unique not null references doxa.audit_events(id),
  hr text not null default 'hr' check (hr = 'hr'),
  manager text not null default 'manager' check (manager = 'manager'),
  foreign key (campaign_id, version) references doxa.no_hire_proposals,
  foreign key (campaign_id, version, hr) references doxa.no_hire_approvals,
  foreign key (campaign_id, version, manager) references doxa.no_hire_approvals
);

create function doxa.reject_closure_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Closure records cannot be changed';
end
$$;
create trigger no_hire_proposals_immutable before update or delete or truncate
  on doxa.no_hire_proposals for each statement execute function doxa.reject_closure_change();
create trigger no_hire_approvals_immutable before update or delete or truncate
  on doxa.no_hire_approvals for each statement execute function doxa.reject_closure_change();
create trigger campaign_closures_immutable before update or delete or truncate
  on doxa.campaign_closures for each statement execute function doxa.reject_closure_change();

-- closed_at is written once.
create function doxa.keep_campaign_closed() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.closed_at is not null and new.closed_at is distinct from old.closed_at then
    raise exception 'A closed campaign cannot reopen';
  end if;
  return new;
end
$$;
create trigger campaigns_stay_closed before update of closed_at on doxa.campaigns
  for each row execute function doxa.keep_campaign_closed();

-- A closed campaign takes no new or changed application. The shared lock
-- waits for a closure in progress, then sees its result.
create function doxa.reject_closed_application() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform from doxa.campaigns where id = new.campaign_id and closed_at is not null for share;
  if found then
    raise exception 'Campaign % is closed', new.campaign_id;
  end if;
  return new;
end
$$;
create trigger applications_campaign_open before insert or update on doxa.applications
  for each row execute function doxa.reject_closed_application();

-- A closed campaign is never shown as active again.
create or replace view doxa.launch_progress with (security_invoker = true) as
select k.request_id, k.revision,
  case
    when c.closed_at is not null then 'closed'
    when d.decision is null then 'review'
    when exists (
      select from doxa.preparations p
      where p.request_id = k.request_id and p.submitted_at is null
    ) then case d.decision when 'returned' then 'returned' else 'revising' end
    when l.request_id is not null then 'active'
    else 'approved'
  end as stage,
  coalesce(c.closed_at, le.occurred_at, de.occurred_at, k.submitted_at) as changed_at,
  c.id as campaign_id, c.reference as campaign_reference, c.profile_version as campaign_version
from doxa.launch_packages k
left join doxa.launch_reviews d on (d.request_id, d.revision) = (k.request_id, k.revision)
left join doxa.audit_events de on de.id = d.event_id
left join doxa.campaign_launches l on (l.request_id, l.revision) = (k.request_id, k.revision)
left join doxa.audit_events le on le.id = l.event_id
left join doxa.campaigns c on c.request_id = k.request_id
where not exists (
  select from doxa.launch_packages newer
  where newer.request_id = k.request_id and newer.revision > k.revision
);

revoke all on doxa.screening_summaries, doxa.no_hire_proposals, doxa.no_hire_approvals,
  doxa.campaign_closures, doxa.launch_progress from public, anon, authenticated;
revoke all on function doxa.reject_closure_change(), doxa.keep_campaign_closed(),
  doxa.reject_closed_application() from public, anon, authenticated;
