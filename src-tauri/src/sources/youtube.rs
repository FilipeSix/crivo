use std::collections::HashSet;
use std::time::Duration;

use async_trait::async_trait;
use quick_xml::events::Event;
use quick_xml::Reader;
use regex::Regex;
use serde_json::Value;

use crate::models::{InspectedContent, MaterialFormat, RawCandidate};
use crate::sources::{AdapterSearchOutput, SearchQuerySet, SourceAdapter, SourceError};
use crate::text::{detect_language, fold_accents};

const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

pub fn decode_html_entities(input: &str) -> String {
    let mut s = input
        .replace("&amp;", "&")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
        .replace("&quot;", "\"")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&nbsp;", " ");

    if let Ok(re_dec) = Regex::new(r"&#(\d+);") {
        s = re_dec
            .replace_all(&s, |caps: &regex::Captures| {
                caps[1]
                    .parse::<u32>()
                    .ok()
                    .and_then(char::from_u32)
                    .map(|c| c.to_string())
                    .unwrap_or_else(|| caps[0].to_string())
            })
            .into_owned();
    }
    if let Ok(re_hex) = Regex::new(r"&#[xX]([0-9a-fA-F]+);") {
        s = re_hex
            .replace_all(&s, |caps: &regex::Captures| {
                u32::from_str_radix(&caps[1], 16)
                    .ok()
                    .and_then(char::from_u32)
                    .map(|c| c.to_string())
                    .unwrap_or_else(|| caps[0].to_string())
            })
            .into_owned();
    }
    s
}

fn with_study_intent(q: &str, is_pt: bool) -> String {
    let norm = fold_accents(q);
    let has_intent = [
        "curso", "aula", "aulas", "tutorial", "course", "lecture", "lectures", "playlist",
        "bootcamp", "guia", "guide", "completo", "full",
    ]
    .iter()
    .any(|w| norm.contains(w));
    if has_intent {
        q.trim().to_string()
    } else if is_pt {
        format!("{} curso aula", q.trim())
    } else {
        format!("{} course tutorial", q.trim())
    }
}

fn is_off_topic_school_or_exam(title: &str, query_norm: &str) -> bool {
    let wants_exam = query_norm.contains("concurso")
        || query_norm.contains("enem")
        || query_norm.contains("vestibular");
    if wants_exam {
        return false;
    }
    let norm = fold_accents(title);
    ["para concursos", "enem", "vestibular", "ensino medio", "6o ano", "7o ano", "8o ano", "9o ano"]
        .iter()
        .any(|m| norm.contains(m))
}

fn title_query_overlap(cand: &RawCandidate, query_tokens: &[String]) -> usize {
    let hay = fold_accents(&format!("{} {}", cand.title, cand.snippet));
    query_tokens
        .iter()
        .filter(|tok| {
            let root = if tok.len() >= 5 { &tok[..5] } else { tok.as_str() };
            hay.contains(root)
        })
        .count()
}
fn is_opinion_vlog_title(title: &str) -> bool {
    let norm = fold_accents(title);
    [
        "precisa saber",
        "preciso saber",
        "do you need",
        "you don't need",
        "vale a pena",
        "tier list",
        "quanto ganha",
        "reacting to",
    ]
    .iter()
    .any(|m| norm.contains(m))
}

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
            source_label: if is_playlist {
                "YouTube Curso".into()
            } else {
                "YouTube".into()
            },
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

    async fn search_one(
        &self,
        q: &str,
        playlist_only: bool,
        limit: usize,
    ) -> Result<Vec<RawCandidate>, SourceError> {
        let sp = if playlist_only { "&sp=EgIQAw%3D%3D" } else { "" };
        let url = format!(
            "https://www.youtube.com/results?search_query={}{}",
            urlencoding::encode(q),
            sp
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
        let is_playlist = candidate.url.contains("/playlist?list=")
            || (candidate.url.contains("list=") && !candidate.url.contains("watch?v="));
        if is_playlist {
            return inspect_playlist_html(candidate, html);
        }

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
        let mut jobs: Vec<(String, bool)> = Vec::new();

        if let Some(ref pt) = queries.pt {
            jobs.push((with_study_intent(pt, true), false));
            jobs.push((pt.clone(), true));
        }
        if let Some(ref en) = queries.en {
            let same_as_pt = queries
                .pt
                .as_deref()
                .map(|p| p.eq_ignore_ascii_case(en))
                .unwrap_or(false);
            if !same_as_pt {
                jobs.push((with_study_intent(en, false), false));
                jobs.push((en.clone(), true));
            }
        }
        if jobs.is_empty() {
            for q in queries.all.iter().take(2) {
                jobs.push((with_study_intent(q, false), false));
            }
        }

        let per_query = limit.max(4);
        let futs = jobs
            .iter()
            .map(|(q, is_pl)| self.search_one(q, *is_pl, per_query));
        let results = futures::future::join_all(futs).await;

        let all_query_norm = fold_accents(&queries.all.join(" "));
        let query_tokens: Vec<String> = crate::text::extract_concepts(&all_query_norm, None);

        let mut seen = HashSet::new();
        let mut pt_bucket = Vec::new();
        let mut en_bucket = Vec::new();
        let pt_end_idx = if queries.pt.is_some() { 2 } else { 0 };

        for (idx, res) in results.into_iter().enumerate() {
            match res {
                Ok(found) => {
                    for cand in found {
                        if is_off_topic_school_or_exam(&cand.title, &all_query_norm) {
                            continue;
                        }
                        if seen.insert(cand.url.clone()) {
                            if idx < pt_end_idx {
                                pt_bucket.push(cand);
                            } else {
                                en_bucket.push(cand);
                            }
                        }
                    }
                }
                Err(e) => output.warnings.push(format!("YouTube parcial ({})", e)),
            }
        }

        let sort_bucket = |bucket: &mut Vec<RawCandidate>| {
            bucket.sort_by_key(|c| {
                let is_vlog = is_opinion_vlog_title(&c.title);
                let overlap = title_query_overlap(c, &query_tokens);
                let is_course = c.format == MaterialFormat::Course;
                let substantial = c.duration_minutes.map(|m| m >= 6).unwrap_or(false);
                let eng = c.engagement_signal.unwrap_or(0);
                (
                    is_vlog,
                    std::cmp::Reverse(overlap),
                    !is_course,
                    !substantial,
                    std::cmp::Reverse(eng),
                )
            });
        };
        sort_bucket(&mut pt_bucket);
        sort_bucket(&mut en_bucket);

        // Interleave PT and EN buckets fairly so neither crowds out the other
        let mut collected = Vec::new();
        let max_len = pt_bucket.len().max(en_bucket.len());
        for i in 0..max_len {
            if let Some(item) = pt_bucket.get(i) {
                collected.push(item.clone());
            }
            if let Some(item) = en_bucket.get(i) {
                collected.push(item.clone());
            }
        }

        collected.truncate(limit);
        output.candidates = collected;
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
                    let clean = decode_html_entities(&raw.replace('\n', " "));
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

fn extract_yt_initial_data(html: &str) -> Option<Value> {
    let marker = "var ytInitialData = ";
    let start = html.find(marker)?;
    let rest = &html[start + marker.len()..];
    let end = rest.find(";</script>").or_else(|| rest.find(";\n"))?;
    serde_json::from_str::<Value>(&rest[..end]).ok()
}

fn join_runs(val: Option<&Value>) -> String {
    let Some(v) = val else {
        return String::new();
    };
    if let Some(s) = v.get("simpleText").and_then(Value::as_str) {
        return decode_html_entities(s);
    }
    if let Some(s) = v.get("content").and_then(Value::as_str) {
        return decode_html_entities(s);
    }
    if let Some(runs) = v.get("runs").and_then(Value::as_array) {
        let joined: String = runs
            .iter()
            .filter_map(|r| r.get("text").and_then(Value::as_str))
            .collect();
        return decode_html_entities(&joined);
    }
    if let Some(s) = v.as_str() {
        return decode_html_entities(s);
    }
    String::new()
}

fn inspect_playlist_html(candidate: &RawCandidate, html: &str) -> InspectedContent {
    let mut lessons: Vec<String> = Vec::new();
    let mut description = extract_json_string_field(html, "descriptionText")
        .or_else(|| extract_json_string_field(html, "description"))
        .unwrap_or_default();

    if let Some(val) = extract_yt_initial_data(html) {
        if description.is_empty() {
            if let Some(desc) = val
                .pointer("/metadata/playlistMetadataRenderer/description")
                .and_then(Value::as_str)
            {
                description = decode_html_entities(desc);
            }
        }
        collect_playlist_lessons(&val, &mut lessons);
    }

    let mut body_parts = Vec::new();
    if !description.trim().is_empty() {
        body_parts.push(description.trim().to_string());
    }
    if !lessons.is_empty() {
        body_parts.push(lessons.join("\n"));
    } else if !candidate.snippet.trim().is_empty() {
        body_parts.push(candidate.snippet.clone());
    }

    let body_text = body_parts.join("\n\n");
    let lang = detect_language(&format!("{} {}", candidate.title, body_text));

    InspectedContent {
        body_text,
        headings: lessons.into_iter().take(12).collect(),
        code_blocks: 0,
        has_transcript: false,
        detected_language: lang,
        estimated_minutes: candidate.duration_minutes,
        extraction_warnings: vec![],
    }
}

fn collect_playlist_lessons(val: &Value, out: &mut Vec<String>) {
    if out.len() >= 25 {
        return;
    }
    match val {
        Value::Object(map) => {
            if let Some(pvr) = map.get("playlistVideoRenderer") {
                let title = join_runs(pvr.get("title"));
                if !title.trim().is_empty() && !out.contains(&title) {
                    out.push(title);
                }
            }
            if let Some(lvm) = map.get("lockupViewModel") {
                let content_type = lvm.get("contentType").and_then(Value::as_str).unwrap_or("");
                if content_type == "LOCKUP_CONTENT_TYPE_VIDEO" {
                    let title = join_runs(lvm.pointer("/metadata/lockupMetadataViewModel/title"));
                    if !title.trim().is_empty() && !out.contains(&title) {
                        out.push(title);
                    }
                }
            }
            for child in map.values() {
                collect_playlist_lessons(child, out);
            }
        }
        Value::Array(arr) => {
            for child in arr {
                collect_playlist_lessons(child, out);
            }
        }
        _ => {}
    }
}

pub fn parse_youtube_search_html(html: &str, limit: usize) -> Vec<RawCandidate> {
    let Some(val) = extract_yt_initial_data(html) else {
        return vec![];
    };

    let mut results = Vec::new();
    collect_renderers(&val, &mut results, limit);
    results
}

fn collect_renderers(val: &Value, out: &mut Vec<RawCandidate>, limit: usize) {
    if out.len() >= limit {
        return;
    }
    match val {
        Value::Object(map) => {
            if let Some(pr) = map.get("playlistRenderer") {
                if let Some(cand) = parse_playlist_renderer(pr) {
                    out.push(cand);
                    if out.len() >= limit {
                        return;
                    }
                }
            }
            if let Some(lvm) = map.get("lockupViewModel") {
                if let Some(cand) = parse_lockup_course_viewmodel(lvm) {
                    out.push(cand);
                    if out.len() >= limit {
                        return;
                    }
                }
            }
            if let Some(vr) = map.get("videoRenderer") {
                if let Some(cand) = parse_video_renderer(vr) {
                    out.push(cand);
                    if out.len() >= limit {
                        return;
                    }
                }
            }
            for child in map.values() {
                collect_renderers(child, out, limit);
            }
        }
        Value::Array(arr) => {
            for child in arr {
                collect_renderers(child, out, limit);
            }
        }
        _ => {}
    }
}

fn parse_video_renderer(vr: &Value) -> Option<RawCandidate> {
    let id = vr.get("videoId").and_then(Value::as_str)?;
    let title = join_runs(vr.get("title"));
    if title.is_empty() {
        return None;
    }
    let channel = {
        let ch = join_runs(vr.get("ownerText"));
        if ch.is_empty() {
            None
        } else {
            Some(ch)
        }
    };
    let length_txt = join_runs(vr.get("lengthText"));
    let duration_minutes = parse_clock_minutes(&length_txt);
    // Filter out YouTube Shorts and very short clips (< 3 min)
    if duration_minutes.map(|m| m < 3).unwrap_or(false) {
        return None;
    }

    let views_txt = {
        let vt = join_runs(vr.get("viewCountText"));
        if vt.is_empty() {
            join_runs(vr.get("shortViewCountText"))
        } else {
            vt
        }
    };
    let views = parse_view_count(&views_txt);
    let snippet = vr
        .pointer("/detailedMetadataSnippets/0/snippetText")
        .map(|s| join_runs(Some(s)))
        .unwrap_or_default();

    let lower_title = fold_accents(&title);
    let is_course_like = lower_title.contains("curso completo")
        || lower_title.contains("full course")
        || lower_title.contains("complete course")
        || lower_title.contains("aulao")
        || duration_minutes.map(|m| m >= 60).unwrap_or(false);

    Some(RawCandidate {
        url: format!("https://www.youtube.com/watch?v={}", id),
        title: title.clone(),
        source_id: "youtube".into(),
        source_label: if is_course_like {
            "YouTube Curso".into()
        } else {
            "YouTube".into()
        },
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
        engagement_signal: views.map(|v| (v / 100).max(1)),
        is_free: true,
        extra_url: None,
    })
}

fn parse_playlist_renderer(pr: &Value) -> Option<RawCandidate> {
    let id = pr.get("playlistId").and_then(Value::as_str)?;
    let title = join_runs(pr.get("title"));
    if title.is_empty() {
        return None;
    }
    let channel = {
        let ch = join_runs(pr.get("shortBylineText"));
        if ch.is_empty() {
            let l = join_runs(pr.get("longBylineText"));
            if l.is_empty() { None } else { Some(l) }
        } else {
            Some(ch)
        }
    };
    let video_count = pr
        .get("videoCount")
        .and_then(|v| {
            v.as_u64()
                .or_else(|| v.as_str().and_then(parse_digits))
        })
        .or_else(|| parse_digits(&join_runs(pr.get("videoCountText"))))
        .unwrap_or(6) as u32;

    let mut lesson_titles = Vec::new();
    if let Some(videos) = pr.get("videos").and_then(Value::as_array) {
        for v in videos.iter().take(8) {
            let lt = join_runs(v.pointer("/childVideoRenderer/title"));
            if !lt.is_empty() {
                lesson_titles.push(lt);
            }
        }
    }
    let raw_for_lang = format!("{} {}", title, lesson_titles.join(" "));
    let snippet = if lesson_titles.is_empty() {
        format!("Playlist de curso com {} aulas", video_count)
    } else {
        format!(
            "Curso com {} aulas: {}",
            video_count,
            lesson_titles.join(" · ")
        )
    };

    Some(RawCandidate {
        url: format!("https://www.youtube.com/playlist?list={}", id),
        title: title.clone(),
        source_id: "youtube".into(),
        source_label: "YouTube Curso".into(),
        format: MaterialFormat::Course,
        author_or_channel: channel,
        published_year: None,
        language_hint: Some(detect_language(&raw_for_lang)),
        snippet,
        duration_minutes: Some((video_count * 15).clamp(25, 600)),
        pages_estimate: None,
        engagement_signal: Some((video_count as u64 * 35).clamp(160, 750)),
        is_free: true,
        extra_url: None,
    })
}

fn parse_lockup_course_viewmodel(lvm: &Value) -> Option<RawCandidate> {
    let id = lvm.get("contentId").and_then(Value::as_str)?;
    let content_type = lvm.get("contentType").and_then(Value::as_str).unwrap_or("");
    let is_course_or_playlist = matches!(
        content_type,
        "LOCKUP_CONTENT_TYPE_COURSE" | "LOCKUP_CONTENT_TYPE_PLAYLIST"
    ) || lvm.pointer("/contentImage/collectionThumbnailViewModel").is_some();
    if !is_course_or_playlist {
        return None;
    }

    let title = join_runs(lvm.pointer("/metadata/lockupMetadataViewModel/title"));
    if title.is_empty() {
        return None;
    }

    let mut channel: Option<String> = None;
    let mut parts_text: Vec<String> = Vec::new();

    if let Some(rows) = lvm
        .pointer("/metadata/lockupMetadataViewModel/metadata/contentMetadataViewModel/metadataRows")
        .and_then(Value::as_array)
    {
        for (idx, row) in rows.iter().enumerate() {
            if let Some(parts) = row.get("metadataParts").and_then(Value::as_array) {
                for p in parts {
                    let txt = join_runs(p.get("text"));
                    let trimmed = txt.trim();
                    if trimmed.is_empty() {
                        continue;
                    }
                    if idx == 0 && channel.is_none() {
                        channel = Some(trimmed.to_string());
                        continue;
                    }
                    let lower = fold_accents(trimmed);
                    if matches!(
                        lower.as_str(),
                        "curso" | "playlist" | "confira o curso completo" | "view full playlist" | "view full course"
                    ) {
                        continue;
                    }
                    parts_text.push(trimmed.to_string());
                }
            }
        }
    }

    let badge_text = lvm
        .pointer("/contentImage/collectionThumbnailViewModel/primaryThumbnail/thumbnailViewModel/overlays/0/thumbnailOverlayBadgeViewModel/thumbnailBadges/0/thumbnailBadgeViewModel/text")
        .and_then(Value::as_str)
        .unwrap_or("");
    let lesson_count = parse_digits(badge_text).unwrap_or(8) as u32;

    let raw_for_lang = format!("{} {}", title, parts_text.join(" "));
    let snippet = if parts_text.is_empty() {
        format!("Curso completo com {} lições", lesson_count)
    } else {
        format!("Curso ({} lições): {}", lesson_count, parts_text.join("\n"))
    };

    Some(RawCandidate {
        url: format!("https://www.youtube.com/playlist?list={}", id),
        title: title.clone(),
        source_id: "youtube".into(),
        source_label: "YouTube Curso".into(),
        format: MaterialFormat::Course,
        author_or_channel: channel,
        published_year: None,
        language_hint: Some(detect_language(&raw_for_lang)),
        snippet,
        duration_minutes: Some((lesson_count * 15).clamp(25, 600)),
        pages_estimate: None,
        engagement_signal: Some((lesson_count as u64 * 35).clamp(180, 800)),
        is_free: true,
        extra_url: None,
    })
}

fn parse_clock_minutes(s: &str) -> Option<u32> {
    let parts: Vec<u32> = s.split(':').filter_map(|p| p.trim().parse().ok()).collect();
    match parts.as_slice() {
        [m, _sec] => Some(*m),
        [h, m, _sec] => Some(h * 60 + m),
        _ => None,
    }
}

pub fn parse_view_count(s: &str) -> Option<u64> {
    let lower = fold_accents(s);
    if let Ok(re) = Regex::new(r"(\d+(?:[.,]\d+)?)\s*(bilhoes|bilhao|bi|milhoes|milhao|mi|mil|[kmb])\b") {
        if let Some(caps) = re.captures(&lower) {
            let num_str = caps[1].replace(',', ".");
            if let Ok(base) = num_str.parse::<f64>() {
                let unit = &caps[2];
                let mult = match unit {
                    "bilhoes" | "bilhao" | "bi" | "b" => 1_000_000_000.0,
                    "milhoes" | "milhao" | "mi" | "m" => 1_000_000.0,
                    "mil" | "k" => 1_000.0,
                    _ => 1.0,
                };
                return Some((base * mult).round() as u64);
            }
        }
    }
    parse_digits(&lower)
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

pub fn extract_json_string_field(html: &str, key: &str) -> Option<String> {
    let marker = format!("\"{}\":\"", key);
    let start = html.find(&marker)?;
    let rest = &html[start + marker.len()..];

    let mut raw_len = 0usize;
    let mut escaped = false;
    let mut closed = false;
    for (idx, ch) in rest.char_indices() {
        if escaped {
            escaped = false;
        } else if ch == '\\' {
            escaped = true;
        } else if ch == '"' {
            raw_len = idx;
            closed = true;
            break;
        }
    }
    if !closed {
        return None;
    }
    let slice = &rest[..raw_len];
    let decoded = if let Ok(s) = serde_json::from_str::<String>(&format!("\"{}\"", slice)) {
        decode_html_entities(&s)
    } else {
        decode_html_entities(&slice.replace("\\n", "\n").replace("\\\"", "\"").replace("\\\\", "\\"))
    };
    if decoded.trim().is_empty() {
        None
    } else {
        Some(decoded)
    }
}

fn extract_meta_or_title(html: &str) -> Option<String> {
    let re = Regex::new(r"(?is)<title>(.*?)</title>").ok()?;
    let cap = re.captures(html)?;
    Some(decode_html_entities(&cap[1].replace(" - YouTube", "")).trim().to_string())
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

    #[test]
    fn test_youtube_playlist_lockup_unicode_escapes_and_view_counts() {
        assert_eq!(parse_view_count("120 mil visualizações"), Some(120_000));
        assert_eq!(parse_view_count("1,2 mi de visualizações"), Some(1_200_000));
        assert_eq!(parse_view_count("45K views"), Some(45_000));
        assert_eq!(parse_view_count("1.5M views"), Some(1_500_000));
        assert_eq!(parse_view_count("310.932 visualizações"), Some(310_932));

        let escaped_html = r#"{"shortDescription":"Matem\u00e1tica &amp; L\u00f3gica &#39;Pr\u00e1tica&#39;\n00:00 Introdu\u00e7\u00e3o"}"#;
        let desc = extract_json_string_field(escaped_html, "shortDescription").unwrap();
        assert!(desc.contains("Matemática & Lógica 'Prática'"), "got: {}", desc);
        assert!(desc.contains("Introdução"), "got: {}", desc);

        let fake_initial_data = r#"<html><script>var ytInitialData = {"contents":[
            {"playlistRenderer":{
                "playlistId":"PL12345",
                "title":{"simpleText":"Curso de Matem\u00e1tica para Programa\u00e7\u00e3o"},
                "shortBylineText":{"runs":[{"text":"Canal Tech"}]},
                "videoCount":"18",
                "videos":[{"childVideoRenderer":{"title":{"simpleText":"Aula 1: L\u00f3gica Booleana"}}}]
            }},
            {"lockupViewModel":{
                "contentId":"PL99999",
                "contentType":"LOCKUP_CONTENT_TYPE_COURSE",
                "contentImage":{"collectionThumbnailViewModel":{"primaryThumbnail":{"thumbnailViewModel":{"overlays":[{"thumbnailOverlayBadgeViewModel":{"thumbnailBadges":[{"thumbnailBadgeViewModel":{"text":"24 li\u00e7\u00f5es"}}]}}]}}}},
                "metadata":{"lockupMetadataViewModel":{"title":{"content":"Mathematics for Computer Science"},"metadata":{"contentMetadataViewModel":{"metadataRows":[{"metadataParts":[{"text":{"content":"MIT OpenCourseWare"}}]},{"metadataParts":[{"text":{"content":"Lecture 1: Proofs & Induction"}}]}]}}}}
            }},
            {"videoRenderer":{
                "videoId":"vid_long",
                "title":{"runs":[{"text":"Linear Algebra &amp; Code"}]},
                "ownerText":{"runs":[{"text":"MathCode"}]},
                "lengthText":{"simpleText":"22:10"},
                "viewCountText":{"simpleText":"120 mil visualiza\u00e7\u00f5es"}
            }},
            {"videoRenderer":{
                "videoId":"vid_short",
                "title":{"runs":[{"text":"Quick Short"}]},
                "lengthText":{"simpleText":"0:55"}
            }}
        ]};</script></html>"#;

        let cands = parse_youtube_search_html(fake_initial_data, 10);
        assert_eq!(cands.len(), 3, "short <3min should be skipped, got {:?}", cands);
        assert_eq!(cands[0].format, MaterialFormat::Course);
        assert_eq!(cands[0].source_label, "YouTube Curso");
        assert!(cands[0].title.contains("Matemática para Programação"));
        assert!(cands[0].snippet.contains("Lógica Booleana"));

        assert_eq!(cands[1].format, MaterialFormat::Course);
        assert_eq!(cands[1].author_or_channel.as_deref(), Some("MIT OpenCourseWare"));
        assert!(cands[1].snippet.contains("Lecture 1"));

        assert_eq!(cands[2].format, MaterialFormat::Video);
        assert_eq!(cands[2].title, "Linear Algebra & Code");
        assert_eq!(cands[2].engagement_signal, Some(1200));
    }
}
