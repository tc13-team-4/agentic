use super::*;
use crate::app;
use axum::{
    body::{Body, to_bytes},
    http::{Request, header::AUTHORIZATION},
};
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;

#[path = "staffing/launch_tests.rs"]
mod launch;

#[path = "applications_tests.rs"]
mod applications;

fn account_manager() -> Value {
    json!({
        "jobTitle": "Account Manager",
        "department": "Sales",
        "justification": "Two new contracts need dedicated coverage.",
        "targetDate": "2099-04-01",
        "vacancies": [
            {"location": "Oran", "count": "2"},
            {"location": "Tlemcen", "count": "1"}
        ],
        "responsibilities": ["Manage accounts and renewals."],
        "essential": ["French", "English"],
        "preferred": [],
        "trainable": ["CRM"],
        "criteria": []
    })
}

fn issues(change: impl FnOnce(&mut Value)) -> Vec<(String, String)> {
    let mut value = account_manager();
    change(&mut value);
    serde_json::from_value::<StaffingContent>(value)
        .unwrap()
        .normalized()
        .issues()
        .into_iter()
        .map(|issue| (issue.path, issue.message))
        .collect()
}

#[test]
fn a_complete_request_has_no_issues() {
    assert_eq!(issues(|_| {}), []);
    assert_eq!(issues(|r| r["vacancies"][0]["count"] = json!("002")), []);
}

#[test]
fn missing_and_blank_fields_are_reported_by_path() {
    let found = issues(|r| {
        r["jobTitle"] = json!("  ");
        r["justification"] = json!("");
        r["department"] = json!("");
        r["responsibilities"] = json!([]);
        r["essential"] = json!([]);
        r["vacancies"] = json!([]);
    });
    let paths: Vec<_> = found.iter().map(|(path, _)| path.as_str()).collect();
    assert_eq!(
        paths,
        [
            "jobTitle",
            "department",
            "justification",
            "vacancies",
            "responsibilities",
            "essential"
        ]
    );
    assert_eq!(
        issues(|r| r["responsibilities"] = json!([" "]))[0].0,
        "responsibilities.0"
    );
}

#[test]
fn vacancy_counts_must_be_positive_whole_numbers() {
    for count in [
        "0", "000", "-1", "1.5", "", " 2", "two", "+1", "٢", "1000000",
    ] {
        let found = issues(|r| r["vacancies"][1]["count"] = json!(count));
        assert_eq!(found.len(), 1, "{count:?}");
        assert_eq!(found[0].0, "vacancies.1.count", "{count:?}");
    }
}

#[test]
fn target_date_must_be_a_real_iso_date() {
    for date in ["", "2027-02-30", "2027-4-1", "next month", "2099-04-01 "] {
        let found = issues(|r| r["targetDate"] = json!(date));
        assert_eq!(found[0].0, "targetDate", "{date:?}");
    }
}

#[test]
fn target_date_cannot_be_in_the_past() {
    let on = |days| (today() + TimeDelta::days(days)).to_string();
    assert_eq!(
        issues(|r| r["targetDate"] = json!(on(-1))),
        [("targetDate".into(), "Choose today or a later date.".into())]
    );
    assert!(issues(|r| r["targetDate"] = json!(on(0))).is_empty());
}

#[test]
fn repeated_sites_and_skills_are_rejected() {
    let found = issues(|r| r["vacancies"][1]["location"] = json!(" ORAN "));
    assert_eq!(found[0].1, "This location is already listed.");
    let found = issues(|r| r["trainable"] = json!(["french"]));
    assert_eq!(found[0].0, "trainable.0");
}

#[test]
fn incomplete_criteria_are_rejected_but_grid_gaps_are_not() {
    let row = |anchors: Value| {
        json!([{
            "skill": "French",
            "criterion": "Explain a contract",
            "method": "Role-play",
            "anchors": anchors
        }])
    };
    let unscored = json!(["", "", "", "", ""]);
    assert_eq!(issues(|r| r["criteria"] = row(unscored)), []);
    let found = issues(|r| r["criteria"] = row(json!(["Only one"])));
    assert_eq!(found[0].0, "criteria.0");
}

#[tokio::test]
async fn anonymous_staffing_calls_are_unauthorized() {
    let id = Uuid::new_v4();
    for (method, path) in [
        ("GET", String::new()),
        ("GET", format!("/{id}")),
        ("PUT", format!("/{id}")),
        ("POST", format!("/{id}/submit")),
    ] {
        let request = Request::builder()
            .method(method)
            .uri(format!("/v1/staffing-requests{path}"))
            .body(Body::empty())
            .unwrap();
        let response = app(crate::tests::test_state())
            .oneshot(request)
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }
}

/// Uses a migrated database and a stand-in auth provider that treats the token as the user ID.
struct Api(AppState);

impl Api {
    async fn start() -> Self {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut state = crate::tests::test_state();
        state.auth_url = format!("http://{}/user", listener.local_addr().unwrap());
        let url = std::env::var("TEST_DATABASE_URL").expect("TEST_DATABASE_URL");
        state.db = PgPool::connect(&url).await.unwrap();
        tokio::spawn(async move {
            let user = |headers: HeaderMap| async move {
                let token = headers[AUTHORIZATION].to_str().unwrap();
                Json(json!({"id": token.trim_start_matches("Bearer ")}))
            };
            axum::serve(listener, Router::new().route("/user", get(user)))
                .await
                .unwrap();
        });
        Self(state)
    }

    async fn account(&self, role: &str) -> Uuid {
        let id = Uuid::new_v4();
        sqlx::query("INSERT INTO auth.users (id) VALUES ($1)")
            .bind(id)
            .execute(&self.0.db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO doxa.departments (name) VALUES ('Sales') ON CONFLICT DO NOTHING")
            .execute(&self.0.db)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO doxa.accounts (id, display_name, role, department_id)
            SELECT $1, 'Synthetic ' || $2, $2::doxa.workspace_role, id
            FROM doxa.departments WHERE name = 'Sales'",
        )
        .bind(id)
        .bind(role)
        .execute(&self.0.db)
        .await
        .unwrap();
        id
    }

    async fn call(
        &self,
        user: Uuid,
        method: &str,
        path: &str,
        body: Option<Value>,
    ) -> (u16, Value) {
        let request = Request::builder()
            .method(method)
            .uri(format!("/v1/staffing-requests{path}"))
            .header(AUTHORIZATION, format!("Bearer {user}"))
            .header("content-type", "application/json")
            .body(body.map_or(Body::empty(), |value| Body::from(value.to_string())))
            .unwrap();
        let response = app(self.0.clone()).oneshot(request).await.unwrap();
        let status = response.status().as_u16();
        let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    async fn read(&self, user: Uuid, id: Uuid) -> (u16, Value) {
        self.call(user, "GET", &format!("/{id}"), None).await
    }

    async fn save(&self, user: Uuid, id: Uuid, version: i32, content: &Value) -> (u16, Value) {
        let body = json!({"version": version, "content": content});
        self.call(user, "PUT", &format!("/{id}"), Some(body)).await
    }

    async fn submit(&self, user: Uuid, id: Uuid, version: i32) -> (u16, Value) {
        let body = json!({"version": version});
        self.call(user, "POST", &format!("/{id}/submit"), Some(body))
            .await
    }

    async fn lists(&self, user: Uuid, id: Uuid) -> bool {
        let (status, list) = self.call(user, "GET", "", None).await;
        assert_eq!(status, 200);
        list.as_array()
            .unwrap()
            .iter()
            .any(|row| row["id"] == json!(id))
    }
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn a_draft_is_private_until_its_revision_reaches_hr() {
    let api = Api::start().await;
    let manager = api.account("manager").await;
    let other = api.account("manager").await;
    let hr = api.account("hr").await;
    let recruiter = api.account("recruiter").await;
    let id = Uuid::new_v4();

    let mut draft = account_manager();
    draft["responsibilities"] = json!([]);
    draft["vacancies"][1]["count"] = json!("0");
    let (status, saved) = api.save(manager, id, 0, &draft).await;
    assert_eq!((status, &saved["version"]), (200, &json!(1)));
    let (_, reopened) = api.read(manager, id).await;
    assert_eq!(reopened["content"], draft);
    assert_eq!(reopened["submission"], Value::Null);

    // Nobody else can discover, read, change or submit the draft.
    for user in [other, hr] {
        assert!(!api.lists(user, id).await);
        assert_eq!(api.read(user, id).await.0, 404);
    }
    for version in [0, 1] {
        assert_eq!(api.save(other, id, version, &draft).await.0, 404);
    }
    assert_eq!(api.submit(other, id, 1).await.0, 404);
    assert_eq!(api.save(hr, id, 1, &draft).await.0, 403);
    assert_eq!(api.submit(hr, id, 1).await.0, 403);
    assert!(!api.lists(recruiter, id).await);
    assert_eq!(api.read(recruiter, id).await.0, 404);

    // A rejected submission changes nothing.
    let (status, invalid) = api.submit(manager, id, 1).await;
    assert_eq!(status, 422);
    assert_eq!(invalid["issues"][0]["path"], "vacancies.1.count");
    assert_eq!(invalid["issues"][1]["path"], "responsibilities");
    assert_eq!(invalid["issues"].as_array().unwrap().len(), 2);
    assert_eq!(api.read(manager, id).await, (200, reopened));

    let mut complete = account_manager();
    complete["jobTitle"] = json!(" Account Manager ");
    assert_eq!(api.save(manager, id, 1, &complete).await.0, 200);
    let (status, record) = api.submit(manager, id, 2).await;
    assert_eq!(status, 200);
    assert_eq!(record["status"], "submitted");
    assert_eq!(record["content"], account_manager());
    assert_eq!(record["submission"]["revision"], 1);
    assert_eq!(record["submission"]["submitted_by"], "Synthetic manager");
    let (actor, recent): (Uuid, bool) = sqlx::query_as(
        "SELECT submitted_by, now() - submitted_at < interval '5 minutes'
        FROM doxa.staffing_request_revisions WHERE request_id = $1",
    )
    .bind(id)
    .fetch_one(&api.0.db)
    .await
    .unwrap();
    assert_eq!((actor, recent), (manager, true));

    // HR and the owner read the same revision. It can no longer be edited.
    assert!(api.lists(hr, id).await);
    assert_eq!(api.read(hr, id).await, (200, record.clone()));
    assert!(!api.lists(other, id).await);
    assert_eq!(api.read(other, id).await.0, 404);
    assert_eq!(api.save(manager, id, 2, &complete).await.0, 409);
    assert_eq!(api.submit(manager, id, 2).await, (200, record));
    for sql in [
        "UPDATE doxa.staffing_request_revisions SET revision = 9",
        "DELETE FROM doxa.staffing_request_revisions",
        "TRUNCATE doxa.staffing_request_revisions CASCADE",
    ] {
        let error = sqlx::query(sql).execute(&api.0.db).await.unwrap_err();
        assert!(error.to_string().contains("cannot be changed"), "{error}");
    }
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn repeated_and_concurrent_writes_keep_one_request_and_one_revision() {
    let api = Api::start().await;
    let manager = api.account("manager").await;
    let id = Uuid::new_v4();
    let first = account_manager();
    let (a, b) = tokio::join!(
        api.save(manager, id, 0, &first),
        api.save(manager, id, 0, &first)
    );
    assert_eq!((a.0, b.0), (200, 200));
    assert_eq!((&a.1["version"], &b.1["version"]), (&json!(1), &json!(1)));

    // Two tabs edit the same version. One wins and the other is told to reload.
    let mut left = first.clone();
    left["jobTitle"] = json!("Left tab");
    let mut right = first.clone();
    right["jobTitle"] = json!("Right tab");
    let (a, b) = tokio::join!(
        api.save(manager, id, 1, &left),
        api.save(manager, id, 1, &right)
    );
    assert_eq!((a.0.min(b.0), a.0.max(b.0)), (200, 409));
    let winner = if a.0 == 200 { &left } else { &right };
    assert_eq!(&api.read(manager, id).await.1["content"], winner);
    // Retrying the winning save after a lost response is safe.
    let (status, retried) = api.save(manager, id, 1, winner).await;
    assert_eq!((status, &retried["version"]), (200, &json!(2)));

    // A stale tab cannot submit content that the manager has not seen.
    assert_eq!(api.submit(manager, id, 1).await.0, 409);
    let (a, b, c) = tokio::join!(
        api.submit(manager, id, 2),
        api.submit(manager, id, 2),
        api.submit(manager, id, 2)
    );
    assert_eq!((a.0, b.0, c.0), (200, 200, 200));
    assert_eq!(a.1, b.1);
    assert_eq!(b.1, c.1);
    let revisions: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM doxa.staffing_request_revisions WHERE request_id = $1",
    )
    .bind(id)
    .fetch_one(&api.0.db)
    .await
    .unwrap();
    assert_eq!(revisions, 1);
    let events: Vec<(Uuid, String, i32)> = sqlx::query_as(
        "SELECT actor_id, action, revision FROM doxa.audit_events WHERE resource_id = $1",
    )
    .bind(id)
    .fetch_all(&api.0.db)
    .await
    .unwrap();
    assert_eq!(
        events,
        [(manager, "staffing_request.submitted".to_owned(), 1)]
    );
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn malformed_drafts_are_refused_without_a_record() {
    let api = Api::start().await;
    let manager = api.account("manager").await;
    let id = Uuid::new_v4();
    let mut unknown = account_manager();
    unknown["approved"] = json!(true);
    assert_eq!(api.save(manager, id, 0, &unknown).await.0, 400);
    let mut null = account_manager();
    null["jobTitle"] = json!("Account\u{0}Manager");
    assert_eq!(api.save(manager, id, 0, &null).await.0, 400);
    let mut large = account_manager();
    large["justification"] = json!("x".repeat(300_000));
    assert_eq!(api.save(manager, id, 0, &large).await.0, 413);
    assert_eq!(api.save(manager, id, 3, &account_manager()).await.0, 404);
    assert!(!api.lists(manager, id).await);
}

impl Api {
    async fn review(
        &self,
        user: Uuid,
        id: Uuid,
        revision: i32,
        action: &str,
        message: &str,
    ) -> u16 {
        self.call(
            user,
            "POST",
            &format!("/{id}/review"),
            Some(json!({"revision":revision,"action":action,"message":message})),
        )
        .await
        .0
    }
}
#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL"]
async fn only_one_final_decision_can_release_a_request() {
    let api = Api::start().await;
    let manager = api.account("manager").await;
    let hr = api.account("hr").await;
    let recruiter = api.account("recruiter").await;
    for action in ["approve", "deny", "race"] {
        let id = Uuid::new_v4();
        api.save(manager, id, 0, &account_manager()).await;
        assert_eq!(api.review(hr, id, 1, "approve", "ok").await, 404);
        api.submit(manager, id, 1).await;
        assert!(!api.lists(recruiter, id).await);
        for role in [manager, recruiter, api.account("candidate").await] {
            assert_eq!(api.review(role, id, 1, "approve", "ok").await, 403);
        }
        assert_eq!(api.review(hr, id, 1, "deny", " ").await, 400);
        assert_eq!(api.review(hr, id, 1, "approve", "").await, 400);
        assert_eq!(
            api.call(
                hr,
                "POST",
                &format!("/{id}/review"),
                Some(json!({"revision":1,"action":"approve"}))
            )
            .await
            .0,
            400
        );
        if action == "race" {
            let (a, b) = tokio::join!(
                api.review(hr, id, 1, "approve", "budget"),
                api.review(hr, id, 1, "deny", "budget")
            );
            assert_eq!((a.min(b), a.max(b)), (200, 409));
        } else {
            assert_eq!(api.review(hr, id, 1, action, "budget").await, 200);
        }
        assert_eq!(api.review(hr, id, 1, "approve", "again").await, 409);
        let record = api.read(manager, id).await.1;
        assert_eq!(record["history"][0]["message"], "budget");
        let approved = record["status"] == "approved";
        if action != "race" {
            assert_eq!(approved, action == "approve");
        }
        assert_eq!(api.lists(recruiter, id).await, approved);
        let count:i64=sqlx::query_scalar(
 "SELECT count(*) FROM doxa.recruiter_handoffs h JOIN doxa.audit_events e ON h.event_id=e.id
 WHERE h.request_id=$1 AND e.action='staffing_request.handoff_created'",
 ).bind(id).fetch_one(&api.0.db).await.unwrap();
        assert_eq!(count, i64::from(approved));
    }
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL"]
async fn clarification_rounds_keep_work_private_and_pin_both_values() {
    let api = Api::start().await;
    let manager = api.account("manager").await;
    let other = api.account("manager").await;
    let hr = api.account("hr").await;
    let recruiter = api.account("recruiter").await;
    let id = Uuid::new_v4();
    let mut data = account_manager();
    api.save(manager, id, 0, &data).await;
    api.submit(manager, id, 1).await;
    for rev in 1..=2 {
        let submitted = api.read(manager, id).await.1["submission"]["submitted_at"].clone();
        let path = format!("/{id}/review");
        let ask = |field: &str| {
            Some(json!({"revision":rev,"action":"clarify","field":field,"message":"Which skills?"}))
        };
        assert_eq!(api.call(hr, "POST", &path, ask("unknown")).await.0, 400);
        assert_eq!(api.call(hr, "POST", &path, ask("essential")).await.0, 200);
        assert_eq!(api.review(hr, id, rev, "approve", "ok").await, 409);
        assert!(!api.lists(recruiter, id).await);
        let version = api.read(manager, id).await.1["version"].as_i64().unwrap() as i32;
        assert_eq!(api.submit(manager, id, version).await.0, 400);
        let old = data.clone();
        data["essential"] = json!(["English", format!("Skill {rev}")]);
        let body = json!({"content":data,"version":version,"reply":"Updated skills"});
        let path = format!("/{id}");
        assert_eq!(
            api.call(other, "PUT", &path, Some(body.clone())).await.0,
            404
        );
        assert_eq!(api.call(manager, "PUT", &path, Some(body)).await.0, 200);
        let private = api.read(hr, id).await.1;
        assert_eq!(private["content"], old);
        assert_eq!(private["history"][0]["reply"], Value::Null);
        assert_eq!(private["reply"], Value::Null);
        assert_eq!(api.submit(manager, id, version + 1).await.0, 200);
        let record = api.read(hr, id).await.1;
        let entry = &record["history"][0];
        assert_eq!(entry["submitted_at"], submitted);
        assert_eq!(api.read(other, id).await.0, 404);
        assert!(!api.lists(other, id).await);
        assert_eq!(entry["before"], old);
        assert_eq!(entry["after"], data);
        assert_eq!(entry["reply"], "Updated skills");
        assert_eq!(record["history"].as_array().unwrap().len(), rev as usize);
        assert_eq!(api.review(hr, id, rev, "deny", "stale").await, 409);
    }
    assert_eq!(api.review(hr, id, 3, "approve", "ok").await, 200);
    assert_eq!(
        api.read(manager, id).await.1["history"][2]["before"],
        account_manager()
    );
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL"]
async fn manager_tracker_distinguishes_unstarted_work_from_submissions() {
    let api = Api::start().await;
    let manager = api.account("manager").await;
    let hr = api.account("hr").await;
    let id = Uuid::new_v4();
    assert_eq!(api.save(manager, id, 0, &account_manager()).await.0, 200);
    assert_eq!(api.submit(manager, id, 1).await.0, 200);
    assert_eq!(
        api.review(hr, id, 1, "approve", "Approved headcount").await,
        200
    );
    let (_, record) = api.read(manager, id).await;
    let (_, list) = api.call(manager, "GET", "", None).await;
    for item in [&record, &list[0]] {
        for field in [
            "posting_updated_at",
            "posting_submitted_at",
            "rubric_updated_at",
            "rubric_submitted_at",
        ] {
            assert_eq!(item.get(field), Some(&Value::Null));
        }
    }
}
#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn preparation_requires_the_approved_handoff() {
    let api = Api::start().await;
    let manager = api.account("manager").await;
    let hr = api.account("hr").await;
    let recruiter = api.account("recruiter").await;
    for action in ["approve", "deny"] {
        let id = Uuid::new_v4();
        let path = format!("/{id}/preparation");
        api.save(manager, id, 0, &account_manager()).await;
        api.submit(manager, id, 1).await;
        assert_eq!(api.call(recruiter, "GET", &path, None).await.0, 404);
        assert_eq!(api.review(hr, id, 1, action, "budget").await, 200);
        for user in [manager, recruiter, hr] {
            let (status, data) = api.call(user, "GET", &path, None).await;
            if action == "approve" {
                assert_eq!(status, 200);
                assert_eq!(data["approved"], account_manager());
                assert_eq!(data["revision"], 1);
            } else {
                assert_eq!(status, 404);
            }
        }
        assert_eq!(
            api.call(api.account("manager").await, "GET", &path, None)
                .await
                .0,
            404
        );
        assert_eq!(
            api.call(api.account("candidate").await, "GET", &path, None)
                .await
                .0,
            403
        );
    }
}

fn posting() -> Value {
    json!({"title":"Account Manager","description":"Support customers","responsibilities":["Renew contracts"],"essential":["French","English"],"preferred":[],"terms":"Permanent","documents":["Resume"],"instructions":"Apply online","channels":[{"channel":"Internal","reason":"Existing expertise"}],"notes":"Start this week"})
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn preparation_drafts_are_private_and_versioned() {
    let api = Api::start().await;
    let manager = api.account("manager").await;
    let hr = api.account("hr").await;
    let recruiter = api.account("recruiter").await;
    let other = api.account("recruiter").await;
    let id = Uuid::new_v4();
    let path = format!("/{id}/preparation");
    let draft = json!({"version":0,"submit":false,"posting":posting()});
    api.save(manager, id, 0, &account_manager()).await;
    api.submit(manager, id, 1).await;
    assert_eq!(
        api.call(recruiter, "PUT", &path, Some(draft.clone()))
            .await
            .0,
        404
    );
    api.review(hr, id, 1, "approve", "budget").await;
    let (a, b) = tokio::join!(
        api.call(recruiter, "PUT", &path, Some(draft.clone())),
        api.call(recruiter, "PUT", &path, Some(draft.clone()))
    );
    assert!(matches!((a.0, b.0), (200, 409) | (409, 200)), "{a:?} {b:?}");
    assert!(api.tasks(other, id).await.is_empty());
    assert_eq!(api.tasks(recruiter, id).await.len(), 1);
    assert_eq!(api.tasks(manager, id).await[0]["action"], "rubric");
    for user in [manager, hr, other] {
        let (_, view) = api.call(user, "GET", &path, None).await;
        assert!(view["posting"].is_null());
        assert_eq!(
            api.call(user, "PUT", &path, Some(draft.clone())).await.0,
            403
        );
    }
    let (_, view) = api.call(recruiter, "GET", &path, None).await;
    assert_eq!(view["posting"], posting());
    assert_eq!(view["posting_version"], 1);
    let rubric = json!({"version":0,"submit":false,"rubric":[]});
    assert_eq!(
        api.call(recruiter, "PUT", &path, Some(rubric.clone()))
            .await
            .0,
        403
    );
    assert_eq!(
        api.call(
            api.account("manager").await,
            "PUT",
            &path,
            Some(rubric.clone())
        )
        .await
        .0,
        404
    );
    assert_eq!(api.call(manager, "PUT", &path, Some(rubric)).await.0, 200);
    assert!(api.call(hr, "GET", &path, None).await.1["rubric"].is_null());
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn preparation_checks_both_submissions_and_preserves_the_approved_source() {
    let api = Api::start().await;
    let manager = api.account("manager").await;
    let hr = api.account("hr").await;
    let recruiter = api.account("recruiter").await;
    let id = Uuid::new_v4();
    let path = format!("/{id}/preparation");
    let criterion = |skill: &str| json!({"skill":skill,"method":"Interview","criterion":"Explain a renewal","anchors":["No response","Fragments","Clear","Detailed","Precise and persuasive"]});
    let mut approved = account_manager();
    approved["criteria"] = json!([criterion("French")]);
    api.save(manager, id, 0, &approved).await;
    api.submit(manager, id, 1).await;
    api.review(hr, id, 1, "approve", "budget").await;
    let p = json!({"version":0,"submit":true,"posting":posting()});
    let g = json!({"version":0,"submit":true,"rubric":[criterion("French"),criterion("English")]});
    for (field, value) in [
        ("documents", json!([])),
        ("terms", json!(" ")),
        ("channels", json!([{"channel":"Internal","reason":" "}])),
    ] {
        let mut invalid = p.clone();
        invalid["posting"][field] = value;
        assert_eq!(
            api.call(recruiter, "PUT", &path, Some(invalid)).await.0,
            422
        );
    }
    let mut incomplete = g.clone();
    incomplete["rubric"][1]["anchors"][4] = json!(" ");
    for rows in [
        approved["criteria"].clone(),
        incomplete["rubric"].clone(),
        json!([criterion("English"), criterion("French"), criterion("CRM")]),
    ] {
        assert_eq!(
            api.call(
                manager,
                "PUT",
                &path,
                Some(json!({"version":0,"submit":true,"rubric":rows}))
            )
            .await
            .0,
            422
        );
    }
    let (a, b) = tokio::join!(
        api.call(manager, "PUT", &path, Some(g.clone())),
        api.call(recruiter, "PUT", &path, Some(p.clone()))
    );
    assert_eq!((a.0, b.0), (200, 200));
    let (_, view) = api.call(hr, "GET", &path, None).await;
    assert_eq!(view["posting"], posting());
    assert_eq!(view["rubric"], g["rubric"]);
    assert!(api.tasks(manager, id).await.is_empty());
    assert!(api.tasks(recruiter, id).await.is_empty());
    assert_eq!(view["posting_submitted"], true);
    assert_eq!(view["rubric_submitted"], true);
    assert_eq!(api.read(manager, id).await.1["content"], approved);
    assert_eq!(api.call(manager, "PUT", &path, Some(g)).await.0, 409);
}

impl Api {
    async fn inbox(&self, user: Uuid) -> (u16, Value) {
        let request = Request::get("/v1/inbox")
            .header(AUTHORIZATION, format!("Bearer {user}"))
            .body(Body::empty())
            .unwrap();
        let response = app(self.0.clone()).oneshot(request).await.unwrap();
        let status = response.status().as_u16();
        let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    async fn tasks(&self, user: Uuid, id: Uuid) -> Vec<Value> {
        let (status, data) = self.inbox(user).await;
        assert_eq!(status, 200);
        data["items"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|item| item["request_id"] == json!(id))
            .cloned()
            .collect()
    }
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn inbox_only_shows_authorized_pending_reviews() {
    let api = Api::start().await;
    let manager = api.account("manager").await;
    let hr = api.account("hr").await;
    let id = Uuid::new_v4();
    assert_eq!(api.inbox(api.account("candidate").await).await.0, 403);
    api.save(manager, id, 0, &account_manager()).await;
    assert!(api.tasks(hr, id).await.is_empty());
    api.submit(manager, id, 1).await;
    let items = api.tasks(hr, id).await;
    assert_eq!(items.len(), 1);
    assert_eq!(items[0]["action"], "review");
    assert_eq!(items[0]["job_title"], "Account Manager");
    assert!(api.tasks(manager, id).await.is_empty());
    assert!(
        api.tasks(api.account("assessor").await, id)
            .await
            .is_empty()
    );
    api.review(hr, id, 1, "deny", "No budget").await;
    assert!(api.tasks(hr, id).await.is_empty());
    assert!(
        api.tasks(api.account("recruiter").await, id)
            .await
            .is_empty()
    );
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn inbox_follows_the_review_turn_without_restarting_the_clock_on_private_edits() {
    let api = Api::start().await;
    let manager = api.account("manager").await;
    let other = api.account("manager").await;
    let hr = api.account("hr").await;
    let recruiter = api.account("recruiter").await;
    let id = Uuid::new_v4();
    api.save(manager, id, 0, &account_manager()).await;
    api.submit(manager, id, 1).await;
    let question =
        json!({"revision":1,"action":"clarify","field":"essential","message":"Which skills?"});
    assert_eq!(
        api.call(hr, "POST", &format!("/{id}/review"), Some(question))
            .await
            .0,
        200
    );
    assert!(api.tasks(hr, id).await.is_empty());
    assert!(api.tasks(other, id).await.is_empty());
    assert!(api.tasks(recruiter, id).await.is_empty());
    let pending = api.tasks(manager, id).await;
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0]["action"], "clarify");
    let mut data = account_manager();
    data["jobTitle"] = json!("Changed privately");
    let version = api.read(manager, id).await.1["version"].as_i64().unwrap() as i32;
    let save = json!({"version":version,"content":data,"reply":"Updated"});
    assert_eq!(
        api.call(manager, "PUT", &format!("/{id}"), Some(save))
            .await
            .0,
        200
    );
    assert_eq!(api.tasks(manager, id).await, pending);
    assert_eq!(api.submit(manager, id, version + 1).await.0, 200);
    assert!(api.tasks(manager, id).await.is_empty());
    let revised = api.tasks(hr, id).await;
    assert_eq!(revised.len(), 1);
    assert_eq!(revised[0]["revision"], 2);
    assert_eq!(revised[0]["job_title"], "Changed privately");
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn inbox_has_one_recruiter_action_per_approved_handoff() {
    let api = Api::start().await;
    let manager = api.account("manager").await;
    let hr = api.account("hr").await;
    let recruiter = api.account("recruiter").await;
    let id = Uuid::new_v4();
    api.save(manager, id, 0, &account_manager()).await;
    api.submit(manager, id, 1).await;
    assert!(api.tasks(recruiter, id).await.is_empty());
    assert_eq!(api.review(hr, id, 1, "approve", "Budget").await, 200);
    assert_eq!(api.review(hr, id, 1, "approve", "Budget").await, 409);
    assert!(api.tasks(hr, id).await.is_empty());
    let handoff = api.tasks(recruiter, id).await;
    assert_eq!(handoff.len(), 1);
    assert_eq!(handoff[0]["action"], "posting");
    assert_eq!(handoff[0]["revision"], 1);
    assert_eq!(api.tasks(recruiter, id).await, handoff);
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn inbox_delay_marks_the_original_item_once() {
    let mut api = Api::start().await;
    let manager = api.account("manager").await;
    let hr = api.account("hr").await;
    let id = Uuid::new_v4();
    api.save(manager, id, 0, &account_manager()).await;
    api.submit(manager, id, 1).await;
    assert_eq!(api.tasks(hr, id).await[0]["reminder"], false);
    api.0.inbox_delay_minutes = 0;
    let delayed = api.tasks(hr, id).await;
    assert_eq!(delayed.len(), 1);
    assert_eq!(delayed[0]["reminder"], true);
    assert_eq!(api.tasks(hr, id).await, delayed);
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn an_assistant_edit_is_saved_and_audited_once_after_every_check() {
    let api = Api::start().await;
    let manager = api.account("manager").await;
    let other = api.account("manager").await;
    let hr = api.account("hr").await;
    let id = Uuid::new_v4();
    let confirm = async |user: Uuid, version: i32, content: &Value| {
        let body = json!({"version": version, "content": content, "assisted": true});
        api.call(user, "PUT", &format!("/{id}"), Some(body)).await
    };
    let events = async || {
        sqlx::query_as::<_, (Uuid, String, String, String, Option<i32>, Option<String>)>(
            "SELECT actor_id, category::text, action, resource_label, revision, reason
            FROM doxa.audit_events WHERE resource_id = $1 ORDER BY id",
        )
        .bind(id)
        .fetch_all(&api.0.db)
        .await
        .unwrap()
    };
    let first = account_manager();
    let mut changed = first.clone();
    changed["targetDate"] = json!("2099-05-02");

    // Chat never creates a request, and a normal save stays out of the log.
    assert_eq!(confirm(manager, 0, &first).await.0, 400);
    assert_eq!(api.save(manager, id, 0, &first).await.0, 200);
    assert_eq!(confirm(other, 1, &changed).await.0, 404);
    assert_eq!(confirm(hr, 1, &changed).await.0, 403);
    assert_eq!(confirm(manager, 9, &changed).await.0, 409);
    assert_eq!(events().await, []);

    // The role is read again when the manager confirms.
    let role = async |role: &str| {
        sqlx::query("UPDATE doxa.accounts SET role = $2::doxa.workspace_role WHERE id = $1")
            .bind(manager)
            .bind(role)
            .execute(&api.0.db)
            .await
            .unwrap();
    };
    role("recruiter").await;
    assert_eq!(confirm(manager, 1, &changed).await.0, 403);
    role("manager").await;
    assert_eq!(api.read(manager, id).await.1["content"], first);
    assert_eq!(events().await, []);

    // A double click and a later retry return the same saved draft.
    let (a, b) = tokio::join!(confirm(manager, 1, &changed), confirm(manager, 1, &changed));
    assert_eq!((a.0, &a.1["version"]), (200, &json!(2)));
    assert_eq!((b.0, &b.1), (200, &a.1));
    assert_eq!(confirm(manager, 1, &changed).await, a);
    assert_eq!(
        events().await,
        [(
            manager,
            "confirmation".to_owned(),
            "staffing_request.assistant_edit_confirmed".to_owned(),
            "Staffing request draft".to_owned(),
            None,
            Some("Proposed by the AI assistant and confirmed by the author.".to_owned()),
        )]
    );

    // Newer work makes an old card stale. So does submitting the request.
    assert_eq!(api.save(manager, id, 2, &first).await.0, 200);
    assert_eq!(confirm(manager, 1, &changed).await.0, 409);
    assert_eq!(api.read(manager, id).await.1["content"], first);
    assert_eq!(api.submit(manager, id, 3).await.0, 200);
    assert_eq!(confirm(manager, 3, &changed).await.0, 409);
    assert_eq!(events().await.len(), 2);

    // HR's question reopens the form, where the manager replies. Chat stays out.
    let ask = json!({"revision": 1, "action": "clarify", "field": "targetDate", "message": "Why?"});
    let path = format!("/{id}/review");
    assert_eq!(api.call(hr, "POST", &path, Some(ask)).await.0, 200);
    let (_, record) = api.read(manager, id).await;
    assert_eq!(record["status"], "clarification");
    let version = record["version"].as_i64().unwrap() as i32;
    assert_eq!(confirm(manager, version, &changed).await.0, 409);
    assert_eq!(api.read(manager, id).await.1, record);
    assert_eq!(events().await.len(), 3);
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn an_assistant_edit_is_not_saved_when_its_audit_event_fails() {
    let api = Api::start().await;
    let manager = api.account("manager").await;
    let id = Uuid::new_v4();
    let first = account_manager();
    assert_eq!(api.save(manager, id, 0, &first).await.0, 200);
    sqlx::raw_sql(&format!(
        "ALTER TABLE doxa.audit_events ADD CONSTRAINT synthetic_failure
        CHECK (resource_id <> '{id}') NOT VALID"
    ))
    .execute(&api.0.db)
    .await
    .unwrap();
    let mut changed = first.clone();
    changed["department"] = json!("Finance");
    let body = json!({"version": 1, "content": changed, "assisted": true});
    let (status, _) = api
        .call(manager, "PUT", &format!("/{id}"), Some(body))
        .await;
    sqlx::query("ALTER TABLE doxa.audit_events DROP CONSTRAINT synthetic_failure")
        .execute(&api.0.db)
        .await
        .unwrap();
    assert_eq!(status, 503);
    let (_, record) = api.read(manager, id).await;
    assert_eq!(
        (&record["version"], &record["content"]),
        (&json!(1), &first)
    );
}
