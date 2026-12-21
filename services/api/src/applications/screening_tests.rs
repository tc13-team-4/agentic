//! Screening and forwarding on synthetic applications only.
use super::*;

/// One active campaign with imported synthetic applications, by source ID.
struct Screening {
    active: Active,
    apps: Vec<(String, Uuid)>,
    _files: Fixture,
}

impl Screening {
    /// `incomplete` sources have no extractable text.
    async fn start(sources: &[&str], incomplete: &[&str]) -> Self {
        let active = Active::start().await;
        let mut f = Fixture::new(false);
        for id in sources {
            let bytes = pdf(id, "screening");
            let status = if incomplete.contains(id) {
                "no_text"
            } else {
                "readable"
            };
            f.source(id, Some(&bytes), Some(&digest(&bytes)), status);
            f.map(&format!("{id},alpha,1"));
        }
        let options = f.options(active.launch.hr, &[("alpha", &active.reference)]);
        run(&active.api().0.db, &options).await.unwrap();
        let apps =
            sqlx::query_as("select source_id, id from doxa.applications where campaign_id = $1")
                .bind(active.campaign)
                .fetch_all(&active.api().0.db)
                .await
                .unwrap();
        Self {
            active,
            apps,
            _files: f,
        }
    }

    fn id(&self, source: &str) -> Uuid {
        self.apps.iter().find(|a| a.0 == source).unwrap().1
    }

    fn recruiter(&self) -> Uuid {
        self.active.launch.recruiter
    }

    async fn send(&self, user: Uuid, path: &str, body: Value) -> (u16, Value) {
        let request = Request::post(path)
            .header(AUTHORIZATION, format!("Bearer {user}"))
            .header("content-type", "application/json")
            .body(Body::from(body.to_string()))
            .unwrap();
        let response = app(self.active.api().0.clone())
            .oneshot(request)
            .await
            .unwrap();
        let status = response.status().as_u16();
        let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    async fn decide(
        &self,
        user: Uuid,
        source: &str,
        version: i32,
        outcome: &str,
        reason: Value,
    ) -> (u16, Value) {
        let path = format!("/v1/applications/{}/screening", self.id(source));
        let body = json!({"version":version,"outcome":outcome,"reason":reason});
        self.send(user, &path, body).await
    }

    async fn statuses(&self) -> Vec<(String, String, i32)> {
        sqlx::query_as(
            "select source_id, status, screening_version from doxa.applications
            where campaign_id = $1 order by source_id",
        )
        .bind(self.active.campaign)
        .fetch_all(&self.active.api().0.db)
        .await
        .unwrap()
    }

    async fn count(&self, sql: &str) -> i64 {
        count(self.active.api(), sql, self.active.campaign).await
    }
}

/// Action, actor, reason, revision, profile version and category.
type Event = (
    String,
    Uuid,
    Option<String>,
    Option<i32>,
    Option<i32>,
    String,
);

fn row<'a>(statuses: &'a [(String, String, i32)], source: &str) -> (&'a str, i32) {
    let r = statuses.iter().find(|r| r.0 == source).unwrap();
    (r.1.as_str(), r.2)
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn only_the_campaign_recruiter_decides_with_a_reason_from_the_version_they_saw() {
    let s = Screening::start(&["CV-0201", "CV-0202", "CV-0203"], &[]).await;
    let other = Screening::start(&["CV-0209"], &[]).await;
    let (api, recruiter) = (s.active.api(), s.recruiter());

    // Selection and rejection need a reason. A deferral does not.
    for (outcome, reason) in [
        ("shortlisted", json!(null)),
        ("shortlisted", json!("   ")),
        ("rejected", json!("")),
        ("rejected", json!("x".repeat(2001))),
    ] {
        let (status, _) = s.decide(recruiter, "CV-0201", 0, outcome, reason).await;
        assert_eq!(status, 422, "{outcome}");
    }
    // Wrong roles, and another campaign's recruiter, decide nothing.
    let manager = api.account("manager").await;
    for (user, expected) in [
        (s.active.launch.hr, 403),
        (manager, 403),
        (api.account("coordinator").await, 403),
        (other.recruiter(), 404),
    ] {
        let (status, _) = s
            .decide(user, "CV-0201", 0, "shortlisted", json!("Fits"))
            .await;
        assert_eq!(status, expected);
    }
    let decisions = "select count(*) from doxa.screening_decisions d
        join doxa.applications p on p.id = d.application_id where p.campaign_id = $1";
    assert_eq!(s.count(decisions).await, 0);

    let (status, view) = s
        .decide(recruiter, "CV-0201", 0, "deferred", json!(null))
        .await;
    assert_eq!((status, &view["status"]), (200, &json!("deferred")));
    assert_eq!(view["screening_version"], 1);
    // A version that is no longer current is refused.
    assert_eq!(
        s.decide(recruiter, "CV-0201", 0, "rejected", json!("Late"))
            .await
            .0,
        409
    );
    assert_eq!(
        s.decide(recruiter, "CV-0201", 1, "deferred", json!(null))
            .await
            .0,
        409
    );

    // Two simultaneous decisions from the same version, as from two open tabs:
    // exactly one is recorded.
    let rival = s.recruiter();
    let (first, second) = tokio::join!(
        s.decide(
            recruiter,
            "CV-0202",
            0,
            "shortlisted",
            json!("Strong renewals record")
        ),
        s.decide(rival, "CV-0202", 0, "rejected", json!("No French")),
    );
    let mut codes = [first.0, second.0];
    codes.sort();
    assert_eq!(codes, [200, 409]);
    let winner = if first.0 == 200 {
        "shortlisted"
    } else {
        "rejected"
    };

    // Applications in one opening move independently.
    let statuses = s.statuses().await;
    assert_eq!(row(&statuses, "CV-0201"), ("deferred", 1));
    assert_eq!(row(&statuses, "CV-0202"), (winner, 1));
    assert_eq!(row(&statuses, "CV-0203"), ("received", 0));
    assert_eq!(s.count(decisions).await, 2);

    // Screen under V2: the application keeps V1, the decision records V2.
    let id = s.active.launch.id;
    let path = |p: &str| format!("/{id}{p}");
    let revise = json!({"revision":1,"reason":"New contract terms"});
    let manager_id: Uuid =
        sqlx::query_scalar("select manager_id from doxa.staffing_requests where id = $1")
            .bind(id)
            .fetch_one(&api.0.db)
            .await
            .unwrap();
    assert_eq!(
        api.call(manager_id, "POST", &path("/launch/revisions"), Some(revise))
            .await
            .0,
        200
    );
    let row_ = |skill: &str| json!({"skill":skill,"method":"Interview","criterion":"Negotiate a renewal","anchors":["None","Partial","Clear","Detailed","Persuasive"]});
    let rubric = json!({"version":1,"submit":true,"rubric":[row_("French"), row_("English")]});
    assert_eq!(
        api.call(manager_id, "PUT", &path("/preparation"), Some(rubric))
            .await
            .0,
        200
    );
    assert_eq!(s.active.launch.approve(2).await, 200);
    assert_eq!(
        s.active.launch.activate(2, json!(["Internal"])).await.0,
        200
    );
    let (status, view) = s
        .decide(
            recruiter,
            "CV-0201",
            1,
            "shortlisted",
            json!("Clear renewals evidence"),
        )
        .await;
    assert_eq!(status, 200);
    assert_eq!(
        (
            &view["received_under"],
            &view["decisions"][0]["profile_version"]
        ),
        (&json!(1), &json!(2))
    );
    assert_eq!(view["decisions"][1]["profile_version"], 1);
    assert_eq!(view["decisions"][0]["reason"], "Clear renewals evidence");
    let list = format!("/v1/campaigns/{}/applications", s.active.campaign);
    let (_, listed) = json_get(api, s.active.launch.hr, &list).await;
    let first_row = listed["applications"]
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["source_id"] == "CV-0201")
        .unwrap();
    assert_eq!(
        (
            &first_row["profile_version"],
            &first_row["screened_under"],
            &first_row["status"]
        ),
        (&json!(1), &json!(2), &json!("shortlisted"))
    );
    // HR reads the history, another recruiter cannot.
    let history = format!("/v1/applications/{}/screening", s.id("CV-0201"));
    assert_eq!(json_get(api, s.active.launch.hr, &history).await.0, 200);
    assert_eq!(json_get(api, other.recruiter(), &history).await.0, 404);
    assert_eq!(json_get(api, manager, &history).await.0, 403);

    // Each decision is audited with its author, reason, version and source.
    let events: Vec<Event> = sqlx::query_as(
        "select e.action, e.actor_id, e.reason, e.revision, e.profile_version, e.category::text
        from doxa.audit_events e where e.resource_id = $1 and e.action <> 'application.imported'
        order by e.id",
    )
    .bind(s.id("CV-0201"))
    .fetch_all(&api.0.db)
    .await
    .unwrap();
    assert_eq!(
        events,
        [
            (
                "application.deferred".into(),
                recruiter,
                None,
                Some(1),
                Some(1),
                "decision".into()
            ),
            (
                "application.shortlisted".into(),
                recruiter,
                Some("Clear renewals evidence".into()),
                Some(2),
                Some(2),
                "decision".into()
            ),
        ]
    );
    // Decisions cannot be rewritten.
    let edit = sqlx::query("update doxa.screening_decisions set reason = 'edited'")
        .execute(&api.0.db)
        .await;
    assert!(edit.is_err());
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn bulk_forwarding_moves_only_shortlisted_records_and_decides_nothing() {
    let sources = [
        "CV-0301", "CV-0302", "CV-0303", "CV-0304", "CV-0305", "CV-0306",
    ];
    let s = Screening::start(&sources, &["CV-0306"]).await;
    let other = Screening::start(&["CV-0309"], &[]).await;
    let (api, recruiter) = (s.active.api(), s.recruiter());
    for (source, outcome, reason) in [
        ("CV-0301", "shortlisted", json!("Renewals")),
        ("CV-0302", "shortlisted", json!("French and English")),
        ("CV-0303", "rejected", json!("No sales experience")),
        ("CV-0304", "deferred", json!(null)),
        ("CV-0306", "shortlisted", json!("Promising")),
    ] {
        assert_eq!(s.decide(recruiter, source, 0, outcome, reason).await.0, 200);
    }
    let decisions = "select count(*) from doxa.screening_decisions d
        join doxa.applications p on p.id = d.application_id where p.campaign_id = $1";
    let events = "select count(*) from doxa.audit_events where campaign_id = $1";
    let (decided, logged) = (s.count(decisions).await, s.count(events).await);
    let before = s.statuses().await;

    let foreign = other.id("CV-0309");
    let unknown = Uuid::new_v4();
    let mut selection: Vec<Uuid> = sources.iter().map(|id| s.id(id)).collect();
    selection.extend([foreign, unknown]);
    let preview = format!("/v1/campaigns/{}/forwarding/preview", s.active.campaign);
    let confirm = format!("/v1/campaigns/{}/forwarding", s.active.campaign);
    let body = json!({ "applications": selection });
    // Only the campaign's recruiter can prepare a forward.
    assert_eq!(
        s.send(s.active.launch.hr, &preview, body.clone()).await.0,
        403
    );
    assert_eq!(
        s.send(other.recruiter(), &preview, body.clone()).await.0,
        404
    );
    assert_eq!(
        s.send(recruiter, &preview, json!({"applications":[]}))
            .await
            .0,
        422
    );

    let (status, plan) = s.send(recruiter, &preview, body).await;
    assert_eq!(status, 200);
    let ids = |list: &Value| -> Vec<Value> {
        list.as_array()
            .unwrap()
            .iter()
            .map(|i| i["id"].clone())
            .collect()
    };
    assert_eq!(
        ids(&plan["eligible"]),
        [json!(s.id("CV-0301")), json!(s.id("CV-0302"))]
    );
    let skips: Vec<(Value, Value)> = plan["skipped"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| (i["source_id"].clone(), i["skip"].clone()))
        .collect();
    assert_eq!(
        skips,
        [
            (json!("CV-0303"), json!("not_shortlisted")),
            (json!("CV-0304"), json!("not_shortlisted")),
            (json!("CV-0305"), json!("not_shortlisted")),
            (json!("CV-0306"), json!("incomplete")),
            (json!(null), json!("not_found")),
            (json!(null), json!("not_found")),
        ]
    );
    // A preview changes nothing.
    assert_eq!(s.count(events).await, logged);

    let seen = |plan: &Value| -> Vec<Value> {
        let all = plan["eligible"].as_array().unwrap().iter();
        all.chain(plan["skipped"].as_array().unwrap())
            .map(|i| json!({"id":i["id"],"version":i["version"].as_i64().unwrap_or(0)}))
            .collect()
    };
    let mut selected = seen(&plan);
    // A record that changed since the preview stops the whole forward.
    selected[2]["version"] = json!(0);
    let (status, _) = s
        .send(recruiter, &confirm, json!({"applications": selected}))
        .await;
    assert_eq!(status, 409);
    assert_eq!(s.statuses().await, before);
    assert_eq!(
        s.send(
            s.active.launch.hr,
            &confirm,
            json!({"applications": seen(&plan)})
        )
        .await
        .0,
        403
    );

    let (status, done) = s
        .send(recruiter, &confirm, json!({"applications": seen(&plan)}))
        .await;
    assert_eq!(status, 200);
    assert_eq!(ids(&done["eligible"]), ids(&plan["eligible"]));
    assert_eq!(done["eligible"][0]["status"], "forwarded");
    assert_eq!(done["skipped"].as_array().unwrap().len(), 6);

    // Only the eligible records moved, and no screening decision was made.
    let after = s.statuses().await;
    assert_eq!(row(&after, "CV-0301"), ("forwarded", 2));
    assert_eq!(row(&after, "CV-0302"), ("forwarded", 2));
    for id in ["CV-0303", "CV-0304", "CV-0305", "CV-0306"] {
        assert_eq!(row(&after, id), row(&before, id), "{id}");
    }
    assert_eq!(s.count(decisions).await, decided);
    assert_eq!(other.statuses().await[0].1, "received");
    let forwarded: Vec<(Uuid, Uuid, Option<i64>)> = sqlx::query_as(
        "select e.resource_id, e.actor_id, e.source_event_id from doxa.audit_events e
        where e.campaign_id = $1 and e.action = 'application.forwarded' order by e.id",
    )
    .bind(s.active.campaign)
    .fetch_all(&api.0.db)
    .await
    .unwrap();
    assert_eq!(forwarded.len(), 2);
    assert!(forwarded.iter().all(|e| e.1 == recruiter && e.2.is_some()));
    assert_eq!(s.count(events).await, logged + 2);

    // Forwarding again skips them, and a forwarded record takes no new decision.
    let (status, again) = s
        .send(
            recruiter,
            &preview,
            json!({"applications":[s.id("CV-0301")]}),
        )
        .await;
    assert_eq!(
        (status, &again["skipped"][0]["skip"]),
        (200, &json!("already_forwarded"))
    );
    assert!(again["eligible"].as_array().unwrap().is_empty());
    assert_eq!(
        s.decide(recruiter, "CV-0301", 2, "rejected", json!("Changed mind"))
            .await
            .0,
        409
    );
    // The database refuses a status that skips the workflow.
    let jump = sqlx::query("update doxa.applications set status = 'forwarded' where id = $1")
        .bind(s.id("CV-0305"))
        .execute(&api.0.db)
        .await;
    assert!(jump.is_err());
}
