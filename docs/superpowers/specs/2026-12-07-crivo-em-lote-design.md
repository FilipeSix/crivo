# Crivo em Lote — Design Specification

**Date:** 2026-12-07  
**Project:** Crivo (`d:\Antigravity\crivo`, branch `feat/crivo-v1`)  
**Phase:** 1 of 3 (Automação de Processos: 1. Crivo em Lote → 2. Radares Vigias → 3. Ponte Automática de Estudo)  
**Status:** Draft (pending user approval)

---

## 1. Intent & Why

Estudantes acumulam listas de links soltos (abas abertas, mensagens de WhatsApp/Discord, páginas do Notion, arquivos `.txt`/`.md`, favoritos `.html` exportados do navegador) e perdem tempo abrindo um por um para descobrir o que presta. Hoje o Crivo só inspeciona uma URL por vez via `inspect_url`.

O **Crivo em Lote** automatiza a triagem de até 30 links de uma só vez diretamente dentro do `~/radar`: extrai URLs válidas de texto livre ou arquivos importados, remove duplicatas, pula opcionalmente materiais já salvos na Estante, inspeciona em paralelo com telemetria ao vivo e fenda da Harpia, separa aprovados e descartados por nota mínima e permite salvar todos os aprovados numa coleção da Estante em 1 clique (ou automaticamente ao concluir).

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Integrado ao `~/radar` (Abordagem A):** Nenhuma aba nova na Sidebar; reaproveita o Master-Detail, o Raio-X, a comparação com IA e a Estante já existentes.
- **Entrada sem atrito:**
  - Detecção automática ao colar 2+ URLs na barra de comando principal do Radar (abre o painel de lote preenchido sem poluir o input de uma linha).
  - Botão discreto `Lote` na barra de filtros para abrir manualmente o painel, colar texto livre ou importar arquivo (`.txt`, `.md`, `.markdown`, `.html`, `.htm`, `.csv` — incluindo favoritos exportados do Chrome/Edge/Firefox).
- **Extração e higiene determinística:** Reconhece URLs nuas, links Markdown `[texto](url)` e tags HTML `<a href="url">`, limpa pontuação final (`.,;:!?)]}>"'`), rejeita esquemas não-HTTP(S) e deduplica via `canonical_url`.
- **Inspeção paralela segura em Rust:** Semáforo com concorrência máxima de **5 requisições simultâneas**, timeout de **10s por URL** e teto de **30 URLs únicas por lote**.
- **Triagem automática configurável:**
  - Nota de corte mínima configurável (`minScore`, padrão `60`, atalhos `50` / `60` / `75`).
  - Opção **Pular já salvos na Estante** (marcada por padrão).
  - Opção **Auto-salvar aprovados na coleção** (desmarcada por padrão — escolha proposta para que o usuário revise antes de gravar, podendo ativar automação total quando quiser).
  - Botão de **1 clique** na lista de resultados: `Salvar N aprovados` em uma coleção escolhida.
- **Estética `unslop` preservada:** Tokens Obsidiana & Ouro Champanhe, IBM Plex Sans + JetBrains Mono, ícones `lucide-react` (`strokeWidth={1.5}`), zero glows ou dependências novas.

### Non-Goals
- Expandir playlists do YouTube em vídeos individuais via YouTube Data API (uma URL de playlist colada entra como uma única URL nesta fase).
- Monitoramento agendado / Radares Vigias (Fase 2).
- Chamada direta a APIs de LLM ou exportação para Obsidian/Markdown (Fase 3).
- Alterar o comportamento da busca normal, da inspeção de URL única ou de qualquer atalho de teclado existente.

### Anti-Goals
- Disparar 30+ requisições HTTP simultâneas sem controle de concorrência (risco de travamento ou rate-limit).
- Silenciar falhas: URLs com erro HTTP ou timeout devem aparecer claramente em `discarded` com o motivo explícito.
- Salvar itens na Estante sem consentimento explícito (só salva quando o usuário clicar em `Salvar aprovados` ou marcar explicitamente `Auto-salvar aprovados`).

---

## 3. Constraints

- **Zero novas dependências** em `Cargo.toml` ou `package.json` (`tokio::sync::Semaphore`, `futures`, `regex`, `scraper`, `url`, `rusqlite` já estão instalados; importação de arquivo usa `<input type="file">` padrão do browser/webview, funcionando tanto no Tauri quanto em Vitest/jsdom).
- **Compatibilidade total:** Todos os 18 testes de frontend e todos os testes Rust existentes devem continuar passando.
- **Atalhos globais seguros:** Os atalhos de teclado de `App.tsx` e `RadarView.tsx` (`/`, `1`, `2`, `j`, `k`, `Space`, `s`, `x`) continuam ignorados quando o foco está dentro de `<textarea>` ou `<input>` do painel de lote / coleção.

---

## 4. Approaches Considered

| Abordagem | Resumo | Trade-offs |
|---|---|---|
| **A — Integrado no `~/radar` (Escolhida)** | Painel expansível dentro do `SearchBar` + auto-detecção de múltiplos links colados; resultados renderizados no mesmo Master-Detail do Radar com barra de salvamento em massa. | Mantém Sidebar enxuta e reaproveita comparação/Raio-X/Harpia sem duplicar telas; painel de entrada fica compacto dentro do Radar. |
| **B — Nova aba dedicada `~/lote` (Descartada)** | Terceira aba na Sidebar (atalho `3`) com tela própria de drag-and-drop, pré-seleção de links e fila dedicada. | Mais espaço para grandes lotes, mas fragmenta a navegação e duplica o Master-Detail e a comparação de resultados. |

**Decisão do usuário:** Abordagem **A**.

---

## 5. UX Sketch & User Flow

### 5.1 Barra de comando com painel `Lote` expandido

```text
╭──────────────────────────────────────────────────────────────────────────╮
│ ❯ O que você quer aprender? Ou cole um link...               [Filtrar]  │
├──────────────────────────────────────────────────────────────────────────┤
│ tipo [Todos] Vídeos PDFs Guias Cursos  │  idioma [PT + EN] PT EN        │
│ nível [Qualquer] Iniciante Interm. Av. │  foco [+ --foco]  │ [Lote ▾]   │
├──────────────────────────────────────────────────────────────────────────┤
│ CRIVO EM LOTE · cole links, texto do Notion/WhatsApp ou importe arquivo │
│ ┌──────────────────────────────────────────────────────────────────────┐ │
│ │ https://youtube.com/watch?v=...                                      │ │
│ │ https://doc.rust-lang.org/book/ch04-00-understanding-ownership.html  │ │
│ └──────────────────────────────────────────────────────────────────────┘ │
│ [Importar arquivo (.txt, .md, .html)]     12 únicos · 2 já na Estante   │
│                                                                          │
│ corte [50] [60] [75]   [✓] Pular já salvos   [ ] Auto-salvar em: [____] │
│                                        [Limpar]  [Passar no crivo (10)]  │
╰──────────────────────────────────────────────────────────────────────────╯
```

### 5.2 Fluxo ponta a ponta
1. **Entrada:**
   - O usuário cola um bloco com 2+ URLs direto no input principal do Radar **ou** clica em `Lote` e cola/importa um arquivo (`.txt`, `.md`, `.html`/`.htm`, `.csv`, limite de leitura 2 MB no frontend).
   - Se o arquivo for `.html`/`.htm` (ex.: favoritos do Chrome/Edge/Firefox), a extração lê todos os atributos `href="http(s)://..."` e também quaisquer URLs soltas.
   - O contador ao vivo informa: `N únicos`, quantas duplicatas foram removidas, quantas já estão na Estante (comparando via `canonicalUrl` com `savedUrls` já mantido no `App.tsx`) e um aviso se o texto tiver mais de 30 URLs únicas (apenas as 30 primeiras serão processadas).
2. **Execução:**
   - Ao clicar em `Passar no crivo (N)` (ou `Ctrl+Enter` no textarea), o `RadarView` entra em `loading = true` — disparando a Harpia + fenda no espaço-tempo + `TelemetryConsole` ao vivo com eventos `sourceId: "batch-triage"`.
   - O lote respeita os filtros ativos de `idioma`, `nível` e `--foco` (se preenchido, o motor pontua cobertura de conceitos; se vazio, usa o modo de inspeção direta 45/35/20).
3. **Resultados & Salvamento em massa:**
   - Os resultados aparecem no Master-Detail normal do Radar, ordenados da maior nota para a menor, com os itens abaixo de `minScore` ou inacessíveis na gaveta `Descartados pelo filtro`.
   - Um banner discreto acima da lista resume o lote (ex.: `Lote: 10 inspecionados · 7 aprovados (≥ 60) · 2 pulados por já estarem na Estante`).
   - Se `autoSaveCollection` estava ativo e salvou itens, mostra confirmação direta (`7 aprovados salvos automaticamente em "Rust"`) e atualiza `shelf` / `collections`.
   - Caso haja aprovados ainda não salvos na Estante, exibe uma barra inline compacta no cabeçalho dos resultados: campo de coleção (com sugestões das coleções existentes via `<datalist>`, padrão `"Gerais"` ou o `--foco` informado) + botão **`Salvar N aprovados`**, que chama `save_batch_to_shelf` em 1 única chamada IPC e marca todos como salvos.

---

## 6. Technical Specification

### 6.1 Extração de URLs (Rust + Espelho TS)

Regras determinísticas idênticas no backend (fonte de verdade) e no frontend (prévia ao vivo):
1. Extrair URLs de atributos HTML `href=["'](https?://[^"'\s]+)["']` (case-insensitive).
2. Extrair URLs nuas / Markdown via padrão `https?://[^\s<>"'`]+`.
3. Limpar pontuação de fechamento no fim de cada URL:
   - Remover `.,;:!?'"` finais repetidamente.
   - Remover `)` / `]` / `}` finais **somente** quando houver mais fechamentos que aberturas dentro da URL (preserva URLs como Wikipedia com parênteses balanceados).
4. Validar com `is_safe_http_url` (apenas `http` e `https` com host válido).
5. Normalizar com `canonical_url` (remove `#fragment`, trailing `/` e converte para lowercase — implementar helper idêntico `canonicalizeUrl(raw: string)` no frontend para o preview bater 100% com o backend).
6. Deduplicar preservando a ordem original de aparição (retornando todas as URLs únicas extraídas e `duplicate_count`).
7. **Ordem de filtro e teto de 30 URLs *(decisão do designer)*:** No `inspect_batch` (e no preview do frontend), a remoção de URLs já salvas (`skipAlreadySaved`) acontece **antes** do teto `MAX_BATCH_URLS = 30`. Assim, ao reimportar um arquivo de favoritos `.html` com 80+ links, o usuário consegue processar em ondas sucessivas de 30 links novos sem ficar travado nos 30 primeiros já salvos. `truncatedCount` contabiliza quantas URLs **elegíveis restantes** excederam 30.

### 6.2 Modelos & Contratos IPC

#### Rust (`src-tauri/src/models.rs`) & TypeScript (`src/types/crivo.ts`)
- **`BatchInspectRequest`** (`camelCase` na serialização):
  ```ts
  export interface BatchInspectRequest {
    rawInput: string;
    mustHave: string | null;
    language: LanguageFilter;
    level: DifficultyLevel;
    minScore: number; // 0..100, default 60
    skipAlreadySaved: boolean; // default true
    autoSaveCollection: string | null;
  }
  ```
- **`BatchInspectResponse`**:
  ```ts
  export interface BatchInspectResponse {
    response: SearchResponse;
    totalExtracted: number;
    skippedDuplicates: number;
    skippedAlreadySaved: number;
    truncatedCount: number;
    autoSavedCount: number;
    autoSaveCollection: string | null;
  }
  ```

#### Comandos Tauri (`src-tauri/src/commands.rs`, registrados em `lib.rs` e expostos em `src/lib/tauri.ts`)
1. **`inspect_batch(app, state, request: BatchInspectRequest) -> Result<BatchInspectResponse, String>`**
   - Extrai e deduplica URLs de `request.raw_input`. Se `0` URLs válidas, retorna erro legível (`"Nenhum link http:// ou https:// válido encontrado."`).
   - Se `request.skip_already_saved` for `true`, consulta `state.db.list_canonical_urls()?` e remove URLs já presentes na Estante, contando `skipped_already_saved`.
   - Se todos os links já estavam salvos na Estante, retorna `Ok(BatchInspectResponse)` com `approved: []`, `discarded: []` e um `warning` explicativo (em vez de erro), para a UI mostrar claramente `"Todos os N links deste lote já estão salvos na sua Estante"`.
   - Executa inspeção paralela com `Arc<tokio::sync::Semaphore>::new(5)` e `tokio::time::timeout(Duration::from_secs(10), inspect_single_url(&url, &client))`.
   - Emite telemetria `crivo://telemetry` com `source_id: "batch-triage"`:
     - Início: `Scan`, progress `10`, `"preparando N links para triagem"`
     - Por URL concluída: `Parse` (ou `Warn` em falha), progress escalado de `15` a `95`, `"inspecionado (k/N): <host ou título>"`
     - Fim: `Ok`, progress `100`, `"A aprovados · D descartados em X.Xs"`
   - Para cada URL inspecionada com sucesso:
     - Pontua via um entry point dedicado `score_batch_url(&cand, &content, request.must_have.as_deref(), request.language, request.level, min_score) -> ScoreOutcome` em `src-tauri/src/scoring.rs` *(decisão do designer)*:
       - **Filtro de idioma rigoroso:** se o usuário selecionou `PT` ou `EN` (não `PT + EN`) e o idioma detectado não bater (`!lang_matches`), descarta imediatamente com motivo claro (`"Idioma <X> fora do filtro <Y>"`) mesmo que a nota bruta seja alta.
       - **Com `--foco` preenchido:** aplica `score_candidate` e honra descartes por falta de cobertura do tema/conceitos pedidos, além do corte `card.score < min_score`.
       - **Sem `--foco` (modo direto 45/35/20):** pontua densidade/confiança/adequação e aplica o corte `card.score < min_score` (descartando com `"Nota X/100 abaixo do corte mínimo (Y)"` + principal alerta se existir).
     - Mantém `score_direct_url` (inspeção de URL única) inalterado para que o Raio-X individual continue sempre exibindo o card completo.
   - Para cada URL com erro ou timeout:
     - Adiciona em `discarded` com `score: 0`, `format: MaterialFormat::Guide` (ou inferido da URL: YouTube → `Video`, `.pdf`/arXiv → `Pdf`), `source_label: host`, `reason: "Timeout ao inspecionar (10s)"` ou mensagem do erro.
   - Ordena `approved` e `discarded` por `score` decrescente.
   - Se `request.auto_save_collection` for `Some(col)` não-vazio e `!approved.is_empty()`, chama `state.db.save_materials_batch(&approved, &col)?` e preenche `auto_saved_count` com a quantidade de itens **novos** gravados (itens que já existiam na Estante têm apenas o `card_json` atualizado sem sobrescrever sua coleção original).
   - Popula `response.query` com rótulo amigável (`"Lote (N links)"` ou `"Lote: <mustHave> (N links)"`) e `response.warnings` com resumos de truncamento (>30 elegíveis) ou links já salvos pulados.

2. **`save_batch_to_shelf(state, cards: Vec<MaterialCard>, collection: String) -> Result<Vec<ShelfItem>, String>`**
   - Salva um conjunto de `MaterialCard` na coleção escolhida em uma única transação SQLite no `Database::save_materials_batch`.
   - **Preservação de coleções existentes *(decisão do designer)*:** se alguma URL já estiver salva na Estante (ex.: `skipAlreadySaved` desmarcado ou salva individualmente antes do clique em massa), `save_materials_batch` **não move** o item de coleção — apenas mantém a coleção atual do usuário e retorna a lista final. Na UI, o botão `Salvar N aprovados` também envia apenas os aprovados ainda não salvos.

#### Banco de dados (`src-tauri/src/db.rs`)
- `list_canonical_urls(&self) -> Result<HashSet<String>, DbError>`: retorna todos os `canonical_url` (e `canonical_url(url)` para linhas antigas sem `canonical_url`) atualmente em `shelf_items`.
- `save_materials_batch(&self, cards: &[MaterialCard], collection: &str) -> Result<(Vec<ShelfItem>, usize), DbError>`: executa os inserts/updates dentro de uma transação SQLite (`conn.transaction()`), preservando a coleção de registros já existentes e retornando `(items, newly_inserted_count)`.

---

## 7. Calls Made by Designer (for User Confirmation)

1. **Auto-salvar começa desmarcado por padrão:** O fluxo padrão mostra os aprovados no Radar com botão de 1 clique `Salvar N aprovados`, e oferece a caixinha `Auto-salvar aprovados em: [coleção]` para quem quiser automação direta sem revisão prévia.
2. **Pular links já salvos na Estante começa marcado por padrão:** Evita re-baixar e re-pontuar links repetidos de favoritos ou listas que o usuário já organizou (com opção de desmarcar para reavaliar).
3. **Teto de 30 URLs novas por lote (aplicado após `skipAlreadySaved`) e concorrência de 5:** Permite processar arquivos grandes de favoritos (ex.: 100 links) em ondas de 30 links novos sem ficar preso nos já salvos, mantendo resposta rápida (4–12s) sem tomar bloqueio de YouTube/sites.
4. **Coleção sugerida e preservação de itens já organizados:** O salvamento em massa sugere `--foco` (se preenchido) ou `"Gerais"` com autocompletar das coleções existentes, e nunca sobrescreve a coleção de um material que já estava salvo na Estante.
5. **Filtro rigoroso de idioma e `--foco` no lote (`score_batch_url`):** Se o usuário escolheu `PT` ou `EN` (ou um `--foco`), links fora do idioma/tema vão para `Descartados pelo filtro` com motivo claro em vez de vazar nos aprovados.

---

## 8. Left to the Builder

- Organização interna do módulo Rust de extração/orquestração do lote (ex.: `src-tauri/src/batch.rs` ou helpers em `sources/mod.rs`).
- Escolha exata dos ícones `lucide-react` (`Layers`, `Upload`, `CheckCheck`, `SlidersHorizontal`, etc.) respeitando `14px–16px` e `strokeWidth={1.5}`.
- Cobertura de testes unitários em Rust (extração HTML/Markdown/texto, parênteses balanceados, deduplicação, cap de 30, `list_canonical_urls`, `save_materials_batch`, particionamento por `minScore`) e testes de UI em Vitest (auto-detecção de paste multi-URL, importação de arquivo `.html`/`.txt`, contagem ao vivo, disparo de `inspectBatch` e salvamento em massa `saveBatchToShelf`).
