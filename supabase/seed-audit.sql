-- Synthetic history for the demo accounts, run by pnpm seed. Negative IDs never
-- meet the identity sequence, so repeating the seed adds nothing.
insert into doxa.campaigns(id, reference, title) values
  ('0a0d1700-0000-4000-8000-000000000001', 'DA-2026-06', 'Data Analyst'),
  ('0a0d1700-0000-4000-8000-000000000002', 'FC-2026-07', 'Finance Controller')
on conflict do nothing;

-- Samira reads the Data Analyst log and pre-campaign events, not Finance Controller.
-- A grant revoked later stays revoked when the seed runs again.
insert into doxa.audit_access(account_id, campaign_id)
select a.id, scope.campaign_id
from doxa.accounts a
join auth.users u on u.id = a.id and u.email = 'hr@demo.doxa.test'
cross join (values ('0a0d1700-0000-4000-8000-000000000001'::uuid), (null)) scope(campaign_id)
where not exists (
  select from doxa.audit_access g
  where g.account_id = a.id and g.campaign_id is not distinct from scope.campaign_id
);

insert into doxa.audit_events(
  id, occurred_at, actor_id, actor_name, actor_role, campaign_id, category, action,
  resource_type, resource_id, resource_label, revision, profile, profile_version,
  reason, source_event_id
) overriding system value
select e.id, e.at::timestamptz, a.id, a.display_name, a.role,
  ('0a0d1700-0000-4000-8000-00000000000' || e.campaign)::uuid,
  e.category::doxa.audit_category, e.action, e.type,
  ('0a0d1700-0000-4000-8000-0000000001' || e.record)::uuid, e.label, e.revision,
  e.profile::doxa.audit_profile, e.version, e.reason, e.source
from (values
  (-1, '2026-05-11 09:12+01', 'manager', 1, 'change', 'staffing_request.submitted',
    'staffing_request', '01', 'Data Analyst request', 1, 'not_created', null::int,
    'Monthly sales reporting has no dedicated owner.', null::bigint),
  (-2, '2026-05-14 14:30+01', 'hr', 1, 'decision', 'staffing_request.approved',
    'staffing_request', '01', 'Data Analyst request', 1, 'not_created', null,
    'The position is in the approved headcount.', -1),
  (-3, '2026-05-28 10:05+01', 'hr', 1, 'version', 'profile.approved',
    'profile', '02', 'Data Analyst profile', 1, 'versioned', 1, null, -2),
  (-4, '2026-06-09 11:20+01', 'recruiter', 1, 'decision', 'application.shortlisted',
    'application', '03', 'Application DA-017', 1, 'versioned', 1,
    'Meets every essential criterion in V1.', -3),
  (-5, '2026-06-16 16:45+01', 'coordinator', 1, 'confirmation', 'interview.move_confirmed',
    'interview', '04', 'Interview DA-017', 2, 'versioned', 1,
    'The assessor was unavailable. Proposed by the assistant.', -4),
  (-6, '2026-06-18 09:00+01', 'assessor', 1, 'access', 'document.opened',
    'application', '03', 'Application DA-017', 1, 'not_applicable', null, null, -5),
  (-7, '2026-06-22 17:10+01', 'coordinator', 1, 'revocation', 'document.access_revoked',
    'application', '03', 'Application DA-017', 1, 'not_applicable', null,
    'The interview is complete.', -6),
  (-8, '2026-06-24 10:00+01', null, 1, 'decision', 'application.declined',
    'application', '05', 'Application DA-021', 1, 'not_recorded', null, null, null),
  (-9, '2026-07-02 15:25+01', 'hr', 1, 'version', 'profile.approved',
    'profile', '02', 'Data Analyst profile', 2, 'versioned', 2,
    'SQL is now trainable after two months without a finalist.', -3),
  (-10, '2026-07-15 11:40+01', 'hr', 1, 'decision', 'outcome.recorded',
    'application', '03', 'Application DA-017', 2, 'versioned', 2,
    'HR and the manager approved the same proposal.', -4),
  (-11, '2026-07-06 13:00+01', 'hr', 2, 'decision', 'staffing_request.approved',
    'staffing_request', '06', 'Finance Controller request', 1, 'not_created', null,
    'Synthetic record outside the demo HR scope.', null),
  (-12, '2026-07-20 09:35+01', 'hr', null, 'decision', 'staffing_request.denied',
    'staffing_request', '07', 'Office Assistant request', 1, 'not_created', null,
    'The team already has an open position.', null)
) e(id, at, role, campaign, category, action, type, record, label, revision, profile,
  version, reason, source)
left join auth.users u on u.email = e.role || '@demo.doxa.test'
left join doxa.accounts a on a.id = u.id
order by e.id desc
on conflict (id) do nothing;
