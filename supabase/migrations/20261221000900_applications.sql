-- Applications received by an active campaign, and their private documents.
-- See docs/adr/0002-private-application-documents.md.

-- Each file is stored once, under its SHA-256. Only Axum reads it, after
-- checking access on every request. Nothing serves these bytes directly.
create table doxa.document_files (
  sha256 text primary key check (sha256 ~ '^[0-9a-f]{64}$'),
  content bytea not null check (octet_length(content) <= 52428800)
);

alter table doxa.campaigns add unique (id, request_id);

-- An application keeps the profile version it was received under, whatever
-- version the campaign uses later. source_id is set for imported applications.
create table doxa.applications (
  id uuid primary key,
  campaign_id uuid not null,
  request_id uuid not null,
  profile_version integer not null,
  -- Only set from an explicit fixture. Imported CVs carry no identity.
  candidate_id uuid references doxa.accounts(id),
  source_id text check (source_id ~ '^CV-[0-9]{4,}$'),
  status text not null default 'received' check (status in ('received')),
  event_id bigint unique not null references doxa.audit_events(id),
  foreign key (campaign_id, request_id) references doxa.campaigns(id, request_id),
  foreign key (request_id, profile_version) references doxa.campaign_launches(request_id, revision),
  unique (campaign_id, source_id, profile_version)
);
create index applications_candidate on doxa.applications(candidate_id);

-- One document of one application. A document without a file, or whose text
-- could not be extracted, makes the application incomplete.
create table doxa.application_documents (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references doxa.applications(id),
  kind text not null check (kind in ('cv', 'supporting')),
  -- A generated name such as CV-0001.pdf, never the uploaded file name.
  name text not null check (name ~ '^[A-Za-z0-9-]{1,64}\.pdf$'),
  sha256 text references doxa.document_files(sha256),
  pages integer check (pages > 0),
  extraction text not null check (extraction in ('readable', 'no_text', 'unreadable', 'missing')),
  reason text not null check (reason ~ '^[a-z_]{1,40}$'),
  event_id bigint not null references doxa.audit_events(id),
  unique (application_id, kind, name),
  check ((extraction = 'missing') = (sha256 is null) or extraction = 'unreadable')
);

-- Time-limited access to one application's documents. Interview planning
-- (B18) will create these. Every document request checks the window again, so
-- a saved link stops working when the assignment ends or is revoked.
create table doxa.application_assignments (
  id bigint generated always as identity primary key,
  application_id uuid not null references doxa.applications(id),
  account_id uuid not null references doxa.accounts(id),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null,
  revoked_at timestamptz,
  check (ends_at > starts_at)
);
create index application_assignments_account on doxa.application_assignments(account_id, application_id);

create function doxa.reject_document_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Stored application documents cannot be changed';
end
$$;
create trigger document_files_immutable before update or delete or truncate on doxa.document_files
  for each statement execute function doxa.reject_document_change();
create trigger application_documents_immutable before update or delete or truncate
  on doxa.application_documents
  for each statement execute function doxa.reject_document_change();

revoke all on doxa.document_files, doxa.applications, doxa.application_documents,
  doxa.application_assignments from public, anon, authenticated;
revoke all on function doxa.reject_document_change() from public, anon, authenticated;
