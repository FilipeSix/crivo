import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  AiAnalysisMode,
  AiAnalysisResult,
  AiConnectionTestResult,
  AiPromptBundle,
  AppSettingsView,
  BatchInspectRequest,
  BatchInspectResponse,
  CollectionSummary,
  CreateWatchRequest,
  DifficultyLevel,
  ExportMarkdownResult,
  FindingStatus,
  LanguageFilter,
  MaterialCard,
  RadarWatch,
  RepoDissection,
  SaveAppSettingsRequest,
  SearchRequest,
  SearchResponse,
  ShelfItem,
  ShelfStatus,
  StudyTrail,
  TelemetryEvent,
  UpdateWatchRequest,
  WatchFinding,
  WatchRunResult,
} from "../types/crivo";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function searchMaterials(request: SearchRequest): Promise<SearchResponse> {
  return invoke<SearchResponse>("search_materials", { request });
}

export async function inspectUrl(
  url: string,
  mustHave: string | null,
  language: LanguageFilter,
  level: DifficultyLevel
): Promise<MaterialCard> {
  return invoke<MaterialCard>("inspect_url", {
    url,
    mustHave,
    language,
    level,
  });
}

export async function inspectBatch(
  request: BatchInspectRequest
): Promise<BatchInspectResponse> {
  return invoke<BatchInspectResponse>("inspect_batch", { request });
}

export async function listShelf(
  collection: string | null = null,
  status: ShelfStatus | null = null,
  query: string | null = null
): Promise<ShelfItem[]> {
  return invoke<ShelfItem[]>("list_shelf", { collection, status, query });
}

export async function listCollections(): Promise<CollectionSummary[]> {
  return invoke<CollectionSummary[]>("list_collections");
}

export async function saveToShelf(
  card: MaterialCard,
  collection: string
): Promise<ShelfItem> {
  return invoke<ShelfItem>("save_to_shelf", { card, collection });
}

export async function saveBatchToShelf(
  cards: MaterialCard[],
  collection: string
): Promise<ShelfItem[]> {
  return invoke<ShelfItem[]>("save_batch_to_shelf", { cards, collection });
}

export async function updateShelfItem(
  id: string,
  status: ShelfStatus | null,
  collection: string | null,
  notes: string | null
): Promise<ShelfItem> {
  return invoke<ShelfItem>("update_shelf_item", {
    id,
    status,
    collection,
    notes,
  });
}

export async function deleteShelfItem(id: string): Promise<void> {
  return invoke<void>("delete_shelf_item", { id });
}

export async function buildAiPrompt(
  goal: string,
  cards: MaterialCard[],
  mode?: AiAnalysisMode
): Promise<AiPromptBundle> {
  return invoke<AiPromptBundle>(
    "build_ai_prompt",
    mode ? { goal, cards, mode } : { goal, cards }
  );
}

export async function saveAiVerdict(
  cards: MaterialCard[],
  verdict: string
): Promise<ShelfItem[]> {
  return invoke<ShelfItem[]>("save_ai_verdict", { cards, verdict });
}

export async function getAppSettings(): Promise<AppSettingsView> {
  return invoke<AppSettingsView>("get_app_settings");
}

export async function saveAppSettings(
  request: SaveAppSettingsRequest
): Promise<AppSettingsView> {
  return invoke<AppSettingsView>("save_app_settings", { request });
}

export async function testAiConnection(
  request: SaveAppSettingsRequest | null = null
): Promise<AiConnectionTestResult> {
  return invoke<AiConnectionTestResult>("test_ai_connection", { request });
}

export async function analyzeWithAi(
  goal: string,
  cards: MaterialCard[],
  mode: AiAnalysisMode,
  autoSaveVerdict = true
): Promise<AiAnalysisResult> {
  return invoke<AiAnalysisResult>("analyze_with_ai", {
    goal,
    cards,
    mode,
    autoSaveVerdict,
  });
}

export async function buildStudyTrail(
  collection: string | null = null,
  useAi = false
): Promise<StudyTrail> {
  return invoke<StudyTrail>("build_study_trail", { collection, useAi });
}

export async function exportShelfMarkdown(
  collection: string | null = null
): Promise<ExportMarkdownResult> {
  return invoke<ExportMarkdownResult>("export_shelf_markdown", { collection });
}

export async function openExportFolder(
  path: string | null = null
): Promise<void> {
  return invoke<void>("open_export_folder", { path });
}

export async function dissectRepository(target: string): Promise<RepoDissection> {
  return invoke<RepoDissection>("dissect_repository", { target });
}

export async function revealRepoFile(relativePath: string): Promise<void> {
  return invoke<void>("reveal_repo_file", { relativePath });
}

export async function buildRepoAiPrompt(
  dissection: RepoDissection
): Promise<AiPromptBundle> {
  return invoke<AiPromptBundle>("build_repo_ai_prompt", { dissection });
}

export async function explainRepoWithAi(
  dissection: RepoDissection
): Promise<AiAnalysisResult> {
  return invoke<AiAnalysisResult>("explain_repo_with_ai", { dissection });
}

export async function listWatches(): Promise<RadarWatch[]> {
  return invoke<RadarWatch[]>("list_watches");
}

export async function createWatch(
  request: CreateWatchRequest
): Promise<RadarWatch> {
  return invoke<RadarWatch>("create_watch", { request });
}

export async function updateWatch(
  id: string,
  request: UpdateWatchRequest
): Promise<RadarWatch> {
  return invoke<RadarWatch>("update_watch", { id, request });
}

export async function deleteWatch(id: string): Promise<void> {
  return invoke<void>("delete_watch", { id });
}

export async function listWatchFindings(
  watchId: string | null = null,
  includeDismissed = false
): Promise<WatchFinding[]> {
  return invoke<WatchFinding[]>("list_watch_findings", {
    watchId,
    includeDismissed,
  });
}

export async function updateFindingStatus(
  id: string,
  status: FindingStatus
): Promise<WatchFinding> {
  return invoke<WatchFinding>("update_finding_status", { id, status });
}

export async function markAllFindingsSeen(
  watchId: string | null = null
): Promise<number> {
  return invoke<number>("mark_all_findings_seen", { watchId });
}

export async function runWatch(id: string): Promise<WatchRunResult> {
  return invoke<WatchRunResult>("run_watch", { id });
}

export async function runDueWatches(
  forceAll = false
): Promise<WatchRunResult[]> {
  return invoke<WatchRunResult[]>("run_due_watches", { forceAll });
}

export async function onTelemetry(
  handler: (event: TelemetryEvent) => void
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return listen<TelemetryEvent>("crivo://telemetry", (ev) => {
    handler(ev.payload);
  });
}

export async function copyToClipboard(text: string): Promise<void> {
  if (isTauriRuntime()) {
    await writeText(text);
    return;
  }
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await openUrl(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}
