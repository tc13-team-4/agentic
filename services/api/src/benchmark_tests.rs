//! Runs the retrieval benchmark of services/ai/benchmark over the real import,
//! extraction, index and search. `DOXA_BENCHMARK_REPORT` names a report file
//! from the repository root and `DOXA_BENCHMARK_EMBEDDER` selects `bge-m3` instead of `hash-1`.
use super::super::{Active, Fixture, digest, run};
use super::python;
use crate::{
    app,
    evidence::index::{self, Options},
};
use std::path::PathBuf;
use tokio::process::Command;

#[tokio::test]
#[ignore = "requires TEST_DATABASE_URL with the migrations applied"]
async fn retrieval_benchmark() {
    let Some(python) = python() else {
        eprintln!("skipped: run `uv sync` in services/ai or set DOXA_TEST_PYTHON");
        return;
    };
    let ai_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../ai");
    let embedder = std::env::var("DOXA_BENCHMARK_EMBEDDER").unwrap_or("hash-1".into());
    let (a, other) = (Active::start().await, Active::start().await);
    let api = a.api();
    let db = &api.0.db;

    let mut f = Fixture::new(false);
    let drawn = f.dir.join("drawn");
    std::fs::create_dir(&drawn).unwrap();
    let status = Command::new(&python)
        .args(["-m", "benchmark.corpus"])
        .arg(&drawn)
        .current_dir(&ai_dir)
        .status()
        .await
        .unwrap();
    assert!(status.success());
    for file in std::fs::read_dir(&drawn).unwrap() {
        let path = file.unwrap().path();
        let id = path.file_stem().unwrap().to_str().unwrap().to_string();
        let bytes = std::fs::read(&path).unwrap();
        f.source(&id, Some(&bytes), Some(&digest(&bytes)), "readable");
        f.map(&format!("{id},alpha,1"));
    }
    let imported = run(
        db,
        &f.options(a.launch.hr, &[("alpha", a.reference.as_str())]),
    )
    .await
    .unwrap();
    let options = Options {
        python: python.clone(),
        ai_dir: ai_dir.clone(),
        embedder: embedder.clone(),
    };
    let indexed = index::run(db, &options).await.unwrap();
    for id in &imported.created {
        assert!(indexed.indexed.contains(id), "{id} was not indexed");
    }

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let service = app(api.0.clone());
    tokio::spawn(async move { axum::serve(listener, service).await.unwrap() });
    let mut benchmark = Command::new(&python);
    benchmark
        .args(["-m", "benchmark.run", "--api", &url])
        .args(["--embedder", &embedder])
        .args(["--campaign", &a.campaign.to_string()])
        .args(["--reader", &a.launch.recruiter.to_string()])
        .args(["--other-recruiter", &other.launch.recruiter.to_string()])
        .args(["--manager", &api.account("manager").await.to_string()])
        .current_dir(&ai_dir);
    if let Ok(report) = std::env::var("DOXA_BENCHMARK_REPORT") {
        benchmark.arg("--report").arg(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("../..")
                .join(report),
        );
    }
    assert!(benchmark.status().await.unwrap().success());
}
