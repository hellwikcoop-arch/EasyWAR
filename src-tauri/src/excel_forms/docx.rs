//! Таблиця в документі Word (`.docx`): читання й «знімок за дату» з шаблону.
//!
//! `.doc` (Word 97–2003) сюди приходить уже перетвореним у `.docx` у пам'яті
//! (`doc_binary::doc_to_docx`): EasyWAR його читає, а знімки й копії зберігає новими
//! файлами `.docx`; сам `.doc` ніколи не змінюється. Правиться лише `word/document.xml`,
//! решта частин без змін.

use super::xlsx_patch::{escape_xml, read_entries, write_entries};
use super::ExcelFormError;
use chrono::NaiveDate;
use regex::Regex;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocTable {
    /// Рядки таблиці, у кожному — тексти клітинок (абзаци через `\n`).
    pub rows: Vec<Vec<String>>,
    /// Дата «станом на …» з тексту до таблиці, якщо знайдено.
    pub as_of: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocCellEdit {
    /// Рядок і клітинка з 0, як у `DocTable::rows`.
    pub row: usize,
    pub cell: usize,
    pub text: String,
}

/// Шлях частини в архіві без `/` на початку і з `/` замість `\\` (так пишуть деякі програми на Windows).
fn normalize_part(name: &str) -> String {
    name.replace('\\', "/").trim_start_matches('/').to_owned()
}

/// Основна частина документа: ціль зв'язку officeDocument з `_rels/.rels`, інакше `word/document.xml`
/// (без урахування регістру й виду скісних рисок), інакше будь-яка частина з коренем `<w:document`.
fn main_part_index(entries: &[super::xlsx_patch::Entry]) -> Option<usize> {
    let find = |target: &str| {
        let target = normalize_part(target).to_lowercase();
        entries
            .iter()
            .position(|entry| normalize_part(&entry.name).to_lowercase() == target)
    };
    if let Some(rels) = find("_rels/.rels") {
        let text = String::from_utf8_lossy(&entries[rels].bytes);
        let rel_re = Regex::new(r#"<Relationship\b[^>]*>"#).unwrap();
        let target_re = Regex::new(r#"\bTarget="([^"]+)""#).unwrap();
        for found in rel_re.find_iter(&text) {
            let tag = found.as_str();
            if !tag.contains("/officeDocument\"") {
                continue;
            }
            if let Some(target) = target_re.captures(tag).and_then(|c| c.get(1)) {
                if let Some(index) = find(target.as_str()) {
                    return Some(index);
                }
            }
        }
    }
    find("word/document.xml").or_else(|| {
        entries.iter().position(|entry| {
            normalize_part(&entry.name).to_lowercase().ends_with(".xml")
                && String::from_utf8_lossy(&entry.bytes[..entry.bytes.len().min(600)])
                    .contains("<w:document")
        })
    })
}

fn document_xml(
    bytes: &[u8],
) -> Result<(Vec<super::xlsx_patch::Entry>, usize, String), ExcelFormError> {
    let entries = read_entries(bytes).map_err(|error| match error {
        ExcelFormError::InvalidWorkbook(reason) => ExcelFormError::InvalidDocument(reason),
        other => other,
    })?;
    let index = main_part_index(&entries).ok_or_else(|| {
        let has = |prefix: &str| {
            entries.iter().any(|entry| {
                normalize_part(&entry.name)
                    .to_lowercase()
                    .starts_with(prefix)
            })
        };
        let what = if has("xl/") {
            "усередині книга Excel, а не документ Word — змініть розширення на .xlsx"
        } else if has("ppt/") {
            "усередині презентація PowerPoint, а не документ Word"
        } else {
            "у файлі немає тексту документа Word (word/document.xml)"
        };
        ExcelFormError::InvalidDocument(format!("це не документ .docx: {what}"))
    })?;
    let xml = String::from_utf8(entries[index].bytes.clone())
        .map_err(|_| ExcelFormError::InvalidDocument("document.xml не в UTF-8".to_owned()))?;
    Ok((entries, index, xml))
}

/// Межі елементів `<w:name>` верхнього рівня всередині `[from, to)` з урахуванням вкладеності.
fn spans(xml: &str, from: usize, to: usize, name: &str) -> Vec<(usize, usize)> {
    let open_re = Regex::new(&format!(
        r"<w:{name}(?:\s[^>]*)?>|</w:{name}>|<w:{name}\s*/>"
    ))
    .unwrap();
    let mut result = Vec::new();
    let mut depth = 0;
    let mut start = 0;
    for found in open_re.find_iter(&xml[from..to]) {
        let tag = found.as_str();
        let position = from + found.start();
        if tag.starts_with("</") {
            depth -= 1;
            if depth == 0 {
                result.push((start, from + found.end()));
            }
        } else if tag.ends_with("/>") {
            if depth == 0 {
                result.push((position, from + found.end()));
            }
        } else {
            if depth == 0 {
                start = position;
            }
            depth += 1;
        }
    }
    result
}

fn paragraph_text(xml: &str) -> String {
    let text_re = Regex::new(r"<w:t(?:\s[^>]*)?>([^<]*)</w:t>|<w:tab/>|<w:br/>").unwrap();
    text_re
        .captures_iter(xml)
        .map(|caps| match caps.get(1) {
            Some(text) => text
                .as_str()
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&quot;", "\"")
                .replace("&amp;", "&"),
            None if caps[0].starts_with("<w:tab") => "\t".to_owned(),
            None => "\n".to_owned(),
        })
        .collect()
}

fn cell_text(xml: &str, start: usize, end: usize) -> String {
    spans(xml, start, end, "p")
        .into_iter()
        .map(|(p_start, p_end)| paragraph_text(&xml[p_start..p_end]))
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_owned()
}

fn date_regex() -> Regex {
    Regex::new(r"(?i)станом\s+на\s+(\d{1,2}\.\d{1,2}\.\d{2,4})").unwrap()
}

/// Перша таблиця документа.
pub fn read_table(bytes: &[u8]) -> Result<DocTable, ExcelFormError> {
    let (_, _, xml) = document_xml(bytes)?;
    let body_end = xml.len();
    let table = spans(&xml, 0, body_end, "tbl")
        .into_iter()
        .next()
        .ok_or_else(|| ExcelFormError::InvalidDocument("у документі немає таблиці".to_owned()))?;
    let rows = spans(&xml, table.0 + 6, table.1, "tr")
        .into_iter()
        .map(|(r_start, r_end)| {
            spans(&xml, r_start + 5, r_end, "tc")
                .into_iter()
                .map(|(c_start, c_end)| cell_text(&xml, c_start, c_end))
                .collect()
        })
        .collect();
    let before: String = spans(&xml, 0, table.0, "p")
        .into_iter()
        .map(|(start, end)| paragraph_text(&xml[start..end]))
        .collect::<Vec<_>>()
        .join("\n");
    let as_of = date_regex()
        .captures(&before)
        .map(|caps| caps[1].to_owned());
    Ok(DocTable { rows, as_of })
}

fn rewrite_cell(cell_xml: &str, text: &str) -> String {
    let paragraphs = spans(cell_xml, 0, cell_xml.len(), "p");
    let Some((first_start, first_end)) = paragraphs.first().copied() else {
        return cell_xml.to_owned();
    };
    let last_end = paragraphs.last().map_or(first_end, |p| p.1);
    let first = &cell_xml[first_start..first_end];
    let ppr = Regex::new(r"(?s)<w:pPr>.*?</w:pPr>|<w:pPr/>")
        .unwrap()
        .find(first)
        .map(|m| m.as_str().to_owned())
        .unwrap_or_default();
    let rpr = Regex::new(r"(?s)<w:rPr>.*?</w:rPr>")
        .unwrap()
        .find(first)
        .map(|m| m.as_str().to_owned())
        .unwrap_or_default();
    let new_paragraphs: String = text
        .split('\n')
        .map(|line| {
            if line.is_empty() {
                format!("<w:p>{ppr}</w:p>")
            } else {
                format!(
                    "<w:p>{ppr}<w:r>{rpr}<w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>",
                    escape_xml(line)
                )
            }
        })
        .collect();
    format!(
        "{}{}{}",
        &cell_xml[..first_start],
        new_paragraphs,
        &cell_xml[last_end..]
    )
}

/// Новий документ з шаблону: правки клітинок першої таблиці й нова дата «станом на».
/// Повертає байти й ознаку, чи вдалося замінити дату.
pub fn snapshot(
    template: &[u8],
    date: Option<NaiveDate>,
    edits: &[DocCellEdit],
) -> Result<(Vec<u8>, bool), ExcelFormError> {
    let (mut entries, index, xml) = document_xml(template)?;
    let table = spans(&xml, 0, xml.len(), "tbl")
        .into_iter()
        .next()
        .ok_or_else(|| ExcelFormError::InvalidDocument("у документі немає таблиці".to_owned()))?;
    let rows = spans(&xml, table.0 + 6, table.1, "tr");
    let mut replacements: Vec<(usize, usize, String)> = Vec::new();
    for edit in edits {
        let (r_start, r_end) = *rows
            .get(edit.row)
            .ok_or_else(|| ExcelFormError::InvalidValue(format!("немає рядка {}", edit.row + 1)))?;
        let cells = spans(&xml, r_start + 5, r_end, "tc");
        let (c_start, c_end) = *cells.get(edit.cell).ok_or_else(|| {
            ExcelFormError::InvalidValue(format!(
                "немає клітинки {} у рядку {}",
                edit.cell + 1,
                edit.row + 1
            ))
        })?;
        replacements.push((
            c_start,
            c_end,
            rewrite_cell(&xml[c_start..c_end], &edit.text),
        ));
    }
    let mut date_replaced = false;
    if let Some(date) = date {
        // Дата міняється лише якщо вона ціла в одному <w:t> до таблиці.
        let t_re = Regex::new(r"<w:t(?:\s[^>]*)?>([^<]*)</w:t>").unwrap();
        let full = date_regex();
        let lone_date = Regex::new(r"^\s*\d{1,2}\.\d{1,2}\.\d{2,4}").unwrap();
        let any_date = Regex::new(r"\d{1,2}\.\d{1,2}\.\d{2,4}").unwrap();
        let mut previous_has_stanom = false;
        for caps in t_re.captures_iter(&xml[..table.0]) {
            let inner = caps.get(1).unwrap();
            let text = inner.as_str();
            let target = if full.is_match(text) {
                full.captures(text)
                    .and_then(|c| c.get(1))
                    .map(|m| (m.start(), m.end()))
            } else if previous_has_stanom && lone_date.is_match(text) {
                any_date.find(text).map(|m| (m.start(), m.end()))
            } else {
                None
            };
            if let Some((start, end)) = target {
                let old = &text[start..end];
                let format = if old.len() <= 8 {
                    "%d.%m.%y"
                } else {
                    "%d.%m.%Y"
                };
                replacements.push((
                    inner.start() + start,
                    inner.start() + end,
                    date.format(format).to_string(),
                ));
                date_replaced = true;
                break;
            }
            previous_has_stanom = text.to_lowercase().trim_end().ends_with("станом на");
        }
    }
    replacements.sort_by_key(|item| item.0);
    let mut out = String::with_capacity(xml.len());
    let mut cursor = 0;
    for (start, end, text) in replacements {
        if start < cursor {
            return Err(ExcelFormError::InvalidValue(
                "дві правки однієї клітинки".to_owned(),
            ));
        }
        out.push_str(&xml[cursor..start]);
        out.push_str(&text);
        cursor = end;
    }
    out.push_str(&xml[cursor..]);
    entries[index].bytes = out.into_bytes();
    Ok((write_entries(&entries)?, date_replaced))
}

#[cfg(test)]
pub(crate) fn synthetic_docx() -> Vec<u8> {
    use std::io::{Cursor, Write};
    use zip::{write::SimpleFileOptions, ZipWriter};
    let cell = |text: &str| {
        format!("<w:tc><w:tcPr><w:tcW w:w=\"1000\" w:type=\"dxa\"/></w:tcPr><w:p><w:pPr><w:jc w:val=\"center\"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>{text}</w:t></w:r></w:p></w:tc>")
    };
    let row = |cells: &[&str]| {
        format!(
            "<w:tr>{}</w:tr>",
            cells.iter().map(|c| cell(c)).collect::<String>()
        )
    };
    let document = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>\
<w:p><w:r><w:t>Гриф (синтетичний)</w:t></w:r></w:p>\
<w:p><w:r><w:t xml:space=\"preserve\">Таблиця комісування станом на </w:t></w:r><w:r><w:t>01.12.2026</w:t></w:r></w:p>\
<w:tbl><w:tblPr/>{}{}{}</w:tbl><w:p/><w:sectPr/></w:body></w:document>",
        row(&["№", "ПІБ", "ВЛК"]),
        row(&["1", "Тестенко І.І.", "КрП: 01.01.2026"]),
        row(&["2", "Пробний П.П.", ""]),
    );
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default();
    zip.start_file("[Content_Types].xml", options).unwrap();
    zip.write_all(b"<?xml version=\"1.0\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>").unwrap();
    zip.start_file("word/document.xml", options).unwrap();
    zip.write_all(document.as_bytes()).unwrap();
    zip.start_file("word/styles.xml", options).unwrap();
    zip.write_all(b"<w:styles/>").unwrap();
    zip.finish().unwrap().into_inner()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repack(bytes: &[u8], rename: impl Fn(&str) -> String, extra: &[(&str, &str)]) -> Vec<u8> {
        use std::io::{Cursor, Write};
        use zip::{write::SimpleFileOptions, ZipWriter};
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for entry in read_entries(bytes).unwrap() {
            zip.start_file(rename(&entry.name), SimpleFileOptions::default())
                .unwrap();
            zip.write_all(&entry.bytes).unwrap();
        }
        for (name, text) in extra {
            zip.start_file(*name, SimpleFileOptions::default()).unwrap();
            zip.write_all(text.as_bytes()).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn finds_main_part_by_relationship_or_windows_path() {
        let bytes = synthetic_docx();
        let moved = repack(
            &bytes,
            |name| name.replace("word/document.xml", "word/document2.xml"),
            &[("_rels/.rels", "<Relationships><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"/word/document2.xml\"/></Relationships>")],
        );
        assert_eq!(read_table(&moved).unwrap().rows.len(), 3);
        let windows = repack(&bytes, |name| name.replace('/', "\\"), &[]);
        assert_eq!(read_table(&windows).unwrap().rows.len(), 3);
        let (out, _) = snapshot(&windows, None, &[]).unwrap();
        assert_eq!(read_table(&out).unwrap().rows.len(), 3);
        let excel = {
            use std::io::{Cursor, Write};
            use zip::{write::SimpleFileOptions, ZipWriter};
            let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
            zip.start_file("xl/workbook.xml", SimpleFileOptions::default())
                .unwrap();
            zip.write_all(b"<workbook/>").unwrap();
            zip.finish().unwrap().into_inner()
        };
        let error = read_table(&excel).unwrap_err().to_string();
        assert!(error.contains("змініть розширення на .xlsx"), "{error}");
    }

    #[test]
    fn reads_table_and_makes_dated_snapshot() {
        let bytes = synthetic_docx();
        let table = read_table(&bytes).unwrap();
        assert_eq!(table.rows.len(), 3);
        assert_eq!(table.rows[1], vec!["1", "Тестенко І.І.", "КрП: 01.01.2026"]);
        assert_eq!(table.as_of.as_deref(), Some("01.12.2026"));
        let (out, replaced) = snapshot(
            &bytes,
            NaiveDate::from_ymd_opt(2026, 12, 5),
            &[DocCellEdit {
                row: 2,
                cell: 2,
                text: "КрП: 02.12.2026\nКрБЗ: 03.12.2026".into(),
            }],
        )
        .unwrap();
        assert!(replaced);
        let table = read_table(&out).unwrap();
        assert_eq!(table.rows[2][2], "КрП: 02.12.2026\nКрБЗ: 03.12.2026");
        assert_eq!(table.rows[1][2], "КрП: 01.01.2026");
        let entries = read_entries(&out).unwrap();
        let xml = String::from_utf8(
            entries
                .iter()
                .find(|e| e.name == "word/document.xml")
                .unwrap()
                .bytes
                .clone(),
        )
        .unwrap();
        assert!(xml.contains("05.12.2026"));
        assert!(
            xml.contains("<w:jc w:val=\"center\"/>"),
            "оформлення абзацу збережено"
        );
        assert_eq!(
            entries
                .iter()
                .find(|e| e.name == "word/styles.xml")
                .unwrap()
                .bytes,
            b"<w:styles/>"
        );
        assert!(matches!(
            snapshot(
                &bytes,
                None,
                &[DocCellEdit {
                    row: 9,
                    cell: 0,
                    text: "x".into()
                }]
            ),
            Err(ExcelFormError::InvalidValue(_))
        ));
    }
}
