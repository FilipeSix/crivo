use chrono::Datelike;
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

const DISCARD_THRESHOLD: u8 = 42;

fn host_matches(host: &str, domain: &str) -> bool {
    host == domain || host.ends_with(&format!(".{}", domain))
}

pub(crate) fn trusted_domain_bonus(url_str: &str) -> (u8, Option<&'static str>) {
    let host = Url::parse(url_str)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_lowercase()))
        .unwrap_or_default();

    let high_trust = [
        ("arxiv.org", "Fonte acadêmica (arXiv)"),
        ("openalex.org", "Base científica (OpenAlex)"),
        ("ocw.mit.edu", "Universidade (MIT OCW)"),
        ("developer.mozilla.org", "Documentação oficial (MDN)"),
        ("docs.python.org", "Documentação oficial"),
        ("doc.rust-lang.org", "Documentação oficial Rust"),
        ("postgresql.org", "Documentação oficial PostgreSQL"),
        ("wikipedia.org", "Referência enciclopédica (Wikipedia)"),
        ("freecodecamp.org", "Plataforma educacional aberta"),
        ("archive.org", "Acervo aberto (Internet Archive)"),
        ("openlibrary.org", "Acervo aberto (Open Library)"),
    ];
    for (dom, label) in high_trust {
        if host_matches(&host, dom) {
            return (34, Some(label));
        }
    }
    if host.ends_with(".edu") || host.ends_with(".edu.br") || host.starts_with("docs.") {
        return (32, Some("Domínio acadêmico ou documentação oficial"));
    }
    let community_domains = [
        "github.com",
        "dev.to",
        "youtube.com",
        "youtu.be",
        "ycombinator.com",
    ];
    if community_domains.iter().any(|d| host_matches(&host, d)) {
        return (20, None);
    }
    (10, None)
}

fn clickbait_penalty(title: &str) -> (u8, bool) {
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
    let hype_hits = hype_words.iter().filter(|w| lower.contains(*w)).count();

    let mut penalty: u8 = 0;
    if exclamations >= 2 {
        penalty = penalty.saturating_add(20);
    }
    if upper_ratio > 0.55 && alpha.len() > 10 {
        penalty = penalty.saturating_add(20);
    }
    if hype_hits > 0 {
        penalty = penalty.saturating_add((hype_hits as u8).saturating_mul(18));
    }
    (penalty.min(55), penalty >= 20)
}

fn score_density(candidate: &RawCandidate, content: &InspectedContent) -> (u8, Vec<String>, Vec<String>) {
    let words = content.body_text.split_whitespace().count();
    let mut score: i32 = match words {
        0..=45 => 15,
        46..=140 => 38,
        141..=350 => 60,
        351..=1200 => 76,
        _ => 84,
    };

    let mut positives = Vec::new();
    let mut warnings = Vec::new();

    if words < 90 {
        warnings.push("Conteúdo extraído muito curto — pode ser raso ou bloqueado".into());
    }
    if content.headings.len() >= 3 {
        score += 12;
        positives.push(format!("Bem estruturado ({} seções/capítulos)", content.headings.len()));
    } else if !content.headings.is_empty() {
        score += 5;
    }
    if content.code_blocks >= 2 {
        score += 10;
        positives.push(format!("Contém {} blocos de código/exemplos", content.code_blocks));
    }
    if candidate.format == MaterialFormat::Video && content.has_transcript {
        score += 10;
        positives.push("Transcrição completa inspecionada".into());
    }

    let (cb_penalty, is_clickbait) = clickbait_penalty(&candidate.title);
    score -= cb_penalty as i32;
    if is_clickbait {
        warnings.push("Título apresenta sinais de clickbait ou sensacionalismo".into());
    }

    (score.clamp(0, 100) as u8, positives, warnings)
}

fn score_trust(candidate: &RawCandidate) -> (u8, Vec<String>, Vec<String>) {
    let mut score: i32 = 35;
    let mut positives = Vec::new();
    let mut warnings = Vec::new();

    let (domain_pts, domain_label) = trusted_domain_bonus(&candidate.url);
    score += domain_pts as i32;
    if let Some(lbl) = domain_label {
        positives.push(lbl.to_string());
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

    let current_year = chrono::Utc::now().year();
    if let Some(year) = candidate.published_year {
        let age = (current_year - year).max(0);
        if age <= 2 {
            score += 14;
            positives.push(format!("Atualizado ({})", year));
        } else if age <= 5 {
            score += 6;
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
        warnings.push("Acesso parcial ou pago — verifique antes de começar".into());
    }

    if let Some(mins) = content.estimated_minutes.or(candidate.duration_minutes) {
        if (4..=120).contains(&mins) {
            score += 12;
        } else if mins > 180 {
            score += 6;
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
    groups: &[Vec<String>],
) -> u8 {
    if groups.is_empty() {
        return 65;
    }
    let body_norm = fold_accents(body_text);
    let title_norm = fold_accents(title);

    let body_matches = groups
        .iter()
        .filter(|g| g.iter().any(|v| contains_concept_word(&body_norm, v)))
        .count();
    let title_hits = groups
        .iter()
        .filter(|g| g.iter().any(|v| contains_concept_word(&title_norm, v)))
        .count();

    let ratio = body_matches as f32 / groups.len() as f32;
    let title_ratio = title_hits as f32 / groups.len() as f32;
    ((ratio * 85.0) + (title_ratio * 15.0))
        .round()
        .clamp(0.0, 100.0) as u8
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
    let combined_for_match = format!("{}\n{}", candidate.title, content.body_text);
    let (matched, missing, excerpts) = find_evidence_excerpts_grouped(&combined_for_match, groups, 4);
    let coverage_score = compute_coverage_score(&candidate.title, &content.body_text, groups);

    let (density_score, mut why_passed, mut warnings) = score_density(candidate, content);
    let (trust_score, trust_pos, trust_warn) = score_trust(candidate);
    let (fit_score, lang_matches, fit_warn) = score_study_fit(candidate, content, language, level);

    why_passed.extend(trust_pos);
    warnings.extend(content.extraction_warnings.clone());
    warnings.extend(trust_warn);
    warnings.extend(fit_warn);

    if !missing.is_empty() && !groups.is_empty() {
        let missing_preview: Vec<String> = missing.iter().take(4).cloned().collect();
        warnings.push(format!("Não menciona diretamente: {}", missing_preview.join(", ")));
    }

    let total: u8 = ((coverage_score as f32 * 0.40)
        + (density_score as f32 * 0.25)
        + (trust_score as f32 * 0.20)
        + (fit_score as f32 * 0.15))
        .round()
        .clamp(0.0, 100.0) as u8;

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
        let reason = if coverage_score < 25 && !groups.is_empty() {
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

    let mut delivers = Vec::new();
    if !matched.is_empty() {
        let preview: Vec<String> = matched.iter().take(6).cloned().collect();
        delivers.push(format!("Cobre no conteúdo real: {}", preview.join(", ")));
    }
    for h in content.headings.iter().take(3) {
        delivers.push(format!("Seção: {}", h));
    }
    if delivers.is_empty() && !candidate.snippet.trim().is_empty() {
        delivers.push(candidate.snippet.chars().take(160).collect());
    }

    if why_passed.is_empty() {
        why_passed.push("Conteúdo inspecionado e alinhado ao objetivo".into());
    }

    let preview: String = content.body_text.chars().take(4000).collect();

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
                let coverage_score =
                    compute_coverage_score(&candidate.title, &content.body_text, &groups);
                let (density_score, mut why_passed, mut warnings) =
                    score_density(candidate, content);
                let (trust_score, trust_pos, trust_warn) = score_trust(candidate);
                let (fit_score, _, fit_warn) =
                    score_study_fit(candidate, content, language, level);
                why_passed.extend(trust_pos);
                warnings.push(format!("Abaixo do crivo: {}", d.reason));
                warnings.extend(content.extraction_warnings.clone());
                warnings.extend(trust_warn);
                warnings.extend(fit_warn);

                let (matched, _, excerpts) =
                    find_evidence_excerpts_grouped(&content.body_text, &groups, 4);
                let mut delivers = Vec::new();
                if !matched.is_empty() {
                    delivers.push(format!("Cobre no conteúdo real: {}", matched.join(", ")));
                }
                for h in content.headings.iter().take(4) {
                    delivers.push(format!("Seção: {}", h));
                }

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
                    extracted_text_preview: content.body_text.chars().take(4000).collect(),
                };
            }
        }
    }

    // Query-less direct URL mode: 45% Density / 35% Trust / 20% Study Fit
    let (density_score, mut why_passed, mut warnings) = score_density(candidate, content);
    let (trust_score, trust_pos, trust_warn) = score_trust(candidate);
    let (fit_score, _, fit_warn) = score_study_fit(candidate, content, language, level);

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
        .take(5)
        .map(|h| format!("Tópico extraído: {}", h))
        .collect();
    if delivers.is_empty() && !content.body_text.trim().is_empty() {
        delivers.push(content.body_text.chars().take(180).collect());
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
        extracted_text_preview: content.body_text.chars().take(4000).collect(),
    }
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
}
