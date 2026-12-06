use std::time::Instant;

use tauri::{AppHandle, Emitter, State};

use crate::ai_bridge;
use crate::db::Database;
use crate::models::{
    AiPromptBundle, CollectionSummary, DifficultyLevel, LanguageFilter, MaterialCard,
    SearchRequest, SearchResponse, ShelfItem, ShelfStatus, TelemetryEvent, TelemetryStatus,
};
use crate::scoring::{score_candidate_grouped, score_direct_url, ScoreOutcome};
use crate::sources::{
    default_adapters, inspect_single_url, now_ms, run_search_pipeline, SearchQuerySet,
};
use crate::text::{expand_bilingual_query, extract_concepts};

pub struct AppState {
    pub db: Database,
    pub client: reqwest::Client,
}

fn emit_telemetry(app: &AppHandle, event: TelemetryEvent) {
    let _ = app.emit("crivo://telemetry", event);
}

fn append_level_suffix(query: &str, level: DifficultyLevel, is_pt: bool) -> String {
    let suffix = match (level, is_pt) {
        (DifficultyLevel::Beginner, true) => " tutorial iniciante",
        (DifficultyLevel::Intermediate, true) => " guia pratico",
        (DifficultyLevel::Advanced, true) => " aprofundado arquitetura",
        (DifficultyLevel::Beginner, false) => " beginner tutorial",
        (DifficultyLevel::Intermediate, false) => " practical guide",
        (DifficultyLevel::Advanced, false) => " deep dive internals",
        (DifficultyLevel::Any, _) => "",
    };
    format!("{}{}", query.trim(), suffix)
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

    let mut warnings = Vec::new();

    let (query_set, concept_groups) = if request.language == LanguageFilter::Both {
        emit_telemetry(
            &app,
            TelemetryEvent {
                source_id: "bilingual".into(),
                status: TelemetryStatus::Scan,
                message: "expandindo consulta PT ↔ EN".into(),
                progress: 10,
                timestamp_ms: now_ms(),
            },
        );
        let expanded =
            expand_bilingual_query(trimmed, request.must_have.as_deref(), &state.client).await;
        if let Some(w) = expanded.fallback_warning {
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
                    message: format!("consultas: {}", expanded.search_queries.join(" | ")),
                    progress: 100,
                    timestamp_ms: now_ms(),
                },
            );
        }

        let pt_q = expanded
            .pt_query
            .as_deref()
            .map(|q| append_level_suffix(q, request.level, true));
        let en_q = expanded
            .en_query
            .as_deref()
            .map(|q| append_level_suffix(q, request.level, false));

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
            all.push(append_level_suffix(trimmed, request.level, false));
        }

        (
            SearchQuerySet {
                pt: pt_q,
                en: en_q,
                all,
            },
            expanded.concept_groups,
        )
    } else {
        let is_pt = request.language == LanguageFilter::Pt;
        let q = append_level_suffix(trimmed, request.level, is_pt);
        let groups: Vec<Vec<String>> = extract_concepts(trimmed, request.must_have.as_deref())
            .into_iter()
            .map(|c| vec![c])
            .collect();
        let qs = if is_pt {
            SearchQuerySet {
                pt: Some(q.clone()),
                en: None,
                all: vec![q],
            }
        } else {
            SearchQuerySet {
                pt: None,
                en: Some(q.clone()),
                all: vec![q],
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

    for (cand, content) in inspected_pairs {
        match score_candidate_grouped(
            &cand,
            &content,
            &concept_groups,
            request.language,
            request.level,
        ) {
            ScoreOutcome::Approved(card) => approved.push(card),
            ScoreOutcome::Discarded(d) => discarded.push(d),
        }
    }

    approved.sort_by(|a, b| b.score.cmp(&a.score));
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

    Ok(SearchResponse {
        query: trimmed.to_string(),
        expanded_queries: query_set.all,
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
