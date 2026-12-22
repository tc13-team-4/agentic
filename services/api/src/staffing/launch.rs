//! HR decides on one immutable version of the posting, sourcing strategy and
//! rubric. The recruiter then activates the campaign with that exact version.
use super::{preparation::load, *};

#[derive(Clone, Copy, PartialEq, Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub(crate) enum LaunchStage {
    /// HR has not decided on the latest version.
    Review,
    /// HR returned it and at least one author still has to resubmit.
    Returned,
    /// An author reopened their part after approval.
    Revising,
    /// Approved and not yet in use.
    Approved,
    /// The campaign uses the latest version.
    Active,
    /// The campaign closed without a hire. It never becomes active again.
    Closed,
}

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub(super) enum Part {
    Posting,
    Rubric,
}

impl Part {
    fn code(self) -> &'static str {
        match self {
            Self::Posting => "posting",
            Self::Rubric => "rubric",
        }
    }
}

/// One submitted version. Contents are limited to their author and HR.
#[derive(Serialize, Deserialize, ToSchema)]
pub(super) struct LaunchVersion {
    pub(super) revision: i32,
    submitted_at: DateTime<Utc>,
    posting_author: String,
    posting_submitted_at: DateTime<Utc>,
    rubric_author: String,
    rubric_submitted_at: DateTime<Utc>,
    posting: Option<Posting>,
    rubric: Option<Vec<Criterion>>,
    decision: Option<LaunchDecision>,
    /// Why the authors reopened this version after HR decided.
    revisions: Vec<LaunchRevision>,
    launch: Option<LaunchReceipt>,
}

#[derive(Serialize, Deserialize, ToSchema)]
struct LaunchDecision {
    outcome: LaunchOutcome,
    /// Working copies that a return reopened.
    parts: Vec<Part>,
    author: String,
    at: DateTime<Utc>,
    reason: String,
}

#[derive(Clone, Copy, Serialize, Deserialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
enum LaunchOutcome {
    Approved,
    Returned,
}

#[derive(Serialize, Deserialize, ToSchema)]
struct LaunchRevision {
    part: Part,
    author: String,
    at: DateTime<Utc>,
    reason: String,
}

#[derive(Serialize, Deserialize, ToSchema)]
struct LaunchReceipt {
    author: String,
    at: DateTime<Utc>,
    /// Recorded by the recruiter. Omitted for readers who cannot open the strategy.
    channels: Option<Vec<Channel>>,
}

#[derive(Serialize, Deserialize, ToSchema)]
pub(super) struct Campaign {
    pub(super) id: Uuid,
    reference: String,
    title: String,
    /// The approved version in use. It can be older than the latest version.
    profile_version: i32,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct LaunchReviewInput {
    revision: i32,
    outcome: LaunchOutcome,
    /// Parts to reopen. Required for a return and empty for an approval.
    #[serde(default)]
    parts: Vec<Part>,
    reason: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct LaunchRevisionInput {
    revision: i32,
    reason: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct LaunchInput {
    revision: i32,
    /// Approved channels the recruiter used outside Doxa.
    channels: Vec<Channel>,
}

fn reason(text: &str) -> Result<&str, StatusCode> {
    if text.trim().is_empty() || text.chars().count() > 2000 || text.contains('\0') {
        return Err(StatusCode::BAD_REQUEST);
    }
    Ok(text)
}

/// The latest version, held until the transaction ends.
#[derive(sqlx::FromRow)]
struct Latest {
    revision: i32,
    stage: LaunchStage,
    campaign_id: Option<Uuid>,
    need: i32,
    title: String,
    #[sqlx(json)]
    posting: Posting,
    posting_by: Uuid,
    rubric_by: Uuid,
    submitted_event: i64,
    decision_event: Option<i64>,
}

impl Latest {
    /// Decisions, edits and launches of one request take turns on its handoff.
    async fn lock(
        db: &mut sqlx::PgConnection,
        id: Uuid,
        revision: i32,
    ) -> Result<Self, StatusCode> {
        let unavailable = |_| StatusCode::SERVICE_UNAVAILABLE;
        sqlx::query("select from doxa.recruiter_handoffs where request_id=$1 for update")
            .bind(id)
            .fetch_optional(&mut *db)
            .await
            .map_err(unavailable)?
            .ok_or(StatusCode::NOT_FOUND)?;
        let latest: Option<Self> = sqlx::query_as(
            "select g.revision, g.stage, g.campaign_id, h.revision as need,
                v.content->>'jobTitle' as title, k.posting, k.posting_by, k.rubric_by,
                k.event_id as submitted_event, d.event_id as decision_event
            from doxa.launch_progress g
            join doxa.launch_packages k using (request_id, revision)
            join doxa.recruiter_handoffs h using (request_id)
            join doxa.staffing_request_revisions v
              on (v.request_id, v.revision) = (h.request_id, h.revision)
            left join doxa.launch_reviews d
              on (d.request_id, d.revision) = (k.request_id, k.revision)
            where g.request_id = $1",
        )
        .bind(id)
        .fetch_optional(db)
        .await
        .map_err(unavailable)?;
        latest
            .filter(|version| version.revision == revision)
            .ok_or(StatusCode::CONFLICT)
    }

    fn event<'a>(&self, id: Uuid, actor: Uuid, action: &'a str, label: &'a str) -> NewEvent<'a> {
        NewEvent {
            actor,
            campaign: self.campaign_id,
            category: AuditCategory::Decision,
            action,
            resource_type: "staffing_request",
            resource_id: id,
            label,
            revision: Some(self.need),
            profile: ProfileAt::Version(self.revision),
            reason: None,
            source_event: self.decision_event.or(Some(self.submitted_event)),
        }
    }

    fn label(&self) -> String {
        format!("{:.110} · launch package V{}", self.title, self.revision)
    }
}

/// Freezes both submitted working copies as the next version. Does nothing while
/// one is still open. The caller holds the handoff lock.
pub(super) async fn package_version(
    db: &mut sqlx::PgConnection,
    id: Uuid,
    actor: Uuid,
    title: &str,
    need: i32,
    campaign: Option<Uuid>,
    source: i64,
) -> sqlx::Result<()> {
    let next: Option<i32> = sqlx::query_scalar(
        "select (select coalesce(max(revision), 0) + 1 from doxa.launch_packages
            where request_id = $1)
        where (select count(*) from doxa.preparations
            where request_id = $1 and submitted_at is not null) = 2",
    )
    .bind(id)
    .fetch_optional(&mut *db)
    .await?;
    let Some(revision) = next else {
        return Ok(());
    };
    let event = audit::append(
        db,
        NewEvent {
            actor,
            campaign,
            category: AuditCategory::Version,
            action: "launch_package.submitted",
            resource_type: "staffing_request",
            resource_id: id,
            label: &format!("{title:.110} · launch package V{revision}"),
            revision: Some(need),
            profile: ProfileAt::Version(revision),
            reason: None,
            source_event: Some(source),
        },
    )
    .await?;
    sqlx::query(
        "insert into doxa.launch_packages(request_id, revision, posting, posting_by,
            posting_submitted_at, rubric, rubric_by, rubric_submitted_at, event_id)
        select $1, $2, p.content, p.owner_id, p.submitted_at, g.content, g.owner_id,
            g.submitted_at, $3
        from doxa.preparations p join doxa.preparations g using (request_id)
        where p.request_id = $1 and p.kind = 'posting' and g.kind = 'rubric'",
    )
    .bind(id)
    .bind(revision)
    .bind(event)
    .execute(db)
    .await?;
    Ok(())
}

async fn reopen(db: &mut sqlx::PgConnection, id: Uuid, parts: &[&str]) -> sqlx::Result<()> {
    sqlx::query(
        "update doxa.preparations set submitted_at = null, updated_at = now()
        where request_id = $1 and kind = any($2)",
    )
    .bind(id)
    .bind(parts)
    .execute(db)
    .await?;
    Ok(())
}

/// Records HR's only decision on this version. A return reopens the named parts.
#[utoipa::path(post,path="/v1/staffing-requests/{id}/launch/review",params(("id"=Uuid,Path)),request_body=LaunchReviewInput,responses((status=200,body=Preparation),(status=400),(status=401),(status=403),(status=404),(status=409),(status=503)))]
pub(crate) async fn review_launch(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<LaunchReviewInput>, JsonRejection>,
) -> Outcome<Preparation> {
    let Json(user) = state.identity(&headers, None).await?;
    if !matches!(user.role, Role::Hr) {
        return Err(StatusCode::FORBIDDEN.into());
    }
    let input = body(input)?;
    let reason = reason(&input.reason)?;
    let parts: HashSet<_> = input.parts.iter().map(|part| part.code()).collect();
    let returned = matches!(input.outcome, LaunchOutcome::Returned);
    if returned == parts.is_empty() || parts.len() != input.parts.len() {
        return Err(StatusCode::BAD_REQUEST.into());
    }
    let parts: Vec<_> = parts.into_iter().collect();
    let mut tx = state.db.begin().await?;
    let latest = Latest::lock(&mut tx, id, input.revision).await?;
    if latest.stage != LaunchStage::Review {
        return Err(StatusCode::CONFLICT.into());
    }
    let action = if returned {
        "launch_package.returned"
    } else {
        "launch_package.approved"
    };
    let event = audit::append(
        &mut tx,
        NewEvent {
            reason: Some(reason),
            ..latest.event(id, user.id, action, &latest.label())
        },
    )
    .await?;
    sqlx::query(
        "insert into doxa.launch_reviews(request_id, revision, decision, parts, event_id)
        values ($1, $2, $3, $4, $5)",
    )
    .bind(id)
    .bind(latest.revision)
    .bind(input.outcome)
    .bind(&parts)
    .bind(event)
    .execute(&mut *tx)
    .await?;
    reopen(&mut tx, id, &parts).await?;
    let result = load(&mut tx, id, &user).await?;
    tx.commit().await?;
    Ok(Json(result))
}

/// Reopens the caller's own part of a decided version. The decision stays with
/// that version, and the edited work needs its own approval.
#[utoipa::path(post,path="/v1/staffing-requests/{id}/launch/revisions",params(("id"=Uuid,Path)),request_body=LaunchRevisionInput,responses((status=200,body=Preparation),(status=400),(status=401),(status=403),(status=404),(status=409),(status=503)))]
pub(crate) async fn revise_launch(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<LaunchRevisionInput>, JsonRejection>,
) -> Outcome<Preparation> {
    let Json(user) = state.identity(&headers, None).await?;
    let part = match user.role {
        Role::Recruiter => Part::Posting,
        Role::Manager => Part::Rubric,
        _ => return Err(StatusCode::FORBIDDEN.into()),
    };
    let input = body(input)?;
    let reason = reason(&input.reason)?;
    let mut tx = state.db.begin().await?;
    // Another manager's request does not exist for this caller.
    load(&mut tx, id, &user).await?;
    let latest = Latest::lock(&mut tx, id, input.revision).await?;
    let owner = match part {
        Part::Posting => latest.posting_by,
        Part::Rubric => latest.rubric_by,
    };
    if owner != user.id {
        return Err(StatusCode::FORBIDDEN.into());
    }
    let submitted: bool = sqlx::query_scalar(
        "select submitted_at is not null from doxa.preparations where request_id=$1 and kind=$2",
    )
    .bind(id)
    .bind(part.code())
    .fetch_one(&mut *tx)
    .await?;
    if matches!(latest.stage, LaunchStage::Review | LaunchStage::Closed) || !submitted {
        return Err(StatusCode::CONFLICT.into());
    }
    let event = audit::append(
        &mut tx,
        NewEvent {
            category: AuditCategory::Change,
            reason: Some(reason),
            ..latest.event(
                id,
                user.id,
                &format!("staffing_request.{}_reopened", part.code()),
                &latest.label(),
            )
        },
    )
    .await?;
    sqlx::query(
        "insert into doxa.launch_revisions(request_id, revision, kind, event_id)
        values ($1, $2, $3, $4)",
    )
    .bind(id)
    .bind(latest.revision)
    .bind(part.code())
    .bind(event)
    .execute(&mut *tx)
    .await?;
    reopen(&mut tx, id, &[part.code()]).await?;
    let result = load(&mut tx, id, &user).await?;
    tx.commit().await?;
    Ok(Json(result))
}

/// Records the approved channels used and puts the version in use. The first
/// launch opens the campaign. Doxa does not contact any channel.
#[utoipa::path(post,path="/v1/staffing-requests/{id}/launch",params(("id"=Uuid,Path)),request_body=LaunchInput,responses((status=200,body=Preparation),(status=400),(status=401),(status=403),(status=404),(status=409),(status=422,body=InvalidStaffing),(status=503)))]
pub(crate) async fn launch_campaign(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<LaunchInput>, JsonRejection>,
) -> Outcome<Preparation> {
    let Json(user) = state.identity(&headers, None).await?;
    if !matches!(user.role, Role::Recruiter) {
        return Err(StatusCode::FORBIDDEN.into());
    }
    let input = body(input)?;
    let mut tx = state.db.begin().await?;
    let latest = Latest::lock(&mut tx, id, input.revision).await?;
    if latest.posting_by != user.id {
        return Err(StatusCode::FORBIDDEN.into());
    }
    if latest.stage != LaunchStage::Approved {
        return Err(StatusCode::CONFLICT.into());
    }
    let approved: HashSet<_> = latest.posting.channels.iter().map(|s| &s.channel).collect();
    let used: HashSet<_> = input.channels.iter().collect();
    let mut problems: Vec<_> = used
        .difference(&approved)
        .map(|channel| format!("{} is not in the approved strategy.", channel.name()))
        .collect();
    if used.is_empty() || used.len() != input.channels.len() {
        problems.push("Select each approved channel you used once.".into());
    }
    if !problems.is_empty() {
        return Err(Rejection::Invalid(
            problems
                .into_iter()
                .map(|message| Issue {
                    path: "channels".into(),
                    message,
                })
                .collect(),
        ));
    }
    let channels: Vec<_> = input.channels.iter().map(|c| c.name()).collect();
    let campaign = match latest.campaign_id {
        Some(campaign) => campaign,
        None => {
            let number: i64 = sqlx::query_scalar("select nextval('doxa.campaign_number')")
                .fetch_one(&mut *tx)
                .await?;
            let reference = format!(
                "{}-{}-{number:03}",
                initials(&latest.posting.title),
                today().format("%Y-%m")
            );
            sqlx::query_scalar(
                "insert into doxa.campaigns(reference, title, request_id)
                values ($1, $2, $3) returning id",
            )
            .bind(reference)
            .bind(latest.posting.title.trim())
            .bind(id)
            .fetch_one(&mut *tx)
            .await?
        }
    };
    let first = latest.campaign_id.is_none();
    let label = format!(
        "{:.70} · V{} · {}",
        latest.title,
        latest.revision,
        channels.join(", ")
    );
    let action = if first {
        "campaign.launched"
    } else {
        "campaign.version_changed"
    };
    let event = audit::append(
        &mut tx,
        NewEvent {
            campaign: Some(campaign),
            category: AuditCategory::Confirmation,
            ..latest.event(id, user.id, action, &label)
        },
    )
    .await?;
    sqlx::query(
        "insert into doxa.campaign_launches(request_id, revision, channels, event_id)
        values ($1, $2, $3, $4)",
    )
    .bind(id)
    .bind(latest.revision)
    .bind(&channels)
    .bind(event)
    .execute(&mut *tx)
    .await?;
    sqlx::query("update doxa.campaigns set profile_version = $2 where id = $1")
        .bind(campaign)
        .bind(latest.revision)
        .execute(&mut *tx)
        .await?;
    if first {
        // The approving HR director keeps following this record only if they could
        // already read its history before the campaign. Nobody else gains access.
        let reader: Option<String> = sqlx::query_scalar(
            "with granted as (
                insert into doxa.audit_access(account_id, campaign_id)
                select g.account_id, $1 from doxa.audit_access g
                join doxa.audit_events e on e.actor_id = g.account_id and e.id = $2
                where g.campaign_id is null and g.revoked_at is null
                returning account_id
            ) select a.display_name from granted join doxa.accounts a on a.id = account_id",
        )
        .bind(campaign)
        .bind(latest.decision_event)
        .fetch_optional(&mut *tx)
        .await?;
        if let Some(name) = reader {
            audit::append(
                &mut tx,
                NewEvent {
                    campaign: Some(campaign),
                    category: AuditCategory::Access,
                    reason: Some("Approved this launch and already had pre-campaign audit access."),
                    source_event: Some(event),
                    ..latest.event(
                        id,
                        user.id,
                        "campaign.audit_access_granted",
                        &format!("{:.70} · audit access for {name:.60}", latest.title),
                    )
                },
            )
            .await?;
        }
    }
    let result = load(&mut tx, id, &user).await?;
    tx.commit().await?;
    Ok(Json(result))
}

/// "Account Manager" gives "AM". The sequence keeps references unique.
pub(super) fn initials(title: &str) -> String {
    let letters: String = title
        .split_whitespace()
        .filter_map(|word| word.chars().find(|c| c.is_alphanumeric()))
        .take(3)
        .flat_map(char::to_uppercase)
        .collect();
    if letters.is_empty() {
        "C".into()
    } else {
        letters
    }
}
