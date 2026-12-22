//! The time of each confirmed interview. The candidate chooses one of the
//! offered slots or asks for another time, and the coordinator answers with
//! new slots. Only the candidate's choice makes an appointment, except for an
//! application without a candidate account, such as an imported CV: there the
//! coordinator records the offered slot agreed with the applicant.
//!
//! # What later tickets can rely on
//!
//! - `doxa.appointments` keeps every time an interview had: one `active` at
//!   most, the others `superseded` or `canceled`, each with the audit event that
//!   set it and the one that ended it. Read only `active` rows for reminders,
//!   attendance and evaluations, and read them again just before acting.
//! - The database refuses two overlapping active appointments for one assessor,
//!   or for one candidate across their applications. Call [`lock_people`]
//!   before inserting one, so that a race ends in a constraint error and not in
//!   a deadlock, and map that error with [`booked`].
//! - Every change to an interview's time starts with [`lock`], which serializes
//!   it, and ends with [`fit_access`], which keeps the assessor's document access
//!   until three days after the last time the interview may take place.
//! - New offers replace the open ones. A current appointment stays active until
//!   the candidate confirms another time, so nobody loses a time by asking.
//!   Offering times over a current appointment without a request is a move
//!   (#32) and gets 409 here.
//! - `interview.time_confirmed` (by the candidate), `interview.time_recorded` (by
//!   the coordinator), `interview.time_requested` and `interview.times_offered`
//!   are recorded on the interview, not on the application, so they never reach the candidate timeline. The candidate's
//!   message stays out of the audit log.
use super::{
    EVALUATION_DAYS, Interview, InterviewFormat, TAKEN, json, load, offer_slots, signed_in,
    unavailable, valid_slots,
};
use crate::{
    AppState, Role,
    audit::{self, AuditCategory, NewEvent, ProfileAt},
};
use axum::{
    Json, Router,
    extract::{Path, State, rejection::JsonRejection},
    http::{HeaderMap, StatusCode},
    routing::post,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use std::collections::HashMap;
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Clone, Copy, PartialEq, Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub(crate) enum AppointmentStatus {
    Active,
    /// Replaced by a later time.
    Superseded,
    Canceled,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct Appointment {
    #[serde(skip)]
    interview_id: Uuid,
    pub(super) status: AppointmentStatus,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    confirmed_at: DateTime<Utc>,
}

/// Every appointment of these interviews, latest confirmation first.
pub(super) async fn by_interview(
    db: &mut PgConnection,
    ids: &[Uuid],
) -> Result<HashMap<Uuid, Vec<Appointment>>, StatusCode> {
    let rows: Vec<Appointment> = sqlx::query_as(
        "select a.interview_id, a.status, a.starts_at, a.ends_at, e.occurred_at as confirmed_at
        from doxa.appointments a join doxa.audit_events e on e.id = a.event_id
        where a.interview_id = any($1) order by a.event_id desc",
    )
    .bind(ids)
    .fetch_all(db)
    .await
    .map_err(unavailable)?;
    let mut grouped: HashMap<Uuid, Vec<Appointment>> = HashMap::new();
    for row in rows {
        grouped.entry(row.interview_id).or_default().push(row);
    }
    Ok(grouped)
}

/// A candidate's open request, for the coordinator.
#[derive(Serialize, ToSchema)]
pub(crate) struct TimeRequest {
    interview: Interview,
    /// The candidate's own words.
    message: String,
    requested_at: DateTime<Utc>,
}

/// Requests waiting for new times, oldest first.
pub(super) async fn open_requests(
    db: &mut PgConnection,
    campaign: Option<Uuid>,
) -> Result<Vec<TimeRequest>, StatusCode> {
    let rows: Vec<(Uuid, String, DateTime<Utc>)> = sqlx::query_as(
        "select r.interview_id, r.message, e.occurred_at
        from doxa.appointment_requests r
        join doxa.audit_events e on e.id = r.event_id
        join doxa.interviews i on i.id = r.interview_id
        join doxa.applications p on p.id = i.application_id
        where r.resolved_event_id is null and i.status = 'confirmed' and p.status = 'forwarded'
          and ($1::uuid is null or p.campaign_id = $1)
        order by r.event_id",
    )
    .bind(campaign)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let ids: Vec<Uuid> = rows.iter().map(|r| r.0).collect();
    let mut interviews: HashMap<Uuid, Interview> = load(db, &ids)
        .await?
        .into_iter()
        .map(|i| (i.id, i))
        .collect();
    Ok(rows
        .into_iter()
        .filter_map(|(id, message, requested_at)| {
            Some(TimeRequest {
                interview: interviews.remove(&id)?,
                message,
                requested_at,
            })
        })
        .collect())
}

// ---------------------------------------------------------------------------
// The candidate's view

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct CandidateSlot {
    #[serde(skip)]
    interview_id: Uuid,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct CandidateRequest {
    message: String,
    requested_at: DateTime<Utc>,
}

/// One confirmed interview as its candidate sees it.
#[derive(Serialize, ToSchema)]
pub(crate) struct CandidateInterview {
    id: Uuid,
    #[serde(skip)]
    pub(crate) application_id: Uuid,
    skill: String,
    duration_minutes: i32,
    format: InterviewFormat,
    /// An address, or the meeting link of a video interview.
    location: String,
    preparation: Option<String>,
    /// The time the candidate confirmed.
    appointment: Option<CandidateSlot>,
    /// Times the candidate can choose now, earliest first.
    slots: Vec<CandidateSlot>,
    /// The candidate's request, until it is answered.
    request: Option<CandidateRequest>,
    /// The candidate can ask for another time now.
    can_ask: bool,
}

#[derive(sqlx::FromRow)]
struct CandidateRow {
    id: Uuid,
    application_id: Uuid,
    skill: String,
    duration_minutes: i32,
    format: InterviewFormat,
    location: String,
    preparation: Option<String>,
    forwarded: bool,
    message: Option<String>,
    requested_at: Option<DateTime<Utc>>,
}

/// The confirmed interviews of this candidate's own applications, by skill.
pub(crate) async fn of_candidate(
    db: &mut PgConnection,
    candidate: Uuid,
    application: Option<Uuid>,
    interview: Option<Uuid>,
) -> Result<Vec<CandidateInterview>, StatusCode> {
    let rows: Vec<CandidateRow> = sqlx::query_as(
        "select i.id, i.application_id, i.skill, i.duration_minutes, i.format, i.location,
            i.preparation, p.status = 'forwarded' as forwarded, r.message,
            e.occurred_at as requested_at
        from doxa.interviews i
        join doxa.applications p on p.id = i.application_id
        left join doxa.appointment_requests r
          on r.interview_id = i.id and r.resolved_event_id is null
        left join doxa.audit_events e on e.id = r.event_id
        where p.candidate_id = $1 and i.status = 'confirmed'
          and ($2::uuid is null or p.id = $2) and ($3::uuid is null or i.id = $3)
        order by i.skill_key, i.id",
    )
    .bind(candidate)
    .bind(application)
    .bind(interview)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let ids: Vec<Uuid> = rows.iter().map(|r| r.id).collect();
    let mut appointments: Vec<CandidateSlot> = sqlx::query_as(
        "select interview_id, starts_at, ends_at from doxa.appointments
        where interview_id = any($1) and status = 'active'",
    )
    .bind(&ids)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let mut slots: Vec<CandidateSlot> = sqlx::query_as(&format!(
        "select t.interview_id, t.starts_at, t.ends_at
        from doxa.interview_slots t
        join doxa.interviews i on i.id = t.interview_id
        join doxa.applications p on p.id = i.application_id
        where t.interview_id = any($1) and t.withdrawn_at is null and t.starts_at > now()
          and p.status = 'forwarded' and not {TAKEN}
        order by t.starts_at"
    ))
    .bind(&ids)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let now = Utc::now();
    Ok(rows
        .into_iter()
        .map(|r| {
            let appointment = appointments
                .extract_if(.., |a| a.interview_id == r.id)
                .next();
            CandidateInterview {
                slots: slots.extract_if(.., |s| s.interview_id == r.id).collect(),
                can_ask: r.forwarded
                    && r.message.is_none()
                    && appointment.as_ref().is_none_or(|a| a.starts_at > now),
                appointment,
                request: r
                    .message
                    .zip(r.requested_at)
                    .map(|(message, requested_at)| CandidateRequest {
                        message,
                        requested_at,
                    }),
                id: r.id,
                application_id: r.application_id,
                skill: r.skill,
                duration_minutes: r.duration_minutes,
                format: r.format,
                location: r.location,
                preparation: r.preparation,
            }
        })
        .collect())
}

/// What the candidate should do about these interviews, if anything.
pub(crate) fn next_step(interviews: &[CandidateInterview]) -> Option<&'static str> {
    let now = Utc::now();
    if interviews.iter().any(|i| !i.slots.is_empty()) {
        Some("Choose a time for your interview below, or ask for another one.")
    } else if interviews.iter().any(|i| i.request.is_some()) {
        Some("The coordinator will answer your request for another time here.")
    } else if interviews
        .iter()
        .any(|i| i.appointment.is_none() && i.can_ask)
    {
        Some("No offered time is left for an interview below. Ask for another one.")
    } else if interviews
        .iter()
        .any(|i| i.appointment.as_ref().is_some_and(|a| a.ends_at > now))
    {
        Some("Prepare for your interview. The time and place are below.")
    } else {
        None
    }
}

// ---------------------------------------------------------------------------
// Changing the time

#[derive(sqlx::FromRow)]
struct Target {
    id: Uuid,
    application_id: Uuid,
    assessor_id: Uuid,
    candidate_id: Option<Uuid>,
    campaign_id: Uuid,
    source_id: Option<String>,
    skill: String,
    profile_version: i32,
    duration_minutes: i32,
    confirmed_event_id: i64,
    forwarded: bool,
}

#[derive(sqlx::FromRow)]
struct Current {
    id: Uuid,
    starts_at: DateTime<Utc>,
    event_id: i64,
}

/// An interview being changed, with its state read after the lock.
struct Locked {
    interview: Target,
    appointment: Option<Current>,
    /// The event of the candidate's open request.
    request: Option<i64>,
}

/// Locks a confirmed interview, of this candidate when one is given. Any other
/// interview, a proposal included, is not found.
async fn lock(
    db: &mut PgConnection,
    id: Uuid,
    candidate: Option<Uuid>,
) -> Result<Locked, StatusCode> {
    let interview: Target = sqlx::query_as(
        "select i.id, i.application_id, i.assessor_id, p.candidate_id, p.campaign_id,
            p.source_id, i.skill, i.profile_version, i.duration_minutes, i.confirmed_event_id,
            p.status = 'forwarded' as forwarded
        from doxa.interviews i join doxa.applications p on p.id = i.application_id
        where i.id = $1 and i.status = 'confirmed'
          and ($2::uuid is null or p.candidate_id = $2)
        for update of i for share of p",
    )
    .bind(id)
    .bind(candidate)
    .fetch_optional(&mut *db)
    .await
    .map_err(unavailable)?
    .ok_or(StatusCode::NOT_FOUND)?;
    // Separate statements, so they see what the previous holder committed.
    let appointment = sqlx::query_as(
        "select id, starts_at, event_id from doxa.appointments
        where interview_id = $1 and status = 'active'",
    )
    .bind(id)
    .fetch_optional(&mut *db)
    .await
    .map_err(unavailable)?;
    let request = sqlx::query_scalar(
        "select event_id from doxa.appointment_requests
        where interview_id = $1 and resolved_event_id is null",
    )
    .bind(id)
    .fetch_optional(&mut *db)
    .await
    .map_err(unavailable)?;
    Ok(Locked {
        interview,
        appointment,
        request,
    })
}

/// Makes simultaneous bookings of the same assessor or candidate take turns.
async fn lock_people(db: &mut PgConnection, interview: &Target) -> Result<(), StatusCode> {
    sqlx::query("select from doxa.accounts where id = $1 or id = $2 order by id for no key update")
        .bind(interview.assessor_id)
        .bind(interview.candidate_id)
        .execute(db)
        .await
        .map_err(unavailable)?;
    Ok(())
}

/// The assessor or the candidate already has an appointment at that time.
fn booked(error: sqlx::Error) -> StatusCode {
    match error.as_database_error().and_then(|e| e.code()) {
        Some(code) if code == "23P01" => StatusCode::CONFLICT,
        _ => StatusCode::SERVICE_UNAVAILABLE,
    }
}

/// Ends the assessor's document access three days after the last time the
/// interview may still take place.
async fn fit_access(db: &mut PgConnection, interview: Uuid) -> Result<(), StatusCode> {
    sqlx::query(
        "update doxa.application_assignments g
        set ends_at = t.last_end + make_interval(days => $2)
        from doxa.interviews i, (select max(ends_at) as last_end from doxa.interview_times
          where interview_id = $1) t
        where i.id = $1 and g.id = i.assignment_id",
    )
    .bind(interview)
    .bind(EVALUATION_DAYS as i32)
    .execute(db)
    .await
    .map_err(unavailable)?;
    Ok(())
}

async fn withdraw_offers(db: &mut PgConnection, interview: Uuid) -> Result<(), StatusCode> {
    sqlx::query(
        "update doxa.interview_slots set withdrawn_at = now()
        where interview_id = $1 and withdrawn_at is null",
    )
    .bind(interview)
    .execute(db)
    .await
    .map_err(unavailable)?;
    Ok(())
}

async fn resolve_request(
    db: &mut PgConnection,
    interview: Uuid,
    event: i64,
) -> Result<(), StatusCode> {
    sqlx::query(
        "update doxa.appointment_requests set resolved_event_id = $2
        where interview_id = $1 and resolved_event_id is null",
    )
    .bind(interview)
    .bind(event)
    .execute(db)
    .await
    .map_err(unavailable)?;
    Ok(())
}

async fn record(
    db: &mut PgConnection,
    actor: Uuid,
    interview: &Target,
    category: AuditCategory,
    action: &str,
    what: &str,
    source: i64,
) -> Result<i64, StatusCode> {
    let label = format!(
        "{} · {} {what}",
        interview.source_id.as_deref().unwrap_or("Application"),
        interview.skill
    );
    audit::append(
        db,
        NewEvent {
            actor,
            campaign: Some(interview.campaign_id),
            category,
            action,
            resource_type: "interview",
            resource_id: interview.id,
            label: &label.chars().take(160).collect::<String>(),
            revision: None,
            profile: ProfileAt::Version(interview.profile_version),
            reason: None,
            source_event: Some(source),
        },
    )
    .await
    .map_err(unavailable)
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChoiceInput {
    /// The start of one of the offered slots.
    starts_at: DateTime<Utc>,
}

/// Makes an offered slot the interview's appointment and closes the other
/// offers. `action` and `what` say in the audit log who chose it.
async fn book(
    db: &mut PgConnection,
    user: Uuid,
    locked: &Locked,
    starts_at: DateTime<Utc>,
    (action, what): (&str, &str),
) -> Result<(), StatusCode> {
    let interview = &locked.interview;
    let current = locked.appointment.as_ref();
    // A repeated request, after a lost response for instance, changes nothing.
    if current.is_some_and(|c| c.starts_at == starts_at) {
        return Ok(());
    }
    let ends_at: Option<DateTime<Utc>> = sqlx::query_scalar(
        "select ends_at from doxa.interview_slots
        where interview_id = $1 and starts_at = $2 and withdrawn_at is null
          and starts_at > now()",
    )
    .bind(interview.id)
    .bind(starts_at)
    .fetch_optional(&mut *db)
    .await
    .map_err(unavailable)?;
    let Some(ends_at) = ends_at.filter(|_| interview.forwarded) else {
        return Err(StatusCode::CONFLICT);
    };
    lock_people(db, interview).await?;
    let event = record(
        db,
        user,
        interview,
        AuditCategory::Confirmation,
        action,
        what,
        locked
            .request
            .or(current.map(|c| c.event_id))
            .unwrap_or(interview.confirmed_event_id),
    )
    .await?;
    if let Some(current) = current {
        sqlx::query(
            "update doxa.appointments set status = 'superseded', ended_event_id = $2
            where id = $1",
        )
        .bind(current.id)
        .bind(event)
        .execute(&mut *db)
        .await
        .map_err(unavailable)?;
    }
    sqlx::query(
        "insert into doxa.appointments(interview_id, application_id, assessor_id, candidate_id,
            starts_at, ends_at, set_by, event_id)
        values ($1, $2, $3, $4, $5, $6, $7, $8)",
    )
    .bind(interview.id)
    .bind(interview.application_id)
    .bind(interview.assessor_id)
    .bind(interview.candidate_id)
    .bind(starts_at)
    .bind(ends_at)
    .bind(user)
    .bind(event)
    .execute(&mut *db)
    .await
    .map_err(booked)?;
    withdraw_offers(db, interview.id).await?;
    resolve_request(db, interview.id, event).await?;
    fit_access(db, interview.id).await
}

/// The interview as it is now, for the candidate who changed it or could not.
async fn own_interview(
    db: &mut PgConnection,
    candidate: Uuid,
    id: Uuid,
) -> Result<Json<CandidateInterview>, StatusCode> {
    of_candidate(db, candidate, None, Some(id))
        .await?
        .pop()
        .map(Json)
        .ok_or(StatusCode::NOT_FOUND)
}

/// Confirms one offered slot of the caller's own interview and supersedes its
/// previous time. A slot that is no longer offered, has started, or was taken
/// first by someone else gets 409 with the interview and its remaining slots.
/// Candidates only.
#[utoipa::path(post, path = "/v1/interviews/{id}/appointment", operation_id = "choose_interview_time", params(("id" = Uuid, Path)), request_body = ChoiceInput, responses((status = 200, body = CandidateInterview), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409, body = CandidateInterview), (status = 503)))]
pub(crate) async fn choose(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<ChoiceInput>, JsonRejection>,
) -> Result<(StatusCode, Json<CandidateInterview>), StatusCode> {
    let user = signed_in(&state, &headers, Role::Candidate).await?;
    let input = json(input)?;
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    let locked = lock(&mut tx, id, Some(user.id)).await?;
    let confirmed = ("interview.time_confirmed", "interview time confirmed");
    let status = match book(&mut tx, user.id, &locked, input.starts_at, confirmed).await {
        Ok(()) => {
            tx.commit().await.map_err(unavailable)?;
            StatusCode::OK
        }
        Err(StatusCode::CONFLICT) => {
            tx.rollback().await.map_err(unavailable)?;
            StatusCode::CONFLICT
        }
        Err(error) => return Err(error),
    };
    let mut db = state.db.acquire().await.map_err(unavailable)?;
    Ok((status, own_interview(&mut db, user.id, id).await?))
}

/// Records the offered slot agreed with an applicant who has no account. With an
/// account the choice is the candidate's, and this is 403. A slot that is no
/// longer offered, has started or is taken gets 409. Coordinators only.
#[utoipa::path(post, path = "/v1/interviews/{id}/recorded-time", operation_id = "record_interview_time", params(("id" = Uuid, Path)), request_body = ChoiceInput, responses((status = 200, body = Interview), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409), (status = 503)))]
pub(crate) async fn record_time(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<ChoiceInput>, JsonRejection>,
) -> Result<Json<Interview>, StatusCode> {
    let user = signed_in(&state, &headers, Role::Coordinator).await?;
    let input = json(input)?;
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    let locked = lock(&mut tx, id, None).await?;
    if locked.interview.candidate_id.is_some() {
        return Err(StatusCode::FORBIDDEN);
    }
    let recorded = (
        "interview.time_recorded",
        "interview time recorded by the coordinator",
    );
    book(&mut tx, user.id, &locked, input.starts_at, recorded).await?;
    let view = load(&mut tx, &[id])
        .await?
        .pop()
        .ok_or(StatusCode::NOT_FOUND)?;
    tx.commit().await.map_err(unavailable)?;
    Ok(Json(view))
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct TimeRequestInput {
    /// When the candidate is free, in up to 500 characters.
    message: String,
}

/// Asks the coordinator for another time for the caller's own interview. A
/// current appointment stays until another time is confirmed. A request already
/// open, or an interview that has started, gets 409 with the interview.
/// Candidates only.
#[utoipa::path(post, path = "/v1/interviews/{id}/time-requests", operation_id = "request_interview_time", params(("id" = Uuid, Path)), request_body = TimeRequestInput, responses((status = 201, body = CandidateInterview), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409, body = CandidateInterview), (status = 422), (status = 503)))]
pub(crate) async fn ask(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<TimeRequestInput>, JsonRejection>,
) -> Result<(StatusCode, Json<CandidateInterview>), StatusCode> {
    let user = signed_in(&state, &headers, Role::Candidate).await?;
    let input = json(input)?;
    let message = input.message.trim();
    if message.is_empty() || message.chars().count() > 500 || message.contains('\0') {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    let locked = lock(&mut tx, id, Some(user.id)).await?;
    let interview = &locked.interview;
    let current = locked.appointment.as_ref();
    if !interview.forwarded
        || locked.request.is_some()
        || current.is_some_and(|c| c.starts_at <= Utc::now())
    {
        let view = own_interview(&mut tx, user.id, id).await?;
        return Ok((StatusCode::CONFLICT, view));
    }
    let event = record(
        &mut tx,
        user.id,
        interview,
        AuditCategory::Change,
        "interview.time_requested",
        "interview, another time requested",
        current.map_or(interview.confirmed_event_id, |c| c.event_id),
    )
    .await?;
    sqlx::query(
        "insert into doxa.appointment_requests(interview_id, message, requested_by, event_id)
        values ($1, $2, $3, $4)",
    )
    .bind(id)
    .bind(message)
    .bind(user.id)
    .bind(event)
    .execute(&mut *tx)
    .await
    .map_err(unavailable)?;
    let view = own_interview(&mut tx, user.id, id).await?;
    tx.commit().await.map_err(unavailable)?;
    Ok((StatusCode::CREATED, view))
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct OfferInput {
    /// One to ten future start times.
    slots: Vec<DateTime<Utc>>,
}

/// Offers new times for a confirmed interview, in place of its open offers, and
/// answers the candidate's request. The candidate confirms one of them. A slot
/// over another appointment of the assessor or the candidate gets 409, and so
/// does an interview that has a time and no request. Coordinators only.
#[utoipa::path(post, path = "/v1/interviews/{id}/offers", operation_id = "offer_interview_times", params(("id" = Uuid, Path)), request_body = OfferInput, responses((status = 200, body = Interview), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409), (status = 422), (status = 503)))]
pub(crate) async fn offer(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<OfferInput>, JsonRejection>,
) -> Result<Json<Interview>, StatusCode> {
    let user = signed_in(&state, &headers, Role::Coordinator).await?;
    let input = json(input)?;
    if !valid_slots(&input.slots) {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    let locked = lock(&mut tx, id, None).await?;
    let interview = &locked.interview;
    if !interview.forwarded || (locked.appointment.is_some() && locked.request.is_none()) {
        return Err(StatusCode::CONFLICT);
    }
    let event = record(
        &mut tx,
        user.id,
        interview,
        AuditCategory::Change,
        "interview.times_offered",
        "interview, new times offered",
        locked.request.unwrap_or(interview.confirmed_event_id),
    )
    .await?;
    withdraw_offers(&mut tx, id).await?;
    offer_slots(&mut tx, id, &input.slots, interview.duration_minutes).await?;
    resolve_request(&mut tx, id, event).await?;
    fit_access(&mut tx, id).await?;
    let view = load(&mut tx, &[id])
        .await?
        .pop()
        .ok_or(StatusCode::NOT_FOUND)?;
    if view.slots.iter().any(|s| s.taken) {
        return Err(StatusCode::CONFLICT);
    }
    tx.commit().await.map_err(unavailable)?;
    Ok(Json(view))
}

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/interviews/{id}/appointment", post(choose))
        .route("/v1/interviews/{id}/recorded-time", post(record_time))
        .route("/v1/interviews/{id}/time-requests", post(ask))
        .route("/v1/interviews/{id}/offers", post(offer))
}
