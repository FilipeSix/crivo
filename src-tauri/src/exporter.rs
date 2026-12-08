use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use crate::models::{ExportMarkdownResult, ExportStyle, ShelfItem, ShelfStatus};
use crate::sources::canonical_url;
use crate::text::fold_accents;

pub fn sanitize_path_segment(raw: &str, fallback: &str, max_len: usize) -> String {
    let folded = fold_accents(raw);
    let mut slug = String::new();
    let mut last_dash = false;

    for ch in folded.chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash && !slug.is_empty() {
            slug.push('-');
            last_dash = true;
        }
        if slug.len() >= max_len {
            break;
        }
    }

    let trimmed = slug.trim_matches('-').to_string();
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed
    }
}

pub fn escape_yaml_string(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 2);
    out.push('"');
    for ch in raw.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => {}
            '\t' => out.push(' '),
            other => out.push(other),
        }
    }
    out.push('"');
    out
}

fn stable_url_hash6(url: &str) -> String {
    let canon = canonical_url(url);
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in canon.as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{:06x}", hash & 0xff_ffff)
}

fn item_file_stem(item: &ShelfItem) -> String {
    let slug = sanitize_path_segment(&item.card.title, "material", 54);
    let hash6 = stable_url_hash6(&item.url);
    format!("{}-{}", slug, hash6)
}

fn status_checkbox(status: ShelfStatus) -> &'static str {
    match status {
        ShelfStatus::Done => "x",
        ShelfStatus::Studying => "/",
        ShelfStatus::ToStudy => " ",
    }
}

fn status_label_pt(status: ShelfStatus) -> &'static str {
    match status {
        ShelfStatus::Done => "Concluído",
        ShelfStatus::Studying => "Estudando",
        ShelfStatus::ToStudy => "Para estudar",
    }
}

fn render_item_markdown(item: &ShelfItem) -> String {
    let col_tag = sanitize_path_segment(&item.collection, "gerais", 32);
    let mut md = String::new();
    md.push_str("---\n");
    md.push_str(&format!("title: {}\n", escape_yaml_string(&item.card.title)));
    md.push_str(&format!("url: {}\n", escape_yaml_string(&item.url)));
    md.push_str(&format!(
        "collection: {}\n",
        escape_yaml_string(&item.collection)
    ));
    md.push_str(&format!("status: {}\n", item.status.as_str()));
    md.push_str(&format!("format: {}\n", item.card.format.as_str()));
    md.push_str(&format!(
        "language: {}\n",
        escape_yaml_string(&item.card.language)
    ));
    md.push_str(&format!("score: {}\n", item.card.score));
    md.push_str(&format!(
        "source: {}\n",
        escape_yaml_string(&item.card.source_label)
    ));
    md.push_str(&format!(
        "estimated: {}\n",
        escape_yaml_string(&item.card.estimated_label)
    ));
    md.push_str(&format!("crivo_id: {}\n", escape_yaml_string(&item.id)));
    md.push_str(&format!(
        "updated_at: {}\n",
        escape_yaml_string(&item.updated_at)
    ));
    md.push_str(&format!(
        "tags: [crivo, {}, {}]\n",
        col_tag,
        item.card.format.as_str()
    ));
    md.push_str("---\n\n");

    md.push_str(&format!("# {}\n\n", item.card.title));
    md.push_str(&format!(
        "- **Link:** [{}]({})\n",
        item.card.source_label, item.url
    ));
    md.push_str(&format!(
        "- **Nota Crivo:** {}/100 · **Status:** {} · **Tempo/Tamanho:** {}\n\n",
        item.card.score,
        status_label_pt(item.status),
        item.card.estimated_label
    ));

    if !item.card.delivers.is_empty() {
        md.push_str("## O que entrega\n\n");
        for d in &item.card.delivers {
            md.push_str(&format!("- {}\n", d));
        }
        md.push('\n');
    }

    if !item.card.why_passed.is_empty() {
        md.push_str("## Por que passou no Crivo\n\n");
        for w in &item.card.why_passed {
            md.push_str(&format!("- {}\n", w));
        }
        md.push('\n');
    }

    if !item.card.warnings.is_empty() {
        md.push_str("## Alertas\n\n");
        for w in &item.card.warnings {
            md.push_str(&format!("- {}\n", w));
        }
        md.push('\n');
    }

    if !item.card.excerpts.is_empty() {
        md.push_str("## Trechos extraídos\n\n");
        for ex in &item.card.excerpts {
            if let Some(ref ts) = ex.timestamp {
                md.push_str(&format!("- **[{}] ({})** {}\n", ts, ex.concept, ex.text));
            } else {
                md.push_str(&format!("- **({})** {}\n", ex.concept, ex.text));
            }
        }
        md.push('\n');
    }

    if !item.notes.trim().is_empty() {
        md.push_str("## Minhas anotações\n\n");
        md.push_str(item.notes.trim());
        md.push_str("\n\n");
    }

    if let Some(ref verdict) = item.ai_verdict.as_deref().filter(|s| !s.trim().is_empty()) {
        md.push_str("## Análise / Veredito da IA\n\n");
        md.push_str(verdict.trim());
        md.push('\n');
    }

    md
}

fn write_collection_folder(
    collection_name: &str,
    items: &[&ShelfItem],
    col_dir: &Path,
    style: ExportStyle,
) -> Result<(String, usize), String> {
    fs::create_dir_all(col_dir)
        .map_err(|e| format!("Não foi possível criar pasta de exportação: {}", e))?;

    let mut files_written = 0usize;
    let done_count = items.iter().filter(|i| i.status == ShelfStatus::Done).count();
    let mut index = format!(
        "---\ntitle: {}\ntags: [crivo, indice]\n---\n\n# {}\n\nProgresso: **{} / {}** concluídos\n\n## Materiais\n\n",
        escape_yaml_string(&format!("Índice — {}", collection_name)),
        collection_name,
        done_count,
        items.len()
    );

    for item in items {
        let stem = item_file_stem(item);
        let note_path = col_dir.join(format!("{}.md", stem));
        let content = render_item_markdown(item);
        fs::write(&note_path, content)
            .map_err(|e| format!("Erro ao gravar nota {}: {}", note_path.display(), e))?;
        files_written += 1;

        let link = match style {
            ExportStyle::Obsidian => format!("[[{}|{}]]", stem, item.card.title.replace('|', "-")),
            ExportStyle::Markdown => format!("[{}](./{}.md)", item.card.title, stem),
        };
        index.push_str(&format!(
            "- [{}] {} · `{}/100` · {}\n",
            status_checkbox(item.status),
            link,
            item.card.score,
            item.card.estimated_label
        ));
    }

    let index_path = col_dir.join("_Índice.md");
    fs::write(&index_path, index)
        .map_err(|e| format!("Erro ao gravar índice {}: {}", index_path.display(), e))?;
    files_written += 1;

    Ok((index_path.to_string_lossy().to_string(), files_written))
}

pub fn export_shelf_to_markdown(
    items: &[ShelfItem],
    target_dir: &Path,
    collection_filter: Option<&str>,
    style: ExportStyle,
) -> Result<ExportMarkdownResult, String> {
    if items.is_empty() {
        return Err("Nenhum material salvo na Estante para exportar.".into());
    }

    fs::create_dir_all(target_dir)
        .map_err(|e| format!("Não foi possível criar pasta destino: {}", e))?;

    if let Some(col_name) = collection_filter.map(str::trim).filter(|s| !s.is_empty()) {
        let matching: Vec<&ShelfItem> = items
            .iter()
            .filter(|i| i.collection.eq_ignore_ascii_case(col_name))
            .collect();
        if matching.is_empty() {
            return Err(format!("Nenhum material encontrado na coleção \"{}\".", col_name));
        }
        let col_slug = sanitize_path_segment(col_name, "colecao", 48);
        let col_dir = target_dir.join(&col_slug);
        let (index_file, files_written) =
            write_collection_folder(col_name, &matching, &col_dir, style)?;

        return Ok(ExportMarkdownResult {
            export_path: col_dir.to_string_lossy().to_string(),
            index_file,
            files_written,
            collections_exported: 1,
        });
    }

    let mut by_collection: BTreeMap<String, Vec<&ShelfItem>> = BTreeMap::new();
    for item in items {
        by_collection
            .entry(item.collection.clone())
            .or_default()
            .push(item);
    }

    let mut total_files = 0usize;
    let mut root_index = format!(
        "---\ntitle: \"Índice da Estante — Crivo\"\ntags: [crivo, estante]\n---\n\n# Estante Crivo\n\nTotal: **{}** materiais em **{}** coleções.\n\n## Coleções\n\n",
        items.len(),
        by_collection.len()
    );

    for (col_name, col_items) in &by_collection {
        let col_slug = sanitize_path_segment(col_name, "colecao", 48);
        let col_dir = target_dir.join(&col_slug);
        let (_, written) = write_collection_folder(col_name, col_items, &col_dir, style)?;
        total_files += written;

        let done = col_items
            .iter()
            .filter(|i| i.status == ShelfStatus::Done)
            .count();
        let col_link = match style {
            ExportStyle::Obsidian => format!("[[{}/_Índice|{}]]", col_slug, col_name),
            ExportStyle::Markdown => format!("[{}](./{}/_Índice.md)", col_name, col_slug),
        };
        root_index.push_str(&format!(
            "- {} ({}/{} concluídos)\n",
            col_link,
            done,
            col_items.len()
        ));
    }

    let root_index_path = target_dir.join("_Índice Estante.md");
    fs::write(&root_index_path, root_index)
        .map_err(|e| format!("Erro ao gravar índice raiz: {}", e))?;
    total_files += 1;

    Ok(ExportMarkdownResult {
        export_path: target_dir.to_string_lossy().to_string(),
        index_file: root_index_path.to_string_lossy().to_string(),
        files_written: total_files,
        collections_exported: by_collection.len(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{MaterialCard, MaterialFormat, ScoreBreakdown, ShelfStatus};

    fn make_item(id: &str, url: &str, title: &str, col: &str) -> ShelfItem {
        ShelfItem {
            id: id.into(),
            url: url.into(),
            collection: col.into(),
            status: ShelfStatus::Studying,
            notes: "Revisar capítulo 4".into(),
            ai_verdict: Some("Excelente referência prática.".into()),
            card: MaterialCard {
                id: id.into(),
                url: url.into(),
                title: title.into(),
                format: MaterialFormat::Guide,
                language: "PT".into(),
                source_label: "Docs".into(),
                author_or_channel: Some("Equipe".into()),
                published_year: Some(2026),
                estimated_label: "15 min".into(),
                is_free: true,
                score: 91,
                breakdown: ScoreBreakdown {
                    coverage: Some(90),
                    density: 92,
                    trust: 90,
                    study_fit: 91,
                    queryless_mode: false,
                },
                delivers: vec!["Explica ownership com exemplos".into()],
                warnings: vec![],
                why_passed: vec!["Documentação oficial".into()],
                excerpts: vec![],
                extracted_text_preview: "Texto base".into(),
            },
            created_at: "2026-12-08T00:00:00Z".into(),
            updated_at: "2026-12-08T00:00:00Z".into(),
        }
    }

    #[test]
    fn sanitizes_windows_chars_and_traversal_and_escapes_yaml() {
        let safe = sanitize_path_segment("../evil:name*?<|>\"\\", "item", 48);
        assert!(!safe.contains(".."));
        assert!(!safe.contains('/'));
        assert!(!safe.contains('\\'));
        assert!(!safe.contains(':'));
        assert!(!safe.contains('*'));
        assert!(!safe.is_empty());

        let yaml = escape_yaml_string("Rust: \"Ownership\"\nLine 2");
        assert!(yaml.starts_with('"') && yaml.ends_with('"'));
        assert!(!yaml.contains('\n'));
        assert!(yaml.contains("\\\"Ownership\\\""));
    }

    #[test]
    fn exports_obsidian_and_markdown_idempotently_inside_temp_dir() {
        let base = std::env::temp_dir().join(format!("crivo-export-test-{}", uuid::Uuid::new_v4()));
        let items = vec![
            make_item(
                "1",
                "https://doc.rust-lang.org/book/",
                "Rust: \"The Book\" Completo",
                "Rust & Async",
            ),
            make_item(
                "2",
                "https://tokio.rs/tutorial",
                "Tokio Tutorial",
                "Rust & Async",
            ),
        ];

        let obs = export_shelf_to_markdown(&items, &base, Some("Rust & Async"), ExportStyle::Obsidian)
            .unwrap();
        assert_eq!(obs.files_written, 3); // 2 notes + 1 index
        assert_eq!(obs.collections_exported, 1);

        let index_text = std::fs::read_to_string(&obs.index_file).unwrap();
        assert!(index_text.contains("[["));
        assert!(index_text.contains("Rust: \"The Book\" Completo"));

        // Re-exporting produces exact same file count (idempotent)
        let obs2 = export_shelf_to_markdown(&items, &base, Some("Rust & Async"), ExportStyle::Obsidian)
            .unwrap();
        assert_eq!(obs2.files_written, 3);
        let dir_entries = std::fs::read_dir(&obs2.export_path).unwrap().count();
        assert_eq!(dir_entries, 3);

        let md_dir = base.join("md-style");
        let md = export_shelf_to_markdown(&items, &md_dir, Some("Rust & Async"), ExportStyle::Markdown)
            .unwrap();
        let md_index = std::fs::read_to_string(&md.index_file).unwrap();
        assert!(md_index.contains("](./"));
        assert!(!md_index.contains("[["));

        let _ = std::fs::remove_dir_all(&base);
    }
}
