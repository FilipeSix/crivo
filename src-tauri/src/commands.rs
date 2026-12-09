use std::collections::HashSet;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use futures::future::join_all;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::{Mutex as AsyncMutex, Semaphore};
use url::Url;

use crate::ai_bridge;
use crate::ai_client;
use crate::batch::{infer_format_from_url, prepare_batch_urls, BATCH_CONCURRENCY};
use crate::db::Database;
use crate::exporter;
use crate::models::{
    AiAnalysisMode, AiAnalysisResult, AiConnectionTestResult, AiPromptBundle, AiProvider,
    AppSettingsView, BatchInspectRequest, BatchInspectResponse, CollectionSummary,
    CreateWatchRequest, DifficultyLevel, DiscardedMaterial, ExportMarkdownResult, FindingStatus,
    InspectedContent, LanguageFilter, MaterialCard, RadarWatch, RawCandidate, RepoDissection,
    SaveAppSettingsRequest, SearchRequest, SearchResponse, ShelfItem, ShelfStatus, StudyTrail,
    TelemetryEvent, TelemetryStatus, UpdateWatchRequest, WatchFinding, WatchRunResult,
};
use crate::query::{build_study_search_query, parse_user_query};
use crate::repo_dissector;
use crate::scoring::{
    diversify_ranked_cards, score_batch_url, score_candidate_with_context, score_direct_url,
    ScoreOutcome, SearchScoringContext,
};
use crate::sources::{
    canonical_url, default_adapters, inspect_single_url, now_ms, run_search_pipeline,
    SearchQuerySet, SourceError,
};
use crate::text::{build_concept_groups, expand_bilingual_query};
use crate::trail;

pub struct AppState {
    pub db: Database,
    pub client: reqwest::Client,
    pub ai_client: reqwest::Client,
    pub watch_lock: AsyncMutex<()>,
    pub default_export_dir: PathBuf,
    pub last_dissected_root: std::sync::Mutex<Option<PathBuf>>,
    pub dissect_seq: AtomicU64,
}

const MAX_AUTO_DUE_WATCHES: usize = 5;

fn emit_telemetry(app: &AppHandle, event: TelemetryEvent) {
    let _ = app.emit("crivo://telemetry", event);
}

async fn execute_search_core<E>(
    client: &reqwest::Client,
    request: &SearchRequest,
    emit: E,
) -> Result<SearchResponse, String>
where
    E: Fn(TelemetryEvent) + Send + Sync + Clone + 'static,
{
    let start = Instant::now();
    let trimmed = request.query.trim();
    if trimmed.is_empty() {
        return Err("Digite o que você quer aprender antes de buscar.".into());
    }

    let parsed = parse_user_query(trimmed, request.level);
    let effective_level = parsed.effective_level;
    let core = parsed.core_subject.clone();

    emit(TelemetryEvent {
        source_id: "bilingual".into(),
        status: TelemetryStatus::Scan,
        message: parsed.summary_tag(),
        progress: 15,
        timestamp_ms: now_ms(),
    });

    let mut warnings = Vec::new();

    // Always translate when PT+EN is active OR when input language differs from selected filter
    // (e.g., user typed "python do zero" in PT while EN filter is selected).
    let needs_cross_lang = !parsed.is_universal_proper_noun()
        && (request.language == LanguageFilter::Both
            || (request.language == LanguageFilter::En && parsed.detected_language == "PT")
            || (request.language == LanguageFilter::Pt && parsed.detected_language == "EN"));

    let (query_set, concept_groups) = if needs_cross_lang {
        let expanded =
            expand_bilingual_query(&core, request.must_have.as_deref(), client).await;
        if let Some(w) = expanded.fallback_warning {
            if expanded.translated.is_none() && request.language == LanguageFilter::Both {
                emit(TelemetryEvent {
                    source_id: "bilingual".into(),
                    status: TelemetryStatus::Warn,
                    message: w.clone(),
                    progress: 100,
                    timestamp_ms: now_ms(),
                });
                warnings.push(w);
            } else {
                emit(TelemetryEvent {
                    source_id: "bilingual".into(),
                    status: TelemetryStatus::Ok,
                    message: parsed.summary_tag(),
                    progress: 100,
                    timestamp_ms: now_ms(),
                });
            }
        } else {
            emit(TelemetryEvent {
                source_id: "bilingual".into(),
                status: TelemetryStatus::Ok,
                message: parsed.summary_tag(),
                progress: 100,
                timestamp_ms: now_ms(),
            });
        }

        let pt_core = expanded.pt_query.clone().unwrap_or_else(|| core.clone());
        let en_core = expanded.en_query.clone().unwrap_or_else(|| core.clone());

        let pt_q = match request.language {
            LanguageFilter::En => None,
            _ => Some(build_study_search_query(&pt_core, effective_level, true)),
        };
        let en_q = match request.language {
            LanguageFilter::Pt => None,
            _ => Some(build_study_search_query(&en_core, effective_level, false)),
        };

        let mut all = Vec::new();
        if let Some(ref p) = pt_q {
            all.push(p.clone());
        }
        if let Some(ref e) = en_q {
            if !all.iter().any(|x| x.eq_ignore_ascii_case(e)) {
                all.push(e.clone());
            }
        }
        if all.is_empty() {
            all.push(build_study_search_query(&core, effective_level, false));
        }

        (
            SearchQuerySet {
                pt: pt_q,
                en: en_q,
                all,
                core_subject: en_core,
                domain: parsed.domain,
            },
            expanded.concept_groups,
        )
    } else {
        let groups = build_concept_groups(&core, request.must_have.as_deref(), None);
        emit(TelemetryEvent {
            source_id: "bilingual".into(),
            status: TelemetryStatus::Ok,
            message: parsed.summary_tag(),
            progress: 100,
            timestamp_ms: now_ms(),
        });
        let qs = match request.language {
            LanguageFilter::Both => {
                let pt_q = build_study_search_query(&core, effective_level, true);
                let en_q = build_study_search_query(&core, effective_level, false);
                let mut all = vec![pt_q.clone()];
                if !en_q.eq_ignore_ascii_case(&pt_q) {
                    all.push(en_q.clone());
                }
                SearchQuerySet {
                    pt: Some(pt_q),
                    en: Some(en_q),
                    all,
                    core_subject: core.clone(),
                    domain: parsed.domain,
                }
            }
            LanguageFilter::Pt => {
                let q = build_study_search_query(&core, effective_level, true);
                SearchQuerySet {
                    pt: Some(q.clone()),
                    en: None,
                    all: vec![q],
                    core_subject: core.clone(),
                    domain: parsed.domain,
                }
            }
            LanguageFilter::En => {
                let q = build_study_search_query(&core, effective_level, false);
                SearchQuerySet {
                    pt: None,
                    en: Some(q.clone()),
                    all: vec![q],
                    core_subject: core.clone(),
                    domain: parsed.domain,
                }
            }
        };
        (qs, groups)
    };

    let adapters = default_adapters(client.clone());
    let emit_pipeline = emit.clone();
    let inspected_pairs = run_search_pipeline(
        &adapters,
        &query_set,
        &request.formats,
        move |ev| emit_pipeline(ev),
    )
    .await;

    emit(TelemetryEvent {
        source_id: "crivo-engine".into(),
        status: TelemetryStatus::Parse,
        message: format!("pontuando {} materiais inspecionados", inspected_pairs.len()),
        progress: 90,
        timestamp_ms: now_ms(),
    });

    let mut approved = Vec::new();
    let mut discarded = Vec::new();
    let scoring_ctx = SearchScoringContext {
        raw_query: &core,
        requested_formats: &request.formats,
    };

    for (cand, content) in inspected_pairs {
        match score_candidate_with_context(
            &cand,
            &content,
            &concept_groups,
            request.language,
            effective_level,
            &scoring_ctx,
        ) {
            ScoreOutcome::Approved(card) => approved.push(card),
            ScoreOutcome::Discarded(d) => discarded.push(d),
        }
    }

    approved.sort_by(|a, b| {
        b.score
            .cmp(&a.score)
            .then_with(|| b.breakdown.coverage.unwrap_or(0).cmp(&a.breakdown.coverage.unwrap_or(0)))
            .then_with(|| b.breakdown.trust.cmp(&a.breakdown.trust))
    });
    let approved = diversify_ranked_cards(approved);
    discarded.sort_by(|a, b| b.score.cmp(&a.score));

    let elapsed_ms = start.elapsed().as_millis() as u64;
    emit(TelemetryEvent {
        source_id: "crivo-engine".into(),
        status: TelemetryStatus::Ok,
        message: format!(
            "{} aprovados · {} descartados em {:.1}s",
            approved.len(),
            discarded.len(),
            elapsed_ms as f64 / 1000.0
        ),
        progress: 100,
        timestamp_ms: now_ms(),
    });

    let mut display_expanded = vec![parsed.summary_tag()];
    display_expanded.extend(query_set.all);

    Ok(SearchResponse {
        query: trimmed.to_string(),
        expanded_queries: display_expanded,
        approved,
        discarded,
        warnings,
        elapsed_ms,
    })
}

#[tauri::command]
pub async fn search_materials(
    app: AppHandle,
    state: State<'_, AppState>,
    request: SearchRequest,
) -> Result<SearchResponse, String> {
    let app_clone = app.clone();
    execute_search_core(&state.client, &request, move |ev| emit_telemetry(&app_clone, ev)).await
}

#[tauri::command]
pub async fn inspect_url(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    must_have: Option<String>,
    language: LanguageFilter,
    level: DifficultyLevel,
) -> Result<MaterialCard, String> {
    emit_telemetry(
        &app,
        TelemetryEvent {
            source_id: "direct-url".into(),
            status: TelemetryStatus::Fetch,
            message: format!("baixando e inspecionando {}", url),
            progress: 35,
            timestamp_ms: now_ms(),
        },
    );

    let (candidate, content) = inspect_single_url(&url, &state.client)
        .await
        .map_err(|e| format!("Não foi possível inspecionar a URL: {}", e))?;

    emit_telemetry(
        &app,
        TelemetryEvent {
            source_id: "direct-url".into(),
            status: TelemetryStatus::Parse,
            message: "calculando Raio-X do material".into(),
            progress: 80,
            timestamp_ms: now_ms(),
        },
    );

    let card = score_direct_url(&candidate, &content, must_have.as_deref(), language, level);

    emit_telemetry(
        &app,
        TelemetryEvent {
            source_id: "direct-url".into(),
            status: TelemetryStatus::Ok,
            message: format!("Raio-X concluído ({}/100)", card.score),
            progress: 100,
            timestamp_ms: now_ms(),
        },
    );

    Ok(card)
}

#[tauri::command]
pub fn list_shelf(
    state: State<'_, AppState>,
    collection: Option<String>,
    status: Option<ShelfStatus>,
    query: Option<String>,
) -> Result<Vec<ShelfItem>, String> {
    state
        .db
        .list_shelf(collection.as_deref(), status, query.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_collections(state: State<'_, AppState>) -> Result<Vec<CollectionSummary>, String> {
    state.db.list_collections().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_to_shelf(
    state: State<'_, AppState>,
    card: MaterialCard,
    collection: String,
) -> Result<ShelfItem, String> {
    state
        .db
        .save_material(&card, &collection)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_shelf_item(
    state: State<'_, AppState>,
    id: String,
    status: Option<ShelfStatus>,
    collection: Option<String>,
    notes: Option<String>,
) -> Result<ShelfItem, String> {
    state
        .db
        .update_item(&id, status, collection.as_deref(), notes.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_shelf_item(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.delete_item(&id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn build_ai_prompt(
    goal: String,
    cards: Vec<MaterialCard>,
    mode: Option<AiAnalysisMode>,
) -> Result<AiPromptBundle, String> {
    if cards.is_empty() {
        return Err("Selecione ao menos um material para gerar o prompt.".into());
    }
    Ok(ai_bridge::build_prompt_with_mode(
        &goal,
        &cards,
        mode.unwrap_or(AiAnalysisMode::Verdict),
    ))
}

#[tauri::command]
pub fn save_ai_verdict(
    state: State<'_, AppState>,
    cards: Vec<MaterialCard>,
    verdict: String,
) -> Result<Vec<ShelfItem>, String> {
    if verdict.trim().is_empty() {
        return Err("Cole o veredito da IA antes de salvar.".into());
    }
    state
        .db
        .attach_ai_verdict(&cards, verdict.trim())
        .map_err(|e| e.to_string())
}

fn short_host(url_str: &str) -> String {
    Url::parse(url_str)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.trim_start_matches("www.").to_string()))
        .unwrap_or_else(|| "link".into())
}

async fn run_batch_inspection<F, Fut, E>(
    urls: Vec<String>,
    must_have: Option<String>,
    language: LanguageFilter,
    level: DifficultyLevel,
    min_score: u8,
    inspect_fn: F,
    emit: E,
) -> (Vec<MaterialCard>, Vec<DiscardedMaterial>)
where
    F: Fn(String) -> Fut + Send + Sync + 'static,
    Fut: Future<Output = Result<(RawCandidate, InspectedContent), SourceError>> + Send + 'static,
    E: Fn(TelemetryEvent) + Send + Sync + 'static,
{
    let total = urls.len();
    if total == 0 {
        return (vec![], vec![]);
    }

    let emit = Arc::new(emit);
    let inspect_fn = Arc::new(inspect_fn);
    let sem = Arc::new(Semaphore::new(BATCH_CONCURRENCY));
    let done = Arc::new(AtomicUsize::new(0));
    let must_have = Arc::new(must_have);

    emit(TelemetryEvent {
        source_id: "batch-triage".into(),
        status: TelemetryStatus::Scan,
        message: format!(
            "preparando {} {} para triagem",
            total,
            if total == 1 { "link" } else { "links" }
        ),
        progress: 10,
        timestamp_ms: now_ms(),
    });

    let tasks = urls.into_iter().map(|url| {
        let sem = sem.clone();
        let emit = emit.clone();
        let inspect_fn = inspect_fn.clone();
        let done = done.clone();
        let must_have = must_have.clone();
        async move {
            let _permit = sem.acquire_owned().await.ok();
            let host = short_host(&url);

            let outcome = match inspect_fn(url.clone()).await {
                Ok((cand, content)) => {
                    let scored = score_batch_url(
                        &cand,
                        &content,
                        must_have.as_deref(),
                        language,
                        level,
                        min_score,
                    );
                    let title_short: String = cand.title.chars().take(42).collect();
                    let finished = done.fetch_add(1, Ordering::SeqCst) + 1;
                    let progress = (15 + ((finished * 80) / total.max(1))).min(95) as u8;
                    emit(TelemetryEvent {
                        source_id: "batch-triage".into(),
                        status: TelemetryStatus::Parse,
                        message: format!("inspecionado ({}/{}): {}", finished, total, title_short),
                        progress,
                        timestamp_ms: now_ms(),
                    });
                    scored
                }
                Err(err) => {
                    let reason = match err {
                        SourceError::Timeout => "Timeout ao inspecionar a URL (10s)".to_string(),
                        other => format!("Não foi possível acessar a URL ({})", other),
                    };
                    let finished = done.fetch_add(1, Ordering::SeqCst) + 1;
                    let progress = (15 + ((finished * 80) / total.max(1))).min(95) as u8;
                    emit(TelemetryEvent {
                        source_id: "batch-triage".into(),
                        status: TelemetryStatus::Warn,
                        message: format!("falha ({}/{}): {}", finished, total, host),
                        progress,
                        timestamp_ms: now_ms(),
                    });
                    ScoreOutcome::Discarded(DiscardedMaterial {
                        url: url.clone(),
                        title: url.clone(),
                        format: infer_format_from_url(&url),
                        source_label: host,
                        score: 0,
                        reason,
                    })
                }
            };
            outcome
        }
    });

    let outcomes = join_all(tasks).await;
    let mut approved = Vec::new();
    let mut discarded = Vec::new();
    for out in outcomes {
        match out {
            ScoreOutcome::Approved(card) => approved.push(card),
            ScoreOutcome::Discarded(d) => discarded.push(d),
        }
    }

    approved.sort_by(|a, b| {
        b.score
            .cmp(&a.score)
            .then_with(|| b.breakdown.trust.cmp(&a.breakdown.trust))
    });
    discarded.sort_by(|a, b| b.score.cmp(&a.score));

    (approved, discarded)
}

#[tauri::command]
pub async fn inspect_batch(
    app: AppHandle,
    state: State<'_, AppState>,
    request: BatchInspectRequest,
) -> Result<BatchInspectResponse, String> {
    let start = Instant::now();
    let saved_canons = if request.skip_already_saved {
        state
            .db
            .list_canonical_urls()
            .map_err(|e| e.to_string())?
    } else {
        HashSet::new()
    };

    let prep = prepare_batch_urls(&request.raw_input, &saved_canons, request.skip_already_saved);
    if prep.total_extracted == 0 {
        return Err("Nenhum link http:// ou https:// válido encontrado.".into());
    }

    let mut warnings = Vec::new();
    if prep.skipped_already_saved > 0 {
        warnings.push(format!(
            "{} {} já na Estante {}",
            prep.skipped_already_saved,
            if prep.skipped_already_saved == 1 {
                "link"
            } else {
                "links"
            },
            if prep.skipped_already_saved == 1 {
                "foi pulado."
            } else {
                "foram pulados."
            }
        ));
    }
    if prep.truncated_count > 0 {
        warnings.push(format!(
            "Limite de 30 links por rodada aplicado: {} links restantes ficam para a próxima onda.",
            prep.truncated_count
        ));
    }

    let focus_label = request
        .must_have
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let query_label = match focus_label {
        Some(f) => format!("Lote: {} ({} links)", f, prep.urls_to_inspect.len()),
        None => format!("Lote ({} links)", prep.urls_to_inspect.len()),
    };

    if prep.urls_to_inspect.is_empty() {
        let elapsed_ms = start.elapsed().as_millis() as u64;
        emit_telemetry(
            &app,
            TelemetryEvent {
                source_id: "batch-triage".into(),
                status: TelemetryStatus::Ok,
                message: format!(
                    "todos os {} links já estavam salvos na Estante",
                    prep.total_extracted
                ),
                progress: 100,
                timestamp_ms: now_ms(),
            },
        );
        return Ok(BatchInspectResponse {
            response: SearchResponse {
                query: format!("Lote ({} links)", prep.total_extracted),
                expanded_queries: vec![],
                approved: vec![],
                discarded: vec![],
                warnings: vec![format!(
                    "Todos os {} links deste lote já estão salvos na sua Estante.",
                    prep.total_extracted
                )],
                elapsed_ms,
            },
            total_extracted: prep.total_extracted,
            skipped_duplicates: prep.skipped_duplicates,
            skipped_already_saved: prep.skipped_already_saved,
            truncated_count: prep.truncated_count,
            auto_saved_count: 0,
            auto_save_collection: None,
        });
    }

    let client = state.client.clone();
    let app_clone = app.clone();
    let (approved, discarded) = run_batch_inspection(
        prep.urls_to_inspect.clone(),
        request.must_have.clone(),
        request.language,
        request.level,
        request.min_score.min(100),
        move |url: String| {
            let client = client.clone();
            async move {
                match tokio::time::timeout(
                    Duration::from_secs(10),
                    inspect_single_url(&url, &client),
                )
                .await
                {
                    Ok(res) => res,
                    Err(_) => Err(SourceError::Timeout),
                }
            }
        },
        move |ev| emit_telemetry(&app_clone, ev),
    )
    .await;

    let elapsed_ms = start.elapsed().as_millis() as u64;
    emit_telemetry(
        &app,
        TelemetryEvent {
            source_id: "batch-triage".into(),
            status: TelemetryStatus::Ok,
            message: format!(
                "{} aprovados · {} descartados em {:.1}s",
                approved.len(),
                discarded.len(),
                elapsed_ms as f64 / 1000.0
            ),
            progress: 100,
            timestamp_ms: now_ms(),
        },
    );

    let mut auto_saved_count = 0usize;
    let mut used_collection: Option<String> = None;
    if let Some(col) = request
        .auto_save_collection
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        if !approved.is_empty() {
            let (_, newly_inserted) = state
                .db
                .save_materials_batch(&approved, col)
                .map_err(|e| e.to_string())?;
            auto_saved_count = newly_inserted;
            used_collection = Some(col.to_string());
        }
    }

    Ok(BatchInspectResponse {
        response: SearchResponse {
            query: query_label,
            expanded_queries: prep.urls_to_inspect,
            approved,
            discarded,
            warnings,
            elapsed_ms,
        },
        total_extracted: prep.total_extracted,
        skipped_duplicates: prep.skipped_duplicates,
        skipped_already_saved: prep.skipped_already_saved,
        truncated_count: prep.truncated_count,
        auto_saved_count,
        auto_save_collection: used_collection,
    })
}

#[tauri::command]
pub fn save_batch_to_shelf(
    state: State<'_, AppState>,
    cards: Vec<MaterialCard>,
    collection: String,
) -> Result<Vec<ShelfItem>, String> {
    if cards.is_empty() {
        return Ok(vec![]);
    }
    let (items, _) = state
        .db
        .save_materials_batch(&cards, &collection)
        .map_err(|e| e.to_string())?;
    Ok(items)
}

async fn run_watch_with_runner<F, Fut>(
    db: &Database,
    watch_id: &str,
    search_fn: F,
) -> Result<WatchRunResult, String>
where
    F: Fn(SearchRequest) -> Fut + Send + Sync,
    Fut: Future<Output = Result<(SearchResponse, Vec<String>), String>> + Send,
{
    let watch = db.get_watch(watch_id).map_err(|e| e.to_string())?;
    let req = SearchRequest {
        query: watch.query.clone(),
        must_have: watch.must_have.clone(),
        formats: watch.formats.clone(),
        language: watch.language,
        level: watch.level,
    };

    let (response, adapter_errors) = match search_fn(req).await {
        Ok(pair) => pair,
        Err(err) => {
            let _ = db.record_watch_run_error(&watch.id, &err);
            return Ok(WatchRunResult {
                watch_id: watch.id,
                watch_label: watch.label,
                checked_at: None,
                new_findings_count: 0,
                auto_saved_count: 0,
                total_approved_in_search: 0,
                error: Some(err),
            });
        }
    };

    // Detect total network/adapter failure: 0 candidates returned AND at least one source warned/failed
    if response.approved.is_empty() && response.discarded.is_empty() && !adapter_errors.is_empty() {
        let summary = format!(
            "Fontes indisponíveis nesta tentativa ({})",
            adapter_errors.into_iter().take(2).collect::<Vec<_>>().join("; ")
        );
        let _ = db.record_watch_run_error(&watch.id, &summary);
        return Ok(WatchRunResult {
            watch_id: watch.id,
            watch_label: watch.label,
            checked_at: None,
            new_findings_count: 0,
            auto_saved_count: 0,
            total_approved_in_search: 0,
            error: Some(summary),
        });
    }

    let seen_urls = db
        .list_watch_seen_urls(&watch.id)
        .map_err(|e| e.to_string())?;
    let shelf_urls = db
        .list_canonical_urls()
        .map_err(|e| e.to_string())?;

    let all_approved_urls: Vec<String> = response
        .approved
        .iter()
        .map(|c| c.url.clone())
        .collect();
    let total_approved_in_search = response.approved.len();

    let mut new_cards = Vec::new();
    let mut batch_seen = HashSet::new();
    for card in response.approved {
        if card.score < watch.min_score {
            continue;
        }
        let canon = canonical_url(&card.url);
        if seen_urls.contains(&canon) || shelf_urls.contains(&canon) || !batch_seen.insert(canon) {
            continue;
        }
        new_cards.push(card);
    }

    let (new_findings_count, auto_saved_count, checked_at) = db
        .record_watch_run_success(
            &watch.id,
            &all_approved_urls,
            &new_cards,
            watch.auto_save_collection.as_deref(),
        )
        .map_err(|e| e.to_string())?;

    Ok(WatchRunResult {
        watch_id: watch.id,
        watch_label: watch.label,
        checked_at: Some(checked_at),
        new_findings_count,
        auto_saved_count,
        total_approved_in_search,
        error: None,
    })
}

async fn run_watch_silent(
    db: &Database,
    client: &reqwest::Client,
    watch_id: &str,
) -> Result<WatchRunResult, String> {
    let client = client.clone();
    run_watch_with_runner(db, watch_id, move |req| {
        let client = client.clone();
        async move {
            let adapter_errors = Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
            let errors_c = adapter_errors.clone();
            let res = execute_search_core(&client, &req, move |ev| {
                if ev.status == TelemetryStatus::Warn
                    && ev.source_id != "bilingual"
                    && ev.source_id != "crivo-engine"
                {
                    if let Ok(mut list) = errors_c.lock() {
                        list.push(format!("{}: {}", ev.source_id, ev.message));
                    }
                }
            })
            .await?;
            let collected = adapter_errors
                .lock()
                .map(|g| g.clone())
                .unwrap_or_default();
            Ok((res, collected))
        }
    })
    .await
}

#[tauri::command]
pub fn list_watches(state: State<'_, AppState>) -> Result<Vec<RadarWatch>, String> {
    state.db.list_watches().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_watch(
    state: State<'_, AppState>,
    request: CreateWatchRequest,
) -> Result<RadarWatch, String> {
    if request.query.trim().is_empty() {
        return Err("Informe um tema antes de criar o vigia.".into());
    }
    state.db.create_watch(&request).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_watch(
    state: State<'_, AppState>,
    id: String,
    request: UpdateWatchRequest,
) -> Result<RadarWatch, String> {
    state
        .db
        .update_watch(&id, &request)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_watch(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.delete_watch(&id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_watch_findings(
    state: State<'_, AppState>,
    watch_id: Option<String>,
    include_dismissed: bool,
) -> Result<Vec<WatchFinding>, String> {
    state
        .db
        .list_watch_findings(watch_id.as_deref(), include_dismissed)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_finding_status(
    state: State<'_, AppState>,
    id: String,
    status: FindingStatus,
) -> Result<WatchFinding, String> {
    state
        .db
        .update_finding_status(&id, status)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn mark_all_findings_seen(
    state: State<'_, AppState>,
    watch_id: Option<String>,
) -> Result<usize, String> {
    state
        .db
        .mark_all_findings_seen(watch_id.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn run_watch(
    state: State<'_, AppState>,
    id: String,
) -> Result<WatchRunResult, String> {
    let _guard = state.watch_lock.lock().await;
    run_watch_silent(&state.db, &state.client, &id).await
}

#[tauri::command]
pub async fn run_due_watches(
    state: State<'_, AppState>,
    force_all: bool,
) -> Result<Vec<WatchRunResult>, String> {
    let _guard = state.watch_lock.lock().await;
    let max_due = if force_all { 50 } else { MAX_AUTO_DUE_WATCHES };
    let due = state
        .db
        .list_due_watches(force_all, max_due)
        .map_err(|e| e.to_string())?;

    let mut results = Vec::with_capacity(due.len());
    for watch in due {
        if let Ok(res) = run_watch_silent(&state.db, &state.client, &watch.id).await {
            results.push(res);
        }
    }
    Ok(results)
}

pub fn validate_export_open_target(
    configured_root: &Path,
    requested: Option<&str>,
) -> Result<PathBuf, String> {
    if !configured_root.exists() {
        std::fs::create_dir_all(configured_root)
            .map_err(|e| format!("Não foi possível criar a pasta de exportação: {}", e))?;
    }
    let canon_root = std::fs::canonicalize(configured_root)
        .map_err(|e| format!("Pasta de exportação inválida: {}", e))?;

    let candidate = match requested.map(str::trim).filter(|s| !s.is_empty()) {
        Some(req) => PathBuf::from(req),
        None => return Ok(canon_root),
    };

    let canon_target = std::fs::canonicalize(&candidate)
        .map_err(|_| "A pasta solicitada não existe ou não pode ser acessada.".to_string())?;

    if !canon_target.is_dir() {
        return Err("O caminho solicitado não é uma pasta.".into());
    }
    if !canon_target.starts_with(&canon_root) {
        return Err(
            "Acesso bloqueado: só é permitido abrir pastas dentro do diretório de exportação configurado."
                .into(),
        );
    }
    Ok(canon_target)
}

#[tauri::command]
pub fn get_app_settings(state: State<'_, AppState>) -> Result<AppSettingsView, String> {
    state
        .db
        .get_app_settings(&state.default_export_dir)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_app_settings(
    state: State<'_, AppState>,
    request: SaveAppSettingsRequest,
) -> Result<AppSettingsView, String> {
    if request.ai_provider != AiProvider::None {
        let candidate_url = if request.ai_base_url.trim().is_empty() {
            request.ai_provider.default_base_url()
        } else {
            request.ai_base_url.trim()
        };
        ai_client::validate_ai_base_url(candidate_url)?;
    }
    state
        .db
        .save_app_settings(&request, &state.default_export_dir)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn test_ai_connection(
    state: State<'_, AppState>,
    request: Option<SaveAppSettingsRequest>,
) -> Result<AiConnectionTestResult, String> {
    let (provider, base_url, model, api_key) = if let Some(req) = request {
        let base = if req.ai_base_url.trim().is_empty() {
            req.ai_provider.default_base_url().to_string()
        } else {
            req.ai_base_url.trim().to_string()
        };
        let mdl = if req.ai_model.trim().is_empty() {
            req.ai_provider.default_model().to_string()
        } else {
            req.ai_model.trim().to_string()
        };
        let key = if req.clear_api_key {
            None
        } else if let Some(inline) = req
            .ai_api_key
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(inline.to_string())
        } else {
            state
                .db
                .resolve_ai_api_key(req.ai_provider, &base)
                .map_err(|e| e.to_string())?
        };
        (req.ai_provider, base, mdl, key)
    } else {
        let view = state
            .db
            .get_app_settings(&state.default_export_dir)
            .map_err(|e| e.to_string())?;
        let key = state
            .db
            .resolve_ai_api_key(view.ai_provider, &view.ai_base_url)
            .map_err(|e| e.to_string())?;
        (view.ai_provider, view.ai_base_url, view.ai_model, key)
    };

    Ok(ai_client::test_connection(
        &state.ai_client,
        provider,
        &base_url,
        &model,
        api_key.as_deref(),
    )
    .await)
}

#[tauri::command]
pub async fn analyze_with_ai(
    state: State<'_, AppState>,
    goal: String,
    cards: Vec<MaterialCard>,
    mode: AiAnalysisMode,
    auto_save_verdict: bool,
) -> Result<AiAnalysisResult, String> {
    if cards.is_empty() {
        return Err("Selecione ao menos um material para analisar.".into());
    }
    let settings = state
        .db
        .get_app_settings(&state.default_export_dir)
        .map_err(|e| e.to_string())?;
    if settings.ai_provider == AiProvider::None {
        return Err(
            "Configure um provedor de IA nas Configurações antes de analisar diretamente.".into(),
        );
    }
    let api_key = state
        .db
        .resolve_ai_api_key(settings.ai_provider, &settings.ai_base_url)
        .map_err(|e| e.to_string())?;

    let bundle = ai_bridge::build_prompt_with_mode(&goal, &cards, mode);
    let start = Instant::now();
    let content = ai_client::run_completion(
        &state.ai_client,
        settings.ai_provider,
        &settings.ai_base_url,
        &settings.ai_model,
        api_key.as_deref(),
        &bundle.prompt,
    )
    .await?;
    let elapsed_ms = start.elapsed().as_millis() as u64;

    let saved_to_shelf = if auto_save_verdict {
        let updated = state
            .db
            .attach_ai_verdict_if_saved(&cards, &content)
            .map_err(|e| e.to_string())?;
        updated > 0
    } else {
        false
    };

    Ok(AiAnalysisResult {
        content,
        mode,
        provider: settings.ai_provider,
        model: settings.ai_model,
        elapsed_ms,
        saved_to_shelf,
    })
}

#[tauri::command]
pub async fn build_study_trail(
    state: State<'_, AppState>,
    collection: Option<String>,
    use_ai: bool,
) -> Result<StudyTrail, String> {
    let col_trimmed = collection
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let items = state
        .db
        .list_shelf(col_trimmed, None, None)
        .map_err(|e| e.to_string())?;
    if items.is_empty() {
        return Err("Nenhum material encontrado nesta coleção para montar a trilha.".into());
    }
    let label = col_trimmed.unwrap_or("Estante Completa");
    let mut study_trail = trail::build_deterministic_trail(&items, label);

    if use_ai {
        let settings = state
            .db
            .get_app_settings(&state.default_export_dir)
            .map_err(|e| e.to_string())?;
        if settings.ai_provider == AiProvider::None {
            study_trail.ai_warning = Some(
                "Provedor de IA não configurado — exibindo trilha determinística.".to_string(),
            );
        } else {
            let api_key = state
                .db
                .resolve_ai_api_key(settings.ai_provider, &settings.ai_base_url)
                .map_err(|e| e.to_string())?;
            let prompt = trail::build_trail_ai_prompt(&study_trail);
            match ai_client::run_completion(
                &state.ai_client,
                settings.ai_provider,
                &settings.ai_base_url,
                &settings.ai_model,
                api_key.as_deref(),
                &prompt,
            )
            .await
            {
                Ok(guidance) => {
                    study_trail.ai_guidance = Some(guidance);
                }
                Err(err) => {
                    study_trail.ai_warning = Some(format!(
                        "Não foi possível enriquecer com IA ({}). Exibindo trilha determinística.",
                        err
                    ));
                }
            }
        }
    }

    Ok(study_trail)
}

#[tauri::command]
pub fn export_shelf_markdown(
    state: State<'_, AppState>,
    collection: Option<String>,
) -> Result<ExportMarkdownResult, String> {
    let col_trimmed = collection
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let items = state
        .db
        .list_shelf(col_trimmed, None, None)
        .map_err(|e| e.to_string())?;
    if items.is_empty() {
        return Err("Nenhum material na Estante para exportar.".into());
    }
    let settings = state
        .db
        .get_app_settings(&state.default_export_dir)
        .map_err(|e| e.to_string())?;
    let target_root = PathBuf::from(&settings.export_dir);
    exporter::export_shelf_to_markdown(&items, &target_root, col_trimmed, settings.export_style)
}

#[tauri::command]
pub fn open_export_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    path: Option<String>,
) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let settings = state
        .db
        .get_app_settings(&state.default_export_dir)
        .map_err(|e| e.to_string())?;
    let configured_root = PathBuf::from(&settings.export_dir);
    let target = validate_export_open_target(&configured_root, path.as_deref())?;
    let raw_target = target.to_string_lossy().to_string();
    let display_target = if let Some(unc) = raw_target.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{}", unc)
    } else if let Some(local) = raw_target.strip_prefix(r"\\?\") {
        local.to_string()
    } else {
        raw_target
    };
    app.opener()
        .open_path(display_target, None::<&str>)
        .map_err(|e| format!("Não foi possível abrir a pasta de exportação: {}", e))
}

fn strip_windows_verbatim_prefix(path: &Path) -> String {
    let raw = path.to_string_lossy().to_string();
    if let Some(unc) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{}", unc)
    } else if let Some(local) = raw.strip_prefix(r"\\?\") {
        local.to_string()
    } else {
        raw
    }
}

pub fn validate_repo_reveal_target(
    root: &Path,
    relative_path: &str,
) -> Result<PathBuf, String> {
    use std::path::Component;

    let trimmed = relative_path.trim();
    if trimmed.is_empty() {
        return Err("Caminho relativo do arquivo vazio.".into());
    }

    let rel = Path::new(trimmed);
    if rel.is_absolute() || trimmed.starts_with('/') || trimmed.starts_with('\\') {
        return Err("Apenas caminhos relativos dentro do repositório dissecado são permitidos.".into());
    }
    for comp in rel.components() {
        if matches!(comp, Component::ParentDir | Component::RootDir | Component::Prefix(_)) {
            return Err("Caminho inválido fora do repositório dissecado.".into());
        }
    }

    let canon_root = std::fs::canonicalize(root)
        .map_err(|_| "Pasta raiz do repositório não está mais acessível.".to_string())?;
    let candidate = canon_root.join(rel);
    let canon_target = std::fs::canonicalize(&candidate)
        .map_err(|_| "Arquivo não encontrado no repositório dissecado.".to_string())?;

    if !canon_target.is_file() {
        return Err("O caminho solicitado não aponta para um arquivo.".into());
    }
    if !canon_target.starts_with(&canon_root) {
        return Err("Acesso bloqueado: arquivo fora do repositório dissecado.".into());
    }

    Ok(canon_target)
}

fn update_last_dissected_root_if_latest(
    seq_counter: &AtomicU64,
    slot: &std::sync::Mutex<Option<PathBuf>>,
    my_seq: u64,
    next_root: Option<PathBuf>,
) {
    if let Ok(mut guard) = slot.lock() {
        if seq_counter.load(Ordering::SeqCst) == my_seq {
            *guard = next_root;
        }
    }
}

#[tauri::command]
pub async fn dissect_repository(
    state: State<'_, AppState>,
    target: String,
) -> Result<RepoDissection, String> {
    let my_seq = state.dissect_seq.fetch_add(1, Ordering::SeqCst) + 1;

    if let Some(gh) = repo_dissector::parse_github_repo_target(&target)? {
        let res = repo_dissector::dissect_github_repo(&state.client, &gh).await?;
        update_last_dissected_root_if_latest(
            &state.dissect_seq,
            &state.last_dissected_root,
            my_seq,
            None,
        );
        return Ok(res);
    }

    let clean_path = target.trim().trim_matches('"').to_string();
    let path_for_walk = PathBuf::from(&clean_path);
    let (res, canon_root) = tokio::task::spawn_blocking(move || {
        repo_dissector::dissect_local_directory_with_root(&path_for_walk)
    })
    .await
    .map_err(|e| format!("Falha interna ao analisar pasta: {}", e))??;

    update_last_dissected_root_if_latest(
        &state.dissect_seq,
        &state.last_dissected_root,
        my_seq,
        Some(canon_root),
    );

    Ok(res)
}

#[tauri::command]
pub fn reveal_repo_file(
    app: AppHandle,
    state: State<'_, AppState>,
    relative_path: String,
) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let root = state
        .last_dissected_root
        .lock()
        .map_err(|_| "Estado interno bloqueado.".to_string())?
        .clone()
        .ok_or_else(|| "Nenhum repositório local ativo para revelar o arquivo.".to_string())?;

    let target = validate_repo_reveal_target(&root, &relative_path)?;
    let display = strip_windows_verbatim_prefix(&target);
    app.opener()
        .reveal_item_in_dir(display)
        .map_err(|e| format!("Não foi possível mostrar o arquivo na pasta: {}", e))
}

#[tauri::command]
pub fn build_repo_ai_prompt(dissection: RepoDissection) -> Result<AiPromptBundle, String> {
    if dissection.reading_order.is_empty() {
        return Err("Disseque um repositório antes de gerar o mapa para IA.".into());
    }
    Ok(repo_dissector::build_repo_ai_prompt(&dissection))
}

#[tauri::command]
pub async fn explain_repo_with_ai(
    state: State<'_, AppState>,
    dissection: RepoDissection,
) -> Result<AiAnalysisResult, String> {
    if dissection.reading_order.is_empty() {
        return Err("Disseque um repositório antes de pedir explicação à IA.".into());
    }
    let settings = state
        .db
        .get_app_settings(&state.default_export_dir)
        .map_err(|e| e.to_string())?;
    if settings.ai_provider == AiProvider::None {
        return Err(
            "Configure um provedor de IA nas Configurações antes de analisar diretamente.".into(),
        );
    }
    let api_key = state
        .db
        .resolve_ai_api_key(settings.ai_provider, &settings.ai_base_url)
        .map_err(|e| e.to_string())?;

    let bundle = repo_dissector::build_repo_ai_prompt(&dissection);
    let start = Instant::now();
    let content = ai_client::run_completion(
        &state.ai_client,
        settings.ai_provider,
        &settings.ai_base_url,
        &settings.ai_model,
        api_key.as_deref(),
        &bundle.prompt,
    )
    .await?;
    let elapsed_ms = start.elapsed().as_millis() as u64;

    Ok(AiAnalysisResult {
        content,
        mode: AiAnalysisMode::Summary,
        provider: settings.ai_provider,
        model: settings.ai_model,
        elapsed_ms,
        saved_to_shelf: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::SearchRequest;

    async fn run_live_query(query: &str, language: LanguageFilter) -> SearchResponse {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(12))
            .build()
            .unwrap();
        let req = SearchRequest {
            query: query.into(),
            must_have: None,
            formats: vec![],
            language,
            level: DifficultyLevel::Any,
        };
        let parsed = parse_user_query(&req.query, req.level);
        let effective_level = parsed.effective_level;
        let core = parsed.core_subject.clone();

        let needs_cross_lang = !parsed.is_universal_proper_noun()
            && (req.language == LanguageFilter::Both
                || (req.language == LanguageFilter::En && parsed.detected_language == "PT")
                || (req.language == LanguageFilter::Pt && parsed.detected_language == "EN"));

        let (qs, groups) = if needs_cross_lang {
            let expanded = expand_bilingual_query(&core, None, &client).await;
            let pt_core = expanded.pt_query.clone().unwrap_or_else(|| core.clone());
            let en_core = expanded.en_query.clone().unwrap_or_else(|| core.clone());
            let pt_q = match req.language {
                LanguageFilter::En => None,
                _ => Some(build_study_search_query(&pt_core, effective_level, true)),
            };
            let en_q = match req.language {
                LanguageFilter::Pt => None,
                _ => Some(build_study_search_query(&en_core, effective_level, false)),
            };
            let mut all = Vec::new();
            if let Some(ref p) = pt_q {
                all.push(p.clone());
            }
            if let Some(ref e) = en_q {
                if !all.iter().any(|x| x.eq_ignore_ascii_case(e)) {
                    all.push(e.clone());
                }
            }
            (
                SearchQuerySet {
                    pt: pt_q,
                    en: en_q,
                    all,
                    core_subject: en_core,
                    domain: parsed.domain,
                },
                expanded.concept_groups,
            )
        } else {
            let is_pt = req.language == LanguageFilter::Pt;
            let q = build_study_search_query(&core, effective_level, is_pt);
            let groups = build_concept_groups(&core, None, None);
            let qs = if is_pt {
                SearchQuerySet {
                    pt: Some(q.clone()),
                    en: None,
                    all: vec![q],
                    core_subject: core.clone(),
                    domain: parsed.domain,
                }
            } else {
                SearchQuerySet {
                    pt: None,
                    en: Some(q.clone()),
                    all: vec![q],
                    core_subject: core.clone(),
                    domain: parsed.domain,
                }
            };
            (qs, groups)
        };

        println!(
            "\n>>> QUERY: {:?} ({:?}) => {} | qs={:?} | groups={:?}",
            query,
            language,
            parsed.summary_tag(),
            qs.all,
            groups
        );
        let adapters = default_adapters(client);
        let inspected = run_search_pipeline(&adapters, &qs, &req.formats, |_| {}).await;
        let ctx = SearchScoringContext {
            raw_query: &core,
            requested_formats: &req.formats,
        };
        let mut approved = Vec::new();
        let mut discarded = Vec::new();
        for (cand, content) in inspected {
            match score_candidate_with_context(&cand, &content, &groups, req.language, effective_level, &ctx) {
                ScoreOutcome::Approved(c) => approved.push(c),
                ScoreOutcome::Discarded(d) => discarded.push(d),
            }
        }
        approved.sort_by(|a, b| b.score.cmp(&a.score));
        let approved = diversify_ranked_cards(approved);

        println!("=== APPROVED ({}) ===", approved.len());
        for (idx, c) in approved.iter().take(8).enumerate() {
            println!(
                "#{} [{}] ({:?} | {} | {}) {} — {}",
                idx + 1,
                c.score,
                c.format,
                c.language,
                c.source_label,
                c.title,
                c.url
            );
        }
        println!("=== DISCARDED ({}) ===", discarded.len());
        for d in discarded.iter().take(5) {
            println!("- [{}] ({}) {} -> {}", d.score, d.source_label, d.title, d.reason);
        }

        SearchResponse {
            query: req.query,
            expanded_queries: qs.all,
            approved,
            discarded,
            warnings: vec![],
            elapsed_ms: 0,
        }
    }

    #[tokio::test]
    #[ignore = "live network smoke test"]
    async fn live_smoke_v2_three_real_queries() {
        let r1 = run_live_query("python do zero", LanguageFilter::En).await;
        assert!(!r1.approved.is_empty());
        assert!(
            !r1.approved.iter().any(|c| c.url.contains("exaloop/codon") || c.url.contains("mnemosyne")),
            "software tools must NOT appear for 'python do zero'"
        );

        let r2 = run_live_query("matematica p/ programacao", LanguageFilter::Both).await;
        assert!(!r2.approved.is_empty());
        assert!(!r2.approved.iter().any(|c| c.url.contains("wikipedia.org")));

        let r3 = run_live_query("financas pessoais do zero", LanguageFilter::Pt).await;
        assert!(!r3.approved.is_empty());
        assert!(
            !r3.approved.iter().any(|c| c.url.contains("github.com") || c.url.contains("arxiv.org")),
            "non-tech finance query must not return GitHub/arXiv"
        );
    }

    #[tokio::test]
    async fn batch_orchestrator_handles_mixed_approved_discarded_and_errors() {
        use crate::models::MaterialFormat;
        use std::sync::Mutex;

        let urls = vec![
            "https://docs.rs/tokio/guide".to_string(),
            "https://thin.example.org/stub".to_string(),
            "https://slow.example.org/hang".to_string(),
        ];
        let captured = Arc::new(Mutex::new(Vec::<TelemetryEvent>::new()));
        let captured_c = captured.clone();

        let (approved, discarded) = run_batch_inspection(
            urls,
            None,
            LanguageFilter::Both,
            DifficultyLevel::Any,
            60,
            |url: String| async move {
                if url.contains("slow.example.org") {
                    return Err(SourceError::Timeout);
                }
                if url.contains("thin.example.org") {
                    let cand = RawCandidate {
                        url: url.clone(),
                        title: "SHOCkING SECRETS!!! CLICK HERE!!!".into(),
                        source_id: "direct-url".into(),
                        source_label: "thin.example.org".into(),
                        format: MaterialFormat::Guide,
                        author_or_channel: None,
                        published_year: None,
                        language_hint: Some("EN".into()),
                        snippet: "Short".into(),
                        duration_minutes: Some(1),
                        pages_estimate: None,
                        engagement_signal: None,
                        is_free: true,
                        extra_url: None,
                    };
                    let content = InspectedContent {
                        body_text: "Tiny stub.".into(),
                        headings: vec![],
                        code_blocks: 0,
                        has_transcript: false,
                        detected_language: "EN".into(),
                        estimated_minutes: Some(1),
                        extraction_warnings: vec![],
                    };
                    return Ok((cand, content));
                }
                let cand = RawCandidate {
                    url: url.clone(),
                    title: "Tokio Async Guide in Rust".into(),
                    source_id: "direct-url".into(),
                    source_label: "Docs".into(),
                    format: MaterialFormat::Guide,
                    author_or_channel: Some("Tokio Team".into()),
                    published_year: Some(2026),
                    language_hint: Some("EN".into()),
                    snippet: "Complete async guide".into(),
                    duration_minutes: Some(15),
                    pages_estimate: None,
                    engagement_signal: Some(500),
                    is_free: true,
                    extra_url: None,
                };
                let content = InspectedContent {
                    body_text: "Tokio provides an asynchronous runtime for writing reliable network applications in Rust with tasks, channels, streams, and structured concurrency examples. ".repeat(14),
                    headings: vec!["Runtime".into(), "Tasks".into(), "Channels".into(), "Select".into()],
                    code_blocks: 4,
                    has_transcript: false,
                    detected_language: "EN".into(),
                    estimated_minutes: Some(15),
                    extraction_warnings: vec![],
                };
                Ok((cand, content))
            },
            move |ev| {
                captured_c.lock().unwrap().push(ev);
            },
        )
        .await;

        assert_eq!(approved.len(), 1);
        assert_eq!(approved[0].title, "Tokio Async Guide in Rust");
        assert_eq!(discarded.len(), 2);
        assert!(discarded.iter().any(|d| d.reason.to_lowercase().contains("timeout")));
        assert!(discarded.iter().any(|d| d.reason.contains("abaixo do corte mínimo (60)")));

        let events = captured.lock().unwrap();
        assert!(events.iter().all(|e| e.source_id == "batch-triage"));
        assert!(!events.is_empty());
    }

    #[test]
    fn batch_validation_rejects_empty_url_input() {
        let prep = prepare_batch_urls("texto solto sem nenhum link valido", &HashSet::new(), true);
        assert_eq!(prep.total_extracted, 0);
        assert!(prep.urls_to_inspect.is_empty());
    }

    fn test_material_card(id: &str, url: &str, title: &str, score: u8) -> MaterialCard {
        use crate::models::{MaterialFormat, ScoreBreakdown};
        MaterialCard {
            id: id.into(),
            url: url.into(),
            title: title.into(),
            format: MaterialFormat::Guide,
            language: "EN".into(),
            source_label: "Docs".into(),
            author_or_channel: Some("Official".into()),
            published_year: Some(2026),
            estimated_label: "12 min".into(),
            is_free: true,
            score,
            breakdown: ScoreBreakdown {
                coverage: Some(88),
                density: 84,
                trust: 86,
                study_fit: 85,
                queryless_mode: false,
            },
            delivers: vec!["Fundamentos".into()],
            warnings: vec![],
            why_passed: vec!["Boa fonte".into()],
            excerpts: vec![],
            extracted_text_preview: "Preview".into(),
        }
    }

    #[tokio::test]
    async fn watch_runner_filters_by_min_score_dedups_seen_and_shelf_and_auto_saves() {
        let db = Database::open_in_memory().unwrap();
        let on_shelf = test_material_card("s1", "https://example.com/on-shelf/", "On Shelf", 92);
        db.save_material(&on_shelf, "Rust").unwrap();

        let watch = db
            .create_watch(&CreateWatchRequest {
                label: Some("Rust Async".into()),
                query: "rust async".into(),
                must_have: None,
                formats: vec![],
                language: LanguageFilter::Both,
                level: DifficultyLevel::Any,
                min_score: 75,
                interval_hours: 24,
                auto_save_collection: Some("Novidades".into()),
                seed_urls: vec!["https://example.com/already-seen".into()],
                mark_checked_now: false,
            })
            .unwrap();

        let res = run_watch_with_runner(&db, &watch.id, |_req| async {
            Ok((
                SearchResponse {
                    query: "rust async".into(),
                    expanded_queries: vec![],
                    approved: vec![
                        test_material_card("a1", "https://example.com/already-seen/", "Seen", 90),
                        test_material_card("a2", "https://example.com/on-shelf#ch2", "Shelf Dup", 91),
                        test_material_card("a3", "https://example.com/low-score", "Low", 68),
                        test_material_card("a4", "https://example.com/brand-new", "Brand New", 88),
                    ],
                    discarded: vec![],
                    warnings: vec![],
                    elapsed_ms: 500,
                },
                vec![],
            ))
        })
        .await
        .unwrap();

        assert_eq!(res.new_findings_count, 1);
        assert_eq!(res.auto_saved_count, 1);
        assert_eq!(res.total_approved_in_search, 4);
        assert!(res.error.is_none());
        assert!(res.checked_at.is_some());

        let updated = db.get_watch(&watch.id).unwrap();
        assert!(updated.last_error.is_none());
        assert!(updated.last_checked_at.is_some());
        assert_eq!(updated.new_findings_count, 1);

        let shelf = db.list_shelf(None, None, None).unwrap();
        assert_eq!(
            shelf.iter().find(|i| i.url.contains("/on-shelf")).unwrap().collection,
            "Rust"
        );
        assert_eq!(
            shelf.iter().find(|i| i.url.contains("/brand-new")).unwrap().collection,
            "Novidades"
        );
    }

    #[tokio::test]
    async fn watch_runner_records_error_without_advancing_last_checked_at_on_total_failure() {
        let db = Database::open_in_memory().unwrap();
        let watch = db
            .create_watch(&CreateWatchRequest {
                label: None,
                query: "llm agents".into(),
                must_have: None,
                formats: vec![],
                language: LanguageFilter::Both,
                level: DifficultyLevel::Any,
                min_score: 75,
                interval_hours: 24,
                auto_save_collection: None,
                seed_urls: vec![],
                mark_checked_now: false,
            })
            .unwrap();

        // Simulate all adapters failing / timing out
        let failed = run_watch_with_runner(&db, &watch.id, |_req| async {
            Ok((
                SearchResponse {
                    query: "llm agents".into(),
                    expanded_queries: vec![],
                    approved: vec![],
                    discarded: vec![],
                    warnings: vec![],
                    elapsed_ms: 100,
                },
                vec!["youtube: timeout".into(), "web: HTTP 503".into()],
            ))
        })
        .await
        .unwrap();

        assert!(failed.error.is_some());
        assert!(failed.checked_at.is_none());
        let after_fail = db.get_watch(&watch.id).unwrap();
        assert!(after_fail.last_error.is_some());
        assert!(after_fail.last_checked_at.is_none());

        // Subsequent successful run clears last_error and advances last_checked_at
        let recovered = run_watch_with_runner(&db, &watch.id, |_req| async {
            Ok((
                SearchResponse {
                    query: "llm agents".into(),
                    expanded_queries: vec![],
                    approved: vec![test_material_card("ok1", "https://example.com/agent", "Agent Guide", 85)],
                    discarded: vec![],
                    warnings: vec![],
                    elapsed_ms: 200,
                },
                vec![],
            ))
        })
        .await
        .unwrap();

        assert!(recovered.error.is_none());
        assert!(recovered.checked_at.is_some());
        let after_ok = db.get_watch(&watch.id).unwrap();
        assert!(after_ok.last_error.is_none());
        assert!(after_ok.last_checked_at.is_some());
    }

    #[test]
    fn export_open_target_rejects_paths_outside_configured_export_dir() {
        let base = std::env::temp_dir().join(format!("crivo-open-guard-{}", uuid::Uuid::new_v4()));
        let child = base.join("Rust-Async");
        std::fs::create_dir_all(&child).unwrap();

        let ok_root = validate_export_open_target(&base, None).unwrap();
        assert_eq!(ok_root, std::fs::canonicalize(&base).unwrap());

        let child_str = child.to_string_lossy().to_string();
        let ok_child = validate_export_open_target(&base, Some(&child_str)).unwrap();
        assert_eq!(ok_child, std::fs::canonicalize(&child).unwrap());

        let traversal = base.join("..").join("..").join("secret");
        let traversal_str = traversal.to_string_lossy().to_string();
        assert!(validate_export_open_target(&base, Some(&traversal_str)).is_err());

        let outside = std::env::temp_dir();
        let outside_str = outside.to_string_lossy().to_string();
        assert!(validate_export_open_target(&base, Some(&outside_str)).is_err());

        assert!(validate_export_open_target(&base, Some(r"C:\Windows\System32")).is_err());

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn repo_reveal_target_allows_child_file_and_rejects_traversal_absolute_and_dir() {
        let base = std::env::temp_dir().join(format!("crivo-reveal-guard-{}", uuid::Uuid::new_v4()));
        let src_dir = base.join("src");
        let main_file = src_dir.join("main.rs");
        std::fs::create_dir_all(&src_dir).unwrap();
        std::fs::write(&main_file, "fn main() {}\n").unwrap();

        let ok = validate_repo_reveal_target(&base, "src/main.rs").unwrap();
        assert_eq!(ok, std::fs::canonicalize(&main_file).unwrap());

        assert!(validate_repo_reveal_target(&base, "").is_err());
        assert!(validate_repo_reveal_target(&base, "../secret.txt").is_err());
        assert!(validate_repo_reveal_target(&base, "src/../../secret.txt").is_err());
        assert!(validate_repo_reveal_target(&base, r"C:\Windows\System32\cmd.exe").is_err());
        assert!(validate_repo_reveal_target(&base, "src").is_err());

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn stale_dissect_completion_does_not_overwrite_newer_last_dissected_root() {
        let seq = AtomicU64::new(0);
        let slot = std::sync::Mutex::new(None);

        let req1 = seq.fetch_add(1, Ordering::SeqCst) + 1;
        let req2 = seq.fetch_add(1, Ordering::SeqCst) + 1;

        // req2 finishes first (e.g. GitHub repo -> None, or newer local repo)
        update_last_dissected_root_if_latest(&seq, &slot, req2, Some(PathBuf::from("D:\\newer")));
        assert_eq!(slot.lock().unwrap().as_deref(), Some(Path::new("D:\\newer")));

        // req1 finishes late — must NOT overwrite req2's root
        update_last_dissected_root_if_latest(&seq, &slot, req1, Some(PathBuf::from("D:\\stale")));
        assert_eq!(slot.lock().unwrap().as_deref(), Some(Path::new("D:\\newer")));
    }
}
