import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AmbientCanvas } from "./components/AmbientCanvas";
import { BootSplash } from "./components/BootSplash";
import { DetailDrawer } from "./components/DetailDrawer";
import { EstanteView } from "./components/EstanteView";
import { RadarView } from "./components/RadarView";
import { Sidebar, type ActiveView } from "./components/Sidebar";
import { VigiasView } from "./components/VigiasView";
import { canonicalizeUrl } from "./lib/batchUrls";
import {
  buildAiPrompt,
  copyToClipboard,
  createWatch,
  deleteShelfItem,
  deleteWatch,
  inspectBatch,
  inspectUrl,
  listCollections,
  listShelf,
  listWatches,
  listWatchFindings,
  markAllFindingsSeen,
  onTelemetry,
  openExternalUrl,
  runDueWatches,
  runWatch,
  saveAiVerdict,
  saveBatchToShelf,
  saveToShelf,
  searchMaterials,
  updateFindingStatus,
  updateShelfItem,
  updateWatch,
} from "./lib/tauri";
import type {
  AiPromptBundle,
  BatchInspectRequest,
  BatchSummaryMeta,
  CollectionSummary,
  CreateWatchRequest,
  DifficultyLevel,
  LanguageFilter,
  MaterialCard,
  RadarWatch,
  SearchRequest,
  SearchResponse,
  ShelfItem,
  ShelfStatus,
  TelemetryEvent,
  UpdateWatchRequest,
  WatchFinding,
} from "./types/crivo";

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>("radar");
  const [renderedView, setRenderedView] = useState<ActiveView>("radar");
  const [tabExiting, setTabExiting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [events, setEvents] = useState<TelemetryEvent[]>([]);
  const [response, setResponse] = useState<SearchResponse | null>(null);
  const [batchMeta, setBatchMeta] = useState<BatchSummaryMeta | null>(null);
  const [lastSearchRequest, setLastSearchRequest] =
    useState<SearchRequest | null>(null);
  const [lastGoal, setLastGoal] = useState("");
  const [drawerGoal, setDrawerGoal] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [shelfItems, setShelfItems] = useState<ShelfItem[]>([]);
  const [collections, setCollections] = useState<CollectionSummary[]>([]);
  const [watches, setWatches] = useState<RadarWatch[]>([]);
  const [watchFindings, setWatchFindings] = useState<WatchFinding[]>([]);
  const [watchScanning, setWatchScanning] = useState(false);
  const [runningWatchId, setRunningWatchId] = useState<string | null>(null);
  const [drawerCard, setDrawerCard] = useState<MaterialCard | null>(null);
  const [compareCards, setCompareCards] = useState<MaterialCard[] | undefined>(
    undefined
  );
  const [toast, setToast] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tabTimerRef = useRef<number | null>(null);

  const switchView = useCallback((next: ActiveView) => {
    setActiveView((curr) => {
      if (curr === next) return curr;
      if (tabTimerRef.current !== null) {
        window.clearTimeout(tabTimerRef.current);
        tabTimerRef.current = null;
      }
      const reduced =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduced) {
        setTabExiting(false);
        setRenderedView(next);
      } else {
        setTabExiting(true);
        tabTimerRef.current = window.setTimeout(() => {
          setRenderedView(next);
          setTabExiting(false);
          tabTimerRef.current = null;
        }, 120);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (tabTimerRef.current !== null) {
        window.clearTimeout(tabTimerRef.current);
      }
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const refreshShelf = useCallback(async () => {
    try {
      const [items, cols] = await Promise.all([listShelf(), listCollections()]);
      setShelfItems(items);
      setCollections(cols);
    } catch {
      // Ignore outside Tauri runtime (e.g. unit test environment)
    }
  }, []);

  const refreshWatches = useCallback(async () => {
    try {
      const [wList, fList] = await Promise.all([
        listWatches(),
        listWatchFindings(null, false),
      ]);
      setWatches(wList);
      setWatchFindings(fList);
    } catch {
      // Ignore outside Tauri runtime
    }
  }, []);

  useEffect(() => {
    void refreshShelf();
    void refreshWatches();
  }, [refreshShelf, refreshWatches]);

  // Silent overdue watch check on app startup (disabled in unit tests)
  useEffect(() => {
    const mode = (import.meta as unknown as { env?: { MODE?: string } }).env
      ?.MODE;
    if (mode === "test") return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      setWatchScanning(true);
      try {
        const results = await runDueWatches(false);
        if (cancelled) return;
        const totalNew = results.reduce(
          (acc, r) => acc + r.newFindingsCount,
          0
        );
        const totalAutoSaved = results.reduce(
          (acc, r) => acc + r.autoSavedCount,
          0
        );
        if (results.length > 0) {
          await refreshWatches();
        }
        if (totalAutoSaved > 0) {
          await refreshShelf();
        }
        if (totalNew > 0) {
          showToast(
            `Vigias encontraram ${totalNew} ${
              totalNew === 1 ? "novidade" : "novidades"
            }`
          );
        }
      } catch {
        // Ignore outside Tauri runtime
      } finally {
        if (!cancelled) setWatchScanning(false);
      }
    }, 1500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [refreshShelf, refreshWatches, showToast]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void onTelemetry((ev) => {
      setEvents((prev) => [...prev, ev]);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  // Global CLI keyboard shortcuts: `/` focuses search, `1`/`2` switch tabs, `Esc` closes drawer
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;

      if (e.key === "Escape") {
        setDrawerCard(null);
        setCompareCards(undefined);
        return;
      }

      if (isTyping) return;

      if (e.key === "/") {
        e.preventDefault();
        switchView("radar");
        window.setTimeout(() => searchInputRef.current?.focus(), 140);
      } else if (e.key === "1") {
        switchView("radar");
      } else if (e.key === "2") {
        switchView("estante");
      } else if (e.key === "3") {
        switchView("vigias");
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [switchView]);

  const savedUrls = useMemo(
    () => new Set(shelfItems.map((i) => canonicalizeUrl(i.url))),
    [shelfItems]
  );

  const activeShelfItem = useMemo(() => {
    if (!drawerCard) return null;
    const key = canonicalizeUrl(drawerCard.url);
    return shelfItems.find((i) => canonicalizeUrl(i.url) === key) ?? null;
  }, [drawerCard, shelfItems]);

  const unreadFindingsCount = useMemo(
    () => watchFindings.filter((f) => f.status === "new").length,
    [watchFindings]
  );

  async function handleSearch(req: SearchRequest) {
    setLoading(true);
    setError(null);
    setEvents([]);
    setLastGoal(req.mustHave ? `${req.query} (${req.mustHave})` : req.query);
    try {
      const res = await searchMaterials(req);
      setBatchMeta(null);
      setLastSearchRequest(req);
      setResponse(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleInspectUrl(
    url: string,
    mustHave: string | null,
    language: LanguageFilter,
    level: DifficultyLevel
  ) {
    setLoading(true);
    setError(null);
    setEvents([]);
    setLastGoal(mustHave ?? `Inspeção direta: ${url}`);
    try {
      const card = await inspectUrl(url, mustHave, language, level);
      setBatchMeta(null);
      setLastSearchRequest(null);
      setResponse({
        query: url,
        expandedQueries: [url],
        approved: [card],
        discarded: [],
        warnings: [],
        elapsedMs: 0,
      });
      setDrawerGoal(mustHave ?? `Inspeção direta: ${url}`);
      setDrawerCard(card);
      setCompareCards(undefined);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleInspectBatch(req: BatchInspectRequest) {
    setLoading(true);
    setError(null);
    setEvents([]);
    setLastGoal(req.mustHave ? `Lote: ${req.mustHave}` : "Crivo em lote");
    try {
      const res = await inspectBatch(req);
      setLastSearchRequest(null);
      setResponse(res.response);
      const inspectedCount =
        res.response.approved.length + res.response.discarded.length;
      const suggestedCollection =
        res.autoSaveCollection ||
        req.autoSaveCollection?.trim() ||
        req.mustHave?.trim() ||
        "Gerais";
      setBatchMeta({
        totalExtracted: res.totalExtracted,
        inspectedCount,
        skippedDuplicates: res.skippedDuplicates,
        skippedAlreadySaved: res.skippedAlreadySaved,
        truncatedCount: res.truncatedCount,
        minScore: req.minScore,
        autoSavedCount: res.autoSavedCount,
        autoSaveCollection: res.autoSaveCollection,
        suggestedCollection,
      });
      if (res.autoSavedCount > 0 && res.autoSaveCollection) {
        await refreshShelf();
        showToast(
          `${res.autoSavedCount} ${
            res.autoSavedCount === 1 ? "material salvo" : "materiais salvos"
          } em #${res.autoSaveCollection}`
        );
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveBatch(cards: MaterialCard[], collection = "Gerais") {
    if (cards.length === 0) return;
    const col = collection.trim() || "Gerais";
    try {
      await saveBatchToShelf(cards, col);
      await refreshShelf();
      showToast(
        `${cards.length} ${
          cards.length === 1 ? "material salvo" : "materiais salvos"
        } em #${col}`
      );
    } catch (err) {
      showToast(`Erro ao salvar lote: ${String(err)}`);
    }
  }

  async function handleRunWatch(id: string) {
    setRunningWatchId(id);
    setWatchScanning(true);
    try {
      const res = await runWatch(id);
      await refreshWatches();
      if (res.autoSavedCount > 0) {
        await refreshShelf();
      }
      if (res.error) {
        showToast(`Vigia "${res.watchLabel}": ${res.error}`);
      } else if (res.newFindingsCount > 0) {
        showToast(
          `"${res.watchLabel}": ${res.newFindingsCount} ${
            res.newFindingsCount === 1 ? "novidade" : "novidades"
          }`
        );
      } else {
        showToast(`"${res.watchLabel}": nenhuma novidade nova`);
      }
    } catch (err) {
      showToast(`Erro ao verificar vigia: ${String(err)}`);
    } finally {
      setRunningWatchId(null);
      setWatchScanning(false);
    }
  }

  async function handleRunAllWatches() {
    setWatchScanning(true);
    try {
      const results = await runDueWatches(true);
      await refreshWatches();
      const totalNew = results.reduce((acc, r) => acc + r.newFindingsCount, 0);
      const totalAutoSaved = results.reduce(
        (acc, r) => acc + r.autoSavedCount,
        0
      );
      const failedCount = results.filter((r) => Boolean(r.error)).length;
      if (totalAutoSaved > 0) {
        await refreshShelf();
      }
      if (results.length === 0) {
        showToast("Nenhum vigia ativo para verificar");
      } else if (failedCount === results.length) {
        showToast(
          failedCount === 1
            ? `Vigia "${results[0].watchLabel}" falhou: ${results[0].error}`
            : `${failedCount} vigias falharam ao consultar fontes`
        );
      } else if (totalNew > 0) {
        showToast(
          failedCount > 0
            ? `${totalNew} ${
                totalNew === 1 ? "novidade encontrada" : "novidades encontradas"
              } (${failedCount} ${
                failedCount === 1 ? "vigia falhou" : "vigias falharam"
              })`
            : `Vigias encontraram ${totalNew} ${
                totalNew === 1 ? "novidade" : "novidades"
              }`
        );
      } else if (failedCount > 0) {
        showToast(
          `${failedCount} ${
            failedCount === 1 ? "vigia falhou" : "vigias falharam"
          } ao consultar fontes`
        );
      } else {
        showToast("Todos os vigias verificados · nenhuma novidade");
      }
    } catch (err) {
      showToast(`Erro ao verificar vigias: ${String(err)}`);
    } finally {
      setWatchScanning(false);
    }
  }

  async function handleCreateWatchFromSearch(
    req: SearchRequest,
    seedUrls: string[]
  ) {
    try {
      await createWatch({
        label: null,
        query: req.query,
        mustHave: req.mustHave,
        formats: req.formats,
        language: req.language,
        level: req.level,
        minScore: 75,
        intervalHours: 24,
        autoSaveCollection: null,
        seedUrls,
        markCheckedNow: true,
      });
      await refreshWatches();
      showToast(`Vigia criado para "${req.query}" · verificará a cada 24h`);
    } catch (err) {
      showToast(`Erro ao criar vigia: ${String(err)}`);
    }
  }

  async function handleCreateWatch(req: CreateWatchRequest) {
    try {
      const created = await createWatch(req);
      await refreshWatches();
      showToast(`Vigia "${created.label}" criado · buscando novidades...`);
      await handleRunWatch(created.id);
    } catch (err) {
      showToast(`Erro ao criar vigia: ${String(err)}`);
    }
  }

  async function handleUpdateWatch(id: string, req: UpdateWatchRequest) {
    try {
      await updateWatch(id, req);
      await refreshWatches();
      showToast("Vigia atualizado");
    } catch (err) {
      showToast(`Erro ao atualizar vigia: ${String(err)}`);
    }
  }

  async function handleDeleteWatch(id: string) {
    try {
      await deleteWatch(id);
      await refreshWatches();
      showToast("Vigia removido");
    } catch (err) {
      showToast(`Erro ao remover vigia: ${String(err)}`);
    }
  }

  async function handleSaveFindingToShelf(
    finding: WatchFinding,
    collection: string
  ) {
    const col = collection.trim() || "Gerais";
    try {
      await saveToShelf(finding.card, col);
      await updateFindingStatus(finding.id, "saved");
      await Promise.all([refreshShelf(), refreshWatches()]);
      showToast(`Salvo em #${col}`);
    } catch (err) {
      showToast(`Erro ao salvar achado: ${String(err)}`);
    }
  }

  async function handleDismissFinding(id: string) {
    try {
      await updateFindingStatus(id, "dismissed");
      await refreshWatches();
    } catch (err) {
      showToast(`Erro ao dispensar achado: ${String(err)}`);
    }
  }

  async function handleMarkAllFindingsSeen(watchId: string | null) {
    try {
      const count = await markAllFindingsSeen(watchId);
      await refreshWatches();
      if (count > 0) {
        showToast(
          `${count} ${count === 1 ? "novidade marcada" : "novidades marcadas"} como vista`
        );
      }
    } catch (err) {
      showToast(`Erro ao limpar novidades: ${String(err)}`);
    }
  }

  async function handleSaveToShelf(card: MaterialCard, collection = "Gerais") {
    try {
      await saveToShelf(card, collection);
      await refreshShelf();
      showToast(`Salvo em #${collection}`);
    } catch (err) {
      showToast(`Erro ao salvar: ${String(err)}`);
    }
  }

  async function handleUpdateShelfItem(
    id: string,
    status: ShelfStatus | null,
    collection: string | null,
    notes: string | null
  ) {
    try {
      await updateShelfItem(id, status, collection, notes);
      await refreshShelf();
    } catch (err) {
      showToast(`Erro ao atualizar: ${String(err)}`);
    }
  }

  async function handleDeleteShelfItem(id: string) {
    try {
      await deleteShelfItem(id);
      await refreshShelf();
      setDrawerCard(null);
      showToast("Removido da Estante");
    } catch (err) {
      showToast(`Erro ao remover: ${String(err)}`);
    }
  }

  async function handleCopyAiPrompt(
    goal: string,
    cards: MaterialCard[]
  ): Promise<AiPromptBundle> {
    try {
      const bundle = await buildAiPrompt(goal, cards);
      await copyToClipboard(bundle.prompt);
      showToast("Prompt copiado para a área de transferência");
      return bundle;
    } catch (err) {
      showToast(`Erro ao copiar prompt: ${String(err)}`);
      throw err;
    }
  }

  async function handleSaveVerdict(cards: MaterialCard[], verdict: string) {
    try {
      await saveAiVerdict(cards, verdict);
      await refreshShelf();
      showToast("Veredito da IA salvo na Estante");
    } catch (err) {
      showToast(`Erro ao salvar veredito: ${String(err)}`);
      throw err;
    }
  }

  const hasResultsOnScreen =
    renderedView === "radar" && (response?.approved.length ?? 0) > 0;

  return (
    <div className="min-h-screen flex bg-[var(--bg)] text-[var(--fg)] relative">
      <BootSplash />
      <AmbientCanvas
        hasResults={hasResultsOnScreen}
        searching={loading}
        searchQuery={lastGoal}
        telemetryEvents={events}
      />

      <Sidebar
        activeView={activeView}
        onSelectView={switchView}
        shelfCount={shelfItems.length}
        scanning={loading}
        watchUnreadCount={unreadFindingsCount}
        watchScanning={watchScanning}
        shelfItems={shelfItems}
        collections={collections}
        lastResponse={response}
        telemetryEvents={events}
      />

      <main className="relative z-[1] flex-1 min-w-0 h-screen overflow-y-auto px-8 py-7">
        <div
          key={renderedView}
          className={`max-w-[1440px] mx-auto ${
            tabExiting ? "tab-fade-exit" : "animate-tab-enter"
          }`}
        >
          {renderedView === "radar" ? (
            <RadarView
              loading={loading}
              events={events}
              response={response}
              error={error}
              savedUrls={savedUrls}
              batchMeta={batchMeta}
              collections={collections.map((c) => c.name)}
              lastSearchRequest={lastSearchRequest}
              existingWatches={watches}
              drawerOpen={Boolean(drawerCard || (compareCards?.length ?? 0) >= 2)}
              searchInputRef={searchInputRef}
              onSearch={handleSearch}
              onInspectUrl={handleInspectUrl}
              onInspectBatch={handleInspectBatch}
              onSaveBatch={handleSaveBatch}
              onCreateWatchFromSearch={handleCreateWatchFromSearch}
              onOpenCard={(card) => {
                setCompareCards(undefined);
                setDrawerGoal(lastGoal);
                setDrawerCard(card);
              }}
              onSaveCard={(card) => void handleSaveToShelf(card, "Gerais")}
              onCompareWithAi={(cards) => {
                setDrawerCard(null);
                setDrawerGoal(lastGoal);
                setCompareCards(cards);
              }}
              onOpenExternal={(url) => void openExternalUrl(url)}
            />
          ) : renderedView === "estante" ? (
            <EstanteView
              items={shelfItems}
              collections={collections}
              drawerOpen={Boolean(drawerCard || (compareCards?.length ?? 0) >= 2)}
              onOpenItem={(item) => {
                setCompareCards(undefined);
                setDrawerGoal(`Estudar material salvo em #${item.collection}`);
                setDrawerCard(item.card);
              }}
              onStatusChange={(id, st) =>
                void handleUpdateShelfItem(id, st, null, null)
              }
              onOpenExternal={(url) => void openExternalUrl(url)}
            />
          ) : (
            <VigiasView
              watches={watches}
              findings={watchFindings}
              collections={collections.map((c) => c.name)}
              savedUrls={savedUrls}
              scanning={watchScanning}
              runningWatchId={runningWatchId}
              drawerOpen={Boolean(drawerCard || (compareCards?.length ?? 0) >= 2)}
              onCreateWatch={handleCreateWatch}
              onUpdateWatch={handleUpdateWatch}
              onDeleteWatch={handleDeleteWatch}
              onRunWatch={handleRunWatch}
              onRunAllWatches={handleRunAllWatches}
              onSaveFindingToShelf={handleSaveFindingToShelf}
              onDismissFinding={handleDismissFinding}
              onMarkAllSeen={handleMarkAllFindingsSeen}
              onOpenFindingDetail={(finding) => {
                setCompareCards(undefined);
                setDrawerGoal(`Vigia: ${finding.watchLabel}`);
                setDrawerCard(finding.card);
              }}
              onOpenExternal={(url) => void openExternalUrl(url)}
            />
          )}
        </div>
      </main>

      <DetailDrawer
        card={drawerCard}
        compareCards={compareCards}
        shelfItem={activeShelfItem}
        collections={collections.map((c) => c.name)}
        goal={drawerGoal}
        onClose={() => {
          setDrawerCard(null);
          setCompareCards(undefined);
        }}
        onOpenExternal={(url) => void openExternalUrl(url)}
        onSaveToShelf={handleSaveToShelf}
        onUpdateShelfItem={handleUpdateShelfItem}
        onDeleteShelfItem={handleDeleteShelfItem}
        onCopyAiPrompt={handleCopyAiPrompt}
        onSaveVerdict={handleSaveVerdict}
      />

      {toast && (
        <div
          role="status"
          className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-[10px] surface-raised border-[rgba(212,175,99,0.3)] text-[13px] text-[var(--fg)] shadow-[0_12px_32px_rgba(0,0,0,0.45)] flex items-center gap-2"
        >
          <span className="text-[var(--accent)] text-[10px]">●</span>
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
