//! Cited CV search over synthetic applications only. No real CV is read.
use super::{Active, Fixture, digest, json_get, pdf, run};
use crate::{
    app,
    evidence::{
        DIMENSIONS,
        index::{self, Options},
    },
};
use axum::{
    body::{Body, to_bytes},
    http::{Request, header::AUTHORIZATION, header::CONTENT_TYPE},
};
use serde_json::{Value, json};
use sqlx::PgPool;
use std::path::PathBuf;
use tower::ServiceExt;
use uuid::Uuid;

#[path = "benchmark_tests.rs"]
mod benchmark;

async fn post(api: &super::Api, user: Uuid, path: &str, body: Value) -> (u16, Value) {
    let request = Request::post(path)
        .header(AUTHORIZATION, format!("Bearer {user}"))
        .header(CONTENT_TYPE, "application/json")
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

/// A unit vector along one axis, so similarity is 1 on the same axis and 0 elsewhere.
fn axis(n: usize) -> Vec<f32> {
    let mut v = vec![0.0; DIMENSIONS];
    v[n] = 1.0;
    v
}

/// Stores passages as the indexer would, for a document imported by the test.
async fn put(db: &PgPool, document: Uuid, passages: &[(i32, &str, &str, usize)]) {
    sqlx::query(
        "insert into doxa.evidence_documents(document_id, sha256, pipeline, status, passages)
        select id, sha256, 'test/hash-1', 'indexed', $2 from doxa.application_documents where id = $1",
    )
    .bind(document)
    .bind(passages.len() as i32)
    .execute(db)
    .await
    .unwrap();
    for (ordinal, (page, section, text, n)) in passages.iter().enumerate() {
        sqlx::query(
            "insert into doxa.evidence_passages(document_id, ordinal, page, section, entry, content,
              search_text, boxes, page_width, page_height, embedder, embedding)
            values ($1, $2, $3, $4, case when $4 in ('experience', 'training', 'projects') then $2 end,
              $5, $6, '[[60, 100, 300, 112]]', 595, 842, 'hash-1', $7)",
        )
        .bind(document)
        .bind(ordinal as i32)
        .bind(page)
        .bind(section)
        .bind(text)
        .bind(crate::evidence::fold(text))
        .bind(axis(*n))
        .execute(db)
        .await
        .unwrap();
    }
}

async fn cv(db: &PgPool, campaign: Uuid, source: &str) -> (Uuid, Uuid) {
    sqlx::query_as(
        "select p.id, d.id from doxa.applications p
        join doxa.application_documents d on d.application_id = p.id
        where p.campaign_id = $1 and p.source_id = $2 and d.kind = 'cv'",
    )
    .bind(campaign)
    .bind(source)
    .fetch_one(db)
    .await
    .unwrap()
}

fn sources(results: &Value) -> Vec<&str> {
    let mut found: Vec<&str> = results["citations"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["source_id"].as_str().unwrap())
        .collect();
    found.dedup();
    found
}

fn finding<'a>(results: &'a Value, source: &str) -> &'a Value {
    results["findings"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["source_id"] == source)
        .unwrap()
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn search_is_limited_to_readers_counts_exactly_and_qualifies_each_claim() {
    let (a, b) = (Active::start().await, Active::start().await);
    let api = a.api();
    let db = &api.0.db;
    let mut f = Fixture::new(false);
    for (id, opening) in [
        ("CV-0401", "alpha"),
        ("CV-0402", "alpha"),
        ("CV-0403", "alpha"),
        ("CV-0404", "alpha"),
        ("CV-0405", "alpha"),
        ("CV-0499", "beta"),
    ] {
        let bytes = pdf(id, "evidence");
        f.source(id, Some(&bytes), Some(&digest(&bytes)), "readable");
        f.map(&format!("{id},{opening},1"));
    }
    let openings = [
        ("alpha", a.reference.as_str()),
        ("beta", b.reference.as_str()),
    ];
    let report = run(db, &f.options(a.launch.hr, &openings)).await.unwrap();
    assert_eq!(report.created.len(), 6);

    let (app1, doc1) = cv(db, a.campaign, "CV-0401").await;
    let (_, doc2) = cv(db, a.campaign, "CV-0402").await;
    let (app3, doc3) = cv(db, a.campaign, "CV-0403").await;
    let (_, doc4) = cv(db, a.campaign, "CV-0404").await;
    let (app_b, doc_b) = cv(db, b.campaign, "CV-0499").await;
    // Separate contexts, as in the reference CVs: reporting at work, banking in a project.
    put(
        db,
        doc1,
        &[
            (
                1,
                "experience",
                "Built Power BI dashboards for telecom reporting.",
                1,
            ),
            (1, "projects", "E-banking survey during a hackathon.", 2),
        ],
    )
    .await;
    // A listed skill on page 1, banking analysis on page 2.
    put(
        db,
        doc2,
        &[
            (1, "skills", "Python, SQL, Power BI", 3),
            (
                2,
                "experience",
                "Analyse des indicateurs bancaires (banking KPIs).",
                4,
            ),
        ],
    )
    .await;
    // Both in one passage.
    put(
        db,
        doc3,
        &[(1, "experience", "Power BI reports for a banking client.", 5)],
    )
    .await;
    // Training only, and no banking.
    put(
        db,
        doc4,
        &[(1, "training", "Power BI certification course.", 6)],
    )
    .await;
    // Another campaign holds a perfect match the recruiter of A must never see.
    put(
        db,
        doc_b,
        &[(
            1,
            "experience",
            "Power BI for banking, banking, banking.",
            1,
        )],
    )
    .await;
    // CV-0405 is not indexed.

    let path = format!("/v1/campaigns/{}/evidence", a.campaign);
    let question = json!({"question": "Which CVs mention Power BI and banking?"});
    let (status, results) = post(api, a.launch.recruiter, &path, question.clone()).await;
    assert_eq!(status, 200);
    assert_eq!(results["keywords"], json!(["power bi", "banking"]));
    assert_eq!(results["semantic"], false);
    assert_eq!(
        results["scope"],
        json!({"documents": 5, "indexed": 4, "not_indexed": 1, "withheld": 0})
    );
    assert_eq!(
        results["counts"],
        json!([
            {"keyword": "power bi", "also": [], "documents": 4},
            {"keyword": "banking", "also": ["bank", "banque", "bancaire"], "documents": 3}
        ])
    );
    assert_eq!(results["all_keywords"], 3);
    assert!(!sources(&results).contains(&"CV-0499"));
    assert_eq!(finding(&results, "CV-0401")["assessment"], "separate");
    assert_eq!(finding(&results, "CV-0402")["assessment"], "separate");
    assert_eq!(finding(&results, "CV-0403")["assessment"], "together");
    let training = finding(&results, "CV-0404");
    assert_eq!(training["assessment"], "partial");
    assert_eq!(training["missing"], json!(["banking"]));
    assert_eq!(training["found"][0]["sections"], json!(["training"]));
    let skill = &finding(&results, "CV-0402")["found"][0];
    assert_eq!(
        (&skill["sections"], &skill["pages"]),
        (&json!(["skills"]), &json!([1]))
    );
    // Citations keep the page, the section and the highlight boxes.
    let first = &results["citations"][0];
    assert_eq!(first["source_id"], "CV-0403");
    assert_eq!(first["keywords"], json!(["power bi", "banking"]));
    assert_eq!(first["boxes"], json!([[60, 100, 300, 112]]));
    assert_eq!(
        (&first["page"], &first["section"]),
        (&json!(1), &json!("experience"))
    );

    // A question with no supporting evidence counts zero and cites nothing.
    let (_, none) = post(
        api,
        a.launch.recruiter,
        &path,
        json!({"question": "Kubernetes"}),
    )
    .await;
    assert_eq!(
        (&none["all_keywords"], &none["citations"]),
        (&json!(0), &json!([]))
    );

    // Meaning: the vector of CV-0404's passage finds it without any keyword.
    let semantic = json!({"embedder": "hash-1", "vector": axis(6), "min_similarity": 0.5});
    let (_, similar) = post(api, a.launch.recruiter, &path,
        json!({"question": "certified dashboards", "keywords": ["kubernetes"], "semantic": semantic})).await;
    assert_eq!(similar["semantic"], true);
    assert_eq!(sources(&similar), ["CV-0404"]);
    assert_eq!(similar["citations"][0]["semantic"], true);
    assert_eq!(finding(&similar, "CV-0404")["assessment"], "similar");
    // Another embedder's vector is not compared with these passages.
    let other = json!({"embedder": "bge-m3", "vector": axis(6), "min_similarity": 0.5});
    let (_, mismatch) = post(
        api,
        a.launch.recruiter,
        &path,
        json!({"question": "certified dashboards", "keywords": ["kubernetes"], "semantic": other}),
    )
    .await;
    assert_eq!(
        (&mismatch["semantic"], &mismatch["citations"]),
        (&json!(false), &json!([]))
    );
    // Vectors are checked before anything runs.
    let (status, _) = post(api, a.launch.recruiter, &path,
        json!({"question": "x", "semantic": {"embedder": "hash-1", "vector": [1.0], "min_similarity": 0}})).await;
    assert_eq!(status, 400);
    assert_eq!(
        post(api, a.launch.recruiter, &path, json!({"question": " "}))
            .await
            .0,
        400
    );

    // One application only.
    let (_, one) = post(
        api,
        a.launch.recruiter,
        &path,
        json!({"question": "Power BI", "application": app1}),
    )
    .await;
    assert_eq!(
        (sources(&one), &one["scope"]["documents"]),
        (vec!["CV-0401"], &json!(1))
    );
    let (status, _) = post(
        api,
        a.launch.recruiter,
        &path,
        json!({"question": "Power BI", "application": app_b}),
    )
    .await;
    assert_eq!(status, 404);

    // Denials: other campaign's recruiter, roles without CV access, no session.
    assert_eq!(
        post(api, b.launch.recruiter, &path, question.clone())
            .await
            .0,
        404
    );
    let manager = api.account("manager").await;
    assert_eq!(post(api, manager, &path, question.clone()).await.0, 403);
    let candidate = api.account("candidate").await;
    assert_eq!(post(api, candidate, &path, question.clone()).await.0, 403);
    // HR searches every campaign.
    let (status, hr) = post(api, b.launch.hr, &path, question.clone()).await;
    assert_eq!((status, &hr["all_keywords"]), (200, &json!(3)));

    // An assessor sees only the application assigned now, and loses it on revocation.
    let assessor = api.account("assessor").await;
    assert_eq!(post(api, assessor, &path, question.clone()).await.0, 404);
    let assignment: i64 = sqlx::query_scalar(
        "insert into doxa.application_assignments(application_id, account_id, ends_at)
        values ($1, $2, now() + interval '1 hour') returning id",
    )
    .bind(app3)
    .bind(assessor)
    .fetch_one(db)
    .await
    .unwrap();
    let (status, assigned) = post(api, assessor, &path, question.clone()).await;
    assert_eq!(status, 200);
    assert_eq!(
        (sources(&assigned), &assigned["all_keywords"]),
        (vec!["CV-0403"], &json!(1))
    );
    let citation = format!(
        "/v1/evidence/passages/{}",
        assigned["citations"][0]["id"].as_str().unwrap()
    );
    assert_eq!(json_get(api, assessor, &citation).await.0, 200);
    let (status, opened) = json_get(api, a.launch.recruiter, &citation).await;
    assert_eq!(
        (status, &opened["page"], &opened["application_id"]),
        (200, &json!(1), &json!(app3))
    );
    assert_eq!(json_get(api, b.launch.recruiter, &citation).await.0, 404);
    assert_eq!(json_get(api, manager, &citation).await.0, 403);
    sqlx::query("update doxa.application_assignments set revoked_at = now() where id = $1")
        .bind(assignment)
        .execute(db)
        .await
        .unwrap();
    // A saved citation and a repeated search stop working.
    assert_eq!(json_get(api, assessor, &citation).await.0, 404);
    assert_eq!(post(api, assessor, &path, question).await.0, 404);
}

/// What a search must leave untouched.
async fn decisions(db: &PgPool, campaign: Uuid) -> (Vec<(Uuid, String, i32)>, i64) {
    let applications = sqlx::query_as(
        "select id, status, screening_version from doxa.applications
        where campaign_id = $1 order by id",
    )
    .bind(campaign)
    .fetch_all(db)
    .await
    .unwrap();
    let events = sqlx::query_scalar("select count(*) from doxa.audit_events")
        .fetch_one(db)
        .await
        .unwrap();
    (applications, events)
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn filters_tell_banking_work_from_training_and_projects_and_decide_nothing() {
    let a = Active::start().await;
    let api = a.api();
    let db = &api.0.db;
    let mut f = Fixture::new(false);
    for id in ["CV-0411", "CV-0412", "CV-0413", "CV-0414"] {
        let bytes = pdf(id, "filters");
        f.source(id, Some(&bytes), Some(&digest(&bytes)), "readable");
        f.map(&format!("{id},alpha,1"));
    }
    run(
        db,
        &f.options(a.launch.hr, &[("alpha", a.reference.as_str())]),
    )
    .await
    .unwrap();
    let mut ids = Vec::new();
    for id in ["CV-0411", "CV-0412", "CV-0413", "CV-0414"] {
        ids.push(cv(db, a.campaign, id).await);
    }
    // Python in the banking job.
    put(
        db,
        ids[0].1,
        &[
            (1, "experience", "Data engineer, Synthetic Bank", 1),
            (2, "experience", "Payment checks in Python", 2),
        ],
    )
    .await;
    // One job across two pages.
    sqlx::query("update doxa.evidence_passages set entry = 0 where document_id = $1")
        .bind(ids[0].1)
        .execute(db)
        .await
        .unwrap();
    // A bank teller who took a Python course and lists the skill.
    put(
        db,
        ids[1].1,
        &[
            (1, "experience", "Teller, Synthetic Bank", 3),
            (1, "training", "Python course", 4),
            (1, "skills", "Python, banking", 5),
        ],
    )
    .await;
    // Python at work, banking in an unrelated project.
    put(
        db,
        ids[2].1,
        &[
            (1, "experience", "Python developer, telecom operator", 6),
            (1, "projects", "Survey of banking habits", 7),
        ],
    )
    .await;
    // The same job in French.
    put(
        db,
        ids[3].1,
        &[(
            1,
            "experience",
            "Scripts Python pour les op\u{e9}rations bancaires",
            8,
        )],
    )
    .await;
    let before = decisions(db, a.campaign).await;
    let path = format!("/v1/campaigns/{}/evidence", a.campaign);
    let recruiter = a.launch.recruiter;
    let found = |results: &Value| -> Vec<(String, String, bool)> {
        let mut list: Vec<_> = results["findings"]
            .as_array()
            .unwrap()
            .iter()
            .map(|f| {
                (
                    f["source_id"].as_str().unwrap().to_string(),
                    f["assessment"].as_str().unwrap().to_string(),
                    f["matches"].as_bool().unwrap(),
                )
            })
            .collect();
        list.sort();
        list
    };
    let row = |id: &str, assessment: &str, matches| (id.into(), assessment.into(), matches);

    for (question, bank) in [
        ("Who has professional Python work in banking?", "banking"),
        (
            "Exp\u{e9}rience professionnelle Python en banque, hors formation",
            "banque",
        ),
    ] {
        let (status, mut query) = post(
            api,
            recruiter,
            &format!("{path}/filters"),
            json!({"question": question}),
        )
        .await;
        assert_eq!(status, 200);
        assert_eq!(
            query,
            json!({"keywords": ["Python", bank], "kinds": ["experience"], "together": true,
                "status": null, "version": null})
        );
        query["question"] = json!(question);
        let (status, results) = post(api, recruiter, &path, query).await;
        assert_eq!(status, 200);
        assert_eq!(
            found(&results),
            [
                row("CV-0411", "together", true),
                row("CV-0412", "partial", false),
                row("CV-0413", "partial", false),
                row("CV-0414", "together", true),
            ]
        );
        assert_eq!(
            (&results["all_keywords"], &results["combined"]),
            (&json!(2), &json!(2))
        );
        let citations = results["citations"].as_array().unwrap();
        assert!(citations.iter().all(|c| c["section"] == "experience"));
        // Both passages of the job are shown, though neither holds both terms.
        let job = citations
            .iter()
            .filter(|c| c["source_id"] == "CV-0411" && c["combined"] == true);
        assert_eq!(job.count(), 2);
        // Where the other evidence is stays visible.
        let teller = finding(&results, "CV-0412");
        assert_eq!(
            teller["found"][0]["sections"],
            json!(["skills", "training"])
        );
    }

    // Without the filters, every CV holds both words somewhere: only some together.
    let both = json!({"question": "x", "keywords": ["python", "banking"]});
    let (_, open) = post(api, recruiter, &path, both.clone()).await;
    assert_eq!(
        (&open["all_keywords"], &open["combined"]),
        (&json!(4), &json!(2))
    );
    assert_eq!(finding(&open, "CV-0412")["assessment"], "separate");
    assert_eq!(finding(&open, "CV-0412")["matches"], true);
    let mut strict = both.clone();
    strict["together"] = json!(true);
    let (_, strict) = post(api, recruiter, &path, strict).await;
    assert_eq!(finding(&strict, "CV-0412")["matches"], false);
    assert_eq!(
        open["counts"][1]["also"],
        json!(["bank", "banque", "bancaire"])
    );
    // Cleared keywords stay cleared.
    let cleared = json!({"question": "Python", "keywords": []});
    let (_, cleared) = post(api, recruiter, &path, cleared).await;
    assert_eq!(
        (&cleared["keywords"], &cleared["citations"]),
        (&json!([]), &json!([]))
    );

    // Stage and version narrow the campaign's CVs before anything is counted.
    for (key, value, documents) in [
        ("status", json!("received"), 4),
        ("status", json!("rejected"), 0),
        ("version", json!(1), 4),
        ("version", json!(2), 0),
    ] {
        let mut query = both.clone();
        query[key] = value;
        let (status, narrowed) = post(api, recruiter, &path, query).await;
        assert_eq!(
            (status, &narrowed["scope"]["documents"]),
            (200, &json!(documents))
        );
        assert_eq!(narrowed["findings"].as_array().unwrap().len(), documents);
    }
    assert_eq!(decisions(db, a.campaign).await, before);

    // Reading a question follows the same access rules as the search.
    let filters = format!("{path}/filters");
    let question = json!({"question": "Python"});
    let manager = api.account("manager").await;
    assert_eq!(post(api, manager, &filters, question.clone()).await.0, 403);
    let other = Active::start().await;
    assert_eq!(
        post(api, other.launch.recruiter, &filters, question)
            .await
            .0,
        404
    );
    assert_eq!(
        post(api, recruiter, &filters, json!({"question": " "}))
            .await
            .0,
        400
    );
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn pgvector_keeps_a_vector_copy_where_the_extension_exists() {
    let api = super::Api::start().await;
    let db = &api.0.db;
    let available: bool = sqlx::query_scalar(
        "select exists (select from pg_available_extensions where name = 'vector')",
    )
    .fetch_one(db)
    .await
    .unwrap();
    if !available {
        eprintln!("skipped: pgvector is not installed in this Postgres");
        return;
    }
    let (column, index): (bool, bool) = sqlx::query_as(
        "select
          exists (select from information_schema.columns where table_schema = 'doxa'
            and table_name = 'evidence_passages' and column_name = 'vector'),
          exists (select from pg_indexes where schemaname = 'doxa'
            and indexname = 'evidence_passages_vector')",
    )
    .fetch_one(db)
    .await
    .unwrap();
    assert!(column && index);
}

/// A small text PDF. MuPDF rebuilds the missing cross-reference table.
fn text_pdf(pages: &[&[(&str, u32)]]) -> Vec<u8> {
    let mut objects = vec![
        "<</Type/Catalog/Pages 2 0 R>>".to_string(),
        String::new(),
        "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>".to_string(),
    ];
    let mut kids = Vec::new();
    for lines in pages {
        let mut stream = String::new();
        let mut y = 790;
        for (text, size) in *lines {
            let text = text
                .replace('\\', "\\\\")
                .replace('(', "\\(")
                .replace(')', "\\)");
            stream += &format!("BT /F1 {size} Tf 60 {y} Td ({text}) Tj ET\n");
            y -= size + 12;
        }
        let content = objects.len() + 1;
        objects.push(format!(
            "<</Length {}>>\nstream\n{stream}endstream",
            stream.len()
        ));
        kids.push(objects.len() + 1);
        objects.push(format!(
            "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R>>>>/Contents {content} 0 R>>"
        ));
    }
    let kids: Vec<String> = kids.iter().map(|k| format!("{k} 0 R")).collect();
    objects[1] = format!(
        "<</Type/Pages/Kids[{}]/Count {}>>",
        kids.join(" "),
        pages.len()
    );
    let mut pdf = String::from("%PDF-1.4\n");
    for (n, object) in objects.iter().enumerate() {
        pdf += &format!("{} 0 obj\n{object}\nendobj\n", n + 1);
    }
    pdf += "trailer\n<</Root 1 0 R>>\n%%EOF\n";
    pdf.into_bytes()
}

/// The AI service's Python, as `uv sync` creates it in CI and locally.
fn python() -> Option<PathBuf> {
    if let Ok(path) = std::env::var("DOXA_TEST_PYTHON") {
        return Some(path.into());
    }
    let venv = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../ai/.venv");
    [venv.join("bin/python"), venv.join("Scripts/python.exe")]
        .into_iter()
        .find(|p| p.exists())
}

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn indexing_redacts_keeps_locations_and_rebuilds_only_what_changed() {
    let Some(python) = python() else {
        eprintln!("skipped: run `uv sync` in services/ai or set DOXA_TEST_PYTHON");
        return;
    };
    let a = Active::start().await;
    let api = a.api();
    let db = &api.0.db;
    let mut f = Fixture::new(false);
    let english = text_pdf(&[
        &[
            ("Avery Synthname", 22),
            ("avery.synthname@example.org", 10),
            ("Work Experience", 14),
            ("Built Power BI dashboards for telecom reporting", 10),
            ("Projects", 14),
            ("E-banking survey during a hackathon", 10),
        ],
        &[("Skills", 14), ("Power BI, SQL", 10)],
    ]);
    let french = text_pdf(&[&[
        ("Camille Fauxnom", 22),
        ("Formation", 14),
        ("Master en finance de marche", 10),
    ]]);
    for (id, bytes) in [("CV-0451", &english), ("CV-0452", &french)] {
        f.source(id, Some(bytes), Some(&digest(bytes)), "readable");
        f.map(&format!("{id},alpha,1"));
    }
    run(
        db,
        &f.options(a.launch.hr, &[("alpha", a.reference.as_str())]),
    )
    .await
    .unwrap();
    let options = Options {
        python,
        ai_dir: PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../ai"),
        embedder: "hash-1".into(),
    };
    // Two runs at once: one indexes the CVs, the other finds them unchanged.
    let (first, again) = tokio::join!(index::run(db, &options), index::run(db, &options));
    let (first, again) = (first.unwrap(), again.unwrap());
    let ours = |r: &index::Report| r.indexed.iter().any(|s| s == "CV-0451");
    assert!(ours(&first) != ours(&again) && again.failed == first.failed);
    let first = if ours(&first) { first } else { again };
    assert_eq!(first.pipeline, "x2.r1/hash-1");
    assert!(first.indexed.contains(&"CV-0451".to_string()));
    assert!(first.indexed.contains(&"CV-0452".to_string()));

    let (_, doc) = cv(db, a.campaign, "CV-0451").await;
    let stored: Vec<(i32, String, String, Value)> = sqlx::query_as(
        "select page, section, content, boxes from doxa.evidence_passages
        where document_id = $1 order by ordinal",
    )
    .bind(doc)
    .fetch_all(db)
    .await
    .unwrap();
    let places: Vec<(i32, &str)> = stored.iter().map(|s| (s.0, s.1.as_str())).collect();
    assert_eq!(places, [(1, "experience"), (1, "projects"), (2, "skills")]);
    for (_, _, content, boxes) in &stored {
        let lower = content.to_lowercase();
        assert!(!lower.contains("avery") && !lower.contains("synthname") && !lower.contains('@'));
        assert_eq!(boxes.as_array().unwrap()[0].as_array().unwrap().len(), 4);
    }

    // Unchanged files and rules are skipped; a pipeline change rebuilds that CV only.
    let second = index::run(db, &options).await.unwrap();
    assert!(!second.indexed.iter().any(|s| s.starts_with("CV-045")));
    sqlx::query(
        "update doxa.evidence_documents set pipeline = 'x0.r0/hash-1' where document_id = $1",
    )
    .bind(doc)
    .execute(db)
    .await
    .unwrap();
    let third = index::run(db, &options).await.unwrap();
    let ours: Vec<&String> = third
        .indexed
        .iter()
        .filter(|s| s.starts_with("CV-045"))
        .collect();
    assert_eq!(ours, ["CV-0451"]);

    // The indexed CV is found through the API, with its separate contexts.
    let path = format!("/v1/campaigns/{}/evidence", a.campaign);
    let (status, results) = post(
        api,
        a.launch.recruiter,
        &path,
        json!({"question": "Which CVs mention Power BI and banking?"}),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(finding(&results, "CV-0451")["assessment"], "separate");
    let semantic: bool = results["semantic"].as_bool().unwrap();
    assert!(!semantic);
}
