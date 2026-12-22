-- $1 optional request, $2 actor, $3 HR, $4 recruiter. Only owners receive working copies.
SELECT r.id, r.status, r.version, r.updated_at,
    case when not ($3 or $4) then r.reply end as reply,
    case when not ($3 or $4) and r.status in ('draft','clarification')
         then r.draft else v.content end as content,
    case when $1::uuid is null or $4 then '[]'::jsonb else (
    select coalesce(jsonb_agg(jsonb_build_object(
    'submitted_at',original.submitted_at,
    'field',h.field,'before',case when h.field is not null then original.content end,'after',revised.content,
    'reply',answer.reason,'replied_at',answer.occurred_at,'replied_by',answer.actor_name,
    'revision',e.revision,'action',e.action,'author',e.actor_name,'at',e.occurred_at,'message',e.reason
    ) order by e.revision desc),'[]') from doxa.staffing_reviews h
    join doxa.audit_events e on e.id=h.event_id
    join doxa.staffing_request_revisions original on original.request_id=h.request_id and original.revision=h.revision
    left join doxa.staffing_request_revisions revised on revised.request_id=h.request_id and revised.revision=h.revision+1
    left join doxa.audit_events answer on answer.source_event_id=e.id and answer.action='staffing_request.replied'
    where h.request_id=r.id
    ) end as history,
    p.updated_at as posting_updated_at, p.submitted_at as posting_submitted_at,
    g.updated_at as rubric_updated_at, g.submitted_at as rubric_submitted_at,
    s.stage as launch_stage, s.revision as launch_version, s.changed_at as launch_changed_at,
    s.campaign_reference, s.campaign_version,
    v.revision, v.submitted_at, a.display_name AS submitted_by
FROM doxa.staffing_requests r
LEFT JOIN doxa.preparations p ON p.request_id=r.id AND p.kind='posting'
LEFT JOIN doxa.preparations g ON g.request_id=r.id AND g.kind='rubric'
LEFT JOIN doxa.launch_progress s ON s.request_id=r.id
LEFT JOIN LATERAL (
    SELECT * FROM doxa.staffing_request_revisions
    WHERE request_id = r.id ORDER BY revision DESC LIMIT 1
) v ON true
LEFT JOIN doxa.accounts a ON a.id = v.submitted_by
WHERE ($1::uuid IS NULL OR r.id = $1)
    AND CASE
      WHEN $3 THEN v.revision IS NOT NULL
      WHEN $4 THEN r.status='approved' AND EXISTS (
        SELECT FROM doxa.recruiter_handoffs q
        WHERE q.request_id=r.id AND q.revision=v.revision
      )
      ELSE r.manager_id = $2
    END
ORDER BY r.updated_at DESC, r.id;
