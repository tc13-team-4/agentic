use crate::{AppState, Role};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, Utc};
use serde::Serialize;
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Serialize, ToSchema)]
pub(crate) struct Inbox {
    viewer: Uuid,
    items: Vec<InboxItem>,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
struct InboxItem {
    request_id: Uuid,
    job_title: String,
    department: String,
    revision: i32,
    /// Set once a launch version exists. A reopened part starts from it.
    launch_version: Option<i32>,
    action: InboxAction,
    since: DateTime<Utc>,
    reminder: bool,
    /// The recruiter's question, for an `inquiry` item.
    #[sqlx(default)]
    inquiry: Option<Uuid>,
    /// The campaign, for a `no_hire` or `close` item.
    #[sqlx(default)]
    campaign: Option<Uuid>,
}

#[derive(Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
enum InboxAction {
    Review,
    Clarify,
    Posting,
    Rubric,
    /// HR decides on a launch version.
    Launch,
    /// The recruiter puts an approved version in use.
    Activate,
    /// The manager answers a recruiter's question about one application.
    Inquiry,
    /// HR or the request's manager approves a proposal to close without a hire.
    #[serde(rename = "no_hire")]
    #[sqlx(rename = "no_hire")]
    NoHire,
    /// HR records the closure both sides approved.
    Close,
}

#[utoipa::path(get,path="/v1/inbox",responses((status=200,body=Inbox),(status=401),(status=403),(status=503)))]
pub(crate) async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Inbox>, StatusCode> {
    let Json(user) = state.identity(&headers, None).await?;
    if matches!(user.role, Role::Candidate) {
        return Err(StatusCode::FORBIDDEN);
    }
    // Anchor wait times to the immutable event that assigned the work, never to
    // draft updates.
    let manager = matches!(user.role, Role::Manager);
    let closing = matches!(user.role, Role::Hr | Role::Manager);
    let mut items = sqlx::query_as::<_, InboxItem>(
        "SELECT r.id AS request_id, v.content->>'jobTitle' AS job_title,
                v.content->>'department' AS department, v.revision,
                CASE r.status WHEN 'submitted' THEN 'review'
                              WHEN 'clarification' THEN 'clarify'
                              WHEN 'approved' THEN CASE
                                WHEN $1='hr' THEN 'launch'
                                WHEN $1='manager' THEN 'rubric'
                                WHEN s.stage='approved' THEN 'activate'
                                ELSE 'posting' END
                END AS action,
                s.revision AS launch_version, w.since,
                now() - w.since >= $3 * interval '1 minute' AS reminder
         FROM doxa.staffing_requests r
         JOIN LATERAL (
             SELECT revision, content, submitted_at FROM doxa.staffing_request_revisions
             WHERE request_id = r.id ORDER BY revision DESC LIMIT 1
         ) v ON true
         LEFT JOIN doxa.staffing_reviews q ON (q.request_id,q.revision)=(r.id,v.revision)
         LEFT JOIN doxa.audit_events e ON e.id=q.event_id
         LEFT JOIN doxa.recruiter_handoffs h ON (h.request_id,h.revision)=(r.id,v.revision)
         LEFT JOIN doxa.preparations p ON (p.request_id,p.revision)=(h.request_id,h.revision)
              AND p.kind=CASE WHEN $1='manager' THEN 'rubric' ELSE 'posting' END
         LEFT JOIN doxa.launch_progress s ON s.request_id=r.id
         LEFT JOIN doxa.launch_packages k ON (k.request_id,k.revision)=(s.request_id,s.revision)
         LEFT JOIN doxa.launch_revisions x ON (x.request_id,x.revision,x.kind)=(s.request_id,s.revision,p.kind)
         LEFT JOIN doxa.audit_events o ON o.id=x.event_id
         CROSS JOIN LATERAL (
             SELECT COALESCE(o.occurred_at,s.changed_at,e.occurred_at,v.submitted_at) AS since
         ) w
         WHERE ($1='hr' AND (r.status='submitted' OR s.stage='review'))
            OR ($1='recruiter' AND s.stage='approved' AND k.posting_by=$2)
            OR ($1='manager' AND r.manager_id=$2 AND r.status='clarification')
            OR (r.status='approved' AND h.request_id IS NOT NULL
                AND ($1='recruiter' OR ($1='manager' AND r.manager_id=$2))
                AND p.submitted_at IS NULL AND (p.owner_id IS NULL OR p.owner_id=$2))
         ORDER BY since, r.id"
    )
    .bind(user.role)
    .bind(user.id)
    .bind(f64::from(state.inbox_delay_minutes))
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
    if manager {
        items.extend(
            sqlx::query_as::<_, InboxItem>(crate::applications::inquiry::INBOX)
                .bind(user.id)
                .bind(f64::from(state.inbox_delay_minutes))
                .fetch_all(&state.db)
                .await
                .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?,
        );
    }
    if closing {
        items.extend(
            sqlx::query_as::<_, InboxItem>(crate::closure::INBOX)
                .bind(if manager { "manager" } else { "hr" })
                .bind(user.id)
                .bind(f64::from(state.inbox_delay_minutes))
                .fetch_all(&state.db)
                .await
                .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?,
        );
        items.sort_by_key(|item| item.since);
    }
    Ok(Json(Inbox {
        viewer: user.id,
        items,
    }))
}
