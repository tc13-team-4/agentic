-- Only what audit scoping needs. The campaign workflow extends this table.
create table doxa.campaigns (
  id uuid primary key default gen_random_uuid(),
  reference text unique not null,
  title text not null
);

-- Reading a campaign's log requires a grant. Its tracker, or the HR role alone,
-- is not enough. A null campaign covers events recorded before a campaign exists.
create table doxa.audit_access (
  id bigint generated always as identity primary key,
  account_id uuid not null references doxa.accounts(id) on delete cascade,
  campaign_id uuid references doxa.campaigns(id),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index audit_access_active on doxa.audit_access(account_id, campaign_id)
  nulls not distinct where revoked_at is null;
create index audit_access_campaign on doxa.audit_access(campaign_id);

create type doxa.audit_category as enum (
  'decision', 'change', 'version', 'confirmation', 'access', 'revocation'
);
-- not_created: the profile did not exist yet. not_recorded: the source lacks it.
create type doxa.audit_profile as enum (
  'versioned', 'not_created', 'not_applicable', 'not_recorded'
);

-- Imported history can lack an author. doxa-api always records one.
alter table doxa.audit_events
  alter column actor_id drop not null,
  alter column actor_role drop not null,
  add column actor_name text,
  add column campaign_id uuid references doxa.campaigns(id),
  add column category doxa.audit_category not null default 'change',
  add column resource_label text,
  add column profile doxa.audit_profile not null default 'not_recorded',
  add column profile_version integer,
  add column source_event_id bigint references doxa.audit_events(id),
  add constraint audit_actor_complete check ((actor_id is null) = (actor_role is null)),
  add constraint audit_profile_version check (
    (profile = 'versioned') = (profile_version is not null) and profile_version > 0
  ),
  -- Short, coded fields keep document text out of the log.
  add constraint audit_action_code check (action ~ '^[a-z_]+\.[a-z_]+$'),
  add constraint audit_resource_code check (resource_type ~ '^[a-z_]+$'),
  add constraint audit_label_length check (char_length(resource_label) <= 160),
  add constraint audit_reason_length check (char_length(reason) <= 2000);

create index audit_events_timeline on doxa.audit_events(campaign_id, occurred_at desc, id desc);
create index audit_events_resource on doxa.audit_events(resource_id);
create index audit_events_source on doxa.audit_events(source_event_id);

create function doxa.reject_audit_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'doxa.audit_events is append-only' using errcode = 'insufficient_privilege';
end;
$$;

-- doxa-api connects as the table owner, so revoking privileges would not bind it.
-- Statement level also rejects changes that match no rows. ALWAYS keeps the rule
-- active under session_replication_role = replica.
create trigger audit_events_append_only
  before update or delete or truncate on doxa.audit_events
  for each statement execute function doxa.reject_audit_change();
alter table doxa.audit_events enable always trigger audit_events_append_only;

revoke all on all tables in schema doxa from public, anon, authenticated;
revoke all on function doxa.reject_audit_change() from public, anon, authenticated;
