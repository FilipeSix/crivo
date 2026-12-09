export type MaterialFormat = "video" | "pdf" | "guide" | "course";
export type LanguageFilter = "both" | "pt" | "en";
export type DifficultyLevel = "any" | "beginner" | "intermediate" | "advanced";
export type ShelfStatus = "toStudy" | "studying" | "done";
export type TelemetryStatus = "scan" | "fetch" | "parse" | "ok" | "warn" | "skip";

export interface SearchRequest {
  query: string;
  mustHave: string | null;
  formats: MaterialFormat[];
  language: LanguageFilter;
  level: DifficultyLevel;
}

export interface MatchedExcerpt {
  concept: string;
  text: string;
  timestamp: string | null;
}

export interface ScoreBreakdown {
  coverage: number | null;
  density: number;
  trust: number;
  studyFit: number;
  querylessMode: boolean;
}

export interface MaterialCard {
  id: string;
  url: string;
  title: string;
  format: MaterialFormat;
  language: string;
  sourceLabel: string;
  authorOrChannel: string | null;
  publishedYear: number | null;
  estimatedLabel: string;
  isFree: boolean;
  score: number;
  breakdown: ScoreBreakdown;
  delivers: string[];
  warnings: string[];
  whyPassed: string[];
  excerpts: MatchedExcerpt[];
  extractedTextPreview: string;
}

export interface DiscardedMaterial {
  url: string;
  title: string;
  format: MaterialFormat;
  sourceLabel: string;
  score: number;
  reason: string;
}

export interface SearchResponse {
  query: string;
  expandedQueries: string[];
  approved: MaterialCard[];
  discarded: DiscardedMaterial[];
  warnings: string[];
  elapsedMs: number;
}

export interface TelemetryEvent {
  sourceId: string;
  status: TelemetryStatus;
  message: string;
  progress: number;
  timestampMs: number;
}

export interface ShelfItem {
  id: string;
  url: string;
  collection: string;
  status: ShelfStatus;
  notes: string;
  aiVerdict: string | null;
  card: MaterialCard;
  createdAt: string;
  updatedAt: string;
}

export interface CollectionSummary {
  name: string;
  total: number;
  done: number;
  studying: number;
}

export interface AiPromptBundle {
  prompt: string;
  charCount: number;
  itemCount: number;
  truncated: boolean;
}

export interface BatchInspectRequest {
  rawInput: string;
  mustHave: string | null;
  language: LanguageFilter;
  level: DifficultyLevel;
  minScore: number;
  skipAlreadySaved: boolean;
  autoSaveCollection: string | null;
}

export interface BatchInspectResponse {
  response: SearchResponse;
  totalExtracted: number;
  skippedDuplicates: number;
  skippedAlreadySaved: number;
  truncatedCount: number;
  autoSavedCount: number;
  autoSaveCollection: string | null;
}

export interface BatchSummaryMeta {
  totalExtracted: number;
  inspectedCount: number;
  skippedDuplicates: number;
  skippedAlreadySaved: number;
  truncatedCount: number;
  minScore: number;
  autoSavedCount: number;
  autoSaveCollection: string | null;
  suggestedCollection: string;
}

export type FindingStatus = "new" | "saved" | "dismissed";

export interface RadarWatch {
  id: string;
  label: string;
  query: string;
  mustHave: string | null;
  formats: MaterialFormat[];
  language: LanguageFilter;
  level: DifficultyLevel;
  minScore: number;
  intervalHours: number;
  autoSaveCollection: string | null;
  enabled: boolean;
  lastCheckedAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  newFindingsCount: number;
  totalSeenCount: number;
}

export interface WatchFinding {
  id: string;
  watchId: string;
  watchLabel: string;
  url: string;
  status: FindingStatus;
  foundAt: string;
  card: MaterialCard;
  autoSavedCollection: string | null;
}

export interface CreateWatchRequest {
  label: string | null;
  query: string;
  mustHave: string | null;
  formats: MaterialFormat[];
  language: LanguageFilter;
  level: DifficultyLevel;
  minScore: number;
  intervalHours: number;
  autoSaveCollection: string | null;
  seedUrls: string[];
  markCheckedNow: boolean;
}

export interface UpdateWatchRequest {
  label?: string | null;
  minScore?: number | null;
  intervalHours?: number | null;
  autoSaveCollection?: string | null;
  clearAutoSave?: boolean;
  enabled?: boolean | null;
}

export interface WatchRunResult {
  watchId: string;
  watchLabel: string;
  checkedAt: string | null;
  newFindingsCount: number;
  autoSavedCount: number;
  totalApprovedInSearch: number;
  error: string | null;
}

export type AiProvider = "none" | "ollama" | "gemini" | "openaiCompatible";
export type ExportStyle = "obsidian" | "markdown";
export type AiAnalysisMode = "verdict" | "summary" | "studyPlan";

export interface ProviderConfigView {
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  apiKeyMask: string | null;
  keyOrigin: string | null;
}

export interface AppSettingsView {
  aiProvider: AiProvider;
  aiBaseUrl: string;
  aiModel: string;
  hasApiKey: boolean;
  apiKeyMask: string | null;
  exportDir: string;
  exportStyle: ExportStyle;
  providers?: Partial<Record<AiProvider, ProviderConfigView>>;
}

export interface SaveAppSettingsRequest {
  aiProvider: AiProvider;
  aiBaseUrl: string;
  aiModel: string;
  aiApiKey?: string | null;
  clearApiKey?: boolean;
  exportDir: string;
  exportStyle: ExportStyle;
}

export interface AiConnectionTestResult {
  ok: boolean;
  message: string;
  latencyMs: number;
}

export interface AiAnalysisResult {
  content: string;
  mode: AiAnalysisMode;
  provider: AiProvider;
  model: string;
  elapsedMs: number;
  savedToShelf: boolean;
}

export type TrailStage = "fundamentals" | "deepening" | "practice";

export interface StudyTrailStep {
  order: number;
  stage: TrailStage;
  stageLabel: string;
  shelfItemId: string;
  title: string;
  format: MaterialFormat;
  score: number;
  status: ShelfStatus;
  estimatedLabel: string;
  estimatedMinutes: number | null;
  rationale: string;
}

export interface StudyTrail {
  collection: string;
  totalItems: number;
  completedItems: number;
  totalEstimatedMinutes: number;
  steps: StudyTrailStep[];
  aiGuidance: string | null;
  aiWarning: string | null;
}

export interface ExportMarkdownResult {
  exportPath: string;
  indexFile: string;
  filesWritten: number;
  collectionsExported: number;
  style: ExportStyle;
}

export type RepoSourceKind = "local" | "github";
export type ReadingPhase = "entry" | "data" | "core" | "feature";

export interface RepoModuleSummary {
  path: string;
  fileCount: number;
  loc: number | null;
  primaryLanguage: string;
}

export interface RepoReadingStep {
  order: number;
  phase: ReadingPhase;
  phaseLabel: string;
  path: string;
  language: string;
  loc: number;
  inDegree: number;
  outDegree: number;
  importanceScore: number;
  keySymbols: string[];
  imports: string[];
  importedBy: string[];
  whyRead: string;
  previewLines: string;
  sourceUrl: string | null;
}

export interface RepoDissection {
  name: string;
  sourceKind: RepoSourceKind;
  sourceLabel: string;
  description: string | null;
  stack: string[];
  totalSourceFiles: number;
  analyzedFiles: number;
  testFilesCount: number;
  totalLoc: number;
  isPartialAnalysis: boolean;
  modules: RepoModuleSummary[];
  readingOrder: RepoReadingStep[];
  warnings: string[];
  elapsedMs: number;
}
