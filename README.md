# Crivo

**Crivo** é um aplicativo desktop local-first (Tauri v2 + Rust + React/TypeScript + SQLite) para descobrir, filtrar, organizar e transformar materiais gratuitos de estudo em um plano real de aprendizagem — sem ruído, sem clickbait e sem depender de serviços pagos.

## Download (Windows & Linux)

Baixe o executável pronto na página de **[Releases](https://github.com/FilipeSix/crivo/releases/latest)**:

- **Windows:** baixe `Crivo_*_x64-setup.exe` (instalador recomendado) ou `.msi` e execute.
- **Linux (qualquer distribuição):** baixe `Crivo_*_amd64.AppImage`, rode `chmod +x Crivo_*_amd64.AppImage` e execute.
- **Linux (Ubuntu / Debian / Mint / Pop!_OS):** baixe `Crivo_*_amd64.deb` e instale com `sudo apt install ./Crivo_*_amd64.deb`.

---

## Principais Recursos

### 1. Radar & Busca Inteligente (`~/radar`, atalho `1`)
- Varre múltiplas fontes educacionais em paralelo (YouTube, Web/Docs, GitHub READMEs, Hacker News, Open Library e arXiv).
- Lê e analisa o **conteúdo real** de cada material (transcrições, seções, exemplos de código e cobertura bilíngue PT/EN), atribuindo uma nota transparente de **0 a 100** em 4 critérios e descartando clickbait ou ferramentas de software fora de contexto.
- Suporta filtro de termos obrigatórios (`--foco`), idioma (`PT+EN`, `PT`, `EN`), nível e formato (`Vídeo`, `PDF`, `Guia`, `Curso`).

### 2. Link Direto & Crivo em Lote
- **1 link:** cole qualquer URL na barra principal para tirar o Raio-X imediato.
- **Vários links (`Lote`):** cole listas de URLs, Markdown, CSV ou importe um arquivo HTML de favoritos do navegador para inspecionar e pontuar até 30 links por rodada, pulando duplicados ou itens já salvos e salvando os aprovados em 1 clique.

### 3. Raio-X, Comparativo & Ponte de IA (`x` / `Espaço`)
- Veja a decomposição da nota nos 4 critérios, trechos reais encontrados (com timestamp em vídeos) e alertas.
- Marque 2 ou 3 materiais com `Espaço` para comparar lado a lado.
- **3 modos de análise:** `Veredito`, `Resumo` e `Roteiro`.
- **Fluxo 100% gratuito:** `Copiar prompt` gera um prompt estruturado pronto para colar no Gemini, ChatGPT ou Claude web.
- **IA direta opcional:** conecte **Ollama local**, **Gemini** ou qualquer endpoint **OpenAI-compatível** nas `Configurações` (com chaves isoladas por provedor e vinculadas à origem no SQLite local).

### 4. Estante, Trilha de Estudo & Obsidian / Markdown (`~/estante`, atalho `2`)
- Salve materiais com `s`, organize por `#coleção`, registre anotações e acompanhe o progresso (`Para estudar`, `Estudando`, `Concluído`).
- **Montar trilha:** ordena sua coleção automaticamente em 3 etapas (`Fundamentos` → `Aprofundamento` → `Prática & Referência`), com enriquecimento opcional por IA.
- **Exportar Markdown:** gera notas idempotentes (`<slug>-<hash6>.md` + `_Índice.md`) com frontmatter YAML seguro e suporte a `[[wikilinks]]` do **Obsidian** ou links Markdown padrão.

### 5. Radares Vigias (`~/vigias`, atalho `3`)
- Clique em **Vigiar tema** após qualquer busca no Radar (ou crie manualmente em `+ Novo vigia`) para monitorar novidades periodicamente sem repetir links já vistos ou salvos.
- Opcionalmente, salve automaticamente novos achados acima da nota mínima direto em uma coleção da Estante.

### 6. Tutorial Inicial & Aba Guia (`~/guia`, atalho `4`)
- Tour rápido em 4 passos na primeira abertura e aba dedicada **Guia** com cartões práticos (*"Ir testar"*) e cola rápida de atalhos de teclado.

---

## Atalhos de Teclado

| Tecla | Ação |
| --- | --- |
| `/` | Focar barra de busca no Radar |
| `1` `2` `3` `4` | Alternar entre Radar, Estante, Vigias e Guia |
| `j` / `k` | Navegar para baixo / cima na lista |
| `Espaço` | Marcar ou desmarcar item para comparar |
| `s` | Salvar material selecionado na Estante |
| `x` | Abrir Raio-X detalhado |
| `Esc` | Fechar Raio-X, Configurações ou Tutorial |

---

## Stack Técnica

- **Desktop & Backend:** Tauri v2, Rust, Tokio, Reqwest, SQLite (`rusqlite` bundled), Scraper / Regex
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **Testes:** `cargo test` (66 testes unitários em Rust) + Vitest & Testing Library (50 testes no frontend)

---

## Como Rodar Localmente

### Pré-requisitos
- [Node.js](https://nodejs.org/) (v18+)
- [Rust & Cargo](https://rustup.rs/)
- Pré-requisitos de sistema do [Tauri v2](https://v2.tauri.app/start/prerequisites/) (no Windows: WebView2 + Visual Studio C++ Build Tools)

### Desenvolvimento
```bash
npm install
npm run tauri dev
```

### Build de Produção
```bash
npm run build
npm run tauri build
```

### Testes
```bash
# Frontend (Vitest)
npm run test

# Backend (Rust)
cd src-tauri
cargo test --lib
```
