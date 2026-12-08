# Oficina Parte 1: Dissecador de Repositórios ("Por onde ler este código?") — Design

**Data:** 2026-12-08  
**Projeto:** Crivo (`d:\Antigravity\crivo`, branch `main`)  
**Escopo:** Backend Rust determinístico (`repo_dissector.rs`, `models.rs`, `commands.rs`, `lib.rs`) + Nova aba `Oficina` (`~/oficina`, atalho `5`) com `OficinaView.tsx` e `RepoDissectorPanel.tsx`. **Zero novas dependências Cargo ou npm.**

---

## 1. Objetivo e Motivação
Quando alguém clona ou abre um repositório desconhecido para estudar como ele foi construído, o maior bloqueio é olhar 100–500 arquivos e não saber por onde começar. Ferramentas genéricas de produtividade não resolvem isso, e jogar um repositório inteiro num chat de IA é caro, lento ou explode o limite de contexto.

O **Dissecador de Repositórios** usa o motor nativo em **Rust** do Crivo para analisar **100% deterministicamente (zero IA obrigatória)** a estrutura real de qualquer projeto — seja uma **pasta local do PC (100% offline)** ou uma **URL pública do GitHub** — e devolver:
1. Um **mapa macro da arquitetura** (stack detectada, diretórios-chave, contagem de arquivos e linhas de código).
2. Uma **ordem cirúrgica de leitura** (6 a 12 arquivos essenciais divididos em 4 fases: *Entrada → Dados & Contratos → Núcleo → Fluxos & Interface*), filtrando boilerplate, testes, lockfiles e código gerado.
3. Um **inspetor interativo** por arquivo mostrando símbolos principais (`fn`, `struct`, `export`, `class`), quem importa o arquivo, o que ele importa e uma prévia limpa do código — com opção de abrir o arquivo localmente (ou no GitHub) e ponte opcional para IA (*Copiar mapa p/ IA* ou *Explicar arquitetura com IA*).

## 2. Não-Objetivos / Anti-Objetivos
- Não construir um IDE nem um parser AST completo (Tree-sitter): análise léxica/regex bem calibrada para imports e símbolos públicos é rápida, previsível, cross-platform e exige zero novas crates.
- Não clonar repositórios Git via `git clone` no disco do usuário ao analisar URLs do GitHub (usa a API pública de árvore + `raw.githubusercontent.com` em memória).
- Não exigir chave de API do GitHub nem chave de IA para funcionar.
- Não poluir a barra lateral com muitas abas: tanto o Dissecador (Parte 1) quanto o futuro Raio-X Offline de Pastas & PDFs (Parte 2) ficam unificados na **5ª aba `Oficina` (`~/oficina`, atalho `5`)**.

## 3. Abordagens Consideradas
- **Abordagem A — Aba `Oficina` (`5`) com suporte a Pastas Locais + URLs Públicas do GitHub (Escolhida):** mantém a barra lateral enxuta (5 itens), funciona 100% offline em projetos locais e também permite colar um link `github.com/owner/repo` sem precisar clonar nada manualmente.
- **Abordagem B — Duas abas separadas na Sidebar (`5` Código e `6` Pastas):** deixaria a navegação principal sobrecarregada.
- **Abordagem C — Apenas pastas locais:** exigiria que o usuário clonasse manualmente qualquer projeto open-source antes de dissecar.

---

## 4. Arquitetura e Contratos

### 4.1. Entrada Unificada (`dissect_repository`)
- **Detecção automática de origem (`RepoSourceKind::Local | RepoSourceKind::Github`):**
  - Se `target.trim()` começar com `http://` ou `https://` (ou `github.com/`), valida host `github.com` (ou `www.github.com`) e extrai `{owner}/{repo}` (e opcionalmente `/tree/{branch}`). Rejeita outros domínios ou esquemas inválidos com erro claro em português.
  - Caso contrário, trata como caminho de pasta local: valida que o caminho existe e é um diretório (`is_dir()`).

### 4.2. Coleta Segura de Arquivos (`src-tauri/src/repo_dissector.rs`)
- **Regras de filtragem compartilhadas (Local e GitHub):**
  - Diretórios ignorados: `.git`, `node_modules`, `target`, `dist`, `build`, `.next`, `.nuxt`, `.vite`, `.superpowers`, `vendor`, `venv`, `.venv`, `__pycache__`, `coverage`, `.cache`, `out`, `bin`, `obj`, `.idea`, `.vscode`, `gen`.
  - Extensões de código-fonte suportadas: `.rs`, `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.py`, `.go`, `.java`, `.kt`, `.cs`, `.c`, `.cc`, `.cpp`, `.h`, `.hpp`, `.rb`, `.php`, `.swift`.
  - Manifests lidos para detecção de stack (sem entrar na ordem principal de leitura de código): `package.json`, `Cargo.toml`, `pyproject.toml`, `go.mod`, `README.md`.
  - Arquivos ignorados: `*.min.js`, `*.min.css`, `*.bundle.js`, `*.d.ts`, lockfiles (`package-lock.json`, `Cargo.lock`, `yarn.lock`, `pnpm-lock.yaml`), arquivos > `256 KB` (`MAX_FILE_BYTES = 262_144`).
- **Coleta Local:**
  - Varredura iterativa com `std::fs::read_dir` usando `file_type()` (nunca segue symlinks para evitar loops e fuga do diretório raiz), profundidade máxima `14`, teto de `1.500` arquivos-fonte.
  - Caminhos normalizados em formato relativo POSIX (`/`).
- **Coleta GitHub (sem clone e sem token):**
  - `GET https://api.github.com/repos/{owner}/{repo}` (Header `User-Agent: crivo-study-radar/0.1`, `Accept: application/vnd.github+json`) → obtém `default_branch`, `description`, `stargazers_count`, `language`.
  - `GET https://api.github.com/repos/{owner}/{repo}/git/trees/{branch}?recursive=1` → obtém a árvore completa em 1 request.
  - Trata `404` ("Repositório não encontrado ou privado — clone localmente e aponte a pasta") e `403`/`429` ("Limite público da API do GitHub atingido — tente novamente mais tarde ou aponte uma pasta local").
  - Pré-seleciona os até `40` arquivos-fonte mais promissores (priorizando manifests, entrypoints, arquivos em `src/`/`lib/`/`app/`/`cmd/`/`pkg/` e excluindo testes) e baixa o conteúdo em paralelo (semáforo concorrência `6`, timeout individual `10s`) via `https://raw.githubusercontent.com/{owner}/{repo}/{branch}/{encoded_path}` (que não consome cota da API REST).
  - Se a árvore tiver mais arquivos do que os baixados, registra aviso transparente em `warnings` (ex.: `"Repositório grande: analisados os 40 arquivos centrais de 218 arquivos-fonte."`).

### 4.3. Extração de Imports, Símbolos e Grafo Interno (100% Determinístico)
- **Imports por família de linguagem:**
  - **JS/TS:** `import ... from '...'`, `export ... from '...'`, `require('...')`, `import('...')` (apenas relativos `./`, `../` ou alias `@/` → `src/`).
  - **Rust:** `mod foo;`, `use crate::foo...`, `use super::foo...` (resolvidos para `foo.rs`, `foo/mod.rs` ou módulos sob `src/`).
  - **Python:** `from .foo import ...`, `from a.b import ...`, `import a.b` (resolvidos para `a/b.py` ou `a/b/__init__.py`).
  - **Go:** imports internos contendo o module path de `go.mod` → resolvidos para arquivos do pacote correspondente.
  - **C/C++:** `#include "local.h"`.
- **Símbolos-chave (até 8 por arquivo):**
  - Extração via regex de declarações principais: `pub (async)? (fn|struct|enum|trait)` (Rust), `export (default )?(async )?(function|class|const|interface|type)` (JS/TS), `(async )?def` / `class` (Python), `func` / `type ... (struct|interface)` (Go), `public ... class/interface` (Java/C#).
- **Classificação de Papel (`FileRole`):**
  - `Test`: caminho contendo `__tests__/`, `/tests/`, `/test/`, `.test.`, `.spec.`, `_test.go`, `test_*.py`. (Contabilizado em `test_files_count`, excluído da `reading_order`.)
  - `Entrypoint`: basename em `main.*`, `index.*`, `app.*`, `App.*`, `lib.rs`, `server.*`, `cli.*`, `__main__.py`, `mod.rs` na raiz, `cmd/*/main.go`.
  - `DataModel`: basename ou pasta contendo `model`, `models`, `types`, `schema`, `entity`, `entities`, `db`, `database`, `store`, `state`.
  - `Core`: arquivos não-teste com `in_degree >= 2` ou em `core/`, `engine/`, `domain/`, `lib/`, `scoring`, `parser`, `pipeline`.
  - `Feature`: demais módulos funcionais (`commands`, `routes`, `handlers`, `controllers`, `views`, `components`, `pages`, `services`, `sources`, etc.).
- **Pontuação (`importance_score: u8`, 0–100) e Ordem Cirúrgica (`reading_order`, 6 a 12 itens):**
  - `base` por papel: `Entrypoint` (50), `Core` (44), `DataModel` (42), `Feature` (34).
  - Bônus: `+min(in_degree * 9, 30)`, `+min(out_degree * 3, 12)`, `+min(key_symbols.len() * 2, 12)`, `+6` se `30 <= loc <= 600` (faixa didática ideal), `-12` se `loc < 12` (re-export trivial) ou `loc > 2500` (arquivo monolítico/gerado). Clamp em `1..=100`.
  - Seleção: pega os top `12` arquivos não-teste por `importance_score` garantindo pelo menos 1 `Entrypoint` (se existir) e cobertura equilibrada das fases presentes (`entry`, `data`, `core`, `feature`), evitando que uma única pasta domine 100% quando há múltiplas pastas relevantes.
  - Ordenação final por fase pedagógica: `Entry (1)` → `Data (2)` → `Core (3)` → `Feature (4)`, desempatando por `importance_score` desc e `in_degree` desc.
  - Cada item recebe `why_read` objetivo em português (ex.: `"Ponto de entrada Rust · conecta 7 módulos internos e define 5 símbolos principais"`), `imported_by` (até 6 caminhos), `imports` (até 6 caminhos), `preview_lines` (até 45 linhas / 2.200 caracteres, truncado em fronteira de caractere UTF-8) e `source_url` (`Some("https://github.com/...")` para GitHub, `None` para local).

### 4.4. Modelos Serde (`src-tauri/src/models.rs` & `src/types/crivo.ts`)
Todos serializados em `camelCase`:
- `RepoSourceKind`: `"local" | "github"`
- `ReadingPhase`: `"entry" | "data" | "core" | "feature"`
- `RepoModuleSummary`: `{ path, fileCount, loc: Option<usize>, primaryLanguage }` *(em repos grandes do GitHub >40 arquivos, `fileCount` reflete a árvore Git completa para mostrar a macro-arquitetura real; `loc` é `Some(n)` apenas para módulos com arquivos baixados e `None` nos demais, evitando exibir `0 linhas` enganoso)*
- `RepoReadingStep`: `{ order, phase, phaseLabel, path, language, loc, inDegree, outDegree, importanceScore, keySymbols, imports, importedBy, whyRead, previewLines, sourceUrl }`
- `RepoDissection`: `{ name, sourceKind, sourceLabel, description, stack, totalSourceFiles, analyzedFiles, testFilesCount, totalLoc, isPartialAnalysis, modules, readingOrder, warnings, elapsedMs }` *(quando `isPartialAnalysis == true`, a UI rotula `totalLoc` claramente como linhas dos arquivos analisados na amostra)*

### 4.5. Comandos Tauri & Segurança (`src-tauri/src/commands.rs` & `lib.rs`)
1. `dissect_repository(state, target: String) -> Result<RepoDissection, String>`
   - Se local, armazena o caminho canonicalizado em `state.last_dissected_root: std::sync::Mutex<Option<PathBuf>>`. Se GitHub, limpa `last_dissected_root` para `None`.
2. `reveal_repo_file(app, state, relative_path: String) -> Result<(), String>` *(Decisão de segurança — Windows RCE guard)*
   - Valida que `last_dissected_root` está preenchido, rejeita caminhos absolutos ou `..`, resolve `root.join(relative_path)`, canonicaliza e exige `canon_file.starts_with(&canon_root)` e `canon_file.is_file()`.
   - Remove prefixo verbatim Windows (`\\?\UNC\` / `\\?\`) e chama `app.opener().reveal_item_in_dir(display_path)` em vez de `open_path` — garantindo que clicar em arquivos `.js`/`.py` de repositórios desconhecidos **nunca** execute `wscript.exe`/`python.exe` no Windows, destacando o arquivo com segurança no Explorer/gerenciador de arquivos.
3. `build_repo_ai_prompt(dissection: RepoDissection) -> Result<AiPromptBundle, String>` *(Decisão de privacidade — metadados apenas)*
   - Monta um prompt compacto (< 6.000 chars) usando **estritamente metadados estruturais** (stack, módulos, caminhos, papéis, símbolos públicos, grafo de imports e `whyRead`) — **nunca inclui `previewLines` / código-fonte bruto**, protegendo repositórios privados locais.
4. `explain_repo_with_ai(state, dissection: RepoDissection) -> Result<AiAnalysisResult, String>`
   - Reutiliza `build_repo_ai_prompt` (metadados apenas) + `ai_client::run_completion` com o provedor configurado em `app_settings`. Retorna erro amigável se `ai_provider == None`.

### 4.6. Interface do Usuário (`OficinaView.tsx`, `Sidebar.tsx`, `App.tsx`, `GuiaView.tsx`)
- **`Sidebar.tsx`:** adiciona 5ª aba `Oficina` (`Wrench`, keycap `5`, `navRailY = 160`), atualizando `ActiveView = "radar" | "estante" | "vigias" | "guia" | "oficina"`.
- **`OficinaView.tsx` (`~/oficina`):**
  - Header com 2 sub-abas: **`Dissecador de Código`** (ativo) e **`Raio-X de Pastas & PDFs`** (indicador discreto *"Em breve · Parte 2"*).
  - Input principal aceitando caminho local ou URL pública do GitHub + botão **"Dissecar"** + 2 chips de exemplo rápido (`github.com/BurntSushi/ripgrep` e `github.com/tauri-apps/tauri`, além de dica para colar caminho de uma pasta local).
  - Estado de resultado em **Master-Detail Obsidian & Champagne Gold**:
    - Faixa de resumo: nome, stack tags, arquivos/LOC (indicando amostra quando `isPartialAnalysis`), tempo, botões **"Copiar mapa p/ IA"** e (se IA configurada) **"Explicar arquitetura com IA"** (exibindo resposta inline expansível).
    - Faixa de **Módulos principais** (diretórios com contagem de arquivos e LOC quando disponível).
    - Esquerda: lista `~/ordem-de-leitura` (`#1..#N`) com badge de fase, caminho, linguagem, LOC, `← N refs` e navegação por teclado `j`/`k`.
    - Direita (sticky): inspetor detalhado do arquivo selecionado com *"Por que ler"*, símbolos-chave, chips de `Importado por` e `Importa` (clicáveis para saltar direto para o passo correspondente quando presente na lista!), botão **"Mostrar na pasta"** (local) / **"Abrir no GitHub"** (remoto), botão **"Copiar caminho"** e prévia de código em `JetBrains Mono`.
- **`App.tsx`:** atalho global `5` → `switchView("oficina")`, handlers para os 4 novos comandos IPC, e atualização do atalho `1–5` no `GuiaView.tsx`.

## 5. O Que Fica a Critério do Implementador
- Ajuste fino dos pesos exatos de pré-seleção dos 40 arquivos do GitHub e da detecção de frameworks comuns a partir de `package.json` / `Cargo.toml`.
- Layout responsivo e espaçamentos internos seguindo estritamente os tokens CSS de `src/index.css` (`--bg`, `--bg-deep`, `--bg-card`, `--bg-raised`, `--accent`, `--line`).
