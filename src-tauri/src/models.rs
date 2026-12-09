use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MaterialFormat {
    Video,
    Pdf,
    Guide,
    Course,
}

impl MaterialFormat {
    pub fn as_str(&self) -> &'static str {
        match self {
            MaterialFormat::Video => "video",
            MaterialFormat::Pdf => "pdf",
            MaterialFormat::Guide => "guide",
            MaterialFormat::Course => "course",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "video" => MaterialFormat::Video,
            "pdf" => MaterialFormat::Pdf,
            "course" => MaterialFormat::Course,
            _ => MaterialFormat::Guide,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LanguageFilter {
    Both,
    Pt,
    En,
}

impl LanguageFilter {
    pub fn as_str(&self) -> &'static str {
        match self {
            LanguageFilter::Both => "both",
            LanguageFilter::Pt => "pt",
            LanguageFilter::En => "en",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "pt" => LanguageFilter::Pt,
            "en" => LanguageFilter::En,
            _ => LanguageFilter::Both,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DifficultyLevel {
    Any,
    Beginner,
    Intermediate,
    Advanced,
}

impl DifficultyLevel {
    pub fn as_str(&self) -> &'static str {
        match self {
            DifficultyLevel::Any => "any",
            DifficultyLevel::Beginner => "beginner",
            DifficultyLevel::Intermediate => "intermediate",
            DifficultyLevel::Advanced => "advanced",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "beginner" => DifficultyLevel::Beginner,
            "intermediate" => DifficultyLevel::Intermediate,
            "advanced" => DifficultyLevel::Advanced,
            _ => DifficultyLevel::Any,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ShelfStatus {
    ToStudy,
    Studying,
    Done,
}

impl ShelfStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            ShelfStatus::ToStudy => "toStudy",
            ShelfStatus::Studying => "studying",
            ShelfStatus::Done => "done",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "studying" => ShelfStatus::Studying,
            "done" => ShelfStatus::Done,
            _ => ShelfStatus::ToStudy,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchRequest {
    pub query: String,
    pub must_have: Option<String>,
    pub formats: Vec<MaterialFormat>,
    pub language: LanguageFilter,
    pub level: DifficultyLevel,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RawCandidate {
    pub url: String,
    pub title: String,
    pub source_id: String,
    pub source_label: String,
    pub format: MaterialFormat,
    pub author_or_channel: Option<String>,
    pub published_year: Option<i32>,
    pub language_hint: Option<String>,
    pub snippet: String,
    pub duration_minutes: Option<u32>,
    pub pages_estimate: Option<u32>,
    pub engagement_signal: Option<u64>,
    pub is_free: bool,
    pub extra_url: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectedContent {
    pub body_text: String,
    pub headings: Vec<String>,
    pub code_blocks: usize,
    pub has_transcript: bool,
    pub detected_language: String,
    pub estimated_minutes: Option<u32>,
    pub extraction_warnings: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchedExcerpt {
    pub concept: String,
    pub text: String,
    pub timestamp: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoreBreakdown {
    pub coverage: Option<u8>,
    pub density: u8,
    pub trust: u8,
    pub study_fit: u8,
    pub queryless_mode: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialCard {
    pub id: String,
    pub url: String,
    pub title: String,
    pub format: MaterialFormat,
    pub language: String,
    pub source_label: String,
    pub author_or_channel: Option<String>,
    pub published_year: Option<i32>,
    pub estimated_label: String,
    pub is_free: bool,
    pub score: u8,
    pub breakdown: ScoreBreakdown,
    pub delivers: Vec<String>,
    pub warnings: Vec<String>,
    pub why_passed: Vec<String>,
    pub excerpts: Vec<MatchedExcerpt>,
    pub extracted_text_preview: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscardedMaterial {
    pub url: String,
    pub title: String,
    pub format: MaterialFormat,
    pub source_label: String,
    pub score: u8,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResponse {
    pub query: String,
    pub expanded_queries: Vec<String>,
    pub approved: Vec<MaterialCard>,
    pub discarded: Vec<DiscardedMaterial>,
    pub warnings: Vec<String>,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TelemetryStatus {
    Scan,
    Fetch,
    Parse,
    Ok,
    Warn,
    Skip,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TelemetryEvent {
    pub source_id: String,
    pub status: TelemetryStatus,
    pub message: String,
    pub progress: u8,
    pub timestamp_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShelfItem {
    pub id: String,
    pub url: String,
    pub collection: String,
    pub status: ShelfStatus,
    pub notes: String,
    pub ai_verdict: Option<String>,
    pub card: MaterialCard,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionSummary {
    pub name: String,
    pub total: usize,
    pub done: usize,
    pub studying: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiPromptBundle {
    pub prompt: String,
    pub char_count: usize,
    pub item_count: usize,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchInspectRequest {
    pub raw_input: String,
    pub must_have: Option<String>,
    pub language: LanguageFilter,
    pub level: DifficultyLevel,
    pub min_score: u8,
    pub skip_already_saved: bool,
    pub auto_save_collection: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchInspectResponse {
    pub response: SearchResponse,
    pub total_extracted: usize,
    pub skipped_duplicates: usize,
    pub skipped_already_saved: usize,
    pub truncated_count: usize,
    pub auto_saved_count: usize,
    pub auto_save_collection: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FindingStatus {
    New,
    Saved,
    Dismissed,
}

impl FindingStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            FindingStatus::New => "new",
            FindingStatus::Saved => "saved",
            FindingStatus::Dismissed => "dismissed",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "saved" => FindingStatus::Saved,
            "dismissed" => FindingStatus::Dismissed,
            _ => FindingStatus::New,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RadarWatch {
    pub id: String,
    pub label: String,
    pub query: String,
    pub must_have: Option<String>,
    pub formats: Vec<MaterialFormat>,
    pub language: LanguageFilter,
    pub level: DifficultyLevel,
    pub min_score: u8,
    pub interval_hours: u32,
    pub auto_save_collection: Option<String>,
    pub enabled: bool,
    pub last_checked_at: Option<String>,
    pub last_error: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub new_findings_count: usize,
    pub total_seen_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchFinding {
    pub id: String,
    pub watch_id: String,
    pub watch_label: String,
    pub url: String,
    pub status: FindingStatus,
    pub found_at: String,
    pub card: MaterialCard,
    pub auto_saved_collection: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateWatchRequest {
    pub label: Option<String>,
    pub query: String,
    pub must_have: Option<String>,
    pub formats: Vec<MaterialFormat>,
    pub language: LanguageFilter,
    pub level: DifficultyLevel,
    pub min_score: u8,
    pub interval_hours: u32,
    pub auto_save_collection: Option<String>,
    #[serde(default)]
    pub seed_urls: Vec<String>,
    #[serde(default)]
    pub mark_checked_now: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateWatchRequest {
    pub label: Option<String>,
    pub min_score: Option<u8>,
    pub interval_hours: Option<u32>,
    pub auto_save_collection: Option<String>,
    #[serde(default)]
    pub clear_auto_save: bool,
    pub enabled: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchRunResult {
    pub watch_id: String,
    pub watch_label: String,
    pub checked_at: Option<String>,
    pub new_findings_count: usize,
    pub auto_saved_count: usize,
    pub total_approved_in_search: usize,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AiProvider {
    None,
    Ollama,
    Gemini,
    OpenaiCompatible,
}

impl AiProvider {
    pub fn as_str(&self) -> &'static str {
        match self {
            AiProvider::None => "none",
            AiProvider::Ollama => "ollama",
            AiProvider::Gemini => "gemini",
            AiProvider::OpenaiCompatible => "openaiCompatible",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "ollama" => AiProvider::Ollama,
            "gemini" => AiProvider::Gemini,
            "openaiCompatible" => AiProvider::OpenaiCompatible,
            _ => AiProvider::None,
        }
    }

    pub fn default_base_url(&self) -> &'static str {
        match self {
            AiProvider::Ollama => "http://localhost:11434",
            AiProvider::Gemini => "https://generativelanguage.googleapis.com",
            AiProvider::OpenaiCompatible => "https://api.openai.com/v1",
            AiProvider::None => "",
        }
    }

    pub fn default_model(&self) -> &'static str {
        match self {
            AiProvider::Ollama => "llama3.2",
            AiProvider::Gemini => "gemini-2.5-flash",
            AiProvider::OpenaiCompatible => "gpt-4o-mini",
            AiProvider::None => "",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ExportStyle {
    Obsidian,
    Markdown,
}

impl ExportStyle {
    pub fn as_str(&self) -> &'static str {
        match self {
            ExportStyle::Obsidian => "obsidian",
            ExportStyle::Markdown => "markdown",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "markdown" => ExportStyle::Markdown,
            _ => ExportStyle::Obsidian,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AiAnalysisMode {
    Verdict,
    Summary,
    StudyPlan,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderConfigView {
    pub base_url: String,
    pub model: String,
    pub has_api_key: bool,
    pub api_key_mask: Option<String>,
    pub key_origin: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettingsView {
    pub ai_provider: AiProvider,
    pub ai_base_url: String,
    pub ai_model: String,
    pub has_api_key: bool,
    pub api_key_mask: Option<String>,
    pub export_dir: String,
    pub export_style: ExportStyle,
    #[serde(default)]
    pub providers: std::collections::BTreeMap<String, ProviderConfigView>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveAppSettingsRequest {
    pub ai_provider: AiProvider,
    pub ai_base_url: String,
    pub ai_model: String,
    pub ai_api_key: Option<String>,
    #[serde(default)]
    pub clear_api_key: bool,
    pub export_dir: String,
    pub export_style: ExportStyle,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConnectionTestResult {
    pub ok: bool,
    pub message: String,
    pub latency_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAnalysisResult {
    pub content: String,
    pub provider: AiProvider,
    pub model: String,
    pub mode: AiAnalysisMode,
    pub elapsed_ms: u64,
    pub saved_to_shelf: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TrailStage {
    Fundamentals,
    Deepening,
    Practice,
}

impl TrailStage {
    pub fn label(&self) -> &'static str {
        match self {
            TrailStage::Fundamentals => "Fundamentos",
            TrailStage::Deepening => "Aprofundamento",
            TrailStage::Practice => "Prática & Referência",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyTrailStep {
    pub order: usize,
    pub stage: TrailStage,
    pub stage_label: String,
    pub shelf_item_id: String,
    pub title: String,
    pub format: MaterialFormat,
    pub score: u8,
    pub status: ShelfStatus,
    pub estimated_label: String,
    pub estimated_minutes: Option<u32>,
    pub rationale: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyTrail {
    pub collection: String,
    pub total_items: usize,
    pub completed_items: usize,
    pub total_estimated_minutes: u32,
    pub steps: Vec<StudyTrailStep>,
    pub ai_guidance: Option<String>,
    pub ai_warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportMarkdownResult {
    pub export_path: String,
    pub index_file: String,
    pub files_written: usize,
    pub collections_exported: usize,
    pub style: ExportStyle,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RepoSourceKind {
    Local,
    Github,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ReadingPhase {
    Entry,
    Data,
    Core,
    Feature,
}

impl ReadingPhase {
    pub fn label(&self) -> &'static str {
        match self {
            ReadingPhase::Entry => "Entrada",
            ReadingPhase::Data => "Dados",
            ReadingPhase::Core => "Núcleo",
            ReadingPhase::Feature => "Fluxos",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoModuleSummary {
    pub path: String,
    pub file_count: usize,
    pub loc: Option<usize>,
    pub primary_language: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoReadingStep {
    pub order: usize,
    pub phase: ReadingPhase,
    pub phase_label: String,
    pub path: String,
    pub language: String,
    pub loc: usize,
    pub in_degree: usize,
    pub out_degree: usize,
    pub importance_score: u8,
    pub key_symbols: Vec<String>,
    pub imports: Vec<String>,
    pub imported_by: Vec<String>,
    pub why_read: String,
    pub preview_lines: String,
    pub source_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoDissection {
    pub name: String,
    pub source_kind: RepoSourceKind,
    pub source_label: String,
    pub description: Option<String>,
    pub stack: Vec<String>,
    pub total_source_files: usize,
    pub analyzed_files: usize,
    pub test_files_count: usize,
    pub total_loc: usize,
    pub is_partial_analysis: bool,
    pub modules: Vec<RepoModuleSummary>,
    pub reading_order: Vec<RepoReadingStep>,
    pub warnings: Vec<String>,
    pub elapsed_ms: u64,
}

#[cfg(test)]
mod tests {
    use super::*;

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

        let card = MaterialCard {
            id: "mat-1".into(),
            url: "https://example.com/vector-db".into(),
            title: "Vector DB Guide".into(),
            format: MaterialFormat::Guide,
            language: "EN".into(),
            source_label: "web".into(),
            author_or_channel: Some("Docs".into()),
            published_year: Some(2026),
            estimated_label: "12 min".into(),
            is_free: true,
            score: 88,
            breakdown: ScoreBreakdown {
                coverage: Some(92),
                density: 84,
                trust: 86,
                study_fit: 90,
                queryless_mode: false,
            },
            delivers: vec!["Cobre: vector, database".into()],
            warnings: vec![],
            why_passed: vec!["Exemplos de código".into()],
            excerpts: vec![MatchedExcerpt {
                concept: "vector".into(),
                text: "A vector database indexes embeddings.".into(),
                timestamp: None,
            }],
            extracted_text_preview: "A vector database indexes embeddings.".into(),
        };
        let card_json = serde_json::to_string(&card).unwrap();
        assert!(card_json.contains("\"estimatedLabel\":\"12 min\""));
        assert!(card_json.contains("\"querylessMode\":false"));
    }

    #[test]
    fn batch_models_serialize_camel_case() {
        let req = BatchInspectRequest {
            raw_input: "https://example.com/a\nhttps://example.com/b".into(),
            must_have: Some("rust".into()),
            language: LanguageFilter::Both,
            level: DifficultyLevel::Any,
            min_score: 60,
            skip_already_saved: true,
            auto_save_collection: Some("Rust".into()),
        };
        let req_json = serde_json::to_string(&req).unwrap();
        assert!(req_json.contains("\"rawInput\":"));
        assert!(req_json.contains("\"minScore\":60"));
        assert!(req_json.contains("\"skipAlreadySaved\":true"));
        assert!(req_json.contains("\"autoSaveCollection\":\"Rust\""));

        let res = BatchInspectResponse {
            response: SearchResponse {
                query: "Lote (2 links)".into(),
                expanded_queries: vec![],
                approved: vec![],
                discarded: vec![],
                warnings: vec![],
                elapsed_ms: 420,
            },
            total_extracted: 2,
            skipped_duplicates: 1,
            skipped_already_saved: 0,
            truncated_count: 0,
            auto_saved_count: 1,
            auto_save_collection: Some("Rust".into()),
        };
        let res_json = serde_json::to_string(&res).unwrap();
        assert!(res_json.contains("\"totalExtracted\":2"));
        assert!(res_json.contains("\"skippedDuplicates\":1"));
        assert!(res_json.contains("\"skippedAlreadySaved\":0"));
        assert!(res_json.contains("\"truncatedCount\":0"));
        assert!(res_json.contains("\"autoSavedCount\":1"));
    }

    #[test]
    fn watch_models_serialize_camel_case() {
        let req = CreateWatchRequest {
            label: Some("Rust Async".into()),
            query: "rust async tokio".into(),
            must_have: Some("channels".into()),
            formats: vec![MaterialFormat::Guide],
            language: LanguageFilter::Both,
            level: DifficultyLevel::Intermediate,
            min_score: 75,
            interval_hours: 24,
            auto_save_collection: Some("Rust".into()),
            seed_urls: vec!["https://tokio.rs".into()],
            mark_checked_now: true,
        };
        let json = serde_json::to_string(&req).unwrap();
        assert!(json.contains("\"intervalHours\":24"));
        assert!(json.contains("\"seedUrls\":[\"https://tokio.rs\"]"));
        assert!(json.contains("\"markCheckedNow\":true"));

        let run = WatchRunResult {
            watch_id: "w1".into(),
            watch_label: "Rust Async".into(),
            checked_at: Some("2026-12-08T12:00:00Z".into()),
            new_findings_count: 2,
            auto_saved_count: 1,
            total_approved_in_search: 5,
            error: None,
        };
        let run_json = serde_json::to_string(&run).unwrap();
        assert!(run_json.contains("\"newFindingsCount\":2"));
        assert!(run_json.contains("\"totalApprovedInSearch\":5"));
    }

    #[test]
    fn phase3_models_serialize_camel_case() {
        let view = AppSettingsView {
            ai_provider: AiProvider::OpenaiCompatible,
            ai_base_url: "https://api.openai.com/v1".into(),
            ai_model: "gpt-4o-mini".into(),
            has_api_key: true,
            api_key_mask: Some("sk-...9999".into()),
            export_dir: "C:\\Notas".into(),
            export_style: ExportStyle::Obsidian,
            providers: std::collections::BTreeMap::new(),
        };
        let json = serde_json::to_string(&view).unwrap();
        assert!(json.contains("\"aiProvider\":\"openaiCompatible\""));
        assert!(json.contains("\"hasApiKey\":true"));
        assert!(json.contains("\"exportStyle\":\"obsidian\""));

        let trail = StudyTrail {
            collection: "Rust".into(),
            total_items: 1,
            completed_items: 0,
            total_estimated_minutes: 20,
            steps: vec![StudyTrailStep {
                order: 1,
                stage: TrailStage::Fundamentals,
                stage_label: "Fundamentos".into(),
                shelf_item_id: "s1".into(),
                title: "Guia Rust".into(),
                format: MaterialFormat::Guide,
                score: 90,
                status: ShelfStatus::ToStudy,
                estimated_label: "20 min".into(),
                estimated_minutes: Some(20),
                rationale: "Comece pelos fundamentos".into(),
            }],
            ai_guidance: None,
            ai_warning: Some("IA indisponível".into()),
        };
        let trail_json = serde_json::to_string(&trail).unwrap();
        assert!(trail_json.contains("\"totalEstimatedMinutes\":20"));
        assert!(trail_json.contains("\"aiWarning\":\"IA indisponível\""));
    }

    #[test]
    fn repo_dissector_models_serialize_camel_case() {
        let dissection = RepoDissection {
            name: "crivo".into(),
            source_kind: RepoSourceKind::Local,
            source_label: "D:\\crivo".into(),
            description: Some("Study radar".into()),
            stack: vec!["Rust".into(), "React".into()],
            total_source_files: 12,
            analyzed_files: 12,
            test_files_count: 2,
            total_loc: 1400,
            is_partial_analysis: false,
            modules: vec![RepoModuleSummary {
                path: "src".into(),
                file_count: 10,
                loc: Some(1200),
                primary_language: "Rust".into(),
            }],
            reading_order: vec![RepoReadingStep {
                order: 1,
                phase: ReadingPhase::Entry,
                phase_label: "Entrada".into(),
                path: "src/main.rs".into(),
                language: "Rust".into(),
                loc: 80,
                in_degree: 0,
                out_degree: 3,
                importance_score: 88,
                key_symbols: vec!["fn main".into()],
                imports: vec!["src/engine.rs".into()],
                imported_by: vec![],
                why_read: "Ponto de entrada".into(),
                preview_lines: "fn main() {}".into(),
                source_url: None,
            }],
            warnings: vec![],
            elapsed_ms: 15,
        };
        let json = serde_json::to_string(&dissection).unwrap();
        assert!(json.contains("\"sourceKind\":\"local\""));
        assert!(json.contains("\"isPartialAnalysis\":false"));
        assert!(json.contains("\"readingOrder\":["));
        assert!(json.contains("\"phaseLabel\":\"Entrada\""));
        assert!(json.contains("\"keySymbols\":[\"fn main\"]"));
        assert!(json.contains("\"importedBy\":[]"));
        assert!(json.contains("\"primaryLanguage\":\"Rust\""));
    }
}
