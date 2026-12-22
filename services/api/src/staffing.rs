mod launch;
pub(crate) use launch::*;
mod preparation;
pub(crate) use preparation::*;
mod review;
use crate::{
    AppState, Identity, Role,
    audit::{self, AuditCategory, NewEvent, ProfileAt},
};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, State, rejection::JsonRejection},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use chrono::{DateTime, NaiveDate, TimeDelta, Utc};
pub(crate) use review::*;
use serde::{Deserialize, Serialize};
use sqlx::types::Json as Jsonb;
use std::collections::HashSet;
use unicode_normalization::UnicodeNormalization;
use utoipa::ToSchema;
use uuid::Uuid;

/// Counts and dates stay as entered so an incomplete draft can be saved and reopened.
#[derive(Deserialize, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct StaffingContent {
    job_title: String,
    department: String,
    justification: String,
    target_date: String,
    vacancies: Vec<Vacancy>,
    responsibilities: Vec<String>,
    essential: Vec<String>,
    preferred: Vec<String>,
    trainable: Vec<String>,
    criteria: Vec<Criterion>,
}

#[derive(Deserialize, PartialEq, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
struct Vacancy {
    location: String,
    count: String,
}

#[derive(Deserialize, PartialEq, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
struct Criterion {
    skill: String,
    criterion: String,
    method: Method,
    anchors: Vec<String>,
}

#[derive(Deserialize, PartialEq, Serialize, ToSchema)]
enum Method {
    Interview,
    #[serde(rename = "Role-play")]
    RolePlay,
    #[serde(rename = "Case study")]
    CaseStudy,
    #[serde(rename = "Work sample")]
    WorkSample,
    #[serde(rename = "Technical test")]
    TechnicalTest,
}

#[derive(Clone, Copy, PartialEq, Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
enum StaffingStatus {
    Draft,
    Submitted,
    Clarification,
    Approved,
    Denied,
}

#[derive(Serialize, ToSchema)]
struct Submission {
    revision: i32,
    submitted_by: String,
    submitted_at: DateTime<Utc>,
}

/// Only activity dates cross the preparation boundary. Working content stays private.
#[derive(Serialize, ToSchema, sqlx::FromRow)]
struct PreparationActivity {
    posting_updated_at: Option<DateTime<Utc>>,
    posting_submitted_at: Option<DateTime<Utc>>,
    rubric_updated_at: Option<DateTime<Utc>>,
    rubric_submitted_at: Option<DateTime<Utc>>,
    /// Missing until both parts reach HR as a launch version.
    launch_stage: Option<LaunchStage>,
    launch_version: Option<i32>,
    launch_changed_at: Option<DateTime<Utc>>,
    campaign_reference: Option<String>,
    /// The approved version the campaign uses.
    campaign_version: Option<i32>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct StaffingRecord {
    id: Uuid,
    status: StaffingStatus,
    version: i32,
    updated_at: DateTime<Utc>,
    content: StaffingContent,
    submission: Option<Submission>,
    #[serde(flatten)]
    activity: PreparationActivity,
    history: Vec<ReviewEntry>,
    reply: Option<String>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct StaffingSummary {
    vacancies: Vec<Vacancy>,
    target_date: String,
    id: Uuid,
    status: StaffingStatus,
    job_title: String,
    department: String,
    updated_at: DateTime<Utc>,
    submission: Option<Submission>,
    #[serde(flatten)]
    activity: PreparationActivity,
}

#[derive(Deserialize, ToSchema)]
pub(crate) struct SaveDraft {
    reply: Option<String>,
    /// The version last loaded or saved. Use 0 to create the draft.
    version: i32,
    content: StaffingContent,
    /// The assistant proposed this content and the manager confirmed it. This records
    /// an audit event and can only change a draft that was never submitted.
    #[serde(default)]
    assisted: bool,
}

#[derive(Deserialize, ToSchema)]
pub(crate) struct SubmitDraft {
    version: i32,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Issue {
    /// Dotted form path, for example `vacancies.0.count`.
    path: String,
    message: String,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct InvalidStaffing {
    issues: Vec<Issue>,
}

pub(crate) enum Rejection {
    Status(StatusCode),
    Invalid(Vec<Issue>),
}

impl IntoResponse for Rejection {
    fn into_response(self) -> Response {
        match self {
            Self::Status(status) => status.into_response(),
            Self::Invalid(issues) => (
                StatusCode::UNPROCESSABLE_ENTITY,
                Json(InvalidStaffing { issues }),
            )
                .into_response(),
        }
    }
}

impl From<StatusCode> for Rejection {
    fn from(status: StatusCode) -> Self {
        Self::Status(status)
    }
}

impl From<sqlx::Error> for Rejection {
    fn from(error: sqlx::Error) -> Self {
        // PostgreSQL cannot store a null character in jsonb.
        let unstorable = error
            .as_database_error()
            .is_some_and(|e| e.code().as_deref() == Some("22P05"));
        Self::Status(if unstorable {
            StatusCode::BAD_REQUEST
        } else {
            StatusCode::SERVICE_UNAVAILABLE
        })
    }
}

type Outcome<T> = Result<Json<T>, Rejection>;

/// Keeps 422 for validation issues. Axum also uses it for malformed bodies.
fn body<T>(body: Result<Json<T>, JsonRejection>) -> Result<T, StatusCode> {
    body.map(|Json(value)| value).map_err(|error| {
        if error.status() == StatusCode::PAYLOAD_TOO_LARGE {
            StatusCode::PAYLOAD_TOO_LARGE
        } else {
            StatusCode::BAD_REQUEST
        }
    })
}

/// Algeria stays on UTC+1 all year.
fn today() -> NaiveDate {
    (Utc::now() + TimeDelta::hours(1)).date_naive()
}

pub(crate) fn key(text: &str) -> String {
    text.nfc()
        .collect::<String>()
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

impl StaffingContent {
    /// Trims entries and drops leading zeros. The manager's draft keeps the original text.
    fn normalized(mut self) -> Self {
        let trim = |text: &mut String| *text = text.trim().to_owned();
        trim(&mut self.job_title);
        trim(&mut self.department);
        trim(&mut self.justification);
        self.responsibilities.iter_mut().for_each(trim);
        self.essential.iter_mut().for_each(trim);
        self.preferred.iter_mut().for_each(trim);
        self.trainable.iter_mut().for_each(trim);
        for row in &mut self.vacancies {
            trim(&mut row.location);
            row.count = row.count.trim_start_matches('0').to_owned();
        }
        for row in &mut self.criteria {
            trim(&mut row.skill);
            trim(&mut row.criterion);
            row.anchors.iter_mut().for_each(trim);
        }
        self
    }

    /// Mirrors `requestSchema` in the web form. Expects normalized content.
    /// Gaps in the evaluation grid are advisory because the rubric is finalized after approval.
    fn issues(&self) -> Vec<Issue> {
        let mut issues = Vec::new();
        let mut add = |path: String, message: &str| {
            issues.push(Issue {
                path,
                message: message.to_owned(),
            });
        };
        for (path, value, message) in [
            ("jobTitle", &self.job_title, "Enter a job title."),
            ("department", &self.department, "Enter a department."),
            (
                "justification",
                &self.justification,
                "Explain why you need to hire.",
            ),
        ] {
            if value.is_empty() {
                add(path.into(), message);
            }
        }
        // Parsing alone would also accept a date without zero padding.
        let date = NaiveDate::parse_from_str(&self.target_date, "%Y-%m-%d");
        match date {
            Ok(date) if date.to_string() == self.target_date => {
                if date < today() {
                    add("targetDate".into(), "Choose today or a later date.");
                }
            }
            _ => add("targetDate".into(), "Choose a target date."),
        }

        if self.vacancies.is_empty() {
            add("vacancies".into(), "Add a location.");
        }
        let mut sites = HashSet::new();
        for (i, row) in self.vacancies.iter().enumerate() {
            let path = format!("vacancies.{i}.location");
            if row.location.is_empty() {
                add(path, "Enter a location.");
            } else if !sites.insert(key(&row.location)) {
                add(path, "This location is already listed.");
            }
            let path = format!("vacancies.{i}.count");
            if row.count.is_empty() || !row.count.bytes().all(|b| b.is_ascii_digit()) {
                add(path, "Enter a whole number of 1 or more.");
            } else if row.count.len() > 6 {
                add(path, "Enter 999,999 or fewer.");
            }
        }

        if self.responsibilities.is_empty() {
            add("responsibilities".into(), "Describe the responsibilities.");
        }
        for (i, duty) in self.responsibilities.iter().enumerate() {
            if duty.is_empty() {
                add(
                    format!("responsibilities.{i}"),
                    "Describe the responsibilities.",
                );
            }
        }
        if self.essential.is_empty() {
            add("essential".into(), "Enter the skills needed on day one.");
        }
        let mut skills = HashSet::new();
        for (category, list) in [
            ("essential", &self.essential),
            ("preferred", &self.preferred),
            ("trainable", &self.trainable),
        ] {
            for (i, skill) in list.iter().enumerate() {
                if skill.is_empty() {
                    add(format!("{category}.{i}"), "Enter a skill or remove it.");
                } else if !skills.insert(key(skill)) {
                    add(
                        format!("{category}.{i}"),
                        &format!("List {skill} in one skill category only."),
                    );
                }
            }
        }
        for (i, row) in self.criteria.iter().enumerate() {
            if row.skill.is_empty() || row.criterion.is_empty() || row.anchors.len() != 5 {
                add(
                    format!("criteria.{i}"),
                    "Complete or remove this criterion.",
                );
            }
        }
        issues
    }
}

#[derive(sqlx::FromRow)]
struct Row {
    #[sqlx(flatten)]
    activity: PreparationActivity,
    id: Uuid,
    status: StaffingStatus,
    version: i32,
    updated_at: DateTime<Utc>,
    reply: Option<String>,
    history: Jsonb<Vec<ReviewEntry>>,
    revision: Option<i32>,
    content: Jsonb<StaffingContent>,
    submitted_at: Option<DateTime<Utc>>,
    submitted_by: Option<String>,
}

impl Row {
    /// HR always reads the submitted revision, never the manager's working draft.
    fn record(self) -> StaffingRecord {
        let submission = match (self.revision, self.submitted_by, self.submitted_at) {
            (Some(revision), Some(submitted_by), Some(submitted_at)) => Some(Submission {
                revision,
                submitted_by,
                submitted_at,
            }),
            _ => None,
        };
        StaffingRecord {
            id: self.id,
            activity: self.activity,
            status: self.status,
            version: self.version,
            updated_at: self.updated_at,
            content: self.content.0,
            submission,
            history: self.history.0,
            reply: self.reply,
        }
    }
}

impl AppState {
    async fn staffing_reader(&self, headers: &HeaderMap) -> Result<Identity, StatusCode> {
        let Json(user) = self.identity(headers, None).await?;
        match user.role {
            Role::Manager | Role::Hr | Role::Recruiter => Ok(user),
            _ => Err(StatusCode::FORBIDDEN),
        }
    }

    async fn staffing_manager(&self, headers: &HeaderMap) -> Result<Uuid, StatusCode> {
        match self.staffing_reader(headers).await? {
            user if matches!(user.role, Role::Manager) => Ok(user.id),
            _ => Err(StatusCode::FORBIDDEN),
        }
    }

    /// Managers see their own requests. HR sees any request with a submitted revision.
    async fn staffing_rows(
        &self,
        id: Option<Uuid>,
        user: Uuid,
        role: Role,
    ) -> Result<Vec<StaffingRecord>, sqlx::Error> {
        let rows = sqlx::query_as::<_, Row>(include_str!("staffing/records.sql"))
            .bind(id)
            .bind(user)
            .bind(matches!(role, Role::Hr))
            .bind(matches!(role, Role::Recruiter))
            .fetch_all(&self.db)
            .await?;
        Ok(rows.into_iter().map(Row::record).collect())
    }

    async fn staffing_record(
        &self,
        id: Uuid,
        user: Uuid,
        role: Role,
    ) -> Result<StaffingRecord, Rejection> {
        self.staffing_rows(Some(id), user, role)
            .await?
            .pop()
            .ok_or(StatusCode::NOT_FOUND.into())
    }
}

#[utoipa::path(get, path="/v1/staffing-requests", responses((status=200, body=Vec<StaffingSummary>), (status=401), (status=403), (status=503)))]
pub(crate) async fn list_staffing(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Outcome<Vec<StaffingSummary>> {
    let user = state.staffing_reader(&headers).await?;
    let records = state.staffing_rows(None, user.id, user.role).await?;
    Ok(Json(
        records
            .into_iter()
            .map(|record| StaffingSummary {
                id: record.id,
                vacancies: record.content.vacancies,
                target_date: record.content.target_date,
                status: record.status,
                job_title: record.content.job_title,
                department: record.content.department,
                updated_at: record.updated_at,
                submission: record.submission,
                activity: record.activity,
            })
            .collect(),
    ))
}

#[utoipa::path(get, path="/v1/staffing-requests/{id}", params(("id" = Uuid, Path)), responses((status=200, body=StaffingRecord), (status=400), (status=401), (status=403), (status=404), (status=503)))]
pub(crate) async fn read_staffing(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Outcome<StaffingRecord> {
    let user = state.staffing_reader(&headers).await?;
    state
        .staffing_record(id, user.id, user.role)
        .await
        .map(Json)
}

/// Creates or updates a draft. The client picks the ID, so a repeated save cannot create a second draft.
#[utoipa::path(put, path="/v1/staffing-requests/{id}", params(("id" = Uuid, Path)), request_body=SaveDraft, responses((status=200, body=StaffingRecord), (status=400), (status=401), (status=403), (status=404), (status=409), (status=413), (status=503)))]
pub(crate) async fn save_staffing(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    draft: Result<Json<SaveDraft>, JsonRejection>,
) -> Outcome<StaffingRecord> {
    let user = state.staffing_manager(&headers).await?;
    let SaveDraft {
        version,
        content,
        reply,
        assisted,
    } = body(draft)?;
    if assisted && version == 0
        || reply
            .as_ref()
            .is_some_and(|r| version == 0 || r.chars().count() > 2000 || r.contains('\0'))
    {
        return Err(StatusCode::BAD_REQUEST.into());
    }
    let query = if version == 0 {
        sqlx::query(
            "INSERT INTO doxa.staffing_requests (id, manager_id, draft) VALUES ($1, $2, $3)
            ON CONFLICT (id) DO NOTHING",
        )
        .bind(id)
        .bind(user)
        .bind(Jsonb(&content))
    } else {
        sqlx::query(
            "UPDATE doxa.staffing_requests
            SET draft = $3,reply=$5, version = version + 1, updated_at = now()
            WHERE id = $1 AND manager_id = $2 AND ((status='clarification' and not $6) or (status='draft' and $5 is null)) AND version = $4",
        )
        .bind(id)
        .bind(user)
        .bind(Jsonb(&content))
        .bind(version)
        .bind(&reply)
        .bind(assisted)
    };
    let mut tx = state.db.begin().await?;
    let saved = query.execute(&mut *tx).await?.rows_affected() == 1;
    if saved && assisted {
        // HR can read this event but not the draft, so it names no content.
        audit::append(
            &mut tx,
            NewEvent {
                actor: user,
                campaign: None,
                category: AuditCategory::Confirmation,
                action: "staffing_request.assistant_edit_confirmed",
                resource_type: "staffing_request",
                resource_id: id,
                label: "Staffing request draft",
                revision: None,
                profile: ProfileAt::NotCreated,
                reason: Some("Proposed by the AI assistant and confirmed by the author."),
                source_event: None,
            },
        )
        .await?;
    }
    tx.commit().await?;
    // Never return a newer tab's version as the receipt for this save.
    let current = state.staffing_record(id, user, Role::Manager).await?;
    // A retry after a lost response already holds this content.
    if matches!(
        current.status,
        StaffingStatus::Draft | StaffingStatus::Clarification
    ) && current.reply == reply
        && current.version == version.saturating_add(1)
        && current.content == content
    {
        return Ok(Json(current));
    }
    Err(StatusCode::CONFLICT.into())
}

/// Records the saved draft as a dated revision for HR. Repeating the call returns the same revision.
#[utoipa::path(post, path="/v1/staffing-requests/{id}/submit", params(("id" = Uuid, Path)), request_body=SubmitDraft, responses((status=200, body=StaffingRecord), (status=400), (status=401), (status=403), (status=404), (status=409), (status=422, body=InvalidStaffing), (status=503)))]
pub(crate) async fn submit_staffing(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    request: Result<Json<SubmitDraft>, JsonRejection>,
) -> Outcome<StaffingRecord> {
    let user = state.staffing_manager(&headers).await?;
    let SubmitDraft { version } = body(request)?;
    let mut tx = state.db.begin().await?;
    let (status, current, Jsonb(draft), reply) =
        sqlx::query_as::<_, (StaffingStatus, i32, Jsonb<StaffingContent>, Option<String>)>(
            "SELECT status, version, draft,reply FROM doxa.staffing_requests
            WHERE id = $1 AND manager_id = $2 FOR UPDATE",
        )
        .bind(id)
        .bind(user)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(StatusCode::NOT_FOUND)?;
    if current != version || matches!(status, StaffingStatus::Approved | StaffingStatus::Denied) {
        return Err(StatusCode::CONFLICT.into());
    }
    if matches!(
        status,
        StaffingStatus::Draft | StaffingStatus::Clarification
    ) {
        if status == StaffingStatus::Clarification
            && reply.as_deref().is_none_or(|r| r.trim().is_empty())
        {
            return Err(StatusCode::BAD_REQUEST.into());
        }
        let content = draft.normalized();
        let issues = content.issues();
        if !issues.is_empty() {
            return Err(Rejection::Invalid(issues));
        }
        let revision: i32 = sqlx::query_scalar(
            "INSERT INTO doxa.staffing_request_revisions (request_id, revision, content, submitted_by)
            SELECT $1, coalesce(max(revision), 0) + 1, $2, $3
            FROM doxa.staffing_request_revisions WHERE request_id = $1
            RETURNING revision",
        )
        .bind(id)
        .bind(Jsonb(&content))
        .bind(user)
        .fetch_one(&mut *tx)
        .await?;
        sqlx::query(
            "UPDATE doxa.staffing_requests SET status = 'submitted',reply=null, updated_at = now()
            WHERE id = $1",
        )
        .bind(id)
        .execute(&mut *tx)
        .await?;
        // The justification stays in the revision. The log only names the request.
        let title: String = content.job_title.chars().take(150).collect();
        let label = format!("{title} request");
        let event = NewEvent {
            actor: user,
            campaign: None,
            category: AuditCategory::Change,
            action: "staffing_request.submitted",
            resource_type: "staffing_request",
            resource_id: id,
            label: &label,
            revision: Some(revision),
            profile: ProfileAt::NotCreated,
            reason: None,
            source_event: None,
        };
        if let Some(reply) = reply {
            let question = sqlx::query_scalar(
                "select event_id from doxa.staffing_reviews where request_id=$1 and revision=$2",
            )
            .bind(id)
            .bind(revision - 1)
            .fetch_one(&mut *tx)
            .await?;
            let answer = audit::append(
                &mut tx,
                NewEvent {
                    action: "staffing_request.replied",
                    reason: Some(&reply),
                    source_event: Some(question),
                    ..event
                },
            )
            .await?;
            audit::append(
                &mut tx,
                NewEvent {
                    action: "staffing_request.resubmitted",
                    source_event: Some(answer),
                    ..event
                },
            )
            .await?;
        } else {
            audit::append(&mut tx, event).await?;
        }
    }
    tx.commit().await?;
    state
        .staffing_record(id, user, Role::Manager)
        .await
        .map(Json)
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/staffing-requests", get(list_staffing))
        .route(
            "/v1/staffing-requests/{id}",
            get(read_staffing).put(save_staffing),
        )
        .route("/v1/staffing-requests/{id}/submit", post(submit_staffing))
        .route("/v1/staffing-requests/{id}/review", post(review_staffing))
        .route(
            "/v1/staffing-requests/{id}/preparation",
            get(read_preparation).put(save_preparation),
        )
        .route("/v1/staffing-requests/{id}/launch", post(launch_campaign))
        .route(
            "/v1/staffing-requests/{id}/launch/review",
            post(review_launch),
        )
        .route(
            "/v1/staffing-requests/{id}/launch/revisions",
            post(revise_launch),
        )
        .layer(DefaultBodyLimit::max(256 * 1024))
}

#[cfg(test)]
#[path = "staffing_tests.rs"]
mod tests;
