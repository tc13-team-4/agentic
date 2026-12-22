//! Interview planning on synthetic applications only.
use super::*;
use chrono::{Datelike, Duration, NaiveTime, Utc};

#[path = "interviews/appointments_tests.rs"]
mod appointments;
#[path = "interviews/evaluations_tests.rs"]
mod evaluations;
#[path = "interviews/plan_tests.rs"]
mod plan;

/// An active campaign (essential skills French and English) with three imported
/// applications. CV-0301 and CV-0302 are forwarded, CV-0303 is only received.
struct Planning {
    active: Active,
    apps: Vec<(String, Uuid)>,
    /// One document per application.
    documents: Vec<(Uuid, Uuid)>,
    coordinator: Uuid,
    _files: Fixture,
}

impl Planning {
    async fn start() -> Self {
        Self::on(Active::start().await).await
    }

    async fn on(active: Active) -> Self {
        let mut f = Fixture::new(false);
        for id in ["CV-0301", "CV-0302", "CV-0303"] {
            let bytes = pdf(id, "interviews");
            f.source(id, Some(&bytes), Some(&digest(&bytes)), "readable");
            f.map(&format!("{id},alpha,1"));
        }
        let options = f.options(active.launch.hr, &[("alpha", &active.reference)]);
        run(&active.api().0.db, &options).await.unwrap();
        let db = &active.api().0.db;
        let apps: Vec<(String, Uuid)> =
            sqlx::query_as("select source_id, id from doxa.applications where campaign_id = $1")
                .bind(active.campaign)
                .fetch_all(db)
                .await
                .unwrap();
        let documents = sqlx::query_as(
            "select d.application_id, d.id from doxa.application_documents d
            join doxa.applications p on p.id = d.application_id where p.campaign_id = $1",
        )
        .bind(active.campaign)
        .fetch_all(db)
        .await
        .unwrap();
        let coordinator = active.api().account("coordinator").await;
        let p = Self {
            active,
            apps,
            documents,
            coordinator,
            _files: f,
        };
        let recruiter = p.active.launch.recruiter;
        let mut selection = Vec::new();
        for source in ["CV-0301", "CV-0302"] {
            let path = format!("/v1/applications/{}/screening", p.id(source));
            let body = json!({"version":0,"outcome":"shortlisted","reason":"Fits"});
            assert_eq!(p.call(recruiter, "POST", &path, body).await.0, 200);
            selection.push(json!({"id":p.id(source),"version":1}));
        }
        let path = format!("/v1/campaigns/{}/forwarding", p.active.campaign);
        let body = json!({ "applications": selection });
        assert_eq!(p.call(recruiter, "POST", &path, body).await.0, 200);
        p
    }

    fn api(&self) -> &Api {
        self.active.api()
    }

    fn id(&self, source: &str) -> Uuid {
        self.apps.iter().find(|a| a.0 == source).unwrap().1
    }

    fn document(&self, source: &str) -> String {
        let app = self.id(source);
        let doc = self.documents.iter().find(|d| d.0 == app).unwrap().1;
        format!("/v1/applications/{app}/documents/{doc}")
    }

    async fn call(&self, user: Uuid, method: &str, path: &str, body: Value) -> (u16, Value) {
        let request = Request::builder()
            .method(method)
            .uri(path)
            .header(AUTHORIZATION, format!("Bearer {user}"))
            .header("content-type", "application/json")
            .body(if body.is_null() {
                Body::empty()
            } else {
                Body::from(body.to_string())
            })
            .unwrap();
        let response = app(self.api().0.clone()).oneshot(request).await.unwrap();
        let status = response.status().as_u16();
        let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(Value::Null),
        )
    }

    /// An assessor with these skills, available 09:00 to 12:00 on `weekday`.
    async fn assessor(&self, skills: &[&str], weekday: u32) -> Uuid {
        let user = self.api().account("assessor").await;
        let body = json!({"skills":skills,"availability":[{"weekday":weekday,"starts":"09:00","ends":"12:00"}]});
        let (status, _) = self.call(user, "PUT", "/v1/me/expertise", body).await;
        assert_eq!(status, 200);
        user
    }

    async fn propose(&self, user: Uuid, body: Value) -> (u16, Value) {
        let path = format!("/v1/campaigns/{}/interviews", self.active.campaign);
        self.call(user, "POST", &path, body).await
    }

    async fn confirm(&self, user: Uuid, ids: &[&Value]) -> (u16, Value) {
        let body = json!({ "interviews": ids });
        self.call(user, "POST", "/v1/interviews/confirmation", body)
            .await
    }

    async fn schedule(&self, week: &str) -> Value {
        let path = format!(
            "/v1/interviews/schedule?campaign={}&week={week}",
            self.active.campaign
        );
        let (status, view) = self.call(self.coordinator, "GET", &path, Value::Null).await;
        assert_eq!(status, 200);
        view
    }

    async fn counts(&self, week: &str) -> Vec<i64> {
        let view = self.schedule(week).await;
        ["unscheduled", "pending", "confirmed", "outstanding"]
            .iter()
            .map(|k| view["counts"][k].as_i64().unwrap())
            .collect()
    }

    async fn count(&self, sql: &str) -> i64 {
        count(self.api(), sql, self.active.campaign).await
    }

    async fn opens(&self, user: Uuid, source: &str) -> u16 {
        get(self.api(), user, &self.document(source)).await.0
    }
}

/// A future day at least a week away, its ISO weekday and two start times on it:
/// 10:00 and 14:00 in Algiers.
fn slots() -> (String, u32, [String; 2]) {
    let day = (Utc::now() + Duration::days(8)).date_naive();
    let at = |h| {
        day.and_time(NaiveTime::from_hms_opt(h, 0, 0).unwrap())
            .and_utc()
            .to_rfc3339()
    };
    (
        day.to_string(),
        day.weekday().number_from_monday(),
        [at(9), at(13)],
    )
}

fn invitation(apps: &[Uuid], skill: &str, assessor: Uuid, slots: &[String]) -> Value {
    json!({
        "applications": apps,
        "skill": skill,
        "assessor": assessor,
        "duration_minutes": 60,
        "format": "video",
        "location": "https://meet.example.test/room",
        "preparation": "Bring a renewal example.",
        "slots": slots,
    })
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn only_coordinators_plan_and_only_eligible_assessors_on_forwarded_applications() {
    let p = Planning::start().await;
    let (_, weekday, times) = slots();
    let french = p.assessor(&["french"], weekday).await;
    let english = p.assessor(&["English"], weekday).await;
    let (one, three) = (p.id("CV-0301"), p.id("CV-0303"));
    let valid = invitation(&[one], "French", french, &times);

    // Wrong roles plan nothing, and see no schedule or expertise of others.
    let hr = p.active.launch.hr;
    for user in [hr, p.active.launch.recruiter, french] {
        assert_eq!(p.propose(user, valid.clone()).await.0, 403);
        let path = "/v1/interviews/schedule";
        assert_eq!(p.call(user, "GET", path, Value::Null).await.0, 403);
    }
    for (method, body) in [
        ("GET", Value::Null),
        ("PUT", json!({"skills":[],"availability":[]})),
    ] {
        let status = p
            .call(p.coordinator, method, "/v1/me/expertise", body)
            .await
            .0;
        assert_eq!(status, 403);
    }
    assert_eq!(
        p.call(p.coordinator, "GET", "/v1/me/interviews", Value::Null)
            .await
            .0,
        403
    );

    // Expertise is validated: a skill listed twice, overlapping or reversed hours.
    for body in [
        json!({"skills":["French"," FRENCH "],"availability":[]}),
        json!({"skills":[""],"availability":[]}),
        json!({"skills":[],"availability":[{"weekday":1,"starts":"09:00","ends":"12:00"},{"weekday":1,"starts":"11:00","ends":"13:00"}]}),
        json!({"skills":[],"availability":[{"weekday":8,"starts":"09:00","ends":"12:00"}]}),
        json!({"skills":[],"availability":[{"weekday":1,"starts":"12:00","ends":"09:00"}]}),
    ] {
        assert_eq!(p.call(french, "PUT", "/v1/me/expertise", body).await.0, 422);
    }
    let (status, mine) = p.call(french, "GET", "/v1/me/expertise", Value::Null).await;
    assert_eq!((status, &mine["skills"]), (200, &json!(["french"])));
    assert!(
        mine["suggestions"]
            .as_array()
            .unwrap()
            .contains(&json!("French"))
    );

    // An assessor without the skill, a skill outside the profile and bad details.
    let none = p.assessor(&[], weekday).await;
    let past = (Utc::now() - Duration::hours(1)).to_rfc3339();
    for (body, expected) in [
        (invitation(&[one], "French", english, &times), 422),
        (invitation(&[one], "French", none, &times), 422),
        (invitation(&[one], "French", hr, &times), 422),
        (invitation(&[one], "CRM", french, &times), 422),
        (invitation(&[one], "French", french, &[past]), 422),
        (invitation(&[one], "French", french, &[]), 422),
        (invitation(&[one, one], "French", french, &times), 422),
        (
            {
                let mut b = valid.clone();
                b["location"] = json!("Room 4");
                b
            },
            422,
        ),
        (
            {
                let mut b = valid.clone();
                b["duration_minutes"] = json!(5);
                b
            },
            422,
        ),
        // CV-0303 was never forwarded, and an unknown application is not found.
        (invitation(&[one, three], "French", french, &times), 409),
        (invitation(&[Uuid::new_v4()], "French", french, &times), 404),
    ] {
        assert_eq!(p.propose(p.coordinator, body).await.0, expected);
    }
    let interviews = "select count(*) from doxa.interviews i
        join doxa.applications p on p.id = i.application_id where p.campaign_id = $1";
    assert_eq!(p.count(interviews).await, 0);
    let events = "select count(*) from doxa.audit_events
        where campaign_id = $1 and action like 'interview.%'";
    assert_eq!(p.count(events).await, 0);

    // The skill matches whatever its spelling. One interview per skill.
    let mut lower = valid.clone();
    lower["skill"] = json!("  french ");
    let (status, created) = p.propose(p.coordinator, lower).await;
    assert_eq!(status, 200);
    assert_eq!(created[0]["skill"], "French");
    assert_eq!(created[0]["status"], "proposed");
    assert_eq!(p.propose(p.coordinator, valid.clone()).await.0, 409);
    // In-person interviews take an address.
    let mut room = invitation(&[one], "English", english, &times);
    room["format"] = json!("in_person");
    room["location"] = json!("Oran office, room 4");
    room["preparation"] = json!(null);
    assert_eq!(p.propose(p.coordinator, room).await.0, 200);
    assert_eq!(p.count(interviews).await, 2);
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn a_confirmed_invitation_grants_access_to_its_application_only_until_it_ends() {
    let p = Planning::start().await;
    let (day, weekday, times) = slots();
    let french = p.assessor(&["French"], weekday).await;
    let english = p.assessor(&["English"], weekday).await;
    let (one, two) = (p.id("CV-0301"), p.id("CV-0302"));
    let c = p.coordinator;

    // Two forwarded applications, two skills each; CV-0303 is not forwarded.
    assert_eq!(p.counts(&day).await, [4, 0, 0, 0]);
    let view = p.schedule(&day).await;
    let unscheduled: Vec<(String, String)> = view["unscheduled"]
        .as_array()
        .unwrap()
        .iter()
        .map(|u| {
            let source = u["application"]["source_id"].as_str().unwrap().to_string();
            (source, u["skill"].as_str().unwrap().to_string())
        })
        .collect();
    assert!(!unscheduled.iter().any(|u| u.0 == "CV-0303"));
    assert_eq!(unscheduled.len(), 4);
    let option = view["assessors"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["id"] == json!(french))
        .unwrap()
        .clone();
    assert_eq!(option["skills"][0]["key"], "french");
    assert_eq!(option["availability"][0]["starts"], "09:00");

    // A group invitation: one separate interview per application.
    let (status, group) = p
        .propose(c, invitation(&[one, two], "French", french, &times))
        .await;
    assert_eq!(status, 200);
    let group = group.as_array().unwrap().clone();
    assert_eq!(group.len(), 2);
    assert_ne!(group[0]["id"], group[1]["id"]);
    assert_ne!(group[0]["application"]["id"], group[1]["application"]["id"]);
    // 10:00 is within the assessor's hours, 14:00 is not.
    let within: Vec<_> = group[0]["slots"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["within_availability"].clone())
        .collect();
    assert_eq!(within, [json!(true), json!(false)]);
    let (status, single) = p
        .propose(c, invitation(&[one], "English", english, &times[..1]))
        .await;
    assert_eq!(status, 200);
    let english_one = single[0]["id"].clone();
    assert_eq!(p.counts(&day).await, [1, 3, 0, 0]);

    // Nothing is sent before confirmation: assessors see no proposal and no file.
    let (_, listed) = p
        .call(french, "GET", "/v1/me/interviews", Value::Null)
        .await;
    assert_eq!(listed, json!([]));
    assert_eq!(p.opens(french, "CV-0301").await, 404);

    // A discarded proposal frees the skill again.
    let path = format!("/v1/interviews/{}", english_one.as_str().unwrap());
    assert_eq!(p.call(english, "DELETE", &path, Value::Null).await.0, 403);
    assert_eq!(p.call(c, "DELETE", &path, Value::Null).await.0, 204);
    assert_eq!(p.call(c, "DELETE", &path, Value::Null).await.0, 404);
    assert_eq!(p.counts(&day).await, [2, 2, 0, 0]);

    // Confirm the group once. Wrong roles and repeats are refused.
    let ids = [&group[0]["id"], &group[1]["id"]];
    assert_eq!(p.confirm(french, &ids).await.0, 403);
    let (status, confirmed) = p.confirm(c, &ids).await;
    assert_eq!(status, 200);
    assert!(
        confirmed
            .as_array()
            .unwrap()
            .iter()
            .all(|i| i["status"] == "confirmed" && i["access_ends_at"].is_string())
    );
    assert_eq!(p.confirm(c, &ids).await.0, 409);
    assert_eq!(p.confirm(c, &ids[..1]).await.0, 409);
    let path = format!("/v1/interviews/{}", ids[0].as_str().unwrap());
    assert_eq!(p.call(c, "DELETE", &path, Value::Null).await.0, 409);

    // Two coordinators confirming the same proposal at once: one succeeds.
    let (_, single) = p
        .propose(c, invitation(&[one], "English", english, &times[..1]))
        .await;
    let rival = p.api().account("coordinator").await;
    let id = &single[0]["id"];
    let one_id = [id];
    let (a, b) = tokio::join!(p.confirm(c, &one_id), p.confirm(rival, &one_id));
    let mut codes = [a.0, b.0];
    codes.sort();
    assert_eq!(codes, [200, 409]);

    // An assessor who no longer covers the skill cannot be confirmed.
    let (_, late) = p
        .propose(c, invitation(&[two], "English", english, &times))
        .await;
    let body = json!({"skills":["Negotiation"],"availability":[]});
    assert_eq!(
        p.call(english, "PUT", "/v1/me/expertise", body).await.0,
        200
    );
    assert_eq!(p.confirm(c, &[&late[0]["id"]]).await.0, 409);
    assert_eq!(p.counts(&day).await, [0, 1, 3, 0]);

    // Each assessor opens the applications they are assigned to, and no other.
    assert_eq!(p.opens(french, "CV-0301").await, 200);
    assert_eq!(p.opens(french, "CV-0302").await, 200);
    assert_eq!(p.opens(english, "CV-0301").await, 200);
    assert_eq!(p.opens(english, "CV-0302").await, 404);
    assert_eq!(p.opens(english, "CV-0303").await, 404);
    let (status, mine) = p
        .call(french, "GET", "/v1/me/interviews", Value::Null)
        .await;
    assert_eq!(status, 200);
    let mine = mine.as_array().unwrap();
    assert_eq!(mine.len(), 2);
    assert!(mine.iter().all(|m| m["active"] == true
        && m["interview"]["skill"] == "French"
        && m["documents"].as_array().unwrap().len() == 1
        && m["criteria"][0]["criterion"] == "Explain a renewal"));
    let (_, theirs) = p
        .call(english, "GET", "/v1/me/interviews", Value::Null)
        .await;
    assert_eq!(theirs.as_array().unwrap().len(), 1);

    // One assignment per confirmation, from now until three days after the last slot.
    let mut windows: Vec<(Uuid, Uuid, bool)> = sqlx::query_as(
        "select g.application_id, g.account_id,
            g.ends_at = (select max(t.ends_at) from doxa.interview_slots t
              where t.interview_id = i.id) + interval '3 days'
        from doxa.interviews i join doxa.application_assignments g on g.id = i.assignment_id
        join doxa.applications p on p.id = i.application_id where p.campaign_id = $1",
    )
    .bind(p.active.campaign)
    .fetch_all(&p.api().0.db)
    .await
    .unwrap();
    let mut expected = vec![
        (one, french, true),
        (two, french, true),
        (one, english, true),
    ];
    windows.sort();
    expected.sort();
    assert_eq!(windows, expected);

    // The audit trail: confirmations on the application, with no reason.
    let confirmations: Vec<(String, String, Option<String>, Option<i32>)> = sqlx::query_as(
        "select resource_type, category::text, reason, profile_version from doxa.audit_events
        where campaign_id = $1 and action = 'interview.confirmed' order by id",
    )
    .bind(p.active.campaign)
    .fetch_all(&p.api().0.db)
    .await
    .unwrap();
    assert_eq!(confirmations.len(), 3);
    assert!(
        confirmations
            .iter()
            .all(|e| e == &("application".into(), "confirmation".into(), None, Some(1)))
    );
    let actions = |a: &str| {
        format!("select count(*) from doxa.audit_events where campaign_id = $1 and action = '{a}'")
    };
    assert_eq!(p.count(&actions("interview.proposed")).await, 5);
    assert_eq!(p.count(&actions("interview.discarded")).await, 1);
    // A confirmed interview and its slots cannot be changed.
    let changed = sqlx::query("update doxa.interviews set location = 'Elsewhere' where id = $1")
        .bind(Uuid::parse_str(ids[0].as_str().unwrap()).unwrap())
        .execute(&p.api().0.db)
        .await;
    assert!(changed.is_err());

    // Once the last slot has ended, the interview awaits its evaluation.
    let mut tx = p.api().0.db.begin().await.unwrap();
    for sql in [
        "alter table doxa.interview_slots disable trigger interview_slots_guarded",
        "update doxa.interview_slots set starts_at = starts_at - interval '30 days',
            ends_at = ends_at - interval '30 days' where interview_id = $1",
        "alter table doxa.interview_slots enable trigger interview_slots_guarded",
    ] {
        sqlx::query(sql)
            .bind(Uuid::parse_str(ids[0].as_str().unwrap()).unwrap())
            .execute(&mut *tx)
            .await
            .unwrap();
    }
    tx.commit().await.unwrap();
    assert_eq!(p.counts(&day).await, [0, 1, 2, 1]);

    // A saved link stops working when the assignment ends or is revoked.
    let close = |sql: &'static str, application: Uuid, account: Uuid| {
        let db = p.api().0.db.clone();
        async move {
            sqlx::query(sql)
                .bind(application)
                .bind(account)
                .execute(&db)
                .await
                .unwrap();
        }
    };
    close(
        "update doxa.application_assignments set starts_at = now() - interval '2 days',
            ends_at = now() - interval '1 second' where application_id = $1 and account_id = $2",
        one,
        french,
    )
    .await;
    close(
        "update doxa.application_assignments set revoked_at = now()
        where application_id = $1 and account_id = $2",
        one,
        english,
    )
    .await;
    assert_eq!(p.opens(french, "CV-0301").await, 404);
    assert_eq!(p.opens(french, "CV-0302").await, 200);
    assert_eq!(p.opens(english, "CV-0301").await, 404);
    let (_, mine) = p
        .call(french, "GET", "/v1/me/interviews", Value::Null)
        .await;
    let ended = mine
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["interview"]["application"]["id"] == json!(one))
        .unwrap();
    assert_eq!(
        (&ended["active"], &ended["documents"]),
        (&json!(false), &json!([]))
    );
}
