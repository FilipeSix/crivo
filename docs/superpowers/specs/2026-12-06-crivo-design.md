# Crivo — Documento de Design

**Data:** 2026-12-06  
**Pasta do projeto (proposta):** `d:\Antigravity\crivo` *(separada do projeto `hero-after`)*  
**Status:** Pronto para aprovação do usuário *(revisado)*

---

## 1. Intenção e o Porquê

Hoje a internet tem milhares de materiais sobre qualquer assunto — vídeos, artigos, PDFs, cursos — mas grande parte é rasa, desatualizada, feita para clique ou simplesmente não responde ao que a pessoa está tentando aprender.

O **Crivo** nasce para resolver esse gargalo no momento em que o usuário decide aprender algo novo: em vez de abrir vinte abas e perder tempo testando conteúdos ruins, ele descreve o que quer aprender e o que procura, e o app busca, **inspeciona o conteúdo real** dos materiais candidatos e devolve uma seleção filtrada explicando *por que* cada item vale a pena e *o que* ele realmente entrega — além de oferecer uma **estante pessoal** para guardar e acompanhar os estudos.

---

## 2. Objetivos, Não-Objetivos e Anti-Objetivos

### Objetivos
- **Radar sob demanda:** o usuário informa o que quer aprender (e, opcionalmente, o que precisa encontrar ou seu nível) e o app busca e filtra materiais em **vídeos, PDFs, guias/artigos e cursos**, em **português e inglês**.
- **Inspeção real de conteúdo:** avaliar o material pelo que está *dentro* dele (texto do artigo, transcrição/capítulos do vídeo, texto/metadados do PDF, ementa/estrutura do curso), nunca apenas pelo título.
- **Raio-X transparente:** exibir para cada material aprovado uma pontuação explicada, o que ele realmente cobre do pedido (com trechos/evidências), o que fica de fora ou merece alerta, formato, idioma e tempo estimado.
- **Ponte 1-clique para IA gratuita:** permitir copiar com 1 clique um prompt limpo (objetivo + conteúdo já extraído) para colar em qualquer chat gratuito (Gemini, ChatGPT, Claude web) e salvar a análise resultante de volta no item.
- **Estante pessoal local:** salvar materiais organizados por assunto/coleção, acompanhar status de estudo (*Para estudar*, *Estudando*, *Concluído*), guardar anotações próprias e análises de IA coladas.
- **Interface bonita e fluida:** app desktop nativo em **Rust + Tauri v2 + React**, leve e agradável de usar para estudar.

### Não-Objetivos (fora da v1)
- Nenhuma API de IA paga e nenhuma chave de API obrigatória para usar o app.
- Sem conta de usuário, login, nuvem ou servidor remoto (100% local-first).
- Sem feed automático diário de notícias ou recursos sociais/comunitários.
- Sem hospedagem de vídeos/PDFs pagos ou contorno de paywalls/DRM (o app trabalha com fontes públicas e links diretos para o material original).

### Anti-Objetivos (o que faria o projeto fracassar mesmo funcionando tecnicamente)
- **Ser "só um Google bonito":** devolver resultados ranqueados apenas por título/snippet sem inspecionar o conteúdo real.
- **Pesar ou travar o computador:** precisa rodar liso na máquina do usuário (Windows, 16 GB RAM, AMD RX 560 4 GB), sem exigir modelo de IA local pesado.
- **Quebrar inteiro quando uma fonte falha:** se o YouTube ou uma busca web sofrer rate-limit ou mudança de HTML, as demais fontes continuam entregando resultados normalmente e o app informa o ocorrido com clareza.
- **Visual genérico ou poluído:** o app precisa transmitir calma, clareza editorial e prazer de uso ao estudar.

---

## 3. Restrições

- **Stack definida pelo usuário:** Rust + Tauri v2 + React (TypeScript).
- **Custo zero de operação:** sem APIs de IA pagas e sem chaves obrigatórias.
- **Pasta isolada:** criado em diretório próprio (`d:\Antigravity\crivo`), sem alterar o projeto existente em `d:\Antigravity\hero-after`.
- **Ambiente local verificado:** Windows, `rustc 1.100.0`, `cargo 1.100.0`, `node v26.13.0` (`npm.cmd` no PowerShell devido à política de scripts), 16 GB RAM, RX 560 4 GB, sem Ollama instalado.
- **Idiomas de estudo:** suporte completo a busca e filtragem em **português (PT-BR)** e **inglês (EN)** (ambos por padrão, com filtro rápido para restringir a um só idioma).

---

## 4. Abordagens Consideradas

| Abordagem | Como funciona | Trocas |
|---|---|---|
| **1. Motor determinístico em Rust (zero IA)** | Busca em fontes abertas + extração real de conteúdo em Rust + pontuação transparente por cobertura de termos, densidade, estrutura e reputação. | Instantâneo, gratuito e sem alucinação; mas não oferece síntese em linguagem natural quando o usuário quer discutir um material longo. |
| **2. Motor em Rust + Mini-LLM local (Ollama 3B)** | Mesma busca/extração em Rust + modelo local de ~3B rodando via Ollama para escrever o veredito dos top 3–5 itens. | 100% local com texto natural; mas exige instalar Ollama + ~2 GB de modelo, leva 20–45s extras por busca na RX 560/16 GB RAM e modelos 3B perdem nuances. |
| **3. Motor em Rust + Ponte 1-clique para IA gratuita *(Escolhida)*** | Toda a velocidade e transparência da Abordagem 1, somada a um botão "Aprofundar com IA" que empacota o objetivo + conteúdo extraído pronto para colar no chat gratuito que o usuário já usa, com opção de salvar o retorno na estante. | Roda leve e instantâneo no hardware do usuário, custo zero, resolve a maioria dos casos sem IA e ainda dá acesso a IAs grandes (via web gratuita) sem trabalho manual de copiar transcrição/PDF. A etapa de colar no navegador é manual apenas quando o usuário pedir. |

**Decisão:** O usuário escolheu a **Abordagem 3**.

---

## 5. Desenho do Produto e da Arquitetura

### 5.1 O que o usuário decidiu vs. chamadas de design feitas por mim

- **Decidido pelo usuário:**
  - Fluxo principal "radar sob demanda" (digita o que quer aprender -> app busca, inspeciona e filtra).
  - Formatos: vídeos, PDFs, guias/artigos e cursos.
  - Idiomas: português e inglês.
  - Estante pessoal para salvar materiais por assunto e acompanhar estudos.
  - Stack: Rust + Tauri v2 + React, com visual diferenciado em estilo **terminal moderno + ASCII + animações ricas** (especialmente durante buscas/processamento).
  - Zero API de IA paga; Abordagem 3 (motor em Rust + ponte 1-clique).
  - Pasta separada do projeto atual.

- **Minhas chamadas de design (revisáveis pelo usuário):**
  - **Nome e pasta:** *Crivo*, em `d:\Antigravity\crivo`.
  - **Detecção automática de link na barra de busca:** se o usuário colar uma URL (`http://` ou `https://`) direto na barra principal em vez de um tema, o app usa o mesmo motor de inspeção para gerar o Raio-X daquele link específico. Se o campo opcional *"O que não pode faltar?"* estiver preenchido, aplica os 4 critérios completos; se estiver vazio, usa o **modo sem consulta** (redistribuindo o peso para Densidade/Estrutura 45%, Confiança/Atualidade 35% e Adequação 20%, e listando os tópicos/capítulos principais extraídos em *"✔ O que entrega"*).
  - **Busca e pontuação bilíngue automática (PT ↔ EN):** quando o filtro `PT + EN` está ativo (padrão), o Rust expande automaticamente a consulta para o outro idioma usando um tradutor público gratuito sem chave (com fallback gracioso para um mini-glossário técnico embutido + consulta original caso a rede/endpoint falhe). Assim, uma busca em português como *"banco de dados vetorial na prática"* também encontra materiais em inglês (arXiv, GitHub, Hacker News, YouTube EN) e pontua corretamente a cobertura nos dois idiomas.
  - **100% Rust puro na v1 (sem binários sidecar e sem chaves opcionais):** o backend usa exclusivamente requisições HTTP nativas em Rust (`reqwest`), sem empacotar binários externos como `yt-dlp` (evitando peso extra e alertas do Windows Defender) e sem tela de chaves de API na v1. Para manter alta confiabilidade mesmo se um site bloquear scraping, o app combina várias APIs abertas e estáveis (arXiv, OpenAlex, Wikipedia, dev.to, Hacker News Algolia, GitHub, Internet Archive) junto com os adaptadores de YouTube (páginas públicas/oEmbed/legendas públicas) e busca web aberta, todos com timeout individual e degradação graciosa.
  - **Seletor opcional de nível na v1:** filtro simples (*Qualquer nível / Iniciante / Intermediário / Avançado*) na barra de busca. Quando selecionado, ajusta os termos de busca (ex: *"tutorial iniciante"* / *"deep dive"*) e aplica um bônus leve de aderência dentro do critério **Adequação ao estudo (15%)** com base em sinais textuais do material.
  - **Persistência 100% local em SQLite:** banco SQLite embutido via Rust (`rusqlite` com feature `bundled`) salvo na pasta de dados do app (`app_data_dir`), guardando estante, coleções/assuntos, status de estudo, anotações, vereditos de IA colados e cache leve de buscas recentes.
  - **Arquitetura de fontes modular (`SourceAdapter`):** cada família de fonte implementa uma interface comum em Rust e roda em paralelo com timeout individual e degradação graciosa:
    - **Vídeos (YouTube):** busca pública + extração de metadados (duração, canal, data, visualizações, capítulos) + extração de legendas/transcrição pública quando disponível (fallback explícito para descrição + capítulos com alerta no Raio-X).
    - **Guias e Artigos:** busca aberta (DuckDuckGo HTML + APIs abertas gratuitas como dev.to, Wikipedia, Hacker News Algolia e GitHub repos/awesome-lists) + extração de texto principal em Rust (removendo menus, rodapés e anúncios).
    - **PDFs e Material Acadêmico/Livros:** APIs abertas e gratuitas (arXiv, OpenAlex, Internet Archive/Open Library) + inspeção de metadados/resumo e extração de texto das primeiras páginas/sumário em PDFs públicos (com limite de tamanho para não travar).
    - **Cursos gratuitos:** busca combinada em playlists educacionais do YouTube, MIT OpenCourseWare, FreeCodeCamp e currículos abertos no GitHub.
  - **Motor de Pontuação e Raio-X em Rust:**
    1. Extrai os **termos/conceitos-chave** da consulta do usuário (normalização para PT e EN, remoção de stopwords).
    2. Inspeciona os top candidatos em paralelo (ex: até 12–16 candidatos no total, balanceados entre os formatos selecionados) e calcula uma nota transparente de 0 a 100 dividida em 4 critérios:
       - **Cobertura real (40%):** quantos conceitos do pedido aparecem de verdade no corpo/transcrição (não só no título), guardando os **trechos reais ou timestamps** como prova.
       - **Densidade e estrutura (25%):** proporção de conteúdo útil vs. enrolação, presença de capítulos/seções/exemplos/código, penalidade para sinais de clickbait ou páginas rasas demais.
       - **Confiança e atualidade (20%):** reputação da fonte (documentações oficiais, universidades, repositórios/artigos bem citados, engajamento real) e data de publicação/atualização.
       - **Adequação ao estudo (15%):** idioma compatível (PT/EN), acesso gratuito, tempo estimado razoável.
    3. Monta o cartão de **Raio-X**:
       - Selo de formato, idioma, duração/páginas estimadas e acesso (Gratuito / Parcial).
       - Nota geral + barras dos critérios.
       - **✔ O que entrega:** conceitos encontrados com trechos reais / timestamps.
       - **⚠ Alertas / O que fica de fora:** termos pedidos que não apareceram, material antigo, ausência de transcrição etc.
       - **Por que passou no filtro:** resumo objetivo dos principais sinais positivos.
  - **Ponte 1-clique para IA gratuita ("Aprofundar com IA"):**
    - Disponível em qualquer cartão (individual) ou selecionando até 3 materiais para **comparar lado a lado**.
    - O Rust monta um prompt estruturado em português contendo o objetivo do usuário, os metadados e o conteúdo extraído limpo (recortado de forma inteligente ao redor dos trechos mais relevantes para caber com folga em chats gratuitos).
    - Copia para a área de transferência em 1 clique e abre um painel discreto onde o usuário pode opcionalmente colar a resposta da IA para ficar salva junto ao material na estante.
    - **Regra de salvamento de vereditos da IA:** colar um veredito de IA em um material do Radar que ainda não estava salvo **salva automaticamente** esse item na Estante (na coleção padrão *"Gerais"*, alterável depois) para o usuário nunca perder o que colou. No caso de comparativos de 2–3 materiais, o veredito comparativo fica anexado a cada item comparado (também salvando-os automaticamente se necessário), sem criar uma aba separada na v1.
  - **Direção visual e telas — Terminal Moderno + ASCII + Animações:**
    - **Identidade visual:** estética *modern TUI / terminal refinado* — fundo obsidiana profundo (`#0A0C0E` / `#111418`), bordas nítidas de 1px com molduras e divisores box-drawing/ASCII (`┌─`, `├─`, `└─`, `::`), acento primário em fósforo/esmeralda nítido (`#34D399` / `#22C55E`), âmbar (`#F59E0B`) para alertas/avisos e texto principal em branco-gelo (`#E6EDF3`) para leitura longa sem cansar os olhos.
    - **Tipografia:** monoespaçada moderna (`JetBrains Mono` / `IBM Plex Mono`) para prompts, comandos, badges, notas e barras ASCII (`[████████░░] 82%`), mantendo hierarquia limpa e legível nos trechos extraídos.
    - **Animações de terminal vivas (foco no momento de busca e inspeção):**
      - Prompt de busca com prefixo interativo (`crivo://radar > _`) e cursor pulsante.
      - **Painel de telemetria ao vivo durante a varredura:** log em tempo real alimentado por eventos do Rust/Tauri mostrando cada adaptador trabalhando em paralelo com spinners Braille (`⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏`), tags de status (`[SCAN]`, `[FETCH]`, `[PARSE]`, `[OK]`, `[SKIP]`), radar/onda ASCII animada e barras de progresso ASCII preenchidas dinamicamente.
      - Entrada dos cartões de resultado com efeito suave de *decode/scramble* nos números da pontuação e transição fluida nas barras de critério.
      - Atalhos de teclado estilo CLI (`/` foca a busca, `1`/`2` alterna Explorar/Estante, `Esc` fecha a gaveta) funcionando junto com navegação completa por mouse, respeitando `prefers-reduced-motion`.
    - **Navegação lateral enxuta com 2 áreas principais:**
      1. **Explorar (`01 // RADAR`):** prompt de busca principal, campo opcional *"O que não pode faltar?"*, filtros rápidos de formato (`[ALL] [VID] [PDF] [DOC] [CRS]`), idioma (`[PT+EN] [PT] [EN]`) e nível (`[ANY] [INIT] [MID] [ADV]`), console de progresso ao vivo por fonte e grade de cartões com Raio-X em estilo TUI moderno.
      2. **Estante (`02 // ESTANTE`):** filtros por assunto/coleção e status (`[PARA ESTUDAR]`, `[ESTUDANDO]`, `[CONCLUIDO]`), busca instantânea local e barras ASCII de progresso por assunto.
    - **Gaveta lateral de detalhes (Drawer):** ao clicar em qualquer material (no Radar ou na Estante), abre os trechos reais encontrados, critérios detalhados em barras ASCII, anotações pessoais, botão de salvar/mudar status, botão **"Aprofundar com IA"** e área para guardar o veredito da IA.

---

## 6. Fluxo Principal do Usuário

1. Usuário abre o **Crivo** na tela **Explorar**.
2. Digita o que quer aprender (ex: *"banco de dados vetorial na prática"*) e, se quiser, filtra formatos/idiomas.
3. O backend em Rust dispara as buscas em paralelo e envia eventos de progresso em tempo real para o React (*"Buscando no YouTube… Inspecionando 4 artigos… Extraindo PDFs…"*).
4. Os materiais aprovados aparecem ranqueados com seu **Raio-X**; materiais descartados ficam recolhidos em uma seção opcional *"Descartados pelo filtro (N)"* com o motivo curto (ex: *"Muito raso"*, *"Não aborda o tema pedido"*), reforçando transparência.
5. O usuário pode:
   - Abrir o material original no navegador padrão;
   - Clicar em **Aprofundar com IA** (copia o prompt pronto -> cola no chat gratuito -> opcionalmente salva o veredito no app);
   - Clicar em **Salvar na Estante**, escolhendo ou criando um assunto (ex: *"IA & Dados"*).
6. Na **Estante**, acompanha o que salvou, muda status (*Para estudar* -> *Estudando* -> *Concluído*) e registra anotações.

---

## 7. O que fica a cargo da implementação (Builder)

- Escolha exata das versões dos crates Rust (`tauri`, `reqwest`, `scraper`, `rusqlite`, `tokio`, extrator de PDF) e pacotes frontend (Vite, React, Tailwind CSS, ícones).
- Estrutura detalhada das tabelas SQLite e migrações iniciais.
- Ajuste fino dos pesos da pontuação, listas de stopwords PT/EN, limites de timeout/concorrência por fonte e limites de tamanho de download de PDF/HTML.
- Tratamento de erros de rede, cache de resultados recentes e suíte de testes automatizados (unitários em Rust para o motor de pontuação/extração/SQLite e testes de interface no React).
