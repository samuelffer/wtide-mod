// crates/wtlm-core/src/vromfs.rs
// Leitor estritamente READ-ONLY para contêineres `lang.vromfs.bin` (formato VRFs / VRFx do Dagor Engine).
// Nunca escreve nem altera o arquivo original do jogo.

use crate::error::{io_err, Result, WtlmError};
use flate2::read::ZlibDecoder;
use ruzstd::StreamingDecoder;
use std::collections::BTreeMap;
use std::fs;
use std::io::Read;
use std::path::Path;

const OBFUSCATION_HEAD_KEY: [u8; 16] = [
    0x55, 0xAA, 0x55, 0xAA, 0x0F, 0xF0, 0x0F, 0xF0, 0x55, 0xAA, 0x55, 0xAA, 0x48, 0x12, 0x48, 0x12,
];

const OBFUSCATION_TAIL_KEY: [u8; 16] = [
    0x48, 0x12, 0x48, 0x12, 0x55, 0xAA, 0x55, 0xAA, 0x0F, 0xF0, 0x0F, 0xF0, 0x55, 0xAA, 0x55, 0xAA,
];

const ZSTD_MAGIC: [u8; 4] = [0x28, 0xB5, 0x2F, 0xFD];

#[derive(Debug, Clone)]
pub struct VromfsContents {
    pub version: Option<String>,
    pub files: BTreeMap<String, Vec<u8>>,
}

/// Lê `lang.vromfs.bin` em modo 100% somente-leitura e extrai os arquivos internos em memória.
pub fn read_vromfs_readonly(path: &Path) -> Result<VromfsContents> {
    let raw = fs::read(path).map_err(|e| io_err(format!("ler {:?}", path), e))?;
    parse_vromfs_bytes(&raw)
}

/// Faz o parse do contêiner binário VROMFS (suporta VRFs/VRFx, Zstd com/sem XOR Dagor, Zlib e bruto).
pub fn parse_vromfs_bytes(raw: &[u8]) -> Result<VromfsContents> {
    if raw.len() < 16 {
        return Err(WtlmError::Provider(
            "Arquivo vromfs.bin muito curto (< 16 bytes)".into(),
        ));
    }

    let magic = &raw[0..4];
    if magic != b"VRFs" && magic != b"VRFx" {
        return Err(WtlmError::Provider(format!(
            "Assinatura vromfs inválida: {:?}",
            magic
        )));
    }

    let original_size = u32::from_le_bytes([raw[8], raw[9], raw[10], raw[11]]) as usize;
    let packed_field = u32::from_le_bytes([raw[12], raw[13], raw[14], raw[15]]);
    let packed_size = (packed_field & 0x03FF_FFFF) as usize;
    let has_zstd_flag = (packed_field & 0xC000_0000) == 0xC000_0000
        || (packed_field & 0x1000_0000) != 0
        || (packed_field & 0x8000_0000) != 0;

    let mut offset = 16usize;
    let mut header_version: Option<String> = None;

    if magic == b"VRFx" {
        if raw.len() < 24 {
            return Err(WtlmError::Provider("Cabeçalho VRFx truncado".into()));
        }
        let ex_size = u16::from_le_bytes([raw[16], raw[17]]) as usize;
        if ex_size >= 8 && raw.len() >= 16 + ex_size {
            let ver_u32 = u32::from_le_bytes([raw[20], raw[21], raw[22], raw[23]]);
            let a = (ver_u32 >> 24) & 0xFF;
            let b = (ver_u32 >> 16) & 0xFF;
            let c = (ver_u32 >> 8) & 0xFF;
            let d = ver_u32 & 0xFF;
            if a > 0 {
                header_version = Some(format!("{}.{}.{}.{}", a, b, c, d));
            }
        }
        offset = 16 + ex_size;
    }

    let payload_end = if packed_size > 0 {
        (offset + packed_size).min(raw.len())
    } else {
        (offset + original_size).min(raw.len())
    };
    let mut packed_slice = raw[offset..payload_end].to_vec();

    // Se os primeiros 4 bytes após XOR formarem ZSTD_MAGIC, desofusca head (16B) e tail (16B)
    let is_obfuscated_zstd = packed_slice.len() >= 4
        && (packed_slice[0] ^ OBFUSCATION_HEAD_KEY[0]) == ZSTD_MAGIC[0]
        && (packed_slice[1] ^ OBFUSCATION_HEAD_KEY[1]) == ZSTD_MAGIC[1]
        && (packed_slice[2] ^ OBFUSCATION_HEAD_KEY[2]) == ZSTD_MAGIC[2]
        && (packed_slice[3] ^ OBFUSCATION_HEAD_KEY[3]) == ZSTD_MAGIC[3];

    if is_obfuscated_zstd {
        deobfuscate_dagor_zstd(&mut packed_slice);
    }

    let is_plain_zstd = packed_slice.starts_with(&ZSTD_MAGIC);

    let payload: Vec<u8> = if is_plain_zstd || has_zstd_flag {
        let mut decoder = StreamingDecoder::new(packed_slice.as_slice()).map_err(|e| {
            WtlmError::Provider(format!("Falha ao iniciar decodificador Zstd vromfs: {}", e))
        })?;
        let mut out = Vec::with_capacity(original_size);
        decoder
            .read_to_end(&mut out)
            .map_err(|e| WtlmError::Provider(format!("Falha ao descomprimir Zstd vromfs: {}", e)))?;
        out
    } else if packed_size > 0 && packed_size != original_size {
        let mut decoder = ZlibDecoder::new(packed_slice.as_slice());
        let mut out = Vec::with_capacity(original_size);
        decoder
            .read_to_end(&mut out)
            .map_err(|e| WtlmError::Provider(format!("Falha ao descomprimir Zlib vromfs: {}", e)))?;
        out
    } else {
        packed_slice
    };

    let files = parse_vromfs_inner_table(&payload)?;
    let version = files
        .get("version")
        .and_then(|b| std::str::from_utf8(b).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or(header_version);

    Ok(VromfsContents { version, files })
}

fn deobfuscate_dagor_zstd(data: &mut [u8]) {
    let len = data.len();
    if len >= 16 {
        for i in 0..16 {
            data[i] ^= OBFUSCATION_HEAD_KEY[i];
        }
    }
    if len >= 32 {
        let tail_start = (len & !3).saturating_sub(16);
        if tail_start >= 16 && tail_start + 16 <= len {
            for i in 0..16 {
                data[tail_start + i] ^= OBFUSCATION_TAIL_KEY[i];
            }
        }
    }
}

fn parse_vromfs_inner_table(buf: &[u8]) -> Result<BTreeMap<String, Vec<u8>>> {
    if buf.len() < 32 {
        return Err(WtlmError::Provider("Tabela interna VROMFS truncada".into()));
    }

    let names_offset = read_u32(buf, 0)? as usize;
    let names_count = read_u32(buf, 4)? as usize;
    let data_offset = read_u32(buf, 16)? as usize;
    let data_count = read_u32(buf, 20)? as usize;

    let count = names_count.min(data_count);
    let mut files = BTreeMap::new();

    for i in 0..count {
        let name_ptr = read_u32(buf, names_offset + i * 8)? as usize;
        let name = read_cstr(buf, name_ptr)?;

        let entry_pos = data_offset + i * 16;
        let file_off = read_u32(buf, entry_pos)? as usize;
        let file_len = read_u32(buf, entry_pos + 4)? as usize;

        if file_off.saturating_add(file_len) > buf.len() {
            return Err(WtlmError::Provider(format!(
                "Slice inválido para arquivo interno '{}' no vromfs",
                name
            )));
        }

        let clean_name = name.trim_start_matches('/').to_string();
        files.insert(clean_name, buf[file_off..file_off + file_len].to_vec());
    }

    Ok(files)
}

fn read_u32(buf: &[u8], off: usize) -> Result<u32> {
    if off + 4 > buf.len() {
        return Err(WtlmError::Provider(format!(
            "Offset fora dos limites do vromfs: {}",
            off
        )));
    }
    Ok(u32::from_le_bytes([
        buf[off],
        buf[off + 1],
        buf[off + 2],
        buf[off + 3],
    ]))
}

fn read_cstr(buf: &[u8], off: usize) -> Result<String> {
    if off >= buf.len() {
        return Err(WtlmError::Provider(
            "Ponteiro de string inválido no vromfs".into(),
        ));
    }
    let slice = &buf[off..];
    let end = slice.iter().position(|&b| b == 0).unwrap_or(slice.len());
    Ok(String::from_utf8_lossy(&slice[..end]).to_string())
}
