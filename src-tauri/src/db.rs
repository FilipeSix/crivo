use std::collections::HashSet;
use std::path::Path;
use std::sync::Mutex;

use chrono::{DateTime, Duration as ChronoDuration, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use thiserror::Error;
use url::Url;
use uuid::Uuid;

use crate::models::{
    AiProvider, AppSettingsView, CollectionSummary, CreateWatchRequest, DifficultyLevel,
    ExportStyle, FindingStatus, LanguageFilter, MaterialCard, MaterialFormat, ProviderConfigView,
    RadarWatch, SaveAppSettingsRequest, ShelfItem, ShelfStatus, UpdateWatchRequest, WatchFinding,
};
use crate::sources::canonical_url;

#[derive(Debug, Error)]
pub enum DbError {
    #[error("SQLite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),
    #[error("Item not found: {0}")]
    NotFound(String),
    #[error("Lock poisoned")]
    Lock,
}

pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, DbError> {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(path)?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        Ok(db)
    }

    pub fn open_in_memory() -> Result<Self, DbError> {
        let conn = Connection::open_in_memory()?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        Ok(db)
    }

    fn init_schema(&self) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        conn.execute_batch(
            "
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS shelf_items (
                id TEXT PRIMARY KEY,
                url TEXT NOT NULL UNIQUE,
                canonical_url TEXT,
                title TEXT NOT NULL,
                format TEXT NOT NULL,
                language TEXT NOT NULL,
                collection TEXT NOT NULL DEFAULT 'Gerais',
                status TEXT NOT NULL DEFAULT 'toStudy',
                notes TEXT NOT NULL DEFAULT '',
                ai_verdict TEXT,
                card_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_shelf_collection ON shelf_items(collection);
            CREATE INDEX IF NOT EXISTS idx_shelf_status ON shelf_items(status);
            CREATE INDEX IF NOT EXISTS idx_shelf_canonical_url ON shelf_items(canonical_url);

            CREATE TABLE IF NOT EXISTS radar_watches (
                id TEXT PRIMARY KEY,
                label TEXT NOT NULL,
                query TEXT NOT NULL,
                must_have TEXT,
                formats_json TEXT NOT NULL DEFAULT '[]',
                language TEXT NOT NULL DEFAULT 'both',
                level TEXT NOT NULL DEFAULT 'any',
                min_score INTEGER NOT NULL DEFAULT 75,
                interval_hours INTEGER NOT NULL DEFAULT 24,
                auto_save_collection TEXT,
                enabled INTEGER NOT NULL DEFAULT 1,
                last_checked_at TEXT,
                last_error TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS watch_seen_urls (
                watch_id TEXT NOT NULL,
                canonical_url TEXT NOT NULL,
                seen_at TEXT NOT NULL,
                PRIMARY KEY (watch_id, canonical_url),
                FOREIGN KEY (watch_id) REFERENCES radar_watches(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS watch_findings (
                id TEXT PRIMARY KEY,
                watch_id TEXT NOT NULL,
                url TEXT NOT NULL,
                canonical_url TEXT NOT NULL,
                card_json TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'new',
                found_at TEXT NOT NULL,
                UNIQUE (watch_id, canonical_url),
                FOREIGN KEY (watch_id) REFERENCES radar_watches(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_watch_findings_watch_status ON watch_findings(watch_id, status);
            CREATE INDEX IF NOT EXISTS idx_watch_findings_found_at ON watch_findings(found_at DESC);

            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            ",
        )?;
        Ok(())
    }

    fn find_existing_id(conn: &Connection, url: &str) -> Result<Option<String>, DbError> {
        let canon = canonical_url(url);
        let id: Option<String> = conn
            .query_row(
                "SELECT id FROM shelf_items WHERE canonical_url = ?1 OR url = ?2 LIMIT 1",
                params![canon, url],
                |row| row.get(0),
            )
            .optional()?;
        Ok(id)
    }

    pub fn save_material(
        &self,
        card: &MaterialCard,
        collection: &str,
    ) -> Result<ShelfItem, DbError> {
        let col = if collection.trim().is_empty() {
            "Gerais"
        } else {
            collection.trim()
        };
        let now = Utc::now().to_rfc3339();
        let card_json = serde_json::to_string(card)?;
        let canon = canonical_url(&card.url);
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;

        let existing_id = Self::find_existing_id(&conn, &card.url)?;

        let id = if let Some(id) = existing_id {
            conn.execute(
                "UPDATE shelf_items
                 SET title = ?1, format = ?2, language = ?3, collection = ?4, card_json = ?5, canonical_url = ?6, updated_at = ?7
                 WHERE id = ?8",
                params![
                    card.title,
                    card.format.as_str(),
                    card.language,
                    col,
                    card_json,
                    canon,
                    now,
                    id
                ],
            )?;
            id
        } else {
            let new_id = Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO shelf_items (id, url, canonical_url, title, format, language, collection, status, notes, ai_verdict, card_json, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, '', NULL, ?9, ?10, ?10)",
                params![
                    new_id,
                    card.url,
                    canon,
                    card.title,
                    card.format.as_str(),
                    card.language,
                    col,
                    ShelfStatus::ToStudy.as_str(),
                    card_json,
                    now
                ],
            )?;
            new_id
        };

        Self::get_by_id_locked(&conn, &id)
    }

    pub fn list_canonical_urls(&self) -> Result<HashSet<String>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let mut stmt = conn.prepare("SELECT url, canonical_url FROM shelf_items")?;
        let rows = stmt.query_map([], |row| {
            let url: String = row.get(0)?;
            let canon: Option<String> = row.get(1)?;
            Ok((url, canon))
        })?;
        let mut set = HashSet::new();
        for row in rows {
            let (url, canon) = row?;
            let key = canon
                .filter(|c| !c.trim().is_empty())
                .unwrap_or_else(|| canonical_url(&url));
            set.insert(key);
        }
        Ok(set)
    }

    pub fn save_materials_batch(
        &self,
        cards: &[MaterialCard],
        collection: &str,
    ) -> Result<(Vec<ShelfItem>, usize), DbError> {
        let col = if collection.trim().is_empty() {
            "Gerais"
        } else {
            collection.trim()
        };
        let now = Utc::now().to_rfc3339();
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;

        let mut results = Vec::with_capacity(cards.len());
        let mut newly_inserted = 0usize;

        for card in cards {
            let card_json = serde_json::to_string(card)?;
            let canon = canonical_url(&card.url);
            let existing_id = Self::find_existing_id(&tx, &card.url)?;

            let id = if let Some(id) = existing_id {
                // Preserve user's existing collection when refreshing an already-saved material
                tx.execute(
                    "UPDATE shelf_items
                     SET title = ?1, format = ?2, language = ?3, card_json = ?4, canonical_url = ?5, updated_at = ?6
                     WHERE id = ?7",
                    params![
                        card.title,
                        card.format.as_str(),
                        card.language,
                        card_json,
                        canon,
                        now,
                        id
                    ],
                )?;
                id
            } else {
                let new_id = Uuid::new_v4().to_string();
                tx.execute(
                    "INSERT INTO shelf_items (id, url, canonical_url, title, format, language, collection, status, notes, ai_verdict, card_json, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, '', NULL, ?9, ?10, ?10)",
                    params![
                        new_id,
                        card.url,
                        canon,
                        card.title,
                        card.format.as_str(),
                        card.language,
                        col,
                        ShelfStatus::ToStudy.as_str(),
                        card_json,
                        now
                    ],
                )?;
                newly_inserted += 1;
                new_id
            };

            results.push(Self::get_by_id_locked(&tx, &id)?);
        }

        tx.commit()?;
        Ok((results, newly_inserted))
    }

    pub fn list_shelf(
        &self,
        collection: Option<&str>,
        status: Option<ShelfStatus>,
        query: Option<&str>,
    ) -> Result<Vec<ShelfItem>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let mut stmt = conn.prepare(
            "SELECT id, url, collection, status, notes, ai_verdict, card_json, created_at, updated_at
             FROM shelf_items
             ORDER BY updated_at DESC",
        )?;

        let q = query.map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty());
        let rows = stmt.query_map([], Self::row_to_item)?;
        let mut items = Vec::new();
        for row in rows {
            let item = row?;
            if let Some(col) = collection.filter(|c| !c.trim().is_empty()) {
                if !item.collection.eq_ignore_ascii_case(col.trim()) {
                    continue;
                }
            }
            if let Some(st) = status {
                if item.status != st {
                    continue;
                }
            }
            if let Some(ref q_str) = q {
                let hay = format!(
                    "{} {} {} {} {}",
                    item.card.title,
                    item.collection,
                    item.notes,
                    item.ai_verdict.as_deref().unwrap_or(""),
                    item.card.source_label
                )
                .to_lowercase();
                if !hay.contains(q_str) {
                    continue;
                }
            }
            items.push(item);
        }
        Ok(items)
    }

    pub fn update_item(
        &self,
        id: &str,
        status: Option<ShelfStatus>,
        collection: Option<&str>,
        notes: Option<&str>,
    ) -> Result<ShelfItem, DbError> {
        let now = Utc::now().to_rfc3339();
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;

        let current = Self::get_by_id_locked(&conn, id)?;
        let new_status = status.unwrap_or(current.status);
        let new_collection = collection
            .map(|c| c.trim())
            .filter(|c| !c.is_empty())
            .unwrap_or(&current.collection)
            .to_string();
        let new_notes = notes.unwrap_or(&current.notes).to_string();

        conn.execute(
            "UPDATE shelf_items SET status = ?1, collection = ?2, notes = ?3, updated_at = ?4 WHERE id = ?5",
            params![new_status.as_str(), new_collection, new_notes, now, id],
        )?;

        Self::get_by_id_locked(&conn, id)
    }

    pub fn attach_ai_verdict(
        &self,
        cards: &[MaterialCard],
        verdict: &str,
    ) -> Result<Vec<ShelfItem>, DbError> {
        let now = Utc::now().to_rfc3339();
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let mut results = Vec::with_capacity(cards.len());

        for card in cards {
            let existing_id = Self::find_existing_id(&conn, &card.url)?;
            let canon = canonical_url(&card.url);

            let id = if let Some(id) = existing_id {
                conn.execute(
                    "UPDATE shelf_items SET ai_verdict = ?1, canonical_url = ?2, updated_at = ?3 WHERE id = ?4",
                    params![verdict, canon, now, id],
                )?;
                id
            } else {
                let new_id = Uuid::new_v4().to_string();
                let card_json = serde_json::to_string(card)?;
                conn.execute(
                    "INSERT INTO shelf_items (id, url, canonical_url, title, format, language, collection, status, notes, ai_verdict, card_json, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'Gerais', ?7, '', ?8, ?9, ?10, ?10)",
                    params![
                        new_id,
                        card.url,
                        canon,
                        card.title,
                        card.format.as_str(),
                        card.language,
                        ShelfStatus::ToStudy.as_str(),
                        verdict,
                        card_json,
                        now
                    ],
                )?;
                new_id
            };

            results.push(Self::get_by_id_locked(&conn, &id)?);
        }

        Ok(results)
    }

    pub fn delete_item(&self, id: &str) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let affected = conn.execute("DELETE FROM shelf_items WHERE id = ?1", params![id])?;
        if affected == 0 {
            return Err(DbError::NotFound(id.to_string()));
        }
        Ok(())
    }

    pub fn list_collections(&self) -> Result<Vec<CollectionSummary>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let mut stmt = conn.prepare(
            "SELECT collection,
                    COUNT(*) as total,
                    SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) as done,
                    SUM(CASE WHEN status = 'studying' THEN 1 ELSE 0 END) as studying
             FROM shelf_items
             GROUP BY collection
             ORDER BY total DESC, collection ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(CollectionSummary {
                name: row.get(0)?,
                total: row.get::<_, i64>(1)? as usize,
                done: row.get::<_, i64>(2)? as usize,
                studying: row.get::<_, i64>(3)? as usize,
            })
        })?;
        let mut list = Vec::new();
        for row in rows {
            list.push(row?);
        }
        Ok(list)
    }

    fn row_to_watch(row: &rusqlite::Row<'_>) -> rusqlite::Result<RadarWatch> {
        let formats_json: String = row.get(4)?;
        let formats: Vec<MaterialFormat> =
            serde_json::from_str(&formats_json).unwrap_or_default();
        let lang_str: String = row.get(5)?;
        let level_str: String = row.get(6)?;
        let min_score: i64 = row.get(7)?;
        let interval_hours: i64 = row.get(8)?;
        let enabled_int: i64 = row.get(10)?;
        let new_findings_count: i64 = row.get(15)?;
        let total_seen_count: i64 = row.get(16)?;

        Ok(RadarWatch {
            id: row.get(0)?,
            label: row.get(1)?,
            query: row.get(2)?,
            must_have: row.get(3)?,
            formats,
            language: LanguageFilter::from_db(&lang_str),
            level: DifficultyLevel::from_db(&level_str),
            min_score: min_score.clamp(0, 100) as u8,
            interval_hours: interval_hours.max(0) as u32,
            auto_save_collection: row.get(9)?,
            enabled: enabled_int != 0,
            last_checked_at: row.get(11)?,
            last_error: row.get(12)?,
            created_at: row.get(13)?,
            updated_at: row.get(14)?,
            new_findings_count: new_findings_count.max(0) as usize,
            total_seen_count: total_seen_count.max(0) as usize,
        })
    }

    fn get_watch_locked(conn: &Connection, id: &str) -> Result<RadarWatch, DbError> {
        conn.query_row(
            "SELECT w.id, w.label, w.query, w.must_have, w.formats_json, w.language, w.level,
                    w.min_score, w.interval_hours, w.auto_save_collection, w.enabled,
                    w.last_checked_at, w.last_error, w.created_at, w.updated_at,
                    (SELECT COUNT(*) FROM watch_findings f WHERE f.watch_id = w.id AND f.status = 'new') as new_findings_count,
                    (SELECT COUNT(*) FROM watch_seen_urls s WHERE s.watch_id = w.id) as total_seen_count
             FROM radar_watches w
             WHERE w.id = ?1",
            params![id],
            Self::row_to_watch,
        )
        .optional()?
        .ok_or_else(|| DbError::NotFound(id.to_string()))
    }

    pub fn create_watch(&self, req: &CreateWatchRequest) -> Result<RadarWatch, DbError> {
        let query = req.query.trim();
        let label = req
            .label
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(query)
            .to_string();
        let must_have = req
            .must_have
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);
        let auto_save_collection = req
            .auto_save_collection
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from);
        let formats_json = serde_json::to_string(&req.formats)?;
        let now = Utc::now().to_rfc3339();
        let last_checked_at: Option<&str> = if req.mark_checked_now {
            Some(now.as_str())
        } else {
            None
        };
        let id = Uuid::new_v4().to_string();

        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;

        tx.execute(
            "INSERT INTO radar_watches (
                id, label, query, must_have, formats_json, language, level,
                min_score, interval_hours, auto_save_collection, enabled,
                last_checked_at, last_error, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1, ?11, NULL, ?12, ?12)",
            params![
                id,
                label,
                query,
                must_have,
                formats_json,
                req.language.as_str(),
                req.level.as_str(),
                req.min_score.min(100) as i64,
                req.interval_hours as i64,
                auto_save_collection,
                last_checked_at,
                now
            ],
        )?;

        for raw_url in &req.seed_urls {
            let trimmed = raw_url.trim();
            if trimmed.is_empty() {
                continue;
            }
            let canon = canonical_url(trimmed);
            tx.execute(
                "INSERT OR IGNORE INTO watch_seen_urls (watch_id, canonical_url, seen_at)
                 VALUES (?1, ?2, ?3)",
                params![id, canon, now],
            )?;
        }

        let watch = Self::get_watch_locked(&tx, &id)?;
        tx.commit()?;
        Ok(watch)
    }

    pub fn list_watches(&self) -> Result<Vec<RadarWatch>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let mut stmt = conn.prepare(
            "SELECT w.id, w.label, w.query, w.must_have, w.formats_json, w.language, w.level,
                    w.min_score, w.interval_hours, w.auto_save_collection, w.enabled,
                    w.last_checked_at, w.last_error, w.created_at, w.updated_at,
                    (SELECT COUNT(*) FROM watch_findings f WHERE f.watch_id = w.id AND f.status = 'new') as new_findings_count,
                    (SELECT COUNT(*) FROM watch_seen_urls s WHERE s.watch_id = w.id) as total_seen_count
             FROM radar_watches w
             ORDER BY w.enabled DESC, new_findings_count DESC, w.created_at DESC",
        )?;
        let rows = stmt.query_map([], Self::row_to_watch)?;
        let mut list = Vec::new();
        for row in rows {
            list.push(row?);
        }
        Ok(list)
    }

    pub fn get_watch(&self, id: &str) -> Result<RadarWatch, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        Self::get_watch_locked(&conn, id)
    }

    pub fn update_watch(
        &self,
        id: &str,
        req: &UpdateWatchRequest,
    ) -> Result<RadarWatch, DbError> {
        let now = Utc::now().to_rfc3339();
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let current = Self::get_watch_locked(&conn, id)?;

        let new_label = req
            .label
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .unwrap_or(current.label);
        let new_min_score = req.min_score.unwrap_or(current.min_score).min(100);
        let new_interval = req.interval_hours.unwrap_or(current.interval_hours);
        let new_enabled = req.enabled.unwrap_or(current.enabled);
        let new_auto_save = if req.clear_auto_save {
            None
        } else if let Some(ref col) = req.auto_save_collection {
            let trimmed = col.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        } else {
            current.auto_save_collection
        };

        conn.execute(
            "UPDATE radar_watches
             SET label = ?1, min_score = ?2, interval_hours = ?3,
                 auto_save_collection = ?4, enabled = ?5, updated_at = ?6
             WHERE id = ?7",
            params![
                new_label,
                new_min_score as i64,
                new_interval as i64,
                new_auto_save,
                if new_enabled { 1i64 } else { 0i64 },
                now,
                id
            ],
        )?;

        Self::get_watch_locked(&conn, id)
    }

    pub fn delete_watch(&self, id: &str) -> Result<(), DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let affected = conn.execute("DELETE FROM radar_watches WHERE id = ?1", params![id])?;
        if affected == 0 {
            return Err(DbError::NotFound(id.to_string()));
        }
        Ok(())
    }

    pub fn list_due_watches(
        &self,
        force_all: bool,
        max_due: usize,
    ) -> Result<Vec<RadarWatch>, DbError> {
        let all = self.list_watches()?;
        let now = Utc::now();

        let mut candidates: Vec<RadarWatch> = all
            .into_iter()
            .filter(|w| {
                if !w.enabled {
                    return false;
                }
                if force_all {
                    return true;
                }
                if w.interval_hours == 0 {
                    return false;
                }
                match &w.last_checked_at {
                    None => true,
                    Some(ts) => match DateTime::parse_from_rfc3339(ts) {
                        Ok(dt) => {
                            let elapsed = now.signed_duration_since(dt.with_timezone(&Utc));
                            elapsed >= ChronoDuration::hours(w.interval_hours as i64)
                        }
                        Err(_) => true,
                    },
                }
            })
            .collect();

        // Oldest / never-checked first
        candidates.sort_by(|a, b| a.last_checked_at.cmp(&b.last_checked_at));
        if max_due > 0 && candidates.len() > max_due {
            candidates.truncate(max_due);
        }
        Ok(candidates)
    }

    pub fn list_watch_seen_urls(&self, watch_id: &str) -> Result<HashSet<String>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let mut stmt = conn.prepare(
            "SELECT canonical_url FROM watch_seen_urls WHERE watch_id = ?1",
        )?;
        let rows = stmt.query_map(params![watch_id], |row| row.get::<_, String>(0))?;
        let mut set = HashSet::new();
        for row in rows {
            set.insert(row?);
        }
        Ok(set)
    }

    pub fn record_watch_run_success(
        &self,
        watch_id: &str,
        all_approved_urls: &[String],
        new_cards: &[MaterialCard],
        auto_save_collection: Option<&str>,
    ) -> Result<(usize, usize, String), DbError> {
        let now = Utc::now().to_rfc3339();
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;

        // Ensure watch exists
        let _ = Self::get_watch_locked(&tx, watch_id)?;

        // 1. Record all approved URLs from this sweep as seen for this watch
        for url in all_approved_urls {
            let trimmed = url.trim();
            if trimmed.is_empty() {
                continue;
            }
            let canon = canonical_url(trimmed);
            tx.execute(
                "INSERT OR IGNORE INTO watch_seen_urls (watch_id, canonical_url, seen_at)
                 VALUES (?1, ?2, ?3)",
                params![watch_id, canon, now],
            )?;
        }

        // 2. Insert new findings with status = 'new' (deduped via UNIQUE(watch_id, canonical_url))
        let mut inserted_findings = 0usize;
        for card in new_cards {
            let canon = canonical_url(&card.url);
            let card_json = serde_json::to_string(card)?;
            let fid = Uuid::new_v4().to_string();
            let affected = tx.execute(
                "INSERT OR IGNORE INTO watch_findings (id, watch_id, url, canonical_url, card_json, status, found_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 'new', ?6)",
                params![fid, watch_id, card.url, canon, card_json, now],
            )?;
            if affected > 0 {
                inserted_findings += 1;
            }
            tx.execute(
                "INSERT OR IGNORE INTO watch_seen_urls (watch_id, canonical_url, seen_at)
                 VALUES (?1, ?2, ?3)",
                params![watch_id, canon, now],
            )?;
        }

        // 3. Optional auto-save to shelf (preserves existing collection on already-saved items)
        let mut auto_saved_count = 0usize;
        if let Some(col) = auto_save_collection
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            for card in new_cards {
                let card_json = serde_json::to_string(card)?;
                let canon = canonical_url(&card.url);
                if let Some(existing_id) = Self::find_existing_id(&tx, &card.url)? {
                    tx.execute(
                        "UPDATE shelf_items
                         SET title = ?1, format = ?2, language = ?3, card_json = ?4, canonical_url = ?5, updated_at = ?6
                         WHERE id = ?7",
                        params![
                            card.title,
                            card.format.as_str(),
                            card.language,
                            card_json,
                            canon,
                            now,
                            existing_id
                        ],
                    )?;
                } else {
                    let new_id = Uuid::new_v4().to_string();
                    tx.execute(
                        "INSERT INTO shelf_items (id, url, canonical_url, title, format, language, collection, status, notes, ai_verdict, card_json, created_at, updated_at)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, '', NULL, ?9, ?10, ?10)",
                        params![
                            new_id,
                            card.url,
                            canon,
                            card.title,
                            card.format.as_str(),
                            card.language,
                            col,
                            ShelfStatus::ToStudy.as_str(),
                            card_json,
                            now
                        ],
                    )?;
                    auto_saved_count += 1;
                }
            }
        }

        // 4. Advance last_checked_at and clear last_error
        tx.execute(
            "UPDATE radar_watches
             SET last_checked_at = ?1, last_error = NULL, updated_at = ?1
             WHERE id = ?2",
            params![now, watch_id],
        )?;

        tx.commit()?;
        Ok((inserted_findings, auto_saved_count, now))
    }

    pub fn record_watch_run_error(&self, watch_id: &str, error_message: &str) -> Result<(), DbError> {
        let now = Utc::now().to_rfc3339();
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let affected = conn.execute(
            "UPDATE radar_watches
             SET last_error = ?1, updated_at = ?2
             WHERE id = ?3",
            params![error_message, now, watch_id],
        )?;
        if affected == 0 {
            return Err(DbError::NotFound(watch_id.to_string()));
        }
        Ok(())
    }

    fn row_to_finding(row: &rusqlite::Row<'_>) -> rusqlite::Result<WatchFinding> {
        let status_str: String = row.get(4)?;
        let card_json: String = row.get(6)?;
        let card: MaterialCard = serde_json::from_str(&card_json).map_err(|e| {
            rusqlite::Error::FromSqlConversionFailure(
                6,
                rusqlite::types::Type::Text,
                Box::new(e),
            )
        })?;
        Ok(WatchFinding {
            id: row.get(0)?,
            watch_id: row.get(1)?,
            watch_label: row.get(2)?,
            url: row.get(3)?,
            status: FindingStatus::from_db(&status_str),
            found_at: row.get(5)?,
            card,
            auto_saved_collection: row.get(7)?,
        })
    }

    pub fn list_watch_findings(
        &self,
        watch_id: Option<&str>,
        include_dismissed: bool,
    ) -> Result<Vec<WatchFinding>, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let sql = "SELECT f.id, f.watch_id, w.label, f.url, f.status, f.found_at, f.card_json,
                          (SELECT s.collection FROM shelf_items s WHERE s.canonical_url = f.canonical_url OR s.url = f.url LIMIT 1) as saved_col
                   FROM watch_findings f
                   INNER JOIN radar_watches w ON w.id = f.watch_id
                   WHERE (?1 IS NULL OR f.watch_id = ?1)
                     AND (?2 = 1 OR f.status = 'new')
                   ORDER BY f.found_at DESC";
        let mut stmt = conn.prepare(sql)?;
        let include_flag: i64 = if include_dismissed { 1 } else { 0 };
        let rows = stmt.query_map(params![watch_id, include_flag], Self::row_to_finding)?;
        let mut list = Vec::new();
        for row in rows {
            list.push(row?);
        }
        Ok(list)
    }

    pub fn update_finding_status(
        &self,
        id: &str,
        status: FindingStatus,
    ) -> Result<WatchFinding, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let affected = conn.execute(
            "UPDATE watch_findings SET status = ?1 WHERE id = ?2",
            params![status.as_str(), id],
        )?;
        if affected == 0 {
            return Err(DbError::NotFound(id.to_string()));
        }
        conn.query_row(
            "SELECT f.id, f.watch_id, w.label, f.url, f.status, f.found_at, f.card_json,
                    (SELECT s.collection FROM shelf_items s WHERE s.canonical_url = f.canonical_url OR s.url = f.url LIMIT 1) as saved_col
             FROM watch_findings f
             INNER JOIN radar_watches w ON w.id = f.watch_id
             WHERE f.id = ?1",
            params![id],
            Self::row_to_finding,
        )
        .optional()?
        .ok_or_else(|| DbError::NotFound(id.to_string()))
    }

    pub fn mark_all_findings_seen(&self, watch_id: Option<&str>) -> Result<usize, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let affected = if let Some(wid) = watch_id {
            conn.execute(
                "UPDATE watch_findings SET status = 'dismissed' WHERE watch_id = ?1 AND status = 'new'",
                params![wid],
            )?
        } else {
            conn.execute(
                "UPDATE watch_findings SET status = 'dismissed' WHERE status = 'new'",
                [],
            )?
        };
        Ok(affected)
    }

    fn get_setting_locked(conn: &Connection, key: &str) -> Result<Option<String>, DbError> {
        let val: Option<String> = conn
            .query_row(
                "SELECT value FROM app_settings WHERE key = ?1",
                params![key],
                |row| row.get(0),
            )
            .optional()?;
        Ok(val)
    }

    fn set_setting_locked(
        conn: &Connection,
        key: &str,
        value: &str,
        now: &str,
    ) -> Result<(), DbError> {
        conn.execute(
            "INSERT INTO app_settings (key, value, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            params![key, value, now],
        )?;
        Ok(())
    }

    fn delete_setting_locked(conn: &Connection, key: &str) -> Result<(), DbError> {
        conn.execute("DELETE FROM app_settings WHERE key = ?1", params![key])?;
        Ok(())
    }

    fn provider_key_slot(provider: AiProvider) -> Option<(&'static str, &'static str)> {
        match provider {
            AiProvider::Gemini => Some(("ai_api_key_gemini", "ai_api_key_gemini_origin")),
            AiProvider::OpenaiCompatible => Some((
                "ai_api_key_openai_compatible",
                "ai_api_key_openai_compatible_origin",
            )),
            AiProvider::None | AiProvider::Ollama => None,
        }
    }

    fn provider_url_model_slots(provider: AiProvider) -> Option<(&'static str, &'static str)> {
        match provider {
            AiProvider::Ollama => Some(("ai_base_url_ollama", "ai_model_ollama")),
            AiProvider::Gemini => Some(("ai_base_url_gemini", "ai_model_gemini")),
            AiProvider::OpenaiCompatible => Some((
                "ai_base_url_openai_compatible",
                "ai_model_openai_compatible",
            )),
            AiProvider::None => None,
        }
    }

    pub fn origin_of_url(raw: &str) -> Option<String> {
        let parsed = Url::parse(raw.trim()).ok()?;
        let scheme = parsed.scheme().to_ascii_lowercase();
        if scheme != "http" && scheme != "https" {
            return None;
        }
        let host = parsed.host_str()?.to_ascii_lowercase();
        let port = parsed.port_or_known_default()?;
        Some(format!("{}://{}:{}", scheme, host, port))
    }

    pub fn mask_api_key(key: &str) -> Option<String> {
        let trimmed = key.trim();
        if trimmed.is_empty() {
            return None;
        }
        let chars: Vec<char> = trimmed.chars().collect();
        if chars.len() <= 8 {
            return Some("••••••••".into());
        }
        let prefix: String = chars[..4].iter().collect();
        let suffix: String = chars[chars.len() - 4..].iter().collect();
        Some(format!("{}...{}", prefix, suffix))
    }

    fn build_provider_config_locked(
        conn: &Connection,
        provider: AiProvider,
    ) -> Result<ProviderConfigView, DbError> {
        let (base_url, model) =
            if let Some((url_slot, model_slot)) = Self::provider_url_model_slots(provider) {
                let url = Self::get_setting_locked(conn, url_slot)?
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| provider.default_base_url().to_string());
                let mdl = Self::get_setting_locked(conn, model_slot)?
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| provider.default_model().to_string());
                (url, mdl)
            } else {
                (String::new(), String::new())
            };

        let (saved_key, key_origin) =
            if let Some((key_slot, origin_slot)) = Self::provider_key_slot(provider) {
                let key =
                    Self::get_setting_locked(conn, key_slot)?.filter(|s| !s.trim().is_empty());
                let origin = if key.is_some() {
                    Self::get_setting_locked(conn, origin_slot)?.filter(|s| !s.trim().is_empty())
                } else {
                    None
                };
                (key, origin)
            } else {
                (None, None)
            };

        let has_api_key = saved_key.is_some();
        let api_key_mask = saved_key.as_deref().and_then(Self::mask_api_key);

        Ok(ProviderConfigView {
            base_url,
            model,
            has_api_key,
            api_key_mask,
            key_origin,
        })
    }

    fn build_settings_view_locked(
        conn: &Connection,
        default_export_dir: &Path,
    ) -> Result<AppSettingsView, DbError> {
        let provider = Self::get_setting_locked(conn, "ai_provider")?
            .map(|s| AiProvider::from_db(&s))
            .unwrap_or(AiProvider::None);

        let mut providers = std::collections::BTreeMap::new();
        for p in [
            AiProvider::Ollama,
            AiProvider::Gemini,
            AiProvider::OpenaiCompatible,
        ] {
            let key_name = match p {
                AiProvider::Ollama => "ollama",
                AiProvider::Gemini => "gemini",
                AiProvider::OpenaiCompatible => "openaiCompatible",
                AiProvider::None => "none",
            };
            providers.insert(key_name.to_string(), Self::build_provider_config_locked(conn, p)?);
        }

        let active_cfg = Self::build_provider_config_locked(conn, provider)?;

        let export_dir = Self::get_setting_locked(conn, "export_dir")?
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| default_export_dir.to_string_lossy().to_string());

        let export_style = Self::get_setting_locked(conn, "export_style")?
            .map(|s| ExportStyle::from_db(&s))
            .unwrap_or(ExportStyle::Obsidian);

        Ok(AppSettingsView {
            ai_provider: provider,
            ai_base_url: active_cfg.base_url,
            ai_model: active_cfg.model,
            has_api_key: active_cfg.has_api_key,
            api_key_mask: active_cfg.api_key_mask,
            export_dir,
            export_style,
            providers,
        })
    }

    pub fn get_app_settings(&self, default_export_dir: &Path) -> Result<AppSettingsView, DbError> {
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        Self::build_settings_view_locked(&conn, default_export_dir)
    }

    pub fn save_app_settings(
        &self,
        req: &SaveAppSettingsRequest,
        default_export_dir: &Path,
    ) -> Result<AppSettingsView, DbError> {
        let now = Utc::now().to_rfc3339();
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;

        Self::set_setting_locked(&tx, "ai_provider", req.ai_provider.as_str(), &now)?;

        let effective_base_url = if req.ai_base_url.trim().is_empty() {
            req.ai_provider.default_base_url().to_string()
        } else {
            req.ai_base_url.trim().to_string()
        };
        let effective_model = if req.ai_model.trim().is_empty() {
            req.ai_provider.default_model().to_string()
        } else {
            req.ai_model.trim().to_string()
        };

        if let Some((url_slot, model_slot)) = Self::provider_url_model_slots(req.ai_provider) {
            Self::set_setting_locked(&tx, url_slot, &effective_base_url, &now)?;
            Self::set_setting_locked(&tx, model_slot, &effective_model, &now)?;
        }

        if let Some((key_slot, origin_slot)) = Self::provider_key_slot(req.ai_provider) {
            if req.clear_api_key {
                Self::delete_setting_locked(&tx, key_slot)?;
                Self::delete_setting_locked(&tx, origin_slot)?;
            } else if let Some(raw_key) = req
                .ai_api_key
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                Self::set_setting_locked(&tx, key_slot, raw_key, &now)?;
                if let Some(origin) = Self::origin_of_url(&effective_base_url) {
                    Self::set_setting_locked(&tx, origin_slot, &origin, &now)?;
                } else {
                    Self::delete_setting_locked(&tx, origin_slot)?;
                }
            } else if let Some(new_origin) = Self::origin_of_url(&effective_base_url) {
                // If base URL origin changed without supplying a new key, do not re-bind the old key to a new host
                if let Some(saved_origin) = Self::get_setting_locked(&tx, origin_slot)? {
                    if saved_origin != new_origin {
                        Self::delete_setting_locked(&tx, key_slot)?;
                        Self::delete_setting_locked(&tx, origin_slot)?;
                    }
                }
            }
        }

        let clean_export_dir = req.export_dir.trim();
        if !clean_export_dir.is_empty() {
            Self::set_setting_locked(&tx, "export_dir", clean_export_dir, &now)?;
        } else {
            Self::delete_setting_locked(&tx, "export_dir")?;
        }
        Self::set_setting_locked(&tx, "export_style", req.export_style.as_str(), &now)?;

        let view = Self::build_settings_view_locked(&tx, default_export_dir)?;
        tx.commit()?;
        Ok(view)
    }

    pub fn resolve_ai_api_key(
        &self,
        provider: AiProvider,
        base_url: &str,
    ) -> Result<Option<String>, DbError> {
        let Some((key_slot, origin_slot)) = Self::provider_key_slot(provider) else {
            return Ok(None);
        };
        let Some(target_origin) = Self::origin_of_url(base_url) else {
            return Ok(None);
        };
        let conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let Some(saved_key) =
            Self::get_setting_locked(&conn, key_slot)?.filter(|s| !s.trim().is_empty())
        else {
            return Ok(None);
        };
        let Some(saved_origin) = Self::get_setting_locked(&conn, origin_slot)? else {
            return Ok(None);
        };
        if saved_origin == target_origin {
            Ok(Some(saved_key))
        } else {
            Ok(None)
        }
    }

    pub fn attach_ai_verdict_if_saved(
        &self,
        cards: &[MaterialCard],
        verdict: &str,
    ) -> Result<usize, DbError> {
        let now = Utc::now().to_rfc3339();
        let mut conn = self.conn.lock().map_err(|_| DbError::Lock)?;
        let tx = conn.transaction()?;
        let mut updated = 0usize;

        for card in cards {
            if let Some(existing_id) = Self::find_existing_id(&tx, &card.url)? {
                let canon = canonical_url(&card.url);
                tx.execute(
                    "UPDATE shelf_items SET ai_verdict = ?1, canonical_url = ?2, updated_at = ?3 WHERE id = ?4",
                    params![verdict, canon, now, existing_id],
                )?;
                updated += 1;
            }
        }

        tx.commit()?;
        Ok(updated)
    }

    fn get_by_id_locked(conn: &Connection, id: &str) -> Result<ShelfItem, DbError> {
        conn.query_row(
            "SELECT id, url, collection, status, notes, ai_verdict, card_json, created_at, updated_at
             FROM shelf_items WHERE id = ?1",
            params![id],
            Self::row_to_item,
        )
        .optional()?
        .ok_or_else(|| DbError::NotFound(id.to_string()))
    }

    fn row_to_item(row: &rusqlite::Row<'_>) -> rusqlite::Result<ShelfItem> {
        let status_str: String = row.get(3)?;
        let card_json: String = row.get(6)?;
        let card: MaterialCard = serde_json::from_str(&card_json).map_err(|e| {
            rusqlite::Error::FromSqlConversionFailure(
                6,
                rusqlite::types::Type::Text,
                Box::new(e),
            )
        })?;
        Ok(ShelfItem {
            id: row.get(0)?,
            url: row.get(1)?,
            collection: row.get(2)?,
            status: ShelfStatus::from_db(&status_str),
            notes: row.get(4)?,
            ai_verdict: row.get(5)?,
            card,
            created_at: row.get(7)?,
            updated_at: row.get(8)?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{MaterialCard, MaterialFormat, ScoreBreakdown, ShelfStatus};

    fn sample_card(id: &str, url: &str, title: &str) -> MaterialCard {
        MaterialCard {
            id: id.into(),
            url: url.into(),
            title: title.into(),
            format: MaterialFormat::Guide,
            language: "PT".into(),
            source_label: "web".into(),
            author_or_channel: Some("Autor".into()),
            published_year: Some(2026),
            estimated_label: "10 min".into(),
            is_free: true,
            score: 85,
            breakdown: ScoreBreakdown {
                coverage: Some(90),
                density: 82,
                trust: 84,
                study_fit: 85,
                queryless_mode: false,
            },
            delivers: vec!["Conceitos principais".into()],
            warnings: vec![],
            why_passed: vec!["Boa estrutura".into()],
            excerpts: vec![],
            extracted_text_preview: "Texto de teste".into(),
        }
    }

    #[test]
    fn test_save_list_update_delete_shelf_item() {
        let db = Database::open_in_memory().unwrap();
        let card = sample_card("c1", "https://example.com/rust", "Guia Rust");

        let saved = db.save_material(&card, "Rust").unwrap();
        assert_eq!(saved.collection, "Rust");
        assert_eq!(saved.status, ShelfStatus::ToStudy);

        let all = db.list_shelf(None, None, None).unwrap();
        assert_eq!(all.len(), 1);

        let updated = db
            .update_item(&saved.id, Some(ShelfStatus::Studying), None, Some("Capítulo 2"))
            .unwrap();
        assert_eq!(updated.status, ShelfStatus::Studying);
        assert_eq!(updated.notes, "Capítulo 2");

        let collections = db.list_collections().unwrap();
        assert_eq!(collections.len(), 1);
        assert_eq!(collections[0].name, "Rust");
        assert_eq!(collections[0].studying, 1);

        db.delete_item(&saved.id).unwrap();
        assert!(db.list_shelf(None, None, None).unwrap().is_empty());
    }

    #[test]
    fn test_attach_ai_verdict_auto_saves_unsaved_and_deduplicates_existing() {
        let db = Database::open_in_memory().unwrap();
        let card1 = sample_card("c1", "https://example.com/a", "Material A");
        let card2 = sample_card("c2", "https://example.com/b", "Material B");

        db.save_material(&card1, "IA").unwrap();

        let items = db
            .attach_ai_verdict(&[card1.clone(), card2.clone()], "Veredito comparativo: comece pelo A")
            .unwrap();
        assert_eq!(items.len(), 2);

        let all = db.list_shelf(None, None, None).unwrap();
        assert_eq!(all.len(), 2);

        let item_a = all.iter().find(|i| i.url == card1.url).unwrap();
        let item_b = all.iter().find(|i| i.url == card2.url).unwrap();
        assert_eq!(item_a.collection, "IA");
        assert_eq!(item_b.collection, "Gerais");
        assert_eq!(
            item_a.ai_verdict.as_deref(),
            Some("Veredito comparativo: comece pelo A")
        );
        assert_eq!(
            item_b.ai_verdict.as_deref(),
            Some("Veredito comparativo: comece pelo A")
        );
    }

    #[test]
    fn test_canonical_url_deduplicates_trailing_slash_and_fragment() {
        let db = Database::open_in_memory().unwrap();
        let c1 = sample_card("c1", "https://example.com/guide/", "Guia");
        let c2 = sample_card("c2", "https://example.com/guide#section-2", "Guia");

        db.save_material(&c1, "Rust").unwrap();
        db.attach_ai_verdict(&[c2], "Veredito ótimo").unwrap();

        let all = db.list_shelf(None, None, None).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].collection, "Rust");
        assert_eq!(all[0].ai_verdict.as_deref(), Some("Veredito ótimo"));
    }

    #[test]
    fn test_list_canonical_urls_and_save_materials_batch_preserves_existing_collection() {
        let db = Database::open_in_memory().unwrap();
        let existing = sample_card("c1", "https://example.com/rust/", "Guia Rust");
        let fresh = sample_card("c2", "https://example.com/tokio", "Guia Tokio");
        db.save_material(&existing, "Rust").unwrap();

        let canons = db.list_canonical_urls().unwrap();
        assert!(canons.contains("https://example.com/rust"));

        let updated_existing = sample_card("c1b", "https://example.com/rust#sec", "Guia Rust v2");
        let (items, newly_inserted) = db
            .save_materials_batch(&[updated_existing, fresh], "Estudos")
            .unwrap();
        assert_eq!(newly_inserted, 1);
        assert_eq!(items.len(), 2);

        let all = db.list_shelf(None, None, None).unwrap();
        assert_eq!(all.len(), 2);
        let rust_item = all.iter().find(|i| i.url.contains("/rust")).unwrap();
        let tokio_item = all.iter().find(|i| i.url.contains("/tokio")).unwrap();
        assert_eq!(rust_item.collection, "Rust");
        assert_eq!(rust_item.card.title, "Guia Rust v2");
        assert_eq!(tokio_item.collection, "Estudos");
    }

    fn make_watch_req(query: &str, interval_hours: u32, mark_checked_now: bool) -> CreateWatchRequest {
        CreateWatchRequest {
            label: None,
            query: query.into(),
            must_have: None,
            formats: vec![MaterialFormat::Guide],
            language: LanguageFilter::Both,
            level: DifficultyLevel::Any,
            min_score: 75,
            interval_hours,
            auto_save_collection: None,
            seed_urls: vec![],
            mark_checked_now,
        }
    }

    #[test]
    fn test_watch_crud_seed_urls_and_cascade_delete() {
        let db = Database::open_in_memory().unwrap();
        let mut req = make_watch_req("rust async", 24, true);
        req.seed_urls = vec![
            "https://tokio.rs/tutorial/".into(),
            "https://tokio.rs/tutorial#intro".into(),
            "https://docs.rs/tokio".into(),
        ];

        let created = db.create_watch(&req).unwrap();
        assert_eq!(created.label, "rust async");
        assert_eq!(created.total_seen_count, 2);
        assert!(created.last_checked_at.is_some());

        let finding_card = sample_card("f1", "https://example.com/new-async", "New Async Guide");
        let (inserted, _, _) = db
            .record_watch_run_success(&created.id, &[finding_card.url.clone()], &[finding_card], None)
            .unwrap();
        assert_eq!(inserted, 1);

        let updated = db
            .update_watch(
                &created.id,
                &UpdateWatchRequest {
                    label: Some("Tokio Watch".into()),
                    min_score: Some(80),
                    interval_hours: Some(168),
                    auto_save_collection: Some("Rust".into()),
                    clear_auto_save: false,
                    enabled: Some(false),
                },
            )
            .unwrap();
        assert_eq!(updated.label, "Tokio Watch");
        assert_eq!(updated.min_score, 80);
        assert_eq!(updated.interval_hours, 168);
        assert_eq!(updated.auto_save_collection.as_deref(), Some("Rust"));
        assert!(!updated.enabled);

        db.delete_watch(&created.id).unwrap();
        assert!(db.list_watches().unwrap().is_empty());
        assert!(db.list_watch_seen_urls(&created.id).unwrap().is_empty());
        assert!(db.list_watch_findings(Some(&created.id), true).unwrap().is_empty());
    }

    #[test]
    fn test_list_due_watches_respects_enabled_manual_interval_and_cap() {
        let db = Database::open_in_memory().unwrap();

        // 1 disabled (never due)
        let disabled = db.create_watch(&make_watch_req("disabled topic", 24, false)).unwrap();
        db.update_watch(
            &disabled.id,
            &UpdateWatchRequest {
                enabled: Some(false),
                ..Default::default()
            },
        )
        .unwrap();

        // 1 manual (interval 0 -> not due on auto sweep, included in force_all)
        db.create_watch(&make_watch_req("manual topic", 0, false)).unwrap();

        // 1 recently checked (not overdue yet)
        db.create_watch(&make_watch_req("fresh topic", 24, true)).unwrap();

        // 6 overdue enabled watches (last_checked_at = NULL)
        for i in 1..=6 {
            db.create_watch(&make_watch_req(&format!("overdue {}", i), 24, false))
                .unwrap();
        }

        let auto_due = db.list_due_watches(false, 5).unwrap();
        assert_eq!(auto_due.len(), 5);
        assert!(auto_due.iter().all(|w| w.enabled && w.interval_hours > 0));

        let forced = db.list_due_watches(true, 50).unwrap();
        assert_eq!(forced.len(), 8); // all enabled watches (6 overdue + 1 fresh + 1 manual)
    }

    #[test]
    fn test_record_watch_run_success_and_error_behavior() {
        let db = Database::open_in_memory().unwrap();
        let existing_shelf = sample_card("s1", "https://example.com/already/", "Already On Shelf");
        db.save_material(&existing_shelf, "Rust").unwrap();

        let watch = db.create_watch(&make_watch_req("rust books", 24, false)).unwrap();
        assert!(watch.last_checked_at.is_none());

        // Error must set last_error WITHOUT advancing last_checked_at
        db.record_watch_run_error(&watch.id, "Todas as fontes falharam").unwrap();
        let errored = db.get_watch(&watch.id).unwrap();
        assert_eq!(errored.last_error.as_deref(), Some("Todas as fontes falharam"));
        assert!(errored.last_checked_at.is_none());

        // Success clears last_error, advances last_checked_at, auto-saves preserving existing collection
        let fresh = sample_card("n1", "https://example.com/fresh-guide", "Fresh Rust Book");
        let (inserted, auto_saved, _) = db
            .record_watch_run_success(
                &watch.id,
                &[fresh.url.clone(), "https://example.com/already#top".into()],
                &[fresh.clone(), sample_card("s1b", "https://example.com/already#top", "Dup")],
                Some("Novidades"),
            )
            .unwrap();
        assert_eq!(inserted, 2);
        assert_eq!(auto_saved, 1);

        let after = db.get_watch(&watch.id).unwrap();
        assert!(after.last_error.is_none());
        assert!(after.last_checked_at.is_some());
        assert_eq!(after.new_findings_count, 2);

        let shelf = db.list_shelf(None, None, None).unwrap();
        assert_eq!(
            shelf.iter().find(|i| i.url.contains("/already")).unwrap().collection,
            "Rust"
        );
        assert_eq!(
            shelf.iter().find(|i| i.url.contains("/fresh-guide")).unwrap().collection,
            "Novidades"
        );

        let findings = db.list_watch_findings(Some(&watch.id), false).unwrap();
        assert_eq!(findings.len(), 2);
        assert_eq!(findings[0].status, FindingStatus::New);

        let updated_finding = db
            .update_finding_status(&findings[0].id, FindingStatus::Saved)
            .unwrap();
        assert_eq!(updated_finding.status, FindingStatus::Saved);

        let cleared = db.mark_all_findings_seen(Some(&watch.id)).unwrap();
        assert_eq!(cleared, 1);
        assert!(db.list_watch_findings(Some(&watch.id), false).unwrap().is_empty());
    }

    #[test]
    fn test_app_settings_per_provider_key_isolation_and_origin_guard() {
        let db = Database::open_in_memory().unwrap();
        let default_dir = Path::new("C:\\CrivoDefault");

        let initial = db.get_app_settings(default_dir).unwrap();
        assert_eq!(initial.ai_provider, AiProvider::None);
        assert!(!initial.has_api_key);
        assert_eq!(initial.export_style, ExportStyle::Obsidian);

        // Save Gemini key
        let saved_gemini = db
            .save_app_settings(
                &SaveAppSettingsRequest {
                    ai_provider: AiProvider::Gemini,
                    ai_base_url: "https://generativelanguage.googleapis.com".into(),
                    ai_model: "gemini-2.5-flash".into(),
                    ai_api_key: Some("AIzaSyTestSecretKey9876".into()),
                    clear_api_key: false,
                    export_dir: "C:\\MyVault\\Crivo".into(),
                    export_style: ExportStyle::Obsidian,
                },
                default_dir,
            )
            .unwrap();
        assert!(saved_gemini.has_api_key);
        assert_ne!(
            saved_gemini.api_key_mask.as_deref(),
            Some("AIzaSyTestSecretKey9876")
        );
        assert!(saved_gemini
            .api_key_mask
            .as_deref()
            .unwrap_or("")
            .ends_with("9876"));

        // Origin guard: matches saved Gemini origin, rejects other host and other provider
        assert_eq!(
            db.resolve_ai_api_key(
                AiProvider::Gemini,
                "https://generativelanguage.googleapis.com/v1beta"
            )
            .unwrap()
            .as_deref(),
            Some("AIzaSyTestSecretKey9876")
        );
        assert!(db
            .resolve_ai_api_key(AiProvider::Gemini, "https://evil.example.com")
            .unwrap()
            .is_none());
        assert!(db
            .resolve_ai_api_key(AiProvider::OpenaiCompatible, "https://api.openai.com/v1")
            .unwrap()
            .is_none());

        // Switching to Ollama and back to Gemini preserves Gemini key and exposes inactive metadata
        let ollama_view = db
            .save_app_settings(
                &SaveAppSettingsRequest {
                    ai_provider: AiProvider::Ollama,
                    ai_base_url: "http://localhost:11434".into(),
                    ai_model: "llama3.2".into(),
                    ai_api_key: None,
                    clear_api_key: false,
                    export_dir: "C:\\MyVault\\Crivo".into(),
                    export_style: ExportStyle::Markdown,
                },
                default_dir,
            )
            .unwrap();
        let gemini_meta = ollama_view.providers.get("gemini").unwrap();
        assert!(gemini_meta.has_api_key);
        assert_eq!(
            gemini_meta.key_origin.as_deref(),
            Some("https://generativelanguage.googleapis.com:443")
        );

        let back = db
            .save_app_settings(
                &SaveAppSettingsRequest {
                    ai_provider: AiProvider::Gemini,
                    ai_base_url: "https://generativelanguage.googleapis.com".into(),
                    ai_model: "gemini-2.5-flash".into(),
                    ai_api_key: None,
                    clear_api_key: false,
                    export_dir: "C:\\MyVault\\Crivo".into(),
                    export_style: ExportStyle::Markdown,
                },
                default_dir,
            )
            .unwrap();
        assert!(back.has_api_key);

        // Explicit clear removes the key
        let cleared = db
            .save_app_settings(
                &SaveAppSettingsRequest {
                    ai_provider: AiProvider::Gemini,
                    ai_base_url: "https://generativelanguage.googleapis.com".into(),
                    ai_model: "gemini-2.5-flash".into(),
                    ai_api_key: None,
                    clear_api_key: true,
                    export_dir: "C:\\MyVault\\Crivo".into(),
                    export_style: ExportStyle::Markdown,
                },
                default_dir,
            )
            .unwrap();
        assert!(!cleared.has_api_key);
    }

    #[test]
    fn test_attach_ai_verdict_if_saved_updates_saved_without_inserting_unsaved() {
        let db = Database::open_in_memory().unwrap();
        let saved = sample_card("c1", "https://example.com/saved/", "Saved Guide");
        let unsaved = sample_card("c2", "https://example.com/unsaved", "Unsaved Guide");
        db.save_material(&saved, "Rust").unwrap();

        let updated = db
            .attach_ai_verdict_if_saved(
                &[
                    sample_card("c1b", "https://example.com/saved#top", "Saved Guide"),
                    unsaved,
                ],
                "Resumo direto da IA",
            )
            .unwrap();
        assert_eq!(updated, 1);

        let all = db.list_shelf(None, None, None).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].collection, "Rust");
        assert_eq!(all[0].ai_verdict.as_deref(), Some("Resumo direto da IA"));
    }
}
