//! Browsing one campaign's synthetic applications.
use super::{Active, Fixture, digest, json_get, pdf, run};
use serde_json::{Value, json};
use uuid::Uuid;

fn sources(page: &Value) -> Vec<String> {
    page["applications"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["source_id"].as_str().unwrap().to_string())
        .collect()
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn recruiters_search_filter_sort_and_page_through_their_campaign_only() {
    let (a, b) = (Active::start().await, Active::start().await);
    let api = a.api();
    let l = &a.launch;
    // The campaign moves to profile version 2 after its first applications.
    assert_eq!(l.revise(l.recruiter, 1).await, 200);
    let mut edited = super::super::posting();
    edited["channels"] = json!([{"channel":"Job boards","reason":"Wider reach"}]);
    assert_eq!(l.write_posting(1, edited).await, 200);
    assert_eq!(l.approve(2).await, 200);
    assert_eq!(l.activate(2, json!(["Job boards"])).await.0, 200);

    // An empty campaign shows its filters with nothing in them.
    let base = format!("/v1/campaigns/{}/applications/page", a.campaign);
    let (status, empty) = json_get(api, l.recruiter, &base).await;
    assert_eq!(status, 200);
    assert_eq!(
        (&empty["total"], &empty["page"], &empty["stages"]),
        (&json!(0), &json!(1), &json!([]))
    );
    assert_eq!(empty["applications"], json!([]));

    let mut f = Fixture::new(false);
    for n in 201..=230 {
        let id = format!("CV-0{n}");
        let bytes = pdf(&id, "");
        match n {
            205 => f.source(&id, Some(&bytes), Some(&digest(&bytes)), "no_text"),
            207 => f.source(&id, None, Some(&digest(&bytes)), "readable"),
            _ => f.source(&id, Some(&bytes), Some(&digest(&bytes)), "readable"),
        }
        let version = if n > 220 { 2 } else { 1 };
        f.map(&format!("{id},alpha,{version}"));
    }
    let other = pdf("CV-0299", "");
    f.source("CV-0299", Some(&other), Some(&digest(&other)), "readable");
    f.map("CV-0299,beta,1");
    let openings = [
        ("alpha", a.reference.as_str()),
        ("beta", b.reference.as_str()),
    ];
    let report = run(&api.0.db, &f.options(l.hr, &openings)).await.unwrap();
    assert_eq!(report.created.len(), 31);

    let get = |query: String| {
        let path = format!("{base}?{query}");
        async move { json_get(api, l.recruiter, &path).await }
    };
    let ok = |query: &str| {
        let query = query.to_string();
        async move {
            let (status, page) = get(query.clone()).await;
            assert_eq!(status, 200, "{query}");
            page
        }
    };

    // Pages of 25 by default, a page past the end returns the last one.
    let first = ok("").await;
    assert_eq!((&first["total"], &first["size"]), (&json!(30), &json!(25)));
    assert_eq!(sources(&first).len(), 25);
    assert_eq!(sources(&first)[0], "CV-0201");
    assert_eq!(
        first["versions"],
        json!([{"version":1,"count":20},{"version":2,"count":10}])
    );
    assert_eq!(first["stages"], json!([{"status":"received","count":30}]));
    assert_eq!(sources(&ok("page=2").await).len(), 5);
    let past = ok("page=9&size=10").await;
    assert_eq!(past["page"], 3);
    assert_eq!(sources(&past)[0], "CV-0221");

    // Filters, search on IDs and document names only, sorting.
    let v2 = ok("version=2").await;
    assert_eq!(v2["total"], 10);
    assert!(sources(&v2).iter().all(|s| s.as_str() > "CV-0220"));
    assert_eq!(ok("status=received").await["total"], 30);
    assert_eq!(ok("status=shortlisted").await["total"], 0);
    assert_eq!(
        sources(&ok("incomplete=true").await),
        ["CV-0205", "CV-0207"]
    );
    let incomplete = ok("q=cv-0205").await;
    assert_eq!(incomplete["applications"][0]["incomplete"], true);
    assert_eq!(
        incomplete["applications"][0]["documents"][0]["extraction"],
        "no_text"
    );
    assert_eq!(ok("q=cv-021").await["total"], 10);
    assert_eq!(ok("q=CV-0213.pdf").await["total"], 1);
    assert_eq!(ok("q=%25").await["total"], 0);
    assert_eq!(ok("q=CV-0299").await["total"], 0);
    assert_eq!(ok("q=cv-022&version=1").await["total"], 1);
    let desc = ok("sort=source&order=desc&size=3").await;
    assert_eq!(sources(&desc), ["CV-0230", "CV-0229", "CV-0228"]);
    let by_version = ok("sort=version&order=desc&size=1").await;
    assert_eq!(sources(&by_version), ["CV-0221"]);

    // A selection keeps its place and neighbours, even off the current page.
    let id_of = |page: &Value, source: &str| {
        page["applications"]
            .as_array()
            .unwrap()
            .iter()
            .find(|a| a["source_id"] == source)
            .unwrap()["id"]
            .as_str()
            .unwrap()
            .to_string()
    };
    let all = ok("size=100").await;
    let (s25, s26, s27) = (
        id_of(&all, "CV-0225"),
        id_of(&all, "CV-0226"),
        id_of(&all, "CV-0227"),
    );
    let picked = ok(&format!("selected={s26}")).await;
    assert_eq!(sources(&picked).len(), 25);
    let selected = &picked["selected"];
    assert_eq!(selected["application"]["source_id"], "CV-0226");
    assert_eq!(
        (
            &selected["position"],
            &selected["previous"],
            &selected["next"]
        ),
        (&json!(26), &json!(s25), &json!(s27))
    );
    let first_one = id_of(&all, "CV-0201");
    let edge = ok(&format!("selected={first_one}")).await;
    assert_eq!(
        (&edge["selected"]["previous"], &edge["selected"]["next"]),
        (&Value::Null, &json!(id_of(&all, "CV-0202")))
    );
    // Under a filter that excludes it, or from another campaign, nothing is selected.
    assert_eq!(
        ok(&format!("selected={s26}&version=1")).await["selected"],
        Value::Null
    );
    let (_, theirs) = json_get(
        api,
        b.launch.recruiter,
        &format!("/v1/campaigns/{}/applications/page", b.campaign),
    )
    .await;
    let foreign = theirs["applications"][0]["id"].as_str().unwrap();
    let mixed = ok(&format!("selected={foreign}")).await;
    assert_eq!(mixed["selected"], Value::Null);
    assert!(!sources(&mixed).contains(&"CV-0299".to_string()));

    // Bounded input and access.
    for query in ["size=101", "size=0", "page=0", "sort=text", "status=Bad"] {
        assert_eq!(get(query.into()).await.0, 400, "{query}");
    }
    assert_eq!(get(format!("q={}", "a".repeat(65))).await.0, 400);
    let foreign_page = format!("/v1/campaigns/{}/applications/page", b.campaign);
    assert_eq!(json_get(api, l.recruiter, &foreign_page).await.0, 404);
    let random = format!("/v1/campaigns/{}/applications/page", Uuid::new_v4());
    assert_eq!(json_get(api, l.recruiter, &random).await.0, 404);
    let manager = api.account("manager").await;
    assert_eq!(json_get(api, manager, &base).await.0, 403);
    assert_eq!(json_get(api, b.launch.hr, &base).await.1["total"], 30);
}
