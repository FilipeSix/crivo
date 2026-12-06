use async_trait::async_trait;
use quick_xml::events::Event;
use quick_xml::Reader;
use serde_json::Value;

use crate::models::{InspectedContent, MaterialFormat, RawCandidate};
use crate::sources::{SourceAdapter, SourceError};
use crate::text::detect_language;

pub const MAX_PDF_BYTES: usize = 5 * 1024 * 1024;
const MAX_PDF_PAGES: usize = 8;

pub struct AcademicAdapter {
    client: reqwest::Client,
}

impl AcademicAdapter {
    pub fn new(client: reqwest::Client) -> Self {
        Self { client }
    }

    pub async fn inspect_url(
        &self,
        url: &str,
    ) -> Result<(RawCandidate, InspectedContent), SourceError> {
        let pdf_url = if url.contains("arxiv.org/abs/") {
            url.replace("/abs/", "/pdf/")
        } else {
            url.to_string()
        };

        let candidate = RawCandidate {
            url: url.to_string(),
            title: url
                .split('/')
                .next_back()
                .unwrap_or("Documento PDF")
                .to_string(),
            source_id: "academic".into(),
            source_label: if url.contains("arxiv.org") {
                "arXiv PDF".into()
            } else {
                "PDF Público".into()
            },
            format: MaterialFormat::Pdf,
            author_or_channel: None,
            published_year: None,
            language_hint: None,
            snippet: String::new(),
            duration_minutes: None,
            pages_estimate: None,
            engagement_signal: None,
            is_free: true,
            extra_url: Some(pdf_url),
        };

        let inspected = self.inspect(&candidate).await?;
        Ok((candidate, inspected))
    }

    async fn search_arxiv(&self, query: &str, limit: usize) -> Vec<RawCandidate> {
        let url = format!(
            "https://export.arxiv.org/api/query?search_query=all:{}&start=0&max_results={}",
            urlencoding::encode(query),
            limit
        );
        let Ok(resp) = self
            .client
            .get(&url)
            .header("User-Agent", "CrivoStudyRadar/0.1")
            .send()
            .await
        else {
            return vec![];
        };
        let Ok(xml) = resp.text().await else {
            return vec![];
        };
        parse_arxiv_atom(&xml)
    }

    async fn search_openalex(&self, query: &str, limit: usize) -> Vec<RawCandidate> {
        let url = format!(
            "https://api.openalex.org/works?search={}&filter=is_oa:true&per-page={}",
            urlencoding::encode(query),
            limit
        );
        let Ok(resp) = self
            .client
            .get(&url)
            .header("User-Agent", "CrivoStudyRadar/0.1 (mailto:local@crivo.app)")
            .send()
            .await
        else {
            return vec![];
        };
        let Ok(val) = resp.json::<Value>().await else {
            return vec![];
        };
        let Some(arr) = val.get("results").and_then(Value::as_array) else {
            return vec![];
        };

        let mut out = Vec::new();
        for item in arr {
            let Some(title) = item.get("display_name").and_then(Value::as_str) else {
                continue;
            };
            let oa_url = item
                .pointer("/open_access/oa_url")
                .and_then(Value::as_str)
                .or_else(|| item.get("id").and_then(Value::as_str))
                .unwrap_or_default();
            if oa_url.is_empty() {
                continue;
            }
            let year = item
                .get("publication_year")
                .and_then(Value::as_i64)
                .map(|y| y as i32);
            let cited = item.get("cited_by_count").and_then(Value::as_u64);
            let author = item
                .pointer("/authorships/0/author/display_name")
                .and_then(Value::as_str)
                .map(String::from);
            let snippet = reconstruct_openalex_abstract(item.get("abstract_inverted_index"));

            out.push(RawCandidate {
                url: oa_url.to_string(),
                title: title.to_string(),
                source_id: "academic".into(),
                source_label: "OpenAlex PDF".into(),
                format: MaterialFormat::Pdf,
                author_or_channel: author,
                published_year: year,
                language_hint: Some(detect_language(&format!("{} {}", title, snippet))),
                snippet,
                duration_minutes: None,
                pages_estimate: Some(10),
                engagement_signal: cited.map(|c| c * 10),
                is_free: true,
                extra_url: if oa_url.to_lowercase().ends_with(".pdf") {
                    Some(oa_url.to_string())
                } else {
                    None
                },
            });
        }
        out
    }
}

#[async_trait]
impl SourceAdapter for AcademicAdapter {
    fn id(&self) -> &'static str {
        "academic"
    }

    fn formats(&self) -> &'static [MaterialFormat] {
        &[MaterialFormat::Pdf]
    }

    async fn search(
        &self,
        queries: &[String],
        limit: usize,
    ) -> Result<Vec<RawCandidate>, SourceError> {
        let mut results = Vec::new();
        let primary = queries.last().or_else(|| queries.first()).cloned().unwrap_or_default();
        if primary.is_empty() {
            return Ok(results);
        }

        let (arxiv, openalex) = tokio::join!(
            self.search_arxiv(&primary, limit.min(3)),
            self.search_openalex(&primary, limit.min(3))
        );
        results.extend(arxiv);
        results.extend(openalex);
        results.truncate(limit);
        Ok(results)
    }

    async fn inspect(&self, candidate: &RawCandidate) -> Result<InspectedContent, SourceError> {
        let mut warnings = Vec::new();
        let mut body_text = candidate.snippet.clone();

        if let Some(ref pdf_url) = candidate.extra_url {
            if let Ok(resp) = self
                .client
                .get(pdf_url)
                .header("User-Agent", "CrivoStudyRadar/0.1")
                .send()
                .await
            {
                let content_len = resp.content_length().unwrap_or(0) as usize;
                if content_len > MAX_PDF_BYTES {
                    warnings.push(
                        "PDF excede limite de 5 MB — avaliado pelo resumo/metadados".into(),
                    );
                } else if let Ok(bytes) = resp.bytes().await {
                    let (extracted, pdf_warnings) =
                        extract_pdf_text_bounded(&bytes, &candidate.snippet);
                    body_text = extracted;
                    warnings.extend(pdf_warnings);
                }
            }
        }

        let headings = extract_pdf_headings(&body_text);
        let lang = detect_language(&format!("{} {}", candidate.title, body_text));
        let word_count = body_text.split_whitespace().count();

        Ok(InspectedContent {
            body_text,
            headings,
            code_blocks: 0,
            has_transcript: false,
            detected_language: lang,
            estimated_minutes: Some(((word_count / 180) as u32).max(5)),
            extraction_warnings: warnings,
        })
    }
}

pub fn parse_arxiv_atom(xml: &str) -> Vec<RawCandidate> {
    let mut reader = Reader::from_str(xml);
    let mut buf = Vec::new();
    let mut out = Vec::new();

    let mut in_entry = false;
    let mut current_tag = String::new();
    let mut id = String::new();
    let mut title = String::new();
    let mut summary = String::new();
    let mut published = String::new();
    let mut author = String::new();
    let mut pdf_link: Option<String> = None;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) => {
                let name = String::from_utf8_lossy(e.name().as_ref()).to_string();
                if name == "entry" {
                    in_entry = true;
                    id.clear();
                    title.clear();
                    summary.clear();
                    published.clear();
                    author.clear();
                    pdf_link = None;
                } else if in_entry {
                    if name == "link" {
                        let mut href = None;
                        let mut is_pdf = false;
                        for attr in e.attributes().flatten() {
                            let k = attr.key.as_ref();
                            let v = String::from_utf8_lossy(&attr.value).to_string();
                            if k == b"href" {
                                href = Some(v);
                            } else if (k == b"title" && v == "pdf")
                                || (k == b"type" && v == "application/pdf")
                            {
                                is_pdf = true;
                            }
                        }
                        if is_pdf {
                            pdf_link = href;
                        }
                    }
                    current_tag = name;
                }
            }
            Ok(Event::Empty(e)) if in_entry && e.name().as_ref() == b"link" => {
                let mut href = None;
                let mut is_pdf = false;
                for attr in e.attributes().flatten() {
                    let k = attr.key.as_ref();
                    let v = String::from_utf8_lossy(&attr.value).to_string();
                    if k == b"href" {
                        href = Some(v);
                    } else if (k == b"title" && v == "pdf")
                        || (k == b"type" && v == "application/pdf")
                    {
                        is_pdf = true;
                    }
                }
                if is_pdf {
                    pdf_link = href;
                }
            }
            Ok(Event::Text(t)) if in_entry => {
                if let Ok(txt) = t.unescape() {
                    match current_tag.as_str() {
                        "id" => id.push_str(&txt),
                        "title" => title.push_str(&txt),
                        "summary" => summary.push_str(&txt),
                        "published" => published.push_str(&txt),
                        "name" if author.is_empty() => author.push_str(&txt),
                        _ => {}
                    }
                }
            }
            Ok(Event::End(e)) => {
                let name = String::from_utf8_lossy(e.name().as_ref()).to_string();
                if name == "entry" && in_entry {
                    in_entry = false;
                    let clean_title = collapse_ws(&title);
                    let clean_summary = collapse_ws(&summary);
                    let year = published.get(0..4).and_then(|y| y.parse::<i32>().ok());
                    if !clean_title.is_empty() && !id.trim().is_empty() {
                        let url = id.trim().replace("http://", "https://");
                        out.push(RawCandidate {
                            url: url.clone(),
                            title: clean_title,
                            source_id: "academic".into(),
                            source_label: "arXiv PDF".into(),
                            format: MaterialFormat::Pdf,
                            author_or_channel: if author.trim().is_empty() {
                                None
                            } else {
                                Some(author.trim().to_string())
                            },
                            published_year: year,
                            language_hint: Some("EN".into()),
                            snippet: clean_summary,
                            duration_minutes: None,
                            pages_estimate: Some(12),
                            engagement_signal: Some(120),
                            is_free: true,
                            extra_url: pdf_link
                                .take()
                                .map(|u| u.replace("http://", "https://")),
                        });
                    }
                }
                current_tag.clear();
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    out
}

pub fn extract_pdf_text_bounded(bytes: &[u8], fallback_abstract: &str) -> (String, Vec<String>) {
    if bytes.len() > MAX_PDF_BYTES {
        return (
            fallback_abstract.to_string(),
            vec!["PDF excede limite de 5 MB — avaliado pelo resumo/metadados".into()],
        );
    }

    let doc = match lopdf::Document::load_mem(bytes) {
        Ok(d) => d,
        Err(_) => {
            return (
                fallback_abstract.to_string(),
                vec!["PDF protegido ou ilegível — avaliado pelo resumo/metadados".into()],
            );
        }
    };

    if doc.is_encrypted() {
        return (
            fallback_abstract.to_string(),
            vec!["PDF criptografado — avaliado pelo resumo/metadados".into()],
        );
    }

    let pages: Vec<u32> = doc.get_pages().keys().copied().take(MAX_PDF_PAGES).collect();
    let extracted = doc.extract_text(&pages).unwrap_or_default();
    let clean = collapse_ws(&extracted);

    if clean.len() < 80 {
        return (
            fallback_abstract.to_string(),
            vec!["Pouco texto extraível do PDF (possível scan) — usando resumo/metadados".into()],
        );
    }

    let combined = if fallback_abstract.trim().is_empty() {
        clean
    } else {
        format!("{}\n\n{}", fallback_abstract, clean)
    };
    (combined, vec![])
}

fn extract_pdf_headings(text: &str) -> Vec<String> {
    text.lines()
        .map(str::trim)
        .filter(|l| {
            let len = l.len();
            (6..=72).contains(&len)
                && (l.starts_with("1 ")
                    || l.starts_with("1.")
                    || l.starts_with("2.")
                    || l.starts_with("3.")
                    || l.starts_with("Introduction")
                    || l.starts_with("Conclusion")
                    || l.starts_with("Abstract"))
        })
        .take(6)
        .map(String::from)
        .collect()
}

fn reconstruct_openalex_abstract(val: Option<&Value>) -> String {
    let Some(map) = val.and_then(Value::as_object) else {
        return String::new();
    };
    let mut pairs: Vec<(usize, &str)> = Vec::new();
    for (word, positions) in map {
        if let Some(arr) = positions.as_array() {
            for pos in arr.iter().filter_map(Value::as_u64) {
                pairs.push((pos as usize, word.as_str()));
            }
        }
    }
    pairs.sort_by_key(|(pos, _)| *pos);
    pairs
        .into_iter()
        .take(250)
        .map(|(_, w)| w)
        .collect::<Vec<_>>()
        .join(" ")
}

fn collapse_ws(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_arxiv_atom_and_bounded_pdf_fallback() {
        let atom = r#"<?xml version="1.0" encoding="UTF-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <entry>
            <id>http://arxiv.org/abs/2401.12345v1</id>
            <published>2024-01-22T18:00:00Z</published>
            <title>Efficient Vector Search in Practice</title>
            <summary>We study HNSW and quantization techniques for vector databases.</summary>
            <author><name>Jane Doe</name></author>
            <link title="pdf" href="http://arxiv.org/pdf/2401.12345v1" rel="related" type="application/pdf"/>
          </entry>
        </feed>"#;
        let candidates = parse_arxiv_atom(atom);
        assert_eq!(candidates.len(), 1);
        assert_eq!(candidates[0].title, "Efficient Vector Search in Practice");
        assert_eq!(candidates[0].published_year, Some(2024));

        let huge = vec![b'0'; MAX_PDF_BYTES + 10];
        let (text, warnings) = extract_pdf_text_bounded(&huge, "Fallback abstract text");
        assert!(text.contains("Fallback abstract text"));
        assert!(!warnings.is_empty());

        let corrupt = b"not a valid pdf file";
        let (text2, warnings2) = extract_pdf_text_bounded(corrupt, "Abstract fallback");
        assert!(text2.contains("Abstract fallback"));
        assert!(!warnings2.is_empty());
    }
}
