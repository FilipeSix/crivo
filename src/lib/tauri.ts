import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  AiPromptBundle,
  BatchInspectRequest,
  BatchInspectResponse,
  CollectionSummary,
  DifficultyLevel,
  LanguageFilter,
  MaterialCard,
  SearchRequest,
  SearchResponse,
  ShelfItem,
  ShelfStatus,
  TelemetryEvent,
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
  cards: MaterialCard[]
): Promise<AiPromptBundle> {
  return invoke<AiPromptBundle>("build_ai_prompt", { goal, cards });
}

export async function saveAiVerdict(
  cards: MaterialCard[],
  verdict: string
): Promise<ShelfItem[]> {
  return invoke<ShelfItem[]>("save_ai_verdict", { cards, verdict });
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
