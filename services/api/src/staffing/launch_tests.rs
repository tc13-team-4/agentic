use super::*;

fn rubric(criterion: &str) -> Value {
    let row = |skill: &str| json!({"skill":skill,"method":"Interview","criterion":criterion,"anchors":["None","Partial","Clear","Detailed","Persuasive"]});
    json!([row("French"), row("English")])
}

pub(super) struct Launch {
    pub(super) api: Api,
    pub(super) id: Uuid,
    manager: Uuid,
    pub(super) hr: Uuid,
    pub(super) recruiter: Uuid,
}

impl Launch {
    /// An approved need whose posting and rubric have not started.
    pub(super) async fn start() -> Self {
        let api = Api::start().await;
        let (manager, hr) = (api.account("manager").await, api.account("hr").await);
        let recruiter = api.account("recruiter").await;
        let id = Uuid::new_v4();
        api.save(manager, id, 0, &account_manager()).await;
        api.submit(manager, id, 1).await;
        assert_eq!(api.review(hr, id, 1, "approve", "Budget").await, 200);
        Self {
            api,
            id,
            manager,
            hr,
            recruiter,
        }
    }

    /// A first version waiting for HR.
    pub(super) async fn submitted() -> Self {
        Self::submitted_with(rubric("Explain a renewal")).await
    }

    pub(super) async fn submitted_with(rubric: Value) -> Self {
        let launch = Self::start().await;
        assert_eq!(launch.write_posting(0, posting()).await, 200);
        let body = json!({"version":0,"submit":true,"rubric":rubric});
        assert_eq!(launch.write(launch.manager, body).await, 200);
        launch
    }

    async fn post(&self, user: Uuid, path: &str, body: Value) -> (u16, Value) {
        let path = format!("/{}/launch{path}", self.id);
        self.api.call(user, "POST", &path, Some(body)).await
    }

    async fn write(&self, user: Uuid, body: Value) -> u16 {
        let path = format!("/{}/preparation", self.id);
        self.api.call(user, "PUT", &path, Some(body)).await.0
    }

    pub(super) async fn write_posting(&self, version: i32, posting: Value) -> u16 {
        let body = json!({"version":version,"submit":true,"posting":posting});
        self.write(self.recruiter, body).await
    }

    async fn write_rubric(&self, version: i32, criterion: &str) -> u16 {
        let body = json!({"version":version,"submit":true,"rubric":rubric(criterion)});
        self.write(self.manager, body).await
    }

    pub(super) async fn approve(&self, revision: i32) -> u16 {
        let body = json!({"revision":revision,"outcome":"approved","reason":"Matches the need"});
        self.post(self.hr, "/review", body).await.0
    }

    pub(super) async fn activate(&self, revision: i32, channels: Value) -> (u16, Value) {
        let body = json!({"revision":revision,"channels":channels});
        self.post(self.recruiter, "", body).await
    }

    pub(super) async fn revise(&self, user: Uuid, revision: i32) -> u16 {
        let body = json!({"revision":revision,"reason":"New contract terms"});
        self.post(user, "/revisions", body).await.0
    }

    async fn view(&self, user: Uuid) -> Value {
        let path = format!("/{}/preparation", self.id);
        let (status, view) = self.api.call(user, "GET", &path, None).await;
        assert_eq!(status, 200);
        view
    }

    async fn actions(&self, user: Uuid) -> Vec<Value> {
        let tasks = self.api.tasks(user, self.id).await;
        tasks
            .into_iter()
            .map(|task| task["action"].clone())
            .collect()
    }

    async fn count(&self, table: &str) -> i64 {
        sqlx::query_scalar(&format!(
            "select count(*) from doxa.{table} where request_id=$1"
        ))
        .bind(self.id)
        .fetch_one(&self.api.0.db)
        .await
        .unwrap()
    }
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn a_returned_version_is_revised_approved_then_launched_once() {
    let l = Launch::submitted().await;
    assert_eq!(l.actions(l.hr).await, ["launch"]);
    assert_eq!(l.activate(1, json!(["Internal"])).await.0, 409);
    let back =
        json!({"revision":1,"outcome":"returned","parts":["posting"],"reason":"State the terms"});
    let (status, view) = l.post(l.hr, "/review", back.clone()).await;
    assert_eq!((status, &view["stage"]), (200, &json!("returned")));
    assert_eq!(l.post(l.hr, "/review", back).await.0, 409);
    assert_eq!(l.approve(1).await, 409);
    assert_eq!(l.activate(1, json!(["Internal"])).await.0, 409);
    assert!(l.actions(l.hr).await.is_empty());
    assert!(l.actions(l.manager).await.is_empty());
    let task = &l.api.tasks(l.recruiter, l.id).await[0];
    assert_eq!(
        (&task["action"], &task["launch_version"]),
        (&json!("posting"), &json!(1))
    );

    let mut edited = posting();
    edited["terms"] = json!("Permanent, 40 hours");
    assert_eq!(l.write_posting(1, edited.clone()).await, 200);
    // An approval aimed at the version HR had open cannot reach the new one.
    assert_eq!(l.approve(1).await, 409);
    assert_eq!(l.approve(2).await, 200);
    assert_eq!(l.actions(l.recruiter).await, ["activate"]);
    assert_eq!(l.activate(1, json!(["Internal"])).await.0, 409);
    let (a, b) = tokio::join!(
        l.activate(2, json!(["Internal"])),
        l.activate(2, json!(["Internal"]))
    );
    assert!(matches!((a.0, b.0), (200, 409) | (409, 200)), "{a:?} {b:?}");
    assert_eq!(l.activate(2, json!(["Internal"])).await.0, 409);
    assert_eq!(
        (
            l.count("campaign_launches").await,
            l.count("campaigns").await
        ),
        (1, 1)
    );
    assert!(l.actions(l.recruiter).await.is_empty());

    let view = l.view(l.hr).await;
    assert_eq!(view["stage"], "active");
    assert_eq!(view["campaign"]["profile_version"], 2);
    let versions = &view["versions"];
    assert_eq!(versions[0]["posting"], edited);
    assert_eq!(versions[0]["launch"]["channels"], json!(["Internal"]));
    assert_eq!(versions[0]["launch"]["author"], "Synthetic recruiter");
    assert_eq!(versions[1]["posting"], posting());
    assert_eq!(versions[1]["rubric"], rubric("Explain a renewal"));
    assert_eq!(versions[1]["decision"]["reason"], "State the terms");
    assert_eq!(versions[1]["decision"]["author"], "Synthetic hr");
    for user in [l.manager, l.hr, l.recruiter] {
        let (_, record) = l.api.read(user, l.id).await;
        assert_eq!(record["launch_stage"], "active");
        assert_eq!(record["campaign_version"], 2);
        assert_eq!(record["status"], "approved");
    }
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn early_and_unauthorized_launch_calls_change_nothing() {
    let l = Launch::start().await;
    let launch = json!({"revision":1,"channels":["Internal"]});
    let approve = json!({"revision":1,"outcome":"approved","reason":"Fine"});
    let revise = json!({"revision":1,"reason":"Fine"});
    // A need HR has not approved has no launch at all.
    let pending = Uuid::new_v4();
    l.api.save(l.manager, pending, 0, &account_manager()).await;
    l.api.submit(l.manager, pending, 1).await;
    let path = format!("/{pending}/launch");
    assert_eq!(
        l.api
            .call(l.recruiter, "POST", &path, Some(launch.clone()))
            .await
            .0,
        404
    );
    assert_eq!(l.write_posting(0, posting()).await, 200);
    assert_eq!(l.post(l.recruiter, "", launch.clone()).await.0, 409);
    assert_eq!(l.post(l.hr, "/review", approve.clone()).await.0, 409);
    assert_eq!(l.write_rubric(0, "Explain a renewal").await, 200);

    let other = l.api.account("recruiter").await;
    let stranger = l.api.account("manager").await;
    for role in ["coordinator", "assessor", "candidate"] {
        let user = l.api.account(role).await;
        assert_eq!(l.post(user, "", launch.clone()).await.0, 403);
        assert_eq!(l.post(user, "/review", approve.clone()).await.0, 403);
        assert_eq!(l.post(user, "/revisions", revise.clone()).await.0, 403);
    }
    for user in [l.manager, l.recruiter] {
        assert_eq!(l.post(user, "/review", approve.clone()).await.0, 403);
        // The version cannot change while HR reviews it.
        assert_eq!(l.revise(user, 1).await, 409);
    }
    for reason in ["", " ", &"a".repeat(2001)] {
        let body = json!({"revision":1,"outcome":"approved","reason":reason});
        assert_eq!(l.post(l.hr, "/review", body).await.0, 400);
    }
    for (outcome, parts) in [("returned", json!([])), ("approved", json!(["rubric"]))] {
        let body = json!({"revision":1,"outcome":outcome,"parts":parts,"reason":"Fine"});
        assert_eq!(l.post(l.hr, "/review", body).await.0, 400);
    }
    // Two HR directors decide at once and one decision stands.
    let rival = l.api.account("hr").await;
    let back = json!({"revision":1,"outcome":"returned","parts":["rubric"],"reason":"Unclear"});
    let (a, b) = tokio::join!(
        l.post(l.hr, "/review", approve.clone()),
        l.post(rival, "/review", back)
    );
    assert!(matches!((a.0, b.0), (200, 409) | (409, 200)), "{a:?} {b:?}");
    assert_eq!(l.count("launch_reviews").await, 1);
    if b.0 == 200 {
        assert_eq!(l.write_rubric(1, "Explain a contract").await, 200);
        assert_eq!(l.approve(2).await, 200);
    }
    let revision = l.view(l.hr).await["versions"][0]["revision"].clone();
    let launch = json!({"revision":revision,"channels":["Internal"]});
    for user in [l.manager, l.hr, other, stranger] {
        assert_eq!(l.post(user, "", launch.clone()).await.0, 403);
    }
    let revise = json!({"revision":revision,"reason":"Mine"});
    assert_eq!(l.post(other, "/revisions", revise.clone()).await.0, 403);
    assert_eq!(l.post(stranger, "/revisions", revise).await.0, 404);
    assert!(l.actions(other).await.is_empty());
    for (channels, status) in [
        (json!([]), 422),
        (json!(["Job boards"]), 422),
        (json!(["Internal", "Job boards"]), 422),
        (json!(["Internal", "Internal"]), 422),
        (json!(["Newspaper"]), 400),
    ] {
        let body = json!({"revision":revision,"channels":channels});
        assert_eq!(l.post(l.recruiter, "", body).await.0, status);
    }
    assert_eq!(
        (
            l.count("campaign_launches").await,
            l.count("campaigns").await
        ),
        (0, 0)
    );
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn an_edit_after_approval_never_inherits_it() {
    let l = Launch::submitted().await;
    assert_eq!(l.approve(1).await, 200);
    assert_eq!(l.revise(l.manager, 1).await, 200);
    assert_eq!(l.revise(l.manager, 1).await, 409);
    assert_eq!(l.view(l.hr).await["stage"], "revising");
    assert_eq!(l.actions(l.manager).await, ["rubric"]);
    assert!(l.actions(l.recruiter).await.is_empty());
    assert_eq!(l.activate(1, json!(["Internal"])).await.0, 409);
    assert_eq!(l.write_rubric(1, "Negotiate a renewal").await, 200);
    assert_eq!(l.activate(2, json!(["Internal"])).await.0, 409);
    assert_eq!(l.approve(2).await, 200);
    assert_eq!(l.activate(2, json!(["Internal"])).await.0, 200);

    // An active campaign keeps its approved version until the next one is applied.
    assert_eq!(l.revise(l.recruiter, 2).await, 200);
    let mut edited = posting();
    edited["channels"] = json!([{"channel":"Job boards","reason":"Wider reach"}]);
    assert_eq!(l.write_posting(1, edited).await, 200);
    assert_eq!(l.approve(3).await, 200);
    let view = l.view(l.recruiter).await;
    assert_eq!(view["campaign"]["profile_version"], 2);
    let campaign = view["campaign"]["id"].clone();
    assert_eq!(l.activate(3, json!(["Internal"])).await.0, 422);
    let (status, view) = l.activate(3, json!(["Job boards"])).await;
    assert_eq!(status, 200);
    assert_eq!(view["campaign"]["profile_version"], 3);
    assert_eq!(view["campaign"]["id"], campaign);

    // Every version stays readable, limited to what each reader could open before.
    let manager = l.view(l.manager).await;
    let recruiter = l.view(l.recruiter).await;
    let other = l.view(l.api.account("recruiter").await).await;
    for i in 0..3 {
        assert!(manager["versions"][i]["posting"].is_null());
        assert!(manager["versions"][i]["launch"]["channels"].is_null());
        assert!(recruiter["versions"][i]["rubric"].is_null());
        assert!(other["versions"][i]["posting"].is_null());
        assert!(other["versions"][i]["rubric"].is_null());
    }
    assert_eq!(
        manager["versions"][2]["rubric"],
        rubric("Explain a renewal")
    );
    assert_eq!(
        manager["versions"][1]["rubric"],
        rubric("Negotiate a renewal")
    );
    let change = &manager["versions"][2]["revisions"][0];
    assert_eq!(change["reason"], "New contract terms");
    assert_eq!(change["author"], "Synthetic manager");

    for table in [
        "launch_packages",
        "launch_reviews",
        "launch_revisions",
        "campaign_launches",
    ] {
        for change in ["update doxa.# set revision = 9", "delete from doxa.#"] {
            let sql = change.replace('#', table);
            assert!(
                sqlx::query(&sql).execute(&l.api.0.db).await.is_err(),
                "{sql}"
            );
        }
    }
    // Even a direct write cannot launch a version without its approval.
    let forged = sqlx::query(
        "insert into doxa.campaign_launches(request_id, revision, channels, event_id)
        select $1, 9, '{Internal}', max(id) from doxa.audit_events",
    );
    assert!(forged.bind(l.id).execute(&l.api.0.db).await.is_err());
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn launch_events_carry_their_campaign_and_keep_audit_access_narrow() {
    let l = Launch::submitted().await;
    let (rival, db) = (l.api.account("hr").await, &l.api.0.db);
    for hr in [l.hr, rival] {
        sqlx::query("insert into doxa.audit_access(account_id) values ($1)")
            .bind(hr)
            .execute(db)
            .await
            .unwrap();
    }
    assert_eq!(l.approve(1).await, 200);
    assert_eq!(l.activate(1, json!(["Internal"])).await.0, 200);
    assert_eq!(l.revise(l.manager, 1).await, 200);
    type Event = (
        String,
        Option<Uuid>,
        Option<i32>,
        Option<i32>,
        Option<String>,
    );
    let events: Vec<Event> = sqlx::query_as(
        "select action, campaign_id, revision, profile_version, reason from doxa.audit_events
        where resource_id = $1 and profile = 'versioned' order by id",
    )
    .bind(l.id)
    .fetch_all(db)
    .await
    .unwrap();
    let campaign: Uuid = l.view(l.hr).await["campaign"]["id"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap();
    let expected = [
        ("launch_package.submitted", None, None),
        ("launch_package.approved", None, Some("Matches the need")),
        ("campaign.launched", Some(campaign), None),
        (
            "campaign.audit_access_granted",
            Some(campaign),
            Some("Approved this launch and already had pre-campaign audit access."),
        ),
        (
            "staffing_request.rubric_reopened",
            Some(campaign),
            Some("New contract terms"),
        ),
    ];
    assert_eq!(
        events,
        expected.map(|(action, campaign, reason)| (
            action.into(),
            campaign,
            Some(1),
            Some(1),
            reason.map(String::from)
        ))
    );
    let readers: Vec<Uuid> =
        sqlx::query_scalar("select account_id from doxa.audit_access where campaign_id = $1")
            .bind(campaign)
            .fetch_all(db)
            .await
            .unwrap();
    assert_eq!(readers, [l.hr]);

    // An approver without pre-campaign access gains none by approving.
    let l = Launch::submitted().await;
    assert_eq!(l.approve(1).await, 200);
    assert_eq!(l.activate(1, json!(["Internal"])).await.0, 200);
    let granted: i64 =
        sqlx::query_scalar("select count(*) from doxa.audit_access where account_id = $1")
            .bind(l.hr)
            .fetch_one(&l.api.0.db)
            .await
            .unwrap();
    assert_eq!(granted, 0);
}

/// Every table a version read could touch, summarized so any write shows up.
async fn snapshot(api: &Api) -> Value {
    sqlx::query_scalar(
        "select jsonb_build_array(
            (select count(*) from doxa.audit_events),
            (select max(id) from doxa.audit_events),
            (select count(*) from doxa.launch_packages),
            (select count(*) from doxa.launch_reviews),
            (select count(*) from doxa.launch_revisions),
            (select count(*) from doxa.campaign_launches),
            (select jsonb_agg(to_jsonb(p) order by request_id, kind) from doxa.preparations p))",
    )
    .fetch_one(&api.0.db)
    .await
    .unwrap()
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn comparing_versions_shows_authors_and_reasons_and_writes_nothing() {
    let l = Launch::submitted().await;
    let back =
        json!({"revision":1,"outcome":"returned","parts":["posting"],"reason":"State the terms"});
    assert_eq!(l.post(l.hr, "/review", back).await.0, 200);
    let mut v2 = posting();
    v2["terms"] = json!("Permanent, 40 hours");
    assert_eq!(l.write_posting(1, v2.clone()).await, 200);
    assert_eq!(l.approve(2).await, 200);
    // Both authors reopen version 2, and their edits become version 3.
    assert_eq!(l.revise(l.recruiter, 2).await, 200);
    assert_eq!(l.revise(l.manager, 2).await, 200);
    let mut v3 = v2.clone();
    v3["channels"] = json!([{"channel":"Job boards","reason":"Wider reach"}]);
    v3["essential"] = json!(["French", "English", "Negotiation"]);
    assert_eq!(l.write_posting(2, v3.clone()).await, 200);
    assert_eq!(l.write_rubric(1, "Write a renewal").await, 200);
    assert_eq!(l.approve(3).await, 200);

    let other = l.api.account("recruiter").await;
    let stranger = l.api.account("manager").await;
    let mut outsiders = vec![];
    for role in ["assessor", "coordinator", "candidate"] {
        outsiders.push(l.api.account(role).await);
    }
    let before = snapshot(&l.api).await;
    let hr = l.view(l.hr).await;
    let versions = &hr["versions"];
    assert_eq!(versions.as_array().unwrap().len(), 3);
    assert_eq!(
        (&versions[0]["posting"], &versions[1]["posting"]),
        (&v3, &v2)
    );
    assert_eq!(versions[0]["rubric"], rubric("Write a renewal"));
    assert_eq!(versions[1]["rubric"], rubric("Explain a renewal"));
    assert_eq!(versions[2]["decision"]["outcome"], "returned");
    assert_eq!(versions[2]["decision"]["reason"], "State the terms");
    assert_eq!(versions[1]["decision"]["outcome"], "approved");
    assert_eq!(versions[1]["decision"]["author"], "Synthetic hr");
    let reopened: Vec<_> = versions[1]["revisions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| (r["part"].clone(), r["author"].clone(), r["reason"].clone()))
        .collect();
    assert_eq!(
        reopened,
        [
            (
                json!("posting"),
                json!("Synthetic recruiter"),
                json!("New contract terms")
            ),
            (
                json!("rubric"),
                json!("Synthetic manager"),
                json!("New contract terms")
            ),
        ]
    );
    assert_eq!(versions[0]["posting_author"], "Synthetic recruiter");
    assert_eq!(versions[0]["rubric_author"], "Synthetic manager");

    // Each author compares only their own part. The other part stays hidden.
    let recruiter = l.view(l.recruiter).await;
    let manager = l.view(l.manager).await;
    for v in 0..3 {
        assert!(!recruiter["versions"][v]["posting"].is_null());
        assert!(recruiter["versions"][v]["rubric"].is_null());
        assert!(manager["versions"][v]["posting"].is_null());
        assert!(!manager["versions"][v]["rubric"].is_null());
    }
    let view = l.view(other).await;
    for v in 0..3 {
        assert!(view["versions"][v]["posting"].is_null());
        assert!(view["versions"][v]["rubric"].is_null());
    }
    // A manager outside the request learns nothing, not even that it exists.
    let path = format!("/{}/preparation", l.id);
    let (status, body) = l.api.call(stranger, "GET", &path, None).await;
    assert_eq!(status, 404);
    assert!(!body.to_string().contains("Synthetic"), "{body}");
    for user in outsiders {
        let (status, body) = l.api.call(user, "GET", &path, None).await;
        assert_eq!(status, 403);
        assert!(!body.to_string().contains("Synthetic"), "{body}");
    }
    // Opening versions again changes no record and writes no event.
    for user in [l.hr, l.recruiter, l.manager, l.hr] {
        l.view(user).await;
    }
    assert_eq!(snapshot(&l.api).await, before);
    assert_eq!(l.view(l.hr).await["stage"], "approved");
}

#[test]
fn campaign_references_start_with_the_title_initials() {
    assert_eq!(initials("Account Manager"), "AM");
    assert_eq!(initials("(Senior) data-analyst, équipe Oran"), "SDÉ");
    assert_eq!(initials(" - "), "C");
}
