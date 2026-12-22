//! Candidates choosing and changing interview times. Synthetic data only.
use super::*;

const REQUEST: &str = "Thursday morning would suit me better";

impl Planning {
    /// A new candidate account that owns this application.
    pub(super) async fn candidate(&self, source: &str) -> Uuid {
        let user = self.api().account("candidate").await;
        self.link(source, user).await;
        user
    }

    async fn link(&self, source: &str, user: Uuid) {
        sqlx::query("update doxa.applications set candidate_id = $2 where id = $1")
            .bind(self.id(source))
            .bind(user)
            .execute(&self.api().0.db)
            .await
            .unwrap();
    }

    /// Confirmed interviews for these applications, in the order given.
    pub(super) async fn invited(
        &self,
        sources: &[&str],
        skill: &str,
        assessor: Uuid,
        slots: &[String],
    ) -> Vec<String> {
        let apps: Vec<Uuid> = sources.iter().map(|s| self.id(s)).collect();
        let (status, proposed) = self
            .propose(self.coordinator, invitation(&apps, skill, assessor, slots))
            .await;
        assert_eq!(status, 200);
        let find = |app: &Uuid| {
            let list = proposed.as_array().unwrap();
            let found = list.iter().find(|i| i["application"]["id"] == json!(app));
            found.unwrap()["id"].clone()
        };
        let ids: Vec<Value> = apps.iter().map(find).collect();
        let (status, _) = self
            .confirm(self.coordinator, &ids.iter().collect::<Vec<_>>())
            .await;
        assert_eq!(status, 200);
        ids.iter()
            .map(|id| id.as_str().unwrap().to_string())
            .collect()
    }

    pub(super) async fn choose(&self, user: Uuid, interview: &str, start: &str) -> (u16, Value) {
        let path = format!("/v1/interviews/{interview}/appointment");
        self.call(user, "POST", &path, json!({ "starts_at": start }))
            .await
    }

    pub(super) async fn record(&self, user: Uuid, interview: &str, start: &str) -> (u16, Value) {
        let path = format!("/v1/interviews/{interview}/recorded-time");
        self.call(user, "POST", &path, json!({ "starts_at": start }))
            .await
    }

    async fn ask(&self, user: Uuid, interview: &str, message: &str) -> (u16, Value) {
        let path = format!("/v1/interviews/{interview}/time-requests");
        self.call(user, "POST", &path, json!({ "message": message }))
            .await
    }

    pub(super) async fn offer(
        &self,
        user: Uuid,
        interview: &str,
        slots: &[String],
    ) -> (u16, Value) {
        let path = format!("/v1/interviews/{interview}/offers");
        self.call(user, "POST", &path, json!({ "slots": slots }))
            .await
    }

    /// The candidate's interviews on their first application, by skill.
    async fn mine(&self, user: Uuid) -> Vec<Value> {
        let (status, list) = self
            .call(user, "GET", "/v1/me/applications", Value::Null)
            .await;
        assert_eq!(status, 200);
        list[0]["interviews"].as_array().unwrap().clone()
    }

    /// The interview in the assessor's own list.
    async fn assigned(&self, user: Uuid, interview: &str) -> Value {
        let (_, list) = self
            .call(user, "GET", "/v1/me/interviews", Value::Null)
            .await;
        let list = list.as_array().unwrap();
        let found = list.iter().find(|a| a["interview"]["id"] == interview);
        found.unwrap()["interview"].clone()
    }

    /// When the assessor's access ends, relative to this start of a one-hour slot.
    async fn access_days_after(&self, interview: &str, start: &str) -> f64 {
        sqlx::query_scalar(
            "select (extract(epoch from g.ends_at - $2::timestamptz - interval '1 hour')
              / 86400)::float8
            from doxa.interviews i join doxa.application_assignments g on g.id = i.assignment_id
            where i.id = $1::uuid",
        )
        .bind(Uuid::parse_str(interview).unwrap())
        .bind(at(start))
        .fetch_one(&self.api().0.db)
        .await
        .unwrap()
    }
}

pub(super) fn at(time: &str) -> chrono::DateTime<Utc> {
    time.parse().unwrap()
}

fn starts(view: &Value) -> Vec<chrono::DateTime<Utc>> {
    let slots = view["slots"].as_array().unwrap();
    slots
        .iter()
        .map(|s| at(s["starts_at"].as_str().unwrap()))
        .collect()
}

fn start(view: &Value) -> Option<chrono::DateTime<Utc>> {
    view["appointment"]["starts_at"].as_str().map(at)
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn two_candidates_racing_for_one_slot_leave_one_winner() {
    let p = Planning::start().await;
    let (_, weekday, times) = slots();
    let french = p.assessor(&["French"], weekday).await;
    let one = p.candidate("CV-0301").await;
    let two = p.candidate("CV-0302").await;
    let ids = p
        .invited(&["CV-0301", "CV-0302"], "French", french, &times)
        .await;

    let (a, b) = tokio::join!(
        p.choose(one, &ids[0], &times[0]),
        p.choose(two, &ids[1], &times[0])
    );
    let mut codes = [a.0, b.0];
    codes.sort();
    assert_eq!(codes, [200, 409]);
    let ((won, lost), loser, interview) = if a.0 == 200 {
        ((a.1, b.1), two, &ids[1])
    } else {
        ((b.1, a.1), one, &ids[0])
    };
    assert_eq!(start(&won), Some(at(&times[0])));
    // The refusal carries the loser's own interview, with what is still free.
    assert_eq!(lost["id"], json!(interview));
    assert_eq!(start(&lost), None);
    assert_eq!(starts(&lost), [at(&times[1])]);
    let active = "select count(*) from doxa.appointments a
        join doxa.applications p on p.id = a.application_id
        where p.campaign_id = $1 and a.status = 'active'";
    assert_eq!(p.count(active).await, 1);
    let confirmed = "select count(*) from doxa.audit_events
        where campaign_id = $1 and action = 'interview.time_confirmed'";
    assert_eq!(p.count(confirmed).await, 1);

    assert_eq!(p.choose(loser, interview, &times[1]).await.0, 200);
    assert_eq!(p.count(active).await, 2);
    // Repeating the same choice changes nothing.
    assert_eq!(p.choose(loser, interview, &times[1]).await.0, 200);
    assert_eq!(p.count(confirmed).await, 2);
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn one_candidate_cannot_be_in_two_interviews_at_once() {
    let p = Planning::start().await;
    let (_, weekday, times) = slots();
    let french = p.assessor(&["French"], weekday).await;
    let english = p.assessor(&["English"], weekday).await;
    // Two applications of the same person, with two assessors.
    let sarah = p.candidate("CV-0301").await;
    p.link("CV-0302", sarah).await;
    let first = p
        .invited(&["CV-0301"], "French", french, &times[..1])
        .await
        .remove(0);
    let half_past = (at(&times[0]) + Duration::minutes(30)).to_rfc3339();
    let second = p
        .invited(
            &["CV-0302"],
            "English",
            english,
            std::slice::from_ref(&half_past),
        )
        .await
        .remove(0);
    let (a, b) = tokio::join!(
        p.choose(sarah, &first, &times[0]),
        p.choose(sarah, &second, &half_past)
    );
    let mut codes = [a.0, b.0];
    codes.sort();
    assert_eq!(codes, [200, 409]);
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn a_requested_replacement_supersedes_one_appointment_for_everyone() {
    let p = Planning::start().await;
    let (day, weekday, times) = slots();
    let french = p.assessor(&["French"], weekday).await;
    let english = p.assessor(&["English"], weekday).await;
    let sarah = p.candidate("CV-0301").await;
    let other = p.candidate("CV-0302").await;

    // A proposal is invisible, and cannot be answered.
    let apps = [p.id("CV-0301")];
    let (_, proposed) = p
        .propose(
            p.coordinator,
            invitation(&apps, "English", english, &times[1..]),
        )
        .await;
    let english_id = proposed[0]["id"].as_str().unwrap().to_string();
    assert!(p.mine(sarah).await.is_empty());
    assert_eq!(p.choose(sarah, &english_id, &times[1]).await.0, 404);
    assert_eq!(p.ask(sarah, &english_id, REQUEST).await.0, 404);
    assert_eq!(p.confirm(p.coordinator, &[&json!(english_id)]).await.0, 200);
    let french_id = p
        .invited(&["CV-0301"], "French", french, &times[..1])
        .await
        .remove(0);

    // Each skill is separate, with its details and no staff information.
    let mine = p.mine(sarah).await;
    assert_eq!(mine.len(), 2);
    assert_eq!(
        (&mine[0]["skill"], &mine[1]["skill"]),
        (&json!("English"), &json!("French"))
    );
    let mut fields: Vec<&String> = mine[1].as_object().unwrap().keys().collect();
    fields.sort();
    assert_eq!(
        fields,
        [
            "appointment",
            "can_ask",
            "duration_minutes",
            "format",
            "id",
            "location",
            "preparation",
            "request",
            "skill",
            "slots"
        ]
    );
    assert_eq!(mine[1]["duration_minutes"], 60);
    assert_eq!(mine[1]["location"], "https://meet.example.test/room");
    assert_eq!(mine[1]["preparation"], "Bring a renewal example.");
    assert!(p.mine(other).await.is_empty());

    // Only its candidate answers, and only with an offered time.
    assert_eq!(p.choose(other, &french_id, &times[0]).await.0, 404);
    assert_eq!(p.ask(other, &french_id, REQUEST).await.0, 404);
    for user in [p.coordinator, french, p.active.launch.recruiter] {
        assert_eq!(p.choose(user, &french_id, &times[0]).await.0, 403);
        assert_eq!(p.ask(user, &french_id, REQUEST).await.0, 403);
    }
    assert_eq!(p.choose(sarah, &french_id, &times[1]).await.0, 409);
    assert_eq!(p.choose(sarah, &french_id, &times[0]).await.0, 200);
    assert_eq!(p.choose(sarah, &english_id, &times[1]).await.0, 200);
    let kept = p.mine(sarah).await[0].clone();

    // The request stays open for the candidate and the coordinator, any week.
    // The assessor never reads the message.
    for text in ["", "  ", &"x".repeat(501)] {
        assert_eq!(p.ask(sarah, &french_id, text).await.0, 422);
    }
    assert_eq!(p.offer(p.coordinator, &french_id, &times[1..]).await.0, 409);
    assert_eq!(p.ask(sarah, &french_id, REQUEST).await.0, 201);
    let (status, again) = p.ask(sarah, &french_id, "Friday").await;
    assert_eq!(
        (status, &again["request"]["message"]),
        (409, &json!(REQUEST))
    );
    let view = p.schedule("2020-01-01").await;
    assert_eq!(view["counts"]["requests"], 1);
    assert_eq!(view["requests"][0]["message"], REQUEST);
    assert_eq!(
        start(&view["requests"][0]["interview"]),
        Some(at(&times[0]))
    );
    let mine = p.mine(sarah).await;
    assert_eq!(mine[1]["request"]["message"], REQUEST);
    assert_eq!(mine[1]["can_ask"], false);
    assert_eq!(start(&mine[1]), Some(at(&times[0])));
    let (_, theirs) = p
        .call(french, "GET", "/v1/me/interviews", Value::Null)
        .await;
    assert!(!theirs.to_string().contains(REQUEST));

    // The coordinator offers a time that suits both. Sarah's English interview
    // is at 14:00, so that time cannot be offered.
    let later = (at(&times[0]) + Duration::days(2)).to_rfc3339();
    let replacement = [later.clone()];
    for user in [sarah, french, p.active.launch.hr] {
        assert_eq!(p.offer(user, &french_id, &replacement).await.0, 403);
    }
    let past = [(Utc::now() - Duration::hours(1)).to_rfc3339()];
    assert_eq!(p.offer(p.coordinator, &french_id, &past).await.0, 422);
    assert_eq!(p.offer(p.coordinator, &french_id, &[]).await.0, 422);
    assert_eq!(p.offer(p.coordinator, &french_id, &times[1..]).await.0, 409);
    assert_eq!(p.schedule(&day).await["counts"]["requests"], 1);
    let (status, offered) = p.offer(p.coordinator, &french_id, &replacement).await;
    assert_eq!(status, 200);
    // The current time holds until Sarah confirms, and access covers both.
    assert_eq!(start(&offered), Some(at(&times[0])));
    assert_eq!(p.schedule(&day).await["counts"]["requests"], 0);
    assert_eq!(p.access_days_after(&french_id, &later).await, 3.0);
    let mine = p.mine(sarah).await;
    assert_eq!(mine[1]["request"], Value::Null);
    assert_eq!(starts(&mine[1]), [at(&later)]);
    assert_eq!(p.choose(sarah, &french_id, &later).await.0, 200);

    // Everyone sees the same single time. The other skill did not change.
    let mine = p.mine(sarah).await;
    assert_eq!(start(&mine[1]), Some(at(&later)));
    assert_eq!(mine[0], kept);
    assert_eq!(
        start(&p.assigned(french, &french_id).await),
        Some(at(&later))
    );
    let on = at(&later).date_naive().to_string();
    let week = p.schedule(&on).await;
    let row = week["confirmed"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["id"] == json!(french_id))
        .unwrap()
        .clone();
    assert_eq!(start(&row), Some(at(&later)));
    assert_eq!(row["slots"], json!([]));
    assert_eq!(row["past_appointments"][0]["status"], "superseded");
    assert_eq!(row["past_appointments"].as_array().unwrap().len(), 1);
    assert_eq!(p.access_days_after(&french_id, &later).await, 3.0);
    assert_eq!(p.access_days_after(&english_id, &times[1]).await, 3.0);

    // The message is not in the audit log. History cannot be rewritten.
    let leaked = "select count(*) from doxa.audit_events e
        where e.campaign_id = $1 and e::text ilike '%thursday%'";
    assert_eq!(p.count(leaked).await, 0);
    let recorded = "select count(*) from doxa.audit_events
        where campaign_id = $1 and action in ('interview.time_confirmed',
          'interview.time_requested', 'interview.times_offered')";
    assert_eq!(p.count(recorded).await, 5);
    for sql in [
        "update doxa.appointments set status = 'active', ended_event_id = null
            where interview_id = $1 and status = 'superseded'",
        "update doxa.appointments set starts_at = starts_at - interval '1 hour'
            where interview_id = $1 and status = 'active'",
        "delete from doxa.appointments where interview_id = $1",
        "update doxa.appointment_requests set message = 'x' where interview_id = $1",
        "update doxa.interview_slots set withdrawn_at = null where interview_id = $1",
    ] {
        let changed = sqlx::query(sql)
            .bind(Uuid::parse_str(&french_id).unwrap())
            .execute(&p.api().0.db)
            .await;
        assert!(changed.is_err(), "{sql}");
    }
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn the_coordinator_records_a_time_only_for_an_applicant_without_an_account() {
    let p = Planning::start().await;
    let (_, weekday, times) = slots();
    let french = p.assessor(&["French"], weekday).await;
    let sarah = p.candidate("CV-0302").await;
    let ids = p
        .invited(&["CV-0301", "CV-0302"], "French", french, &times)
        .await;

    // CV-0302 has an account, so its time is the candidate's choice.
    assert_eq!(p.record(p.coordinator, &ids[1], &times[0]).await.0, 403);
    for user in [french, sarah, p.active.launch.recruiter] {
        assert_eq!(p.record(user, &ids[0], &times[0]).await.0, 403);
    }
    let other = (at(&times[0]) + Duration::hours(1)).to_rfc3339();
    assert_eq!(p.record(p.coordinator, &ids[0], &other).await.0, 409);

    // Both reach for the same slot: one gets it.
    let (a, b) = tokio::join!(
        p.record(p.coordinator, &ids[0], &times[0]),
        p.choose(sarah, &ids[1], &times[0])
    );
    let mut codes = [a.0, b.0];
    codes.sort();
    assert_eq!(codes, [200, 409]);
    if a.0 == 409 {
        assert_eq!(p.record(p.coordinator, &ids[0], &times[1]).await.0, 200);
    }
    let (set_by, action, actor): (Uuid, String, Uuid) = sqlx::query_as(
        "select a.set_by, e.action, e.actor_id from doxa.appointments a
        join doxa.audit_events e on e.id = a.event_id
        where a.interview_id = $1 and a.status = 'active'",
    )
    .bind(Uuid::parse_str(&ids[0]).unwrap())
    .fetch_one(&p.api().0.db)
    .await
    .unwrap();
    assert_eq!(
        (set_by, action.as_str(), actor),
        (p.coordinator, "interview.time_recorded", p.coordinator)
    );
}
