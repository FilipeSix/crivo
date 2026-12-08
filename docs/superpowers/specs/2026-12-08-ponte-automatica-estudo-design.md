# Ponte Automática de Estudo — Design Specification

**Date:** 2026-12-08  
**Project:** Crivo (`d:\Antigravity\crivo`, branch `feat/crivo-v1`)  
**Phase:** 3 of 3 (Automação de Processos: 1. Crivo em Lote ✓ → 2. Radares Vigias ✓ → 3. Ponte Automática de Estudo)  
**Status:** Draft (pending user approval)

---

## 1. Intent & Why

Depois que o Crivo descobre, tria em lote e monitora novidades para a Estante, ainda restam três passos manuais repetitivos para o estudante:
1. Copiar o prompt do `DetailDrawer`, abrir ChatGPT/Gemini/Claude no navegador, colar, esperar e trazer o veredito de volta.
2. Decidir manualmente a ordem pedagógica de estudo quando uma coleção da Estante acumula vários vídeos, guias, cursos e PDFs.
3. Reescrever suas anotações, trechos extraídos e vereditos se usa **Obsidian** ou pastas de notas **Markdown**.

A **Ponte Automática de Estudo** fecha esse ciclo mantendo o Crivo 100% local-first e gratuito por padrão:
- Adiciona uma **IA direta opcional** (Ollama local, Gemini ou OpenAI compatível — configurável em um modal leve de Configurações na Sidebar) no `DetailDrawer` com 3 modos (`Veredito`, `Resumo`, `Roteiro de estudo`), preservando o botão gratuito `Copiar prompt`.
- Adiciona **Exportação 1-clique para Obsidian / Markdown** na `EstanteView`, gerando `_Índice.md` com checklist de progresso + 1 nota `.md` rica por material (YAML frontmatter seguro, trechos, anotações e veredito) e abertura direta da pasta no explorador.
- Adiciona **Montar trilha** na `EstanteView`, ordenando os materiais da coleção em sequência pedagógica (Fundamentos → Aprofundamento → Prática & Referência) de forma 100% determinística offline — com reforço opcional de roteiro via IA quando configurada.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Modal leve `Configurações` na Sidebar (Abordagem A):** Acessível por botão discreto no rodapé da Sidebar (mantendo a navegação limpa com as 3 abas `Radar`, `Estante`, `Vigias`), persistindo preferências localmente na tabela SQLite `app_settings`.
- **3 provedores de IA opcionais em Rust (`reqwest`, zero dependências novas):**
  - `none` (padrão — somente fluxo copiar-colar gratuito)
  - `ollama` (local/offline, padrão `http://localhost:11434`, modelo `llama3.2`)
  - `gemini` (Google AI Studio, chave enviada via header `x-goog-api-key`, nunca na query string, modelo padrão `gemini-2.5-flash`)
  - `openaiCompatible` (cobre OpenAI, Groq, OpenRouter, LM Studio; padrão `https://api.openai.com/v1`, modelo `gpt-4o-mini`; header `Authorization: Bearer` omitido se chave vazia para servidores locais)
  - Botão **`Testar conexão`** que valida reachability/autenticação (e existência do modelo no Ollama via `/api/tags`) retornando latência e status legível.
- **Segurança e isolamento de API keys *(decisão do designer)*:** As chaves são armazenadas separadamente por provedor (`ai_api_key_gemini`, `ai_api_key_openai_compatible`) junto da origem (`scheme://host:port`) para a qual foram salvas, e nunca voltam em texto plano para o React (`get_app_settings` retorna apenas `hasApiKey: bool` e `apiKeyMask: Option<String>` para o provedor ativo). Alternar entre `Ollama local` e `Gemini` preserva a chave de cada um; durante `test_ai_connection` ou `analyze_with_ai`, uma chave salva só é reutilizada se o provedor e a origem de `aiBaseUrl` baterem exatamente com o que foi salvo (evitando vazar uma chave de API para outro provedor ou domínio arbitrário).
- **Análise direta no `DetailDrawer` (`~/raio-x` e `~/comparativo`):**
  - Seletor de modo (`Veredito` · `Resumo` · `Roteiro`) aplicável tanto ao botão **`Copiar prompt`** quanto ao novo botão **`Analisar agora`** (exibido quando `aiProvider !== "none"`).
  - **Regra de auto-save *(decisão do designer)*:** Ao rodar `Analisar agora`, o Rust atualiza `ai_verdict` automaticamente **apenas para materiais que já estão salvos na Estante** (`savedToShelf: true`), substituindo o campo único `ai_verdict` pela nova análise (o usuário sempre vê o texto completo no textarea). Para materiais ainda não salvos no Radar/Comparativo, a análise é exibida no textarea sem poluir a Estante automaticamente (`savedToShelf: false`), cabendo ao usuário clicar em `Salvar veredito` se quiser guardá-lo.
- **Exportação 1-clique para Obsidian / Markdown na `EstanteView`:**
  - Exporta a coleção filtrada ou toda a Estante para `exportDir` (padrão `Documentos/Crivo-Notas` ou fallback `app_data_dir/Crivo-Notas`).
  - Estilo `obsidian` (`[[slug|Título]]` + YAML frontmatter + tags) ou `markdown` (`[Título](./slug.md)` + YAML frontmatter).
  - Nomes de arquivo determinísticos e seguros (slug sanitizado + sufixo curto estável do hash da URL canônica ou desambiguação determinística para evitar sobrescrever materiais diferentes com títulos parecidos e garantir re-exportação idempotente).
  - Botão **`Abrir pasta`** que abre `exportDir` (ou subpasta exportada) no explorador do sistema via Rust `tauri_plugin_opener` (validando que o caminho alvo está dentro do `exportDir` configurado).
- **Auto-Trilha na `EstanteView` (`Montar trilha`):**
  - Funciona 100% offline usando classificação pedagógica determinística (3 etapas: `1. Fundamentos`, `2. Aprofundamento`, `3. Prática & Referência`, ordenando por etapa → duração crescente → nota decrescente) com soma de tempo estimado e justificativa por item.
  - Se IA estiver configurada, oferece botão opcional **`Enriquecer roteiro com IA`** que gera orientações de transição entre os materiais usando `StudyPlan`, com fallback gracioso se a IA falhar.

### Non-Goals
- Streaming token-a-token via SSE/WebSockets (respostas completas em uma chamada `POST` com timeout de 45s mantêm o código simples, testável e sem dependências extras).
- Sincronização bidirecional lendo edições feitas dentro do Obsidian de volta para o SQLite (a exportação é unidirecional Crivo → Markdown/Obsidian).
- Criptografia OS Keychain / Credential Manager nativo (armazenamento local no banco `crivo.db` do perfil do usuário, com mascaramento no IPC e zero exposição em logs/UI).
- Alterar ou quebrar os 35 testes frontend ou 54 testes Rust existentes.

### Anti-Goals
- Enviar chaves de API em query strings (`?key=...`) onde podem vazar em logs de erro HTTP.
- Escrever arquivos fora do `exportDir` configurado (nenhum path traversal `..` em nomes de coleção ou slugs de arquivo).
- Esconder ou degradar o fluxo gratuito `Copiar prompt` quando o usuário não tiver IA configurada.

---

## 3. Constraints

- **Zero novas dependências** em `Cargo.toml` ou `package.json` (`reqwest`, `serde_json`, `rusqlite`, `url`, `chrono`, `tauri-plugin-opener` já instalados).
- **SQLite compatível com bancos existentes:** Nova tabela `app_settings` via `CREATE TABLE IF NOT EXISTS` em `Database::init_schema()`.
- **Timeout dedicado para chamadas de IA:** Usar `.timeout(Duration::from_secs(45))` por requisição no `reqwest::RequestBuilder` (o client compartilhado de scraping tem timeout global de 12s — ou manter um `ai_client: reqwest::Client` com timeout de 60s em `AppState` para que modelos locais do Ollama não caiam no timeout de 12s!).
- **Validação de URLs e caminhos:** `aiBaseUrl` aceita apenas `http://` ou `https://` com host válido (incluindo `localhost`/`127.0.0.1`); nomes de pastas de coleção e arquivos `.md` são sanitizados contra separadores de diretório (`/` `\` `..` caracteres reservados do Windows `<>:"/\|?*`).
- **Estética `unslop`:** Mesma paleta Obsidiana & Ouro Champanhe, IBM Plex Sans + JetBrains Mono, `12px`/`8px`/`6px` radii, ícones `lucide-react` (`14px–16px`, `strokeWidth={1.5}`), zero glows.

---

## 4. Approaches Considered

| Abordagem | Resumo | Trade-offs |
|---|---|---|
| **A — Configurações leves na Sidebar + IA direta opcional (Ollama/Gemini/OpenAI) + Exportação Obsidian/Markdown + Auto-Trilha (Escolhida)** | Modal de Configurações no rodapé da Sidebar; `Analisar agora` (3 modos) no `DetailDrawer`; `Exportar Markdown` + `Montar trilha` na `EstanteView`. | Entrega automação ponta a ponta mantendo a Sidebar com 3 abas e zero novas dependências; armazena chave opcional localmente no SQLite. |
| **B — Somente Exportação Obsidian/Markdown + Auto-Trilha determinística (Descartada)** | Sem integração direta de IA, mantendo apenas o fluxo copiar-colar. | Menor escopo, mas mantém o atrito manual de ir ao navegador a cada Raio-X ou comparativo. |

**Decisão do usuário:** Abordagem **A**.

---

## 5. UX Sketch & User Flow

### 5.1 Rodapé da Sidebar
```text
├──────────────────────────────────────────┤
│ [/] Buscar         [j k] Navegar         │
│ [s] Estante        [x]   Raio-X          │
├──────────────────────────────────────────┤
│ [Settings] Configurações · IA: Ollama ●  │  (ou "IA: copiar prompt" se none)
└──────────────────────────────────────────┘
```

### 5.2 Modal `Configurações`
```text
╭─ Configurações ───────────────────────────────────────────────── [esc] [×] ╮
│ INTELIGÊNCIA ARTIFICIAL (OPCIONAL)                                        │
│ Provedor: [Desativado] [Ollama local] [Gemini] [OpenAI compatível]        │
│ URL base: [http://localhost:11434           ]  Modelo: [llama3.2        ] │
│ Chave API: [•••••••••••• (salva)            ]  [Limpar chave]             │
│ [Testar conexão]   ● Conectado (180ms · modelo encontrado)                │
├───────────────────────────────────────────────────────────────────────────┤
│ EXPORTAÇÃO OBSIDIAN / MARKDOWN                                            │
│ Pasta destino: [C:\Users\...\Documents\Crivo-Notas                      ] │
│ Formato: [Obsidian ([[wikilinks]] + YAML)]  [Markdown padrão]             │
├───────────────────────────────────────────────────────────────────────────┤
│                                                [Cancelar]  [Salvar]       │
╰───────────────────────────────────────────────────────────────────────────╯
```

### 5.3 `DetailDrawer` (`~/raio-x` e `~/comparativo`)
```text
Ponte de IA
Modo: [Veredito] [Resumo] [Roteiro]
[✨ Analisar agora]  [Copiar prompt]   (se provider == none, mostra só Copiar prompt + link "Configurar IA direta")
[Textarea com análise/veredito retornado ou colado]
[Salvar veredito]
```

### 5.4 `EstanteView` (`~/estante`)
No cabeçalho da Estante (quando `items.length > 0`):
```text
~/estante
Estante de estudos                    [Route] Montar trilha   [FolderDown] Exportar Markdown
```
- **`Montar trilha`**: abre um painel inline acima da lista (ou modal/gaveta limpa dentro da `EstanteView`) exibindo a trilha ordenada da coleção filtrada (`1. Fundamentos`, `2. Aprofundamento`, `3. Prática & Referência`) com tempo total estimado, status de cada passo, clique para abrir o material no Raio-X e botão opcional **`Enriquecer roteiro com IA`** (quando IA configurada).
- **`Exportar Markdown`**: exporta os itens da coleção selecionada (ou toda a Estante quando em `Todos`), grava `_Índice.md` + notas `.md` em `exportDir`, e exibe banner/toast com contagem de arquivos e botão **`Abrir pasta`**.

---

## 6. Technical Specification

### 6.1 Esquema SQLite (`src-tauri/src/db.rs`)

```sql
CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
```

Chaves armazenadas em `app_settings`:
- `ai_provider` (`"none"` | `"ollama"` | `"gemini"` | `"openaiCompatible"`)
- `ai_base_url` (e por provedor `ai_base_url_ollama`, `ai_base_url_gemini`, `ai_base_url_openai_compatible`)
- `ai_model` (e por provedor `ai_model_ollama`, `ai_model_gemini`, `ai_model_openai_compatible`)
- `ai_api_key_gemini` + `ai_api_key_gemini_origin`
- `ai_api_key_openai_compatible` + `ai_api_key_openai_compatible_origin`
- `export_dir`
- `export_style` (`"obsidian"` | `"markdown"`)

### 6.2 Modelos & Contratos IPC (`models.rs` & `types/crivo.ts`)

Todos serializados em `camelCase`:
- `AiProvider`: `"none" | "ollama" | "gemini" | "openaiCompatible"`
- `ExportStyle`: `"obsidian" | "markdown"`
- `AiAnalysisMode`: `"verdict" | "summary" | "studyPlan"`
- `AppSettingsView`: `{ aiProvider, aiBaseUrl, aiModel, hasApiKey: boolean, apiKeyMask: string | null, exportDir, exportStyle }`
- `SaveAppSettingsRequest`: `{ aiProvider, aiBaseUrl, aiModel, aiApiKey?: string | null, clearApiKey?: boolean, exportDir, exportStyle }`
- `AiConnectionTestResult`: `{ ok: boolean, message: string, latencyMs: number }`
- `AiAnalysisResult`: `{ content: string, provider: AiProvider, model: string, mode: AiAnalysisMode, elapsedMs: number, savedToShelf: boolean }`
- `TrailStage`: `"fundamentals" | "deepening" | "practice"`
- `StudyTrailStep`: `{ order: number, stage: TrailStage, stageLabel: string, shelfItemId: string, title: string, format: MaterialFormat, score: number, status: ShelfStatus, estimatedLabel: string, estimatedMinutes: number | null, rationale: string }`
- `StudyTrail`: `{ collection: string, totalItems: number, completedItems: number, totalEstimatedMinutes: number, steps: StudyTrailStep[], aiGuidance: string | null, aiWarning: string | null }`
- `ExportMarkdownResult`: `{ exportPath: string, indexFile: string, filesWritten: number, collectionsExported: number }`

### 6.3 Módulos & Comandos Rust (`ai_bridge.rs`, `ai_client.rs`, `exporter.rs`, `trail.rs`, `commands.rs`, `lib.rs`)

1. **`AppState` em `commands.rs` / `lib.rs`:**
   - Adicionar `pub ai_client: reqwest::Client` (com timeout de `60s`) e `pub default_export_dir: PathBuf` (resolvido via `app.path().document_dir().or_else(|_| app.path().app_data_dir())` + `"Crivo-Notas"`).
2. **`src-tauri/src/ai_bridge.rs`:**
   - Adicionar `build_prompt_with_mode(goal: &str, cards: &[MaterialCard], mode: AiAnalysisMode) -> AiPromptBundle` (preservando `build_prompt` chamando `Verdict`).
3. **`src-tauri/src/ai_client.rs`:**
   - `validate_ai_base_url(raw: &str) -> Result<Url, String>` (somente `http`/`https` com host válido).
   - `run_completion(client, provider, base_url, model, api_key, prompt) -> Result<String, String>` suportando `Ollama` (`/api/chat`), `Gemini` (`/v1beta/models/{model}:generateContent` com header `x-goog-api-key`) e `OpenaiCompatible` (`/chat/completions` com `Authorization: Bearer` opcional).
   - `test_connection(client, provider, base_url, model, api_key) -> AiConnectionTestResult` (para Ollama consulta `GET /api/tags` verificando se o modelo existe; para Gemini e OpenAI compatível envia prompt mínimo `"Responda apenas: OK"`).
4. **`src-tauri/src/exporter.rs`:**
   - `sanitize_path_segment(raw: &str, fallback: &str) -> String`: remove acentos/caracteres inválidos no Windows (`<>:"/\|?*`), evita `..` e limita tamanho (48–64 chars).
   - `export_shelf_to_markdown(items: &[ShelfItem], target_dir: &Path, collection_filter: Option<&str>, style: ExportStyle) -> Result<ExportMarkdownResult, String>`:
     - Se `collection_filter` for `Some(col)`, grava direto em `target_dir/<col_slug>/` com `_Índice.md` + `<item_slug>-<hash6>.md`.
     - Se `collection_filter` for `None`, agrupa por coleção criando `target_dir/<col_slug>/` para cada uma + `target_dir/_Índice Estante.md` linkando os índices das coleções.
     - YAML frontmatter sempre escapa aspas/quebras de linha com segurança.
5. **`src-tauri/src/trail.rs`:**
   - `parse_estimated_minutes(label: &str) -> Option<u32>` (entende `"15 min"`, `"1h 20m"`, `"2h"`, `"~30 págs"` → `30 * 2` min estimados).
   - `build_deterministic_trail(items: &[ShelfItem], collection_label: &str) -> StudyTrail`: classifica cada item em `Fundamentals` (palavras-chave introdutórias ou guia/vídeo curto ≤ 25 min), `Deepening` (cursos, guias médios/longos, vídeos > 25 min) ou `Practice` (PDFs/papers, tópicos avançados/arquitetura/internals/benchmark), ordenando dentro de cada etapa por duração estimada crescente e depois score decrescente.
   - `build_trail_ai_prompt(trail: &StudyTrail) -> String` *(decisão do designer)*: prompt compacto próprio para trilhas com **até 20 passos** (envia etapa, título, formato, duração e nota em formato enxuto, sem truncar em 3 materiais como o `ai_bridge` de comparação profunda). Quando `build_study_trail(use_ai: true)` falha na IA ou está sem provedor configurado, ainda retorna `Ok(StudyTrail)` com a trilha determinística intacta + `aiGuidance: None` + `aiWarning: Some(...)`.
6. **Novos comandos Tauri registrados em `lib.rs` e expostos em `src/lib/tauri.ts`:**
   - `get_app_settings(state) -> Result<AppSettingsView, String>`
   - `save_app_settings(state, request: SaveAppSettingsRequest) -> Result<AppSettingsView, String>`
   - `test_ai_connection(state, request: Option<SaveAppSettingsRequest>) -> Result<AiConnectionTestResult, String>` *(permite testar antes de clicar Salvar, usando a chave já gravada no DB se o usuário não digitou nova chave!)*
   - `build_ai_prompt(goal: String, cards: Vec<MaterialCard>, mode: Option<AiAnalysisMode>) -> Result<AiPromptBundle, String>` *(retrocompatível com chamadas sem `mode`!)*
   - `analyze_with_ai(state, goal: String, cards: Vec<MaterialCard>, mode: AiAnalysisMode, auto_save_verdict: bool) -> Result<AiAnalysisResult, String>`
   - `build_study_trail(state, collection: Option<String>, use_ai: bool) -> Result<StudyTrail, String>`
   - `export_shelf_markdown(state, collection: Option<String>) -> Result<ExportMarkdownResult, String>`
   - `open_export_folder(app, state, path: Option<String>) -> Result<(), String>` *(valida que `path` é igual a ou filho de `exportDir` configurado e abre via `tauri_plugin_opener`)*

---

## 7. Calls Made by Designer (for User Confirmation)

1. **Chaves de API isoladas por provedor/origem e mascaradas no IPC (`hasApiKey` + `apiKeyMask`):** As chaves salvas no SQLite nunca voltam em texto plano para o React, ficam isoladas por provedor (`gemini` vs `openaiCompatible`) e só são reutilizadas quando a origem (`scheme://host:port`) de `aiBaseUrl` coincide com a origem salva — impedindo vazamento de credencial ao trocar de provedor ou URL.
2. **Timeout de 60s em `ai_client` separado do cliente de scraping (12s):** Modelos locais no Ollama podem levar 15–40s na primeira geração; manter um cliente dedicado evita falsos timeouts sem desacelerar o Radar.
3. **Auto-Trilha funciona 100% offline por padrão, com prompt compacto próprio para até 20 itens na IA:** `Enriquecer roteiro com IA` usa um prompt dedicado (sem o limite de 3 cards do comparativo) e devolve `aiWarning` mantendo a trilha determinística intacta se a IA falhar.
4. **Exportação idempotente com sufixo curto estável (`<slug>-<hash6>.md`):** Evita colisões entre materiais com títulos parecidos e mantém links `[[wikilinks]]` do Obsidian estáveis ao re-exportar a Estante.
5. **Auto-save de análise apenas para materiais já na Estante:** Ao clicar `Analisar agora` no `DetailDrawer`, itens já salvos têm `ai_verdict` atualizado automaticamente; itens ainda não salvos do Radar/Comparativo exibem a análise no textarea sem inserir itens indesejados na Estante (o usuário clica `Salvar veredito` se quiser guardar).

---

## 8. Left to the Builder

- Escolha exata dos ícones `lucide-react` (`Settings`, `Sparkles`, `FolderDown`, `FolderOpen`, `Route`, `CheckCircle2`, `KeyRound`) respeitando `14px–16px` e `strokeWidth={1.5}`.
- Formatação exata do parser de respostas JSON dos 3 provedores em `ai_client.rs` (com testes unitários usando payloads JSON reais de Ollama, Gemini e OpenAI, sem precisar de rede ao vivo).
- Cobertura de testes unitários em Rust (`app_settings` + mascaramento, `ai_bridge` 3 modos, `ai_client` parsing/validação, `exporter` YAML/wikilinks/sanitização Windows em tempdir, `trail` classificação e ordenação) e Vitest (`SettingsModal`, `DetailDrawer` 3 modos + `Analisar agora`, `EstanteView` `Montar trilha` + `Exportar Markdown`).
