//! The assessor's report on one interview: observations and a rating or an
//! explicit N/A for every rubric criterion of the interview's skill, all entered
//! by the assessor. A draft is private to them. Submitting it needs an
//! appointment that has started and no missing answer, makes it final, and ends
//! their access to the application in the same transaction.
//!
//! # What later tickets can rely on
//!
//! - `doxa.evaluations` holds one row per interview, so a follow-up assessment
//!   (#45) is a new interview with its own assignment and evaluation. A report is
//!   submitted once `submitted_event_id` is set, and the database then refuses
//!   any change. Read reports through [`reports`], which leaves drafts out.
//! - A [`RubricCriterion::id`] is a digest of the criterion's skill, wording,
//!   method and score guidance. The same ID in two profile versions means the
//!   same criterion, so its ratings compare. Different IDs do not compare.
//! - An answer is a rating, an N/A, or missing, and the three stay distinct.
//!   [`mean`] is the only average: over the ratings alone, none without any. It
//!   is never stored.
//! - Confirmed interviews without a submitted report are the coordinator's
//!   outstanding evaluations. A report can still be submitted after the document
//!   window has expired, but not after the assignment was ended.
use super::{
    Interview, access::end_assignments, appointments::settle, json, load, signed_in, unavailable,
};
use crate::{
    AppState, Role,
    applications::import::hex,
    audit::{self, AuditCategory, NewEvent, ProfileAt},
    staffing::key,
};
use axum::{
    Json, Router,
    extract::{Path, State, rejection::JsonRejection},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{PgConnection, types::Json as Jsonb};
use std::collections::{HashMap, HashSet};
use utoipa::ToSchema;
use uuid::Uuid;

/// Longest observation or exercise result, in characters.
const TEXT: usize = 4000;

#[derive(Clone, Serialize, ToSchema)]
pub(crate) struct RubricCriterion {
    /// The same in every profile version that keeps the criterion unchanged.
    pub(crate) id: String,
    /// Its index in the rubric.
    #[serde(skip)]
    position: i32,
    criterion: String,
    method: String,
    /// Guidance for scores 1 to 5.
    anchors: Vec<String>,
}

#[derive(Deserialize)]
pub(super) struct RubricRow {
    skill: String,
    criterion: String,
    method: String,
    anchors: Vec<String>,
}

/// The rubric's criteria for one skill, in order.
pub(super) fn criteria(rubric: Vec<RubricRow>, skill_key: &str) -> Vec<RubricCriterion> {
    let mut seen = HashSet::new();
    (0..)
        .zip(rubric)
        .filter(|(_, row)| key(&row.skill) == skill_key)
        .map(|(position, row)| {
            let anchors: Vec<String> = row.anchors.iter().map(|a| key(a)).collect();
            let identity = (skill_key, key(&row.criterion), &row.method, anchors);
            let text = serde_json::to_string(&identity).expect("strings serialize");
            RubricCriterion {
                id: hex(&Sha256::digest(text)),
                position,
                criterion: row.criterion,
                method: row.method,
                anchors: row.anchors,
            }
        })
        .filter(|c| seen.insert(c.id.clone()))
        .collect()
}

#[derive(Clone, Copy, PartialEq, Deserialize, Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub(crate) enum SessionKind {
    Interview,
    PracticalTest,
    RolePlay,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct CriterionAnswer {
    criterion: RubricCriterion,
    observations: String,
    /// 1 to 5. Missing without a rating unless `not_applicable` is set.
    rating: Option<i16>,
    not_applicable: bool,
}

#[derive(Clone, Copy, PartialEq, Debug, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum MissingField {
    Kind,
    /// Needed for a practical test or a role-play.
    ExerciseResult,
    /// Neither a rating nor an explicit N/A.
    Rating,
    Observations,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct MissingAnswer {
    field: MissingField,
    /// The criterion, for a missing rating or observation.
    criterion_id: Option<String>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct IncompleteEvaluation {
    missing: Vec<MissingAnswer>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Evaluation {
    interview: Interview,
    /// The confirmed time has started. A report cannot be submitted before.
    #[serde(skip)]
    started: bool,
    /// 0 until the first save. Send it back with the next one.
    version: i32,
    kind: Option<SessionKind>,
    exercise_result: String,
    /// One per criterion of the interview's skill, in rubric order.
    answers: Vec<CriterionAnswer>,
    /// The mean of the ratings, to two decimals. Missing when nothing is rated.
    mean: Option<f64>,
    /// What the report still needs before it can be submitted.
    missing: Vec<MissingAnswer>,
    updated_at: Option<DateTime<Utc>>,
    submitted_at: Option<DateTime<Utc>>,
}

/// The average of the ratings. An N/A or a missing answer does not count.
fn mean(ratings: impl Iterator<Item = Option<i16>>) -> Option<f64> {
    let rated: Vec<f64> = ratings.flatten().map(f64::from).collect();
    (!rated.is_empty())
        .then(|| (rated.iter().sum::<f64>() / rated.len() as f64 * 100.0).round() / 100.0)
}

fn missing(
    kind: Option<SessionKind>,
    exercise_result: &str,
    answers: &[CriterionAnswer],
) -> Vec<MissingAnswer> {
    let mut missing = Vec::new();
    let mut add = |field, criterion: Option<&RubricCriterion>| {
        missing.push(MissingAnswer {
            field,
            criterion_id: criterion.map(|c| c.id.clone()),
        })
    };
    if kind.is_none() {
        add(MissingField::Kind, None);
    }
    for a in answers {
        if a.rating.is_none() && !a.not_applicable {
            add(MissingField::Rating, Some(&a.criterion));
        }
        if a.observations.trim().is_empty() {
            add(MissingField::Observations, Some(&a.criterion));
        }
    }
    if kind.is_some_and(|k| k != SessionKind::Interview) && exercise_result.trim().is_empty() {
        add(MissingField::ExerciseResult, None);
    }
    missing
}

#[derive(sqlx::FromRow)]
struct Row {
    interview_id: Uuid,
    skill_key: String,
    rubric: Jsonb<Vec<RubricRow>>,
    started: bool,
    version: Option<i32>,
    kind: Option<SessionKind>,
    exercise_result: Option<String>,
    updated_at: Option<DateTime<Utc>>,
    submitted_at: Option<DateTime<Utc>>,
}

#[derive(sqlx::FromRow)]
struct AnswerRow {
    interview_id: Uuid,
    criterion_id: String,
    observations: String,
    rating: Option<i16>,
    not_applicable: bool,
}

/// The evaluations of these interviews as they stand, earliest interview first.
/// One that was never saved is empty.
async fn evaluations(
    db: &mut PgConnection,
    interviews: &[Uuid],
) -> Result<Vec<Evaluation>, StatusCode> {
    let rows: Vec<Row> = sqlx::query_as(
        "select i.id as interview_id, i.skill_key, k.rubric, exists (select from doxa.appointments t
              where t.interview_id = i.id and t.status = 'active' and t.starts_at <= now()) as started,
            v.version, v.kind,
            v.exercise_result, v.updated_at, e.occurred_at as submitted_at
        from doxa.interviews i
        join doxa.applications p on p.id = i.application_id
        join doxa.campaigns c on c.id = p.campaign_id
        join doxa.launch_packages k on (k.request_id, k.revision) = (c.request_id, i.profile_version)
        left join doxa.evaluations v on v.interview_id = i.id
        left join doxa.audit_events e on e.id = v.submitted_event_id
        where i.id = any($1)",
    )
    .bind(interviews)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let saved: Vec<AnswerRow> = sqlx::query_as(
        "select v.interview_id, a.criterion_id, a.observations, a.rating, a.not_applicable
        from doxa.evaluation_answers a join doxa.evaluations v on v.id = a.evaluation_id
        where v.interview_id = any($1)",
    )
    .bind(interviews)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let mut saved: HashMap<(Uuid, String), AnswerRow> = saved
        .into_iter()
        .map(|a| ((a.interview_id, a.criterion_id.clone()), a))
        .collect();
    let mut rows: HashMap<Uuid, Row> = rows.into_iter().map(|r| (r.interview_id, r)).collect();
    Ok(load(db, interviews)
        .await?
        .into_iter()
        .filter_map(|interview| {
            let row = rows.remove(&interview.id)?;
            let answers: Vec<CriterionAnswer> = criteria(row.rubric.0, &row.skill_key)
                .into_iter()
                .map(|criterion| {
                    let answer = saved.remove(&(interview.id, criterion.id.clone()));
                    CriterionAnswer {
                        criterion,
                        rating: answer.as_ref().and_then(|a| a.rating),
                        not_applicable: answer.as_ref().is_some_and(|a| a.not_applicable),
                        observations: answer.map(|a| a.observations).unwrap_or_default(),
                    }
                })
                .collect();
            let exercise_result = row.exercise_result.unwrap_or_default();
            Some(Evaluation {
                interview,
                started: row.started,
                version: row.version.unwrap_or(0),
                mean: mean(answers.iter().map(|a| a.rating)),
                missing: missing(row.kind, &exercise_result, &answers),
                kind: row.kind,
                exercise_result,
                answers,
                updated_at: row.updated_at,
                submitted_at: row.submitted_at,
            })
        })
        .collect())
}

async fn evaluation(db: &mut PgConnection, interview: Uuid) -> Result<Evaluation, StatusCode> {
    evaluations(db, &[interview])
        .await?
        .pop()
        .ok_or(StatusCode::NOT_FOUND)
}

#[derive(sqlx::FromRow)]
struct Held {
    campaign_id: Uuid,
    source_id: Option<String>,
    skill: String,
    profile_version: i32,
    confirmed_event_id: i64,
    assignment_id: i64,
}

/// Locks the caller's own interview for a change to its evaluation. Anyone
/// else's is not found, and neither is one whose assignment was ended. A
/// submitted evaluation is a conflict.
async fn hold(db: &mut PgConnection, interview: Uuid, user: Uuid) -> Result<Held, StatusCode> {
    let held: Held = sqlx::query_as(
        "select p.campaign_id, p.source_id, i.skill, i.profile_version, i.confirmed_event_id,
            i.assignment_id
        from doxa.interviews i join doxa.applications p on p.id = i.application_id
        where i.id = $1 and i.assessor_id = $2 and i.status = 'confirmed'
        for update of i",
    )
    .bind(interview)
    .bind(user)
    .fetch_optional(&mut *db)
    .await
    .map_err(unavailable)?
    .ok_or(StatusCode::NOT_FOUND)?;
    // A separate statement, so it sees what the previous holder committed.
    let (submitted, ended): (bool, bool) = sqlx::query_as(
        "select exists (select from doxa.evaluations
            where interview_id = $1 and submitted_event_id is not null),
          revoked_at is not null
        from doxa.application_assignments where id = $2 for update",
    )
    .bind(interview)
    .bind(held.assignment_id)
    .fetch_one(&mut *db)
    .await
    .map_err(unavailable)?;
    match (submitted, ended) {
        (true, _) => Err(StatusCode::CONFLICT),
        (_, true) => Err(StatusCode::NOT_FOUND),
        _ => Ok(held),
    }
}

/// The form of the caller's own interview, with their draft or their submitted
/// report. Assessors only. Another assessor's interview is 404, and so is a
/// draft whose assignment was ended.
#[utoipa::path(get, path = "/v1/interviews/{id}/evaluation", params(("id" = Uuid, Path)), responses((status = 200, body = Evaluation), (status = 401), (status = 403), (status = 404), (status = 503)))]
pub(crate) async fn read_evaluation(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<Evaluation>, StatusCode> {
    let user = signed_in(&state, &headers, Role::Assessor).await?;
    let mut db = state.db.acquire().await.map_err(unavailable)?;
    let own: bool = sqlx::query_scalar(
        "select exists (select from doxa.interviews i
          join doxa.application_assignments g on g.id = i.assignment_id
          left join doxa.evaluations v on v.interview_id = i.id
          where i.id = $1 and i.assessor_id = $2
            and (g.revoked_at is null or v.submitted_event_id is not null))",
    )
    .bind(id)
    .bind(user.id)
    .fetch_one(&mut *db)
    .await
    .map_err(unavailable)?;
    if !own {
        return Err(StatusCode::NOT_FOUND);
    }
    evaluation(&mut db, id).await.map(Json)
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct AnswerInput {
    criterion_id: String,
    /// Up to 4000 characters.
    observations: String,
    /// 1 to 5, and never with `not_applicable`.
    rating: Option<i16>,
    not_applicable: bool,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct EvaluationInput {
    /// The version this draft started from.
    version: i32,
    kind: Option<SessionKind>,
    /// Up to 4000 characters.
    exercise_result: String,
    /// At most one per criterion. A criterion left out is saved as missing.
    answers: Vec<AnswerInput>,
}

impl EvaluationInput {
    fn valid(&self, current: &Evaluation) -> bool {
        let text = |t: &str| t.chars().count() <= TEXT && !t.contains('\0');
        let mut seen = HashSet::new();
        text(&self.exercise_result)
            && self.answers.iter().all(|a| {
                text(&a.observations)
                    && a.rating
                        .is_none_or(|r| (1..=5).contains(&r) && !a.not_applicable)
                    && seen.insert(&a.criterion_id)
                    && current
                        .answers
                        .iter()
                        .any(|c| c.criterion.id == a.criterion_id)
            })
    }

    fn answer(&self, criterion: &str) -> (&str, Option<i16>, bool) {
        self.answers
            .iter()
            .find(|a| a.criterion_id == criterion)
            .map_or(("", None, false), |a| {
                (&a.observations, a.rating, a.not_applicable)
            })
    }

    fn same_as(&self, saved: &Evaluation) -> bool {
        self.kind == saved.kind
            && self.exercise_result == saved.exercise_result
            && saved.answers.iter().all(|a| {
                self.answer(&a.criterion.id)
                    == (a.observations.as_str(), a.rating, a.not_applicable)
            })
    }
}

/// Saves the caller's draft. An outdated version gets 409, unless it repeats
/// the save that made the current one. A submitted report gets 409. Assessors only.
#[utoipa::path(put, path = "/v1/interviews/{id}/evaluation", params(("id" = Uuid, Path)), request_body = EvaluationInput, responses((status = 200, body = Evaluation), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409), (status = 422), (status = 503)))]
pub(crate) async fn save_evaluation(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<EvaluationInput>, JsonRejection>,
) -> Result<Json<Evaluation>, StatusCode> {
    let user = signed_in(&state, &headers, Role::Assessor).await?;
    let input = json(input)?;
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    let held = hold(&mut tx, id, user.id).await?;
    let current = evaluation(&mut tx, id).await?;
    if !input.valid(&current) {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    if input.version != current.version {
        return if input.version == current.version - 1 && input.same_as(&current) {
            Ok(Json(current))
        } else {
            Err(StatusCode::CONFLICT)
        };
    }
    let evaluation_id: Uuid = sqlx::query_scalar(
        "insert into doxa.evaluations(interview_id, assessor_id, profile_version, kind,
            exercise_result)
        values ($1, $2, $3, $4, $5)
        on conflict (interview_id) do update set kind = excluded.kind,
          exercise_result = excluded.exercise_result, version = doxa.evaluations.version + 1,
          updated_at = now()
        returning id",
    )
    .bind(id)
    .bind(user.id)
    .bind(held.profile_version)
    .bind(input.kind)
    .bind(&input.exercise_result)
    .fetch_one(&mut *tx)
    .await
    .map_err(unavailable)?;
    for CriterionAnswer { criterion, .. } in &current.answers {
        let (observations, rating, not_applicable) = input.answer(&criterion.id);
        sqlx::query(
            "insert into doxa.evaluation_answers(evaluation_id, criterion_id, position,
                observations, rating, not_applicable)
            values ($1, $2, $3, $4, $5, $6)
            on conflict (evaluation_id, criterion_id) do update set
              observations = excluded.observations, rating = excluded.rating,
              not_applicable = excluded.not_applicable",
        )
        .bind(evaluation_id)
        .bind(&criterion.id)
        .bind(criterion.position)
        .bind(observations)
        .bind(rating)
        .bind(not_applicable)
        .execute(&mut *tx)
        .await
        .map_err(unavailable)?;
    }
    let saved = evaluation(&mut tx, id).await?;
    tx.commit().await.map_err(unavailable)?;
    Ok(Json(saved))
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct SubmissionInput {
    /// The saved version to submit.
    version: i32,
}

/// Submits the caller's saved draft, once. Missing answers get 422 with the
/// list. An outdated version, a report already submitted, or an interview whose
/// confirmed time has not started gets 409. The report is then final and the
/// assessor's access to the application ends. Assessors only.
#[utoipa::path(post, path = "/v1/interviews/{id}/evaluation/submission", params(("id" = Uuid, Path)), request_body = SubmissionInput, responses((status = 200, body = Evaluation), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409), (status = 422, body = IncompleteEvaluation), (status = 503)))]
pub(crate) async fn submit_evaluation(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<SubmissionInput>, JsonRejection>,
) -> Result<Response, StatusCode> {
    let user = signed_in(&state, &headers, Role::Assessor).await?;
    let input = json(input)?;
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    let held = hold(&mut tx, id, user.id).await?;
    let draft = evaluation(&mut tx, id).await?;
    if input.version != draft.version || !draft.started {
        return Err(StatusCode::CONFLICT);
    }
    if draft.version == 0 || !draft.missing.is_empty() {
        let missing = draft.missing;
        let body = Json(IncompleteEvaluation { missing });
        return Ok((StatusCode::UNPROCESSABLE_ENTITY, body).into_response());
    }
    let label = format!(
        "{} · {} evaluation submitted",
        held.source_id.as_deref().unwrap_or("Application"),
        held.skill
    );
    let event = audit::append(
        &mut tx,
        NewEvent {
            actor: user.id,
            campaign: Some(held.campaign_id),
            category: AuditCategory::Decision,
            action: "evaluation.submitted",
            resource_type: "interview",
            resource_id: id,
            label: &label.chars().take(160).collect::<String>(),
            revision: Some(draft.version),
            profile: ProfileAt::Version(held.profile_version),
            reason: None,
            source_event: Some(held.confirmed_event_id),
        },
    )
    .await
    .map_err(unavailable)?;
    sqlx::query("update doxa.evaluations set submitted_event_id = $2 where interview_id = $1")
        .bind(id)
        .bind(event)
        .execute(&mut *tx)
        .await
        .map_err(unavailable)?;
    settle(&mut tx, id, event).await?;
    end_assignments(&mut tx, user.id, &[held.assignment_id], event).await?;
    let report = evaluation(&mut tx, id).await?;
    tx.commit().await.map_err(unavailable)?;
    Ok(Json(report).into_response())
}

/// The submitted reports on one application, earliest interview first.
pub(crate) async fn reports(
    db: &mut PgConnection,
    application: Uuid,
) -> Result<Vec<Evaluation>, StatusCode> {
    let submitted: Vec<Uuid> = sqlx::query_scalar(
        "select i.id from doxa.interviews i
        join doxa.evaluations v on v.interview_id = i.id
        where i.application_id = $1 and v.submitted_event_id is not null",
    )
    .bind(application)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    evaluations(db, &submitted).await
}

/// The submitted reports on one application, for HR and the campaign's
/// recruiter. Drafts are never listed, and another campaign's application is 404.
#[utoipa::path(get, path = "/v1/applications/{id}/evaluations", params(("id" = Uuid, Path)), responses((status = 200, body = [Evaluation]), (status = 401), (status = 403), (status = 404), (status = 503)))]
pub(crate) async fn application_evaluations(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<Vec<Evaluation>>, StatusCode> {
    let Json(user) = state.identity(&headers, None).await?;
    if !matches!(user.role, Role::Hr | Role::Recruiter) {
        return Err(StatusCode::FORBIDDEN);
    }
    let mut db = state.db.acquire().await.map_err(unavailable)?;
    let readable: bool = sqlx::query_scalar(
        "select exists (select from doxa.applications p
          join doxa.campaigns c on c.id = p.campaign_id
          join doxa.launch_packages k
            on (k.request_id, k.revision) = (c.request_id, c.profile_version)
          where p.id = $1 and ($2 or k.posting_by = $3))",
    )
    .bind(id)
    .bind(matches!(user.role, Role::Hr))
    .bind(user.id)
    .fetch_one(&mut *db)
    .await
    .map_err(unavailable)?;
    if !readable {
        return Err(StatusCode::NOT_FOUND);
    }
    reports(&mut db, id).await.map(Json)
}

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/v1/interviews/{id}/evaluation",
            get(read_evaluation).put(save_evaluation),
        )
        .route(
            "/v1/interviews/{id}/evaluation/submission",
            post(submit_evaluation),
        )
        .route(
            "/v1/applications/{id}/evaluations",
            get(application_evaluations),
        )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_mean_counts_ratings_only() {
        assert_eq!(mean([Some(4), Some(5), None].into_iter()), Some(4.5));
        assert_eq!(mean([Some(4), Some(4), Some(5)].into_iter()), Some(4.33));
        assert_eq!(mean([None, None].into_iter()), None);
    }

    fn row(criterion: &str, last: &str) -> RubricRow {
        RubricRow {
            skill: "French".into(),
            criterion: criterion.into(),
            method: "Interview".into(),
            anchors: ["a", "b", "c", "d", last].map(String::from).to_vec(),
        }
    }

    #[test]
    fn a_criterion_keeps_its_id_until_its_content_changes() {
        let id = |r: RubricRow| criteria(vec![r], "french").remove(0).id;
        let first = id(row("Explain a renewal", "e"));
        assert_eq!(first, id(row(" explain a  renewal", "e")));
        assert_ne!(first, id(row("Explain a contract", "e")));
        assert_ne!(first, id(row("Explain a renewal", "f")));
        // Its place in the rubric does not matter, and other skills are left out.
        let mut other = row("Explain a renewal", "e");
        other.skill = "English".into();
        let listed = criteria(vec![other, row("Explain a renewal", "e")], "french");
        assert_eq!((listed.len(), listed[0].position), (1, 1));
        assert_eq!(listed[0].id, first);
    }
}
