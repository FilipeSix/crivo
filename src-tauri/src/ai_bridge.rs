use crate::models::{AiAnalysisMode, AiPromptBundle, MaterialCard};

const MAX_TOTAL_CHARS: usize = 12_000;

pub fn build_prompt_with_mode(
    goal: &str,
    cards: &[MaterialCard],
    mode: AiAnalysisMode,
) -> AiPromptBundle {
    let clean_goal = if goal.trim().is_empty() {
        "Avaliar a qualidade geral e utilidade deste material de estudo".to_string()
    } else {
        goal.trim().to_string()
    };

    let selected: Vec<&MaterialCard> = cards.iter().take(3).collect();
    let count = selected.len();

    let header = match (mode, count <= 1) {
        (AiAnalysisMode::Verdict, true) => format!(
            "Você é um tutor rigoroso de curadoria de estudos. Avalie o material abaixo com base no meu objetivo.\n\
            Objetivo de estudo: {}\n\n\
            Responda de forma direta e estruturada em português:\n\
            1. Veredito (vale o tempo? nota de 0 a 10)\n\
            2. O que o material realmente ensina bem\n\
            3. Lacunas, pontos rasos ou alertas\n\
            4. Próximo passo recomendado para estudar esse tema\n\n\
            --- MATERIAL EXTRAÍDO PELO CRIVO ---\n",
            clean_goal
        ),
        (AiAnalysisMode::Verdict, false) => format!(
            "Você é um tutor rigoroso de curadoria de estudos. Compare os {} materiais abaixo lado a lado com base no meu objetivo.\n\
            Objetivo de estudo: {}\n\n\
            Responda de forma direta e estruturada em português:\n\
            1. Ranking (qual estudar primeiro, segundo, e qual pular)\n\
            2. Pontos fortes e lacunas de cada material\n\
            3. Roteiro rápido combinando o melhor deles sem perder tempo\n\n\
            --- MATERIAIS EXTRAÍDOS PELO CRIVO ---\n",
            count, clean_goal
        ),
        (AiAnalysisMode::Summary, true) => format!(
            "Você é um tutor didático de estudos. Crie um resumo objetivo e prático do material abaixo focado no meu objetivo.\n\
            Objetivo de estudo: {}\n\n\
            Responda em português com:\n\
            1. Resumo executivo (3 a 5 tópicos essenciais)\n\
            2. Conceitos-chave explicados de forma simples\n\
            3. 3 perguntas rápidas de revisão para testar se eu entendi\n\n\
            --- MATERIAL EXTRAÍDO PELO CRIVO ---\n",
            clean_goal
        ),
        (AiAnalysisMode::Summary, false) => format!(
            "Você é um tutor didático de estudos. Sintetize os {} materiais abaixo em um resumo unificado focado no meu objetivo.\n\
            Objetivo de estudo: {}\n\n\
            Responda em português com:\n\
            1. Resumo integrado dos conceitos que aparecem nos materiais\n\
            2. O que cada material acrescenta de único\n\
            3. 4 perguntas de revisão cobrindo os pontos centrais\n\n\
            --- MATERIAIS EXTRAÍDOS PELO CRIVO ---\n",
            count, clean_goal
        ),
        (AiAnalysisMode::StudyPlan, _) => format!(
            "Você é um mentor de aprendizagem. Monte um roteiro de estudo prático baseado nos materiais abaixo e no meu objetivo.\n\
            Objetivo de estudo: {}\n\n\
            Responda em português com:\n\
            1. Ordem recomendada de estudo (do mais básico ao aplicado)\n\
            2. O que focar e o que pular em cada material\n\
            3. Exercício prático ou mini-projeto final para fixar o conteúdo\n\n\
            --- MATERIAIS EXTRAÍDOS PELO CRIVO ---\n",
            clean_goal
        ),
    };

    let per_item_budget = if count == 0 {
        0
    } else {
        (MAX_TOTAL_CHARS.saturating_sub(header.len())) / count
    };

    let mut prompt = header;
    let mut truncated = false;

    for (idx, card) in selected.iter().enumerate() {
        let mut block = format!(
            "\n[MATERIAL #{}]\nTítulo: {}\nFormato: {:?} | Idioma: {} | Fonte: {} | Tempo/Tamanho: {}\nURL: {}\nNota do Crivo: {}/100\n",
            idx + 1,
            card.title,
            card.format,
            card.language,
            card.source_label,
            card.estimated_label,
            card.url,
            card.score
        );

        if !card.excerpts.is_empty() {
            block.push_str("Trechos relevantes detectados:\n");
            for ex in &card.excerpts {
                if let Some(ref ts) = ex.timestamp {
                    block.push_str(&format!("- [{}] ({}) {}\n", ts, ex.concept, ex.text));
                } else {
                    block.push_str(&format!("- ({}) {}\n", ex.concept, ex.text));
                }
            }
        }

        let remaining = per_item_budget.saturating_sub(block.len()).saturating_sub(60);
        let preview_chars: usize = card.extracted_text_preview.chars().count();
        if remaining > 120 && preview_chars > 0 {
            block.push_str("Conteúdo extraído:\n");
            if preview_chars > remaining {
                truncated = true;
                let cut: String = card.extracted_text_preview.chars().take(remaining).collect();
                block.push_str(&cut);
                block.push_str("\n[...trecho resumido para caber no chat...]\n");
            } else {
                block.push_str(&card.extracted_text_preview);
                block.push('\n');
            }
        }

        prompt.push_str(&block);
    }

    if prompt.chars().count() > 12_500 {
        truncated = true;
        prompt = prompt.chars().take(12_450).collect();
        prompt.push_str("\n[...truncado...]");
    }

    let char_count = prompt.chars().count();
    AiPromptBundle {
        prompt,
        char_count,
        item_count: count,
        truncated,
    }
}

pub fn build_prompt(goal: &str, cards: &[MaterialCard]) -> AiPromptBundle {
    build_prompt_with_mode(goal, cards, AiAnalysisMode::Verdict)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{MaterialCard, MaterialFormat, ScoreBreakdown};

    fn make_card(id: &str, title: &str, preview: &str) -> MaterialCard {
        MaterialCard {
            id: id.into(),
            url: format!("https://example.com/{}", id),
            title: title.into(),
            format: MaterialFormat::Guide,
            language: "EN".into(),
            source_label: "Docs".into(),
            author_or_channel: Some("Author".into()),
            published_year: Some(2026),
            estimated_label: "12 min".into(),
            is_free: true,
            score: 88,
            breakdown: ScoreBreakdown {
                coverage: Some(90),
                density: 85,
                trust: 88,
                study_fit: 89,
                queryless_mode: false,
            },
            delivers: vec!["Cobre vector search".into()],
            warnings: vec![],
            why_passed: vec!["Exemplos de código".into()],
            excerpts: vec![],
            extracted_text_preview: preview.into(),
        }
    }

    #[test]
    fn test_single_item_prompt_respects_budget_and_includes_goal_and_excerpts() {
        let huge_preview = "Vector embeddings and HNSW indexing explained. ".repeat(600);
        let card = make_card("1", "Deep Vector Search", &huge_preview);
        let bundle = build_prompt("aprender busca vetorial na prática", &[card]);

        assert_eq!(bundle.item_count, 1);
        assert!(bundle.truncated);
        assert!(bundle.char_count <= 12_500);
        assert!(bundle.prompt.contains("aprender busca vetorial na prática"));
        assert!(bundle.prompt.contains("Deep Vector Search"));
    }

    #[test]
    fn test_comparison_prompt_formats_multiple_items_side_by_side() {
        let c1 = make_card("1", "Curso A", "Introdução prática com código.");
        let c2 = make_card("2", "Paper B", "Análise teórica de complexidade.");
        let c3 = make_card("3", "Vídeo C", "Projeto passo a passo.");
        let bundle = build_prompt("entender grafos", &[c1, c2, c3]);

        assert_eq!(bundle.item_count, 3);
        assert!(bundle.prompt.contains("Curso A"));
        assert!(bundle.prompt.contains("Paper B"));
        assert!(bundle.prompt.contains("Vídeo C"));
        assert!(bundle.prompt.to_lowercase().contains("compar"));
    }

    #[test]
    fn test_prompt_modes_produce_distinct_structured_instructions() {
        let card = make_card("1", "Rust Ownership", "Ownership, borrowing, and lifetimes explained.");
        let v = build_prompt_with_mode("aprender rust", &[card.clone()], AiAnalysisMode::Verdict);
        let s = build_prompt_with_mode("aprender rust", &[card.clone()], AiAnalysisMode::Summary);
        let p = build_prompt_with_mode("aprender rust", &[card], AiAnalysisMode::StudyPlan);

        assert!(v.prompt.to_lowercase().contains("veredito"));
        assert!(s.prompt.to_lowercase().contains("resumo"));
        assert!(s.prompt.to_lowercase().contains("revis"));
        assert!(p.prompt.to_lowercase().contains("roteiro"));
        assert!(s.char_count <= 12_500);
        assert!(p.char_count <= 12_500);
    }
}
