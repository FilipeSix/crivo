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
        "pratica", "codigo", "exemplo", "exemplos", "aula", "modulo", "explicacao", "atraves",
        "sobre", "entre", "quando", "porque", "muito", "mais", "banco", "bancos", "vetorial",
        "vetoriais", "redes", "rede", "neurais", "neural", "sistemas", "sistema", "distribuidos",
        "distribuido", "compiladores", "compilador", "algoritmo", "algoritmos", "estruturas",
        "estrutura", "aprendizado", "maquina", "inteligencia", "programacao", "concorrencia",
        "memoria", "seguranca", "fundamentos", "iniciante", "avancado", "curso", "guia", "de",
        "em", "da", "do", "dos", "das", "na", "no", "com", "sem", "aprender", "estudar",
    ];
    let en_words = [
        "the", "and", "with", "from", "this", "that", "into", "your", "you", "learn", "tutorial",
        "example", "examples", "code", "guide", "data", "using", "how", "what", "where", "when",
        "because", "between", "vector", "database", "databases", "distributed", "systems",
        "system", "neural", "networks", "network", "machine", "learning", "programming",
        "algorithms", "algorithm", "compiler", "compilers", "concurrency", "memory", "security",
        "beginner", "advanced", "practical", "fundamentals", "deep", "dive", "course",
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
        ("aprendizado de maquina", "machine learning"),
        ("inteligencia artificial", "artificial intelligence"),
        ("sistemas distribuidos", "distributed systems"),
        ("sistemas operacionais", "operating systems"),
        ("sistema operacional", "operating system"),
        ("padroes de projeto", "design patterns"),
        ("banco de dados", "database"),
        ("bancos de dados", "databases"),
        ("algebra linear", "linear algebra"),
        ("redes neurais", "neural networks"),
        ("rede neural", "neural network"),
        ("banco", "database"),
        ("dados", "data"),
        ("vetorial", "vector"),
        ("vetoriais", "vector"),
        ("vetor", "vector"),
        ("algoritmo", "algorithm"),
        ("algoritmos", "algorithms"),
        ("estrutura", "structure"),
        ("estruturas", "structures"),
        ("programacao", "programming"),
        ("linguagem", "language"),
        ("concorrencia", "concurrency"),
        ("paralelismo", "parallelism"),
        ("memoria", "memory"),
        ("seguranca", "security"),
        ("criptografia", "cryptography"),
        ("compilador", "compiler"),
        ("compiladores", "compilers"),
        ("arquitetura", "architecture"),
        ("testes", "testing"),
        ("teste", "test"),
        ("desempenho", "performance"),
        ("otimizacao", "optimization"),
        ("indice", "index"),
        ("indices", "indexes"),
        ("consulta", "query"),
        ("consultas", "queries"),
        ("transacao", "transaction"),
        ("transacoes", "transactions"),
        ("nuvem", "cloud"),
        ("redes", "networking"),
        ("rede", "network"),
        ("estatistica", "statistics"),
        ("probabilidade", "probability"),
        ("calculo", "calculus"),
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
        ("pratica", "practical"),
        ("exemplos", "examples"),
        ("exemplo", "example"),
        ("projeto", "project"),
        ("projetos", "projects"),
        ("iniciante", "beginner"),
        ("intermediario", "intermediate"),
        ("avancado", "advanced"),
        ("fundamentos", "fundamentals"),
        ("conceitos", "concepts"),
        ("teoria", "theory"),
        ("busca", "search"),
        ("semantica", "semantic"),
        ("incorporacao", "embedding"),
        ("incorporacoes", "embeddings"),
    ]
}

pub fn translate_via_glossary(query: &str, to_english: bool) -> (Option<String>, Vec<String>) {
    let norm = fold_accents(query);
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
                    if w.len() >= 2 && !extra_concepts.contains(&w.to_string()) {
                        extra_concepts.push(w.to_string());
                    }
                }
            }
        }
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
    out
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
        translated = glossary_phrase;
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

    // Build paired synonym groups so monolingual PT or EN articles are never penalized
    // for not repeating the same concept in both languages.
    let mut concept_groups: Vec<Vec<String>> = Vec::new();
    for (idx, base) in base_concepts.iter().enumerate() {
        let mut group = vec![base.clone()];
        for eq in glossary_equivalents_for(base) {
            if !group.contains(&eq) {
                group.push(eq);
            }
        }
        if let Some(tr_c) = translated_concepts.get(idx) {
            if !group.contains(tr_c) {
                group.push(tr_c.clone());
            }
        }
        concept_groups.push(group);
    }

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
}
