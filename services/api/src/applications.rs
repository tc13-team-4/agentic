//! Applications of an active campaign and their private documents. Only HR and
//! the campaign's recruiter can read them. A document is served by this API
//! alone, after checking access again on each request.
pub mod browse;
pub mod import;
pub(crate) mod inquiry;
pub mod screening;

use crate::{
    AppState, Identity, Role,
    audit::{self, AuditCategory, NewEvent, ProfileAt},
};
use axum::{
    Json, Router,
    body::Body,
    extract::{Path, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::Response,
    routing::get,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

fn unavailable(_: sqlx::Error) -> StatusCode {
    StatusCode::SERVICE_UNAVAILABLE
}

/// Campaigns whose applications the reader can open: every active campaign for
/// HR, and those whose current posting a recruiter wrote.
const READABLE: &str = "
    from doxa.campaigns c
    join doxa.launch_packages k on (k.request_id, k.revision) = (c.request_id, c.profile_version)
    where ($2 or k.posting_by = $1)";

/// An application lacks a readable CV with a stored file, or has a document
/// without a file or extracted text.
const INCOMPLETE: &str = "(
    not exists (select from doxa.application_documents d where d.application_id = p.id
      and d.kind = 'cv' and d.extraction = 'readable' and d.sha256 is not null)
    or exists (select from doxa.application_documents d where d.application_id = p.id
      and (d.extraction <> 'readable' or d.sha256 is null)))";

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct CampaignSummary {
    id: Uuid,
    reference: String,
    title: String,
    /// The version the campaign uses now.
    profile_version: i32,
    applications: i64,
    incomplete: i64,
    /// Set once the campaign closed. A closed campaign is not active.
    closed_at: Option<DateTime<Utc>>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct CampaignApplications {
    campaign: CampaignSummary,
    /// Oldest first.
    applications: Vec<Application>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub(crate) enum ApplicationStatus {
    Received,
    Deferred,
    Shortlisted,
    Rejected,
    /// Sent to evaluation. Screening is over.
    Forwarded,
}

#[derive(Clone, Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct Application {
    id: Uuid,
    /// The archive reference of an imported application.
    source_id: Option<String>,
    /// Set only for a known candidate account.
    candidate: Option<String>,
    /// The profile version it was received under.
    profile_version: i32,
    status: ApplicationStatus,
    /// Send it back with a screening decision.
    screening_version: i32,
    /// The campaign's version at the latest screening decision.
    screened_under: Option<i32>,
    received_at: DateTime<Utc>,
    incomplete: bool,
    #[sqlx(skip)]
    documents: Vec<Document>,
}

#[derive(Clone, Copy, PartialEq, Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub(crate) enum DocumentKind {
    Cv,
    Supporting,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub(crate) enum Extraction {
    Readable,
    /// No extractable text, probably a scan.
    NoText,
    Unreadable,
    /// The archive did not contain the file.
    Missing,
}

#[derive(Clone, Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct Document {
    id: Uuid,
    #[serde(skip)]
    application_id: Uuid,
    kind: DocumentKind,
    name: String,
    extraction: Extraction,
    /// A code such as `no_extractable_text` or `not_in_archive`.
    reason: String,
    pages: Option<i32>,
    /// A file is stored and can be opened.
    available: bool,
}

async fn reader(state: &AppState, headers: &HeaderMap) -> Result<Identity, StatusCode> {
    let Json(user) = state.identity(headers, None).await?;
    match user.role {
        Role::Hr | Role::Recruiter => Ok(user),
        _ => Err(StatusCode::FORBIDDEN),
    }
}

async fn summaries(
    state: &AppState,
    user: &Identity,
    campaign: Option<Uuid>,
) -> Result<Vec<CampaignSummary>, StatusCode> {
    sqlx::query_as(&format!(
        "select c.id, c.reference, c.title, c.profile_version, c.closed_at,
            (select count(*) from doxa.applications p where p.campaign_id = c.id) as applications,
            (select count(*) from doxa.applications p where p.campaign_id = c.id
              and {INCOMPLETE}) as incomplete
        {READABLE} and ($3::uuid is null or c.id = $3)
        order by c.reference"
    ))
    .bind(user.id)
    .bind(matches!(user.role, Role::Hr))
    .bind(campaign)
    .fetch_all(&state.db)
    .await
    .map_err(unavailable)
}

/// Active and closed campaigns whose applications the caller can open.
#[utoipa::path(get, path = "/v1/campaigns", responses((status = 200, body = [CampaignSummary]), (status = 401), (status = 403), (status = 503)))]
pub(crate) async fn list_campaigns(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<CampaignSummary>>, StatusCode> {
    let user = reader(&state, &headers).await?;
    summaries(&state, &user, None).await.map(Json)
}

/// The campaign's applications with their documents and incomplete flags.
#[utoipa::path(get, path = "/v1/campaigns/{id}/applications", params(("id" = Uuid, Path)), responses((status = 200, body = CampaignApplications), (status = 401), (status = 403), (status = 404), (status = 503)))]
pub(crate) async fn campaign_applications(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<CampaignApplications>, StatusCode> {
    let user = reader(&state, &headers).await?;
    let campaign = summaries(&state, &user, Some(id))
        .await?
        .pop()
        .ok_or(StatusCode::NOT_FOUND)?;
    let mut applications: Vec<Application> = sqlx::query_as(&format!(
        "select p.id, p.source_id, a.display_name as candidate, p.profile_version, p.status,
            p.screening_version, (select d.profile_version from doxa.screening_decisions d
              where d.application_id = p.id order by d.sequence desc limit 1) as screened_under,
            e.occurred_at as received_at, {INCOMPLETE} as incomplete
        from doxa.applications p
        join doxa.audit_events e on e.id = p.event_id
        left join doxa.accounts a on a.id = p.candidate_id
        where p.campaign_id = $1
        order by e.occurred_at, p.source_id, p.id"
    ))
    .bind(id)
    .fetch_all(&state.db)
    .await
    .map_err(unavailable)?;
    let documents: Vec<Document> = sqlx::query_as(
        "select d.id, d.application_id, d.kind, d.name, d.extraction, d.reason, d.pages,
            d.sha256 is not null as available
        from doxa.application_documents d
        join doxa.applications p on p.id = d.application_id
        where p.campaign_id = $1
        order by d.kind, d.name",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await
    .map_err(unavailable)?;
    for document in documents {
        if let Some(application) = applications
            .iter_mut()
            .find(|a| a.id == document.application_id)
        {
            application.documents.push(document);
        }
    }
    Ok(Json(CampaignApplications {
        campaign,
        applications,
    }))
}

#[derive(sqlx::FromRow)]
struct Opened {
    name: String,
    kind: DocumentKind,
    content: Vec<u8>,
    campaign_id: Uuid,
    profile_version: i32,
    source_id: Option<String>,
    event_id: i64,
}

/// Returns one stored document. Access is checked on every request: HR, the
/// campaign's recruiter, an assessor during an active assignment to this
/// application, a manager while a question about it waits for their reply,
/// or the candidate whose application it is. Anything else gets 404 and no
/// content. Each opening is audited.
#[utoipa::path(get, path = "/v1/applications/{application}/documents/{document}", params(("application" = Uuid, Path), ("document" = Uuid, Path)), responses((status = 200, content_type = "application/pdf", body = Vec<u8>), (status = 401), (status = 403), (status = 404), (status = 503)))]
pub(crate) async fn open_document(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((application, document)): Path<(Uuid, Uuid)>,
) -> Result<Response, StatusCode> {
    let Json(user) = state.identity(&headers, None).await?;
    if !matches!(
        user.role,
        Role::Hr | Role::Recruiter | Role::Assessor | Role::Manager | Role::Candidate
    ) {
        return Err(StatusCode::FORBIDDEN);
    }
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    let opened: Opened = sqlx::query_as(&format!(
        "select d.name, d.kind, f.content, p.campaign_id, p.profile_version, p.source_id,
            p.event_id
        from doxa.application_documents d
        join doxa.document_files f on f.sha256 = d.sha256
        join doxa.applications p on p.id = d.application_id
        join doxa.campaigns c on c.id = p.campaign_id
        join doxa.launch_packages k
          on (k.request_id, k.revision) = (c.request_id, c.profile_version)
        where d.id = $2 and d.application_id = $1 and case $4
          when 'hr' then true
          when 'recruiter' then k.posting_by = $3
          when 'manager' then {}
          when 'candidate' then p.candidate_id = $3
          else exists (
            select from doxa.application_assignments g
            where g.application_id = p.id and g.account_id = $3 and g.revoked_at is null
              and now() >= g.starts_at and now() < g.ends_at)
        end",
        inquiry::MANAGER_DOCUMENTS
    ))
    .bind(application)
    .bind(document)
    .bind(user.id)
    .bind(match user.role {
        Role::Hr => "hr",
        Role::Recruiter => "recruiter",
        Role::Manager => "manager",
        Role::Candidate => "candidate",
        _ => "assessor",
    })
    .fetch_optional(&mut *tx)
    .await
    .map_err(unavailable)?
    .ok_or(StatusCode::NOT_FOUND)?;
    let kind = match opened.kind {
        DocumentKind::Cv => "CV",
        DocumentKind::Supporting => "supporting document",
    };
    let label = match &opened.source_id {
        Some(source) => format!("{source} · {kind} opened"),
        None => format!("Application {kind} opened"),
    };
    audit::append(
        &mut tx,
        NewEvent {
            actor: user.id,
            campaign: Some(opened.campaign_id),
            category: AuditCategory::Access,
            action: "application_document.opened",
            resource_type: "application",
            resource_id: application,
            label: &label,
            revision: None,
            profile: ProfileAt::Version(opened.profile_version),
            reason: None,
            source_event: Some(opened.event_id),
        },
    )
    .await
    .map_err(unavailable)?;
    tx.commit().await.map_err(unavailable)?;
    let mut response = Response::new(Body::from(opened.content));
    let headers = response.headers_mut();
    let fixed = |value: &'static str| HeaderValue::from_static(value);
    headers.insert(header::CONTENT_TYPE, fixed("application/pdf"));
    headers.insert(header::CACHE_CONTROL, fixed("private, no-store"));
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, fixed("nosniff"));
    headers.insert(header::CONTENT_SECURITY_POLICY, fixed("sandbox"));
    // The name is generated and checked by the database, so it is a safe value.
    let disposition = format!("inline; filename=\"{}\"", opened.name);
    headers.insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_str(&disposition).map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?,
    );
    Ok(response)
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/campaigns", get(list_campaigns))
        .route(
            "/v1/campaigns/{id}/applications",
            get(campaign_applications),
        )
        .route(
            "/v1/campaigns/{id}/applications/page",
            get(browse::browse_applications),
        )
        .route(
            "/v1/applications/{application}/documents/{document}",
            get(open_document),
        )
}
