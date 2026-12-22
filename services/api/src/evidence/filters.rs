//! Turns a recruiter's question into search filters they can edit. Rules read
//! English and French. The AI service may suggest a better reading, which is
//! kept only where the question supports it. Filters narrow what is searched
//! and shown. They never touch an application or a decision.
use super::{
    MAX_QUESTION, Section, reader,
    terms::{clean, is_field, word_char},
    unavailable, visible,
};
use crate::{AppState, applications::ApplicationStatus};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

pub(super) const MAX_KEYWORDS: usize = 6;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, ToSchema)]
pub(crate) struct Filters {
    /// Exact keywords or phrases, in the question's words.
    pub(super) keywords: Vec<String>,
    /// Only these kinds of evidence. All when empty.
    kinds: Vec<Section>,
    /// The keywords must appear in one job, course or project.
    together: bool,
    status: Option<ApplicationStatus>,
    version: Option<i32>,
}

#[derive(Deserialize, ToSchema)]
pub(crate) struct FilterQuery {
    #[schema(min_length = 1, max_length = 500)]
    question: String,
    /// A model's reading of the question. What the question does not support is dropped.
    suggested: Option<Filters>,
}

const STOP: &str = "a about after all also an and ans any anyone applicant applicants application \
    applications are as at au aux avec be been both but by can candidat candidate candidates candidats \
    candidature candidatures ce ces cherche combien cv cvs dans de deja des did do does du en est \
    et etape experience experiences find for from give had has have how il in inside is it know \
    knows la le les leur list mais mention mentioned mentioning mentionne mentionnent mentions montre \
    montrer more ne of on ont only or ou par people person plus pour profil profile profiles \
    profils project projects projet projets qu que quel quelle quelles quels qui real reel resume \
    resumes seulement show skill skills competence competences someone sont stage sur that the \
    their them these they this to trouve trouver un une unrelated us use used uses using utilise \
    utilisee utilisees utilises utilisent utiliser version was we were what where whether which who whose with within \
    year years annee annees chez no yes me i je nous not";

/// What a person did with a skill, which is rarely the skill itself.
const VERBS: &str = "applied apply attended built completed connaissent connait did do done \
    familiar fait faite faites follow followed font gere gerer had handled holds led maitrise \
    maitrisent made manage managed obtained obtenu pratique pratiquent prepare prepared preparent \
    qualified qualifie qualifies realise realisent run speak studied suivi suivent take taken \
    taught took understand work write writes written wrote";

const NEGATORS: &str = "not no without excluding exclude except hors sans pas sauf excepte exclure \
    rather instead plutot lieu";
/// After a negation, "not only in training" rules nothing in or out.
const ONLY: &str = "only just seulement uniquement";
/// Words after which a negation no longer applies.
const RESUME: &str = "but mais only seulement with avec that who which qui mention mentions \
    mentionnent";

const WORK: &str = "professional professionally professionnel professionnels professionnelle \
    professionnelles professionnellement work worked working works job jobs employment employed \
    travail travaille travaillent emploi emplois poste postes internship internships";
const COURSES: &str = "training trainings trained course courses certification certifications \
    certified certificate certificates certificat certificats certifie certifies degree degrees \
    diploma diplomas diplome diplomes formation formations cours education etudes";
const DECLARED: &str = "declared listed declare declaree declares declarees liste listee listes \
    listees";
const PROJECT: &str = "project projects projet projets";
const OWN_PROJECT: &str = "personal academic side separate student school university personnel \
    personnels academique academiques universitaire universitaires etudiant etudiants scolaire \
    scolaires";
const HACKATHONS: &str = "hackathon hackathons portfolio";

const TOGETHER: &str = "together combined combining combination combine combines combinee \
    combinees ensemble conjointement jointly";
const SAME: &str = "same meme memes";
const LINKS: &str = "in within for on at inside dans en chez pour sur";
const BREAKS: &str = "and et or ou";

const RECEIVED: &str = "received recu recus recue recues";
const STAGES: &[(ApplicationStatus, &str)] = &[
    (ApplicationStatus::Received, RECEIVED),
    (
        ApplicationStatus::Deferred,
        "deferred differe differes differee differees",
    ),
    (
        ApplicationStatus::Shortlisted,
        "shortlisted preselectionne preselectionnes preselectionnee preselectionnees",
    ),
    (
        ApplicationStatus::Rejected,
        "rejected rejete rejetes rejetee rejetees",
    ),
    (
        ApplicationStatus::Forwarded,
        "forwarded transmis transmise transmises",
    ),
];
const APPLICANTS: &str = "candidate candidates applicant applicants application applications cv \
    cvs candidat candidats candidature candidatures stage etape";
const BEING: &str = "were are been sont ete already deja";

fn has(list: &str, word: &str) -> bool {
    list.split_whitespace().any(|w| w == word)
}

struct Token<'a> {
    raw: &'a str,
    word: String,
    /// Punctuation separates it from the token before.
    breaks: bool,
}

fn tokens(text: &str) -> Vec<Token<'_>> {
    let inside = |c: char| c.is_alphanumeric() || (word_char(c) && c != '.') || c == '-';
    let mut found = Vec::new();
    let mut breaks = true;
    let mut rest = text;
    while let Some(start) = rest.find(inside) {
        breaks |= rest[..start].contains([',', ';', ':', '.', '?', '!', '(', ')']);
        rest = &rest[start..];
        // A full stop belongs to the word only between two characters, as in node.js.
        let end = rest
            .char_indices()
            .find(|(i, c)| {
                !(inside(*c) || (*c == '.' && rest[i + 1..].chars().next().is_some_and(inside)))
            })
            .map_or(rest.len(), |(i, _)| i);
        let raw = rest[..end].trim_matches('-');
        if let Some(word) = clean(raw) {
            found.push(Token { raw, word, breaks });
            breaks = false;
        }
        rest = &rest[end..];
    }
    found
}

/// What the words of a question state.
#[derive(Default)]
struct Reading {
    filters: Filters,
    /// Runs of words a suggested keyword may quote, negated words left out.
    quotable: Vec<Vec<String>>,
}

fn kind_of(tokens: &[Token], i: usize, negated: bool) -> Option<Section> {
    let word = tokens[i].word.as_str();
    let near = |n: Option<usize>| n.and_then(|n| tokens.get(n)).map_or("", |t| &t.word);
    let own = has(OWN_PROJECT, near(i.checked_sub(1))) || has(OWN_PROJECT, near(Some(i + 1)));
    if has(SAME, near(i.checked_sub(1))) {
        None
    } else if has(WORK, word) {
        Some(Section::Experience)
    } else if has(COURSES, word) {
        Some(Section::Training)
    } else if has(DECLARED, word) {
        Some(Section::Skills)
    } else if has(HACKATHONS, word) || (has(PROJECT, word) && (own || negated)) {
        Some(Section::Projects)
    } else {
        None
    }
}

/// A stage counts only when it describes applications: "shortlisted
/// candidates", not "received training".
fn stage_of(tokens: &[Token], i: usize) -> Option<ApplicationStatus> {
    let word = tokens[i].word.as_str();
    let (status, _) = STAGES.iter().find(|(_, words)| has(words, word))?;
    let before = i.checked_sub(1).map_or("", |n| &tokens[n].word);
    let after = tokens.get(i + 1).map_or("", |t| &t.word);
    let described = has(APPLICANTS, after)
        || has("stage etape", before)
        || (word != "received" && (has(APPLICANTS, before) || has(BEING, before)));
    described.then_some(*status)
}

fn version_of(tokens: &[Token], i: usize) -> Option<i32> {
    let word = &tokens[i].word;
    let digits = match i.checked_sub(1).map(|n| tokens[n].word.as_str()) {
        Some("version") => word.strip_prefix('v').unwrap_or(word),
        _ => word.strip_prefix('v')?,
    };
    digits.parse().ok().filter(|n| *n > 0)
}

/// Filler, or a word already read as a filter.
fn ignored(token: &Token) -> bool {
    let word = token.word.as_str();
    let listed = [
        STOP,
        VERBS,
        NEGATORS,
        WORK,
        COURSES,
        DECLARED,
        PROJECT,
        OWN_PROJECT,
        HACKATHONS,
        TOGETHER,
        SAME,
        LINKS,
    ];
    listed.iter().any(|list| has(list, word))
        || STAGES.iter().any(|(_, words)| has(words, word))
        || word.bytes().all(|b| b.is_ascii_digit())
        || word
            .strip_prefix('v')
            .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
        // One letter is a language only when written like one: "R", not "a r".
        || (word.len() < 2 && token.raw != "R")
}

fn interpret(question: &str) -> Reading {
    let tokens = tokens(question);
    let mut reading = Reading::default();
    let (mut wanted, mut excluded) = (Vec::new(), Vec::new());
    let mut found: Vec<Vec<&str>> = Vec::new();
    let (mut negated, mut linked, mut open, mut together) = (false, false, false, false);
    let (mut after_keyword, mut besides) = (false, false);
    for (i, token) in tokens.iter().enumerate() {
        let word = token.word.as_str();
        if token.breaks {
            (negated, linked, open, after_keyword) = (false, false, false, false);
            besides = false;
            reading.quotable.push(Vec::new());
        }
        besides = (besides || (negated && has(ONLY, word))) && !has("but mais", word);
        if has(NEGATORS, word) {
            negated = true;
            reading.quotable.push(Vec::new());
        } else if has(RESUME, word) {
            negated = false;
            reading.quotable.push(Vec::new());
        }
        if !negated && let Some(quote) = reading.quotable.last_mut() {
            quote.extend(word.split(' ').map(String::from));
        }

        if besides {
            // The kinds that follow are neither asked for nor excluded.
        } else if let Some(kind) = kind_of(&tokens, i, negated) {
            let kinds = if negated { &mut excluded } else { &mut wanted };
            kinds.push(kind);
        } else if !negated && has("project projet", word) {
            together = true;
        }
        if !negated {
            together |= has(TOGETHER, word)
                || (has(SAME, word) && tokens.get(i + 1).is_some_and(|t| ignored(t)));
            if let Some(status) = stage_of(&tokens, i) {
                reading.filters.status = Some(status);
            }
            // "Angular v2" names a tool, "V2 candidates" a profile version.
            if !after_keyword && let Some(version) = version_of(&tokens, i) {
                reading.filters.version = Some(version);
            }
        }

        if ignored(token) || negated {
            // "Python in banking" asks for one use, "Python and banking" for both terms.
            linked = (linked || (has(LINKS, word) && !found.is_empty())) && !has(BREAKS, word);
            open = false;
            after_keyword &= word == "version";
            continue;
        }
        let capital = token.raw.chars().next().is_some_and(char::is_uppercase);
        match found.last_mut() {
            Some(run)
                if (open && capital)
                    || (after_keyword
                        && clean(&format!("{} {}", run.join(" "), token.raw))
                            .is_some_and(|phrase| is_field(&phrase))) =>
            {
                run.push(token.raw)
            }
            _ => {
                together |= linked;
                found.push(vec![token.raw]);
            }
        }
        (linked, open, after_keyword) = (false, capital, true);
    }
    reading.filters.keywords = distinct(found.iter().map(|run| run.join(" ")));
    reading.filters.kinds = kinds(&wanted, &excluded);
    reading.filters.together = together;
    reading
}

fn distinct(keywords: impl Iterator<Item = String>) -> Vec<String> {
    let mut seen: Vec<String> = Vec::new();
    let mut kept = Vec::new();
    for keyword in keywords {
        if let Some(word) = clean(&keyword)
            && !seen.contains(&word)
            && kept.len() < MAX_KEYWORDS
        {
            seen.push(word);
            kept.push(keyword);
        }
    }
    kept
}

/// The kinds asked for. With exclusions only, the others.
fn kinds(wanted: &[Section], excluded: &[Section]) -> Vec<Section> {
    use Section::*;
    if wanted.is_empty() && excluded.is_empty() {
        return Vec::new();
    }
    [Experience, Projects, Training, Skills]
        .into_iter()
        .filter(|k| !excluded.contains(k) && (wanted.is_empty() || wanted.contains(k)))
        .collect()
}

/// The filters the question itself states, without a model.
pub(super) fn from_question(question: &str) -> Filters {
    combine(question, None)
}

fn combine(question: &str, suggested: Option<Filters>) -> Filters {
    let Reading {
        mut filters,
        quotable,
    } = interpret(question);
    if let Some(suggested) = suggested {
        let quoted = |keyword: &String| {
            let words: Vec<String> = tokens(keyword)
                .iter()
                .flat_map(|t| t.word.split(' ').map(String::from).collect::<Vec<_>>())
                .collect();
            tokens(keyword).iter().any(|t| !ignored(t))
                && quotable
                    .iter()
                    .any(|q| q.windows(words.len()).any(|w| w == words))
        };
        let supported = distinct(suggested.keywords.into_iter().filter(quoted));
        if !supported.is_empty() {
            filters.keywords = supported;
        }
        // Explicit words win. Otherwise a paraphrase such as "on the client's
        // premises" may still mean work experience.
        if filters.kinds.is_empty() {
            filters.kinds = kinds(&suggested.kinds, &[]);
        }
        filters.together |= suggested.together;
        filters.status = filters.status.or(suggested.status.filter(|s| {
            let words = STAGES.iter().find(|(status, _)| status == s);
            quotable
                .iter()
                .flatten()
                .any(|w| words.is_some_and(|(_, words)| has(words, w)))
        }));
    }
    filters.together &= filters.keywords.len() > 1;
    filters
}

/// Reads a question as filters for one campaign the caller may search.
#[utoipa::path(post, path = "/v1/campaigns/{id}/evidence/filters", operation_id = "read_evidence_filters", params(("id" = Uuid, Path)), request_body = FilterQuery, responses((status = 200, body = Filters), (status = 400), (status = 401), (status = 403), (status = 404), (status = 503)))]
pub(crate) async fn read(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(campaign): Path<Uuid>,
    Json(query): Json<FilterQuery>,
) -> Result<Json<Filters>, StatusCode> {
    let user = reader(&state, &headers).await?;
    let length = query.question.trim().chars().count();
    if length == 0 || length > MAX_QUESTION {
        return Err(StatusCode::BAD_REQUEST);
    }
    if !visible(&state, &user, campaign).await? {
        return Err(StatusCode::NOT_FOUND);
    }
    let latest: i32 =
        sqlx::query_scalar("select profile_version from doxa.campaigns where id = $1")
            .bind(campaign)
            .fetch_one(&state.db)
            .await
            .map_err(unavailable)?;
    let mut filters = combine(&query.question, query.suggested);
    filters.version = filters.version.filter(|v| *v <= latest);
    Ok(Json(filters))
}

#[cfg(test)]
mod tests {
    use super::*;
    use Section::*;

    fn read(question: &str) -> (Vec<String>, Vec<Section>, bool) {
        let f = from_question(question);
        (f.keywords, f.kinds, f.together)
    }

    fn words(list: &[&str]) -> Vec<String> {
        list.iter().map(|w| w.to_string()).collect()
    }

    #[test]
    fn professional_work_is_read_apart_from_training_and_projects() {
        let banking = words(&["Python", "banking"]);
        for question in [
            "Who has professional Python work in banking?",
            "Professional Python work in banking, not training or unrelated projects",
            "Who used Python in banking at work rather than in a course?",
        ] {
            assert_eq!(
                read(question),
                (banking.clone(), vec![Experience], true),
                "{question}"
            );
        }
        for question in [
            "Qui a une expérience professionnelle de Python dans la banque ?",
            "Expérience professionnelle Python en banque, hors formation et projets personnels",
        ] {
            assert_eq!(
                read(question),
                (words(&["Python", "banque"]), vec![Experience], true),
                "{question}"
            );
        }
        assert_eq!(
            read("Python certifications"),
            (words(&["Python"]), vec![Training], false)
        );
        assert_eq!(
            read("Projets académiques avec Power BI"),
            (words(&["Power BI"]), vec![Projects], false)
        );
        assert_eq!(
            read("Python sans formation"),
            (
                words(&["Python"]),
                vec![Experience, Projects, Skills],
                false
            )
        );
    }

    #[test]
    fn filler_verbs_and_split_phrases_do_not_become_keywords() {
        for (question, keywords, kinds) in [
            ("Who followed a Python course?", ["Python"], vec![Training]),
            ("Qui connaît Salesforce ?", ["Salesforce"], vec![]),
            (
                "Which CVs mention machine learning?",
                ["machine learning"],
                vec![],
            ),
            (
                "Power BI at work, not only in training",
                ["Power BI"],
                vec![Experience],
            ),
            (
                "Power BI au travail, pas seulement en formation",
                ["Power BI"],
                vec![Experience],
            ),
            (
                "Not only training but professional SQL",
                ["SQL"],
                vec![Experience],
            ),
        ] {
            assert_eq!(
                read(question),
                (words(&keywords), kinds, false),
                "{question}"
            );
        }
    }

    #[test]
    fn combined_use_needs_two_terms_and_a_stated_link() {
        assert_eq!(
            read(
                "Which CVs mention Power BI and banking? Show whether Power BI was used on the banking project."
            ),
            (words(&["Power BI", "banking"]), vec![], true)
        );
        assert!(read("SQL et Power BI dans le même projet").2);
        assert!(!read("Which CVs mention Power BI and banking?").2);
        assert!(!read("Python used on the same project").2);
        assert_eq!(
            read("Quels CV mentionnent SQL et la finance ?").0,
            ["SQL", "finance"]
        );
        assert_eq!(
            read("Python but not Java, with node.js and R").0,
            ["Python", "node.js", "R"]
        );
    }

    #[test]
    fn stage_and_version_are_read_only_when_they_describe_applications() {
        let read = |q| {
            let f = from_question(q);
            (f.status, f.version)
        };
        assert_eq!(
            read("Shortlisted candidates on V2 with SQL"),
            (Some(ApplicationStatus::Shortlisted), Some(2))
        );
        assert_eq!(
            read("Candidats présélectionnés sous la version 1 avec SQL"),
            (Some(ApplicationStatus::Shortlisted), Some(1))
        );
        assert_eq!(
            read("Applicants who received training in Angular v2"),
            (None, None)
        );
    }

    #[test]
    fn a_suggestion_survives_only_where_the_question_supports_it() {
        let suggest = |question: &str, keywords: &[&str], kinds: Vec<Section>, status| {
            let suggested = Filters {
                keywords: words(keywords),
                kinds,
                status,
                version: Some(9),
                ..Filters::default()
            };
            combine(question, Some(suggested))
        };
        let read = suggest(
            "Who did machine learning on client premises, not Java?",
            &["machine learning", "Kubernetes", "Java", "client machine"],
            vec![Experience, Other],
            Some(ApplicationStatus::Rejected),
        );
        assert_eq!(
            read,
            Filters {
                keywords: words(&["machine learning"]),
                kinds: vec![Experience],
                ..Filters::default()
            }
        );
        // The question's own words win over the model.
        let read = suggest("Python training", &["Spark"], vec![Experience], None);
        assert_eq!(
            (read.keywords, read.kinds),
            (words(&["Python"]), vec![Training])
        );
    }
}
