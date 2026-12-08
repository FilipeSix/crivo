use std::sync::OnceLock;

use regex::Regex;

use crate::models::{MaterialFormat, ShelfItem, ShelfStatus, StudyTrail, StudyTrailStep, TrailStage};
use crate::text::fold_accents;

const MAX_AI_TRAIL_STEPS: usize = 20;

fn hours_mins_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)(\d+)\s*h(?:\s*(\d+)\s*m)?").expect("valid hours regex"))
}

fn mins_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)(\d+)\s*(?:min|m\b)").expect("valid mins regex"))
}

fn pages_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)(\d+)\s*(?:p[aá]gs?|pages?|p\b)").expect("valid pages regex"))
}

pub fn parse_estimated_minutes(label: &str) -> Option<u32> {
    let trimmed = label.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(cap) = hours_mins_re().captures(trimmed) {
        let h: u32 = cap.get(1)?.as_str().parse().ok()?;
        let m: u32 = cap
            .get(2)
            .and_then(|g| g.as_str().parse().ok())
            .unwrap_or(0);
        return Some(h.saturating_mul(60).saturating_add(m));
    }
    if let Some(cap) = mins_re().captures(trimmed) {
        return cap.get(1)?.as_str().parse::<u32>().ok();
    }
    if let Some(cap) = pages_re().captures(trimmed) {
        let pages = cap.get(1)?.as_str().parse::<u32>().ok()?;
        return Some(pages.saturating_mul(2));
    }
    None
}

fn classify_stage(item: &ShelfItem, mins: Option<u32>) -> (TrailStage, String) {
    let folded_title = fold_accents(&item.card.title);
    let intro_hints = [
        "introduc",
        "intro",
        "do zero",
        "iniciante",
        "beginner",
        "fundament",
        "basics",
        "getting started",
        "primeiros passos",
        "basico",
        "overview",
        "what is",
        "o que e",
    ];
    let advanced_hints = [
        "advanced",
        "avancad",
        "internals",
        "architecture",
        "arquitetura",
        "benchmark",
        "production",
        "producao",
        "paper",
        "spec",
        "deep dive",
        "otimizac",
        "performance",
    ];

    if advanced_hints.iter().any(|h| folded_title.contains(h))
        || item.card.format == MaterialFormat::Pdf
    {
        let reason = if item.card.format == MaterialFormat::Pdf {
            format!(
                "Referência densa em PDF para consolidar após a base (nota {}/100)",
                item.card.score
            )
        } else {
            format!(
                "Tópico avançado/aprofundado para fechar o domínio (nota {}/100)",
                item.card.score
            )
        };
        return (TrailStage::Practice, reason);
    }

    if intro_hints.iter().any(|h| folded_title.contains(h)) {
        return (
            TrailStage::Fundamentals,
            format!(
                "Base introdutória ideal para começar com clareza (nota {}/100)",
                item.card.score
            ),
        );
    }

    if matches!(item.card.format, MaterialFormat::Guide | MaterialFormat::Video)
        && mins.map(|m| m <= 25).unwrap_or(false)
    {
        return (
            TrailStage::Fundamentals,
            format!(
                "Material direto e curto ({}) para aquecer nos fundamentos",
                item.card.estimated_label
            ),
        );
    }

    let reason = match item.card.format {
        MaterialFormat::Course => format!(
            "Curso estruturado para construir fluência no tema (nota {}/100)",
            item.card.score
        ),
        _ => format!(
            "Aprofundamento intermediário para expandir os conceitos (nota {}/100)",
            item.card.score
        ),
    };
    (TrailStage::Deepening, reason)
}

pub fn build_deterministic_trail(items: &[ShelfItem], collection_label: &str) -> StudyTrail {
    let mut enriched: Vec<(&ShelfItem, TrailStage, Option<u32>, String)> = items
        .iter()
        .map(|item| {
            let mins = parse_estimated_minutes(&item.card.estimated_label);
            let (stage, rationale) = classify_stage(item, mins);
            (item, stage, mins, rationale)
        })
        .collect();

    enriched.sort_by(|a, b| {
        a.1.cmp(&b.1)
            .then_with(|| a.2.unwrap_or(u32::MAX).cmp(&b.2.unwrap_or(u32::MAX)))
            .then_with(|| b.0.card.score.cmp(&a.0.card.score))
    });

    let completed_items = items.iter().filter(|i| i.status == ShelfStatus::Done).count();
    let total_estimated_minutes: u32 = enriched
        .iter()
        .filter_map(|(_, _, mins, _)| *mins)
        .sum();

    let steps: Vec<StudyTrailStep> = enriched
        .into_iter()
        .enumerate()
        .map(|(idx, (item, stage, mins, rationale))| StudyTrailStep {
            order: idx + 1,
            stage,
            stage_label: stage.label().to_string(),
            shelf_item_id: item.id.clone(),
            title: item.card.title.clone(),
            format: item.card.format,
            score: item.card.score,
            status: item.status,
            estimated_label: item.card.estimated_label.clone(),
            estimated_minutes: mins,
            rationale,
        })
        .collect();

    StudyTrail {
        collection: collection_label.to_string(),
        total_items: items.len(),
        completed_items,
        total_estimated_minutes,
        steps,
        ai_guidance: None,
        ai_warning: None,
    }
}

pub fn build_trail_ai_prompt(trail: &StudyTrail) -> String {
    let mut out = format!(
        "Você é um mentor de aprendizagem. Analise a trilha ordenada abaixo da coleção \"{}\" ({} materiais, ~{} min estimados) e escreva orientações práticas em português.\n\n\
         Entregue de forma direta:\n\
         1. Visão geral da sequência (por que essa ordem funciona ou algum ajuste sugerido)\n\
         2. Dica de transição entre Fundamentos, Aprofundamento e Prática\n\
         3. Um mini-projeto prático final para consolidar toda a coleção\n\n\
         --- TRILHA ATUAL ---\n",
        trail.collection, trail.total_items, trail.total_estimated_minutes
    );

    for step in trail.steps.iter().take(MAX_AI_TRAIL_STEPS) {
        out.push_str(&format!(
            "{}. [{}] {} ({:?} · {} · nota {}/100 · status: {})\n",
            step.order,
            step.stage_label,
            step.title,
            step.format,
            step.estimated_label,
            step.score,
            step.status.as_str()
        ));
    }

    if trail.steps.len() > MAX_AI_TRAIL_STEPS {
        out.push_str(&format!(
            "(+ {} materiais adicionais omitidos para brevidade)\n",
            trail.steps.len() - MAX_AI_TRAIL_STEPS
        ));
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{MaterialCard, MaterialFormat, ScoreBreakdown, ShelfStatus, TrailStage};

    fn make_shelf_item(
        id: &str,
        title: &str,
        format: MaterialFormat,
        est: &str,
        score: u8,
        status: ShelfStatus,
    ) -> ShelfItem {
        ShelfItem {
            id: id.into(),
            url: format!("https://example.com/{}", id),
            collection: "Rust".into(),
            status,
            notes: String::new(),
            ai_verdict: None,
            card: MaterialCard {
                id: id.into(),
                url: format!("https://example.com/{}", id),
                title: title.into(),
                format,
                language: "EN".into(),
                source_label: "Docs".into(),
                author_or_channel: None,
                published_year: Some(2026),
                estimated_label: est.into(),
                is_free: true,
                score,
                breakdown: ScoreBreakdown {
                    coverage: Some(85),
                    density: 85,
                    trust: 85,
                    study_fit: 85,
                    queryless_mode: false,
                },
                delivers: vec!["Conceitos práticos".into()],
                warnings: vec![],
                why_passed: vec!["Boa fonte".into()],
                excerpts: vec![],
                extracted_text_preview: String::new(),
            },
            created_at: "2026-12-08T00:00:00Z".into(),
            updated_at: "2026-12-08T00:00:00Z".into(),
        }
    }

    #[test]
    fn parses_minutes_hours_and_pages_labels() {
        assert_eq!(parse_estimated_minutes("15 min"), Some(15));
        assert_eq!(parse_estimated_minutes("1h 20m"), Some(80));
        assert_eq!(parse_estimated_minutes("2h"), Some(120));
        assert_eq!(parse_estimated_minutes("~30 págs"), Some(60));
        assert_eq!(parse_estimated_minutes("desconhecido"), None);
    }

    #[test]
    fn orders_fundamentals_before_deepening_and_practice_and_builds_compact_prompt() {
        let items = vec![
            make_shelf_item(
                "pdf1",
                "Advanced Async Runtime Internals Paper",
                MaterialFormat::Pdf,
                "~25 págs",
                94,
                ShelfStatus::ToStudy,
            ),
            make_shelf_item(
                "intro1",
                "Introdução ao Rust do Zero",
                MaterialFormat::Guide,
                "12 min",
                88,
                ShelfStatus::Done,
            ),
            make_shelf_item(
                "course1",
                "Curso Completo de Rust na Prática",
                MaterialFormat::Course,
                "2h 10m",
                91,
                ShelfStatus::Studying,
            ),
            make_shelf_item(
                "vid1",
                "Ownership e Lifetimes Explicados",
                MaterialFormat::Video,
                "35 min",
                86,
                ShelfStatus::ToStudy,
            ),
        ];

        let trail = build_deterministic_trail(&items, "Rust");
        assert_eq!(trail.total_items, 4);
        assert_eq!(trail.completed_items, 1);
        assert_eq!(trail.total_estimated_minutes, 12 + 35 + 130 + 50);
        assert_eq!(trail.steps[0].shelf_item_id, "intro1");
        assert_eq!(trail.steps[0].stage, TrailStage::Fundamentals);
        assert_eq!(trail.steps[3].shelf_item_id, "pdf1");
        assert_eq!(trail.steps[3].stage, TrailStage::Practice);

        let prompt = build_trail_ai_prompt(&trail);
        assert!(prompt.contains("Rust"));
        assert!(prompt.contains("Introdução ao Rust do Zero"));
        assert!(prompt.chars().count() < 6_000);
    }
}
