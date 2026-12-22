//! Interview planning: one interview per essential skill of each forwarded
//! application, each with one assessor whose declared expertise covers the
//! skill. The coordinator proposes interviews, alone or as a group, with the
//! offered slots, then confirms each invitation once. Assessors keep their own
//! expertise and weekly availability and see only their confirmed interviews.
//!
//! # What later tickets can rely on
//!
//! - An interview is `proposed`, then `confirmed` exactly once. A second
//!   confirmation gets 409, and the database refuses to change a confirmed
//!   interview or its slots. A later status, such as a cancellation, frees the
//!   skill for a new interview (`interviews_one_per_skill`).
//! - Confirming writes `interview.confirmed` (category `confirmation`) on the
//!   application, in the same transaction, with no reason. The candidate
//!   timeline (#22) dates "under review" from such events and reads nothing else.
//! - Confirming creates the `doxa.application_assignments` row from #18, from
//!   the confirmation until three days after the last offered slot ends. That is
//!   what lets the assessor open that application's documents, and nothing else.
//! - The candidate never sees proposals. #28 lets the candidate pick one of the
//!   confirmed interview's `doxa.interview_slots` or ask for another time. It can
//!   narrow the assignment window to the chosen slot and refine "outstanding
//!   evaluations", which counts confirmed interviews whose last slot has ended.
//! - `plan` proposes a whole campaign's interviews and, once the coordinator
//!   confirms, creates and confirms them here through `create` and `confirm_all`.
pub(crate) mod plan;
mod planner;

use crate::{
    AppState, Identity, Role,
    applications::DocumentKind,
    audit::{self, AuditCategory, NewEvent, ProfileAt},
    staffing::key,
};
use axum::{
    Json, Router,
    extract::{Path, Query, State, rejection::JsonRejection},
    http::{HeaderMap, StatusCode},
    routing::{delete, get, post},
};
use chrono::{DateTime, Datelike, Duration, FixedOffset, NaiveDate, NaiveTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, types::Json as Jsonb};
use std::collections::{HashMap, HashSet};
use utoipa::{IntoParams, ToSchema};
use uuid::Uuid;

/// Most applications one group invitation or confirmation covers.
const GROUP: usize = 50;
/// Most slots offered for one interview.
const SLOTS: usize = 10;
/// How long after the last offered slot the assessor keeps access, to evaluate.
const EVALUATION_DAYS: i64 = 3;

/// An interview starts in the future, at most 180 days away.
fn bookable(start: DateTime<Utc>, now: DateTime<Utc>) -> bool {
    start > now && start <= now + Duration::days(180)
}

fn unavailable(_: sqlx::Error) -> StatusCode {
    StatusCode::SERVICE_UNAVAILABLE
}

/// A concurrent proposal for the same skill hits the unique index.
fn written(error: sqlx::Error) -> StatusCode {
    match error.as_database_error().and_then(|e| e.code()) {
        Some(code) if code == "23505" => StatusCode::CONFLICT,
        _ => StatusCode::SERVICE_UNAVAILABLE,
    }
}

fn json<T>(input: Result<Json<T>, JsonRejection>) -> Result<T, StatusCode> {
    input
        .map(|Json(value)| value)
        .map_err(|_| StatusCode::BAD_REQUEST)
}

async fn signed_in(
    state: &AppState,
    headers: &HeaderMap,
    role: Role,
) -> Result<Identity, StatusCode> {
    let Json(user) = state.identity(headers, None).await?;
    if std::mem::discriminant(&user.role) == std::mem::discriminant(&role) {
        Ok(user)
    } else {
        Err(StatusCode::FORBIDDEN)
    }
}

/// Algiers keeps UTC+1 all year.
fn algiers() -> FixedOffset {
    FixedOffset::east_opt(3600).expect("valid offset")
}

#[derive(Clone, Copy, PartialEq, Deserialize, Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "snake_case")]
#[sqlx(type_name = "text", rename_all = "snake_case")]
pub(crate) enum InterviewFormat {
    InPerson,
    Video,
}

#[derive(Clone, Copy, PartialEq, Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub(crate) enum InterviewStatus {
    /// Planned by the coordinator. Nobody else sees it yet.
    Proposed,
    /// The invitation is sent and the assessor has access.
    Confirmed,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct InterviewCampaign {
    id: Uuid,
    reference: String,
    title: String,
}

#[derive(Clone, Serialize, ToSchema)]
pub(crate) struct InterviewApplication {
    id: Uuid,
    source_id: Option<String>,
    /// Set only for a known candidate account.
    candidate: Option<String>,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct Slot {
    #[serde(skip)]
    interview_id: Uuid,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    /// Inside the assessor's declared weekly hours, as they are now.
    within_availability: bool,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Interview {
    id: Uuid,
    status: InterviewStatus,
    campaign: InterviewCampaign,
    application: InterviewApplication,
    skill: String,
    /// The approved profile version whose rubric applies.
    profile_version: i32,
    assessor: InterviewAssessor,
    duration_minutes: i32,
    format: InterviewFormat,
    /// An address, or the meeting link of a video interview.
    location: String,
    preparation: Option<String>,
    /// Offered times, earliest first.
    slots: Vec<Slot>,
    proposed_at: DateTime<Utc>,
    confirmed_at: Option<DateTime<Utc>>,
    /// When the assessor's access to the application ends. Set once confirmed.
    access_ends_at: Option<DateTime<Utc>>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct InterviewAssessor {
    id: Uuid,
    name: String,
}

#[derive(sqlx::FromRow)]
struct Row {
    id: Uuid,
    status: InterviewStatus,
    campaign_id: Uuid,
    reference: String,
    title: String,
    application_id: Uuid,
    source_id: Option<String>,
    candidate: Option<String>,
    skill: String,
    profile_version: i32,
    assessor_id: Uuid,
    assessor_name: String,
    duration_minutes: i32,
    format: InterviewFormat,
    location: String,
    preparation: Option<String>,
    proposed_at: DateTime<Utc>,
    confirmed_at: Option<DateTime<Utc>>,
    access_ends_at: Option<DateTime<Utc>>,
}

/// The interviews with these IDs, earliest first slot first.
async fn load(db: &mut PgConnection, ids: &[Uuid]) -> Result<Vec<Interview>, StatusCode> {
    let rows: Vec<Row> = sqlx::query_as(
        "select i.id, i.status, c.id as campaign_id, c.reference, c.title,
            p.id as application_id, p.source_id, ca.display_name as candidate, i.skill,
            i.profile_version, i.assessor_id, s.display_name as assessor_name,
            i.duration_minutes, i.format, i.location, i.preparation,
            pe.occurred_at as proposed_at, ce.occurred_at as confirmed_at,
            g.ends_at as access_ends_at
        from doxa.interviews i
        join doxa.applications p on p.id = i.application_id
        join doxa.campaigns c on c.id = p.campaign_id
        join doxa.accounts s on s.id = i.assessor_id
        left join doxa.accounts ca on ca.id = p.candidate_id
        join doxa.audit_events pe on pe.id = i.proposed_event_id
        left join doxa.audit_events ce on ce.id = i.confirmed_event_id
        left join doxa.application_assignments g on g.id = i.assignment_id
        where i.id = any($1)
        order by (select min(t.starts_at) from doxa.interview_slots t
          where t.interview_id = i.id), c.reference, p.source_id, i.skill, i.id",
    )
    .bind(ids)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let slots: Vec<Slot> = sqlx::query_as(
        "select t.interview_id, t.starts_at, t.ends_at, exists (
            select from doxa.assessor_availability v
            where v.account_id = i.assessor_id
              and v.weekday = extract(isodow from t.starts_at at time zone 'Africa/Algiers')
              and (t.starts_at at time zone 'Africa/Algiers')::date
                = (t.ends_at at time zone 'Africa/Algiers')::date
              and v.starts <= (t.starts_at at time zone 'Africa/Algiers')::time
              and v.ends >= (t.ends_at at time zone 'Africa/Algiers')::time
          ) as within_availability
        from doxa.interview_slots t join doxa.interviews i on i.id = t.interview_id
        where t.interview_id = any($1) order by t.starts_at",
    )
    .bind(ids)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let mut by_interview: HashMap<Uuid, Vec<Slot>> = HashMap::new();
    for slot in slots {
        by_interview
            .entry(slot.interview_id)
            .or_default()
            .push(slot);
    }
    Ok(rows
        .into_iter()
        .map(|r| Interview {
            slots: by_interview.remove(&r.id).unwrap_or_default(),
            id: r.id,
            status: r.status,
            campaign: InterviewCampaign {
                id: r.campaign_id,
                reference: r.reference,
                title: r.title,
            },
            application: InterviewApplication {
                id: r.application_id,
                source_id: r.source_id,
                candidate: r.candidate,
            },
            skill: r.skill,
            profile_version: r.profile_version,
            assessor: InterviewAssessor {
                id: r.assessor_id,
                name: r.assessor_name,
            },
            duration_minutes: r.duration_minutes,
            format: r.format,
            location: r.location,
            preparation: r.preparation,
            proposed_at: r.proposed_at,
            confirmed_at: r.confirmed_at,
            access_ends_at: r.access_ends_at,
        })
        .collect())
}

// ---------------------------------------------------------------------------
// Assessor expertise and availability

/// Weekly hours in Algiers time.
#[derive(Clone, Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct WeeklyHours {
    /// ISO weekday, 1 for Monday to 7 for Sunday.
    weekday: i16,
    /// `HH:MM`
    starts: String,
    /// `HH:MM`, after `starts` on the same day.
    ends: String,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Expertise {
    skills: Vec<String>,
    /// By weekday, then start.
    availability: Vec<WeeklyHours>,
    /// Essential skills of active campaigns, spelled as the coordinator will match them.
    suggestions: Vec<String>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ExpertiseInput {
    /// Up to 30 skills of 80 characters or fewer, each listed once.
    skills: Vec<String>,
    /// Up to 28 ranges. Ranges on one day cannot overlap.
    availability: Vec<WeeklyHours>,
}

#[derive(sqlx::FromRow)]
struct HoursRow {
    account_id: Uuid,
    weekday: i16,
    starts: NaiveTime,
    ends: NaiveTime,
}

impl HoursRow {
    fn view(&self) -> WeeklyHours {
        WeeklyHours {
            weekday: self.weekday,
            starts: self.starts.format("%H:%M").to_string(),
            ends: self.ends.format("%H:%M").to_string(),
        }
    }
}

async fn hours(db: &mut PgConnection, accounts: &[Uuid]) -> Result<Vec<HoursRow>, StatusCode> {
    sqlx::query_as(
        "select account_id, weekday, starts, ends from doxa.assessor_availability
        where account_id = any($1) order by weekday, starts",
    )
    .bind(accounts)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)
}

/// Distinct essential skills of active campaigns, by key.
async fn campaign_skills(db: &mut PgConnection) -> Result<Vec<String>, StatusCode> {
    let lists: Vec<Jsonb<Vec<String>>> = sqlx::query_scalar(
        "select k.posting->'essential' from doxa.campaigns c
        join doxa.launch_packages k on (k.request_id, k.revision) = (c.request_id, c.profile_version)
        order by c.reference",
    )
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let mut seen = HashSet::new();
    let mut skills: Vec<String> = lists
        .into_iter()
        .flat_map(|Jsonb(list)| list)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && seen.insert(key(s)))
        .collect();
    skills.sort_by_key(|s| key(s));
    Ok(skills)
}

async fn expertise(db: &mut PgConnection, user: Uuid) -> Result<Expertise, StatusCode> {
    let skills = sqlx::query_scalar(
        "select skill from doxa.assessor_skills where account_id = $1 order by skill_key",
    )
    .bind(user)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let availability = hours(db, &[user])
        .await?
        .iter()
        .map(HoursRow::view)
        .collect();
    Ok(Expertise {
        skills,
        availability,
        suggestions: campaign_skills(db).await?,
    })
}

/// The caller's skills and weekly availability. Assessors only.
#[utoipa::path(get, path = "/v1/me/expertise", responses((status = 200, body = Expertise), (status = 401), (status = 403), (status = 503)))]
pub(crate) async fn read_expertise(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Expertise>, StatusCode> {
    let user = signed_in(&state, &headers, Role::Assessor).await?;
    let mut db = state.db.acquire().await.map_err(unavailable)?;
    expertise(&mut db, user.id).await.map(Json)
}

fn time(text: &str) -> Option<NaiveTime> {
    (text.len() == 5)
        .then(|| NaiveTime::parse_from_str(text, "%H:%M").ok())
        .flatten()
}

/// Replaces the caller's skills and availability. Planned interviews keep their
/// assessor. Later proposals and confirmations check the new skills.
#[utoipa::path(put, path = "/v1/me/expertise", request_body = ExpertiseInput, responses((status = 200, body = Expertise), (status = 400), (status = 401), (status = 403), (status = 422), (status = 503)))]
pub(crate) async fn save_expertise(
    State(state): State<AppState>,
    headers: HeaderMap,
    input: Result<Json<ExpertiseInput>, JsonRejection>,
) -> Result<Json<Expertise>, StatusCode> {
    let user = signed_in(&state, &headers, Role::Assessor).await?;
    let input = json(input)?;
    let invalid = Err(StatusCode::UNPROCESSABLE_ENTITY);
    if input.skills.len() > 30 || input.availability.len() > 28 {
        return invalid;
    }
    let mut keys = HashSet::new();
    let mut skills = Vec::new();
    for skill in &input.skills {
        let skill = skill.trim();
        let k = key(skill);
        if skill.is_empty()
            || skill.chars().count() > 80
            || skill.contains('\0')
            || !keys.insert(k.clone())
        {
            return invalid;
        }
        skills.push((skill, k));
    }
    let mut ranges = Vec::new();
    for h in &input.availability {
        let (Some(starts), Some(ends)) = (time(&h.starts), time(&h.ends)) else {
            return invalid;
        };
        if !(1..=7).contains(&h.weekday) || ends <= starts {
            return invalid;
        }
        ranges.push((h.weekday, starts, ends));
    }
    ranges.sort();
    if ranges
        .windows(2)
        .any(|w| w[0].0 == w[1].0 && w[1].1 < w[0].2)
    {
        return invalid;
    }
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    for table in ["assessor_skills", "assessor_availability"] {
        sqlx::query(&format!("delete from doxa.{table} where account_id = $1"))
            .bind(user.id)
            .execute(&mut *tx)
            .await
            .map_err(unavailable)?;
    }
    for (skill, k) in &skills {
        sqlx::query(
            "insert into doxa.assessor_skills(account_id, skill, skill_key) values ($1, $2, $3)",
        )
        .bind(user.id)
        .bind(skill)
        .bind(k)
        .execute(&mut *tx)
        .await
        .map_err(unavailable)?;
    }
    for (weekday, starts, ends) in &ranges {
        sqlx::query(
            "insert into doxa.assessor_availability(account_id, weekday, starts, ends)
            values ($1, $2, $3, $4)",
        )
        .bind(user.id)
        .bind(weekday)
        .bind(starts)
        .bind(ends)
        .execute(&mut *tx)
        .await
        .map_err(unavailable)?;
    }
    audit::append(
        &mut tx,
        NewEvent {
            actor: user.id,
            campaign: None,
            category: AuditCategory::Change,
            action: "assessor_expertise.updated",
            resource_type: "account",
            resource_id: user.id,
            label: "Expertise and availability updated",
            revision: None,
            profile: ProfileAt::NotApplicable,
            reason: None,
            source_event: None,
        },
    )
    .await
    .map_err(unavailable)?;
    let view = expertise(&mut tx, user.id).await?;
    tx.commit().await.map_err(unavailable)?;
    Ok(Json(view))
}

// ---------------------------------------------------------------------------
// The assessor's interviews

#[derive(Serialize, ToSchema)]
pub(crate) struct RubricCriterion {
    criterion: String,
    method: String,
    /// Guidance for scores 1 to 5.
    anchors: Vec<String>,
}

#[derive(Deserialize)]
struct RubricRow {
    skill: String,
    criterion: String,
    method: String,
    anchors: Vec<String>,
}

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
pub(crate) struct Assignment {
    interview: Interview,
    /// The assessor can open the documents now.
    active: bool,
    /// The rubric criteria for this skill, from the interview's profile version.
    criteria: Vec<RubricCriterion>,
    /// Listed only while the assignment is active.
    documents: Vec<AssignedDocument>,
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
        rubric: Jsonb<Vec<RubricRow>>,
    }
    let access: Vec<Access> = sqlx::query_as(
        "select i.id, i.application_id, i.skill_key,
            g.revoked_at is null and now() >= g.starts_at and now() < g.ends_at as active,
            k.rubric
        from doxa.interviews i
        join doxa.application_assignments g on g.id = i.assignment_id
        join doxa.applications p on p.id = i.application_id
        join doxa.campaigns c on c.id = p.campaign_id
        join doxa.launch_packages k on (k.request_id, k.revision) = (c.request_id, i.profile_version)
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
                let criteria = a
                    .rubric
                    .0
                    .into_iter()
                    .filter(|r| key(&r.skill) == a.skill_key)
                    .map(|r| RubricCriterion {
                        criterion: r.criterion,
                        method: r.method,
                        anchors: r.anchors,
                    })
                    .collect();
                Some(Assignment {
                    interview,
                    active: a.active,
                    criteria,
                    documents,
                })
            })
            .collect(),
    ))
}

// ---------------------------------------------------------------------------
// The coordinator's weekly schedule

#[derive(Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub(crate) struct WeekQuery {
    /// Any day of the week to show, in Algiers time. Defaults to this week.
    week: Option<NaiveDate>,
    /// Only this campaign.
    campaign: Option<Uuid>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Unscheduled {
    /// Who must not be in two interviews at once: the candidate's account when
    /// known, since one person can have several applications.
    #[serde(skip)]
    person: Uuid,
    campaign: InterviewCampaign,
    application: InterviewApplication,
    skill: String,
    /// The normalized skill that assessors' `skills[].key` must match.
    skill_key: String,
    forwarded_at: DateTime<Utc>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct AssessorSkill {
    skill: String,
    key: String,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct AssessorOption {
    id: Uuid,
    name: String,
    skills: Vec<AssessorSkill>,
    availability: Vec<WeeklyHours>,
    /// Proposed or confirmed interviews with a slot that has not ended.
    upcoming: i64,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct ScheduleCounts {
    unscheduled: usize,
    pending: usize,
    confirmed: usize,
    outstanding: usize,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Schedule {
    /// Monday of the week shown.
    starts_on: NaiveDate,
    /// Sunday of the week shown.
    ends_on: NaiveDate,
    counts: ScheduleCounts,
    /// Forwarded applications and essential skills that have no interview yet.
    unscheduled: Vec<Unscheduled>,
    /// Proposals waiting for the coordinator's confirmation, any week.
    pending: Vec<Interview>,
    /// Confirmed interviews with an offered slot in this week.
    confirmed: Vec<Interview>,
    /// Confirmed interviews whose last slot has ended, with no evaluation yet.
    outstanding: Vec<Interview>,
    /// Every assessor, for choosing one per interview.
    assessors: Vec<AssessorOption>,
}

#[derive(sqlx::FromRow)]
struct Forwarded {
    campaign_id: Uuid,
    reference: String,
    title: String,
    application_id: Uuid,
    source_id: Option<String>,
    candidate: Option<String>,
    person: Uuid,
    skills: Jsonb<Vec<String>>,
    forwarded_at: DateTime<Utc>,
}

/// Each essential skill of a forwarded application that has no interview yet,
/// first forwarded first.
async fn unscheduled(
    db: &mut PgConnection,
    campaign: Option<Uuid>,
) -> Result<Vec<Unscheduled>, StatusCode> {
    let forwarded: Vec<Forwarded> = sqlx::query_as(
        "select c.id as campaign_id, c.reference, c.title, p.id as application_id, p.source_id,
            a.display_name as candidate, coalesce(p.candidate_id, p.id) as person,
            k.posting->'essential' as skills,
            fe.occurred_at as forwarded_at
        from doxa.applications p
        join doxa.screening_forwards f on f.application_id = p.id
        join doxa.audit_events fe on fe.id = f.event_id
        join doxa.campaigns c on c.id = p.campaign_id
        join doxa.launch_packages k on (k.request_id, k.revision) = (c.request_id, c.profile_version)
        left join doxa.accounts a on a.id = p.candidate_id
        where p.status = 'forwarded' and ($1::uuid is null or c.id = $1)
        order by fe.occurred_at, c.reference, p.source_id, p.id",
    )
    .bind(campaign)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let planned: HashSet<(Uuid, String)> = sqlx::query_as(
        "select application_id, skill_key from doxa.interviews
        where status in ('proposed', 'confirmed')",
    )
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?
    .into_iter()
    .collect();
    let mut unscheduled = Vec::new();
    for f in forwarded {
        let mut seen = HashSet::new();
        for skill in f.skills.0 {
            let skill = skill.trim().to_string();
            let k = key(&skill);
            if skill.is_empty()
                || !seen.insert(k.clone())
                || planned.contains(&(f.application_id, k.clone()))
            {
                continue;
            }
            unscheduled.push(Unscheduled {
                person: f.person,
                campaign: InterviewCampaign {
                    id: f.campaign_id,
                    reference: f.reference.clone(),
                    title: f.title.clone(),
                },
                application: InterviewApplication {
                    id: f.application_id,
                    source_id: f.source_id.clone(),
                    candidate: f.candidate.clone(),
                },
                skill,
                skill_key: k,
                forwarded_at: f.forwarded_at,
            });
        }
    }
    Ok(unscheduled)
}

/// Unscheduled skills of forwarded applications, interviews to confirm, this
/// week's confirmed interviews and evaluations still outstanding. Coordinators only.
#[utoipa::path(get, path = "/v1/interviews/schedule", params(WeekQuery), responses((status = 200, body = Schedule), (status = 400), (status = 401), (status = 403), (status = 503)))]
pub(crate) async fn schedule(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<WeekQuery>,
) -> Result<Json<Schedule>, StatusCode> {
    signed_in(&state, &headers, Role::Coordinator).await?;
    let day = query
        .week
        .unwrap_or_else(|| Utc::now().with_timezone(&algiers()).date_naive());
    let starts_on = day - Duration::days(i64::from(day.weekday().num_days_from_monday()));
    let ends_on = starts_on + Duration::days(6);
    let mut db = state.db.acquire().await.map_err(unavailable)?;

    let unscheduled = unscheduled(&mut db, query.campaign).await?;

    // Each list is chosen by ID, then every interview is loaded once.
    let lists: Vec<(Uuid, bool, bool, bool)> = sqlx::query_as(
        "select i.id, i.status = 'proposed',
            i.status = 'confirmed' and exists (select from doxa.interview_slots t
              where t.interview_id = i.id
                and t.starts_at < ($1::date + 7)::timestamp at time zone 'Africa/Algiers'
                and t.ends_at > $1::date::timestamp at time zone 'Africa/Algiers'),
            coalesce(i.status = 'confirmed' and (select max(t.ends_at)
              from doxa.interview_slots t where t.interview_id = i.id) < now(), false)
        from doxa.interviews i join doxa.applications p on p.id = i.application_id
        where i.status in ('proposed', 'confirmed') and ($2::uuid is null or p.campaign_id = $2)",
    )
    .bind(starts_on)
    .bind(query.campaign)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let ids: Vec<Uuid> = lists
        .iter()
        .filter(|l| l.1 || l.2 || l.3)
        .map(|l| l.0)
        .collect();
    let interviews = load(&mut db, &ids).await?;
    let (mut pending, mut confirmed, mut outstanding) = (Vec::new(), Vec::new(), Vec::new());
    let flags: HashMap<Uuid, (bool, bool, bool)> =
        lists.into_iter().map(|l| (l.0, (l.1, l.2, l.3))).collect();
    for interview in interviews {
        let (proposed, this_week, late) = flags[&interview.id];
        // An interview is in one list at most: outstanding work comes first.
        if proposed {
            pending.push(interview);
        } else if late {
            outstanding.push(interview);
        } else if this_week {
            confirmed.push(interview);
        }
    }

    #[derive(sqlx::FromRow)]
    struct Person {
        id: Uuid,
        name: String,
        upcoming: i64,
    }
    let people: Vec<Person> = sqlx::query_as(
        "select a.id, a.display_name as name, (select count(*) from doxa.interviews i
            where i.assessor_id = a.id and i.status in ('proposed', 'confirmed')
              and exists (select from doxa.interview_slots t
                where t.interview_id = i.id and t.ends_at > now())) as upcoming
        from doxa.accounts a where a.role = 'assessor' order by a.display_name, a.id",
    )
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let accounts: Vec<Uuid> = people.iter().map(|p| p.id).collect();
    let skills: Vec<(Uuid, String, String)> = sqlx::query_as(
        "select account_id, skill, skill_key from doxa.assessor_skills
        where account_id = any($1) order by skill_key",
    )
    .bind(&accounts)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let availability = hours(&mut db, &accounts).await?;
    let assessors = people
        .into_iter()
        .map(|p| AssessorOption {
            skills: skills
                .iter()
                .filter(|s| s.0 == p.id)
                .map(|s| AssessorSkill {
                    skill: s.1.clone(),
                    key: s.2.clone(),
                })
                .collect(),
            availability: availability
                .iter()
                .filter(|h| h.account_id == p.id)
                .map(HoursRow::view)
                .collect(),
            id: p.id,
            name: p.name,
            upcoming: p.upcoming,
        })
        .collect();
    Ok(Json(Schedule {
        starts_on,
        ends_on,
        counts: ScheduleCounts {
            unscheduled: unscheduled.len(),
            pending: pending.len(),
            confirmed: confirmed.len(),
            outstanding: outstanding.len(),
        },
        unscheduled,
        pending,
        confirmed,
        outstanding,
        assessors,
    }))
}

// ---------------------------------------------------------------------------
// Proposing, discarding and confirming

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct InvitationInput {
    /// One application for an individual invitation, or up to 50 for a group.
    /// Each gets its own interview with the same details and offered slots.
    applications: Vec<Uuid>,
    /// One of the essential skills of the campaign's current profile version.
    skill: String,
    /// An assessor whose expertise covers the skill.
    assessor: Uuid,
    /// 15 to 240.
    duration_minutes: i32,
    format: InterviewFormat,
    /// An address, or an `https://` link for a video interview.
    location: String,
    preparation: Option<String>,
    /// One to ten future start times.
    slots: Vec<DateTime<Utc>>,
}

#[derive(sqlx::FromRow)]
struct Planned {
    id: Uuid,
    source_id: Option<String>,
    status: crate::applications::ApplicationStatus,
    forward_event: Option<i64>,
}

/// Proposes one interview per selected application for one skill. Nothing is
/// sent and nobody else sees it until the coordinator confirms. All or nothing:
/// an application that is not forwarded, or already has an interview for this
/// skill, gets 409. Coordinators only.
#[utoipa::path(post, path = "/v1/campaigns/{id}/interviews", operation_id = "propose_interviews", params(("id" = Uuid, Path)), request_body = InvitationInput, responses((status = 200, body = [Interview]), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409), (status = 422), (status = 503)))]
pub(crate) async fn propose(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(campaign): Path<Uuid>,
    input: Result<Json<InvitationInput>, JsonRejection>,
) -> Result<Json<Vec<Interview>>, StatusCode> {
    let user = signed_in(&state, &headers, Role::Coordinator).await?;
    let input = json(input)?;
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    let ids = create(&mut tx, user.id, campaign, &input, None).await?;
    let interviews = load(&mut tx, &ids).await?;
    tx.commit().await.map_err(written)?;
    Ok(Json(interviews))
}

/// Checks and writes the proposals of one invitation. `reason` goes to the audit
/// log. The caller commits.
async fn create(
    tx: &mut PgConnection,
    user: Uuid,
    campaign: Uuid,
    input: &InvitationInput,
    reason: Option<&str>,
) -> Result<Vec<Uuid>, StatusCode> {
    let invalid = Err(StatusCode::UNPROCESSABLE_ENTITY);
    let location = input.location.trim();
    let preparation = input
        .preparation
        .as_deref()
        .map(str::trim)
        .filter(|p| !p.is_empty());
    let unique: HashSet<_> = input.applications.iter().collect();
    let starts: HashSet<_> = input.slots.iter().collect();
    let now = Utc::now();
    if input.applications.is_empty()
        || input.applications.len() > GROUP
        || unique.len() != input.applications.len()
        || !(15..=240).contains(&input.duration_minutes)
        || location.is_empty()
        || location.chars().count() > 500
        || (input.format == InterviewFormat::Video
            && (!location.starts_with("https://") || location.contains(char::is_whitespace)))
        || preparation.is_some_and(|p| p.chars().count() > 2000)
        || [location, preparation.unwrap_or("")]
            .iter()
            .any(|t| t.contains('\0'))
        || input.slots.is_empty()
        || input.slots.len() > SLOTS
        || starts.len() != input.slots.len()
        || input.slots.iter().any(|s| !bookable(*s, now))
    {
        return invalid;
    }
    let (version, Jsonb(essential)): (i32, Jsonb<Vec<String>>) = sqlx::query_as(
        "select c.profile_version, k.posting->'essential' from doxa.campaigns c
        join doxa.launch_packages k on (k.request_id, k.revision) = (c.request_id, c.profile_version)
        where c.id = $1",
    )
    .bind(campaign)
    .fetch_optional(&mut *tx)
    .await
    .map_err(unavailable)?
    .ok_or(StatusCode::NOT_FOUND)?;
    let skill_key = key(&input.skill);
    let Some(skill) = essential
        .iter()
        .map(|s| s.trim())
        .find(|s| key(s) == skill_key)
    else {
        return invalid;
    };
    let eligible: bool = sqlx::query_scalar(
        "select exists (select from doxa.accounts a
          join doxa.assessor_skills s on s.account_id = a.id
          where a.id = $1 and a.role = 'assessor' and s.skill_key = $2)",
    )
    .bind(input.assessor)
    .bind(&skill_key)
    .fetch_one(&mut *tx)
    .await
    .map_err(unavailable)?;
    if !eligible {
        return invalid;
    }
    // The row locks make a simultaneous proposal for the same skill wait.
    let found: Vec<Planned> = sqlx::query_as(
        "select p.id, p.source_id, p.status, f.event_id as forward_event
        from doxa.applications p
        left join doxa.screening_forwards f on f.application_id = p.id
        where p.campaign_id = $1 and p.id = any($2)
        order by p.id for update of p",
    )
    .bind(campaign)
    .bind(&input.applications)
    .fetch_all(&mut *tx)
    .await
    .map_err(unavailable)?;
    if found.len() != input.applications.len() {
        return Err(StatusCode::NOT_FOUND);
    }
    let taken: bool = sqlx::query_scalar(
        "select exists (select from doxa.interviews where application_id = any($1)
          and skill_key = $2 and status in ('proposed', 'confirmed'))",
    )
    .bind(&input.applications)
    .bind(&skill_key)
    .fetch_one(&mut *tx)
    .await
    .map_err(unavailable)?;
    if taken
        || found.iter().any(|p| {
            p.status != crate::applications::ApplicationStatus::Forwarded
                || p.forward_event.is_none()
        })
    {
        return Err(StatusCode::CONFLICT);
    }
    let mut slots = input.slots.clone();
    slots.sort();
    let length = Duration::minutes(i64::from(input.duration_minutes));
    let mut ids = Vec::with_capacity(found.len());
    for p in &found {
        // The event names the interview, so its ID comes first.
        let id: Uuid = sqlx::query_scalar("select gen_random_uuid()")
            .fetch_one(&mut *tx)
            .await
            .map_err(unavailable)?;
        let label = format!(
            "{} · {skill} interview proposed",
            p.source_id.as_deref().unwrap_or("Application")
        );
        let event = audit::append(
            &mut *tx,
            NewEvent {
                actor: user,
                campaign: Some(campaign),
                category: AuditCategory::Change,
                action: "interview.proposed",
                resource_type: "interview",
                resource_id: id,
                label: &label.chars().take(160).collect::<String>(),
                revision: None,
                profile: ProfileAt::Version(version),
                reason,
                source_event: p.forward_event,
            },
        )
        .await
        .map_err(unavailable)?;
        sqlx::query(
            "insert into doxa.interviews(id, application_id, skill, skill_key, profile_version,
                assessor_id, duration_minutes, format, location, preparation, proposed_by,
                proposed_event_id)
            values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
        )
        .bind(id)
        .bind(p.id)
        .bind(skill)
        .bind(&skill_key)
        .bind(version)
        .bind(input.assessor)
        .bind(input.duration_minutes)
        .bind(input.format)
        .bind(location)
        .bind(preparation)
        .bind(user)
        .bind(event)
        .execute(&mut *tx)
        .await
        .map_err(written)?;
        for start in &slots {
            sqlx::query(
                "insert into doxa.interview_slots(interview_id, starts_at, ends_at)
                values ($1, $2, $3)",
            )
            .bind(id)
            .bind(start)
            .bind(*start + length)
            .execute(&mut *tx)
            .await
            .map_err(unavailable)?;
        }
        ids.push(id);
    }
    Ok(ids)
}

/// Discards a proposal so it can be planned again. A confirmed interview gets
/// 409. Coordinators only.
#[utoipa::path(delete, path = "/v1/interviews/{id}", params(("id" = Uuid, Path)), responses((status = 204), (status = 401), (status = 403), (status = 404), (status = 409), (status = 503)))]
pub(crate) async fn discard(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, StatusCode> {
    let user = signed_in(&state, &headers, Role::Coordinator).await?;
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    let (status, campaign, version, label, event): (InterviewStatus, Uuid, i32, String, i64) =
        sqlx::query_as(
            "select i.status, p.campaign_id, i.profile_version,
                coalesce(p.source_id, 'Application') || ' · ' || i.skill
                  || ' interview discarded', i.proposed_event_id
            from doxa.interviews i join doxa.applications p on p.id = i.application_id
            where i.id = $1 for update of i",
        )
        .bind(id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(unavailable)?
        .ok_or(StatusCode::NOT_FOUND)?;
    if status != InterviewStatus::Proposed {
        return Err(StatusCode::CONFLICT);
    }
    audit::append(
        &mut tx,
        NewEvent {
            actor: user.id,
            campaign: Some(campaign),
            category: AuditCategory::Change,
            action: "interview.discarded",
            resource_type: "interview",
            resource_id: id,
            label: &label.chars().take(160).collect::<String>(),
            revision: None,
            profile: ProfileAt::Version(version),
            reason: None,
            source_event: Some(event),
        },
    )
    .await
    .map_err(unavailable)?;
    sqlx::query("delete from doxa.interviews where id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(unavailable)?;
    tx.commit().await.map_err(unavailable)?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ConfirmationInput {
    /// One proposal, or up to 50 confirmed together.
    interviews: Vec<Uuid>,
}

#[derive(sqlx::FromRow)]
struct Locked {
    id: Uuid,
    status: InterviewStatus,
    application_id: Uuid,
    application_status: crate::applications::ApplicationStatus,
    campaign_id: Uuid,
    source_id: Option<String>,
    skill: String,
    profile_version: i32,
    assessor_id: Uuid,
    proposed_event_id: i64,
    eligible: bool,
    first_start: DateTime<Utc>,
    last_end: DateTime<Utc>,
}

/// Sends the selected invitations, all or nothing. Each is confirmed once: an
/// interview already confirmed, an assessor no longer covering the skill or a
/// slot that has started gets 409. Each confirmation gives its assessor access
/// to that application's documents until three days after the last slot, and
/// records `interview.confirmed` on the application. Coordinators only.
#[utoipa::path(post, path = "/v1/interviews/confirmation", request_body = ConfirmationInput, responses((status = 200, body = [Interview]), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409), (status = 422), (status = 503)))]
pub(crate) async fn confirm(
    State(state): State<AppState>,
    headers: HeaderMap,
    input: Result<Json<ConfirmationInput>, JsonRejection>,
) -> Result<Json<Vec<Interview>>, StatusCode> {
    let user = signed_in(&state, &headers, Role::Coordinator).await?;
    let input = json(input)?;
    let unique: HashSet<_> = input.interviews.iter().collect();
    if input.interviews.is_empty()
        || input.interviews.len() > GROUP
        || unique.len() != input.interviews.len()
    {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    confirm_all(&mut tx, user.id, &input.interviews).await?;
    let interviews = load(&mut tx, &input.interviews).await?;
    tx.commit().await.map_err(unavailable)?;
    Ok(Json(interviews))
}

/// Confirms proposals and opens each assessor's access. The caller commits.
async fn confirm_all(
    tx: &mut PgConnection,
    user: Uuid,
    interviews: &[Uuid],
) -> Result<(), StatusCode> {
    // A simultaneous confirmation waits for the lock, then sees `confirmed`.
    let locked: Vec<Locked> = sqlx::query_as(
        "select i.id, i.status, i.application_id, p.status as application_status, p.campaign_id,
            p.source_id, i.skill, i.profile_version, i.assessor_id, i.proposed_event_id,
            exists (select from doxa.assessor_skills s join doxa.accounts a on a.id = s.account_id
              where s.account_id = i.assessor_id and s.skill_key = i.skill_key
                and a.role = 'assessor') as eligible,
            (select min(t.starts_at) from doxa.interview_slots t where t.interview_id = i.id)
              as first_start,
            (select max(t.ends_at) from doxa.interview_slots t where t.interview_id = i.id)
              as last_end
        from doxa.interviews i join doxa.applications p on p.id = i.application_id
        where i.id = any($1) order by i.id for update of i",
    )
    .bind(interviews)
    .fetch_all(&mut *tx)
    .await
    .map_err(unavailable)?;
    if locked.len() != interviews.len() {
        return Err(StatusCode::NOT_FOUND);
    }
    let now = Utc::now();
    if locked.iter().any(|i| {
        i.status != InterviewStatus::Proposed
            || i.application_status != crate::applications::ApplicationStatus::Forwarded
            || !i.eligible
            || i.first_start <= now
    }) {
        return Err(StatusCode::CONFLICT);
    }
    for i in &locked {
        let assignment: i64 = sqlx::query_scalar(
            "insert into doxa.application_assignments(application_id, account_id, starts_at, ends_at)
            values ($1, $2, now(), $3) returning id",
        )
        .bind(i.application_id)
        .bind(i.assessor_id)
        .bind(i.last_end + Duration::days(EVALUATION_DAYS))
        .fetch_one(&mut *tx)
        .await
        .map_err(unavailable)?;
        let label = format!(
            "{} · {} interview confirmed",
            i.source_id.as_deref().unwrap_or("Application"),
            i.skill
        );
        // On the application, so the candidate timeline dates it. No reason is
        // recorded, and the timeline never reads the label.
        let event = audit::append(
            &mut *tx,
            NewEvent {
                actor: user,
                campaign: Some(i.campaign_id),
                category: AuditCategory::Confirmation,
                action: "interview.confirmed",
                resource_type: "application",
                resource_id: i.application_id,
                label: &label.chars().take(160).collect::<String>(),
                revision: None,
                profile: ProfileAt::Version(i.profile_version),
                reason: None,
                source_event: Some(i.proposed_event_id),
            },
        )
        .await
        .map_err(unavailable)?;
        sqlx::query(
            "update doxa.interviews set status = 'confirmed', confirmed_by = $2,
                confirmed_event_id = $3, assignment_id = $4
            where id = $1",
        )
        .bind(i.id)
        .bind(user)
        .bind(event)
        .bind(assignment)
        .execute(&mut *tx)
        .await
        .map_err(unavailable)?;
    }
    Ok(())
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/me/expertise", get(read_expertise).put(save_expertise))
        .route("/v1/me/interviews", get(my_interviews))
        .route("/v1/interviews/schedule", get(schedule))
        .route("/v1/interviews/confirmation", post(confirm))
        .route("/v1/interviews/{id}", delete(discard))
        .route("/v1/campaigns/{id}/interviews", post(propose))
        .merge(plan::routes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn times_are_whole_minutes_in_24_hour_format() {
        assert_eq!(time("09:30"), NaiveTime::from_hms_opt(9, 30, 0));
        for text in ["9:30", "24:00", "09:30:00", "09h30", ""] {
            assert_eq!(time(text), None, "{text}");
        }
    }
}
