//! «Було → стане»: перетворення введених значень на правки клітинок.

use super::layout::{normalize_key, FieldKind, FormLayout};
use super::workbook::{CellKind, SheetGrid};
use super::xlsx_patch::{cell_reference, CellEdit, CellWrite, RawCell};
use super::ExcelFormError;
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FieldChange {
    pub field_id: String,
    pub value: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedCell {
    pub reference: String,
    pub field_id: String,
    pub label: String,
    pub before: String,
    pub after: String,
    /// `number`, `date`, `text` або `empty`.
    pub written_as: String,
    pub warning: Option<String>,
}

pub fn parse_date(input: &str) -> Option<NaiveDate> {
    let text = input.trim();
    let parts: Vec<&str> = text.split('.').collect();
    if parts.len() == 3 && parts[2].len() == 2 {
        let year: i32 = parts[2].parse().ok()?;
        let full = if year < 70 { 2000 + year } else { 1900 + year };
        return NaiveDate::from_ymd_opt(full, parts[1].parse().ok()?, parts[0].parse().ok()?);
    }
    for format in ["%d.%m.%Y", "%Y-%m-%d", "%d/%m/%Y"] {
        if let Ok(date) = NaiveDate::parse_from_str(text, format) {
            if (1900..=2200).contains(&chrono::Datelike::year(&date)) {
                return Some(date);
            }
        }
    }
    None
}

pub fn excel_serial(date: NaiveDate) -> f64 {
    let epoch = NaiveDate::from_ymd_opt(1899, 12, 30).expect("епоха Excel");
    (date - epoch).num_days() as f64
}

fn parse_number(input: &str) -> Option<f64> {
    let cleaned: String = input
        .trim()
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect();
    let value: f64 = cleaned.replace(',', ".").parse().ok()?;
    value.is_finite().then_some(value)
}

fn display_number(value: f64) -> String {
    if value.fract() == 0.0 && value.abs() < 1e15 {
        format!("{}", value as i64)
    } else {
        format!("{value}")
    }
}

/// Готує правки для одного запису. Перевіряє, що в рядку `row` досі той самий
/// ключ, графа редагована, клітинка в межах запису, без формули й не в середині
/// об'єднання. Незмінені значення пропускаються.
pub fn plan_changes(
    layout: &FormLayout,
    grid: &SheetGrid,
    raw: &BTreeMap<(u32, u32), RawCell>,
    row: u32,
    expected_key: &str,
    changes: &[FieldChange],
) -> Result<(Vec<PlannedCell>, Vec<CellEdit>), ExcelFormError> {
    let record = layout
        .records
        .iter()
        .find(|record| record.row == row)
        .ok_or_else(|| ExcelFormError::RecordNotFound(expected_key.to_owned()))?;
    if normalize_key(&record.key) != normalize_key(expected_key) {
        return Err(ExcelFormError::RecordMoved {
            expected: expected_key.to_owned(),
            found: record.key.clone(),
        });
    }
    let mut planned = Vec::new();
    let mut edits = Vec::new();
    for change in changes {
        let field = layout
            .fields
            .iter()
            .find(|field| field.id == change.field_id)
            .ok_or_else(|| {
                ExcelFormError::InvalidValue(format!("немає графи {}", change.field_id))
            })?;
        // Вакантна посада: ключову графу (ПІБ) можна заповнити — так у форму вноситься нова особа.
        if !field.editable && !(field.key && record.vacant) {
            return Err(ExcelFormError::ProtectedCell(format!(
                "{} ({})",
                field.label, field.column_letter
            )));
        }
        if field.row_offset >= record.rows {
            return Err(ExcelFormError::ProtectedCell(format!(
                "{}: у цього запису один рядок",
                field.label
            )));
        }
        let cell_row = row + field.row_offset;
        let col = field.column;
        let reference = cell_reference(cell_row, col);
        if grid.is_formula(cell_row, col)
            || raw
                .get(&(cell_row, col))
                .is_some_and(|cell| cell.has_formula)
        {
            return Err(ExcelFormError::FormulaCell(reference));
        }
        if let Some(merge) = grid.merge_at(cell_row, col) {
            if (merge.first_row, merge.first_col) != (cell_row, col) {
                return Err(ExcelFormError::ProtectedCell(format!(
                    "{reference} усередині об'єднаної клітинки"
                )));
            }
        }
        let current = grid.cell(cell_row, col);
        let before = current
            .map(|cell| cell.text.trim().to_owned())
            .unwrap_or_default();
        let input = change.value.trim();
        let mut warning = None;
        let current_kind = current.map(|cell| cell.kind);
        let (write, after, written_as) = if input.is_empty() {
            (CellWrite::Empty, String::new(), "empty")
        } else if let (Some(CellKind::Number), Some(value)) = (current_kind, parse_number(input)) {
            // Клітинка вже числова — число лишається числом, навіть у змішаній графі.
            (CellWrite::Number(value), display_number(value), "number")
        } else if let (Some(CellKind::Date), Some(date)) = (current_kind, parse_date(input)) {
            (
                CellWrite::Number(excel_serial(date)),
                date.format("%d.%m.%Y").to_string(),
                "date",
            )
        } else {
            match field.kind {
                FieldKind::Number => match parse_number(input) {
                    Some(value) => (CellWrite::Number(value), display_number(value), "number"),
                    None => {
                        warning = Some("не число — буде записано як текст".to_owned());
                        (CellWrite::Text(input.to_owned()), input.to_owned(), "text")
                    }
                },
                FieldKind::Date => {
                    let date_cell = current.is_some_and(|cell| cell.kind == CellKind::Date)
                        || column_date_style(layout, grid, raw, col, raw.get(&(cell_row, col)));
                    match parse_date(input) {
                        Some(date) if date_cell => (
                            CellWrite::Number(excel_serial(date)),
                            date.format("%d.%m.%Y").to_string(),
                            "date",
                        ),
                        Some(_) => (CellWrite::Text(input.to_owned()), input.to_owned(), "text"),
                        None => {
                            warning = Some("не дата — буде записано як текст".to_owned());
                            (CellWrite::Text(input.to_owned()), input.to_owned(), "text")
                        }
                    }
                }
                FieldKind::Mark => {
                    let mark = match input.to_lowercase().as_str() {
                        "так" | "є" | "1" => "+".to_owned(),
                        _ => input.to_owned(),
                    };
                    (CellWrite::Text(mark.clone()), mark, "text")
                }
                FieldKind::Text => (CellWrite::Text(input.to_owned()), input.to_owned(), "text"),
            }
        };
        if after == before {
            continue;
        }
        planned.push(PlannedCell {
            reference,
            field_id: field.id.clone(),
            label: field.label.clone(),
            before,
            after,
            written_as: written_as.to_owned(),
            warning,
        });
        edits.push(CellEdit {
            row: cell_row,
            col,
            value: write,
        });
    }
    Ok((planned, edits))
}

/// Чи має клітинка той самий стиль, що й дати цієї графи в інших записах.
fn column_date_style(
    layout: &FormLayout,
    grid: &SheetGrid,
    raw: &BTreeMap<(u32, u32), RawCell>,
    col: u32,
    target: Option<&RawCell>,
) -> bool {
    let Some(style) = target.and_then(|cell| cell.style.as_ref()) else {
        return false;
    };
    layout.records.iter().any(|record| {
        (record.row..record.row + record.rows).any(|row| {
            grid.cell(row, col)
                .is_some_and(|cell| cell.kind == CellKind::Date)
                && raw.get(&(row, col)).and_then(|cell| cell.style.as_ref()) == Some(style)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::excel_forms::layout::detect;
    use crate::excel_forms::synthetic::{fuel_workbook, roster_workbook, training_hidden_workbook};
    use crate::excel_forms::workbook::read_sheet;
    use crate::excel_forms::xlsx_patch::{patch_xlsx, sheet_raw_cells};

    fn change(id: &str, value: &str) -> FieldChange {
        FieldChange {
            field_id: id.into(),
            value: value.into(),
        }
    }

    #[test]
    fn plans_typed_changes_and_round_trips() {
        let bytes = roster_workbook();
        let grid = read_sheet(&bytes, "БР").unwrap();
        let raw = sheet_raw_cells(&bytes, "БР").unwrap();
        let layout = detect(&grid, None);
        let (planned, edits) = plan_changes(
            &layout,
            &grid,
            &raw,
            8,
            "тестенко  іван іванович",
            &[
                change("G", "47,5"),
                change("K", "так"),
                change("C", "01.02.2026"),
                change("M", "звільн"),
                change("H+1", "Тип-2 – 6"),
                change("I", "+"),
            ],
        )
        .unwrap();
        assert_eq!(planned.len(), 5, "незмінна позначка I8 пропущена");
        let by_id = |id: &str| planned.iter().find(|cell| cell.field_id == id).unwrap();
        assert_eq!(by_id("G").after, "47.5");
        assert_eq!(by_id("K").after, "+");
        assert_eq!(by_id("C").written_as, "date");
        assert_eq!(by_id("H+1").reference, "H9");
        let out = patch_xlsx(&bytes, "БР", &edits).unwrap();
        let reread = read_sheet(&out, "БР").unwrap();
        assert_eq!(reread.text(8, 7), "47.5");
        assert_eq!(reread.text(8, 11), "+");
        assert_eq!(reread.text(8, 3), "01.02.2026");
        assert_eq!(reread.cell(8, 3).unwrap().kind, CellKind::Date);
        assert_eq!(reread.text(9, 8), "Тип-2 – 6");
        assert_eq!(detect(&reread, None).fingerprint, layout.fingerprint);
    }

    #[test]
    fn refuses_protected_moved_and_merged_cells() {
        let bytes = roster_workbook();
        let grid = read_sheet(&bytes, "БР").unwrap();
        let raw = sheet_raw_cells(&bytes, "БР").unwrap();
        let layout = detect(&grid, None);
        assert!(matches!(
            plan_changes(&layout, &grid, &raw, 8, "Інша особа", &[change("G", "1")]),
            Err(ExcelFormError::RecordMoved { .. })
        ));
        assert!(matches!(
            plan_changes(
                &layout,
                &grid,
                &raw,
                8,
                "Тестенко Іван Іванович",
                &[change("E", "Нове ім'я")]
            ),
            Err(ExcelFormError::ProtectedCell(_))
        ));
        assert!(matches!(
            plan_changes(
                &layout,
                &grid,
                &raw,
                9,
                "Тестенко Іван Іванович",
                &[change("G", "1")]
            ),
            Err(ExcelFormError::RecordNotFound(_))
        ));
        assert!(matches!(
            plan_changes(&layout, &grid, &raw, 14, "вакант", &[change("H+1", "x")]),
            Err(ExcelFormError::ProtectedCell(_))
        ));
    }

    #[test]
    fn vacant_post_takes_a_new_person() {
        let bytes = roster_workbook();
        let grid = read_sheet(&bytes, "БР").unwrap();
        let raw = sheet_raw_cells(&bytes, "БР").unwrap();
        let layout = detect(&grid, None);
        let vacant = layout.records.iter().find(|record| record.vacant).unwrap();
        let key = layout.fields.iter().find(|field| field.key).unwrap();
        let (planned, edits) = plan_changes(
            &layout,
            &grid,
            &raw,
            vacant.row,
            &vacant.key,
            &[
                change(&key.id, "Новенький Нестор Несторович"),
                change("G", "12"),
            ],
        )
        .unwrap();
        assert_eq!(planned.len(), 2);
        let out = patch_xlsx(&bytes, "БР", &edits).unwrap();
        let reread = detect(&read_sheet(&out, "БР").unwrap(), None);
        let filled = reread
            .records
            .iter()
            .find(|record| record.row == vacant.row)
            .unwrap();
        assert!(!filled.vacant);
        assert_eq!(filled.key, "Новенький Нестор Несторович");
        assert_eq!(reread.fingerprint, layout.fingerprint);
        // Ключ зайнятого запису як і раніше не змінюється.
        assert!(matches!(
            plan_changes(
                &reread,
                &read_sheet(&out, "БР").unwrap(),
                &sheet_raw_cells(&out, "БР").unwrap(),
                vacant.row,
                &filled.key,
                &[change(&key.id, "Інший")]
            ),
            Err(ExcelFormError::ProtectedCell(_))
        ));
    }

    #[test]
    fn fuel_number_with_unit_is_kept_as_text() {
        let bytes = fuel_workbook();
        let grid = read_sheet(&bytes, "Лист1").unwrap();
        let raw = sheet_raw_cells(&bytes, "Лист1").unwrap();
        let layout = detect(&grid, None);
        let (planned, _) = plan_changes(
            &layout,
            &grid,
            &raw,
            7,
            "А0001 — Пункт-1",
            &[change("E", "5т"), change("F", "")],
        )
        .unwrap();
        assert_eq!(planned[0].written_as, "text");
        assert!(planned[0].warning.is_some());
        assert_eq!(planned[1].written_as, "empty");
        // Об'єднана G7:G8: другий рядок не пишеться.
        let row8 = plan_changes(
            &layout,
            &grid,
            &raw,
            8,
            "А0002 — Пункт-1",
            &[change("G", "1")],
        );
        assert!(matches!(row8, Err(ExcelFormError::ProtectedCell(_))));
    }

    /// Значення під об'єднанням (F11 під F10:F11) не можна переписати навіть через графу
    /// «F+1», що існує завдяки іншій особі.
    #[test]
    fn write_to_hidden_coordinate_refused() {
        let bytes = training_hidden_workbook();
        let grid = read_sheet(&bytes, "ТрАЕ").unwrap();
        let raw = sheet_raw_cells(&bytes, "ТрАЕ").unwrap();
        let layout = detect(&grid, None);
        let record = layout.records.iter().find(|r| r.row == 10).unwrap();
        assert_eq!(record.rows, 2);
        assert!(layout.fields.iter().any(|field| field.id == "F+1"));
        assert!(grid.hidden.contains_key(&(11, 6)));
        let refused = plan_changes(
            &layout,
            &grid,
            &raw,
            10,
            "ПРОБНИЙ П.П.",
            &[change("F+1", "9")],
        );
        match refused {
            Err(ExcelFormError::ProtectedCell(message)) => {
                assert!(message.contains("F11"), "{message}");
                assert!(message.contains("об'єднаної"), "{message}");
            }
            other => panic!("очікувалася відмова, а не {other:?}"),
        }
        // Видима клітинка того самого об'єднання (F10) пишеться як звичайно.
        let (planned, _) = plan_changes(
            &layout,
            &grid,
            &raw,
            10,
            "ПРОБНИЙ П.П.",
            &[change("F", "21")],
        )
        .unwrap();
        assert_eq!(planned.len(), 1);
        assert_eq!(planned[0].reference, "F10");
        assert_eq!(planned[0].before, "20");
    }

    #[test]
    fn parses_dates() {
        assert_eq!(parse_date("16.05.26"), NaiveDate::from_ymd_opt(2026, 5, 16));
        assert_eq!(
            parse_date("2026-12-04"),
            NaiveDate::from_ymd_opt(2026, 12, 4)
        );
        assert_eq!(parse_date("21.071997"), None);
        assert_eq!(
            excel_serial(NaiveDate::from_ymd_opt(2024, 8, 17).unwrap()),
            45521.0
        );
    }
}
