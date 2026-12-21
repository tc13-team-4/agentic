-- One immutable version covers the posting, sourcing strategy and rubric that
-- HR reviews together. Working copies stay in doxa.preparations.
create table doxa.launch_packages (
  request_id uuid not null references doxa.recruiter_handoffs(request_id),
  revision integer not null check (revision > 0),
  posting jsonb not null,
  posting_by uuid not null references doxa.accounts(id),
  posting_submitted_at timestamptz not null,
  rubric jsonb not null,
  rubric_by uuid not null references doxa.accounts(id),
  rubric_submitted_at timestamptz not null,
  submitted_at timestamptz not null default now(),
  event_id bigint unique not null references doxa.audit_events(id),
  primary key (request_id, revision)
);

-- One decision per version. Its author, time and reason are in the audit event.
create table doxa.launch_reviews (
  request_id uuid not null,
  revision integer not null,
  decision text not null check (decision in ('approved', 'returned')),
  -- The working copies reopened by a return.
  parts text[] not null default '{}' check (parts <@ array['posting', 'rubric']),
  event_id bigint unique not null references doxa.audit_events(id),
  primary key (request_id, revision),
  unique (request_id, revision, decision),
  foreign key (request_id, revision) references doxa.launch_packages,
  check ((decision = 'returned') = (cardinality(parts) > 0))
);

-- An author reopened their part of a decided version, giving a reason.
create table doxa.launch_revisions (
  request_id uuid not null,
  revision integer not null,
  kind text not null check (kind in ('posting', 'rubric')),
  event_id bigint unique not null references doxa.audit_events(id),
  primary key (request_id, revision, kind),
  foreign key (request_id, revision) references doxa.launch_reviews
);

-- The foreign key lets only an approved version reach a campaign.
create table doxa.campaign_launches (
  request_id uuid not null,
  revision integer not null,
  decision text not null default 'approved' check (decision = 'approved'),
  channels text[] not null check (cardinality(channels) > 0),
  event_id bigint unique not null references doxa.audit_events(id),
  primary key (request_id, revision),
  foreign key (request_id, revision, decision)
    references doxa.launch_reviews(request_id, revision, decision)
);

-- A campaign is active once profile_version is set. It names the approved
-- version now in use. Seeded history has neither column.
alter table doxa.campaigns
  add column request_id uuid unique references doxa.recruiter_handoffs(request_id),
  add column profile_version integer,
  add constraint campaign_profile_source check (profile_version is null or request_id is not null),
  add foreign key (request_id, profile_version)
    references doxa.campaign_launches(request_id, revision);
create sequence doxa.campaign_number;

create trigger launch_packages_immutable before update or delete or truncate on doxa.launch_packages
  for each statement execute function doxa.reject_staffing_revision_change();
create trigger launch_reviews_immutable before update or delete or truncate on doxa.launch_reviews
  for each statement execute function doxa.reject_staffing_revision_change();
create trigger launch_revisions_immutable before update or delete or truncate on doxa.launch_revisions
  for each statement execute function doxa.reject_staffing_revision_change();
create trigger campaign_launches_immutable before update or delete or truncate on doxa.campaign_launches
  for each statement execute function doxa.reject_staffing_revision_change();

-- The version keeps what was submitted, so its working copy can reopen. A
-- submitted copy still cannot change content or be deleted.
drop trigger submitted_preparation_immutable on doxa.preparations;
create trigger submitted_preparation_immutable before update on doxa.preparations
  for each row when (
    old.submitted_at is not null
    and (new.submitted_at is not null or new.content is distinct from old.content)
  )
  execute function doxa.reject_staffing_revision_change();
create trigger submitted_preparation_kept before delete on doxa.preparations
  for each row when (old.submitted_at is not null)
  execute function doxa.reject_staffing_revision_change();

-- Work completed before this migration is waiting for its first launch review.
insert into doxa.launch_packages(request_id, revision, posting, posting_by, posting_submitted_at,
  rubric, rubric_by, rubric_submitted_at, submitted_at, event_id)
select p.request_id, 1, p.content, p.owner_id, p.submitted_at, g.content, g.owner_id,
  g.submitted_at, greatest(p.submitted_at, g.submitted_at), greatest(p.event_id, g.event_id)
from doxa.preparations p
join doxa.preparations g on g.request_id = p.request_id and g.kind = 'rubric'
where p.kind = 'posting' and p.submitted_at is not null and g.submitted_at is not null;

-- Where the latest version stands. No row means no version was submitted yet.
create view doxa.launch_progress with (security_invoker = true) as
select k.request_id, k.revision,
  case
    when d.decision is null then 'review'
    when exists (
      select from doxa.preparations p
      where p.request_id = k.request_id and p.submitted_at is null
    ) then case d.decision when 'returned' then 'returned' else 'revising' end
    when l.request_id is not null then 'active'
    else 'approved'
  end as stage,
  coalesce(le.occurred_at, de.occurred_at, k.submitted_at) as changed_at,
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

revoke all on doxa.launch_packages, doxa.launch_reviews, doxa.launch_revisions,
  doxa.campaign_launches, doxa.launch_progress from public, anon, authenticated;
revoke all on sequence doxa.campaign_number from public, anon, authenticated;
