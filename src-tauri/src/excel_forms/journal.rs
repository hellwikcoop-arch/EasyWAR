//! `Журнал оновлень.xlsx` у теці «Таблиць»: що EasyWAR сам вніс у таблиці теки
//! (оновлення EasyFLY від пілотів) і що не вніс та чому.
//!
//! Книгу створюємо з шапкою, якщо її немає; далі рядки лише дописуються в кінець
//! аркуша «Журнал» точковим записом (`xlsx_patch`), з копією попередньої версії в
//! історії журналу й атомарним записом. Журнал, відкритий в Excel, — відмова без
//! запису (інтерфейс тримає рядки в черзі й повторює пізніше).

use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};

use calamine::{open_workbook_auto_from_rs, Reader};
use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

use super::files::{atomic_write, ensure_not_open, lock_for_write, save_history_copy};
use super::xlsx_patch::{escape_xml, patch_xlsx, CellEdit, CellWrite};
use super::ExcelFormError;

/// Назва файла журналу в корені теки; у списку форм його не показуємо.
pub const JOURNAL_FILE_NAME: &str = "Журнал оновлень.xlsx";
pub const JOURNAL_SHEET: &str = "Журнал";
pub const JOURNAL_HEADER: [&str; 9] = [
    "Дата внесення",
    "Хто",
    "Звання",
    "Що",
    "Було",
    "Стало",
    "Файл",
    "Колектив",
    "Результат",
];
/// Більше рядків за один виклик не приймаємо: інтерфейс шле порціями.
pub const JOURNAL_BATCH_LIMIT: usize = 500;

/// Один рядок журналу; усі графи — текст, як їх показує інтерфейс.
#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct JournalRow {
    pub date: String,
    pub who: String,
    pub rank: String,
    pub what: String,
    pub before: String,
    pub after: String,
    pub file: String,
    pub collective: String,
    pub result: String,
}

impl JournalRow {
    fn cells(&self) -> [&str; 9] {
        [
            &self.date,
            &self.who,
            &self.rank,
            &self.what,
            &self.before,
            &self.after,
            &self.file,
            &self.collective,
            &self.result,
        ]
    }
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JournalOutcome {
    pub file_name: String,
    pub created: bool,
    pub appended: usize,
    /// Копія попередньої версії журналу; для щойно створеного — `None`.
    pub history_copy: Option<String>,
}

pub fn journal_path(dir: &Path) -> PathBuf {
    dir.join(JOURNAL_FILE_NAME)
}

/// Дописує `rows` у журнал теки `dir`, створюючи книгу з шапкою за потреби.
pub fn append_journal(dir: &Path, rows: &[JournalRow]) -> Result<JournalOutcome, ExcelFormError> {
    if rows.is_empty() {
        return Err(ExcelFormError::NothingToWrite);
    }
    if rows.len() > JOURNAL_BATCH_LIMIT {
        return Err(ExcelFormError::InvalidValue(format!(
            "за раз до {JOURNAL_BATCH_LIMIT} рядків журналу"
        )));
    }
    let path = journal_path(dir);
    let _lock = lock_for_write(&path)?;
    let created = !path.exists();
    let (bytes, history_copy) = if created {
        (new_journal_workbook(), None)
    } else {
        ensure_not_open(&path)?;
        let bytes = std::fs::read(&path).map_err(|error| ExcelFormError::Io(error.to_string()))?;
        let copy = save_history_copy(
            &path,
            &bytes,
            &serde_json::json!({ "reason": "journal-append", "rows": rows.len() }),
        )?;
        let copy = copy
            .file_name()
            .map(|name| name.to_string_lossy().into_owned());
        (bytes, copy)
    };
    let next = last_used_row(&bytes)? + 1;
    let edits: Vec<CellEdit> = rows
        .iter()
        .enumerate()
        .flat_map(|(offset, row)| {
            let number = next + offset as u32;
            row.cells()
                .into_iter()
                .enumerate()
                .filter(|(_, text)| !text.trim().is_empty())
                .map(move |(col, text)| CellEdit {
                    row: number,
                    col: col as u32 + 1,
                    value: CellWrite::Text(clean(text)),
                })
        })
        .collect();
    let patched = patch_xlsx(&bytes, JOURNAL_SHEET, &edits)?;
    atomic_write(&path, &patched)?;
    Ok(JournalOutcome {
        file_name: JOURNAL_FILE_NAME.to_owned(),
        created,
        appended: rows.len(),
        history_copy,
    })
}

/// Керівні символи XML 1.0 не допускає; табуляції й переноси лишаємо.
fn clean(text: &str) -> String {
    text.chars()
        .filter(|ch| !ch.is_control() || matches!(ch, '\t' | '\n' | '\r'))
        .take(2000)
        .collect()
}

/// Номер останнього рядка аркуша «Журнал» з будь-яким значенням (1-based); шапка — 1.
fn last_used_row(bytes: &[u8]) -> Result<u32, ExcelFormError> {
    let mut book = open_workbook_auto_from_rs(Cursor::new(bytes.to_vec()))
        .map_err(|error| ExcelFormError::InvalidWorkbook(error.to_string()))?;
    let range = book
        .worksheet_range(JOURNAL_SHEET)
        .map_err(|_| ExcelFormError::SheetNotFound(JOURNAL_SHEET.to_owned()))?;
    Ok(range.end().map_or(1, |(row, _)| row + 1).max(1))
}

/// Нова книга журналу: один аркуш із жирною шапкою, закріпленою першим рядком.
pub fn new_journal_workbook() -> Vec<u8> {
    let header: String = JOURNAL_HEADER
        .iter()
        .enumerate()
        .map(|(index, title)| {
            let col = super::xlsx_patch::column_letters(index as u32 + 1);
            format!(
                "<c r=\"{col}1\" s=\"1\" t=\"inlineStr\"><is><t>{}</t></is></c>",
                escape_xml(title)
            )
        })
        .collect();
    let widths = [18, 24, 16, 22, 16, 16, 28, 22, 34];
    let cols: String = widths
        .iter()
        .enumerate()
        .map(|(index, width)| {
            let n = index + 1;
            format!("<col min=\"{n}\" max=\"{n}\" width=\"{width}\" customWidth=\"1\"/>")
        })
        .collect();
    let sheet = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\">\
<sheetViews><sheetView workbookViewId=\"0\"><pane ySplit=\"1\" topLeftCell=\"A2\" activePane=\"bottomLeft\" state=\"frozen\"/></sheetView></sheetViews>\
<cols>{cols}</cols><sheetData><row r=\"1\">{header}</row></sheetData></worksheet>"
    );
    let workbook = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\">\
<bookViews><workbookView/></bookViews><sheets><sheet name=\"{}\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>",
        escape_xml(JOURNAL_SHEET)
    );
    let styles = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\">\
<fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts>\
<fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills>\
<borders count=\"1\"><border><left/><right/><top/><bottom/><diagonal/></border></borders>\
<cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs>\
<cellXfs count=\"2\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/>\
<xf numFmtId=\"0\" fontId=\"1\" fillId=\"0\" borderId=\"0\" xfId=\"0\" applyFont=\"1\"/></cellXfs>\
<cellStyles count=\"1\"><cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/></cellStyles></styleSheet>";
    let parts: [(&str, String); 6] = [
        (
            "[Content_Types].xml",
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">\
<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>\
<Default Extension=\"xml\" ContentType=\"application/xml\"/>\
<Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/>\
<Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/>\
<Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/></Types>"
                .to_owned(),
        ),
        (
            "_rels/.rels",
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">\
<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>"
                .to_owned(),
        ),
        ("xl/workbook.xml", workbook),
        (
            "xl/_rels/workbook.xml.rels",
            "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\
<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">\
<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet1.xml\"/>\
<Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>"
                .to_owned(),
        ),
        ("xl/styles.xml", styles.to_owned()),
        ("xl/worksheets/sheet1.xml", sheet),
    ];
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    for (name, body) in parts {
        // Запис у пам'ять не має причин зірватися; помилка тут — вада коду.
        zip.start_file(name, options)
            .expect("zip: новий запис журналу");
        zip.write_all(body.as_bytes())
            .expect("zip: запис частини журналу");
    }
    zip.finish().expect("zip: завершення журналу").into_inner()
}

#[cfg(test)]
mod tests {
    use super::*;
    use calamine::Data;

    fn row(who: &str, result: &str) -> JournalRow {
        JournalRow {
            date: "06.12.2026 10:15".into(),
            who: who.into(),
            rank: "капітан".into(),
            what: "ВЛК: пройдено".into(),
            before: "01.02.2026".into(),
            after: "03.12.2026".into(),
            file: "Льотний склад.xlsx".into(),
            collective: "Тестова ланка".into(),
            result: result.into(),
        }
    }

    fn read_rows(path: &Path) -> Vec<Vec<String>> {
        let bytes = std::fs::read(path).unwrap();
        let mut book = open_workbook_auto_from_rs(Cursor::new(bytes)).unwrap();
        let range = book.worksheet_range(JOURNAL_SHEET).unwrap();
        range
            .rows()
            .map(|cells| {
                cells
                    .iter()
                    .map(|cell| match cell {
                        Data::Empty => String::new(),
                        other => other.to_string(),
                    })
                    .collect()
            })
            .collect()
    }

    #[test]
    fn creates_journal_with_header_then_appends_rows() {
        let dir = tempfile::tempdir().unwrap();
        let first = append_journal(dir.path(), &[row("Тестенко І.П.", "внесено")]).unwrap();
        assert!(first.created);
        assert_eq!(first.history_copy, None);
        let rows = read_rows(&journal_path(dir.path()));
        assert_eq!(rows[0], JOURNAL_HEADER.map(str::to_owned).to_vec());
        assert_eq!(rows[1][1], "Тестенко І.П.");
        assert_eq!(rows[1][8], "внесено");

        let second = append_journal(
            dir.path(),
            &[
                row("Пробний О.О.", "не внесено — немає графи"),
                JournalRow {
                    who: "Зразковий А.А.".into(),
                    result: "не внесено — людини немає в таблицях".into(),
                    ..JournalRow::default()
                },
            ],
        )
        .unwrap();
        assert!(!second.created);
        assert_eq!(second.appended, 2);
        assert!(second.history_copy.is_some());
        let rows = read_rows(&journal_path(dir.path()));
        assert_eq!(rows.len(), 4);
        assert_eq!(rows[2][1], "Пробний О.О.");
        assert_eq!(rows[3][1], "Зразковий А.А.");
        assert_eq!(rows[3][0], "");
        let history = super::super::files::history_dir(&journal_path(dir.path())).unwrap();
        let copies = std::fs::read_dir(history)
            .unwrap()
            .filter_map(Result::ok)
            .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "xlsx"))
            .count();
        assert_eq!(copies, 1);
    }

    #[test]
    fn journal_is_hidden_from_the_form_list() {
        let dir = tempfile::tempdir().unwrap();
        append_journal(dir.path(), &[row("Тестенко І.П.", "внесено")]).unwrap();
        std::fs::write(
            dir.path().join("Льотний склад.xlsx"),
            super::super::synthetic::roster_workbook(),
        )
        .unwrap();
        let names: Vec<String> = super::super::scan_folder(dir.path())
            .unwrap()
            .into_iter()
            .map(|file| file.name)
            .collect();
        assert_eq!(names, vec!["Льотний склад.xlsx".to_owned()]);
    }

    #[test]
    fn refuses_empty_and_oversized_batches_and_a_journal_open_in_excel() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(
            append_journal(dir.path(), &[]),
            Err(ExcelFormError::NothingToWrite)
        );
        let many = vec![row("Тестенко І.П.", "внесено"); JOURNAL_BATCH_LIMIT + 1];
        assert!(matches!(
            append_journal(dir.path(), &many),
            Err(ExcelFormError::InvalidValue(_))
        ));
        append_journal(dir.path(), &[row("Тестенко І.П.", "внесено")]).unwrap();
        let before = std::fs::read(journal_path(dir.path())).unwrap();
        std::fs::write(dir.path().join("~$Журнал оновлень.xlsx"), b"lock").unwrap();
        assert_eq!(
            append_journal(dir.path(), &[row("Пробний О.О.", "внесено")]),
            Err(ExcelFormError::FileOpenInExcel)
        );
        assert_eq!(std::fs::read(journal_path(dir.path())).unwrap(), before);
    }

    #[test]
    fn control_characters_do_not_break_the_workbook() {
        let dir = tempfile::tempdir().unwrap();
        append_journal(
            dir.path(),
            &[JournalRow {
                who: "Тест\u{1}енко <&>".into(),
                ..JournalRow::default()
            }],
        )
        .unwrap();
        let rows = read_rows(&journal_path(dir.path()));
        assert_eq!(rows[1][1], "Тестенко <&>");
    }
}
