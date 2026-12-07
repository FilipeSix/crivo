pub mod ai_bridge;
pub mod batch;
pub mod commands;
pub mod db;
pub mod models;
pub mod query;
pub mod scoring;
pub mod sources;
pub mod text;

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

            app.manage(AppState { db, client });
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running Crivo");
}
