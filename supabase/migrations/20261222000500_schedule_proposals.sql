-- The one definition of when an assessor and a candidate are busy: every time an
-- open interview may still take place, so provisional bookings block a time too.
-- person is the candidate's account, or the application while none is known.
create view doxa.busy_times with (security_invoker = true) as
  select i.id as interview_id, i.assessor_id, coalesce(p.candidate_id, p.id) as person,
    t.starts_at, t.ends_at
  from doxa.interviews i
  join doxa.applications p on p.id = i.application_id
  join doxa.interview_times t on t.interview_id = i.id
  where i.status in ('proposed', 'confirmed');
revoke all on doxa.busy_times from public, anon, authenticated;
