//! Append-only audit timeline. Every read checks the HR role and an active grant
//! in the same statement that returns the events.
use crate::{AppState, Role};
use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    routing::get,
};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use utoipa::{IntoParams, ToSchema};
use uuid::Uuid;

const PAGE: usize = 50;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "doxa.audit_category", rename_all = "snake_case")]
pub enum AuditCategory {
    Decision,
    Change,
    Version,
    Confirmation,
    Access,
    Revocation,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "doxa.audit_profile", rename_all = "snake_case")]
pub enum AuditProfile {
    Versioned,
    NotCreated,
    NotApplicable,
    NotRecorded,
}

/// The job profile in force when an event happens.
#[derive(Clone, Copy)]
#[cfg_attr(not(test), allow(dead_code))] // Later workflows use the other variants.
pub enum ProfileAt {
    Version(i32),
    NotCreated,
    NotApplicable,
}

/// Leave out secrets, contact details and document text. `label` identifies the
/// record in the timeline, for example "Account Manager request".
pub struct NewEvent<'a> {
    pub actor: Uuid,
    /// `None` until the record belongs to a campaign.
    pub campaign: Option<Uuid>,
    pub category: AuditCategory,
    /// `record.verb`, for example "staffing_request.submitted".
    pub action: &'a str,
    pub resource_type: &'a str,
    pub resource_id: Uuid,
    pub label: &'a str,
    pub revision: Option<i32>,
    pub profile: ProfileAt,
    pub reason: Option<&'a str>,
    /// The earlier event this one answers or follows.
    pub source_event: Option<i64>,
}

/// Appends an event and returns its ID. Call it as `append(&mut tx, event).await?`
/// in the transaction that makes the change, so both commit or neither does. The
/// actor's name and role are copied from their account. An unknown actor is an error.
pub async fn append(db: &mut PgConnection, event: NewEvent<'_>) -> sqlx::Result<i64> {
    let (profile, version) = match event.profile {
        ProfileAt::Version(version) => (AuditProfile::Versioned, Some(version)),
        ProfileAt::NotCreated => (AuditProfile::NotCreated, None),
        ProfileAt::NotApplicable => (AuditProfile::NotApplicable, None),
    };
    sqlx::query_scalar(
        "INSERT INTO doxa.audit_events(actor_id, actor_name, actor_role, campaign_id, category,
            action, resource_type, resource_id, resource_label, revision, profile,
            profile_version, reason, source_event_id)
        SELECT a.id, a.display_name, a.role, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12
        FROM doxa.accounts a WHERE a.id = $1
        RETURNING id",
    )
    .bind(event.actor)
    .bind(event.campaign)
    .bind(event.category)
    .bind(event.action)
    .bind(event.resource_type)
    .bind(event.resource_id)
    .bind(event.label)
    .bind(event.revision)
    .bind(profile)
    .bind(version)
    .bind(event.reason)
    .bind(event.source_event)
    .fetch_one(db)
    .await
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
struct AuditEvent {
    id: i64,
    occurred_at: DateTime<Utc>,
    /// Missing when the source did not record an author.
    actor_id: Option<Uuid>,
    /// Name and role at the time of the event.
    actor_name: Option<String>,
    actor_role: Option<Role>,
    /// Missing for events recorded before a campaign exists.
    campaign_id: Option<Uuid>,
    campaign_reference: Option<String>,
    campaign_title: Option<String>,
    category: AuditCategory,
    action: String,
    resource_type: String,
    resource_id: Uuid,
    resource_label: Option<String>,
    revision: Option<i32>,
    profile: AuditProfile,
    profile_version: Option<i32>,
    reason: Option<String>,
    /// The earlier event this one follows. Omitted when the reader cannot open it.
    source_event_id: Option<i64>,
    /// The next decision that replaced this one. The replaced event stays in the log.
    superseded_by: Option<i64>,
}

#[derive(Serialize, ToSchema)]
struct AuditPage {
    events: Vec<AuditEvent>,
    /// Pass as `before` to read older events.
    next: Option<i64>,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
struct AuditCampaign {
    id: Uuid,
    reference: String,
    title: String,
}

/// A campaign and the days, in Algiers time, of its first and last recorded events.
#[derive(Serialize, sqlx::FromRow, ToSchema)]
struct CampaignActivity {
    id: Uuid,
    reference: String,
    title: String,
    /// Missing when it was not recorded.
    location: Option<String>,
    /// Missing until an event is recorded.
    first_on: Option<NaiveDate>,
    last_on: Option<NaiveDate>,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
struct AuditActor {
    id: Uuid,
    name: Option<String>,
}

#[derive(Serialize, ToSchema)]
struct AuditFilters {
    campaigns: Vec<AuditCampaign>,
    actors: Vec<AuditActor>,
    actions: Vec<String>,
}

#[derive(Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
struct AuditQuery {
    campaign: Option<Uuid>,
    actor: Option<Uuid>,
    /// Part of the record's name, or its full ID.
    record: Option<String>,
    /// Exact action, for example `staffing_request.approved`.
    event: Option<String>,
    /// First day included, in Algiers time.
    from: Option<NaiveDate>,
    /// Last day included, in Algiers time.
    to: Option<NaiveDate>,
    /// Only events older than this one.
    before: Option<i64>,
}

#[derive(Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
struct CampaignQuery {
    /// Words the title or location must contain, in any order. Case, accents and a
    /// final s do not matter.
    search: Option<String>,
    /// Only campaigns active on or after this day, in Algiers time.
    from: Option<NaiveDate>,
    /// Only campaigns active on or before this day, in Algiers time.
    to: Option<NaiveDate>,
}

/// The only source of events for a reader. $1 is the verified account.
macro_rules! readable {
    ($rest:expr) => {
        concat!(
            "WITH scope AS (
                SELECT g.campaign_id FROM doxa.audit_access g
                JOIN doxa.accounts a ON a.id = g.account_id
                WHERE a.id = $1 AND a.role = 'hr' AND g.revoked_at IS NULL
            ), readable AS (
                SELECT e.* FROM doxa.audit_events e WHERE EXISTS (
                    SELECT FROM scope s WHERE s.campaign_id IS NOT DISTINCT FROM e.campaign_id
                )
            ) ",
            $rest
        )
    };
}

macro_rules! select_events {
    ($rest:expr) => {
        readable!(concat!(
            "SELECT e.id, e.occurred_at, e.actor_id, e.actor_name, e.actor_role, e.campaign_id,
                c.reference AS campaign_reference, c.title AS campaign_title, e.category,
                e.action, e.resource_type, e.resource_id, e.resource_label, e.revision,
                e.profile, e.profile_version, e.reason, s.id AS source_event_id,
                -- A higher revision replaces decisions of the same kind on the same record.
                -- Separate approvals of one revision stand side by side. The campaign must
                -- match, so the reader's grant covers both events.
                (SELECT n.id FROM doxa.audit_events n
                    WHERE n.resource_id = e.resource_id AND n.resource_type = e.resource_type
                        AND n.campaign_id IS NOT DISTINCT FROM e.campaign_id
                        AND e.category IN ('decision', 'version') AND n.category = e.category
                        AND split_part(n.action, '.', 1) = split_part(e.action, '.', 1)
                        AND n.revision > e.revision AND (n.occurred_at, n.id) > (e.occurred_at, e.id)
                    ORDER BY n.occurred_at, n.id LIMIT 1) AS superseded_by
            FROM readable e LEFT JOIN doxa.campaigns c ON c.id = e.campaign_id
            LEFT JOIN readable s ON s.id = e.source_event_id ",
            $rest
        ))
    };
}

macro_rules! select_campaigns {
    ($rest:expr) => {
        readable!(concat!(
            "SELECT c.id, c.reference, c.title, c.location, a.first_on, a.last_on
            FROM doxa.campaigns c JOIN scope s ON s.campaign_id = c.id
            LEFT JOIN (SELECT campaign_id,
                    (min(occurred_at) AT TIME ZONE 'Africa/Algiers')::date AS first_on,
                    (max(occurred_at) AT TIME ZONE 'Africa/Algiers')::date AS last_on
                FROM readable GROUP BY campaign_id) a ON a.campaign_id = c.id ",
            $rest
        ))
    };
}

/// Lower case without accents.
macro_rules! fold {
    ($text:literal) => {
        concat!(
            "lower(regexp_replace(normalize(",
            $text,
            r", NFD), '[\u0300-\u036f]', '', 'g'))"
        )
    };
}

fn unavailable(_: sqlx::Error) -> StatusCode {
    StatusCode::SERVICE_UNAVAILABLE
}

/// Verifies the session, the HR role and a grant, for `campaign` if one is named.
/// An unknown campaign and a restricted one give the same answer.
async fn reader(
    state: &AppState,
    headers: &HeaderMap,
    campaign: Option<Uuid>,
) -> Result<Uuid, StatusCode> {
    let Json(user) = state.identity(headers, None).await?;
    if !matches!(user.role, Role::Hr) {
        return Err(StatusCode::FORBIDDEN);
    }
    let granted: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT FROM doxa.audit_access
        WHERE account_id = $1 AND revoked_at IS NULL AND ($2::uuid IS NULL OR campaign_id = $2))",
    )
    .bind(user.id)
    .bind(campaign)
    .fetch_one(&state.db)
    .await
    .map_err(unavailable)?;
    granted.then_some(user.id).ok_or(StatusCode::FORBIDDEN)
}

#[utoipa::path(get, path="/v1/audit/events", params(AuditQuery), responses((status=200, body=AuditPage), (status=400), (status=401), (status=403), (status=503)))]
async fn events(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<AuditQuery>,
) -> Result<Json<AuditPage>, StatusCode> {
    let reader = reader(&state, &headers, query.campaign).await?;
    let mut events = sqlx::query_as::<_, AuditEvent>(select_events!(
        "WHERE ($2::uuid IS NULL OR e.campaign_id = $2)
            AND ($3::uuid IS NULL OR e.actor_id = $3)
            AND ($4::text IS NULL OR strpos(lower(e.resource_label), lower($4)) > 0
                OR e.resource_id::text = lower($4))
            AND ($5::text IS NULL OR e.action = $5)
            AND ($6::date IS NULL OR e.occurred_at >= $6::timestamp AT TIME ZONE 'Africa/Algiers')
            AND ($7::date IS NULL OR e.occurred_at < ($7 + 1)::timestamp AT TIME ZONE 'Africa/Algiers')
            AND ($8::bigint IS NULL OR (e.occurred_at, e.id) <
                (SELECT b.occurred_at, b.id FROM readable b WHERE b.id = $8))
        ORDER BY e.occurred_at DESC, e.id DESC LIMIT $9"
    ))
    .bind(reader)
    .bind(query.campaign)
    .bind(query.actor)
    .bind(query.record)
    .bind(query.event)
    .bind(query.from)
    .bind(query.to)
    .bind(query.before)
    .bind(PAGE as i64 + 1)
    .fetch_all(&state.db)
    .await
    .map_err(unavailable)?;
    let more = events.len() > PAGE;
    events.truncate(PAGE);
    let next = events.last().filter(|_| more).map(|event| event.id);
    Ok(Json(AuditPage { events, next }))
}

#[utoipa::path(get, path="/v1/audit/events/{id}", params(("id" = i64, Path)), responses((status=200, body=AuditEvent), (status=400), (status=401), (status=403), (status=404), (status=503)))]
async fn event(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> Result<Json<AuditEvent>, StatusCode> {
    let reader = reader(&state, &headers, None).await?;
    sqlx::query_as(select_events!("WHERE e.id = $2"))
        .bind(reader)
        .bind(id)
        .fetch_optional(&state.db)
        .await
        .map_err(unavailable)?
        .map(Json)
        .ok_or(StatusCode::NOT_FOUND)
}

#[utoipa::path(get, path="/v1/audit/filters", responses((status=200, body=AuditFilters), (status=401), (status=403), (status=503)))]
async fn filters(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<AuditFilters>, StatusCode> {
    let reader = reader(&state, &headers, None).await?;
    let campaigns = sqlx::query_as(readable!(
        "SELECT c.id, c.reference, c.title FROM doxa.campaigns c
        JOIN scope s ON s.campaign_id = c.id ORDER BY c.title, c.reference"
    ))
    .bind(reader)
    .fetch_all(&state.db)
    .await
    .map_err(unavailable)?;
    let actors = sqlx::query_as(readable!(
        "SELECT * FROM (SELECT DISTINCT ON (actor_id) actor_id AS id, actor_name AS name
            FROM readable WHERE actor_id IS NOT NULL
            ORDER BY actor_id, occurred_at DESC, id DESC) latest ORDER BY name, id"
    ))
    .bind(reader)
    .fetch_all(&state.db)
    .await
    .map_err(unavailable)?;
    let actions = sqlx::query_scalar(readable!(
        "SELECT DISTINCT action FROM readable ORDER BY action"
    ))
    .bind(reader)
    .fetch_all(&state.db)
    .await
    .map_err(unavailable)?;
    Ok(Json(AuditFilters {
        campaigns,
        actors,
        actions,
    }))
}

/// Only campaigns whose log the reader may open. Nothing says that others match.
#[utoipa::path(get, path="/v1/audit/campaigns", params(CampaignQuery), responses((status=200, body=Vec<CampaignActivity>), (status=400), (status=401), (status=403), (status=503)))]
async fn campaigns(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<CampaignQuery>,
) -> Result<Json<Vec<CampaignActivity>>, StatusCode> {
    let reader = reader(&state, &headers, None).await?;
    let words = query.search.map(|search| {
        search
            .split(|c: char| !c.is_alphanumeric())
            .filter(|word| !word.is_empty())
            .map(str::to_owned)
            .collect::<Vec<_>>()
    });
    if words.as_ref().is_some_and(Vec::is_empty) {
        return Err(StatusCode::BAD_REQUEST);
    }
    sqlx::query_as(select_campaigns!(concat!(
        "WHERE NOT EXISTS (SELECT FROM unnest($2::text[]) q(word) WHERE NOT EXISTS (
                SELECT FROM regexp_split_to_table(",
        fold!("concat_ws(' ', c.title, c.location)"),
        ", '[[:space:][:punct:]]+') t(word)
                WHERE rtrim(t.word, 's') = rtrim(",
        fold!("q.word"),
        ", 's')))
            AND ($3::date IS NULL OR a.last_on >= $3)
            AND ($4::date IS NULL OR a.first_on <= $4)
        ORDER BY a.first_on DESC NULLS LAST, c.reference"
    )))
    .bind(reader)
    .bind(words)
    .bind(query.from)
    .bind(query.to)
    .fetch_all(&state.db)
    .await
    .map(Json)
    .map_err(unavailable)
}

/// Unknown and restricted campaigns give the same answer.
#[utoipa::path(get, path="/v1/audit/campaigns/{id}", params(("id" = Uuid, Path)), responses((status=200, body=CampaignActivity), (status=400), (status=401), (status=403), (status=503)))]
async fn campaign(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<CampaignActivity>, StatusCode> {
    let reader = reader(&state, &headers, Some(id)).await?;
    sqlx::query_as(select_campaigns!("WHERE c.id = $2"))
        .bind(reader)
        .bind(id)
        .fetch_optional(&state.db)
        .await
        .map_err(unavailable)?
        .map(Json)
        .ok_or(StatusCode::FORBIDDEN)
}

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/audit/events", get(events))
        .route("/v1/audit/events/{id}", get(event))
        .route("/v1/audit/filters", get(filters))
        .route("/v1/audit/campaigns", get(campaigns))
        .route("/v1/audit/campaigns/{id}", get(campaign))
}

#[cfg(test)]
mod tests;
