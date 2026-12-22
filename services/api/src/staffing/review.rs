use super::*;

#[derive(Serialize, Deserialize, ToSchema)]
pub(super) struct ReviewEntry {
    submitted_at: DateTime<Utc>,
    field: Option<ReviewField>,
    before: Option<StaffingContent>,
    after: Option<StaffingContent>,
    reply: Option<String>,
    replied_at: Option<DateTime<Utc>>,
    replied_by: Option<String>,
    revision: i32,
    action: ReviewAction,
    author: String,
    at: DateTime<Utc>,
    message: String,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ReviewInput {
    field: Option<ReviewField>,
    revision: i32,
    action: ReviewAction,
    message: String,
}
#[derive(Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "lowercase")]
enum ReviewAction {
    #[serde(alias = "staffing_request.approved")]
    Approve,
    #[serde(alias = "staffing_request.denied")]
    Deny,
    #[serde(alias = "staffing_request.clarification_requested")]
    Clarify,
}

#[derive(Deserialize, Serialize, ToSchema, sqlx::Type)]
#[serde(rename_all = "camelCase")]
#[sqlx(type_name = "text", rename_all = "camelCase")]
enum ReviewField {
    JobTitle,
    Department,
    Justification,
    TargetDate,
    Vacancies,
    Responsibilities,
    Essential,
    Preferred,
    Trainable,
    Criteria,
}

#[utoipa::path(post,path="/v1/staffing-requests/{id}/review",params(("id"=Uuid,Path)),request_body=ReviewInput,responses((status=200,body=StaffingRecord),(status=400),(status=401),(status=403),(status=404),(status=409),(status=503)))]
pub(crate) async fn review_staffing(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<ReviewInput>, JsonRejection>,
) -> Outcome<StaffingRecord> {
    let Json(user) = state.identity(&headers, None).await?;
    if !matches!(user.role, Role::Hr) {
        return Err(StatusCode::FORBIDDEN.into());
    }
    let ReviewInput {
        revision,
        action,
        message,
        field,
    } = body(input)?;
    if matches!(action, ReviewAction::Clarify) != field.is_some() {
        return Err(StatusCode::BAD_REQUEST.into());
    }
    if message.trim().is_empty() || message.chars().count() > 2000 || message.contains('\0') {
        return Err(StatusCode::BAD_REQUEST.into());
    }
    let (status, code) = match action {
        ReviewAction::Clarify => (
            StaffingStatus::Clarification,
            "staffing_request.clarification_requested",
        ),
        ReviewAction::Approve => (StaffingStatus::Approved, "staffing_request.approved"),
        ReviewAction::Deny => (StaffingStatus::Denied, "staffing_request.denied"),
    };
    let mut tx = state.db.begin().await?;
    let current: StaffingStatus = sqlx::query_scalar(
        "select status from doxa.staffing_requests where id=$1 and status <> 'draft' for update",
    )
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(StatusCode::NOT_FOUND)?;
    if current != StaffingStatus::Submitted {
        return Err(StatusCode::CONFLICT.into());
    }
    let (latest, title): (i32, String) = sqlx::query_as(
        "SELECT revision, left(content->>'jobTitle',140)
         FROM doxa.staffing_request_revisions
         WHERE request_id=$1 ORDER BY revision DESC LIMIT 1",
    )
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;
    if latest != revision {
        return Err(StatusCode::CONFLICT.into());
    }
    sqlx::query(
        "UPDATE doxa.staffing_requests
     SET status=$2, version=version+1, updated_at=now() WHERE id=$1",
    )
    .bind(id)
    .bind(status)
    .execute(&mut *tx)
    .await?;
    let label = if let Some(field) = &field {
        let name = match field {
            ReviewField::JobTitle => "Job title",
            ReviewField::Department => "Department",
            ReviewField::Justification => "Hiring justification",
            ReviewField::TargetDate => "Target date",
            ReviewField::Vacancies => "Locations and vacancies",
            ReviewField::Responsibilities => "Responsibilities",
            ReviewField::Essential => "Essential skills",
            ReviewField::Preferred => "Preferred skills",
            ReviewField::Trainable => "Trainable skills",
            ReviewField::Criteria => "Evaluation grid",
        };
        format!("{:.120} request · {name}", title)
    } else {
        format!("{title} request")
    };
    let event = NewEvent {
        actor: user.id,
        campaign: None,
        category: if field.is_some() {
            AuditCategory::Change
        } else {
            AuditCategory::Decision
        },
        action: code,
        resource_type: "staffing_request",
        resource_id: id,
        label: &label,
        revision: Some(revision),
        profile: ProfileAt::NotCreated,
        reason: Some(&message),
        source_event: None,
    };
    let receipt = audit::append(&mut tx, NewEvent { ..event }).await?;
    sqlx::query(
        "insert into doxa.staffing_reviews(request_id,revision,event_id,field) values($1,$2,$3,$4)",
    )
    .bind(id)
    .bind(revision)
    .bind(receipt)
    .bind(field)
    .execute(&mut *tx)
    .await?;
    if status == StaffingStatus::Approved {
        let handoff = audit::append(
            &mut tx,
            NewEvent {
                category: AuditCategory::Change,
                action: "staffing_request.handoff_created",
                source_event: Some(receipt),
                reason: None,
                ..event
            },
        )
        .await?;
        sqlx::query(
            "insert into doxa.recruiter_handoffs(request_id,revision,event_id) values($1,$2,$3)",
        )
        .bind(id)
        .bind(revision)
        .bind(handoff)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    state.staffing_record(id, user.id, Role::Hr).await.map(Json)
}
