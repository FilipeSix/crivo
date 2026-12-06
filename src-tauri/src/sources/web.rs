use async_trait::async_trait;
use scraper::{Html, Selector};
use serde_json::Value;

use crate::models::{InspectedContent, MaterialFormat, RawCandidate};
use crate::sources::{SourceAdapter, SourceError};
use crate::text::detect_language;

const USER_AGENT: &str = "CrivoStudyRadar/0.1 (+https://local.crivo.app)";

pub struct WebGuidesAdapter {
    client: reqwest::Client,
}

impl WebGuidesAdapter {
    pub fn new(client: reqwest::Client) -> Self {
        Self { client }
    }

    pub async fn inspect_url(
        &self,
        url: &str,
    ) -> Result<(RawCandidate, InspectedContent), SourceError> {
        let html = self
            .client
            .get(url)
            .header("User-Agent", USER_AGENT)
            .send()
            .await
            .map_err(|e| SourceError::Http(e.to_string()))?
            .text()
            .await
            .map_err(|e| SourceError::Http(e.to_string()))?;

        let inspected = extract_html_content(&html);
        let doc = Html::parse_document(&html);
        let title_sel = Selector::parse("title").unwrap();
        let title = doc
            .select(&title_sel)
            .next()
            .map(|el| el.text().collect::<String>().trim().to_string())
            .filter(|t| !t.is_empty())
            .unwrap_or_else(|| url.to_string());

        let candidate = RawCandidate {
            url: url.to_string(),
            title,
            source_id: "web".into(),
            source_label: "Web / Guia".into(),
            format: MaterialFormat::Guide,
            author_or_channel: None,
            published_year: None,
            language_hint: Some(inspected.detected_language.clone()),
            snippet: inspected.body_text.chars().take(200).collect(),
            duration_minutes: inspected.estimated_minutes,
            pages_estimate: None,
            engagement_signal: None,
            is_free: true,
            extra_url: None,
        };

        Ok((candidate, inspected))
    }

    async fn search_hn_algolia(&self, query: &str, limit: usize) -> Vec<RawCandidate> {
        let url = format!(
            "https://hn.algolia.com/api/v1/search?query={}&tags=story&hitsPerPage={}",
            urlencoding::encode(query),
            limit
        );
        let Ok(resp) = self.client.get(&url).header("User-Agent", USER_AGENT).send().await else {
            return vec![];
        };
        let Ok(val) = resp.json::<Value>().await else {
            return vec![];
        };
        let Some(hits) = val.get("hits").and_then(Value::as_array) else {
            return vec![];
        };

        hits.iter()
            .filter_map(|h| {
                let item_url = h.get("url").and_then(Value::as_str)?.to_string();
                let title = h.get("title").and_then(Value::as_str)?.to_string();
                let points = h.get("points").and_then(Value::as_u64);
                let year = h
                    .get("created_at")
                    .and_then(Value::as_str)
                    .and_then(|s| s.get(0..4))
                    .and_then(|y| y.parse().ok());
                let author = h.get("author").and_then(Value::as_str).map(String::from);
                Some(RawCandidate {
                    url: item_url,
                    title: title.clone(),
                    source_id: "web".into(),
                    source_label: "Hacker News".into(),
                    format: MaterialFormat::Guide,
                    author_or_channel: author,
                    published_year: year,
                    language_hint: Some(detect_language(&title)),
                    snippet: String::new(),
                    duration_minutes: None,
                    pages_estimate: None,
                    engagement_signal: points,
                    is_free: true,
                    extra_url: None,
                })
            })
            .collect()
    }

    async fn search_devto(&self, query: &str, limit: usize) -> Vec<RawCandidate> {
        let tag = query
            .split_whitespace()
            .next()
            .unwrap_or("programming")
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .collect::<String>()
            .to_lowercase();
        let url = format!(
            "https://dev.to/api/articles?per_page={}&tag={}",
            limit,
            urlencoding::encode(&tag)
        );
        let Ok(resp) = self.client.get(&url).header("User-Agent", USER_AGENT).send().await else {
            return vec![];
        };
        let Ok(arr) = resp.json::<Vec<Value>>().await else {
            return vec![];
        };
        arr.into_iter()
            .filter_map(|a| {
                let item_url = a.get("url").and_then(Value::as_str)?.to_string();
                let title = a.get("title").and_then(Value::as_str)?.to_string();
                let desc = a
                    .get("description")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let reactions = a.get("public_reactions_count").and_then(Value::as_u64);
                let mins = a
                    .get("reading_time_minutes")
                    .and_then(Value::as_u64)
                    .map(|m| m as u32);
                let year = a
                    .get("published_at")
                    .and_then(Value::as_str)
                    .and_then(|s| s.get(0..4))
                    .and_then(|y| y.parse().ok());
                let author = a
                    .pointer("/user/name")
                    .and_then(Value::as_str)
                    .map(String::from);
                Some(RawCandidate {
                    url: item_url,
                    title: title.clone(),
                    source_id: "web".into(),
                    source_label: "dev.to".into(),
                    format: MaterialFormat::Guide,
                    author_or_channel: author,
                    published_year: year,
                    language_hint: Some(detect_language(&format!("{} {}", title, desc))),
                    snippet: desc,
                    duration_minutes: mins,
                    pages_estimate: None,
                    engagement_signal: reactions,
                    is_free: true,
                    extra_url: None,
                })
            })
            .collect()
    }

    async fn search_github(&self, query: &str, limit: usize) -> Vec<RawCandidate> {
        let q = format!("{} awesome OR course OR tutorial OR guide", query);
        let url = format!(
            "https://api.github.com/search/repositories?q={}&sort=stars&order=desc&per_page={}",
            urlencoding::encode(&q),
            limit
        );
        let Ok(resp) = self
            .client
            .get(&url)
            .header("User-Agent", USER_AGENT)
            .header("Accept", "application/vnd.github+json")
            .send()
            .await
        else {
            return vec![];
        };
        let Ok(val) = resp.json::<Value>().await else {
            return vec![];
        };
        let Some(items) = val.get("items").and_then(Value::as_array) else {
            return vec![];
        };
        items
            .iter()
            .filter_map(|r| {
                let item_url = r.get("html_url").and_then(Value::as_str)?.to_string();
                let full_name = r.get("full_name").and_then(Value::as_str)?.to_string();
                let desc = r
                    .get("description")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let stars = r.get("stargazers_count").and_then(Value::as_u64);
                let year = r
                    .get("pushed_at")
                    .and_then(Value::as_str)
                    .and_then(|s| s.get(0..4))
                    .and_then(|y| y.parse().ok());
                let lower = format!("{} {}", full_name, desc).to_lowercase();
                let format = if lower.contains("course")
                    || lower.contains("curso")
                    || lower.contains("curriculum")
                    || lower.contains("bootcamp")
                {
                    MaterialFormat::Course
                } else {
                    MaterialFormat::Guide
                };
                Some(RawCandidate {
                    url: item_url,
                    title: format!("{} — {}", full_name, desc.chars().take(72).collect::<String>()),
                    source_id: "web".into(),
                    source_label: "GitHub".into(),
                    format,
                    author_or_channel: r
                        .pointer("/owner/login")
                        .and_then(Value::as_str)
                        .map(String::from),
                    published_year: year,
                    language_hint: Some(detect_language(&desc)),
                    snippet: desc,
                    duration_minutes: Some(30),
                    pages_estimate: None,
                    engagement_signal: stars,
                    is_free: true,
                    extra_url: None,
                })
            })
            .collect()
    }

    async fn search_wikipedia(&self, query: &str, lang_code: &str, limit: usize) -> Vec<RawCandidate> {
        let url = format!(
            "https://{}.wikipedia.org/w/api.php?action=query&list=search&srsearch={}&srlimit={}&format=json",
            lang_code,
            urlencoding::encode(query),
            limit
        );
        let Ok(resp) = self.client.get(&url).header("User-Agent", USER_AGENT).send().await else {
            return vec![];
        };
        let Ok(val) = resp.json::<Value>().await else {
            return vec![];
        };
        let Some(items) = val.pointer("/query/search").and_then(Value::as_array) else {
            return vec![];
        };
        items
            .iter()
            .filter_map(|w| {
                let title = w.get("title").and_then(Value::as_str)?.to_string();
                let slug = title.replace(' ', "_");
                let raw_snip = w.get("snippet").and_then(Value::as_str).unwrap_or("");
                let clean_snip = Html::parse_fragment(raw_snip)
                    .root_element()
                    .text()
                    .collect::<String>();
                Some(RawCandidate {
                    url: format!(
                        "https://{}.wikipedia.org/wiki/{}",
                        lang_code,
                        urlencoding::encode(&slug)
                    ),
                    title,
                    source_id: "web".into(),
                    source_label: format!("Wikipedia {}", lang_code.to_uppercase()),
                    format: MaterialFormat::Guide,
                    author_or_channel: Some("Wikipedia".into()),
                    published_year: Some(2026),
                    language_hint: Some(lang_code.to_uppercase()),
                    snippet: clean_snip,
                    duration_minutes: Some(12),
                    pages_estimate: None,
                    engagement_signal: Some(300),
                    is_free: true,
                    extra_url: None,
                })
            })
            .collect()
    }
}

#[async_trait]
impl SourceAdapter for WebGuidesAdapter {
    fn id(&self) -> &'static str {
        "web"
    }

    fn formats(&self) -> &'static [MaterialFormat] {
        &[MaterialFormat::Guide, MaterialFormat::Course]
    }

    async fn search(
        &self,
        queries: &[String],
        limit: usize,
    ) -> Result<Vec<RawCandidate>, SourceError> {
        let primary = queries.first().cloned().unwrap_or_default();
        let secondary = queries.get(1).cloned().unwrap_or_else(|| primary.clone());
        if primary.is_empty() {
            return Ok(vec![]);
        }

        let (hn, gh, wiki_pt, wiki_en, devto) = tokio::join!(
            self.search_hn_algolia(&secondary, 3),
            self.search_github(&secondary, 3),
            self.search_wikipedia(&primary, "pt", 2),
            self.search_wikipedia(&secondary, "en", 2),
            self.search_devto(&secondary, 2),
        );

        let mut all = Vec::new();
        all.extend(gh);
        all.extend(hn);
        all.extend(wiki_pt);
        all.extend(wiki_en);
        all.extend(devto);
        all.truncate(limit.max(6));
        Ok(all)
    }

    async fn inspect(&self, candidate: &RawCandidate) -> Result<InspectedContent, SourceError> {
        let resp = self
            .client
            .get(&candidate.url)
            .header("User-Agent", USER_AGENT)
            .send()
            .await
            .map_err(|e| SourceError::Http(e.to_string()))?;
        if !resp.status().is_success() {
            return Err(SourceError::Http(format!("HTTP {}", resp.status())));
        }
        let html = resp
            .text()
            .await
            .map_err(|e| SourceError::Http(e.to_string()))?;
        Ok(extract_html_content(&html))
    }
}

pub fn extract_html_content(html: &str) -> InspectedContent {
    let doc = Html::parse_document(html);

    let root_selectors = ["article", "main", "#mw-content-text", ".markdown-body", "body"];
    let mut root_el = None;
    for sel_str in root_selectors {
        if let Ok(sel) = Selector::parse(sel_str) {
            if let Some(el) = doc.select(&sel).next() {
                root_el = Some(el);
                break;
            }
        }
    }

    let Some(root) = root_el else {
        return InspectedContent::default();
    };

    let heading_sel = Selector::parse("h1, h2, h3").unwrap();
    let headings: Vec<String> = root
        .select(&heading_sel)
        .map(|h| h.text().collect::<String>().split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|h| h.len() >= 3 && h.len() <= 100)
        .take(12)
        .collect();

    let code_sel = Selector::parse("pre").unwrap();
    let code_blocks = root.select(&code_sel).count();

    let para_sel = Selector::parse("p, li, h1, h2, h3, blockquote").unwrap();
    let mut chunks = Vec::new();
    for node in root.select(&para_sel) {
        // Skip nodes inside nav/footer/header/aside/script/style
        let inside_noise = node.ancestors().any(|anc| {
            anc.value()
                .as_element()
                .map(|e| {
                    matches!(
                        e.name(),
                        "nav" | "footer" | "header" | "aside" | "script" | "style" | "noscript"
                    )
                })
                .unwrap_or(false)
        });
        if inside_noise {
            continue;
        }
        let txt = node
            .text()
            .collect::<String>()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        if txt.len() >= 15 {
            chunks.push(txt);
        }
    }

    let body_text = chunks.join("\n");
    let words = body_text.split_whitespace().count();
    let estimated_minutes = Some(((words / 200) as u32).max(1));
    let detected_language = detect_language(&body_text);

    InspectedContent {
        body_text,
        headings,
        code_blocks,
        has_transcript: false,
        detected_language,
        estimated_minutes,
        extraction_warnings: vec![],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_article_body_and_headings_from_html() {
        let html = r#"
        <html>
          <head><title>Rust Ownership Guide</title><script>var bad = 1;</script></head>
          <body>
            <nav>Home | Pricing | Login</nav>
            <article>
              <h1>Understanding Rust Ownership</h1>
              <p>Ownership enables Rust to make memory safety guarantees without a garbage collector.</p>
              <h2>Borrowing Rules</h2>
              <p>References allow you to refer to some value without taking ownership of it.</p>
              <pre><code>fn main() { let s = String::from("hi"); }</code></pre>
            </article>
            <footer>Copyright 2026</footer>
          </body>
        </html>"#;
        let inspected = extract_html_content(html);
        assert!(inspected.body_text.contains("memory safety guarantees"));
        assert!(!inspected.body_text.contains("Pricing | Login"));
        assert!(!inspected.body_text.contains("var bad = 1"));
        assert!(inspected.headings.iter().any(|h| h.contains("Borrowing Rules")));
        assert_eq!(inspected.code_blocks, 1);
    }
}
