//! The assessor's own confirmed interviews, with the rubric, the documents
//! while access lasts, and how far each evaluation is.
use super::{
    Interview,
    evaluations::{RubricCriterion, RubricRow, criteria},
    load, signed_in, unavailable,
};
use crate::{AppState, Role, applications::DocumentKind};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::types::Json as Jsonb;
use std::collections::HashMap;
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Clone, Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct AssignedDocument {
    id: Uuid,
    #[serde(skip)]
    application_id: Uuid,
    kind: DocumentKind,
    name: String,
    /// A file is stored and can be opened.
    available: bool,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct EvaluationProgress {
    updated_at: DateTime<Utc>,
    /// Missing while the report is a draft.
    submitted_at: Option<DateTime<Utc>>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Assignment {
    interview: Interview,
    /// The assessor can open the documents now.
    active: bool,
    /// The assessor can still save and submit the evaluation.
    can_evaluate: bool,
    /// The rubric criteria for this skill, from the interview's profile version.
    criteria: Vec<RubricCriterion>,
    /// Listed only while the assignment is active.
    documents: Vec<AssignedDocument>,
    /// Missing until the assessor saves a draft.
    evaluation: Option<EvaluationProgress>,
}

/// The caller's confirmed interviews, earliest first. Assessors only. Proposals
/// and other assessors' interviews are never listed.
#[utoipa::path(get, path = "/v1/me/interviews", responses((status = 200, body = [Assignment]), (status = 401), (status = 403), (status = 503)))]
pub(crate) async fn my_interviews(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<Assignment>>, StatusCode> {
    let user = signed_in(&state, &headers, Role::Assessor).await?;
    let mut db = state.db.acquire().await.map_err(unavailable)?;
    #[derive(sqlx::FromRow)]
    struct Access {
        id: Uuid,
        application_id: Uuid,
        skill_key: String,
        active: bool,
        can_evaluate: bool,
        rubric: Jsonb<Vec<RubricRow>>,
        updated_at: Option<DateTime<Utc>>,
        submitted_at: Option<DateTime<Utc>>,
    }
    let access: Vec<Access> = sqlx::query_as(
        "select i.id, i.application_id, i.skill_key,
            g.revoked_at is null and now() >= g.starts_at and now() < g.ends_at as active,
            g.revoked_at is null and v.submitted_event_id is null as can_evaluate,
            k.rubric, v.updated_at, e.occurred_at as submitted_at
        from doxa.interviews i
        join doxa.application_assignments g on g.id = i.assignment_id
        join doxa.applications p on p.id = i.application_id
        join doxa.campaigns c on c.id = p.campaign_id
        join doxa.launch_packages k on (k.request_id, k.revision) = (c.request_id, i.profile_version)
        left join doxa.evaluations v on v.interview_id = i.id
        left join doxa.audit_events e on e.id = v.submitted_event_id
        where i.assessor_id = $1 and i.status = 'confirmed' and g.account_id = $1",
    )
    .bind(user.id)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let ids: Vec<Uuid> = access.iter().map(|a| a.id).collect();
    let open: Vec<Uuid> = access
        .iter()
        .filter(|a| a.active)
        .map(|a| a.application_id)
        .collect();
    let documents: Vec<AssignedDocument> = sqlx::query_as(
        "select d.id, d.application_id, d.kind, d.name, d.sha256 is not null as available
        from doxa.application_documents d where d.application_id = any($1)
        order by d.kind, d.name",
    )
    .bind(&open)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let mut access: HashMap<Uuid, Access> = access.into_iter().map(|a| (a.id, a)).collect();
    let interviews = load(&mut db, &ids).await?;
    Ok(Json(
        interviews
            .into_iter()
            .filter_map(|interview| {
                let a = access.remove(&interview.id)?;
                let documents = if a.active {
                    documents
                        .iter()
                        .filter(|d| d.application_id == a.application_id)
                        .cloned()
                        .collect()
                } else {
                    Vec::new()
                };
                Some(Assignment {
                    interview,
                    active: a.active,
                    can_evaluate: a.can_evaluate,
                    criteria: criteria(a.rubric.0, &a.skill_key),
                    documents,
                    evaluation: a.updated_at.map(|updated_at| EvaluationProgress {
                        updated_at,
                        submitted_at: a.submitted_at,
                    }),
                })
            })
            .collect(),
    ))
}
