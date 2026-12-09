use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use futures::future::join_all;
use regex::Regex;
use tokio::sync::Semaphore;
use url::Url;

use crate::models::{
    AiPromptBundle, ReadingPhase, RepoDissection, RepoModuleSummary, RepoReadingStep,
    RepoSourceKind,
};

const GITHUB_USER_AGENT: &str = "crivo-study-radar/0.1";
const GITHUB_FETCH_CONCURRENCY: usize = 6;

const MAX_SCANNED_FILES: usize = 1_500;
const MAX_FILE_BYTES: u64 = 256 * 1024;
const MAX_WALK_DEPTH: usize = 14;
const MAX_READING_STEPS: usize = 12;
const MAX_PREVIEW_LINES: usize = 45;
const MAX_PREVIEW_CHARS: usize = 2_200;
const MAX_AI_PROMPT_CHARS: usize = 5_800;
pub const MAX_GITHUB_FETCH_FILES: usize = 40;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GithubRepoTarget {
    pub owner: String,
    pub repo: String,
    pub branch: Option<String>,
}

#[derive(Debug, Clone)]
pub struct GithubTreeEntry {
    pub path: String,
    pub size: u64,
}

#[derive(Debug, Clone)]
pub(crate) struct TreeFileMeta {
    pub path: String,
    pub language: &'static str,
    pub is_test: bool,
}

#[derive(Debug, Clone)]
pub(crate) struct CollectedFile {
    pub path: String,
    pub language: &'static str,
    pub is_test: bool,
    pub content: String,
    pub source_url: Option<String>,
}

pub fn is_ignored_dir(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        ".git"
            | "node_modules"
            | "target"
            | "dist"
            | "build"
            | ".next"
            | ".nuxt"
            | ".vite"
            | ".superpowers"
            | "vendor"
            | "venv"
            | ".venv"
            | "__pycache__"
            | "coverage"
            | ".cache"
            | "out"
            | "bin"
            | "obj"
            | ".idea"
            | ".vscode"
            | "gen"
            | ".turbo"
            | ".svelte-kit"
            | ".parcel-cache"
    )
}

pub fn is_ignored_source_file(path: &str) -> bool {
    let low = path.to_ascii_lowercase();
    let base = low.rsplit('/').next().unwrap_or(&low);
    base.ends_with(".min.js")
        || base.ends_with(".min.css")
        || base.ends_with(".bundle.js")
        || base.ends_with(".d.ts")
        || matches!(
            base,
            "package-lock.json" | "cargo.lock" | "yarn.lock" | "pnpm-lock.yaml"
        )
}

pub fn detect_language(path: &str) -> Option<&'static str> {
    if is_ignored_source_file(path) {
        return None;
    }
    let ext = Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())?;
    match ext.as_str() {
        "rs" => Some("Rust"),
        "ts" | "tsx" => Some("TypeScript"),
        "js" | "jsx" | "mjs" | "cjs" => Some("JavaScript"),
        "py" => Some("Python"),
        "go" => Some("Go"),
        "java" => Some("Java"),
        "kt" | "kts" => Some("Kotlin"),
        "cs" => Some("C#"),
        "cpp" | "cc" | "cxx" | "hpp" => Some("C++"),
        "c" | "h" => Some("C"),
        "rb" => Some("Ruby"),
        "php" => Some("PHP"),
        "swift" => Some("Swift"),
        _ => None,
    }
}

pub fn is_test_path(path: &str) -> bool {
    let low = path.to_ascii_lowercase();
    let padded = format!("/{}/", low.trim_matches('/'));
    let base = low.rsplit('/').next().unwrap_or(&low);
    padded.contains("/__tests__/")
        || padded.contains("/tests/")
        || padded.contains("/test/")
        || padded.contains("/spec/")
        || base.contains(".test.")
        || base.contains(".spec.")
        || base.ends_with("_test.go")
        || base.ends_with("_test.rs")
        || base.ends_with("_test.py")
        || base.starts_with("test_")
}

pub(crate) fn is_manifest_path(path: &str) -> bool {
    let low = path.to_ascii_lowercase();
    let depth = low.matches('/').count();
    if depth > 1 {
        return false;
    }
    let base = low.rsplit('/').next().unwrap_or(&low);
    matches!(
        base,
        "package.json" | "cargo.toml" | "pyproject.toml" | "go.mod" | "readme.md"
    )
}

fn count_loc(content: &str) -> usize {
    content
        .lines()
        .map(str::trim)
        .filter(|line| {
            !line.is_empty()
                && !line.starts_with("//")
                && !line.starts_with('#')
                && !line.starts_with("/*")
                && !line.starts_with('*')
        })
        .count()
}

fn make_preview_lines(content: &str) -> String {
    let mut lines: Vec<&str> = Vec::with_capacity(MAX_PREVIEW_LINES);
    for line in content.lines().take(MAX_PREVIEW_LINES) {
        lines.push(line);
    }
    let joined = lines.join("\n");
    if joined.chars().count() <= MAX_PREVIEW_CHARS {
        return joined;
    }
    let mut truncated: String = joined.chars().take(MAX_PREVIEW_CHARS).collect();
    truncated.push_str("\n// ...");
    truncated
}

fn extract_symbols(lang: &str, content: &str) -> Vec<String> {
    static RUST_RE: OnceLock<Regex> = OnceLock::new();
    static JS_RE: OnceLock<Regex> = OnceLock::new();
    static PY_RE: OnceLock<Regex> = OnceLock::new();
    static GO_RE: OnceLock<Regex> = OnceLock::new();
    static GENERIC_RE: OnceLock<Regex> = OnceLock::new();

    let mut out = Vec::new();
    let mut seen = HashSet::new();

    match lang {
        "Rust" => {
            let re = RUST_RE.get_or_init(|| {
                Regex::new(r"(?m)^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(fn|struct|enum|trait)\s+([A-Za-z_][A-Za-z0-9_]*)")
                    .expect("valid rust symbol regex")
            });
            for cap in re.captures_iter(content) {
                let kind = &cap[1];
                let name = &cap[2];
                if name == "new" || name == "default" || name == "fmt" {
                    continue;
                }
                let sym = format!("{} {}", kind, name);
                if seen.insert(sym.clone()) {
                    out.push(sym);
                    if out.len() >= 8 {
                        break;
                    }
                }
            }
        }
        "TypeScript" | "JavaScript" => {
            let re = JS_RE.get_or_init(|| {
                Regex::new(r"(?m)^\s*export\s+(?:default\s+)?(?:async\s+)?(function|class|const|interface|type|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)")
                    .expect("valid js symbol regex")
            });
            for cap in re.captures_iter(content) {
                let sym = format!("{} {}", &cap[1], &cap[2]);
                if seen.insert(sym.clone()) {
                    out.push(sym);
                    if out.len() >= 8 {
                        break;
                    }
                }
            }
        }
        "Python" => {
            let re = PY_RE.get_or_init(|| {
                Regex::new(r"(?m)^(?:async\s+)?(def|class)\s+([A-Za-z_][A-Za-z0-9_]*)")
                    .expect("valid python symbol regex")
            });
            for cap in re.captures_iter(content) {
                let name = &cap[2];
                if name.starts_with("__") && name != "__init__" {
                    continue;
                }
                let sym = format!("{} {}", &cap[1], name);
                if seen.insert(sym.clone()) {
                    out.push(sym);
                    if out.len() >= 8 {
                        break;
                    }
                }
            }
        }
        "Go" => {
            let re = GO_RE.get_or_init(|| {
                Regex::new(r"(?m)^(func|type)\s+(?:\([^)]*\)\s*)?([A-Za-z_][A-Za-z0-9_]*)")
                    .expect("valid go symbol regex")
            });
            for cap in re.captures_iter(content) {
                let sym = format!("{} {}", &cap[1], &cap[2]);
                if seen.insert(sym.clone()) {
                    out.push(sym);
                    if out.len() >= 8 {
                        break;
                    }
                }
            }
        }
        _ => {
            let re = GENERIC_RE.get_or_init(|| {
                Regex::new(r"(?m)^\s*(?:public\s+|export\s+)?(class|interface|struct|fn|function)\s+([A-Za-z_][A-Za-z0-9_]*)")
                    .expect("valid generic symbol regex")
            });
            for cap in re.captures_iter(content) {
                let sym = format!("{} {}", &cap[1], &cap[2]);
                if seen.insert(sym.clone()) {
                    out.push(sym);
                    if out.len() >= 8 {
                        break;
                    }
                }
            }
        }
    }

    out
}

fn normalize_posix_join(base_dir: &str, rel: &str) -> String {
    let mut parts: Vec<&str> = if base_dir.is_empty() {
        Vec::new()
    } else {
        base_dir.split('/').filter(|s| !s.is_empty()).collect()
    };
    for seg in rel.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            other => parts.push(other),
        }
    }
    parts.join("/")
}

fn find_with_extensions(base: &str, exts: &[&str], all_paths: &HashSet<String>) -> Option<String> {
    if all_paths.contains(base) {
        return Some(base.to_string());
    }
    for ext in exts {
        let cand = format!("{}{}", base, ext);
        if all_paths.contains(&cand) {
            return Some(cand);
        }
    }
    None
}

fn resolve_imports(
    from_path: &str,
    lang: &str,
    content: &str,
    go_module: Option<&str>,
    all_paths: &HashSet<String>,
) -> Vec<String> {
    static JS_IMPORT_RE: OnceLock<Regex> = OnceLock::new();
    static JS_REQ_RE: OnceLock<Regex> = OnceLock::new();
    static RUST_MOD_RE: OnceLock<Regex> = OnceLock::new();
    static RUST_USE_RE: OnceLock<Regex> = OnceLock::new();
    static PY_FROM_RE: OnceLock<Regex> = OnceLock::new();
    static GO_IMP_RE: OnceLock<Regex> = OnceLock::new();
    static C_INC_RE: OnceLock<Regex> = OnceLock::new();

    let parent_dir = from_path
        .rsplit_once('/')
        .map(|(d, _)| d)
        .unwrap_or("");
    let mut resolved = Vec::new();
    let mut seen = HashSet::new();
    let mut push_match = |candidate: String| {
        if candidate != from_path && seen.insert(candidate.clone()) {
            resolved.push(candidate);
        }
    };

    match lang {
        "TypeScript" | "JavaScript" => {
            let re1 = JS_IMPORT_RE.get_or_init(|| {
                Regex::new(r#"(?m)(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]"#)
                    .expect("valid js import regex")
            });
            let re2 = JS_REQ_RE.get_or_init(|| {
                Regex::new(r#"(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)"#)
                    .expect("valid js require regex")
            });
            let js_exts = [
                ".ts",
                ".tsx",
                ".js",
                ".jsx",
                ".mjs",
                ".cjs",
                "/index.ts",
                "/index.tsx",
                "/index.js",
                "/index.jsx",
            ];
            for spec in re1
                .captures_iter(content)
                .chain(re2.captures_iter(content))
                .filter_map(|c| c.get(1).map(|m| m.as_str()))
            {
                let base = if spec.starts_with("./") || spec.starts_with("../") {
                    normalize_posix_join(parent_dir, spec)
                } else if let Some(rest) = spec.strip_prefix("@/") {
                    format!("src/{}", rest)
                } else {
                    continue;
                };
                if let Some(found) = find_with_extensions(&base, &js_exts, all_paths) {
                    push_match(found);
                }
            }
        }
        "Rust" => {
            // Find the crate's src/ root relative to from_path (e.g. "src-tauri/src" or "src")
            let crate_src_root = if let Some(idx) = from_path.find("/src/") {
                &from_path[..idx + 4]
            } else if from_path.starts_with("src/") {
                "src"
            } else {
                parent_dir
            };

            let mod_re = RUST_MOD_RE.get_or_init(|| {
                Regex::new(r"(?m)^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+([A-Za-z_][A-Za-z0-9_]*)\s*;")
                    .expect("valid rust mod regex")
            });
            for cap in mod_re.captures_iter(content) {
                let m = &cap[1];
                let rel_base = normalize_posix_join(parent_dir, m);
                if let Some(found) = find_with_extensions(&rel_base, &[".rs", "/mod.rs"], all_paths) {
                    push_match(found);
                }
            }

            let use_re = RUST_USE_RE.get_or_init(|| {
                Regex::new(r"(?m)^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+(crate|super)::([A-Za-z0-9_:]+)")
                    .expect("valid rust use regex")
            });
            for cap in use_re.captures_iter(content) {
                let prefix = &cap[1];
                let segments: Vec<&str> = cap[2].split("::").collect();
                if segments.is_empty() {
                    continue;
                }
                let root_dir = if prefix == "crate" {
                    crate_src_root.to_string()
                } else {
                    normalize_posix_join(parent_dir, "..")
                };
                // Try 2 segments first (e.g. crate::sources::web), then 1 segment (crate::db)
                let mut matched = None;
                if segments.len() >= 2 {
                    let two = normalize_posix_join(&root_dir, &format!("{}/{}", segments[0], segments[1]));
                    matched = find_with_extensions(&two, &[".rs", "/mod.rs"], all_paths);
                }
                if matched.is_none() {
                    let one = normalize_posix_join(&root_dir, segments[0]);
                    matched = find_with_extensions(&one, &[".rs", "/mod.rs"], all_paths);
                }
                if let Some(found) = matched {
                    push_match(found);
                }
            }
        }
        "Python" => {
            let re = PY_FROM_RE.get_or_init(|| {
                Regex::new(r"(?m)^\s*(?:from\s+(\.+[A-Za-z0-9_.]*|[A-Za-z_][A-Za-z0-9_.]*)\s+import|import\s+([A-Za-z_][A-Za-z0-9_.]*))")
                    .expect("valid py import regex")
            });
            for cap in re.captures_iter(content) {
                let spec = cap.get(1).or_else(|| cap.get(2)).map(|m| m.as_str()).unwrap_or("");
                if spec.is_empty() {
                    continue;
                }
                let base = if spec.starts_with('.') {
                    let dots = spec.chars().take_while(|c| *c == '.').count();
                    let rest = &spec[dots..];
                    let mut dir = parent_dir.to_string();
                    for _ in 1..dots {
                        dir = normalize_posix_join(&dir, "..");
                    }
                    if rest.is_empty() {
                        dir
                    } else {
                        normalize_posix_join(&dir, &rest.replace('.', "/"))
                    }
                } else {
                    spec.replace('.', "/")
                };
                if let Some(found) = find_with_extensions(&base, &[".py", "/__init__.py"], all_paths) {
                    push_match(found);
                }
            }
        }
        "Go" => {
            if let Some(module_path) = go_module {
                let re = GO_IMP_RE.get_or_init(|| {
                    Regex::new(r#""([^"]+)""#).expect("valid go import regex")
                });
                let prefix = format!("{}/", module_path.trim_end_matches('/'));
                for cap in re.captures_iter(content) {
                    let spec = &cap[1];
                    if let Some(rel_pkg) = spec.strip_prefix(&prefix) {
                        let pkg_prefix = format!("{}/", rel_pkg.trim_matches('/'));
                        if let Some(first_file) = all_paths
                            .iter()
                            .filter(|p| p.starts_with(&pkg_prefix) && p.ends_with(".go") && !is_test_path(p))
                            .min()
                        {
                            push_match(first_file.clone());
                        }
                    }
                }
            }
        }
        "C" | "C++" => {
            let re = C_INC_RE.get_or_init(|| {
                Regex::new(r#"(?m)^\s*#include\s+"([^"]+)""#).expect("valid c include regex")
            });
            for cap in re.captures_iter(content) {
                let cand = normalize_posix_join(parent_dir, &cap[1]);
                if all_paths.contains(&cand) {
                    push_match(cand);
                }
            }
        }
        _ => {}
    }

    resolved
}

fn detect_stack_and_meta(
    manifests: &HashMap<String, String>,
    tree_files: &[TreeFileMeta],
) -> (Vec<String>, Option<String>, Option<String>) {
    let mut stack: Vec<String> = Vec::new();
    let mut push_stack = |tag: &str| {
        if !stack.iter().any(|s| s.eq_ignore_ascii_case(tag)) {
            stack.push(tag.to_string());
        }
    };

    let mut description: Option<String> = None;
    let mut go_module: Option<String> = None;

    // Language frequency from full tree
    let mut lang_counts: HashMap<&'static str, usize> = HashMap::new();
    for f in tree_files {
        *lang_counts.entry(f.language).or_insert(0) += 1;
    }
    let mut langs: Vec<(&'static str, usize)> = lang_counts.into_iter().collect();
    langs.sort_by(|a, b| b.1.cmp(&a.1));
    for (lang, _) in langs.into_iter().take(3) {
        push_stack(lang);
    }

    for (path, content) in manifests {
        let low = path.to_ascii_lowercase();
        let base = low.rsplit('/').next().unwrap_or(&low);
        if base == "package.json" {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(content) {
                if description.is_none() {
                    description = v
                        .get("description")
                        .and_then(|d| d.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(String::from);
                }
                let deps_blob = format!(
                    "{} {}",
                    v.get("dependencies").map(|x| x.to_string()).unwrap_or_default(),
                    v.get("devDependencies").map(|x| x.to_string()).unwrap_or_default()
                )
                .to_ascii_lowercase();
                if deps_blob.contains("@tauri-apps/") {
                    push_stack("Tauri");
                }
                if deps_blob.contains("\"react\"") {
                    push_stack("React");
                }
                if deps_blob.contains("\"next\"") {
                    push_stack("Next.js");
                }
                if deps_blob.contains("\"vue\"") {
                    push_stack("Vue");
                }
                if deps_blob.contains("\"svelte\"") {
                    push_stack("Svelte");
                }
                if deps_blob.contains("\"vite\"") {
                    push_stack("Vite");
                }
                if deps_blob.contains("\"tailwindcss\"") {
                    push_stack("Tailwind CSS");
                }
                if deps_blob.contains("\"express\"") || deps_blob.contains("\"fastify\"") {
                    push_stack("Node.js");
                }
            }
        } else if base == "cargo.toml" {
            push_stack("Rust");
            let low_toml = content.to_ascii_lowercase();
            if low_toml.contains("tauri") {
                push_stack("Tauri");
            }
            if low_toml.contains("tokio") {
                push_stack("Tokio");
            }
            if low_toml.contains("rusqlite") || low_toml.contains("sqlx") {
                push_stack("SQLite/SQL");
            }
            if low_toml.contains("axum") || low_toml.contains("actix-web") {
                push_stack("Web API");
            }
            if description.is_none() {
                for line in content.lines() {
                    let t = line.trim();
                    if let Some(rest) = t.strip_prefix("description") {
                        if !rest.starts_with(|c: char| c.is_ascii_whitespace() || c == '=') {
                            continue;
                        }
                        if let Some((_, val)) = rest.split_once('=') {
                            let val_trimmed = val.trim();
                            if val_trimmed.starts_with('"') && val_trimmed.ends_with('"') && val_trimmed.len() >= 2 {
                                let clean = val_trimmed[1..val_trimmed.len() - 1].trim();
                                if !clean.is_empty() {
                                    description = Some(clean.to_string());
                                    break;
                                }
                            }
                        }
                    }
                }
            }
        } else if base == "go.mod" {
            push_stack("Go");
            for line in content.lines() {
                let t = line.trim();
                if let Some(rest) = t.strip_prefix("module ") {
                    let m = rest.trim();
                    if !m.is_empty() {
                        go_module = Some(m.to_string());
                        break;
                    }
                }
            }
        } else if base == "pyproject.toml" {
            push_stack("Python");
            let low_py = content.to_ascii_lowercase();
            if low_py.contains("fastapi") {
                push_stack("FastAPI");
            } else if low_py.contains("django") {
                push_stack("Django");
            } else if low_py.contains("pytorch") || low_py.contains("torch") {
                push_stack("PyTorch");
            }
        }
    }

    stack.truncate(6);
    (stack, description, go_module)
}

fn classify_phase(path: &str, in_degree: usize) -> ReadingPhase {
    let low = path.to_ascii_lowercase();
    let base = low.rsplit('/').next().unwrap_or(&low);
    let stem = base.rsplit_once('.').map(|(s, _)| s).unwrap_or(base);
    let depth = low.matches('/').count();

    let is_entry = matches!(
        base,
        "main.rs"
            | "lib.rs"
            | "main.ts"
            | "main.tsx"
            | "main.js"
            | "main.py"
            | "__main__.py"
            | "main.go"
            | "app.tsx"
            | "app.ts"
            | "app.jsx"
            | "app.js"
            | "server.ts"
            | "server.js"
            | "cli.ts"
            | "cli.rs"
            | "cli.py"
    ) || (stem == "index" && depth <= 1);

    if is_entry {
        return ReadingPhase::Entry;
    }

    let is_data = matches!(
        stem,
        "model" | "models" | "type" | "types" | "schema" | "schemas" | "db" | "database" | "store" | "state"
    ) || low.contains("/models/")
        || low.contains("/types/")
        || low.contains("/schema/")
        || low.contains("/entities/");

    if is_data {
        return ReadingPhase::Data;
    }

    let is_core = in_degree >= 2
        || low.contains("/core/")
        || low.contains("/engine/")
        || low.contains("/domain/")
        || low.contains("/lib/")
        || matches!(
            stem,
            "core" | "engine" | "scoring" | "parser" | "pipeline" | "client" | "router" | "runtime"
        );

    if is_core {
        return ReadingPhase::Core;
    }

    ReadingPhase::Feature
}

fn module_bucket(path: &str) -> String {
    let parts: Vec<&str> = path.split('/').collect();
    if parts.len() <= 1 {
        return "(raiz)".to_string();
    }
    if parts.len() >= 3 && matches!(parts[0], "src-tauri" | "crates" | "packages" | "apps") {
        return format!("{}/{}", parts[0], parts[1]);
    }
    if parts.len() >= 3 && parts[0] == "src" {
        return format!("{}/{}", parts[0], parts[1]);
    }
    parts[0].to_string()
}

fn build_why_read(
    phase: ReadingPhase,
    lang: &str,
    in_degree: usize,
    out_degree: usize,
    symbols_count: usize,
) -> String {
    let lead = match phase {
        ReadingPhase::Entry => format!("Ponto de entrada {}", lang),
        ReadingPhase::Data => format!("Contratos e modelos de dados ({})", lang),
        ReadingPhase::Core => format!("Núcleo compartilhado ({})", lang),
        ReadingPhase::Feature => format!("Fluxo principal da aplicação ({})", lang),
    };

    let mut details = Vec::new();
    if in_degree > 0 {
        details.push(format!(
            "importado por {} {}",
            in_degree,
            if in_degree == 1 { "arquivo" } else { "arquivos" }
        ));
    }
    if out_degree > 0 {
        details.push(format!(
            "conecta {} {}",
            out_degree,
            if out_degree == 1 { "módulo interno" } else { "módulos internos" }
        ));
    }
    if symbols_count > 0 {
        details.push(format!(
            "define {} {}",
            symbols_count,
            if symbols_count == 1 { "símbolo-chave" } else { "símbolos-chave" }
        ));
    }

    if details.is_empty() {
        lead
    } else {
        format!("{} · {}", lead, details.join(" · "))
    }
}

pub(crate) fn analyze_collected_files(
    name: String,
    source_kind: RepoSourceKind,
    source_label: String,
    external_description: Option<String>,
    tree_files: &[TreeFileMeta],
    collected: &[CollectedFile],
    manifests: &HashMap<String, String>,
    warnings: Vec<String>,
    started: Instant,
) -> Result<RepoDissection, String> {
    if tree_files.is_empty() || collected.is_empty() {
        return Err(
            "Nenhum arquivo de código-fonte suportado encontrado neste repositório.".into(),
        );
    }

    let (stack, manifest_desc, go_module) = detect_stack_and_meta(manifests, tree_files);
    let description = external_description.or(manifest_desc);

    let all_paths: HashSet<String> = tree_files.iter().map(|f| f.path.clone()).collect();
    let test_files_count = tree_files.iter().filter(|f| f.is_test).count();

    let mut loc_by_path: HashMap<String, usize> = HashMap::new();
    let mut symbols_by_path: HashMap<String, Vec<String>> = HashMap::new();
    let mut imports_by_path: HashMap<String, Vec<String>> = HashMap::new();
    let mut imported_by_map: HashMap<String, Vec<String>> = HashMap::new();

    for file in collected {
        let loc = count_loc(&file.content);
        loc_by_path.insert(file.path.clone(), loc);
        let syms = extract_symbols(file.language, &file.content);
        symbols_by_path.insert(file.path.clone(), syms);
        let imps = resolve_imports(
            &file.path,
            file.language,
            &file.content,
            go_module.as_deref(),
            &all_paths,
        );
        for target in &imps {
            imported_by_map
                .entry(target.clone())
                .or_default()
                .push(file.path.clone());
        }
        imports_by_path.insert(file.path.clone(), imps);
    }

    for list in imported_by_map.values_mut() {
        list.sort();
        list.dedup();
    }

    let total_loc: usize = loc_by_path.values().sum();
    let non_test_tree_count = tree_files.iter().filter(|f| !f.is_test).count();
    let non_test_analyzed_count = collected.iter().filter(|f| !f.is_test).count();
    let is_partial_analysis = non_test_analyzed_count < non_test_tree_count;

    // Build module summaries across the FULL tree (accurate macro file_count),
    // with `loc: Option<usize>` set only when at least one file in that module was analyzed.
    let mut mod_files: BTreeMap<String, Vec<&TreeFileMeta>> = BTreeMap::new();
    for tf in tree_files {
        if tf.is_test {
            continue;
        }
        mod_files.entry(module_bucket(&tf.path)).or_default().push(tf);
    }

    let mut modules: Vec<RepoModuleSummary> = mod_files
        .into_iter()
        .map(|(bucket, files)| {
            let mut lang_freq: HashMap<&'static str, usize> = HashMap::new();
            let mut analyzed_in_bucket = 0usize;
            let mut loc_sum = 0usize;
            for f in &files {
                *lang_freq.entry(f.language).or_insert(0) += 1;
                if let Some(l) = loc_by_path.get(&f.path) {
                    analyzed_in_bucket += 1;
                    loc_sum += *l;
                }
            }
            let primary_language = lang_freq
                .into_iter()
                .max_by_key(|(_, c)| *c)
                .map(|(l, _)| l.to_string())
                .unwrap_or_else(|| "Código".into());

            RepoModuleSummary {
                path: bucket,
                file_count: files.len(),
                loc: if analyzed_in_bucket > 0 {
                    Some(loc_sum)
                } else {
                    None
                },
                primary_language,
            }
        })
        .collect();

    modules.sort_by(|a, b| {
        b.file_count
            .cmp(&a.file_count)
            .then_with(|| b.loc.unwrap_or(0).cmp(&a.loc.unwrap_or(0)))
            .then_with(|| a.path.cmp(&b.path))
    });
    modules.truncate(10);

    // Score non-test collected files
    struct ScoredCandidate<'a> {
        file: &'a CollectedFile,
        phase: ReadingPhase,
        loc: usize,
        in_degree: usize,
        out_degree: usize,
        score: u8,
        symbols: Vec<String>,
        imports: Vec<String>,
        imported_by: Vec<String>,
    }

    let mut candidates: Vec<ScoredCandidate<'_>> = collected
        .iter()
        .filter(|f| !f.is_test)
        .map(|f| {
            let loc = *loc_by_path.get(&f.path).unwrap_or(&0);
            let symbols = symbols_by_path.get(&f.path).cloned().unwrap_or_default();
            let imports = imports_by_path.get(&f.path).cloned().unwrap_or_default();
            let imported_by = imported_by_map.get(&f.path).cloned().unwrap_or_default();
            let in_degree = imported_by.len();
            let out_degree = imports.len();
            let phase = classify_phase(&f.path, in_degree);

            let base: i32 = match phase {
                ReadingPhase::Entry => 50,
                ReadingPhase::Core => 44,
                ReadingPhase::Data => 42,
                ReadingPhase::Feature => 34,
            };
            let in_bonus = ((in_degree as i32) * 9).min(30);
            let out_bonus = ((out_degree as i32) * 3).min(12);
            let sym_bonus = ((symbols.len() as i32) * 2).min(12);
            let loc_adj = if (30..=600).contains(&loc) {
                6
            } else if loc < 12 || loc > 2500 {
                -12
            } else {
                0
            };
            let score = (base + in_bonus + out_bonus + sym_bonus + loc_adj).clamp(1, 100) as u8;

            ScoredCandidate {
                file: f,
                phase,
                loc,
                in_degree,
                out_degree,
                score,
                symbols,
                imports,
                imported_by,
            }
        })
        .collect();

    if candidates.is_empty() {
        return Err("Apenas arquivos de teste foram encontrados neste repositório.".into());
    }

    candidates.sort_by(|a, b| {
        b.score
            .cmp(&a.score)
            .then_with(|| b.in_degree.cmp(&a.in_degree))
            .then_with(|| a.file.path.cmp(&b.file.path))
    });

    // Balanced selection: seed up to 3 per phase so every layer is represented, then top up to 12
    let mut picked_indices: Vec<usize> = Vec::new();
    let mut picked_set: HashSet<usize> = HashSet::new();
    for target_phase in [
        ReadingPhase::Entry,
        ReadingPhase::Data,
        ReadingPhase::Core,
        ReadingPhase::Feature,
    ] {
        let mut count = 0usize;
        for (idx, c) in candidates.iter().enumerate() {
            if c.phase == target_phase && picked_set.insert(idx) {
                picked_indices.push(idx);
                count += 1;
                if count >= 3 || picked_indices.len() >= MAX_READING_STEPS {
                    break;
                }
            }
        }
    }

    for (idx, _) in candidates.iter().enumerate() {
        if picked_indices.len() >= MAX_READING_STEPS {
            break;
        }
        if picked_set.insert(idx) {
            picked_indices.push(idx);
        }
    }

    picked_indices.sort_by(|&ia, &ib| {
        let a = &candidates[ia];
        let b = &candidates[ib];
        a.phase
            .cmp(&b.phase)
            .then_with(|| b.score.cmp(&a.score))
            .then_with(|| b.in_degree.cmp(&a.in_degree))
            .then_with(|| a.file.path.cmp(&b.file.path))
    });

    let reading_order: Vec<RepoReadingStep> = picked_indices
        .into_iter()
        .enumerate()
        .map(|(idx, ci)| {
            let c = &candidates[ci];
            let why_read = build_why_read(
                c.phase,
                c.file.language,
                c.in_degree,
                c.out_degree,
                c.symbols.len(),
            );
            RepoReadingStep {
                order: idx + 1,
                phase: c.phase,
                phase_label: c.phase.label().to_string(),
                path: c.file.path.clone(),
                language: c.file.language.to_string(),
                loc: c.loc,
                in_degree: c.in_degree,
                out_degree: c.out_degree,
                importance_score: c.score,
                key_symbols: c.symbols.clone(),
                imports: c.imports.iter().take(6).cloned().collect(),
                imported_by: c.imported_by.iter().take(6).cloned().collect(),
                why_read,
                preview_lines: make_preview_lines(&c.file.content),
                source_url: c.file.source_url.clone(),
            }
        })
        .collect();

    Ok(RepoDissection {
        name,
        source_kind,
        source_label,
        description,
        stack,
        total_source_files: tree_files.len(),
        analyzed_files: collected.len(),
        test_files_count,
        total_loc,
        is_partial_analysis,
        modules,
        reading_order,
        warnings,
        elapsed_ms: started.elapsed().as_millis() as u64,
    })
}

pub fn dissect_local_directory_with_root(root: &Path) -> Result<(RepoDissection, PathBuf), String> {
    let started = Instant::now();
    if !root.exists() {
        return Err("Pasta não encontrada. Verifique o caminho informado.".into());
    }
    if !root.is_dir() {
        return Err("O caminho informado não é uma pasta.".into());
    }

    let canon_root = fs::canonicalize(root)
        .map_err(|e| format!("Não foi possível acessar a pasta: {}", e))?;
    let name = root
        .file_name()
        .or_else(|| canon_root.file_name())
        .map(|n| n.to_string_lossy().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "projeto-local".into());

    let mut stack: Vec<(PathBuf, usize)> = vec![(canon_root.clone(), 0)];
    let mut tree_files: Vec<TreeFileMeta> = Vec::new();
    let mut collected: Vec<CollectedFile> = Vec::new();
    let mut manifests: HashMap<String, String> = HashMap::new();
    let mut warnings: Vec<String> = Vec::new();
    let mut truncated_files = false;

    while let Some((dir, depth)) = stack.pop() {
        let entries = match fs::read_dir(&dir) {
            Ok(rd) => rd,
            Err(_) => continue,
        };

        let mut child_dirs: Vec<PathBuf> = Vec::new();
        let mut child_files: Vec<PathBuf> = Vec::new();

        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            // Never follow symlinks to avoid cycles or escaping root
            if ft.is_symlink() {
                continue;
            }
            let path = entry.path();
            let file_name = entry.file_name().to_string_lossy().to_string();
            if ft.is_dir() {
                if depth < MAX_WALK_DEPTH && !is_ignored_dir(&file_name) {
                    child_dirs.push(path);
                }
            } else if ft.is_file() {
                child_files.push(path);
            }
        }

        child_dirs.sort();
        child_files.sort();

        for file_path in child_files {
            let Ok(rel) = file_path.strip_prefix(&canon_root) else {
                continue;
            };
            let rel_posix = rel
                .to_string_lossy()
                .replace('\\', "/");

            let Ok(meta) = fs::metadata(&file_path) else {
                continue;
            };
            let size = meta.len();

            if is_manifest_path(&rel_posix) && size <= MAX_FILE_BYTES {
                if let Ok(text) = fs::read_to_string(&file_path) {
                    manifests.insert(rel_posix.clone(), text);
                }
                continue;
            }

            let Some(lang) = detect_language(&rel_posix) else {
                continue;
            };

            if tree_files.len() >= MAX_SCANNED_FILES {
                truncated_files = true;
                continue;
            }

            let is_test = is_test_path(&rel_posix);
            tree_files.push(TreeFileMeta {
                path: rel_posix.clone(),
                language: lang,
                is_test,
            });

            if size <= MAX_FILE_BYTES {
                if let Ok(content) = fs::read_to_string(&file_path) {
                    collected.push(CollectedFile {
                        path: rel_posix,
                        language: lang,
                        is_test,
                        content,
                        source_url: None,
                    });
                }
            }
        }

        for d in child_dirs.into_iter().rev() {
            stack.push((d, depth + 1));
        }
    }

    if truncated_files {
        warnings.push(format!(
            "Projeto muito grande: análise limitada aos primeiros {} arquivos-fonte.",
            MAX_SCANNED_FILES
        ));
    }

    let raw_label = canon_root.to_string_lossy().to_string();
    let display_label = if let Some(unc) = raw_label.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{}", unc)
    } else if let Some(local) = raw_label.strip_prefix(r"\\?\") {
        local.to_string()
    } else {
        raw_label
    };

    let dissection = analyze_collected_files(
        name,
        RepoSourceKind::Local,
        display_label,
        None,
        &tree_files,
        &collected,
        &manifests,
        warnings,
        started,
    )?;

    Ok((dissection, canon_root))
}

pub fn dissect_local_directory(root: &Path) -> Result<RepoDissection, String> {
    dissect_local_directory_with_root(root).map(|(d, _)| d)
}

pub fn build_repo_ai_prompt(dissection: &RepoDissection) -> AiPromptBundle {
    let stack_str = if dissection.stack.is_empty() {
        "não identificada".to_string()
    } else {
        dissection.stack.join(", ")
    };

    let mut out = format!(
        "Você é um arquiteto de software e mentor. Com base APENAS no mapa estrutural abaixo do repositório \"{}\" (stack: {}; {} arquivos-fonte; {} analisados), explique em português:\n\
         1. A arquitetura geral em 1 parágrafo direto.\n\
         2. Como os dados e chamadas fluem entre os módulos principais.\n\
         3. Por onde começar a ler e quais 2 arquivos merecem mais atenção.\n\n\
         --- MÓDULOS PRINCIPAIS ---\n",
        dissection.name, stack_str, dissection.total_source_files, dissection.analyzed_files
    );

    for m in dissection.modules.iter().take(8) {
        if let Some(loc) = m.loc {
            out.push_str(&format!(
                "- {} ({} arqs · ~{} linhas · {})\n",
                m.path, m.file_count, loc, m.primary_language
            ));
        } else {
            out.push_str(&format!(
                "- {} ({} arqs · {})\n",
                m.path, m.file_count, m.primary_language
            ));
        }
    }

    out.push_str("\n--- ORDEM DE LEITURA SUGERIDA ---\n");
    let mut included_steps = 0usize;
    let mut hit_budget = false;
    for step in &dissection.reading_order {
        let syms = if step.key_symbols.is_empty() {
            String::new()
        } else {
            format!(" | símbolos: {}", step.key_symbols.iter().take(5).cloned().collect::<Vec<_>>().join(", "))
        };
        let imps = if step.imports.is_empty() {
            String::new()
        } else {
            format!(" | importa: {}", step.imports.iter().take(4).cloned().collect::<Vec<_>>().join(", "))
        };
        let line = format!(
            "{}. [{}] {} ({} · {} linhas · {} refs entrada){}{}\n   motivo: {}\n",
            step.order,
            step.phase_label,
            step.path,
            step.language,
            step.loc,
            step.in_degree,
            syms,
            imps,
            step.why_read
        );
        if out.chars().count() + line.chars().count() > MAX_AI_PROMPT_CHARS {
            hit_budget = true;
            break;
        }
        out.push_str(&line);
        included_steps += 1;
    }

    let truncated = hit_budget || out.chars().count() > MAX_AI_PROMPT_CHARS;
    if out.chars().count() > MAX_AI_PROMPT_CHARS {
        out = out.chars().take(MAX_AI_PROMPT_CHARS).collect();
    }
    let char_count = out.chars().count();
    AiPromptBundle {
        prompt: out,
        char_count,
        item_count: included_steps,
        truncated,
    }
}

fn is_valid_github_ident(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 100
        && s != "."
        && s != ".."
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

pub fn parse_github_repo_target(raw: &str) -> Result<Option<GithubRepoTarget>, String> {
    let trimmed = raw.trim().trim_matches('"').trim();
    if trimmed.is_empty() {
        return Err("Informe o caminho de uma pasta local ou a URL de um repositório no GitHub.".into());
    }

    let low = trimmed.to_ascii_lowercase();
    let looks_like_url = trimmed.contains("://")
        || low.starts_with("github.com/")
        || low.starts_with("www.github.com/");
    if !looks_like_url {
        return Ok(None);
    }

    let normalized = if trimmed.contains("://") {
        trimmed.to_string()
    } else {
        format!("https://{}", trimmed)
    };

    let parsed = Url::parse(&normalized)
        .map_err(|_| "URL inválida. Use o formato https://github.com/dono/repositorio".to_string())?;

    let scheme = parsed.scheme().to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        return Err("Apenas URLs públicas https://github.com/dono/repo são suportadas.".into());
    }

    let host = parsed
        .host_str()
        .map(|h| h.to_ascii_lowercase())
        .unwrap_or_default();
    if host != "github.com" && host != "www.github.com" {
        return Err(
            "Apenas repositórios públicos do GitHub (github.com/dono/repo) ou pastas locais são suportados."
                .into(),
        );
    }

    let segments: Vec<&str> = parsed
        .path_segments()
        .map(|it| it.filter(|s| !s.is_empty()).collect())
        .unwrap_or_default();

    if segments.len() < 2 {
        return Err("URL do GitHub incompleta. Use https://github.com/dono/repositorio".into());
    }

    let owner = segments[0].to_string();
    let repo = segments[1]
        .strip_suffix(".git")
        .unwrap_or(segments[1])
        .to_string();
    if !is_valid_github_ident(&owner) || !is_valid_github_ident(&repo) {
        return Err("Nome de dono ou repositório inválido na URL do GitHub.".into());
    }

    let branch = if segments.len() >= 4 && segments[2] == "tree" {
        Some(segments[3].to_string())
    } else {
        None
    };

    Ok(Some(GithubRepoTarget {
        owner,
        repo,
        branch,
    }))
}

fn path_has_ignored_segment(path: &str) -> bool {
    let mut parts = path.split('/').peekable();
    while let Some(seg) = parts.next() {
        // Ignore directory segments (all except last) or any hidden/vendor directory
        if parts.peek().is_some() && is_ignored_dir(seg) {
            return true;
        }
    }
    false
}

pub fn select_top_github_paths(
    tree_entries: &[GithubTreeEntry],
    max_files: usize,
) -> (Vec<String>, Vec<String>) {
    let mut manifests: Vec<String> = Vec::new();
    let mut scored_sources: Vec<(i32, &str)> = Vec::new();

    for entry in tree_entries {
        if entry.size > MAX_FILE_BYTES || path_has_ignored_segment(&entry.path) {
            continue;
        }
        if is_manifest_path(&entry.path) {
            if manifests.len() < 6 {
                manifests.push(entry.path.clone());
            }
            continue;
        }
        if detect_language(&entry.path).is_none() || is_test_path(&entry.path) {
            continue;
        }

        let phase = classify_phase(&entry.path, 0);
        let mut score: i32 = match phase {
            ReadingPhase::Entry => 60,
            ReadingPhase::Data => 44,
            ReadingPhase::Core => 38,
            ReadingPhase::Feature => 22,
        };
        let low = entry.path.to_ascii_lowercase();
        if low.starts_with("src/")
            || low.starts_with("src-tauri/src/")
            || low.starts_with("lib/")
            || low.starts_with("app/")
            || low.starts_with("crates/")
            || low.starts_with("packages/")
            || low.starts_with("cmd/")
            || low.starts_with("pkg/")
        {
            score += 15;
        }
        let depth = entry.path.matches('/').count();
        if depth <= 2 {
            score += 10;
        } else if depth == 3 {
            score += 5;
        }
        if (400..=40_000).contains(&entry.size) {
            score += 8;
        }
        scored_sources.push((score, entry.path.as_str()));
    }

    scored_sources.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(b.1)));
    let selected_sources = scored_sources
        .into_iter()
        .take(max_files)
        .map(|(_, p)| p.to_string())
        .collect();

    (selected_sources, manifests)
}

fn encode_github_path(path: &str) -> String {
    path.split('/')
        .map(|seg| urlencoding::encode(seg).into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

pub async fn dissect_github_repo(
    client: &reqwest::Client,
    target: &GithubRepoTarget,
) -> Result<RepoDissection, String> {
    let started = Instant::now();
    let owner_enc = urlencoding::encode(&target.owner);
    let repo_enc = urlencoding::encode(&target.repo);

    let repo_api = format!("https://api.github.com/repos/{}/{}", owner_enc, repo_enc);
    let meta_resp = client
        .get(&repo_api)
        .header("User-Agent", GITHUB_USER_AGENT)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Não foi possível conectar ao GitHub: {}", e))?;

    let status = meta_resp.status();
    if status.as_u16() == 404 {
        return Err(
            "Repositório não encontrado ou privado — clone localmente e aponte a pasta para dissecar offline."
                .into(),
        );
    }
    if status.as_u16() == 403 || status.as_u16() == 429 {
        return Err(
            "Limite público da API do GitHub atingido — tente novamente mais tarde ou aponte uma pasta local."
                .into(),
        );
    }
    if !status.is_success() {
        return Err(format!("GitHub retornou HTTP {} ao consultar o repositório.", status.as_u16()));
    }

    let meta_json: serde_json::Value = meta_resp
        .json()
        .await
        .map_err(|e| format!("Resposta inválida da API do GitHub: {}", e))?;

    let default_branch = meta_json
        .get("default_branch")
        .and_then(|v| v.as_str())
        .unwrap_or("main")
        .to_string();
    let branch = target.branch.clone().unwrap_or(default_branch);
    let description = meta_json
        .get("description")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);

    let branch_enc = urlencoding::encode(&branch);
    let tree_api = format!(
        "https://api.github.com/repos/{}/{}/git/trees/{}?recursive=1",
        owner_enc, repo_enc, branch_enc
    );
    let tree_resp = client
        .get(&tree_api)
        .header("User-Agent", GITHUB_USER_AGENT)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Falha ao baixar árvore de arquivos do GitHub: {}", e))?;

    let tree_status = tree_resp.status();
    if tree_status.as_u16() == 404 {
        return Err(format!("Branch \"{}\" não encontrada no repositório.", branch));
    }
    if tree_status.as_u16() == 403 || tree_status.as_u16() == 429 {
        return Err(
            "Limite público da API do GitHub atingido — tente novamente mais tarde ou aponte uma pasta local."
                .into(),
        );
    }
    if !tree_status.is_success() {
        return Err(format!(
            "GitHub retornou HTTP {} ao listar arquivos.",
            tree_status.as_u16()
        ));
    }

    let tree_json: serde_json::Value = tree_resp
        .json()
        .await
        .map_err(|e| format!("Árvore do GitHub inválida: {}", e))?;

    let mut warnings = Vec::new();
    if tree_json.get("truncated").and_then(|v| v.as_bool()).unwrap_or(false) {
        warnings.push("Árvore truncada pelo GitHub devido ao tamanho extremo do repositório.".into());
    }

    let raw_entries = tree_json
        .get("tree")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "GitHub não retornou a lista de arquivos do repositório.".to_string())?;

    let mut entries: Vec<GithubTreeEntry> = Vec::new();
    let mut tree_files: Vec<TreeFileMeta> = Vec::new();

    for item in raw_entries {
        if item.get("type").and_then(|v| v.as_str()) != Some("blob") {
            continue;
        }
        let Some(path) = item.get("path").and_then(|v| v.as_str()) else {
            continue;
        };
        let size = item.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
        if path_has_ignored_segment(path) {
            continue;
        }
        entries.push(GithubTreeEntry {
            path: path.to_string(),
            size,
        });
        if let Some(lang) = detect_language(path) {
            tree_files.push(TreeFileMeta {
                path: path.to_string(),
                language: lang,
                is_test: is_test_path(path),
            });
        }
    }

    let (selected_sources, selected_manifests) =
        select_top_github_paths(&entries, MAX_GITHUB_FETCH_FILES);

    let mut all_fetch_paths: Vec<(String, bool)> = Vec::new();
    for p in selected_manifests {
        all_fetch_paths.push((p, true));
    }
    for p in selected_sources {
        all_fetch_paths.push((p, false));
    }

    let sem = Arc::new(Semaphore::new(GITHUB_FETCH_CONCURRENCY));
    let tasks = all_fetch_paths.into_iter().map(|(rel_path, is_manifest)| {
        let sem = sem.clone();
        let client = client.clone();
        let raw_url = format!(
            "https://raw.githubusercontent.com/{}/{}/{}/{}",
            owner_enc,
            repo_enc,
            branch_enc,
            encode_github_path(&rel_path)
        );
        let blob_url = format!(
            "https://github.com/{}/{}/blob/{}/{}",
            owner_enc,
            repo_enc,
            branch_enc,
            encode_github_path(&rel_path)
        );
        async move {
            let _permit = sem.acquire_owned().await.ok();
            let res = tokio::time::timeout(
                Duration::from_secs(10),
                client
                    .get(&raw_url)
                    .header("User-Agent", GITHUB_USER_AGENT)
                    .send(),
            )
            .await;

            match res {
                Ok(Ok(resp)) if resp.status().is_success() => {
                    if let Ok(text) = resp.text().await {
                        if text.len() as u64 <= MAX_FILE_BYTES {
                            return Some((rel_path, is_manifest, text, blob_url));
                        }
                    }
                    None
                }
                _ => None,
            }
        }
    });

    let fetched = join_all(tasks).await;
    let mut manifests: HashMap<String, String> = HashMap::new();
    let mut collected: Vec<CollectedFile> = Vec::new();

    for item in fetched.into_iter().flatten() {
        let (rel_path, is_manifest, text, blob_url) = item;
        if is_manifest {
            manifests.insert(rel_path, text);
        } else if let Some(lang) = detect_language(&rel_path) {
            collected.push(CollectedFile {
                is_test: is_test_path(&rel_path),
                path: rel_path,
                language: lang,
                content: text,
                source_url: Some(blob_url),
            });
        }
    }

    let non_test_tree_count = tree_files.iter().filter(|f| !f.is_test).count();
    let non_test_analyzed_count = collected.iter().filter(|f| !f.is_test).count();
    if non_test_analyzed_count < non_test_tree_count {
        warnings.push(format!(
            "Repositório grande: analisados os {} arquivos centrais de {} arquivos-fonte (fora testes).",
            non_test_analyzed_count, non_test_tree_count
        ));
    }

    analyze_collected_files(
        target.repo.clone(),
        RepoSourceKind::Github,
        format!("github.com/{}/{} ({})", target.owner, target.repo, branch),
        description,
        &tree_files,
        &collected,
        &manifests,
        warnings,
        started,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::ReadingPhase;

    #[test]
    fn dissects_synthetic_local_project_building_import_graph_and_4_phase_reading_order() {
        let base = std::env::temp_dir().join(format!("crivo-repo-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(base.join("src").join("__tests__")).unwrap();
        std::fs::create_dir_all(base.join("node_modules").join("pkg")).unwrap();

        std::fs::write(
            base.join("Cargo.toml"),
            "[package]\nname = \"demo-engine\"\nversion = \"0.1.0\"\n[dependencies]\ntokio = \"1\"\n",
        )
        .unwrap();

        std::fs::write(
            base.join("src").join("main.rs"),
            "mod models;\nmod engine;\nmod handler;\nuse crate::engine::run_pipeline;\nuse crate::handler::handle_request;\n\npub fn main() {\n    // Comentário com acentuação: execução rápida é ótima!\n    let _ = run_pipeline();\n    let _ = handle_request();\n}\n",
        )
        .unwrap();

        std::fs::write(
            base.join("src").join("models.rs"),
            "pub struct QueryInput {\n    pub text: String,\n}\n\npub enum QueryMode {\n    Fast,\n    Deep,\n}\n",
        )
        .unwrap();

        std::fs::write(
            base.join("src").join("engine.rs"),
            "use crate::models::QueryInput;\n\npub fn run_pipeline() -> usize {\n    let q = QueryInput { text: String::new() };\n    q.text.len()\n}\n\npub struct EngineCore;\n",
        )
        .unwrap();

        std::fs::write(
            base.join("src").join("handler.rs"),
            "use crate::engine::run_pipeline;\nuse crate::models::QueryInput;\n\npub fn handle_request() -> usize {\n    let _ = QueryInput { text: \"ok\".into() };\n    run_pipeline()\n}\n",
        )
        .unwrap();

        std::fs::write(
            base.join("src").join("__tests__").join("engine.test.ts"),
            "import { test } from 'vitest';\ntest('dummy', () => {});\n",
        )
        .unwrap();

        std::fs::write(
            base.join("node_modules").join("pkg").join("junk.js"),
            "export const junk = 1;\n",
        )
        .unwrap();

        let res = dissect_local_directory(&base).unwrap();
        assert!(!res.is_partial_analysis);
        assert!(res.stack.iter().any(|s| s == "Rust"));
        assert_eq!(res.test_files_count, 1);
        assert!(
            !res.reading_order.iter().any(|s| s.path.contains("node_modules") || s.path.contains("__tests__")),
            "node_modules and tests must not enter reading_order"
        );

        let main_idx = res.reading_order.iter().position(|s| s.path == "src/main.rs").unwrap();
        let models_idx = res.reading_order.iter().position(|s| s.path == "src/models.rs").unwrap();
        let engine_idx = res.reading_order.iter().position(|s| s.path == "src/engine.rs").unwrap();
        assert_eq!(res.reading_order[main_idx].phase, ReadingPhase::Entry);
        assert_eq!(res.reading_order[models_idx].phase, ReadingPhase::Data);
        assert!(main_idx < models_idx);
        assert!(models_idx < engine_idx);
        assert!(res.reading_order[engine_idx].in_degree >= 2);
        assert!(res.reading_order[engine_idx].key_symbols.iter().any(|sym| sym.contains("run_pipeline")));

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn repo_ai_prompt_is_strictly_metadata_only_and_within_budget() {
        use crate::models::{RepoModuleSummary, RepoReadingStep, RepoSourceKind};

        let sentinel = "SUPER_SECRET_PROPRIETARY_CODE_LINE_99999";
        let dissection = RepoDissection {
            name: "private-repo".into(),
            source_kind: RepoSourceKind::Local,
            source_label: "D:\\private-repo".into(),
            description: Some("Private project".into()),
            stack: vec!["Rust".into(), "TypeScript".into()],
            total_source_files: 10,
            analyzed_files: 10,
            test_files_count: 2,
            total_loc: 800,
            is_partial_analysis: false,
            modules: vec![RepoModuleSummary {
                path: "src".into(),
                file_count: 10,
                loc: Some(800),
                primary_language: "Rust".into(),
            }],
            reading_order: vec![RepoReadingStep {
                order: 1,
                phase: ReadingPhase::Entry,
                phase_label: "Entrada".into(),
                path: "src/main.rs".into(),
                language: "Rust".into(),
                loc: 120,
                in_degree: 0,
                out_degree: 2,
                importance_score: 90,
                key_symbols: vec!["fn main".into()],
                imports: vec!["src/core.rs".into()],
                imported_by: vec![],
                why_read: "Ponto de entrada Rust".into(),
                preview_lines: format!("fn main() {{ let secret = \"{}\"; }}", sentinel),
                source_url: None,
            }],
            warnings: vec![],
            elapsed_ms: 12,
        };

        let bundle = build_repo_ai_prompt(&dissection);
        assert!(!bundle.prompt.contains(sentinel), "AI prompt must NEVER include preview_lines source code");
        assert!(bundle.prompt.contains("src/main.rs"));
        assert!(bundle.prompt.contains("fn main"));
        assert!(bundle.char_count < 6_000);
    }

    #[test]
    fn parses_valid_github_urls_and_rejects_non_github_urls() {
        let r1 = parse_github_repo_target("https://github.com/BurntSushi/ripgrep")
            .unwrap()
            .unwrap();
        assert_eq!(r1.owner, "BurntSushi");
        assert_eq!(r1.repo, "ripgrep");
        assert_eq!(r1.branch, None);

        let r2 = parse_github_repo_target("https://github.com/tauri-apps/tauri/tree/dev")
            .unwrap()
            .unwrap();
        assert_eq!(r2.owner, "tauri-apps");
        assert_eq!(r2.repo, "tauri");
        assert_eq!(r2.branch.as_deref(), Some("dev"));

        let r3 = parse_github_repo_target("github.com/rust-lang/rust.git")
            .unwrap()
            .unwrap();
        assert_eq!(r3.owner, "rust-lang");
        assert_eq!(r3.repo, "rust");

        assert!(parse_github_repo_target(r"D:\Projetos\meu-app").unwrap().is_none());
        assert!(parse_github_repo_target("https://gitlab.com/owner/repo").is_err());
        assert!(parse_github_repo_target("file:///etc/passwd").is_err());
    }

    #[test]
    fn github_tree_preselection_prioritizes_manifests_entrypoints_and_sets_partial_analysis() {
        let mut entries = vec![
            GithubTreeEntry { path: "Cargo.toml".into(), size: 420 },
            GithubTreeEntry { path: "src/main.rs".into(), size: 1200 },
            GithubTreeEntry { path: "src/core.rs".into(), size: 2200 },
            GithubTreeEntry { path: "tests/integration_test.rs".into(), size: 1800 },
            GithubTreeEntry { path: "node_modules/foo/index.js".into(), size: 900 },
        ];
        for i in 0..55 {
            entries.push(GithubTreeEntry {
                path: format!("crates/extra/mod_{:02}.rs", i),
                size: 1400,
            });
        }

        let (selected_sources, selected_manifests) = select_top_github_paths(&entries, 40);
        assert!(selected_manifests.contains(&"Cargo.toml".to_string()));
        assert_eq!(selected_sources.len(), 40);
        assert!(selected_sources.contains(&"src/main.rs".to_string()));
        assert!(selected_sources.contains(&"src/core.rs".to_string()));
        assert!(!selected_sources.iter().any(|p| p.contains("tests/") || p.contains("node_modules/")));

        // Verify partial analysis marks is_partial_analysis=true and un-fetched module gets loc=None
        let tree_files = vec![
            TreeFileMeta { path: "src/main.rs".into(), language: "Rust", is_test: false },
            TreeFileMeta { path: "crates/unfetched/a.rs".into(), language: "Rust", is_test: false },
        ];
        let collected = vec![CollectedFile {
            path: "src/main.rs".into(),
            language: "Rust",
            is_test: false,
            content: "pub fn main() {}\n".into(),
            source_url: Some("https://github.com/o/r/blob/main/src/main.rs".into()),
        }];
        let res = analyze_collected_files(
            "demo".into(),
            crate::models::RepoSourceKind::Github,
            "github.com/o/r".into(),
            None,
            &tree_files,
            &collected,
            &HashMap::new(),
            vec![],
            Instant::now(),
        )
        .unwrap();
        assert!(res.is_partial_analysis);
        let unfetched = res.modules.iter().find(|m| m.path == "crates/unfetched").unwrap();
        assert_eq!(unfetched.file_count, 1);
        assert_eq!(unfetched.loc, None);

        // A small GitHub repo whose ONLY unfetched files are tests must NOT be marked partial
        let small_tree = vec![
            TreeFileMeta { path: "src/main.rs".into(), language: "Rust", is_test: false },
            TreeFileMeta { path: "tests/e2e_test.rs".into(), language: "Rust", is_test: true },
        ];
        let small_res = analyze_collected_files(
            "small-gh".into(),
            crate::models::RepoSourceKind::Github,
            "github.com/o/small-gh".into(),
            None,
            &small_tree,
            &collected,
            &HashMap::from([(
                "Cargo.toml".into(),
                "[package]\nname = \"small\"\ndescription.workspace = true\n".into(),
            )]),
            vec![],
            Instant::now(),
        )
        .unwrap();
        assert!(!small_res.is_partial_analysis);
        assert_eq!(small_res.description, None);
    }
}
