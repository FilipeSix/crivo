import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  CheckCheck,
  ExternalLink,
  Pause,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
  ScanSearch,
  Trash2,
  X,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { canonicalizeUrl } from "../lib/batchUrls";
import type {
  CreateWatchRequest,
  DifficultyLevel,
  LanguageFilter,
  MaterialFormat,
  RadarWatch,
  UpdateWatchRequest,
  WatchFinding,
} from "../types/crivo";
import { AsciiBar } from "./AsciiBar";
import { ScoreRing } from "./AsciiRadar";
import { BoxFrame } from "./BoxFrame";

interface VigiasViewProps {
  watches: RadarWatch[];
  findings: WatchFinding[];
  collections: string[];
  savedUrls: Set<string>;
  scanning: boolean;
  runningWatchId: string | null;
  drawerOpen?: boolean;
  onCreateWatch: (req: CreateWatchRequest) => Promise<void> | void;
  onUpdateWatch: (id: string, req: UpdateWatchRequest) => Promise<void> | void;
  onDeleteWatch: (id: string) => Promise<void> | void;
  onRunWatch: (id: string) => Promise<void> | void;
  onRunAllWatches: () => Promise<void> | void;
  onSaveFindingToShelf: (
    finding: WatchFinding,
    collection: string
  ) => Promise<void> | void;
  onDismissFinding: (id: string) => Promise<void> | void;
  onMarkAllSeen: (watchId: string | null) => Promise<void> | void;
  onOpenFindingDetail: (finding: WatchFinding) => void;
  onOpenExternal: (url: string) => void;
}

const FORMAT_OPTIONS: { id: MaterialFormat; label: string }[] = [
  { id: "video", label: "Vídeos" },
  { id: "pdf", label: "PDFs" },
  { id: "guide", label: "Guias" },
  { id: "course", label: "Cursos" },
];

const LANG_OPTIONS: { id: LanguageFilter; label: string }[] = [
  { id: "both", label: "PT + EN" },
  { id: "pt", label: "PT" },
  { id: "en", label: "EN" },
];

const LEVEL_OPTIONS: { id: DifficultyLevel; label: string }[] = [
  { id: "any", label: "Qualquer" },
  { id: "beginner", label: "Iniciante" },
  { id: "intermediate", label: "Intermediário" },
  { id: "advanced", label: "Avançado" },
];

const SCORE_PRESETS = [60, 75, 85] as const;

const INTERVAL_OPTIONS: { hours: number; label: string; short: string }[] = [
  { hours: 24, label: "Diário (24h)", short: "24h" },
  { hours: 168, label: "Semanal (7d)", short: "7d" },
  { hours: 0, label: "Manual", short: "manual" },
];

function pillClass(active: boolean): string {
  return active
    ? "cursor-pointer px-2.5 py-1 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent)] font-medium transition-colors"
    : "cursor-pointer px-2.5 py-1 rounded-[6px] text-[var(--dim)] hover:text-[var(--fg)] hover:bg-[rgba(242,239,233,0.05)] transition-colors";
}

function intervalShort(hours: number): string {
  if (hours === 0) return "manual";
  if (hours >= 168) return `${Math.round(hours / 24)}d`;
  return `${hours}h`;
}

function formatShort(format: MaterialFormat): string {
  switch (format) {
    case "video":
      return "vídeo";
    case "pdf":
      return "pdf";
    case "course":
      return "curso";
    default:
      return "guia";
  }
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return "nunca verificado";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "recentemente";
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 1) return "agora há pouco";
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `há ${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  return `há ${diffDays}d`;
}

export function VigiasView({
  watches,
  findings,
  collections,
  savedUrls,
  scanning,
  runningWatchId,
  drawerOpen = false,
  onCreateWatch,
  onUpdateWatch,
  onDeleteWatch,
  onRunWatch,
  onRunAllWatches,
  onSaveFindingToShelf,
  onDismissFinding,
  onMarkAllSeen,
  onOpenFindingDetail,
  onOpenExternal,
}: VigiasViewProps) {
  const [selectedWatchId, setSelectedWatchId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingWatchId, setEditingWatchId] = useState<string | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [railOffsetY, setRailOffsetY] = useState(0);
  const [saveCollection, setSaveCollection] = useState("Gerais");
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Create form state
  const [newQuery, setNewQuery] = useState("");
  const [newMustHave, setNewMustHave] = useState("");
  const [newFormats, setNewFormats] = useState<MaterialFormat[]>([]);
  const [newLanguage, setNewLanguage] = useState<LanguageFilter>("both");
  const [newLevel, setNewLevel] = useState<DifficultyLevel>("any");
  const [newMinScore, setNewMinScore] = useState<number>(75);
  const [newIntervalHours, setNewIntervalHours] = useState<number>(24);
  const [newAutoSaveEnabled, setNewAutoSaveEnabled] = useState(false);
  const [newAutoSaveCol, setNewAutoSaveCol] = useState("Gerais");
  const [submittingCreate, setSubmittingCreate] = useState(false);

  // Edit form state
  const [editLabel, setEditLabel] = useState("");
  const [editMinScore, setEditMinScore] = useState<number>(75);
  const [editIntervalHours, setEditIntervalHours] = useState<number>(24);
  const [editAutoSaveEnabled, setEditAutoSaveEnabled] = useState(false);
  const [editAutoSaveCol, setEditAutoSaveCol] = useState("Gerais");
  const [submittingEdit, setSubmittingEdit] = useState(false);

  const selectedWatch = useMemo(
    () => watches.find((w) => w.id === selectedWatchId) ?? null,
    [watches, selectedWatchId]
  );

  // If the selected watch was deleted, reset filter to "Todos"
  useEffect(() => {
    if (selectedWatchId && !watches.some((w) => w.id === selectedWatchId)) {
      setSelectedWatchId(null);
      setEditingWatchId(null);
    }
  }, [watches, selectedWatchId]);

  const visibleFindings = useMemo(() => {
    const unread = findings.filter((f) => f.status === "new");
    if (!selectedWatchId) return unread;
    return unread.filter((f) => f.watchId === selectedWatchId);
  }, [findings, selectedWatchId]);

  const totalUnread = useMemo(
    () => findings.filter((f) => f.status === "new").length,
    [findings]
  );

  useEffect(() => {
    setSelectedIndex(0);
  }, [selectedWatchId, visibleFindings.length]);

  const safeIndex =
    visibleFindings.length > 0
      ? Math.min(selectedIndex, visibleFindings.length - 1)
      : -1;
  const selectedFinding = safeIndex >= 0 ? visibleFindings[safeIndex] : null;

  useEffect(() => {
    if (!selectedFinding) return;
    const parentWatch = watches.find((w) => w.id === selectedFinding.watchId);
    setSaveCollection(
      selectedFinding.autoSavedCollection ||
        parentWatch?.autoSaveCollection ||
        "Gerais"
    );
  }, [selectedFinding, watches]);

  useLayoutEffect(() => {
    const el = safeIndex >= 0 ? rowRefs.current[safeIndex] : null;
    if (el) {
      setRailOffsetY(el.offsetTop + Math.max(0, (el.offsetHeight - 20) / 2));
    } else {
      setRailOffsetY(0);
    }
  }, [safeIndex, visibleFindings.length]);

  function isFindingSaved(finding: WatchFinding): boolean {
    return (
      Boolean(finding.autoSavedCollection) ||
      savedUrls.has(finding.url) ||
      savedUrls.has(canonicalizeUrl(finding.url))
    );
  }

  // Keyboard navigation in findings inbox
  useEffect(() => {
    if (drawerOpen || visibleFindings.length === 0) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;
      if (isTyping) return;

      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((i) => Math.min(visibleFindings.length - 1, i + 1));
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "x" || e.key === "Enter") {
        if (e.key === "Enter" && target?.closest("button")) return;
        if (selectedFinding) {
          e.preventDefault();
          onOpenFindingDetail(selectedFinding);
        }
      } else if (e.key === "s") {
        if (selectedFinding) {
          e.preventDefault();
          void onSaveFindingToShelf(
            selectedFinding,
            saveCollection.trim() || "Gerais"
          );
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    drawerOpen,
    visibleFindings.length,
    selectedFinding,
    saveCollection,
    onOpenFindingDetail,
    onSaveFindingToShelf,
  ]);

  function openEditFor(watch: RadarWatch) {
    setShowCreateForm(false);
    setEditingWatchId(watch.id);
    setEditLabel(watch.label);
    setEditMinScore(watch.minScore);
    setEditIntervalHours(watch.intervalHours);
    setEditAutoSaveEnabled(Boolean(watch.autoSaveCollection));
    setEditAutoSaveCol(watch.autoSaveCollection || "Gerais");
  }

  async function handleSubmitCreate(e: FormEvent) {
    e.preventDefault();
    const trimmed = newQuery.trim();
    if (!trimmed || submittingCreate) return;
    setSubmittingCreate(true);
    try {
      await onCreateWatch({
        label: null,
        query: trimmed,
        mustHave: newMustHave.trim() ? newMustHave.trim() : null,
        formats: newFormats,
        language: newLanguage,
        level: newLevel,
        minScore: newMinScore,
        intervalHours: newIntervalHours,
        autoSaveCollection: newAutoSaveEnabled
          ? newAutoSaveCol.trim() || "Gerais"
          : null,
        seedUrls: [],
        markCheckedNow: false,
      });
      setNewQuery("");
      setNewMustHave("");
      setNewFormats([]);
      setNewLanguage("both");
      setNewLevel("any");
      setNewMinScore(75);
      setNewIntervalHours(24);
      setNewAutoSaveEnabled(false);
      setNewAutoSaveCol("Gerais");
      setShowCreateForm(false);
    } finally {
      setSubmittingCreate(false);
    }
  }

  async function handleSubmitEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingWatchId || submittingEdit) return;
    setSubmittingEdit(true);
    try {
      await onUpdateWatch(editingWatchId, {
        label: editLabel.trim() || null,
        minScore: editMinScore,
        intervalHours: editIntervalHours,
        autoSaveCollection: editAutoSaveEnabled
          ? editAutoSaveCol.trim() || "Gerais"
          : null,
        clearAutoSave: !editAutoSaveEnabled,
      });
      setEditingWatchId(null);
    } finally {
      setSubmittingEdit(false);
    }
  }

  function toggleCreateFormat(fmt: MaterialFormat) {
    setNewFormats((prev) =>
      prev.includes(fmt) ? prev.filter((f) => f !== fmt) : [...prev, fmt]
    );
  }

  const editingWatch = watches.find((w) => w.id === editingWatchId) ?? null;

  return (
    <div className="space-y-6 pb-20">
      {/* Page Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="font-mono-tui text-[12px] text-[var(--muted)]">
            ~/vigias
          </div>
          <h1 className="text-[26px] font-medium text-[var(--fg)] tracking-[-0.02em] leading-tight">
            Radares Vigias
          </h1>
          <p className="text-[13px] text-[var(--dim)]">
            Monitoramento automático de temas com memória local do que você já
            viu ou salvou
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setEditingWatchId(null);
              setShowCreateForm((v) => !v);
            }}
            className="btn-secondary h-9 px-3.5 text-[13px]"
          >
            <Plus size={15} strokeWidth={1.5} />
            <span>Novo vigia</span>
          </button>

          {watches.length > 0 && (
            <button
              type="button"
              disabled={scanning || runningWatchId !== null}
              onClick={() => void onRunAllWatches()}
              className="btn-primary h-9 px-4 text-[13px]"
            >
              <RefreshCw
                size={14}
                strokeWidth={1.5}
                className={scanning ? "animate-spin" : ""}
              />
              <span>{scanning ? "Verificando..." : "Verificar todos"}</span>
            </button>
          )}
        </div>
      </header>

      {/* Collapsible Create Watch Form */}
      {showCreateForm && (
        <form
          aria-label="Criar novo vigia"
          onSubmit={(e) => void handleSubmitCreate(e)}
          className="surface-command rounded-[12px] p-5 space-y-4 text-[13px]"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Radio
                size={15}
                strokeWidth={1.5}
                className="text-[var(--accent)]"
              />
              <span className="text-[14px] font-medium text-[var(--fg)]">
                Novo radar vigia
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              aria-label="Fechar formulário de vigia"
              className="btn-ghost p-1"
            >
              <X size={15} strokeWidth={1.5} />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="space-y-1.5">
              <span className="font-mono-tui text-[11px] text-[var(--muted)] block">
                tema
              </span>
              <input
                type="text"
                value={newQuery}
                onChange={(e) => setNewQuery(e.target.value)}
                placeholder="Ex: rust async tokio, llm agents, finanças"
                className="w-full h-9 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-3 text-[13px] text-[var(--fg)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--accent-dim)]"
                required
              />
            </label>

            <label className="space-y-1.5">
              <span className="font-mono-tui text-[11px] text-[var(--muted)] block">
                --foco (opcional)
              </span>
              <input
                type="text"
                value={newMustHave}
                onChange={(e) => setNewMustHave(e.target.value)}
                placeholder="Conceito obrigatório (ex: exemplos em código)"
                className="w-full h-9 rounded-[8px] border border-[var(--line)] bg-[var(--bg-card)] px-3 text-[13px] text-[var(--fg)] placeholder-[var(--muted)] focus:outline-none focus:border-[var(--accent-dim)]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5 pt-2 border-t border-[var(--line)]">
            <div className="flex flex-wrap items-center gap-1">
              <span className="font-mono-tui text-[11px] text-[var(--muted)] w-[7ch]">
                tipo
              </span>
              <button
                type="button"
                aria-pressed={newFormats.length === 0}
                onClick={() => setNewFormats([])}
                className={pillClass(newFormats.length === 0)}
              >
                Todos
              </button>
              {FORMAT_OPTIONS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={newFormats.includes(f.id)}
                  onClick={() => toggleCreateFormat(f.id)}
                  className={pillClass(newFormats.includes(f.id))}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <span className="font-mono-tui text-[11px] text-[var(--muted)] w-[7ch]">
                idioma
              </span>
              {LANG_OPTIONS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  aria-pressed={newLanguage === l.id}
                  onClick={() => setNewLanguage(l.id)}
                  className={pillClass(newLanguage === l.id)}
                >
                  {l.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <span className="font-mono-tui text-[11px] text-[var(--muted)] w-[7ch]">
                nível
              </span>
              {LEVEL_OPTIONS.map((lv) => (
                <button
                  key={lv.id}
                  type="button"
                  aria-pressed={newLevel === lv.id}
                  onClick={() => setNewLevel(lv.id)}
                  className={pillClass(newLevel === lv.id)}
                >
                  {lv.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              <span className="font-mono-tui text-[11px] text-[var(--muted)] w-[7ch]">
                corte ≥
              </span>
              {SCORE_PRESETS.map((sc) => (
                <button
                  key={sc}
                  type="button"
                  aria-pressed={newMinScore === sc}
                  onClick={() => setNewMinScore(sc)}
                  className={`font-mono-tui tabular-nums ${pillClass(
                    newMinScore === sc
                  )}`}
                >
                  {sc}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--line)]">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex flex-wrap items-center gap-1">
                <span className="font-mono-tui text-[11px] text-[var(--muted)] mr-1">
                  frequência
                </span>
                {INTERVAL_OPTIONS.map((iv) => (
                  <button
                    key={iv.hours}
                    type="button"
                    aria-pressed={newIntervalHours === iv.hours}
                    onClick={() => setNewIntervalHours(iv.hours)}
                    className={pillClass(newIntervalHours === iv.hours)}
                  >
                    {iv.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--dim)] hover:text-[var(--fg)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newAutoSaveEnabled}
                    onChange={(e) => setNewAutoSaveEnabled(e.target.checked)}
                    className="accent-[var(--accent)] cursor-pointer"
                  />
                  <span>Auto-salvar na Estante</span>
                </label>
                {newAutoSaveEnabled && (
                  <>
                    <input
                      type="text"
                      list="crivo-vigia-create-cols"
                      value={newAutoSaveCol}
                      onChange={(e) => setNewAutoSaveCol(e.target.value)}
                      placeholder="Coleção"
                      className="h-7 w-32 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-2 text-[12px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent-dim)]"
                    />
                    <datalist id="crivo-vigia-create-cols">
                      {collections.map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                  </>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={!newQuery.trim() || submittingCreate}
              className="btn-primary h-8 px-4 text-[12px]"
            >
              <span>{submittingCreate ? "Criando..." : "Criar vigia"}</span>
            </button>
          </div>
        </form>
      )}

      {/* Empty State when 0 watches exist */}
      {watches.length === 0 ? (
        <div className="surface-panel rounded-[12px] py-14 px-6 flex flex-col items-center justify-center text-center space-y-4">
          <div className="w-11 h-11 rounded-[10px] border border-[var(--line-strong)] bg-[var(--bg-raised)] flex items-center justify-center text-[var(--accent)]">
            <Radio size={20} strokeWidth={1.5} />
          </div>
          <div className="space-y-1.5 max-w-md">
            <div className="text-[16px] font-medium text-[var(--fg)]">
              Nenhum vigia ativo ainda
            </div>
            <p className="text-[13px] text-[var(--dim)] leading-relaxed">
              Crie um vigia aqui ou clique em{" "}
              <span className="text-[var(--fg)] font-medium">Vigiar tema</span>{" "}
              após qualquer busca no Radar para receber apenas materiais novos
              acima da nota escolhida.
            </p>
          </div>
          {!showCreateForm && (
            <button
              type="button"
              onClick={() => setShowCreateForm(true)}
              className="btn-primary h-9 px-4 text-[13px]"
            >
              <Plus size={15} strokeWidth={1.5} />
              <span>Criar primeiro vigia</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Watch Selector Strip + Selected Watch Management */}
          <div className="surface-panel rounded-[12px] p-4 space-y-3">
            <div
              role="group"
              aria-label="Filtrar novidades por vigia"
              className="flex flex-wrap items-center gap-2 text-[13px]"
            >
              <button
                type="button"
                aria-pressed={selectedWatchId === null}
                onClick={() => {
                  setSelectedWatchId(null);
                  setEditingWatchId(null);
                }}
                className={`inline-flex items-center gap-2 ${pillClass(
                  selectedWatchId === null
                )}`}
              >
                <span>Todos</span>
                <span className="font-mono-tui text-[11px] tabular-nums opacity-80">
                  ({totalUnread})
                </span>
              </button>

              {watches.map((w) => {
                const active = selectedWatchId === w.id;
                const isRunning = runningWatchId === w.id;
                return (
                  <button
                    key={w.id}
                    type="button"
                    aria-pressed={active}
                    title={w.lastError ?? undefined}
                    onClick={() => {
                      setSelectedWatchId(w.id);
                      if (editingWatchId && editingWatchId !== w.id) {
                        setEditingWatchId(null);
                      }
                    }}
                    className={`inline-flex items-center gap-2 ${pillClass(
                      active
                    )} ${!w.enabled ? "opacity-60" : ""}`}
                  >
                    <span
                      className={`text-[9px] ${
                        isRunning
                          ? "text-[var(--accent)]"
                          : w.lastError
                            ? "text-[var(--err)]"
                            : w.enabled
                              ? "text-[var(--ok)]"
                              : "text-[var(--muted)]"
                      }`}
                    >
                      ●
                    </span>
                    <span className="truncate max-w-[180px]">{w.label}</span>
                    <span className="font-mono-tui text-[11px] text-[var(--muted)] tabular-nums">
                      {intervalShort(w.intervalHours)} · ≥{w.minScore}
                    </span>
                    {w.newFindingsCount > 0 && (
                      <span className="font-mono-tui text-[11px] text-[var(--accent)] tabular-nums">
                        {w.newFindingsCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Selected Watch Actions Bar */}
            {selectedWatch && (
              <div className="pt-3 border-t border-[var(--line)] flex flex-wrap items-center justify-between gap-3 text-[12px]">
                <div className="flex flex-wrap items-center gap-2 text-[var(--dim)]">
                  <span className="font-mono-tui text-[var(--fg)]">
                    &ldquo;{selectedWatch.query}&rdquo;
                  </span>
                  {selectedWatch.mustHave && (
                    <span className="font-mono-tui text-[var(--accent)]">
                      --foco {selectedWatch.mustHave}
                    </span>
                  )}
                  <span>· {selectedWatch.language.toUpperCase()}</span>
                  <span>· {formatRelativeTime(selectedWatch.lastCheckedAt)}</span>
                  <span className="font-mono-tui text-[var(--muted)] tabular-nums">
                    · {selectedWatch.totalSeenCount} vistos
                  </span>
                  {selectedWatch.autoSaveCollection && (
                    <span className="font-mono-tui text-[var(--ok)]">
                      · auto-salva em #{selectedWatch.autoSaveCollection}
                    </span>
                  )}
                  {!selectedWatch.enabled && (
                    <span className="font-mono-tui text-[var(--warn)]">
                      · pausado
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={scanning || runningWatchId !== null}
                    onClick={() => void onRunWatch(selectedWatch.id)}
                    className="btn-secondary h-7 px-2.5 text-[12px]"
                  >
                    <RefreshCw
                      size={12}
                      strokeWidth={1.5}
                      className={
                        runningWatchId === selectedWatch.id
                          ? "animate-spin"
                          : ""
                      }
                    />
                    <span>
                      {runningWatchId === selectedWatch.id
                        ? "Verificando..."
                        : "Verificar agora"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      editingWatchId === selectedWatch.id
                        ? setEditingWatchId(null)
                        : openEditFor(selectedWatch)
                    }
                    className="btn-secondary h-7 px-2.5 text-[12px]"
                  >
                    <Pencil size={12} strokeWidth={1.5} />
                    <span>Editar</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateWatch(selectedWatch.id, {
                        enabled: !selectedWatch.enabled,
                      })
                    }
                    className="btn-secondary h-7 px-2.5 text-[12px]"
                  >
                    {selectedWatch.enabled ? (
                      <>
                        <Pause size={12} strokeWidth={1.5} />
                        <span>Pausar</span>
                      </>
                    ) : (
                      <>
                        <Play size={12} strokeWidth={1.5} />
                        <span>Retomar</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void onDeleteWatch(selectedWatch.id)}
                    className="btn-ghost h-7 px-2 text-[12px] text-[var(--err)] hover:text-[var(--err)]"
                    aria-label={`Excluir vigia ${selectedWatch.label}`}
                  >
                    <Trash2 size={13} strokeWidth={1.5} />
                    <span>Excluir</span>
                  </button>
                </div>
              </div>
            )}

            {selectedWatch?.lastError && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-[8px] border border-[rgba(229,72,77,0.28)] bg-[rgba(229,72,77,0.06)] text-[12px] text-[var(--err)]">
                <AlertTriangle size={14} strokeWidth={1.5} className="shrink-0" />
                <span>Última tentativa falhou: {selectedWatch.lastError}</span>
              </div>
            )}

            {/* Inline Edit Form (mutable settings only; search criteria read-only) */}
            {editingWatch && (
              <form
                aria-label="Editar vigia"
                onSubmit={(e) => void handleSubmitEdit(e)}
                className="pt-3 border-t border-[var(--line)] space-y-3 text-[12px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-[var(--muted)]">
                    <span className="font-mono-tui text-[11px] uppercase tracking-[0.06em] text-[var(--fg)]">
                      Editar vigia
                    </span>
                    <span className="font-mono-tui text-[11px] px-2 py-0.5 rounded-[6px] bg-[var(--bg-deep)] border border-[var(--line)]">
                      busca fixa: {editingWatch.query}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingWatchId(null)}
                    className="btn-ghost p-1"
                    aria-label="Cancelar edição"
                  >
                    <X size={14} strokeWidth={1.5} />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2">
                    <span className="font-mono-tui text-[11px] text-[var(--muted)]">
                      nome
                    </span>
                    <input
                      type="text"
                      value={editLabel}
                      onChange={(e) => setEditLabel(e.target.value)}
                      className="h-7 w-44 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-deep)] px-2 text-[12px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent-dim)]"
                    />
                  </label>

                  <div className="flex items-center gap-1">
                    <span className="font-mono-tui text-[11px] text-[var(--muted)] mr-1">
                      corte ≥
                    </span>
                    {SCORE_PRESETS.map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        aria-pressed={editMinScore === sc}
                        onClick={() => setEditMinScore(sc)}
                        className={`font-mono-tui tabular-nums ${pillClass(
                          editMinScore === sc
                        )}`}
                      >
                        {sc}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1">
                    <span className="font-mono-tui text-[11px] text-[var(--muted)] mr-1">
                      frequência
                    </span>
                    {INTERVAL_OPTIONS.map((iv) => (
                      <button
                        key={iv.hours}
                        type="button"
                        aria-pressed={editIntervalHours === iv.hours}
                        onClick={() => setEditIntervalHours(iv.hours)}
                        className={pillClass(editIntervalHours === iv.hours)}
                      >
                        {iv.short}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-[var(--dim)] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={editAutoSaveEnabled}
                        onChange={(e) =>
                          setEditAutoSaveEnabled(e.target.checked)
                        }
                        className="accent-[var(--accent)] cursor-pointer"
                      />
                      <span>Auto-salvar</span>
                    </label>
                    {editAutoSaveEnabled && (
                      <input
                        type="text"
                        value={editAutoSaveCol}
                        onChange={(e) => setEditAutoSaveCol(e.target.value)}
                        placeholder="Coleção"
                        className="h-7 w-32 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-deep)] px-2 text-[12px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent-dim)]"
                      />
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={submittingEdit}
                    className="btn-primary h-7 px-3 text-[12px] ml-auto"
                  >
                    <span>
                      {submittingEdit ? "Salvando..." : "Salvar alterações"}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Master-Detail Unread Findings Inbox */}
          {visibleFindings.length === 0 ? (
            <BoxFrame title="~/vigias/novidades" raised>
              <div className="py-10 text-center space-y-2">
                <div className="text-[15px] font-medium text-[var(--fg)]">
                  Tudo em dia por aqui
                </div>
                <p className="text-[13px] text-[var(--dim)] max-w-md mx-auto">
                  Nenhuma novidade não vista
                  {selectedWatch ? ` para "${selectedWatch.label}"` : ""}. Clique
                  em{" "}
                  <span className="text-[var(--fg)]">
                    {selectedWatch ? "Verificar agora" : "Verificar todos"}
                  </span>{" "}
                  para varrer as fontes novamente.
                </p>
              </div>
            </BoxFrame>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-6 items-start">
              {/* LEFT: Unread Findings List */}
              <div data-protect-rect className="min-w-0">
                <div className="surface-panel rounded-[12px] overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-[var(--line)] bg-[rgba(255,255,255,0.015)]">
                    <span className="font-mono-tui text-[12px] text-[var(--dim)] tabular-nums">
                      ~/novidades ({visibleFindings.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => void onMarkAllSeen(selectedWatchId)}
                      className="btn-ghost h-7 px-2.5 text-[12px]"
                    >
                      <CheckCheck size={13} strokeWidth={1.5} />
                      <span>Marcar todos como vistos</span>
                    </button>
                  </div>

                  <div
                    role="listbox"
                    aria-label="Novidades dos vigias"
                    className="relative divide-y divide-[var(--line)]"
                  >
                    {safeIndex >= 0 && (
                      <span
                        aria-hidden="true"
                        style={{ transform: `translateY(${railOffsetY}px)` }}
                        className="selection-rail-indicator pointer-events-none absolute left-0 top-0 z-10 w-[2px] h-5 rounded-full bg-[var(--accent)]"
                      />
                    )}

                    {visibleFindings.map((finding, idx) => {
                      const active = idx === safeIndex;
                      const saved = isFindingSaved(finding);
                      return (
                        <div
                          key={finding.id}
                          ref={(el) => {
                            rowRefs.current[idx] = el;
                          }}
                          role="option"
                          aria-selected={active}
                          onClick={() => setSelectedIndex(idx)}
                          onDoubleClick={() => onOpenFindingDetail(finding)}
                          className={`group flex items-start gap-4 px-5 py-3.5 transition-colors cursor-pointer ${
                            active
                              ? "bg-[var(--bg-raised)]"
                              : "hover:bg-[rgba(242,239,233,0.03)]"
                          }`}
                        >
                          <div className="font-mono-tui text-[13px] font-medium tabular-nums text-[var(--accent)] w-[3ch] shrink-0 pt-0.5 text-right">
                            {finding.card.score}
                          </div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="text-[14px] font-medium text-[var(--fg)] leading-snug line-clamp-2">
                              {finding.card.title}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[var(--dim)]">
                              <span className="font-mono-tui text-[11px] text-[var(--accent)]">
                                {finding.watchLabel}
                              </span>
                              <span>·</span>
                              <span>{formatShort(finding.card.format)}</span>
                              <span>·</span>
                              <span>{finding.card.sourceLabel}</span>
                              <span>·</span>
                              <span className="font-mono-tui text-[11px] text-[var(--muted)]">
                                {formatRelativeTime(finding.foundAt)}
                              </span>
                              {saved && (
                                <>
                                  <span>·</span>
                                  <span className="font-mono-tui text-[11px] text-[var(--ok)]">
                                    {finding.autoSavedCollection
                                      ? `Auto-salvo em #${finding.autoSavedCollection}`
                                      : "✓ Estante"}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* RIGHT: Sticky Finding Inspection Panel */}
              {selectedFinding && (
                <aside
                  key={selectedFinding.id}
                  data-protect-rect
                  className="surface-panel rounded-[12px] p-5 space-y-4 lg:sticky lg:top-7 animate-detail-swap"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 font-mono-tui text-[11px] text-[var(--muted)]">
                        <span className="text-[var(--accent)]">
                          {selectedFinding.watchLabel}
                        </span>
                        <span>·</span>
                        <span>{formatShort(selectedFinding.card.format)}</span>
                        <span>·</span>
                        <span>{selectedFinding.card.language}</span>
                        <span>·</span>
                        <span>{selectedFinding.card.estimatedLabel}</span>
                      </div>
                      <h2 className="text-[16px] font-medium text-[var(--fg)] leading-snug">
                        {selectedFinding.card.title}
                      </h2>
                      <div className="text-[12px] text-[var(--dim)]">
                        {selectedFinding.card.sourceLabel}
                        {selectedFinding.card.authorOrChannel
                          ? ` · ${selectedFinding.card.authorOrChannel}`
                          : ""}
                      </div>
                    </div>
                    <ScoreRing score={selectedFinding.card.score} />
                  </div>

                  {/* Breakdown bars */}
                  <div className="space-y-2 pt-3 border-t border-[var(--line)] text-[12px]">
                    {selectedFinding.card.breakdown.coverage !== null && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[var(--dim)]">Cobertura</span>
                        <AsciiBar
                          value={selectedFinding.card.breakdown.coverage}
                          blocks={10}
                        />
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[var(--dim)]">Densidade</span>
                      <AsciiBar
                        value={selectedFinding.card.breakdown.density}
                        blocks={10}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[var(--dim)]">Confiança</span>
                      <AsciiBar
                        value={selectedFinding.card.breakdown.trust}
                        blocks={10}
                      />
                    </div>
                  </div>

                  {/* Highlights */}
                  {selectedFinding.card.delivers.length > 0 && (
                    <div className="space-y-1.5 pt-3 border-t border-[var(--line)]">
                      <div className="text-[11px] font-mono-tui text-[var(--muted)] uppercase tracking-[0.06em]">
                        O que entrega
                      </div>
                      {selectedFinding.card.delivers.slice(0, 3).map((d, i) => (
                        <p
                          key={i}
                          className="text-[13px] text-[var(--fg)] leading-relaxed"
                        >
                          · {d}
                        </p>
                      ))}
                    </div>
                  )}

                  {/* Actions */}
                  <div className="space-y-2.5 pt-3 border-t border-[var(--line)]">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        aria-label="Coleção para salvar achado"
                        list="crivo-vigia-save-cols"
                        value={saveCollection}
                        onChange={(e) => setSaveCollection(e.target.value)}
                        placeholder="Coleção"
                        className="h-8 flex-1 min-w-0 rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-deep)] px-2.5 text-[12px] text-[var(--fg)] focus:outline-none focus:border-[var(--accent-dim)]"
                      />
                      <datalist id="crivo-vigia-save-cols">
                        {collections.map((c) => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                      <button
                        type="button"
                        onClick={() =>
                          void onSaveFindingToShelf(
                            selectedFinding,
                            saveCollection.trim() || "Gerais"
                          )
                        }
                        className="btn-primary h-8 px-3 text-[12px] shrink-0"
                      >
                        {isFindingSaved(selectedFinding) ? (
                          <>
                            <BookmarkCheck size={14} strokeWidth={1.5} />
                            <span>Confirmar na Estante</span>
                          </>
                        ) : (
                          <>
                            <Bookmark size={14} strokeWidth={1.5} />
                            <span>Salvar na Estante</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenFindingDetail(selectedFinding)}
                          className="btn-secondary h-8 px-3 text-[12px]"
                        >
                          <ScanSearch size={13} strokeWidth={1.5} />
                          <span>Raio-X</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenExternal(selectedFinding.url)}
                          className="btn-secondary h-8 px-3 text-[12px]"
                        >
                          <ExternalLink size={13} strokeWidth={1.5} />
                          <span>Abrir</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          void onDismissFinding(selectedFinding.id)
                        }
                        className="btn-ghost h-8 px-2.5 text-[12px]"
                      >
                        <span>Dispensar</span>
                      </button>
                    </div>
                  </div>
                </aside>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
