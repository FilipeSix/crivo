# Radares Vigias Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add local persistent topic monitors (**Radares Vigias**) with a dedicated `~/vigias` tab (`3`), 1-click `Vigiar tema` from `~/radar`, SQLite seen-URL memory and findings inbox, silent overdue startup checks, and optional auto-save to Estante collections.

**Architecture:** Extract `execute_search_core` from `search_materials` in Rust so watches reuse the exact search + scoring pipeline silently (without emitting to `crivo://telemetry`). SQLite stores `radar_watches`, `watch_seen_urls`, and `watch_findings` with `PRAGMA foreign_keys = ON`, serialized by a `tokio::sync::Mutex<()>` in `AppState`. The React UI adds a 3rd Sidebar tab (`Vigias`, shortcut `3`), a `Vigiar tema` button on normal Radar results, and `VigiasView` with watch management and a Master-Detail unread findings inbox.

**Tech Stack:** Rust + Tauri 2 (`tokio`, `rusqlite`, `chrono`, `serde`, `uuid`), React 19 + TypeScript + Tailwind CSS v4 + `lucide-react`, Vitest + Testing Library, `cargo test`.

**Spec:** [2026-12-08-radares-vigias-design.md](file:///d:/Antigravity/crivo/docs/superpowers/specs/2026-12-08-radares-vigias-design.md)

## Global Constraints

- Zero new dependencies in `src-tauri/Cargo.toml` or `package.json`.
- Additive SQLite schema via `CREATE TABLE IF NOT EXISTS` and `PRAGMA foreign_keys = ON;`, preserving existing `shelf_items` data.
- Watch background runs MUST NOT emit to `crivo://telemetry` or trigger the Harpy space-time rift; a `watch_lock: tokio::sync::Mutex<()>` in `AppState` serializes watch runs; automatic startup runs at most `5` overdue watches (`enabled = 1`, `interval_hours > 0`, `last_checked_at IS NULL` or elapsed >= `interval_hours`).
- Offline/all-sources-failed watch runs set `last_error` and MUST NOT advance `last_checked_at`.
- Existing search criteria (`query`, `mustHave`, `formats`, `language`, `level`) are immutable when editing an existing watch; editable fields are `label`, `minScore`, `intervalHours`, `autoSaveCollection`, `clearAutoSave`, `enabled`.
- Auto-saved findings still appear in `watch_findings` with `status = "new"` (preserving user collection on `shelf_items` via `save_materials_batch`), while manually saving a finding from `VigiasView` marks it `status = "saved"`.
- Automatic startup `runDueWatches(false)` is disabled when `import.meta.env.MODE === "test"`.
- All 28 existing Vitest tests and 48 existing Rust tests must remain green; Windows PowerShell uses `npm.cmd`, and isolated Cargo target dir `d:\Antigravity\crivo\.superpowers\cargo-target` avoids build-dir lock contention.

## Review Focus

- **Foreign-key cascade on watch deletion:** Deleting a watch must cascade-delete its rows in `watch_seen_urls` and `watch_findings` (`PRAGMA foreign_keys = ON` verified on real SQLite connection) — pinned in Task 1.
- **Offline/all-adapters-failed run preserves `last_checked_at`:** When all sources warn/fail and produce 0 results, `run_watch` records `last_error` and leaves `last_checked_at` unchanged so the watch retries next time online; a later successful run clears `last_error` and advances `last_checked_at` — pinned in Task 2.
- **Cross-table canonical deduplication:** A finding whose URL matches either `watch_seen_urls` or `shelf_items` (including trailing `/` and `#fragment` variants) must never be inserted as a new finding — pinned in Task 1 and Task 2.
- **`Vigiar tema` seeding & visibility:** Shown only on normal Radar topic searches (hidden for direct URL inspection and batch triage); seeds `seedUrls` with current approved+discarded URLs and sets `markCheckedNow: true` — pinned in Task 3.
- **Test-mode startup isolation & shortcut guard:** `runDueWatches(false)` does not fire in `MODE === "test"`, and pressing `3` inside inputs/textareas does not switch tabs — pinned in Task 5.

---

## File Structure

- Modify: `src-tauri/src/models.rs` — Add `FindingStatus`, `RadarWatch`, `WatchFinding`, `CreateWatchRequest`, `UpdateWatchRequest`, `WatchRunResult`.
- Modify: `src-tauri/src/db.rs` — Enable `PRAGMA foreign_keys = ON`, add watch tables & indexes, and implement watch/finding DB methods.
- Modify: `src-tauri/src/commands.rs` — Extract `execute_search_core`, add `watch_lock` to `AppState`, add testable watch execution helper and 9 watch Tauri commands.
- Modify: `src-tauri/src/lib.rs` — Initialize `watch_lock` in `AppState` and register the 9 watch commands.
- Modify: `src/types/crivo.ts` — Add matching TypeScript watch/finding types.
- Modify: `src/lib/tauri.ts` — Add IPC wrappers for all 9 watch commands.
- Modify: `src/components/Sidebar.tsx` — Add 3rd tab `Vigias` (`3`), unread badge, and `watchScanning` indicator.
- Modify: `src/components/RadarView.tsx` — Add `Vigiar tema` / `✓ Vigiado` button on normal topic search results.
- Create: `src/components/VigiasView.tsx` — Watch creation/edit panels, watch filter strip, and Master-Detail findings inbox.
- Modify: `src/App.tsx` — Wire watch state, startup overdue sweep, shortcut `3`, `VigiasView`, and `DetailDrawer` integration.
- Create: `src/__tests__/RadaresVigias.test.tsx` — Frontend unit & integration tests covering Sidebar, RadarView `Vigiar tema`, VigiasView, and App wiring.

---

### Task 1: Rust Watch Models & SQLite Persistence (`models.rs`, `db.rs`)

**Files:**
- Modify: `src-tauri/src/models.rs:220-345`
- Modify: `src-tauri/src/db.rs:1-80,350-515`

**Interfaces:**
- Consumes: `MaterialFormat`, `LanguageFilter`, `DifficultyLevel`, `MaterialCard`, `canonical_url`, `Database::save_materials_batch`.
- Produces:
  - `src-tauri/src/models.rs`: `FindingStatus`, `RadarWatch`, `WatchFinding`, `CreateWatchRequest`, `UpdateWatchRequest`, `WatchRunResult`.
  - `src-tauri/src/db.rs`:
    - `create_watch(&self, req: &CreateWatchRequest) -> Result<RadarWatch, DbError>`
    - `list_watches(&self) -> Result<Vec<RadarWatch>, DbError>`
    - `get_watch(&self, id: &str) -> Result<RadarWatch, DbError>`
    - `update_watch(&self, id: &str, req: &UpdateWatchRequest) -> Result<RadarWatch, DbError>`
    - `delete_watch(&self, id: &str) -> Result<(), DbError>`
    - `list_due_watches(&self, force_all: bool, max_due: usize) -> Result<Vec<RadarWatch>, DbError>`
    - `list_watch_seen_urls(&self, watch_id: &str) -> Result<HashSet<String>, DbError>`
    - `record_watch_run_success(&self, watch_id: &str, all_approved_urls: &[String], new_cards: &[MaterialCard], auto_save_collection: Option<&str>) -> Result<(usize, usize, String), DbError>` (returns `(inserted_findings, auto_saved_count, checked_at)`)
    - `record_watch_run_error(&self, watch_id: &str, error_message: &str) -> Result<(), DbError>`
    - `list_watch_findings(&self, watch_id: Option<&str>, include_dismissed: bool) -> Result<Vec<WatchFinding>, DbError>`
    - `update_finding_status(&self, id: &str, status: FindingStatus) -> Result<WatchFinding, DbError>`
    - `mark_all_findings_seen(&self, watch_id: Option<&str>) -> Result<usize, DbError>`

- [ ] **Step 1: Write failing Rust tests in `models.rs` and `db.rs`**

Add camelCase serialization test for `CreateWatchRequest`, `UpdateWatchRequest`, `RadarWatch`, `WatchFinding`, `WatchRunResult` in `models.rs`.
Add stub watch methods (`todo!()`) and 3 RED unit tests in `db.rs`:
1. `test_watch_crud_seed_urls_and_cascade_delete`: creates watch with `seed_urls` and `mark_checked_now = true`, verifies `total_seen_count == 2` and `last_checked_at.is_some()`, records a finding, updates `min_score`/`interval_hours`/`enabled`/`auto_save_collection`, then calls `delete_watch` and asserts `watch_seen_urls` and `watch_findings` have 0 rows for that `watch_id` (proving `PRAGMA foreign_keys = ON`).
2. `test_list_due_watches_respects_enabled_manual_interval_and_cap`: creates 7 watches (1 disabled, 1 manual `interval_hours = 0`, 1 recently checked, 6 overdue/null), verifies `list_due_watches(false, 5)` returns at most 5 overdue enabled watches, and `list_due_watches(true, 50)` returns all enabled watches including manual/recently-checked.
3. `test_record_watch_run_success_and_error_behavior`: verifies `record_watch_run_error` sets `last_error` without modifying `last_checked_at`; then `record_watch_run_success` clears `last_error`, advances `last_checked_at`, deduplicates against `watch_seen_urls` and `shelf_items` (canonical trailing slash / `#fragment`), auto-saves new cards preserving an existing item's collection, and keeps findings at `status = New` until `update_finding_status` / `mark_all_findings_seen`.

- [ ] **Step 2: Run tests to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib -- test_watch_crud test_list_due_watches test_record_watch_run`
Expected: FAIL (`not yet implemented`).

- [ ] **Step 3: Implement watch models in `models.rs` and SQLite schema + methods in `db.rs`**

- Add the 6 serde structs/enums to `models.rs` (with `FindingStatus::as_str`/`from_db`, `LanguageFilter::as_str`/`from_db`, `DifficultyLevel::as_str`/`from_db`).
- In `db.rs::init_schema`, run `PRAGMA foreign_keys = ON;` and create `radar_watches`, `watch_seen_urls`, `watch_findings`, and their indexes.
- Implement all 12 watch methods cleanly using `rusqlite::Transaction` where multi-table writes happen (`create_watch`, `record_watch_run_success`). In `list_watch_findings`, join `radar_watches` to populate `watch_label` and check `shelf_items` (or `watch.auto_save_collection` when present in `shelf_items`) to populate `auto_saved_collection`.

- [ ] **Step 4: Run Rust test suite**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib`
Expected: PASS (all 48 existing + new watch/model tests green, zero warnings).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src-tauri/src/models.rs src-tauri/src/db.rs
git commit -m "feat(vigias): add watch models and SQLite persistence with cascade and dedup"
```

---

### Task 2: Rust Shared Search Core & Watch Tauri Commands (`commands.rs`, `lib.rs`)

**Files:**
- Modify: `src-tauri/src/commands.rs:1-300,700-900`
- Modify: `src-tauri/src/lib.rs:25-52`

**Interfaces:**
- Consumes: Task 1 `db.rs` watch methods + `models.rs` watch types.
- Produces:
  - `AppState.watch_lock: tokio::sync::Mutex<()>`
  - Internal `execute_search_core(&reqwest::Client, &SearchRequest, emit) -> Result<SearchResponse, String>`
  - Internal testable `run_watch_with_runner<F, Fut>(db, watch_id, search_fn) -> Result<WatchRunResult, String>`
  - Registered Tauri commands: `list_watches`, `create_watch`, `update_watch`, `delete_watch`, `list_watch_findings`, `update_finding_status`, `mark_all_findings_seen`, `run_watch`, `run_due_watches`.

- [ ] **Step 1: Write failing Rust tests in `commands.rs`**

Add stub `run_watch_with_runner` (`todo!()`) and 2 RED tests in `commands.rs`:
1. `watch_runner_filters_by_min_score_dedups_seen_and_shelf_and_auto_saves`: seeds DB with 1 item already on `shelf_items` (`collection = "Rust"`), creates a watch (`min_score = 75`, `auto_save_collection = Some("Novidades")`, `seed_urls = ["https://example.com/seen"]`), runs mock search returning 4 cards (1 already seen, 1 already on shelf with `#sec` fragment, 1 below `75`, 1 genuinely new scoring `88`) → asserts `new_findings_count == 1`, `auto_saved_count == 1`, `last_error == None`, `last_checked_at.is_some()`, shelf item `"Rust"` untouched, and new finding saved in `"Novidades"` with finding `status == New`.
2. `watch_runner_records_error_without_advancing_last_checked_at_on_total_failure`: creates watch with `last_checked_at = None`, runs mock search that emits adapter `Warn`s and returns 0 approved / 0 discarded → asserts `result.error.is_some()`, `watch.last_error.is_some()`, and `watch.last_checked_at.is_none()`. Then runs a successful mock search → asserts `watch.last_error.is_none()` and `watch.last_checked_at.is_some()`.

- [ ] **Step 2: Run tests to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib -- watch_runner_`
Expected: FAIL (`not yet implemented`).

- [ ] **Step 3: Implement `execute_search_core`, `run_watch_with_runner`, and the 9 Tauri commands**

- Add `pub watch_lock: tokio::sync::Mutex<()>` to `AppState` in `commands.rs` and initialize it in `lib.rs`.
- Refactor `search_materials` to call `execute_search_core(&state.client, &request, move |ev| emit_telemetry(&app_clone, ev)).await` (identical telemetry and output).
- Implement `run_watch_with_runner`: collects `TelemetryStatus::Warn` messages from adapter failures (ignoring non-adapter `"bilingual"` fallback warnings), detects total failure (`approved.is_empty() && discarded.is_empty() && !adapter_errors.is_empty()`), calls `db.record_watch_run_error` on total failure without advancing `last_checked_at`, otherwise filters `approved` by `score >= watch.min_score` and not in `watch_seen_urls ∪ shelf_canonical_urls`, and calls `db.record_watch_run_success`.
- Implement all 9 Tauri commands (`run_watch` and `run_due_watches` acquire `state.watch_lock.lock().await`; `run_due_watches` caps `force_all == false` to `5` due watches) and register them in `lib.rs`.

- [ ] **Step 4: Run full Rust test suite**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib`
Expected: PASS (all Rust tests green, zero warnings).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src-tauri/src/commands.rs src-tauri/src/lib.rs
git commit -m "feat(vigias): extract search core and add watch Tauri commands"
```

---

### Task 3: Frontend Watch Types, IPC Wrappers, Sidebar `Vigias` Tab & Radar `Vigiar tema`

**Files:**
- Modify: `src/types/crivo.ts:100-140`
- Modify: `src/lib/tauri.ts:1-140`
- Modify: `src/components/Sidebar.tsx:1-200`
- Modify: `src/components/RadarView.tsx:35-140,460-560`
- Create: `src/__tests__/RadaresVigias.test.tsx`

**Interfaces:**
- Consumes: Task 2 Tauri watch commands.
- Produces:
  - `src/types/crivo.ts`: `FindingStatus`, `RadarWatch`, `WatchFinding`, `CreateWatchRequest`, `UpdateWatchRequest`, `WatchRunResult`.
  - `src/lib/tauri.ts`: `listWatches`, `createWatch`, `updateWatch`, `deleteWatch`, `listWatchFindings`, `updateFindingStatus`, `markAllFindingsSeen`, `runWatch`, `runDueWatches`.
  - `src/components/Sidebar.tsx`: `ActiveView = "radar" | "estante" | "vigias"`, optional props `watchUnreadCount?: number`, `watchScanning?: boolean`.
  - `src/components/RadarView.tsx`: optional props `lastSearchRequest?: SearchRequest | null`, `existingWatches?: RadarWatch[]`, `onCreateWatchFromSearch?: (req: SearchRequest, seedUrls: string[]) => Promise<void> | void`.

- [ ] **Step 1: Write failing Vitest tests in `src/__tests__/RadaresVigias.test.tsx`**

Test cases:
1. `Sidebar` renders 3rd tab `Vigias` with shortcut `3`, displays `watchUnreadCount` badge when > 0, and triggers `onSelectView("vigias")`.
2. `RadarView` renders `Vigiar tema` button on normal topic search results, passes `lastSearchRequest` + all approved & discarded URLs as `seedUrls` to `onCreateWatchFromSearch`, shows `Vigiado` disabled when a matching watch already exists, and hides `Vigiar tema` when `batchMeta` is set or when `response.query` is a direct URL (`https://...`).

- [ ] **Step 2: Run Vitest to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test -- src/__tests__/RadaresVigias.test.tsx`
Expected: FAIL (`Vigias` tab and `Vigiar tema` button not found).

- [ ] **Step 3: Implement types, IPC wrappers, Sidebar 3rd tab, and RadarView `Vigiar tema`**

- Add watch TypeScript types to `src/types/crivo.ts` and the 9 IPC wrappers to `src/lib/tauri.ts`.
- Update `Sidebar.tsx`: add `"vigias"` to `ActiveView`, compute `navRailY = activeView === "radar" ? 0 : activeView === "estante" ? 40 : 80`, add `Vigias` nav button with `Radio` icon (`16px`, `strokeWidth={1.5}`), unread count / scanning braille indicator, `<kbd className="keycap">3</kbd>`, and update footer shortcut hint to `1–3`.
- Update `RadarView.tsx`: add `Vigiar tema` button in the `~/resultados` header strip when `lastSearchRequest && !batchMeta && !isDirectUrl(response.query) && onCreateWatchFromSearch`; detect match against `existingWatches` (case-insensitive trimmed `query` + `mustHave` + `language` + `level`); pass `[...approved.map(c => c.url), ...response.discarded.map(d => d.url)]` as `seedUrls`.

- [ ] **Step 4: Run Vitest suite**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test`
Expected: PASS (all 28 existing + new Task 3 tests green).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src/types/crivo.ts src/lib/tauri.ts src/components/Sidebar.tsx src/components/RadarView.tsx src/__tests__/RadaresVigias.test.tsx
git commit -m "feat(vigias): add watch TS types, IPC wrappers, Sidebar tab, and Radar Vigiar tema"
```

---

### Task 4: `VigiasView` Component — Watch Manager & Master-Detail Inbox

**Files:**
- Create: `src/components/VigiasView.tsx`
- Modify: `src/__tests__/RadaresVigias.test.tsx`

**Interfaces:**
- Consumes: Watch types from `src/types/crivo.ts`, `canonicalizeUrl` from `src/lib/batchUrls.ts`, `AsciiBar`, `ScoreRing`, `BoxFrame`.
- Produces: `export function VigiasView(props: VigiasViewProps)` with props: `watches`, `findings`, `collections`, `savedUrls`, `scanning`, `runningWatchId`, `drawerOpen`, `onCreateWatch`, `onUpdateWatch`, `onDeleteWatch`, `onRunWatch`, `onRunAllWatches`, `onSaveFindingToShelf`, `onDismissFinding`, `onMarkAllSeen`, `onOpenFindingDetail`, `onOpenExternal`.

- [ ] **Step 1: Add failing `VigiasView` tests to `src/__tests__/RadaresVigias.test.tsx`**

Test cases:
1. Renders empty state when 0 watches exist; clicking `+ Novo vigia` opens creation form, submitting calls `onCreateWatch` with `markCheckedNow: false`, `seedUrls: []`, selected `minScore` (`75`), `intervalHours` (`24`), and optional `autoSaveCollection`.
2. Renders watch chips (`Todos`, individual watches) + Master-Detail findings inbox; selecting a watch filters findings; clicking `Editar` opens edit form showing read-only criteria and calls `onUpdateWatch` on save; clicking `Salvar na Estante` calls `onSaveFindingToShelf(finding, collection)`; clicking `Dispensar` calls `onDismissFinding(finding.id)`; clicking `Marcar todos como vistos` calls `onMarkAllSeen(activeWatchId)`.

- [ ] **Step 2: Run Vitest to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test -- src/__tests__/RadaresVigias.test.tsx`
Expected: FAIL (`VigiasView` does not exist).

- [ ] **Step 3: Implement `src/components/VigiasView.tsx`**

Build `VigiasView` following Crivo's Obsidian & Champagne Gold `unslop` aesthetic:
- Header (`~/vigias`, `Radares Vigias`, `+ Novo vigia` secondary button, `Verificar todos` primary off-white button).
- Collapsible `+ Novo vigia` form (tema, `--foco`, formatos, idioma, nível, corte `60`/`75`/`85`, frequência `Diário (24h)` / `Semanal (7d)` / `Manual`, auto-salvar opcional em coleção with `<datalist>`).
- Watch strip with `Todos (N)` + each watch chip (showing label, interval tag, `≥ minScore`, `newFindingsCount`, paused badge, error tooltip if `lastError`). When a specific watch is selected, show compact watch management bar (`Verificar agora`, `Editar`, `Pausar`/`Retomar`, `Excluir`) and inline `Editar` panel (read-only search criteria pills + editable `label`, `minScore`, `intervalHours`, `autoSaveCollection`).
- Master-Detail findings inbox (`lg:grid-cols-[minmax(0,1fr)_380px]`) with smooth gliding selection rail, keyboard navigation (`j`/`k`/`↑`/`↓`/`x`/`s`/`Enter`), `Auto-salvo` / `✓ Estante` indicator, collection picker + `Salvar na Estante`, `Raio-X`, `Abrir`, `Dispensar`, and `Marcar todos como vistos`.

- [ ] **Step 4: Run Vitest suite**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test`
Expected: PASS (all tests green).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src/components/VigiasView.tsx src/__tests__/RadaresVigias.test.tsx
git commit -m "feat(vigias): implement VigiasView watch manager and Master-Detail findings inbox"
```

---

### Task 5: `App.tsx` Wiring (Startup Overdue Sweep, Shortcut `3`, Drawer) & Final Verification

**Files:**
- Modify: `src/App.tsx:1-390`
- Modify: `src/__tests__/RadaresVigias.test.tsx`

**Interfaces:**
- Consumes: `VigiasView` (Task 4), `Sidebar` + `RadarView` watch props (Task 3), `tauri.ts` watch wrappers (Task 3).
- Produces: Complete end-to-end **Radares Vigias** workflow inside `App`.

- [ ] **Step 1: Add failing `App` integration tests to `src/__tests__/RadaresVigias.test.tsx`**

Test cases:
1. Pressing `3` switches to `~/vigias` (and does NOT switch when focus is inside an `<input>`), shows unread findings badge on Sidebar, and `runDueWatches` is NOT called automatically in `MODE === "test"`.
2. Creating a watch via `+ Novo vigia` in `App` calls `createWatch` AND immediately calls `runWatch(created.id)`; saving a finding from `VigiasView` calls `saveToShelf` + `updateFindingStatus(id, "saved")` and updates the shelf.

- [ ] **Step 2: Run Vitest to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test -- src/__tests__/RadaresVigias.test.tsx`
Expected: FAIL (`VigiasView` not wired in `App` yet).

- [ ] **Step 3: Wire `App.tsx`**

- Track `watches`, `watchFindings`, `watchScanning`, `runningWatchId`, `lastSearchRequest`.
- Add `refreshWatches()` loading `listWatches()` and `listWatchFindings(null, false)` alongside `refreshShelf()` on mount.
- Add startup overdue check effect: skipped when `MODE === "test"`; after `1500ms` calls `runDueWatches(false)`, refreshes watches/findings/shelf, and shows toast if total new findings > 0.
- Add global shortcut `3` (`else if (e.key === "3") switchView("vigias")`).
- Implement `handleCreateWatchFromSearch` (`markCheckedNow: true`, `minScore: 75`, `intervalHours: 24`), `handleCreateWatch` (calls `createWatch`, then immediately calls `handleRunWatch(created.id)`), `handleUpdateWatch`, `handleDeleteWatch`, `handleRunWatch`, `handleRunAllWatches` (`runDueWatches(true)`), `handleSaveFindingToShelf`, `handleDismissFinding`, `handleMarkAllFindingsSeen`.
- Render `VigiasView` when `renderedView === "vigias"` and pass `watchUnreadCount` + `watchScanning` to `Sidebar`, and `lastSearchRequest` + `existingWatches` + `onCreateWatchFromSearch` to `RadarView`.

- [ ] **Step 4: Run full frontend tests, Rust tests, and production build**

Run:
- `Set-Location d:\Antigravity\crivo; npm.cmd run test` → Expected: ALL Vitest suites PASS.
- `Set-Location d:\Antigravity\crivo; npm.cmd run build` → Expected: `tsc && vite build` exit 0.
- `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib` → Expected: ALL Rust tests PASS, zero warnings.

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src/App.tsx src/__tests__/RadaresVigias.test.tsx
git commit -m "feat(vigias): wire startup overdue sweep, shortcut 3, and end-to-end Vigias flow"
```
