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

fn href_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"(?i)href\s*=\s*(?:"([^"]*)"|'([^']*)')"#).expect("valid href regex")
    })
}

fn markdown_link_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"\[[^\]]*\]\((https?://[^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)"#)
            .expect("valid markdown link regex")
    })
}

fn bare_url_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r#"(?i)https?://[^\s<>"'`]+"#).expect("valid bare URL regex")
    })
}

fn blank_span(buf: &mut [u8], start: usize, end: usize) {
    for b in &mut buf[start..end] {
        *b = b' ';
    }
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

fn split_bare_csv_urls(token: &str, base_offset: usize) -> Vec<(usize, String)> {
    // Split chained CSV URLs like "https://a.com,https://b.com"
    let mut parts: Vec<(usize, &str)> = Vec::new();
    let lower = token.to_ascii_lowercase();
    let mut seg_start = 0usize;
    let bytes = lower.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b','
            && (lower[i + 1..].starts_with("http://") || lower[i + 1..].starts_with("https://"))
        {
            parts.push((base_offset + seg_start, &token[seg_start..i]));
            seg_start = i + 1;
        }
        i += 1;
    }
    parts.push((base_offset + seg_start, &token[seg_start..]));

    // For each segment without a query string, stop at the first comma (CSV column delimiter like "https://a.com/,rust")
    parts
        .into_iter()
        .map(|(off, seg)| {
            let sliced = if !seg.contains('?') {
                seg.split(',').next().unwrap_or(seg)
            } else {
                seg
            };
            (off, sliced.to_string())
        })
        .collect()
}

pub fn extract_batch_urls(raw_input: &str) -> ExtractedUrls {
    let mut masked = raw_input.as_bytes().to_vec();
    let mut found: Vec<(usize, String)> = Vec::new();

    // 1. HTML href="..." / href='...' — keep only http(s) targets and mask ALL href attributes
    //    so javascript:/chrome:/place: bookmarklets never leak inner http(s) substrings.
    let pass1_text = String::from_utf8_lossy(&masked).into_owned();
    for cap in href_regex().captures_iter(&pass1_text) {
        let full = cap.get(0).unwrap();
        let val = cap
            .get(1)
            .or_else(|| cap.get(2))
            .map(|m| m.as_str().trim())
            .unwrap_or("");
        let lower_val = val.to_ascii_lowercase();
        if lower_val.starts_with("http://") || lower_val.starts_with("https://") {
            found.push((full.start(), val.to_string()));
        }
        blank_span(&mut masked, full.start(), full.end());
    }

    // 2. Markdown [label](url) — extract target URL (supporting balanced parens) and mask entire span
    //    so [https://...](https://...) is neither merged nor double-counted.
    let pass2_text = String::from_utf8_lossy(&masked).into_owned();
    for cap in markdown_link_regex().captures_iter(&pass2_text) {
        let full = cap.get(0).unwrap();
        if let Some(url_m) = cap.get(1) {
            found.push((full.start(), url_m.as_str().to_string()));
        }
        blank_span(&mut masked, full.start(), full.end());
    }

    // 3. Remaining bare URLs (handling CSV comma delimiters while preserving query-string commas).
    let pass3_text = String::from_utf8_lossy(&masked).into_owned();
    for m in bare_url_regex().find_iter(&pass3_text) {
        found.extend(split_bare_csv_urls(m.as_str(), m.start()));
    }

    found.sort_by_key(|(offset, _)| *offset);

    let mut seen = HashSet::new();
    let mut unique_urls = Vec::new();
    let mut duplicate_count = 0usize;

    for (_, raw) in found {
        let cleaned = trim_url_trailing_punctuation(&raw);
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

    #[test]
    fn handles_csv_rows_markdown_url_anchor_and_bookmarklets() {
        let raw = r#"
            Title,https://doc.rust-lang.org/book/,rust
            https://a.example.com/guide,https://b.example.com/notes
            [https://tokio.rs/tokio/tutorial](https://tokio.rs/tokio/tutorial)
            <DT><A HREF="javascript:window.open('https://web.archive.org/save/')">Archive</A>
            <DT><A HREF="place:sort=8&maxResults=10">Most Visited</A>
            https://example.org/search?tags=rust,async
        "#;
        let out = extract_batch_urls(raw);
        assert_eq!(
            out.unique_urls,
            vec![
                "https://doc.rust-lang.org/book/",
                "https://a.example.com/guide",
                "https://b.example.com/notes",
                "https://tokio.rs/tokio/tutorial",
                "https://example.org/search?tags=rust,async",
            ]
        );
        assert_eq!(out.duplicate_count, 0);
    }
}
