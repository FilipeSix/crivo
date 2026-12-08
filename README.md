<div align="center">
  <img src="public/crivo-icon.svg" alt="Crivo — Ícone Harpia" width="96" height="96" />
  <h1>Crivo</h1>
  <p>
    <strong>Radar local-first de estudos</strong> para descobrir, filtrar, analisar com IA e organizar materiais gratuitos em trilhas e notas Obsidian — sem ruído e sem API paga.
  </p>

  <p>
    <a href="https://github.com/FilipeSix/crivo/releases/latest">
      <img src="https://img.shields.io/github/v/release/FilipeSix/crivo?style=flat-square&color=d4af63&labelColor=161619" alt="Última Release" />
    </a>
    <a href="https://github.com/FilipeSix/crivo/actions/workflows/ci.yml">
      <img src="https://img.shields.io/github/actions/workflow/status/FilipeSix/crivo/ci.yml?branch=main&style=flat-square&label=CI&labelColor=161619" alt="CI Status" />
    </a>
    <img src="https://img.shields.io/badge/plataforma-Windows%20%7C%20Linux-a39f98?style=flat-square&labelColor=161619" alt="Windows e Linux" />
    <img src="https://img.shields.io/badge/Tauri%20v2-Rust%20%2B%20React%20%2B%20SQLite-d4af63?style=flat-square&labelColor=161619" alt="Tauri v2 Rust React SQLite" />
  </p>

  <p>
    <a href="https://github.com/FilipeSix/crivo/releases/latest"><strong>Baixar para Windows & Linux</strong></a>
    ·
    <a href="#telas-do-crivo">Telas</a>
    ·
    <a href="#principais-recursos">Recursos</a>
    ·
    <a href="#como-rodar-localmente">Rodar localmente</a>
  </p>
</div>

---

## Download (Windows & Linux)

Baixe o instalador pronto na página de **[Releases](https://github.com/FilipeSix/crivo/releases/latest)**:

| Sistema | Arquivo | Como instalar / abrir |
| --- | --- | --- |
| **Windows** | `Crivo_*_x64-setup.exe` *(recomendado)* ou `.msi` | Baixe e execute o instalador |
| **Linux (qualquer distro)** | `Crivo_*_amd64.AppImage` | `chmod +x Crivo_*_amd64.AppImage && ./Crivo_*_amd64.AppImage` |
| **Linux (Ubuntu / Debian / Mint / Pop!_OS)** | `Crivo_*_amd64.deb` | `sudo apt install ./Crivo_*_amd64.deb` |

---

## Telas do Crivo

### Radar & Busca Inteligente (`~/radar`)
Varredura paralela em múltiplas fontes educacionais com leitura do conteúdo real, nota transparente de 0 a 100, painel lateral de inspeção rápida e botão **Vigiar tema**.

![Radar do Crivo com resultados ranqueados e inspeção rápida](docs/screenshots/radar.png)

### Estante, Trilha de Estudo & Exportação Obsidian (`~/estante`)
Organize por `#coleção`, gere automaticamente uma **Trilha de estudo** em 3 etapas (`Fundamentos → Aprofundamento → Prática & Referência`) e exporte tudo em Markdown/Obsidian com 1 clique.

![Estante de estudos com Trilha em 3 etapas e exportação Obsidian](docs/screenshots/estante-trilha.png)

### Guia Rápido & Tutorial Inicial (`~/guia`)
Aba interativa explicando todo o fluxo em 1 minuto com botões de ação direta (*"Ir para o Radar"*, *"Testar busca exemplo"*, *"Rever tour inicial"*) e cola rápida de atalhos.

![Aba Guia rápido do Crivo](docs/screenshots/guia.png)

---

## Principais Recursos

- **Radar & Busca Inteligente (`1`):** varre YouTube, Web/Docs, GitHub READMEs, Hacker News, Open Library e arXiv; lê transcrições, seções e exemplos reais para descartar clickbait e ferramentas fora de contexto.
- **Link Direto & Crivo em Lote:** cole 1 URL para Raio-X imediato ou até 30 links / CSV / favoritos HTML em **Lote**, pulando duplicatas ou itens já salvos.
- **Raio-X, Comparativo & Ponte de IA (`x` / `Espaço`):** compare 2–3 materiais lado a lado e gere **Veredito**, **Resumo** ou **Roteiro** — grátis via *Copiar prompt* ou direto no app via **Ollama local**, **Gemini** ou **OpenAI-compatível** (chaves isoladas por provedor e origem no SQLite local).
- **Estante, Trilha & Obsidian (`2`):** salve com `s`, monte trilhas em 3 etapas com enriquecimento opcional por IA e exporte notas idempotentes (`<slug>-<hash6>.md` + `_Índice.md`) com frontmatter YAML e `[[wikilinks]]`.
- **Radares Vigias (`3`):** monitore temas automaticamente com 1 clique sem repetir links já vistos ou salvos, com auto-salvamento opcional por coleção.
- **Tutorial Inicial & Guia (`4`):** tour rápido em 4 passos no primeiro acesso + aba dedicada sempre disponível.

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

## Como Rodar Localmente

### Pré-requisitos
- [Node.js](https://nodejs.org/) (v18+)
- [Rust & Cargo](https://rustup.rs/)
- Dependências do sistema do [Tauri v2](https://v2.tauri.app/start/prerequisites/) (Windows: WebView2 + Visual Studio C++ Build Tools; Linux: `libwebkit2gtk-4.1-dev`, `libappindicator3-dev`, `librsvg2-dev`)

```bash
# Instalar dependências
npm install

# Rodar em desenvolvimento
npm run tauri dev

# Build de produção (gera instaladores)
npm run tauri build

# Rodar testes (50 frontend + 66 backend)
npm run test
cd src-tauri && cargo test --lib
```
