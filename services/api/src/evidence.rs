//! Cited search over the CVs a reader may open. Access is applied in SQL before
//! any passage is ranked, so nothing outside the reader's scope is scored,
//! counted or returned. Counts are exact over that scope. Passages are
//! redacted when indexed and never contain names or contacts.
pub(crate) mod filters;
pub mod index;
pub(crate) mod search;
mod terms;

pub use terms::fold;

use crate::{AppState, Identity, Role, applications::ApplicationStatus};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::{Arguments, postgres::PgArguments};
use utoipa::ToSchema;
use uuid::Uuid;

pub const DIMENSIONS: usize = 1024;
const MAX_QUESTION: usize = 500;

fn unavailable(_: sqlx::Error) -> StatusCode {
    StatusCode::SERVICE_UNAVAILABLE
}

/// The CVs the reader may open: HR, the campaign's recruiter, or an assessor
/// during an active assignment. `$1` campaign, `$2` application, `$5` stage and
/// `$6` profile version narrow it unless null. `$3` role, `$4` account.
const SCOPE: &str = "scope as (
    select d.id as document_id, p.id as application_id, p.source_id, p.campaign_id
    from doxa.application_documents d
    join doxa.applications p on p.id = d.application_id
    join doxa.campaigns c on c.id = p.campaign_id
    join doxa.launch_packages k on (k.request_id, k.revision) = (c.request_id, c.profile_version)
    where d.kind = 'cv' and d.sha256 is not null
      and ($1::uuid is null or p.campaign_id = $1)
      and ($2::uuid is null or p.id = $2)
      and ($5::text is null or p.status = $5)
      and ($6::integer is null or p.profile_version = $6)
      and case $3
        when 'hr' then true
        when 'recruiter' then k.posting_by = $4
        else exists (
          select from doxa.application_assignments g
          where g.application_id = p.id and g.account_id = $4 and g.revoked_at is null
            and now() >= g.starts_at and now() < g.ends_at)
      end)";

/// The parameters of `SCOPE`.
struct Scoped<'a> {
    user: &'a Reader,
    campaign: Option<Uuid>,
    application: Option<Uuid>,
    status: Option<ApplicationStatus>,
    version: Option<i32>,
}

impl<'a> Scoped<'a> {
    fn all(user: &'a Reader, campaign: Option<Uuid>) -> Self {
        Self {
            user,
            campaign,
            application: None,
            status: None,
            version: None,
        }
    }

    fn args(&self) -> Result<PgArguments, StatusCode> {
        let mut args = PgArguments::default();
        bind(&mut args, self.campaign)?;
        bind(&mut args, self.application)?;
        bind(&mut args, self.user.role)?;
        bind(&mut args, self.user.id)?;
        bind(&mut args, self.status)?;
        bind(&mut args, self.version)?;
        Ok(args)
    }
}

fn bind<'q, T>(args: &mut PgArguments, value: T) -> Result<(), StatusCode>
where
    T: sqlx::Encode<'q, sqlx::Postgres> + sqlx::Type<sqlx::Postgres> + 'q,
{
    args.add(value).map_err(|_| StatusCode::SERVICE_UNAVAILABLE)
}

#[derive(
    Clone,
    Copy,
    Debug,
    PartialEq,
    Eq,
    Hash,
    PartialOrd,
    Ord,
    Serialize,
    Deserialize,
    sqlx::Type,
    ToSchema,
)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub(crate) enum Section {
    /// Work experience, internships included.
    Experience,
    /// Education, training and certifications.
    Training,
    /// Projects kept apart from work, such as hackathons or coursework.
    Projects,
    /// Declared skills and tools.
    Skills,
    Other,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct Citation {
    id: Uuid,
    application_id: Uuid,
    document_id: Uuid,
    source_id: Option<String>,
    page: i32,
    section: Section,
    /// The redacted passage.
    text: String,
    /// Keywords this passage contains.
    keywords: Vec<String>,
    /// Found by meaning rather than, or as well as, keywords.
    #[sqlx(skip)]
    semantic: bool,
    /// Its job, course or project contains every keyword.
    #[sqlx(skip)]
    combined: bool,
    /// The job, course or project of the CV it belongs to, if any.
    #[serde(skip)]
    entry: Option<i32>,
    /// `[[x0, y0, x1, y1], ...]` in PDF points from the top left.
    #[schema(value_type = Vec<Vec<f32>>)]
    boxes: Value,
    page_width: f32,
    page_height: f32,
}

pub(crate) struct Reader {
    role: &'static str,
    id: Uuid,
}

async fn reader(state: &AppState, headers: &HeaderMap) -> Result<Reader, StatusCode> {
    let Json(Identity { id, role, .. }) = state.identity(headers, None).await?;
    let role = match role {
        Role::Hr => "hr",
        Role::Recruiter => "recruiter",
        Role::Assessor => "assessor",
        _ => return Err(StatusCode::FORBIDDEN),
    };
    Ok(Reader { role, id })
}

/// A campaign the reader may search: one they can browse, or one where they
/// hold an active assignment.
async fn visible(state: &AppState, user: &Reader, campaign: Uuid) -> Result<bool, StatusCode> {
    sqlx::query_scalar_with(
        &format!(
            "with {SCOPE}
        select exists (
          select from doxa.campaigns c
          join doxa.launch_packages k on (k.request_id, k.revision) = (c.request_id, c.profile_version)
          where c.id = $1 and ($3 = 'hr' or ($3 = 'recruiter' and k.posting_by = $4)))
        or exists (select from scope)"
        ),
        Scoped::all(user, Some(campaign)).args()?,
    )
    .fetch_one(&state.db)
    .await
    .map_err(unavailable)
}

/// One cited passage with its location, after checking access again, so a
/// saved citation stops working when access ends.
#[utoipa::path(get, path = "/v1/evidence/passages/{id}", params(("id" = Uuid, Path)), responses((status = 200, body = Citation), (status = 401), (status = 403), (status = 404), (status = 503)))]
pub(crate) async fn passage(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<Citation>, StatusCode> {
    let user = reader(&state, &headers).await?;
    let mut args = Scoped::all(&user, None).args()?;
    bind(&mut args, id)?;
    sqlx::query_as_with(
        &format!(
            "with {SCOPE}
        select x.id, s.application_id, s.document_id, s.source_id, x.page, x.section, x.entry,
          x.content as text, x.boxes, x.page_width, x.page_height,
          array[]::text[] as keywords
        from scope s join doxa.evidence_passages x on x.document_id = s.document_id
        where x.id = $7"
        ),
        args,
    )
    .fetch_optional(&state.db)
    .await
    .map_err(unavailable)?
    .map(Json)
    .ok_or(StatusCode::NOT_FOUND)
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/campaigns/{id}/evidence", post(search::search))
        .route("/v1/campaigns/{id}/evidence/filters", post(filters::read))
        .route("/v1/evidence/passages/{id}", get(passage))
}
