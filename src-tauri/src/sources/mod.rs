pub mod academic;
pub mod web;
pub mod youtube;

use std::collections::HashSet;
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use async_trait::async_trait;
use futures::future::join_all;
use thiserror::Error;
use url::Url;

use crate::models::{InspectedContent, MaterialFormat, RawCandidate, TelemetryEvent, TelemetryStatus};

#[derive(Debug, Error)]
pub enum SourceError {
    #[error("HTTP error: {0}")]
    Http(String),
    #[error("Parse error: {0}")]
    Parse(String),
    #[error("Timeout")]
    Timeout,
}

#[async_trait]
pub trait SourceAdapter: Send + Sync {
    fn id(&self) -> &'static str;
    fn formats(&self) -> &'static [MaterialFormat];
    async fn search(
        &self,
        queries: &[String],
        limit: usize,
    ) -> Result<Vec<RawCandidate>, SourceError>;
    async fn inspect(&self, candidate: &RawCandidate) -> Result<InspectedContent, SourceError>;
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn canonical_url(raw: &str) -> String {
    if let Ok(mut parsed) = Url::parse(raw) {
        parsed.set_fragment(None);
        let s = parsed.to_string();
        s.trim_end_matches('/').to_lowercase()
    } else {
        raw.trim().to_lowercase()
    }
}

pub fn default_adapters(client: reqwest::Client) -> Vec<Arc<dyn SourceAdapter>> {
    vec![
        Arc::new(youtube::YouTubeAdapter::new(client.clone())),
        Arc::new(academic::AcademicAdapter::new(client.clone())),
        Arc::new(web::WebGuidesAdapter::new(client)),
    ]
}

pub async fn run_search_pipeline<F>(
    adapters: &[Arc<dyn SourceAdapter>],
    queries: &[String],
    formats: &[MaterialFormat],
    emit: F,
) -> Vec<(RawCandidate, InspectedContent)>
where
    F: Fn(TelemetryEvent) + Send + Sync + 'static,
{
    let emit = Arc::new(emit);
    let active: Vec<Arc<dyn SourceAdapter>> = adapters
        .iter()
        .filter(|a| {
            formats.is_empty()
                || a.formats().iter().any(|f| formats.contains(f))
        })
        .cloned()
        .collect();

    let search_tasks = active.into_iter().map(|adapter| {
        let queries = queries.to_vec();
        let emit = emit.clone();
        async move {
            let sid = adapter.id().to_string();
            emit(TelemetryEvent {
                source_id: sid.clone(),
                status: TelemetryStatus::Scan,
                message: format!("varrendo fonte {}", sid),
                progress: 15,
                timestamp_ms: now_ms(),
            });

            let res = tokio::time::timeout(
                Duration::from_secs(10),
                adapter.search(&queries, 5),
            )
            .await;

            match res {
                Ok(Ok(candidates)) => {
                    emit(TelemetryEvent {
                        source_id: sid.clone(),
                        status: TelemetryStatus::Fetch,
                        message: format!("{} candidatos encontrados", candidates.len()),
                        progress: 45,
                        timestamp_ms: now_ms(),
                    });
                    (adapter, candidates)
                }
                Ok(Err(e)) => {
                    emit(TelemetryEvent {
                        source_id: sid.clone(),
                        status: TelemetryStatus::Warn,
                        message: format!("falha na fonte ({}) — continuando com as demais", e),
                        progress: 100,
                        timestamp_ms: now_ms(),
                    });
                    (adapter, vec![])
                }
                Err(_) => {
                    emit(TelemetryEvent {
                        source_id: sid.clone(),
                        status: TelemetryStatus::Warn,
                        message: "timeout de busca (10s) — fonte ignorada".into(),
                        progress: 100,
                        timestamp_ms: now_ms(),
                    });
                    (adapter, vec![])
                }
            }
        }
    });

    let searched = join_all(search_tasks).await;

    let mut seen_urls = HashSet::new();
    let mut inspect_jobs = Vec::new();

    for (adapter, candidates) in searched {
        let mut kept = 0usize;
        for cand in candidates {
            if !formats.is_empty() && !formats.contains(&cand.format) {
                continue;
            }
            let key = canonical_url(&cand.url);
            if !seen_urls.insert(key) {
                continue;
            }
            kept += 1;
            if kept > 4 {
                break;
            }
            let adapter_c = adapter.clone();
            let emit_c = emit.clone();
            inspect_jobs.push(async move {
                let sid = adapter_c.id().to_string();
                emit_c(TelemetryEvent {
                    source_id: sid.clone(),
                    status: TelemetryStatus::Parse,
                    message: format!("inspecionando: {}", cand.title.chars().take(48).collect::<String>()),
                    progress: 72,
                    timestamp_ms: now_ms(),
                });

                let inspected = match tokio::time::timeout(
                    Duration::from_secs(8),
                    adapter_c.inspect(&cand),
                )
                .await
                {
                    Ok(Ok(content)) => content,
                    _ => InspectedContent {
                        body_text: cand.snippet.clone(),
                        headings: vec![],
                        code_blocks: 0,
                        has_transcript: false,
                        detected_language: cand.language_hint.clone().unwrap_or_else(|| "EN".into()),
                        estimated_minutes: cand.duration_minutes,
                        extraction_warnings: vec![
                            "Conteúdo completo indisponível — avaliado pelos metadados/resumo"
                                .into(),
                        ],
                    },
                };

                emit_c(TelemetryEvent {
                    source_id: sid,
                    status: TelemetryStatus::Ok,
                    message: format!("inspecionado: {}", cand.title.chars().take(42).collect::<String>()),
                    progress: 100,
                    timestamp_ms: now_ms(),
                });

                (cand, inspected)
            });
        }
    }

    join_all(inspect_jobs).await
}

pub async fn inspect_single_url(
    url_str: &str,
    client: &reqwest::Client,
) -> Result<(RawCandidate, InspectedContent), SourceError> {
    let parsed = Url::parse(url_str).map_err(|e| SourceError::Parse(e.to_string()))?;
    let host = parsed.host_str().unwrap_or_default().to_lowercase();
    let lower_path = parsed.path().to_lowercase();

    if host.contains("youtube.com") || host.contains("youtu.be") {
        let yt = youtube::YouTubeAdapter::new(client.clone());
        return yt.inspect_url(url_str).await;
    }

    if lower_path.ends_with(".pdf") || host.contains("arxiv.org") {
        let ac = academic::AcademicAdapter::new(client.clone());
        return ac.inspect_url(url_str).await;
    }

    let web_adapter = web::WebGuidesAdapter::new(client.clone());
    web_adapter.inspect_url(url_str).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    use async_trait::async_trait;
    use crate::models::{InspectedContent, MaterialFormat, RawCandidate, TelemetryStatus};

    struct FailingAdapter;
    #[async_trait]
    impl SourceAdapter for FailingAdapter {
        fn id(&self) -> &'static str {
            "failing-src"
        }
        fn formats(&self) -> &'static [MaterialFormat] {
            &[MaterialFormat::Guide]
        }
        async fn search(&self, _queries: &[String], _limit: usize) -> Result<Vec<RawCandidate>, SourceError> {
            Err(SourceError::Http("HTTP 429 rate limited".into()))
        }
        async fn inspect(&self, _candidate: &RawCandidate) -> Result<InspectedContent, SourceError> {
            Err(SourceError::Http("unreachable".into()))
        }
    }

    struct WorkingAdapter;
    #[async_trait]
    impl SourceAdapter for WorkingAdapter {
        fn id(&self) -> &'static str {
            "working-src"
        }
        fn formats(&self) -> &'static [MaterialFormat] {
            &[MaterialFormat::Guide]
        }
        async fn search(&self, _queries: &[String], _limit: usize) -> Result<Vec<RawCandidate>, SourceError> {
            Ok(vec![RawCandidate {
                url: "https://docs.example.org/guide".into(),
                title: "Solid Guide".into(),
                source_id: "working-src".into(),
                source_label: "Working".into(),
                format: MaterialFormat::Guide,
                author_or_channel: Some("Author".into()),
                published_year: Some(2026),
                language_hint: Some("EN".into()),
                snippet: "Snippet".into(),
                duration_minutes: Some(10),
                pages_estimate: None,
                engagement_signal: Some(100),
                is_free: true,
                extra_url: None,
            }])
        }
        async fn inspect(&self, _candidate: &RawCandidate) -> Result<InspectedContent, SourceError> {
            Ok(InspectedContent {
                body_text: "Detailed technical content with examples.".into(),
                headings: vec!["Intro".into()],
                code_blocks: 1,
                has_transcript: false,
                detected_language: "EN".into(),
                estimated_minutes: Some(10),
                extraction_warnings: vec![],
            })
        }
    }

    #[tokio::test]
    async fn test_pipeline_graceful_degradation_on_adapter_failure() {
        let adapters: Vec<Arc<dyn SourceAdapter>> =
            vec![Arc::new(FailingAdapter), Arc::new(WorkingAdapter)];
        let events = Arc::new(Mutex::new(Vec::new()));
        let events_clone = events.clone();

        let results = run_search_pipeline(
            &adapters,
            &["rust".into()],
            &[MaterialFormat::Guide],
            move |ev| {
                events_clone.lock().unwrap().push(ev);
            },
        )
        .await;

        assert_eq!(results.len(), 1);
        assert_eq!(results[0].0.title, "Solid Guide");
        let captured = events.lock().unwrap();
        assert!(captured
            .iter()
            .any(|e| e.source_id == "failing-src" && e.status == TelemetryStatus::Warn));
    }
}
