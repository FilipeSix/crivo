pub mod ai_bridge;
pub mod ai_client;
pub mod batch;
pub mod commands;
pub mod db;
pub mod exporter;
pub mod models;
pub mod query;
pub mod repo_dissector;
pub mod scoring;
pub mod sources;
pub mod text;
pub mod trail;

use std::time::Duration;
use tauri::Manager;

use crate::commands::AppState;
use crate::db::Database;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data dir");
            let db_path = data_dir.join("crivo.db");
            let db = Database::open(&db_path).expect("failed to initialize Crivo SQLite DB");
            let client = reqwest::Client::builder()
                .timeout(Duration::from_secs(12))
                .build()
                .expect("failed to build HTTP client");
            let ai_client = reqwest::Client::builder()
                .timeout(Duration::from_secs(60))
                .build()
                .expect("failed to build AI HTTP client");
            let default_export_dir = app
                .path()
                .document_dir()
                .or_else(|_| app.path().app_data_dir())
                .expect("failed to resolve default export dir")
                .join("Crivo-Notas");

            app.manage(AppState {
                db,
                client,
                ai_client,
                watch_lock: tokio::sync::Mutex::new(()),
                default_export_dir,
                last_dissected_root: std::sync::Mutex::new(None),
                dissect_seq: std::sync::atomic::AtomicU64::new(0),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::search_materials,
            commands::inspect_url,
            commands::inspect_batch,
            commands::list_shelf,
            commands::list_collections,
            commands::save_to_shelf,
            commands::save_batch_to_shelf,
            commands::update_shelf_item,
            commands::delete_shelf_item,
            commands::build_ai_prompt,
            commands::save_ai_verdict,
            commands::get_app_settings,
            commands::save_app_settings,
            commands::test_ai_connection,
            commands::analyze_with_ai,
            commands::build_study_trail,
            commands::export_shelf_markdown,
            commands::open_export_folder,
            commands::dissect_repository,
            commands::reveal_repo_file,
            commands::build_repo_ai_prompt,
            commands::explain_repo_with_ai,
            commands::list_watches,
            commands::create_watch,
            commands::update_watch,
            commands::delete_watch,
            commands::list_watch_findings,
            commands::update_finding_status,
            commands::mark_all_findings_seen,
            commands::run_watch,
            commands::run_due_watches,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Crivo");
}
