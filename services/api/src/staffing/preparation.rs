use super::*;

#[derive(Serialize, ToSchema, sqlx::FromRow)]
pub(crate) struct Preparation {
    #[sqlx(json)]
    approved: StaffingContent,
    revision: i32,
    manager: String,
    #[sqlx(json(nullable))]
    posting: Option<Posting>,
    #[sqlx(json(nullable))]
    rubric: Option<Vec<Criterion>>,
    posting_version: i32,
    rubric_version: i32,
    posting_submitted: bool,
    rubric_submitted: bool,
    #[serde(skip)]
    event_id: i64,
}

async fn load(
    db: &mut sqlx::PgConnection,
    id: Uuid,
    user: &Identity,
) -> Result<Preparation, Rejection> {
    Ok(sqlx::query_as(
        "select v.content as approved, h.revision, h.event_id, a.display_name as manager,
          case when (p.owner_id=$2 and $3='recruiter') or (p.submitted_at is not null and $3='hr')
               then p.content end as posting,
          case when (g.owner_id=$2 and $3='manager') or (g.submitted_at is not null and $3='hr')
               then g.content end as rubric,
          coalesce(p.version,0) posting_version, coalesce(g.version,0) rubric_version,
          p.submitted_at is not null posting_submitted, g.submitted_at is not null rubric_submitted
        from doxa.recruiter_handoffs h
        join doxa.staffing_request_revisions v using(request_id,revision)
        join doxa.staffing_requests r on r.id=h.request_id
        join doxa.accounts a on a.id=r.manager_id
        left join doxa.preparations p on p.request_id=r.id and p.kind='posting'
        left join doxa.preparations g on g.request_id=r.id and g.kind='rubric'
        where r.id=$1 and r.status='approved'
          and ($3::doxa.workspace_role in ('hr','recruiter') or r.manager_id=$2)",
    )
    .bind(id)
    .bind(user.id)
    .bind(&user.role)
    .fetch_optional(db)
    .await?
    .ok_or(StatusCode::NOT_FOUND)?)
}

#[utoipa::path(get,path="/v1/staffing-requests/{id}/preparation",params(("id"=Uuid,Path)),responses((status=200,body=Preparation),(status=401),(status=403),(status=404),(status=503)))]
pub(crate) async fn read_preparation(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Outcome<Preparation> {
    let user = state.staffing_reader(&headers).await?;
    let mut db = state.db.acquire().await?;
    load(&mut db, id, &user).await.map(Json)
}

#[derive(Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
struct Posting {
    title: String,
    description: String,
    responsibilities: Vec<String>,
    essential: Vec<String>,
    preferred: Vec<String>,
    terms: String,
    documents: Vec<String>,
    instructions: String,
    channels: Vec<Source>,
    notes: String,
}

#[derive(Deserialize, Serialize, ToSchema)]
#[serde(deny_unknown_fields)]
struct Source {
    channel: Channel,
    reason: String,
}

#[derive(Deserialize, Serialize, ToSchema, Hash, Eq, PartialEq)]
enum Channel {
    Internal,
    #[serde(rename = "Job boards")]
    Boards,
    #[serde(rename = "Professional networks")]
    Networks,
    #[serde(rename = "Specialized recruitment firm")]
    Firm,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct PreparationInput {
    version: i32,
    submit: bool,
    posting: Option<Posting>,
    rubric: Option<Vec<Criterion>>,
}

#[derive(Serialize)]
#[serde(untagged)]
enum Work {
    Posting(Box<Posting>),
    Rubric(Vec<Criterion>),
}

#[utoipa::path(put,path="/v1/staffing-requests/{id}/preparation",params(("id"=Uuid,Path)),request_body=PreparationInput,responses((status=200,body=Preparation),(status=400),(status=401),(status=403),(status=404),(status=409),(status=413),(status=422,body=InvalidStaffing),(status=503)))]
pub(crate) async fn save_preparation(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    input: Result<Json<PreparationInput>, JsonRejection>,
) -> Outcome<Preparation> {
    let user = state.staffing_reader(&headers).await?;
    let PreparationInput {
        version,
        submit,
        posting,
        rubric,
    } = body(input)?;
    let (kind, work) = match (&user.role, posting, rubric) {
        (Role::Recruiter, Some(p), None) => ("posting", Work::Posting(Box::new(p))),
        (Role::Manager, None, Some(rows)) => ("rubric", Work::Rubric(rows)),
        _ => return Err(StatusCode::FORBIDDEN.into()),
    };
    let mut tx = state.db.begin().await?;
    // Serialize first saves too, before either working copy exists.
    sqlx::query("select from doxa.recruiter_handoffs where request_id=$1 for update")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let package = load(&mut tx, id, &user).await?;
    let (current, owned, submitted) = match work {
        Work::Posting(_) => (
            package.posting_version,
            package.posting.is_some(),
            package.posting_submitted,
        ),
        Work::Rubric(_) => (
            package.rubric_version,
            package.rubric.is_some(),
            package.rubric_submitted,
        ),
    };
    if current > 0 && !owned {
        return Err(StatusCode::FORBIDDEN.into());
    }
    if current != version || submitted {
        return Err(StatusCode::CONFLICT.into());
    }
    work.validate(&package.approved, submit)?;
    let verb = if submit { "submitted" } else { "saved" };
    let receipt = audit::append(
        &mut tx,
        NewEvent {
            actor: user.id,
            campaign: None,
            category: AuditCategory::Change,
            action: &format!("staffing_request.{kind}_{verb}"),
            resource_type: "staffing_request",
            resource_id: id,
            label: &format!(
                "{:.115} · {kind} v{}",
                package.approved.job_title,
                version + 1
            ),
            revision: Some(package.revision),
            profile: ProfileAt::NotCreated,
            reason: None,
            source_event: Some(package.event_id),
        },
    )
    .await?;
    sqlx::query(
        "insert into doxa.preparations
          (request_id,revision,kind,owner_id,version,content,event_id,submitted_at)
        values($1,$2,$3,$4,$5,$6,$7,case when $8 then now() end)
        on conflict(request_id,kind) do update set
          version=excluded.version, content=excluded.content, event_id=excluded.event_id,
          updated_at=now(), submitted_at=excluded.submitted_at",
    )
    .bind(id)
    .bind(package.revision)
    .bind(kind)
    .bind(user.id)
    .bind(version + 1)
    .bind(Jsonb(work))
    .bind(receipt)
    .bind(submit)
    .execute(&mut *tx)
    .await?;
    let result = load(&mut tx, id, &user).await?;
    tx.commit().await?;
    Ok(Json(result))
}

impl Work {
    fn validate(&self, approved: &StaffingContent, submit: bool) -> Result<(), Rejection> {
        let mut issues = Vec::new();
        let mut add = |path: &str, message: String| {
            issues.push(Issue {
                path: path.into(),
                message,
            })
        };
        let blank = |s: &String| s.trim().is_empty();
        match self {
            Self::Posting(p) => {
                let unique: HashSet<_> = p.channels.iter().map(|s| &s.channel).collect();
                if unique.len() != p.channels.len() {
                    add("channels", "Select each channel only once.".into());
                }
                if submit {
                    for (path, value, label) in [
                        ("title", &p.title, "job title"),
                        ("description", &p.description, "job description"),
                        ("terms", &p.terms, "employment terms"),
                        ("instructions", &p.instructions, "application instructions"),
                    ] {
                        if blank(value) {
                            add(path, format!("Enter {label}."));
                        }
                    }
                    for (path, items, label) in [
                        ("responsibilities", &p.responsibilities, "responsibility"),
                        ("essential", &p.essential, "essential qualification"),
                        ("documents", &p.documents, "required document"),
                    ] {
                        if items.is_empty() || items.iter().any(blank) {
                            add(
                                path,
                                format!("List at least one {label} and remove blank lines."),
                            );
                        }
                    }
                    if p.channels.is_empty() || p.channels.iter().any(|c| blank(&c.reason)) {
                        add(
                            "channels",
                            "Choose a sourcing channel and explain each selection.".into(),
                        );
                    }
                }
            }
            Self::Rubric(rows) => {
                let mut covered = HashSet::new();
                let eligible: HashSet<_> = approved
                    .essential
                    .iter()
                    .chain(&approved.preferred)
                    .map(|s| key(s))
                    .collect();
                for (i, c) in rows.iter().enumerate() {
                    let path = format!("rubric.{i}");
                    if c.anchors.len() != 5 {
                        add(&path, "Provide five score fields.".into());
                    }
                    if !submit {
                        continue;
                    }
                    if blank(&c.criterion) || !eligible.contains(&key(&c.skill)) {
                        add(&path,"Describe the criterion and link it to an essential or preferred skill.".into());
                    }
                    covered.insert(key(&c.skill));
                    if c.anchors.iter().any(blank)
                        || c.anchors
                            .iter()
                            .map(|a| key(a))
                            .collect::<HashSet<_>>()
                            .len()
                            != 5
                    {
                        add(
                            &path,
                            format!("Describe five distinct scores for {}.", c.skill),
                        );
                    }
                }
                if submit {
                    for skill in &approved.essential {
                        if !covered.contains(&key(skill)) {
                            add("rubric", format!("Add a criterion for {skill}."));
                        }
                    }
                }
            }
        }
        if issues.is_empty() {
            Ok(())
        } else {
            Err(Rejection::Invalid(issues))
        }
    }
}
