//! A second opinion: the campaign's recruiter asks the manager of its request one
//! question about one application. The manager opens only that application, and
//! its documents only while the question waits for a reply. Questions and
//! replies are kept, never edited, and both are audited.
use super::{Application, Document, INCOMPLETE, READABLE, unavailable};
use crate::{
    AppState, Identity, Role,
    audit::{self, AuditCategory, NewEvent, ProfileAt},
};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use utoipa::ToSchema;
use uuid::Uuid;

/// Rows for the manager's inbox, in the shape of `InboxItem`. $1 is the
/// manager, $2 the reminder delay in minutes.
pub(crate) const INBOX: &str = "
    select p.request_id, c.title as job_title,
        coalesce(v.content->>'department', '') as department,
        p.profile_version as revision, null::integer as launch_version,
        'inquiry' as action, e.occurred_at as since,
        now() - e.occurred_at >= $2 * interval '1 minute' as reminder, q.id as inquiry
    from doxa.application_inquiries q
    join doxa.applications p on p.id = q.application_id
    join doxa.campaigns c on c.id = p.campaign_id
    join doxa.audit_events e on e.id = q.asked_event_id
    left join lateral (
        select content from doxa.staffing_request_revisions
        where request_id = p.request_id order by revision desc limit 1
    ) v on true
    where q.manager_id = $1 and q.reply_event_id is null";

/// The manager may open documents of an application with an open question
/// addressed to them. Bind the application as $1 and the manager as $3.
pub(crate) const MANAGER_DOCUMENTS: &str = "exists (
    select from doxa.application_inquiries q
    where q.application_id = $1 and q.manager_id = $3 and q.reply_event_id is null)";

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct Inquiry {
    id: Uuid,
    application_id: Uuid,
    /// The archive reference of the application, if imported.
    source_id: Option<String>,
    question: String,
    asked_by: String,
    asked_at: DateTime<Utc>,
    /// The manager the question is addressed to.
    manager: String,
    /// Missing while the question is open.
    reply: Option<String>,
    replied_at: Option<DateTime<Utc>>,
}

const INQUIRY: &str = "
    select q.id, q.application_id, p.source_id, q.question,
        r.display_name as asked_by, a.occurred_at as asked_at,
        m.display_name as manager, q.reply, b.occurred_at as replied_at
    from doxa.application_inquiries q
    join doxa.applications p on p.id = q.application_id
    join doxa.accounts r on r.id = q.recruiter_id
    join doxa.accounts m on m.id = q.manager_id
    join doxa.audit_events a on a.id = q.asked_event_id
    left join doxa.audit_events b on b.id = q.reply_event_id";

/// The questions on a campaign's applications, oldest first.
#[derive(Serialize, ToSchema)]
pub(crate) struct CampaignInquiries {
    /// The caller is the campaign's recruiter and can ask a question.
    can_ask: bool,
    inquiries: Vec<Inquiry>,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct InquiryCampaign {
    id: Uuid,
    reference: String,
    title: String,
}

/// One question with the single application it is about.
#[derive(Serialize, ToSchema)]
pub(crate) struct InquiryContext {
    inquiry: Inquiry,
    campaign: InquiryCampaign,
    /// The manager sees the documents only while the question is open.
    application: Application,
    /// The caller is the addressed manager and the question is open.
    can_reply: bool,
}

#[derive(Deserialize, ToSchema)]
pub(crate) struct QuestionInput {
    /// 1 to 1000 characters.
    question: String,
}

#[derive(Deserialize, ToSchema)]
pub(crate) struct ReplyInput {
    /// 1 to 2000 characters.
    reply: String,
}

/// Trims the text and rejects it when empty, too long or with control characters
/// other than line breaks and tabs.
fn text(value: &str, max: usize) -> Result<&str, StatusCode> {
    let value = value.trim();
    let control = value
        .chars()
        .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'));
    if value.is_empty() || value.chars().count() > max || control {
        return Err(StatusCode::BAD_REQUEST);
    }
    Ok(value)
}

async fn inquiry(db: &mut PgConnection, id: Uuid) -> Result<Inquiry, StatusCode> {
    sqlx::query_as(&format!("{INQUIRY} where q.id = $1"))
        .bind(id)
        .fetch_one(db)
        .await
        .map_err(unavailable)
}

/// Questions on the campaign's applications, for HR and its recruiter.
#[utoipa::path(get, path = "/v1/campaigns/{id}/inquiries", params(("id" = Uuid, Path)), responses((status = 200, body = CampaignInquiries), (status = 401), (status = 403), (status = 404), (status = 503)))]
pub(crate) async fn campaign_inquiries(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<CampaignInquiries>, StatusCode> {
    let user = super::reader(&state, &headers).await?;
    let readable: bool =
        sqlx::query_scalar(&format!("select exists (select {READABLE} and c.id = $3)"))
            .bind(user.id)
            .bind(matches!(user.role, Role::Hr))
            .bind(id)
            .fetch_one(&state.db)
            .await
            .map_err(unavailable)?;
    if !readable {
        return Err(StatusCode::NOT_FOUND);
    }
    let inquiries = sqlx::query_as(&format!(
        "{INQUIRY} where p.campaign_id = $1 order by a.occurred_at, q.id"
    ))
    .bind(id)
    .fetch_all(&state.db)
    .await
    .map_err(unavailable)?;
    Ok(Json(CampaignInquiries {
        can_ask: matches!(user.role, Role::Recruiter),
        inquiries,
    }))
}

#[derive(sqlx::FromRow)]
struct Target {
    campaign_id: Uuid,
    manager_id: Uuid,
    profile_version: i32,
    source_id: Option<String>,
    event_id: i64,
}

fn label(source: &Option<String>, what: &str) -> String {
    match source {
        Some(source) => format!("{source} · {what}"),
        None => format!("Application · {what}"),
    }
}

/// The campaign's recruiter asks the manager of its request about one
/// application. Another application or campaign returns 404, and a question
/// still waiting for a reply on this application returns 409.
#[utoipa::path(post, path = "/v1/applications/{application}/inquiries", params(("application" = Uuid, Path)), request_body = QuestionInput, responses((status = 201, body = Inquiry), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409), (status = 503)))]
pub(crate) async fn ask(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(application): Path<Uuid>,
    Json(input): Json<QuestionInput>,
) -> Result<(StatusCode, Json<Inquiry>), StatusCode> {
    let Json(user) = state.identity(&headers, None).await?;
    if !matches!(user.role, Role::Recruiter) {
        return Err(StatusCode::FORBIDDEN);
    }
    let question = text(&input.question, 1000)?;
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    // Locking the application serializes questions about it.
    let target: Target = sqlx::query_as(
        "select p.campaign_id, r.manager_id, p.profile_version, p.source_id, p.event_id
        from doxa.applications p
        join doxa.campaigns c on c.id = p.campaign_id
        join doxa.launch_packages k
          on (k.request_id, k.revision) = (c.request_id, c.profile_version)
        join doxa.staffing_requests r on r.id = p.request_id
        where p.id = $1 and k.posting_by = $2
        for update of p",
    )
    .bind(application)
    .bind(user.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(unavailable)?
    .ok_or(StatusCode::NOT_FOUND)?;
    let open: bool = sqlx::query_scalar(
        "select exists (select from doxa.application_inquiries
        where application_id = $1 and reply_event_id is null)",
    )
    .bind(application)
    .fetch_one(&mut *tx)
    .await
    .map_err(unavailable)?;
    if open {
        return Err(StatusCode::CONFLICT);
    }
    let event = audit::append(
        &mut tx,
        NewEvent {
            actor: user.id,
            campaign: Some(target.campaign_id),
            // The question shares this application with the manager.
            category: AuditCategory::Access,
            action: "application.opinion_requested",
            resource_type: "application",
            resource_id: application,
            label: &label(&target.source_id, "Manager opinion requested"),
            revision: None,
            profile: ProfileAt::Version(target.profile_version),
            reason: None,
            source_event: Some(target.event_id),
        },
    )
    .await
    .map_err(unavailable)?;
    let id: Uuid = sqlx::query_scalar(
        "insert into doxa.application_inquiries
            (application_id, recruiter_id, manager_id, question, asked_event_id)
        values ($1, $2, $3, $4, $5) returning id",
    )
    .bind(application)
    .bind(user.id)
    .bind(target.manager_id)
    .bind(question)
    .bind(event)
    .fetch_one(&mut *tx)
    .await
    .map_err(unavailable)?;
    let created = inquiry(&mut tx, id).await?;
    tx.commit().await.map_err(unavailable)?;
    Ok((StatusCode::CREATED, Json(created)))
}

#[derive(sqlx::FromRow)]
struct Access {
    application_id: Uuid,
    campaign_id: Uuid,
    manager_id: Uuid,
    open: bool,
    asked_event_id: i64,
    profile_version: i32,
    source_id: Option<String>,
}

/// Finds the inquiry when the caller may read it: the addressed manager, HR, or
/// the campaign's recruiter. Anyone else gets 404.
async fn access(
    db: &mut PgConnection,
    user: &Identity,
    id: Uuid,
    lock: bool,
) -> Result<Access, StatusCode> {
    sqlx::query_as(&format!(
        "select q.application_id, p.campaign_id, q.manager_id,
            q.reply_event_id is null as open, q.asked_event_id, p.profile_version, p.source_id
        from doxa.application_inquiries q
        join doxa.applications p on p.id = q.application_id
        join doxa.campaigns c on c.id = p.campaign_id
        join doxa.launch_packages k
          on (k.request_id, k.revision) = (c.request_id, c.profile_version)
        where q.id = $1 and case $3
          when 'hr' then true
          when 'recruiter' then k.posting_by = $2
          when 'manager' then q.manager_id = $2
          else false
        end{}",
        if lock { " for update of q" } else { "" }
    ))
    .bind(id)
    .bind(user.id)
    .bind(match user.role {
        Role::Hr => "hr",
        Role::Recruiter => "recruiter",
        Role::Manager => "manager",
        _ => "",
    })
    .fetch_optional(db)
    .await
    .map_err(unavailable)?
    .ok_or(StatusCode::NOT_FOUND)
}

fn reads(user: &Identity) -> Result<(), StatusCode> {
    match user.role {
        Role::Hr | Role::Recruiter | Role::Manager => Ok(()),
        _ => Err(StatusCode::FORBIDDEN),
    }
}

/// One question with its application. The addressed manager sees the
/// application's documents only while the question is open.
#[utoipa::path(get, path = "/v1/inquiries/{id}", params(("id" = Uuid, Path)), responses((status = 200, body = InquiryContext), (status = 401), (status = 403), (status = 404), (status = 503)))]
pub(crate) async fn read_inquiry(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<InquiryContext>, StatusCode> {
    let Json(user) = state.identity(&headers, None).await?;
    reads(&user)?;
    let mut db = state.db.acquire().await.map_err(unavailable)?;
    let found = access(&mut db, &user, id, false).await?;
    let manager = matches!(user.role, Role::Manager);
    let campaign = sqlx::query_as("select id, reference, title from doxa.campaigns where id = $1")
        .bind(found.campaign_id)
        .fetch_one(&mut *db)
        .await
        .map_err(unavailable)?;
    let mut application: Application = sqlx::query_as(&format!(
        "select p.id, p.source_id, a.display_name as candidate, p.profile_version, p.status,
            p.screening_version, (select d.profile_version from doxa.screening_decisions d
              where d.application_id = p.id order by d.sequence desc limit 1) as screened_under,
            e.occurred_at as received_at, {INCOMPLETE} as incomplete
        from doxa.applications p
        join doxa.audit_events e on e.id = p.event_id
        left join doxa.accounts a on a.id = p.candidate_id
        where p.id = $1"
    ))
    .bind(found.application_id)
    .fetch_one(&mut *db)
    .await
    .map_err(unavailable)?;
    if !manager || found.open {
        application.documents = sqlx::query_as::<_, Document>(
            "select d.id, d.application_id, d.kind, d.name, d.extraction, d.reason, d.pages,
                d.sha256 is not null as available
            from doxa.application_documents d where d.application_id = $1
            order by d.kind, d.name",
        )
        .bind(found.application_id)
        .fetch_all(&mut *db)
        .await
        .map_err(unavailable)?;
    }
    Ok(Json(InquiryContext {
        inquiry: inquiry(&mut db, id).await?,
        campaign,
        application,
        can_reply: manager && found.open,
    }))
}

/// The addressed manager answers once. The answer closes the question and ends
/// the manager's access to the documents.
#[utoipa::path(post, path = "/v1/inquiries/{id}/reply", params(("id" = Uuid, Path)), request_body = ReplyInput, responses((status = 200, body = Inquiry), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409), (status = 503)))]
pub(crate) async fn reply(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Json(input): Json<ReplyInput>,
) -> Result<Json<Inquiry>, StatusCode> {
    let Json(user) = state.identity(&headers, None).await?;
    if !matches!(user.role, Role::Manager) {
        return Err(StatusCode::FORBIDDEN);
    }
    let answer = text(&input.reply, 2000)?;
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    let found = access(&mut tx, &user, id, true).await?;
    if !found.open || found.manager_id != user.id {
        return Err(StatusCode::CONFLICT);
    }
    let event = audit::append(
        &mut tx,
        NewEvent {
            actor: user.id,
            campaign: Some(found.campaign_id),
            category: AuditCategory::Change,
            action: "application.opinion_given",
            resource_type: "application",
            resource_id: found.application_id,
            label: &label(&found.source_id, "Manager replied"),
            revision: None,
            profile: ProfileAt::Version(found.profile_version),
            reason: None,
            source_event: Some(found.asked_event_id),
        },
    )
    .await
    .map_err(unavailable)?;
    sqlx::query(
        "update doxa.application_inquiries set reply = $2, reply_event_id = $3
        where id = $1 and reply_event_id is null",
    )
    .bind(id)
    .bind(answer)
    .bind(event)
    .execute(&mut *tx)
    .await
    .map_err(unavailable)?;
    let answered = inquiry(&mut tx, id).await?;
    tx.commit().await.map_err(unavailable)?;
    Ok(Json(answered))
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/campaigns/{id}/inquiries", get(campaign_inquiries))
        .route("/v1/applications/{application}/inquiries", post(ask))
        .route("/v1/inquiries/{id}", get(read_inquiry))
        .route("/v1/inquiries/{id}/reply", post(reply))
}

#[cfg(test)]
mod tests {
    use super::text;

    #[test]
    fn questions_are_trimmed_and_bounded() {
        assert_eq!(
            text("  Is the gap explained? \n", 10_000),
            Ok("Is the gap explained?")
        );
        assert_eq!(
            text("Line one\nLine two\ttab", 100),
            Ok("Line one\nLine two\ttab")
        );
        for bad in ["", "   \n", "a\u{0}b", "a\u{1b}b"] {
            assert!(text(bad, 100).is_err(), "{bad:?}");
        }
        assert!(text(&"é".repeat(1000), 1000).is_ok());
        assert!(text(&"é".repeat(1001), 1000).is_err());
    }
}
