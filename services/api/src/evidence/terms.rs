//! Keywords as the search compares them: folded, matched as whole words, and
//! with the same term in the other language for common business fields.
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

/// Lower case without accents, as the indexer stores `search_text`.
pub fn fold(text: &str) -> String {
    let lower = text.to_lowercase().replace('œ', "oe").replace('æ', "ae");
    let bare: String = lower.nfkd().filter(|c| !is_combining_mark(*c)).collect();
    bare.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub(super) fn word_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '+' | '#' | '.')
}

/// A keyword reduced to safe characters, or None.
pub(super) fn clean(keyword: &str) -> Option<String> {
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

/// Business fields named differently in English and French. A keyword from one
/// row also finds the others, singular or plural.
const SAME_FIELD: &[&[&str]] = &[
    &["banking", "bank", "banque", "bancaire"],
    &["insurance", "assurances"],
    &["accounting", "comptabilite", "comptable"],
    &["financial", "financier", "financiere"],
    &["health", "healthcare", "sante"],
    &["energy", "energie"],
    &["telecom", "telecommunication"],
    &["human resources", "ressources humaines"],
    &["statistics", "statistique"],
    &["machine learning", "apprentissage automatique"],
];

fn same_term(term: &str, keyword: &str) -> bool {
    term == keyword || format!("{term}s") == keyword
}

fn field_of(keyword: &str) -> Option<&'static [&'static str]> {
    SAME_FIELD
        .iter()
        .find(|row| row.iter().any(|term| same_term(term, keyword)))
        .copied()
}

/// A cleaned phrase that names one of the fields, such as "machine learning".
pub(super) fn is_field(phrase: &str) -> bool {
    field_of(phrase).is_some()
}

/// The other terms a cleaned keyword is searched as.
pub(super) fn alternatives(keyword: &str) -> Vec<String> {
    field_of(keyword)
        .unwrap_or_default()
        .iter()
        .filter(|term| !same_term(term, keyword))
        .map(|term| term.to_string())
        .collect()
}

/// A POSIX pattern matching the keyword or an alternative as whole words, any
/// spacing between them.
pub(super) fn pattern(keyword: &str) -> String {
    let words = |term: &str| {
        term.split(' ')
            .map(|w| w.replace('+', "\\+").replace('.', "\\."))
            .collect::<Vec<_>>()
            .join("[^a-z0-9+#]+")
    };
    let mut terms = vec![words(keyword)];
    terms.extend(alternatives(keyword).iter().map(|t| words(t) + "s?"));
    format!("(^|[^a-z0-9+#])({})($|[^a-z0-9+#])", terms.join("|"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keywords_are_folded_and_matched_as_whole_words_in_both_languages() {
        assert_eq!(clean("  Éléments C++ "), Some("elements c++".into()));
        assert_eq!(clean("!!"), None);
        assert_eq!(
            fold("Expérience  BANCAIRE œuvre"),
            "experience bancaire oeuvre"
        );
        assert_eq!(
            pattern("c++ bi"),
            "(^|[^a-z0-9+#])(c\\+\\+[^a-z0-9+#]+bi)($|[^a-z0-9+#])"
        );
        assert_eq!(alternatives("banques"), ["banking", "bank", "bancaire"]);
        assert_eq!(
            pattern("sante"),
            "(^|[^a-z0-9+#])(sante|healths?|healthcares?)($|[^a-z0-9+#])"
        );
        assert!(alternatives("python").is_empty());
    }
}
