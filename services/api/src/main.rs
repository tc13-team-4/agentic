mod applications;
mod audit;
mod candidate;
mod closure;
mod evidence;
mod inbox;
mod interviews;
mod staffing;

use axum::{
    Json, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode, header::AUTHORIZATION},
    routing::get,
};
use serde::{Deserialize, Serialize};
use sqlx::{PgPool, postgres::PgPoolOptions};
use std::{env, time::Duration};
use utoipa::{
    Modify, OpenApi, ToSchema,
    openapi::security::{Http, HttpAuthScheme, SecurityScheme},
};
use uuid::Uuid;

#[derive(Clone)]
struct AppState {
    inbox_delay_minutes: u32,
    db: PgPool,
    http: reqwest::Client,
    auth_url: String,
    publishable_key: String,
}

#[derive(Deserialize)]
struct AuthUser {
    id: Uuid,
}

#[derive(Serialize, sqlx::Type, ToSchema)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "doxa.workspace_role", rename_all = "lowercase")]
enum Role {
    Manager,
    Hr,
    Recruiter,
    Coordinator,
    Assessor,
    Candidate,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
struct Identity {
    id: Uuid,
    display_name: String,
    role: Role,
    department: Option<String>,
}

type ApiResult = Result<Json<Identity>, StatusCode>;

impl AppState {
    async fn identity(&self, headers: &HeaderMap, requested: Option<Uuid>) -> ApiResult {
        let bearer = headers
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .filter(|v| !v.is_empty())
            .ok_or(StatusCode::UNAUTHORIZED)?;
        let response = self
            .http
            .get(&self.auth_url)
            .header("apikey", &self.publishable_key)
            .bearer_auth(bearer)
            .send()
            .await
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        if matches!(
            response.status(),
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN | StatusCode::BAD_REQUEST
        ) {
            return Err(StatusCode::UNAUTHORIZED);
        }
        let user = response
            .error_for_status()
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
            .json::<AuthUser>()
            .await
            .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
        if requested.is_some_and(|id| id != user.id) {
            return Err(StatusCode::FORBIDDEN);
        }
        sqlx::query_as::<_, Identity>(
            "SELECT a.id, a.display_name, a.role, d.name AS department
            FROM doxa.accounts a LEFT JOIN doxa.departments d ON d.id = a.department_id
            WHERE a.id = $1",
        )
        .bind(user.id)
        .fetch_optional(&self.db)
        .await
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
        .map(Json)
        .ok_or(StatusCode::FORBIDDEN)
    }
}

#[utoipa::path(get, path="/v1/me", responses((status=200, body=Identity), (status=401), (status=403), (status=503)))]
async fn me(State(state): State<AppState>, headers: HeaderMap) -> ApiResult {
    state.identity(&headers, None).await
}

#[utoipa::path(get, path="/v1/accounts/{id}", params(("id" = Uuid, Path)), responses((status=200, body=Identity), (status=400), (status=401), (status=403), (status=503)))]
async fn account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult {
    state.identity(&headers, Some(id)).await
}

struct AuthScheme;

impl Modify for AuthScheme {
    fn modify(&self, spec: &mut utoipa::openapi::OpenApi) {
        spec.components.get_or_insert_default().add_security_scheme(
            "bearer",
            SecurityScheme::Http(Http::new(HttpAuthScheme::Bearer)),
        );
    }
}

#[derive(OpenApi)]
#[openapi(
    paths(
        me,
        account,
        inbox::list,
        audit::events,
        audit::event,
        audit::filters,
        audit::campaigns,
        audit::campaign,
        staffing::list_staffing,
        staffing::read_staffing,
        staffing::save_staffing,
        staffing::submit_staffing,
        staffing::review_staffing,
        staffing::read_preparation,
        staffing::save_preparation,
        staffing::review_launch,
        staffing::revise_launch,
        staffing::launch_campaign,
        applications::list_campaigns,
        applications::campaign_applications,
        applications::open_document,
        applications::screening::read_screening,
        applications::screening::decide,
        applications::screening::preview_forwarding,
        applications::screening::forward,
        applications::inquiry::campaign_inquiries,
        applications::inquiry::ask,
        applications::inquiry::read_inquiry,
        applications::inquiry::reply,
        applications::browse::browse_applications,
        candidate::my_applications,
        candidate::my_application,
        interviews::expertise::read_expertise,
        interviews::expertise::save_expertise,
        interviews::assignments::my_interviews,
        interviews::schedule,
        interviews::propose,
        interviews::discard,
        interviews::confirm,
        interviews::appointments::choose,
        interviews::appointments::record_time,
        interviews::appointments::ask,
        interviews::appointments::offer,
        interviews::evaluations::read_evaluation,
        interviews::evaluations::save_evaluation,
        interviews::evaluations::submit_evaluation,
        interviews::evaluations::application_evaluations,
        interviews::plan::preview,
        interviews::plan::confirm,
        evidence::search::search,
        evidence::filters::read,
        evidence::passage,
        closure::read_closure,
        closure::propose,
        closure::approve,
        closure::close,
    ),
    components(schemas(Identity, Role)),
    modifiers(&AuthScheme),
    security(("bearer" = []))
)]
struct Contract;

async fn health(State(state): State<AppState>) -> StatusCode {
    match sqlx::query("SELECT 1").execute(&state.db).await {
        Ok(_) => StatusCode::OK,
        Err(_) => StatusCode::SERVICE_UNAVAILABLE,
    }
}

fn app(state: AppState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/openapi.json", get(|| async { Json(Contract::openapi()) }))
        .route("/v1/me", get(me))
        .route("/v1/inbox", get(inbox::list))
        .route("/v1/accounts/{id}", get(account))
        .merge(audit::routes())
        .merge(applications::routes())
        .merge(applications::screening::routes())
        .merge(applications::inquiry::routes())
        .merge(candidate::routes())
        .merge(evidence::routes())
        .merge(interviews::routes())
        .merge(closure::routes())
        .merge(staffing::routes())
        .with_state(state)
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    if env::args().nth(1).as_deref() == Some("--openapi") {
        println!("{}", Contract::openapi().to_json()?);
        return Ok(());
    }
    if env::args().nth(1).as_deref() == Some("import") {
        return import().await;
    }
    if env::args().nth(1).as_deref() == Some("index") {
        return index().await;
    }
    let state = AppState {
        inbox_delay_minutes: env::var("DOXA_INBOX_DELAY_MINUTES")
            .unwrap_or_else(|_| "1440".into())
            .parse()?,
        db: PgPoolOptions::new()
            .max_connections(5)
            .connect(&env::var("DATABASE_URL")?)
            .await?,
        http: reqwest::Client::builder()
            .timeout(Duration::from_secs(8))
            .build()?,
        auth_url: format!(
            "{}/auth/v1/user",
            env::var("SUPABASE_URL")?.trim_end_matches('/')
        ),
        publishable_key: env::var("SUPABASE_PUBLISHABLE_KEY")?,
    };
    let listener = tokio::net::TcpListener::bind("127.0.0.1:8080").await?;
    axum::serve(listener, app(state)).await?;
    Ok(())
}

/// Files existing applications from the CV archive. Prints counts and source IDs
/// only. Exits with 1 when sources need attention and 2 when nothing could run.
async fn import() -> Result<(), Box<dyn std::error::Error>> {
    let stop = |message: &str| -> ! {
        eprintln!("{message}");
        std::process::exit(2)
    };
    let options = applications::import::Options::parse(env::args().skip(2))
        .unwrap_or_else(|message| stop(&message));
    let db = PgPoolOptions::new()
        .max_connections(2)
        .connect(&env::var("DATABASE_URL")?)
        .await?;
    let report = applications::import::run(&db, &options)
        .await
        .unwrap_or_else(|message| stop(&format!("Nothing was imported. {message}")));
    println!("{}", serde_json::to_string_pretty(&report.summary())?);
    if report.problems() {
        std::process::exit(1);
    }
    Ok(())
}

/// Builds the evidence index from stored CVs. Prints counts and source IDs
/// only. Exits with 1 when some CVs failed and 2 when nothing could run.
async fn index() -> Result<(), Box<dyn std::error::Error>> {
    let stop = |message: &str| -> ! {
        eprintln!("{message}");
        std::process::exit(2)
    };
    let options = evidence::index::Options::parse(env::args().skip(2))
        .unwrap_or_else(|message| stop(&message));
    let db = PgPoolOptions::new()
        .max_connections(2)
        .connect(&env::var("DATABASE_URL")?)
        .await?;
    let report = evidence::index::run(&db, &options)
        .await
        .unwrap_or_else(|message| stop(&format!("Nothing was indexed. {message}")));
    let summary = serde_json::json!({
        "pipeline": report.pipeline,
        "indexed": report.indexed.len(),
        "unchanged": report.unchanged,
        "no_text": report.no_text,
        "failed": report.failed,
        "passages": report.passages,
        "withheld": report.withheld,
    });
    println!("{}", serde_json::to_string_pretty(&summary)?);
    if !report.failed.is_empty() {
        std::process::exit(1);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request};
    use tower::ServiceExt;

    pub(crate) fn test_state() -> AppState {
        AppState {
            inbox_delay_minutes: 1440,
            db: PgPool::connect_lazy("postgres://localhost/doxa").unwrap(),
            http: reqwest::Client::new(),
            auth_url: String::new(),
            publishable_key: String::new(),
        }
    }

    #[tokio::test]
    async fn throttled_auth_provider_does_not_expire_the_session() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut state = test_state();
        state.auth_url = format!("http://{}/user", listener.local_addr().unwrap());
        tokio::spawn(async move {
            let auth =
                Router::new().route("/user", get(|| async { StatusCode::TOO_MANY_REQUESTS }));
            axum::serve(listener, auth).await.unwrap();
        });
        let response = app(state)
            .oneshot(
                Request::get("/v1/me")
                    .header(AUTHORIZATION, "Bearer test")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    }

    #[tokio::test]
    async fn anonymous_identity_read_is_unauthorized() {
        let response = app(test_state())
            .oneshot(Request::get("/v1/me").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }
}
