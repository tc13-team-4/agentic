-- One evaluation per interview, written by its assessor against the rubric of
-- the interview's profile version. It is a draft until it is submitted, then
-- it never changes.

create table doxa.evaluations (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid unique not null references doxa.interviews(id),
  assessor_id uuid not null references doxa.accounts(id),
  -- Of the rubric in doxa.launch_packages.
  profile_version integer not null check (profile_version > 0),
  -- Missing until the assessor chooses.
  kind text check (kind in ('interview', 'practical_test', 'role_play')),
  exercise_result text not null default '' check (char_length(exercise_result) <= 4000),
  -- Counts saves, so an outdated form cannot overwrite a newer draft.
  version integer not null default 1 check (version > 0),
  updated_at timestamptz not null default now(),
  submitted_event_id bigint unique references doxa.audit_events(id)
);

-- One row per criterion of the interview's skill, from the first save. No
-- rating and no N/A means the answer is missing.
create table doxa.evaluation_answers (
  evaluation_id uuid not null references doxa.evaluations(id),
  -- A digest of the criterion's skill, wording, method and score guidance.
  -- Equal IDs are the same criterion, whatever the profile version.
  criterion_id text not null check (criterion_id ~ '^[0-9a-f]{64}$'),
  -- Its index in the rubric of the evaluation's profile version.
  position integer not null check (position >= 0),
  observations text not null default '' check (char_length(observations) <= 4000),
  rating smallint check (rating between 1 and 5),
  not_applicable boolean not null default false,
  primary key (evaluation_id, criterion_id),
  check (rating is null or not not_applicable)
);

create function doxa.guard_evaluation_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.submitted_event_id is null and exists (
    select from doxa.interviews i
    where i.id = new.interview_id and i.status = 'confirmed'
      and i.assessor_id = new.assessor_id and i.profile_version = new.profile_version
  ) then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.submitted_event_id is null
    and (new.id, new.interview_id, new.assessor_id, new.profile_version)
      is not distinct from (old.id, old.interview_id, old.assessor_id, old.profile_version)
  then
    if new.submitted_event_id is null or (
      new.kind is not null
      and (new.kind = 'interview' or btrim(new.exercise_result) <> '')
      and exists (select from doxa.evaluation_answers a where a.evaluation_id = new.id)
      and not exists (
        select from doxa.evaluation_answers a
        where a.evaluation_id = new.id
          and ((a.rating is null and not a.not_applicable) or btrim(a.observations) = '')
      )
      and exists (
        select from doxa.appointments t
        where t.interview_id = new.interview_id and t.status = 'active' and t.starts_at <= now()
      )
    ) then
      return new;
    end if;
    raise exception 'An incomplete evaluation cannot be submitted'
      using errcode = 'check_violation';
  end if;
  raise exception 'A submitted evaluation cannot be changed'
    using errcode = 'insufficient_privilege';
end
$$;
create trigger evaluations_guarded before insert or update or delete on doxa.evaluations
  for each row execute function doxa.guard_evaluation_change();
create trigger evaluations_no_truncate before truncate on doxa.evaluations
  for each statement execute function doxa.guard_evaluation_change();

create function doxa.guard_evaluation_answer_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    -- Waits for a submission in progress, then sees it.
    perform from doxa.evaluations e
      where e.id = new.evaluation_id and e.submitted_event_id is null for share;
    if found and (tg_op = 'INSERT' or (new.evaluation_id, new.criterion_id, new.position)
      = (old.evaluation_id, old.criterion_id, old.position)) then
      return new;
    end if;
  end if;
  raise exception 'The answers of a submitted evaluation cannot be changed'
    using errcode = 'insufficient_privilege';
end
$$;
create trigger evaluation_answers_guarded before insert or update or delete
  on doxa.evaluation_answers
  for each row execute function doxa.guard_evaluation_answer_change();
create trigger evaluation_answers_no_truncate before truncate on doxa.evaluation_answers
  for each statement execute function doxa.guard_evaluation_answer_change();

revoke all on doxa.evaluations, doxa.evaluation_answers from public, anon, authenticated;
revoke all on function doxa.guard_evaluation_change(), doxa.guard_evaluation_answer_change()
  from public, anon, authenticated;
