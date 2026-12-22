//! Closing a campaign without finalists. When screening rejected every
//! application, or none arrived, HR or the request's manager proposes a no-hire
//! with a reason. HR and that manager both approve the same proposal version,
//! and HR alone then records the closure. Changing the proposal creates a new
//! version, so earlier approvals no longer count. No interview report or rating
//! is involved.
//!
//! A campaign is closed once `doxa.campaigns.closed_at` is set, next to its
//! `doxa.campaign_closures` record. The database keeps it closed, refuses new or
//! changed applications in it, and reports its launch stage as `closed`.
use crate::{
    AppState, Identity, Role,
    audit::{self, AuditCategory, NewEvent, ProfileAt},
    interviews::access::end_campaign,
};
use axum::{
    Json, Router,
    extract::{Path, State, rejection::JsonRejection},
    http::{HeaderMap, StatusCode},
    routing::{get, post, put},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use utoipa::ToSchema;
use uuid::Uuid;

/// Rows for the inbox, in the shape of `InboxItem`. $1 is the role, $2 the
/// account and $3 the reminder delay in minutes. Whoever still has to approve
/// the latest proposal gets a `no_hire` item, and HR a `close` item once both
/// approved. Nothing is listed while screening would refuse the closure.
pub(crate) const INBOX: &str = "
    select c.request_id, c.title as job_title,
        coalesce(v.content->>'department', '') as department,
        n.version as revision, null::integer as launch_version,
        case when ah.event_id is not null and am.event_id is not null then 'close'
          else 'no_hire' end as action,
        w.since, now() - w.since >= $3 * interval '1 minute' as reminder,
        null::uuid as inquiry, c.id as campaign
    from doxa.no_hire_proposals n
    join doxa.campaigns c on c.id = n.campaign_id
    join doxa.staffing_requests r on r.id = c.request_id
    join doxa.screening_summaries s on s.campaign_id = c.id
    join doxa.audit_events e on e.id = n.event_id
    left join doxa.no_hire_approvals ah
      on (ah.campaign_id, ah.version, ah.role) = (n.campaign_id, n.version, 'hr')
    left join doxa.no_hire_approvals am
      on (am.campaign_id, am.version, am.role) = (n.campaign_id, n.version, 'manager')
    left join doxa.audit_events ae on ae.id = greatest(ah.event_id, am.event_id)
    left join lateral (
        select content from doxa.staffing_request_revisions
        where request_id = c.request_id order by revision desc limit 1
    ) v on true
    cross join lateral (select coalesce(ae.occurred_at, e.occurred_at) as since) w
    where c.closed_at is null and s.closable
      and not exists (select from doxa.no_hire_proposals newer
        where newer.campaign_id = n.campaign_id and newer.version > n.version)
      and (($1 = 'hr' and (ah.event_id is null or am.event_id is not null))
        or ($1 = 'manager' and r.manager_id = $2 and am.event_id is null))";

/// Screening as it stands. Closing without finalists needs `closable`: every
/// application rejected, or none at all.
#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct ScreeningSummary {
    total: i64,
    received: i64,
    deferred: i64,
    shortlisted: i64,
    rejected: i64,
    forwarded: i64,
    /// Received, deferred or shortlisted, and not forwarded.
    unresolved: i64,
    closable: bool,
}

#[derive(Clone, Copy, PartialEq, Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub(crate) enum Approver {
    Hr,
    Manager,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct NoHireApproval {
    role: Approver,
    by: String,
    at: DateTime<Utc>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct NoHireProposal {
    /// Send it back to approve, change or close.
    version: i32,
    reason: String,
    /// Vacancies left unfilled.
    vacancies: i32,
    proposed_by: String,
    proposed_at: DateTime<Utc>,
    /// Approvals of this version only.
    approvals: Vec<NoHireApproval>,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct ClosureRecord {
    /// The proposal version it applied.
    version: i32,
    closed_by: String,
    closed_at: DateTime<Utc>,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct ClosureCampaign {
    id: Uuid,
    reference: String,
    title: String,
    profile_version: i32,
    /// Set once the campaign is closed. It never reopens.
    closed_at: Option<DateTime<Utc>>,
}

/// Where closing without finalists stands. The recruiter sees the summary and
/// the closure, never the proposal or its reason.
#[derive(Serialize, ToSchema)]
pub(crate) struct CampaignClosure {
    campaign: ClosureCampaign,
    summary: ScreeningSummary,
    /// Vacancies of the approved request.
    vacancies: i32,
    /// The latest version. Missing before the first, and for the recruiter.
    proposal: Option<NoHireProposal>,
    closure: Option<ClosureRecord>,
    can_propose: bool,
    /// The caller's role has not approved the latest version yet.
    can_approve: bool,
    can_close: bool,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ProposalInput {
    /// The proposal version the caller saw, 0 when there was none.
    version: i32,
    /// Why nobody is hired. 1 to 2000 characters.
    reason: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct VersionInput {
    /// The proposal version being approved or closed.
    version: i32,
}

fn unavailable(_: sqlx::Error) -> StatusCode {
    StatusCode::SERVICE_UNAVAILABLE
}

fn json<T>(input: Result<Json<T>, JsonRejection>) -> Result<T, StatusCode> {
    input
        .map(|Json(value)| value)
        .map_err(|_| StatusCode::BAD_REQUEST)
}

/// Trims the text and rejects it when empty, too long or with control
/// characters other than line breaks and tabs.
fn reason(value: &str) -> Result<&str, StatusCode> {
    let value = value.trim();
    let control = value
        .chars()
        .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'));
    if value.is_empty() || value.chars().count() > 2000 || control {
        return Err(StatusCode::BAD_REQUEST);
    }
    Ok(value)
}

#[derive(sqlx::FromRow)]
struct Target {
    #[sqlx(flatten)]
    campaign: ClosureCampaign,
    manager_id: Uuid,
    vacancies: i32,
}

fn code(role: &Role) -> &'static str {
    match role {
        Role::Hr => "hr",
        Role::Manager => "manager",
        Role::Recruiter => "recruiter",
        _ => "",
    }
}

/// The active or closed campaign, when the caller may read its closure: HR, the
/// request's manager or the campaign's recruiter. `lock` holds the campaign row,
/// so closure steps and screening changes of one campaign take turns.
async fn target(
    db: &mut PgConnection,
    user: &Identity,
    id: Uuid,
    lock: bool,
) -> Result<Target, StatusCode> {
    sqlx::query_as(&format!(
        "select c.id, c.reference, c.title, c.profile_version, c.closed_at, r.manager_id,
            (select coalesce(sum(case when x->>'count' ~ '^[0-9]{{1,6}}$'
                then (x->>'count')::integer else 0 end), 0)::integer
              from jsonb_array_elements(v.content->'vacancies') x) as vacancies
        from doxa.campaigns c
        join doxa.launch_packages k on (k.request_id, k.revision) = (c.request_id, c.profile_version)
        join doxa.staffing_requests r on r.id = c.request_id
        join doxa.recruiter_handoffs h on h.request_id = c.request_id
        join doxa.staffing_request_revisions v on (v.request_id, v.revision) = (h.request_id, h.revision)
        where c.id = $1 and case $3
          when 'hr' then true
          when 'manager' then r.manager_id = $2
          when 'recruiter' then k.posting_by = $2
          else false
        end{}",
        if lock { " for update of c" } else { "" }
    ))
    .bind(id)
    .bind(user.id)
    .bind(code(&user.role))
    .fetch_optional(db)
    .await
    .map_err(unavailable)?
    .ok_or(StatusCode::NOT_FOUND)
}

async fn summary(db: &mut PgConnection, campaign: Uuid) -> Result<ScreeningSummary, StatusCode> {
    sqlx::query_as(
        "select total, received, deferred, shortlisted, rejected, forwarded, unresolved, closable
        from doxa.screening_summaries where campaign_id = $1",
    )
    .bind(campaign)
    .fetch_one(db)
    .await
    .map_err(unavailable)
}

#[derive(sqlx::FromRow)]
struct Latest {
    version: i32,
    reason: String,
    vacancies: i32,
    proposed_by: String,
    proposed_at: DateTime<Utc>,
    event_id: i64,
}

async fn latest(db: &mut PgConnection, campaign: Uuid) -> Result<Option<Latest>, StatusCode> {
    sqlx::query_as(
        "select n.version, n.reason, n.vacancies, a.display_name as proposed_by,
            e.occurred_at as proposed_at, n.event_id
        from doxa.no_hire_proposals n
        join doxa.accounts a on a.id = n.proposed_by
        join doxa.audit_events e on e.id = n.event_id
        where n.campaign_id = $1 order by n.version desc limit 1",
    )
    .bind(campaign)
    .fetch_optional(db)
    .await
    .map_err(unavailable)
}

async fn approvals(
    db: &mut PgConnection,
    campaign: Uuid,
    version: i32,
) -> Result<Vec<NoHireApproval>, StatusCode> {
    sqlx::query_as(
        "select g.role, a.display_name as by, e.occurred_at as at
        from doxa.no_hire_approvals g
        join doxa.accounts a on a.id = g.approved_by
        join doxa.audit_events e on e.id = g.event_id
        where g.campaign_id = $1 and g.version = $2 order by e.occurred_at, g.role",
    )
    .bind(campaign)
    .bind(version)
    .fetch_all(db)
    .await
    .map_err(unavailable)
}

/// The caller's approver role on this campaign, if any.
fn approver(user: &Identity, target: &Target) -> Option<Approver> {
    match user.role {
        Role::Hr => Some(Approver::Hr),
        Role::Manager if target.manager_id == user.id => Some(Approver::Manager),
        _ => None,
    }
}

async fn view(
    db: &mut PgConnection,
    user: &Identity,
    target: Target,
) -> Result<CampaignClosure, StatusCode> {
    let id = target.campaign.id;
    let summary = summary(db, id).await?;
    let mut proposal = None;
    if let (Some(_), Some(found)) = (approver(user, &target), latest(db, id).await?) {
        proposal = Some(NoHireProposal {
            approvals: approvals(db, id, found.version).await?,
            version: found.version,
            reason: found.reason,
            vacancies: found.vacancies,
            proposed_by: found.proposed_by,
            proposed_at: found.proposed_at,
        });
    }
    let closure: Option<ClosureRecord> = sqlx::query_as(
        "select k.version, a.display_name as closed_by, e.occurred_at as closed_at
        from doxa.campaign_closures k
        join doxa.accounts a on a.id = k.closed_by
        join doxa.audit_events e on e.id = k.event_id
        where k.campaign_id = $1",
    )
    .bind(id)
    .fetch_optional(&mut *db)
    .await
    .map_err(unavailable)?;
    let open = target.campaign.closed_at.is_none() && summary.closable;
    let role = approver(user, &target);
    let approved = |r: Approver| {
        proposal
            .as_ref()
            .is_some_and(|p| p.approvals.iter().any(|a| a.role == r))
    };
    Ok(CampaignClosure {
        can_propose: open && role.is_some() && target.vacancies > 0,
        can_approve: open && proposal.is_some() && role.is_some_and(|r| !approved(r)),
        can_close: open
            && role == Some(Approver::Hr)
            && approved(Approver::Hr)
            && approved(Approver::Manager),
        campaign: target.campaign,
        vacancies: target.vacancies,
        summary,
        proposal,
        closure,
    })
}

/// Locks the campaign and checks it can still close without finalists. A
/// closed campaign is 409; unresolved or forwarded applications are 422.
async fn closable(
    db: &mut PgConnection,
    user: &Identity,
    id: Uuid,
) -> Result<(Target, Approver), StatusCode> {
    let target = target(db, user, id, true).await?;
    let role = approver(user, &target).ok_or(StatusCode::FORBIDDEN)?;
    if target.campaign.closed_at.is_some() {
        return Err(StatusCode::CONFLICT);
    }
    if !summary(db, id).await?.closable {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    Ok((target, role))
}

fn approvers(user: &Identity) -> Result<(), StatusCode> {
    match user.role {
        Role::Hr | Role::Manager => Ok(()),
        _ => Err(StatusCode::FORBIDDEN),
    }
}

fn entry<'a>(
    user: &Identity,
    target: &Target,
    category: AuditCategory,
    action: &'a str,
    label: &'a str,
    version: i32,
) -> NewEvent<'a> {
    NewEvent {
        actor: user.id,
        campaign: Some(target.campaign.id),
        category,
        action,
        resource_type: "campaign",
        resource_id: target.campaign.id,
        label,
        revision: Some(version),
        profile: ProfileAt::Version(target.campaign.profile_version),
        reason: None,
        source_event: None,
    }
}

fn label(target: &Target, what: &str) -> String {
    format!("{:.100} · {what}", target.campaign.title)
}

/// Where closing the campaign without finalists stands. HR, the request's
/// manager and the campaign's recruiter.
#[utoipa::path(get, path = "/v1/campaigns/{id}/closure", params(("id" = Uuid, Path)), responses((status = 200, body = CampaignClosure), (status = 401), (status = 403), (status = 404), (status = 503)))]
pub(crate) async fn read_closure(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<CampaignClosure>, StatusCode> {
    let Json(user) = state.identity(&headers, None).await?;
    if !matches!(user.role, Role::Hr | Role::Manager | Role::Recruiter) {
        return Err(StatusCode::FORBIDDEN);
    }
    let mut db = state.db.acquire().await.map_err(unavailable)?;
    let target = target(&mut db, &user, id, false).await?;
    view(&mut db, &user, target).await.map(Json)
}

/// Proposes closing every unfilled vacancy without a hire, or changes the
/// proposal. Each change is a new version, and approvals of the previous one
/// are voided. HR or the request's manager, from the version they saw.
#[utoipa::path(put, path = "/v1/campaigns/{id}/closure/proposal", params(("id" = Uuid, Path)), request_body = ProposalInput, responses((status = 200, body = CampaignClosure), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409), (status = 422), (status = 503)))]
pub(crate) async fn propose(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<ProposalInput>, JsonRejection>,
) -> Result<Json<CampaignClosure>, StatusCode> {
    let Json(user) = state.identity(&headers, None).await?;
    approvers(&user)?;
    let input = json(input)?;
    let reason = reason(&input.reason)?;
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    let (target, _) = closable(&mut tx, &user, id).await?;
    let previous = latest(&mut tx, id).await?;
    if previous.as_ref().map_or(0, |p| p.version) != input.version {
        return Err(StatusCode::CONFLICT);
    }
    if target.vacancies < 1
        || previous
            .as_ref()
            .is_some_and(|p| p.reason == reason && p.vacancies == target.vacancies)
    {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    let version = input.version + 1;
    let proposed = label(&target, &format!("no-hire proposal V{version}"));
    let source = previous.as_ref().map(|p| p.event_id);
    let event = audit::append(
        &mut tx,
        NewEvent {
            reason: Some(reason),
            source_event: source,
            ..entry(
                &user,
                &target,
                AuditCategory::Version,
                "no_hire.proposed",
                &proposed,
                version,
            )
        },
    )
    .await
    .map_err(unavailable)?;
    sqlx::query(
        "insert into doxa.no_hire_proposals
            (campaign_id, version, reason, vacancies, proposed_by, event_id)
        values ($1, $2, $3, $4, $5, $6)",
    )
    .bind(id)
    .bind(version)
    .bind(reason)
    .bind(target.vacancies)
    .bind(user.id)
    .bind(event)
    .execute(&mut *tx)
    .await
    .map_err(unavailable)?;
    if let Some(previous) = previous {
        let voided = approvals(&mut tx, id, previous.version).await?;
        if !voided.is_empty() {
            let what = format!("no-hire V{} approvals voided", previous.version);
            let note = format!("Replaced by proposal V{version}.");
            audit::append(
                &mut tx,
                NewEvent {
                    reason: Some(&note),
                    source_event: Some(event),
                    ..entry(
                        &user,
                        &target,
                        AuditCategory::Revocation,
                        "no_hire.approvals_voided",
                        &label(&target, &what),
                        previous.version,
                    )
                },
            )
            .await
            .map_err(unavailable)?;
        }
    }
    let result = view(&mut tx, &user, target).await?;
    tx.commit().await.map_err(unavailable)?;
    Ok(Json(result))
}

/// Approves the latest proposal version for the caller's side: HR, or the
/// request's manager. Each side approves a version once.
#[utoipa::path(post, path = "/v1/campaigns/{id}/closure/approvals", params(("id" = Uuid, Path)), request_body = VersionInput, responses((status = 200, body = CampaignClosure), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409), (status = 422), (status = 503)))]
pub(crate) async fn approve(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<VersionInput>, JsonRejection>,
) -> Result<Json<CampaignClosure>, StatusCode> {
    let Json(user) = state.identity(&headers, None).await?;
    approvers(&user)?;
    let input = json(input)?;
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    let (target, role) = closable(&mut tx, &user, id).await?;
    let current = latest(&mut tx, id)
        .await?
        .filter(|p| p.version == input.version)
        .ok_or(StatusCode::CONFLICT)?;
    let done = approvals(&mut tx, id, current.version).await?;
    if done.iter().any(|a| a.role == role) {
        return Err(StatusCode::CONFLICT);
    }
    let what = format!("no-hire V{} approved", current.version);
    let event = audit::append(
        &mut tx,
        NewEvent {
            source_event: Some(current.event_id),
            ..entry(
                &user,
                &target,
                AuditCategory::Decision,
                "no_hire.approved",
                &label(&target, &what),
                current.version,
            )
        },
    )
    .await
    .map_err(unavailable)?;
    sqlx::query(
        "insert into doxa.no_hire_approvals(campaign_id, version, role, approved_by, event_id)
        values ($1, $2, $3, $4, $5)",
    )
    .bind(id)
    .bind(current.version)
    .bind(role)
    .bind(user.id)
    .bind(event)
    .execute(&mut *tx)
    .await
    .map_err(unavailable)?;
    let result = view(&mut tx, &user, target).await?;
    tx.commit().await.map_err(unavailable)?;
    Ok(Json(result))
}

/// Records the closure of a jointly approved no-hire. HR only, with both
/// approvals on the latest version and screening still closable. The campaign
/// is then closed for good.
#[utoipa::path(post, path = "/v1/campaigns/{id}/closure", params(("id" = Uuid, Path)), request_body = VersionInput, responses((status = 200, body = CampaignClosure), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409), (status = 422), (status = 503)))]
pub(crate) async fn close(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<VersionInput>, JsonRejection>,
) -> Result<Json<CampaignClosure>, StatusCode> {
    let Json(user) = state.identity(&headers, None).await?;
    if !matches!(user.role, Role::Hr) {
        return Err(StatusCode::FORBIDDEN);
    }
    let input = json(input)?;
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    let (mut target, _) = closable(&mut tx, &user, id).await?;
    let current = latest(&mut tx, id)
        .await?
        .filter(|p| p.version == input.version)
        .ok_or(StatusCode::CONFLICT)?;
    let done = approvals(&mut tx, id, current.version).await?;
    if done.len() != 2 {
        return Err(StatusCode::CONFLICT);
    }
    let what = format!(
        "closed without hire · {} unfilled · V{}",
        current.vacancies, current.version
    );
    let event = audit::append(
        &mut tx,
        NewEvent {
            source_event: Some(current.event_id),
            ..entry(
                &user,
                &target,
                AuditCategory::Confirmation,
                "campaign.closed",
                &label(&target, &what),
                current.version,
            )
        },
    )
    .await
    .map_err(unavailable)?;
    sqlx::query(
        "insert into doxa.campaign_closures(campaign_id, version, closed_by, event_id)
        values ($1, $2, $3, $4)",
    )
    .bind(id)
    .bind(current.version)
    .bind(user.id)
    .bind(event)
    .execute(&mut *tx)
    .await
    .map_err(unavailable)?;
    target.campaign.closed_at = Some(
        sqlx::query_scalar(
            "update doxa.campaigns set closed_at = e.occurred_at from doxa.audit_events e
            where doxa.campaigns.id = $1 and e.id = $2 returning closed_at",
        )
        .bind(id)
        .bind(event)
        .fetch_one(&mut *tx)
        .await
        .map_err(unavailable)?,
    );
    end_campaign(&mut tx, user.id, id, event).await?;
    let result = view(&mut tx, &user, target).await?;
    tx.commit().await.map_err(unavailable)?;
    Ok(Json(result))
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/campaigns/{id}/closure", get(read_closure).post(close))
        .route("/v1/campaigns/{id}/closure/proposal", put(propose))
        .route("/v1/campaigns/{id}/closure/approvals", post(approve))
}
