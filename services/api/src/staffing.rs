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
}

#[derive(Serialize, ToSchema)]
struct Submission {
    revision: i32,
    submitted_by: String,
    submitted_at: DateTime<Utc>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct StaffingRecord {
    id: Uuid,
    status: StaffingStatus,
    version: i32,
    updated_at: DateTime<Utc>,
    content: StaffingContent,
    submission: Option<Submission>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct StaffingSummary {
    id: Uuid,
    status: StaffingStatus,
    job_title: String,
    department: String,
    updated_at: DateTime<Utc>,
    submission: Option<Submission>,
}

#[derive(Deserialize, ToSchema)]
pub(crate) struct SaveDraft {
    /// The version last loaded or saved. Use 0 to create the draft.
    version: i32,
    content: StaffingContent,
    /// The assistant proposed this content and the manager confirmed it. This records
    /// an audit event and can only change an existing draft.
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

fn key(text: &str) -> String {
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
    id: Uuid,
    status: StaffingStatus,
    version: i32,
    updated_at: DateTime<Utc>,
    draft: Jsonb<StaffingContent>,
    revision: Option<i32>,
    content: Option<Jsonb<StaffingContent>>,
    submitted_at: Option<DateTime<Utc>>,
    submitted_by: Option<String>,
}

impl Row {
    /// HR always reads the submitted revision, never the manager's working draft.
    fn record(self, hr: bool) -> StaffingRecord {
        let submission = match (self.revision, self.submitted_by, self.submitted_at) {
            (Some(revision), Some(submitted_by), Some(submitted_at)) => Some(Submission {
                revision,
                submitted_by,
                submitted_at,
            }),
            _ => None,
        };
        let content = match self.content {
            Some(content) if hr || self.status == StaffingStatus::Submitted => content,
            _ => self.draft,
        };
        StaffingRecord {
            id: self.id,
            status: self.status,
            version: self.version,
            updated_at: self.updated_at,
            content: content.0,
            submission,
        }
    }
}

impl AppState {
    async fn staffing_reader(&self, headers: &HeaderMap) -> Result<(Identity, bool), StatusCode> {
        let Json(user) = self.identity(headers, None).await?;
        match user.role {
            Role::Manager => Ok((user, false)),
            Role::Hr => Ok((user, true)),
            _ => Err(StatusCode::FORBIDDEN),
        }
    }

    async fn staffing_manager(&self, headers: &HeaderMap) -> Result<Uuid, StatusCode> {
        match self.staffing_reader(headers).await? {
            (user, false) => Ok(user.id),
            _ => Err(StatusCode::FORBIDDEN),
        }
    }

    /// Managers see their own requests. HR sees any request with a submitted revision.
    async fn staffing_rows(
        &self,
        id: Option<Uuid>,
        user: Uuid,
        hr: bool,
    ) -> Result<Vec<StaffingRecord>, sqlx::Error> {
        let rows = sqlx::query_as::<_, Row>(
            "SELECT r.id, r.status, r.version, r.updated_at, r.draft,
                v.revision, v.content, v.submitted_at, a.display_name AS submitted_by
            FROM doxa.staffing_requests r
            LEFT JOIN LATERAL (
                SELECT * FROM doxa.staffing_request_revisions
                WHERE request_id = r.id ORDER BY revision DESC LIMIT 1
            ) v ON true
            LEFT JOIN doxa.accounts a ON a.id = v.submitted_by
            WHERE ($1::uuid IS NULL OR r.id = $1)
                AND CASE WHEN $3 THEN v.revision IS NOT NULL ELSE r.manager_id = $2 END
            ORDER BY r.updated_at DESC, r.id",
        )
        .bind(id)
        .bind(user)
        .bind(hr)
        .fetch_all(&self.db)
        .await?;
        Ok(rows.into_iter().map(|row| row.record(hr)).collect())
    }

    async fn staffing_record(
        &self,
        id: Uuid,
        user: Uuid,
        hr: bool,
    ) -> Result<StaffingRecord, Rejection> {
        self.staffing_rows(Some(id), user, hr)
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
    let (user, hr) = state.staffing_reader(&headers).await?;
    let records = state.staffing_rows(None, user.id, hr).await?;
    Ok(Json(
        records
            .into_iter()
            .map(|record| StaffingSummary {
                id: record.id,
                status: record.status,
                job_title: record.content.job_title,
                department: record.content.department,
                updated_at: record.updated_at,
                submission: record.submission,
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
    let (user, hr) = state.staffing_reader(&headers).await?;
    state.staffing_record(id, user.id, hr).await.map(Json)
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
        assisted,
    } = body(draft)?;
    if assisted && version == 0 {
        return Err(StatusCode::BAD_REQUEST.into());
    }
    let mut tx = state.db.begin().await?;
    let query = if version == 0 {
        sqlx::query_as::<_, (i32, DateTime<Utc>)>(
            "INSERT INTO doxa.staffing_requests (id, manager_id, draft) VALUES ($1, $2, $3)
            ON CONFLICT (id) DO NOTHING RETURNING version, updated_at",
        )
        .bind(id)
        .bind(user)
        .bind(Jsonb(&content))
    } else {
        sqlx::query_as(
            "UPDATE doxa.staffing_requests
            SET draft = $3, version = version + 1, updated_at = now()
            WHERE id = $1 AND manager_id = $2 AND status = 'draft' AND version = $4
            RETURNING version, updated_at",
        )
        .bind(id)
        .bind(user)
        .bind(Jsonb(&content))
        .bind(version)
    };
    if let Some((version, updated_at)) = query.fetch_optional(&mut *tx).await? {
        if assisted {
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
        return Ok(Json(StaffingRecord {
            id,
            status: StaffingStatus::Draft,
            version,
            updated_at,
            content,
            submission: None,
        }));
    }
    tx.rollback().await?;
    let current = state.staffing_record(id, user, false).await?;
    // A retry after a lost response already holds this content.
    if current.status == StaffingStatus::Draft && current.content == content {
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
    let (status, current, Jsonb(draft)) =
        sqlx::query_as::<_, (StaffingStatus, i32, Jsonb<StaffingContent>)>(
            "SELECT status, version, draft FROM doxa.staffing_requests
            WHERE id = $1 AND manager_id = $2 FOR UPDATE",
        )
        .bind(id)
        .bind(user)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(StatusCode::NOT_FOUND)?;
    if current != version {
        return Err(StatusCode::CONFLICT.into());
    }
    if status == StaffingStatus::Draft {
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
            "UPDATE doxa.staffing_requests SET status = 'submitted', updated_at = now()
            WHERE id = $1",
        )
        .bind(id)
        .execute(&mut *tx)
        .await?;
        // The justification stays in the revision. The log only names the request.
        let title: String = content.job_title.chars().take(150).collect();
        audit::append(
            &mut tx,
            NewEvent {
                actor: user,
                campaign: None,
                category: AuditCategory::Change,
                action: "staffing_request.submitted",
                resource_type: "staffing_request",
                resource_id: id,
                label: &format!("{title} request"),
                revision: Some(revision),
                profile: ProfileAt::NotCreated,
                reason: None,
                source_event: None,
            },
        )
        .await?;
    }
    tx.commit().await?;
    state.staffing_record(id, user, false).await.map(Json)
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/staffing-requests", get(list_staffing))
        .route(
            "/v1/staffing-requests/{id}",
            get(read_staffing).put(save_staffing),
        )
        .route("/v1/staffing-requests/{id}/submit", post(submit_staffing))
        .layer(DefaultBodyLimit::max(256 * 1024))
}

#[cfg(test)]
#[path = "staffing_tests.rs"]
mod tests;
