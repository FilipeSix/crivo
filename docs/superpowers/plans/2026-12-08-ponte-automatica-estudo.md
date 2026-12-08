# Ponte Automática de Estudo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the study automation loop in Crivo with optional direct AI analysis (Ollama local, Gemini, OpenAI-compatible) in `DetailDrawer`, 1-click Obsidian/Markdown export from `EstanteView`, and deterministic + optional AI-enhanced study trails (`Montar trilha`), configured via a lightweight `Configurações` modal in the Sidebar.

**Architecture:** Rust persists `app_settings` in SQLite with per-provider, origin-scoped API keys (masked over IPC), runs direct LLM calls on a dedicated 60s-timeout `reqwest::Client` (`ai_client.rs`), builds deterministic 3-stage study trails with a compact multi-item AI outline prompt (`trail.rs`), and writes idempotent YAML-frontmatter Markdown/Obsidian notes (`exporter.rs`). React exposes a clean `Configurações` modal from the Sidebar footer, adds analysis modes + `Analisar agora` to `DetailDrawer` (preserving `Copiar prompt`), and adds `Montar trilha` + `Exportar Markdown` to `EstanteView`.

**Tech Stack:** Rust + Tauri 2 (`reqwest`, `serde_json`, `rusqlite`, `url`, `chrono`, `tauri-plugin-opener`), React 19 + TypeScript + Tailwind CSS v4 + `lucide-react`, Vitest + Testing Library, `cargo test`.

**Spec:** [2026-12-08-ponte-automatica-estudo-design.md](file:///d:/Antigravity/crivo/docs/superpowers/specs/2026-12-08-ponte-automatica-estudo-design.md)

## Global Constraints

- Zero new dependencies in `src-tauri/Cargo.toml` or `package.json`.
- API keys are stored per provider (`gemini`, `openaiCompatible`) alongside their saved `scheme://host:port` origin, never returned in plaintext to the frontend (`hasApiKey` + `apiKeyMask` only), never placed in URL query strings (Gemini uses `x-goog-api-key` header), and never reused across different providers or host origins.
- Dedicated `ai_client: reqwest::Client` with `60s` timeout in `AppState` (scraping `client` remains `12s`).
- `analyze_with_ai` with `autoSaveVerdict = true` updates `ai_verdict` ONLY for cards already present in `shelf_items` (never inserts unsaved Radar/Compare items automatically).
- `export_shelf_markdown` sanitizes collection folder names and file slugs (`<slug>-<hash6>.md`) against Windows reserved characters and `..` traversal; `open_export_folder` verifies the target path stays inside the configured `exportDir`.
- All 35 existing Vitest tests and 54 existing Rust tests must remain green; Windows PowerShell uses `npm.cmd`, and Cargo uses `--target-dir d:\Antigravity\crivo\.superpowers\cargo-target`.

## Review Focus

- **API key origin-isolation anti-leak:** Saving a Gemini API key for `https://generativelanguage.googleapis.com` and then testing/calling `openaiCompatible` or a different host `https://other.example.com` without typing a new key must NEVER reuse the saved key — pinned in Task 1.
- **Unsaved card analysis does not pollute Estante:** `attach_ai_verdict_if_saved` on unsaved Radar/Compare cards inserts 0 rows into `shelf_items`, while updating `ai_verdict` (preserving `collection`) for already-saved cards — pinned in Task 1.
- **Hostile titles & collection names in Markdown/Obsidian export:** Titles with `:`, `"`, newlines and collections like `../evil:name*` must produce valid quoted YAML frontmatter and stay strictly inside `target_dir` — pinned in Task 3.
- **Path-traversal guard on `open_export_folder`:** Requests pointing outside `exportDir` (e.g. `C:\Windows\System32` or `../..`) must be rejected with a clear error — pinned in Task 4.
- **Backward compatibility of `build_ai_prompt` and existing UI flows:** Existing copy-prompt flow in `DetailDrawer` (`RadarAndDrawer.test.tsx`) and Estante filters (`EstanteAndApp.test.tsx`) stay 100% unbroken — pinned in Task 6.

---

## File Structure

- Modify: `src-tauri/src/models.rs` — Phase 3 enums and serde structs.
- Modify: `src-tauri/src/db.rs` — `app_settings` table, per-provider settings CRUD with origin-scoped key resolution & masking, and `attach_ai_verdict_if_saved`.
- Modify: `src-tauri/src/ai_bridge.rs` — Add `build_prompt_with_mode` (`Verdict` / `Summary` / `StudyPlan`).
- Create: `src-tauri/src/ai_client.rs` — URL validation, Ollama/Gemini/OpenAI-compatible HTTP execution, JSON response parsers, and connection tester.
- Create: `src-tauri/src/trail.rs` — Duration parser, 3-stage deterministic trail builder, and compact <=20-step AI trail prompt builder.
- Create: `src-tauri/src/exporter.rs` — Safe slug/path sanitization, YAML escaping, stable URL hash6, and Obsidian/Markdown folder + index exporter.
- Modify: `src-tauri/src/commands.rs` & `src-tauri/src/lib.rs` — `AppState.ai_client` + `default_export_dir`, 7 new + 1 extended Tauri commands registered in `lib.rs`.
- Modify: `src/types/crivo.ts` & `src/lib/tauri.ts` — Phase 3 TypeScript types and IPC wrappers.
- Create: `src/components/SettingsModal.tsx` — Lightweight Obsidian & Champagne Gold settings modal (AI provider + connection test + Obsidian/Markdown export config).
- Modify: `src/components/Sidebar.tsx` — Discreet `Configurações` footer button with active AI provider indicator.
- Modify: `src/components/DetailDrawer.tsx` — Analysis mode selector (`Veredito`, `Resumo`, `Roteiro`) + `Analisar agora` button alongside `Copiar prompt`.
- Modify: `src/components/EstanteView.tsx` — `Montar trilha` (3-stage inline trail panel + optional AI enrichment) and `Exportar Markdown` + `Abrir pasta`.
- Modify: `src/App.tsx` — Wire `settings`, `SettingsModal`, direct AI analysis, study trail, and Markdown export + folder opener.
- Create: `src/__tests__/StudyBridge.test.tsx` — Frontend unit & integration tests for SettingsModal, DetailDrawer direct AI, EstanteView trail & export, and App wiring.

---

### Task 1: Rust Settings Models, Per-Provider Secret Storage & `attach_ai_verdict_if_saved`

**Files:**
- Modify: `src-tauri/src/models.rs:345-455`
- Modify: `src-tauri/src/db.rs:50-125,290-335,880-1220`

**Interfaces:**
- Consumes: `MaterialCard`, `MaterialFormat`, `ShelfStatus`, `canonical_url`.
- Produces:
  - `src-tauri/src/models.rs`: `AiProvider`, `ExportStyle`, `AiAnalysisMode`, `AppSettingsView`, `SaveAppSettingsRequest`, `AiConnectionTestResult`, `AiAnalysisResult`, `TrailStage`, `StudyTrailStep`, `StudyTrail`, `ExportMarkdownResult`.
  - `src-tauri/src/db.rs`:
    - `pub fn origin_of_url(raw: &str) -> Option<String>`
    - `pub fn mask_api_key(key: &str) -> Option<String>`
    - `get_app_settings(&self, default_export_dir: &Path) -> Result<AppSettingsView, DbError>`
    - `save_app_settings(&self, req: &SaveAppSettingsRequest, default_export_dir: &Path) -> Result<AppSettingsView, DbError>`
    - `resolve_ai_api_key(&self, provider: AiProvider, base_url: &str) -> Result<Option<String>, DbError>`
    - `attach_ai_verdict_if_saved(&self, cards: &[MaterialCard], verdict: &str) -> Result<usize, DbError>`

- [ ] **Step 1: Write failing Rust tests in `models.rs` and `db.rs`**

Add camelCase serde test in `models.rs` for `AppSettingsView`, `SaveAppSettingsRequest`, `StudyTrail`, `ExportMarkdownResult`.
Add stub methods (`todo!()`) and 2 RED tests in `db.rs`:
1. `test_app_settings_per_provider_key_isolation_and_origin_guard`: saves Gemini key `"AIzaSyTestSecretKey9876"` for `https://generativelanguage.googleapis.com`, asserts `has_api_key == true` and `api_key_mask` does NOT contain the full key; switches to `Ollama` and back to `Gemini` preserving the key; asserts `resolve_ai_api_key(AiProvider::Gemini, "https://generativelanguage.googleapis.com")` returns `Some(...)`, while `resolve_ai_api_key(AiProvider::OpenaiCompatible, "https://api.openai.com/v1")` returns `None` and `resolve_ai_api_key(AiProvider::Gemini, "https://evil.example.com")` returns `None` (anti-leak origin guard!). Also verifies `clear_api_key: true` deletes the key.
2. `test_attach_ai_verdict_if_saved_updates_saved_without_inserting_unsaved`: saves `c1` under `"Rust"`, leaves `c2` unsaved; calls `attach_ai_verdict_if_saved(&[c1, c2], "Resumo")`; asserts return count is `1`, `list_shelf` still has only `1` item (`c1`), `c1.collection == "Rust"`, and `c1.ai_verdict == Some("Resumo")`.

- [ ] **Step 2: Run tests to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib -- test_app_settings test_attach_ai_verdict_if_saved`
Expected: FAIL (`not yet implemented`).

- [ ] **Step 3: Implement Phase 3 models in `models.rs` and settings/verdict DB methods in `db.rs`**

- Add the 11 Phase 3 types with `#[serde(rename_all = "camelCase")]` and `as_str`/`from_db`/`default_base_url`/`default_model` helpers on `AiProvider`.
- Add `app_settings` table in `db.rs::init_schema()`.
- Implement `get_app_settings`, `save_app_settings`, `resolve_ai_api_key` (comparing `origin_of_url` against saved `ai_api_key_<provider>_origin`), `mask_api_key`, and `attach_ai_verdict_if_saved`.

- [ ] **Step 4: Run Rust test suite**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib`
Expected: PASS (all existing + new tests green, zero warnings).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src-tauri/src/models.rs src-tauri/src/db.rs
git commit -m "feat(study-bridge): add Phase 3 models, origin-scoped app_settings, and update-only verdict attach"
```

---

### Task 2: Rust Multi-Mode Prompts & Direct AI HTTP Client (`ai_bridge.rs`, `ai_client.rs`, `lib.rs`)

**Files:**
- Modify: `src-tauri/src/ai_bridge.rs:1-165`
- Create: `src-tauri/src/ai_client.rs`
- Modify: `src-tauri/src/lib.rs:1-12`

**Interfaces:**
- Consumes: `AiProvider`, `AiAnalysisMode`, `AiPromptBundle`, `AiConnectionTestResult`, `MaterialCard`.
- Produces:
  - `src-tauri/src/ai_bridge.rs`: `pub fn build_prompt_with_mode(goal: &str, cards: &[MaterialCard], mode: AiAnalysisMode) -> AiPromptBundle`
  - `src-tauri/src/ai_client.rs`:
    - `pub fn validate_ai_base_url(raw: &str) -> Result<Url, String>`
    - `pub fn parse_ollama_response(body: &str) -> Result<String, String>`
    - `pub fn parse_gemini_response(body: &str) -> Result<String, String>`
    - `pub fn parse_openai_response(body: &str) -> Result<String, String>`
    - `pub async fn run_completion(client: &reqwest::Client, provider: AiProvider, base_url: &str, model: &str, api_key: Option<&str>, prompt: &str) -> Result<String, String>`
    - `pub async fn test_connection(client: &reqwest::Client, provider: AiProvider, base_url: &str, model: &str, api_key: Option<&str>) -> AiConnectionTestResult`

- [ ] **Step 1: Write failing Rust tests in `ai_bridge.rs` and `ai_client.rs`**

Export `pub mod ai_client;` in `lib.rs`.
Add test in `ai_bridge.rs` asserting `build_prompt_with_mode` generates distinct structured PT-BR instructions for `Verdict`, `Summary` (mentions resumo/perguntas de revisão), and `StudyPlan` (mentions roteiro/ordem de estudo) while keeping `char_count <= 12_500`.
Create `src-tauri/src/ai_client.rs` with stubs (`todo!()`) and unit tests:
1. `validate_ai_base_url_allows_http_localhost_and_rejects_file_scheme`: accepts `http://localhost:11434` and `https://api.openai.com/v1`, rejects `file:///etc/passwd` and `javascript:alert(1)`.
2. `parses_ollama_gemini_and_openai_json_payloads`: parses realistic JSON payloads for all 3 providers and returns clear errors on empty/malformed responses.

- [ ] **Step 2: Run tests to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib -- ai_client::tests test_prompt_modes`
Expected: FAIL (`not yet implemented`).

- [ ] **Step 3: Implement `build_prompt_with_mode` and `ai_client.rs`**

- Implement `build_prompt_with_mode` in `ai_bridge.rs` and make `build_prompt` delegate to `build_prompt_with_mode(goal, cards, AiAnalysisMode::Verdict)`.
- Implement `ai_client.rs` using `reqwest` (Gemini key strictly in `x-goog-api-key` header; OpenAI-compatible `Bearer` omitted if key is empty/None; Ollama `/api/chat` with `stream: false`, and `test_connection` checking `/api/tags` model list for Ollama).

- [ ] **Step 4: Run Rust test suite**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib`
Expected: PASS (zero warnings).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src-tauri/src/ai_bridge.rs src-tauri/src/ai_client.rs src-tauri/src/lib.rs
git commit -m "feat(study-bridge): add multi-mode AI prompts and Ollama/Gemini/OpenAI HTTP client"
```

---

### Task 3: Rust Deterministic Auto-Trail & Obsidian/Markdown Exporter (`trail.rs`, `exporter.rs`, `lib.rs`)

**Files:**
- Create: `src-tauri/src/trail.rs`
- Create: `src-tauri/src/exporter.rs`
- Modify: `src-tauri/src/lib.rs:1-14`

**Interfaces:**
- Consumes: `ShelfItem`, `ShelfStatus`, `MaterialFormat`, `ExportStyle`, `ExportMarkdownResult`, `StudyTrail`, `StudyTrailStep`, `TrailStage`, `canonical_url`.
- Produces:
  - `src-tauri/src/trail.rs`:
    - `pub fn parse_estimated_minutes(label: &str) -> Option<u32>`
    - `pub fn build_deterministic_trail(items: &[ShelfItem], collection_label: &str) -> StudyTrail`
    - `pub fn build_trail_ai_prompt(trail: &StudyTrail) -> String`
  - `src-tauri/src/exporter.rs`:
    - `pub fn sanitize_path_segment(raw: &str, fallback: &str, max_len: usize) -> String`
    - `pub fn escape_yaml_string(raw: &str) -> String`
    - `pub fn export_shelf_to_markdown(items: &[ShelfItem], target_dir: &Path, collection_filter: Option<&str>, style: ExportStyle) -> Result<ExportMarkdownResult, String>`

- [ ] **Step 1: Write failing Rust tests in `trail.rs` and `exporter.rs`**

Export `pub mod exporter;` and `pub mod trail;` in `lib.rs`.
Create `trail.rs` with stubs + unit tests:
1. `parses_minutes_hours_and_pages_labels` (`"15 min"` → `Some(15)`, `"1h 20m"` → `Some(80)`, `"~30 págs"` → `Some(60)`).
2. `orders_fundamentals_before_deepening_and_practice_and_builds_compact_prompt`: 4 items (advanced PDF, intro short guide, long course, intermediate video) → ordered intro guide first (`Fundamentals`), video/course second (`Deepening`), PDF last (`Practice`); `build_trail_ai_prompt` handles up to 20 steps cleanly under 6,000 chars.
Create `exporter.rs` with stubs + unit tests:
1. `sanitizes_windows_chars_and_traversal_and_escapes_yaml`: `"../evil:name*?"` never produces `..` or separators; `escape_yaml_string` safely quotes colons, quotes, and newlines.
2. `exports_obsidian_and_markdown_idempotently_inside_temp_dir`: exports 2 items (with hostile title containing `:` and `"` + notes + AI verdict) into `std::env::temp_dir()`, verifies `_Índice.md` has `[[slug|Title]]` in Obsidian mode and `[Title](./slug.md)` in Markdown mode, verifies re-export produces exact same filenames (idempotent), and cleans up temp dir.

- [ ] **Step 2: Run tests to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib -- trail::tests exporter::tests`
Expected: FAIL (`not yet implemented`).

- [ ] **Step 3: Implement `trail.rs` and `exporter.rs`**

- Implement deterministic stage classification, duration parsing, rationale generation, and <=20-step compact AI trail prompt in `trail.rs`.
- Implement FNV-1a 6-char hex hash of `canonical_url`, Windows-safe slug/segment sanitization, YAML frontmatter writer, and single-collection / full-shelf Obsidian + Markdown exporter in `exporter.rs`.

- [ ] **Step 4: Run Rust test suite**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib`
Expected: PASS (zero warnings).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src-tauri/src/trail.rs src-tauri/src/exporter.rs src-tauri/src/lib.rs
git commit -m "feat(study-bridge): add deterministic study trail builder and Obsidian/Markdown exporter"
```

---

### Task 4: Rust Tauri Commands & `AppState` Wiring (`commands.rs`, `lib.rs`)

**Files:**
- Modify: `src-tauri/src/commands.rs:1-45,350-405,860-1100`
- Modify: `src-tauri/src/lib.rs:20-68`

**Interfaces:**
- Consumes: Tasks 1–3 (`db.rs`, `ai_bridge.rs`, `ai_client.rs`, `trail.rs`, `exporter.rs`), `tauri_plugin_opener::OpenerExt`.
- Produces:
  - `AppState.ai_client: reqwest::Client` (60s timeout) + `AppState.default_export_dir: PathBuf`
  - Registered Tauri commands: `get_app_settings`, `save_app_settings`, `test_ai_connection`, `build_ai_prompt` (accepting `mode: Option<AiAnalysisMode>`), `analyze_with_ai`, `build_study_trail`, `export_shelf_markdown`, `open_export_folder`.
  - Pure testable helper `validate_export_open_target(configured_root: &Path, requested: Option<&str>) -> Result<PathBuf, String>`.

- [ ] **Step 1: Write failing Rust test in `commands.rs`**

Add stub `validate_export_open_target` (`todo!()`) and unit test `export_open_target_rejects_paths_outside_configured_export_dir`: creates a temp export root + child subfolder, asserts `None` and child subfolder pass, while `C:\Windows\System32` and `<root>/../../secret` return `Err`.

- [ ] **Step 2: Run test to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib -- export_open_target_rejects`
Expected: FAIL (`not yet implemented`).

- [ ] **Step 3: Implement commands in `commands.rs` and register in `lib.rs`**

- Add `ai_client` (60s timeout) and `default_export_dir` to `AppState` in `commands.rs` and initialize in `lib.rs`.
- Implement `validate_export_open_target` using `std::fs::canonicalize` checking `target.starts_with(&canon_root)`.
- Implement `get_app_settings`, `save_app_settings`, `test_ai_connection` (resolving saved key via `db.resolve_ai_api_key` only when user didn't provide an inline key and `clear_api_key` is false), `build_ai_prompt(..., mode: Option<AiAnalysisMode>)`, `analyze_with_ai` (using `attach_ai_verdict_if_saved` when `auto_save_verdict == true`), `build_study_trail` (gracefully returning `ai_warning: Some(...)` if `use_ai == true` fails or provider is `None`), `export_shelf_markdown`, and `open_export_folder`.
- Register all new commands in `lib.rs`.

- [ ] **Step 4: Run full Rust test suite**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib`
Expected: PASS (all Rust tests green, zero warnings).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src-tauri/src/commands.rs src-tauri/src/lib.rs
git commit -m "feat(study-bridge): add settings, direct AI, study trail, and Markdown export Tauri commands"
```

---

### Task 5: Frontend Types, IPC Wrappers, `SettingsModal` & `Sidebar` Footer Button

**Files:**
- Modify: `src/types/crivo.ts:150-210`
- Modify: `src/lib/tauri.ts:1-200`
- Create: `src/components/SettingsModal.tsx`
- Modify: `src/components/Sidebar.tsx:1-60,280-360`
- Create: `src/__tests__/StudyBridge.test.tsx`

**Interfaces:**
- Consumes: Task 4 Tauri commands.
- Produces:
  - `src/types/crivo.ts`: `AiProvider`, `ExportStyle`, `AiAnalysisMode`, `AppSettingsView`, `SaveAppSettingsRequest`, `AiConnectionTestResult`, `AiAnalysisResult`, `TrailStage`, `StudyTrailStep`, `StudyTrail`, `ExportMarkdownResult`.
  - `src/lib/tauri.ts`: `getAppSettings`, `saveAppSettings`, `testAiConnection`, `buildAiPrompt(goal, cards, mode?)`, `analyzeWithAi`, `buildStudyTrail`, `exportShelfMarkdown`, `openExportFolder`.
  - `src/components/SettingsModal.tsx`: `export function SettingsModal(...)`.
  - `src/components/Sidebar.tsx`: optional props `aiProvider?: AiProvider`, `onOpenSettings?: () => void`.

- [ ] **Step 1: Write failing Vitest tests in `src/__tests__/StudyBridge.test.tsx`**

Test cases:
1. `Sidebar` renders `Configurações` footer button with active AI provider label (`IA: Ollama` / `IA: copiar prompt`) and calls `onOpenSettings`.
2. `SettingsModal` lets user switch providers (`Ollama local` auto-fills `http://localhost:11434` & `llama3.2`; `Gemini` shows masked key indicator when `hasApiKey` is true), clicks `Testar conexão` displaying connection status/latency, switches export style to `Markdown padrão`, and submits `SaveAppSettingsRequest` on `Salvar`.

- [ ] **Step 2: Run Vitest to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test -- src/__tests__/StudyBridge.test.tsx`
Expected: FAIL (`SettingsModal` does not exist).

- [ ] **Step 3: Implement types, IPC wrappers, `SettingsModal.tsx`, and `Sidebar.tsx` button**

- Add Phase 3 TS types to `src/types/crivo.ts` and IPC wrappers to `src/lib/tauri.ts` (making `mode` optional in `buildAiPrompt` for full backward compatibility).
- Create `src/components/SettingsModal.tsx` in Obsidian & Champagne Gold `unslop` styling with `Esc` close, provider selector (`Desativado`, `Ollama local`, `Gemini`, `OpenAI compatível`), masked key status + `Limpar chave`, `Testar conexão`, `exportDir` input, and Obsidian/Markdown style toggle.
- Add discreet `Configurações` button to `Sidebar.tsx` footer when `onOpenSettings` is provided.

- [ ] **Step 4: Run full Vitest suite**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test`
Expected: PASS (all existing 35 + new Task 5 tests green).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src/types/crivo.ts src/lib/tauri.ts src/components/SettingsModal.tsx src/components/Sidebar.tsx src/__tests__/StudyBridge.test.tsx
git commit -m "feat(study-bridge): add Phase 3 TS types, IPC wrappers, SettingsModal, and Sidebar trigger"
```

---

### Task 6: `DetailDrawer` Direct AI, `EstanteView` Trail & Export, `App.tsx` Wiring & Final Verification

**Files:**
- Modify: `src/components/DetailDrawer.tsx:1-476`
- Modify: `src/components/EstanteView.tsx:1-220`
- Modify: `src/App.tsx:1-600`
- Modify: `src/__tests__/StudyBridge.test.tsx`

**Interfaces:**
- Consumes: `SettingsModal` & IPC wrappers from Task 5.
- Produces: Complete end-to-end Phase 3 **Ponte Automática de Estudo** flow.

- [ ] **Step 1: Add failing tests to `src/__tests__/StudyBridge.test.tsx`**

Test cases:
1. `DetailDrawer`: shows mode selector (`Veredito`, `Resumo`, `Roteiro`); when `aiProvider !== "none"`, clicking `Analisar agora` calls `onAnalyzeWithAi(goal, targetCards, mode)` and populates the verdict textarea (showing `"Salvo automaticamente na Estante"` when `savedToShelf: true`, or keeping unsaved hint when `savedToShelf: false`); when `aiProvider === "none"`, shows `Configurar IA direta` link alongside `Copiar prompt`.
2. `EstanteView`: renders `Montar trilha` and `Exportar Markdown` buttons when `items.length > 0`; clicking `Montar trilha` calls `onBuildStudyTrail(selectedCollection, false)` and renders the 3-stage steps + `Enriquecer roteiro com IA` (displaying `aiWarning` if present); clicking `Exportar Markdown` calls `onExportMarkdown(selectedCollection)` and displays the export banner + `Abrir pasta` button.
3. `App` integration smoke test: opens `Configurações` from Sidebar, saves Ollama settings, triggers direct AI analysis in `DetailDrawer`, and runs `Exportar Markdown` from `EstanteView`.

- [ ] **Step 2: Run Vitest to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test -- src/__tests__/StudyBridge.test.tsx`
Expected: FAIL (new `DetailDrawer` / `EstanteView` buttons not implemented yet).

- [ ] **Step 3: Implement `DetailDrawer`, `EstanteView`, and `App.tsx` wiring**

- Update `DetailDrawer.tsx`: add optional props `aiProvider?: AiProvider`, `onAnalyzeWithAi?: (goal: string, cards: MaterialCard[], mode: AiAnalysisMode) => Promise<AiAnalysisResult>`, `onOpenSettings?: () => void`; add mode selector (`Veredito`, `Resumo`, `Roteiro`) passing `mode` to both `onCopyAiPrompt` and `onAnalyzeWithAi`, keeping all existing accessible labels/buttons intact so `RadarAndDrawer.test.tsx` stays 100% green.
- Update `EstanteView.tsx`: add optional props `aiConfigured?: boolean`, `studyTrail?: StudyTrail | null`, `loadingTrail?: boolean`, `exportResult?: ExportMarkdownResult | null`, `exporting?: boolean`, `onBuildStudyTrail?: (collection: string | null, useAi: boolean) => Promise<void> | void`, `onClearStudyTrail?: () => void`, `onExportMarkdown?: (collection: string | null) => Promise<void> | void`, `onOpenExportFolder?: (path: string) => Promise<void> | void`; render `Montar trilha` + `Exportar Markdown` in header, collapsible inline Study Trail panel, and export confirmation bar with `Abrir pasta`.
- Wire `appSettings`, `settingsOpen`, `studyTrail`, `loadingTrail`, `exportResult`, `exporting`, and handlers in `App.tsx` (`Esc` also closes `SettingsModal`).

- [ ] **Step 4: Run full frontend tests, Rust tests, and production build**

Run:
- `Set-Location d:\Antigravity\crivo; npm.cmd run test` → Expected: ALL Vitest suites PASS.
- `Set-Location d:\Antigravity\crivo; npm.cmd run build` → Expected: `tsc && vite build` exit 0.
- `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib` → Expected: ALL Rust tests PASS, zero warnings.

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src/components/DetailDrawer.tsx src/components/EstanteView.tsx src/App.tsx src/__tests__/StudyBridge.test.tsx
git commit -m "feat(study-bridge): wire direct AI analysis, study trail, Markdown export, and SettingsModal"
```
