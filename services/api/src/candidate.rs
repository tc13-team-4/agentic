//! The candidate portal: a candidate reads only the applications linked to
//! their own account, with their documents and a candidate-facing timeline.
//!
//! # Candidate-facing stages
//!
//! [`stage`] is the only place that maps an internal application status to what
//! a candidate sees. Screening (#20) and later tickets add statuses there:
//!
//! - `received` is [`Stage::Received`].
//! - A final status is [`Stage::Outcome`] with an [`Outcome`]: `rejected`,
//!   `declined` and `not_selected` are "not selected", `hired`, `selected` and
//!   `offer_accepted` are "selected", and `withdrawn` is "withdrawn".
//! - Any other status, including one this module does not know yet, is
//!   [`Stage::UnderReview`]. An unknown status never reveals an outcome.
//!
//! Step dates come from the application's audit events, read on every request,
//! so nothing here changes when a later ticket records a decision. The receipt
//! is dated by the application's own event. "Under review" is dated by the first
//! later event on the application (`resource_type = 'application'`,
//! `resource_id` = the application) whose category is `decision`, `change` or
//! `confirmation`, and the outcome by the last one. Record such an event in the
//! same transaction that changes the status. Its reason, actor, label and any
//! score or note are never read here, so they can never reach a candidate.
use crate::{
    AppState, Identity, Role,
    interviews::appointments::{self, CandidateInterview},
};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    routing::get,
};
use chrono::{DateTime, Utc};
use serde::Serialize;
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, PartialOrd, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Stage {
    Received,
    UnderReview,
    Outcome,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Outcome {
    Selected,
    NotSelected,
    Withdrawn,
}

/// Maps an internal application status to the candidate-facing stage.
pub(crate) fn stage(status: &str) -> (Stage, Option<Outcome>) {
    match status {
        "received" => (Stage::Received, None),
        "rejected" | "declined" | "not_selected" => (Stage::Outcome, Some(Outcome::NotSelected)),
        "hired" | "selected" | "offer_accepted" => (Stage::Outcome, Some(Outcome::Selected)),
        "withdrawn" => (Stage::Outcome, Some(Outcome::Withdrawn)),
        _ => (Stage::UnderReview, None),
    }
}

fn next_step(stage: Stage, outcome: Option<Outcome>) -> &'static str {
    match (stage, outcome) {
        (Stage::Received, _) => {
            "Nothing to do for now. The recruitment team will review your application."
        }
        (Stage::UnderReview, _) => {
            "Your application is being reviewed. We will tell you here if we need anything from you."
        }
        (_, Some(Outcome::Selected)) => "The recruitment team will contact you about next steps.",
        (_, Some(Outcome::Withdrawn)) => "This application is closed. Nothing else is needed.",
        _ => "This application is closed. Thank you for your interest.",
    }
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Opening {
    title: String,
    /// The public campaign reference.
    reference: String,
    location: Option<String>,
}

#[derive(Clone, Copy, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum StepState {
    Done,
    Current,
    Upcoming,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Step {
    stage: Stage,
    state: StepState,
    /// When the step was reached, if it was.
    at: Option<DateTime<Utc>>,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct CandidateDocument {
    id: Uuid,
    #[serde(skip)]
    application_id: Uuid,
    kind: crate::applications::DocumentKind,
    name: String,
    /// A file is stored and can be opened.
    available: bool,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct CandidateApplication {
    id: Uuid,
    opening: Opening,
    received_at: DateTime<Utc>,
    stage: Stage,
    /// Set only when the stage is `outcome`.
    outcome: Option<Outcome>,
    next_step: String,
    /// Received, under review and outcome, in order.
    timeline: Vec<Step>,
    documents: Vec<CandidateDocument>,
    /// One per skill, once the coordinator has sent the invitation.
    interviews: Vec<CandidateInterview>,
}

#[derive(sqlx::FromRow)]
struct Row {
    id: Uuid,
    title: String,
    reference: String,
    location: Option<String>,
    status: String,
    received_at: DateTime<Utc>,
    reviewed_at: Option<DateTime<Utc>>,
    decided_at: Option<DateTime<Utc>>,
}

impl Row {
    fn view(
        self,
        documents: Vec<CandidateDocument>,
        interviews: Vec<CandidateInterview>,
    ) -> CandidateApplication {
        let (current, outcome) = stage(&self.status);
        let step = |stage: Stage, at: Option<DateTime<Utc>>| {
            let state = if stage < current || current == Stage::Outcome {
                StepState::Done
            } else if stage == current {
                StepState::Current
            } else {
                StepState::Upcoming
            };
            let at = if stage <= current { at } else { None };
            Step { stage, state, at }
        };
        CandidateApplication {
            id: self.id,
            next_step: (current == Stage::UnderReview)
                .then(|| appointments::next_step(&interviews))
                .flatten()
                .unwrap_or_else(|| next_step(current, outcome))
                .into(),
            timeline: vec![
                step(Stage::Received, Some(self.received_at)),
                step(Stage::UnderReview, self.reviewed_at),
                step(Stage::Outcome, self.decided_at),
            ],
            stage: current,
            outcome,
            received_at: self.received_at,
            opening: Opening {
                title: self.title,
                reference: self.reference,
                location: self.location,
            },
            documents,
            interviews,
        }
    }
}

fn unavailable(_: sqlx::Error) -> StatusCode {
    StatusCode::SERVICE_UNAVAILABLE
}

async fn candidate(state: &AppState, headers: &HeaderMap) -> Result<Identity, StatusCode> {
    let Json(user) = state.identity(headers, None).await?;
    match user.role {
        Role::Candidate => Ok(user),
        _ => Err(StatusCode::FORBIDDEN),
    }
}

async fn applications(
    state: &AppState,
    owner: Uuid,
    only: Option<Uuid>,
) -> Result<Vec<CandidateApplication>, StatusCode> {
    let rows: Vec<Row> = sqlx::query_as(
        "with progress as (
          select e.resource_id, min(e.occurred_at) as first, max(e.occurred_at) as last
          from doxa.audit_events e
          join doxa.applications p on p.id = e.resource_id and e.id > p.event_id
          where p.candidate_id = $1 and e.resource_type = 'application'
            and e.category in ('decision', 'change', 'confirmation')
          group by e.resource_id)
        select p.id, c.title, c.reference, c.location, p.status, r.occurred_at as received_at,
          g.first as reviewed_at, g.last as decided_at
        from doxa.applications p
        join doxa.campaigns c on c.id = p.campaign_id
        join doxa.audit_events r on r.id = p.event_id
        left join progress g on g.resource_id = p.id
        where p.candidate_id = $1 and ($2::uuid is null or p.id = $2)
        order by r.occurred_at desc, p.id",
    )
    .bind(owner)
    .bind(only)
    .fetch_all(&state.db)
    .await
    .map_err(unavailable)?;
    let mut documents: Vec<CandidateDocument> = sqlx::query_as(
        "select d.id, d.application_id, d.kind, d.name, d.sha256 is not null as available
        from doxa.application_documents d
        join doxa.applications p on p.id = d.application_id
        where p.candidate_id = $1 and ($2::uuid is null or p.id = $2)
        order by d.kind, d.name",
    )
    .bind(owner)
    .bind(only)
    .fetch_all(&state.db)
    .await
    .map_err(unavailable)?;
    let mut db = state.db.acquire().await.map_err(unavailable)?;
    let mut interviews = appointments::of_candidate(&mut db, owner, only, None).await?;
    Ok(rows
        .into_iter()
        .map(|row| {
            let (own, rest) = documents
                .drain(..)
                .partition(|d| d.application_id == row.id);
            documents = rest;
            let (planned, rest) = interviews
                .drain(..)
                .partition(|i| i.application_id == row.id);
            interviews = rest;
            row.view(own, planned)
        })
        .collect())
}

/// The caller's own applications, newest first. Candidates only.
#[utoipa::path(get, path = "/v1/me/applications", responses((status = 200, body = [CandidateApplication]), (status = 401), (status = 403), (status = 503)))]
pub(crate) async fn my_applications(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<CandidateApplication>>, StatusCode> {
    let user = candidate(&state, &headers).await?;
    applications(&state, user.id, None).await.map(Json)
}

/// One of the caller's own applications. Any other ID is 404 with no body.
#[utoipa::path(get, path = "/v1/me/applications/{id}", params(("id" = Uuid, Path)), responses((status = 200, body = CandidateApplication), (status = 401), (status = 403), (status = 404), (status = 503)))]
pub(crate) async fn my_application(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<CandidateApplication>, StatusCode> {
    let user = candidate(&state, &headers).await?;
    applications(&state, user.id, Some(id))
        .await?
        .pop()
        .map(Json)
        .ok_or(StatusCode::NOT_FOUND)
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/me/applications", get(my_applications))
        .route("/v1/me/applications/{id}", get(my_application))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn statuses_map_to_candidate_stages_in_one_place() {
        assert_eq!(stage("received"), (Stage::Received, None));
        for status in ["shortlisted", "deferred", "forwarded", "in_evaluation", "x"] {
            assert_eq!(stage(status), (Stage::UnderReview, None), "{status}");
        }
        for status in ["rejected", "declined", "not_selected"] {
            assert_eq!(stage(status), (Stage::Outcome, Some(Outcome::NotSelected)));
        }
        assert_eq!(stage("hired"), (Stage::Outcome, Some(Outcome::Selected)));
        assert_eq!(stage("withdrawn").1, Some(Outcome::Withdrawn));
    }

    fn row(status: &str) -> Row {
        let at = |s: &str| Some(s.parse::<DateTime<Utc>>().unwrap());
        Row {
            id: Uuid::nil(),
            title: "Synthetic opening".into(),
            reference: "SO-2026-01".into(),
            location: None,
            status: status.into(),
            received_at: at("2026-06-01T09:00:00Z").unwrap(),
            reviewed_at: at("2026-06-03T09:00:00Z"),
            decided_at: at("2026-06-09T09:00:00Z"),
        }
    }

    fn states(view: &CandidateApplication) -> Vec<(String, bool)> {
        view.timeline
            .iter()
            .map(|s| {
                let state = serde_json::to_value(s.state).unwrap();
                (state.as_str().unwrap().to_string(), s.at.is_some())
            })
            .collect()
    }

    #[test]
    fn the_timeline_follows_the_status_and_dates_only_reached_steps() {
        let pairs = |v: &[(&str, bool)]| -> Vec<(String, bool)> {
            v.iter().map(|(s, d)| (s.to_string(), *d)).collect()
        };
        let received = row("received").view(vec![], vec![]);
        assert_eq!(
            states(&received),
            pairs(&[("current", true), ("upcoming", false), ("upcoming", false)])
        );
        let review = row("shortlisted").view(vec![], vec![]);
        assert_eq!(
            states(&review),
            pairs(&[("done", true), ("current", true), ("upcoming", false)])
        );
        let closed = row("rejected").view(vec![], vec![]);
        assert_eq!(
            states(&closed),
            pairs(&[("done", true), ("done", true), ("done", true)])
        );
        assert_eq!(closed.outcome, Some(Outcome::NotSelected));
    }
}
