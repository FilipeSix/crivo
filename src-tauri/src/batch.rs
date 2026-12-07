use std::collections::HashSet;
use std::sync::OnceLock;

use regex::Regex;
use url::Url;

use crate::models::MaterialFormat;
use crate::sources::{canonical_url, is_safe_http_url};

pub const MAX_BATCH_URLS: usize = 30;
pub const BATCH_CONCURRENCY: usize = 5;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExtractedUrls {
    pub unique_urls: Vec<String>,
    pub duplicate_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreparedBatch {
    pub urls_to_inspect: Vec<String>,
    pub total_extracted: usize,
    pub skipped_duplicates: usize,
    pub skipped_already_saved: usize,
    pub truncated_count: usize,
}

fn url_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"(?i)https?://[^\s<>"'`]+"#).expect("valid batch URL regex")
    })
}

fn trim_url_trailing_punctuation(raw: &str) -> String {
    let mut s = raw.replace("&amp;", "&");
    loop {
        let Some(last) = s.chars().last() else {
            break;
        };
        if matches!(last, '.' | ',' | ';' | ':' | '!' | '?' | '\'' | '"') {
            s.pop();
            continue;
        }
        let unmatched_closer = match last {
            ')' => s.matches(')').count() > s.matches('(').count(),
            ']' => s.matches(']').count() > s.matches('[').count(),
            '}' => s.matches('}').count() > s.matches('{').count(),
            _ => false,
        };
        if unmatched_closer {
            s.pop();
            continue;
        }
        break;
    }
    s
}

pub fn extract_batch_urls(raw_input: &str) -> ExtractedUrls {
    let mut seen = HashSet::new();
    let mut unique_urls = Vec::new();
    let mut duplicate_count = 0usize;

    for m in url_regex().find_iter(raw_input) {
        let cleaned = trim_url_trailing_punctuation(m.as_str());
        if !is_safe_http_url(&cleaned) {
            continue;
        }
        let canon = canonical_url(&cleaned);
        if seen.insert(canon) {
            unique_urls.push(cleaned);
        } else {
            duplicate_count += 1;
        }
    }

    ExtractedUrls {
        unique_urls,
        duplicate_count,
    }
}

pub fn prepare_batch_urls(
    raw_input: &str,
    saved_canonical: &HashSet<String>,
    skip_already_saved: bool,
) -> PreparedBatch {
    let extracted = extract_batch_urls(raw_input);
    let total_extracted = extracted.unique_urls.len();

    let mut eligible = Vec::with_capacity(total_extracted);
    let mut skipped_already_saved = 0usize;

    for url in extracted.unique_urls {
        if skip_already_saved && saved_canonical.contains(&canonical_url(&url)) {
            skipped_already_saved += 1;
            continue;
        }
        eligible.push(url);
    }

    let truncated_count = eligible.len().saturating_sub(MAX_BATCH_URLS);
    eligible.truncate(MAX_BATCH_URLS);

    PreparedBatch {
        urls_to_inspect: eligible,
        total_extracted,
        skipped_duplicates: extracted.duplicate_count,
        skipped_already_saved,
        truncated_count,
    }
}

pub fn infer_format_from_url(url_str: &str) -> MaterialFormat {
    let Ok(parsed) = Url::parse(url_str) else {
        return MaterialFormat::Guide;
    };
    let host = parsed.host_str().unwrap_or_default().to_lowercase();
    let path = parsed.path().to_lowercase();

    if host == "youtube.com" || host.ends_with(".youtube.com") || host == "youtu.be" {
        return MaterialFormat::Video;
    }
    if path.ends_with(".pdf")
        || ((host == "arxiv.org" || host.ends_with(".arxiv.org"))
            && (path.starts_with("/abs/") || path.starts_with("/pdf/")))
    {
        return MaterialFormat::Pdf;
    }
    MaterialFormat::Guide
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sources::canonical_url;

    #[test]
    fn extracts_markdown_html_and_bare_urls_preserving_balanced_parens() {
        let raw = r#"
            Veja [Rust](https://en.wikipedia.org/wiki/Rust_(programming_language)).
            <DT><A HREF="https://doc.rust-lang.org/book/">The Book</A>
            <A HREF="javascript:void(0)">Ignore</A>
            <A HREF="chrome://bookmarks">Ignore2</A>
            <A HREF="file:///C:/secret.txt">Ignore3</A>
            <A HREF="https://doc.rust-lang.org/book/#ch1">Dup Book</A>
            Confira tambem https://youtu.be/dQw4w9WgXcQ, e (https://arxiv.org/abs/2301.00001)!
            <A HREF="https://www.youtube.com/watch?v=abc123&amp;t=30">HTML Amp</A>
        "#;
        let out = extract_batch_urls(raw);
        assert_eq!(
            out.unique_urls,
            vec![
                "https://en.wikipedia.org/wiki/Rust_(programming_language)",
                "https://doc.rust-lang.org/book/",
                "https://youtu.be/dQw4w9WgXcQ",
                "https://arxiv.org/abs/2301.00001",
                "https://www.youtube.com/watch?v=abc123&t=30",
            ]
        );
        assert_eq!(out.duplicate_count, 1);
    }

    #[test]
    fn applies_skip_already_saved_before_30_url_cap() {
        let raw = (1..=40)
            .map(|i| format!("https://example.com/article-{}", i))
            .collect::<Vec<_>>()
            .join("\n");
        let saved: HashSet<String> = (1..=15)
            .map(|i| canonical_url(&format!("https://example.com/article-{}", i)))
            .collect();

        let prep = prepare_batch_urls(&raw, &saved, true);
        assert_eq!(prep.total_extracted, 40);
        assert_eq!(prep.skipped_already_saved, 15);
        assert_eq!(prep.truncated_count, 0);
        assert_eq!(prep.urls_to_inspect.len(), 25);
        assert_eq!(prep.urls_to_inspect[0], "https://example.com/article-16");

        let prep_all = prepare_batch_urls(&raw, &saved, false);
        assert_eq!(prep_all.skipped_already_saved, 0);
        assert_eq!(prep_all.urls_to_inspect.len(), 30);
        assert_eq!(prep_all.truncated_count, 10);
    }

    #[test]
    fn infers_format_from_url_for_fallbacks() {
        assert_eq!(
            infer_format_from_url("https://youtu.be/abc"),
            MaterialFormat::Video
        );
        assert_eq!(
            infer_format_from_url("https://arxiv.org/abs/2401.12345"),
            MaterialFormat::Pdf
        );
        assert_eq!(
            infer_format_from_url("https://site.org/paper.pdf"),
            MaterialFormat::Pdf
        );
        assert_eq!(
            infer_format_from_url("https://docs.rs/tokio"),
            MaterialFormat::Guide
        );
    }
}
