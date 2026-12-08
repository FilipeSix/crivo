# Tutorial de Boas-Vindas & Aba Guia (`~/guia`) — Design

**Data:** 2026-12-08
**Projeto:** Crivo (`d:\Antigravity\crivo`, branch `feat/crivo-v1`)
**Escopo:** Frontend React/TypeScript (zero alterações Rust/SQLite, zero novas dependências).

## Objetivo e Motivação
Com Radar (busca, link direto e Crivo em Lote), Estante (coleções, Trilha de estudo e Exportar Markdown), Vigias, Raio-X/Comparativo com IA e atalhos de teclado, o Crivo acumulou recursos poderosos que podem confundir quem abre o programa pela primeira vez (ou quer relembrar onde cada ferramenta fica).

O objetivo é oferecer:
1. **Onboarding rápido de primeiro acesso** (`OnboardingModal`) para orientar o usuário em ~30 segundos sem travar o uso.
2. **Aba dedicada `Guia` (`~/guia`, atalho `4`)** na barra lateral como referência rápida, visual e prática, com botões de ação que levam direto para cada fluxo real do app.

## Não-Objetivos / Anti-Objetivos
- Não criar textos longos de manual nem documentação densa.
- Não usar tour spotlight acoplado a coordenadas DOM frágeis que quebram ao redimensionar a janela.
- Não interferir em quem já usa o Crivo: após concluir ou pular, o modal não volta a aparecer automaticamente (salvo em `localStorage`), podendo ser reaberto pelo botão *"Rever tour inicial"* dentro da aba `Guia`.
- Não quebrar atalhos existentes (`1`/`2`/`3`/`/`/`j`/`k`/`s`/`x`/`Esc`) nem nenhum dos 44 testes Vitest existentes.

## Abordagens Consideradas
- **Abordagem A — Modal rápido em 4 passos na 1ª abertura + Aba `Guia` (`~/guia`, atalho `4`) interativa (Escolhida):** combina uma apresentação imediata de 30s na primeira visita com uma aba permanente de consulta rápida e botões *"Ir testar"*. Estável em qualquer resolução e alinhada à estética Obsidian & Champagne Gold.
- **Abordagem B — Abrir direto na aba `Guia` na 1ª vez:** sem modal, mas tira o foco da tela principal (`Radar`) logo na entrada.
- **Abordagem C — Tour spotlight destacando elementos no DOM:** maior fragilidade de posicionamento e manutenção quando a UI muda.

## Design da Solução

### 1. Persistência de Primeiro Acesso (`src/lib/onboarding.ts`)
- Chave `localStorage`: `"crivo:onboarding-seen:v1"` (`"1"` quando concluído/pulado).
- Helper seguro `hasSeenOnboarding()` / `markOnboardingSeen()` com `try/catch` para ambientes sem storage.
- Helper `shouldAutoOpenOnboarding()`: retorna `false` em `import.meta.env.MODE === "test"` (mesmo padrão do `BootSplash.tsx`) ou quando já visto; permite sobrescrita via prop em testes dedicados.

### 2. Modal Rápido de Boas-Vindas (`src/components/OnboardingModal.tsx`)
- Modal centralizado no estilo Obsidian & Champagne Gold (`role="dialog"`, `aria-modal="true"`), fecha ao clicar no backdrop, em `Pular` ou com `Esc` (sempre marcando como visto).
- **4 etapas curtas e escaneáveis** (navegáveis por botões `Anterior`/`Próximo`, indicadores clicáveis `1..4` e setas `←`/`→`):
  1. **Descubra sem ruído (`~/radar`)** — Busque por tema, cole 1 link direto ou vários links de uma vez em **Lote**. O Crivo lê o conteúdo real e dá uma nota de 0 a 100.
  2. **Raio-X, Comparativo e IA (`x` / `Espaço`)** — Abra qualquer card para ver trechos reais, compare até 3 materiais lado a lado, copie o prompt gratuito ou configure Ollama/Gemini/OpenAI para análise direta.
  3. **Estante, Trilha e Obsidian (`~/estante`)** — Salve materiais com `s`, organize por `#coleção`, gere uma **Trilha de estudo** em 3 etapas e exporte tudo em Markdown/Obsidian com 1 clique.
  4. **Radares Vigias (`~/vigias`)** — Clique em **Vigiar tema** após uma busca para o Crivo monitorar novidades automaticamente sem repetir links já vistos.
- Na etapa 4: CTA primário **"Começar no Radar"** e secundário **"Abrir Guia completo"** (navega para `~/guia`).

### 3. Nova Aba `Guia` (`src/components/GuiaView.tsx`) + `Sidebar.tsx`
- `ActiveView` expandido para `"radar" | "estante" | "vigias" | "guia"`.
- `Sidebar.tsx`: 4º botão `Guia` (ícone `BookOpen`, atalho `<kbd>4</kbd>`, `navRailY = 120` quando ativo).
- `App.tsx`: atalho global `4` muda para `"guia"`; `anyOverlayOpen` inclui `onboardingOpen`; `Esc` fecha `onboardingOpen` com prioridade junto aos outros modais.
- Conteúdo da aba `~/guia`:
  - **Cabeçalho:** `~/guia` + título **"Guia rápido do Crivo"** + botão **"Rever tour inicial"** (reabre `OnboardingModal`).
  - **Fluxo recomendado em 4 passos** (faixa horizontal compacta: `1. Buscar ou colar Lote` → `2. Abrir Raio-X / IA` → `3. Salvar e montar Trilha` → `4. Vigiar tema`).
  - **5 cartões práticos ("Como usar na prática")**, cada um com 2–3 bullets diretos e botão de ação real:
    - **Radar & Busca inteligente** → *"Ir para o Radar"* (vai ao Radar e foca a busca) + *"Testar busca exemplo"* (executa uma busca pronta no Radar).
    - **Link direto & Crivo em Lote** → *"Abrir Radar"*.
    - **Raio-X, Comparativo & IA** → *"Configurar IA / Exportação"* (abre `SettingsModal`).
    - **Estante, Trilha & Markdown** → *"Ir para Estante"*.
    - **Radares Vigias** → *"Ir para Vigias"*.
  - **Cola rápida de atalhos** em grade limpa com keycaps (`/`, `1`–`4`, `j`/`k`, `Espaço`, `s`, `x`, `Esc`).

## Decisões de Implementação
- `OnboardingModal` só aparece depois que o `BootSplash` termina (`onDone`), evitando sobreposição visual nos ~1,6s iniciais.
- Sem alterações de backend ou novas bibliotecas; 100% testado com Vitest + Testing Library em `src/__tests__/TutorialAndGuia.test.tsx`.
