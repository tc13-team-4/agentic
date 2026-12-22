//! The search itself: exact counts, ranked citations and what each cited CV
//! establishes. Every query starts from the scope the reader may open.
use super::{
    Citation, DIMENSIONS, MAX_QUESTION, SCOPE, Scoped, Section, bind,
    filters::{self, MAX_KEYWORDS},
    reader,
    terms::{alternatives, clean, pattern},
    unavailable, visible,
};
use crate::{AppState, applications::ApplicationStatus};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use sqlx::postgres::PgArguments;
use std::collections::{BTreeMap, HashMap, HashSet};
use utoipa::ToSchema;
use uuid::Uuid;

const CANDIDATES: i64 = 40;
const SHOWN: usize = 12;
const PER_DOCUMENT: usize = 3;

/// Passages of the scope in the wanted kinds of evidence: `$7`, or null for all.
const PASSAGES: &str = "passages as (
    select x.*, s.application_id, s.source_id
    from scope s join doxa.evidence_passages x on x.document_id = s.document_id
    where $7::text[] is null or x.section = any($7))";

/// Keywords as SQL patterns: `$8` keywords, `$9` patterns.
const KEYWORDS: &str = "unnest($8::text[], $9::text[]) with ordinality as k(keyword, pattern, n)";

/// Every keyword a passage contains.
const HITS: &str = "hits as (
    select x.id, x.document_id, x.source_id, x.entry, x.ordinal, k.n
    from passages x join unnest($8::text[], $9::text[]) with ordinality as k(keyword, pattern, n)
      on x.search_text ~ k.pattern)";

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
    /// Exact keywords or phrases. Taken from the question when absent.
    keywords: Option<Vec<String>>,
    /// Only these kinds of evidence. All when empty.
    #[serde(default)]
    kinds: Vec<Section>,
    /// A CV matches only when one job, course or project contains every keyword.
    #[serde(default)]
    together: bool,
    /// Only applications at this stage.
    status: Option<ApplicationStatus>,
    /// Only applications received under this profile version.
    version: Option<i32>,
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
    /// Terms in the other language counted as the same keyword.
    #[sqlx(skip)]
    also: Vec<String>,
    /// CVs in scope whose indexed text contains it. Exact, not limited to results.
    documents: i64,
}

#[derive(Serialize, ToSchema)]
pub(crate) struct KeywordPlaces {
    keyword: String,
    sections: Vec<Section>,
    pages: Vec<i32>,
}

#[derive(Clone, Copy, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Assessment {
    /// One job, course or project contains every keyword. Still check how they relate.
    Together,
    /// Every keyword appears, never in the same entry: a combined use is not established.
    Separate,
    /// Some keywords are missing from the wanted kinds of evidence.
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
    /// The CV satisfies the keyword filters. Otherwise it is partial evidence.
    matches: bool,
    /// Where each keyword appears in the whole CV, whatever kinds were asked for.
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
    /// CVs in scope with every keyword in one job, course or project. Exact.
    combined: i64,
    /// At most 12 passages and 3 per CV, so they never prove a total.
    citations: Vec<Citation>,
    findings: Vec<Finding>,
}

fn keywords(query: &EvidenceQuery) -> Vec<String> {
    let given = query
        .keywords
        .clone()
        .unwrap_or_else(|| filters::from_question(&query.question).keywords);
    let mut seen = HashSet::new();
    given
        .iter()
        .filter_map(|k| clean(k))
        .filter(|k| seen.insert(k.clone()))
        .take(MAX_KEYWORDS)
        .collect()
}

#[derive(sqlx::FromRow)]
struct Ranked {
    id: Uuid,
    document_id: Uuid,
}

/// Merges the lists by rank. Equal scores keep the order of the lists, so the
/// same question shows the same passages after a rebuild gives them new IDs.
fn fuse(lists: &[&[Ranked]]) -> Vec<Uuid> {
    let mut scores: Vec<(&Ranked, f64)> = Vec::new();
    for list in lists {
        for (rank, item) in list.iter().enumerate() {
            let score = 1.0 / (60.0 + rank as f64);
            match scores.iter_mut().find(|(seen, _)| seen.id == item.id) {
                Some((_, total)) => *total += score,
                None => scores.push((item, score)),
            }
        }
    }
    scores.sort_by(|a, b| b.1.total_cmp(&a.1));
    let mut per: HashMap<Uuid, usize> = HashMap::new();
    scores
        .into_iter()
        .filter(|(item, _)| {
            let n = per.entry(item.document_id).or_default();
            *n += 1;
            *n <= PER_DOCUMENT
        })
        .take(SHOWN)
        .map(|(item, _)| item.id)
        .collect()
}

/// One authorized search. `args` supplies `$1` to `$9` of the constants above.
struct Search<'a> {
    db: &'a sqlx::PgPool,
    scoped: Scoped<'a>,
    kinds: &'a [Section],
    together: bool,
    words: Vec<String>,
}

#[derive(sqlx::FromRow)]
struct Place {
    document_id: Uuid,
    keyword: String,
    sections: Vec<Section>,
    pages: Vec<i32>,
}

impl Search<'_> {
    fn args(&self) -> Result<PgArguments, StatusCode> {
        let mut args = self.scoped.args()?;
        let patterns: Vec<String> = self.words.iter().map(|k| pattern(k)).collect();
        bind(
            &mut args,
            (!self.kinds.is_empty()).then(|| self.kinds.to_vec()),
        )?;
        bind(&mut args, self.words.clone())?;
        bind(&mut args, patterns)?;
        Ok(args)
    }

    async fn scope(&self) -> Result<Scope, StatusCode> {
        sqlx::query_as_with(
            &format!(
                "with {SCOPE}
                select count(*) as documents,
                  count(e.document_id) filter (where e.status = 'indexed') as indexed,
                  count(*) - count(e.document_id) filter (where e.status = 'indexed') as not_indexed,
                  coalesce(sum(e.withheld), 0)::bigint as withheld
                from scope s left join doxa.evidence_documents e on e.document_id = s.document_id"
            ),
            self.scoped.args()?,
        )
        .fetch_one(self.db)
        .await
        .map_err(unavailable)
    }

    async fn counts(&self) -> Result<Vec<KeywordCount>, StatusCode> {
        let mut counts: Vec<KeywordCount> = sqlx::query_as_with(
            &format!(
                "with {SCOPE}, {PASSAGES}
                select k.keyword, count(distinct x.document_id) as documents
                from {KEYWORDS} left join passages x on x.search_text ~ k.pattern
                group by k.keyword, k.n order by k.n"
            ),
            self.args()?,
        )
        .fetch_all(self.db)
        .await
        .map_err(unavailable)?;
        for count in &mut counts {
            count.also = alternatives(&count.keyword);
        }
        Ok(counts)
    }

    /// CVs with every keyword, and CVs with every keyword in one entry.
    async fn totals(&self) -> Result<(i64, i64), StatusCode> {
        sqlx::query_as_with(
            &format!(
                "with {SCOPE}, {PASSAGES}, {HITS}
                select
                  (select count(*) from (
                    select from hits group by document_id
                    having count(distinct n) = cardinality($8::text[])) t),
                  (select count(distinct document_id) from (
                    select document_id from hits where entry is not null
                    group by document_id, entry
                    having count(distinct n) = cardinality($8::text[])) t)"
            ),
            self.args()?,
        )
        .fetch_one(self.db)
        .await
        .map_err(unavailable)
    }

    /// Passages of the entries with the most keywords come first.
    async fn by_keyword(&self) -> Result<Vec<Ranked>, StatusCode> {
        sqlx::query_as_with(
            &format!(
                "with {SCOPE}, {PASSAGES}, {HITS}, held as (
                  select document_id, coalesce(entry, -1 - ordinal) as place,
                    count(distinct n) as keywords
                  from hits group by 1, 2)
                select h.id, h.document_id from hits h
                join held e on e.document_id = h.document_id
                  and e.place = coalesce(h.entry, -1 - h.ordinal)
                group by h.id, h.document_id, h.source_id, h.ordinal, e.keywords
                order by e.keywords desc, count(*) desc, min(h.n), h.source_id, h.ordinal, h.id
                limit {CANDIDATES}"
            ),
            self.args()?,
        )
        .fetch_all(self.db)
        .await
        .map_err(unavailable)
    }

    async fn by_meaning(&self, semantic: &Semantic) -> Result<Vec<Ranked>, StatusCode> {
        let pgvector: bool = sqlx::query_scalar(
            "select exists (select from information_schema.columns
              where table_schema = 'doxa' and table_name = 'evidence_passages'
                and column_name = 'vector')",
        )
        .fetch_one(self.db)
        .await
        .map_err(unavailable)?;
        let similarity = if pgvector {
            "1 - (x.vector operator(extensions.<=>) extensions.array_to_vector($10::real[], 1024, true))"
        } else {
            "doxa.evidence_similarity(x.embedding, $10::real[])"
        };
        let mut args = self.args()?;
        bind(&mut args, semantic.vector.clone())?;
        bind(&mut args, semantic.embedder.clone())?;
        bind(&mut args, semantic.min_similarity.clamp(0.0, 1.0) as f64)?;
        sqlx::query_as_with(
            &format!(
                "with {SCOPE}, {PASSAGES}
                select id, document_id from (
                  select x.id, x.document_id, x.source_id, x.ordinal, {similarity} as similarity
                  from passages x where x.embedder = $11
                  order by similarity desc limit {CANDIDATES}) t
                where similarity >= $12
                order by similarity desc, source_id, ordinal, id"
            ),
            args,
        )
        .fetch_all(self.db)
        .await
        .map_err(unavailable)
    }

    async fn compared_with(&self, embedder: &str) -> Result<bool, StatusCode> {
        let mut args = self.scoped.args()?;
        bind(&mut args, embedder.to_string())?;
        sqlx::query_scalar_with(
            &format!(
                "with {SCOPE}
                select exists (select from scope s join doxa.evidence_passages x
                  on x.document_id = s.document_id where x.embedder = $7)"
            ),
            args,
        )
        .fetch_one(self.db)
        .await
        .map_err(unavailable)
    }

    /// The chosen passages, in that order.
    async fn citations(&self, chosen: &[Uuid]) -> Result<Vec<Citation>, StatusCode> {
        let mut args = self.args()?;
        bind(&mut args, chosen.to_vec())?;
        let mut citations: Vec<Citation> = sqlx::query_as_with(
            &format!(
                "with {SCOPE}, {PASSAGES}
                select x.id, x.application_id, x.document_id, x.source_id, x.page, x.section,
                  x.entry, x.content as text, x.boxes, x.page_width, x.page_height,
                  array(select k.keyword from {KEYWORDS}
                    where x.search_text ~ k.pattern order by k.n) as keywords
                from passages x where x.id = any($10)"
            ),
            args,
        )
        .fetch_all(self.db)
        .await
        .map_err(unavailable)?;
        citations.sort_by_key(|c| chosen.iter().position(|id| *id == c.id));
        Ok(citations)
    }

    /// Where each keyword appears in the whole of these CVs.
    async fn places(&self, documents: &[Uuid]) -> Result<Vec<Place>, StatusCode> {
        let mut args = self.args()?;
        bind(&mut args, documents.to_vec())?;
        sqlx::query_as_with(
            &format!(
                "with {SCOPE}
                select x.document_id, k.keyword, array_agg(distinct x.section) as sections,
                  array_agg(distinct x.page order by x.page) as pages
                from scope s join doxa.evidence_passages x on x.document_id = s.document_id
                join {KEYWORDS} on x.search_text ~ k.pattern
                where x.document_id = any($10)
                group by x.document_id, k.keyword, k.n order by k.n"
            ),
            args,
        )
        .fetch_all(self.db)
        .await
        .map_err(unavailable)
    }

    /// The entries of these CVs that contain every keyword.
    async fn combined(&self, documents: &[Uuid]) -> Result<HashSet<(Uuid, i32)>, StatusCode> {
        let mut args = self.args()?;
        bind(&mut args, documents.to_vec())?;
        let entries: Vec<(Uuid, i32)> = sqlx::query_as_with(
            &format!(
                "with {SCOPE}, {PASSAGES}, {HITS}
                select document_id, entry from hits
                where document_id = any($10) and entry is not null
                group by document_id, entry
                having count(distinct n) = cardinality($8::text[])"
            ),
            args,
        )
        .fetch_all(self.db)
        .await
        .map_err(unavailable)?;
        Ok(entries.into_iter().collect())
    }

    /// Marks the citations whose entry holds every keyword, and assesses each
    /// cited CV over its whole text, not only the citations.
    async fn assess(&self, citations: &mut [Citation]) -> Result<Vec<Finding>, StatusCode> {
        let mut documents: Vec<(Uuid, Uuid, Option<String>)> = Vec::new();
        for c in citations.iter() {
            if !documents.iter().any(|d| d.0 == c.document_id) {
                documents.push((c.document_id, c.application_id, c.source_id.clone()));
            }
        }
        let ids: Vec<Uuid> = documents.iter().map(|d| d.0).collect();
        let entries = self.combined(&ids).await?;
        for c in citations.iter_mut() {
            c.combined = c
                .entry
                .is_some_and(|e| entries.contains(&(c.document_id, e)));
        }
        let mut grouped: BTreeMap<Uuid, Vec<KeywordPlaces>> = BTreeMap::new();
        for place in self.places(&ids).await? {
            grouped
                .entry(place.document_id)
                .or_default()
                .push(KeywordPlaces {
                    keyword: place.keyword,
                    sections: place.sections,
                    pages: place.pages,
                });
        }
        Ok(documents
            .into_iter()
            .map(|(document_id, application_id, source_id)| {
                let found = grouped.remove(&document_id).unwrap_or_default();
                let one_entry = entries.iter().any(|(d, _)| *d == document_id);
                let assessment = self.assessment(&found, one_entry);
                Finding {
                    application_id,
                    document_id,
                    source_id,
                    assessment,
                    matches: assessment == Assessment::Together
                        || (assessment == Assessment::Separate && !self.together),
                    missing: self
                        .words
                        .iter()
                        .filter(|w| !found.iter().any(|f| f.keyword == **w))
                        .cloned()
                        .collect(),
                    found,
                }
            })
            .collect())
    }

    fn assessment(&self, found: &[KeywordPlaces], one_entry: bool) -> Assessment {
        let wanted = |s: &Section| self.kinds.is_empty() || self.kinds.contains(s);
        let held = found
            .iter()
            .filter(|f| f.sections.iter().any(wanted))
            .count();
        if held == 0 {
            Assessment::Similar
        } else if held < self.words.len() {
            Assessment::Partial
        } else if one_entry || self.words.len() == 1 {
            Assessment::Together
        } else {
            Assessment::Separate
        }
    }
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
    let given = query.keywords.as_ref().map_or(0, Vec::len);
    if length == 0 || length > MAX_QUESTION || given > MAX_KEYWORDS * 2 {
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
    let search = Search {
        db: &state.db,
        scoped: Scoped {
            user: &user,
            campaign: Some(campaign),
            application: query.application,
            status: query.status,
            version: query.version,
        },
        kinds: &query.kinds,
        together: query.together,
        words: keywords(&query),
    };
    let scope = search.scope().await?;
    if query.application.is_some() && scope.documents == 0 {
        return Err(StatusCode::NOT_FOUND);
    }
    let (by_meaning, semantic) = match &query.semantic {
        Some(s) => (
            search.by_meaning(s).await?,
            search.compared_with(&s.embedder).await?,
        ),
        None => (Vec::new(), false),
    };
    let chosen = fuse(&[&search.by_keyword().await?, &by_meaning]);
    let mut citations = search.citations(&chosen).await?;
    for citation in &mut citations {
        citation.semantic = by_meaning.iter().any(|r| r.id == citation.id);
    }
    let findings = search.assess(&mut citations).await?;
    let (all_keywords, combined) = search.totals().await?;
    Ok(Json(EvidenceResults {
        counts: search.counts().await?,
        keywords: search.words,
        semantic,
        scope,
        all_keywords,
        combined,
        citations,
        findings,
    }))
}
