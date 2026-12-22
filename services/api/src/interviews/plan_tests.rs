//! Whole-campaign plans on synthetic applications only.
use super::*;

const LINK: &str = "https://meet.example.test/room";

/// Two forwarded applications that each need a French and an English interview,
/// and no assessor left over from another test.
async fn waiting() -> (Planning, String, u32) {
    let p = Planning::start().await;
    sqlx::query("delete from doxa.assessor_skills")
        .execute(&p.api().0.db)
        .await
        .unwrap();
    let (day, weekday, _) = slots();
    (p, day, weekday)
}

impl Planning {
    /// An assessor with these skills and hours on `weekday`.
    async fn available(&self, skills: &[&str], weekday: u32, from: &str, to: &str) -> Uuid {
        let user = self.api().account("assessor").await;
        let hours = json!([{"weekday":weekday,"starts":from,"ends":to}]);
        let body = json!({"skills":skills,"availability":hours});
        let path = "/v1/me/expertise";
        assert_eq!(self.call(user, "PUT", path, body).await.0, 200);
        user
    }

    async fn preview(&self, day: &str, keep: &[Value]) -> Value {
        let body = json!({"duration_minutes":60,"starts_on":day,"ends_on":day,"keep":keep});
        let (status, plan) = self.plan(self.coordinator, "", body).await;
        assert_eq!(status, 200);
        plan
    }

    async fn plan(&self, user: Uuid, suffix: &str, body: Value) -> (u16, Value) {
        let path = format!("/v1/campaigns/{}/interviews/plan", self.active.campaign);
        self.call(user, "POST", &(path + suffix), body).await
    }

    async fn confirm_plan(&self, user: Uuid, plan: &Value) -> (u16, Value) {
        self.plan(user, "/confirmation", confirmation(plan)).await
    }

    /// Everything a plan could write: interviews, slots, access and audit events.
    async fn written(&self) -> i64 {
        self.count(
            "select (select count(*) from doxa.audit_events where campaign_id = $1)
              + (select count(*) from doxa.applications p
                join doxa.interviews i on i.application_id = p.id
                join doxa.interview_slots t on t.interview_id = i.id where p.campaign_id = $1)
              + (select count(*) from doxa.applications p
                join doxa.application_assignments g on g.application_id = p.id
                where p.campaign_id = $1)",
        )
        .await
    }
}

fn sessions(plan: &Value) -> &Vec<Value> {
    plan["sessions"].as_array().unwrap()
}

/// What the interface sends back to leave this session as it is.
fn keep(session: &Value) -> Value {
    json!({
        "application": session["application"]["id"],
        "skill": session["skill"],
        "assessor": session["assessor"]["id"],
        "starts_at": session["starts_at"],
    })
}

fn confirmation(plan: &Value) -> Value {
    let sessions: Vec<Value> = sessions(plan)
        .iter()
        .map(|s| {
            let mut kept = keep(s);
            kept["location"] = json!(LINK);
            kept
        })
        .collect();
    json!({
        "profile_version": plan["profile_version"],
        "duration_minutes": plan["duration_minutes"],
        "format": "video",
        "preparation": null,
        "sessions": sessions,
    })
}

/// `CV-0301 French 08:00` for each session, in UTC and in the order returned.
fn summary(plan: &Value) -> Vec<String> {
    sessions(plan)
        .iter()
        .map(|s| {
            let source = s["application"]["source_id"].as_str().unwrap();
            let skill = s["skill"].as_str().unwrap();
            let time = &s["starts_at"].as_str().unwrap()[11..16];
            format!("{source} {skill} {time}")
        })
        .collect()
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn two_candidates_and_two_skills_get_four_sessions_confirmed_once() {
    let (p, day, weekday) = waiting().await;
    let (c, assessor) = (
        p.coordinator,
        p.available(&["French", "English"], weekday, "09:00", "13:00")
            .await,
    );
    let before = p.written().await;

    // One assessor fits all four only one after the other: 09:00 to 13:00 in Algiers.
    let plan = p.preview(&day, &[]).await;
    assert_eq!(
        summary(&plan),
        [
            "CV-0301 French 08:00",
            "CV-0301 English 09:00",
            "CV-0302 French 10:00",
            "CV-0302 English 11:00",
        ]
    );
    assert_eq!(plan["blocked"], json!([]));
    assert_eq!(sessions(&plan)[0]["assessor"]["planned"], 4);
    assert_eq!(
        sessions(&plan)[0]["available_from"],
        format!("{day}T08:00:00Z")
    );
    // The same question gives the same plan, and neither preview wrote anything.
    assert_eq!(p.preview(&day, &[]).await, plan);
    assert_eq!(p.written().await, before);

    // Moving a session onto another one of this plan is refused with the reason.
    let mut kept: Vec<Value> = sessions(&plan)[1..].iter().map(keep).collect();
    let mut moved = keep(&sessions(&plan)[0]);
    moved["starts_at"] = sessions(&plan)[3]["starts_at"].clone();
    kept.push(moved.clone());
    let changed = p.preview(&day, &kept).await;
    assert_eq!(changed["refused"][0]["obstacle"], "used_in_plan");
    assert_eq!(summary(&changed), summary(&plan));
    let mut clash = confirmation(&plan);
    clash["sessions"][0]["starts_at"] = moved["starts_at"].clone();
    assert_eq!(p.plan(c, "/confirmation", clash).await.0, 409);

    // Wrong roles preview and confirm nothing.
    let input = json!({"duration_minutes":60,"starts_on":day,"ends_on":day});
    for user in [assessor, p.active.launch.hr, p.active.launch.recruiter] {
        assert_eq!(p.plan(user, "", input.clone()).await.0, 403);
        assert_eq!(p.confirm_plan(user, &plan).await.0, 403);
    }
    // One unusable link stops all four.
    let mut invalid = confirmation(&plan);
    invalid["sessions"][3]["location"] = json!("Room 4");
    assert_eq!(p.plan(c, "/confirmation", invalid).await.0, 422);
    assert_eq!(p.written().await, before);

    // Two coordinators confirm the same plan at once. It is applied once.
    let rival = p.api().account("coordinator").await;
    let (a, b) = tokio::join!(p.confirm_plan(c, &plan), p.confirm_plan(rival, &plan));
    let mut codes = [a.0, b.0];
    codes.sort();
    assert_eq!(codes, [200, 409]);
    let after = p.written().await;
    // For each session: two events, a slot and the assessor's access.
    assert_eq!(after, before + 16);
    assert_eq!(p.confirm_plan(c, &plan).await.0, 409);
    assert_eq!(p.written().await, after);
    assert_eq!(p.counts(&day).await, [0, 0, 4, 0]);
    assert_eq!(p.opens(assessor, "CV-0301").await, 200);

    // Planning again keeps the four and has nothing to add.
    let again = p.preview(&day, &[]).await;
    assert_eq!((&again["existing"], sessions(&again).len()), (&json!(4), 0));
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn provisional_bookings_count_and_a_stale_plan_writes_nothing() {
    let (p, day, weekday) = waiting().await;
    let c = p.coordinator;
    let busy = p.available(&["French"], weekday, "09:00", "12:00").await;
    let free = p.available(&["French"], weekday, "10:00", "12:00").await;
    let (one, two) = (p.id("CV-0301"), p.id("CV-0302"));

    // A proposal nobody confirmed yet takes 10:00 from its assessor and candidate.
    let ten = format!("{day}T09:00:00Z");
    let (status, proposal) = p
        .propose(
            c,
            invitation(&[one], "French", busy, std::slice::from_ref(&ten)),
        )
        .await;
    assert_eq!(status, 200);
    let before = p.written().await;
    let plan = p.preview(&day, &[]).await;
    // The free assessor starts later but has less to do in the period.
    assert_eq!(summary(&plan), ["CV-0302 French 09:00"]);
    let session = &sessions(&plan)[0];
    assert_eq!(session["assessor"]["id"], json!(free));
    assert_eq!(session["assessor"]["booked"], 0);
    let alternative = &session["alternatives"][0];
    assert_eq!(alternative["assessor"]["id"], json!(busy));
    assert_eq!(alternative["assessor"]["booked"], 1);
    assert_eq!(alternative["free"], false);
    assert_eq!(plan["existing"], 1);
    // Nobody declared English, so both candidates are blocked for it.
    let blocked: Vec<_> = plan["blocked"]
        .as_array()
        .unwrap()
        .iter()
        .map(|b| (b["skill"].clone(), b["obstacle"].clone()))
        .collect();
    assert_eq!(blocked, vec![(json!("English"), json!("not_qualified")); 2]);

    // The coordinator's choice is checked again: booked, outside hours, then fine.
    let mut choice = json!({"application":two,"skill":"French","assessor":busy,"starts_at":ten});
    for (time, obstacle) in [("09:30", "assessor_booked"), ("11:30", "outside_hours")] {
        choice["starts_at"] = json!(format!("{day}T{time}:00Z"));
        let refused = p.preview(&day, &[choice.clone()]).await["refused"][0].clone();
        assert_eq!(refused["obstacle"], obstacle);
    }
    choice["starts_at"] = json!(format!("{day}T08:00:00Z"));
    let chosen = p.preview(&day, &[choice]).await;
    assert_eq!(chosen["refused"], json!([]));
    assert_eq!(sessions(&chosen)[0]["assessor"]["id"], json!(busy));
    assert_eq!(p.written().await, before);

    // The assessor drops the skill after the preview, so the plan is stale.
    let none = json!({"skills":[],"availability":[]});
    assert_eq!(p.call(busy, "PUT", "/v1/me/expertise", none).await.0, 200);
    assert_eq!(p.confirm_plan(c, &chosen).await.0, 409);
    assert_eq!(p.written().await, before);
    let mut old = confirmation(&plan);
    old["profile_version"] = json!(2);
    assert_eq!(p.plan(c, "/confirmation", old).await.0, 409);
    assert_eq!(p.written().await, before);

    // The first plan still holds. Its origin in the assistant is recorded.
    let mut assisted = confirmation(&plan);
    assisted["assisted"] = json!(true);
    assert_eq!(p.plan(c, "/confirmation", assisted).await.0, 200);
    let recorded = "select count(*) from doxa.audit_events where campaign_id = $1
        and action = 'interview.proposed' and reason like '%AI assistant%'";
    assert_eq!(p.count(recorded).await, 1);
    // The earlier proposal is untouched and still waits.
    let view = p.schedule(&day).await;
    assert_eq!(view["pending"][0]["id"], proposal[0]["id"]);

    // Periods in the past, reversed or too long are refused.
    let shift = |days| (Utc::now() + Duration::days(days)).date_naive().to_string();
    for (from, to) in [(-2, 3), (5, 4), (1, 32), (170, 190)] {
        let body = json!({"duration_minutes":60,"starts_on":shift(from),"ends_on":shift(to)});
        assert_eq!(p.plan(c, "", body).await.0, 422);
    }
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn a_chosen_time_stays_busy_and_withdrawn_offers_are_free_again() {
    let (p, day, weekday) = waiting().await;
    let sarah = p.candidate("CV-0301").await;
    let french = p.available(&["French"], weekday, "09:00", "12:00").await;
    // Free for English only while CV-0301 may be in the French interview.
    p.available(&["English"], weekday, "11:00", "12:00").await;
    let offers = [format!("{day}T08:00:00Z"), format!("{day}T10:00:00Z")];
    let interview = p.invited(&["CV-0301"], "French", french, &offers).await;
    let refused = async |start: &str| {
        let choice = json!({"application":p.id("CV-0302"),"skill":"French","assessor":french,"starts_at":start});
        p.preview(&day, &[choice]).await["refused"].clone()
    };

    // Every open offer is taken until the candidate chooses.
    let plan = p.preview(&day, &[]).await;
    assert_eq!(
        summary(&plan),
        ["CV-0302 French 09:00", "CV-0302 English 10:00"]
    );
    for offer in &offers {
        assert_eq!(refused(offer).await[0]["obstacle"], "assessor_booked");
    }

    // The appointment still blocks both people. The other offer is withdrawn.
    assert_eq!(p.choose(sarah, &interview[0], &offers[1]).await.0, 200);
    assert_eq!(refused(&offers[0]).await, json!([]));
    assert_eq!(refused(&offers[1]).await[0]["obstacle"], "assessor_booked");
    let plan = p.preview(&day, &[]).await;
    assert_eq!(
        summary(&plan),
        ["CV-0302 French 08:00", "CV-0302 English 10:00"]
    );
    assert_eq!(sessions(&plan)[0]["assessor"]["booked"], 1);
    let blocked = &plan["blocked"][0];
    assert_eq!(blocked["application"]["source_id"], "CV-0301");
    assert_eq!(blocked["obstacle"], "candidate_booked");
}
