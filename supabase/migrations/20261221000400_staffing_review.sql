-- The approved request itself is the queue item. Its immutable receipt pins
-- the exact revision for preparation and the originating human decision.
create table doxa.recruiter_handoffs (
  request_id uuid primary key,
  revision integer not null,
  event_id bigint unique not null references doxa.audit_events(id),
  foreign key(request_id, revision) references doxa.staffing_request_revisions
);
revoke all on doxa.recruiter_handoffs from public, anon, authenticated;

create table doxa.staffing_reviews (
  request_id uuid not null,
  revision integer not null,
  event_id bigint unique not null references doxa.audit_events(id),
  primary key(request_id,revision),
  foreign key(request_id,revision) references doxa.staffing_request_revisions
);
revoke all on doxa.staffing_reviews from public, anon, authenticated;
create trigger staffing_reviews_immutable before update or delete or truncate on doxa.staffing_reviews
  for each statement execute function doxa.reject_staffing_revision_change();

alter table doxa.staffing_requests
  drop constraint staffing_requests_status_check,
  add constraint staffing_requests_status_check check(status in ('draft','submitted','clarification','approved','denied')),
  add column reply text check(reply is null or (status='clarification' and length(reply)<=2000));
alter table doxa.staffing_reviews add column field text;
create unique index staffing_reply_source on doxa.audit_events(source_event_id)
  where action='staffing_request.replied';
