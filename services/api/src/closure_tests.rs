//! Closing without finalists, on empty and synthetic campaigns only.
use super::*;

struct Closing {
    active: Active,
    manager: Uuid,
    apps: Vec<(String, Uuid)>,
    _files: Option<Fixture>,
}

impl Closing {
    /// An active campaign with readable synthetic applications.
    async fn start(sources: &[&str]) -> Self {
        let active = Active::start().await;
        let db = &active.api().0.db;
        let manager =
            sqlx::query_scalar("select manager_id from doxa.staffing_requests where id = $1")
                .bind(active.launch.id)
                .fetch_one(db)
                .await
                .unwrap();
        let mut files = None;
        if !sources.is_empty() {
            let mut f = Fixture::new(false);
            for id in sources {
                let bytes = pdf(id, "closure");
                f.source(id, Some(&bytes), Some(&digest(&bytes)), "readable");
                f.map(&format!("{id},alpha,1"));
            }
            let options = f.options(active.launch.hr, &[("alpha", &active.reference)]);
            run(db, &options).await.unwrap();
            files = Some(f);
        }
        let apps =
            sqlx::query_as("select source_id, id from doxa.applications where campaign_id = $1")
                .bind(active.campaign)
                .fetch_all(db)
                .await
                .unwrap();
        Self {
            active,
            manager,
            apps,
            _files: files,
        }
    }

    fn hr(&self) -> Uuid {
        self.active.launch.hr
    }

    async fn call(&self, user: Uuid, method: &str, path: &str, body: Value) -> (u16, Value) {
        let request = Request::builder()
            .method(method)
            .uri(path)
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

    fn path(&self, rest: &str) -> String {
        format!("/v1/campaigns/{}/closure{rest}", self.active.campaign)
    }

    async fn read(&self, user: Uuid) -> (u16, Value) {
        json_get(self.active.api(), user, &self.path("")).await
    }

    async fn propose(&self, user: Uuid, version: i32, reason: &str) -> (u16, Value) {
        let body = json!({"version":version,"reason":reason});
        self.call(user, "PUT", &self.path("/proposal"), body).await
    }

    async fn approve(&self, user: Uuid, version: i32) -> u16 {
        let body = json!({"version":version});
        self.call(user, "POST", &self.path("/approvals"), body)
            .await
            .0
    }

    async fn close(&self, user: Uuid, version: i32) -> (u16, Value) {
        let body = json!({"version":version});
        self.call(user, "POST", &self.path(""), body).await
    }

    /// Records a screening decision from the current version.
    async fn screen(&self, source: &str, outcome: &str) -> u16 {
        let id = self.apps.iter().find(|a| a.0 == source).unwrap().1;
        let version: i32 =
            sqlx::query_scalar("select screening_version from doxa.applications where id = $1")
                .bind(id)
                .fetch_one(&self.active.api().0.db)
                .await
                .unwrap();
        let body = json!({"version":version,"outcome":outcome,"reason":"Synthetic reason"});
        let path = format!("/v1/applications/{id}/screening");
        let recruiter = self.active.launch.recruiter;
        self.call(recruiter, "POST", &path, body).await.0
    }

    /// This campaign's inbox actions for the user.
    async fn tasks(&self, user: Uuid) -> Vec<String> {
        let (status, inbox) = json_get(self.active.api(), user, "/v1/inbox").await;
        assert_eq!(status, 200);
        inbox["items"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|i| i["campaign"] == json!(self.active.campaign))
            .map(|i| i["action"].as_str().unwrap().to_string())
            .collect()
    }

    async fn listed_closed(&self, user: Uuid) -> bool {
        let (status, list) = json_get(self.active.api(), user, "/v1/campaigns").await;
        assert_eq!(status, 200);
        let row = list
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["id"] == json!(self.active.campaign))
            .expect("listed")
            .clone();
        !row["closed_at"].is_null()
    }

    async fn stage(&self) -> String {
        sqlx::query_scalar("select stage from doxa.launch_progress where request_id = $1")
            .bind(self.active.launch.id)
            .fetch_one(&self.active.api().0.db)
            .await
            .unwrap()
    }
}

/// Action, actor role, category, revision and reason.
type Event = (String, String, String, Option<i32>, Option<String>);

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn an_empty_campaign_closes_once_both_sides_approve_the_same_version() {
    let c = Closing::start(&[]).await;
    let api = c.active.api();
    let (hr, manager, recruiter) = (c.hr(), c.manager, c.active.launch.recruiter);
    let other = api.account("manager").await;
    let coordinator = api.account("coordinator").await;

    let (status, view) = c.read(hr).await;
    assert_eq!(status, 200);
    assert_eq!(view["summary"]["total"], 0);
    assert_eq!(view["summary"]["closable"], true);
    assert_eq!(view["vacancies"], 3);
    assert_eq!(view["proposal"], Value::Null);
    assert_eq!(view["can_propose"], true);
    assert_eq!(c.read(recruiter).await.0, 200);
    assert_eq!(c.read(coordinator).await.0, 403);
    assert_eq!(c.read(other).await.0, 404);

    // Wrong roles, another manager and invalid input propose nothing.
    for (user, expected) in [(recruiter, 403), (coordinator, 403), (other, 404)] {
        assert_eq!(
            c.propose(user, 0, "No suitable applicants").await.0,
            expected
        );
    }
    assert_eq!(c.propose(manager, 0, "   ").await.0, 400);
    assert_eq!(c.propose(manager, 1, "Stale view").await.0, 409);
    let (status, view) = c.propose(manager, 0, "No applications arrived").await;
    assert_eq!((status, &view["proposal"]["version"]), (200, &json!(1)));
    assert_eq!(view["proposal"]["vacancies"], 3);
    assert_eq!(view["can_approve"], true);

    // HR cannot close before both approvals.
    assert_eq!(c.close(hr, 1).await.0, 409);
    assert_eq!(c.tasks(hr).await, ["no_hire"]);
    assert_eq!(c.tasks(manager).await, ["no_hire"]);
    assert_eq!(c.approve(other, 1).await, 404);
    assert_eq!(c.approve(recruiter, 1).await, 403);
    assert_eq!(c.approve(hr, 1).await, 200);
    assert_eq!(c.approve(hr, 1).await, 409);
    assert_eq!(c.close(hr, 1).await.0, 409);
    assert!(c.tasks(hr).await.is_empty());

    // A changed proposal is a new version. HR's approval of V1 no longer counts.
    assert_eq!(c.propose(hr, 0, "Stale").await.0, 409);
    let (status, view) = c.propose(hr, 1, "No applications in eight weeks").await;
    assert_eq!((status, &view["proposal"]["version"]), (200, &json!(2)));
    assert_eq!(view["proposal"]["approvals"], json!([]));
    assert_eq!(
        c.propose(hr, 2, "No applications in eight weeks").await.0,
        422
    );
    assert_eq!(c.approve(manager, 1).await, 409);
    assert_eq!(c.approve(manager, 2).await, 200);
    assert_eq!(c.close(hr, 2).await.0, 409);
    assert!(c.tasks(manager).await.is_empty());
    assert_eq!(c.tasks(hr).await, ["no_hire"]);
    assert_eq!(c.approve(hr, 2).await, 200);
    assert_eq!(c.tasks(hr).await, ["close"]);
    let (_, view) = c.read(hr).await;
    assert_eq!(view["can_close"], true);
    let (_, view) = c.read(manager).await;
    assert_eq!(
        (&view["can_close"], &view["can_approve"]),
        (&json!(false), &json!(false))
    );

    // HR alone records it, once.
    assert!(!c.listed_closed(recruiter).await);
    assert_eq!(c.stage().await, "active");
    assert_eq!(c.close(manager, 2).await.0, 403);
    assert_eq!(c.close(recruiter, 2).await.0, 403);
    assert_eq!(c.close(hr, 1).await.0, 409);
    let (status, view) = c.close(hr, 2).await;
    assert_eq!(status, 200);
    assert!(!view["campaign"]["closed_at"].is_null());
    assert_eq!(view["closure"]["version"], 2);
    assert_eq!(c.close(hr, 2).await.0, 409);
    assert_eq!(c.propose(manager, 2, "Again").await.0, 409);
    assert_eq!(c.approve(manager, 2).await, 409);
    assert!(c.tasks(hr).await.is_empty() && c.tasks(manager).await.is_empty());

    // Every reader sees it closed. The recruiter does not see the reason.
    assert!(c.listed_closed(recruiter).await && c.listed_closed(hr).await);
    assert_eq!(c.stage().await, "closed");
    let (_, seen) = c.read(manager).await;
    assert_eq!(seen["closure"]["version"], 2);
    let (_, seen) = c.read(recruiter).await;
    assert!(!seen["campaign"]["closed_at"].is_null());
    assert_eq!(seen["proposal"], Value::Null);
    assert!(!seen.to_string().contains("eight weeks"));
    // The recruiter cannot apply a newer version or reopen the posting.
    assert_eq!(c.active.launch.revise(recruiter, 1).await, 409);

    // Proposals, approvals, voiding and closure are in the log.
    let events: Vec<Event> = sqlx::query_as(
        "select action, actor_role::text, category::text, revision, reason
        from doxa.audit_events where campaign_id = $1 and resource_type = 'campaign'
          and action not like 'campaign.launched' and action not like '%audit_access%'
        order by id",
    )
    .bind(c.active.campaign)
    .fetch_all(&api.0.db)
    .await
    .unwrap();
    let e = |a: &str, r: &str, k: &str, v: i32, why: Option<&str>| -> Event {
        (a.into(), r.into(), k.into(), Some(v), why.map(Into::into))
    };
    assert_eq!(
        events,
        [
            e(
                "no_hire.proposed",
                "manager",
                "version",
                1,
                Some("No applications arrived")
            ),
            e("no_hire.approved", "hr", "decision", 1, None),
            e(
                "no_hire.proposed",
                "hr",
                "version",
                2,
                Some("No applications in eight weeks")
            ),
            e(
                "no_hire.approvals_voided",
                "hr",
                "revocation",
                1,
                Some("Replaced by proposal V2.")
            ),
            e("no_hire.approved", "manager", "decision", 2, None),
            e("no_hire.approved", "hr", "decision", 2, None),
            e("campaign.closed", "hr", "confirmation", 2, None),
        ]
    );
    // The database keeps it closed.
    let reopened = sqlx::query("update doxa.campaigns set closed_at = null where id = $1")
        .bind(c.active.campaign)
        .execute(&api.0.db)
        .await;
    assert!(reopened.is_err());
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn only_a_fully_rejected_screening_closes_and_it_must_stay_so_until_closure() {
    let c = Closing::start(&["CV-0301", "CV-0302", "CV-0303"]).await;
    let (hr, manager) = (c.hr(), c.manager);
    let refused = |summary: &Value| summary["closable"] == json!(false);

    // Received, deferred and shortlisted applications are unresolved.
    let (_, view) = c.read(hr).await;
    assert_eq!(view["summary"]["unresolved"], 3);
    assert_eq!(view["can_propose"], false);
    assert_eq!(c.propose(manager, 0, "Nobody fits").await.0, 422);
    assert_eq!(c.screen("CV-0301", "shortlisted").await, 200);
    assert_eq!(c.screen("CV-0302", "deferred").await, 200);
    assert_eq!(c.screen("CV-0303", "rejected").await, 200);
    let (_, view) = c.read(hr).await;
    let summary = &view["summary"];
    assert!(refused(summary));
    assert_eq!(
        [
            &summary["shortlisted"],
            &summary["deferred"],
            &summary["rejected"],
            &summary["unresolved"]
        ],
        [&json!(1), &json!(1), &json!(1), &json!(2)]
    );
    assert_eq!(c.propose(manager, 0, "Nobody fits").await.0, 422);
    assert_eq!(c.screen("CV-0301", "rejected").await, 200);
    assert_eq!(c.screen("CV-0302", "rejected").await, 200);
    let (status, view) = c.propose(manager, 0, "Nobody fits").await;
    assert_eq!((status, &view["summary"]["rejected"]), (200, &json!(3)));
    assert_eq!(c.approve(manager, 1).await, 200);
    assert_eq!(c.approve(hr, 1).await, 200);

    // A reopened application blocks the closure and hides the inbox items.
    assert_eq!(c.screen("CV-0303", "shortlisted").await, 200);
    assert_eq!(c.close(hr, 1).await.0, 422);

    // An assessor still assigned to an application loses it with the closure.
    let api = c.active.api();
    let assessor = api.account("assessor").await;
    let documents = format!(
        "/v1/applications/{}/documents/{}",
        c.apps[0].1,
        sqlx::query_scalar::<_, Uuid>(
            "insert into doxa.application_assignments(application_id, account_id, ends_at)
            values ($1, $2, now() + interval '1 hour')
            returning (select d.id from doxa.application_documents d where d.application_id = $1)",
        )
        .bind(c.apps[0].1)
        .bind(assessor)
        .fetch_one(&api.0.db)
        .await
        .unwrap()
    );
    assert_eq!(get(api, assessor, &documents).await.0, 200);
    assert!(c.tasks(hr).await.is_empty());
    assert_eq!(c.screen("CV-0303", "rejected").await, 200);
    assert_eq!(c.tasks(hr).await, ["close"]);
    assert_eq!(c.close(hr, 1).await.0, 200);
    assert_eq!(get(api, assessor, &documents).await.0, 404);
    let ended = "select count(*) from doxa.audit_events e
        join doxa.audit_events s on s.id = e.source_event_id and s.action = 'campaign.closed'
        where e.campaign_id = $1 and e.action = 'application_assignment.ended'";
    assert_eq!(count(api, ended, c.active.campaign).await, 1);

    // Closed: no more screening and no new applications.
    assert_eq!(c.screen("CV-0301", "shortlisted").await, 409);
    let mut f = Fixture::new(false);
    let bytes = pdf("CV-0304", "closure");
    f.source("CV-0304", Some(&bytes), Some(&digest(&bytes)), "readable");
    f.map("CV-0304,alpha,1");
    let options = f.options(hr, &[("alpha", &c.active.reference)]);
    let _ = run(&c.active.api().0.db, &options).await;
    let total = "select count(*) from doxa.applications where campaign_id = $1";
    assert_eq!(count(c.active.api(), total, c.active.campaign).await, 3);

    // A forwarded application also blocks it. That campaign stays open.
    let open = Closing::start(&["CV-0311"]).await;
    assert_eq!(open.screen("CV-0311", "shortlisted").await, 200);
    let id = open.apps[0].1;
    let body = json!({"applications":[{"id":id,"version":1}]});
    let path = format!("/v1/campaigns/{}/forwarding", open.active.campaign);
    let recruiter = open.active.launch.recruiter;
    assert_eq!(open.call(recruiter, "POST", &path, body).await.0, 200);
    let (_, view) = open.read(open.hr()).await;
    assert_eq!(view["summary"]["forwarded"], 1);
    assert_eq!(view["summary"]["unresolved"], 0);
    assert!(refused(&view["summary"]));
    assert_eq!(open.propose(open.manager, 0, "Nobody fits").await.0, 422);
    assert!(c.listed_closed(c.active.launch.recruiter).await);
    assert!(!open.listed_closed(recruiter).await);
    assert_eq!(open.stage().await, "active");
}
