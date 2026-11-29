// crates/wtlm-core/src/error.rs
use thiserror::Error;

#[derive(Debug, Error)]
pub enum WtlmError {
    #[error("Erro de I/O em {context}: {source}")]
    Io {
        context: String,
        #[source]
        source: std::io::Error,
    },

    #[error("Erro de serialização JSON: {0}")]
    Json(#[from] serde_json::Error),

    #[error("Erro de parse CSV na linha {line}: {message}")]
    CsvParse { line: usize, message: String },

    #[error("Erro de parse BLK em {file}: {message}")]
    BlkParse { file: String, message: String },

    #[error("Falha de validação de integridade: {0}")]
    Validation(String),

    #[error("Provedor Vanilla indisponível: {0}")]
    Provider(String),

    #[error("Falha simulada injetada para teste de recuperação: {0}")]
    InjectedFault(String),

    #[error("Estado inconsistente ou backup não encontrado: {0}")]
    Recovery(String),
}

pub type Result<T> = std::result::Result<T, WtlmError>;

pub fn io_err(context: impl Into<String>, source: std::io::Error) -> WtlmError {
    WtlmError::Io {
        context: context.into(),
        source,
    }
}
