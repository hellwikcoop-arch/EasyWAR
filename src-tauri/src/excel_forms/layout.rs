//! Розпізнавання паперової форми на аркуші: шапка, графи, розділи, записи.
//!
//! Нічого не вгадується мовчки: якщо форма не розпізнана, `kind` = `Unknown`
//! і записів немає; запис дозволено лише в клітинки записів, не в шапку,
//! розділи, підсумки чи формули.

use super::workbook::{CellKind, SheetGrid};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum FormKind {
    /// «Бойовий розрахунок»: ПІБ, 2 рядки на особу, розділи.
    Roster,
    /// «Рівень підготовки»: ПІБ, 2 рядки на особу, підсумки внизу.
    Training,
    /// «Додаток по ПММ»: ключ (частина, дислокація), один рядок на запис.
    Fuel,
    Unknown,
}

impl FormKind {
    pub fn label(self) -> &'static str {
        match self {
            FormKind::Roster => "Бойовий розрахунок",
            FormKind::Training => "Рівень підготовки",
            FormKind::Fuel => "Забезпечення пальним (ПММ)",
            FormKind::Unknown => "Форму не розпізнано",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum FieldKind {
    Text,
    Number,
    Date,
    Mark,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormField {
    /// `E` для першого рядка запису, `E+1` для другого.
    pub id: String,
    pub column: u32,
    pub column_letter: String,
    pub row_offset: u32,
    pub label: String,
    pub kind: FieldKind,
    pub key: bool,
    pub editable: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormRecord {
    pub row: u32,
    pub rows: u32,
    pub key: String,
    pub section: Vec<String>,
    pub vacant: bool,
    pub values: BTreeMap<String, String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormLayout {
    pub sheet: String,
    pub kind: FormKind,
    pub kind_label: String,
    pub header_first_row: u32,
    pub header_last_row: u32,
    pub fields: Vec<FormField>,
    pub records: Vec<FormRecord>,
    pub fingerprint: String,
    pub formula_cells: usize,
    /// Графа «№ з/п» (1 = A) у формах з особами: з неї починається кожен запис.
    pub number_column: Option<u32>,
    pub notes: Vec<String>,
}

pub(crate) fn normalize(text: &str) -> String {
    text.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
        .replace(['’', 'ʼ'], "'")
}

/// Ключ запису: регістр, пробіли, переноси рядків і апострофи не важать.
pub fn normalize_key(text: &str) -> String {
    normalize(text)
}

fn int_like(text: &str) -> Option<i64> {
    let trimmed = text.trim().trim_end_matches('.');
    let value: f64 = trimmed.replace(',', ".").parse().ok()?;
    (value.fract() == 0.0 && (1.0..10_000.0).contains(&value)).then_some(value as i64)
}

const TERMINATORS: [&str; 7] = [
    "примітка",
    "штат",
    "підготовлено",
    "підготувати",
    "мати підготовлених",
    "командир",
    "начальник",
];

fn is_terminator(text: &str) -> bool {
    let normalized = normalize(text);
    !normalized.is_empty() && TERMINATORS.iter().any(|word| normalized.starts_with(word))
}

fn find_label(grid: &SheetGrid, predicate: impl Fn(&str) -> bool) -> Option<(u32, u32)> {
    grid.cells
        .iter()
        .filter(|((row, _), _)| *row <= 15)
        .find(|(_, cell)| predicate(&normalize(&cell.text)))
        .map(|(position, _)| *position)
}

fn is_person_label(text: &str) -> bool {
    text.starts_with("п.і.б") || text == "піб" || text.starts_with("прізвище")
}

fn is_number_row(grid: &SheetGrid, row: u32, num_col: u32) -> bool {
    int_like(grid.text(row, num_col)) == Some(1)
        && int_like(grid.text(row, num_col + 1)) == Some(2)
        && int_like(grid.text(row, num_col + 2)) == Some(3)
}

/// Рядок-розділ: текст лише в графі «№», з літерами, не число й не підсумок.
fn is_section_row(grid: &SheetGrid, row: u32, num_col: u32) -> bool {
    let text = grid.text(row, num_col);
    grid.row_filled_columns(row) == [num_col]
        && text.chars().any(char::is_alphabetic)
        && text.trim().replace(',', ".").parse::<f64>().is_err()
        && !is_terminator(text)
}

struct Frame {
    kind: FormKind,
    header_first: u32,
    header_last: u32,
    number_row: Option<u32>,
    key_cols: Vec<u32>,
    first_col: u32,
    records: Vec<(u32, u32, Vec<String>)>,
}

fn person_frame(
    grid: &SheetGrid,
    label_row: u32,
    key_col: u32,
    limit: u32,
    kind: FormKind,
) -> Frame {
    // Графа «№» може бути не в A (таблиця зсунута вправо).
    let num_col = (1..key_col)
        .find(|col| normalize(grid.text(label_row, *col)).starts_with('№'))
        .unwrap_or(1);
    let mut header_last = label_row;
    let mut number_row = None;
    let mut row = label_row + 1;
    while row <= limit {
        if is_number_row(grid, row, num_col) {
            number_row = Some(row);
            header_last = row;
            break;
        }
        if int_like(grid.text(row, num_col)).is_some() || is_section_row(grid, row, num_col) {
            break;
        }
        if !grid.row_filled_columns(row).is_empty() {
            header_last = row;
        }
        row += 1;
    }
    let mut starts: Vec<(u32, Vec<String>)> = Vec::new();
    let mut boundaries: Vec<u32> = Vec::new();
    let mut unit: Option<String> = None;
    let mut category: Option<String> = None;
    let mut current = header_last + 1;
    while current <= limit {
        let first = grid.text(current, num_col);
        let leading = grid
            .row_filled_columns(current)
            .first()
            .map_or("", |col| grid.text(current, *col));
        if is_terminator(first) || is_terminator(leading) && int_like(first).is_none() {
            boundaries.push(current);
            break;
        }
        if is_section_row(grid, current, num_col) {
            boundaries.push(current);
            let text = first.split_whitespace().collect::<Vec<_>>().join(" ");
            if is_section_row(grid, current + 1, num_col) {
                unit = Some(text);
                category = None;
            } else {
                category = Some(text);
            }
        } else if int_like(first).is_some() {
            let section = [unit.clone(), category.clone()]
                .into_iter()
                .flatten()
                .collect();
            starts.push((current, section));
            boundaries.push(current);
        }
        current += 1;
    }
    boundaries.push(limit + 1);
    let records = starts
        .into_iter()
        .map(|(start, section)| {
            let next = boundaries
                .iter()
                .copied()
                .find(|boundary| *boundary > start)
                .unwrap_or(limit + 1);
            (start, (next - start).clamp(1, 2), section)
        })
        .collect();
    Frame {
        kind,
        header_first: label_row,
        header_last,
        number_row,
        key_cols: vec![key_col],
        first_col: num_col,
        records,
    }
}

fn fuel_frame(
    grid: &SheetGrid,
    label_row: u32,
    unit_col: u32,
    place_col: u32,
    limit: u32,
) -> Frame {
    let mut header_last = grid
        .merges
        .iter()
        .filter(|merge| merge.first_row == label_row && merge.first_col >= unit_col)
        .map(|merge| merge.last_row)
        .max()
        .unwrap_or(label_row)
        .max(label_row);
    let mut row = label_row + 1;
    while row <= limit
        && grid.text(row, unit_col).trim().is_empty()
        && !grid.row_filled_columns(row).is_empty()
    {
        header_last = header_last.max(row);
        row += 1;
    }
    let mut records = Vec::new();
    let mut empty_streak = 0;
    let mut current = header_last + 1;
    while current <= limit {
        let unit = grid.text(current, unit_col);
        if unit.trim().is_empty() {
            if grid.row_filled_columns(current).is_empty() {
                empty_streak += 1;
                if empty_streak >= 2 {
                    break;
                }
            }
            current += 1;
            continue;
        }
        empty_streak = 0;
        let wide_merge = grid
            .merge_at(current, unit_col)
            .is_some_and(|merge| merge.first_col == unit_col && merge.last_col > place_col);
        if is_terminator(unit) || wide_merge || normalize(unit).chars().count() > 30 {
            break;
        }
        records.push((current, 1, Vec::new()));
        current += 1;
    }
    Frame {
        kind: FormKind::Fuel,
        header_first: label_row,
        header_last,
        number_row: None,
        key_cols: vec![unit_col, place_col],
        first_col: unit_col,
        records,
    }
}

fn header_label(grid: &SheetGrid, frame: &Frame, col: u32) -> String {
    let mut parts: Vec<String> = Vec::new();
    for row in frame.header_first..=frame.header_last {
        if Some(row) == frame.number_row {
            continue;
        }
        let text = grid
            .effective_text(row, col)
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        if !text.is_empty() && parts.last() != Some(&text) {
            parts.push(text);
        }
    }
    parts.join(" / ")
}

const MARK_HINTS: [&str; 10] = [
    "пму",
    "сму",
    "мін",
    "вмп",
    "аер",
    "полиг",
    "клас",
    "снайпер",
    "бк",
    "житлом",
];

fn infer_kind(grid: &SheetGrid, cells: &[(u32, u32)], label: &str) -> FieldKind {
    let mut any = false;
    let mut all_numbers = true;
    let mut all_marks = true;
    for (row, col) in cells {
        let Some(cell) = grid.cell(*row, *col) else {
            continue;
        };
        let text = cell.text.trim();
        if text.is_empty() {
            continue;
        }
        any = true;
        if cell.kind == CellKind::Date {
            return FieldKind::Date;
        }
        if cell.kind != CellKind::Number {
            all_numbers = false;
        }
        if !matches!(text, "+" | "-" | "X" | "x" | "Х" | "х") {
            all_marks = false;
        }
    }
    let label = normalize(label);
    if !any {
        if MARK_HINTS.iter().any(|hint| {
            label
                .split(" / ")
                .last()
                .is_some_and(|last| last.starts_with(hint))
        }) {
            return FieldKind::Mark;
        }
        if label.contains("дата") {
            return FieldKind::Date;
        }
        if label.contains("наліт") && !label.contains("тип") {
            return FieldKind::Number;
        }
        return FieldKind::Text;
    }
    if all_marks {
        FieldKind::Mark
    } else if all_numbers {
        FieldKind::Number
    } else {
        FieldKind::Text
    }
}

fn fingerprint(grid: &SheetGrid, frame: &Frame, last_col: u32) -> String {
    let mut hasher = Sha256::new();
    hasher.update(grid.name.as_bytes());
    hasher.update([0]);
    hasher.update(format!("{:?}", frame.kind).as_bytes());
    for row in frame.header_first..=frame.header_last {
        for col in 1..=last_col {
            let text = normalize(grid.text(row, col));
            if !text.is_empty() {
                hasher.update(format!("{row}:{col}={text}\n").as_bytes());
            }
        }
    }
    let mut merges: Vec<_> = grid
        .merges
        .iter()
        .filter(|merge| {
            merge.first_row <= frame.header_last && merge.last_row >= frame.header_first
        })
        .map(|merge| {
            (
                merge.first_row,
                merge.first_col,
                merge.last_row,
                merge.last_col,
            )
        })
        .collect();
    merges.sort_unstable();
    for merge in merges {
        hasher.update(format!("m{merge:?}\n").as_bytes());
    }
    crate::office_library::to_hex(&hasher.finalize())
}

/// Розпізнає форму на аркуші. `print_last_row` — останній рядок області друку
/// (для `.xlsx`), за ним EasyWAR записів не шукає: там часто прихований розрахунок.
pub fn detect(grid: &SheetGrid, print_last_row: Option<u32>) -> FormLayout {
    let limit = print_last_row
        .unwrap_or(grid.max_row)
        .min(grid.max_row.max(1));
    let title = (1..=3)
        .map(|row| normalize(grid.text(row, 1)))
        .collect::<Vec<_>>()
        .join(" ");
    let frame = if let Some((row, col)) = find_label(grid, is_person_label) {
        let training = title.contains("рівень підготовки")
            || title.contains("досягнутий")
            || grid.cells.iter().any(|((r, _), cell)| {
                *r <= row + 2 && normalize(&cell.text).starts_with("рівень підготовки")
            });
        Some(person_frame(
            grid,
            row,
            col,
            limit,
            if training {
                FormKind::Training
            } else {
                FormKind::Roster
            },
        ))
    } else if let Some((row, col)) = find_label(grid, |text| text.starts_with("військова частина"))
    {
        (col + 1..=col + 3)
            .find(|candidate| normalize(grid.text(row, *candidate)).starts_with("дислокац"))
            .map(|place| fuel_frame(grid, row, col, place, limit))
    } else {
        None
    };
    let Some(frame) = frame else {
        return FormLayout {
            sheet: grid.name.clone(),
            kind: FormKind::Unknown,
            kind_label: FormKind::Unknown.label().to_owned(),
            header_first_row: 0,
            header_last_row: 0,
            fields: Vec::new(),
            records: Vec::new(),
            fingerprint: String::new(),
            formula_cells: grid.formulas.len(),
            number_column: None,
            notes: vec![
                "EasyWAR не знайшов шапки з графою «П.І.Б.» / «Прізвище» або «Військова частина»: аркуш доступний лише для перегляду.".to_owned(),
            ],
        };
    };

    let last_col = (frame.first_col..=grid.max_col.max(frame.first_col))
        .filter(|col| !header_label(grid, &frame, *col).is_empty())
        .max()
        .unwrap_or(frame.first_col);
    let has_two_rows = frame.records.iter().any(|(_, rows, _)| *rows >= 2);
    let mut fields = Vec::new();
    for col in frame.first_col..=last_col {
        let label = header_label(grid, &frame, col);
        if label.is_empty() {
            continue;
        }
        let is_key = frame.key_cols.contains(&col);
        let is_number_col =
            matches!(frame.kind, FormKind::Roster | FormKind::Training) && col == frame.first_col;
        for offset in 0..=u32::from(has_two_rows) {
            let cells: Vec<(u32, u32)> = frame
                .records
                .iter()
                .filter(|(_, rows, _)| offset < *rows)
                .map(|(row, _, _)| (row + offset, col))
                .collect();
            if offset == 1 {
                let used = cells.iter().any(|(row, col)| {
                    !grid.text(*row, *col).trim().is_empty()
                        && grid
                            .merge_at(*row, *col)
                            .is_none_or(|merge| merge.first_row == *row)
                });
                if !used {
                    continue;
                }
            }
            let has_formula = cells.iter().any(|(row, col)| grid.is_formula(*row, *col));
            let letter = super::xlsx_patch::column_letters(col);
            fields.push(FormField {
                id: if offset == 0 {
                    letter.clone()
                } else {
                    format!("{letter}+1")
                },
                column: col,
                column_letter: letter,
                row_offset: offset,
                label: if offset == 0 {
                    label.clone()
                } else {
                    format!("{label} (2-й рядок)")
                },
                kind: infer_kind(grid, &cells, &label),
                key: is_key && offset == 0,
                editable: !is_key && !is_number_col && !has_formula,
            });
        }
    }
    let records = frame
        .records
        .iter()
        .map(|(row, rows, section)| {
            let key = frame
                .key_cols
                .iter()
                .map(|col| {
                    grid.effective_text(*row, *col)
                        .split_whitespace()
                        .collect::<Vec<_>>()
                        .join(" ")
                })
                .collect::<Vec<_>>()
                .join(" — ");
            let mut values = BTreeMap::new();
            for field in &fields {
                if field.row_offset >= *rows {
                    continue;
                }
                let text = grid
                    .text(row + field.row_offset, field.column)
                    .trim()
                    .to_owned();
                if !text.is_empty() {
                    values.insert(field.id.clone(), text);
                }
            }
            FormRecord {
                row: *row,
                rows: *rows,
                vacant: normalize(&key).starts_with("вакант") || key.trim().is_empty(),
                key,
                section: section.clone(),
                values,
            }
        })
        .collect::<Vec<_>>();
    let mut notes = Vec::new();
    if !grid.formulas.is_empty() {
        notes.push(format!(
            "На аркуші {} клітинок із формулами: EasyWAR їх не змінює, Excel перерахує їх при відкритті.",
            grid.formulas.len()
        ));
    }
    if matches!(frame.kind, FormKind::Training) {
        notes.push("Підсумки під таблицею EasyWAR не перераховує: це ваші дані.".to_owned());
    }
    if let Some(last) = print_last_row {
        if grid.max_row > last {
            notes.push(format!(
                "Рядки після {last} (за областю друку) EasyWAR не читає й не змінює."
            ));
        }
    }
    FormLayout {
        sheet: grid.name.clone(),
        kind: frame.kind,
        kind_label: frame.kind.label().to_owned(),
        header_first_row: frame.header_first,
        header_last_row: frame.header_last,
        fingerprint: fingerprint(grid, &frame, last_col),
        formula_cells: grid.formulas.len(),
        number_column: matches!(frame.kind, FormKind::Roster | FormKind::Training)
            .then_some(frame.first_col),
        fields,
        records,
        notes,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::excel_forms::synthetic::{fuel_workbook, roster_workbook, training_workbook};
    use crate::excel_forms::workbook::read_sheet;
    use crate::excel_forms::xlsx_patch::print_area_last_row;

    #[test]
    fn detects_roster_sections_and_two_row_records() {
        let bytes = roster_workbook();
        let grid = read_sheet(&bytes, "БР").unwrap();
        let layout = detect(&grid, print_area_last_row(&bytes, "БР"));
        assert_eq!(layout.kind, FormKind::Roster);
        assert_eq!((layout.header_first_row, layout.header_last_row), (2, 5));
        assert_eq!(layout.records.len(), 4);
        let first = &layout.records[0];
        assert_eq!(first.row, 8);
        assert_eq!(first.rows, 2);
        assert_eq!(first.key, "Тестенко Іван Іванович");
        assert_eq!(
            first.section,
            vec!["Перший підрозділ".to_owned(), "Штурмани".to_owned()]
        );
        assert_eq!(first.values["C"], "04.08.2022");
        assert_eq!(first.values["H+1"], "Тип-2 – 5");
        let vacant = &layout.records[2];
        assert!(vacant.vacant);
        assert_eq!(vacant.rows, 1);
        assert_eq!(
            vacant.section,
            vec!["Другий підрозділ".to_owned(), "Помічники".to_owned()]
        );
        let field = |id: &str| layout.fields.iter().find(|field| field.id == id).unwrap();
        assert_eq!(field("I").label, "Підготовка до БД / день / пму");
        assert_eq!(field("I").kind, FieldKind::Mark);
        assert_eq!(
            field("L").kind,
            FieldKind::Mark,
            "порожня графа «сму» — позначка за шапкою"
        );
        assert_eq!(field("C").kind, FieldKind::Date);
        assert_eq!(field("G").kind, FieldKind::Number);
        assert!(field("E").key && !field("E").editable);
        assert!(!field("A").editable);
        assert!(layout.fields.iter().any(|f| f.id == "H+1"));
        assert!(
            !layout.fields.iter().any(|f| f.id == "E+1"),
            "об'єднана клітинка не стає графою 2-го рядка"
        );
        assert!(layout
            .notes
            .iter()
            .any(|note| note.contains("областю друку")));
        assert_eq!(layout.fingerprint.len(), 64);
    }

    #[test]
    fn detects_fuel_form_with_duplicate_keys() {
        let bytes = fuel_workbook();
        let grid = read_sheet(&bytes, "Лист1").unwrap();
        let layout = detect(&grid, None);
        assert_eq!(layout.kind, FormKind::Fuel);
        assert_eq!((layout.header_first_row, layout.header_last_row), (5, 6));
        let keys: Vec<_> = layout.records.iter().map(|r| r.key.as_str()).collect();
        assert_eq!(
            keys,
            vec![
                "А0001 — Пункт-1",
                "А0002 — Пункт-1",
                "А0003 — Пункт-2",
                "А0003 — Пункт-2"
            ]
        );
        let field = |id: &str| layout.fields.iter().find(|field| field.id == id).unwrap();
        assert_eq!(field("D").label, "Пальне / Отримано, т");
        assert_eq!(
            field("D").kind,
            FieldKind::Text,
            "«55т» поруч із числами — текстова графа"
        );
        assert_eq!(field("E").kind, FieldKind::Number);
        assert!(field("B").key && field("C").key);
        assert!(field("H").editable);
    }

    #[test]
    fn detects_training_form_and_stops_at_totals() {
        let bytes = training_workbook();
        let grid = read_sheet(&bytes, "ТрАЕ").unwrap();
        let layout = detect(&grid, None);
        assert_eq!(layout.kind, FormKind::Training);
        assert_eq!(layout.records.len(), 2);
        assert_eq!(layout.records[1].key, "ПРОБНИЙ П.П.");
        assert_eq!(layout.records[1].rows, 2);
        let field = |id: &str| layout.fields.iter().find(|field| field.id == id).unwrap();
        assert_eq!(field("H").label, "Класність / 2 клас");
        assert_eq!(field("H").kind, FieldKind::Mark);
        assert!(layout.notes.iter().any(|note| note.contains("Підсумки")));
    }

    #[test]
    fn unknown_sheet_is_read_only() {
        let bytes = roster_workbook();
        let grid = read_sheet(&bytes, "Лист1").unwrap();
        let layout = detect(&grid, None);
        assert_eq!(layout.kind, FormKind::Unknown);
        assert!(layout.records.is_empty() && layout.fields.is_empty());
    }

    #[test]
    fn fingerprint_ignores_records_but_not_header() {
        let bytes = roster_workbook();
        let grid = read_sheet(&bytes, "БР").unwrap();
        let base = detect(&grid, None).fingerprint;
        let mut changed = grid.clone();
        changed.cells.get_mut(&(8, 7)).unwrap().text = "99".into();
        assert_eq!(detect(&changed, None).fingerprint, base);
        changed.cells.get_mut(&(2, 7)).unwrap().text = "Наліт за 2027".into();
        assert_ne!(detect(&changed, None).fingerprint, base);
    }
}
