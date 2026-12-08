# Radares Vigias — Design Specification

**Date:** 2026-12-08  
**Project:** Crivo (`d:\Antigravity\crivo`, branch `feat/crivo-v1`)  
**Phase:** 2 of 3 (Automação de Processos: 1. Crivo em Lote ✓ → 2. Radares Vigias → 3. Ponte Automática de Estudo)  
**Status:** Draft (pending user approval)

---

## 1. Intent & Why

Quem acompanha um tema vivo ao longo das semanas (ex.: *"Rust async"*, *"LLM agents"*, *"React 19"*) hoje precisa repetir manualmente a mesma busca no Radar e separar no olho o que é novidade do que já viu ou salvou.

Os **Radares Vigias** automatizam o monitoramento contínuo de temas localmente: o usuário fixa qualquer busca (ou cria um vigia direto em `~/vigias`), o Crivo memoriza no SQLite todas as URLs já vistas e já salvas na Estante, re-executa os vigias vencidos em segundo plano ao abrir o app (ou sob demanda em 1 clique) e entrega na aba **`Vigias`** apenas **materiais novos aprovados acima da nota mínima configurada**, com opção de auto-salvar em uma coleção da Estante.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Aba dedicada `~/vigias` na Sidebar (Abordagem A):** 3ª aba na navegação (`1` Radar · `2` Estante · `3` Vigias) com badge discreto de achados não lidos e spinner sutil durante varreduras.
- **Criação sem atrito em 1 clique no Radar:** Após qualquer busca normal no `~/radar`, um botão discreto **`Vigiar tema`** cria um vigia com os filtros ativos (`query`, `mustHave`, `formats`, `language`, `level`), `minScore = 75`, frequência `24h`, já marcando os resultados daquela busca como vistos para não gerar alertas duplicados. Também é possível criar/editar vigias direto em `~/vigias`.
- **Memória persistente e deduplicação real no SQLite:** Novas tabelas `radar_watches`, `watch_seen_urls` e `watch_findings` com `PRAGMA foreign_keys = ON`. Um achado só entra na fila se (a) `card.score >= watch.min_score`, (b) `canonical_url` não estiver em `watch_seen_urls` para aquele vigia, e (c) `canonical_url` não estiver em `shelf_items`.
- **Automação silenciosa ao abrir + disparo manual:** Ao iniciar o app (fora do modo de teste), vigias ativos cujo intervalo já venceu rodam sequencialmente em segundo plano sem travar a interface e sem disparar a fenda da Harpia nem poluir o console do `~/radar`. Também existem os botões **`Verificar`** (individual) e **`Verificar todos`**.
- **Caixa de entrada Master-Detail de novidades:** Lista de achados novos à esquerda + painel de inspeção sticky à direita, integrado ao `DetailDrawer` (Raio-X + ponte de IA) e à Estante (`Salvar na Estante`, `Dispensar`, `Marcar todos como vistos`).
- **Auto-salvar opcional por vigia:** Quando `autoSaveCollection` está configurado em um vigia, novos achados são salvos automaticamente na Estante (via `save_materials_batch`, preservando coleções existentes) e continuam aparecendo na caixa de entrada `Vigias` com badge `Auto-salvo em #<col>` até o usuário marcá-los como vistos/dispensá-los.

### Non-Goals
- Daemon / serviço residente do Windows rodando com o app fechado (os vigias rodam quando o app é aberto ou manualmente).
- Notificações nativas do sistema operacional (Windows toast) nesta fase — o feedback acontece via badge na Sidebar e toast dentro do Crivo.
- Resumos por LLM ou exportação Obsidian/Markdown (Fase 3).
- Alterar o comportamento de `search_materials`, `inspect_url`, `inspect_batch`, ou dos 28 testes frontend / 48 testes Rust já existentes.

### Anti-Goals
- Poluir `crivo://telemetry` ou disparar a fenda da Harpia durante varreduras silenciosas de vigias em segundo plano.
- Rodar o mesmo vigia duas vezes em paralelo (ex.: startup automático + clique manual simultâneo) ou sobrecarregar fontes disparando 10 vigias ao mesmo tempo.
- Duplicar lógica de busca: vigias devem reutilizar o núcleo de `search_materials` extraído para uma função interna compartilhada em Rust.

---

## 3. Constraints

- **Zero novas dependências** em `Cargo.toml` ou `package.json`.
- **SQLite compatível com bancos existentes:** Tabelas criadas via `CREATE TABLE IF NOT EXISTS` em `Database::init_schema`, preservando integralmente `shelf_items`.
- **Concorrência segura:** Um `tokio::sync::Mutex<()>` de vigias em `AppState` (ou lock por execução de vigias) serializa varreduras de vigias, e o startup automático limita cada rodada a no máximo **5 vigias vencidos** para não gerar rajada de tráfego nas fontes.
- **Testabilidade:** Startup check automático é desabilitado quando `import.meta.env.MODE === "test"`, evitando requisições não determinísticas em Vitest.
- **Estética `unslop`:** Mesma paleta Obsidiana & Ouro Champanhe, IBM Plex Sans + JetBrains Mono, ícones `lucide-react` (`14px–16px`, `strokeWidth={1.5}`), zero glows.

---

## 4. Approaches Considered

| Abordagem | Resumo | Trade-offs |
|---|---|---|
| **A — Aba dedicada `~/vigias` (atalho `3`) + botão `Vigiar tema` no Radar (Escolhida)** | Terceira aba na Sidebar com badge de novidades, gerenciador de vigias e caixa de entrada Master-Detail exclusiva para achados novos. | Adiciona uma aba à Sidebar (`1`/`2`/`3`), mas dá espaço limpo para gerenciar múltiplos temas e revisar novidades sem poluir Radar nem Estante. |
| **B — Seção fixa na tela inicial do `~/radar` (Descartada)** | Card de vigias ao lado de `Sugestões rápidas` carregando novidades no próprio Radar. | Mantém 2 abas, mas esconde os vigias durante buscas ativas e aperta o espaço para revisar achados acumulados. |

**Decisão do usuário:** Abordagem **A**.

---

## 5. UX Sketch & User Flow

### 5.1 Sidebar (3 abas)
```text
Navegação
┃ [Compass]  Radar           [1]
  [Bookmark] Estante      12 [2]
  [Radio]    Vigias        4 [3]   <- badge champanhe (ou spinner braille se varrendo)
```

### 5.2 Botão `Vigiar tema` no `~/radar`
Na barra superior dos resultados de uma busca normal (quando `!batchMeta` e não for inspeção direta de URL única):
```text
~/resultados (8)                 [Radio] Vigiar tema   (ou [✓ Vigiado] se já existe vigia igual)
```
Clicar em `Vigiar tema` cria o vigia em 1 clique (`minScore = 75`, `intervalHours = 24`, `seedUrls` = URLs dos resultados atuais) e exibe toast: `Vigia criado para "<query>" · verificará a cada 24h`.

### 5.3 Tela `~/vigias`
```text
~/vigias
Radares Vigias                              [+ Novo vigia]  [Verificar todos]

┌────────────────────────────────────────────────────────────────────────────┐
│ [Todos (4)]  [Rust async · 24h · ≥75 (3)]  [LLM agents · 7d · ≥80 (1)]     │
│                                                                            │
│ Vigia selecionado: Rust async · PT+EN · corte ≥ 75 · último check há 2h    │
│ [Verificar agora]  [Editar]  [Pausar]  [Excluir]                           │
└────────────────────────────────────────────────────────────────────────────┘

┌─ Novidades não vistas (4) ───────────┬─ Inspeção do achado ───────────────┐
│  [Marcar todos como vistos]          │  91/100 · guia · EN · 15 min       │
│ ┃ 91  Tokio Internals Deep Dive      │  Tokio Internals Deep Dive         │
│       Rust async · Docs · 15m        │  Vigias: Rust async · há 10 min    │
│   84  Async Rust Patterns 2026       │  [█░░░░] Densidade · Confiança ... │
│       Rust async · YouTube · 22m     │  [Salvar na Estante] [Raio-X]      │
│       [Auto-salvo em #Rust]          │  [Abrir ↗]           [Dispensar]   │
└──────────────────────────────────────┴────────────────────────────────────┘
```

---

## 6. Technical Specification

### 6.1 Esquema SQLite (`src-tauri/src/db.rs`)

Ativar `PRAGMA foreign_keys = ON;` no `init_schema()` e criar:

```sql
CREATE TABLE IF NOT EXISTS radar_watches (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    query TEXT NOT NULL,
    must_have TEXT,
    formats_json TEXT NOT NULL DEFAULT '[]',
    language TEXT NOT NULL DEFAULT 'both',
    level TEXT NOT NULL DEFAULT 'any',
    min_score INTEGER NOT NULL DEFAULT 75,
    interval_hours INTEGER NOT NULL DEFAULT 24,
    auto_save_collection TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    last_checked_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watch_seen_urls (
    watch_id TEXT NOT NULL,
    canonical_url TEXT NOT NULL,
    seen_at TEXT NOT NULL,
    PRIMARY KEY (watch_id, canonical_url),
    FOREIGN KEY (watch_id) REFERENCES radar_watches(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS watch_findings (
    id TEXT PRIMARY KEY,
    watch_id TEXT NOT NULL,
    url TEXT NOT NULL,
    canonical_url TEXT NOT NULL,
    card_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    found_at TEXT NOT NULL,
    UNIQUE (watch_id, canonical_url),
    FOREIGN KEY (watch_id) REFERENCES radar_watches(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_watch_findings_watch_status ON watch_findings(watch_id, status);
CREATE INDEX IF NOT EXISTS idx_watch_findings_found_at ON watch_findings(found_at DESC);
```

### 6.2 Modelos & Contratos IPC (`models.rs` & `types/crivo.ts`)

Todos serializados em `camelCase`:
- `FindingStatus`: `"new" | "saved" | "dismissed"`
- `RadarWatch`: `{ id, label, query, mustHave, formats, language, level, minScore, intervalHours, autoSaveCollection, enabled, lastCheckedAt, lastError, createdAt, updatedAt, newFindingsCount, totalSeenCount }`
- `WatchFinding`: `{ id, watchId, watchLabel, url, status, foundAt, card, autoSavedCollection: string | null }`
- `CreateWatchRequest`: `{ label: string | null, query: string, mustHave: string | null, formats: MaterialFormat[], language: LanguageFilter, level: DifficultyLevel, minScore: number, intervalHours: number, autoSaveCollection: string | null, seedUrls: string[], markCheckedNow: boolean }`
- `UpdateWatchRequest`: `{ label?: string | null, minScore?: number | null, intervalHours?: number | null, autoSaveCollection?: string | null, clearAutoSave?: boolean, enabled?: boolean | null }` *(os critérios de busca `query`, `mustHave`, `formats`, `language`, `level` são imutáveis após a criação para manter o histórico `watch_seen_urls` coerente)*
- `WatchRunResult`: `{ watchId, watchLabel, checkedAt, newFindingsCount, autoSavedCount, totalApprovedInSearch, error: string | null }`

### 6.3 Execução Compartilhada & Comandos Tauri (`commands.rs`, `lib.rs`, `tauri.ts`)

1. **Extração de `execute_search_core(client, request, emit)`** em `commands.rs`:
   - `search_materials` chama `execute_search_core` emitindo eventos em `crivo://telemetry`.
   - Execução de vigia chama o mesmo `execute_search_core` com um callback interno coletor (não emite para `crivo://telemetry`, garantindo zero poluição no `TelemetryConsole` do Radar e zero disparo da Harpia em segundo plano).
   - **Detecção de falha e cooldown offline *(decisão do designer)*:** Como `run_search_pipeline` degrada graciosamente falhas individuais de fontes via `TelemetryStatus::Warn`, `run_watch` coleta os avisos de falha das fontes no callback interno. Se **todas** as fontes falharem/derem timeout (`approved.is_empty() && discarded.is_empty() && !adapter_warnings.is_empty()`), a rodada é considerada falha de rede: grava `last_error = Some(resumo)`, retorna `WatchRunResult.error = Some(...)` e **não avança `last_checked_at`** (assim abrir o app offline não queima o intervalo de 24h/7d). Quando ao menos uma fonte responde normalmente, limpa `last_error = None` e atualiza `last_checked_at = now`.
2. **Comandos Tauri:**
   - `list_watches(state) -> Result<Vec<RadarWatch>, String>`
   - `create_watch(state, request: CreateWatchRequest) -> Result<RadarWatch, String>`: valida `query` não-vazia, insere em `radar_watches` (definindo `last_checked_at = Some(now)` quando `mark_checked_now == true`, como ao clicar `Vigiar tema` no Radar; ou `None` quando `false`, como no `+ Novo vigia`) e semeia `watch_seen_urls` com os `seed_urls` (normalizados via `canonical_url`).
   - `update_watch(state, id: String, request: UpdateWatchRequest) -> Result<RadarWatch, String>`
   - `delete_watch(state, id: String) -> Result<(), String>`
   - `list_watch_findings(state, watch_id: Option<String>, include_dismissed: bool) -> Result<Vec<WatchFinding>, String>`: retorna achados ordenados por `found_at DESC`, acompanhados de `watchLabel` e `autoSavedCollection` (derivado do vigia quando o achado já está na Estante).
   - `update_finding_status(state, id: String, status: FindingStatus) -> Result<WatchFinding, String>`
   - `mark_all_findings_seen(state, watch_id: Option<String>) -> Result<usize, String>`: marca todos os achados com `status = 'new'` (globalmente ou de um vigia específico) como `'dismissed'`.
   - `run_watch(state, id: String) -> Result<WatchRunResult, String>`: adquire `state.watch_lock.lock().await`, executa busca para o vigia, filtra aprovados com `score >= min_score` cuja `canonical_url` não está em `watch_seen_urls` nem em `shelf_items`, grava os novos em `watch_findings` (`status = 'new'`), registra todas as URLs aprovadas da rodada em `watch_seen_urls`, auto-salva na Estante via `save_materials_batch` se `auto_save_collection` estiver definido, atualiza `last_checked_at` / `last_error` e retorna `WatchRunResult`.
   - `run_due_watches(state, force_all: bool) -> Result<Vec<WatchRunResult>, String>`: adquire `state.watch_lock.lock().await`. Se `force_all == true`, roda todos os vigias `enabled = 1`; se `force_all == false` (startup automático), seleciona até **5** vigias `enabled = 1` com `interval_hours > 0` vencidos (`last_checked_at IS NULL` ou `now - last_checked_at >= interval_hours`), ordenados pelos mais antigos primeiro, e executa sequencialmente.

### 6.4 Fluxo Frontend (`App.tsx`, `Sidebar.tsx`, `RadarView.tsx`, `VigiasView.tsx`)

- **`App.tsx`**:
  - Mantém `watches`, `watchFindings`, `watchScanning`, `unreadFindingsCount`.
  - Carrega `listWatches()` e `listWatchFindings(null, false)` na montagem (junto com `refreshShelf()`).
  - No startup (fora de `MODE === "test"`), dispara uma única chamada silenciosa `runDueWatches(false)` após 1.5s; se retornarem novidades (`sum(newFindingsCount) > 0`), atualiza `watches`/`watchFindings`/`shelf` e exibe um toast discreto (`"Vigias encontraram N novidades"`).
  - Atalho global `3` alterna para `activeView = "vigias"`.
  - Ao salvar um achado na Estante a partir de `VigiasView` (`handleSaveFindingToShelf`), chama `saveToShelf(finding.card, collection)` + `updateFindingStatus(finding.id, "saved")` e atualiza Estante + Vigias.
- **`RadarView.tsx`**:
  - Recebe `lastSearchRequest`, `existingWatches`, `onCreateWatchFromSearch`.
  - Exibe botão `Vigiar tema` (ou `✓ Vigiado` desabilitado) no cabeçalho dos resultados de buscas normais (oculto em `batchMeta` e inspeção de URL única).
- **`VigiasView.tsx`**:
  - **Painel `+ Novo vigia` (criação):** tema (`query`), `--foco`, formato (`Todos`/Vídeos/PDFs/Guias/Cursos), idioma, nível, nota mínima (`60`/`75`/`85`), frequência (`24h` / `7d` / `Manual`), auto-salvar opcional em coleção. Ao criar por aqui (`markCheckedNow: false`, `seedUrls: []`), dispara imediatamente `runWatch(created.id)` para entregar os primeiros achados na hora em vez de esperar 24h.
  - **Painel `Editar` (vigia existente):** exibe os critérios de busca originais em modo leitura (pills) e permite alterar `label`, `minScore`, `intervalHours`, `autoSaveCollection` e `enabled` — mantendo o histórico de URLs vistas coerente.
  - Filtro por vigia (`Todos` ou vigia específico) com controles individuais (`Verificar`, `Editar`, `Pausar/Retomar`, `Excluir`).
  - Split Master-Detail (`lg:grid-cols-[minmax(0,1fr)_380px]`) para os achados com `status === "new"`, suporte a `Raio-X` via `DetailDrawer`, `Salvar na Estante` com escolha de coleção e `Dispensar` / `Marcar todos como vistos`.

---

## 7. Calls Made by Designer (for User Confirmation)

1. **Nota mínima padrão de `75` e frequência `24h` ao clicar `Vigiar tema`:** Garante que vigias tragam apenas achados de alta qualidade por padrão (editável em 1 clique dentro de `~/vigias`).
2. **Achados auto-salvos ainda aparecem como `new` na caixa de entrada `Vigias` (com selo de salvo):** Assim o usuário fica sabendo o que o vigia salvou automaticamente na Estante e limpa a caixa de entrada quando revisar.
3. **Execução silenciosa em segundo plano (sem poluir `TelemetryConsole` nem disparar a Harpia):** Evita interromper a leitura no Radar quando vigias vencidos rodam ao abrir o app; o status aparece como spinner discreto na Sidebar e toast apenas se surgirem novidades.
4. **Teto de 5 vigias vencidos por inicialização, rodando sequencialmente sob lock (`watch_lock`):** Protege contra rate-limit nas fontes e impede execuções concorrentes duplicadas.
5. **Frequência `0` = Manual:** Permite guardar buscas favoritas como vigias sob demanda sem rodar no startup.
6. **Falha total de rede não queima o intervalo (`last_checked_at`):** Se todas as fontes falharem (ex.: app aberto offline), o vigia registra `last_error` mas mantém `last_checked_at` intacto para tentar novamente na próxima abertura online.
7. **Critérios de busca fixos ao editar & primeiro check imediato no `+ Novo vigia`:** Criar via `Vigiar tema` no Radar já marca `last_checked_at = now` (não repete a busca na hora); criar via `+ Novo vigia` em `~/vigias` já dispara a primeira verificação imediatamente. Ao editar um vigia existente, alteram-se rótulo, corte, frequência, pausa e auto-save (para mudar o tema, cria-se um novo vigia sem corromper o histórico de vistos).

---

## 8. Left to the Builder

- Organização modular no backend Rust (ex.: métodos de DB em `db.rs` e helpers de vigia em `watches.rs` ou `commands.rs`).
- Escolha exata dos ícones `lucide-react` (`Radio`, `RefreshCw`, `Pause`, `Play`, `Plus`, `Trash2`, `CheckCheck`, `SlidersHorizontal`) com `strokeWidth={1.5}`.
- Cobertura completa de testes unitários em Rust (CRUD de vigias, `ON DELETE CASCADE`, `seed_urls`, detecção de vencidos, deduplicação contra `watch_seen_urls` e `shelf_items`, auto-save preservando coleções) e Vitest (`VigiasView`, botão `Vigiar tema` no `RadarView`, atalho `3` e badge na `Sidebar`).
