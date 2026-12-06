//! Хірургічна правка клітинок у наявному `.xlsx` користувача.
//!
//! Змінюються лише потрібні `<c>` в одному аркуші: стиль клітинки (`s`) лишається,
//! текст пишеться як `inlineStr` (без `sharedStrings.xml`), число — як `<v>`.
//! Клітинки з формулами не змінюються ніколи. Якщо в книзі є формули, Excel
//! отримує прапорець перерахунку при відкритті, а `calcChain.xml` вилучається.
//! Усі інші частини пакета (стилі, об'єднання, області друку, малюнки,
//! `printerSettings`, макроси) переносяться без змін.

use super::ExcelFormError;
use crate::xlsx_import::{ZipBudget, ZipLimits, ZipPartError};
use regex::Regex;
use std::collections::{BTreeMap, HashMap};
use std::io::{Cursor, Write};
use std::sync::OnceLock;
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

/// Значення, яке записується в клітинку.
#[derive(Clone, Debug, PartialEq)]
pub enum CellWrite {
    /// Прибрати значення, стиль (межі, заливка) лишається.
    Empty,
    /// Число; дата пишеться як серійне число Excel зі стилем клітинки.
    Number(f64),
    /// Текст.
    Text(String),
}

/// Правка однієї клітинки; рядок і стовпець рахуються з 1.
#[derive(Clone, Debug, PartialEq)]
pub struct CellEdit {
    pub row: u32,
    pub col: u32,
    pub value: CellWrite,
}

#[derive(Clone, Debug)]
pub(crate) struct Entry {
    pub name: String,
    pub bytes: Vec<u8>,
    pub compression: CompressionMethod,
    pub unix_mode: Option<u32>,
    pub is_directory: bool,
}

/// Що відомо про клітинку в XML аркуша.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct RawCell {
    pub style: Option<String>,
    pub has_formula: bool,
}

pub(crate) fn read_entries(bytes: &[u8]) -> Result<Vec<Entry>, ExcelFormError> {
    let mut archive = ZipArchive::new(Cursor::new(bytes))
        .map_err(|error| ExcelFormError::InvalidWorkbook(error.to_string()))?;
    let mut budget = ZipBudget::new(ZipLimits::DEFAULT);
    let mut entries = Vec::with_capacity(archive.len());
    let mut seen = HashMap::new();
    for index in 0..archive.len() {
        let mut file = archive
            .by_index(index)
            .map_err(|error| ExcelFormError::InvalidWorkbook(error.to_string()))?;
        if !matches!(
            file.compression(),
            CompressionMethod::Stored | CompressionMethod::Deflated
        ) {
            return Err(ExcelFormError::InvalidWorkbook(
                "непідтримуваний спосіб стиснення частини".to_owned(),
            ));
        }
        let name = file
            .name()
            .map_err(|error| ExcelFormError::InvalidWorkbook(error.to_string()))?
            .into_owned();
        if seen.insert(name.clone(), index).is_some() {
            return Err(ExcelFormError::InvalidWorkbook(format!(
                "повторна частина {name}"
            )));
        }
        let mut contents = Vec::new();
        if !file.is_dir() {
            budget
                .read_part(&name, &mut file, Some(&mut contents))
                .map_err(|error| match error {
                    ZipPartError::Limit(limit) => {
                        ExcelFormError::InvalidWorkbook(limit.to_string())
                    }
                    ZipPartError::Io(error) => ExcelFormError::Io(error.to_string()),
                })?;
        }
        entries.push(Entry {
            name,
            bytes: contents,
            compression: file.compression(),
            unix_mode: file.unix_mode(),
            is_directory: file.is_dir(),
        });
    }
    Ok(entries)
}

pub(crate) fn write_entries(entries: &[Entry]) -> Result<Vec<u8>, ExcelFormError> {
    let zip_error = |error: zip::result::ZipError| ExcelFormError::Io(error.to_string());
    let mut archive = ZipWriter::new(Cursor::new(Vec::new()));
    for entry in entries {
        let mut options = SimpleFileOptions::default().compression_method(entry.compression);
        if let Some(mode) = entry.unix_mode {
            options = options.unix_permissions(mode);
        }
        if entry.is_directory {
            archive
                .add_directory(&entry.name, options)
                .map_err(zip_error)?;
        } else {
            archive
                .start_file(&entry.name, options)
                .map_err(zip_error)?;
            archive
                .write_all(&entry.bytes)
                .map_err(|error| ExcelFormError::Io(error.to_string()))?;
        }
    }
    Ok(archive.finish().map_err(zip_error)?.into_inner())
}

pub(crate) fn text_of(entries: &[Entry], name: &str) -> Result<Option<String>, ExcelFormError> {
    entries
        .iter()
        .find(|entry| entry.name == name)
        .map(|entry| {
            String::from_utf8(entry.bytes.clone())
                .map_err(|_| ExcelFormError::InvalidWorkbook(format!("{name} не в UTF-8")))
        })
        .transpose()
}

fn attr_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r#"([A-Za-z_][\w:.\-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')"#).unwrap())
}

/// Атрибути тега в порядку появи; значення не розекрановані.
pub(crate) fn attributes(tag: &str) -> Vec<(String, String)> {
    attr_regex()
        .captures_iter(tag)
        .map(|caps| {
            let value = caps
                .get(2)
                .or_else(|| caps.get(3))
                .map_or("", |m| m.as_str());
            (caps[1].to_owned(), value.to_owned())
        })
        .collect()
}

pub(crate) fn attribute(tag: &str, name: &str) -> Option<String> {
    attributes(tag)
        .into_iter()
        .find(|(key, _)| {
            key == name || key.rsplit(':').next() == Some(name) && !key.starts_with("xmlns")
        })
        .map(|(_, value)| value)
}

pub(crate) fn unescape(value: &str) -> String {
    value
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

pub(crate) fn escape_xml(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\t' | '\n' | '\r' => out.push(ch),
            c if (c as u32) < 0x20 => {}
            c => out.push(c),
        }
    }
    out
}

/// Шлях частини аркуша (`xl/worksheets/sheet1.xml`) за назвою аркуша.
pub(crate) fn sheet_part_path(entries: &[Entry], sheet: &str) -> Result<String, ExcelFormError> {
    let workbook = text_of(entries, "xl/workbook.xml")?
        .ok_or_else(|| ExcelFormError::InvalidWorkbook("немає xl/workbook.xml".to_owned()))?;
    let rels = text_of(entries, "xl/_rels/workbook.xml.rels")?
        .ok_or_else(|| ExcelFormError::InvalidWorkbook("немає зв'язків книги".to_owned()))?;
    let sheet_re = Regex::new(r"<(?:\w+:)?sheet\b[^>]*>").unwrap();
    let relationship_id = sheet_re
        .find_iter(&workbook)
        .map(|m| m.as_str())
        .find(|tag| attribute(tag, "name").map(|name| unescape(&name)) == Some(sheet.to_owned()))
        .and_then(|tag| {
            attributes(tag)
                .into_iter()
                .find(|(key, _)| key.ends_with(":id"))
                .map(|(_, value)| value)
        })
        .ok_or_else(|| ExcelFormError::SheetNotFound(sheet.to_owned()))?;
    let rel_re = Regex::new(r"<(?:\w+:)?Relationship\b[^>]*>").unwrap();
    let target = rel_re
        .find_iter(&rels)
        .map(|m| m.as_str())
        .find(|tag| attribute(tag, "Id").as_deref() == Some(relationship_id.as_str()))
        .and_then(|tag| attribute(tag, "Target"))
        .ok_or_else(|| ExcelFormError::InvalidWorkbook("немає зв'язку аркуша".to_owned()))?;
    let target = unescape(&target);
    let path = if let Some(absolute) = target.strip_prefix('/') {
        absolute.to_owned()
    } else {
        let mut parts: Vec<&str> = vec!["xl"];
        for part in target.split('/') {
            match part {
                "" | "." => {}
                ".." => {
                    parts.pop();
                }
                other => parts.push(other),
            }
        }
        parts.join("/")
    };
    if !entries.iter().any(|entry| entry.name == path) {
        return Err(ExcelFormError::InvalidWorkbook(format!(
            "немає частини {path}"
        )));
    }
    Ok(path)
}

pub(crate) fn column_letters(mut column: u32) -> String {
    let mut letters = Vec::new();
    while column > 0 {
        let rem = (column - 1) % 26;
        letters.push(b'A' + rem as u8);
        column = (column - 1) / 26;
    }
    letters.reverse();
    String::from_utf8(letters).unwrap_or_default()
}

pub(crate) fn cell_reference(row: u32, col: u32) -> String {
    format!("{}{}", column_letters(col), row)
}

/// Розбирає `AB12` на (рядок, стовпець), обидва з 1.
pub(crate) fn parse_reference(reference: &str) -> Option<(u32, u32)> {
    let reference = reference.trim().trim_start_matches('$');
    let split = reference.find(|c: char| c.is_ascii_digit())?;
    let (letters, digits) = reference.split_at(split);
    let letters = letters.trim_end_matches('$');
    if letters.is_empty() || !letters.chars().all(|c| c.is_ascii_alphabetic()) {
        return None;
    }
    let mut col = 0u32;
    for ch in letters.chars() {
        col = col
            .checked_mul(26)?
            .checked_add(ch.to_ascii_uppercase() as u32 - 'A' as u32 + 1)?;
    }
    let row: u32 = digits.parse().ok()?;
    (row > 0 && col > 0).then_some((row, col))
}

/// Знаходить елемент `<prefix:name …>` із межею слова; повертає (початок, кінець тега).
pub(crate) fn find_tag(xml: &str, from: usize, prefix: &str, name: &str) -> Option<(usize, usize)> {
    let needle = format!("<{prefix}{name}");
    let mut position = from;
    while let Some(found) = xml[position..].find(&needle) {
        let start = position + found;
        let after = start + needle.len();
        let next = xml[after..].chars().next()?;
        if next.is_whitespace() || next == '>' || next == '/' {
            let end = after + xml[after..].find('>')? + 1;
            return Some((start, end));
        }
        position = after;
    }
    None
}

/// Межі елемента з тегом `[start, tag_end)`: кінець елемента (після закривального тега).
pub(crate) fn element_end(
    xml: &str,
    start: usize,
    tag_end: usize,
    prefix: &str,
    name: &str,
) -> Option<usize> {
    if xml[start..tag_end].ends_with("/>") {
        return Some(tag_end);
    }
    let close = format!("</{prefix}{name}>");
    xml[tag_end..]
        .find(&close)
        .map(|found| tag_end + found + close.len())
}

pub(crate) fn sheet_prefix(xml: &str) -> String {
    let re = Regex::new(r"<(\w+:)?sheetData\b").unwrap();
    re.captures(xml)
        .and_then(|caps| caps.get(1).map(|m| m.as_str().to_owned()))
        .unwrap_or_default()
}

pub(crate) struct RowSpan {
    pub(crate) number: u32,
    pub(crate) start: usize,
    pub(crate) tag_end: usize,
    pub(crate) end: usize,
}

pub(crate) fn rows_of(xml: &str, prefix: &str, data_start: usize, data_end: usize) -> Vec<RowSpan> {
    let mut rows = Vec::new();
    let mut position = data_start;
    while let Some((start, tag_end)) = find_tag(xml, position, prefix, "row") {
        if start >= data_end {
            break;
        }
        let Some(end) = element_end(xml, start, tag_end, prefix, "row") else {
            break;
        };
        let number = attribute(&xml[start..tag_end], "r")
            .and_then(|value| value.parse().ok())
            .unwrap_or(rows.last().map_or(1, |row: &RowSpan| row.number + 1));
        rows.push(RowSpan {
            number,
            start,
            tag_end,
            end,
        });
        position = end;
    }
    rows
}

pub(crate) struct CellSpan {
    pub(crate) col: u32,
    pub(crate) start: usize,
    pub(crate) tag_end: usize,
    pub(crate) end: usize,
}

pub(crate) fn cells_of(xml: &str, prefix: &str, row: &RowSpan) -> Vec<CellSpan> {
    let mut cells = Vec::new();
    if row.tag_end == row.end {
        return cells;
    }
    let mut position = row.tag_end;
    let mut next_col = 1;
    while let Some((start, tag_end)) = find_tag(xml, position, prefix, "c") {
        if start >= row.end {
            break;
        }
        let Some(end) = element_end(xml, start, tag_end, prefix, "c") else {
            break;
        };
        let col = attribute(&xml[start..tag_end], "r")
            .and_then(|value| parse_reference(&value))
            .map_or(next_col, |(_, col)| col);
        next_col = col + 1;
        cells.push(CellSpan {
            col,
            start,
            tag_end,
            end,
        });
        position = end;
    }
    cells
}

pub(crate) fn sheet_data_bounds(xml: &str, prefix: &str) -> Result<(usize, usize), ExcelFormError> {
    let (start, tag_end) = find_tag(xml, 0, prefix, "sheetData")
        .ok_or_else(|| ExcelFormError::InvalidWorkbook("аркуш без sheetData".to_owned()))?;
    if xml[start..tag_end].ends_with("/>") {
        return Ok((tag_end, tag_end));
    }
    let close = format!("</{prefix}sheetData>");
    let end = xml[tag_end..]
        .find(&close)
        .map(|found| tag_end + found)
        .ok_or_else(|| ExcelFormError::InvalidWorkbook("незакритий sheetData".to_owned()))?;
    Ok((tag_end, end))
}

/// Стилі та ознака формули для кожної наявної клітинки аркуша.
pub fn sheet_raw_cells(
    bytes: &[u8],
    sheet: &str,
) -> Result<BTreeMap<(u32, u32), RawCell>, ExcelFormError> {
    let entries = read_entries(bytes)?;
    let path = sheet_part_path(&entries, sheet)?;
    let xml = text_of(&entries, &path)?.unwrap_or_default();
    let prefix = sheet_prefix(&xml);
    let (data_start, data_end) = sheet_data_bounds(&xml, &prefix)?;
    let mut cells = BTreeMap::new();
    for row in rows_of(&xml, &prefix, data_start, data_end) {
        for cell in cells_of(&xml, &prefix, &row) {
            let tag = &xml[cell.start..cell.tag_end];
            let body = &xml[cell.tag_end..cell.end];
            cells.insert(
                (row.number, cell.col),
                RawCell {
                    style: attribute(tag, "s"),
                    has_formula: find_tag(body, 0, &prefix, "f").is_some(),
                },
            );
        }
    }
    Ok(cells)
}

fn format_number(value: f64) -> Result<String, ExcelFormError> {
    if !value.is_finite() {
        return Err(ExcelFormError::InvalidValue("число поза межами".to_owned()));
    }
    Ok(format!("{value}"))
}

fn build_cell(
    prefix: &str,
    old_tag: Option<&str>,
    row: u32,
    col: u32,
    value: &CellWrite,
) -> Result<String, ExcelFormError> {
    let reference = cell_reference(row, col);
    let mut attrs = String::new();
    attrs.push_str(&format!(" r=\"{reference}\""));
    if let Some(tag) = old_tag {
        for (key, raw) in attributes(tag) {
            if matches!(key.as_str(), "r" | "t" | "cm" | "vm") {
                continue;
            }
            attrs.push_str(&format!(" {key}=\"{raw}\""));
        }
    }
    Ok(match value {
        CellWrite::Empty => format!("<{prefix}c{attrs}/>"),
        CellWrite::Number(number) => {
            format!("<{prefix}c{attrs}><{prefix}v>{}</{prefix}v></{prefix}c>", format_number(*number)?)
        }
        CellWrite::Text(text) if text.is_empty() => format!("<{prefix}c{attrs}/>"),
        CellWrite::Text(text) => format!(
            "<{prefix}c{attrs} t=\"inlineStr\"><{prefix}is><{prefix}t xml:space=\"preserve\">{}</{prefix}t></{prefix}is></{prefix}c>",
            escape_xml(text)
        ),
    })
}

fn patch_sheet_xml(xml: &str, edits: &[CellEdit]) -> Result<String, ExcelFormError> {
    let prefix = sheet_prefix(xml);
    let mut by_row: BTreeMap<u32, BTreeMap<u32, &CellWrite>> = BTreeMap::new();
    for edit in edits {
        if edit.row == 0 || edit.col == 0 || edit.row > 1_048_576 || edit.col > 16_384 {
            return Err(ExcelFormError::InvalidValue(format!(
                "клітинка поза аркушем: рядок {}, стовпець {}",
                edit.row, edit.col
            )));
        }
        by_row
            .entry(edit.row)
            .or_default()
            .insert(edit.col, &edit.value);
    }
    let (data_start, data_end) = sheet_data_bounds(xml, &prefix)?;
    let rows = rows_of(xml, &prefix, data_start, data_end);
    // Збираємо заміни як (початок, кінець, новий текст) і застосовуємо з кінця.
    let mut replacements: Vec<(usize, usize, String)> = Vec::new();
    let spans_re = Regex::new(r#"\s+spans\s*=\s*"[^"]*""#).unwrap();
    for (row_number, row_edits) in &by_row {
        if let Some(row) = rows.iter().find(|row| row.number == *row_number) {
            let cells = cells_of(xml, &prefix, row);
            let mut inserts: Vec<(u32, String)> = Vec::new();
            for (col, value) in row_edits {
                if let Some(cell) = cells.iter().find(|cell| cell.col == *col) {
                    let body = &xml[cell.tag_end..cell.end];
                    if find_tag(body, 0, &prefix, "f").is_some() {
                        return Err(ExcelFormError::FormulaCell(cell_reference(
                            *row_number,
                            *col,
                        )));
                    }
                    let new_cell = build_cell(
                        &prefix,
                        Some(&xml[cell.start..cell.tag_end]),
                        *row_number,
                        *col,
                        value,
                    )?;
                    replacements.push((cell.start, cell.end, new_cell));
                } else if **value != CellWrite::Empty {
                    let row_tag = &xml[row.start..row.tag_end];
                    let style = (attribute(row_tag, "customFormat").as_deref() == Some("1"))
                        .then(|| attribute(row_tag, "s"))
                        .flatten();
                    let template = style.map(|s| format!("<c s=\"{s}\">"));
                    let new_cell =
                        build_cell(&prefix, template.as_deref(), *row_number, *col, value)?;
                    inserts.push((*col, new_cell));
                }
            }
            if !inserts.is_empty() {
                if row.tag_end == row.end {
                    // <row …/> → <row …>cells</row>
                    let open = xml[row.start..row.tag_end]
                        .trim_end_matches("/>")
                        .trim_end()
                        .to_owned()
                        + ">";
                    let body: String = inserts.iter().map(|(_, cell)| cell.as_str()).collect();
                    replacements.push((row.start, row.end, format!("{open}{body}</{prefix}row>")));
                } else {
                    for (col, new_cell) in inserts {
                        let position = cells
                            .iter()
                            .find(|cell| cell.col > col)
                            .map_or(row.end - format!("</{prefix}row>").len(), |cell| cell.start);
                        replacements.push((position, position, new_cell));
                    }
                }
                // Атрибут spans лише підказка; при розширенні рядка його краще прибрати.
                let row_tag = &xml[row.start..row.tag_end];
                if row.tag_end != row.end && row_tag.contains("spans=") {
                    let cleaned = spans_re.replace(row_tag, "").into_owned();
                    replacements.push((row.start, row.tag_end, cleaned));
                }
            }
        } else {
            let cells: Vec<String> = row_edits
                .iter()
                .filter(|(_, value)| ***value != CellWrite::Empty)
                .map(|(col, value)| build_cell(&prefix, None, *row_number, *col, value))
                .collect::<Result<_, _>>()?;
            if cells.is_empty() {
                continue;
            }
            let new_row = format!(
                "<{prefix}row r=\"{row_number}\">{}</{prefix}row>",
                cells.concat()
            );
            let position = rows
                .iter()
                .find(|row| row.number > *row_number)
                .map_or(data_end, |row| row.start);
            if data_start == data_end && xml[..data_start].ends_with("/>") {
                return Err(ExcelFormError::InvalidWorkbook(
                    "порожній аркуш без рядків".to_owned(),
                ));
            }
            replacements.push((position, position, new_row));
        }
    }
    // Однакові позиції вставки зберігають порядок стовпців: сортуємо стабільно за початком.
    replacements.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.cmp(&b.1)));
    let mut out = String::with_capacity(xml.len() + 256);
    let mut cursor = 0;
    for (start, end, text) in replacements {
        if start < cursor {
            // Заміна тега рядка й вставка в нього не перетинаються: тег закінчується до клітинок.
            return Err(ExcelFormError::InvalidWorkbook(
                "перетин правок аркуша".to_owned(),
            ));
        }
        out.push_str(&xml[cursor..start]);
        out.push_str(&text);
        cursor = end;
    }
    out.push_str(&xml[cursor..]);
    Ok(out)
}

pub(crate) fn workbook_has_formulas(entries: &[Entry]) -> bool {
    entries.iter().any(|entry| {
        entry.name.starts_with("xl/worksheets/")
            && entry.name.ends_with(".xml")
            && std::str::from_utf8(&entry.bytes)
                .map(|xml| {
                    let prefix = sheet_prefix(xml);
                    find_tag(xml, 0, &prefix, "f").is_some()
                })
                .unwrap_or(false)
    })
}

pub(crate) fn set_full_calc_on_load(workbook: &str) -> String {
    let calc = Regex::new(r"<(\w+:)?calcPr\b[^>]*?/?>").unwrap();
    if let Some(found) = calc.find(workbook) {
        let tag = found.as_str();
        let without = Regex::new(r#"\s+fullCalcOnLoad\s*=\s*"[^"]*""#)
            .unwrap()
            .replace(tag, "");
        let new_tag = if let Some(stripped) = without.strip_suffix("/>") {
            format!("{} fullCalcOnLoad=\"1\"/>", stripped.trim_end())
        } else {
            format!(
                "{} fullCalcOnLoad=\"1\">",
                without.trim_end_matches('>').trim_end()
            )
        };
        return format!(
            "{}{}{}",
            &workbook[..found.start()],
            new_tag,
            &workbook[found.end()..]
        );
    }
    let prefix = Regex::new(r"<(\w+:)?workbook\b")
        .unwrap()
        .captures(workbook)
        .and_then(|caps| caps.get(1).map(|m| m.as_str().to_owned()))
        .unwrap_or_default();
    let after = [
        "oleSize",
        "customWorkbookViews",
        "pivotCaches",
        "smartTagPr",
        "smartTagTypes",
        "webPublishing",
        "fileRecoveryPr",
        "webPublishObjects",
        "extLst",
    ];
    let position = after
        .iter()
        .filter_map(|name| find_tag(workbook, 0, &prefix, name).map(|(start, _)| start))
        .min()
        .or_else(|| workbook.rfind(&format!("</{prefix}workbook>")))
        .unwrap_or(workbook.len());
    format!(
        "{}<{prefix}calcPr fullCalcOnLoad=\"1\"/>{}",
        &workbook[..position],
        &workbook[position..]
    )
}

pub(crate) fn drop_calc_chain(entries: &mut Vec<Entry>) {
    let rel_re = Regex::new(r#"<(\w+:)?Relationship\b[^>]*calcChain[^>]*/>"#).unwrap();
    let override_re = Regex::new(r#"<(\w+:)?Override\b[^>]*calcChain\.xml[^>]*/>"#).unwrap();
    entries.retain(|entry| entry.name != "xl/calcChain.xml");
    for entry in entries.iter_mut() {
        if entry.name == "xl/_rels/workbook.xml.rels" {
            if let Ok(xml) = std::str::from_utf8(&entry.bytes) {
                entry.bytes = rel_re.replace_all(xml, "").into_owned().into_bytes();
            }
        } else if entry.name == "[Content_Types].xml" {
            if let Ok(xml) = std::str::from_utf8(&entry.bytes) {
                entry.bytes = override_re.replace_all(xml, "").into_owned().into_bytes();
            }
        }
    }
}

/// Записує `edits` у аркуш `sheet` і повертає нові байти книги.
pub fn patch_xlsx(
    bytes: &[u8],
    sheet: &str,
    edits: &[CellEdit],
) -> Result<Vec<u8>, ExcelFormError> {
    if edits.is_empty() {
        return Ok(bytes.to_vec());
    }
    let mut entries = read_entries(bytes)?;
    let path = sheet_part_path(&entries, sheet)?;
    let index = entries
        .iter()
        .position(|entry| entry.name == path)
        .ok_or_else(|| ExcelFormError::SheetNotFound(sheet.to_owned()))?;
    let xml = String::from_utf8(entries[index].bytes.clone())
        .map_err(|_| ExcelFormError::InvalidWorkbook("аркуш не в UTF-8".to_owned()))?;
    entries[index].bytes = patch_sheet_xml(&xml, edits)?.into_bytes();
    if workbook_has_formulas(&entries) {
        if let Some(workbook) = entries
            .iter_mut()
            .find(|entry| entry.name == "xl/workbook.xml")
        {
            let xml = String::from_utf8(workbook.bytes.clone()).map_err(|_| {
                ExcelFormError::InvalidWorkbook("workbook.xml не в UTF-8".to_owned())
            })?;
            workbook.bytes = set_full_calc_on_load(&xml).into_bytes();
        }
        drop_calc_chain(&mut entries);
    }
    write_entries(&entries)
}

/// Імена об'єднаних діапазонів і область друку аркуша з XML (для `.xlsx`).
pub(crate) fn print_area_last_row(bytes: &[u8], sheet: &str) -> Option<u32> {
    let entries = read_entries(bytes).ok()?;
    let workbook = text_of(&entries, "xl/workbook.xml").ok()??;
    let sheet_re = Regex::new(r"<(?:\w+:)?sheet\b[^>]*>").unwrap();
    let index = sheet_re.find_iter(&workbook).position(|m| {
        attribute(m.as_str(), "name").map(|name| unescape(&name)) == Some(sheet.to_owned())
    })?;
    let name_re =
        Regex::new(r"<(?:\w+:)?definedName\b([^>]*)>([^<]*)</(?:\w+:)?definedName>").unwrap();
    for caps in name_re.captures_iter(&workbook) {
        let tag = &caps[1];
        if attribute(tag, "name").as_deref() != Some("_xlnm.Print_Area") {
            continue;
        }
        if attribute(tag, "localSheetId").and_then(|value| value.parse::<usize>().ok())
            != Some(index)
        {
            continue;
        }
        let value = unescape(&caps[2]);
        let range = value.rsplit('!').next()?.split(',').next()?;
        let end = range.rsplit(':').next()?;
        return parse_reference(end).map(|(row, _)| row);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::excel_forms::synthetic::{workbook, SynthCell, SynthSheet};

    fn sample() -> Vec<u8> {
        workbook(&[
            SynthSheet {
                name: "Лист1",
                cells: vec![
                    SynthCell::text("B2", "Військова частина"),
                    SynthCell::text("C2", "Дислокація"),
                    SynthCell::text("B3", "А0001").styled(3),
                    SynthCell::number("D3", 10.5).styled(4),
                    SynthCell::empty("E3").styled(5),
                    SynthCell::formula("F3", "D3*2", 21.0),
                ],
                merges: vec!["B5:D5"],
                print_area: Some("$A$1:$H$10"),
            },
            SynthSheet {
                name: "Лист2",
                cells: vec![SynthCell::text("A1", "Гриф")],
                merges: vec![],
                print_area: None,
            },
        ])
    }

    #[test]
    fn patches_values_and_keeps_styles() {
        let bytes = sample();
        let out = patch_xlsx(
            &bytes,
            "Лист1",
            &[
                CellEdit {
                    row: 3,
                    col: 4,
                    value: CellWrite::Number(12.25),
                },
                CellEdit {
                    row: 3,
                    col: 5,
                    value: CellWrite::Text("55т <важко> & ok".into()),
                },
                CellEdit {
                    row: 4,
                    col: 2,
                    value: CellWrite::Text("новий рядок".into()),
                },
                CellEdit {
                    row: 3,
                    col: 7,
                    value: CellWrite::Text("G3".into()),
                },
                CellEdit {
                    row: 3,
                    col: 1,
                    value: CellWrite::Text("A3".into()),
                },
            ],
        )
        .unwrap();
        let raw = sheet_raw_cells(&out, "Лист1").unwrap();
        assert_eq!(raw[&(3, 4)].style.as_deref(), Some("4"));
        assert_eq!(raw[&(3, 5)].style.as_deref(), Some("5"));
        assert!(raw[&(3, 6)].has_formula);
        let grid = crate::excel_forms::workbook::read_sheet(&out, "Лист1").unwrap();
        assert_eq!(grid.text(3, 4), "12.25");
        assert_eq!(grid.text(3, 5), "55т <важко> & ok");
        assert_eq!(grid.text(4, 2), "новий рядок");
        assert_eq!(grid.text(3, 7), "G3");
        assert_eq!(grid.text(3, 1), "A3");
        assert_eq!(grid.text(3, 2), "А0001");
        // Порядок клітинок у рядку лишається зростаючим.
        let entries = read_entries(&out).unwrap();
        let xml = String::from_utf8(
            entries
                .iter()
                .find(|e| e.name == "xl/worksheets/sheet1.xml")
                .unwrap()
                .bytes
                .clone(),
        )
        .unwrap();
        let a = xml.find("r=\"A3\"").unwrap();
        let b = xml.find("r=\"B3\"").unwrap();
        let g = xml.find("r=\"G3\"").unwrap();
        assert!(a < b && b < g);
    }

    #[test]
    fn refuses_formula_cells() {
        let error = patch_xlsx(
            &sample(),
            "Лист1",
            &[CellEdit {
                row: 3,
                col: 6,
                value: CellWrite::Number(1.0),
            }],
        )
        .unwrap_err();
        assert!(matches!(error, ExcelFormError::FormulaCell(reference) if reference == "F3"));
    }

    #[test]
    fn untouched_parts_survive_byte_for_byte() {
        let bytes = sample();
        let out = patch_xlsx(
            &bytes,
            "Лист1",
            &[CellEdit {
                row: 3,
                col: 4,
                value: CellWrite::Empty,
            }],
        )
        .unwrap();
        let before = read_entries(&bytes).unwrap();
        let after = read_entries(&out).unwrap();
        for entry in &before {
            if entry.name == "xl/worksheets/sheet1.xml"
                || entry.name == "xl/workbook.xml"
                || entry.name.contains("calcChain")
                || entry.name == "[Content_Types].xml"
                || entry.name == "xl/_rels/workbook.xml.rels"
            {
                continue;
            }
            let same = after
                .iter()
                .find(|e| e.name == entry.name)
                .expect("частина зникла");
            assert_eq!(same.bytes, entry.bytes, "{} змінилася", entry.name);
        }
        let workbook = String::from_utf8(
            after
                .iter()
                .find(|e| e.name == "xl/workbook.xml")
                .unwrap()
                .bytes
                .clone(),
        )
        .unwrap();
        assert!(workbook.contains("fullCalcOnLoad=\"1\""));
        assert!(!after.iter().any(|e| e.name == "xl/calcChain.xml"));
        let types = String::from_utf8(
            after
                .iter()
                .find(|e| e.name == "[Content_Types].xml")
                .unwrap()
                .bytes
                .clone(),
        )
        .unwrap();
        assert!(!types.contains("calcChain"));
        let raw = sheet_raw_cells(&out, "Лист1").unwrap();
        assert_eq!(
            raw[&(3, 4)].style.as_deref(),
            Some("4"),
            "стиль порожньої клітинки лишився"
        );
        assert_eq!(print_area_last_row(&out, "Лист1"), Some(10));
        assert_eq!(print_area_last_row(&out, "Лист2"), None);
    }

    #[test]
    fn references_round_trip() {
        assert_eq!(parse_reference("AB12"), Some((12, 28)));
        assert_eq!(parse_reference("$C$5"), Some((5, 3)));
        assert_eq!(cell_reference(12, 28), "AB12");
        assert_eq!(column_letters(16384), "XFD");
        assert_eq!(parse_reference("12"), None);
    }
}
