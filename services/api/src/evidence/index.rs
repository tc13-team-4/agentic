//! `doxa-api index` builds the evidence index from stored CVs. A Python worker
//! (services/ai/evidence/worker.py) extracts, redacts and embeds each file; this
//! command decides what to rebuild and writes the result. A CV is skipped when
//! its checksum and the worker's pipeline (rules and embedder) are unchanged.
//! The report lists counts and source IDs only.
use super::DIMENSIONS;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::PgPool;
use std::{path::PathBuf, process::Stdio, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
    time::timeout,
};
use uuid::Uuid;

/// BGE-M3 on a laptop CPU can take a while for a long CV.
const PER_FILE: Duration = Duration::from_secs(300);

pub struct Options {
    /// The Python interpreter of the AI service environment.
    pub python: PathBuf,
    /// The services/ai folder.
    pub ai_dir: PathBuf,
    /// `bge-m3` for real runs, `hash-1` for tests.
    pub embedder: String,
}

impl Options {
    pub fn parse(args: impl Iterator<Item = String>) -> Result<Self, String> {
        let (mut python, mut ai_dir, mut embedder) = (None, None, None);
        let mut args = args;
        while let Some(flag) = args.next() {
            let value = args.next().ok_or(format!("{flag} needs a value."))?;
            match flag.as_str() {
                "--python" => python = Some(value.into()),
                "--ai-dir" => ai_dir = Some(value.into()),
                "--embedder" if matches!(value.as_str(), "bge-m3" | "hash-1") => {
                    embedder = Some(value)
                }
                "--embedder" => return Err("--embedder is bge-m3 or hash-1.".into()),
                _ => return Err(format!("Unknown option {flag}.")),
            }
        }
        Ok(Self {
            python: python.ok_or("--python is required.")?,
            ai_dir: ai_dir.unwrap_or_else(|| "services/ai".into()),
            embedder: embedder.unwrap_or_else(|| "bge-m3".into()),
        })
    }
}

#[derive(Debug, Default, Serialize)]
pub struct Report {
    pub pipeline: String,
    /// Indexed or rebuilt by this run.
    pub indexed: Vec<String>,
    /// Same file and pipeline as the last run.
    pub unchanged: usize,
    /// Readable files with no text found by the worker.
    pub no_text: Vec<String>,
    /// The worker or the database failed for these. Run again to retry.
    pub failed: Vec<String>,
    pub passages: usize,
    /// Passages left out because redaction could not be verified.
    pub withheld: usize,
}

#[derive(Deserialize)]
struct Hello {
    pipeline: String,
}

#[derive(Deserialize)]
struct Reply {
    status: String,
    withheld: i32,
    passages: Vec<Passage>,
}

#[derive(Deserialize)]
struct Passage {
    ordinal: i32,
    page: i32,
    section: String,
    entry: Option<i32>,
    content: String,
    search_text: String,
    boxes: Value,
    page_width: f32,
    page_height: f32,
    embedding: Vec<f32>,
}

struct Worker {
    child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
    pipeline: String,
}

impl Worker {
    async fn start(options: &Options) -> Result<Self, String> {
        let failed = "The Python worker did not start. Check --python and --ai-dir.";
        // Its error output could quote a document, so it is discarded.
        // Unix resolves a relative program path from the worker's folder. A bare
        // name such as `python3` is still looked up in PATH.
        let python = if options.python.components().count() > 1 {
            std::path::absolute(&options.python).map_err(|_| failed)?
        } else {
            options.python.clone()
        };
        let mut child = Command::new(python)
            .args(["-m", "evidence.worker", "--embedder", &options.embedder])
            .current_dir(&options.ai_dir)
            .env("HF_HUB_OFFLINE", "1")
            .env("PYTHONIOENCODING", "utf-8")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .map_err(|_| failed.to_string())?;
        let input = child.stdin.take().ok_or(failed)?;
        let mut output = BufReader::new(child.stdout.take().ok_or(failed)?);
        let mut line = String::new();
        // Loading BGE-M3 takes up to a few minutes.
        let hello = timeout(PER_FILE, output.read_line(&mut line)).await;
        let hello: Hello = match hello {
            Ok(Ok(n)) if n > 0 => serde_json::from_str(&line).map_err(|_| failed.to_string())?,
            _ => return Err(failed.into()),
        };
        Ok(Self {
            child,
            input,
            output,
            pipeline: hello.pipeline,
        })
    }

    async fn send(&mut self, pdf: &[u8]) -> Option<Reply> {
        let exchange = async {
            self.input
                .write_all(&(pdf.len() as u64).to_be_bytes())
                .await
                .ok()?;
            self.input.write_all(pdf).await.ok()?;
            self.input.flush().await.ok()?;
            let mut line = String::new();
            (self.output.read_line(&mut line).await.ok()? > 0).then_some(())?;
            serde_json::from_str(&line).ok()
        };
        timeout(PER_FILE, exchange).await.ok().flatten()
    }

    async fn stop(mut self) {
        let _ = self.input.write_all(&0u64.to_be_bytes()).await;
        let _ = self.input.flush().await;
        if timeout(Duration::from_secs(10), self.child.wait())
            .await
            .is_err()
        {
            let _ = self.child.kill().await;
        }
    }
}

#[derive(sqlx::FromRow)]
struct Pending {
    document_id: Uuid,
    sha256: String,
    source_id: Option<String>,
    indexed_sha256: Option<String>,
    pipeline: Option<String>,
}

async fn store(
    db: &PgPool,
    document: &Pending,
    pipeline: &str,
    reply: &Reply,
) -> Result<(), sqlx::Error> {
    let mut tx = db.begin().await?;
    sqlx::query("delete from doxa.evidence_documents where document_id = $1")
        .bind(document.document_id)
        .execute(&mut *tx)
        .await?;
    let status = if reply.status == "indexed" && reply.passages.is_empty() {
        "no_text"
    } else {
        reply.status.as_str()
    };
    sqlx::query(
        "insert into doxa.evidence_documents(document_id, sha256, pipeline, status, passages, withheld)
        values ($1, $2, $3, $4, $5, $6)",
    )
    .bind(document.document_id)
    .bind(&document.sha256)
    .bind(pipeline)
    .bind(status)
    .bind(reply.passages.len() as i32)
    .bind(reply.withheld)
    .execute(&mut *tx)
    .await?;
    let embedder = pipeline.rsplit('/').next().unwrap_or_default();
    for p in &reply.passages {
        if p.embedding.len() != DIMENSIONS {
            return Err(sqlx::Error::Protocol("embedding size".into()));
        }
        sqlx::query(
            "insert into doxa.evidence_passages(document_id, ordinal, page, section, entry, content,
              search_text, boxes, page_width, page_height, embedder, embedding)
            values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
        )
        .bind(document.document_id)
        .bind(p.ordinal)
        .bind(p.page)
        .bind(&p.section)
        .bind(p.entry)
        .bind(&p.content)
        .bind(super::fold(&p.search_text))
        .bind(&p.boxes)
        .bind(p.page_width)
        .bind(p.page_height)
        .bind(embedder)
        .bind(&p.embedding)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await
}

pub async fn run(db: &PgPool, options: &Options) -> Result<Report, String> {
    // Two runs would rebuild the same CVs and collide. The second waits here,
    // then finds them unchanged. The lock ends with this transaction.
    let mut turn = db
        .begin()
        .await
        .map_err(|_| "Cannot reach the database.".to_string())?;
    sqlx::query("select pg_advisory_xact_lock(hashtext('doxa.evidence_index'))")
        .execute(&mut *turn)
        .await
        .map_err(|_| "Cannot reach the database.".to_string())?;
    let mut worker = Worker::start(options).await?;
    let pipeline = worker.pipeline.clone();
    let mut report = Report {
        pipeline: pipeline.clone(),
        ..Report::default()
    };
    let documents: Vec<Pending> = sqlx::query_as(
        "select d.id as document_id, d.sha256, p.source_id, e.sha256 as indexed_sha256, e.pipeline
        from doxa.application_documents d
        join doxa.applications p on p.id = d.application_id
        left join doxa.evidence_documents e on e.document_id = d.id
        where d.kind = 'cv' and d.sha256 is not null and d.extraction = 'readable'
        order by p.source_id, d.id",
    )
    .fetch_all(db)
    .await
    .map_err(|_| "Cannot read the documents.".to_string())?;
    for document in &documents {
        let label = document
            .source_id
            .clone()
            .unwrap_or_else(|| document.document_id.to_string());
        if document.indexed_sha256.as_deref() == Some(&document.sha256)
            && document.pipeline.as_deref() == Some(&pipeline)
        {
            report.unchanged += 1;
            continue;
        }
        let content: Vec<u8> =
            sqlx::query_scalar("select content from doxa.document_files where sha256 = $1")
                .bind(&document.sha256)
                .fetch_one(db)
                .await
                .map_err(|_| "Cannot read a stored file.".to_string())?;
        let Some(reply) = worker.send(&content).await else {
            report.failed.push(label);
            // A crash or a hang: replace the worker and go on.
            worker.stop().await;
            worker = Worker::start(options).await?;
            continue;
        };
        if reply.status == "failed" {
            report.failed.push(label);
            continue;
        }
        match store(db, document, &pipeline, &reply).await {
            Ok(()) if reply.passages.is_empty() => report.no_text.push(label),
            Ok(()) => {
                report.indexed.push(label);
                report.passages += reply.passages.len();
                report.withheld += reply.withheld as usize;
            }
            Err(_) => report.failed.push(label),
        }
    }
    worker.stop().await;
    Ok(report)
}
