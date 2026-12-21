//! Database tests need TEST_DATABASE_URL with the migrations applied. Everything runs in
//! one transaction that is never committed, so nothing stays behind.
use super::*;
use crate::app;
use axum::{
    body::{Body, to_bytes},
    http::{Request, header::AUTHORIZATION},
};
use serde_json::{Value, json};
use sqlx::{Executor, PgPool, postgres::PgPoolOptions};
use tower::ServiceExt;

struct Fixture {
    state: AppState,
    hr: Uuid,
    other_hr: Uuid,
    manager: Uuid,
    open: Uuid,
    restricted: Uuid,
}

/// Accepts any account ID as its own access token.
async fn auth_server() -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/user", listener.local_addr().unwrap());
    let user = get(|headers: HeaderMap| async move {
        let token = headers[AUTHORIZATION].to_str().unwrap();
        Json(json!({ "id": token.trim_start_matches("Bearer ") }))
    });
    tokio::spawn(async move {
        axum::serve(listener, Router::new().route("/user", user))
            .await
            .unwrap();
    });
    url
}

impl Fixture {
    async fn new() -> Self {
        let db = PgPoolOptions::new()
            .max_connections(1)
            .connect(&std::env::var("TEST_DATABASE_URL").expect("TEST_DATABASE_URL"))
            .await
            .unwrap();
        db.execute("BEGIN").await.unwrap();
        let [hr, other_hr, manager, open, restricted] = [(); 5].map(|_| Uuid::new_v4());
        sqlx::query("INSERT INTO doxa.departments(name) VALUES ('Sales') ON CONFLICT DO NOTHING")
            .execute(&db)
            .await
            .unwrap();
        for (id, name, role) in [
            (hr, "Test HR", "hr"),
            (other_hr, "Ungranted HR", "hr"),
            (manager, "Test Manager", "manager"),
        ] {
            sqlx::query("INSERT INTO auth.users(id) VALUES ($1)")
                .bind(id)
                .execute(&db)
                .await
                .unwrap();
            sqlx::query(
                "INSERT INTO doxa.accounts(id, display_name, role, department_id)
                VALUES ($1, $2, $3::doxa.workspace_role,
                    (SELECT id FROM doxa.departments WHERE name = 'Sales'))",
            )
            .bind(id)
            .bind(name)
            .bind(role)
            .execute(&db)
            .await
            .unwrap();
        }
        for id in [open, restricted] {
            sqlx::query("INSERT INTO doxa.campaigns(id, reference, title) VALUES ($1, $2, 'Test')")
                .bind(id)
                .bind(id.to_string())
                .execute(&db)
                .await
                .unwrap();
        }
        // Even an explicit grant must not let another role in.
        for account in [hr, manager] {
            sqlx::query("INSERT INTO doxa.audit_access(account_id, campaign_id) VALUES ($1, $2)")
                .bind(account)
                .bind(open)
                .execute(&db)
                .await
                .unwrap();
        }
        Self {
            state: AppState {
                inbox_delay_minutes: 1440,
                db,
                http: reqwest::Client::new(),
                auth_url: auth_server().await,
                publishable_key: String::new(),
            },
            hr,
            other_hr,
            manager,
            open,
            restricted,
        }
    }

    fn db(&self) -> &PgPool {
        &self.state.db
    }

    fn event(&self, campaign: Option<Uuid>, action: &'static str) -> NewEvent<'static> {
        NewEvent {
            actor: self.manager,
            campaign,
            category: AuditCategory::Decision,
            action,
            resource_type: "staffing_request",
            resource_id: Uuid::new_v4(),
            label: "Account Manager request",
            revision: Some(1),
            profile: ProfileAt::NotCreated,
            reason: Some("Recorded reason"),
            source_event: None,
        }
    }

    async fn append(&self, event: NewEvent<'_>) -> i64 {
        append(&mut self.db().acquire().await.unwrap(), event)
            .await
            .unwrap()
    }

    async fn request(&self, method: &str, account: Uuid, path: &str) -> (StatusCode, Value) {
        let response = app(self.state.clone())
            .oneshot(
                Request::builder()
                    .method(method)
                    .uri(format!("/v1/audit/{path}"))
                    .header(AUTHORIZATION, format!("Bearer {account}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let status = response.status();
        let body = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        (status, serde_json::from_slice(&body).unwrap_or_default())
    }

    async fn ids(&self, path: &str) -> Vec<i64> {
        let (status, body) = self.request("GET", self.hr, path).await;
        assert_eq!(status, StatusCode::OK, "{path}");
        let events = body["events"].as_array().unwrap();
        events.iter().map(|e| e["id"].as_i64().unwrap()).collect()
    }
}

#[tokio::test]
#[ignore = "needs TEST_DATABASE_URL"]
async fn an_appended_event_keeps_its_author_reason_revision_and_profile() {
    let f = Fixture::new().await;
    let first = f
        .append(f.event(Some(f.open), "staffing_request.submitted"))
        .await;
    let second = f
        .append(NewEvent {
            revision: Some(2),
            profile: ProfileAt::Version(3),
            source_event: Some(first),
            ..f.event(Some(f.open), "staffing_request.approved")
        })
        .await;
    f.db()
        .execute("UPDATE doxa.accounts SET display_name = 'Renamed'")
        .await
        .unwrap();
    let (status, event) = f.request("GET", f.hr, &format!("events/{second}")).await;
    assert_eq!(status, StatusCode::OK);
    for (field, value) in [
        ("actor_name", json!("Test Manager")),
        ("actor_role", json!("manager")),
        ("category", json!("decision")),
        ("reason", json!("Recorded reason")),
        ("revision", json!(2)),
        ("profile", json!("versioned")),
        ("profile_version", json!(3)),
        ("source_event_id", json!(first)),
    ] {
        assert_eq!(event[field], value, "{field}");
    }
    let (_, event) = f.request("GET", f.hr, &format!("events/{first}")).await;
    assert_eq!(event["profile"], "not_created");
    assert_eq!(event["profile_version"], Value::Null);
}

#[tokio::test]
#[ignore = "needs TEST_DATABASE_URL"]
async fn an_event_rolls_back_with_its_change_and_needs_a_known_actor() {
    let f = Fixture::new().await;
    let mut db = f.db().acquire().await.unwrap();
    db.execute("SAVEPOINT change").await.unwrap();
    let event = f.event(Some(f.open), "staffing_request.approved");
    append(&mut db, event).await.unwrap();
    db.execute("ROLLBACK TO change").await.unwrap();
    let unknown = NewEvent {
        actor: Uuid::new_v4(),
        ..f.event(Some(f.open), "staffing_request.approved")
    };
    assert!(append(&mut db, unknown).await.is_err());
    drop(db);
    assert!(f.ids("events").await.is_empty());
}

#[tokio::test]
#[ignore = "needs TEST_DATABASE_URL"]
async fn the_database_rejects_changes_to_recorded_events() {
    let f = Fixture::new().await;
    let id = f
        .append(f.event(Some(f.open), "staffing_request.approved"))
        .await;
    let mut db = f.db().acquire().await.unwrap();
    for statement in [
        "UPDATE doxa.audit_events SET reason = 'changed'",
        "DELETE FROM doxa.audit_events",
        "TRUNCATE doxa.audit_events CASCADE",
        "TRUNCATE doxa.campaigns CASCADE",
        "INSERT INTO doxa.audit_events(id, action, resource_type, resource_id)
            OVERRIDING SYSTEM VALUE SELECT id, action, resource_type, resource_id
            FROM doxa.audit_events ON CONFLICT (id) DO UPDATE SET reason = 'changed'",
    ] {
        db.execute("SAVEPOINT attempt").await.unwrap();
        let error = db.execute(statement).await.unwrap_err();
        let error = error.as_database_error().unwrap();
        assert_eq!(error.code().unwrap(), "42501", "{statement}");
        assert!(error.message().contains("append-only"), "{statement}");
        db.execute("ROLLBACK TO attempt").await.unwrap();
    }
    drop(db);
    for method in ["POST", "PUT", "PATCH", "DELETE"] {
        for path in ["events".to_owned(), format!("events/{id}")] {
            let (status, _) = f.request(method, f.hr, &path).await;
            assert_eq!(status, StatusCode::METHOD_NOT_ALLOWED);
        }
    }
    assert_eq!(f.ids("events").await, [id]);
}

#[tokio::test]
#[ignore = "needs TEST_DATABASE_URL"]
async fn only_a_granted_hr_account_reads_a_campaign_until_revocation() {
    let f = Fixture::new().await;
    let restricted = f
        .append(f.event(Some(f.restricted), "outcome.recorded"))
        .await;
    let unscoped = f
        .append(NewEvent {
            profile: ProfileAt::NotApplicable,
            ..f.event(None, "staffing_request.denied")
        })
        .await;
    let visible = f
        .append(NewEvent {
            source_event: Some(restricted),
            ..f.event(Some(f.open), "staffing_request.approved")
        })
        .await;

    assert_eq!(f.ids("events").await, [visible]);
    let (_, event) = f.request("GET", f.hr, &format!("events/{visible}")).await;
    assert_eq!(event["source_event_id"], Value::Null);
    for hidden in [restricted, unscoped, i64::MAX] {
        let (status, body) = f.request("GET", f.hr, &format!("events/{hidden}")).await;
        assert_eq!((status, body), (StatusCode::NOT_FOUND, Value::Null));
        // A hidden event is not a usable cursor either.
        assert!(f.ids(&format!("events?before={hidden}")).await.is_empty());
    }
    for campaign in [f.restricted, Uuid::new_v4()] {
        let path = format!("events?campaign={campaign}");
        assert_eq!(f.request("GET", f.hr, &path).await.0, StatusCode::FORBIDDEN);
    }
    let (_, filters) = f.request("GET", f.hr, "filters").await;
    assert_eq!(filters["campaigns"].as_array().unwrap().len(), 1);
    assert_eq!(filters["actions"], json!(["staffing_request.approved"]));

    let paths = [
        "events".to_owned(),
        format!("events/{visible}"),
        "filters".to_owned(),
    ];
    for account in [f.other_hr, f.manager] {
        for path in &paths {
            let (status, body) = f.request("GET", account, path).await;
            assert_eq!((status, body), (StatusCode::FORBIDDEN, Value::Null));
        }
    }

    sqlx::query("INSERT INTO doxa.audit_access(account_id) VALUES ($1)")
        .bind(f.hr)
        .execute(f.db())
        .await
        .unwrap();
    // The demo seed may hold other events without a campaign.
    let own = format!("events?actor={}", f.manager);
    assert_eq!(f.ids(&own).await, [visible, unscoped]);

    sqlx::query("UPDATE doxa.audit_access SET revoked_at = now() WHERE campaign_id = $1")
        .bind(f.open)
        .execute(f.db())
        .await
        .unwrap();
    assert_eq!(f.ids(&own).await, [unscoped]);
    let (status, _) = f.request("GET", f.hr, &paths[1]).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let path = format!("events?campaign={}", f.open);
    assert_eq!(f.request("GET", f.hr, &path).await.0, StatusCode::FORBIDDEN);

    f.db()
        .execute("UPDATE doxa.audit_access SET revoked_at = now()")
        .await
        .unwrap();
    for path in &paths {
        assert_eq!(f.request("GET", f.hr, path).await.0, StatusCode::FORBIDDEN);
    }
}

#[tokio::test]
#[ignore = "needs TEST_DATABASE_URL"]
async fn filters_combine_and_pages_cover_every_event_once() {
    let f = Fixture::new().await;
    let record = Uuid::new_v4();
    // The last second of 30 June and the first of July in Algiers, which is UTC+1.
    let mut dated = Vec::new();
    for (at, actor, label) in [
        ("2026-06-30T22:59:59Z", f.manager, "Interview 100%"),
        ("2026-06-30T23:00:00Z", f.hr, "Interview 1005"),
    ] {
        let id: i64 = sqlx::query_scalar(
            "INSERT INTO doxa.audit_events(occurred_at, actor_id, actor_role, campaign_id,
                action, resource_type, resource_id, resource_label)
            VALUES ($1::text::timestamptz, $2, 'hr', $3, 'interview.moved', 'interview', $4, $5)
            RETURNING id",
        )
        .bind(at)
        .bind(actor)
        .bind(f.open)
        .bind(record)
        .bind(label)
        .fetch_one(f.db())
        .await
        .unwrap();
        dated.push(id);
    }
    let [june, july] = dated[..] else {
        unreachable!()
    };
    let (manager, open) = (f.manager, f.open);
    for (query, expected) in [
        ("to=2026-06-30".to_owned(), vec![june]),
        ("from=2026-07-01&to=2026-07-01".to_owned(), vec![july]),
        ("from=2026-07-02".to_owned(), vec![]),
        (format!("actor={manager}"), vec![june]),
        ("event=interview.moved".to_owned(), vec![july, june]),
        ("event=interview".to_owned(), vec![]),
        (format!("record={record}"), vec![july, june]),
        ("record=INTERVIEW%20100%25".to_owned(), vec![june]),
        (
            format!("campaign={open}&actor={manager}&from=2026-07-01"),
            vec![],
        ),
    ] {
        assert_eq!(f.ids(&format!("events?{query}")).await, expected, "{query}");
    }
    for query in ["from=junk", "actor=1", "to=2026-02-30"] {
        let (status, _) = f.request("GET", f.hr, &format!("events?{query}")).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{query}");
    }

    let mut expected = vec![june, july];
    for _ in 0..PAGE {
        expected.push(f.append(f.event(Some(f.open), "profile.approved")).await);
    }
    expected.reverse();
    let (_, page) = f.request("GET", f.hr, "events").await;
    let next = page["next"].as_i64().unwrap();
    assert_eq!(next, expected[PAGE - 1]);
    let mut all = f.ids("events").await;
    let (_, last) = f
        .request("GET", f.hr, &format!("events?before={next}"))
        .await;
    assert_eq!(last["next"], Value::Null);
    all.extend(f.ids(&format!("events?before={next}")).await);
    assert_eq!(all, expected);
}
