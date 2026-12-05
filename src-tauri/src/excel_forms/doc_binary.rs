//! Документ Word 97–2003 (`.doc`, двійковий формат [MS-DOC]): читання тексту, абзаців і
//! таблиць та перетворення у простий `.docx` у пам'яті.
//!
//! Оригінальний `.doc` ніколи не змінюється: з нього лише читаються потоки контейнера
//! (`WordDocument`, `0Table`/`1Table`). Текст береться з таблиці фрагментів (CLX), межі
//! клітинок і рядків таблиць — з властивостей абзаців (PAPX FKP). Оформлення (шрифти,
//! ширини, об'єднання клітинок, малюнки) не переноситься: лише текст і структура.

use std::io::{Cursor, Read, Write};

use super::ExcelFormError;

/// Блок документа: абзац (рядки через `\n`) або таблиця (рядки → клітинки → текст).
#[derive(Clone, Debug, PartialEq)]
pub enum Block {
    Paragraph(String),
    Table(Vec<Vec<String>>),
}

fn bad(reason: &str) -> ExcelFormError {
    ExcelFormError::InvalidDocument(reason.to_owned())
}

fn u16_at(bytes: &[u8], at: usize) -> Option<u16> {
    bytes
        .get(at..at + 2)
        .map(|b| u16::from_le_bytes([b[0], b[1]]))
}

fn u32_at(bytes: &[u8], at: usize) -> Option<u32> {
    bytes
        .get(at..at + 4)
        .map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
}

fn read_stream(file: &mut cfb::CompoundFile<Cursor<&[u8]>>, name: &str) -> Option<Vec<u8>> {
    let mut stream = file.open_stream(name).ok()?;
    let mut out = Vec::new();
    stream.read_to_end(&mut out).ok()?;
    Some(out)
}

/// Символи «стислого» (8-бітного) фрагмента: cp1252 з поправками [MS-DOC] 2.4.1.
fn compressed_char(byte: u8) -> char {
    const HIGH: [u16; 32] = [
        0x20AC, 0x0081, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021, 0x02C6, 0x2030, 0x0160,
        0x2039, 0x0152, 0x008D, 0x017D, 0x008F, 0x0090, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022,
        0x2013, 0x2014, 0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0x009D, 0x017E, 0x0178,
    ];
    match byte {
        0x80..=0x9F => char::from_u32(HIGH[(byte - 0x80) as usize] as u32).unwrap_or('?'),
        _ => byte as char,
    }
}

/// Символ основного тексту з його зсувом у потоці `WordDocument`.
struct TextChar {
    ch: char,
    fc: u32,
}

/// Основний текст документа за таблицею фрагментів.
fn main_text(
    word: &[u8],
    table: &[u8],
    fc_clx: usize,
    lcb_clx: usize,
    ccp_text: u32,
) -> Result<Vec<TextChar>, ExcelFormError> {
    let clx = table
        .get(fc_clx..fc_clx + lcb_clx)
        .ok_or_else(|| bad("пошкоджена таблиця фрагментів"))?;
    let mut at = 0;
    // Prc (clxt = 1) пропускаються, далі Pcdt (clxt = 2).
    while clx.get(at) == Some(&1) {
        let size =
            u16_at(clx, at + 1).ok_or_else(|| bad("пошкоджена таблиця фрагментів"))? as usize;
        at += 3 + size;
    }
    if clx.get(at) != Some(&2) {
        return Err(bad("немає таблиці фрагментів тексту"));
    }
    let lcb = u32_at(clx, at + 1).ok_or_else(|| bad("пошкоджена таблиця фрагментів"))? as usize;
    let plc = clx
        .get(at + 5..at + 5 + lcb)
        .ok_or_else(|| bad("пошкоджена таблиця фрагментів"))?;
    if lcb < 4 || !(lcb - 4).is_multiple_of(12) {
        return Err(bad("пошкоджена таблиця фрагментів"));
    }
    let count = (lcb - 4) / 12;
    let mut out = Vec::new();
    for index in 0..count {
        let cp_start = u32_at(plc, index * 4).unwrap_or(0);
        let cp_end = u32_at(plc, index * 4 + 4).unwrap_or(0).min(ccp_text);
        if cp_start >= ccp_text {
            break;
        }
        let pcd = (count + 1) * 4 + index * 8;
        let raw = u32_at(plc, pcd + 2).ok_or_else(|| bad("пошкоджена таблиця фрагментів"))?;
        let compressed = raw & 0x4000_0000 != 0;
        let fc = raw & 0x3FFF_FFFF;
        for offset in 0..cp_end.saturating_sub(cp_start) {
            if compressed {
                let position = fc / 2 + offset;
                let byte = *word
                    .get(position as usize)
                    .ok_or_else(|| bad("текст за межами файла"))?;
                out.push(TextChar {
                    ch: compressed_char(byte),
                    fc: position,
                });
            } else {
                let position = fc + offset * 2;
                let unit =
                    u16_at(word, position as usize).ok_or_else(|| bad("текст за межами файла"))?;
                let ch = char::from_u32(unit as u32).unwrap_or('\u{FFFD}');
                out.push(TextChar { ch, fc: position });
            }
        }
    }
    Ok(out)
}

/// Властивості абзацу, потрібні для таблиць.
#[derive(Clone, Copy, Default, Debug)]
struct ParaProps {
    in_table: bool,
    row_end: bool,
    depth: u32,
}

/// Розмір операнда sprm за його кодом; `None` — розібрати далі неможливо.
fn operand_size(sprm: u16, grpprl: &[u8], at: usize) -> Option<usize> {
    Some(match sprm >> 13 {
        0 | 1 => 1,
        2 | 4 | 5 => 2,
        3 => 4,
        7 => 3,
        _ => {
            if sprm == 0xD608 || sprm == 0xD609 {
                // sprmTDefTable: двобайтова довжина, що на 1 менша за операнд.
                u16_at(grpprl, at)? as usize + 1
            } else if sprm == 0xC615 {
                let cb = *grpprl.get(at)? as usize;
                if cb == 255 {
                    return None;
                }
                cb + 1
            } else {
                *grpprl.get(at)? as usize + 1
            }
        }
    })
}

fn para_props(grpprl: &[u8], data: &[u8]) -> ParaProps {
    let mut props = ParaProps::default();
    sprm_props(grpprl, 2, data, &mut props); // перші 2 байти — istd
    if props.in_table && props.depth == 0 {
        props.depth = 1;
    }
    props
}

fn sprm_props(grpprl: &[u8], start: usize, data: &[u8], props: &mut ParaProps) {
    let mut at = start;
    while at + 2 <= grpprl.len() {
        let sprm = u16_at(grpprl, at).unwrap_or(0);
        at += 2;
        let Some(size) = operand_size(sprm, grpprl, at) else {
            break;
        };
        let first = grpprl.get(at).copied().unwrap_or(0);
        match sprm {
            0x2416 => props.in_table |= first != 0,
            0x2417 => props.row_end |= first != 0,
            0x6646 => {
                // sprmPHugePapx: властивості не влізли у FKP і лежать у потоці Data.
                let offset = u32_at(grpprl, at).unwrap_or(0) as usize;
                if let Some(cb) = u16_at(data, offset) {
                    if let Some(huge) = data.get(offset + 2..offset + 2 + cb as usize) {
                        sprm_props(huge, 0, &[], props);
                    }
                }
            }
            0x6649 => {
                let depth = u32_at(grpprl, at).unwrap_or(0);
                props.depth = depth;
                props.in_table |= depth > 0;
            }
            _ => {}
        }
        at += size;
    }
}

/// Пошук властивостей абзацу за зсувом його знака кінця у `WordDocument`.
struct PapIndex<'a> {
    word: &'a [u8],
    data: &'a [u8],
    fcs: Vec<u32>,
    pages: Vec<u32>,
}

impl<'a> PapIndex<'a> {
    fn new(word: &'a [u8], data: &'a [u8], table: &[u8], fc: usize, lcb: usize) -> Self {
        let mut fcs = Vec::new();
        let mut pages = Vec::new();
        if let Some(plc) = table.get(fc..fc + lcb) {
            if lcb >= 4 && (lcb - 4).is_multiple_of(8) {
                let count = (lcb - 4) / 8;
                fcs = (0..=count).filter_map(|i| u32_at(plc, i * 4)).collect();
                pages = (0..count)
                    .filter_map(|i| u32_at(plc, (count + 1) * 4 + i * 4))
                    .map(|pn| pn & 0x003F_FFFF)
                    .collect();
            }
        }
        PapIndex {
            word,
            data,
            fcs,
            pages,
        }
    }

    fn props(&self, fc: u32) -> ParaProps {
        let Some(slot) = (0..self.pages.len()).find(|&i| self.fcs[i] <= fc && fc < self.fcs[i + 1])
        else {
            return ParaProps::default();
        };
        let base = self.pages[slot] as usize * 512;
        let Some(page) = self.word.get(base..base + 512) else {
            return ParaProps::default();
        };
        let crun = page[511] as usize;
        for run in 0..crun {
            let (Some(start), Some(end)) = (u32_at(page, run * 4), u32_at(page, run * 4 + 4))
            else {
                break;
            };
            if !(start <= fc && fc < end) {
                continue;
            }
            let bx = (crun + 1) * 4 + run * 13;
            let offset = page.get(bx).copied().unwrap_or(0) as usize * 2;
            if offset == 0 {
                return ParaProps::default();
            }
            let cb = page.get(offset).copied().unwrap_or(0) as usize;
            let (from, len) = if cb != 0 {
                (offset + 1, 2 * cb - 1)
            } else {
                (
                    offset + 2,
                    2 * page.get(offset + 1).copied().unwrap_or(0) as usize,
                )
            };
            return page
                .get(from..from + len)
                .map(|grpprl| para_props(grpprl, self.data))
                .unwrap_or_default();
        }
        ParaProps::default()
    }
}

/// Текст абзацу без службових символів: поля показують лише результат, малюнки зникають.
fn clean(chars: &[char]) -> String {
    let mut out = String::new();
    let mut field_code_depth: Vec<bool> = Vec::new(); // true — ще в коді поля
    for &ch in chars {
        match ch {
            '\u{13}' => field_code_depth.push(true),
            '\u{14}' => {
                if let Some(last) = field_code_depth.last_mut() {
                    *last = false;
                }
            }
            '\u{15}' => {
                field_code_depth.pop();
            }
            _ if field_code_depth.iter().any(|&code| code) => {}
            '\u{0B}' => out.push('\n'),
            '\u{1E}' => out.push('-'),
            '\u{01}' | '\u{08}' | '\u{1F}' | '\u{05}' | '\u{02}' | '\u{03}' | '\u{04}' => {}
            '\u{A0}' => out.push(' '),
            c if (c as u32) < 0x20 && c != '\t' => {}
            c => out.push(c),
        }
    }
    out
}

/// Блоки основного тексту `.doc`: абзаци й таблиці верхнього рівня.
pub fn read_blocks(bytes: &[u8]) -> Result<Vec<Block>, ExcelFormError> {
    let mut file = cfb::CompoundFile::open(Cursor::new(bytes))
        .map_err(|_| bad("це не документ Word 97–2003"))?;
    let word =
        read_stream(&mut file, "WordDocument").ok_or_else(|| bad("немає потоку WordDocument"))?;
    if u16_at(&word, 0) != Some(0xA5EC) {
        return Err(bad("невідомий формат документа Word"));
    }
    let flags = u16_at(&word, 0x0A).unwrap_or(0);
    if flags & 0x0100 != 0 {
        return Err(bad(
            "документ захищено паролем — відкрийте його в Word і зніміть пароль",
        ));
    }
    let table_name = if flags & 0x0200 != 0 {
        "1Table"
    } else {
        "0Table"
    };
    let table =
        read_stream(&mut file, table_name).ok_or_else(|| bad("немає потоку таблиць документа"))?;
    let csw = u16_at(&word, 32).ok_or_else(|| bad("пошкоджений заголовок"))? as usize;
    let lw_at = 34 + csw * 2;
    let cslw = u16_at(&word, lw_at).ok_or_else(|| bad("пошкоджений заголовок"))? as usize;
    let rg_lw = lw_at + 2;
    let ccp_text = u32_at(&word, rg_lw + 3 * 4).ok_or_else(|| bad("пошкоджений заголовок"))?;
    let fc_at = rg_lw + cslw * 4 + 2;
    let pair = |index: usize| -> (usize, usize) {
        (
            u32_at(&word, fc_at + index * 8).unwrap_or(0) as usize,
            u32_at(&word, fc_at + index * 8 + 4).unwrap_or(0) as usize,
        )
    };
    let (fc_clx, lcb_clx) = pair(33);
    let (fc_papx, lcb_papx) = pair(13);
    let text = main_text(&word, &table, fc_clx, lcb_clx, ccp_text)?;
    let data = read_stream(&mut file, "Data").unwrap_or_default();
    let paps = PapIndex::new(&word, &data, &table, fc_papx, lcb_papx);

    let mut blocks = Vec::new();
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut cell: Vec<String> = Vec::new();
    let mut current: Vec<char> = Vec::new();
    let flush_table = |rows: &mut Vec<Vec<String>>, blocks: &mut Vec<Block>| {
        if !rows.is_empty() {
            blocks.push(Block::Table(std::mem::take(rows)));
        }
    };
    for item in &text {
        match item.ch {
            '\r' | '\u{07}' | '\u{0C}' => {
                let props = paps.props(item.fc);
                let paragraph = clean(&current);
                current.clear();
                if item.ch == '\u{07}' && props.depth <= 1 {
                    if props.row_end {
                        if !cell.is_empty() || !paragraph.is_empty() {
                            cell.push(paragraph);
                            row.push(cell.join("\n"));
                            cell.clear();
                        }
                        rows.push(std::mem::take(&mut row));
                    } else {
                        cell.push(paragraph);
                        row.push(cell.join("\n").trim_end_matches('\n').to_owned());
                        cell.clear();
                    }
                } else if props.in_table || !cell.is_empty() || !row.is_empty() {
                    // Абзац усередині клітинки (або вкладеної таблиці).
                    if props.in_table {
                        cell.push(paragraph);
                    } else {
                        flush_table(&mut rows, &mut blocks);
                        row.clear();
                        cell.clear();
                        blocks.push(Block::Paragraph(paragraph));
                    }
                } else {
                    flush_table(&mut rows, &mut blocks);
                    blocks.push(Block::Paragraph(paragraph));
                }
            }
            ch => current.push(ch),
        }
    }
    if !current.is_empty() {
        let paragraph = clean(&current);
        flush_table(&mut rows, &mut blocks);
        blocks.push(Block::Paragraph(paragraph));
    }
    flush_table(&mut rows, &mut blocks);
    // Порожні абзаци-відступи: не більше одного поспіль, без порожніх на початку й у кінці.
    let mut tidy: Vec<Block> = Vec::with_capacity(blocks.len());
    for block in blocks {
        let empty = matches!(&block, Block::Paragraph(text) if text.trim().is_empty());
        let previous_empty =
            matches!(tidy.last(), Some(Block::Paragraph(text)) if text.trim().is_empty());
        if empty && (tidy.is_empty() || previous_empty) {
            continue;
        }
        tidy.push(block);
    }
    while matches!(tidy.last(), Some(Block::Paragraph(text)) if text.trim().is_empty()) {
        tidy.pop();
    }
    Ok(tidy)
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn paragraph_xml(text: &str) -> String {
    let mut runs = String::new();
    for (index, line) in text.split('\n').enumerate() {
        if index > 0 {
            runs.push_str("<w:r><w:br/></w:r>");
        }
        for (part_index, part) in line.split('\t').enumerate() {
            if part_index > 0 {
                runs.push_str("<w:r><w:tab/></w:r>");
            }
            if !part.is_empty() {
                runs.push_str(&format!(
                    "<w:r><w:t xml:space=\"preserve\">{}</w:t></w:r>",
                    escape(part)
                ));
            }
        }
    }
    format!("<w:p>{runs}</w:p>")
}

fn table_xml(rows: &[Vec<String>]) -> String {
    let columns = rows.iter().map(Vec::len).max().unwrap_or(1).max(1);
    let border = |side: &str| {
        format!("<w:{side} w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"000000\"/>")
    };
    let borders: String = ["top", "left", "bottom", "right", "insideH", "insideV"]
        .iter()
        .map(|side| border(side))
        .collect();
    let mut xml = format!(
        "<w:tbl><w:tblPr><w:tblW w:w=\"0\" w:type=\"auto\"/><w:tblBorders>{borders}</w:tblBorders></w:tblPr><w:tblGrid>{}</w:tblGrid>",
        "<w:gridCol w:w=\"1500\"/>".repeat(columns)
    );
    for row in rows {
        xml.push_str("<w:tr>");
        let cells = if row.is_empty() {
            vec![String::new()]
        } else {
            row.clone()
        };
        let last = cells.len() - 1;
        for (index, cell) in cells.iter().enumerate() {
            let span = if index == last && cells.len() < columns {
                format!("<w:gridSpan w:val=\"{}\"/>", columns - cells.len() + 1)
            } else {
                String::new()
            };
            xml.push_str(&format!(
                "<w:tc><w:tcPr><w:tcW w:w=\"0\" w:type=\"auto\"/>{span}</w:tcPr>"
            ));
            for paragraph in cell.split('\n') {
                xml.push_str(&paragraph_xml(paragraph));
            }
            xml.push_str("</w:tc>");
        }
        xml.push_str("</w:tr>");
    }
    xml.push_str("</w:tbl>");
    xml
}

/// Простий `.docx` з блоків: абзаци й таблиці з рамками, без іншого оформлення.
pub fn blocks_to_docx(blocks: &[Block]) -> Result<Vec<u8>, ExcelFormError> {
    use zip::{write::SimpleFileOptions, ZipWriter};
    let mut body = String::new();
    let mut previous_table = false;
    for block in blocks {
        match block {
            Block::Paragraph(text) => {
                body.push_str(&paragraph_xml(text));
                previous_table = false;
            }
            Block::Table(rows) => {
                if previous_table {
                    body.push_str("<w:p/>");
                }
                body.push_str(&table_xml(rows));
                previous_table = true;
            }
        }
    }
    let document = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>{body}<w:p/>\
<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1134\" w:right=\"850\" w:bottom=\"1134\" w:left=\"1701\" w:header=\"708\" w:footer=\"708\" w:gutter=\"0\"/></w:sectPr></w:body></w:document>"
    );
    let parts: [(&str, String); 3] = [
        (
            "[Content_Types].xml",
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>".to_owned(),
        ),
        (
            "_rels/.rels",
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>".to_owned(),
        ),
        ("word/document.xml", document),
    ];
    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (name, content) in parts {
        writer
            .start_file(name, options)
            .map_err(|error| bad(&error.to_string()))?;
        writer
            .write_all(content.as_bytes())
            .map_err(|error| bad(&error.to_string()))?;
    }
    Ok(writer
        .finish()
        .map_err(|error| bad(&error.to_string()))?
        .into_inner())
}

/// `.doc` → `.docx` у пам'яті: текст і таблиці без оформлення.
pub fn doc_to_docx(bytes: &[u8]) -> Result<Vec<u8>, ExcelFormError> {
    blocks_to_docx(&read_blocks(bytes)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Ручна перевірка на файлі поза репозиторієм: `EW_DOC=/шлях/до.doc cargo test doc_binary -- --nocapture`.
    #[test]
    fn reads_local_doc_when_given() {
        let Ok(path) = std::env::var("EW_DOC") else {
            return;
        };
        let bytes = std::fs::read(&path).unwrap();
        let blocks = read_blocks(&bytes).unwrap();
        for block in &blocks {
            match block {
                Block::Paragraph(text) => println!("P: {text}"),
                Block::Table(rows) => {
                    println!("T: {} рядків", rows.len());
                    for row in rows.iter().take(8) {
                        println!("   {:?}", row);
                    }
                }
            }
        }
        if let Ok(out) = std::env::var("EW_DOCX_OUT") {
            std::fs::write(out, doc_to_docx(&bytes).unwrap()).unwrap();
        }
    }
}
