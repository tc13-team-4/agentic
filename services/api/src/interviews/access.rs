//! An assessor's time-limited access to one application. Documents, evidence
//! search and saved citations all check `doxa.application_assignments` on
//! every request, so ending the assignment closes them at once.
//!
//! [`end_assignments`] is the only way to end one early: on submission, on
//! campaign closure, and for a later reassignment or cancellation (#32). Call it
//! in the transaction that makes the change. A draft evaluation can no longer be
//! read or saved once its assignment has ended.
use super::{EVALUATION_DAYS, unavailable};
use crate::audit::{self, AuditCategory, NewEvent, ProfileAt};
use axum::http::StatusCode;
use sqlx::PgConnection;
use uuid::Uuid;

/// Ends the assessor's access three days after the last time the interview may
/// still take place.
pub(super) async fn fit_access(db: &mut PgConnection, interview: Uuid) -> Result<(), StatusCode> {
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

#[derive(sqlx::FromRow)]
struct Ended {
    application_id: Uuid,
    campaign_id: Uuid,
    source_id: Option<String>,
    profile_version: i32,
}

/// Revokes these assignments and records each revocation. `source` is the event
/// that caused it. An assignment already revoked is left as it is.
pub(crate) async fn end_assignments(
    db: &mut PgConnection,
    actor: Uuid,
    assignments: &[i64],
    source: i64,
) -> Result<(), StatusCode> {
    let ended: Vec<Ended> = sqlx::query_as(
        "update doxa.application_assignments g set revoked_at = now()
        from doxa.applications p
        where g.id = any($1) and g.revoked_at is null and p.id = g.application_id
        returning g.application_id, p.campaign_id, p.source_id, p.profile_version",
    )
    .bind(assignments)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    for e in ended {
        let label = format!(
            "{} · assessor access ended",
            e.source_id.as_deref().unwrap_or("Application")
        );
        audit::append(
            db,
            NewEvent {
                actor,
                campaign: Some(e.campaign_id),
                category: AuditCategory::Revocation,
                action: "application_assignment.ended",
                resource_type: "application",
                resource_id: e.application_id,
                label: &label,
                revision: None,
                profile: ProfileAt::Version(e.profile_version),
                reason: None,
                source_event: Some(source),
            },
        )
        .await
        .map_err(unavailable)?;
    }
    Ok(())
}

/// Ends every assignment left in a campaign that closes.
pub(crate) async fn end_campaign(
    db: &mut PgConnection,
    actor: Uuid,
    campaign: Uuid,
    source: i64,
) -> Result<(), StatusCode> {
    let open: Vec<i64> = sqlx::query_scalar(
        "select g.id from doxa.application_assignments g
        join doxa.applications p on p.id = g.application_id
        where p.campaign_id = $1 and g.revoked_at is null order by g.id",
    )
    .bind(campaign)
    .fetch_all(&mut *db)
    .await
    .map_err(unavailable)?;
    end_assignments(db, actor, &open, source).await
}
