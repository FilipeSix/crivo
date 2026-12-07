use std::collections::HashSet;
use std::path::Path;
use std::sync::Mutex;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use thiserror::Error;
use uuid::Uuid;

use crate::models::{CollectionSummary, MaterialCard, ShelfItem, ShelfStatus};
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
}
