# Crivo em Lote Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add integrated multi-URL batch triage (**Crivo em Lote**) inside `~/radar` so users can paste lists or import `.txt`/`.md`/`.html`/`.csv` files, inspect up to 30 new URLs concurrently in Rust, filter by score/language/focus, and bulk-save approved materials to an Estante collection.

**Architecture:** Rust owns URL extraction, deduplication, skip-already-saved filtering, 30-URL capping, bounded parallel inspection (`Semaphore(5)` + 10s per-URL timeout), strict batch scoring (`score_batch_url`), and transactional bulk SQLite persistence (`save_materials_batch`). The React frontend mirrors URL extraction/canonicalization purely for live counts and auto-detects multi-URL pastes inside `SearchBar`, displaying batch results in `RadarView`'s existing Master-Detail layout with an inline 1-click bulk-save bar.

**Tech Stack:** Rust + Tauri 2 (`tokio`, `futures`, `regex`, `url`, `rusqlite`), React 19 + TypeScript + Tailwind CSS v4 + `lucide-react`, Vitest + Testing Library, `cargo test`.

**Spec:** [2026-12-07-crivo-em-lote-design.md](file:///d:/Antigravity/crivo/docs/superpowers/specs/2026-12-07-crivo-em-lote-design.md)

## Global Constraints

- Zero new dependencies in `src-tauri/Cargo.toml` or `package.json`.
- File import uses standard `<input type="file" accept=".txt,.md,.markdown,.html,.htm,.csv">` with a 2 MB size limit (no Tauri dialog plugin).
- Concurrency limit is strictly `5` simultaneous URL inspections (`tokio::sync::Semaphore::new(5)`), per-URL timeout is `10s`, and hard batch cap is `MAX_BATCH_URLS = 30` applied **after** `skipAlreadySaved`.
- `autoSaveCollection` defaults to unchecked/null; `skipAlreadySaved` defaults to `true`; `minScore` defaults to `60` (presets `50`, `60`, `75`).
- Batch saving never overwrites the existing `collection` of an item already saved in `shelf_items`.
- All 18 existing Vitest tests and all existing `cargo test` unit tests must remain green; existing single-search, single-URL Raio-X (`score_direct_url`), and keyboard shortcuts (`/`, `1`, `2`, `j`, `k`, `Space`, `s`, `x`, `Esc`, hero `1`/`2`/`3`) must remain unbroken.
- UI follows Obsidian & Champagne Gold `unslop` tokens (IBM Plex Sans + JetBrains Mono, `12px`/`8px`/`6px` radii, off-white `.btn-primary`, `lucide-react` `14px–16px` `strokeWidth={1.5}`, no glows, Windows PowerShell uses `npm.cmd`).

## Review Focus

- **Balanced vs. trailing parentheses in Markdown/Wikipedia links:** `[Rust](https://en.wikipedia.org/wiki/Rust_(programming_language)).` must extract `https://en.wikipedia.org/wiki/Rust_(programming_language)` without dropping the balanced `)` or keeping Markdown's closing `).` — pinned in Task 1 and Task 4.
- **Non-HTTP schemes in browser bookmark HTML:** `javascript:`, `chrome://`, `file://`, and `place:` `href` entries mixed with `https://` bookmarks must be silently ignored without failing extraction — pinned in Task 1 and Task 4.
- **Oversized file (> 2 MB) or empty/no-URL input:** Frontend rejects files > 2 MB with an inline message without reading them; `inspect_batch` returns a clear PT-BR error when 0 valid HTTP(S) URLs exist — pinned in Task 3 and Task 4.
- **Wave triage of large exports (> 30 links with some already saved):** Re-importing 40 unique URLs when the first 15 are already on the Estante (`skipAlreadySaved = true`) must skip the 15 first and keep all 25 remaining URLs (`truncatedCount = 0`), not truncate to 30 first — pinned in Task 1 and Task 4.
- **Preserving existing collection during bulk save:** Saving an approved batch into `"Estudos"` when one card is already saved in `"Rust"` must leave that card in `"Rust"`, insert only new cards into `"Estudos"`, and report only newly inserted count — pinned in Task 2 and Task 5.

---

## File Structure

- Create: `src-tauri/src/batch.rs` — Pure URL extraction, dedup, `skipAlreadySaved` + 30-cap pipeline, and URL format inference.
- Modify: `src-tauri/src/models.rs` — `BatchInspectRequest` and `BatchInspectResponse` serde structs.
- Modify: `src-tauri/src/scoring.rs` — `score_batch_url(...) -> ScoreOutcome`.
- Modify: `src-tauri/src/db.rs` — `Database::list_canonical_urls` and `Database::save_materials_batch`.
- Modify: `src-tauri/src/commands.rs` — `inspect_batch` and `save_batch_to_shelf` commands + orchestration helper.
- Modify: `src-tauri/src/lib.rs` — Export `pub mod batch;` and register `inspect_batch` + `save_batch_to_shelf`.
- Create: `src/lib/batchUrls.ts` — Shared `canonicalizeUrl`, `extractBatchUrls`, `summarizeBatchInput`, and `MAX_BATCH_URLS` / `MAX_BATCH_FILE_BYTES`.
- Modify: `src/types/crivo.ts` — `BatchInspectRequest`, `BatchInspectResponse`, and `BatchSummaryMeta`.
- Modify: `src/lib/tauri.ts` — `inspectBatch` and `saveBatchToShelf` IPC wrappers.
- Modify: `src/components/SearchBar.tsx` — Multi-URL paste detection + collapsible `Lote` panel.
- Modify: `src/components/RadarView.tsx` — Batch summary banner + 1-click inline `Salvar N aprovados` bar.
- Modify: `src/App.tsx` — Wire `handleInspectBatch`, `handleSaveBatch`, `batchMeta`, and `collections` into `RadarView` (using shared `canonicalizeUrl`).
- Create: `src/__tests__/BatchTriage.test.tsx` — Frontend unit & integration tests for URL mirror, paste detection, file import, batch submission, and bulk save.

---

### Task 1: Rust Batch URL Extraction & Serde Models

**Files:**
- Create: `src-tauri/src/batch.rs`
- Modify: `src-tauri/src/models.rs:220-282`
- Modify: `src-tauri/src/lib.rs:1-10`

**Interfaces:**
- Consumes: `crate::sources::{canonical_url, is_safe_http_url}`, `crate::models::{DifficultyLevel, LanguageFilter, MaterialFormat, SearchResponse}`.
- Produces:
  - `src-tauri/src/batch.rs`:
    - `pub const MAX_BATCH_URLS: usize = 30;`
    - `pub const BATCH_CONCURRENCY: usize = 5;`
    - `pub struct ExtractedUrls { pub unique_urls: Vec<String>, pub duplicate_count: usize }`
    - `pub struct PreparedBatch { pub urls_to_inspect: Vec<String>, pub total_extracted: usize, pub skipped_duplicates: usize, pub skipped_already_saved: usize, pub truncated_count: usize }`
    - `pub fn extract_batch_urls(raw_input: &str) -> ExtractedUrls`
    - `pub fn prepare_batch_urls(raw_input: &str, saved_canonical: &HashSet<String>, skip_already_saved: bool) -> PreparedBatch`
    - `pub fn infer_format_from_url(url: &str) -> MaterialFormat`
  - `src-tauri/src/models.rs`:
    - `pub struct BatchInspectRequest` (`raw_input`, `must_have`, `language`, `level`, `min_score`, `skip_already_saved`, `auto_save_collection`)
    - `pub struct BatchInspectResponse` (`response`, `total_extracted`, `skipped_duplicates`, `skipped_already_saved`, `truncated_count`, `auto_saved_count`, `auto_save_collection`)

- [ ] **Step 1: Write failing Rust tests in `src-tauri/src/batch.rs` and `src-tauri/src/models.rs`**

Add `pub mod batch;` to `src-tauri/src/lib.rs`. Create `src-tauri/src/batch.rs` with stub signatures (`todo!()`) and these unit tests:
```rust
#[test]
fn extracts_markdown_html_and_bare_urls_preserving_balanced_parens() {
    let raw = r#"
        Veja [Rust](https://en.wikipedia.org/wiki/Rust_(programming_language)).
        <DT><A HREF="https://doc.rust-lang.org/book/">The Book</A>
        <A HREF="javascript:void(0)">Ignore</A>
        <A HREF="chrome://bookmarks">Ignore2</A>
        <A HREF="https://doc.rust-lang.org/book/#ch1">Dup Book</A>
        Confira tambem https://youtu.be/dQw4w9WgXcQ, e (https://arxiv.org/abs/2301.00001)!
    "#;
    let out = extract_batch_urls(raw);
    assert_eq!(out.unique_urls, vec![
        "https://en.wikipedia.org/wiki/Rust_(programming_language)",
        "https://doc.rust-lang.org/book/",
        "https://youtu.be/dQw4w9WgXcQ",
        "https://arxiv.org/abs/2301.00001",
    ]);
    assert_eq!(out.duplicate_count, 1);
}

#[test]
fn applies_skip_already_saved_before_30_url_cap() {
    let raw = (1..=40)
        .map(|i| format!("https://example.com/article-{}", i))
        .collect::<Vec<_>>()
        .join("\n");
    let saved: HashSet<String> = (1..=15)
        .map(|i| canonical_url(&format!("https://example.com/article-{}", i)))
        .collect();

    let prep = prepare_batch_urls(&raw, &saved, true);
    assert_eq!(prep.total_extracted, 40);
    assert_eq!(prep.skipped_already_saved, 15);
    assert_eq!(prep.truncated_count, 0);
    assert_eq!(prep.urls_to_inspect.len(), 25);
    assert_eq!(prep.urls_to_inspect[0], "https://example.com/article-16");

    let prep_all = prepare_batch_urls(&raw, &saved, false);
    assert_eq!(prep_all.skipped_already_saved, 0);
    assert_eq!(prep_all.urls_to_inspect.len(), 30);
    assert_eq!(prep_all.truncated_count, 10);
}

#[test]
fn infers_format_from_url_for_fallbacks() {
    assert_eq!(infer_format_from_url("https://youtu.be/abc"), MaterialFormat::Video);
    assert_eq!(infer_format_from_url("https://arxiv.org/abs/2401.12345"), MaterialFormat::Pdf);
    assert_eq!(infer_format_from_url("https://site.org/paper.pdf"), MaterialFormat::Pdf);
    assert_eq!(infer_format_from_url("https://docs.rs/tokio"), MaterialFormat::Guide);
}
```
Add a serde camelCase test in `src-tauri/src/models.rs` asserting `BatchInspectRequest` and `BatchInspectResponse` round-trip JSON keys (`rawInput`, `minScore`, `skipAlreadySaved`, `autoSaveCollection`, `totalExtracted`, `skippedDuplicates`, `skippedAlreadySaved`, `truncatedCount`, `autoSavedCount`).

- [ ] **Step 2: Run tests to verify failure**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test batch::tests`
Expected: FAIL (`not yet implemented`).

- [ ] **Step 3: Implement `src-tauri/src/batch.rs` and models in `src-tauri/src/models.rs`**

In `src-tauri/src/batch.rs`:
- Use `std::sync::OnceLock<regex::Regex>` for HTML `(?i)href\s*=\s*["'](https?://[^"'\s]+)["']` and general `https?://[^\s<>"'`]+`.
- Collect matches in original byte-offset order (so HTML + bare text preserve input ordering), strip trailing `.,;:!?'"`, and strip trailing `)` / `]` / `}` only while closing count exceeds opening count in the URL string.
- Validate each with `is_safe_http_url`, deduplicate via `canonical_url` incrementing `duplicate_count`.
- In `prepare_batch_urls`, filter out `saved_canonical` when `skip_already_saved == true` **before** truncating to `MAX_BATCH_URLS` (30).
- Implement `BatchInspectRequest` and `BatchInspectResponse` with `#[serde(rename_all = "camelCase")]` in `src-tauri/src/models.rs`.

- [ ] **Step 4: Run Rust tests**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test batch::tests models::tests`
Expected: PASS (all batch and model tests green).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src-tauri/src/batch.rs src-tauri/src/models.rs src-tauri/src/lib.rs
git commit -m "feat(batch): add Rust URL extraction, 30-cap wave filtering, and batch models"
```

---

### Task 2: Rust Batch Scoring & Transactional SQLite Bulk Operations

**Files:**
- Modify: `src-tauri/src/scoring.rs:940-1080`
- Modify: `src-tauri/src/db.rs:75-150,275-305,340-443`

**Interfaces:**
- Consumes: Existing `score_candidate`, `score_direct_url`, `score_study_fit`, `build_concept_groups`, `ScoreOutcome`, `canonical_url`.
- Produces:
  - `src-tauri/src/scoring.rs`:
    - `pub fn score_batch_url(candidate: &RawCandidate, content: &InspectedContent, must_have: Option<&str>, language: LanguageFilter, level: DifficultyLevel, min_score: u8) -> ScoreOutcome`
  - `src-tauri/src/db.rs`:
    - `pub fn list_canonical_urls(&self) -> Result<HashSet<String>, DbError>`
    - `pub fn save_materials_batch(&self, cards: &[MaterialCard], collection: &str) -> Result<(Vec<ShelfItem>, usize), DbError>`

- [ ] **Step 1: Write failing tests in `src-tauri/src/scoring.rs` and `src-tauri/src/db.rs`**

In `src-tauri/src/scoring.rs`, add tests:
```rust
#[test]
fn batch_scoring_hard_discards_wrong_language_even_without_focus() {
    // High-density EN guide with LanguageFilter::Pt and min_score = 50 -> ScoreOutcome::Discarded mentioning "Idioma"
}

#[test]
fn batch_scoring_discards_below_min_score_and_approves_at_or_above() {
    // Queryless guide scoring e.g. 68 -> Approved at min_score 60, Discarded at min_score 75 with reason containing "abaixo do corte mínimo (75)"
}

#[test]
fn batch_scoring_with_focus_preserves_topic_discard() {
    // Guide about cooking with must_have = Some("rust ownership"), min_score = 40 -> ScoreOutcome::Discarded
}
```
In `src-tauri/src/db.rs`, add tests:
```rust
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
    let rust_item = all.iter().find(|i| i.url.contains("/rust")).unwrap();
    let tokio_item = all.iter().find(|i| i.url.contains("/tokio")).unwrap();
    assert_eq!(rust_item.collection, "Rust"); // NOT overwritten to "Estudos"
    assert_eq!(rust_item.card.title, "Guia Rust v2");
    assert_eq!(tokio_item.collection, "Estudos");
}
```

- [ ] **Step 2: Run tests to verify failure**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test batch_scoring test_list_canonical_urls`
Expected: FAIL (functions not found).

- [ ] **Step 3: Implement `score_batch_url` in `scoring.rs` and bulk methods in `db.rs`**

- In `src-tauri/src/scoring.rs`:
  - Leave `score_direct_url` untouched.
  - Implement `score_batch_url`:
    - If `must_have` is non-empty: build `groups = build_concept_groups(mh, None, None)` and run `score_candidate(candidate, content, &groups, language, level)`. If `Discarded(d)` return `Discarded(d)`. If `Approved(card)` and `card.score < min_score`, convert to `DiscardedMaterial` with `reason = format!("Nota {}/100 abaixo do corte mínimo ({})", card.score, min_score)` (appending first warning if present).
    - If `must_have` is empty: run `score_direct_url(candidate, content, None, language, level)` and check language match via `score_study_fit(candidate, content, language, level, true)`. If `!lang_matches`, return `ScoreOutcome::Discarded` with `reason = format!("Idioma {} fora do filtro selecionado", card.language)`. Else if `card.score < min_score`, return `ScoreOutcome::Discarded` with `reason` citing `card.score` vs `min_score` (plus first warning if present). Else return `ScoreOutcome::Approved(card)`.
- In `src-tauri/src/db.rs`:
  - `list_canonical_urls`: query `SELECT url, canonical_url FROM shelf_items`, insert `canonical_url.unwrap_or_else(|| canonical_url(&url))` into a `HashSet<String>`.
  - `save_materials_batch`: normalize `collection` (fallback `"Gerais"`), lock `conn`, start `let tx = conn.transaction()?;`, for each card check `Self::find_existing_id(&tx, &card.url)?`:
    - If `Some(id)`: update `title`, `format`, `language`, `card_json`, `canonical_url`, `updated_at` **without changing `collection`**.
    - If `None`: insert new row with `collection`, `status = 'toStudy'`, increment `newly_inserted`.
    - Collect `Self::get_by_id_locked(&tx, &id)?`, commit transaction, return `Ok((items, newly_inserted))`.

- [ ] **Step 4: Run Rust tests**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test`
Expected: PASS (all existing + new Rust tests green).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src-tauri/src/scoring.rs src-tauri/src/db.rs
git commit -m "feat(batch): add strict batch scoring and transactional bulk shelf save"
```

---

### Task 3: Rust Tauri Commands `inspect_batch` & `save_batch_to_shelf`

**Files:**
- Modify: `src-tauri/src/commands.rs:1-40,340-400`
- Modify: `src-tauri/src/lib.rs:35-48`

**Interfaces:**
- Consumes: `crate::batch::{prepare_batch_urls, infer_format_from_url, BATCH_CONCURRENCY}`, `crate::scoring::score_batch_url`, `crate::sources::{inspect_single_url, now_ms}`, `crate::db::Database::{list_canonical_urls, save_materials_batch}`.
- Produces:
  - Tauri command `inspect_batch(app, state, request: BatchInspectRequest) -> Result<BatchInspectResponse, String>`
  - Tauri command `save_batch_to_shelf(state, cards: Vec<MaterialCard>, collection: String) -> Result<Vec<ShelfItem>, String>`
  - Internal testable helper `run_batch_inspection<F, Fut>(urls, must_have, language, level, min_score, inspect_fn, emit) -> (Vec<MaterialCard>, Vec<DiscardedMaterial>)`

- [ ] **Step 1: Write failing unit tests in `src-tauri/src/commands.rs`**

Add unit tests covering the testable orchestration helper (no live network required):
```rust
#[tokio::test]
async fn batch_orchestrator_handles_mixed_approved_discarded_and_errors() {
    // 3 URLs: one high-density PT guide (passes min_score 60), one thin stub (below min_score), one Err(SourceError::Timeout)
    // Verify: approved.len() == 1, discarded.len() == 2 (timeout reason mentions "Timeout" + low-score reason mentions "corte"), telemetry events emitted with source_id == "batch-triage".
}

#[tokio::test]
async fn batch_validation_rejects_empty_url_input() {
    // Calling prepare_batch_urls on "texto sem nenhum link" yields total_extracted == 0 -> command error message "Nenhum link http:// ou https:// válido encontrado."
}
```

- [ ] **Step 2: Run tests to verify failure**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test batch_orchestrator`
Expected: FAIL (`run_batch_inspection` not defined).

- [ ] **Step 3: Implement `inspect_batch` and `save_batch_to_shelf` in `commands.rs` and register in `lib.rs`**

- Implement `run_batch_inspection` using `Arc<tokio::sync::Semaphore>::new(BATCH_CONCURRENCY)` + `futures::future::join_all` + `AtomicUsize` progress counter emitting `TelemetryEvent` (`source_id: "batch-triage"`).
- In `inspect_batch`:
  - Load `saved_canons` via `state.db.list_canonical_urls()` only when `request.skip_already_saved` is `true` (else empty `HashSet`).
  - Call `prepare_batch_urls(&request.raw_input, &saved_canons, request.skip_already_saved)`.
  - If `prep.total_extracted == 0`, return `Err("Nenhum link http:// ou https:// válido encontrado.".into())`.
  - Build descriptive `warnings` for `prep.truncated_count > 0` and `prep.skipped_already_saved > 0`.
  - If `prep.urls_to_inspect.is_empty()` (all were already saved), emit an `Ok` telemetry event and return `Ok(BatchInspectResponse)` with empty `approved`/`discarded` and warning `"Todos os N links deste lote já estão salvos na sua Estante."`.
  - Run `run_batch_inspection` wrapping `inspect_single_url` in `tokio::time::timeout(Duration::from_secs(10), ...)`.
  - Sort `approved` and `discarded` descending by `score`.
  - If `auto_save_collection` is `Some(col)` (trimmed non-empty) and `!approved.is_empty()`, call `state.db.save_materials_batch(&approved, trimmed_col)` and capture `newly_inserted` as `auto_saved_count`.
  - Format `response.query` as `"Lote: <mustHave> (N links)"` or `"Lote (N links)"`.
- Implement `save_batch_to_shelf` delegating to `state.db.save_materials_batch(&cards, &collection)` returning `items`.
- Register `commands::inspect_batch` and `commands::save_batch_to_shelf` in `src-tauri/src/lib.rs`.

- [ ] **Step 4: Run full Rust test suite & check build**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test`
Expected: PASS (all Rust tests green, zero compiler warnings).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src-tauri/src/commands.rs src-tauri/src/lib.rs
git commit -m "feat(batch): add inspect_batch and save_batch_to_shelf Tauri commands"
```

---

### Task 4: Frontend Batch URL Mirror, Types, IPC & `SearchBar` Lote Panel

**Files:**
- Create: `src/lib/batchUrls.ts`
- Modify: `src/types/crivo.ts:1-99`
- Modify: `src/lib/tauri.ts:1-90`
- Modify: `src/components/SearchBar.tsx:1-367`
- Create: `src/__tests__/BatchTriage.test.tsx`

**Interfaces:**
- Consumes: Tauri commands `inspect_batch` and `save_batch_to_shelf` from Task 3.
- Produces:
  - `src/lib/batchUrls.ts`:
    - `export const MAX_BATCH_URLS = 30;`
    - `export const MAX_BATCH_FILE_BYTES = 2 * 1024 * 1024;`
    - `export function canonicalizeUrl(raw: string): string`
    - `export function extractBatchUrls(rawInput: string): { uniqueUrls: string[]; duplicateCount: number }`
    - `export function summarizeBatchInput(rawInput: string, savedUrls: Set<string>, skipAlreadySaved: boolean): { totalExtracted: number; duplicateCount: number; alreadySavedCount: number; eligibleCount: number; willInspectCount: number; truncatedCount: number }`
  - `src/types/crivo.ts`: `BatchInspectRequest`, `BatchInspectResponse`, `BatchSummaryMeta`.
  - `src/lib/tauri.ts`: `inspectBatch(request: BatchInspectRequest): Promise<BatchInspectResponse>`, `saveBatchToShelf(cards: MaterialCard[], collection: string): Promise<ShelfItem[]>`.
  - `src/components/SearchBar.tsx`: optional props `savedUrls?: Set<string>`, `collections?: string[]`, `onInspectBatch?: (req: BatchInspectRequest) => void`.

- [ ] **Step 1: Write failing Vitest tests in `src/__tests__/BatchTriage.test.tsx`**

Test cases:
1. `extractBatchUrls` & `summarizeBatchInput`: handles Markdown balanced parens (`Rust_(programming_language)`), HTML bookmark `href`s while ignoring `javascript:`/`chrome://`, deduplication, and wave cap (`40` links with `15` saved → `willInspectCount: 25, truncatedCount: 0` when `skipAlreadySaved: true`, vs `willInspectCount: 30, truncatedCount: 10` when `false`).
2. `SearchBar` multi-URL paste auto-detection: pasting 2+ URLs into the main Radar input opens the `Lote` panel populated with the pasted links and shows live unique count without triggering single-URL mode.
3. `SearchBar` file import + oversized file rejection: importing a `.html` bookmarks file populates the batch textarea and shows unique count; importing a file > 2 MB displays an inline error (`Arquivo muito grande`) without crashing.
4. `SearchBar` batch submit: clicking `Passar no crivo (N)` invokes `onInspectBatch` with `{ rawInput, mustHave, language, level, minScore: 60, skipAlreadySaved: true, autoSaveCollection: null }` (and passes trimmed `autoSaveCollection` when the user checks auto-save and enters a collection name).

- [ ] **Step 2: Run Vitest to verify failure**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test -- src/__tests__/BatchTriage.test.tsx`
Expected: FAIL (`batchUrls` module / `Lote` UI not found).

- [ ] **Step 3: Implement `batchUrls.ts`, types, IPC wrappers, and `SearchBar` `Lote` panel**

- Create `src/lib/batchUrls.ts` matching Rust's exact rules (HTML `href`, bare/Markdown URLs, balanced paren trim, `canonicalizeUrl`, `skipAlreadySaved` before `MAX_BATCH_URLS = 30`).
- Add `BatchInspectRequest`, `BatchInspectResponse`, and `BatchSummaryMeta` to `src/types/crivo.ts`; add `inspectBatch` and `saveBatchToShelf` to `src/lib/tauri.ts`.
- Update `src/components/SearchBar.tsx`:
  - Keep all existing filter labels (`tipo`, `idioma`, `nível`, `foco`, `+ --foco`) and button accessible names untouched.
  - Add `onPaste` handler on the main `<input>`: if `extractBatchUrls(pasted).uniqueUrls.length >= 2`, call `e.preventDefault()`, open `showBatch = true`, and populate `batchInput`.
  - Add discreet `Lote` toggle button in the filter strip (`Layers` icon 14px, `strokeWidth={1.5}`).
  - Render collapsible batch panel inside `.surface-command` with:
    - `<textarea>` with `Ctrl+Enter` submit shortcut;
    - `Importar arquivo (.txt, .md, .html)` button triggering hidden `<input type="file" accept=".txt,.md,.markdown,.html,.htm,.csv">`, rejecting `file.size > MAX_BATCH_FILE_BYTES` with inline error;
    - Live counter strip (`N únicos · Y já na Estante`, explicit hint `"Todos os links detectados já estão na Estante (desmarque Pular já salvos para reavaliar)"` when `totalExtracted > 0 && willInspectCount === 0`, and truncation warning if `truncatedCount > 0`);
    - Score cutoff buttons (`50`, `60`, `75`, default `60`), `Pular já salvos` checkbox (default `true`), `Auto-salvar em:` checkbox (default `false`) + collection `<input list="crivo-batch-collections">` + `<datalist>`;
    - `Limpar` ghost button + `.btn-primary` `Passar no crivo (N)` button.

- [ ] **Step 4: Run Vitest tests**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test`
Expected: PASS (all existing 18 tests + new `BatchTriage` tests green).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src/lib/batchUrls.ts src/types/crivo.ts src/lib/tauri.ts src/components/SearchBar.tsx src/__tests__/BatchTriage.test.tsx
git commit -m "feat(batch): add URL extractor mirror, IPC wrappers, and SearchBar Lote panel"
```

---

### Task 5: `RadarView` Bulk-Save Bar, `App` Wiring & Final Verification

**Files:**
- Modify: `src/components/RadarView.tsx:1-380`
- Modify: `src/App.tsx:1-360`
- Modify: `src/__tests__/BatchTriage.test.tsx`

**Interfaces:**
- Consumes: `canonicalizeUrl` from `src/lib/batchUrls.ts`, `inspectBatch` and `saveBatchToShelf` from `src/lib/tauri.ts`, `SearchBar` batch props from Task 4.
- Produces: Complete end-to-end **Crivo em Lote** flow in `RadarView` and `App`.

- [ ] **Step 1: Add failing integration tests to `src/__tests__/BatchTriage.test.tsx`**

Test cases:
1. `RadarView` renders batch summary banner when `batchMeta` is provided (showing total extracted, skipped already saved, and auto-save confirmation when `autoSavedCount > 0`).
2. `RadarView` inline bulk-save bar: when 2 approved items exist and 1 is already in `savedUrls`, button reads `Salvar 1 aprovado` (or `Salvar 2 aprovados` when none saved), lets user enter collection `"Rust"`, and clicking it calls `onSaveBatch` with **only the unsaved approved cards** and `"Rust"`.
3. `App` integration smoke test: mocking `inspectBatch` and `saveBatchToShelf`, triggering a batch run updates Radar results, refreshes shelf on `autoSavedCount > 0`, and bulk-save calls `saveBatchToShelf` once and shows toast.

- [ ] **Step 2: Run Vitest to verify failure**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test -- src/__tests__/BatchTriage.test.tsx`
Expected: FAIL (bulk-save bar / `batchMeta` props not implemented yet).

- [ ] **Step 3: Implement `RadarView` bulk-save bar & `App` wiring**

- Replace duplicate `canonicalizeUrl` definitions in `src/App.tsx` and `src/components/RadarView.tsx` with import from `../lib/batchUrls`.
- In `src/components/RadarView.tsx`:
  - Add optional props: `batchMeta?: BatchSummaryMeta | null`, `collections?: string[]`, `onInspectBatch?: (req: BatchInspectRequest) => void`, `onSaveBatch?: (cards: MaterialCard[], collection: string) => Promise<void> | void`.
  - Pass `savedUrls`, `collections`, and `onInspectBatch` down to `SearchBar`.
  - When `batchMeta` is present, render a crisp Obsidian hairline summary bar above the results list (showing inspected / approved / skipped-saved / auto-saved confirmation if `autoSavedCount > 0`).
  - Compute `unsavedApproved = approved.filter((c) => !isCardSaved(c))`. Whenever `(batchMeta || approved.length >= 2) && unsavedApproved.length > 0 && onSaveBatch`, render a compact inline bulk-save bar with collection `<input list="crivo-bulk-collections">` (defaulting to `batchMeta?.suggestedCollection || "Gerais"`) + `Salvar {unsavedApproved.length} {unsavedApproved.length === 1 ? "aprovado" : "aprovados"}` button (disabled while saving).
- In `src/App.tsx`:
  - Add `batchMeta` state (cleared on `handleSearch` and `handleInspectUrl`).
  - Implement `handleInspectBatch(req)`: sets `loading`, resets `events`/`error`, sets `lastGoal` (`req.mustHave ?? "Crivo em lote"`), calls `inspectBatch(req)`, updates `response` and `batchMeta`, refreshes shelf + shows toast when `res.autoSavedCount > 0`.
  - Implement `handleSaveBatch(cards, collection)`: calls `saveBatchToShelf(cards, col)`, calls `refreshShelf()`, shows toast (`"{n} materiais salvos em #{col}"`).

- [ ] **Step 4: Run full frontend tests, Rust tests, and production build**

Run:
- `Set-Location d:\Antigravity\crivo; npm.cmd run test` → Expected: ALL Vitest suites PASS.
- `Set-Location d:\Antigravity\crivo; npm.cmd run build` → Expected: `tsc && vite build` exit 0.
- `Set-Location d:\Antigravity\crivo\src-tauri; cargo test` → Expected: ALL Rust unit tests PASS.

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src/components/RadarView.tsx src/App.tsx src/__tests__/BatchTriage.test.tsx
git commit -m "feat(batch): wire RadarView bulk-save bar and end-to-end Crivo em Lote flow"
```
