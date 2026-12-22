//! Imports synthetic PDFs only. No real CV is read by these tests.
use super::{Api, launch::Launch};
use crate::{
    app,
    applications::import::{Options, Report, run},
};
use axum::{
    body::{Body, to_bytes},
    http::{HeaderMap, Request, header::AUTHORIZATION},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use tower::ServiceExt;
use uuid::Uuid;

#[path = "applications/browse_tests.rs"]
mod browse;
#[path = "evidence_tests.rs"]
mod evidence;
#[path = "applications/screening_tests.rs"]
mod screening;

/// An active campaign with its own recruiter and HR director.
struct Active {
    launch: Launch,
    campaign: Uuid,
    reference: String,
}

impl Active {
    async fn start() -> Self {
        Self::on(Launch::submitted().await).await
    }

    /// Approves and activates a submitted launch.
    async fn on(launch: Launch) -> Self {
        assert_eq!(launch.approve(1).await, 200);
        assert_eq!(launch.activate(1, json!(["Internal"])).await.0, 200);
        let (campaign, reference) =
            sqlx::query_as("select id, reference from doxa.campaigns where request_id = $1")
                .bind(launch.id)
                .fetch_one(&launch.api.0.db)
                .await
                .unwrap();
        Self {
            launch,
            campaign,
            reference,
        }
    }

    fn api(&self) -> &Api {
        &self.launch.api
    }
}

fn pdf(id: &str, variant: &str) -> Vec<u8> {
    format!("%PDF-1.4\n% synthetic test file {id} {variant}\n%%EOF\n").into_bytes()
}

fn digest(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// A private folder holding synthetic PDFs, a manifest and a mapping.
struct Fixture {
    dir: PathBuf,
    sources: Vec<Value>,
    mapping: Vec<String>,
}

impl Fixture {
    fn new(candidates: bool) -> Self {
        let dir = std::env::temp_dir().join(format!("doxa-import-{}", Uuid::new_v4()));
        std::fs::create_dir_all(dir.join("archive/nested")).unwrap();
        let header = if candidates {
            "source_id,opening,profile_version,candidate_id"
        } else {
            "source_id,opening,profile_version"
        };
        Self {
            dir,
            sources: Vec::new(),
            mapping: vec![header.into()],
        }
    }

    /// Writes the file unless `file` is None and lists it in the manifest.
    fn source(&mut self, id: &str, file: Option<&[u8]>, listed: Option<&str>, status: &str) {
        if let Some(bytes) = file {
            std::fs::write(self.dir.join(format!("archive/nested/{id}.pdf")), bytes).unwrap();
        }
        let reason = match status {
            "readable" => "ok",
            "no_text" => "no_extractable_text",
            _ if listed.is_none() => "too_large",
            _ => "invalid_pdf",
        };
        let pages = (status != "unreadable").then_some(1);
        self.sources.push(
            json!({"source_id":id,"sha256":listed,"pages":pages,"status":status,"reason":reason}),
        );
    }

    fn map(&mut self, line: &str) {
        self.mapping.push(line.into());
    }

    fn options(&self, actor: Uuid, openings: &[(&str, &str)]) -> Options {
        let manifest = json!({"schema_version":1,"sources":self.sources});
        std::fs::write(self.dir.join("manifest.json"), manifest.to_string()).unwrap();
        std::fs::write(self.dir.join("mapping.csv"), self.mapping.join("\n")).unwrap();
        Options {
            archive: self.dir.join("archive"),
            manifest: self.dir.join("manifest.json"),
            mapping: self.dir.join("mapping.csv"),
            openings: openings
                .iter()
                .map(|(a, b)| (a.to_string(), b.to_string()))
                .collect(),
            actor,
        }
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

async fn get(api: &Api, user: Uuid, path: &str) -> (u16, HeaderMap, Vec<u8>) {
    let request = Request::get(path)
        .header(AUTHORIZATION, format!("Bearer {user}"))
        .body(Body::empty())
        .unwrap();
    let response = app(api.0.clone()).oneshot(request).await.unwrap();
    let status = response.status().as_u16();
    let headers = response.headers().clone();
    let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
    (status, headers, bytes.to_vec())
}

async fn json_get(api: &Api, user: Uuid, path: &str) -> (u16, Value) {
    let (status, _, body) = get(api, user, path).await;
    (status, serde_json::from_slice(&body).unwrap_or(Value::Null))
}

async fn count(api: &Api, sql: &str, campaign: Uuid) -> i64 {
    sqlx::query_scalar(sql)
        .bind(campaign)
        .fetch_one(&api.0.db)
        .await
        .unwrap()
}

#[path = "applications/inquiry_tests.rs"]
mod inquiry;
#[path = "interviews_tests.rs"]
mod interviews;

fn ids(list: &[String]) -> Vec<&str> {
    list.iter().map(String::as_str).collect()
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn a_repeated_import_creates_nothing_twice_and_reports_every_problem() {
    let (a, b) = (Active::start().await, Active::start().await);
    let api = a.api();
    let mut f = Fixture::new(false);
    let one = pdf("CV-0001", "v1");
    let (two, three, nine) = (pdf("CV-0002", ""), pdf("CV-0003", ""), pdf("CV-0009", ""));
    f.source("CV-0001", Some(&one), Some(&digest(&one)), "readable");
    f.source("CV-0002", Some(&two), Some(&digest(&two)), "no_text");
    f.source("CV-0003", Some(&three), Some(&digest(&three)), "unreadable");
    f.source("CV-0004", None, None, "unreadable");
    f.source("CV-0005", None, Some(&digest(b"gone")), "readable");
    f.source(
        "CV-0006",
        Some(&pdf("CV-0006", "")),
        Some(&digest(b"other")),
        "readable",
    );
    f.source(
        "CV-0007",
        Some(&pdf("CV-0007", "")),
        Some(&digest(b"x")),
        "readable",
    );
    f.source("CV-0009", Some(&nine), Some(&digest(&nine)), "readable");
    for id in ["0001", "0002", "0003", "0004", "0005", "0006", "0008"] {
        f.map(&format!("CV-{id},alpha,1"));
    }
    f.map("CV-0009,beta,1");
    let openings = [
        ("alpha", a.reference.as_str()),
        ("beta", b.reference.as_str()),
    ];
    let options = f.options(a.launch.hr, &openings);

    let first = run(&api.0.db, &options).await.unwrap();
    let Report {
        created,
        unchanged,
        incomplete,
        missing_files,
        checksum_mismatches,
        unmapped,
        not_in_manifest,
        changed,
    } = &first;
    let created_ids = [
        "CV-0001", "CV-0002", "CV-0003", "CV-0004", "CV-0005", "CV-0009",
    ];
    assert_eq!(ids(created), created_ids);
    assert!(unchanged.is_empty() && changed.is_empty());
    assert_eq!(
        ids(incomplete),
        ["CV-0002", "CV-0003", "CV-0004", "CV-0005"]
    );
    assert_eq!(ids(missing_files), ["CV-0005"]);
    assert_eq!(ids(checksum_mismatches), ["CV-0006"]);
    assert_eq!(ids(unmapped), ["CV-0007"]);
    assert_eq!(ids(not_in_manifest), ["CV-0008"]);
    assert!(first.problems());
    let summary = first.summary();
    assert_eq!(summary["counts"]["created"], 6);

    let second = run(&api.0.db, &options).await.unwrap();
    assert!(second.created.is_empty() && second.changed.is_empty());
    assert_eq!(
        ids(&second.unchanged),
        ["CV-0001", "CV-0002", "CV-0003", "CV-0004", "CV-0009"]
    );
    assert_eq!(ids(&second.missing_files), ["CV-0005"]);
    let apps = "select count(*) from doxa.applications where campaign_id = $1";
    assert_eq!(count(api, apps, a.campaign).await, 5);
    assert_eq!(count(api, apps, b.campaign).await, 1);
    let imported = "select count(*) from doxa.audit_events
        where campaign_id = $1 and action = 'application.imported' and reason is null";
    assert_eq!(count(api, imported, a.campaign).await, 5);

    // The recruiter sees each application's version and incomplete documents.
    let path = format!("/v1/campaigns/{}/applications", a.campaign);
    let (status, view) = json_get(api, a.launch.recruiter, &path).await;
    assert_eq!(status, 200);
    assert_eq!(
        (
            &view["campaign"]["applications"],
            &view["campaign"]["incomplete"]
        ),
        (&json!(5), &json!(4))
    );
    let rows = view["applications"].as_array().unwrap();
    let row = |id: &str| rows.iter().find(|r| r["source_id"] == id).unwrap();
    assert_eq!(row("CV-0001")["incomplete"], false);
    assert_eq!(row("CV-0001")["profile_version"], 1);
    assert_eq!(row("CV-0001")["status"], "received");
    let doc = |id: &str| row(id)["documents"][0].clone();
    assert_eq!(doc("CV-0002")["extraction"], "no_text");
    assert_eq!(
        (&doc("CV-0005")["extraction"], &doc("CV-0005")["available"]),
        (&json!("missing"), &json!(false))
    );
    assert_eq!(
        (&doc("CV-0004")["reason"], &doc("CV-0004")["available"]),
        (&json!("too_large"), &json!(false))
    );
    assert_eq!(
        (&doc("CV-0003")["extraction"], &doc("CV-0003")["available"]),
        (&json!("unreadable"), &json!(true))
    );

    // A changed file is reported and never replaces the stored one.
    let edited = pdf("CV-0001", "v2");
    f.sources[0]["sha256"] = json!(digest(&edited));
    std::fs::write(f.dir.join("archive/nested/CV-0001.pdf"), &edited).unwrap();
    let third = run(&api.0.db, &f.options(a.launch.hr, &openings))
        .await
        .unwrap();
    assert_eq!(ids(&third.changed), ["CV-0001"]);
    assert!(third.created.is_empty());
    let first_id = row("CV-0001")["id"].as_str().unwrap().to_string();
    let doc_path = format!(
        "/v1/applications/{first_id}/documents/{}",
        doc("CV-0001")["id"].as_str().unwrap()
    );
    let (status, _, body) = get(api, a.launch.recruiter, &doc_path).await;
    assert_eq!((status, body), (200, one));

    // Invalid configuration stops the import before anything is written.
    // Database tests run one at a time.
    let total = "select count(*) from doxa.applications where $1::uuid is not null";
    let all = || async { count(api, total, a.campaign).await };
    let before = all().await;
    let mut g = Fixture::new(false);
    let ten = pdf("CV-0010", "");
    g.source("CV-0010", Some(&ten), Some(&digest(&ten)), "readable");
    g.map("CV-0010,alpha,1");
    g.map("CV-0011,beta,1");
    let hr = a.launch.hr;
    let err = |r: Result<Report, String>| r.unwrap_err();
    // An opening without configuration, or without an active campaign.
    assert!(err(run(&api.0.db, &g.options(hr, &[("alpha", &a.reference)])).await).contains("beta"));
    let waiting = Launch::submitted().await;
    assert_eq!(waiting.approve(1).await, 200);
    let message = err(run(
        &api.0.db,
        &g.options(hr, &[("alpha", &a.reference), ("beta", "NONE-0000")]),
    )
    .await);
    assert!(message.contains("no active campaign"), "{message}");
    // The other campaign's recruiter cannot import into it.
    let message = err(run(&api.0.db, &g.options(b.launch.recruiter, &openings)).await);
    assert!(message.contains(&a.reference), "{message}");
    // A version that the campaign never used.
    let mut h = Fixture::new(false);
    h.source("CV-0010", Some(&ten), Some(&digest(&ten)), "readable");
    h.map("CV-0010,alpha,2");
    assert!(err(run(&api.0.db, &h.options(hr, &openings)).await).contains("version 2"));
    h.map("CV-0010,beta,1");
    assert!(err(run(&api.0.db, &h.options(hr, &openings)).await).contains("more than once"));
    let mut i = Fixture::new(false);
    i.map("CV-0010,Alpha,1");
    assert!(err(run(&api.0.db, &i.options(hr, &openings)).await).contains("line 2"));
    // The manager account is not allowed to import.
    let manager = api.account("manager").await;
    assert!(err(run(&api.0.db, &g.options(manager, &openings)).await).contains("actor"));
    assert_eq!(all().await, before);
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn documents_open_only_for_their_campaign_readers_and_active_assignments() {
    let (a, b) = (Active::start().await, Active::start().await);
    let api = a.api();
    let candidate = api.account("candidate").await;
    let mut f = Fixture::new(true);
    let (cv_a, cv_b) = (pdf("CV-0101", "alpha"), pdf("CV-0102", "beta"));
    f.source("CV-0101", Some(&cv_a), Some(&digest(&cv_a)), "readable");
    f.source("CV-0102", Some(&cv_b), Some(&digest(&cv_b)), "readable");
    f.map(&format!("CV-0101,alpha,1,{candidate}"));
    f.map(&format!("CV-0102,beta,1,{candidate}"));
    let openings = [
        ("alpha", a.reference.as_str()),
        ("beta", b.reference.as_str()),
    ];
    let report = run(&api.0.db, &f.options(a.launch.hr, &openings))
        .await
        .unwrap();
    assert_eq!(report.created.len(), 2);
    assert!(!report.problems());

    let view = |campaign: Uuid| format!("/v1/campaigns/{campaign}/applications");
    let (status, list) = json_get(api, a.launch.recruiter, "/v1/campaigns").await;
    assert_eq!(status, 200);
    let listed: Vec<_> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["id"].clone())
        .collect();
    assert!(listed.contains(&json!(a.campaign)) && !listed.contains(&json!(b.campaign)));
    assert_eq!(
        json_get(api, a.launch.recruiter, &view(b.campaign)).await.0,
        404
    );

    let link = |active: &Active, recruiter| {
        let active_campaign = active.campaign;
        async move {
            let (status, data) = json_get(api, recruiter, &view(active_campaign)).await;
            assert_eq!(status, 200);
            let row = &data["applications"][0];
            assert_eq!(row["candidate"], "Synthetic candidate");
            (
                row["id"].as_str().unwrap().to_string(),
                row["documents"][0]["id"].as_str().unwrap().to_string(),
            )
        }
    };
    let (app_a, doc_a) = link(&a, a.launch.recruiter).await;
    let (app_b, doc_b) = link(&b, b.launch.recruiter).await;
    assert_ne!(app_a, app_b);
    let url = |app: &str, doc: &str| format!("/v1/applications/{app}/documents/{doc}");

    // Each application of the same candidate keeps its own file.
    let (status, headers, body) = get(api, a.launch.recruiter, &url(&app_a, &doc_a)).await;
    assert_eq!((status, &body), (200, &cv_a));
    assert_eq!(headers["cache-control"], "private, no-store");
    assert_eq!(headers["content-type"], "application/pdf");
    assert_eq!(
        (get(api, b.launch.recruiter, &url(&app_b, &doc_b)).await.2),
        cv_b
    );
    // Another campaign, a mixed link, another role: no content.
    for (user, path, expected) in [
        (a.launch.recruiter, url(&app_b, &doc_b), 404),
        (a.launch.recruiter, url(&app_a, &doc_b), 404),
        (b.launch.recruiter, url(&app_a, &doc_a), 404),
        // A manager without a question addressed to them gets nothing either.
        (api.account("manager").await, url(&app_a, &doc_a), 404),
        // Another candidate gets nothing either.
        (api.account("candidate").await, url(&app_a, &doc_a), 404),
        (api.account("coordinator").await, url(&app_a, &doc_a), 403),
    ] {
        let (status, _, body) = get(api, user, &path).await;
        assert_eq!((status, body.is_empty()), (expected, true), "{path}");
    }
    assert_eq!(get(api, b.launch.hr, &url(&app_a, &doc_a)).await.2, cv_a);

    // An assessor reads only during an active assignment to that application.
    let assessor = api.account("assessor").await;
    let saved = url(&app_a, &doc_a);
    assert_eq!(get(api, assessor, &saved).await.0, 404);
    let id: i64 = sqlx::query_scalar(
        "insert into doxa.application_assignments(application_id, account_id, starts_at, ends_at)
        values ($1, $2, now() - interval '2 hours', now() + interval '1 hour') returning id",
    )
    .bind(Uuid::parse_str(&app_a).unwrap())
    .bind(assessor)
    .fetch_one(&api.0.db)
    .await
    .unwrap();
    assert_eq!(get(api, assessor, &saved).await.2, cv_a);
    assert_eq!(get(api, assessor, &url(&app_b, &doc_b)).await.0, 404);
    // The same saved link stops working once the assignment expires or is revoked.
    sqlx::query("update doxa.application_assignments set ends_at = now() - interval '1 minute' where id = $1")
        .bind(id)
        .execute(&api.0.db)
        .await
        .unwrap();
    let (status, _, body) = get(api, assessor, &saved).await;
    assert_eq!((status, body.is_empty()), (404, true));
    sqlx::query("update doxa.application_assignments set ends_at = now() + interval '1 hour', revoked_at = now() where id = $1")
        .bind(id)
        .execute(&api.0.db)
        .await
        .unwrap();
    assert_eq!(get(api, assessor, &saved).await.0, 404);

    // Each successful opening is recorded without content, denials record nothing.
    let opened: Vec<(Uuid, String, Option<String>)> = sqlx::query_as(
        "select actor_id, resource_label, reason from doxa.audit_events
        where campaign_id = $1 and action = 'application_document.opened' and category = 'access'
        order by id",
    )
    .bind(a.campaign)
    .fetch_all(&api.0.db)
    .await
    .unwrap();
    let actors: Vec<_> = opened.iter().map(|e| e.0).collect();
    assert_eq!(actors, [a.launch.recruiter, b.launch.hr, assessor]);
    assert!(
        opened
            .iter()
            .all(|e| e.1 == "CV-0101 · CV opened" && e.2.is_none())
    );
}

#[path = "candidate_tests.rs"]
mod candidate;

#[path = "closure_tests.rs"]
mod closure;
