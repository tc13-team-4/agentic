-- A recruiter asks the manager of the request one question about one
-- application. The manager can open that application's documents only while
-- the question waits for a reply. Rows are never deleted, and the reply is
-- written once.
create table doxa.application_inquiries (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references doxa.applications(id),
  recruiter_id uuid not null references doxa.accounts(id),
  manager_id uuid not null references doxa.accounts(id),
  question text not null check (char_length(question) between 1 and 1000),
  asked_event_id bigint unique not null references doxa.audit_events(id),
  reply text check (char_length(reply) between 1 and 2000),
  reply_event_id bigint unique references doxa.audit_events(id),
  check ((reply is null) = (reply_event_id is null))
);
-- One open question per application at a time.
create unique index application_inquiries_open on doxa.application_inquiries(application_id)
  where reply_event_id is null;
create index application_inquiries_manager on doxa.application_inquiries(manager_id)
  where reply_event_id is null;

create function doxa.guard_inquiry_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.reply_event_id is null and new.reply_event_id is not null
    and (new.id, new.application_id, new.recruiter_id, new.manager_id, new.question,
      new.asked_event_id) is not distinct from (old.id, old.application_id, old.recruiter_id,
      old.manager_id, old.question, old.asked_event_id) then
    return new;
  end if;
  raise exception 'Inquiries are append-only' using errcode = 'insufficient_privilege';
end
$$;
create trigger application_inquiries_append_only before update or delete
  on doxa.application_inquiries for each row execute function doxa.guard_inquiry_change();
create trigger application_inquiries_no_truncate before truncate on doxa.application_inquiries
  for each statement execute function doxa.guard_inquiry_change();
alter table doxa.application_inquiries enable always trigger application_inquiries_append_only;
alter table doxa.application_inquiries enable always trigger application_inquiries_no_truncate;

revoke all on doxa.application_inquiries from public, anon, authenticated;
revoke all on function doxa.guard_inquiry_change() from public, anon, authenticated;
