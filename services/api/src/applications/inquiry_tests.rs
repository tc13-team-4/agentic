//! Second opinions on synthetic applications. No real CV is read.
use super::*;

async fn post(api: &Api, user: Uuid, path: &str, body: Value) -> (u16, Value) {
    let request = Request::post(path)
        .header(AUTHORIZATION, format!("Bearer {user}"))
        .header("content-type", "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let response = app(api.0.clone()).oneshot(request).await.unwrap();
    let status = response.status().as_u16();
    let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn manager_of(active: &Active) -> Uuid {
    sqlx::query_scalar("select manager_id from doxa.staffing_requests where id = $1")
        .bind(active.launch.id)
        .fetch_one(&active.api().0.db)
        .await
        .unwrap()
}

async fn inquiries(api: &Api, campaign: Uuid) -> i64 {
    let sql = "select count(*) from doxa.application_inquiries q
        join doxa.applications p on p.id = q.application_id where p.campaign_id = $1";
    count(api, sql, campaign).await
}

/// The ids of the inquiry items in the caller's inbox.
async fn inbox(api: &Api, user: Uuid) -> Vec<Value> {
    let (status, data) = json_get(api, user, "/v1/inbox").await;
    assert_eq!(status, 200);
    data["items"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|item| item["action"] == "inquiry")
        .map(|item| item["inquiry"].clone())
        .collect()
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn the_manager_answers_about_one_application_and_sees_nothing_else() {
    let (a, b) = (Active::start().await, Active::start().await);
    let api = a.api();
    let (manager, other_manager) = (manager_of(&a).await, manager_of(&b).await);
    let (recruiter, other_recruiter) = (a.launch.recruiter, b.launch.recruiter);
    let mut f = Fixture::new(false);
    let files = [
        ("CV-0201", pdf("CV-0201", "asked")),
        ("CV-0202", pdf("CV-0202", "unrelated")),
        ("CV-0203", pdf("CV-0203", "other campaign")),
    ];
    for (id, bytes) in &files {
        f.source(id, Some(bytes), Some(&digest(bytes)), "readable");
    }
    f.map("CV-0201,alpha,1");
    f.map("CV-0202,alpha,1");
    f.map("CV-0203,beta,1");
    let openings = [
        ("alpha", a.reference.as_str()),
        ("beta", b.reference.as_str()),
    ];
    let report = run(&api.0.db, &f.options(a.launch.hr, &openings))
        .await
        .unwrap();
    assert_eq!(report.created.len(), 3);
    let rows = |active: &Active, user| {
        let campaign = active.campaign;
        async move {
            let path = format!("/v1/campaigns/{campaign}/applications");
            let (status, view) = json_get(api, user, &path).await;
            assert_eq!(status, 200);
            view["applications"]
                .as_array()
                .unwrap()
                .iter()
                .map(|row| {
                    let id = |v: &Value| v.as_str().unwrap().to_string();
                    (id(&row["id"]), id(&row["documents"][0]["id"]))
                })
                .collect::<Vec<_>>()
        }
    };
    let ours = rows(&a, recruiter).await;
    let (asked, unrelated) = (ours[0].clone(), ours[1].clone());
    let elsewhere = rows(&b, other_recruiter).await[0].clone();
    let doc = |(app, doc): &(String, String)| format!("/v1/applications/{app}/documents/{doc}");
    let ask = |app: &str| format!("/v1/applications/{app}/inquiries");
    let question = json!({"question": "  Does the sales record match our need?  "});

    // Only the campaign's recruiter asks, with a question, about its own application.
    for (user, path, body, expected) in [
        (a.launch.hr, ask(&asked.0), &question, 403),
        (manager, ask(&asked.0), &question, 403),
        (other_recruiter, ask(&asked.0), &question, 404),
        (recruiter, ask(&elsewhere.0), &question, 404),
        (recruiter, ask(&Uuid::new_v4().to_string()), &question, 404),
        (recruiter, ask(&asked.0), &json!({"question": " \n "}), 400),
    ] {
        assert_eq!(
            post(api, user, &path, body.clone()).await.0,
            expected,
            "{path}"
        );
    }
    assert_eq!(inquiries(api, a.campaign).await, 0);
    // Without a question the manager has no access at all.
    let (status, _, body) = get(api, manager, &doc(&asked)).await;
    assert_eq!((status, body.is_empty()), (404, true));
    assert!(inbox(api, manager).await.is_empty());

    let (status, sent) = post(api, recruiter, &ask(&asked.0), question.clone()).await;
    assert_eq!(status, 201);
    assert_eq!(sent["question"], "Does the sales record match our need?");
    assert_eq!(sent["manager"], "Synthetic manager");
    assert!(sent["reply"].is_null());
    let id = sent["id"].as_str().unwrap().to_string();
    // One open question per application.
    let again = json!({"question": "Any update?"});
    assert_eq!(post(api, recruiter, &ask(&asked.0), again).await.0, 409);
    assert_eq!(inquiries(api, a.campaign).await, 1);

    // The task reaches only the manager of the request.
    assert_eq!(inbox(api, manager).await, [json!(id)]);
    assert!(inbox(api, other_manager).await.is_empty());
    assert!(inbox(api, recruiter).await.is_empty());

    // The manager opens this application and its documents, nothing else.
    let thread = format!("/v1/inquiries/{id}");
    let (status, context) = json_get(api, manager, &thread).await;
    assert_eq!(status, 200);
    assert_eq!(context["application"]["id"], json!(asked.0));
    assert_eq!(context["application"]["documents"][0]["id"], json!(asked.1));
    assert_eq!(context["can_reply"], true);
    let text = context.to_string();
    assert!(!text.contains(&unrelated.0) && !text.contains("CV-0202"));
    assert_eq!(get(api, manager, &doc(&asked)).await.2, files[0].1);
    for path in [
        doc(&unrelated),
        doc(&elsewhere),
        format!("/v1/applications/{}/documents/{}", asked.0, unrelated.1),
    ] {
        let (status, _, body) = get(api, manager, &path).await;
        assert_eq!((status, body.is_empty()), (404, true), "{path}");
    }
    let pool = format!("/v1/campaigns/{}/applications", a.campaign);
    assert_eq!(get(api, manager, &pool).await.0, 403);
    assert_eq!(
        get(
            api,
            manager,
            &format!("/v1/campaigns/{}/inquiries", a.campaign)
        )
        .await
        .0,
        403
    );

    // Another manager or recruiter reaches neither the question nor the file.
    let reply = |text: &str| json!({ "reply": text });
    let answer = format!("{thread}/reply");
    for user in [other_manager, other_recruiter] {
        let (status, _, body) = get(api, user, &thread).await;
        assert_eq!((status, body.is_empty()), (404, true));
        assert_eq!(get(api, user, &doc(&asked)).await.0, 404);
    }
    assert_eq!(post(api, other_manager, &answer, reply("Yes")).await.0, 404);
    assert_eq!(post(api, recruiter, &answer, reply("Yes")).await.0, 403);
    assert_eq!(post(api, manager, &answer, reply("  ")).await.0, 400);

    let (status, answered) = post(api, manager, &answer, reply("Yes, interview them.")).await;
    assert_eq!(status, 200);
    assert_eq!(answered["reply"], "Yes, interview them.");
    assert_eq!(
        post(api, manager, &answer, reply("Changed my mind"))
            .await
            .0,
        409
    );

    // The reply ends the manager's access to the documents, not to the thread.
    let (status, _, body) = get(api, manager, &doc(&asked)).await;
    assert_eq!((status, body.is_empty()), (404, true));
    let (_, context) = json_get(api, manager, &thread).await;
    assert_eq!(context["application"]["documents"], json!([]));
    assert_eq!(context["can_reply"], false);
    assert!(inbox(api, manager).await.is_empty());

    // The recruiter sees the answer on the application. HR reads it too.
    let history = format!("/v1/campaigns/{}/inquiries", a.campaign);
    let (status, seen) = json_get(api, recruiter, &history).await;
    assert_eq!(status, 200);
    assert_eq!(seen["can_ask"], true);
    let first = &seen["inquiries"][0];
    assert_eq!(first["application_id"], json!(asked.0));
    assert_eq!(
        (&first["reply"], &first["asked_by"]),
        (
            &json!("Yes, interview them."),
            &json!("Synthetic recruiter")
        )
    );
    assert!(first["replied_at"].is_string());
    assert_eq!(
        json_get(api, a.launch.hr, &history).await.1["can_ask"],
        false
    );
    assert_eq!(get(api, other_recruiter, &history).await.0, 404);

    // A new question is allowed once answered, and the first one stays as it was.
    let follow_up = json!({"question": "Should the second interview be technical?"});
    assert_eq!(post(api, recruiter, &ask(&asked.0), follow_up).await.0, 201);
    let (_, seen) = json_get(api, recruiter, &history).await;
    let kept: Vec<_> = seen["inquiries"]
        .as_array()
        .unwrap()
        .iter()
        .map(|q| (q["question"].clone(), q["reply"].clone()))
        .collect();
    assert_eq!(
        kept,
        [
            (
                json!("Does the sales record match our need?"),
                json!("Yes, interview them.")
            ),
            (
                json!("Should the second interview be technical?"),
                Value::Null
            ),
        ]
    );
    for change in [
        "update doxa.application_inquiries set question = 'edited'",
        "update doxa.application_inquiries set reply = 'edited' where reply is not null",
        "delete from doxa.application_inquiries",
    ] {
        assert!(
            sqlx::query(change).execute(&api.0.db).await.is_err(),
            "{change}"
        );
    }

    // The audit log keeps both steps, linked, without their text.
    type Event = (i64, String, Uuid, Option<i64>, String, Option<String>);
    let events: Vec<Event> = sqlx::query_as(
        "select id, action, actor_id, source_event_id, resource_label, reason
        from doxa.audit_events where resource_id = $1 and action like 'application.opinion%'
        order by id",
    )
    .bind(Uuid::parse_str(&asked.0).unwrap())
    .fetch_all(&api.0.db)
    .await
    .unwrap();
    let steps: Vec<_> = events.iter().map(|e| (e.1.as_str(), e.2)).collect();
    assert_eq!(
        steps,
        [
            ("application.opinion_requested", recruiter),
            ("application.opinion_given", manager),
            ("application.opinion_requested", recruiter),
        ]
    );
    assert_eq!(events[1].3, Some(events[0].0));
    assert_eq!(events[0].4, "CV-0201 · Manager opinion requested");
    assert!(events.iter().all(|e| e.5.is_none()));
    let opened = "select count(*) from doxa.audit_events where campaign_id = $1
        and action = 'application_document.opened' and actor_role = 'manager'";
    assert_eq!(count(api, opened, a.campaign).await, 1);
}
