//! The candidate portal reads only the caller's own applications. Synthetic
//! PDFs and accounts only.
use super::*;
use crate::audit::{self, AuditCategory, NewEvent, ProfileAt};

const PRIVATE: &str = "Synthetic private screening note: weak French";

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn a_candidate_sees_only_their_own_applications_and_no_private_review() {
    let (a, b) = (Active::start().await, Active::start().await);
    let api = a.api();
    let (sarah, other) = (
        api.account("candidate").await,
        api.account("candidate").await,
    );
    let mut f = Fixture::new(true);
    let files = [
        pdf("CV-0201", "alpha"),
        pdf("CV-0202", "beta"),
        pdf("CV-0203", "other"),
        pdf("CV-0204", "unlinked"),
    ];
    for (n, file) in files.iter().enumerate() {
        let id = format!("CV-020{}", n + 1);
        f.source(&id, Some(file), Some(&digest(file)), "readable");
    }
    f.map(&format!("CV-0201,alpha,1,{sarah}"));
    f.map(&format!("CV-0202,beta,1,{sarah}"));
    f.map(&format!("CV-0203,alpha,1,{other}"));
    f.map("CV-0204,alpha,1,");
    let openings = [
        ("alpha", a.reference.as_str()),
        ("beta", b.reference.as_str()),
    ];
    let report = run(&api.0.db, &f.options(a.launch.hr, &openings))
        .await
        .unwrap();
    assert_eq!(report.created.len(), 4);

    // Two independent cards, each with its own opening and file.
    let (status, list) = json_get(api, sarah, "/v1/me/applications").await;
    assert_eq!(status, 200);
    let list = list.as_array().unwrap().clone();
    assert_eq!(list.len(), 2);
    let card = |reference: &str| {
        list.iter()
            .find(|c| c["opening"]["reference"] == reference)
            .unwrap()
            .clone()
    };
    let (card_a, card_b) = (card(&a.reference), card(&b.reference));
    assert_eq!(card_a["stage"], "received");
    assert_eq!(card_a["outcome"], Value::Null);
    assert_eq!(card_a["timeline"][0]["state"], "current");
    assert_eq!(card_a["timeline"][1]["state"], "upcoming");
    assert!(card_a["next_step"].as_str().unwrap().len() > 10);
    let doc = |card: &Value| {
        let docs = card["documents"].as_array().unwrap();
        assert_eq!(docs.len(), 1);
        format!(
            "/v1/applications/{}/documents/{}",
            card["id"].as_str().unwrap(),
            docs[0]["id"].as_str().unwrap()
        )
    };
    assert_eq!(card_a["documents"][0]["name"], "CV-0201.pdf");
    assert_eq!(card_b["documents"][0]["name"], "CV-0202.pdf");
    let (status, headers, body) = get(api, sarah, &doc(&card_a)).await;
    assert_eq!((status, &body), (200, &files[0]));
    assert_eq!(headers["cache-control"], "private, no-store");
    assert_eq!(get(api, sarah, &doc(&card_b)).await.2, files[1]);

    // Another candidate's records and an unlinked application: 404, no body.
    let (status, theirs) = json_get(api, other, "/v1/me/applications").await;
    assert_eq!(status, 200);
    assert_eq!(theirs.as_array().unwrap().len(), 1);
    let their_card = &theirs[0];
    let unlinked: Uuid = sqlx::query_scalar(
        "select id from doxa.applications where source_id = 'CV-0204' and campaign_id = $1",
    )
    .bind(a.campaign)
    .fetch_one(&api.0.db)
    .await
    .unwrap();
    for path in [
        format!("/v1/me/applications/{}", their_card["id"].as_str().unwrap()),
        format!("/v1/me/applications/{unlinked}"),
        doc(their_card),
    ] {
        let (status, _, body) = get(api, sarah, &path).await;
        assert_eq!((status, body.is_empty()), (404, true), "{path}");
    }
    let (status, _, body) = get(api, other, &doc(&card_a)).await;
    assert_eq!((status, body.is_empty()), (404, true));
    // Internal roles do not use the candidate portal.
    for user in [a.launch.recruiter, a.launch.hr] {
        assert_eq!(json_get(api, user, "/v1/me/applications").await.0, 403);
    }

    // A later screening event dates the timeline. Its reason, actor and label stay
    // internal, even though the step it dates is visible once the status moves.
    let id = Uuid::parse_str(card_a["id"].as_str().unwrap()).unwrap();
    let mut tx = api.0.db.begin().await.unwrap();
    audit::append(
        &mut tx,
        NewEvent {
            actor: a.launch.recruiter,
            campaign: Some(a.campaign),
            category: AuditCategory::Decision,
            action: "application.deferred",
            resource_type: "application",
            resource_id: id,
            label: "CV-0201 · synthetic internal label",
            revision: None,
            profile: ProfileAt::Version(1),
            reason: Some(PRIVATE),
            source_event: None,
        },
    )
    .await
    .unwrap();
    tx.commit().await.unwrap();
    let path = format!("/v1/me/applications/{id}");
    let (status, _, body) = get(api, sarah, &path).await;
    assert_eq!(status, 200);
    let text = String::from_utf8(body).unwrap();
    for hidden in [
        PRIVATE,
        "synthetic internal label",
        "Synthetic recruiter",
        "CV-0201 ·",
    ] {
        assert!(!text.contains(hidden), "{hidden}");
    }
    let read: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(read["stage"], "received");
    assert_eq!(read["timeline"][1]["at"], Value::Null);
    let keys: Vec<_> = read.as_object().unwrap().keys().cloned().collect();
    assert_eq!(
        keys,
        [
            "documents",
            "id",
            "interviews",
            "next_step",
            "opening",
            "outcome",
            "received_at",
            "stage",
            "timeline"
        ]
    );
    // The other application did not change.
    let (_, again) = json_get(api, sarah, "/v1/me/applications").await;
    let same = again
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["id"] == card_b["id"]);
    assert_eq!(same, Some(&card_b));
}
