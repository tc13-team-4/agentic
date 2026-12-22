//! Search, filters, sorting and pages over one campaign's applications. Every
//! request checks the reader's scope again, so a saved link opens nothing once
//! access ends. Search covers source IDs and document names, never CV text.
use super::{
    Application, ApplicationStatus, CampaignSummary, Document, INCOMPLETE, reader, summaries,
    unavailable,
};
use crate::AppState;
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};
use uuid::Uuid;

const MAX_SIZE: i64 = 100;

#[derive(Clone, Copy, Default, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum BrowseSort {
    #[default]
    Received,
    Source,
    Version,
}

#[derive(Clone, Copy, Default, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum BrowseOrder {
    #[default]
    Asc,
    Desc,
}

#[derive(Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub(crate) struct BrowseQuery {
    /// Part of a source ID or document name. CV text is never searched.
    q: Option<String>,
    /// Stage of the application, such as `received`.
    status: Option<String>,
    /// The profile version an application was received under.
    version: Option<i32>,
    /// Only incomplete applications, or only complete ones.
    incomplete: Option<bool>,
    #[param(inline)]
    sort: Option<BrowseSort>,
    #[param(inline)]
    order: Option<BrowseOrder>,
    /// From 1. A page past the end returns the last page.
    page: Option<i64>,
    /// From 1 to 100, 25 by default.
    size: Option<i64>,
    /// An application to return with its position and neighbours under the
    /// same filters and order.
    selected: Option<Uuid>,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct StageCount {
    status: ApplicationStatus,
    count: i64,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct VersionCount {
    version: i32,
    count: i64,
}

/// The selected application and where it sits in the filtered order.
#[derive(Serialize, ToSchema)]
pub(crate) struct SelectedApplication {
    application: Application,
    /// From 1, within the filtered and sorted applications.
    position: i64,
    previous: Option<Uuid>,
    next: Option<Uuid>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct ApplicationPage {
    campaign: CampaignSummary,
    /// Stages present in the campaign, with their counts.
    stages: Vec<StageCount>,
    /// Profile versions present in the campaign, with their counts.
    versions: Vec<VersionCount>,
    /// Applications matching the filters.
    total: i64,
    /// The page returned, after clamping.
    page: i64,
    size: i64,
    applications: Vec<Application>,
    /// Absent when nothing was selected, or when the selection is not in this
    /// campaign or does not match the filters.
    selected: Option<SelectedApplication>,
}

#[derive(sqlx::FromRow)]
struct Row {
    #[sqlx(flatten)]
    application: Application,
    position: i64,
    previous: Option<Uuid>,
    next: Option<Uuid>,
}

/// Escapes LIKE wildcards so the search matches literally.
fn pattern(q: &str) -> String {
    let mut out = String::from("%");
    for c in q.chars() {
        if matches!(c, '%' | '_' | '\\') {
            out.push('\\');
        }
        out.push(c);
    }
    out.push('%');
    out
}

/// One page of the campaign's applications.
#[utoipa::path(get, path = "/v1/campaigns/{id}/applications/page", params(("id" = Uuid, Path), BrowseQuery), responses((status = 200, body = ApplicationPage), (status = 400), (status = 401), (status = 403), (status = 404), (status = 503)))]
pub(crate) async fn browse_applications(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(query): Query<BrowseQuery>,
) -> Result<Json<ApplicationPage>, StatusCode> {
    let user = reader(&state, &headers).await?;
    let q = query.q.as_deref().map(str::trim).filter(|q| !q.is_empty());
    let status = query.status.as_deref().filter(|s| !s.is_empty());
    let size = query.size.unwrap_or(25);
    if q.is_some_and(|q| q.chars().count() > 64)
        || status.is_some_and(|s| {
            s.len() > 32 || !s.bytes().all(|b| b.is_ascii_lowercase() || b == b'_')
        })
        || !(1..=MAX_SIZE).contains(&size)
        || query.page.is_some_and(|p| p < 1)
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    let campaign = summaries(&state, &user, Some(id))
        .await?
        .pop()
        .ok_or(StatusCode::NOT_FOUND)?;

    let key = match query.sort.unwrap_or_default() {
        BrowseSort::Received => "received_at",
        BrowseSort::Source => "source_id",
        BrowseSort::Version => "profile_version",
    };
    let direction = match query.order.unwrap_or_default() {
        BrowseOrder::Asc => "asc",
        BrowseOrder::Desc => "desc",
    };
    // Ties fall back to arrival, then ID, so the order is stable between pages.
    let order = format!("{key} {direction} nulls last, received_at, source_id, id");
    let filtered = format!(
        "with filtered as (
            select p.id, p.source_id, a.display_name as candidate, p.profile_version, p.status,
                p.screening_version, (select d.profile_version from doxa.screening_decisions d
                  where d.application_id = p.id order by d.sequence desc limit 1) as screened_under,
                e.occurred_at as received_at, {INCOMPLETE} as incomplete
            from doxa.applications p
            join doxa.audit_events e on e.id = p.event_id
            left join doxa.accounts a on a.id = p.candidate_id
            where p.campaign_id = $1
              and ($2::text is null or p.status = $2)
              and ($3::int is null or p.profile_version = $3)
              and ($4::text is null or p.source_id ilike $4 or exists (
                select from doxa.application_documents d
                where d.application_id = p.id and d.name ilike $4))
        ), matching as (
            select * from filtered where $5::bool is null or incomplete = $5
        )"
    );
    let search = q.map(pattern);
    let total: i64 = sqlx::query_scalar(&format!("{filtered} select count(*) from matching"))
        .bind(id)
        .bind(status)
        .bind(query.version)
        .bind(&search)
        .bind(query.incomplete)
        .fetch_one(&state.db)
        .await
        .map_err(unavailable)?;
    let last = ((total + size - 1) / size).max(1);
    let page = query.page.unwrap_or(1).min(last);
    let rows: Vec<Row> = sqlx::query_as(&format!(
        "{filtered}, ordered as (
            select *, row_number() over w as position,
                lag(id) over w as previous, lead(id) over w as next
            from matching window w as (order by {order})
        )
        select * from ordered where (position > $6 and position <= $6 + $7) or id = $8
        order by position"
    ))
    .bind(id)
    .bind(status)
    .bind(query.version)
    .bind(&search)
    .bind(query.incomplete)
    .bind((page - 1) * size)
    .bind(size)
    .bind(query.selected)
    .fetch_all(&state.db)
    .await
    .map_err(unavailable)?;

    let ids: Vec<Uuid> = rows.iter().map(|r| r.application.id).collect();
    let mut documents: Vec<Document> = sqlx::query_as(
        "select d.id, d.application_id, d.kind, d.name, d.extraction, d.reason, d.pages,
            d.sha256 is not null as available
        from doxa.application_documents d
        where d.application_id = any($1)
        order by d.kind, d.name",
    )
    .bind(&ids)
    .fetch_all(&state.db)
    .await
    .map_err(unavailable)?;
    let stages = sqlx::query_as(
        "select status, count(*) from doxa.applications where campaign_id = $1
        group by status order by status",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await
    .map_err(unavailable)?;
    let versions = sqlx::query_as(
        "select profile_version as version, count(*) from doxa.applications
        where campaign_id = $1 group by profile_version order by profile_version",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await
    .map_err(unavailable)?;

    let offset = (page - 1) * size;
    let mut applications = Vec::new();
    let mut selected = None;
    for mut row in rows {
        let (mine, rest) = documents
            .into_iter()
            .partition(|d| d.application_id == row.application.id);
        documents = rest;
        row.application.documents = mine;
        let on_page = row.position > offset && row.position <= offset + size;
        if Some(row.application.id) == query.selected {
            let copy = on_page.then(|| row.application.clone());
            selected = Some(SelectedApplication {
                application: row.application,
                position: row.position,
                previous: row.previous,
                next: row.next,
            });
            applications.extend(copy);
        } else {
            applications.push(row.application);
        }
    }
    Ok(Json(ApplicationPage {
        campaign,
        stages,
        versions,
        total,
        page,
        size,
        applications,
        selected,
    }))
}
