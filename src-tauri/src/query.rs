use regex::Regex;

use crate::models::DifficultyLevel;
use crate::text::{detect_language, fold_accents, tokenize_words};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TopicDomain {
    Programming,
    MathScience,
    BusinessFinance,
    Languages,
    General,
}

impl TopicDomain {
    pub fn uses_code_sources(self) -> bool {
        matches!(self, TopicDomain::Programming | TopicDomain::MathScience)
    }

    pub fn uses_academic_preprints(self) -> bool {
        matches!(self, TopicDomain::MathScience | TopicDomain::Programming)
    }

    pub fn label_pt(self) -> &'static str {
        match self {
            TopicDomain::Programming => "Tecnologia",
            TopicDomain::MathScience => "Exatas & Ciência",
            TopicDomain::BusinessFinance => "Finanças & Negócios",
            TopicDomain::Languages => "Idiomas",
            TopicDomain::General => "Estudos Gerais",
        }
    }
}

#[derive(Debug, Clone)]
pub struct ParsedQuery {
    pub raw: String,
    pub core_subject: String,
    pub inferred_level: Option<DifficultyLevel>,
    pub effective_level: DifficultyLevel,
    pub detected_language: String,
    pub domain: TopicDomain,
}

impl ParsedQuery {
    pub fn level_label_pt(&self) -> Option<&'static str> {
        match self.effective_level {
            DifficultyLevel::Beginner => Some("iniciante"),
            DifficultyLevel::Intermediate => Some("prático"),
            DifficultyLevel::Advanced => Some("avançado"),
            DifficultyLevel::Any => None,
        }
    }

    pub fn summary_tag(&self) -> String {
        match self.level_label_pt() {
            Some(lvl) => format!(
                "entendido: \"{}\" · nível: {} · {}",
                self.core_subject,
                lvl,
                self.domain.label_pt()
            ),
            None => format!(
                "entendido: \"{}\" · {}",
                self.core_subject,
                self.domain.label_pt()
            ),
        }
    }

    pub fn is_universal_proper_noun(&self) -> bool {
        let proper = [
            "python", "rust", "java", "javascript", "typescript", "sql", "postgres",
            "postgresql", "mysql", "sqlite", "mongodb", "redis", "docker", "kubernetes",
            "git", "github", "linux", "react", "nextjs", "nodejs", "html", "css", "tailwind",
            "kotlin", "swift", "golang", "php", "ruby", "excel", "powerbi", "tauri", "tokio",
            "c++", "c#", "aws", "azure", "graphql",
        ];
        let words: Vec<&str> = tokenize_words(&self.core_subject);
        !words.is_empty() && words.iter().all(|w| proper.contains(w))
    }
}

fn known_study_vocab() -> &'static [&'static str] {
    &[
        "python",
        "javascript",
        "typescript",
        "rust",
        "golang",
        "java",
        "kotlin",
        "swift",
        "docker",
        "kubernetes",
        "linux",
        "github",
        "react",
        "nextjs",
        "nodejs",
        "postgres",
        "postgresql",
        "sqlite",
        "mongodb",
        "redis",
        "programacao",
        "programming",
        "matematica",
        "mathematics",
        "algoritmo",
        "algoritmos",
        "algorithm",
        "algorithms",
        "estrutura",
        "estruturas",
        "estatistica",
        "statistics",
        "probabilidade",
        "probability",
        "calculo",
        "calculus",
        "algebra",
        "geometria",
        "geometry",
        "fisica",
        "physics",
        "quimica",
        "chemistry",
        "biologia",
        "biology",
        "financas",
        "finance",
        "investimentos",
        "investing",
        "economia",
        "economics",
        "contabilidade",
        "accounting",
        "marketing",
        "arquitetura",
        "architecture",
        "compilador",
        "compiladores",
        "compiler",
        "concorrencia",
        "concurrency",
        "seguranca",
        "security",
        "criptografia",
        "cryptography",
        "distribuidos",
        "distributed",
        "sistemas",
        "systems",
        "vetorial",
        "vector",
        "machine",
        "learning",
        "neural",
        "neurais",
        "transformers",
        "frontend",
        "backend",
        "fullstack",
        "devops",
        "ingles",
        "english",
        "espanhol",
        "spanish",
        "frances",
        "french",
        "alemao",
        "german",
        "japones",
        "japanese",
        "historia",
        "history",
        "filosofia",
        "philosophy",
        "psicologia",
        "psychology",
        "design",
        "tipografia",
        "excel",
        "powerbi",
        "aprender",
        "iniciante",
        "iniciantes",
        "avancado",
        "intermediario",
    ]
}

fn edit_distance(a: &str, b: &str) -> usize {
    let a_chars: Vec<char> = a.chars().collect();
    let b_chars: Vec<char> = b.chars().collect();
    let m = a_chars.len();
    let n = b_chars.len();
    if m.abs_diff(n) > 2 {
        return 3;
    }
    let mut prev: Vec<usize> = (0..=n).collect();
    let mut curr = vec![0; n + 1];
    for i in 1..=m {
        curr[0] = i;
        for j in 1..=n {
            let cost = if a_chars[i - 1] == b_chars[j - 1] { 0 } else { 1 };
            curr[j] = (prev[j] + 1).min(curr[j - 1] + 1).min(prev[j - 1] + cost);
        }
        std::mem::swap(&mut prev, &mut curr);
    }
    // Check single adjacent transposition (e.g., pyhton -> python)
    if prev[n] == 2 && m == n {
        let diffs: Vec<usize> = (0..m).filter(|&i| a_chars[i] != b_chars[i]).collect();
        if diffs.len() == 2
            && diffs[1] == diffs[0] + 1
            && a_chars[diffs[0]] == b_chars[diffs[1]]
            && a_chars[diffs[1]] == b_chars[diffs[0]]
        {
            return 1;
        }
    }
    prev[n]
}

fn fix_abbreviations_and_typos(norm: &str) -> String {
    // Expand slash abbreviations before tokenizing
    let pre = norm
        .replace(" p/ ", " para ")
        .replace(" c/ ", " com ")
        .replace(" s/ ", " sem ")
        .replace("p/", "para ");

    let vocab = known_study_vocab();
    let mut fixed_tokens: Vec<String> = Vec::new();

    for raw_tok in pre.split_whitespace() {
        let tok = raw_tok.trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '+' && c != '#');
        if tok.is_empty() {
            continue;
        }

        let mapped = match tok {
            "pra" | "pro" => "para",
            "vc" | "voce" => "voce",
            "q" => "que",
            "tb" | "tbm" => "tambem",
            "js" => "javascript",
            "ts" => "typescript",
            "py" => "python",
            "db" => "banco de dados",
            "bd" => "banco de dados",
            "ia" => "inteligencia artificial",
            "ml" => "machine learning",
            "aprende" | "aprendr" => "aprender",
            "programcao" | "progamacao" | "progrmacao" => "programacao",
            "matemtica" | "matemetica" => "matematica",
            "javascrip" => "javascript",
            "typescrip" => "typescript",
            "pyhton" | "phyton" | "pyton" => "python",
            "finacas" => "financas",
            "investimento" => "investimentos",
            other => other,
        };

        if mapped != tok {
            fixed_tokens.push(mapped.to_string());
            continue;
        }

        if tok.len() >= 5 && !vocab.contains(&tok) {
            let mut best: Option<&str> = None;
            for &cand in vocab {
                if cand.len().abs_diff(tok.len()) > 1 {
                    continue;
                }
                if edit_distance(tok, cand) == 1 {
                    best = Some(cand);
                    break;
                }
            }
            if let Some(corrected) = best {
                fixed_tokens.push(corrected.to_string());
            } else {
                fixed_tokens.push(tok.to_string());
            }
        } else {
            fixed_tokens.push(tok.to_string());
        }
    }

    fixed_tokens.join(" ")
}

fn strip_phrase(text: &str, phrase: &str) -> (String, bool) {
    let pattern = format!(r"\b{}\b", regex::escape(phrase));
    if let Ok(re) = Regex::new(&pattern) {
        if re.is_match(text) {
            let replaced = re.replace_all(text, " ").into_owned();
            return (collapse_spaces(&replaced), true);
        }
    }
    (text.to_string(), false)
}

fn collapse_spaces(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn classify_domain(core: &str) -> TopicDomain {
    let words: Vec<&str> = tokenize_words(core);
    let has_any = |list: &[&str]| {
        list.iter()
            .any(|term| words.contains(term) || core.contains(term))
    };

    let programming_signals = [
        "python", "javascript", "typescript", "rust", "java", "kotlin", "swift", "c++", "c#",
        "golang", "ruby", "php", "sql", "nosql", "postgres", "postgresql", "mysql", "sqlite",
        "mongodb", "redis", "docker", "kubernetes", "git", "github", "linux", "bash", "react",
        "vue", "angular", "nextjs", "nodejs", "html", "css", "tailwind", "api", "rest", "graphql",
        "programacao", "programming", "codigo", "coding", "software", "backend", "frontend",
        "fullstack", "devops", "cloud", "aws", "azure", "compilador", "compiladores", "compiler",
        "algoritmo", "algoritmos", "algorithm", "algorithms", "estruturas de dados",
        "data structures", "banco de dados", "database", "vetorial", "vector", "machine learning",
        "aprendizado de maquina", "inteligencia artificial", "redes neurais", "neural",
        "deep learning", "llm", "transformers", "seguranca", "cybersecurity", "criptografia",
        "sistemas distribuidos", "distributed systems", "sistema operacional", "tauri", "tokio",
        "async", "hooks", "arquitetura de software", "design patterns", "padroes de projeto",
        "ciencia da computacao", "computer science", "desenvolvimento",
    ];
    if has_any(&programming_signals) {
        return TopicDomain::Programming;
    }

    let math_science_signals = [
        "matematica", "mathematics", "math", "calculo", "calculus", "algebra", "geometria",
        "geometry", "trigonometria", "estatistica", "statistics", "probabilidade", "probability",
        "fisica", "physics", "quimica", "chemistry", "biologia", "biology", "neurociencia",
        "neuroscience", "astronomia", "astronomy", "logica", "logic", "equacoes", "derivadas",
        "integrais", "matrizes", "vetores",
    ];
    if has_any(&math_science_signals) {
        return TopicDomain::MathScience;
    }

    let finance_business_signals = [
        "financas", "finance", "financeira", "investimentos", "investing", "investir", "acoes",
        "renda fixa", "tesouro direto", "bolsa de valores", "economia", "economics",
        "contabilidade", "accounting", "empreendedorismo", "negocios", "business", "marketing",
        "vendas", "sales", "gestao", "management", "excel", "powerbi", "orcamento", "dividendos",
        "criptomoedas", "bitcoin", "valuation",
    ];
    if has_any(&finance_business_signals) {
        return TopicDomain::BusinessFinance;
    }

    let language_signals = [
        "ingles", "english", "espanhol", "spanish", "frances", "french", "alemao", "german",
        "italiano", "italian", "japones", "japanese", "mandarim", "chines", "coreano",
        "portugues", "gramatica", "grammar", "vocabulario", "vocabulary", "pronuncia",
        "pronunciation", "conversacao", "ielts", "toefl", "idiomas",
    ];
    if has_any(&language_signals) {
        return TopicDomain::Languages;
    }

    TopicDomain::General
}

pub fn parse_user_query(raw: &str, user_level: DifficultyLevel) -> ParsedQuery {
    let detected_language = detect_language(raw);
    let folded = fold_accents(raw);
    let mut working = fix_abbreviations_and_typos(&folded);

    let mut inferred_level: Option<DifficultyLevel> = None;

    // 1. Extract beginner/intermediate/advanced intent phrases (longest first)
    let beginner_phrases = [
        "para quem nao sabe nada",
        "quem nao sabe nada",
        "do zero ao avancado",
        "zero to hero",
        "from scratch",
        "for complete beginners",
        "for beginners",
        "crash course",
        "primeiros passos",
        "passo a passo",
        "para iniciantes",
        "para iniciante",
        "nivel iniciante",
        "do basico",
        "do zero",
        "comecando do zero",
        "comecando",
        "iniciantes",
        "iniciante",
        "beginners",
        "beginner",
        "101",
        "rapido",
        "facil",
    ];
    for phrase in beginner_phrases {
        let (next, matched) = strip_phrase(&working, phrase);
        if matched {
            working = next;
            inferred_level.get_or_insert(DifficultyLevel::Beginner);
        }
    }

    let advanced_phrases = [
        "por baixo dos panos",
        "teoria formal",
        "deep dive",
        "under the hood",
        "internals",
        "avancado",
        "advanced",
    ];
    for phrase in advanced_phrases {
        let (next, matched) = strip_phrase(&working, phrase);
        if matched {
            working = next;
            inferred_level = Some(DifficultyLevel::Advanced);
        }
    }

    let intermediate_phrases = [
        "na pratica",
        "com projetos",
        "hands on",
        "real world",
        "intermediario",
        "intermediate",
    ];
    for phrase in intermediate_phrases {
        let (next, matched) = strip_phrase(&working, phrase);
        if matched {
            working = next;
            inferred_level.get_or_insert(DifficultyLevel::Intermediate);
        }
    }

    // 2. Strip conversational / filler phrases that are NOT part of the study subject
    let noise_phrases = [
        "quero aprender",
        "queria aprender",
        "preciso aprender",
        "quero estudar",
        "preciso estudar",
        "preciso entender",
        "quero entender",
        "como aprender",
        "como estudar",
        "como funciona",
        "como fazer",
        "me ensina",
        "me explique",
        "melhor jeito de",
        "melhor forma de",
        "melhor curso de",
        "curso completo de",
        "curso de",
        "guia completo de",
        "guia de",
        "aula de",
        "aulas de",
        "video de",
        "videos de",
        "material de",
        "materiais de",
        "livro de",
        "livros de",
        "tutorial de",
        "how to learn",
        "best way to learn",
        "best course for",
        "learn",
        "study",
        "aprender",
        "estudar",
        "entender",
        "quero",
        "queria",
        "preciso",
        "gratuito",
        "gratis",
        "free",
        "online",
        "completo",
        "completa",
        "2024",
        "2025",
        "2026",
        "2027",
    ];
    for phrase in noise_phrases {
        let (next, _) = strip_phrase(&working, phrase);
        working = next;
    }

    // Remove bare conjunction "e" / "and" between sibling tech nouns like "git e github" -> "git github"
    if let Ok(re) = Regex::new(r"\b(e|and)\b") {
        working = collapse_spaces(&re.replace_all(&working, " "));
    }

    // Trim orphan leading/trailing prepositions left after stripping phrases
    let orphan_edges = ["de", "do", "da", "dos", "das", "para", "em", "no", "na", "com", "sobre", "for", "of", "to", "in", "on", "with"];
    let mut tokens: Vec<&str> = working.split_whitespace().collect();
    while tokens.first().map(|t| orphan_edges.contains(t)).unwrap_or(false) {
        tokens.remove(0);
    }
    while tokens.last().map(|t| orphan_edges.contains(t)).unwrap_or(false) {
        tokens.pop();
    }

    let core_subject = if tokens.is_empty() {
        collapse_spaces(&fix_abbreviations_and_typos(&folded))
    } else {
        tokens.join(" ")
    };

    let effective_level = if user_level != DifficultyLevel::Any {
        user_level
    } else {
        inferred_level.unwrap_or(DifficultyLevel::Any)
    };

    let domain = classify_domain(&core_subject);

    ParsedQuery {
        raw: raw.trim().to_string(),
        core_subject,
        inferred_level,
        effective_level,
        detected_language,
        domain,
    }
}

pub fn build_study_search_query(core: &str, level: DifficultyLevel, is_pt: bool) -> String {
    let clean = core.trim();
    if clean.is_empty() {
        return String::new();
    }
    let suffix = match (level, is_pt) {
        (DifficultyLevel::Beginner, true) => " curso completo iniciante",
        (DifficultyLevel::Intermediate, true) => " guia pratico tutorial",
        (DifficultyLevel::Advanced, true) => " aprofundado arquitetura",
        (DifficultyLevel::Beginner, false) => " full course for beginners",
        (DifficultyLevel::Intermediate, false) => " practical guide tutorial",
        (DifficultyLevel::Advanced, false) => " deep dive internals",
        (DifficultyLevel::Any, _) => "",
    };
    format!("{}{}", clean, suffix)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::DifficultyLevel;

    #[test]
    fn test_python_do_zero_extracts_core_subject_and_beginner_intent() {
        let parsed = parse_user_query("python do zero", DifficultyLevel::Any);
        assert_eq!(parsed.core_subject, "python");
        assert_eq!(parsed.effective_level, DifficultyLevel::Beginner);
        assert_eq!(parsed.domain, TopicDomain::Programming);
        assert!(
            !parsed.core_subject.contains("zero"),
            "literal 'zero' must be stripped from core subject: {}",
            parsed.core_subject
        );
    }

    #[test]
    fn test_messy_colloquial_and_typos_clean_up_properly() {
        let p1 = parse_user_query(
            "quero aprende pyhton rapido pra quem nao sabe nada",
            DifficultyLevel::Any,
        );
        assert_eq!(p1.core_subject, "python");
        assert_eq!(p1.effective_level, DifficultyLevel::Beginner);

        let p2 = parse_user_query("matematica p/ programcao", DifficultyLevel::Any);
        assert_eq!(p2.core_subject, "matematica para programacao");
        assert_eq!(p2.domain, TopicDomain::Programming);

        let p3 = parse_user_query("git e github pra quem nao sabe nada", DifficultyLevel::Any);
        assert_eq!(p3.core_subject, "git github");
        assert_eq!(p3.effective_level, DifficultyLevel::Beginner);

        let p4 = parse_user_query("react hooks por baixo dos panos", DifficultyLevel::Any);
        assert_eq!(p4.core_subject, "react hooks");
        assert_eq!(p4.effective_level, DifficultyLevel::Advanced);
    }

    #[test]
    fn test_domain_classification_separates_non_tech_topics() {
        let fin = parse_user_query("financas pessoais investimentos do zero", DifficultyLevel::Any);
        assert_eq!(fin.domain, TopicDomain::BusinessFinance);
        assert_eq!(fin.effective_level, DifficultyLevel::Beginner);
        assert_eq!(fin.core_subject, "financas pessoais investimentos");

        let lang = parse_user_query("ingles para iniciantes passo a passo", DifficultyLevel::Any);
        assert_eq!(lang.domain, TopicDomain::Languages);
        assert_eq!(lang.effective_level, DifficultyLevel::Beginner);
        assert_eq!(lang.core_subject, "ingles");
    }

    #[test]
    fn test_explicit_user_level_overrides_inferred_level() {
        let parsed = parse_user_query("python do zero", DifficultyLevel::Advanced);
        assert_eq!(parsed.effective_level, DifficultyLevel::Advanced);
        assert_eq!(parsed.core_subject, "python");
    }
}
