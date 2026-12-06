use std::collections::{HashMap, HashSet};
use std::time::Duration;

use regex::Regex;
use serde::Deserialize;

use crate::models::MatchedExcerpt;

#[derive(Debug, Clone)]
pub struct BilingualQuery {
    pub original: String,
    pub translated: Option<String>,
    pub pt_query: Option<String>,
    pub en_query: Option<String>,
    pub search_queries: Vec<String>,
    pub concepts_pt_en: Vec<String>,
    pub concept_groups: Vec<Vec<String>>,
    pub fallback_warning: Option<String>,
}

pub fn fold_accents(input: &str) -> String {
    input
        .chars()
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
            'Á' | 'À' | 'Â' | 'Ã' | 'Ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'É' | 'È' | 'Ê' | 'Ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'Í' | 'Ì' | 'Î' | 'Ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'Ó' | 'Ò' | 'Ô' | 'Õ' | 'Ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'Ú' | 'Ù' | 'Û' | 'Ü' => 'u',
            'ç' | 'Ç' => 'c',
            'ñ' | 'Ñ' => 'n',
            other => other.to_ascii_lowercase(),
        })
        .collect()
}

fn stopwords() -> HashSet<&'static str> {
    [
        // PT
        "a", "o", "os", "as", "um", "uma", "uns", "umas", "de", "do", "da", "dos", "das", "em",
        "no", "na", "nos", "nas", "por", "para", "pra", "com", "sem", "sob", "sobre", "entre",
        "que", "como", "qual", "quais", "quando", "onde", "porque", "mais", "menos",
        "muito", "muita", "muitos", "muitas", "pouco", "todo", "toda", "todos", "todas", "isso",
        "isto", "aquilo", "esse", "essa", "este", "esta", "ser", "estar", "ter", "fazer",
        "aprender", "estudar", "entender", "quero", "queria", "preciso", "algum", "alguma",
        "material", "conteudo", "coisa", "melhor", "bom", "boa", "jeito", "forma", "facil",
        "guia", "curso", "video", "pdf", "usando", "usar", "passo", "completo", "basico",
        // EN
        "the", "and", "for", "with", "from", "that", "this", "these", "those", "into", "onto",
        "about", "how", "what", "when", "where", "why", "who", "which", "your", "our", "their",
        "learn", "learning", "study", "understand", "want", "need", "best", "good", "guide",
        "course", "video", "using", "use", "step", "complete", "full", "introduction", "intro",
        "are", "was", "were", "have", "has", "had", "can", "will", "not", "but", "you", "all",
    ]
    .into_iter()
    .collect()
}

pub fn tokenize_words(normalized: &str) -> Vec<&str> {
    normalized
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '+' && c != '#')
        .filter(|t| !t.is_empty())
        .collect()
}

pub fn contains_concept_word(norm_text: &str, concept: &str) -> bool {
    let concept_tokens = tokenize_words(concept);
    if concept_tokens.is_empty() {
        return false;
    }
    let words = tokenize_words(norm_text);
    if concept_tokens.len() == 1 {
        let target = concept_tokens[0];
        return words.iter().any(|w| {
            *w == target
                || (target.len() >= 5 && w.starts_with(target) && w.len() <= target.len() + 3)
        });
    }
    words
        .windows(concept_tokens.len())
        .any(|win| win == concept_tokens.as_slice())
}

pub fn extract_concepts(query: &str, must_have: Option<&str>) -> Vec<String> {
    let stops = stopwords();
    let combined = match must_have {
        Some(m) if !m.trim().is_empty() => format!("{} {}", query, m),
        _ => query.to_string(),
    };
    let normalized = fold_accents(&combined);
    let mut seen = HashSet::new();
    let mut out = Vec::new();

    for t in tokenize_words(&normalized) {
        if t.len() < 2 || stops.contains(t) {
            continue;
        }
        if seen.insert(t.to_string()) {
            out.push(t.to_string());
        }
    }
    out
}

pub fn detect_language(text: &str) -> String {
    let lower = fold_accents(text);
    let words: HashSet<&str> = tokenize_words(&lower).into_iter().collect();

    let pt_words = [
        "voce", "para", "como", "tambem", "nao", "sao", "esta", "esse", "essa", "dados",
        "pratica", "codigo", "exemplo", "exemplos", "aula", "aulas", "modulo", "explicacao",
        "atraves", "sobre", "entre", "quando", "porque", "muito", "mais", "banco", "bancos",
        "vetorial", "vetoriais", "redes", "rede", "neurais", "neural", "sistemas", "sistema",
        "distribuidos", "distribuido", "compiladores", "compilador", "algoritmo", "algoritmos",
        "estruturas", "estrutura", "aprendizado", "maquina", "inteligencia", "programacao",
        "programador", "programadores", "matematica", "matematico", "discreta", "calculo",
        "algebra", "geometria", "estatistica", "probabilidade", "logica", "basica", "basico",
        "ciencias", "ciencia", "engenharia", "desenvolvimento", "jogos", "financas", "ingles",
        "exercicios", "livro", "livros", "apostila", "resumo", "concorrencia", "memoria",
        "seguranca", "fundamentos", "iniciante", "avancado", "curso", "guia", "de", "em", "da",
        "do", "dos", "das", "na", "no", "com", "sem", "aprender", "estudar", "entender",
    ];
    let en_words = [
        "the", "and", "for", "of", "in", "to", "on", "is", "are", "an", "with", "from", "this",
        "that", "into", "your", "you", "learn", "tutorial", "example", "examples", "code", "guide",
        "data", "using", "how", "what", "where", "when", "because", "between", "vector",
        "database", "databases", "distributed", "systems", "system", "neural", "networks",
        "network", "machine", "learning", "programming", "programmer", "programmers",
        "developer", "developers", "coding", "computer", "science", "mathematics", "math",
        "maths", "discrete", "calculus", "algebra", "geometry", "statistics", "probability",
        "logic", "algorithms", "algorithm", "compiler", "compilers", "concurrency", "memory",
        "security", "beginner", "advanced", "practical", "fundamentals", "deep", "dive",
        "course", "book", "textbook", "lecture", "lectures", "notes", "roadmap",
    ];

    let mut pt_hits = pt_words.iter().filter(|w| words.contains(**w)).count();
    let en_hits = en_words.iter().filter(|w| words.contains(**w)).count();

    if text.chars().any(|c| "ãõçáéíóúâêôÃÕÇÁÉÍÓÚÂÊÔ".contains(c)) {
        pt_hits += 2;
    }
    if words
        .iter()
        .any(|w| w.ends_with("cao") || w.ends_with("coes") || w.ends_with("mente"))
    {
        pt_hits += 1;
    }

    if pt_hits > en_hits {
        "PT".to_string()
    } else {
        "EN".to_string()
    }
}

fn glossary_pairs() -> &'static [(&'static str, &'static str)] {
    &[
        // Multi-word compound phrases (longest first)
        ("processamento de linguagem natural", "natural language processing"),
        ("programacao orientada a objetos", "object oriented programming"),
        ("complexidade de algoritmos", "algorithm complexity"),
        ("matematica para programacao", "mathematics for programming"),
        ("matematica para programadores", "mathematics for programmers"),
        ("seguranca da informacao", "information security"),
        ("ciencias da computacao", "computer science"),
        ("ciencia da computacao", "computer science"),
        ("aprendizado de maquina", "machine learning"),
        ("aprendizagem de maquina", "machine learning"),
        ("inteligencia artificial", "artificial intelligence"),
        ("arquitetura de software", "software architecture"),
        ("engenharia de software", "software engineering"),
        ("experiencia do usuario", "user experience"),
        ("desenvolvimento de jogos", "game development"),
        ("desenvolvimento mobile", "mobile development"),
        ("desenvolvimento web", "web development"),
        ("redes de computadores", "computer networks"),
        ("teoria da computacao", "theory of computation"),
        ("analise de algoritmos", "algorithm analysis"),
        ("logica de programacao", "programming logic"),
        ("programacao funcional", "functional programming"),
        ("programacao dinamica", "dynamic programming"),
        ("matematica computacional", "computational mathematics"),
        ("matematica discreta", "discrete mathematics"),
        ("matematica aplicada", "applied mathematics"),
        ("sistemas distribuidos", "distributed systems"),
        ("sistemas operacionais", "operating systems"),
        ("sistema operacional", "operating system"),
        ("calculo diferencial", "differential calculus"),
        ("calculo integral", "integral calculus"),
        ("teoria dos grafos", "graph theory"),
        ("teoria dos numeros", "number theory"),
        ("estruturas de dados", "data structures"),
        ("estrutura de dados", "data structure"),
        ("padroes de projeto", "design patterns"),
        ("visao computacional", "computer vision"),
        ("design de interfaces", "ui design"),
        ("controle de versao", "version control"),
        ("linha de comando", "command line"),
        ("logica matematica", "mathematical logic"),
        ("bancos de dados", "databases"),
        ("banco de dados", "database"),
        ("ciencia de dados", "data science"),
        ("analise de dados", "data analysis"),
        ("algebra linear", "linear algebra"),
        ("redes neurais", "neural networks"),
        ("rede neural", "neural network"),
        // Single-word math & science terms
        ("matematica", "mathematics"),
        ("matematicas", "mathematics"),
        ("trigonometria", "trigonometry"),
        ("combinatoria", "combinatorics"),
        ("probabilidade", "probability"),
        ("estatistica", "statistics"),
        ("aritmetica", "arithmetic"),
        ("geometria", "geometry"),
        ("calculo", "calculus"),
        ("algebra", "algebra"),
        ("discreta", "discrete"),
        ("linear", "linear"),
        ("logica", "logic"),
        ("matrizes", "matrices"),
        ("matriz", "matrix"),
        ("derivadas", "derivatives"),
        ("derivada", "derivative"),
        ("integrais", "integrals"),
        ("integral", "integral"),
        ("equacoes", "equations"),
        ("equacao", "equation"),
        ("funcoes", "functions"),
        ("funcao", "function"),
        ("conjuntos", "sets"),
        ("conjunto", "set"),
        ("grafos", "graphs"),
        ("grafo", "graph"),
        ("vetoriais", "vector"),
        ("vetorial", "vector"),
        ("vetores", "vectors"),
        ("vetor", "vector"),
        // Single-word CS & programming terms
        ("programacao", "programming"),
        ("programadores", "programmers"),
        ("programador", "programmer"),
        ("programar", "programming"),
        ("desenvolvedores", "developers"),
        ("desenvolvedor", "developer"),
        ("desenvolvimento", "development"),
        ("computacao", "computing"),
        ("linguagens", "languages"),
        ("linguagem", "language"),
        ("algoritmos", "algorithms"),
        ("algoritmo", "algorithm"),
        ("estruturas", "structures"),
        ("estrutura", "structure"),
        ("banco", "database"),
        ("dados", "data"),
        ("concorrencia", "concurrency"),
        ("paralelismo", "parallelism"),
        ("assincrono", "async"),
        ("assincrona", "async"),
        ("memoria", "memory"),
        ("seguranca", "security"),
        ("criptografia", "cryptography"),
        ("compiladores", "compilers"),
        ("compilador", "compiler"),
        ("arquitetura", "architecture"),
        ("microsservicos", "microservices"),
        ("testes", "testing"),
        ("teste", "test"),
        ("desempenho", "performance"),
        ("otimizacao", "optimization"),
        ("indices", "indexes"),
        ("indice", "index"),
        ("consultas", "queries"),
        ("consulta", "query"),
        ("transacoes", "transactions"),
        ("transacao", "transaction"),
        ("nuvem", "cloud"),
        ("redes", "networking"),
        ("rede", "network"),
        ("recursao", "recursion"),
        ("ponteiros", "pointers"),
        ("objetos", "objects"),
        ("jogos", "games"),
        ("jogo", "game"),
        ("codigo", "code"),
        ("busca", "search"),
        ("semantica", "semantic"),
        ("incorporacoes", "embeddings"),
        ("incorporacao", "embedding"),
        // Sciences, humanities, finance, languages, design, study terms
        ("fisica", "physics"),
        ("quimica", "chemistry"),
        ("biologia", "biology"),
        ("historia", "history"),
        ("filosofia", "philosophy"),
        ("economia", "economics"),
        ("financas", "finance"),
        ("investimentos", "investing"),
        ("contabilidade", "accounting"),
        ("direito", "law"),
        ("psicologia", "psychology"),
        ("neurociencia", "neuroscience"),
        ("tipografia", "typography"),
        ("ingles", "english"),
        ("espanhol", "spanish"),
        ("frances", "french"),
        ("alemao", "german"),
        ("japones", "japanese"),
        ("musica", "music"),
        ("desenho", "drawing"),
        ("fotografia", "photography"),
        ("pratica", "practical"),
        ("exemplos", "examples"),
        ("exemplo", "example"),
        ("projetos", "projects"),
        ("projeto", "project"),
        ("iniciante", "beginner"),
        ("intermediario", "intermediate"),
        ("avancado", "advanced"),
        ("fundamentos", "fundamentals"),
        ("conceitos", "concepts"),
        ("teoria", "theory"),
        ("exercicios", "exercises"),
        ("exercicio", "exercise"),
    ]
}

fn compound_noun_phrases() -> &'static [(&'static str, &'static [&'static str])] {
    &[
        ("banco de dados", &["banco de dados", "database", "databases", "banco", "dados"]),
        ("bancos de dados", &["bancos de dados", "databases", "database", "banco", "dados"]),
        ("ciencia da computacao", &["ciencia da computacao", "computer science", "computacao", "computing"]),
        ("ciencias da computacao", &["ciencias da computacao", "computer science", "computacao", "computing"]),
        ("aprendizado de maquina", &["aprendizado de maquina", "machine learning", "ml"]),
        ("aprendizagem de maquina", &["aprendizagem de maquina", "machine learning", "ml"]),
        ("inteligencia artificial", &["inteligencia artificial", "artificial intelligence", "ai", "ia"]),
        ("redes neurais", &["redes neurais", "neural networks", "neural network"]),
        ("rede neural", &["rede neural", "neural network", "neural networks"]),
        ("sistemas distribuidos", &["sistemas distribuidos", "distributed systems"]),
        ("sistemas operacionais", &["sistemas operacionais", "operating systems"]),
        ("sistema operacional", &["sistema operacional", "operating system", "operating systems"]),
        ("padroes de projeto", &["padroes de projeto", "design patterns"]),
        ("estruturas de dados", &["estruturas de dados", "data structures", "data structure"]),
        ("estrutura de dados", &["estrutura de dados", "data structure", "data structures"]),
        ("desenvolvimento web", &["desenvolvimento web", "web development"]),
        ("ciencia de dados", &["ciencia de dados", "data science"]),
        ("engenharia de software", &["engenharia de software", "software engineering"]),
        ("arquitetura de software", &["arquitetura de software", "software architecture"]),
        ("visao computacional", &["visao computacional", "computer vision"]),
        ("processamento de linguagem natural", &["processamento de linguagem natural", "natural language processing", "nlp"]),
    ]
}

fn synonym_clusters() -> &'static [&'static [&'static str]] {
    &[
        &["matematica", "matematicas", "matematico", "mathematics", "math", "maths"],
        &[
            "programacao",
            "programar",
            "programador",
            "programadores",
            "programming",
            "programmer",
            "programmers",
            "coding",
            "coder",
            "coders",
            "developer",
            "developers",
            "desenvolvedor",
            "desenvolvedores",
            "software",
            "computacao",
            "computacional",
            "computing",
            "computer science",
            "ciencia da computacao",
        ],
        &["algoritmo", "algoritmos", "algorithm", "algorithms"],
        &["estrutura", "estruturas", "structure", "structures"],
        &["banco", "database", "databases"],
        &["dados", "data"],
        &["vetorial", "vetoriais", "vetor", "vetores", "vector", "vectors"],
        &["calculo", "calculus"],
        &["algebra", "algebraic"],
        &["geometria", "geometry", "geometric"],
        &["estatistica", "estatisticas", "statistics", "statistical", "stats"],
        &["probabilidade", "probabilidades", "probability", "probabilistic"],
        &["logica", "logic", "logical"],
        &["discreta", "discreto", "discrete"],
        &["grafo", "grafos", "graph", "graphs"],
        &["matriz", "matrizes", "matrix", "matrices"],
        &["derivada", "derivadas", "derivative", "derivatives"],
        &["integral", "integrais", "integrals"],
        &["funcao", "funcoes", "function", "functions"],
        &["seguranca", "security"],
        &["criptografia", "cryptography", "crypto"],
        &["redes", "rede", "network", "networking", "networks"],
        &["nuvem", "cloud"],
        &["testes", "teste", "testing", "test", "tests"],
        &["otimizacao", "optimization"],
        &["concorrencia", "concurrency", "concurrent"],
        &["assincrono", "assincrona", "async", "asynchronous"],
        &["compilador", "compiladores", "compiler", "compilers"],
        &["arquitetura", "architecture"],
        &["ingles", "english"],
        &["financas", "finance", "financial"],
        &["economia", "economics"],
        &["fisica", "physics"],
        &["quimica", "chemistry"],
        &["biologia", "biology"],
        &["incorporacao", "incorporacoes", "embedding", "embeddings"],
    ]
}

fn translate_connectors(phrase: &str, to_english: bool) -> String {
    let pairs: &[(&str, &str)] = if to_english {
        &[
            ("para", "for"),
            ("com", "with"),
            ("de", "of"),
            ("do", "of"),
            ("da", "of"),
            ("dos", "of"),
            ("das", "of"),
            ("em", "in"),
            ("no", "in"),
            ("na", "in"),
            ("e", "and"),
        ]
    } else {
        &[
            ("for", "para"),
            ("with", "com"),
            ("of", "de"),
            ("in", "em"),
            ("and", "e"),
        ]
    };
    let mut out = phrase.to_string();
    for &(src, dst) in pairs {
        let pattern = format!(r"\b{}\b", regex::escape(src));
        if let Ok(re) = Regex::new(&pattern) {
            out = re.replace_all(&out, dst).into_owned();
        }
    }
    out
}

pub fn translate_via_glossary(query: &str, to_english: bool) -> (Option<String>, Vec<String>) {
    let norm = fold_accents(query);
    let stops = stopwords();
    let mut translated_phrase = norm.clone();
    let mut extra_concepts = Vec::new();
    let mut matched_any = false;

    for &(pt, en) in glossary_pairs() {
        let (src, dst) = if to_english { (pt, en) } else { (en, pt) };
        let pattern = format!(r"\b{}\b", regex::escape(src));
        if let Ok(re) = Regex::new(&pattern) {
            if re.is_match(&translated_phrase) {
                matched_any = true;
                translated_phrase = re.replace_all(&translated_phrase, dst).into_owned();
                for w in dst.split_whitespace() {
                    if w.len() >= 2 && !stops.contains(w) && !extra_concepts.contains(&w.to_string())
                    {
                        extra_concepts.push(w.to_string());
                    }
                }
            }
        }
    }

    if matched_any {
        translated_phrase = translate_connectors(&translated_phrase, to_english);
    }

    if matched_any && translated_phrase != norm {
        (Some(translated_phrase), extra_concepts)
    } else {
        (None, extra_concepts)
    }
}

fn glossary_equivalents_for(token: &str) -> Vec<String> {
    let mut out = Vec::new();
    for &(pt, en) in glossary_pairs() {
        if pt == token {
            for w in en.split_whitespace() {
                if !out.contains(&w.to_string()) {
                    out.push(w.to_string());
                }
            }
        } else if en == token {
            for w in pt.split_whitespace() {
                if !out.contains(&w.to_string()) {
                    out.push(w.to_string());
                }
            }
        }
    }
    for cluster in synonym_clusters() {
        if cluster.contains(&token) {
            for &member in *cluster {
                if member != token && !out.contains(&member.to_string()) {
                    out.push(member.to_string());
                }
            }
        }
    }
    out
}

pub fn build_concept_groups(
    query: &str,
    must_have: Option<&str>,
    translated: Option<&str>,
) -> Vec<Vec<String>> {
    let combined_raw = match must_have {
        Some(m) if !m.trim().is_empty() => format!("{} {}", query, m),
        _ => query.to_string(),
    };
    let norm_combined = fold_accents(&combined_raw);
    let mut groups: Vec<Vec<String>> = Vec::new();
    let mut consumed_tokens: HashSet<String> = HashSet::new();

    for &(phrase, synonyms) in compound_noun_phrases() {
        let pattern = format!(r"\b{}\b", regex::escape(phrase));
        if let Ok(re) = Regex::new(&pattern) {
            if re.is_match(&norm_combined) {
                let mut group: Vec<String> = synonyms.iter().map(|s| (*s).to_string()).collect();
                for tok in phrase.split_whitespace() {
                    consumed_tokens.insert(tok.to_string());
                }
                if !group.is_empty() {
                    group.dedup();
                    groups.push(group);
                }
            }
        }
    }

    let base_concepts = extract_concepts(query, must_have);
    let remaining_bases: Vec<String> = base_concepts
        .into_iter()
        .filter(|b| !consumed_tokens.contains(b))
        .collect();

    let translated_concepts: Vec<String> = translated
        .map(|tr| extract_concepts(tr, None))
        .unwrap_or_default();

    for (idx, base) in remaining_bases.iter().enumerate() {
        let mut group = vec![base.clone()];
        for eq in glossary_equivalents_for(base) {
            if !group.contains(&eq) {
                group.push(eq);
            }
        }
        // Only pull positional translation if glossary had no equivalents and word counts align
        if group.len() == 1 {
            if remaining_bases.len() == 1 && !translated_concepts.is_empty() {
                for tr_c in &translated_concepts {
                    if !group.contains(tr_c) {
                        group.push(tr_c.clone());
                    }
                }
            } else if remaining_bases.len() == translated_concepts.len() {
                if let Some(tr_c) = translated_concepts.get(idx) {
                    if !group.contains(tr_c) {
                        group.push(tr_c.clone());
                    }
                }
            }
        }
        groups.push(group);
    }

    groups
}

#[derive(Deserialize)]
struct MyMemoryResponse {
    #[serde(rename = "responseStatus")]
    response_status: Option<serde_json::Value>,
    #[serde(rename = "responseData")]
    response_data: Option<MyMemoryData>,
}

#[derive(Deserialize)]
struct MyMemoryData {
    #[serde(rename = "translatedText")]
    translated_text: Option<String>,
}

pub fn parse_mymemory_translation(raw_json: &str, original: &str) -> Option<String> {
    let parsed = serde_json::from_str::<MyMemoryResponse>(raw_json).ok()?;
    let status_ok = match parsed.response_status {
        Some(serde_json::Value::Number(n)) => n.as_u64() == Some(200),
        Some(serde_json::Value::String(ref s)) => s.trim() == "200",
        None => true,
        _ => false,
    };
    if !status_ok {
        return None;
    }
    let txt = parsed
        .response_data
        .and_then(|d| d.translated_text)
        .map(|s| s.trim().to_string())?;
    let upper = txt.to_ascii_uppercase();
    if txt.is_empty()
        || upper.contains("MYMEMORY WARNING")
        || upper.contains("QUERY LENGTH LIMIT")
        || txt.eq_ignore_ascii_case(original.trim())
    {
        return None;
    }
    Some(txt)
}

pub async fn expand_bilingual_query(
    query: &str,
    must_have: Option<&str>,
    client: &reqwest::Client,
) -> BilingualQuery {
    expand_bilingual_query_with_endpoint(
        query,
        must_have,
        client,
        "https://api.mymemory.translated.net/get",
    )
    .await
}

pub async fn expand_bilingual_query_with_endpoint(
    query: &str,
    must_have: Option<&str>,
    client: &reqwest::Client,
    endpoint: &str,
) -> BilingualQuery {
    let base_concepts = extract_concepts(query, must_have);
    let is_pt = detect_language(query) == "PT";
    let langpair = if is_pt { "pt|en" } else { "en|pt" };
    let encoded_q = urlencoding::encode(query.trim());
    let url = format!("{}?q={}&langpair={}", endpoint, encoded_q, langpair);

    let mut translated: Option<String> = None;
    let mut fallback_warning: Option<String> = None;

    let remote_res = tokio::time::timeout(
        Duration::from_millis(2500),
        client
            .get(&url)
            .header("User-Agent", "CrivoStudyRadar/0.1")
            .send(),
    )
    .await;

    match remote_res {
        Ok(Ok(resp)) if resp.status().is_success() => {
            if let Ok(raw) = resp.text().await {
                translated = parse_mymemory_translation(&raw, query);
            }
            if translated.is_none() {
                fallback_warning = Some(
                    "Tradutor público limitado ou sem retorno — usando glossário bilíngue local + consulta original."
                        .to_string(),
                );
            }
        }
        _ => {
            fallback_warning = Some(
                "Tradutor público indisponível — usando glossário bilíngue local + consulta original."
                    .to_string(),
            );
        }
    }

    let (glossary_phrase, glossary_concepts) = translate_via_glossary(query, is_pt);
    let must_glossary = must_have
        .map(|m| translate_via_glossary(m, is_pt).1)
        .unwrap_or_default();

    if translated.is_none() {
        translated = glossary_phrase.clone();
    } else if let Some(ref gp) = glossary_phrase {
        // Prefer deterministic glossary translation when it covers every content concept cleanly
        let orig_concepts = extract_concepts(query, None);
        if !orig_concepts.is_empty()
            && orig_concepts
                .iter()
                .all(|c| !glossary_equivalents_for(c).is_empty())
        {
            translated = Some(gp.clone());
        }
    }

    let (pt_query, en_query) = if is_pt {
        (Some(query.trim().to_string()), translated.clone())
    } else {
        (translated.clone(), Some(query.trim().to_string()))
    };

    let translated_concepts: Vec<String> = translated
        .as_deref()
        .map(|tr| extract_concepts(tr, None))
        .unwrap_or_default();

    let concept_groups = build_concept_groups(query, must_have, translated.as_deref());

    let mut concepts_pt_en = base_concepts;
    let mut seen: HashSet<String> = concepts_pt_en.iter().cloned().collect();
    for c in translated_concepts
        .into_iter()
        .chain(glossary_concepts)
        .chain(must_glossary)
    {
        if seen.insert(c.clone()) {
            concepts_pt_en.push(c);
        }
    }

    let mut search_queries = vec![query.trim().to_string()];
    if let Some(ref tr) = translated {
        if !tr.eq_ignore_ascii_case(query.trim()) {
            search_queries.push(tr.clone());
        }
    }

    BilingualQuery {
        original: query.trim().to_string(),
        translated,
        pt_query,
        en_query,
        search_queries,
        concepts_pt_en,
        concept_groups,
        fallback_warning,
    }
}

pub fn find_evidence_excerpts(
    body: &str,
    concepts: &[String],
    max_excerpts: usize,
) -> (Vec<String>, Vec<String>, Vec<MatchedExcerpt>) {
    let groups: Vec<Vec<String>> = concepts.iter().map(|c| vec![c.clone()]).collect();
    find_evidence_excerpts_grouped(body, &groups, max_excerpts)
}

pub fn find_evidence_excerpts_grouped(
    body: &str,
    groups: &[Vec<String>],
    max_excerpts: usize,
) -> (Vec<String>, Vec<String>, Vec<MatchedExcerpt>) {
    let norm_body = fold_accents(body);
    let mut matched = Vec::new();
    let mut missing = Vec::new();
    let mut matched_variants: Vec<(String, Vec<String>)> = Vec::new();

    for group in groups {
        let Some(primary) = group.first() else {
            continue;
        };
        let hit_variant = group
            .iter()
            .find(|variant| contains_concept_word(&norm_body, variant));
        if let Some(found) = hit_variant {
            matched.push(found.clone());
            matched_variants.push((found.clone(), group.clone()));
        } else {
            missing.push(primary.clone());
        }
    }

    let ts_regex = Regex::new(r"\[(\d{1,2}:\d{2}(?::\d{2})?)\]").ok();
    let segments: Vec<&str> = body
        .split(|c| c == '\n' || c == '.' || c == '!' || c == '?')
        .map(str::trim)
        .filter(|s| s.len() >= 25)
        .collect();

    let mut excerpts = Vec::new();
    let mut used_segments = HashSet::new();
    let mut concept_seen: HashMap<String, usize> = HashMap::new();

    for (label, variants) in &matched_variants {
        if excerpts.len() >= max_excerpts {
            break;
        }
        if *concept_seen.get(label).unwrap_or(&0) >= 1 {
            continue;
        }
        for (idx, seg) in segments.iter().enumerate() {
            if used_segments.contains(&idx) {
                continue;
            }
            let seg_norm = fold_accents(seg);
            if variants.iter().any(|v| contains_concept_word(&seg_norm, v)) {
                let timestamp = ts_regex
                    .as_ref()
                    .and_then(|re| re.captures(seg))
                    .and_then(|cap| cap.get(1))
                    .map(|m| m.as_str().to_string());

                let cleaned: String = seg.chars().take(220).collect();
                excerpts.push(MatchedExcerpt {
                    concept: label.clone(),
                    text: cleaned,
                    timestamp,
                });
                used_segments.insert(idx);
                *concept_seen.entry(label.clone()).or_insert(0) += 1;
                break;
            }
        }
    }

    (matched, missing, excerpts)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_extract_concepts_strips_pt_en_stopwords_and_accents() {
        let concepts = extract_concepts(
            "como aprender banco de dados vetorial na prática",
            Some("com exemplos reais"),
        );
        assert!(concepts.contains(&"banco".to_string()));
        assert!(concepts.contains(&"dados".to_string()));
        assert!(concepts.contains(&"vetorial".to_string()));
        assert!(concepts.contains(&"pratica".to_string()));
        assert!(concepts.contains(&"exemplos".to_string()));
        assert!(!concepts.contains(&"como".to_string()));
        assert!(!concepts.contains(&"de".to_string()));
        assert!(!concepts.contains(&"na".to_string()));
    }

    #[tokio::test]
    async fn test_bilingual_expansion_falls_back_to_glossary_when_offline() {
        let client = reqwest::Client::new();
        let expanded = expand_bilingual_query_with_endpoint(
            "banco de dados vetorial",
            Some("algoritmo"),
            &client,
            "http://127.0.0.1:9/unreachable",
        )
        .await;
        assert!(expanded.fallback_warning.is_some());
        assert!(expanded.concepts_pt_en.contains(&"vector".to_string()));
        assert!(expanded.concepts_pt_en.contains(&"database".to_string()));
        assert!(expanded.concepts_pt_en.contains(&"algorithm".to_string()));
    }

    #[test]
    fn test_unaccented_pt_detection_word_boundary_glossary_and_mymemory_429() {
        assert_eq!(detect_language("banco vetorial sistemas distribuidos"), "PT");
        assert_eq!(detect_language("vector database distributed systems"), "EN");

        let (tr, _) = translate_via_glossary("buscar algoritmos", true);
        if let Some(ref phrase) = tr {
            assert!(!phrase.contains("searchr"), "corrupted word: {}", phrase);
        }

        let rate_limited = r#"{"responseStatus": 429, "responseData": {"translatedText": "MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS"}}"#;
        assert_eq!(parse_mymemory_translation(rate_limited, "banco vetorial"), None);
    }

    #[test]
    fn test_word_boundary_concept_matching_avoids_short_substrings() {
        let groups = vec![vec!["ia".to_string()], vec!["go".to_string()]];
        let body = "Este material explica um algoritmo de ordenacao em dados.";
        let (matched, missing, _) = find_evidence_excerpts_grouped(body, &groups, 4);
        assert!(matched.is_empty(), "false positive match: {:?}", matched);
        assert_eq!(missing.len(), 2);
    }

    #[tokio::test]
    async fn test_matematica_para_programacao_bilingual_expansion_and_groups() {
        let client = reqwest::Client::new();
        let expanded = expand_bilingual_query_with_endpoint(
            "matematica para programacao",
            None,
            &client,
            "http://127.0.0.1:9/unreachable",
        )
        .await;

        assert_eq!(
            expanded.en_query.as_deref(),
            Some("mathematics for programming")
        );
        assert_eq!(expanded.concept_groups.len(), 2);
        assert!(expanded.concept_groups[0].contains(&"mathematics".to_string()));
        assert!(expanded.concept_groups[0].contains(&"math".to_string()));
        assert!(expanded.concept_groups[1].contains(&"programming".to_string()));
        assert!(expanded.concept_groups[1].contains(&"programmers".to_string()));
        assert!(expanded.concept_groups[1].contains(&"computer science".to_string()));
    }

    #[test]
    fn test_glossary_covers_discrete_math_calculus_and_connectors() {
        let (tr1, concepts1) = translate_via_glossary("matematica discreta para ciencia da computacao", true);
        assert_eq!(
            tr1.as_deref(),
            Some("discrete mathematics for computer science")
        );
        assert!(concepts1.contains(&"discrete".to_string()));
        assert!(concepts1.contains(&"mathematics".to_string()));
        assert!(concepts1.contains(&"computer".to_string()));
        assert!(!concepts1.contains(&"for".to_string()));

        let (tr2, _) = translate_via_glossary("calculo e algebra linear com python", true);
        assert_eq!(tr2.as_deref(), Some("calculus and linear algebra with python"));
    }
}
