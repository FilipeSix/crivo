pub mod academic;
pub mod web;
pub mod youtube;

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use async_trait::async_trait;
use futures::future::join_all;
use thiserror::Error;
use url::Url;

use crate::models::{InspectedContent, MaterialFormat, RawCandidate, TelemetryEvent, TelemetryStatus};
use crate::query::TopicDomain;

#[derive(Debug, Error)]
pub enum SourceError {
    #[error("HTTP error: {0}")]
    Http(String),
    #[error("Parse error: {0}")]
    Parse(String),
    #[error("Timeout")]
    Timeout,
}

#[derive(Debug, Clone)]
pub struct SearchQuerySet {
    pub pt: Option<String>,
    pub en: Option<String>,
    pub all: Vec<String>,
    pub core_subject: String,
    pub domain: TopicDomain,
}

impl SearchQuerySet {
    pub fn from_list(queries: &[String]) -> Self {
        Self {
            pt: queries.first().cloned(),
            en: queries.last().cloned(),
            all: queries.to_vec(),
            core_subject: queries.first().cloned().unwrap_or_default(),
            domain: TopicDomain::Programming,
        }
    }

    pub fn prefer_en(&self) -> Option<&str> {
        self.en
            .as_deref()
            .or_else(|| self.pt.as_deref())
            .or_else(|| self.all.first().map(String::as_str))
    }

    pub fn prefer_pt(&self) -> Option<&str> {
        self.pt
            .as_deref()
            .or_else(|| self.en.as_deref())
            .or_else(|| self.all.first().map(String::as_str))
    }
}

#[derive(Debug, Default)]
pub struct AdapterSearchOutput {
    pub candidates: Vec<RawCandidate>,
    pub warnings: Vec<String>,
}

#[async_trait]
pub trait SourceAdapter: Send + Sync {
    fn id(&self) -> &'static str;
    fn formats(&self) -> &'static [MaterialFormat];
    async fn search(
        &self,
        queries: &SearchQuerySet,
        limit: usize,
    ) -> Result<AdapterSearchOutput, SourceError>;
    async fn inspect(&self, candidate: &RawCandidate) -> Result<InspectedContent, SourceError>;
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn is_safe_http_url(raw: &str) -> bool {
    Url::parse(raw)
        .map(|u| matches!(u.scheme(), "http" | "https") && u.host_str().is_some())
        .unwrap_or(false)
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
    queries: &SearchQuerySet,
    formats: &[MaterialFormat],
    emit: F,
) -> Vec<(RawCandidate, InspectedContent)>
where
    F: Fn(TelemetryEvent) + Send + Sync + 'static,
{
    let emit = Arc::new(emit);
    let active: Vec<Arc<dyn SourceAdapter>> = adapters
        .iter()
        .filter(|a| formats.is_empty() || a.formats().iter().any(|f| formats.contains(f)))
        .cloned()
        .collect();

    let search_tasks = active.into_iter().map(|adapter| {
        let queries = queries.clone();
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
                adapter.search(&queries, 8),
            )
            .await;

            match res {
                Ok(Ok(output)) => {
                    for w in &output.warnings {
                        emit(TelemetryEvent {
                            source_id: sid.clone(),
                            status: TelemetryStatus::Warn,
                            message: w.clone(),
                            progress: if output.candidates.is_empty() { 100 } else { 40 },
                            timestamp_ms: now_ms(),
                        });
                    }
                    if !output.candidates.is_empty() {
                        emit(TelemetryEvent {
                            source_id: sid.clone(),
                            status: TelemetryStatus::Fetch,
                            message: format!("{} candidatos encontrados", output.candidates.len()),
                            progress: 45,
                            timestamp_ms: now_ms(),
                        });
                    } else if output.warnings.is_empty() {
                        emit(TelemetryEvent {
                            source_id: sid.clone(),
                            status: TelemetryStatus::Skip,
                            message: "nenhum candidato encontrado".into(),
                            progress: 100,
                            timestamp_ms: now_ms(),
                        });
                    }
                    (adapter, output.candidates)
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
    let mut selected_by_adapter: Vec<(Arc<dyn SourceAdapter>, Vec<RawCandidate>)> = Vec::new();
    let mut totals_by_source: HashMap<String, usize> = HashMap::new();

    for (adapter, candidates) in searched {
        let mut kept = Vec::new();
        for cand in candidates {
            if !is_safe_http_url(&cand.url) {
                continue;
            }
            if !formats.is_empty() && !formats.contains(&cand.format) {
                continue;
            }
            let key = canonical_url(&cand.url);
            if !seen_urls.insert(key) {
                continue;
            }
            kept.push(cand);
            if kept.len() >= 7 {
                break;
            }
        }
        if !kept.is_empty() {
            totals_by_source.insert(adapter.id().to_string(), kept.len());
            selected_by_adapter.push((adapter, kept));
        }
    }

    let done_counters: Arc<HashMap<String, AtomicUsize>> = Arc::new(
        totals_by_source
            .keys()
            .map(|k| (k.clone(), AtomicUsize::new(0)))
            .collect(),
    );

    let mut inspect_jobs = Vec::new();

    for (adapter, candidates) in selected_by_adapter {
        let sid = adapter.id().to_string();
        let total = *totals_by_source.get(&sid).unwrap_or(&1);

        for cand in candidates {
            let adapter_c = adapter.clone();
            let emit_c = emit.clone();
            let counters = done_counters.clone();
            let sid_c = sid.clone();

            inspect_jobs.push(async move {
                let title_short: String = cand.title.chars().take(44).collect();
                emit_c(TelemetryEvent {
                    source_id: sid_c.clone(),
                    status: TelemetryStatus::Parse,
                    message: format!("inspecionando: {}", title_short),
                    progress: 60,
                    timestamp_ms: now_ms(),
                });

                let (inspected, fell_back) = match tokio::time::timeout(
                    Duration::from_secs(8),
                    adapter_c.inspect(&cand),
                )
                .await
                {
                    Ok(Ok(content)) => (content, false),
                    _ => (
                        InspectedContent {
                            body_text: cand.snippet.clone(),
                            headings: vec![],
                            code_blocks: 0,
                            has_transcript: false,
                            detected_language: cand
                                .language_hint
                                .clone()
                                .unwrap_or_else(|| "EN".into()),
                            estimated_minutes: cand.duration_minutes,
                            extraction_warnings: vec![
                                "Conteúdo completo indisponível — avaliado pelos metadados/resumo"
                                    .into(),
                            ],
                        },
                        true,
                    ),
                };

                let finished = counters
                    .get(&sid_c)
                    .map(|c| c.fetch_add(1, Ordering::SeqCst) + 1)
                    .unwrap_or(total);
                let progress = (45 + ((finished * 55) / total.max(1))).min(100) as u8;
                let status = if fell_back {
                    TelemetryStatus::Warn
                } else if finished >= total {
                    TelemetryStatus::Ok
                } else {
                    TelemetryStatus::Parse
                };
                let message = if fell_back {
                    format!("fallback metadados ({}/{}): {}", finished, total, title_short)
                } else {
                    format!("inspecionado ({}/{}): {}", finished, total, title_short)
                };

                emit_c(TelemetryEvent {
                    source_id: sid_c,
                    status,
                    message,
                    progress,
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
    if !is_safe_http_url(url_str) {
        return Err(SourceError::Parse(
            "Apenas URLs http:// ou https:// são suportadas.".into(),
        ));
    }
    let parsed = Url::parse(url_str).map_err(|e| SourceError::Parse(e.to_string()))?;
    let host = parsed.host_str().unwrap_or_default().to_lowercase();
    let lower_path = parsed.path().to_lowercase();

    if host == "youtube.com"
        || host.ends_with(".youtube.com")
        || host == "youtu.be"
    {
        let yt = youtube::YouTubeAdapter::new(client.clone());
        return yt.inspect_url(url_str).await;
    }

    if lower_path.ends_with(".pdf")
        || ((host == "arxiv.org" || host.ends_with(".arxiv.org"))
            && (lower_path.starts_with("/abs/") || lower_path.starts_with("/pdf/")))
    {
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
        async fn search(
            &self,
            _queries: &SearchQuerySet,
            _limit: usize,
        ) -> Result<AdapterSearchOutput, SourceError> {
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
        async fn search(
            &self,
            _queries: &SearchQuerySet,
            _limit: usize,
        ) -> Result<AdapterSearchOutput, SourceError> {
            Ok(AdapterSearchOutput {
                candidates: vec![RawCandidate {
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
                }],
                warnings: vec![],
            })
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

        let qs = SearchQuerySet::from_list(&["rust".into()]);
        let results = run_search_pipeline(
            &adapters,
            &qs,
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

    #[tokio::test]
    async fn test_inspect_single_url_rejects_non_http_schemes() {
        let client = reqwest::Client::new();
        let err = inspect_single_url("file:///C:/Windows/win.ini", &client).await;
        assert!(err.is_err());
        let err2 = inspect_single_url("javascript:alert(1)", &client).await;
        assert!(err2.is_err());
    }
}
