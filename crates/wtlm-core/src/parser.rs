// crates/wtlm-core/src/parser.rs
use crate::error::{Result, WtlmError};
use std::collections::HashMap;

pub const OVERRIDE_FILENAME: &str = "zz_wtlm_overrides.csv";
pub const OVERRIDE_BLK_ENTRY: &str = "  file:t=\"%lang/zz_wtlm_overrides.csv\"";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CsvRow {
    pub id: String,
    pub fields: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DagorCsv {
    pub headers: Vec<String>,
    pub rows: Vec<CsvRow>,
    header_index: HashMap<String, usize>,
    row_index: HashMap<String, usize>,
}

impl DagorCsv {
    /// Parse estrito do dialeto CSV do Dagor Engine (UTF-8 sem BOM, delimitador ';', aspas duplas,
    /// suportando quebras de linha dentro de campos entre aspas).
    pub fn parse(raw: &str) -> Result<Self> {
        if raw.starts_with('\u{FEFF}') {
            return Err(WtlmError::CsvParse {
                line: 1,
                message: "UTF-8 BOM detectado; War Thunder exige UTF-8 sem BOM".into(),
            });
        }

        let records = parse_semicolon_records(raw)?;
        let mut iter = records.into_iter();
        let (_, headers) = iter.next().ok_or_else(|| WtlmError::CsvParse {
            line: 1,
            message: "Arquivo CSV vazio".into(),
        })?;

        if headers.is_empty() || !headers[0].contains("ID") {
            return Err(WtlmError::CsvParse {
                line: 1,
                message: format!(
                    "Cabeçalho inválido: esperado '<ID|readonly|noverify>', encontrado '{:?}'",
                    headers.first()
                ),
            });
        }

        let expected_cols = headers.len();
        let mut header_index = HashMap::with_capacity(expected_cols);
        for (idx, name) in headers.iter().enumerate() {
            header_index.insert(name.clone(), idx);
        }

        let mut rows = Vec::new();
        let mut row_index = HashMap::new();

        for (line_no, fields) in iter {
            if fields.len() == 1 && fields[0].trim().is_empty() {
                continue;
            }
            if fields.len() != expected_cols {
                return Err(WtlmError::CsvParse {
                    line: line_no,
                    message: format!(
                        "Contagem de colunas divergente: esperado {}, encontrado {}",
                        expected_cols,
                        fields.len()
                    ),
                });
            }
            let id = fields[0].clone();
            row_index.insert(id.clone(), rows.len());
            rows.push(CsvRow { id, fields });
        }

        Ok(Self {
            headers,
            rows,
            header_index,
            row_index,
        })
    }

    pub fn new_empty_with_headers(headers: Vec<String>) -> Self {
        let mut header_index = HashMap::with_capacity(headers.len());
        for (idx, name) in headers.iter().enumerate() {
            header_index.insert(name.clone(), idx);
        }
        Self {
            headers,
            rows: Vec::new(),
            header_index,
            row_index: HashMap::new(),
        }
    }

    pub fn column_index(&self, col_name: &str) -> Option<usize> {
        self.header_index.get(col_name).copied()
    }

    pub fn language_columns(&self) -> Vec<(usize, String)> {
        self.headers
            .iter()
            .enumerate()
            .skip(1)
            .filter(|(_, h)| {
                let lower = h.to_ascii_lowercase();
                !lower.contains("comment") && !lower.contains("maxchar")
            })
            .map(|(i, h)| (i, h.clone()))
            .collect()
    }

    pub fn get_value(&self, id: &str, col_name: &str) -> Option<&str> {
        let r_idx = *self.row_index.get(id)?;
        let c_idx = *self.header_index.get(col_name)?;
        self.rows[r_idx].fields.get(c_idx).map(|s| s.as_str())
    }

    pub fn contains_key(&self, id: &str) -> bool {
        self.row_index.contains_key(id)
    }

    pub fn upsert_row(&mut self, fields: Vec<String>) -> Result<()> {
        if fields.len() != self.headers.len() {
            return Err(WtlmError::Validation(format!(
                "Linha de override com {} colunas, esperado {}",
                fields.len(),
                self.headers.len()
            )));
        }
        let id = fields[0].clone();
        if let Some(&idx) = self.row_index.get(&id) {
            self.rows[idx].fields = fields;
        } else {
            let idx = self.rows.len();
            self.row_index.insert(id.clone(), idx);
            self.rows.push(CsvRow { id, fields });
        }
        Ok(())
    }

    /// Serializa estritamente no formato Dagor CSV: delimitador ';', campos entre aspas duplas, UTF-8 sem BOM.
    pub fn serialize(&self) -> String {
        let mut out = String::with_capacity(self.rows.len() * 128 + 256);
        out.push_str(&format_semicolon_line(&self.headers));
        out.push('\n');
        for row in &self.rows {
            out.push_str(&format_semicolon_line(&row.fields));
            out.push('\n');
        }
        out
    }
}

/// Parser RFC-4180 adaptado ao delimitador ';' do Dagor Engine, suportando quebras de linha dentro de aspas.
pub fn parse_semicolon_records(raw: &str) -> Result<Vec<(usize, Vec<String>)>> {
    let mut records = Vec::new();
    let mut fields = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut line_no = 1usize;
    let mut record_start_line = 1usize;
    let mut chars = raw.chars().peekable();

    while let Some(ch) = chars.next() {
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    current.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                if ch == '\n' {
                    line_no += 1;
                }
                current.push(ch);
            }
        } else {
            match ch {
                '"' => in_quotes = true,
                ';' => {
                    fields.push(std::mem::take(&mut current));
                }
                '\r' => {
                    if chars.peek() == Some(&'\n') {
                        chars.next();
                    }
                    fields.push(std::mem::take(&mut current));
                    records.push((record_start_line, std::mem::take(&mut fields)));
                    line_no += 1;
                    record_start_line = line_no;
                }
                '\n' => {
                    fields.push(std::mem::take(&mut current));
                    records.push((record_start_line, std::mem::take(&mut fields)));
                    line_no += 1;
                    record_start_line = line_no;
                }
                _ => current.push(ch),
            }
        }
    }

    if in_quotes {
        return Err(WtlmError::CsvParse {
            line: record_start_line,
            message: "Aspas duplas não fechadas ao final do arquivo".into(),
        });
    }

    if !fields.is_empty() || !current.is_empty() {
        fields.push(current);
        records.push((record_start_line, fields));
    }

    Ok(records)
}

fn format_semicolon_line(fields: &[String]) -> String {
    let mut line = String::new();
    for (idx, field) in fields.iter().enumerate() {
        if idx > 0 {
            line.push(';');
        }
        line.push('"');
        for ch in field.chars() {
            if ch == '"' {
                line.push_str("\"\"");
            } else {
                line.push(ch);
            }
        }
        line.push('"');
    }
    line
}

/// Garante `testLocalization:b=yes` dentro do bloco `debug{}` de `config.blk`
/// preservando todas as demais configurações e comentários do usuário.
pub fn ensure_test_localization_in_config_blk(raw: &str, enabled: bool) -> String {
    let target_line = if enabled {
        "  testLocalization:b=yes"
    } else {
        "  testLocalization:b=no"
    };

    let mut lines: Vec<String> = raw.lines().map(|l| l.to_string()).collect();
    let mut in_debug = false;
    let mut debug_start: Option<usize> = None;
    let mut debug_end: Option<usize> = None;
    let mut found_key_idx: Option<usize> = None;

    for (i, line) in lines.iter().enumerate() {
        let trimmed = line.trim();
        if !in_debug && trimmed.starts_with("debug{") {
            in_debug = true;
            debug_start = Some(i);
            continue;
        }
        if in_debug {
            if trimmed.starts_with("testLocalization:b=") {
                found_key_idx = Some(i);
            }
            if trimmed == "}" {
                debug_end = Some(i);
                break;
            }
        }
    }

    match (debug_start, debug_end, found_key_idx) {
        (Some(_), Some(_), Some(key_idx)) => {
            lines[key_idx] = target_line.to_string();
        }
        (Some(_), Some(end_idx), None) => {
            lines.insert(end_idx, target_line.to_string());
        }
        _ => {
            if !lines.is_empty() && !lines.last().unwrap().trim().is_empty() {
                lines.push(String::new());
            }
            lines.push("debug{".to_string());
            lines.push(target_line.to_string());
            lines.push("}".to_string());
        }
    }

    let mut result = lines.join("\n");
    result.push('\n');
    result
}

/// Injeta `file:t="%lang/zz_wtlm_overrides.csv"` na última posição de `locTable{}`
/// em `localization.blk`, de forma idempotente (nunca duplica).
pub fn inject_override_into_localization_blk(raw: &str, override_filename: &str) -> Result<String> {
    let entry_needle = format!("%lang/{}", override_filename);
    let entry_line = format!("  file:t=\"%lang/{}\"", override_filename);

    let mut lines: Vec<String> = raw
        .lines()
        .filter(|l| !l.contains(&entry_needle))
        .map(|l| l.to_string())
        .collect();

    let mut in_loc_table = false;
    let mut insert_idx: Option<usize> = None;

    for (i, line) in lines.iter().enumerate() {
        let trimmed = line.trim();
        if !in_loc_table && trimmed.starts_with("locTable{") {
            in_loc_table = true;
            continue;
        }
        if in_loc_table && trimmed == "}" {
            insert_idx = Some(i);
            break;
        }
    }

    let idx = insert_idx.ok_or_else(|| WtlmError::BlkParse {
        file: "localization.blk".into(),
        message: "Bloco 'locTable{ ... }' não encontrado".into(),
    })?;

    lines.insert(idx, entry_line);
    let mut out = lines.join("\n");
    out.push('\n');
    Ok(out)
}

/// Extrai a lista de arquivos CSV declarados no bloco `locTable{}` de `localization.blk`.
pub fn list_loc_table_files(raw: &str) -> Result<Vec<String>> {
    let mut files = Vec::new();
    let mut in_loc_table = false;

    for line in raw.lines() {
        let trimmed = line.trim();
        if !in_loc_table && trimmed.starts_with("locTable{") {
            in_loc_table = true;
            continue;
        }
        if in_loc_table {
            if trimmed == "}" {
                return Ok(files);
            }
            if let Some(start) = trimmed.find("\"%lang/") {
                let rest = &trimmed[start + 7..];
                if let Some(end) = rest.find('"') {
                    files.push(rest[..end].to_string());
                }
            }
        }
    }

    Err(WtlmError::BlkParse {
        file: "localization.blk".into(),
        message: "Bloco 'locTable{}' incompleto ou ausente".into(),
    })
}
