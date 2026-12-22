//! Cited search over the CVs a reader may open. Access is applied in SQL before
//! any passage is ranked, so nothing outside the reader's scope is scored,
//! counted or returned. Counts are exact over that scope. Passages are
//! redacted when indexed and never contain names or contacts.
pub mod index;

use crate::{AppState, Identity, Role};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};
use utoipa::ToSchema;
use uuid::Uuid;

pub const DIMENSIONS: usize = 1024;
const MAX_KEYWORDS: usize = 6;
const CANDIDATES: i64 = 40;
const SHOWN: usize = 12;
const PER_DOCUMENT: usize = 3;

fn unavailable(_: sqlx::Error) -> StatusCode {
    StatusCode::SERVICE_UNAVAILABLE
}

/// The CVs the reader may open: HR, the campaign's recruiter, or an assessor
/// during an active assignment. `$1` campaign or null, `$2` application or
/// null, `$3` role, `$4` account.
const SCOPE: &str = "scope as (
    select d.id as document_id, p.id as application_id, p.source_id, p.campaign_id
    from doxa.application_documents d
    join doxa.applications p on p.id = d.application_id
    join doxa.campaigns c on c.id = p.campaign_id
    join doxa.launch_packages k on (k.request_id, k.revision) = (c.request_id, c.profile_version)
    where d.kind = 'cv' and d.sha256 is not null
      and ($1::uuid is null or p.campaign_id = $1)
      and ($2::uuid is null or p.id = $2)
      and case $3
        when 'hr' then true
        when 'recruiter' then k.posting_by = $4
        else exists (
          select from doxa.application_assignments g
          where g.application_id = p.id and g.account_id = $4 and g.revoked_at is null
            and now() >= g.starts_at and now() < g.ends_at)
      end)";

/// Keywords as SQL patterns: `$5` keywords, `$6` patterns.
const KEYWORDS: &str = "unnest($5::text[], $6::text[]) with ordinality as k(keyword, pattern, n)";

#[derive(
    Clone,
    Copy,
    Debug,
    PartialEq,
    Eq,
    Hash,
    PartialOrd,
    Ord,
    Serialize,
    Deserialize,
    sqlx::Type,
    ToSchema,
)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub(crate) enum Section {
    /// Work experience, internships included.
    Experience,
    /// Education, training and certifications.
    Training,
    /// Projects kept apart from work, such as hackathons or coursework.
    Projects,
    /// Declared skills and tools.
    Skills,
    Other,
}

#[derive(Deserialize, ToSchema)]
pub(crate) struct Semantic {
    /// The embedder that produced `vector`. Only passages indexed with it are compared.
    embedder: String,
    #[schema(min_items = 1024, max_items = 1024)]
    vector: Vec<f32>,
    /// Cosine similarity below this is not a match.
    min_similarity: f32,
}

#[derive(Deserialize, ToSchema)]
pub(crate) struct EvidenceQuery {
    #[schema(min_length = 1, max_length = 500)]
    question: String,
    /// Search one application of the campaign only.
    application: Option<Uuid>,
    /// Exact keywords or phrases. Taken from the question when empty.
    #[serde(default)]
    keywords: Vec<String>,
    /// Set by the AI service. Without it the search uses keywords only.
    semantic: Option<Semantic>,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct Scope {
    /// CVs with a stored file the reader may open.
    documents: i64,
    /// Of those, CVs indexed for search.
    indexed: i64,
    /// CVs with a file that were not indexed, could not be read or have no text.
    not_indexed: i64,
    /// Passages left out of the index because redaction could not be verified.
    withheld: i64,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct KeywordCount {
    keyword: String,
    /// CVs in scope whose indexed text contains it. Exact, not limited to results.
    documents: i64,
}

#[derive(Serialize, sqlx::FromRow, ToSchema)]
pub(crate) struct Citation {
    id: Uuid,
    application_id: Uuid,
    document_id: Uuid,
    source_id: Option<String>,
    page: i32,
    section: Section,
    /// The redacted passage.
    text: String,
    /// Keywords this passage contains.
    keywords: Vec<String>,
    /// Found by meaning rather than, or as well as, keywords.
    #[sqlx(skip)]
    semantic: bool,
    /// `[[x0, y0, x1, y1], ...]` in PDF points from the top left.
    #[schema(value_type = Vec<Vec<f32>>)]
    boxes: Value,
    page_width: f32,
    page_height: f32,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct KeywordPlaces {
    keyword: String,
    sections: Vec<Section>,
    pages: Vec<i32>,
}

#[derive(Clone, Copy, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Assessment {
    /// One passage contains every keyword. Still check how they relate.
    Together,
    /// Every keyword appears, never in the same passage: a combined use is not established.
    Separate,
    /// Some keywords are missing from this CV.
    Partial,
    /// No keyword appears. The passages are only similar in meaning.
    Similar,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct Finding {
    application_id: Uuid,
    document_id: Uuid,
    source_id: Option<String>,
    assessment: Assessment,
    /// Where each keyword appears in the whole CV, not only in the citations.
    found: Vec<KeywordPlaces>,
    missing: Vec<String>,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct EvidenceResults {
    keywords: Vec<String>,
    /// Similarity search ran. False when the AI service or the index lacks it.
    semantic: bool,
    scope: Scope,
    counts: Vec<KeywordCount>,
    /// CVs in scope that contain every keyword. Exact.
    all_keywords: i64,
    /// At most 12 passages and 3 per CV, so they never prove a total.
    citations: Vec<Citation>,
    findings: Vec<Finding>,
}

/// Lower case without accents, as the indexer stores `search_text`.
pub fn fold(text: &str) -> String {
    let lower = text.to_lowercase().replace('œ', "oe").replace('æ', "ae");
    let bare: String = lower.nfkd().filter(|c| !is_combining_mark(*c)).collect();
    bare.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn word_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '+' | '#' | '.')
}

/// A keyword reduced to safe characters, or None.
fn clean(keyword: &str) -> Option<String> {
    let folded = fold(keyword);
    let kept: String = folded
        .chars()
        .map(|c| if word_char(c) { c } else { ' ' })
        .collect();
    let words: Vec<&str> = kept
        .split_whitespace()
        .map(|w| w.trim_matches('.'))
        .filter(|w| !w.is_empty())
        .collect();
    let joined = words.join(" ");
    (!joined.is_empty() && joined.len() <= 40).then_some(joined)
}

/// A POSIX pattern matching the keyword as whole words, any spacing between them.
fn pattern(keyword: &str) -> String {
    let words: Vec<String> = keyword
        .split(' ')
        .map(|w| {
            w.chars()
                .map(|c| match c {
                    '+' | '.' | '#' => format!("\\{c}"),
                    c => c.to_string(),
                })
                .collect()
        })
        .collect();
    format!(
        "(^|[^a-z0-9+#]){}($|[^a-z0-9+#])",
        words.join("[^a-z0-9+#]+")
    )
}

const STOP: &[&str] = &[
    "a",
    "about",
    "after",
    "all",
    "also",
    "an",
    "and",
    "any",
    "are",
    "as",
    "at",
    "avec",
    "be",
    "by",
    "can",
    "candidate",
    "candidates",
    "candidat",
    "candidats",
    "ce",
    "ces",
    "cv",
    "cvs",
    "dans",
    "de",
    "des",
    "did",
    "do",
    "does",
    "du",
    "en",
    "est",
    "et",
    "experience",
    "experiences",
    "for",
    "from",
    "has",
    "have",
    "how",
    "il",
    "in",
    "is",
    "it",
    "la",
    "le",
    "les",
    "list",
    "mention",
    "mentioned",
    "mentionne",
    "mentionnent",
    "mentions",
    "montre",
    "of",
    "on",
    "ont",
    "or",
    "ou",
    "par",
    "pour",
    "project",
    "projects",
    "projet",
    "projets",
    "quel",
    "quelle",
    "quelles",
    "quels",
    "qui",
    "resume",
    "resumes",
    "show",
    "skill",
    "skills",
    "sont",
    "sur",
    "that",
    "the",
    "their",
    "them",
    "this",
    "to",
    "un",
    "une",
    "use",
    "used",
    "using",
    "utilise",
    "utilisee",
    "was",
    "were",
    "what",
    "whether",
    "which",
    "who",
    "with",
];

/// Keywords from a question: capitalized runs such as "Power BI" stay together.
pub(crate) fn keywords_of(question: &str) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    let mut run: Vec<&str> = Vec::new();
    let flush = |run: &mut Vec<&str>, found: &mut Vec<String>| {
        if !run.is_empty() {
            found.push(run.join(" "));
            run.clear();
        }
    };
    for raw in
        question.split(|c: char| !(c.is_alphanumeric() || matches!(c, '+' | '#' | '.' | '-')))
    {
        let word = raw.trim_matches(|c| c == '.' || c == '-');
        let Some(folded) = clean(word) else {
            flush(&mut run, &mut found);
            continue;
        };
        if STOP.contains(&folded.as_str()) || folded.len() < 2 {
            flush(&mut run, &mut found);
            continue;
        }
        if word.chars().next().is_some_and(char::is_uppercase) {
            run.push(word);
        } else {
            flush(&mut run, &mut found);
            found.push(word.into());
        }
    }
    flush(&mut run, &mut found);
    found
}

fn keywords(query: &EvidenceQuery) -> Vec<String> {
    let given = if query.keywords.iter().any(|k| !k.trim().is_empty()) {
        query.keywords.clone()
    } else {
        keywords_of(&query.question)
    };
    let mut seen = HashSet::new();
    given
        .iter()
        .filter_map(|k| clean(k))
        .filter(|k| seen.insert(k.clone()))
        .take(MAX_KEYWORDS)
        .collect()
}

pub(crate) struct Reader {
    role: &'static str,
    id: Uuid,
}

async fn reader(state: &AppState, headers: &HeaderMap) -> Result<Reader, StatusCode> {
    let Json(Identity { id, role, .. }) = state.identity(headers, None).await?;
    let role = match role {
        Role::Hr => "hr",
        Role::Recruiter => "recruiter",
        Role::Assessor => "assessor",
        _ => return Err(StatusCode::FORBIDDEN),
    };
    Ok(Reader { role, id })
}

/// A campaign the reader may search: one they can browse, or one where they
/// hold an active assignment.
async fn visible(state: &AppState, user: &Reader, campaign: Uuid) -> Result<bool, StatusCode> {
    sqlx::query_scalar(&format!(
        "with {SCOPE}
        select exists (
          select from doxa.campaigns c
          join doxa.launch_packages k on (k.request_id, k.revision) = (c.request_id, c.profile_version)
          where c.id = $1 and ($3 = 'hr' or ($3 = 'recruiter' and k.posting_by = $4)))
        or exists (select from scope)"
    ))
    .bind(campaign)
    .bind(None::<Uuid>)
    .bind(user.role)
    .bind(user.id)
    .fetch_one(&state.db)
    .await
    .map_err(unavailable)
}

#[derive(sqlx::FromRow)]
struct Ranked {
    id: Uuid,
    document_id: Uuid,
}

fn fuse(lists: &[&[Ranked]]) -> Vec<Uuid> {
    let mut scores: HashMap<Uuid, (f64, Uuid)> = HashMap::new();
    for list in lists {
        for (rank, item) in list.iter().enumerate() {
            let entry = scores.entry(item.id).or_insert((0.0, item.document_id));
            entry.0 += 1.0 / (60.0 + rank as f64);
        }
    }
    let mut ordered: Vec<(Uuid, f64, Uuid)> =
        scores.into_iter().map(|(id, (s, d))| (id, s, d)).collect();
    ordered.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
    let mut per: HashMap<Uuid, usize> = HashMap::new();
    ordered
        .into_iter()
        .filter(|(_, _, document)| {
            let n = per.entry(*document).or_default();
            *n += 1;
            *n <= PER_DOCUMENT
        })
        .take(SHOWN)
        .map(|(id, _, _)| id)
        .collect()
}

async fn has_pgvector(state: &AppState) -> Result<bool, StatusCode> {
    sqlx::query_scalar(
        "select exists (select from information_schema.columns
          where table_schema = 'doxa' and table_name = 'evidence_passages'
            and column_name = 'vector')",
    )
    .fetch_one(&state.db)
    .await
    .map_err(unavailable)
}

/// Searches the CVs of one campaign the caller may open, by exact keywords
/// and, when the AI service supplies a query vector, by meaning.
#[utoipa::path(post, path = "/v1/campaigns/{id}/evidence", params(("id" = Uuid, Path)), request_body = EvidenceQuery, responses((status = 200, body = EvidenceResults), (status = 400), (status = 401), (status = 403), (status = 404), (status = 503)))]
pub(crate) async fn search(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(campaign): Path<Uuid>,
    Json(query): Json<EvidenceQuery>,
) -> Result<Json<EvidenceResults>, StatusCode> {
    let user = reader(&state, &headers).await?;
    let length = query.question.trim().chars().count();
    if length == 0 || length > 500 || query.keywords.len() > MAX_KEYWORDS * 2 {
        return Err(StatusCode::BAD_REQUEST);
    }
    if let Some(s) = &query.semantic
        && (s.vector.len() != DIMENSIONS || s.vector.iter().any(|v| !v.is_finite()))
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    if !visible(&state, &user, campaign).await? {
        return Err(StatusCode::NOT_FOUND);
    }
    let words = keywords(&query);
    let patterns: Vec<String> = words.iter().map(|k| pattern(k)).collect();
    let db = &state.db;

    let scope: Scope = sqlx::query_as(&format!(
        "with {SCOPE}
        select count(*) as documents,
          count(e.document_id) filter (where e.status = 'indexed') as indexed,
          count(*) - count(e.document_id) filter (where e.status = 'indexed') as not_indexed,
          coalesce(sum(e.withheld), 0)::bigint as withheld
        from scope s left join doxa.evidence_documents e on e.document_id = s.document_id"
    ))
    .bind(campaign)
    .bind(query.application)
    .bind(user.role)
    .bind(user.id)
    .fetch_one(db)
    .await
    .map_err(unavailable)?;
    if query.application.is_some() && scope.documents == 0 {
        return Err(StatusCode::NOT_FOUND);
    }

    let counts: Vec<KeywordCount> = sqlx::query_as(&format!(
        "with {SCOPE}
        select k.keyword, count(distinct x.document_id) as documents
        from {KEYWORDS}
        left join (scope s join doxa.evidence_passages x on x.document_id = s.document_id)
          on x.search_text ~ k.pattern
        group by k.keyword, k.n order by k.n"
    ))
    .bind(campaign)
    .bind(query.application)
    .bind(user.role)
    .bind(user.id)
    .bind(&words)
    .bind(&patterns)
    .fetch_all(db)
    .await
    .map_err(unavailable)?;
    let all_keywords: i64 = if words.is_empty() {
        0
    } else {
        sqlx::query_scalar(&format!(
            "with {SCOPE}
            select count(*) from (
              select x.document_id from scope s
              join doxa.evidence_passages x on x.document_id = s.document_id
              join {KEYWORDS} on x.search_text ~ k.pattern
              group by x.document_id having count(distinct k.n) = cardinality($5::text[])) t"
        ))
        .bind(campaign)
        .bind(query.application)
        .bind(user.role)
        .bind(user.id)
        .bind(&words)
        .bind(&patterns)
        .fetch_one(db)
        .await
        .map_err(unavailable)?
    };

    let by_keyword: Vec<Ranked> = sqlx::query_as(&format!(
        "with {SCOPE}
        select x.id, x.document_id from scope s
        join doxa.evidence_passages x on x.document_id = s.document_id
        join {KEYWORDS} on x.search_text ~ k.pattern
        group by x.id, x.document_id
        order by count(*) desc, min(k.n), x.id limit {CANDIDATES}"
    ))
    .bind(campaign)
    .bind(query.application)
    .bind(user.role)
    .bind(user.id)
    .bind(&words)
    .bind(&patterns)
    .fetch_all(db)
    .await
    .map_err(unavailable)?;

    let mut by_meaning: Vec<Ranked> = Vec::new();
    if let Some(semantic) = &query.semantic {
        let floor = semantic.min_similarity.clamp(0.0, 1.0);
        let similarity = if has_pgvector(&state).await? {
            "1 - (x.vector operator(extensions.<=>) extensions.array_to_vector($5::real[], 1024, true))"
        } else {
            "doxa.evidence_similarity(x.embedding, $5::real[])"
        };
        by_meaning = sqlx::query_as(&format!(
            "with {SCOPE}
            select id, document_id from (
              select x.id, x.document_id, {similarity} as similarity
              from scope s join doxa.evidence_passages x on x.document_id = s.document_id
              where x.embedder = $6
              order by similarity desc limit {CANDIDATES}) t
            where similarity >= $7
            order by similarity desc, id"
        ))
        .bind(campaign)
        .bind(query.application)
        .bind(user.role)
        .bind(user.id)
        .bind(&semantic.vector)
        .bind(&semantic.embedder)
        .bind(floor as f64)
        .fetch_all(db)
        .await
        .map_err(unavailable)?;
    }
    let semantic = query.semantic.is_some()
        && sqlx::query_scalar::<_, bool>(&format!(
            "with {SCOPE}
            select exists (select from scope s join doxa.evidence_passages x
              on x.document_id = s.document_id where x.embedder = $5)"
        ))
        .bind(campaign)
        .bind(query.application)
        .bind(user.role)
        .bind(user.id)
        .bind(query.semantic.as_ref().map(|s| s.embedder.as_str()))
        .fetch_one(db)
        .await
        .map_err(unavailable)?;

    let chosen = fuse(&[&by_keyword, &by_meaning]);
    let meaning: HashSet<Uuid> = by_meaning.iter().map(|r| r.id).collect();
    let mut citations: Vec<Citation> = sqlx::query_as(&format!(
        "with {SCOPE}
        select x.id, s.application_id, s.document_id, s.source_id, x.page, x.section,
          x.content as text, x.boxes, x.page_width, x.page_height,
          array(select k.keyword from {KEYWORDS} where x.search_text ~ k.pattern order by k.n) as keywords
        from scope s join doxa.evidence_passages x on x.document_id = s.document_id
        where x.id = any($7)"
    ))
    .bind(campaign)
    .bind(query.application)
    .bind(user.role)
    .bind(user.id)
    .bind(&words)
    .bind(&patterns)
    .bind(&chosen)
    .fetch_all(db)
    .await
    .map_err(unavailable)?;
    let order: HashMap<Uuid, usize> = chosen.iter().enumerate().map(|(i, id)| (*id, i)).collect();
    citations.sort_by_key(|c| order[&c.id]);
    for citation in &mut citations {
        citation.semantic = meaning.contains(&citation.id);
    }

    let findings = findings(
        &state, &user, campaign, &query, &words, &patterns, &citations,
    )
    .await?;
    Ok(Json(EvidenceResults {
        keywords: words,
        semantic,
        scope,
        counts,
        all_keywords,
        citations,
        findings,
    }))
}

#[derive(sqlx::FromRow)]
struct Place {
    document_id: Uuid,
    keyword: String,
    sections: Vec<Section>,
    pages: Vec<i32>,
}

/// Where each keyword appears in each cited CV, and whether any one passage
/// holds them all. Computed over the whole CV, not only the citations.
async fn findings(
    state: &AppState,
    user: &Reader,
    campaign: Uuid,
    query: &EvidenceQuery,
    words: &[String],
    patterns: &[String],
    citations: &[Citation],
) -> Result<Vec<Finding>, StatusCode> {
    let mut documents: Vec<(Uuid, Uuid, Option<String>)> = Vec::new();
    for c in citations {
        if !documents.iter().any(|d| d.0 == c.document_id) {
            documents.push((c.document_id, c.application_id, c.source_id.clone()));
        }
    }
    let ids: Vec<Uuid> = documents.iter().map(|d| d.0).collect();
    let places: Vec<Place> = sqlx::query_as(&format!(
        "with {SCOPE}
        select x.document_id, k.keyword,
          array_agg(distinct x.section) as sections, array_agg(distinct x.page order by x.page) as pages
        from scope s join doxa.evidence_passages x on x.document_id = s.document_id
        join {KEYWORDS} on x.search_text ~ k.pattern
        where x.document_id = any($7)
        group by x.document_id, k.keyword, k.n order by k.n"
    ))
    .bind(campaign)
    .bind(query.application)
    .bind(user.role)
    .bind(user.id)
    .bind(words)
    .bind(patterns)
    .bind(&ids)
    .fetch_all(&state.db)
    .await
    .map_err(unavailable)?;
    let together: Vec<Uuid> = if words.is_empty() {
        Vec::new()
    } else {
        sqlx::query_scalar(&format!(
            "with {SCOPE}
            select distinct x.document_id
            from scope s join doxa.evidence_passages x on x.document_id = s.document_id
            where x.document_id = any($7) and (
              select count(*) from {KEYWORDS} where x.search_text ~ k.pattern
            ) = cardinality($5::text[])"
        ))
        .bind(campaign)
        .bind(query.application)
        .bind(user.role)
        .bind(user.id)
        .bind(words)
        .bind(patterns)
        .bind(&ids)
        .fetch_all(&state.db)
        .await
        .map_err(unavailable)?
    };
    let mut grouped: BTreeMap<Uuid, Vec<Place>> = BTreeMap::new();
    for place in places {
        grouped.entry(place.document_id).or_default().push(place);
    }
    Ok(documents
        .into_iter()
        .map(|(document_id, application_id, source_id)| {
            let found: Vec<KeywordPlaces> = grouped
                .remove(&document_id)
                .unwrap_or_default()
                .into_iter()
                .map(|p| KeywordPlaces {
                    keyword: p.keyword,
                    sections: p.sections,
                    pages: p.pages,
                })
                .collect();
            let missing: Vec<String> = words
                .iter()
                .filter(|w| !found.iter().any(|f| &f.keyword == *w))
                .cloned()
                .collect();
            let assessment = if found.is_empty() {
                Assessment::Similar
            } else if !missing.is_empty() {
                Assessment::Partial
            } else if together.contains(&document_id) {
                Assessment::Together
            } else {
                Assessment::Separate
            };
            Finding {
                application_id,
                document_id,
                source_id,
                assessment,
                found,
                missing,
            }
        })
        .collect())
}

/// One cited passage with its location, after checking access again, so a
/// saved citation stops working when access ends.
#[utoipa::path(get, path = "/v1/evidence/passages/{id}", params(("id" = Uuid, Path)), responses((status = 200, body = Citation), (status = 401), (status = 403), (status = 404), (status = 503)))]
pub(crate) async fn passage(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> Result<Json<Citation>, StatusCode> {
    let user = reader(&state, &headers).await?;
    sqlx::query_as(&format!(
        "with {SCOPE}
        select x.id, s.application_id, s.document_id, s.source_id, x.page, x.section,
          x.content as text, x.boxes, x.page_width, x.page_height,
          array[]::text[] as keywords
        from scope s join doxa.evidence_passages x on x.document_id = s.document_id
        where x.id = $5"
    ))
    .bind(None::<Uuid>)
    .bind(None::<Uuid>)
    .bind(user.role)
    .bind(user.id)
    .bind(id)
    .fetch_optional(&state.db)
    .await
    .map_err(unavailable)?
    .map(Json)
    .ok_or(StatusCode::NOT_FOUND)
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/campaigns/{id}/evidence", post(search))
        .route("/v1/evidence/passages/{id}", get(passage))
}

#[cfg(test)]
mod unit {
    use super::*;

    #[test]
    fn questions_give_exact_keywords_and_phrases() {
        assert_eq!(
            keywords_of(
                "Which CVs mention Power BI and banking? Show whether Power BI was used on the banking project."
            ),
            ["Power BI", "banking", "Power BI", "banking"]
        );
        assert_eq!(
            keywords_of("Quels CV mentionnent SQL et la finance ?"),
            ["SQL", "finance"]
        );
        assert_eq!(clean("  Éléments C++ "), Some("elements c++".into()));
        assert_eq!(clean("!!"), None);
        assert_eq!(
            fold("Expérience  BANCAIRE œuvre"),
            "experience bancaire oeuvre"
        );
        assert_eq!(
            pattern("c++ bi"),
            "(^|[^a-z0-9+#])c\\+\\+[^a-z0-9+#]+bi($|[^a-z0-9+#])"
        );
    }
}
