// crates/wtlm-core/src/validator.rs
use crate::error::{io_err, Result, WtlmError};
use crate::parser::{list_loc_table_files, DagorCsv};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone)]
pub struct ValidationReport {
    pub checked_files: usize,
    pub total_csv_rows: usize,
    pub override_rows: usize,
}

/// Pré-voo obrigatório antes de qualquer commit no diretório `lang/` do jogo.
pub fn validate_staging_lang_dir(staging_lang_dir: &Path, override_filename: &str) -> Result<ValidationReport> {
    let loc_blk_path = staging_lang_dir.join("localization.blk");
    if !loc_blk_path.exists() {
        return Err(WtlmError::Validation(
            "localization.blk ausente no staging".into(),
        ));
    }

    let loc_blk_raw =
        fs::read_to_string(&loc_blk_path).map_err(|e| io_err("ler localization.blk", e))?;
    let declared_files = list_loc_table_files(&loc_blk_raw)?;

    if declared_files.is_empty() {
        return Err(WtlmError::Validation(
            "locTable{} em localization.blk está vazia".into(),
        ));
    }

    if declared_files.last().map(|s| s.as_str()) != Some(override_filename) {
        return Err(WtlmError::Validation(format!(
            "Arquivo de override '{}' não está na última posição de locTable{}",
            override_filename,
            declared_files.join(", ")
        )));
    }

    let mut total_csv_rows = 0usize;
    let mut override_rows = 0usize;

    for rel_file in &declared_files {
        let full_path = staging_lang_dir.join(rel_file);
        if !full_path.exists() {
            return Err(WtlmError::Validation(format!(
                "Arquivo referenciado em localization.blk não existe no staging: {}",
                rel_file
            )));
        }

        let bytes = fs::read(&full_path)
            .map_err(|e| io_err(format!("ler bytes de {}", rel_file), e))?;

        // 1. Validar UTF-8 estrito
        let text = std::str::from_utf8(&bytes).map_err(|e| {
            WtlmError::Validation(format!("Arquivo {} não é UTF-8 válido: {}", rel_file, e))
        })?;

        // 2. Validar ausência de BOM (evita erro 81110007 / falha do Dagor)
        if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
            return Err(WtlmError::Validation(format!(
                "Arquivo {} contém UTF-8 BOM proibido",
                rel_file
            )));
        }

        // 3. Validar estrutura CSV completa (delimitador ';', aspas e paridade de colunas)
        let parsed = DagorCsv::parse(text)?;
        total_csv_rows += parsed.rows.len();
        if rel_file == override_filename {
            override_rows = parsed.rows.len();
        }
    }

    Ok(ValidationReport {
        checked_files: declared_files.len(),
        total_csv_rows,
        override_rows,
    })
}
