# Oficina Parte 1: Dissecador de Repositórios Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a 100% deterministic Rust repository dissector (local directories offline + public GitHub URLs without cloning) surfaced inside a new 5th Sidebar tab `Oficina` (`~/oficina`, shortcut `5`) with Master-Detail reading order, dependency inspector, safe file reveal, and metadata-only optional AI prompts.

**Architecture:** `src-tauri/src/repo_dissector.rs` parses imports/symbols across JS/TS, Rust, Python, Go, and C/C++, builds an internal dependency graph, scores centrality, and orders 6–12 essential files across 4 pedagogical phases (`entry` → `data` → `core` → `feature`). `commands.rs` exposes 4 Tauri commands with strict canonical path containment for `reveal_repo_file`. The frontend adds `OficinaView.tsx`, the 5th `Sidebar` nav item (`5`), and full wiring in `App.tsx`.

**Tech Stack:** Rust (`std::fs`, `regex`, `reqwest`, `tokio`, `serde`, `url`), Tauri v2 (`tauri-plugin-opener` `reveal_item_in_dir`), React 19, TypeScript, Tailwind CSS v4, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-08-dissecador-repositorios-design.md`

## Global Constraints
- Workspace strictly `d:\Antigravity\crivo` on branch `main` (never touch `d:\Antigravity\hero-after`).
- Zero new Cargo or npm dependencies.
- Always run Cargo with `--target-dir d:\Antigravity\crivo\.superpowers\cargo-target` and npm via `npm.cmd`.
- Preserve Obsidian & Champagne Gold `unslop` aesthetic and all existing tests (66 Rust + 50 Vitest).
- `reveal_repo_file` MUST use `reveal_item_in_dir` (never `open_path`) after canonical containment check so local `.js`/`.py` files can never be executed on click.
- `build_repo_ai_prompt` and `explain_repo_with_ai` MUST be strictly metadata-only (never include `previewLines` / raw source code).

## Review Focus
1. **Symlink & path traversal safety in local dissection and `reveal_repo_file`:** Local walker must never follow symlinks; `validate_repo_reveal_target` must reject `../`, absolute paths, directories, and paths outside `last_dissected_root`, and handle Windows `\\?\` and `\\?\UNC\` prefixes cleanly.
2. **UTF-8 safe preview truncation:** Truncating `preview_lines` at 45 lines / 2,200 chars must never slice mid-character on accented Portuguese/Unicode comments or emojis.
3. **GitHub partial-analysis honesty (`isPartialAnalysis` + `Option<usize>` LOC):** Repos with >40 source files must aggregate `modules` from the full Git tree (`fileCount` accurate), set `loc: None` for un-fetched directories (never `0 LOC`), and mark `isPartialAnalysis: true`.
4. **Rust ↔ TypeScript IPC contract parity:** Every camelCase field on `RepoDissection`, `RepoReadingStep`, and `RepoModuleSummary` must match 1:1 between `models.rs`, `crivo.ts`, `OficinaView.tsx`, and test mocks.
5. **Async race guard in `OficinaView`:** Switching target repository while `dissect_repository` or `explain_repo_with_ai` is in-flight must not overwrite the newer result or leak loading state; pressing `5` while typing in an input must be ignored.

---

### Task 1: Serde Models & Local Deterministic Dissector Engine (`models.rs`, `repo_dissector.rs`, `lib.rs`)

**Files:**
- Modify: `src-tauri/src/models.rs:565-755`
- Create: `src-tauri/src/repo_dissector.rs`
- Modify: `src-tauri/src/lib.rs:1-15`

**Interfaces:**
- Consumes: `AiPromptBundle` in `models.rs`.
- Produces:
  - `models.rs`: `RepoSourceKind`, `ReadingPhase`, `RepoModuleSummary`, `RepoReadingStep`, `RepoDissection`.
  - `repo_dissector.rs`:
    - `pub fn is_ignored_dir(name: &str) -> bool`
    - `pub fn detect_language(path: &str) -> Option<&'static str>`
    - `pub fn is_test_path(path: &str) -> bool`
    - `pub fn dissect_local_directory(root: &Path) -> Result<RepoDissection, String>`
    - `pub fn build_repo_ai_prompt(dissection: &RepoDissection) -> AiPromptBundle`

- [ ] **Step 1: Write failing Rust tests in `models.rs` and `repo_dissector.rs`**

Add `pub mod repo_dissector;` to `lib.rs`, add the 5 Serde models + `repo_dissector_models_serialize_camel_case` test in `models.rs`, and create `repo_dissector.rs` with stubs (`todo!()`) and unit tests:
1. `dissects_synthetic_local_project_building_import_graph_and_4_phase_reading_order`: creates a temp multi-file Rust+TS project (`Cargo.toml`, `src/main.rs`, `src/models.rs`, `src/engine.rs`, `src/handler.rs`, `src/__tests__/engine.test.ts`, `node_modules/junk.js`, plus a file with accented UTF-8 comments), runs `dissect_local_directory`, and asserts:
   - `node_modules/junk.js` is ignored; `engine.test.ts` is counted in `test_files_count` and excluded from `reading_order`.
   - `stack` detects `"Rust"`.
   - `src/main.rs` appears in `ReadingPhase::Entry` before `src/models.rs` (`Data`) and `src/engine.rs` (`Core`, with `in_degree >= 2`).
   - `key_symbols` captures `pub fn`/`pub struct` names; `preview_lines` truncates cleanly on UTF-8 boundaries; `is_partial_analysis == false`.
2. `repo_ai_prompt_is_strictly_metadata_only_and_within_budget`: places a unique secret sentinel string inside `preview_lines`, runs `build_repo_ai_prompt`, and asserts the sentinel NEVER appears in `bundle.prompt` and `bundle.char_count < 6_000`.

- [ ] **Step 2: Run tests to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib -- repo_dissector::tests`
Expected: FAIL (`not yet implemented`).

- [ ] **Step 3: Implement local walker, multi-language import/symbol extractor, centrality scorer, and metadata-only AI prompt in `repo_dissector.rs`**

- Implement safe iterative directory walk (skipping symlinks via `file_type().is_symlink()`, ignored dirs, lockfiles, minified files, files >256KB, depth >14, cap 1,500 source files).
- Implement import extractors & path resolution for JS/TS, Rust, Python, Go, C/C++ and public symbol extraction (up to 8 symbols/file).
- Implement 4-phase selection/ordering (`Entry` → `Data` → `Core` → `Feature`, 6–12 items), module aggregation, stack detection from manifests, deterministic Portuguese `why_read`, UTF-8 safe `preview_lines` (45 lines / 2,200 chars), and metadata-only `build_repo_ai_prompt`.

- [ ] **Step 4: Run Rust test suite**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib`
Expected: PASS (zero warnings).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src-tauri/src/models.rs src-tauri/src/repo_dissector.rs src-tauri/src/lib.rs
git commit -m "feat(oficina): add Repo Dissector models and deterministic local code analyzer"
```

---

### Task 2: Public GitHub URL Parser & No-Clone Dissector (`src-tauri/src/repo_dissector.rs`)

**Files:**
- Modify: `src-tauri/src/repo_dissector.rs`

**Interfaces:**
- Consumes: Task 1 core analyzer (`analyze_collected_files`), `reqwest::Client`.
- Produces:
  - `pub struct GithubRepoTarget { pub owner: String, pub repo: String, pub branch: Option<String> }`
  - `pub fn parse_github_repo_target(raw: &str) -> Result<Option<GithubRepoTarget>, String>`
  - `pub fn select_top_github_paths(tree_entries: &[GithubTreeEntry], max_files: usize) -> Vec<String>`
  - `pub async fn dissect_github_repo(client: &reqwest::Client, target: &GithubRepoTarget) -> Result<RepoDissection, String>`

- [ ] **Step 1: Write failing Rust tests in `repo_dissector.rs`**

Test cases:
1. `parses_valid_github_urls_and_rejects_non_github_urls`:
   - `"https://github.com/BurntSushi/ripgrep"` → `Ok(Some(owner="BurntSushi", repo="ripgrep", branch=None))`
   - `"https://github.com/tauri-apps/tauri/tree/dev"` → `Ok(Some(branch=Some("dev")))`
   - `"github.com/rust-lang/rust.git"` → `Ok(Some(repo="rust"))`
   - `"D:\\Projetos\\meu-app"` → `Ok(None)` (local path)
   - `"https://gitlab.com/a/b"` or `"file:///etc/passwd"` → `Err(...)`
2. `github_tree_preselection_prioritizes_manifests_entrypoints_and_sets_partial_analysis`:
   - Feeds 60 synthetic `GithubTreeEntry` entries (manifests + `src/main.rs` + `src/core.rs` + tests + 55 filler modules), verifies `select_top_github_paths(..., 40)` caps at 40, includes manifests & entrypoints, excludes tests/lockfiles, and when analyzed produces `is_partial_analysis == true`, full-tree `modules` `file_count`, and `loc: None` on un-fetched modules.

- [ ] **Step 2: Run tests to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib -- parses_valid_github_urls github_tree_preselection`
Expected: FAIL (`not yet implemented`).

- [ ] **Step 3: Implement GitHub URL parser, tree preselector, and `dissect_github_repo` in `repo_dissector.rs`**

- Implement `parse_github_repo_target`, `select_top_github_paths`, and `dissect_github_repo` (2 REST API calls + concurrent `raw.githubusercontent.com` downloads capped at 40 files with `Semaphore::new(6)` and 10s per-file timeout, clear PT-BR errors on 404 / 403 / 429, setting `source_url` to `https://github.com/{owner}/{repo}/blob/{branch}/{path}`).

- [ ] **Step 4: Run Rust test suite**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib`
Expected: PASS (zero warnings).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src-tauri/src/repo_dissector.rs
git commit -m "feat(oficina): add no-clone GitHub repository dissector and partial-tree module stats"
```

---

### Task 3: Tauri Commands, Safe `reveal_repo_file`, and `AppState` (`commands.rs`, `lib.rs`)

**Files:**
- Modify: `src-tauri/src/commands.rs`
- Modify: `src-tauri/src/lib.rs`

**Interfaces:**
- Consumes: Tasks 1–2 (`repo_dissector.rs`), `ai_client::run_completion`, `tauri_plugin_opener::OpenerExt::reveal_item_in_dir`.
- Produces:
  - `AppState.last_dissected_root: std::sync::Mutex<Option<PathBuf>>`
  - `pub fn validate_repo_reveal_target(root: &Path, relative_path: &str) -> Result<PathBuf, String>`
  - Registered Tauri commands: `dissect_repository`, `reveal_repo_file`, `build_repo_ai_prompt`, `explain_repo_with_ai`.

- [ ] **Step 1: Write failing Rust test in `commands.rs`**

Add stub `validate_repo_reveal_target` (`todo!()`) and test `repo_reveal_target_allows_child_file_and_rejects_traversal_absolute_and_dir`: creates a temp repo root with `src/main.rs`, asserts `"src/main.rs"` passes, while `"../secret.txt"`, `"C:\\Windows\\System32\\cmd.exe"`, `""`, and `"src"` (directory) all return `Err`.

- [ ] **Step 2: Run test to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib -- repo_reveal_target_allows`
Expected: FAIL (`not yet implemented`).

- [ ] **Step 3: Implement `validate_repo_reveal_target` and the 4 commands in `commands.rs`, and register in `lib.rs`**

- Add `last_dissected_root: std::sync::Mutex<Option<PathBuf>>` to `AppState` in `commands.rs` and `lib.rs`.
- Implement `validate_repo_reveal_target` rejecting empty, absolute, `..`, non-file, or escaping paths after `canonicalize`.
- Implement `dissect_repository` (routes GitHub URL vs local dir, updates `last_dissected_root`), `reveal_repo_file` (strips `\\?\UNC\` / `\\?\`, calls `app.opener().reveal_item_in_dir`), `build_repo_ai_prompt`, and `explain_repo_with_ai` (metadata-only prompt via `ai_client::run_completion`).
- Register all 4 commands in `lib.rs`.

- [ ] **Step 4: Run full Rust test suite**

Run: `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib`
Expected: PASS (all Rust tests green, zero warnings).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src-tauri/src/commands.rs src-tauri/src/lib.rs
git commit -m "feat(oficina): add Repo Dissector Tauri commands and safe reveal_repo_file guard"
```

---

### Task 4: Frontend Types, IPC, 5th `Sidebar` Tab & `OficinaView` (`crivo.ts`, `tauri.ts`, `Sidebar.tsx`, `OficinaView.tsx`)

**Files:**
- Modify: `src/types/crivo.ts`
- Modify: `src/lib/tauri.ts`
- Modify: `src/components/Sidebar.tsx`
- Create: `src/components/OficinaView.tsx`
- Create: `src/__tests__/RepoDissector.test.tsx`

**Interfaces:**
- Consumes: Task 3 Tauri commands.
- Produces:
  - `src/types/crivo.ts`: `RepoSourceKind`, `ReadingPhase`, `RepoModuleSummary`, `RepoReadingStep`, `RepoDissection`.
  - `src/lib/tauri.ts`: `dissectRepository`, `revealRepoFile`, `buildRepoAiPrompt`, `explainRepoWithAi`.
  - `src/components/Sidebar.tsx`: `ActiveView = "radar" | "estante" | "vigias" | "guia" | "oficina"` (5th item `Oficina`, keycap `5`, `navRailY = 160`).
  - `src/components/OficinaView.tsx`: `export function OficinaView(...)`.

- [ ] **Step 1: Write failing Vitest tests in `src/__tests__/RepoDissector.test.tsx`**

Test cases:
1. `Sidebar` renders 5th `Oficina` button with keycap `5`, positions rail at `translateY(160px)` when active, and calls `onSelectView("oficina")`.
2. `OficinaView` submits local/GitHub target to `onDissect`, renders summary (`isPartialAnalysis` badge when partial), module chips (omitting LOC when `loc === null`), Master-Detail reading order with `j`/`k` navigation, clickable `Importado por` / `Importa` jump links, `Mostrar na pasta` (local) vs `Abrir no GitHub` (remote), `Copiar caminho`, `Copiar mapa p/ IA`, and `Explicar arquitetura com IA` (with async race guard when switching targets).

- [ ] **Step 2: Run Vitest to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test -- src/__tests__/RepoDissector.test.tsx`
Expected: FAIL (`OficinaView` does not exist).

- [ ] **Step 3: Implement types, IPC wrappers, `Sidebar.tsx` 5th tab, and `OficinaView.tsx`**

- Add exact camelCase TS types to `src/types/crivo.ts` and 4 IPC wrappers to `src/lib/tauri.ts`.
- Add `Oficina` (`Wrench`, `<kbd className="keycap">5</kbd>`, `navRailY = 160`) to `Sidebar.tsx`.
- Build `OficinaView.tsx` with sub-tabs (`Dissecador de Código` + `Raio-X de Pastas & PDFs · Parte 2`), input bar + example chips, Obsidian & Champagne Gold Master-Detail layout, keyboard `j`/`k` navigation, request-ID async race guards, and inline AI architecture explanation card.

- [ ] **Step 4: Run full Vitest suite**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test`
Expected: PASS (all 50 existing + new Task 4 tests green).

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src/types/crivo.ts src/lib/tauri.ts src/components/Sidebar.tsx src/components/OficinaView.tsx src/__tests__/RepoDissector.test.tsx
git commit -m "feat(oficina): add Repo Dissector TS types, IPC wrappers, Sidebar Oficina tab, and OficinaView"
```

---

### Task 5: `App.tsx` & `GuiaView.tsx` Wiring + Full Verification

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/components/GuiaView.tsx`
- Modify: `src/__tests__/RepoDissector.test.tsx`

**Interfaces:**
- Consumes: `OficinaView` and IPC wrappers from Task 4.
- Produces: End-to-end `~/oficina` (`5`) Repo Dissector wired into `App` and documented in `GuiaView`.

- [ ] **Step 1: Add failing `App` integration test to `src/__tests__/RepoDissector.test.tsx`**

Test case:
1. Pressing `5` switches to `~/oficina` (ignored while typing in an input); submitting a local path invokes `dissect_repository`, displays the reading order, clicking `Mostrar na pasta` invokes `reveal_repo_file`, and clicking `Copiar mapa p/ IA` invokes `build_repo_ai_prompt`.

- [ ] **Step 2: Run Vitest to verify RED failure**

Run: `Set-Location d:\Antigravity\crivo; npm.cmd run test -- src/__tests__/RepoDissector.test.tsx`
Expected: FAIL (`5` shortcut and `OficinaView` not wired in `App.tsx`).

- [ ] **Step 3: Wire `OficinaView`, shortcut `5`, and handlers in `App.tsx`, and update shortcuts in `GuiaView.tsx`**

- Add `5` → `switchView("oficina")` in `App.tsx`, wire `dissectRepository`, `revealRepoFile`, `buildRepoAiPrompt`, `explainRepoWithAi`, and `copyToClipboard` handlers, and render `OficinaView` for `renderedView === "oficina"`.
- Update `GuiaView.tsx` shortcut cheat sheet to include `5` (`Oficina`).

- [ ] **Step 4: Run full verification (Rust tests + Vitest + Production Build)**

Run:
- `Set-Location d:\Antigravity\crivo\src-tauri; cargo test --target-dir d:\Antigravity\crivo\.superpowers\cargo-target --lib` → Expected: ALL Rust tests PASS, zero warnings.
- `Set-Location d:\Antigravity\crivo; npm.cmd run test` → Expected: ALL Vitest suites PASS.
- `Set-Location d:\Antigravity\crivo; npm.cmd run build` → Expected: `tsc && vite build` exit 0.

- [ ] **Step 5: Commit**

```powershell
Set-Location d:\Antigravity\crivo
git add src/App.tsx src/components/GuiaView.tsx src/__tests__/RepoDissector.test.tsx
git commit -m "feat(oficina): wire Oficina tab, shortcut 5, and Repo Dissector handlers in App"
```
