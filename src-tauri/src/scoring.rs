use chrono::Datelike;
use regex::Regex;
use url::Url;
use uuid::Uuid;

use crate::models::{
    DifficultyLevel, DiscardedMaterial, InspectedContent, LanguageFilter, MaterialCard,
    MaterialFormat, RawCandidate, ScoreBreakdown,
};
use crate::text::{
    contains_concept_word, detect_language, extract_concepts, find_evidence_excerpts_grouped,
    fold_accents,
};

pub enum ScoreOutcome {
    Approved(MaterialCard),
    Discarded(DiscardedMaterial),
}

const DISCARD_THRESHOLD: u8 = 45;

#[derive(Debug, Clone, Default)]
pub struct SearchScoringContext<'a> {
    pub raw_query: &'a str,
    pub requested_formats: &'a [MaterialFormat],
}

fn host_matches(host: &str, domain: &str) -> bool {
    host == domain || host.ends_with(&format!(".{}", domain))
}

fn extract_host(url_str: &str) -> String {
    Url::parse(url_str)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_lowercase()))
        .unwrap_or_default()
}

pub fn is_academic_research_intent(query: &str, requested_formats: &[MaterialFormat], level: DifficultyLevel) -> bool {
    if requested_formats == [MaterialFormat::Pdf] || level == DifficultyLevel::Advanced {
        return true;
    }
    let norm = fold_accents(query);
    let markers = [
        "paper", "papers", "artigo", "artigos", "cientifico", "pesquisa", "research",
        "theorem", "teorema", "arxiv", "proof", "tese", "dissertacao", "neural",
        "transformer", "transformers", "machine learning", "aprendizado de maquina",
        "deep learning", "nlp", "compiler", "compilador", "distributed", "distribuido",
        "cryptography", "criptografia", "complexity", "complexidade",
    ];
    markers.iter().any(|m| norm.contains(m))
}

fn is_preprint_domain(host: &str) -> bool {
    host_matches(host, "arxiv.org") || host_matches(host, "openalex.org")
}

fn is_evergreen_book_domain(host: &str) -> bool {
    host_matches(host, "openlibrary.org")
        || host_matches(host, "archive.org")
        || host_matches(host, "openstax.org")
}

fn downranked_domain_penalty(host: &str) -> (u8, Option<&'static str>) {
    let encyclopedia = ["wikipedia.org", "wikimedia.org", "wikiversity.org", "fandom.com"];
    if encyclopedia.iter().any(|d| host_matches(host, d)) {
        return (34, Some("Artigo enciclopédico genérico — priorizando cursos e guias práticos"));
    }
    let shallow_or_paywalled = [
        "quora.com",
        "brainly.com",
        "brainly.com.br",
        "passeidireto.com",
        "studocu.com",
        "coursehero.com",
        "chegg.com",
        "pinterest.com",
        "pinterest.com.br",
        "slideshare.net",
        "scribd.com",
        "wikihow.com",
    ];
    if shallow_or_paywalled.iter().any(|d| host_matches(host, d)) {
        return (40, Some("Fórum ou agregador com conteúdo raso/restrito"));
    }
    (0, None)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EducationalVerdict {
    ProductTool(&'static str),
    CommercialPage(&'static str),
    StrongStudy,
    Neutral,
}

fn classify_educational_fit(
    candidate: &RawCandidate,
    content: &InspectedContent,
) -> EducationalVerdict {
    let host = extract_host(&candidate.url);
    let is_github = host_matches(&host, "github.com") || host_matches(&host, "raw.githubusercontent.com");
    let head_sample: String = content.body_text.chars().take(1400).collect();
    let title_snip = fold_accents(&format!("{} {}", candidate.title, candidate.snippet));
    let combined = fold_accents(&format!(
        "{} {} {}",
        title_snip,
        content.headings.join(" "),
        head_sample
    ));

    let edu_signals = [
        "course", "curso", "tutorial", "book", "livro", "books", "livros", "learn", "aprender",
        "roadmap", "awesome", "exercises", "exercicios", "curriculum", "curriculo", "lessons",
        "aulas", "chapter", "capitulo", "day 1", "from scratch", "zero to hero", "for beginners",
        "para iniciantes", "step-by-step", "step by step", "passo a passo", "study", "estudo",
        "handbook", "cheatsheet", "cheat sheet", "workbook", "lectures", "bootcamp", "challenge",
        "challenges", "30 days", "teach yourself", "bayesian methods", "guide to", "guia de",
    ];
    let edu_hits_meta = edu_signals.iter().filter(|s| title_snip.contains(*s)).count();
    let edu_hits_all = edu_signals.iter().filter(|s| combined.contains(*s)).count();

    if is_github {
        let tool_signals = [
            "compiler", "runtime", "sdk", "cli tool", "command-line tool", "framework",
            "memory engine", "ai memory", "self-hosted", "zero-overhead", "zero-cloud",
            "drop-in replacement", "production-ready", "pip install", "cargo add", "npm install",
            "brew install", "docker compose", "non-goals", "benchmarks", "api server", "daemon",
            "sqlite-backed", "extensible", "high-performance", "microservice", "plugin",
        ];
        let tool_hits = tool_signals.iter().filter(|s| combined.contains(*s)).count();
        let meta_tool_hits = tool_signals.iter().filter(|s| title_snip.contains(*s)).count();

        if (tool_hits >= 2 && edu_hits_meta == 0 && edu_hits_all <= 1)
            || (meta_tool_hits >= 1 && edu_hits_meta == 0 && candidate.format != MaterialFormat::Course)
        {
            return EducationalVerdict::ProductTool(
                "Ferramenta/biblioteca de software, não um material de estudo",
            );
        }
    }

    let sales_signals = [
        "start free trial", "book a demo", "enterprise plan", "request a demo", "pricing",
        "compre agora", "adicionar ao carrinho", "frete gratis", "parcele em", "garantia de 7 dias",
        "ultimas vagas",
    ];
    let sales_hits = sales_signals.iter().filter(|s| combined.contains(*s)).count();
    if sales_hits >= 2 && edu_hits_meta == 0 {
        return EducationalVerdict::CommercialPage(
            "Página comercial ou de vendas, não um material de estudo",
        );
    }

    if edu_hits_meta >= 1 || edu_hits_all >= 3 || candidate.format == MaterialFormat::Course {
        EducationalVerdict::StrongStudy
    } else {
        EducationalVerdict::Neutral
    }
}

pub fn diversify_ranked_cards(mut cards: Vec<MaterialCard>) -> Vec<MaterialCard> {
    cards.sort_by(|a, b| b.score.cmp(&a.score));
    if cards.len() <= 2 {
        return cards;
    }

    let mut remaining = cards;
    let mut ordered: Vec<MaterialCard> = Vec::with_capacity(remaining.len());

    while !remaining.is_empty() {
        let top_score = remaining[0].score;
        let last_two_same_src = ordered.len() >= 2
            && ordered[ordered.len() - 1].source_label == ordered[ordered.len() - 2].source_label;
        let blocked_src = if last_two_same_src {
            Some(ordered[ordered.len() - 1].source_label.as_str())
        } else {
            None
        };
        let last_author = ordered
            .last()
            .and_then(|c| c.author_or_channel.as_deref());

        let pick_idx = if let Some(b_src) = blocked_src {
            remaining
                .iter()
                .position(|c| c.source_label != b_src && top_score.saturating_sub(c.score) <= 10)
                .unwrap_or(0)
        } else if let Some(prev_auth) = last_author {
            // Avoid back-to-back items from the exact same author/channel when a close peer exists
            if remaining[0].author_or_channel.as_deref() == Some(prev_auth) {
                remaining
                    .iter()
                    .position(|c| {
                        c.author_or_channel.as_deref() != Some(prev_auth)
                            && top_score.saturating_sub(c.score) <= 5
                    })
                    .unwrap_or(0)
            } else {
                0
            }
        } else {
            0
        };

        ordered.push(remaining.remove(pick_idx));
    }

    ordered
}

pub(crate) fn trusted_domain_bonus(url_str: &str) -> (u8, Option<&'static str>) {
    let host = extract_host(url_str);
    if downranked_domain_penalty(&host).0 > 0 {
        return (0, None);
    }

    let high_trust = [
        ("ocw.mit.edu", "Universidade (MIT OCW)"),
        ("cs50.harvard.edu", "Universidade (Harvard CS50)"),
        ("khanacademy.org", "Plataforma educacional (Khan Academy)"),
        ("freecodecamp.org", "Plataforma educacional (freeCodeCamp)"),
        ("roadmap.sh", "Trilha estruturada (roadmap.sh)"),
        ("developer.mozilla.org", "Documentação oficial (MDN)"),
        ("docs.python.org", "Documentação oficial Python"),
        ("doc.rust-lang.org", "Documentação oficial Rust"),
        ("postgresql.org", "Documentação oficial PostgreSQL"),
        ("react.dev", "Documentação oficial React"),
        ("typescriptlang.org", "Documentação oficial TypeScript"),
        ("refactoring.guru", "Guia prático (Refactoring Guru)"),
        ("exercism.org", "Prática guiada (Exercism)"),
        ("realpython.com", "Guia técnico (Real Python)"),
        ("brilliant.org", "Plataforma interativa (Brilliant)"),
        ("geeksforgeeks.org", "Referência de programação (GeeksforGeeks)"),
        ("cp-algorithms.com", "Algoritmos e matemática (CP-Algorithms)"),
        ("openstax.org", "Livro aberto (OpenStax)"),
        ("openlibrary.org", "Acervo aberto (Open Library)"),
        ("archive.org", "Acervo aberto (Internet Archive)"),
        ("cursoemvideo.com", "Curso em Vídeo"),
        ("teachyourselfcs.com", "Currículo aberto (Teach Yourself CS)"),
        ("fullstackopen.com", "Curso aberto (Full Stack Open)"),
        ("theodinproject.com", "Curso aberto (The Odin Project)"),
        ("cses.fi", "Problemas clássicos (CSES)"),
        ("ime.usp.br", "Instituição acadêmica (IME-USP)"),
        ("icmc.usp.br", "Instituição acadêmica (ICMC-USP)"),
        ("obmep.org.br", "Acervo educacional (OBMEP)"),
        ("impa.br", "Instituição acadêmica (IMPA)"),
        ("mit.edu", "Universidade (MIT)"),
        ("stanford.edu", "Universidade (Stanford)"),
        ("harvard.edu", "Universidade (Harvard)"),
        ("berkeley.edu", "Universidade (UC Berkeley)"),
    ];
    for (dom, label) in high_trust {
        if host_matches(&host, dom) {
            return (34, Some(label));
        }
    }
    if host_matches(&host, "arxiv.org") {
        return (24, Some("Preprint acadêmico (arXiv)"));
    }
    if host_matches(&host, "openalex.org") {
        return (24, Some("Base científica (OpenAlex)"));
    }
    if host.ends_with(".edu")
        || host.ends_with(".edu.br")
        || host.ends_with(".ac.uk")
        || host.starts_with("docs.")
    {
        return (30, Some("Domínio acadêmico ou documentação oficial"));
    }
    let quality_community = [
        ("github.com", "Repositório aberto (GitHub)"),
        ("raw.githubusercontent.com", "Repositório aberto (GitHub)"),
        ("youtube.com", "YouTube"),
        ("youtu.be", "YouTube"),
        ("dev.to", "Artigo técnico (dev.to)"),
        ("ycombinator.com", "Curadoria técnica (Hacker News)"),
        ("alura.com.br", "Artigo técnico (Alura)"),
        ("rocketseat.com.br", "Artigo técnico (Rocketseat)"),
        ("tabnews.com.br", "Comunidade técnica (TabNews)"),
        ("balta.io", "Artigo técnico (Balta.io)"),
        ("hub.asimov.academy", "Artigo técnico (Asimov Academy)"),
        ("baeldung.com", "Guia técnico (Baeldung)"),
        ("digitalocean.com", "Tutorial técnico (DigitalOcean)"),
        ("jeremykun.com", "Blog de matemática e computação"),
        ("yurichev.com", "Livro aberto de programação"),
        ("betterexplained.com", "Guia visual de matemática (BetterExplained)"),
        ("3blue1brown.com", "Guia visual de matemática (3Blue1Brown)"),
    ];
    for (dom, label) in quality_community {
        if host_matches(&host, dom) {
            return (24, Some(label));
        }
    }
    (10, None)
}

fn clickbait_penalty(title: &str, format: MaterialFormat) -> (u8, Option<&'static str>) {
    let exclamations = title.chars().filter(|&c| c == '!').count();
    let alpha: Vec<char> = title.chars().filter(|c| c.is_alphabetic()).collect();
    let upper_ratio = if alpha.is_empty() {
        0.0
    } else {
        alpha.iter().filter(|c| c.is_uppercase()).count() as f32 / alpha.len() as f32
    };
    let lower = fold_accents(title);
    let hype_words = [
        "insane",
        "shocking",
        "you won't believe",
        "voce nao vai acreditar",
        "segredo revelado",
        "secrets",
        "fique rico",
        "click here",
    ];
    let opinion_vlog_words = [
        "precisa saber",
        "preciso saber",
        "do you need",
        "you don't need",
        "vale a pena",
        "tier list",
        "quanto ganha",
        "reacting to",
    ];
    let hype_hits = hype_words.iter().filter(|w| lower.contains(*w)).count();
    let vlog_hits = opinion_vlog_words.iter().filter(|w| lower.contains(*w)).count();

    let mut penalty: u8 = 0;
    let mut reason: Option<&'static str> = None;
    if exclamations >= 2 {
        penalty = penalty.saturating_add(20);
        reason = Some("Título apresenta sinais de clickbait ou sensacionalismo");
    }
    if upper_ratio > 0.55 && alpha.len() > 10 && format != MaterialFormat::Pdf {
        penalty = penalty.saturating_add(20);
        reason = Some("Título apresenta sinais de clickbait ou sensacionalismo");
    }
    if hype_hits > 0 {
        penalty = penalty.saturating_add((hype_hits as u8).saturating_mul(18));
        reason = Some("Título apresenta sinais de clickbait ou sensacionalismo");
    }
    if vlog_hits > 0 {
        penalty = penalty.saturating_add(24);
        reason.get_or_insert("Título sugere opinião/vlog em vez de aula ou guia prático");
    }
    (penalty.min(55), if penalty >= 20 { reason } else { None })
}

fn score_density(candidate: &RawCandidate, content: &InspectedContent) -> (u8, Vec<String>, Vec<String>) {
    let words = content.body_text.split_whitespace().count();
    let mut score: i32 = match words {
        0..=45 => 18,
        46..=140 => 44,
        141..=350 => 64,
        351..=1200 => 78,
        _ => 85,
    };

    let mut positives = Vec::new();
    let mut warnings = Vec::new();

    if words < 70 && candidate.format != MaterialFormat::Course {
        warnings.push("Conteúdo extraído curto — avaliado pelos tópicos e metadados".into());
    }
    if content.headings.len() >= 3 {
        score += 12;
        positives.push(format!("Bem estruturado ({} seções/capítulos)", content.headings.len()));
    } else if !content.headings.is_empty() {
        score += 6;
    }
    if content.code_blocks >= 2 {
        score += 10;
        positives.push(format!("Contém {} blocos de código/exemplos", content.code_blocks));
    }
    if candidate.format == MaterialFormat::Video && content.has_transcript {
        score += 10;
        positives.push("Transcrição completa inspecionada".into());
    }
    if candidate.format == MaterialFormat::Course {
        score += 8;
        positives.push("Curso ou trilha completa".into());
    }

    let (cb_penalty, clickbait_warn) = clickbait_penalty(&candidate.title, candidate.format);
    score -= cb_penalty as i32;
    if let Some(msg) = clickbait_warn {
        warnings.push(msg.into());
    }

    (score.clamp(0, 100) as u8, positives, warnings)
}

fn score_trust(candidate: &RawCandidate, research_intent: bool) -> (u8, Vec<String>, Vec<String>) {
    let mut score: i32 = 35;
    let mut positives = Vec::new();
    let mut warnings = Vec::new();
    let host = extract_host(&candidate.url);

    let (penalty, penalty_warn) = downranked_domain_penalty(&host);
    if penalty > 0 {
        score = 5;
        if let Some(w) = penalty_warn {
            warnings.push(w.into());
        }
    } else {
        let (mut domain_pts, domain_label) = trusted_domain_bonus(&candidate.url);
        if is_preprint_domain(&host) {
            domain_pts = if research_intent { 34 } else { 14 };
        }
        score += domain_pts as i32;
        if let Some(lbl) = domain_label {
            if !matches!(lbl, "YouTube") {
                positives.push(lbl.to_string());
            }
        }

        if candidate
            .author_or_channel
            .as_deref()
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false)
        {
            score += 8;
        }

        if let Some(eng) = candidate.engagement_signal {
            if eng >= 500 {
                score += 18;
                positives.push("Alto sinal de relevância na comunidade".into());
            } else if eng >= 50 {
                score += 10;
            }
        }
    }

    let current_year = chrono::Utc::now().year();
    if let Some(year) = candidate.published_year {
        let age = (current_year - year).max(0);
        if age <= 2 {
            score += 14;
            positives.push(format!("Atualizado ({})", year));
        } else if age <= 5 {
            score += 6;
        } else if is_evergreen_book_domain(&host) {
            // Classic textbooks remain relevant across decades
            score += 2;
        } else {
            score -= 8;
            warnings.push(format!("Material publicado em {} — verifique se ainda está atual", year));
        }
    }

    (score.clamp(0, 100) as u8, positives, warnings)
}

fn score_study_fit(
    candidate: &RawCandidate,
    content: &InspectedContent,
    language_filter: LanguageFilter,
    level: DifficultyLevel,
    research_intent: bool,
) -> (u8, bool, Vec<String>) {
    let lang = if !content.detected_language.is_empty() {
        content.detected_language.as_str()
    } else {
        candidate.language_hint.as_deref().unwrap_or("EN")
    };

    let lang_matches = match language_filter {
        LanguageFilter::Both => true,
        LanguageFilter::Pt => lang.eq_ignore_ascii_case("PT"),
        LanguageFilter::En => lang.eq_ignore_ascii_case("EN"),
    };

    let mut score: i32 = if lang_matches { 55 } else { 10 };
    let mut warnings = Vec::new();
    if !lang_matches {
        warnings.push(format!("Idioma detectado ({}) difere do filtro selecionado", lang));
    }

    if candidate.is_free {
        score += 20;
    } else {
        warnings.push("Acesso parcial ou pago — verifique disponibilidade antes de começar".into());
    }

    let host = extract_host(&candidate.url);
    if downranked_domain_penalty(&host).0 > 0 {
        score -= 28;
    }
    if !research_intent && is_preprint_domain(&host) {
        score -= 24;
        warnings.push("Preprint acadêmico avançado — priorizando cursos e guias práticos".into());
    }

    if candidate.format == MaterialFormat::Video {
        if let Some(mins) = content.estimated_minutes.or(candidate.duration_minutes) {
            if mins >= 15 {
                score += 14;
            } else if mins >= 6 {
                score += 10;
            } else {
                score -= 10;
                warnings.push("Vídeo curto (< 6 min) — pode ser superficial".into());
            }
        } else {
            score += 4;
        }
    } else if candidate.format == MaterialFormat::Course {
        score += 14;
    } else if let Some(mins) = content.estimated_minutes.or(candidate.duration_minutes) {
        if (4..=120).contains(&mins) {
            score += 12;
        } else if mins > 120 {
            score += 8;
        }
    } else {
        score += 6;
    }

    if level != DifficultyLevel::Any {
        let combined = fold_accents(&format!("{} {}", candidate.title, content.body_text));
        let matches_level = match level {
            DifficultyLevel::Beginner => {
                combined.contains("beginner")
                    || combined.contains("iniciante")
                    || combined.contains("basics")
                    || combined.contains("basico")
                    || combined.contains("fundamentos")
                    || combined.contains("introduction")
                    || combined.contains("introducao")
            }
            DifficultyLevel::Intermediate => {
                combined.contains("practical")
                    || combined.contains("pratica")
                    || combined.contains("architecture")
                    || combined.contains("production")
                    || combined.contains("benchmark")
            }
            DifficultyLevel::Advanced => {
                combined.contains("deep dive")
                    || combined.contains("advanced")
                    || combined.contains("avancado")
                    || combined.contains("internals")
                    || combined.contains("paper")
                    || combined.contains("theorem")
            }
            DifficultyLevel::Any => true,
        };
        if matches_level {
            score += 13;
        }
    } else {
        score += 8;
    }

    (score.clamp(0, 100) as u8, lang_matches, warnings)
}

fn format_estimated_label(candidate: &RawCandidate, content: &InspectedContent) -> String {
    if let Some(mins) = content.estimated_minutes.or(candidate.duration_minutes) {
        if mins >= 60 {
            let h = mins / 60;
            let m = mins % 60;
            if m == 0 {
                format!("{}h", h)
            } else {
                format!("{}h {:02}m", h, m)
            }
        } else {
            format!("{} min", mins.max(1))
        }
    } else if let Some(pages) = candidate.pages_estimate {
        format!("{} págs", pages)
    } else {
        let words = content.body_text.split_whitespace().count();
        let mins = (words / 200).max(1);
        format!("~{} min", mins)
    }
}

fn compute_coverage_score(
    title: &str,
    body_text: &str,
    headings: &[String],
    groups: &[Vec<String>],
) -> (u8, usize) {
    if groups.is_empty() {
        return (65, 0);
    }
    let combined_norm = fold_accents(&format!("{}\n{}\n{}", title, headings.join("\n"), body_text));
    let title_norm = fold_accents(title);

    let matched_groups = groups
        .iter()
        .filter(|g| g.iter().any(|v| contains_concept_word(&combined_norm, v)))
        .count();
    let title_hits = groups
        .iter()
        .filter(|g| g.iter().any(|v| contains_concept_word(&title_norm, v)))
        .count();

    if matched_groups == 0 {
        return (0, 0);
    }

    // Strict multi-concept relevance gate: matching <= 1 concept on a multi-concept query is off-topic
    if groups.len() >= 2 && (matched_groups <= 1 || matched_groups * 2 <= groups.len()) {
        let capped = ((matched_groups as f32 / groups.len() as f32) * 35.0)
            .round()
            .min(22.0) as u8;
        return (capped, matched_groups);
    }

    let ratio = matched_groups as f32 / groups.len() as f32;
    let title_ratio = title_hits as f32 / groups.len() as f32;
    let score = ((ratio * 74.0) + (title_ratio * 26.0))
        .round()
        .clamp(0.0, 100.0) as u8;
    (score, matched_groups)
}

fn clean_display_line(raw: &str, max_chars: usize) -> String {
    let mut cleaned = raw.trim().to_string();
    // Strip markdown links [label](url) -> label and image badges ![alt](url)
    if let Ok(re_img) = Regex::new(r"!\[[^\]]*\]\([^)]*\)") {
        cleaned = re_img.replace_all(&cleaned, "").into_owned();
    }
    if let Ok(re_link) = Regex::new(r"\[([^\]]+)\]\([^)]+\)") {
        cleaned = re_link.replace_all(&cleaned, "$1").into_owned();
    }
    if let Ok(re_wiki) = Regex::new(r"\[(?:editar|edit|citation needed|\d+)\]") {
        cleaned = re_wiki.replace_all(&cleaned, "").into_owned();
    }
    cleaned = cleaned
        .trim_start_matches(['#', '*', '-', '•', '>', ' '])
        .replace("**", "")
        .replace("__", "")
        .replace('`', "");
    let collapsed: String = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let count = collapsed.chars().count();
    if count <= max_chars {
        return collapsed;
    }
    let slice: String = collapsed.chars().take(max_chars.saturating_sub(3)).collect();
    if let Some(pos) = slice.rfind(' ') {
        if pos >= max_chars / 2 {
            return format!("{}...", slice[..pos].trim_end());
        }
    }
    format!("{}...", slice.trim_end())
}

fn is_useful_heading(h: &str) -> bool {
    let norm = fold_accents(h);
    let junk = [
        "references",
        "referencias",
        "see also",
        "ver tambem",
        "external links",
        "ligacoes externas",
        "table of contents",
        "contents",
        "navigation",
        "menu",
        "comments",
        "leave a reply",
        "related posts",
        "share this",
        "bibliography",
        "notes",
    ];
    let clean = clean_display_line(h, 90);
    clean.len() >= 3 && !junk.iter().any(|j| norm == *j || norm.starts_with(j))
}

fn build_crisp_delivers(
    matched: &[String],
    headings: &[String],
    snippet: &str,
    body_text: &str,
) -> Vec<String> {
    let mut delivers = Vec::new();
    let useful_headings: Vec<String> = headings
        .iter()
        .filter(|h| is_useful_heading(h))
        .map(|h| clean_display_line(h, 80))
        .filter(|h| !h.is_empty())
        .collect();

    if !matched.is_empty() {
        let preview: Vec<String> = matched.iter().take(4).cloned().collect();
        delivers.push(clean_display_line(
            &format!("Cobre: {}", preview.join(", ")),
            90,
        ));
    }

    if useful_headings.len() >= 3 {
        let mut short_topics = Vec::new();
        for h in &useful_headings {
            let short = clean_display_line(h, 28);
            if !short.is_empty() && !short_topics.contains(&short) {
                short_topics.push(short);
                if short_topics.len() >= 3 {
                    break;
                }
            }
        }
        let joined = short_topics.join(" · ");
        delivers.push(clean_display_line(&format!("Tópicos: {}", joined), 92));
    } else {
        for h in useful_headings.iter().take(2) {
            if delivers.len() >= 3 {
                break;
            }
            delivers.push(clean_display_line(&format!("Seção: {}", h), 90));
        }
    }

    if delivers.len() < 3 {
        let candidate_summary = if !snippet.trim().is_empty() {
            snippet.trim()
        } else {
            body_text
                .lines()
                .map(str::trim)
                .find(|l| l.len() >= 35)
                .unwrap_or("")
        };
        let clean_sum = clean_display_line(candidate_summary, 90);
        let prefix: String = clean_sum.chars().take(24).collect();
        if !clean_sum.is_empty()
            && !delivers.iter().any(|d| d.contains(&prefix))
        {
            delivers.push(clean_sum);
        }
    }

    delivers.truncate(3);
    delivers
}

fn clean_preview_text(body_text: &str) -> String {
    let mut lines: Vec<String> = Vec::new();
    for raw_line in body_text.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let cleaned = clean_display_line(trimmed, 400);
        if !cleaned.is_empty() {
            lines.push(cleaned);
        }
    }
    lines.join("\n").chars().take(4000).collect()
}

pub fn score_candidate(
    candidate: &RawCandidate,
    content: &InspectedContent,
    concepts: &[String],
    language: LanguageFilter,
    level: DifficultyLevel,
) -> ScoreOutcome {
    let groups: Vec<Vec<String>> = concepts.iter().map(|c| vec![c.clone()]).collect();
    score_candidate_grouped(candidate, content, &groups, language, level)
}

pub fn score_candidate_grouped(
    candidate: &RawCandidate,
    content: &InspectedContent,
    groups: &[Vec<String>],
    language: LanguageFilter,
    level: DifficultyLevel,
) -> ScoreOutcome {
    score_candidate_with_context(
        candidate,
        content,
        groups,
        language,
        level,
        &SearchScoringContext::default(),
    )
}

pub fn score_candidate_with_context(
    candidate: &RawCandidate,
    content: &InspectedContent,
    groups: &[Vec<String>],
    language: LanguageFilter,
    level: DifficultyLevel,
    ctx: &SearchScoringContext<'_>,
) -> ScoreOutcome {
    let research_intent = is_academic_research_intent(ctx.raw_query, ctx.requested_formats, level);

    // Anti-product / anti-tool educational gate
    let edu_verdict = classify_educational_fit(candidate, content);
    match edu_verdict {
        EducationalVerdict::ProductTool(reason) | EducationalVerdict::CommercialPage(reason) => {
            return ScoreOutcome::Discarded(DiscardedMaterial {
                url: candidate.url.clone(),
                title: candidate.title.clone(),
                format: candidate.format,
                source_label: candidate.source_label.clone(),
                score: 28,
                reason: reason.to_string(),
            });
        }
        _ => {}
    }

    let combined_for_match = format!("{}\n{}\n{}", candidate.title, content.headings.join("\n"), content.body_text);
    let (matched, missing, excerpts) = find_evidence_excerpts_grouped(&combined_for_match, groups, 4);
    let (coverage_score, matched_groups) =
        compute_coverage_score(&candidate.title, &content.body_text, &content.headings, groups);

    let (density_score, mut why_passed, mut warnings) = score_density(candidate, content);
    let (trust_score, trust_pos, trust_warn) = score_trust(candidate, research_intent);
    let (fit_score, lang_matches, fit_warn) =
        score_study_fit(candidate, content, language, level, research_intent);

    why_passed.extend(trust_pos);
    warnings.extend(content.extraction_warnings.clone());
    warnings.extend(trust_warn);
    warnings.extend(fit_warn);

    if !missing.is_empty() && !groups.is_empty() {
        let missing_preview: Vec<String> = missing.iter().take(4).cloned().collect();
        warnings.push(format!("Não menciona diretamente: {}", missing_preview.join(", ")));
    }

    let mut total: u8 = ((coverage_score as f32 * 0.42)
        + (density_score as f32 * 0.23)
        + (trust_score as f32 * 0.20)
        + (fit_score as f32 * 0.15))
        .round()
        .clamp(0.0, 100.0) as u8;

    if edu_verdict == EducationalVerdict::StrongStudy {
        total = total.saturating_add(3).min(98);
    }

    // Calibrate GitHub guide repos so stars alone don't beat full structured courses (92-96)
    let host_for_cap = extract_host(&candidate.url);
    if (host_matches(&host_for_cap, "github.com")
        || host_matches(&host_for_cap, "raw.githubusercontent.com"))
        && candidate.format == MaterialFormat::Guide
    {
        total = total.min(90);
    }

    let multi_concept_fail =
        groups.len() >= 2 && (matched_groups <= 1 || matched_groups * 2 <= groups.len());
    if multi_concept_fail {
        total = total.min(38);
    }

    let detected_lang = if !content.detected_language.is_empty() {
        content.detected_language.clone()
    } else {
        candidate
            .language_hint
            .clone()
            .unwrap_or_else(|| detect_language(&content.body_text))
    };

    if !lang_matches {
        return ScoreOutcome::Discarded(DiscardedMaterial {
            url: candidate.url.clone(),
            title: candidate.title.clone(),
            format: candidate.format,
            source_label: candidate.source_label.clone(),
            score: total,
            reason: format!("Idioma {} fora do filtro selecionado", detected_lang),
        });
    }

    if total < DISCARD_THRESHOLD {
        let reason = if multi_concept_fail {
            let missing_preview: Vec<String> = missing.iter().take(3).cloned().collect();
            format!(
                "Aborda apenas {} de {} conceitos pedidos (faltou: {})",
                matched_groups,
                groups.len(),
                missing_preview.join(", ")
            )
        } else if coverage_score < 25 && !groups.is_empty() {
            "Não aborda os conceitos pedidos no corpo do material".to_string()
        } else if density_score < 35 {
            "Conteúdo muito raso ou com sinais de clickbait".to_string()
        } else {
            "Pontuação abaixo do crivo mínimo de qualidade".to_string()
        };
        return ScoreOutcome::Discarded(DiscardedMaterial {
            url: candidate.url.clone(),
            title: candidate.title.clone(),
            format: candidate.format,
            source_label: candidate.source_label.clone(),
            score: total,
            reason,
        });
    }

    let delivers = build_crisp_delivers(&matched, &content.headings, &candidate.snippet, &content.body_text);

    if why_passed.is_empty() {
        why_passed.push("Conteúdo inspecionado e alinhado ao objetivo".into());
    }

    let preview = clean_preview_text(&content.body_text);

    ScoreOutcome::Approved(MaterialCard {
        id: Uuid::new_v4().to_string(),
        url: candidate.url.clone(),
        title: candidate.title.clone(),
        format: candidate.format,
        language: detected_lang,
        source_label: candidate.source_label.clone(),
        author_or_channel: candidate.author_or_channel.clone(),
        published_year: candidate.published_year,
        estimated_label: format_estimated_label(candidate, content),
        is_free: candidate.is_free,
        score: total,
        breakdown: ScoreBreakdown {
            coverage: Some(coverage_score),
            density: density_score,
            trust: trust_score,
            study_fit: fit_score,
            queryless_mode: false,
        },
        delivers,
        warnings,
        why_passed,
        excerpts,
        extracted_text_preview: preview,
    })
}

pub fn score_direct_url(
    candidate: &RawCandidate,
    content: &InspectedContent,
    must_have: Option<&str>,
    language: LanguageFilter,
    level: DifficultyLevel,
) -> MaterialCard {
    if let Some(mh) = must_have.filter(|s| !s.trim().is_empty()) {
        let concepts = extract_concepts(mh, None);
        let groups: Vec<Vec<String>> = concepts.iter().map(|c| vec![c.clone()]).collect();
        match score_candidate_grouped(candidate, content, &groups, language, level) {
            ScoreOutcome::Approved(card) => return card,
            ScoreOutcome::Discarded(d) => {
                let (coverage_score, _) = compute_coverage_score(
                    &candidate.title,
                    &content.body_text,
                    &content.headings,
                    &groups,
                );
                let (density_score, mut why_passed, mut warnings) =
                    score_density(candidate, content);
                let (trust_score, trust_pos, trust_warn) = score_trust(candidate, true);
                let (fit_score, _, fit_warn) =
                    score_study_fit(candidate, content, language, level, true);
                why_passed.extend(trust_pos);
                warnings.push(format!("Abaixo do crivo: {}", d.reason));
                warnings.extend(content.extraction_warnings.clone());
                warnings.extend(trust_warn);
                warnings.extend(fit_warn);

                let (matched, _, excerpts) =
                    find_evidence_excerpts_grouped(&content.body_text, &groups, 4);
                let delivers = build_crisp_delivers(
                    &matched,
                    &content.headings,
                    &candidate.snippet,
                    &content.body_text,
                );

                return MaterialCard {
                    id: Uuid::new_v4().to_string(),
                    url: candidate.url.clone(),
                    title: candidate.title.clone(),
                    format: candidate.format,
                    language: if !content.detected_language.is_empty() {
                        content.detected_language.clone()
                    } else {
                        detect_language(&content.body_text)
                    },
                    source_label: candidate.source_label.clone(),
                    author_or_channel: candidate.author_or_channel.clone(),
                    published_year: candidate.published_year,
                    estimated_label: format_estimated_label(candidate, content),
                    is_free: candidate.is_free,
                    score: d.score,
                    breakdown: ScoreBreakdown {
                        coverage: Some(coverage_score),
                        density: density_score,
                        trust: trust_score,
                        study_fit: fit_score,
                        queryless_mode: false,
                    },
                    delivers,
                    warnings,
                    why_passed,
                    excerpts,
                    extracted_text_preview: clean_preview_text(&content.body_text),
                };
            }
        }
    }

    // Query-less direct URL mode: 45% Density / 35% Trust / 20% Study Fit
    let (density_score, mut why_passed, mut warnings) = score_density(candidate, content);
    let (trust_score, trust_pos, trust_warn) = score_trust(candidate, true);
    let (fit_score, _, fit_warn) = score_study_fit(candidate, content, language, level, true);

    why_passed.extend(trust_pos);
    warnings.extend(content.extraction_warnings.clone());
    warnings.extend(trust_warn);
    warnings.extend(fit_warn);

    let total: u8 = ((density_score as f32 * 0.45)
        + (trust_score as f32 * 0.35)
        + (fit_score as f32 * 0.20))
        .round()
        .clamp(0.0, 100.0) as u8;

    let mut delivers: Vec<String> = content
        .headings
        .iter()
        .filter(|h| is_useful_heading(h))
        .take(3)
        .map(|h| clean_display_line(&format!("Tópico extraído: {}", h), 90))
        .collect();
    if delivers.is_empty() && !content.body_text.trim().is_empty() {
        delivers.push(clean_display_line(&content.body_text, 90));
    }

    if why_passed.is_empty() {
        why_passed.push("Inspeção direta sem tema específico (pesos 45/35/20)".into());
    }

    MaterialCard {
        id: Uuid::new_v4().to_string(),
        url: candidate.url.clone(),
        title: candidate.title.clone(),
        format: candidate.format,
        language: if !content.detected_language.is_empty() {
            content.detected_language.clone()
        } else {
            detect_language(&content.body_text)
        },
        source_label: candidate.source_label.clone(),
        author_or_channel: candidate.author_or_channel.clone(),
        published_year: candidate.published_year,
        estimated_label: format_estimated_label(candidate, content),
        is_free: candidate.is_free,
        score: total,
        breakdown: ScoreBreakdown {
            coverage: None,
            density: density_score,
            trust: trust_score,
            study_fit: fit_score,
            queryless_mode: true,
        },
        delivers,
        warnings,
        why_passed,
        excerpts: vec![],
        extracted_text_preview: clean_preview_text(&content.body_text),
    }
}

pub fn score_batch_url(
    candidate: &RawCandidate,
    content: &InspectedContent,
    must_have: Option<&str>,
    language: LanguageFilter,
    level: DifficultyLevel,
    min_score: u8,
) -> ScoreOutcome {
    let cutoff = min_score.min(100);

    let below_cutoff = |card: MaterialCard| -> ScoreOutcome {
        let mut reason = format!("Nota {}/100 abaixo do corte mínimo ({})", card.score, cutoff);
        if let Some(first_warn) = card.warnings.first() {
            reason.push_str(&format!(" — {}", first_warn));
        }
        ScoreOutcome::Discarded(DiscardedMaterial {
            url: card.url,
            title: card.title,
            format: card.format,
            source_label: card.source_label,
            score: card.score,
            reason,
        })
    };

    if let Some(mh) = must_have.map(str::trim).filter(|s| !s.is_empty()) {
        let groups = crate::text::build_concept_groups(mh, None, None);
        if !groups.is_empty() {
            return match score_candidate_grouped(candidate, content, &groups, language, level) {
                ScoreOutcome::Discarded(d) => ScoreOutcome::Discarded(d),
                ScoreOutcome::Approved(card) => {
                    if card.score < cutoff {
                        below_cutoff(card)
                    } else {
                        ScoreOutcome::Approved(card)
                    }
                }
            };
        }
    }

    let card = score_direct_url(candidate, content, None, language, level);
    let (_, lang_matches, _) = score_study_fit(candidate, content, language, level, true);
    if !lang_matches {
        return ScoreOutcome::Discarded(DiscardedMaterial {
            url: card.url,
            title: card.title,
            format: card.format,
            source_label: card.source_label,
            score: card.score,
            reason: format!("Idioma {} fora do filtro selecionado", card.language),
        });
    }

    if card.score < cutoff {
        return below_cutoff(card);
    }

    ScoreOutcome::Approved(card)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{
        DifficultyLevel, InspectedContent, LanguageFilter, MaterialFormat, RawCandidate,
    };

    fn make_candidate(title: &str, url: &str) -> RawCandidate {
        RawCandidate {
            url: url.into(),
            title: title.into(),
            source_id: "web".into(),
            source_label: "MDN / Docs".into(),
            format: MaterialFormat::Guide,
            author_or_channel: Some("Docs".into()),
            published_year: Some(2026),
            language_hint: Some("EN".into()),
            snippet: "Guide".into(),
            duration_minutes: Some(15),
            pages_estimate: None,
            engagement_signal: Some(250),
            is_free: true,
            extra_url: None,
        }
    }

    #[test]
    fn test_scoring_rewards_body_coverage_and_penalizes_thin_clickbait() {
        let concepts = vec!["vector".into(), "database".into(), "embeddings".into()];

        let good_candidate = make_candidate(
            "Practical Guide to Vector Databases and Embeddings",
            "https://docs.python.org/vector-database-guide",
        );
        let good_content = InspectedContent {
            body_text: "A vector database stores high-dimensional embeddings and lets you run fast approximate nearest neighbor search. In this practical tutorial we build a vector index from scratch, compare HNSW vs IVF, evaluate recall, and test embeddings in production workloads. ".repeat(12),
            headings: vec![
                "What is a Vector Database".into(),
                "How Embeddings Work".into(),
                "HNSW Index Example".into(),
                "Benchmarks".into(),
            ],
            code_blocks: 4,
            has_transcript: false,
            detected_language: "EN".into(),
            estimated_minutes: Some(14),
            extraction_warnings: vec![],
        };

        let outcome = score_candidate(
            &good_candidate,
            &good_content,
            &concepts,
            LanguageFilter::Both,
            DifficultyLevel::Intermediate,
        );
        match outcome {
            ScoreOutcome::Approved(card) => {
                assert!(card.score >= 75, "expected >= 75, got {}", card.score);
                assert!(!card.excerpts.is_empty());
            }
            ScoreOutcome::Discarded(d) => panic!("expected Approved, got Discarded: {}", d.reason),
        }

        let bad_candidate = make_candidate(
            "INSANE!!! 10 SHOCKING SECRETS YOU WON'T BELIEVE!!!",
            "https://spam-blog.example/clickbait",
        );
        let bad_content = InspectedContent {
            body_text: "Click here to buy our course now! Amazing secrets revealed today only!".into(),
            headings: vec![],
            code_blocks: 0,
            has_transcript: false,
            detected_language: "EN".into(),
            estimated_minutes: Some(1),
            extraction_warnings: vec![],
        };

        let bad_outcome = score_candidate(
            &bad_candidate,
            &bad_content,
            &concepts,
            LanguageFilter::Both,
            DifficultyLevel::Any,
        );
        match bad_outcome {
            ScoreOutcome::Discarded(d) => {
                assert!(d.score < 45, "expected < 45, got {}", d.score);
                assert!(!d.reason.is_empty());
            }
            ScoreOutcome::Approved(c) => panic!("expected Discarded, got Approved ({})", c.score),
        }
    }

    #[test]
    fn test_direct_url_without_query_uses_queryless_weights_and_headings() {
        let candidate = make_candidate(
            "PostgreSQL Indexing Deep Dive",
            "https://www.postgresql.org/docs/current/indexes.html",
        );
        let content = InspectedContent {
            body_text: "Indexes are a common way to enhance database performance. An index allows the database server to find and retrieve specific rows much faster than it could do without an index. ".repeat(15),
            headings: vec![
                "Introduction to Indexes".into(),
                "Index Types (B-Tree, Hash, GIN)".into(),
                "Multicolumn Indexes".into(),
            ],
            code_blocks: 3,
            has_transcript: false,
            detected_language: "EN".into(),
            estimated_minutes: Some(12),
            extraction_warnings: vec![],
        };

        let card = score_direct_url(
            &candidate,
            &content,
            None,
            LanguageFilter::Both,
            DifficultyLevel::Any,
        );
        assert!(card.breakdown.queryless_mode);
        assert_eq!(card.breakdown.coverage, None);
        assert!(card
            .delivers
            .iter()
            .any(|d| d.contains("Index Types")));
    }

    #[test]
    fn test_bilingual_groups_do_not_penalize_english_article_and_host_trust_is_exact() {
        let candidate = make_candidate(
            "Vector Databases in Production",
            "https://docs.python.org/vector-db",
        );
        let content = InspectedContent {
            body_text: "A vector database indexes dense embeddings for semantic retrieval with HNSW. ".repeat(14),
            headings: vec!["Vector Database Basics".into(), "HNSW".into(), "Benchmarks".into()],
            code_blocks: 3,
            has_transcript: false,
            detected_language: "EN".into(),
            estimated_minutes: Some(12),
            extraction_warnings: vec![],
        };
        let groups = vec![
            vec!["banco".to_string(), "database".to_string()],
            vec!["vetorial".to_string(), "vector".to_string()],
        ];

        match score_candidate_grouped(
            &candidate,
            &content,
            &groups,
            LanguageFilter::Both,
            DifficultyLevel::Any,
        ) {
            ScoreOutcome::Approved(card) => {
                assert_eq!(card.breakdown.coverage, Some(100));
                assert!(
                    !card.warnings.iter().any(|w| w.contains("Não menciona")),
                    "unexpected missing warning: {:?}",
                    card.warnings
                );
            }
            ScoreOutcome::Discarded(d) => panic!("should approve: {}", d.reason),
        }

        assert_eq!(trusted_domain_bonus("https://evil-github.com/repo").0, 10);
    }

    #[test]
    fn test_direct_url_with_must_have_preserves_coverage_when_low_score() {
        let candidate = make_candidate(
            "INSANE!!! SHORT NOTE!!!",
            "https://unknown.example/note",
        );
        let content = InspectedContent {
            body_text: "Quick note mentioning vector embeddings only.".into(),
            headings: vec![],
            code_blocks: 0,
            has_transcript: false,
            detected_language: "EN".into(),
            estimated_minutes: Some(1),
            extraction_warnings: vec![],
        };
        let card = score_direct_url(
            &candidate,
            &content,
            Some("vector"),
            LanguageFilter::Both,
            DifficultyLevel::Any,
        );
        assert!(
            card.breakdown.coverage.unwrap_or(0) > 0,
            "expected non-zero real coverage, got {:?}",
            card.breakdown.coverage
        );
    }

    #[test]
    fn test_strict_multi_concept_gate_discards_single_concept_off_topic_material() {
        let groups = vec![
            vec!["matematica".into(), "mathematics".into(), "math".into()],
            vec!["programacao".into(), "programming".into(), "programmers".into()],
        ];

        // Generic programming tutorial with ZERO mention of math
        let generic_prog = make_candidate(
            "Complete Rust Programming Guide for Beginners",
            "https://doc.rust-lang.org/book/ch01.html",
        );
        let generic_content = InspectedContent {
            body_text: "Learn Rust programming variables, loops, ownership, structs and functions with practical code examples. ".repeat(15),
            headings: vec!["Variables".into(), "Ownership".into(), "Structs".into()],
            code_blocks: 5,
            has_transcript: false,
            detected_language: "EN".into(),
            estimated_minutes: Some(25),
            extraction_warnings: vec![],
        };
        match score_candidate_grouped(
            &generic_prog,
            &generic_content,
            &groups,
            LanguageFilter::Both,
            DifficultyLevel::Any,
        ) {
            ScoreOutcome::Discarded(d) => {
                assert!(d.score < DISCARD_THRESHOLD);
                assert!(d.reason.contains("1 de 2"));
            }
            ScoreOutcome::Approved(c) => {
                panic!("off-topic programming-only doc should be discarded, got score {}", c.score)
            }
        }

        // Real Math for Programmers course matching BOTH concepts
        let real_course = make_candidate(
            "Mathematics for Programmers — FreeCodeCamp Full Course",
            "https://www.freecodecamp.org/news/maths-for-programmers/",
        );
        let real_content = InspectedContent {
            body_text: "This course teaches discrete math, binary logic, linear algebra and probability specifically for programmers and software developers. ".repeat(14),
            headings: vec![
                "## **Discrete Math & Logic**".into(),
                "Linear Algebra [for Games](https://example.com)".into(),
                "Probability and Big-O".into(),
            ],
            code_blocks: 2,
            has_transcript: false,
            detected_language: "EN".into(),
            estimated_minutes: Some(45),
            extraction_warnings: vec![],
        };
        match score_candidate_grouped(
            &real_course,
            &real_content,
            &groups,
            LanguageFilter::Both,
            DifficultyLevel::Any,
        ) {
            ScoreOutcome::Approved(card) => {
                assert!(card.score >= 80, "expected >= 80, got {}", card.score);
                assert!(card.delivers.len() <= 3);
                for line in &card.delivers {
                    assert!(line.chars().count() <= 95, "line too long: {}", line);
                    assert!(!line.contains("##"));
                    assert!(!line.contains("**"));
                    assert!(!line.contains("https://"));
                }
            }
            ScoreOutcome::Discarded(d) => panic!("real course should approve: {}", d.reason),
        }
    }

    #[test]
    fn test_wikipedia_is_downranked_and_loses_to_educational_sources() {
        assert_eq!(trusted_domain_bonus("https://pt.wikipedia.org/wiki/Matem%C3%A1tica").0, 0);
        assert_eq!(trusted_domain_bonus("https://ocw.mit.edu/courses/6-042j/").0, 34);

        let groups = vec![
            vec!["matematica".into(), "mathematics".into(), "math".into()],
            vec!["programacao".into(), "programming".into(), "computer science".into()],
        ];

        let mut wiki = make_candidate("Matemática e programação", "https://pt.wikipedia.org/wiki/Matematica");
        wiki.engagement_signal = Some(300);
        let wiki_content = InspectedContent {
            body_text: "A matemática é a ciência do raciocínio lógico e abstrato usada na programação. ".repeat(15),
            headings: vec!["História [editar]".into(), "Referências".into()],
            code_blocks: 0,
            has_transcript: false,
            detected_language: "PT".into(),
            estimated_minutes: Some(15),
            extraction_warnings: vec![],
        };

        let mit = make_candidate(
            "Mathematics for Computer Science",
            "https://ocw.mit.edu/courses/6-042j/",
        );
        let mit_content = InspectedContent {
            body_text: "MIT OpenCourseWare course covering proofs, discrete mathematics, graphs and probability for computer science. ".repeat(14),
            headings: vec!["Proofs".into(), "Graph Theory".into(), "Probability".into()],
            code_blocks: 1,
            has_transcript: false,
            detected_language: "EN".into(),
            estimated_minutes: Some(60),
            extraction_warnings: vec![],
        };

        let wiki_score = match score_candidate_grouped(&wiki, &wiki_content, &groups, LanguageFilter::Both, DifficultyLevel::Any) {
            ScoreOutcome::Approved(c) => c.score,
            ScoreOutcome::Discarded(d) => d.score,
        };
        let mit_score = match score_candidate_grouped(&mit, &mit_content, &groups, LanguageFilter::Both, DifficultyLevel::Any) {
            ScoreOutcome::Approved(c) => c.score,
            ScoreOutcome::Discarded(d) => panic!("MIT should pass: {}", d.reason),
        };
        assert!(mit_score > wiki_score + 15, "MIT ({}) should beat Wikipedia ({}) decisively", mit_score, wiki_score);
    }

    #[test]
    fn test_arxiv_is_downranked_for_practical_query_and_boosted_for_pdf_or_research() {
        let groups = vec![
            vec!["matematica".into(), "mathematics".into()],
            vec!["programacao".into(), "programming".into()],
        ];
        let arxiv = make_candidate(
            "Algebraic Geometry in Mathematical Programming",
            "https://arxiv.org/abs/2401.00001",
        );
        let content = InspectedContent {
            body_text: "This paper studies algebraic mathematics for programming optimization problems. ".repeat(12),
            headings: vec!["1. Introduction".into(), "2. Theorems".into()],
            code_blocks: 0,
            has_transcript: false,
            detected_language: "EN".into(),
            estimated_minutes: Some(25),
            extraction_warnings: vec![],
        };

        let practical_score = match score_candidate_with_context(
            &arxiv,
            &content,
            &groups,
            LanguageFilter::Both,
            DifficultyLevel::Beginner,
            &SearchScoringContext {
                raw_query: "matematica para programacao",
                requested_formats: &[],
            },
        ) {
            ScoreOutcome::Approved(c) => c.score,
            ScoreOutcome::Discarded(d) => d.score,
        };

        let pdf_score = match score_candidate_with_context(
            &arxiv,
            &content,
            &groups,
            LanguageFilter::Both,
            DifficultyLevel::Any,
            &SearchScoringContext {
                raw_query: "matematica para programacao",
                requested_formats: &[MaterialFormat::Pdf],
            },
        ) {
            ScoreOutcome::Approved(c) => c.score,
            ScoreOutcome::Discarded(d) => d.score,
        };

        assert!(pdf_score > practical_score, "PDF/research mode ({}) should score arXiv higher than practical beginner mode ({})", pdf_score, practical_score);
    }

    #[test]
    fn test_anti_product_classifier_discards_software_tools_and_keeps_courses() {
        let groups = vec![vec!["python".to_string()]];

        let codon = RawCandidate {
            url: "https://github.com/exaloop/codon".into(),
            title: "exaloop/codon — A high-performance, zero-overhead, extensible Python compiler".into(),
            source_id: "web".into(),
            source_label: "GitHub".into(),
            format: MaterialFormat::Guide,
            author_or_channel: Some("exaloop".into()),
            published_year: Some(2026),
            language_hint: Some("EN".into()),
            snippet: "A high-performance, zero-overhead, extensible Python compiler".into(),
            duration_minutes: Some(5),
            pages_estimate: None,
            engagement_signal: Some(15000),
            is_free: true,
            extra_url: None,
        };
        let codon_content = InspectedContent {
            body_text: "Codon is a high-performance Python compiler. Install via brew or curl. Benchmarks show 100x speedup. CLI usage and SDK integration. ".repeat(10),
            headings: vec!["What is Codon?".into(), "Installation".into(), "Benchmarks".into(), "Non-goals".into()],
            code_blocks: 4,
            has_transcript: false,
            detected_language: "EN".into(),
            estimated_minutes: Some(5),
            extraction_warnings: vec![],
        };

        match score_candidate_grouped(
            &codon,
            &codon_content,
            &groups,
            LanguageFilter::En,
            DifficultyLevel::Beginner,
        ) {
            ScoreOutcome::Discarded(d) => {
                assert!(
                    d.reason.to_lowercase().contains("ferramenta")
                        || d.reason.to_lowercase().contains("produto"),
                    "unexpected discard reason: {}",
                    d.reason
                );
            }
            ScoreOutcome::Approved(c) => {
                panic!("software compiler repo should be discarded, got Approved ({})", c.score)
            }
        }

        let edu_repo = RawCandidate {
            url: "https://github.com/Asabeneh/30-Days-Of-Python".into(),
            title: "Asabeneh/30-Days-Of-Python — 30 days of Python programming challenge step-by-step guide".into(),
            source_id: "web".into(),
            source_label: "GitHub".into(),
            format: MaterialFormat::Course,
            author_or_channel: Some("Asabeneh".into()),
            published_year: Some(2026),
            language_hint: Some("EN".into()),
            snippet: "30 days of Python programming challenge is a step-by-step guide to learn Python for beginners.".into(),
            duration_minutes: Some(120),
            pages_estimate: None,
            engagement_signal: Some(45000),
            is_free: true,
            extra_url: None,
        };
        let edu_content = InspectedContent {
            body_text: "Welcome to 30 Days of Python! In this beginner course and tutorial you will learn Python variables, loops, functions, and exercises step by step. ".repeat(10),
            headings: vec!["Day 1 - Introduction".into(), "Day 2 - Variables".into(), "Exercises".into()],
            code_blocks: 4,
            has_transcript: false,
            detected_language: "EN".into(),
            estimated_minutes: Some(60),
            extraction_warnings: vec![],
        };
        match score_candidate_grouped(
            &edu_repo,
            &edu_content,
            &groups,
            LanguageFilter::En,
            DifficultyLevel::Beginner,
        ) {
            ScoreOutcome::Approved(card) => assert!(card.score >= 75),
            ScoreOutcome::Discarded(d) => panic!("educational repo should pass: {}", d.reason),
        }
    }

    #[test]
    fn test_diversify_ranked_cards_prevents_single_source_monopoly() {
        let make = |id: &str, src: &str, score: u8| MaterialCard {
            id: id.into(),
            url: format!("https://example.com/{}", id),
            title: format!("Title {}", id),
            format: MaterialFormat::Guide,
            language: "EN".into(),
            source_label: src.into(),
            author_or_channel: Some(src.into()),
            published_year: Some(2026),
            estimated_label: "10 min".into(),
            is_free: true,
            score,
            breakdown: ScoreBreakdown {
                coverage: Some(90),
                density: 85,
                trust: 85,
                study_fit: 85,
                queryless_mode: false,
            },
            delivers: vec![],
            warnings: vec![],
            why_passed: vec![],
            excerpts: vec![],
            extracted_text_preview: String::new(),
        };
        let cards = vec![
            make("g1", "GitHub", 90),
            make("g2", "GitHub", 89),
            make("g3", "GitHub", 88),
            make("y1", "YouTube Curso", 88),
            make("f1", "freeCodeCamp", 86),
        ];
        let diversified = diversify_ranked_cards(cards);
        let top3_sources: Vec<&str> = diversified.iter().take(3).map(|c| c.source_label.as_str()).collect();
        assert!(
            top3_sources.iter().filter(|&&s| s == "GitHub").count() <= 2,
            "GitHub monopolized top 3: {:?}",
            top3_sources
        );
    }

    #[test]
    fn test_crisp_delivers_handles_utf8_accents_at_byte_24_without_panicking() {
        // Byte 23..25 is 'ã' — must never panic on char boundary!
        let snippet = "Educação financeira e gestão de orçamento pessoal do zero para iniciantes.";
        let delivers = build_crisp_delivers(&["financas".into()], &[], snippet, snippet);
        assert!(!delivers.is_empty());
    }

    #[test]
    fn batch_scoring_hard_discards_wrong_language_even_without_focus() {
        let cand = make_candidate(
            "Complete Rust Async Programming Tutorial",
            "https://docs.rs/tokio/guide",
        );
        let content = InspectedContent {
            body_text: "This tutorial explains async programming, tasks, futures, and channels in Rust with practical code examples and benchmarks. ".repeat(14),
            headings: vec![
                "Async Basics".into(),
                "Tasks".into(),
                "Channels".into(),
            ],
            code_blocks: 3,
            has_transcript: false,
            detected_language: "EN".into(),
            estimated_minutes: Some(15),
            extraction_warnings: vec![],
        };

        match score_batch_url(&cand, &content, None, LanguageFilter::Pt, DifficultyLevel::Any, 50) {
            ScoreOutcome::Discarded(d) => {
                assert!(
                    d.reason.to_lowercase().contains("idioma"),
                    "expected language mismatch discard reason, got: {}",
                    d.reason
                );
            }
            ScoreOutcome::Approved(c) => {
                panic!("EN guide must not pass PT filter in batch mode (scored {})", c.score)
            }
        }
    }

    #[test]
    fn batch_scoring_discards_below_min_score_and_approves_at_or_above() {
        let cand = make_candidate("Intro Notes", "https://example.org/notes");
        let content = InspectedContent {
            body_text: "Resumo prático sobre estruturas de dados com listas, pilhas e filas explicadas passo a passo para iniciantes em programação. ".repeat(6),
            headings: vec!["Listas".into(), "Pilhas".into()],
            code_blocks: 0,
            has_transcript: false,
            detected_language: "PT".into(),
            estimated_minutes: Some(8),
            extraction_warnings: vec![],
        };

        let raw_card = score_direct_url(&cand, &content, None, LanguageFilter::Both, DifficultyLevel::Any);
        let pass_cutoff = raw_card.score;
        let fail_cutoff = raw_card.score.saturating_add(5).min(100);

        match score_batch_url(&cand, &content, None, LanguageFilter::Both, DifficultyLevel::Any, pass_cutoff) {
            ScoreOutcome::Approved(c) => assert_eq!(c.score, raw_card.score),
            ScoreOutcome::Discarded(d) => panic!("expected approval at cutoff {}: {}", pass_cutoff, d.reason),
        }

        if fail_cutoff > raw_card.score {
            match score_batch_url(&cand, &content, None, LanguageFilter::Both, DifficultyLevel::Any, fail_cutoff) {
                ScoreOutcome::Discarded(d) => {
                    assert!(
                        d.reason.contains(&format!("abaixo do corte mínimo ({})", fail_cutoff)),
                        "unexpected discard reason: {}",
                        d.reason
                    );
                }
                ScoreOutcome::Approved(c) => {
                    panic!("expected discard below cutoff {}, got approved {}", fail_cutoff, c.score)
                }
            }
        }
    }

    #[test]
    fn batch_scoring_with_focus_preserves_topic_discard() {
        let cand = make_candidate("Homemade Sourdough Bread Recipe", "https://baking.example.com/bread");
        let content = InspectedContent {
            body_text: "Mix flour, water, salt and starter, fold dough every thirty minutes, proof overnight and bake in a Dutch oven. ".repeat(10),
            headings: vec!["Ingredients".into(), "Folding".into(), "Baking".into()],
            code_blocks: 0,
            has_transcript: false,
            detected_language: "EN".into(),
            estimated_minutes: Some(12),
            extraction_warnings: vec![],
        };

        match score_batch_url(
            &cand,
            &content,
            Some("rust ownership"),
            LanguageFilter::Both,
            DifficultyLevel::Any,
            40,
        ) {
            ScoreOutcome::Discarded(_) => {}
            ScoreOutcome::Approved(c) => {
                panic!("off-topic baking page must be discarded when --foco is rust ownership (score {})", c.score)
            }
        }
    }

    #[test]
    fn batch_scoring_with_pt_focus_matches_english_guide_bilingually() {
        let cand = make_candidate(
            "Algorithms and Data Structures Handbook",
            "https://docs.python.org/algorithms-data-structures",
        );
        let content = InspectedContent {
            body_text: "This practical guide teaches algorithms and data structures including trees, hash maps, graphs, sorting, and Big-O complexity with runnable code examples. ".repeat(12),
            headings: vec![
                "Data Structures".into(),
                "Graph Algorithms".into(),
                "Sorting".into(),
            ],
            code_blocks: 4,
            has_transcript: false,
            detected_language: "EN".into(),
            estimated_minutes: Some(20),
            extraction_warnings: vec![],
        };

        match score_batch_url(
            &cand,
            &content,
            Some("estruturas de dados algoritmos"),
            LanguageFilter::Both,
            DifficultyLevel::Any,
            55,
        ) {
            ScoreOutcome::Approved(card) => assert!(card.score >= 55),
            ScoreOutcome::Discarded(d) => {
                panic!("EN algorithms & data structures guide should match PT --foco bilingually: {}", d.reason)
            }
        }
    }
}
