//! Plans every waiting interview of a campaign: one per application and required
//! skill, with a qualified assessor inside their declared hours. A preview only
//! reads. The coordinator can change an assessor or a time, which checks the plan
//! again. Confirming sends the exact sessions on screen. They are all checked
//! again under locks, then created and confirmed together, or none is.
use super::{
    Interview, InterviewApplication, InterviewAssessor, InterviewCampaign, InterviewFormat,
    InvitationInput, Unscheduled, algiers, bookable, confirm_all, create,
    expertise::hours,
    json, load,
    planner::{Arrangement, Assessor, Booking, Hours, Need, Obstacle, Planner, Session},
    signed_in, unavailable, unscheduled, written,
};
use crate::{AppState, Role, staffing::key};
use axum::{
    Json, Router,
    extract::{Path, State, rejection::JsonRejection},
    http::{HeaderMap, StatusCode},
    routing::post,
};
use chrono::{DateTime, Datelike, Duration, NaiveDate, NaiveTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use std::collections::HashSet;
use utoipa::ToSchema;
use uuid::Uuid;

/// Most sessions in one plan. Later ones wait for the next plan.
const SESSIONS: usize = 100;
/// Longest period of one plan, in days.
const PERIOD: i64 = 31;

const ASSISTED: &str = "Planned through the AI assistant and confirmed by the coordinator.";

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct PlanInput {
    /// 15 to 240, for every session.
    duration_minutes: i32,
    /// First day of the period in Algiers, today or later.
    starts_on: NaiveDate,
    /// Last day of the period, at most 31 days in total and 180 days ahead.
    ends_on: NaiveDate,
    /// Sessions to leave as they are, including the coordinator's own choices.
    /// They are checked in this order, and the others are planned around them.
    #[serde(default)]
    keep: Vec<KeptSession>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct KeptSession {
    application: Uuid,
    skill: String,
    assessor: Uuid,
    starts_at: DateTime<Utc>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct AssessorWorkload {
    id: Uuid,
    name: String,
    /// Interviews already booked in the period, confirmed or waiting.
    booked: usize,
    /// Sessions in this plan.
    planned: usize,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Alternative {
    assessor: AssessorWorkload,
    /// Could take the session at its current time.
    free: bool,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct PlannedSession {
    application: InterviewApplication,
    skill: String,
    assessor: AssessorWorkload,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    /// The assessor's declared hours around the session.
    available_from: DateTime<Utc>,
    available_until: DateTime<Utc>,
    /// Every other assessor who declared the skill.
    alternatives: Vec<Alternative>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct BlockedSession {
    application: InterviewApplication,
    skill: String,
    obstacle: Obstacle,
    /// The assessors who declared the skill.
    qualified: Vec<InterviewAssessor>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct RefusedSession {
    application: Uuid,
    skill: String,
    obstacle: Obstacle,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct InterviewPlan {
    campaign: InterviewCampaign,
    /// The profile version the plan was made for. Confirming sends it back.
    profile_version: i32,
    duration_minutes: i32,
    starts_on: NaiveDate,
    ends_on: NaiveDate,
    /// Earliest first.
    sessions: Vec<PlannedSession>,
    /// Sessions with no possible assessor and time in the period.
    blocked: Vec<BlockedSession>,
    /// Kept sessions that are not possible. Each was planned again if it still waits.
    refused: Vec<RefusedSession>,
    /// Interviews this campaign already has. The plan never changes them.
    existing: i64,
    /// Waiting sessions beyond the 100 that one plan covers.
    left_out: usize,
}

async fn campaign_version(
    db: &mut PgConnection,
    id: Uuid,
) -> Result<(InterviewCampaign, i32), StatusCode> {
    let (reference, title, version) = sqlx::query_as(
        "select reference, title, profile_version from doxa.campaigns where id = $1",
    )
    .bind(id)
    .fetch_optional(&mut *db)
    .await
    .map_err(unavailable)?
    .ok_or(StatusCode::NOT_FOUND)?;
    let campaign = InterviewCampaign {
        id,
        reference,
        title,
    };
    Ok((campaign, version))
}

/// Reads who can assess these skills, when, and what is already booked in the
/// period. Also returns the assessors' names, in the planner's order.
async fn planner(
    db: &mut PgConnection,
    waiting: &[Unscheduled],
    (starts_on, ends_on): (NaiveDate, NaiveDate),
    duration_minutes: i32,
) -> Result<(Planner, Vec<String>), StatusCode> {
    let skills: Vec<&str> = waiting.iter().map(|u| u.skill_key.as_str()).collect();
    let people: Vec<(Uuid, String, Vec<String>)> = sqlx::query_as(
        "select a.id, a.display_name, array_agg(s.skill_key)
        from doxa.accounts a join doxa.assessor_skills s on s.account_id = a.id
        where a.role = 'assessor' and s.skill_key = any($1)
        group by a.id order by a.display_name, a.id",
    )
    .bind(&skills)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let ids: Vec<Uuid> = people.iter().map(|p| p.0).collect();
    let weekly = hours(&mut *db, &ids).await?;
    let instant = |day: NaiveDate, time: NaiveTime| {
        day.and_time(time).and_utc() - Duration::seconds(i64::from(algiers().local_minus_utc()))
    };
    let bookings: Vec<Booking> = sqlx::query_as(
        "select interview_id, assessor_id, person, starts_at, ends_at from doxa.busy_times
        where ends_at > $1 and starts_at < $2",
    )
    .bind(instant(starts_on, NaiveTime::MIN))
    .bind(instant(ends_on + Duration::days(1), NaiveTime::MIN))
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    let assessors = people
        .iter()
        .map(|(id, _, skills)| Assessor {
            id: *id,
            skills: skills.iter().cloned().collect(),
            hours: starts_on
                .iter_days()
                .take_while(|day| *day <= ends_on)
                .flat_map(|day| {
                    let weekday = day.weekday().number_from_monday() as i16;
                    weekly
                        .iter()
                        .filter(move |h| h.account_id == *id && h.weekday == weekday)
                        .map(move |h| Hours {
                            starts_at: instant(day, h.starts),
                            ends_at: instant(day, h.ends),
                        })
                })
                .collect(),
            booked: bookings
                .iter()
                .filter(|b| b.assessor_id == *id)
                .map(|b| b.interview_id)
                .collect::<HashSet<_>>()
                .len(),
        })
        .collect();
    let planner = Planner {
        needs: waiting
            .iter()
            .map(|u| Need {
                application: u.application.id,
                person: u.person,
                skill_key: u.skill_key.clone(),
            })
            .collect(),
        assessors,
        bookings,
        length: Duration::minutes(i64::from(duration_minutes)),
        earliest: Utc::now(),
    };
    Ok((planner, people.into_iter().map(|p| p.1).collect()))
}

/// Finds a requested session in the planner and checks it against `plan`.
fn fit(
    planner: &Planner,
    (application, skill): (Uuid, &str),
    assessor: Uuid,
    starts_at: DateTime<Utc>,
    plan: &[Session],
) -> Result<Session, Obstacle> {
    let skill_key = key(skill);
    let need = planner
        .needs
        .iter()
        .position(|n| n.application == application && n.skill_key == skill_key)
        .ok_or(Obstacle::NoLongerWaiting)?;
    let assessor = planner
        .assessors
        .iter()
        .position(|a| a.id == assessor)
        .ok_or(Obstacle::NotQualified)?;
    let session = Session {
        need,
        assessor,
        starts_at,
    };
    planner.check(&session, plan)?;
    Ok(session)
}

/// Whether each application and skill appears once, in a plan of acceptable size.
fn distinct<'a>(sessions: impl ExactSizeIterator<Item = (Uuid, &'a str)>) -> bool {
    let count = sessions.len();
    let unique: HashSet<_> = sessions.map(|(id, skill)| (id, key(skill))).collect();
    count <= SESSIONS && unique.len() == count
}

/// Proposes a time and an assessor for each waiting interview of a campaign, and
/// says why each choice was made or why a session is impossible. Writes nothing.
/// Coordinators only.
#[utoipa::path(post, path = "/v1/campaigns/{id}/interviews/plan", operation_id = "preview_interview_plan", params(("id" = Uuid, Path)), request_body = PlanInput, responses((status = 200, body = InterviewPlan), (status = 400), (status = 401), (status = 403), (status = 404), (status = 422), (status = 503)))]
pub(crate) async fn preview(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(campaign): Path<Uuid>,
    input: Result<Json<PlanInput>, JsonRejection>,
) -> Result<Json<InterviewPlan>, StatusCode> {
    signed_in(&state, &headers, Role::Coordinator).await?;
    let input = json(input)?;
    let now = Utc::now();
    let today = now.with_timezone(&algiers()).date_naive();
    let kept = input.keep.iter().map(|k| (k.application, k.skill.as_str()));
    if !(15..=240).contains(&input.duration_minutes)
        || input.starts_on < today
        || input.ends_on < input.starts_on
        || (input.ends_on - input.starts_on).num_days() >= PERIOD
        || !bookable(now + (input.ends_on - today), now)
        || !distinct(kept)
    {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    // The database itself refuses any write from a preview.
    sqlx::query("set transaction isolation level repeatable read, read only")
        .execute(&mut *tx)
        .await
        .map_err(unavailable)?;
    let (campaign, profile_version) = campaign_version(&mut tx, campaign).await?;
    let mut waiting = unscheduled(&mut tx, Some(campaign.id)).await?;
    let left_out = waiting.len().saturating_sub(SESSIONS);
    waiting.truncate(SESSIONS);
    let period = (input.starts_on, input.ends_on);
    let (planner, names) = planner(&mut tx, &waiting, period, input.duration_minutes).await?;
    let existing = sqlx::query_scalar(
        "select count(*) from doxa.interviews i
        join doxa.applications p on p.id = i.application_id
        where p.campaign_id = $1 and i.status in ('proposed', 'confirmed')",
    )
    .bind(campaign.id)
    .fetch_one(&mut *tx)
    .await
    .map_err(unavailable)?;
    tx.rollback().await.map_err(unavailable)?;

    let (mut kept, mut refused) = (Vec::new(), Vec::new());
    for k in input.keep {
        match fit(
            &planner,
            (k.application, &k.skill),
            k.assessor,
            k.starts_at,
            &kept,
        ) {
            Ok(session) => kept.push(session),
            Err(obstacle) => refused.push(RefusedSession {
                application: k.application,
                skill: k.skill,
                obstacle,
            }),
        }
    }
    let Arrangement { mut plan, blocked } = planner.arrange(&kept);
    plan.sort_by_key(|s| (s.starts_at, s.need));
    let workload = |assessor: usize| {
        let (booked, planned) = planner.workload(assessor, &plan);
        AssessorWorkload {
            id: planner.assessors[assessor].id,
            name: names[assessor].clone(),
            booked,
            planned,
        }
    };
    let sessions = plan
        .iter()
        .filter_map(|session| {
            let others: Vec<Session> = plan.iter().filter(|s| *s != session).copied().collect();
            let need = &waiting[session.need];
            let hours = planner.hours(session)?;
            Some(PlannedSession {
                application: need.application.clone(),
                skill: need.skill.clone(),
                assessor: workload(session.assessor),
                starts_at: session.starts_at,
                ends_at: session.starts_at + planner.length,
                available_from: hours.starts_at,
                available_until: hours.ends_at,
                alternatives: planner
                    .qualified(session.need)
                    .filter(|a| *a != session.assessor)
                    .map(|assessor| Alternative {
                        assessor: workload(assessor),
                        free: planner
                            .check(
                                &Session {
                                    assessor,
                                    ..*session
                                },
                                &others,
                            )
                            .is_ok(),
                    })
                    .collect(),
            })
        })
        .collect();
    let blocked = blocked
        .into_iter()
        .map(|(need, obstacle)| BlockedSession {
            application: waiting[need].application.clone(),
            skill: waiting[need].skill.clone(),
            obstacle,
            qualified: planner
                .qualified(need)
                .map(|a| InterviewAssessor {
                    id: planner.assessors[a].id,
                    name: names[a].clone(),
                })
                .collect(),
        })
        .collect();
    Ok(Json(InterviewPlan {
        campaign,
        profile_version,
        duration_minutes: input.duration_minutes,
        starts_on: input.starts_on,
        ends_on: input.ends_on,
        sessions,
        blocked,
        refused,
        existing,
        left_out,
    }))
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct PlanConfirmation {
    /// From the preview. Another current version makes the plan stale.
    profile_version: i32,
    duration_minutes: i32,
    format: InterviewFormat,
    preparation: Option<String>,
    /// The sessions on screen, up to 100.
    sessions: Vec<ConfirmedSession>,
    /// The coordinator opened this plan from the assistant.
    #[serde(default)]
    assisted: bool,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ConfirmedSession {
    application: Uuid,
    skill: String,
    assessor: Uuid,
    starts_at: DateTime<Utc>,
    /// An address, or an `https://` link for a video interview.
    location: String,
}

/// Creates and confirms every session of a previewed plan in one transaction,
/// and opens each assessor's access. Gets 409 and writes nothing when any session
/// is no longer possible, including when the plan was already confirmed.
/// Coordinators only.
#[utoipa::path(post, path = "/v1/campaigns/{id}/interviews/plan/confirmation", operation_id = "confirm_interview_plan", params(("id" = Uuid, Path)), request_body = PlanConfirmation, responses((status = 200, body = [Interview]), (status = 400), (status = 401), (status = 403), (status = 404), (status = 409), (status = 422), (status = 503)))]
pub(crate) async fn confirm(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(campaign): Path<Uuid>,
    input: Result<Json<PlanConfirmation>, JsonRejection>,
) -> Result<Json<Vec<Interview>>, StatusCode> {
    let user = signed_in(&state, &headers, Role::Coordinator).await?;
    let input = json(input)?;
    let days = input
        .sessions
        .iter()
        .map(|s| s.starts_at.with_timezone(&algiers()).date_naive());
    let (Some(first), Some(last)) = (days.clone().min(), days.max()) else {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    };
    let requested = input
        .sessions
        .iter()
        .map(|s| (s.application, s.skill.as_str()));
    if !distinct(requested) || !(15..=240).contains(&input.duration_minutes) {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    let mut tx = state.db.begin().await.map_err(unavailable)?;
    lock(&mut tx, campaign, &input.sessions).await?;
    let (_, version) = campaign_version(&mut tx, campaign).await?;
    if version != input.profile_version {
        return Err(StatusCode::CONFLICT);
    }
    let waiting = unscheduled(&mut tx, Some(campaign)).await?;
    let (planner, _) = planner(&mut tx, &waiting, (first, last), input.duration_minutes).await?;
    let mut plan = Vec::with_capacity(input.sessions.len());
    for s in &input.sessions {
        let need = (s.application, s.skill.as_str());
        let session = fit(&planner, need, s.assessor, s.starts_at, &plan)
            .map_err(|_| StatusCode::CONFLICT)?;
        plan.push(session);
    }
    let reason = input.assisted.then_some(ASSISTED);
    let mut ids = Vec::with_capacity(plan.len());
    for s in input.sessions {
        let invitation = InvitationInput {
            applications: vec![s.application],
            skill: s.skill,
            assessor: s.assessor,
            duration_minutes: input.duration_minutes,
            format: input.format,
            location: s.location,
            preparation: input.preparation.clone(),
            slots: vec![s.starts_at],
        };
        ids.extend(create(&mut tx, user.id, campaign, &invitation, reason).await?);
    }
    confirm_all(&mut tx, user.id, &ids).await?;
    let interviews = load(&mut tx, &ids).await?;
    tx.commit().await.map_err(written)?;
    Ok(Json(interviews))
}

/// Makes plans that share an assessor or a candidate wait for each other, so the
/// second one sees what the first one booked. The campaign keeps its version.
async fn lock(
    tx: &mut PgConnection,
    campaign: Uuid,
    sessions: &[ConfirmedSession],
) -> Result<(), StatusCode> {
    let applications: Vec<Uuid> = sessions.iter().map(|s| s.application).collect();
    let assessors: Vec<Uuid> = sessions.iter().map(|s| s.assessor).collect();
    sqlx::query("select from doxa.campaigns where id = $1 for share")
        .bind(campaign)
        .execute(&mut *tx)
        .await
        .map_err(unavailable)?;
    sqlx::query("select from doxa.applications where id = any($1) order by id for update")
        .bind(&applications)
        .execute(&mut *tx)
        .await
        .map_err(unavailable)?;
    sqlx::query(
        "select from doxa.accounts where id = any($1) or id in (
          select candidate_id from doxa.applications where id = any($2))
        order by id for no key update",
    )
    .bind(&assessors)
    .bind(&applications)
    .execute(&mut *tx)
    .await
    .map_err(unavailable)?;
    Ok(())
}

pub(super) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/campaigns/{id}/interviews/plan", post(preview))
        .route(
            "/v1/campaigns/{id}/interviews/plan/confirmation",
            post(confirm),
        )
}
