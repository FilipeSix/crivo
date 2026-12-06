use std::collections::HashSet;
use std::time::Duration;

use async_trait::async_trait;
use regex::Regex;
use scraper::{Html, Selector};
use serde_json::Value;
use url::Url;

use crate::models::{InspectedContent, MaterialFormat, RawCandidate};
use crate::sources::academic::{
    download_bytes_bounded, extract_pdf_headings, extract_pdf_text_bounded, MAX_PDF_BYTES,
};
use crate::sources::{
    canonical_url, is_safe_http_url, AdapterSearchOutput, SearchQuerySet, SourceAdapter,
    SourceError,
};
use crate::text::{detect_language, fold_accents};

const USER_AGENT: &str = "CrivoStudyRadar/0.1 (+https://local.crivo.app)";
const BROWSER_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

pub fn build_github_query(query: &str) -> String {
    let connectors = [
        "para", "for", "de", "do", "da", "dos", "das", "of", "with", "com", "em", "no", "na",
        "in", "and", "e",
    ];
    let clean: Vec<&str> = query
        .split_whitespace()
        .filter(|w| {
            let lower = w.to_ascii_lowercase();
            !connectors.contains(&lower.as_str())
        })
        .collect();
    let core = if clean.is_empty() {
        query.trim().to_string()
    } else {
        clean.join(" ")
    };
    format!(
        "({}) in:name,description (roadmap OR course OR awesome OR book OR tutorial OR study)",
        core
    )
}

pub fn truncate_at_word_boundary(text: &str, max_chars: usize) -> String {
    let trimmed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if trimmed.chars().count() <= max_chars {
        return trimmed;
    }
    let slice: String = trimmed.chars().take(max_chars).collect();
    if let Some(pos) = slice.rfind(' ') {
        if pos >= max_chars / 2 {
            return format!("{}...", slice[..pos].trim_end_matches(|c: char| !c.is_alphanumeric()));
        }
    }
    format!("{}...", slice.trim_end())
}

pub fn is_educational_github_repo(full_name: &str, desc: &str, topics: &[String]) -> bool {
    let combined = fold_accents(&format!("{} {} {}", full_name, desc, topics.join(" ")));
    let edu_markers = [
        "course", "curso", "tutorial", "tutorials", "learn", "learning", "aprender", "book",
        "books", "livro", "livros", "awesome", "roadmap", "exercises", "exercicios", "curriculum",
        "curriculo", "study", "estudo", "guide", "guia", "notes", "lectures", "30-days", "30 days",
        "bootcamp", "challenge", "challenges", "from-scratch", "from scratch", "for-beginners",
        "for beginners", "education", "teaching", "handbook", "cheatsheet", "cheat-sheet",
        "build-your-own", "interview", "workbook", "lessons", "aulas", "bayesian-methods",
        "for-hackers", "for-programmers", "para-iniciantes",
    ];
    let has_edu = edu_markers.iter().any(|m| combined.contains(m));
    if !has_edu {
        return false;
    }

    let pure_tool_markers = [
        "compiler", "zero-overhead", "zero-cloud", "ai memory", "memory engine", "self-hosted",
        "drop-in replacement", "sdk", "cli tool", "api server", "daemon", "sqlite-backed",
        "web framework", "orm", "linter", "formatter", "bundler", "package manager",
    ];
    let looks_like_tool = pure_tool_markers.iter().any(|m| combined.contains(m));
    if looks_like_tool {
        // Only allow a repo mentioning tool terms if it is explicitly a course/book/awesome/from-scratch repo
        let explicit_study = [
            "course", "curso", "book", "livro", "awesome", "roadmap", "from-scratch",
            "from scratch", "build-your-own", "30-days", "tutorial", "for-beginners",
        ];
        return explicit_study.iter().any(|m| combined.contains(m));
    }
    true
}

fn host_matches(host: &str, domain: &str) -> bool {
    host == domain || host.ends_with(&format!(".{}", domain))
}

fn is_blocked_web_domain(url_str: &str) -> bool {
    let host = Url::parse(url_str)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_lowercase()))
        .unwrap_or_default();
    if host.is_empty() {
        return true;
    }
    let blocked = [
        "wikipedia.org",
        "wikimedia.org",
        "wikiversity.org",
        "wikihow.com",
        "fandom.com",
        "pinterest.com",
        "pinterest.com.br",
        "quora.com",
        "brainly.com",
        "brainly.com.br",
        "passeidireto.com",
        "studocu.com",
        "coursehero.com",
        "chegg.com",
        "slideshare.net",
        "scribd.com",
        "facebook.com",
        "instagram.com",
        "tiktok.com",
        "twitter.com",
        "x.com",
        "linkedin.com",
        "youtube.com",
        "youtu.be",
        "amazon.com",
        "amazon.com.br",
        "mercadolivre.com.br",
        "udemy.com",
        "hotmart.com",
        "kiwify.com",
        "domestika.org",
        "platzi.com",
    ];
    blocked.iter().any(|d| host_matches(&host, d))
}

fn edu_domain_priority(url_str: &str) -> u8 {
    let host = Url::parse(url_str)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_lowercase()))
        .unwrap_or_default();
    let tier1 = [
        "ocw.mit.edu",
        "khanacademy.org",
        "freecodecamp.org",
        "roadmap.sh",
        "developer.mozilla.org",
        "cs50.harvard.edu",
        "teachyourselfcs.com",
        "fullstackopen.com",
        "theodinproject.com",
        "openstax.org",
        "cursoemvideo.com",
        "ime.usp.br",
        "icmc.usp.br",
        "impa.br",
        "obmep.org.br",
        "cp-algorithms.com",
        "refactoring.guru",
        "exercism.org",
        "realpython.com",
        "brilliant.org",
        "geeksforgeeks.org",
    ];
    if tier1.iter().any(|d| host_matches(&host, d))
        || host.ends_with(".edu")
        || host.ends_with(".edu.br")
        || host.starts_with("docs.")
    {
        return 0;
    }
    let tier2 = [
        "github.com",
        "dev.to",
        "hub.asimov.academy",
        "balta.io",
        "alura.com.br",
        "rocketseat.com.br",
        "tabnews.com.br",
        "baeldung.com",
        "digitalocean.com",
        "jeremykun.com",
        "yurichev.com",
        "betterexplained.com",
    ];
    if tier2.iter().any(|d| host_matches(&host, d)) {
        return 1;
    }
    2
}

fn friendly_source_label(url_str: &str) -> String {
    let host = Url::parse(url_str)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_lowercase()))
        .unwrap_or_default();
    let known = [
        ("freecodecamp.org", "freeCodeCamp"),
        ("khanacademy.org", "Khan Academy"),
        ("ocw.mit.edu", "MIT OCW"),
        ("roadmap.sh", "roadmap.sh"),
        ("developer.mozilla.org", "MDN"),
        ("geeksforgeeks.org", "GeeksforGeeks"),
        ("realpython.com", "Real Python"),
        ("refactoring.guru", "Refactoring Guru"),
        ("exercism.org", "Exercism"),
        ("brilliant.org", "Brilliant"),
        ("cursoemvideo.com", "Curso em Vídeo"),
        ("hub.asimov.academy", "Asimov Academy"),
        ("balta.io", "Balta.io"),
        ("alura.com.br", "Alura"),
        ("rocketseat.com.br", "Rocketseat"),
        ("dev.to", "dev.to"),
        ("icmc.usp.br", "ICMC-USP"),
        ("ime.usp.br", "IME-USP"),
        ("obmep.org.br", "OBMEP"),
        ("cp-algorithms.com", "CP-Algorithms"),
    ];
    for (dom, lbl) in known {
        if host_matches(&host, dom) {
            return lbl.to_string();
        }
    }
    host.trim_start_matches("www.").to_string()
}

pub fn github_raw_readme_urls(url_str: &str) -> Option<Vec<String>> {
    let parsed = Url::parse(url_str).ok()?;
    let host = parsed.host_str()?.to_lowercase();
    if host != "github.com" && host != "www.github.com" {
        return None;
    }
    let segments: Vec<&str> = parsed.path_segments()?.filter(|s| !s.is_empty()).collect();
    if segments.len() != 2 {
        return None;
    }
    let owner = segments[0];
    let repo = segments[1].trim_end_matches(".git");
    if owner.is_empty() || repo.is_empty() {
        return None;
    }
    Some(vec![
        format!("https://raw.githubusercontent.com/{}/{}/HEAD/README.md", owner, repo),
        format!("https://raw.githubusercontent.com/{}/{}/HEAD/readme.md", owner, repo),
    ])
}

fn unwrap_ddg_href(raw_href: &str) -> Option<String> {
    let normalized = if raw_href.starts_with("//") {
        format!("https:{}", raw_href)
    } else {
        raw_href.to_string()
    };
    if let Ok(parsed) = Url::parse(&normalized) {
        if parsed
            .host_str()
            .map(|h| h.contains("duckduckgo.com"))
            .unwrap_or(false)
        {
            for (k, v) in parsed.query_pairs() {
                if k == "uddg" && is_safe_http_url(&v) {
                    return Some(v.into_owned());
                }
            }
            return None;
        }
    }
    if is_safe_http_url(&normalized) {
        Some(normalized)
    } else {
        None
    }
}

pub fn parse_duckduckgo_html(html: &str, limit: usize) -> Vec<RawCandidate> {
    let doc = Html::parse_document(html);
    let result_sel = Selector::parse("div.result, div.web-result").unwrap();
    let link_sel = Selector::parse("a.result__a").unwrap();
    let snip_sel = Selector::parse(".result__snippet").unwrap();

    let mut items = Vec::new();
    let mut seen = HashSet::new();

    for block in doc.select(&result_sel) {
        let Some(link) = block.select(&link_sel).next() else {
            continue;
        };
        let Some(raw_href) = link.value().attr("href") else {
            continue;
        };
        let Some(target_url) = unwrap_ddg_href(raw_href) else {
            continue;
        };
        if is_blocked_web_domain(&target_url) {
            continue;
        }
        let canon = canonical_url(&target_url);
        if !seen.insert(canon) {
            continue;
        }

        let raw_title = link
            .text()
            .collect::<String>()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        let is_pdf_badge = raw_title.starts_with("PDF ");
        let title = raw_title.trim_start_matches("PDF ").trim().to_string();
        if title.is_empty() {
            continue;
        }

        let snippet = block
            .select(&snip_sel)
            .next()
            .map(|el| {
                el.text()
                    .collect::<String>()
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .unwrap_or_default();

        let lower_url = target_url.to_lowercase();
        let lower_title = fold_accents(&title);
        let is_pdf = is_pdf_badge
            || lower_url.split('?').next().unwrap_or("").ends_with(".pdf");

        let is_course = !is_pdf
            && (lower_url.contains("ocw.mit.edu")
                || lower_url.contains("khanacademy.org")
                || lower_url.contains("roadmap.sh")
                || lower_url.contains("freecodecamp.org/learn")
                || lower_url.contains("fullstackopen.com")
                || lower_url.contains("theodinproject.com")
                || lower_url.contains("teachyourselfcs.com")
                || lower_title.contains("course")
                || lower_title.contains("curso")
                || lower_title.contains("roadmap"));

        let format = if is_pdf {
            MaterialFormat::Pdf
        } else if is_course {
            MaterialFormat::Course
        } else {
            MaterialFormat::Guide
        };

        let source_label = if is_pdf {
            format!("PDF ({})", friendly_source_label(&target_url))
        } else {
            friendly_source_label(&target_url)
        };

        items.push(RawCandidate {
            url: target_url.clone(),
            title: title.clone(),
            source_id: "web".into(),
            source_label,
            format,
            author_or_channel: None,
            published_year: None,
            language_hint: Some(detect_language(&format!("{} {}", title, snippet))),
            snippet,
            duration_minutes: None,
            pages_estimate: None,
            engagement_signal: None,
            is_free: true,
            extra_url: if is_pdf { Some(target_url) } else { None },
        });
    }

    items.sort_by_key(|c| edu_domain_priority(&c.url));
    items.truncate(limit);
    items
}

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
        let resp = self
            .client
            .get(url)
            .header("User-Agent", USER_AGENT)
            .send()
            .await
            .map_err(|e| SourceError::Http(e.to_string()))?;

        if !resp.status().is_success() {
            return Err(SourceError::Http(format!("HTTP {}", resp.status())));
        }

        let is_pdf_ct = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(|ct| ct.to_lowercase().contains("application/pdf"))
            .unwrap_or(false);

        let is_pdf_url = url.to_lowercase().split('?').next().unwrap_or("").ends_with(".pdf");
        if is_pdf_ct || is_pdf_url {
            return self.inspect_pdf_response(url, resp, None).await;
        }

        let html = resp
            .text()
            .await
            .map_err(|e| SourceError::Http(e.to_string()))?;

        if let Some(raw_urls) = github_raw_readme_urls(url) {
            for raw_url in raw_urls {
                if let Ok(md_resp) = self
                    .client
                    .get(&raw_url)
                    .header("User-Agent", USER_AGENT)
                    .send()
                    .await
                {
                    if md_resp.status().is_success() {
                        if let Ok(md) = md_resp.text().await {
                            if md.trim().len() >= 80 {
                                let inspected = extract_markdown_content(&md);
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
                                    source_label: "GitHub".into(),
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
                                return Ok((candidate, inspected));
                            }
                        }
                    }
                }
            }
        }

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

    async fn inspect_pdf_response(
        &self,
        url: &str,
        resp: reqwest::Response,
        existing: Option<&RawCandidate>,
    ) -> Result<(RawCandidate, InspectedContent), SourceError> {
        let bytes = download_bytes_bounded(resp, MAX_PDF_BYTES)
            .await
            .map_err(SourceError::Http)?;
        let fallback = existing.map(|c| c.snippet.clone()).unwrap_or_default();
        let (body_text, warnings) = tokio::task::spawn_blocking(move || {
            extract_pdf_text_bounded(&bytes, &fallback)
        })
        .await
        .map_err(|e| SourceError::Parse(e.to_string()))?;

        let headings = extract_pdf_headings(&body_text);
        let lang = detect_language(&body_text);
        let mins = Some(((body_text.split_whitespace().count() / 180) as u32).max(5));

        let candidate = existing.cloned().unwrap_or_else(|| RawCandidate {
            url: url.to_string(),
            title: url
                .split('/')
                .next_back()
                .filter(|s| !s.is_empty())
                .unwrap_or("Documento PDF")
                .to_string(),
            source_id: "web".into(),
            source_label: "PDF Público".into(),
            format: MaterialFormat::Pdf,
            author_or_channel: None,
            published_year: None,
            language_hint: Some(lang.clone()),
            snippet: body_text.chars().take(200).collect(),
            duration_minutes: mins,
            pages_estimate: None,
            engagement_signal: None,
            is_free: true,
            extra_url: Some(url.to_string()),
        });
        let inspected = InspectedContent {
            body_text,
            headings,
            code_blocks: 0,
            has_transcript: false,
            detected_language: lang,
            estimated_minutes: mins,
            extraction_warnings: warnings,
        };
        Ok((candidate, inspected))
    }

    async fn search_duckduckgo(
        &self,
        query: &str,
        limit: usize,
    ) -> Result<Vec<RawCandidate>, SourceError> {
        let resp = tokio::time::timeout(
            Duration::from_millis(6500),
            self.client
                .post("https://html.duckduckgo.com/html/")
                .header("User-Agent", BROWSER_USER_AGENT)
                .header(
                    "Accept",
                    "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                )
                .header("Accept-Language", "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7")
                .form(&[("q", query)])
                .send(),
        )
        .await
        .map_err(|_| SourceError::Timeout)?
        .map_err(|e| SourceError::Http(e.to_string()))?;

        if resp.status().is_success() && resp.status() != reqwest::StatusCode::ACCEPTED {
            let html = resp
                .text()
                .await
                .map_err(|e| SourceError::Http(e.to_string()))?;
            let parsed = parse_duckduckgo_html(&html, limit);
            if !parsed.is_empty() {
                return Ok(parsed);
            }
        }

        // Clean GET fallback if POST returned 202 challenge or empty
        let get_url = format!(
            "https://html.duckduckgo.com/html/?q={}",
            urlencoding::encode(query)
        );
        let get_resp = tokio::time::timeout(
            Duration::from_millis(6500),
            self.client
                .get(&get_url)
                .header("User-Agent", BROWSER_USER_AGENT)
                .header(
                    "Accept",
                    "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                )
                .header("Accept-Language", "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7")
                .send(),
        )
        .await
        .map_err(|_| SourceError::Timeout)?
        .map_err(|e| SourceError::Http(e.to_string()))?;

        if get_resp.status() == reqwest::StatusCode::ACCEPTED || !get_resp.status().is_success() {
            return Err(SourceError::Http(format!(
                "DuckDuckGo HTTP {}",
                get_resp.status()
            )));
        }
        let html = get_resp
            .text()
            .await
            .map_err(|e| SourceError::Http(e.to_string()))?;
        Ok(parse_duckduckgo_html(&html, limit))
    }

    async fn search_hn_algolia(
        &self,
        query: &str,
        limit: usize,
    ) -> Result<Vec<RawCandidate>, SourceError> {
        let url = format!(
            "https://hn.algolia.com/api/v1/search?query={}&tags=story&numericFilters=points%3E25&hitsPerPage={}",
            urlencoding::encode(query),
            limit
        );
        let resp = tokio::time::timeout(
            Duration::from_millis(6500),
            self.client.get(&url).header("User-Agent", USER_AGENT).send(),
        )
        .await
        .map_err(|_| SourceError::Timeout)?
        .map_err(|e| SourceError::Http(e.to_string()))?;

        if !resp.status().is_success() {
            return Err(SourceError::Http(format!("HN HTTP {}", resp.status())));
        }
        let val = resp
            .json::<Value>()
            .await
            .map_err(|e| SourceError::Parse(e.to_string()))?;
        let Some(hits) = val.get("hits").and_then(Value::as_array) else {
            return Ok(vec![]);
        };

        Ok(hits
            .iter()
            .filter_map(|h| {
                let item_url = h.get("url").and_then(Value::as_str)?.to_string();
                if !is_safe_http_url(&item_url) || is_blocked_web_domain(&item_url) {
                    return None;
                }
                let title = h.get("title").and_then(Value::as_str)?.to_string();
                let points = h.get("points").and_then(Value::as_u64);
                let year = h
                    .get("created_at")
                    .and_then(Value::as_str)
                    .and_then(|s| s.get(0..4))
                    .and_then(|y| y.parse().ok());
                let author = h.get("author").and_then(Value::as_str).map(String::from);
                let is_pdf = item_url
                    .to_lowercase()
                    .split('?')
                    .next()
                    .unwrap_or("")
                    .ends_with(".pdf");
                Some(RawCandidate {
                    url: item_url.clone(),
                    title: title.clone(),
                    source_id: "web".into(),
                    source_label: if is_pdf {
                        "Hacker News (PDF)".into()
                    } else {
                        "Hacker News".into()
                    },
                    format: if is_pdf {
                        MaterialFormat::Pdf
                    } else {
                        MaterialFormat::Guide
                    },
                    author_or_channel: author,
                    published_year: year,
                    language_hint: Some(detect_language(&title)),
                    snippet: String::new(),
                    duration_minutes: None,
                    pages_estimate: None,
                    engagement_signal: points,
                    is_free: true,
                    extra_url: if is_pdf { Some(item_url) } else { None },
                })
            })
            .collect())
    }

    async fn search_github(
        &self,
        query: &str,
        limit: usize,
    ) -> Result<Vec<RawCandidate>, SourceError> {
        let q = build_github_query(query);
        let url = format!(
            "https://api.github.com/search/repositories?q={}&sort=stars&order=desc&per_page={}",
            urlencoding::encode(&q),
            limit + 3
        );
        let resp = tokio::time::timeout(
            Duration::from_millis(6500),
            self.client
                .get(&url)
                .header("User-Agent", USER_AGENT)
                .header("Accept", "application/vnd.github+json")
                .send(),
        )
        .await
        .map_err(|_| SourceError::Timeout)?
        .map_err(|e| SourceError::Http(e.to_string()))?;

        if !resp.status().is_success() {
            return Err(SourceError::Http(format!("GitHub HTTP {}", resp.status())));
        }
        let val = resp
            .json::<Value>()
            .await
            .map_err(|e| SourceError::Parse(e.to_string()))?;
        let Some(items) = val.get("items").and_then(Value::as_array) else {
            return Ok(vec![]);
        };
        Ok(items
            .iter()
            .filter_map(|r| {
                let item_url = r.get("html_url").and_then(Value::as_str)?.to_string();
                if !is_safe_http_url(&item_url) {
                    return None;
                }
                let full_name = r.get("full_name").and_then(Value::as_str)?.to_string();
                let desc = r
                    .get("description")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let lower_desc = fold_accents(&desc);
                // Filter keyword-stuffing SEO spam repos
                if desc.len() > 380
                    || lower_desc.contains("incoming tags")
                    || lower_desc.contains("cheat in exam")
                    || lower_desc.contains("hacks for school")
                {
                    return None;
                }
                let topics: Vec<String> = r
                    .get("topics")
                    .and_then(Value::as_array)
                    .map(|arr| {
                        arr.iter()
                            .filter_map(Value::as_str)
                            .map(String::from)
                            .collect()
                    })
                    .unwrap_or_default();
                if !is_educational_github_repo(&full_name, &desc, &topics) {
                    return None;
                }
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
                    || lower.contains("roadmap")
                    || lower.contains("30-days")
                {
                    MaterialFormat::Course
                } else {
                    MaterialFormat::Guide
                };
                Some(RawCandidate {
                    url: item_url,
                    title: if desc.trim().is_empty() {
                        full_name
                    } else {
                        format!("{} — {}", full_name, truncate_at_word_boundary(&desc, 78))
                    },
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
            .take(limit)
            .collect())
    }
}

#[async_trait]
impl SourceAdapter for WebGuidesAdapter {
    fn id(&self) -> &'static str {
        "web"
    }

    fn formats(&self) -> &'static [MaterialFormat] {
        &[MaterialFormat::Guide, MaterialFormat::Course, MaterialFormat::Pdf]
    }

    async fn search(
        &self,
        queries: &SearchQuerySet,
        limit: usize,
    ) -> Result<AdapterSearchOutput, SourceError> {
        let Some(en_q) = queries.prefer_en() else {
            return Ok(AdapterSearchOutput::default());
        };
        let pt_q = queries.prefer_pt().unwrap_or(en_q);
        let en_ddg_q = if en_q.to_lowercase().contains("course")
            || en_q.to_lowercase().contains("guide")
            || en_q.to_lowercase().contains("tutorial")
            || en_q.to_lowercase().contains("roadmap")
        {
            en_q.to_string()
        } else {
            format!("{} course", en_q)
        };

        let same_lang = pt_q.eq_ignore_ascii_case(en_q);
        let use_code_sources = queries.domain.uses_code_sources();
        let gh_query = if queries.core_subject.trim().is_empty() {
            en_q
        } else {
            en_q
        };

        let (ddg_pt_res, ddg_en_res, gh_res, hn_res) = tokio::join!(
            self.search_duckduckgo(pt_q, if use_code_sources { 4 } else { 6 }),
            async {
                if same_lang {
                    if !use_code_sources {
                        let extra = format!("{} guia completo gratuito", pt_q);
                        self.search_duckduckgo(&extra, 4).await
                    } else {
                        Ok(vec![])
                    }
                } else {
                    self.search_duckduckgo(&en_ddg_q, if use_code_sources { 4 } else { 5 }).await
                }
            },
            async {
                if use_code_sources {
                    self.search_github(gh_query, 3).await
                } else {
                    Ok(vec![])
                }
            },
            async {
                if use_code_sources {
                    self.search_hn_algolia(en_q, 3).await
                } else {
                    Ok(vec![])
                }
            },
        );

        let mut output = AdapterSearchOutput::default();
        let mut buckets: Vec<Vec<RawCandidate>> = Vec::new();

        for (label, res) in [
            ("DuckDuckGo PT", ddg_pt_res),
            ("DuckDuckGo EN", ddg_en_res),
            ("GitHub", gh_res),
            ("Hacker News", hn_res),
        ] {
            match res {
                Ok(v) if !v.is_empty() => buckets.push(v),
                Ok(_) => {}
                Err(e) => output.warnings.push(format!("{} indisponível ({})", label, e)),
            }
        }

        // Round-robin interleave so PT guides, EN courses, GitHub repos, and HN gems balance fairly
        let mut seen = HashSet::new();
        let max_len = buckets.iter().map(Vec::len).max().unwrap_or(0);
        for i in 0..max_len {
            for b in &buckets {
                if let Some(item) = b.get(i) {
                    if seen.insert(canonical_url(&item.url)) {
                        output.candidates.push(item.clone());
                    }
                }
            }
        }
        output.candidates.truncate(limit.max(8));
        Ok(output)
    }

    async fn inspect(&self, candidate: &RawCandidate) -> Result<InspectedContent, SourceError> {
        // Fast path for GitHub repositories: inspect clean raw README.md instead of scraping HTML chrome
        if let Some(raw_urls) = github_raw_readme_urls(&candidate.url) {
            for raw_url in raw_urls {
                if let Ok(resp) = tokio::time::timeout(
                    Duration::from_millis(6000),
                    self.client.get(&raw_url).header("User-Agent", USER_AGENT).send(),
                )
                .await
                {
                    if let Ok(r) = resp {
                        if r.status().is_success() {
                            if let Ok(md) = r.text().await {
                                if md.trim().len() >= 60 {
                                    return Ok(extract_markdown_content(&md));
                                }
                            }
                        }
                    }
                }
            }
        }

        let resp = self
            .client
            .get(&candidate.url)
            .header("User-Agent", BROWSER_USER_AGENT)
            .header(
                "Accept",
                "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8",
            )
            .header("Accept-Language", "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7")
            .send()
            .await
            .map_err(|e| SourceError::Http(e.to_string()))?;
        if !resp.status().is_success() {
            return Err(SourceError::Http(format!("HTTP {}", resp.status())));
        }

        let is_pdf_ct = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(|ct| ct.to_lowercase().contains("application/pdf"))
            .unwrap_or(false);
        let is_pdf_url = candidate
            .url
            .to_lowercase()
            .split('?')
            .next()
            .unwrap_or("")
            .ends_with(".pdf");

        if is_pdf_ct || is_pdf_url {
            let (_, inspected) = self
                .inspect_pdf_response(&candidate.url, resp, Some(candidate))
                .await?;
            return Ok(inspected);
        }

        let html = resp
            .text()
            .await
            .map_err(|e| SourceError::Http(e.to_string()))?;
        Ok(extract_html_content(&html))
    }
}

pub fn extract_markdown_content(md: &str) -> InspectedContent {
    let re_badge = Regex::new(r"\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)").ok();
    let re_img = Regex::new(r"!\[[^\]]*\]\([^)]*\)").ok();
    let re_link = Regex::new(r"\[([^\]]+)\]\([^)]+\)").ok();
    let re_html = Regex::new(r"<[^>]+>").ok();
    let re_html_h = Regex::new(r"(?is)<h([1-3])[^>]*>(.*?)</h[1-3]>").ok();

    let mut headings: Vec<String> = Vec::new();
    let mut body_lines: Vec<String> = Vec::new();
    let mut fence_count: usize = 0;
    let mut in_code = false;

    for raw_line in md.lines() {
        let trimmed = raw_line.trim();
        if trimmed.starts_with("```") {
            fence_count += 1;
            in_code = !in_code;
            continue;
        }
        if in_code {
            continue;
        }
        if trimmed.is_empty() || trimmed.chars().all(|c| c == '-' || c == '=' || c == '*') {
            continue;
        }

        let mut clean = trimmed.to_string();
        if let Some(ref r) = re_badge {
            clean = r.replace_all(&clean, "").into_owned();
        }
        if let Some(ref r) = re_img {
            clean = r.replace_all(&clean, "").into_owned();
        }

        let mut is_heading = false;
        if clean.starts_with('#') {
            is_heading = true;
            clean = clean.trim_start_matches('#').trim().to_string();
        } else if let Some(ref r) = re_html_h {
            if let Some(cap) = r.captures(&clean) {
                is_heading = true;
                clean = cap[2].trim().to_string();
            }
        }

        if let Some(ref r) = re_link {
            clean = r.replace_all(&clean, "$1").into_owned();
        }
        if let Some(ref r) = re_html {
            clean = r.replace_all(&clean, " ").into_owned();
        }

        clean = clean
            .replace("**", "")
            .replace("__", "")
            .replace('`', "")
            .trim_start_matches(['-', '*', '>', '•', ' '])
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");

        if clean.len() < 3 {
            continue;
        }

        if is_heading && clean.len() <= 100 && headings.len() < 12 {
            headings.push(clean.clone());
        }
        if clean.len() >= 12 {
            body_lines.push(clean);
        }
    }

    let body_text = body_lines.join("\n");
    let words = body_text.split_whitespace().count();
    let estimated_minutes = Some(((words / 200) as u32).max(5));
    let detected_language = detect_language(&body_text);

    InspectedContent {
        body_text,
        headings,
        code_blocks: fence_count / 2,
        has_transcript: false,
        detected_language,
        estimated_minutes,
        extraction_warnings: vec![],
    }
}

pub fn extract_html_content(html: &str) -> InspectedContent {
    let doc = Html::parse_document(html);

    let heading_sel = Selector::parse("h1, h2, h3").unwrap();
    let code_sel = Selector::parse("pre").unwrap();
    let para_sel = Selector::parse("p, li, h1, h2, h3, blockquote").unwrap();

    let extract_for_root = |root: scraper::ElementRef<'_>| -> (Vec<String>, usize, Vec<String>, usize) {
        let headings: Vec<String> = root
            .select(&heading_sel)
            .map(|h| {
                h.text()
                    .collect::<String>()
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
            })
            .filter(|h| h.len() >= 3 && h.len() <= 100)
            .take(12)
            .collect();

        let code_blocks = root.select(&code_sel).count();

        let mut chunks = Vec::new();
        for node in root.select(&para_sel) {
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
        let words: usize = chunks.iter().map(|c| c.split_whitespace().count()).sum();
        (headings, code_blocks, chunks, words)
    };

    let root_selectors = [
        "article",
        "main",
        ".post-content",
        ".entry-content",
        ".markdown-body",
        "body",
    ];

    let mut best: Option<(Vec<String>, usize, Vec<String>, usize)> = None;
    for sel_str in root_selectors {
        if let Ok(sel) = Selector::parse(sel_str) {
            for el in doc.select(&sel).take(3) {
                let candidate = extract_for_root(el);
                if candidate.3 >= 120 {
                    best = Some(candidate);
                    break;
                }
                if best.as_ref().map(|b| candidate.3 > b.3).unwrap_or(true) {
                    best = Some(candidate);
                }
            }
            if best.as_ref().map(|b| b.3 >= 120).unwrap_or(false) {
                break;
            }
        }
    }

    let Some((headings, code_blocks, chunks, words)) = best else {
        return InspectedContent::default();
    };

    let body_text = chunks.join("\n");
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

        let gh_q = build_github_query("rust async");
        assert_eq!(
            gh_q,
            "(rust async) in:name,description (roadmap OR course OR awesome OR book OR tutorial OR study)"
        );
        let gh_math = build_github_query("mathematics for programming");
        assert_eq!(
            gh_math,
            "(mathematics programming) in:name,description (roadmap OR course OR awesome OR book OR tutorial OR study)"
        );
        assert!(is_safe_http_url("https://docs.rs/tokio"));
        assert!(!is_safe_http_url("javascript:alert(1)"));
        assert!(!is_safe_http_url("file:///etc/passwd"));
    }

    #[test]
    fn test_duckduckgo_html_parser_filters_junk_and_unwraps_uddg() {
        let html = r#"
        <html><body>
          <div class="result results_links results_links_deep web-result">
            <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fpt.wikipedia.org%2Fwiki%2FMatematica">Matemática - Wikipédia</a>
            <a class="result__snippet">Enciclopédia livre.</a>
          </div>
          <div class="result results_links results_links_deep web-result">
            <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.quora.com%2FMath">Math on Quora</a>
            <a class="result__snippet">Q&amp;A thread.</a>
          </div>
          <div class="result results_links results_links_deep web-result">
            <a class="result__a" href="https://someblog.example/post">Random Blog Post</a>
            <a class="result__snippet">Some post about math and code.</a>
          </div>
          <div class="result results_links results_links_deep web-result">
            <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.freecodecamp.org%2Fnews%2Fmaths-for-programmers%2F">Math for Programmers Course - freeCodeCamp</a>
            <a class="result__snippet">Learn discrete math and logic for programming.</a>
          </div>
          <div class="result results_links results_links_deep web-result">
            <a class="result__a" href="https://sites2.icmc.usp.br/mari/PM2016/Aula_01.pdf"><span class="result__type">PDF</span> Programação Matemática</a>
            <a class="result__snippet">Material de aula ICMC USP.</a>
          </div>
        </body></html>
        "#;
        let items = parse_duckduckgo_html(html, 10);
        assert_eq!(items.len(), 3, "wikipedia and quora must be filtered out: {:?}", items);
        // Educational domains (freeCodeCamp, ICMC-USP) must rank ahead of random blog
        assert_eq!(items[0].url, "https://www.freecodecamp.org/news/maths-for-programmers/");
        assert_eq!(items[0].format, MaterialFormat::Course);
        assert_eq!(items[1].url, "https://sites2.icmc.usp.br/mari/PM2016/Aula_01.pdf");
        assert_eq!(items[1].format, MaterialFormat::Pdf);
        assert_eq!(items[1].title, "Programação Matemática");
        assert_eq!(items[2].url, "https://someblog.example/post");
    }

    #[test]
    fn test_github_raw_readme_url_and_markdown_extraction() {
        assert_eq!(
            github_raw_readme_urls("https://github.com/ossu/computer-science/"),
            Some(vec![
                "https://raw.githubusercontent.com/ossu/computer-science/HEAD/README.md".to_string(),
                "https://raw.githubusercontent.com/ossu/computer-science/HEAD/readme.md".to_string(),
            ])
        );
        assert_eq!(
            github_raw_readme_urls("https://github.com/ossu/computer-science/blob/main/README.md"),
            None
        );

        let md = r#"
# Mathematics for Computer Science [![Awesome](https://awesome.re/badge.svg)](https://awesome.re)
<br>
Curated [MIT Course](https://ocw.mit.edu) and discrete math study path.

## Discrete Math & Logic
Learn [Propositional Logic](https://example.com/logic) and proofs for programming.

```python
def gcd(a, b):
    return a if b == 0 else gcd(b, a % b)
```

<h2>Linear Algebra</h2>
Matrices, vectors, and transformations in computer graphics.
"#;
        let inspected = extract_markdown_content(md);
        assert!(inspected.headings.iter().any(|h| h == "Mathematics for Computer Science"));
        assert!(inspected.headings.iter().any(|h| h == "Discrete Math & Logic"));
        assert!(inspected.headings.iter().any(|h| h == "Linear Algebra"));
        assert!(!inspected.body_text.contains("https://"));
        assert!(!inspected.body_text.contains("badge.svg"));
        assert!(!inspected.body_text.contains("<br>"));
        assert_eq!(inspected.code_blocks, 1);
    }

    #[test]
    fn test_truncate_at_word_boundary_and_github_educational_filter() {
        let cut = truncate_at_word_boundary("One pure-Python memory engine", 15);
        assert!(!cut.contains("Pyth..."), "cut mid-word: {}", cut);
        assert!(cut.ends_with("..."));

        assert!(!is_educational_github_repo(
            "exaloop/codon",
            "A high-performance, zero-overhead, extensible Python compiler",
            &["compiler".into(), "llvm".into(), "python".into()]
        ));
        assert!(!is_educational_github_repo(
            "mnemosyne-oss/mnemosyne",
            "Zero-cloud AI memory that works everywhere. SQLite-backed.",
            &["ai".into(), "memory".into(), "sqlite".into()]
        ));
        assert!(is_educational_github_repo(
            "Asabeneh/30-Days-Of-Python",
            "30 days of Python programming challenge is a step-by-step guide to learn Python",
            &["python".into(), "tutorial".into(), "learning".into()]
        ));
    }
}
