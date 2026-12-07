use std::collections::HashSet;
use std::future::Future;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use futures::future::join_all;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::Semaphore;
use url::Url;

use crate::ai_bridge;
use crate::batch::{infer_format_from_url, prepare_batch_urls, BATCH_CONCURRENCY};
use crate::db::Database;
use crate::models::{
    AiPromptBundle, BatchInspectRequest, BatchInspectResponse, CollectionSummary, DifficultyLevel,
    DiscardedMaterial, InspectedContent, LanguageFilter, MaterialCard, RawCandidate, SearchRequest,
    SearchResponse, ShelfItem, ShelfStatus, TelemetryEvent, TelemetryStatus,
};
use crate::query::{build_study_search_query, parse_user_query};
use crate::scoring::{
    diversify_ranked_cards, score_batch_url, score_candidate_with_context, score_direct_url,
    ScoreOutcome, SearchScoringContext,
};
use crate::sources::{
    default_adapters, inspect_single_url, now_ms, run_search_pipeline, SearchQuerySet, SourceError,
};
use crate::text::{build_concept_groups, expand_bilingual_query};

pub struct AppState {
    pub db: Database,
    pub client: reqwest::Client,
}

fn emit_telemetry(app: &AppHandle, event: TelemetryEvent) {
    let _ = app.emit("crivo://telemetry", event);
}

#[tauri::command]
pub async fn search_materials(
    app: AppHandle,
    state: State<'_, AppState>,
    request: SearchRequest,
) -> Result<SearchResponse, String> {
    let start = Instant::now();
    let trimmed = request.query.trim();
    if trimmed.is_empty() {
        return Err("Digite o que você quer aprender antes de buscar.".into());
    }

    let parsed = parse_user_query(trimmed, request.level);
    let effective_level = parsed.effective_level;
    let core = parsed.core_subject.clone();

    emit_telemetry(
        &app,
        TelemetryEvent {
            source_id: "bilingual".into(),
            status: TelemetryStatus::Scan,
            message: parsed.summary_tag(),
            progress: 15,
            timestamp_ms: now_ms(),
        },
    );

    let mut warnings = Vec::new();

    // Always translate when PT+EN is active OR when input language differs from selected filter
    // (e.g., user typed "python do zero" in PT while EN filter is selected).
    let needs_cross_lang = !parsed.is_universal_proper_noun()
        && (request.language == LanguageFilter::Both
            || (request.language == LanguageFilter::En && parsed.detected_language == "PT")
            || (request.language == LanguageFilter::Pt && parsed.detected_language == "EN"));

    let (query_set, concept_groups) = if needs_cross_lang {
        let expanded =
            expand_bilingual_query(&core, request.must_have.as_deref(), &state.client).await;
        if let Some(w) = expanded.fallback_warning {
            if expanded.translated.is_none() && request.language == LanguageFilter::Both {
                emit_telemetry(
                    &app,
                    TelemetryEvent {
                        source_id: "bilingual".into(),
                        status: TelemetryStatus::Warn,
                        message: w.clone(),
                        progress: 100,
                        timestamp_ms: now_ms(),
                    },
                );
                warnings.push(w);
            } else {
                emit_telemetry(
                    &app,
                    TelemetryEvent {
                        source_id: "bilingual".into(),
                        status: TelemetryStatus::Ok,
                        message: parsed.summary_tag(),
                        progress: 100,
                        timestamp_ms: now_ms(),
                    },
                );
            }
        } else {
            emit_telemetry(
                &app,
                TelemetryEvent {
                    source_id: "bilingual".into(),
                    status: TelemetryStatus::Ok,
                    message: parsed.summary_tag(),
                    progress: 100,
                    timestamp_ms: now_ms(),
                },
            );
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
        emit_telemetry(
            &app,
            TelemetryEvent {
                source_id: "bilingual".into(),
                status: TelemetryStatus::Ok,
                message: parsed.summary_tag(),
                progress: 100,
                timestamp_ms: now_ms(),
            },
        );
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

    let adapters = default_adapters(state.client.clone());
    let app_clone = app.clone();
    let inspected_pairs = run_search_pipeline(
        &adapters,
        &query_set,
        &request.formats,
        move |ev| emit_telemetry(&app_clone, ev),
    )
    .await;

    emit_telemetry(
        &app,
        TelemetryEvent {
            source_id: "crivo-engine".into(),
            status: TelemetryStatus::Parse,
            message: format!("pontuando {} materiais inspecionados", inspected_pairs.len()),
            progress: 90,
            timestamp_ms: now_ms(),
        },
    );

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
    emit_telemetry(
        &app,
        TelemetryEvent {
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
        },
    );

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
pub fn build_ai_prompt(goal: String, cards: Vec<MaterialCard>) -> Result<AiPromptBundle, String> {
    if cards.is_empty() {
        return Err("Selecione ao menos um material para gerar o prompt.".into());
    }
    Ok(ai_bridge::build_prompt(&goal, &cards))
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
}
