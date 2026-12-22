//! What an assessor can evaluate and when: their own skills and weekly hours.
use super::{json, signed_in, unavailable};
use crate::{
    AppState, Role,
    audit::{self, AuditCategory, NewEvent, ProfileAt},
    staffing::key,
};
use axum::{
    Json,
    extract::{State, rejection::JsonRejection},
    http::{HeaderMap, StatusCode},
};
use chrono::NaiveTime;
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, types::Json as Jsonb};
use std::collections::HashSet;
use utoipa::ToSchema;
use uuid::Uuid;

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
pub(super) struct HoursRow {
    pub(super) account_id: Uuid,
    pub(super) weekday: i16,
    pub(super) starts: NaiveTime,
    pub(super) ends: NaiveTime,
}

impl HoursRow {
    pub(super) fn view(&self) -> WeeklyHours {
        WeeklyHours {
            weekday: self.weekday,
            starts: self.starts.format("%H:%M").to_string(),
            ends: self.ends.format("%H:%M").to_string(),
        }
    }
}

pub(super) async fn hours(
    db: &mut PgConnection,
    accounts: &[Uuid],
) -> Result<Vec<HoursRow>, StatusCode> {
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
