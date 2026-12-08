import { Check, FolderOutput, KeyRound, Plug, Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  AiConnectionTestResult,
  AiProvider,
  AppSettingsView,
  ExportStyle,
  SaveAppSettingsRequest,
} from "../types/crivo";

interface SettingsModalProps {
  open: boolean;
  settings: AppSettingsView;
  onClose: () => void;
  onSave: (request: SaveAppSettingsRequest) => Promise<AppSettingsView>;
  onTestConnection: (
    request: SaveAppSettingsRequest
  ) => Promise<AiConnectionTestResult>;
}

const PROVIDER_OPTIONS: {
  id: AiProvider;
  label: string;
  hint: string;
  defaultUrl: string;
  defaultModel: string;
  needsKey: boolean;
}[] = [
  {
    id: "none",
    label: "Desativado",
    hint: "Usa apenas Copiar prompt (100% gratuito)",
    defaultUrl: "",
    defaultModel: "",
    needsKey: false,
  },
  {
    id: "ollama",
    label: "Ollama local",
    hint: "Local, offline e gratuito",
    defaultUrl: "http://localhost:11434",
    defaultModel: "llama3.2",
    needsKey: false,
  },
  {
    id: "gemini",
    label: "Gemini",
    hint: "Google AI Studio (chave própria)",
    defaultUrl: "https://generativelanguage.googleapis.com",
    defaultModel: "gemini-2.5-flash",
    needsKey: true,
  },
  {
    id: "openaiCompatible",
    label: "OpenAI compatível",
    hint: "OpenAI, Groq, OpenRouter, LM Studio",
    defaultUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    needsKey: true,
  },
];

function providerDefaults(provider: AiProvider) {
  return (
    PROVIDER_OPTIONS.find((p) => p.id === provider) ?? PROVIDER_OPTIONS[0]
  );
}

function originOfUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== "http:" && protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (!host) return null;
    const port = parsed.port || (protocol === "https:" ? "443" : "80");
    return `${protocol}//${host}:${port}`;
  } catch {
    return null;
  }
}

export function SettingsModal({
  open,
  settings,
  onClose,
  onSave,
  onTestConnection,
}: SettingsModalProps) {
  const [aiProvider, setAiProvider] = useState<AiProvider>(settings.aiProvider);
  const [aiBaseUrl, setAiBaseUrl] = useState(settings.aiBaseUrl);
  const [aiModel, setAiModel] = useState(settings.aiModel);
  const [aiApiKey, setAiApiKey] = useState("");
  const [clearApiKey, setClearApiKey] = useState(false);
  const [exportDir, setExportDir] = useState(settings.exportDir);
  const [exportStyle, setExportStyle] = useState<ExportStyle>(
    settings.exportStyle
  );

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<AiConnectionTestResult | null>(
    null
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAiProvider(settings.aiProvider);
    setAiBaseUrl(settings.aiBaseUrl);
    setAiModel(settings.aiModel);
    setAiApiKey("");
    setClearApiKey(false);
    setExportDir(settings.exportDir);
    setExportStyle(settings.exportStyle);
    setTestResult(null);
    setError(null);
  }, [open, settings]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activeMeta = providerDefaults(aiProvider);
  const savedProviderCfg = settings.providers?.[aiProvider];
  const providerHasSavedKey =
    activeMeta.needsKey &&
    (savedProviderCfg
      ? savedProviderCfg.hasApiKey
      : aiProvider === settings.aiProvider && settings.hasApiKey);
  const providerApiKeyMask =
    savedProviderCfg?.apiKeyMask ??
    (aiProvider === settings.aiProvider ? settings.apiKeyMask : null);
  const savedKeyOrigin =
    savedProviderCfg?.keyOrigin ??
    (aiProvider === settings.aiProvider && settings.hasApiKey
      ? originOfUrl(settings.aiBaseUrl || activeMeta.defaultUrl)
      : null);
  const currentOrigin = originOfUrl(aiBaseUrl || activeMeta.defaultUrl);
  const originMismatch = Boolean(
    providerHasSavedKey &&
      !clearApiKey &&
      !aiApiKey.trim() &&
      savedKeyOrigin &&
      currentOrigin &&
      savedKeyOrigin !== currentOrigin
  );
  const showingSavedMask =
    providerHasSavedKey && !clearApiKey && !originMismatch;

  const handleSelectProvider = (next: AiProvider) => {
    setAiProvider(next);
    setAiApiKey("");
    setClearApiKey(false);
    setTestResult(null);
    setError(null);
    const savedNext = settings.providers?.[next];
    const defaults = providerDefaults(next);
    if (savedNext) {
      setAiBaseUrl(savedNext.baseUrl || defaults.defaultUrl);
      setAiModel(savedNext.model || defaults.defaultModel);
    } else if (next === settings.aiProvider) {
      setAiBaseUrl(settings.aiBaseUrl || defaults.defaultUrl);
      setAiModel(settings.aiModel || defaults.defaultModel);
    } else {
      setAiBaseUrl(defaults.defaultUrl);
      setAiModel(defaults.defaultModel);
    }
  };

  const buildRequest = (): SaveAppSettingsRequest => ({
    aiProvider,
    aiBaseUrl: aiBaseUrl.trim(),
    aiModel: aiModel.trim(),
    aiApiKey: aiApiKey.trim() ? aiApiKey.trim() : null,
    clearApiKey,
    exportDir: exportDir.trim(),
    exportStyle,
  });

  const handleTest = async () => {
    setTesting(true);
    setError(null);
    setTestResult(null);
    try {
      const res = await onTestConnection(buildRequest());
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : String(err),
        latencyMs: 0,
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSave(buildRequest());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Configurações do Crivo"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-[580px] rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-deep)] text-[var(--fg)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--line)]">
          <div>
            <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-[var(--fg)]">
              Configurações
            </h2>
            <p className="text-[12px] text-[var(--muted)] mt-0.5">
              Ponte de IA opcional e exportação local em Markdown / Obsidian
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar configurações"
            className="h-8 w-8 rounded-[8px] flex items-center justify-center text-[var(--muted)] hover:text-[var(--fg)] hover:bg-[var(--bg-raised)] cursor-pointer transition-colors"
          >
            <X size={16} strokeWidth={1.6} />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-6 max-h-[75vh] overflow-y-auto">
          {/* Section 1: AI Provider */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--fg)]">
                <Sparkles size={14} strokeWidth={1.6} className="text-[var(--accent)]" />
                <span>Provedor de IA direta</span>
              </div>
              <span className="font-mono-tui text-[11px] text-[var(--muted)]">
                opcional · salvo em sqlite local
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {PROVIDER_OPTIONS.map((opt) => {
                const selected = aiProvider === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => handleSelectProvider(opt.id)}
                    className={`rounded-[8px] border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      selected
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--fg)]"
                        : "border-[var(--line)] bg-[var(--bg-card)] text-[var(--dim)] hover:border-[var(--line-strong)] hover:text-[var(--fg)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-medium">{opt.label}</span>
                      {selected && (
                        <Check size={13} strokeWidth={2} className="text-[var(--accent)] shrink-0" />
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--muted)] mt-0.5 leading-snug">
                      {opt.hint}
                    </div>
                  </button>
                );
              })}
            </div>

            {aiProvider === "none" ? (
              <p className="text-[12px] text-[var(--muted)] rounded-[8px] border border-[var(--line)] bg-[var(--bg-card)] px-3.5 py-2.5 leading-relaxed">
                Nenhuma IA externa será chamada automaticamente. Você continua podendo usar o fluxo
                gratuito <strong className="text-[var(--dim)] font-medium">Copiar prompt</strong> no
                Raio-X e no Comparativo.
              </p>
            ) : (
              <div className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-card)] p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-[12px] text-[var(--dim)]">URL base</span>
                    <input
                      type="text"
                      value={aiBaseUrl}
                      onChange={(e) => setAiBaseUrl(e.target.value)}
                      placeholder={activeMeta.defaultUrl}
                      className="w-full h-9 rounded-[8px] border border-[var(--line)] bg-[var(--bg-deep)] px-3 font-mono-tui text-[12px] text-[var(--fg)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[12px] text-[var(--dim)]">Modelo</span>
                    <input
                      type="text"
                      value={aiModel}
                      onChange={(e) => setAiModel(e.target.value)}
                      placeholder={activeMeta.defaultModel}
                      className="w-full h-9 rounded-[8px] border border-[var(--line)] bg-[var(--bg-deep)] px-3 font-mono-tui text-[12px] text-[var(--fg)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </label>
                </div>

                {activeMeta.needsKey && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="crivo-ai-api-key"
                        className="text-[12px] text-[var(--dim)] flex items-center gap-1.5"
                      >
                        <KeyRound size={12} strokeWidth={1.6} className="text-[var(--muted)]" />
                        <span>Chave de API</span>
                      </label>
                      {showingSavedMask && (
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tui text-[11px] text-[var(--ok)]">
                            Salva ({providerApiKeyMask ?? "••••••••"})
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setClearApiKey(true);
                              setAiApiKey("");
                            }}
                            className="text-[11px] text-[var(--muted)] hover:text-[var(--err)] underline cursor-pointer"
                          >
                            Limpar chave
                          </button>
                        </div>
                      )}
                      {originMismatch && (
                        <span className="font-mono-tui text-[11px] text-[var(--warn)]">
                          Origem alterada · informe nova chave para este host
                        </span>
                      )}
                      {clearApiKey && (
                        <span className="font-mono-tui text-[11px] text-[var(--warn)]">
                          Chave será removida ao salvar
                        </span>
                      )}
                    </div>
                    <input
                      id="crivo-ai-api-key"
                      type="password"
                      value={aiApiKey}
                      onChange={(e) => {
                        setAiApiKey(e.target.value);
                        if (e.target.value.trim()) setClearApiKey(false);
                      }}
                      placeholder={
                        showingSavedMask
                          ? "Deixe em branco para manter a chave salva"
                          : "Cole sua chave de API aqui"
                      }
                      className="w-full h-9 rounded-[8px] border border-[var(--line)] bg-[var(--bg-deep)] px-3 font-mono-tui text-[12px] text-[var(--fg)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleTest}
                    disabled={testing}
                    className="h-8 px-3 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-raised)] text-[12px] font-medium text-[var(--fg)] hover:border-[var(--accent)] disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Plug size={13} strokeWidth={1.6} className="text-[var(--accent)]" />
                    <span>{testing ? "Testando..." : "Testar conexão"}</span>
                  </button>

                  {testResult && (
                    <span
                      className={`font-mono-tui text-[11px] ${
                        testResult.ok ? "text-[var(--ok)]" : "text-[var(--err)]"
                      }`}
                    >
                      {testResult.message}
                      {testResult.ok && testResult.latencyMs > 0
                        ? ` (${testResult.latencyMs}ms)`
                        : ""}
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Section 2: Export Markdown / Obsidian */}
          <section className="space-y-3 pt-4 border-t border-[var(--line)]">
            <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--fg)]">
              <FolderOutput size={14} strokeWidth={1.6} className="text-[var(--accent)]" />
              <span>Exportação Markdown / Obsidian</span>
            </div>

            <label className="block space-y-1">
              <span className="text-[12px] text-[var(--dim)]">Pasta de destino</span>
              <input
                type="text"
                value={exportDir}
                onChange={(e) => setExportDir(e.target.value)}
                placeholder="Ex.: C:\Users\...\Documents\Crivo-Notas"
                className="w-full h-9 rounded-[8px] border border-[var(--line)] bg-[var(--bg-card)] px-3 font-mono-tui text-[12px] text-[var(--fg)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[var(--accent)]"
              />
            </label>

            <div className="space-y-1.5">
              <span className="text-[12px] text-[var(--dim)]">Formato de links no índice</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  aria-pressed={exportStyle === "obsidian"}
                  onClick={() => setExportStyle("obsidian")}
                  className={`h-9 px-3 rounded-[8px] border text-[12px] font-medium transition-colors cursor-pointer ${
                    exportStyle === "obsidian"
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--fg)]"
                      : "border-[var(--line)] bg-[var(--bg-card)] text-[var(--dim)] hover:text-[var(--fg)]"
                  }`}
                >
                  Obsidian ([[wikilinks]])
                </button>
                <button
                  type="button"
                  aria-pressed={exportStyle === "markdown"}
                  onClick={() => setExportStyle("markdown")}
                  className={`h-9 px-3 rounded-[8px] border text-[12px] font-medium transition-colors cursor-pointer ${
                    exportStyle === "markdown"
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--fg)]"
                      : "border-[var(--line)] bg-[var(--bg-card)] text-[var(--dim)] hover:text-[var(--fg)]"
                  }`}
                >
                  Markdown padrão
                </button>
              </div>
            </div>
          </section>

          {error && (
            <div
              role="alert"
              className="rounded-[8px] border border-[var(--err)]/40 bg-[var(--err)]/10 px-3.5 py-2.5 text-[12px] text-[var(--err)]"
            >
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-6 py-3.5 border-t border-[var(--line)] bg-[var(--bg-card)]">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-[8px] border border-[var(--line)] text-[13px] text-[var(--dim)] hover:text-[var(--fg)] hover:bg-[var(--bg-raised)] cursor-pointer transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="h-9 px-4 rounded-[8px] bg-[var(--accent)] text-[var(--bg-deep)] text-[13px] font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer transition-opacity"
          >
            {saving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </form>
    </div>
  );
}
