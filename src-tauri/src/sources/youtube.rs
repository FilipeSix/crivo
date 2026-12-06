use std::time::Duration;

use async_trait::async_trait;
use quick_xml::events::Event;
use quick_xml::Reader;
use regex::Regex;
use serde_json::Value;

use crate::models::{InspectedContent, MaterialFormat, RawCandidate};
use crate::sources::{AdapterSearchOutput, SearchQuerySet, SourceAdapter, SourceError};
use crate::text::detect_language;

const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

pub struct YouTubeAdapter {
    client: reqwest::Client,
}

impl YouTubeAdapter {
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
            .header("Accept-Language", "pt-BR,pt;q=0.9,en;q=0.8")
            .send()
            .await
            .map_err(|e| SourceError::Http(e.to_string()))?;

        if !resp.status().is_success() {
            return Err(SourceError::Http(format!("YouTube HTTP {}", resp.status())));
        }

        let html = resp
            .text()
            .await
            .map_err(|e| SourceError::Http(e.to_string()))?;

        let title = extract_meta_or_title(&html).unwrap_or_else(|| "Vídeo do YouTube".into());
        let is_playlist = url.contains("list=") && !url.contains("watch?v=");

        let candidate = RawCandidate {
            url: url.to_string(),
            title,
            source_id: "youtube".into(),
            source_label: "YouTube".into(),
            format: if is_playlist {
                MaterialFormat::Course
            } else {
                MaterialFormat::Video
            },
            author_or_channel: extract_json_string_field(&html, "ownerChannelName"),
            published_year: extract_publish_year(&html),
            language_hint: None,
            snippet: String::new(),
            duration_minutes: extract_duration_minutes(&html),
            pages_estimate: None,
            engagement_signal: extract_view_count(&html),
            is_free: true,
            extra_url: None,
        };

        let inspected = self.inspect_from_html(&candidate, &html).await;
        Ok((candidate, inspected))
    }

    async fn search_one(&self, q: &str, limit: usize) -> Result<Vec<RawCandidate>, SourceError> {
        let url = format!(
            "https://www.youtube.com/results?search_query={}",
            urlencoding::encode(q)
        );
        let resp = tokio::time::timeout(
            Duration::from_millis(6500),
            self.client
                .get(&url)
                .header("User-Agent", USER_AGENT)
                .header("Accept-Language", "pt-BR,pt;q=0.9,en;q=0.8")
                .send(),
        )
        .await
        .map_err(|_| SourceError::Timeout)?
        .map_err(|e| SourceError::Http(e.to_string()))?;

        if !resp.status().is_success() {
            return Err(SourceError::Http(format!("YouTube HTTP {}", resp.status())));
        }
        let html = resp
            .text()
            .await
            .map_err(|e| SourceError::Http(e.to_string()))?;
        if !html.contains("var ytInitialData = ") {
            return Err(SourceError::Parse(
                "YouTube retornou página de consentimento/CAPTCHA".into(),
            ));
        }
        Ok(parse_youtube_search_html(&html, limit))
    }

    async fn inspect_from_html(&self, candidate: &RawCandidate, html: &str) -> InspectedContent {
        let description = extract_json_string_field(html, "shortDescription").unwrap_or_default();
        let chapters = extract_chapters_from_description(&description);
        let caption_url = extract_caption_track_url(html);

        let mut warnings = Vec::new();
        let mut has_transcript = false;
        let mut transcript_text = String::new();

        if let Some(cap_url) = caption_url {
            if let Ok(resp) = self
                .client
                .get(&cap_url)
                .header("User-Agent", USER_AGENT)
                .send()
                .await
            {
                if resp.status().is_success() {
                    if let Ok(xml) = resp.text().await {
                        let parsed = parse_timedtext_xml(&xml);
                        if !parsed.trim().is_empty() {
                            transcript_text = parsed;
                            has_transcript = true;
                        }
                    }
                }
            }
        }

        if !has_transcript {
            warnings.push(
                "Sem transcrição pública disponível — avaliado por descrição e capítulos".into(),
            );
        }

        let body_text = if has_transcript {
            format!("{}\n\n{}", description, transcript_text)
        } else if !description.trim().is_empty() {
            description
        } else {
            candidate.snippet.clone()
        };

        let lang = detect_language(&format!("{} {}", candidate.title, body_text));

        InspectedContent {
            body_text,
            headings: chapters,
            code_blocks: 0,
            has_transcript,
            detected_language: lang,
            estimated_minutes: candidate.duration_minutes,
            extraction_warnings: warnings,
        }
    }
}

#[async_trait]
impl SourceAdapter for YouTubeAdapter {
    fn id(&self) -> &'static str {
        "youtube"
    }

    fn formats(&self) -> &'static [MaterialFormat] {
        &[MaterialFormat::Video, MaterialFormat::Course]
    }

    async fn search(
        &self,
        queries: &SearchQuerySet,
        limit: usize,
    ) -> Result<AdapterSearchOutput, SourceError> {
        let mut output = AdapterSearchOutput::default();
        let targets: Vec<String> = queries.all.iter().take(2).cloned().collect();
        let per_query = (limit / targets.len().max(1)).max(2);

        let futs = targets.iter().map(|q| self.search_one(q, per_query));
        let results = futures::future::join_all(futs).await;

        for res in results {
            match res {
                Ok(found) => output.candidates.extend(found),
                Err(e) => output.warnings.push(format!("YouTube parcial ({})", e)),
            }
        }

        output.candidates.truncate(limit);
        Ok(output)
    }

    async fn inspect(&self, candidate: &RawCandidate) -> Result<InspectedContent, SourceError> {
        let resp = self
            .client
            .get(&candidate.url)
            .header("User-Agent", USER_AGENT)
            .header("Accept-Language", "pt-BR,pt;q=0.9,en;q=0.8")
            .send()
            .await
            .map_err(|e| SourceError::Http(e.to_string()))?;

        if !resp.status().is_success() {
            return Err(SourceError::Http(format!("YouTube HTTP {}", resp.status())));
        }

        let html = resp
            .text()
            .await
            .map_err(|e| SourceError::Http(e.to_string()))?;

        Ok(self.inspect_from_html(candidate, &html).await)
    }
}

pub fn parse_timedtext_xml(xml: &str) -> String {
    let mut reader = Reader::from_str(xml);
    let mut buf = Vec::new();
    let mut lines = Vec::new();
    let mut current_start: Option<f64> = None;

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(e)) if e.name().as_ref() == b"text" => {
                current_start = e
                    .attributes()
                    .flatten()
                    .find(|a| a.key.as_ref() == b"start")
                    .and_then(|a| {
                        std::str::from_utf8(&a.value)
                            .ok()
                            .and_then(|s| s.parse::<f64>().ok())
                    });
            }
            Ok(Event::Text(t)) => {
                if let Ok(raw) = t.unescape() {
                    let clean = raw
                        .replace("&#39;", "'")
                        .replace("&quot;", "\"")
                        .replace("&amp;", "&")
                        .replace('\n', " ");
                    let trimmed = clean.trim();
                    if !trimmed.is_empty() {
                        if let Some(secs) = current_start {
                            let total_s = secs as u64;
                            let mins = total_s / 60;
                            let rem = total_s % 60;
                            lines.push(format!("[{:02}:{:02}] {}", mins, rem, trimmed));
                        } else {
                            lines.push(trimmed.to_string());
                        }
                    }
                }
            }
            Ok(Event::End(e)) if e.name().as_ref() == b"text" => {
                current_start = None;
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    lines.join("\n")
}

pub fn extract_chapters_from_description(description: &str) -> Vec<String> {
    let re = Regex::new(r"(?m)^\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–—:]?\s*(.{2,80})$").ok();
    let Some(re) = re else {
        return vec![];
    };
    re.captures_iter(description)
        .take(12)
        .map(|c| format!("{} {}", c[1].trim(), c[2].trim()))
        .collect()
}

fn parse_youtube_search_html(html: &str, limit: usize) -> Vec<RawCandidate> {
    let marker = "var ytInitialData = ";
    let Some(start) = html.find(marker) else {
        return vec![];
    };
    let rest = &html[start + marker.len()..];
    let Some(end) = rest.find(";</script>") else {
        return vec![];
    };
    let json_str = &rest[..end];
    let Ok(val) = serde_json::from_str::<Value>(json_str) else {
        return vec![];
    };

    let mut results = Vec::new();
    collect_video_renderers(&val, &mut results, limit);
    results
}

fn collect_video_renderers(val: &Value, out: &mut Vec<RawCandidate>, limit: usize) {
    if out.len() >= limit {
        return;
    }
    match val {
        Value::Object(map) => {
            if let Some(vr) = map.get("videoRenderer") {
                if let Some(id) = vr.get("videoId").and_then(Value::as_str) {
                    let title = vr
                        .pointer("/title/runs/0/text")
                        .and_then(Value::as_str)
                        .unwrap_or("Vídeo sem título")
                        .to_string();
                    let channel = vr
                        .pointer("/ownerText/runs/0/text")
                        .and_then(Value::as_str)
                        .map(String::from);
                    let length_txt = vr
                        .pointer("/lengthText/simpleText")
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let duration_minutes = parse_clock_minutes(length_txt);
                    if duration_minutes.map(|m| m < 2).unwrap_or(false) {
                        return;
                    }
                    let views = vr
                        .pointer("/viewCountText/simpleText")
                        .and_then(Value::as_str)
                        .and_then(parse_digits);
                    let snippet = vr
                        .pointer("/detailedMetadataSnippets/0/snippetText/runs")
                        .and_then(Value::as_array)
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|r| r.get("text").and_then(Value::as_str))
                                .collect::<Vec<_>>()
                                .join("")
                        })
                        .unwrap_or_default();

                    let is_course_like = title.to_lowercase().contains("curso completo")
                        || title.to_lowercase().contains("full course")
                        || duration_minutes.map(|m| m >= 75).unwrap_or(false);

                    out.push(RawCandidate {
                        url: format!("https://www.youtube.com/watch?v={}", id),
                        title: title.clone(),
                        source_id: "youtube".into(),
                        source_label: "YouTube".into(),
                        format: if is_course_like {
                            MaterialFormat::Course
                        } else {
                            MaterialFormat::Video
                        },
                        author_or_channel: channel,
                        published_year: None,
                        language_hint: Some(detect_language(&format!("{} {}", title, snippet))),
                        snippet,
                        duration_minutes,
                        pages_estimate: None,
                        engagement_signal: views.map(|v| v / 100),
                        is_free: true,
                        extra_url: None,
                    });
                }
            }
            for child in map.values() {
                collect_video_renderers(child, out, limit);
            }
        }
        Value::Array(arr) => {
            for child in arr {
                collect_video_renderers(child, out, limit);
            }
        }
        _ => {}
    }
}

fn parse_clock_minutes(s: &str) -> Option<u32> {
    let parts: Vec<u32> = s.split(':').filter_map(|p| p.trim().parse().ok()).collect();
    match parts.as_slice() {
        [m, _sec] => Some(*m),
        [h, m, _sec] => Some(h * 60 + m),
        _ => None,
    }
}

fn parse_digits(s: &str) -> Option<u64> {
    let digits: String = s.chars().filter(|c| c.is_ascii_digit()).collect();
    digits.parse().ok()
}

fn extract_caption_track_url(html: &str) -> Option<String> {
    let marker = "\"captionTracks\":[";
    let start = html.find(marker)?;
    let rest = &html[start + marker.len()..];
    let base_marker = "\"baseUrl\":\"";
    let b_start = rest.find(base_marker)?;
    let after = &rest[b_start + base_marker.len()..];
    let b_end = after.find('"')?;
    let raw = &after[..b_end];
    Some(raw.replace("\\u0026", "&"))
}

fn extract_json_string_field(html: &str, key: &str) -> Option<String> {
    let marker = format!("\"{}\":\"", key);
    let start = html.find(&marker)?;
    let rest = &html[start + marker.len()..];
    let mut out = String::new();
    let mut escaped = false;
    for ch in rest.chars() {
        if escaped {
            match ch {
                'n' => out.push('\n'),
                '"' => out.push('"'),
                '\\' => out.push('\\'),
                other => out.push(other),
            }
            escaped = false;
        } else if ch == '\\' {
            escaped = true;
        } else if ch == '"' {
            break;
        } else {
            out.push(ch);
        }
    }
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}

fn extract_meta_or_title(html: &str) -> Option<String> {
    let re = Regex::new(r"(?is)<title>(.*?)</title>").ok()?;
    let cap = re.captures(html)?;
    Some(cap[1].replace(" - YouTube", "").trim().to_string())
}

fn extract_publish_year(html: &str) -> Option<i32> {
    let re = Regex::new(r#""publishDate":"(\d{4})-"#).ok()?;
    re.captures(html)?.get(1)?.as_str().parse().ok()
}

fn extract_duration_minutes(html: &str) -> Option<u32> {
    let re = Regex::new(r#""lengthSeconds":"(\d+)""#).ok()?;
    let secs: u32 = re.captures(html)?.get(1)?.as_str().parse().ok()?;
    Some((secs / 60).max(1))
}

fn extract_view_count(html: &str) -> Option<u64> {
    let re = Regex::new(r#""viewCount":"(\d+)""#).ok()?;
    let views: u64 = re.captures(html)?.get(1)?.as_str().parse().ok()?;
    Some(views / 100)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_watch_metadata_and_timedtext_xml() {
        let xml = r#"<transcript>
            <text start="12.5" dur="4.0">Welcome to vector databases explained.</text>
            <text start="75.0" dur="5.0">Here is how HNSW indexing works with embeddings.</text>
        </transcript>"#;
        let transcript = parse_timedtext_xml(xml);
        assert!(transcript.contains("[00:12] Welcome to vector databases explained."));
        assert!(transcript.contains("[01:15] Here is how HNSW indexing works with embeddings."));

        let chapters =
            extract_chapters_from_description("00:00 Intro\n03:45 Embeddings\n12:10 Benchmark");
        assert_eq!(chapters.len(), 3);
        assert_eq!(chapters[1], "03:45 Embeddings");
    }
}
