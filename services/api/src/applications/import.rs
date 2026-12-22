//! `doxa-api import` files existing applications from the CV archive, its
//! manifest and the demo mapping. See docs/execution/cv-inventory.md.
//!
//! Openings are resolved only through `--opening slug=CAMPAIGN-REFERENCE`. If any
//! mapped opening, version, actor or candidate is not valid, nothing is written.
//! The report lists counts and source IDs only, never file contents or metadata.
use super::Extraction;
use crate::audit::{self, AuditCategory, NewEvent, ProfileAt};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use std::{
    collections::{BTreeMap, HashMap, hash_map::Entry},
    fs::File,
    io::Read,
    path::{Path, PathBuf},
};
use uuid::Uuid;

const MAX_BYTES: u64 = 50 * 1024 * 1024;

pub struct Options {
    pub archive: PathBuf,
    pub manifest: PathBuf,
    pub mapping: PathBuf,
    /// Opening slug and campaign reference.
    pub openings: Vec<(String, String)>,
    /// HR or the recruiter of every campaign involved.
    pub actor: Uuid,
}

impl Options {
    pub fn parse(args: impl Iterator<Item = String>) -> Result<Self, String> {
        let (mut archive, mut manifest, mut mapping, mut actor) = (None, None, None, None);
        let mut openings = Vec::new();
        let mut args = args;
        while let Some(flag) = args.next() {
            let value = args.next().ok_or(format!("{flag} needs a value."))?;
            match flag.as_str() {
                "--archive" => archive = Some(value.into()),
                "--manifest" => manifest = Some(value.into()),
                "--mapping" => mapping = Some(value.into()),
                "--actor" => actor = Some(value.parse().map_err(|_| "--actor is not a UUID.")?),
                "--opening" => {
                    let (slug, reference) = value
                        .split_once('=')
                        .ok_or("--opening takes slug=CAMPAIGN-REFERENCE.")?;
                    openings.push((slug.into(), reference.into()));
                }
                _ => return Err(format!("Unknown option {flag}.")),
            }
        }
        let missing = |name: &str| format!("{name} is required.");
        Ok(Self {
            archive: archive.ok_or(missing("--archive"))?,
            manifest: manifest.ok_or(missing("--manifest"))?,
            mapping: mapping.ok_or(missing("--mapping"))?,
            openings,
            actor: actor.ok_or(missing("--actor"))?,
        })
    }
}

#[derive(Debug, Default, Serialize)]
pub struct Report {
    /// Applications created by this run.
    pub created: Vec<String>,
    /// Already imported with the same file and status.
    pub unchanged: Vec<String>,
    /// Already imported, but the manifest now gives another checksum or status.
    /// The stored file is kept.
    pub changed: Vec<String>,
    /// Imported applications whose CV is missing, unreadable or has no text.
    pub incomplete: Vec<String>,
    /// In the manifest but not in the archive.
    pub missing_files: Vec<String>,
    /// The archive file does not match the manifest checksum. Nothing is stored.
    pub checksum_mismatches: Vec<String>,
    /// In the manifest without a mapping. Nothing is created.
    pub unmapped: Vec<String>,
    /// Mapped, but absent from the manifest. Nothing is created.
    pub not_in_manifest: Vec<String>,
}

impl Report {
    pub fn problems(&self) -> bool {
        !(self.changed.is_empty()
            && self.incomplete.is_empty()
            && self.missing_files.is_empty()
            && self.checksum_mismatches.is_empty()
            && self.unmapped.is_empty()
            && self.not_in_manifest.is_empty())
    }

    /// Counts, then the IDs of every source that needs attention.
    pub fn summary(&self) -> serde_json::Value {
        let attention = serde_json::json!({
            "changed": self.changed,
            "incomplete": self.incomplete,
            "missing_files": self.missing_files,
            "checksum_mismatches": self.checksum_mismatches,
            "unmapped": self.unmapped,
            "not_in_manifest": self.not_in_manifest,
        });
        serde_json::json!({
            "counts": {
                "created": self.created.len(),
                "unchanged": self.unchanged.len(),
                "changed": self.changed.len(),
                "incomplete": self.incomplete.len(),
                "missing_files": self.missing_files.len(),
                "checksum_mismatches": self.checksum_mismatches.len(),
                "unmapped": self.unmapped.len(),
                "not_in_manifest": self.not_in_manifest.len(),
            },
            "attention": attention,
        })
    }
}

#[derive(Deserialize)]
struct Manifest {
    schema_version: u32,
    sources: Vec<Source>,
}

#[derive(Deserialize)]
struct Source {
    source_id: String,
    sha256: Option<String>,
    pages: Option<i32>,
    status: String,
    reason: String,
}

struct Assignment {
    opening: String,
    version: i32,
    candidate: Option<Uuid>,
}

struct Campaign {
    id: Uuid,
    request_id: Uuid,
}

fn source_id(text: &str) -> bool {
    text.len() >= 7 && text.starts_with("CV-") && text[3..].bytes().all(|b| b.is_ascii_digit())
}

fn code(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= 40
        && text.bytes().all(|b| b == b'_' || b.is_ascii_lowercase())
}

fn read_manifest(path: &Path) -> Result<BTreeMap<String, Source>, String> {
    let text = std::fs::read_to_string(path).map_err(|_| "Cannot read the manifest.")?;
    let manifest: Manifest =
        serde_json::from_str(&text).map_err(|_| "The manifest is not valid.")?;
    if manifest.schema_version != 1 {
        return Err("Unsupported manifest version.".into());
    }
    let mut sources = BTreeMap::new();
    for source in manifest.sources {
        let status_ok = matches!(
            source.status.as_str(),
            "readable" | "no_text" | "unreadable"
        );
        let digest_ok = source.sha256.as_deref().is_none_or(|d| {
            d.len() == 64
                && d.bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        });
        let file_ok = source.sha256.is_some() || source.status == "unreadable";
        if !source_id(&source.source_id)
            || !status_ok
            || !digest_ok
            || !file_ok
            || !code(&source.reason)
            || source.pages.is_some_and(|p| p < 1)
        {
            return Err("The manifest has an invalid source.".into());
        }
        let id = source.source_id.clone();
        if sources.insert(id.clone(), source).is_some() {
            return Err(format!("The manifest lists {id} twice."));
        }
    }
    Ok(sources)
}

/// `source_id,opening,profile_version`, with an optional `candidate_id` column
/// for explicit synthetic fixtures. Stops on any invalid or duplicate line.
fn read_mapping(path: &Path) -> Result<BTreeMap<String, Assignment>, String> {
    let text = std::fs::read_to_string(path).map_err(|_| "Cannot read the mapping.")?;
    let mut lines = text.lines();
    let header = lines
        .next()
        .unwrap_or_default()
        .trim_start_matches('\u{feff}');
    let with_candidate = match header {
        "source_id,opening,profile_version" => false,
        "source_id,opening,profile_version,candidate_id" => true,
        _ => return Err("The mapping header is not valid.".into()),
    };
    let mut mapping = BTreeMap::new();
    for (number, line) in lines.enumerate() {
        let number = number + 2;
        if line.trim().is_empty() {
            continue;
        }
        let fields: Vec<_> = line.trim_end_matches('\r').split(',').collect();
        let invalid = || format!("Mapping line {number} is not valid.");
        if fields.len() != 3 + usize::from(with_candidate) {
            return Err(invalid());
        }
        let slug_ok = !fields[1].is_empty()
            && fields[1].len() <= 64
            && fields[1]
                .bytes()
                .all(|b| b == b'-' || b.is_ascii_lowercase() || b.is_ascii_digit());
        let version = fields[2].parse::<i32>().ok().filter(|v| *v >= 1);
        let candidate = match fields.get(3) {
            None | Some(&"") => None,
            Some(id) => Some(id.parse::<Uuid>().map_err(|_| invalid())?),
        };
        let (true, true, Some(version)) = (source_id(fields[0]), slug_ok, version) else {
            return Err(invalid());
        };
        let assignment = Assignment {
            opening: fields[1].into(),
            version,
            candidate,
        };
        if mapping.insert(fields[0].to_string(), assignment).is_some() {
            return Err(format!("The mapping assigns {} more than once.", fields[0]));
        }
    }
    Ok(mapping)
}

/// A folder or ZIP of PDFs named like `CV-0001.pdf`, at any depth.
enum Archive {
    Folder(HashMap<String, Vec<PathBuf>>),
    Zip(zip::ZipArchive<File>, HashMap<String, Vec<usize>>),
}

fn named_source(name: &str) -> Option<String> {
    let name = name.rsplit(['/', '\\']).next()?;
    let stem = name
        .strip_suffix(".pdf")
        .or_else(|| name.strip_suffix(".PDF"))?
        .to_ascii_uppercase();
    source_id(&stem).then_some(stem)
}

impl Archive {
    fn open(path: &Path) -> Result<Self, String> {
        let unreadable = || "Cannot read the archive.".to_string();
        if path.is_dir() {
            let mut found: HashMap<String, Vec<PathBuf>> = HashMap::new();
            let mut folders = vec![path.to_path_buf()];
            while let Some(folder) = folders.pop() {
                for entry in std::fs::read_dir(folder).map_err(|_| unreadable())? {
                    let entry = entry.map_err(|_| unreadable())?;
                    let kind = entry.file_type().map_err(|_| unreadable())?;
                    if kind.is_dir() {
                        folders.push(entry.path());
                    } else if let Some(id) = kind
                        .is_file()
                        .then(|| named_source(&entry.file_name().to_string_lossy()))
                        .flatten()
                    {
                        found.entry(id).or_default().push(entry.path());
                    }
                }
            }
            return Ok(Self::Folder(found));
        }
        let archive = zip::ZipArchive::new(File::open(path).map_err(|_| unreadable())?)
            .map_err(|_| unreadable())?;
        let mut found: HashMap<String, Vec<usize>> = HashMap::new();
        for index in 0..archive.len() {
            if let Some(id) = archive.name_for_index(index).and_then(named_source) {
                found.entry(id).or_default().push(index);
            }
        }
        Ok(Self::Zip(archive, found))
    }

    /// `None` when absent. `Some(None)` when it cannot be read as one bounded file.
    fn read(&mut self, id: &str) -> Option<Option<Vec<u8>>> {
        let bounded = |reader: &mut dyn Read| {
            let mut bytes = Vec::new();
            reader.take(MAX_BYTES + 1).read_to_end(&mut bytes).ok()?;
            (bytes.len() as u64 <= MAX_BYTES).then_some(bytes)
        };
        match self {
            Self::Folder(found) => match found.get(id)?.as_slice() {
                [path] => Some(File::open(path).ok().and_then(|mut f| bounded(&mut f))),
                _ => Some(None),
            },
            Self::Zip(archive, found) => match found.get(id)?.as_slice() {
                [index] => Some(
                    archive
                        .by_index(*index)
                        .ok()
                        .and_then(|mut file| bounded(&mut file)),
                ),
                _ => Some(None),
            },
        }
    }
}

pub(crate) fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Checks every input before writing. Each application is created with its
/// document and audit event in one transaction.
pub async fn run(db: &PgPool, options: &Options) -> Result<Report, String> {
    let failed = |_| "The database is unavailable.".to_string();
    let manifest = read_manifest(&options.manifest)?;
    let mapping = read_mapping(&options.mapping)?;
    let mut archive = Archive::open(&options.archive)?;

    let actor_role: Option<String> =
        sqlx::query_scalar("select role::text from doxa.accounts where id = $1")
            .bind(options.actor)
            .fetch_optional(db)
            .await
            .map_err(failed)?;
    let hr = match actor_role.as_deref() {
        Some("hr") => true,
        Some("recruiter") => false,
        _ => return Err("The actor must be an HR or recruiter account.".into()),
    };
    let configured: HashMap<_, _> = options.openings.iter().cloned().collect();
    let mut campaigns: HashMap<String, Campaign> = HashMap::new();
    let mut launches: HashMap<(String, i32), i64> = HashMap::new();
    for assignment in mapping.values() {
        let opening = &assignment.opening;
        if !campaigns.contains_key(opening) {
            let reference = configured
                .get(opening)
                .ok_or(format!("No campaign is configured for opening {opening}."))?;
            let campaign: Option<(Uuid, Uuid, Uuid)> = sqlx::query_as(
                "select c.id, c.request_id, k.posting_by from doxa.campaigns c
                join doxa.launch_packages k
                  on (k.request_id, k.revision) = (c.request_id, c.profile_version)
                where c.reference = $1",
            )
            .bind(reference)
            .fetch_optional(db)
            .await
            .map_err(failed)?;
            let (id, request_id, posting_by) = campaign.ok_or(format!(
                "Opening {opening} has no active campaign {reference}."
            ))?;
            if !hr && posting_by != options.actor {
                return Err(format!(
                    "The actor cannot import into campaign {reference}."
                ));
            }
            campaigns.insert(opening.clone(), Campaign { id, request_id });
        }
        let key = (opening.clone(), assignment.version);
        if let Entry::Vacant(entry) = launches.entry(key) {
            let event: Option<i64> = sqlx::query_scalar(
                "select event_id from doxa.campaign_launches where request_id = $1 and revision = $2",
            )
            .bind(campaigns[opening].request_id)
            .bind(assignment.version)
            .fetch_optional(db)
            .await
            .map_err(failed)?;
            let event = event.ok_or(format!(
                "Opening {opening} never used profile version {}.",
                assignment.version
            ))?;
            entry.insert(event);
        }
        if let Some(candidate) = assignment.candidate {
            let known: bool = sqlx::query_scalar(
                "select exists(select from doxa.accounts where id = $1 and role = 'candidate')",
            )
            .bind(candidate)
            .fetch_one(db)
            .await
            .map_err(failed)?;
            if !known {
                return Err("A mapped candidate is not a candidate account.".into());
            }
        }
    }

    let mut report = Report {
        unmapped: manifest
            .keys()
            .filter(|id| !mapping.contains_key(*id))
            .cloned()
            .collect(),
        not_in_manifest: mapping
            .keys()
            .filter(|id| !manifest.contains_key(*id))
            .cloned()
            .collect(),
        ..Report::default()
    };
    for (id, assignment) in &mapping {
        let Some(source) = manifest.get(id) else {
            continue;
        };
        let campaign = &campaigns[&assignment.opening];
        let mut extraction = match source.status.as_str() {
            "readable" => Extraction::Readable,
            "no_text" => Extraction::NoText,
            _ => Extraction::Unreadable,
        };
        let (mut reason, mut pages) = (source.reason.as_str(), source.pages);
        let mut bytes = None;
        if let Some(expected) = &source.sha256 {
            match archive.read(id) {
                None => {
                    report.missing_files.push(id.clone());
                    (extraction, reason, pages) = (Extraction::Missing, "not_in_archive", None);
                }
                Some(Some(data)) if hex(&Sha256::digest(&data)) == *expected => bytes = Some(data),
                Some(_) => {
                    report.checksum_mismatches.push(id.clone());
                    continue;
                }
            }
        }
        let digest = bytes.as_ref().and(source.sha256.clone());

        let stored: Option<(Option<String>, Extraction)> = sqlx::query_as(
            "select d.sha256, d.extraction from doxa.applications p
            join doxa.application_documents d on d.application_id = p.id and d.kind = 'cv'
            where p.campaign_id = $1 and p.source_id = $2 and p.profile_version = $3",
        )
        .bind(campaign.id)
        .bind(id)
        .bind(assignment.version)
        .fetch_optional(db)
        .await
        .map_err(failed)?;
        if let Some((stored_digest, stored_extraction)) = stored {
            if stored_extraction != Extraction::Readable || stored_digest.is_none() {
                report.incomplete.push(id.clone());
            }
            if extraction == Extraction::Missing {
                // Reported above. The stored file stays.
            } else if stored_digest == digest && stored_extraction == extraction {
                report.unchanged.push(id.clone());
            } else {
                report.changed.push(id.clone());
            }
            continue;
        }

        let mut tx = db.begin().await.map_err(failed)?;
        let application: Uuid = sqlx::query_scalar("select gen_random_uuid()")
            .fetch_one(&mut *tx)
            .await
            .map_err(failed)?;
        let event = audit::append(
            &mut tx,
            NewEvent {
                actor: options.actor,
                campaign: Some(campaign.id),
                category: AuditCategory::Change,
                action: "application.imported",
                resource_type: "application",
                resource_id: application,
                label: &format!("{id} · imported application"),
                revision: None,
                profile: ProfileAt::Version(assignment.version),
                reason: None,
                source_event: Some(launches[&(assignment.opening.clone(), assignment.version)]),
            },
        )
        .await
        .map_err(failed)?;
        let created: Option<Uuid> = sqlx::query_scalar(
            "insert into doxa.applications(id, campaign_id, request_id, profile_version,
                candidate_id, source_id, event_id)
            values ($1, $2, $3, $4, $5, $6, $7)
            on conflict (campaign_id, source_id, profile_version) do nothing
            returning id",
        )
        .bind(application)
        .bind(campaign.id)
        .bind(campaign.request_id)
        .bind(assignment.version)
        .bind(assignment.candidate)
        .bind(id)
        .bind(event)
        .fetch_optional(&mut *tx)
        .await
        .map_err(failed)?;
        if created.is_none() {
            // A concurrent run filed it first.
            report.unchanged.push(id.clone());
            continue;
        }
        if let (Some(digest), Some(bytes)) = (&digest, &bytes) {
            sqlx::query(
                "insert into doxa.document_files(sha256, content) values ($1, $2)
                on conflict do nothing",
            )
            .bind(digest)
            .bind(bytes)
            .execute(&mut *tx)
            .await
            .map_err(failed)?;
        }
        sqlx::query(
            "insert into doxa.application_documents(application_id, kind, name, sha256, pages,
                extraction, reason, event_id)
            values ($1, 'cv', $2, $3, $4, $5, $6, $7)",
        )
        .bind(application)
        .bind(format!("{id}.pdf"))
        .bind(&digest)
        .bind(pages)
        .bind(extraction)
        .bind(reason)
        .bind(event)
        .execute(&mut *tx)
        .await
        .map_err(failed)?;
        tx.commit().await.map_err(failed)?;
        if extraction != Extraction::Readable || digest.is_none() {
            report.incomplete.push(id.clone());
        }
        report.created.push(id.clone());
    }
    Ok(report)
}
