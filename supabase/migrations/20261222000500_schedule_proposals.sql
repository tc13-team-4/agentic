-- The one definition of when an assessor and a candidate are busy. Offered slots
-- count while the interview is proposed or confirmed, so provisional bookings
-- block a time as well. person is the candidate's account, or the application
-- while no account is known.
create view doxa.busy_times with (security_invoker = true) as
  select i.id as interview_id, i.assessor_id, coalesce(p.candidate_id, p.id) as person,
    t.starts_at, t.ends_at
  from doxa.interviews i
  join doxa.applications p on p.id = i.application_id
  join doxa.interview_slots t on t.interview_id = i.id
  where i.status in ('proposed', 'confirmed');
revoke all on doxa.busy_times from public, anon, authenticated;
