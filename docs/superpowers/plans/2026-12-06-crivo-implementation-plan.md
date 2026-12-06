# Crivo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build **Crivo**, a local-first desktop app in Rust + Tauri v2 + React that searches, inspects, and deterministically scores free study materials (videos, PDFs, guides, courses) in PT and EN, pairs them with a 1-click free AI prompt bridge, and stores a personal study shelf in SQLite inside a modern terminal/ASCII UI.

**Architecture:** A pure-Rust Tauri v2 backend runs modular, parallel `SourceAdapter`s over free public APIs and web extractors, streams live telemetry events (`crivo://telemetry`) to the React frontend, scores real extracted content deterministically in `scoring.rs`, and persists shelf items/verdicts in bundled SQLite (`rusqlite`). The React + TypeScript + Tailwind frontend renders a refined dark-obsidian TUI/ASCII interface with live Braille spinners, ASCII progress bars, score decode animations, a detail drawer, and keyboard shortcuts (`/`, `1`, `2`, `Esc`).

**Tech Stack:** Rust (`rustc 1.100.0`), Tauri v2, `tokio`, `reqwest`, `scraper`, `rusqlite` (`bundled`), `lopdf`/`pdf-extract`, React 19, TypeScript, Vite, Tailwind CSS v4, Vitest + React Testing Library.

**Spec:** `C:\Users\Filipe\.gemini\antigravity\brain\a9209d87-0d01-44de-9ebb-7b5fdd52122f\crivo-design.md` *(copied into `d:\Antigravity\crivo\docs\superpowers\specs\2026-12-06-crivo-design.md` in Task 1)*

## Global Constraints

- Project lives in a separate folder: `d:\Antigravity\crivo` (never modify `d:\Antigravity\hero-after`).
- Windows PowerShell environment: use `npm.cmd` instead of `npm` because `.ps1` script execution is disabled.
- Zero paid AI APIs, zero mandatory API keys, zero external sidecar binaries (no `yt-dlp`, no Ollama).
- Lightweight on Windows (16 GB RAM, AMD RX 560 4 GB VRAM); pure Rust HTTP + local SQLite.
- Bilingual support (`PT + EN` default, plus `PT` and `EN` filters) across 4 formats: `video`, `pdf`, `guide`, `course`.
- Visual identity: modern terminal + ASCII aesthetic (`#0A0C0E` / `#111418`, `#34D399`, `#F59E0B`, `#E6EDF3`, box-drawing borders, monospace typography, Braille spinners, ASCII bars, decode animation, keyboard shortcuts `/`, `1`, `2`, `Esc`, respecting `prefers-reduced-motion`).

## Review Focus

1. **Translation endpoint unreachable or rate-limited during `PT + EN` search** — must fall back to the offline PT↔EN glossary + original query and emit a `[WARN]` telemetry event rather than failing the search (pinned in Task 3).
2. **Oversized or unreadable/encrypted PDF returned by an academic source** — must enforce a 5 MB / 8-page cap and fall back to metadata/abstract with a `⚠` alert rather than hanging or panicking (pinned in Task 4).
3. **One or more source adapters time out or return HTTP 429/CAPTCHA** — remaining adapters must still return scored results while the failed source emits `[WARN]` (pinned in Task 4).
4. **Pasting an AI verdict on an unsaved Radar item or 2–3 item comparison** — must auto-save unsaved items to collection `"Gerais"` and attach the verdict to every compared item without duplicating existing shelf rows (pinned in Task 2 & Task 5).
5. **User pastes a raw URL into the main search bar with empty `"O que não pode faltar?"`** — must route to `inspect_url` in query-less mode (weights 45/35/20, extracted headings in `✔ O que entrega`) instead of running a literal URL keyword search (pinned in Task 3 & Task 6).

---

### Task 1: Project Scaffold, Tauri v2 Shell & Shared Models

**Files:**
- Create: `d:\Antigravity\crivo\package.json`
- Create: `d:\Antigravity\crivo\vite.config.ts`
- Create: `d:\Antigravity\crivo\tsconfig.json`
- Create: `d:\Antigravity\crivo\index.html`
- Create: `d:\Antigravity\crivo\src\main.tsx`
- Create: `d:\Antigravity\crivo\src\App.tsx`
- Create: `d:\Antigravity\crivo\src\types\crivo.ts`
- Create: `d:\Antigravity\crivo\src-tauri\Cargo.toml`
- Create: `d:\Antigravity\crivo\src-tauri\tauri.conf.json`
- Create: `d:\Antigravity\crivo\src-tauri\capabilities\default.json`
- Create: `d:\Antigravity\crivo\src-tauri\build.rs`
- Create: `d:\Antigravity\crivo\src-tauri\src\main.rs`
- Create: `d:\Antigravity\crivo\src-tauri\src\lib.rs`
- Create: `d:\Antigravity\crivo\src-tauri\src\models.rs`
- Create: `d:\Antigravity\crivo\docs\superpowers\specs\2026-12-06-crivo-design.md`

**Interfaces:**
- Consumes: none.
- Produces:
  - Rust types in `src-tauri/src/models.rs`: `MaterialFormat` (`Video | Pdf | Guide | Course`), `LanguageFilter` (`Both | Pt | En`), `DifficultyLevel` (`Any | Beginner | Intermediate | Advanced`), `ShelfStatus` (`ToStudy | Studying | Done`), `SearchRequest`, `RawCandidate`, `InspectedContent`, `MatchedExcerpt`, `ScoreBreakdown`, `MaterialCard`, `DiscardedMaterial`, `SearchResponse`, `TelemetryEvent`, `ShelfItem`, `AiPromptBundle`.
  - Exact matching TypeScript types in `src/types/crivo.ts` (camelCase JSON via `#[serde(rename_all = "camelCase")]`).

- [ ] **Step 1: Initialize `d:\Antigravity\crivo` repo and copy design doc**
  Create `d:\Antigravity\crivo`, run `git init`, copy `crivo-design.md` to `docs/superpowers/specs/2026-12-06-crivo-design.md`, and add `.gitignore` (ignoring `node_modules/`, `dist/`, `src-tauri/target/`).

- [ ] **Step 2: Scaffold Vite + React + TypeScript + Tailwind v4 + Vitest frontend and Tauri v2 Rust crate**
  Create `package.json` (scripts: `dev`, `build`, `test`, `tauri`), `vite.config.ts` (with Vitest `jsdom` config), `tsconfig.json`, `index.html`, minimal `src/main.tsx` and `src/App.tsx`, plus `src-tauri/Cargo.toml` (`tauri = "2"`, `tauri-plugin-opener = "2"`, `tauri-plugin-clipboard-manager = "2"`, `serde`, `serde_json`, `tokio`, `reqwest`, `scraper`, `rusqlite` with `bundled`, `lopdf`, `chrono`, `url`, `thiserror`, `uuid`), `tauri.conf.json` (window title `"Crivo"`, default 1280×820, min 960×640), `capabilities/default.json`, `build.rs`, `src/main.rs`, `src/lib.rs`. Install frontend deps with `npm.cmd install`.

- [ ] **Step 3: Write failing serialization roundtrip test in `src-tauri/src/models.rs`**
  ```rust
  #[test]
  fn search_request_and_material_card_serialize_camel_case() {
      let req = SearchRequest {
          query: "banco vetorial".into(),
          must_have: Some("exemplos".into()),
          formats: vec![MaterialFormat::Video, MaterialFormat::Pdf],
          language: LanguageFilter::Both,
          level: DifficultyLevel::Beginner,
      };
      let json = serde_json::to_string(&req).unwrap();
      assert!(json.contains("\"mustHave\":\"exemplos\""));
      let parsed: SearchRequest = serde_json::from_str(&json).unwrap();
      assert_eq!(parsed.query, "banco vetorial");
  }
  ```

- [ ] **Step 4: Run `cargo test` in `src-tauri/` to verify failure**
  Run: `cargo test --manifest-path d:\Antigravity\crivo\src-tauri\Cargo.toml models::`
  Expected: FAIL (types not defined).

- [ ] **Step 5: Implement `src-tauri/src/models.rs` and matching `src/types/crivo.ts`**
  Define all shared enums/structs with `#[serde(rename_all = "camelCase")]` in `models.rs` and mirror every field in `src/types/crivo.ts`.

- [ ] **Step 6: Verify Rust tests and frontend build**
  Run: `cargo test --manifest-path d:\Antigravity\crivo\src-tauri\Cargo.toml` and `npm.cmd --prefix d:\Antigravity\crivo run build`
  Expected: PASS and exit code 0.

- [ ] **Step 7: Commit**
  `git add -A && git commit -m "chore: scaffold Crivo Tauri v2 + React app and shared models"`

---

### Task 2: Local SQLite Persistence (`db.rs`)

**Files:**
- Create: `d:\Antigravity\crivo\src-tauri\src\db.rs`
- Modify: `d:\Antigravity\crivo\src-tauri\src\lib.rs` (expose `pub mod db;`)

**Interfaces:**
- Consumes: `MaterialCard`, `ShelfItem`, `ShelfStatus`, `SearchResponse` from `models.rs`.
- Produces:
  - `Database::open(path: &Path) -> Result<Self, DbError>`
  - `Database::open_in_memory() -> Result<Self, DbError>`
  - `Database::save_material(&self, card: &MaterialCard, collection: &str) -> Result<ShelfItem, DbError>` (upserts by `url` so existing shelf rows are never duplicated)
  - `Database::list_shelf(&self, collection: Option<&str>, status: Option<ShelfStatus>, query: Option<&str>) -> Result<Vec<ShelfItem>, DbError>`
  - `Database::update_item(&self, id: &str, status: Option<ShelfStatus>, collection: Option<&str>, notes: Option<&str>) -> Result<ShelfItem, DbError>`
  - `Database::attach_ai_verdict(&self, cards: &[MaterialCard], verdict: &str) -> Result<Vec<ShelfItem>, DbError>` (auto-saves any unsaved card into `"Gerais"` and appends/sets `ai_verdict` on every card in `cards` without duplicating existing rows)
  - `Database::delete_item(&self, id: &str) -> Result<(), DbError>`
  - `Database::list_collections(&self) -> Result<Vec<CollectionSummary>, DbError>`

- [ ] **Step 1: Write failing SQLite tests in `src-tauri/src/db.rs`**
  - `test_save_list_update_delete_shelf_item`: saves a card, lists it, updates status to `Studying` + notes, verifies persistence, deletes it.
  - `test_attach_ai_verdict_auto_saves_unsaved_and_deduplicates_existing`: attaches a comparison verdict to 2 cards (1 already saved in `"IA"`, 1 unsaved) -> asserts existing item keeps collection `"IA"` (no duplicate row), unsaved item is auto-saved in `"Gerais"`, and both items store `verdict`.

- [ ] **Step 2: Run tests to verify failure**
  Run: `cargo test --manifest-path d:\Antigravity\crivo\src-tauri\Cargo.toml db::`
  Expected: FAIL.

- [ ] **Step 3: Implement `Database` in `src-tauri/src/db.rs`**
  Use `rusqlite::Connection` wrapped in `std::sync::Mutex<Connection>`. Create `shelf_items` table (`id`, `url UNIQUE`, `title`, `format`, `language`, `collection`, `status`, `notes`, `ai_verdict`, `card_json`, `created_at`, `updated_at`) and `search_cache` table (`cache_key PRIMARY KEY`, `response_json`, `created_at`). Implement all methods above cleanly.

- [ ] **Step 4: Run tests to verify pass**
  Run: `cargo test --manifest-path d:\Antigravity\crivo\src-tauri\Cargo.toml db::`
  Expected: PASS (all `db::` tests green).

- [ ] **Step 5: Commit**
  `git add src-tauri/src/db.rs src-tauri/src/lib.rs && git commit -m "feat: add local SQLite shelf persistence with AI verdict auto-save"`

---

### Task 3: Bilingual Text Processing & Deterministic Scoring Engine (`text.rs` + `scoring.rs`)

**Files:**
- Create: `d:\Antigravity\crivo\src-tauri\src\text.rs`
- Create: `d:\Antigravity\crivo\src-tauri\src\scoring.rs`
- Modify: `d:\Antigravity\crivo\src-tauri\src\lib.rs` (expose `pub mod text; pub mod scoring;`)

**Interfaces:**
- Consumes: `SearchRequest`, `RawCandidate`, `InspectedContent`, `MaterialCard`, `DiscardedMaterial`, `DifficultyLevel`, `LanguageFilter` from `models.rs`.
- Produces:
  - `text::extract_concepts(query: &str, must_have: Option<&str>) -> Vec<String>` (PT & EN normalization, accent folding, stopword stripping)
  - `text::expand_bilingual_query(query: &str, client: &reqwest::Client) -> BilingualQuery` (returns `{ original, translated: Option<String>, concepts_pt_en: Vec<String>, fallback_warning: Option<String> }`; uses free public translate endpoint with 2.5s timeout + offline PT↔EN study glossary fallback)
  - `text::find_evidence_excerpts(body: &str, concepts: &[String], max_excerpts: usize) -> (Vec<String>, Vec<String>, Vec<MatchedExcerpt>)` (matched concepts, missing concepts, real excerpts/timestamps)
  - `scoring::score_candidate(candidate: &RawCandidate, content: &InspectedContent, concepts: &[String], language: LanguageFilter, level: DifficultyLevel) -> ScoreOutcome` (`Approved(MaterialCard)` | `Discarded(DiscardedMaterial)`)
  - `scoring::score_direct_url(candidate: &RawCandidate, content: &InspectedContent, must_have: Option<&str>, language: LanguageFilter, level: DifficultyLevel) -> MaterialCard` (if `must_have` is empty, applies query-less weights: Density 45% / Trust 35% / Study Fit 20% and surfaces extracted headings in `delivers`)

- [ ] **Step 1: Write failing unit tests in `text.rs` and `scoring.rs`**
  - `test_extract_concepts_strips_pt_en_stopwords_and_accents`: `"como aprender banco de dados vetorial na prática"` -> contains `["banco", "dados", "vetorial", "pratica"]`, excludes `"como"`, `"de"`, `"na"`.
  - `test_bilingual_expansion_falls_back_to_glossary_when_offline`: using an unreachable endpoint URL, `"banco de dados vetorial"` still yields English concepts including `"vector"` and `"database"`, plus `fallback_warning.is_some()`.
  - `test_scoring_rewards_body_coverage_and_penalizes_thin_clickbait`: rich article containing concepts + headings + code scores >= 75 and is `Approved`; 40-word clickbait page with `"INSANE!!!"` scores < 45 and is `Discarded` with reason.
  - `test_direct_url_without_query_uses_queryless_weights_and_headings`: `score_direct_url(..., None, ...)` returns `MaterialCard` with `coverage == None` (or 45/35/20 re-weighted breakdown) and `delivers` populated from extracted headings.

- [ ] **Step 2: Run tests to verify failure**
  Run: `cargo test --manifest-path d:\Antigravity\crivo\src-tauri\Cargo.toml text::` and `scoring::`
  Expected: FAIL.

- [ ] **Step 3: Implement `text.rs` and `scoring.rs`**
  - `text.rs`: accent folding, PT/EN stopword sets, curated offline PT↔EN study glossary (~120 common tech/science/study terms), free MyMemory/LibreTranslate-compatible HTTP call with 2.5s timeout and graceful fallback, timestamp-aware excerpt extractor (`[mm:ss]` when present in transcripts).
  - `scoring.rs`: 4-criterion deterministic scoring (Coverage 40%, Density/Structure 25%, Trust/Freshness 20%, Study Fit 15% including optional `DifficultyLevel` heuristic bonus), clickbait/thin-page penalties, discard threshold (`< 42`), explicit `delivers`, `warnings`, and `why_passed` strings in Portuguese, plus query-less URL mode (45/35/20).

- [ ] **Step 4: Run tests to verify pass**
  Run: `cargo test --manifest-path d:\Antigravity\crivo\src-tauri\Cargo.toml`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src-tauri/src/text.rs src-tauri/src/scoring.rs src-tauri/src/lib.rs && git commit -m "feat: add bilingual concept extraction and deterministic Raio-X scoring engine"`

---

### Task 4: Open Source Adapters & Content Extractors (`sources/*`)

**Files:**
- Create: `d:\Antigravity\crivo\src-tauri\src\sources\mod.rs`
- Create: `d:\Antigravity\crivo\src-tauri\src\sources\youtube.rs`
- Create: `d:\Antigravity\crivo\src-tauri\src\sources\academic.rs`
- Create: `d:\Antigravity\crivo\src-tauri\src\sources\web.rs`
- Modify: `d:\Antigravity\crivo\src-tauri\src\lib.rs` (expose `pub mod sources;`)

**Interfaces:**
- Consumes: `RawCandidate`, `InspectedContent`, `MaterialFormat`, `TelemetryEvent` from `models.rs`.
- Produces:
  - `#[async_trait] pub trait SourceAdapter: Send + Sync` with `id(&self) -> &'static str`, `formats(&self) -> &'static [MaterialFormat]`, `search(&self, queries: &[String], limit: usize) -> Result<Vec<RawCandidate>, SourceError>`, `inspect(&self, candidate: &RawCandidate) -> Result<InspectedContent, SourceError>`.
  - `sources::run_search_pipeline(adapters: &[Arc<dyn SourceAdapter>], queries: &[String], formats: &[MaterialFormat], emit: impl Fn(TelemetryEvent) + Send + Sync) -> Vec<(RawCandidate, InspectedContent)>` (parallel execution with per-adapter 10s timeout, graceful degradation emitting `[WARN]` on error/timeout, deduplication by canonical URL).
  - `sources::inspect_single_url(url: &str, client: &reqwest::Client) -> Result<(RawCandidate, InspectedContent), SourceError>` (routes YouTube URLs -> `youtube`, `.pdf` URLs -> `academic` bounded PDF extractor, other HTTP URLs -> `web` HTML extractor).

- [ ] **Step 1: Write failing fixture-based unit tests in `sources/`**
  - `youtube::test_parse_watch_metadata_and_timedtext_xml`: parses fixture YouTube metadata JSON + timedtext XML into clean timestamped transcript + chapters; verifies fallback warning when captions are missing.
  - `academic::test_parse_arxiv_atom_and_bounded_pdf_fallback`: parses arXiv Atom XML fixture; verifies `extract_pdf_text_bounded` rejects/falls back gracefully on oversized (> 5 MB) or invalid/encrypted bytes with explicit `⚠` warning instead of panicking.
  - `web::test_extract_article_body_and_headings_from_html`: strips `<nav>`, `<footer>`, `<script>`, extracts main `<article>` text, headings, and code block count.
  - `sources::test_pipeline_graceful_degradation_on_adapter_failure`: runs 2 mock adapters (1 returns `Err(Timeout)`, 1 returns 2 candidates) -> pipeline returns the 2 inspected candidates and emits a `[WARN]` `TelemetryEvent` for the failing adapter.

- [ ] **Step 2: Run tests to verify failure**
  Run: `cargo test --manifest-path d:\Antigravity\crivo\src-tauri\Cargo.toml sources::`
  Expected: FAIL.

- [ ] **Step 3: Implement `sources/mod.rs`, `youtube.rs`, `academic.rs`, `web.rs`**
  - `youtube.rs`: public YouTube search parsing + watch page / oEmbed metadata + public timedtext XML transcript parser + playlist/course detection.
  - `academic.rs`: arXiv Atom API + OpenAlex Works API + Internet Archive/Open Library search + bounded PDF downloader/extractor (strict 5 MB max download, first 8 pages via `lopdf`, safe fallback to abstract/metadata on failure).
  - `web.rs`: dev.to API, Hacker News Algolia API, Wikipedia API, GitHub public repo search (courses/guides/awesome-lists), DuckDuckGo HTML best-effort search, and `scraper`-based HTML main-content/heading/code extractor.
  - `sources/mod.rs`: parallel `tokio::spawn` / `futures::future::join_all` fan-out with `tokio::time::timeout`, telemetry callbacks, URL canonicalization/dedup, and `inspect_single_url`.

- [ ] **Step 4: Run tests to verify pass**
  Run: `cargo test --manifest-path d:\Antigravity\crivo\src-tauri\Cargo.toml sources::`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src-tauri/src/sources src-tauri/src/lib.rs && git commit -m "feat: add parallel open-source adapters and real content extractors"`

---

### Task 5: 1-Click AI Bridge & Tauri IPC Commands (`ai_bridge.rs` + `commands.rs` + `lib.rs`)

**Files:**
- Create: `d:\Antigravity\crivo\src-tauri\src\ai_bridge.rs`
- Create: `d:\Antigravity\crivo\src-tauri\src\commands.rs`
- Modify: `d:\Antigravity\crivo\src-tauri\src\lib.rs` (initialize `AppState` with `Database` + `reqwest::Client`, register plugins & `tauri::generate_handler!`)

**Interfaces:**
- Consumes: `Database` (`db.rs`), `text` & `scoring` (`text.rs`, `scoring.rs`), `sources` (`sources/mod.rs`), models (`models.rs`).
- Produces:
  - `ai_bridge::build_prompt(goal: &str, cards: &[MaterialCard]) -> AiPromptBundle` (handles 1 card or 2–3 cards side-by-side; enforces ~12,000 char budget with smart excerpt centering; outputs clean Portuguese prompt asking for quality verdict, gaps, and study recommendation).
  - Tauri commands exposed to React:
    - `search_materials(request: SearchRequest) -> Result<SearchResponse, String>` (emits `crivo://telemetry` events live)
    - `inspect_url(url: String, must_have: Option<String>, language: LanguageFilter, level: DifficultyLevel) -> Result<MaterialCard, String>`
    - `list_shelf(collection: Option<String>, status: Option<ShelfStatus>, query: Option<String>) -> Result<Vec<ShelfItem>, String>`
    - `list_collections() -> Result<Vec<CollectionSummary>, String>`
    - `save_to_shelf(card: MaterialCard, collection: String) -> Result<ShelfItem, String>`
    - `update_shelf_item(id: String, status: Option<ShelfStatus>, collection: Option<String>, notes: Option<String>) -> Result<ShelfItem, String>`
    - `delete_shelf_item(id: String) -> Result<(), String>`
    - `build_ai_prompt(goal: String, cards: Vec<MaterialCard>) -> Result<AiPromptBundle, String>`
    - `save_ai_verdict(cards: Vec<MaterialCard>, verdict: String) -> Result<Vec<ShelfItem>, String>`

- [ ] **Step 1: Write failing tests in `ai_bridge.rs`**
  - `test_single_item_prompt_respects_budget_and_includes_goal_and_excerpts`: verifies prompt includes user goal, title, extracted content, and stays `<= 12_500` chars even with huge input.
  - `test_comparison_prompt_formats_multiple_items_side_by_side`: passing 3 cards produces a structured comparison prompt naming all 3 titles and asking which to study first.

- [ ] **Step 2: Run tests to verify failure**
  Run: `cargo test --manifest-path d:\Antigravity\crivo\src-tauri\Cargo.toml ai_bridge::`
  Expected: FAIL.

- [ ] **Step 3: Implement `ai_bridge.rs`, `commands.rs`, and wire `lib.rs`**
  Register `tauri_plugin_opener::init()`, `tauri_plugin_clipboard_manager::init()`, open SQLite inside `app.path().app_data_dir()` as `crivo.db`, manage `AppState`, and register all 9 commands.

- [ ] **Step 4: Run `cargo test` and `cargo check`**
  Run: `cargo test --manifest-path d:\Antigravity\crivo\src-tauri\Cargo.toml`
  Expected: PASS (all Rust tests green, zero compiler errors).

- [ ] **Step 5: Commit**
  `git add src-tauri/src/ai_bridge.rs src-tauri/src/commands.rs src-tauri/src/lib.rs && git commit -m "feat: add 1-click AI prompt bridge and Tauri IPC commands"`

---

### Task 6: Modern Terminal / ASCII Design System & Core UI Components

**Files:**
- Create: `d:\Antigravity\crivo\src\index.css`
- Create: `d:\Antigravity\crivo\src\lib\tauri.ts`
- Create: `d:\Antigravity\crivo\src\components\AsciiBar.tsx`
- Create: `d:\Antigravity\crivo\src\components\Sidebar.tsx`
- Create: `d:\Antigravity\crivo\src\components\SearchBar.tsx`
- Create: `d:\Antigravity\crivo\src\components\TelemetryConsole.tsx`
- Create: `d:\Antigravity\crivo\src\__tests__\SearchAndTelemetry.test.tsx`

**Interfaces:**
- Consumes: `src/types/crivo.ts` and Tauri IPC commands from Task 5.
- Produces:
  - `src/lib/tauri.ts`: typed functions `searchMaterials`, `inspectUrl`, `listShelf`, `listCollections`, `saveToShelf`, `updateShelfItem`, `deleteShelfItem`, `buildAiPrompt`, `saveAiVerdict`, `onTelemetry`, `copyToClipboard`, `openExternalUrl`.
  - `AsciiBar`: renders `[████████░░] 82%` with animated fill.
  - `Sidebar`: `01 // RADAR` & `02 // ESTANTE` navigation with shortcut hints and saved counter.
  - `SearchBar`: `crivo://radar > _` prompt with pulsing cursor, automatic URL detection badge (`[MODO LINK DIRETO]`), optional `"O que não pode faltar?"` input, format toggles (`[ALL] [VID] [PDF] [DOC] [CRS]`), language (`[PT+EN] [PT] [EN]`), and level (`[ANY] [INIT] [MID] [ADV]`).
  - `TelemetryConsole`: live Braille spinner (`⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏`) per source, animated ASCII radar wave while scanning, status tags (`[SCAN]`, `[FETCH]`, `[PARSE]`, `[OK]`, `[WARN]`), and per-source ASCII progress bars.

- [ ] **Step 1: Write failing component tests in `src/__tests__/SearchAndTelemetry.test.tsx`**
  - Verifies pasting `"https://arxiv.org/abs/2301.00001"` displays `[MODO LINK DIRETO]` and invokes `onInspectUrl` (not `onSearch`) when submitted even if `"O que não pode faltar?"` is empty.
  - Verifies `TelemetryConsole` renders live `[SCAN]`, `[OK]`, and `[WARN]` source rows with ASCII progress bars.

- [ ] **Step 2: Run Vitest to verify failure**
  Run: `npm.cmd --prefix d:\Antigravity\crivo run test`
  Expected: FAIL.

- [ ] **Step 3: Implement `index.css`, `tauri.ts`, `AsciiBar.tsx`, `Sidebar.tsx`, `SearchBar.tsx`, and `TelemetryConsole.tsx`**
  Include `JetBrains Mono` / `IBM Plex Mono` font stack, `#0A0C0E` / `#111418` obsidian surfaces, `#34D399` emerald/phosphor accent, `#F59E0B` amber warnings, `#E6EDF3` primary text, box-drawing frames, smooth keyframe animations, and `@media (prefers-reduced-motion: reduce)` fallbacks.

- [ ] **Step 4: Run Vitest to verify pass**
  Run: `npm.cmd --prefix d:\Antigravity\crivo run test`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/index.css src/lib/tauri.ts src/components/ src/__tests__/ && git commit -m "feat: add modern terminal/ASCII design system, search bar, and live telemetry console"`

---

### Task 7: Radar View, Material Cards, Detail Drawer & AI Bridge UI

**Files:**
- Create: `d:\Antigravity\crivo\src\components\MaterialCard.tsx`
- Create: `d:\Antigravity\crivo\src\components\DetailDrawer.tsx`
- Create: `d:\Antigravity\crivo\src\components\RadarView.tsx`
- Create: `d:\Antigravity\crivo\src\__tests__\RadarAndDrawer.test.tsx`

**Interfaces:**
- Consumes: `SearchBar`, `TelemetryConsole`, `AsciiBar`, `src/lib/tauri.ts`, `src/types/crivo.ts`.
- Produces:
  - `MaterialCard`: TUI card with score decode/scramble entrance animation, format/language/duration/free badges, ASCII breakdown bars, `✔ O que entrega`, `⚠ Alertas`, checkbox to select for 2–3 item comparison, and quick actions (`Abrir`, `Salvar`, `Aprofundar com IA`).
  - `DetailDrawer`: slide-over panel showing full Raio-X, matched real excerpts/timestamps, collection selector, status switcher, personal notes editor, 1-click `"Aprofundar com IA"` button (copies prompt + toast), and textarea to paste & save the AI verdict back to SQLite.
  - `RadarView`: orchestrates search/URL inspection, live telemetry console, approved cards grid, floating compare bar when 2–3 items are selected, and collapsible `Descartados pelo filtro (N)` list with short discard reasons.

- [ ] **Step 1: Write failing tests in `src/__tests__/RadarAndDrawer.test.tsx`**
  - Verifies `RadarView` renders approved cards, expands `Descartados pelo filtro (1)` showing the discard reason, and enables the `"Comparar com IA (2)"` floating bar when 2 cards are selected.
  - Verifies `DetailDrawer` triggers `buildAiPrompt` + `copyToClipboard` on `"Aprofundar com IA"` click and calls `saveAiVerdict` when the user pastes and saves a verdict.

- [ ] **Step 2: Run Vitest to verify failure**
  Run: `npm.cmd --prefix d:\Antigravity\crivo run test`
  Expected: FAIL.

- [ ] **Step 3: Implement `MaterialCard.tsx`, `DetailDrawer.tsx`, and `RadarView.tsx`**
  Ensure decode animation respects `prefers-reduced-motion` and never blocks interaction.

- [ ] **Step 4: Run Vitest to verify pass**
  Run: `npm.cmd --prefix d:\Antigravity\crivo run test`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git add src/components/MaterialCard.tsx src/components/DetailDrawer.tsx src/components/RadarView.tsx src/__tests__/RadarAndDrawer.test.tsx && git commit -m "feat: add Radar view, TUI material cards, detail drawer, and AI bridge UI"`

---

### Task 8: Estante View, Global Shortcuts & Full Verification

**Files:**
- Create: `d:\Antigravity\crivo\src\components\EstanteView.tsx`
- Modify: `d:\Antigravity\crivo\src\App.tsx`
- Create: `d:\Antigravity\crivo\src\__tests__\EstanteAndApp.test.tsx`

**Interfaces:**
- Consumes: `Sidebar`, `RadarView`, `DetailDrawer`, `AsciiBar`, `src/lib/tauri.ts`.
- Produces:
  - `EstanteView`: collection sidebar/pills with ASCII completion progress bars (`[████░░░░] 2/4`), status filters (`[TODOS] [PARA ESTUDAR] [ESTUDANDO] [CONCLUIDO]`), instant local search input, and saved material cards opening `DetailDrawer`.
  - `App.tsx`: root shell with global keyboard shortcuts (`/` focuses search input when not typing in an input, `1` switches to Radar, `2` switches to Estante, `Esc` closes `DetailDrawer`).

- [ ] **Step 1: Write failing tests in `src/__tests__/EstanteAndApp.test.tsx`**
  - Verifies `EstanteView` filters items by status and collection and displays ASCII progress per collection.
  - Verifies `App` switches between Radar and Estante on `1`/`2` keypresses and closes the drawer on `Esc`.

- [ ] **Step 2: Run Vitest to verify failure**
  Run: `npm.cmd --prefix d:\Antigravity\crivo run test`
  Expected: FAIL.

- [ ] **Step 3: Implement `EstanteView.tsx` and wire `App.tsx`**
  Connect all live Tauri IPC calls, shelf reload after save/verdict/delete, and keyboard shortcut listener.

- [ ] **Step 4: Run full verification suite (Rust + Frontend + Production Build)**
  - `cargo test --manifest-path d:\Antigravity\crivo\src-tauri\Cargo.toml` -> PASS
  - `npm.cmd --prefix d:\Antigravity\crivo run test` -> PASS
  - `npm.cmd --prefix d:\Antigravity\crivo run build` -> PASS (clean TypeScript + Vite bundle)
  - `cargo check --manifest-path d:\Antigravity\crivo\src-tauri\Cargo.toml` -> PASS (0 errors)

- [ ] **Step 5: Commit**
  `git add src/components/EstanteView.tsx src/App.tsx src/__tests__/EstanteAndApp.test.tsx && git commit -m "feat: add Estante library view, keyboard shortcuts, and complete v1 app"`
