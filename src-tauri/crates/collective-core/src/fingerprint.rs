//! Відбитки для інтерфейсу: base32 (RFC 4648) від байтів ключа чи ідентифікатора.

const BASE32: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

pub fn base32(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(5) * 8);
    let mut buffer: u32 = 0;
    let mut bits = 0;
    for &byte in bytes {
        buffer = (buffer << 8) | u32::from(byte);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            out.push(BASE32[((buffer >> bits) & 31) as usize] as char);
        }
    }
    if bits > 0 {
        out.push(BASE32[((buffer << (5 - bits)) & 31) as usize] as char);
    }
    out
}

/// Відбиток для інтерфейсу: перші 10 символів base32 без роздільника, `ABCDEFGHIJ`
/// (50 біт; коротший відбиток зробив би підбір ключа з тим самим відбитком дешевшим).
pub const FINGERPRINT_LEN: usize = 10;

pub fn fingerprint(bytes: &[u8]) -> String {
    let mut text = base32(bytes);
    text.truncate(FINGERPRINT_LEN);
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base32_and_fingerprint_match_rfc4648() {
        assert_eq!(base32(b""), "");
        assert_eq!(base32(b"f"), "MY");
        assert_eq!(base32(b"foobar"), "MZXW6YTBOI");
        assert_eq!(fingerprint(b"foobar"), "MZXW6YTBOI");
    }
}
