-- The job, course or project of its CV that a passage belongs to. Terms count as
-- used together only inside one entry. Passages indexed before this have none,
-- so they never support a combined claim until `doxa-api index` rebuilds them.
alter table doxa.evidence_passages
  add column entry integer check (entry >= 0),
  add constraint evidence_passages_entry_section
    check (entry is null or section in ('experience', 'training', 'projects'));
