//! Human screening. Only the campaign's recruiter defers, shortlists or rejects
//! an application, and forwards shortlisted ones to evaluation. HR can read the
//! history. Each decision is a separate record under the campaign's current
//! profile version; the application keeps the version it was received under.
use super::{ApplicationStatus, INCOMPLETE, unavailable};
use crate::{
    AppState, Identity, Role,
    audit::{self, AuditCategory, NewEvent, ProfileAt},
};
use axum::{
    Json, Router,
    extract::{Path, State, rejection::JsonRejection},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use std::collections::HashSet;
use utoipa::ToSchema;
use uuid::Uuid;

/// Most applications one forward can select.
const SELECTION: usize = 500;

#[derive(Clone, Copy, PartialEq, Deserialize, Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub(crate) enum ScreeningOutcome {
    Deferred,
    Shortlisted,
    Rejected,
}

impl ScreeningOutcome {
    fn status(self) -> ApplicationStatus {
        match self {
            Self::Deferred => ApplicationStatus::Deferred,
            Self::Shortlisted => ApplicationStatus::Shortlisted,
            Self::Rejected => ApplicationStatus::Rejected,
        }
    }

    fn code(self) -> &'static str {
        match self {
            Self::Deferred => "deferred",
            Self::Shortlisted => "shortlisted",
            Self::Rejected => "rejected",
        }
    }
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ScreeningInput {
    /// The `screening_version` the recruiter saw. A newer one gets 409.
    version: i32,
    outcome: ScreeningOutcome,
    /// Required to shortlist or reject. Optional for a deferral.
    reason: Option<String>,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct ScreeningDecision {
    outcome: ScreeningOutcome,
    reason: Option<String>,
    /// The campaign's profile version when the decision was made.
    profile_version: i32,
    decided_by: String,
    decided_at: DateTime<Utc>,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct ScreeningForward {
    forwarded_by: String,
    forwarded_at: DateTime<Utc>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct ScreeningHistory {
    application: Uuid,
    status: ApplicationStatus,
    screening_version: i32,
    /// The profile version the application was received under.
    received_under: i32,
    /// Newest first.
    decisions: Vec<ScreeningDecision>,
    forwarded: Option<ScreeningForward>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ForwardPreviewInput {
    applications: Vec<Uuid>,
}

#[derive(Clone, Copy, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ForwardSelection {
    id: Uuid,
    /// The `version` the preview returned for it.
    version: i32,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ForwardInput {
    applications: Vec<ForwardSelection>,
}

#[derive(Clone, Copy, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum SkipReason {
    /// Received, deferred or rejected. Forwarding never decides for the recruiter.
    NotShortlisted,
    AlreadyForwarded,
    /// The CV or a document cannot be read.
    Incomplete,
    /// Not an application of this campaign.
    NotFound,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct ForwardItem {
    id: Uuid,
    /// Missing when the record is not found.
    source_id: Option<String>,
    status: Option<ApplicationStatus>,
    version: Option<i32>,
    /// Set for a skipped record.
    skip: Option<SkipReason>,
}

/// In a preview `eligible` will be forwarded; after confirming it was forwarded.
#[derive(Serialize, ToSchema)]
pub(crate) struct Forwarding {
    eligible: Vec<ForwardItem>,
    skipped: Vec<ForwardItem>,
}

fn json<T>(input: Result<Json<T>, JsonRejection>) -> Result<T, StatusCode> {
    input
        .map(|Json(value)| value)
        .map_err(|_| StatusCode::BAD_REQUEST)
}

async fn recruiter(state: &AppState, headers: &HeaderMap) -> Result<Identity, StatusCode> {
    let Json(user) = state.identity(headers, None).await?;
    match user.role {
        Role::Recruiter => Ok(user),
        _ => Err(StatusCode::FORBIDDEN),
    }
}

/// Applications of campaigns the reader can open: any for HR, a recruiter's own.
const OWNED: &str = "
    from doxa.applications p
    join doxa.campaigns c on c.id = p.campaign_id
    join doxa.launch_packages k on (k.request_id, k.revision) = (c.request_id, c.profile_version)";

async fn history(
    db: &mut PgConnection,
    user: &Identity,
    id: Uuid,
) -> Result<ScreeningHistory, StatusCode> {
    let (status, screening_version, received_under): (ApplicationStatus, i32, i32) =
        sqlx::query_as(&format!(
            "select p.status, p.screening_version, p.profile_version {OWNED}
            where p.id = $1 and ($3 or k.posting_by = $2)"
        ))
        .bind(id)
        .bind(user.id)
        .bind(matches!(user.role, Role::Hr))
        .fetch_optional(&mut *db)
        .await
        .map_err(unavailable)?
        .ok_or(StatusCode::NOT_FOUND)?;
    let decisions = sqlx::query_as(
        "select d.outcome, d.reason, d.profile_version, a.display_name as decided_by,
            d.decided_at
        from doxa.screening_decisions d join doxa.accounts a on a.id = d.decided_by
        where d.application_id = $1 order by d.sequence desc",
    )
    .bind(id)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let forwarded = sqlx::query_as(
        "select a.display_name as forwarded_by, f.forwarded_at
        from doxa.screening_forwards f join doxa.accounts a on a.id = f.forwarded_by
        where f.application_id = $1",
    )
    .bind(id)
    .fetch_optional(&mut *db)
    .await
    .map_err(unavailable)?;
    Ok(ScreeningHistory {
        application: id,
        status,
        screening_version,
        received_under,
        decisions,
        forwarded,
    })
}

/// The application's screening decisions, newest first. HR and the campaign's recruiter.
#[utoipa::path(get, path = "/v1/applications/{application}/screening", params(("application" = Uuid, Path)), responses((status = 200, body = ScreeningHistory), (status = 401), (status = 403), (status = 404), (status = 503)))]
pub(crate) async fn read_screening(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<ScreeningHistory>, StatusCode> {
    let Json(user) = state.identity(&headers, None).await?;
    if !matches!(user.role, Role::Hr | Role::Recruiter) {
        return Err(StatusCode::FORBIDDEN);
    }
    let mut db = state.db.acquire().await.map_err(unavailable)?;
    history(&mut db, &user, id).await.map(Json)
}

#[derive(sqlx::FromRow)]
struct Locked {
    status: ApplicationStatus,
    screening_version: i32,
    campaign_id: Uuid,
    current: i32,
    source_id: Option<String>,
    closed: bool,
    /// The latest decision's event, or the import's.
    previous_event: i64,
}

/// Records one decision. Only the campaign's recruiter decides, from the version
/// they saw. A forwarded application takes no further decision.
#[utoipa::path(post, path = "/v1/applications/{application}/screening", params(("application" = Uuid, Path)), request_body = ScreeningInput, responses((status = 200, body = ScreeningHistory), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409), (status = 422), (status = 503)))]
pub(crate) async fn decide(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<ScreeningInput>, JsonRejection>,
) -> Result<Json<ScreeningHistory>, StatusCode> {
    let user = recruiter(&state, &headers).await?;
    let input = json(input)?;
    let reason = input
        .reason
        .as_deref()
        .map(str::trim)
        .filter(|r| !r.is_empty());
    if reason.is_some_and(|r| r.chars().count() > 2000)
        || (reason.is_none() && input.outcome != ScreeningOutcome::Deferred)
    {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    // The row lock makes a simultaneous decision wait, then see the new version.
    let locked: Locked = sqlx::query_as(&format!(
        "select p.status, p.screening_version, p.campaign_id, c.profile_version as current,
            p.source_id, c.closed_at is not null as closed,
            coalesce((select d.event_id from doxa.screening_decisions d
              where d.application_id = p.id order by d.sequence desc limit 1),
              p.event_id) as previous_event
        {OWNED}
        where p.id = $1 and k.posting_by = $2
        for update of p"
    ))
    .bind(id)
    .bind(user.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(unavailable)?
    .ok_or(StatusCode::NOT_FOUND)?;
    let status = input.outcome.status();
    // A closed campaign takes no decision (see closure.rs).
    if locked.screening_version != input.version
        || locked.closed
        || matches!(locked.status, ApplicationStatus::Forwarded)
        || locked.status == status
    {
        return Err(StatusCode::CONFLICT);
    }
    let sequence = locked.screening_version + 1;
    let outcome = input.outcome.code();
    let label = format!(
        "{} · {outcome}",
        locked.source_id.as_deref().unwrap_or("Application")
    );
    let action = format!("application.{outcome}");
    let event = audit::append(
        &mut tx,
        NewEvent {
            actor: user.id,
            campaign: Some(locked.campaign_id),
            category: AuditCategory::Decision,
            action: &action,
            resource_type: "application",
            resource_id: id,
            label: &label,
            revision: Some(sequence),
            profile: ProfileAt::Version(locked.current),
            reason,
            source_event: Some(locked.previous_event),
        },
    )
    .await
    .map_err(unavailable)?;
    sqlx::query(
        "insert into doxa.screening_decisions
            (application_id, sequence, outcome, reason, profile_version, decided_by, event_id)
        values ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(id)
    .bind(sequence)
    .bind(input.outcome)
    .bind(reason)
    .bind(locked.current)
    .bind(user.id)
    .bind(event)
    .execute(&mut *tx)
    .await
    .map_err(unavailable)?;
    sqlx::query("update doxa.applications set status = $2, screening_version = $3 where id = $1")
        .bind(id)
        .bind(status)
        .bind(sequence)
        .execute(&mut *tx)
        .await
        .map_err(unavailable)?;
    let result = history(&mut tx, &user, id).await?;
    tx.commit().await.map_err(unavailable)?;
    Ok(Json(result))
}

#[derive(sqlx::FromRow)]
struct Candidate {
    id: Uuid,
    source_id: Option<String>,
    status: ApplicationStatus,
    screening_version: i32,
    incomplete: bool,
    decision: Option<i64>,
    decision_event: Option<i64>,
}

struct Plan {
    current: i32,
    eligible: Vec<Candidate>,
    skipped: Vec<ForwardItem>,
}

fn item(c: &Candidate, skip: Option<SkipReason>) -> ForwardItem {
    ForwardItem {
        id: c.id,
        source_id: c.source_id.clone(),
        status: Some(c.status),
        version: Some(c.screening_version),
        skip,
    }
}

/// Sorts the selection into eligible and skipped records with their reasons.
/// `lock` holds the selected rows until the transaction ends.
async fn plan(
    db: &mut PgConnection,
    user: &Identity,
    campaign: Uuid,
    selection: &[Uuid],
    lock: bool,
) -> Result<Plan, StatusCode> {
    let unique: HashSet<_> = selection.iter().collect();
    if selection.is_empty() || selection.len() > SELECTION || unique.len() != selection.len() {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    let current: i32 = sqlx::query_scalar(
        "select c.profile_version from doxa.campaigns c
        join doxa.launch_packages k on (k.request_id, k.revision) = (c.request_id, c.profile_version)
        where c.id = $1 and k.posting_by = $2",
    )
    .bind(campaign)
    .bind(user.id)
    .fetch_optional(&mut *db)
    .await
    .map_err(unavailable)?
    .ok_or(StatusCode::NOT_FOUND)?;
    let found: Vec<Candidate> = sqlx::query_as(&format!(
        "select p.id, p.source_id, p.status, p.screening_version, {INCOMPLETE} as incomplete,
            d.id as decision, d.event_id as decision_event
        from doxa.applications p
        left join lateral (select d.id, d.event_id from doxa.screening_decisions d
          where d.application_id = p.id order by d.sequence desc limit 1) d on true
        where p.campaign_id = $1 and p.id = any($2)
        order by p.id {}",
        if lock { "for update of p" } else { "" }
    ))
    .bind(campaign)
    .bind(selection)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let mut found: Vec<Option<Candidate>> = found.into_iter().map(Some).collect();
    let (mut eligible, mut skipped) = (Vec::new(), Vec::new());
    for id in selection {
        let Some(c) = found
            .iter_mut()
            .find(|c| c.as_ref().is_some_and(|c| c.id == *id))
            .and_then(Option::take)
        else {
            skipped.push(ForwardItem {
                id: *id,
                source_id: None,
                status: None,
                version: None,
                skip: Some(SkipReason::NotFound),
            });
            continue;
        };
        let skip = match c.status {
            ApplicationStatus::Forwarded => Some(SkipReason::AlreadyForwarded),
            ApplicationStatus::Shortlisted if c.incomplete => Some(SkipReason::Incomplete),
            ApplicationStatus::Shortlisted => None,
            _ => Some(SkipReason::NotShortlisted),
        };
        match skip {
            None => eligible.push(c),
            Some(_) => skipped.push(item(&c, skip)),
        }
    }
    Ok(Plan {
        current,
        eligible,
        skipped,
    })
}

/// Shows which selected applications would go to evaluation and why the others
/// would be skipped. Changes nothing.
#[utoipa::path(post, path = "/v1/campaigns/{id}/forwarding/preview", params(("id" = Uuid, Path)), request_body = ForwardPreviewInput, responses((status = 200, body = Forwarding), (status = 400), (status = 401), (status = 403), (status = 404), (status = 422), (status = 503)))]
pub(crate) async fn preview_forwarding(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<ForwardPreviewInput>, JsonRejection>,
) -> Result<Json<Forwarding>, StatusCode> {
    let user = recruiter(&state, &headers).await?;
    let input = json(input)?;
    let mut db = state.db.acquire().await.map_err(unavailable)?;
    let plan = plan(&mut db, &user, id, &input.applications, false).await?;
    Ok(Json(Forwarding {
        eligible: plan.eligible.iter().map(|c| item(c, None)).collect(),
        skipped: plan.skipped,
    }))
}

/// Forwards the eligible applications of a previewed selection in one
/// transaction, one audit event each. If any selected record changed since the
/// preview, nothing is forwarded (409). It never records a screening decision.
#[utoipa::path(post, path = "/v1/campaigns/{id}/forwarding", params(("id" = Uuid, Path)), request_body = ForwardInput, responses((status = 200, body = Forwarding), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409), (status = 422), (status = 503)))]
pub(crate) async fn forward(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<ForwardInput>, JsonRejection>,
) -> Result<Json<Forwarding>, StatusCode> {
    let user = recruiter(&state, &headers).await?;
    let input = json(input)?;
    let selection: Vec<Uuid> = input.applications.iter().map(|s| s.id).collect();
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    let plan = plan(&mut tx, &user, id, &selection, true).await?;
    let seen = |id: Uuid| {
        input
            .applications
            .iter()
            .find(|s| s.id == id)
            .map(|s| s.version)
    };
    let stale = plan
        .eligible
        .iter()
        .any(|c| seen(c.id) != Some(c.screening_version))
        || plan
            .skipped
            .iter()
            .any(|s| s.version.is_some() && seen(s.id) != s.version);
    if stale {
        return Err(StatusCode::CONFLICT);
    }
    let mut forwarded = Vec::with_capacity(plan.eligible.len());
    for mut c in plan.eligible {
        let (Some(decision), Some(decision_event)) = (c.decision, c.decision_event) else {
            return Err(StatusCode::SERVICE_UNAVAILABLE);
        };
        let version = c.screening_version + 1;
        let label = format!(
            "{} · forwarded to evaluation",
            c.source_id.as_deref().unwrap_or("Application")
        );
        let event = audit::append(
            &mut tx,
            NewEvent {
                actor: user.id,
                campaign: Some(id),
                category: AuditCategory::Change,
                action: "application.forwarded",
                resource_type: "application",
                resource_id: c.id,
                label: &label,
                revision: Some(version),
                profile: ProfileAt::Version(plan.current),
                reason: None,
                source_event: Some(decision_event),
            },
        )
        .await
        .map_err(unavailable)?;
        sqlx::query(
            "insert into doxa.screening_forwards(application_id, decision_id, forwarded_by, event_id)
            values ($1, $2, $3, $4)",
        )
        .bind(c.id)
        .bind(decision)
        .bind(user.id)
        .bind(event)
        .execute(&mut *tx)
        .await
        .map_err(unavailable)?;
        sqlx::query(
            "update doxa.applications set status = 'forwarded', screening_version = $2
            where id = $1",
        )
        .bind(c.id)
        .bind(version)
        .execute(&mut *tx)
        .await
        .map_err(unavailable)?;
        (c.status, c.screening_version) = (ApplicationStatus::Forwarded, version);
        forwarded.push(item(&c, None));
    }
    tx.commit().await.map_err(unavailable)?;
    Ok(Json(Forwarding {
        eligible: forwarded,
        skipped: plan.skipped,
    }))
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/v1/applications/{application}/screening",
            get(read_screening).post(decide),
        )
        .route(
            "/v1/campaigns/{id}/forwarding/preview",
            post(preview_forwarding),
        )
        .route("/v1/campaigns/{id}/forwarding", post(forward))
}
