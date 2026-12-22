//! Evaluations on synthetic interviews only.
use super::{super::evidence, *};

fn row(skill: &str, criterion: &str) -> Value {
    json!({"skill":skill,"method":"Interview","criterion":criterion,"anchors":["None","Partial","Clear","Detailed","Persuasive"]})
}

/// One answer: observations, rating and N/A.
type Answer<'a> = (&'a str, Option<i64>, bool);

const FULL: [Answer; 3] = [
    ("Explained the notice period", Some(4), false),
    ("Clear summary by email", Some(5), false),
    ("The role has no phone contact", None, true),
];

impl Planning {
    /// Three French criteria and one English criterion.
    async fn with_three_criteria() -> Self {
        let rubric = json!([
            row("French", "Explain a renewal"),
            row("English", "Explain a renewal"),
            row("French", "Write a summary"),
            row("French", "Take a call"),
        ]);
        Self::on(Active::on(Launch::submitted_with(rubric).await).await).await
    }

    /// Moves the interview's appointment into the past. The API offers future
    /// times only, and the database refuses to change a time.
    async fn held(&self, interview: &str) {
        let mut tx = self.api().0.db.begin().await.unwrap();
        sqlx::query("set local session_replication_role = replica")
            .execute(&mut *tx)
            .await
            .unwrap();
        for table in ["appointments", "interview_slots"] {
            let sql = format!(
                "update doxa.{table} set starts_at = starts_at - interval '20 days',
                ends_at = ends_at - interval '20 days' where interview_id = $1"
            );
            sqlx::query(&sql)
                .bind(Uuid::parse_str(interview).unwrap())
                .execute(&mut *tx)
                .await
                .unwrap();
        }
        tx.commit().await.unwrap();
    }

    async fn form(&self, user: Uuid, interview: &str) -> (u16, Value) {
        let path = format!("/v1/interviews/{interview}/evaluation");
        self.call(user, "GET", &path, Value::Null).await
    }

    async fn save(&self, user: Uuid, interview: &str, draft: &Value) -> (u16, Value) {
        let path = format!("/v1/interviews/{interview}/evaluation");
        self.call(user, "PUT", &path, draft.clone()).await
    }

    async fn submit(&self, user: Uuid, interview: &str, version: i32) -> (u16, Value) {
        let path = format!("/v1/interviews/{interview}/evaluation/submission");
        self.call(user, "POST", &path, json!({ "version": version }))
            .await
    }

    async fn reports(&self, user: Uuid, source: &str) -> (u16, Value) {
        let path = format!("/v1/applications/{}/evaluations", self.id(source));
        self.call(user, "GET", &path, Value::Null).await
    }
}

/// A draft with these answers, in the order of the form's criteria.
fn draft(form: &Value, kind: &str, answers: &[Answer]) -> Value {
    let criteria = form["answers"].as_array().unwrap();
    let answers: Vec<Value> = criteria
        .iter()
        .zip(answers)
        .map(|(c, (observations, rating, not_applicable))| {
            json!({"criterion_id":c["criterion"]["id"],"observations":observations,"rating":rating,"not_applicable":not_applicable})
        })
        .collect();
    json!({"version":form["version"],"kind":kind,"exercise_result":"","answers":answers})
}

fn fields(view: &Value) -> Vec<&str> {
    let missing = view["missing"].as_array().unwrap();
    missing
        .iter()
        .map(|m| m["field"].as_str().unwrap())
        .collect()
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn a_submitted_evaluation_is_final_and_ends_every_way_to_the_cv() {
    let p = Planning::with_three_criteria().await;
    let db = &p.api().0.db;
    let (_, weekday, times) = slots();
    let assessor = p.assessor(&["French"], weekday).await;
    let other = p.assessor(&["French"], weekday).await;
    let candidate = p.candidate("CV-0301").await;
    let id = p
        .invited(&["CV-0301"], "French", assessor, &times)
        .await
        .remove(0);
    let (hr, recruiter) = (p.active.launch.hr, p.active.launch.recruiter);

    // The empty form has this skill's criteria only, each with its guidance.
    let (status, form) = p.form(assessor, &id).await;
    assert_eq!((status, &form["version"]), (200, &json!(0)));
    let named: Vec<&Value> = form["answers"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| &a["criterion"]["criterion"])
        .collect();
    assert_eq!(
        named,
        ["Explain a renewal", "Write a summary", "Take a call"]
    );
    assert_eq!(form["answers"][0]["criterion"]["anchors"][4], "Persuasive");
    assert_eq!(form["mean"], Value::Null);

    // Nobody else reads or writes the draft.
    let full = draft(&form, "interview", &FULL);
    for (user, code) in [
        (other, 404),
        (candidate, 403),
        (hr, 403),
        (recruiter, 403),
        (p.coordinator, 403),
    ] {
        assert_eq!(p.form(user, &id).await.0, code);
        assert_eq!(p.save(user, &id, &full).await.0, code);
        assert_eq!(p.submit(user, &id, 1).await.0, code);
    }

    // Ratings are 1 to 5 or N/A, never both, on this form's criteria.
    let mut refused = Vec::new();
    for (key, value) in [
        ("rating", json!(0)),
        ("rating", json!(6)),
        ("not_applicable", json!(true)),
        ("criterion_id", json!("0".repeat(64))),
        ("observations", json!("x".repeat(4001))),
    ] {
        let mut bad = full.clone();
        bad["answers"][0][key] = value;
        refused.push(bad);
    }
    let mut twice = full.clone();
    twice["answers"][1]["criterion_id"] = twice["answers"][0]["criterion_id"].clone();
    refused.push(twice);
    for bad in &refused {
        assert_eq!(p.save(assessor, &id, bad).await.0, 422);
    }

    // A partial draft is saved, and its gaps are not N/A.
    let partial = draft(&form, "interview", &[FULL[0], ("", None, false), FULL[2]]);
    let (status, saved) = p.save(assessor, &id, &partial).await;
    assert_eq!((status, &saved["version"]), (200, &json!(1)));
    assert_eq!(saved["mean"], json!(4.0));
    assert_eq!(fields(&saved), ["rating", "observations"]);
    assert_eq!(
        saved["missing"][0]["criterion_id"],
        form["answers"][1]["criterion"]["id"]
    );
    // A repeated save changes nothing; another draft from an old version is refused.
    let (status, again) = p.save(assessor, &id, &partial).await;
    assert_eq!((status, &again["version"]), (200, &json!(1)));
    assert_eq!(p.save(assessor, &id, &full).await.0, 409);
    assert_eq!(p.reports(hr, "CV-0301").await, (200, json!([])));

    // No confirmed time has started: nothing to evaluate yet.
    assert_eq!(p.submit(assessor, &id, 1).await.0, 409);
    assert_eq!(p.choose(candidate, &id, &times[0]).await.0, 200);
    assert_eq!(p.submit(assessor, &id, 1).await.0, 409);
    p.held(&id).await;
    let (status, incomplete) = p.submit(assessor, &id, 1).await;
    assert_eq!(
        (status, fields(&incomplete)),
        (422, vec!["rating", "observations"])
    );
    let bypass = "update doxa.evaluations set submitted_event_id = (select max(id)
        from doxa.audit_events) where interview_id = $1";
    let interview = Uuid::parse_str(&id).unwrap();
    assert!(
        sqlx::query(bypass)
            .bind(interview)
            .execute(db)
            .await
            .is_err()
    );

    // The assessor reaches the CV through its file, a search and a citation.
    let document = p.documents.iter().find(|d| d.0 == p.id("CV-0301")).unwrap();
    evidence::put(db, document.1, &[(1, "experience", "French renewals", 1)]).await;
    let search = format!("/v1/campaigns/{}/evidence", p.active.campaign);
    let question = json!({"question":"renewals"});
    let (status, found) = p.call(assessor, "POST", &search, question.clone()).await;
    assert_eq!(status, 200);
    let citation = format!(
        "/v1/evidence/passages/{}",
        found["citations"][0]["id"].as_str().unwrap()
    );
    assert_eq!(p.call(assessor, "GET", &citation, Value::Null).await.0, 200);
    assert_eq!(p.opens(assessor, "CV-0301").await, 200);

    let mut complete = full.clone();
    complete["version"] = json!(1);
    assert_eq!(p.save(assessor, &id, &complete).await.1["version"], 2);
    assert_eq!(p.submit(assessor, &id, 1).await.0, 409);
    let (week, ..) = slots();
    assert_eq!(p.counts(&week).await[3], 1);

    // Submitted twice at once: one report, one revocation.
    let (a, b) = tokio::join!(p.submit(assessor, &id, 2), p.submit(assessor, &id, 2));
    let mut codes = [a.0, b.0];
    codes.sort();
    assert_eq!(codes, [200, 409]);
    let report = if a.0 == 200 { a.1 } else { b.1 };
    assert_eq!(report["mean"], json!(4.5));
    assert!(report["submitted_at"].is_string());
    assert_eq!(p.counts(&week).await[3], 0);
    let ended = "select count(*) from doxa.audit_events e
        join doxa.audit_events s on s.id = e.source_event_id and s.action = 'evaluation.submitted'
        where e.campaign_id = $1 and e.action = 'application_assignment.ended'";
    assert_eq!(p.count(ended).await, 1);

    // Every way to the CV is closed.
    assert_eq!(p.opens(assessor, "CV-0301").await, 404);
    assert_eq!(p.call(assessor, "POST", &search, question).await.0, 404);
    assert_eq!(p.call(assessor, "GET", &citation, Value::Null).await.0, 404);
    let (_, mine) = p
        .call(assessor, "GET", "/v1/me/interviews", Value::Null)
        .await;
    assert_eq!(
        (&mine[0]["active"], &mine[0]["documents"]),
        (&json!(false), &json!([]))
    );
    assert!(mine[0]["evaluation"]["submitted_at"].is_string());

    // Final: no save, and no change in the database.
    complete["version"] = json!(2);
    assert_eq!(p.save(assessor, &id, &complete).await.0, 409);
    for sql in [
        "update doxa.evaluations set exercise_result = 'x' where interview_id = $1",
        "delete from doxa.evaluations where interview_id = $1",
        "update doxa.evaluation_answers set rating = 1 where evaluation_id =
          (select id from doxa.evaluations where interview_id = $1)",
        "delete from doxa.evaluation_answers where evaluation_id =
          (select id from doxa.evaluations where interview_id = $1)",
    ] {
        assert!(sqlx::query(sql).bind(interview).execute(db).await.is_err());
    }

    // The report stays with HR, the campaign's recruiter and its author.
    for user in [hr, recruiter] {
        let (status, list) = p.reports(user, "CV-0301").await;
        assert_eq!((status, &list[0]["mean"]), (200, &json!(4.5)));
        assert_eq!(list[0]["answers"][2]["not_applicable"], true);
        assert_eq!(
            list[0]["answers"][0]["observations"],
            "Explained the notice period"
        );
    }
    assert_eq!(p.form(assessor, &id).await.0, 200);
    let stranger = p.api().account("recruiter").await;
    assert_eq!(p.reports(stranger, "CV-0301").await.0, 404);
    for user in [assessor, other, candidate, p.coordinator] {
        assert_eq!(p.reports(user, "CV-0301").await.0, 403);
    }
    assert_eq!(p.form(other, &id).await.0, 404);
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn an_evaluation_without_ratings_has_no_mean_and_a_lost_assignment_has_no_draft() {
    let p = Planning::with_three_criteria().await;
    let (_, weekday, times) = slots();
    let assessor = p.assessor(&["French"], weekday).await;
    let ids = p
        .invited(&["CV-0301", "CV-0302"], "French", assessor, &times)
        .await;
    for (id, time) in ids.iter().zip(&times) {
        assert_eq!(p.record(p.coordinator, id, time).await.0, 200);
        p.held(id).await;
    }

    // Nothing was saved, so there is nothing to submit.
    assert_eq!(p.submit(assessor, &ids[0], 0).await.0, 422);

    // A practical test needs its result.
    let (_, form) = p.form(assessor, &ids[0]).await;
    let none = [("Not covered in this session", None, true); 3];
    let mut test = draft(&form, "practical_test", &none);
    let (status, saved) = p.save(assessor, &ids[0], &test).await;
    assert_eq!((status, fields(&saved)), (200, vec!["exercise_result"]));
    assert_eq!(p.submit(assessor, &ids[0], 1).await.0, 422);
    test["version"] = json!(1);
    test["exercise_result"] = json!("The exercise could not be run");
    assert_eq!(p.save(assessor, &ids[0], &test).await.0, 200);
    let (status, report) = p.submit(assessor, &ids[0], 2).await;
    assert_eq!((status, &report["mean"]), (200, &Value::Null));

    // The other assignment is ended: its draft is closed to its author too.
    let (_, form) = p.form(assessor, &ids[1]).await;
    let mut role_play = draft(&form, "role_play", &FULL);
    role_play["exercise_result"] = json!("Handled the objection");
    assert_eq!(p.save(assessor, &ids[1], &role_play).await.0, 200);
    sqlx::query(
        "update doxa.application_assignments set revoked_at = now() where application_id = $1",
    )
    .bind(p.id("CV-0302"))
    .execute(&p.api().0.db)
    .await
    .unwrap();
    assert_eq!(p.form(assessor, &ids[1]).await.0, 404);
    assert_eq!(p.save(assessor, &ids[1], &role_play).await.0, 404);
    assert_eq!(p.submit(assessor, &ids[1], 1).await.0, 404);
    let hr = p.active.launch.hr;
    assert_eq!(p.reports(hr, "CV-0302").await, (200, json!([])));
}
