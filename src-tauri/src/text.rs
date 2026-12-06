use std::collections::{HashMap, HashSet};
use std::time::Duration;

use regex::Regex;
use serde::Deserialize;

use crate::models::MatchedExcerpt;

#[derive(Debug, Clone)]
pub struct BilingualQuery {
    pub original: String,
    pub translated: Option<String>,
    pub search_queries: Vec<String>,
    pub concepts_pt_en: Vec<String>,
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
        "que", "como", "qual", "quais", "quando", "onde", "porque", "por", "mais", "menos",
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

pub fn extract_concepts(query: &str, must_have: Option<&str>) -> Vec<String> {
    let stops = stopwords();
    let combined = match must_have {
        Some(m) if !m.trim().is_empty() => format!("{} {}", query, m),
        _ => query.to_string(),
    };
    let normalized = fold_accents(&combined);
    let mut seen = HashSet::new();
    let mut out = Vec::new();

    for token in normalized.split(|c: char| !c.is_ascii_alphanumeric() && c != '+' && c != '#') {
        let t = token.trim();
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
    let pt_markers = [
        " voce ", " para ", " como ", " tambem ", " nao ", " sao ", " esta ", " esse ", " essa ",
        " dados ", " pratica ", " codigo ", " exemplo ", " aula ", " modulo ", " explicacao ",
        " atraves ", " sobre ", " entre ", " quando ", " porque ", " muito ", " mais ",
    ];
    let en_markers = [
        " the ", " and ", " with ", " from ", " this ", " that ", " into ", " your ", " you ",
        " learn ", " tutorial ", " example ", " code ", " guide ", " data ", " using ", " how ",
        " what ", " where ", " when ", " because ", " between ",
    ];

    let padded = format!(" {} ", lower);
    let pt_hits = pt_markers.iter().filter(|m| padded.contains(*m)).count();
    let en_hits = en_markers.iter().filter(|m| padded.contains(*m)).count();

    if pt_hits > en_hits {
        "PT".to_string()
    } else if en_hits > pt_hits {
        "EN".to_string()
    } else if text.chars().any(|c| "ãõçáéíóúâêô".contains(c)) {
        "PT".to_string()
    } else {
        "EN".to_string()
    }
}

fn glossary_pairs() -> &'static [(&'static str, &'static str)] {
    &[
        ("banco de dados", "database"),
        ("bancos de dados", "databases"),
        ("banco", "database"),
        ("dados", "data"),
        ("vetorial", "vector"),
        ("vetoriais", "vector"),
        ("vetor", "vector"),
        ("algoritmo", "algorithm"),
        ("algoritmos", "algorithms"),
        ("estrutura", "structure"),
        ("estruturas", "structures"),
        ("aprendizado de maquina", "machine learning"),
        ("inteligencia artificial", "artificial intelligence"),
        ("redes neurais", "neural networks"),
        ("rede neural", "neural network"),
        ("programacao", "programming"),
        ("linguagem", "language"),
        ("concorrencia", "concurrency"),
        ("paralelismo", "parallelism"),
        ("memoria", "memory"),
        ("seguranca", "security"),
        ("criptografia", "cryptography"),
        ("compilador", "compiler"),
        ("compiladores", "compilers"),
        ("sistema operacional", "operating system"),
        ("sistemas operacionais", "operating systems"),
        ("sistemas distribuidos", "distributed systems"),
        ("arquitetura", "architecture"),
        ("padroes de projeto", "design patterns"),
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
        ("algebra linear", "linear algebra"),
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
        ("design", "design"),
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

fn translate_via_glossary(query: &str, to_english: bool) -> (Option<String>, Vec<String>) {
    let norm = fold_accents(query);
    let mut translated_phrase = norm.clone();
    let mut extra_concepts = Vec::new();
    let mut matched_any = false;

    for &(pt, en) in glossary_pairs() {
        let (src, dst) = if to_english { (pt, en) } else { (en, pt) };
        if norm.contains(src) {
            matched_any = true;
            translated_phrase = translated_phrase.replace(src, dst);
            for w in dst.split_whitespace() {
                if w.len() >= 2 && !extra_concepts.contains(&w.to_string()) {
                    extra_concepts.push(w.to_string());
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

#[derive(Deserialize)]
struct MyMemoryResponse {
    #[serde(rename = "responseData")]
    response_data: Option<MyMemoryData>,
}

#[derive(Deserialize)]
struct MyMemoryData {
    #[serde(rename = "translatedText")]
    translated_text: Option<String>,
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
            if let Ok(parsed) = resp.json::<MyMemoryResponse>().await {
                if let Some(txt) = parsed
                    .response_data
                    .and_then(|d| d.translated_text)
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case(query.trim()))
                {
                    translated = Some(txt);
                }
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

    let mut concepts_pt_en = base_concepts;
    let mut seen: HashSet<String> = concepts_pt_en.iter().cloned().collect();

    if let Some(ref tr) = translated {
        for c in extract_concepts(tr, None) {
            if seen.insert(c.clone()) {
                concepts_pt_en.push(c);
            }
        }
    }
    for c in glossary_concepts.into_iter().chain(must_glossary) {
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
        search_queries,
        concepts_pt_en,
        fallback_warning,
    }
}

pub fn find_evidence_excerpts(
    body: &str,
    concepts: &[String],
    max_excerpts: usize,
) -> (Vec<String>, Vec<String>, Vec<MatchedExcerpt>) {
    let norm_body = fold_accents(body);
    let mut matched = Vec::new();
    let mut missing = Vec::new();

    for c in concepts {
        if norm_body.contains(c) {
            matched.push(c.clone());
        } else {
            missing.push(c.clone());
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

    for concept in &matched {
        if excerpts.len() >= max_excerpts {
            break;
        }
        if *concept_seen.get(concept).unwrap_or(&0) >= 1 {
            continue;
        }
        for (idx, seg) in segments.iter().enumerate() {
            if used_segments.contains(&idx) {
                continue;
            }
            if fold_accents(seg).contains(concept) {
                let timestamp = ts_regex
                    .as_ref()
                    .and_then(|re| re.captures(seg))
                    .and_then(|cap| cap.get(1))
                    .map(|m| m.as_str().to_string());

                let cleaned: String = seg.chars().take(220).collect();
                excerpts.push(MatchedExcerpt {
                    concept: concept.clone(),
                    text: cleaned,
                    timestamp,
                });
                used_segments.insert(idx);
                *concept_seen.entry(concept.clone()).or_insert(0) += 1;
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
}
