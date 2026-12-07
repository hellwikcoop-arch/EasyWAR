//! Читання книги (`.xlsx` і `.xls`) у просту сітку для розпізнавання форми.

use super::ExcelFormError;
use calamine::{open_workbook_auto_from_rs, Data, Range, Reader, SheetType, Sheets};
use std::collections::BTreeMap;
use std::io::Cursor;

/// Тип значення клітинки, як його бачить EasyWAR.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CellKind {
    Empty,
    Text,
    Number,
    Date,
    Bool,
    Error,
}

#[derive(Clone, Debug, PartialEq)]
pub struct GridCell {
    pub text: String,
    pub kind: CellKind,
    pub number: Option<f64>,
}

/// Об'єднаний діапазон, рядки й стовпці з 1, включно.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Merge {
    pub first_row: u32,
    pub first_col: u32,
    pub last_row: u32,
    pub last_col: u32,
}

impl Merge {
    pub fn contains(&self, row: u32, col: u32) -> bool {
        (self.first_row..=self.last_row).contains(&row)
            && (self.first_col..=self.last_col).contains(&col)
    }
}

/// Аркуш у пам'яті: значення, формули, об'єднання.
#[derive(Clone, Debug, Default)]
pub struct SheetGrid {
    pub name: String,
    pub cells: BTreeMap<(u32, u32), GridCell>,
    pub formulas: BTreeMap<(u32, u32), String>,
    pub merges: Vec<Merge>,
    /// Значення під об'єднаннями, не в їхній верхній лівій клітинці. Excel їх не показує
    /// (їх лишають старі `.xls` та інші програми), тож це не дані форми: розпізнавання
    /// їх не бачить, вони потрібні лише перевірці заповнення.
    pub hidden: BTreeMap<(u32, u32), GridCell>,
    pub max_row: u32,
    pub max_col: u32,
}

impl SheetGrid {
    pub fn text(&self, row: u32, col: u32) -> &str {
        self.cells
            .get(&(row, col))
            .map_or("", |cell| cell.text.as_str())
    }

    pub fn cell(&self, row: u32, col: u32) -> Option<&GridCell> {
        self.cells.get(&(row, col))
    }

    pub fn is_formula(&self, row: u32, col: u32) -> bool {
        self.formulas.contains_key(&(row, col))
    }

    pub fn merge_at(&self, row: u32, col: u32) -> Option<&Merge> {
        self.merges.iter().find(|merge| merge.contains(row, col))
    }

    /// Текст клітинки або верхньої лівої клітинки її об'єднання.
    pub fn effective_text(&self, row: u32, col: u32) -> &str {
        let own = self.text(row, col);
        if !own.trim().is_empty() {
            return own;
        }
        self.merge_at(row, col)
            .map_or("", |merge| self.text(merge.first_row, merge.first_col))
    }

    /// Чи є в рядку непорожні клітинки (крім `except`).
    pub fn row_filled_columns(&self, row: u32) -> Vec<u32> {
        self.cells
            .range((row, 0)..(row + 1, 0))
            .filter(|(_, cell)| !cell.text.trim().is_empty())
            .map(|((_, col), _)| *col)
            .collect()
    }
}

/// Формат файла книги.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum BookFormat {
    Xlsx,
    Xls,
}

pub fn detect_format(bytes: &[u8]) -> Option<BookFormat> {
    if bytes.starts_with(b"PK\x03\x04") {
        Some(BookFormat::Xlsx)
    } else if bytes.starts_with(&[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]) {
        Some(BookFormat::Xls)
    } else {
        None
    }
}

fn open(bytes: &[u8]) -> Result<Sheets<Cursor<Vec<u8>>>, ExcelFormError> {
    match detect_format(bytes) {
        Some(BookFormat::Xlsx) => {
            crate::xlsx_import::ensure_zip_within_limits_with(
                bytes,
                crate::xlsx_import::ZipLimits::DEFAULT,
            )
            .map_err(|error| ExcelFormError::InvalidWorkbook(error.to_string()))?;
        }
        Some(BookFormat::Xls) => {}
        None => {
            return Err(ExcelFormError::InvalidWorkbook(
                "це не книга Excel (.xlsx або .xls)".to_owned(),
            ))
        }
    }
    open_workbook_auto_from_rs(Cursor::new(bytes.to_vec()))
        .map_err(|error| ExcelFormError::InvalidWorkbook(error.to_string()))
}

/// Назви робочих аркушів (разом із прихованими: вони лишаються в книзі).
pub fn sheet_names(bytes: &[u8]) -> Result<Vec<String>, ExcelFormError> {
    let workbook = open(bytes)?;
    Ok(workbook
        .sheets_metadata()
        .iter()
        .filter(|sheet| sheet.typ == SheetType::WorkSheet)
        .map(|sheet| sheet.name.clone())
        .collect())
}

fn trim_number(value: f64) -> String {
    if value.fract() == 0.0 && value.abs() < 1e15 {
        format!("{}", value as i64)
    } else {
        format!("{value}")
    }
}

fn convert(data: &Data) -> GridCell {
    match data {
        Data::Empty => GridCell {
            text: String::new(),
            kind: CellKind::Empty,
            number: None,
        },
        Data::String(text) => GridCell {
            text: text.clone(),
            kind: CellKind::Text,
            number: None,
        },
        Data::Float(value) => GridCell {
            text: trim_number(*value),
            kind: CellKind::Number,
            number: Some(*value),
        },
        Data::Int(value) => GridCell {
            text: value.to_string(),
            kind: CellKind::Number,
            number: Some(*value as f64),
        },
        Data::Bool(value) => GridCell {
            text: if *value {
                "ТАК".into()
            } else {
                "НІ".into()
            },
            kind: CellKind::Bool,
            number: None,
        },
        Data::DateTime(value) if value.is_duration() || value.as_f64() < 61.0 => {
            // Тривалість у форматі [г]:хх (наліт годинами) або «дата» до 01.03.1900:
            // у формах це завжди години, а не 31.12.1899.
            let serial = value.as_f64();
            GridCell {
                text: hours_text(serial),
                kind: CellKind::Text,
                number: Some(serial),
            }
        }
        Data::DateTime(value) => {
            let serial = value.as_f64();
            let text = value
                .as_datetime()
                .map(|date| date.format("%d.%m.%Y").to_string())
                .unwrap_or_else(|| trim_number(serial));
            GridCell {
                text,
                kind: CellKind::Date,
                number: Some(serial),
            }
        }
        Data::DateTimeIso(text) | Data::DurationIso(text) => GridCell {
            text: text.clone(),
            kind: CellKind::Text,
            number: None,
        },
        Data::Error(error) => GridCell {
            text: format!("{error:?}"),
            kind: CellKind::Error,
            number: None,
        },
    }
}

fn absorb_range(grid: &mut SheetGrid, range: &Range<Data>) {
    let Some((start_row, start_col)) = range.start() else {
        return;
    };
    for (row_offset, row) in range.rows().enumerate() {
        for (col_offset, data) in row.iter().enumerate() {
            if matches!(data, Data::Empty) {
                continue;
            }
            let row_number = start_row + row_offset as u32 + 1;
            let col_number = start_col + col_offset as u32 + 1;
            grid.max_row = grid.max_row.max(row_number);
            grid.max_col = grid.max_col.max(col_number);
            grid.cells.insert((row_number, col_number), convert(data));
        }
    }
}

/// Читає один аркуш книги.
pub fn read_sheet(bytes: &[u8], sheet: &str) -> Result<SheetGrid, ExcelFormError> {
    let mut workbook = open(bytes)?;
    if !workbook.sheet_names().iter().any(|name| name == sheet) {
        return Err(ExcelFormError::SheetNotFound(sheet.to_owned()));
    }
    let range = workbook
        .worksheet_range(sheet)
        .map_err(|error| ExcelFormError::InvalidWorkbook(error.to_string()))?;
    let mut grid = SheetGrid {
        name: sheet.to_owned(),
        ..SheetGrid::default()
    };
    absorb_range(&mut grid, &range);
    if let Ok(formulas) = workbook.worksheet_formula(sheet) {
        if let Some((start_row, start_col)) = formulas.start() {
            for (row_offset, row) in formulas.rows().enumerate() {
                for (col_offset, formula) in row.iter().enumerate() {
                    if !formula.is_empty() {
                        grid.formulas.insert(
                            (
                                start_row + row_offset as u32 + 1,
                                start_col + col_offset as u32 + 1,
                            ),
                            formula.clone(),
                        );
                    }
                }
            }
        }
    }
    let merges = match &mut workbook {
        Sheets::Xlsx(xlsx) => xlsx.merge_cells_by_sheet_name(sheet).unwrap_or_default(),
        Sheets::Xls(xls) => xls.merge_cells_by_sheet_name(sheet).unwrap_or_default(),
        _ => Vec::new(),
    };
    grid.merges = merges
        .into_iter()
        .map(|dimensions| Merge {
            first_row: dimensions.start.0 + 1,
            first_col: dimensions.start.1 + 1,
            last_row: dimensions.end.0 + 1,
            last_col: dimensions.end.1 + 1,
        })
        .collect();
    hide_merged_values(&mut grid);
    Ok(grid)
}

/// Переносить значення з неякірних клітинок об'єднань у `hidden`, щоб жодне правило
/// розпізнавання (номер запису, ключ, розділи, графи 2-го рядка) їх не бачило.
fn hide_merged_values(grid: &mut SheetGrid) {
    let hidden: Vec<(u32, u32)> = grid
        .cells
        .keys()
        .copied()
        .filter(|&(row, col)| {
            grid.merges.iter().any(|merge| {
                merge.contains(row, col) && (merge.first_row, merge.first_col) != (row, col)
            })
        })
        .collect();
    for key in hidden {
        if let Some(cell) = grid.cells.remove(&key) {
            grid.hidden.insert(key, cell);
        }
    }
}

/// Доба Excel у годинах «г:хх»: 1.5 → «36:00», 0.25 → «6:00».
fn hours_text(serial: f64) -> String {
    let minutes = (serial * 24.0 * 60.0).round() as i64;
    format!("{}:{:02}", minutes / 60, minutes.rem_euclid(60))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::excel_forms::synthetic::{workbook, SynthCell, SynthSheet};

    #[test]
    fn reads_values_formulas_and_merges() {
        let bytes = workbook(&[SynthSheet {
            name: "БР",
            cells: vec![
                SynthCell::text("A1", "Шапка"),
                SynthCell::date("C3", 45524.0),
                SynthCell::number("D3", 7.0),
                SynthCell::formula("E3", "D3+1", 8.0),
            ],
            merges: vec!["A1:D1"],
            print_area: None,
        }]);
        assert_eq!(detect_format(&bytes), Some(BookFormat::Xlsx));
        assert_eq!(sheet_names(&bytes).unwrap(), vec!["БР".to_owned()]);
        let grid = read_sheet(&bytes, "БР").unwrap();
        assert_eq!(grid.text(1, 1), "Шапка");
        assert_eq!(grid.effective_text(1, 3), "Шапка");
        assert_eq!(grid.cell(3, 3).unwrap().kind, CellKind::Date);
        assert_eq!(grid.text(3, 3), "20.08.2024");
        assert_eq!(grid.text(3, 4), "7");
        assert!(grid.is_formula(3, 5));
        assert!(!grid.is_formula(3, 4));
        assert!(matches!(
            read_sheet(&bytes, "Немає"),
            Err(ExcelFormError::SheetNotFound(_))
        ));
        assert!(matches!(
            read_sheet(b"hello", "БР"),
            Err(ExcelFormError::InvalidWorkbook(_))
        ));
    }

    #[test]
    fn hidden_merge_values_leave_cells_and_text() {
        let bytes = workbook(&[SynthSheet {
            name: "БР",
            cells: vec![
                SynthCell::text("A1", "Видно"),
                SynthCell::text("B1", "Сховано-1"),
                SynthCell::number("A2", 5.0),
                SynthCell::text("B2", " "),
                SynthCell::text("C2", "Поза об'єднанням"),
                SynthCell::text("D4", "Старе значення"),
            ],
            merges: vec!["A1:B2", "C4:D5"],
            print_area: None,
        }]);
        let grid = read_sheet(&bytes, "БР").unwrap();
        // Видима клітинка (лівий верхній кут) і клітинки поза об'єднаннями — на місці.
        assert_eq!(grid.text(1, 1), "Видно");
        assert_eq!(grid.text(2, 3), "Поза об'єднанням");
        // Усе, що лежить під об'єднанням не в куті, перейшло в `hidden`.
        for (row, col) in [(1, 2), (2, 1), (2, 2), (4, 4)] {
            assert!(grid.cell(row, col).is_none(), "{row}:{col}");
            assert_eq!(grid.text(row, col), "", "{row}:{col}");
            assert!(grid.hidden.contains_key(&(row, col)), "{row}:{col}");
        }
        assert_eq!(grid.hidden.len(), 4);
        assert_eq!(grid.hidden[&(1, 2)].text, "Сховано-1");
        assert_eq!(grid.hidden[&(2, 1)].number, Some(5.0));
        assert_eq!(grid.hidden[&(4, 4)].text, "Старе значення");
        // Excel показує там значення кута, і EasyWAR теж.
        assert_eq!(grid.effective_text(2, 1), "Видно");
        assert_eq!(grid.effective_text(1, 2), "Видно");
        assert_eq!(grid.effective_text(4, 4), "");
        assert_eq!(grid.row_filled_columns(1), vec![1]);
        assert_eq!(grid.row_filled_columns(2), vec![3]);
        assert!(grid.row_filled_columns(4).is_empty());
        assert_eq!(grid.merges.len(), 2);
        assert_eq!((grid.max_row, grid.max_col), (4, 4));
    }

    #[test]
    fn durations_read_as_hours() {
        assert_eq!(super::hours_text(1.5), "36:00");
        assert_eq!(super::hours_text(0.25), "6:00");
        assert_eq!(super::hours_text(2.0 + 1.0 / 48.0), "48:30");
    }
}
