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
    /// Версія правил розпізнавання ([`super::READER_REVISION`]), якими прочитано аркуш.
    pub reader_revision: u32,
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

/// Номер «N/M» у графі «№» (номер у списку / номер у розділі): обидві частини — цілі
/// 1..=10000 без інших знаків, третьої частини немає («1/2/2026» — не номер).
pub(crate) fn n_m_parts(text: &str) -> Option<(i64, i64)> {
    let part = |part: &str| -> Option<i64> {
        let part = part.trim();
        if part.is_empty() || part.len() > 5 || !part.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        let value: i64 = part.parse().ok()?;
        (1..=10_000).contains(&value).then_some(value)
    };
    let (first, second) = text.trim().split_once('/')?;
    Some((part(first)?, part(second)?))
}

#[cfg(test)]
thread_local! {
    static LEGACY_NUMBER_RULE: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// Тести: розпізнати аркуш за правилом ревізії 1 (запис починає лише ціле число в «№»),
/// щоб порівняти кадрування синтетичних книг до й після правила «N/M».
#[cfg(test)]
pub(crate) fn with_legacy_number_rule<T>(job: impl FnOnce() -> T) -> T {
    struct Reset;
    impl Drop for Reset {
        fn drop(&mut self) {
            LEGACY_NUMBER_RULE.with(|flag| flag.set(false));
        }
    }
    LEGACY_NUMBER_RULE.with(|flag| flag.set(true));
    let _reset = Reset;
    job()
}

/// Номер запису в рядку `row` форми з особами: N для цілого «N» у графі «№» і для «N/M»,
/// але «N/M» — лише коли в рядку заповнена графа ключа (П.І.Б.) і там не підпис
/// («Командир…»). Тож підсумок «3/4» без П.І.Б. записом не стає; рядок «N/M» з порожнім
/// П.І.Б. теж лишається непрочитаним (вакантні посади пишуть «вакант»). Підпис у графі ключа —
/// це завершальне слово цілим словом («Командир частини»); прізвище, що лише починається так
/// («Штатський», «Командиренко»), підписом не є. Рядки після першого завершального рядка
/// («Примітка», «Штат», «Командир»…) не скануються взагалі, тож «12/31» у підписах під
/// таблицею номером не стає.
fn record_number(grid: &SheetGrid, row: u32, num_col: u32, key_col: u32) -> Option<i64> {
    let text = grid.text(row, num_col);
    if let Some(number) = int_like(text) {
        return Some(number);
    }
    #[cfg(test)]
    if LEGACY_NUMBER_RULE.with(std::cell::Cell::get) {
        return None;
    }
    let (number, _) = n_m_parts(text)?;
    let key = grid.text(row, key_col);
    (!key.trim().is_empty() && !is_signature(key)).then_some(number)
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

/// Підпис у графі ключа: завершальне слово, за яким немає літери чи апострофа («Командир
/// частини», «Примітка: …»). Початок прізвища («Штатський Степан», «Командиренко К.К.») — не
/// підпис.
fn is_signature(text: &str) -> bool {
    let normalized = normalize(text);
    TERMINATORS.iter().any(|word| {
        normalized
            .strip_prefix(word)
            .is_some_and(|rest| !rest.starts_with(|c: char| c.is_alphabetic() || c == '\''))
    })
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
        if record_number(grid, row, num_col, key_col).is_some()
            || is_section_row(grid, row, num_col)
        {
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
        if is_terminator(first)
            || is_terminator(leading) && record_number(grid, current, num_col, key_col).is_none()
        {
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
        } else if record_number(grid, current, num_col, key_col).is_some() {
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
            notes: [
                Some("EasyWAR не знайшов шапки з графою «П.І.Б.» / «Прізвище» або «Військова частина»: аркуш доступний лише для перегляду.".to_owned()),
                hidden_note(grid),
            ]
            .into_iter()
            .flatten()
            .collect(),
            reader_revision: super::READER_REVISION,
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
    notes.extend(hidden_note(grid));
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
        reader_revision: super::READER_REVISION,
    }
}

/// Одна примітка про значення під об'єднаними клітинками, якщо вони є.
fn hidden_note(grid: &SheetGrid) -> Option<String> {
    let count = grid
        .hidden
        .values()
        .filter(|cell| !cell.text.trim().is_empty())
        .count();
    (count > 0).then(|| {
        format!(
            "Під об'єднаними клітинками є приховані значення ({count}): Excel їх не показує, тож EasyWAR не бере їх у записи й не змінює."
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::excel_forms::synthetic::{
        fuel_workbook, roster_n_m_after_vacant_workbook, roster_n_m_workbook, roster_workbook,
        training_hidden_workbook, training_n_m_first_workbook, training_workbook,
    };
    use crate::excel_forms::workbook::{read_sheet, sheet_names, GridCell};
    use crate::excel_forms::xlsx_patch::print_area_last_row;

    /// Кадрування аркуша за правилами ревізії 1 (лише ціле «№», значення під об'єднаннями
    /// видно) і ревізії 2.
    fn frames(bytes: &[u8], sheet: &str) -> (FormLayout, FormLayout) {
        let grid = read_sheet(bytes, sheet).unwrap();
        let print = print_area_last_row(bytes, sheet);
        let new = detect(&grid, print);
        let mut legacy = grid.clone();
        let hidden = std::mem::take(&mut legacy.hidden);
        legacy.cells.extend(hidden);
        let old = with_legacy_number_rule(|| detect(&legacy, print));
        (old, new)
    }

    fn rows(layout: &FormLayout) -> Vec<(u32, u32)> {
        layout
            .records
            .iter()
            .map(|record| (record.row, record.rows))
            .collect()
    }

    fn second_line_fields(layout: &FormLayout) -> Vec<&str> {
        layout
            .fields
            .iter()
            .filter(|field| field.row_offset == 1)
            .map(|field| field.id.as_str())
            .collect()
    }

    fn text_cell(text: &str) -> GridCell {
        GridCell {
            text: text.to_owned(),
            kind: CellKind::Text,
            number: None,
        }
    }

    #[test]
    fn n_m_number_starts_record() {
        let (old, new) = frames(&roster_n_m_workbook(), "БР");
        assert_eq!(rows(&new), vec![(8, 2), (10, 2), (12, 2)]);
        let person = &new.records[1];
        assert_eq!(person.key, "Умовний Устим Устимович");
        assert_eq!(person.values["A"], "17/15");
        assert_eq!(person.values["G"], "20");
        assert!(!person.vacant);
        assert_eq!(
            person.section,
            vec!["Перший підрозділ".to_owned(), "Штурмани".to_owned()]
        );
        // Ревізія 1 цю особу губила.
        assert_eq!(rows(&old), vec![(8, 2), (12, 2)]);
        assert!(old.records.iter().all(|record| record.key != person.key));
    }

    #[test]
    fn n_m_after_one_row_vacant_stays_separate() {
        let (old, new) = frames(&roster_n_m_after_vacant_workbook(), "БР");
        assert_eq!(rows(&new), vec![(8, 2), (10, 1), (11, 2), (13, 2)]);
        let vacant = &new.records[1];
        assert!(vacant.vacant);
        assert_eq!(vacant.rows, 1);
        assert_eq!(new.records[2].key, "Умовна Олена Олегівна");
        assert_eq!(new.records[2].values["A"], "17/15");
        assert_eq!(
            second_line_fields(&new),
            vec!["H+1"],
            "нових граф «+1» немає"
        );
        // Ревізія 1: вакансія забирала чужий рядок, і з'являлися графи «+1» на весь аркуш.
        assert_eq!(rows(&old), vec![(8, 2), (10, 2), (13, 2)]);
        assert_eq!(old.records[1].values["E+1"], "Умовна Олена Олегівна");
        assert_eq!(
            second_line_fields(&old),
            vec!["A+1", "B+1", "D+1", "E+1", "G+1", "H+1"]
        );
    }

    #[test]
    fn n_m_first_record_under_header() {
        let base = detect(&read_sheet(&training_workbook(), "ТрАЕ").unwrap(), None);
        let (old, new) = frames(&training_n_m_first_workbook(), "ТрАЕ");
        assert_eq!((new.header_first_row, new.header_last_row), (2, 4));
        assert_eq!(rows(&new), vec![(8, 2), (10, 2)]);
        assert_eq!(new.records[0].key, "ТЕСТЕНКО І.І.");
        assert_eq!(new.records[0].values["A"], "1/2");
        assert_eq!(new.fingerprint, base.fingerprint, "шапка та сама");
        // Ревізія 1 зараховувала перший запис до шапки.
        assert_eq!(old.header_last_row, 8);
        assert_ne!(old.fingerprint, base.fingerprint);
    }

    #[test]
    fn fuel_frame_unchanged() {
        let bytes = fuel_workbook();
        for sheet in sheet_names(&bytes).unwrap() {
            let (old, new) = frames(&bytes, &sheet);
            assert_eq!(old.records, new.records, "{sheet}");
            assert_eq!(old.fields, new.fields, "{sheet}");
            assert_eq!(old.fingerprint, new.fingerprint, "{sheet}");
        }
        // «N/M» у ключі ПММ нічого не важить: записи ПММ визначає графа частини.
        let mut grid = read_sheet(&bytes, "Лист1").unwrap();
        grid.cells.insert((9, 2), text_cell("12/3"));
        let new = detect(&grid, None);
        let old = with_legacy_number_rule(|| detect(&grid, None));
        assert_eq!(old, new);
        assert_eq!(new.records[2].key, "12/3 — Пункт-2");
    }

    #[test]
    fn training_subtotal_3_of_4_is_not_a_record() {
        let mut grid = read_sheet(&training_workbook(), "ТрАЕ").unwrap();
        // Підсумок «3/4» без П.І.Б. перед приміткою.
        grid.cells.insert((12, 1), text_cell("3/4"));
        let layout = detect(&grid, None);
        assert_eq!(rows(&layout), vec![(8, 2), (10, 2)]);
        // Із заповненим П.І.Б. той самий рядок — запис (умова саме в ключі).
        grid.cells.insert((12, 4), text_cell("ЗРАЗКОВИЙ З.З."));
        assert_eq!(rows(&detect(&grid, None)), vec![(8, 2), (10, 2), (12, 2)]);
    }

    #[test]
    fn footer_12_31_is_not_a_record() {
        let bytes = roster_workbook();
        let print = print_area_last_row(&bytes, "БР");
        let base = detect(&read_sheet(&bytes, "БР").unwrap(), print);
        // Після завершального рядка («Примітка…») аркуш не сканується.
        let mut grid = read_sheet(&bytes, "БР").unwrap();
        grid.cells.insert((18, 1), text_cell("12/31"));
        grid.cells
            .insert((18, 5), text_cell("Підписант Петро Петрович"));
        assert_eq!(detect(&grid, print).records, base.records);
        // Підпис у графі ключа («Командир…») не робить «12/31» номером і без примітки.
        let mut grid = read_sheet(&bytes, "БР").unwrap();
        grid.cells.insert((17, 1), text_cell("12/31"));
        grid.cells
            .insert((17, 5), text_cell("Командир частини (синтетичний підпис)"));
        assert_eq!(rows(&detect(&grid, print)), rows(&base));
    }

    #[test]
    fn n_m_person_with_terminator_like_surname_is_a_record() {
        let bytes = roster_n_m_after_vacant_workbook();
        // Прізвища, що лише починаються із завершального слова: це особа, а не підпис.
        for surname in [
            "Штатський Степан Степанович",
            "Командиренко К.К.",
            "Начальникова Н.Н.",
            "Приміткін П.П.",
            "Підготовленко П.П.",
            "Штат'яненко Ш.Ш.",
        ] {
            let mut grid = read_sheet(&bytes, "БР").unwrap();
            grid.cells.insert((11, 5), text_cell(surname));
            let layout = detect(&grid, None);
            assert_eq!(
                rows(&layout),
                vec![(8, 2), (10, 1), (11, 2), (13, 2)],
                "{surname}"
            );
            assert_eq!(layout.records[2].key, surname);
            assert!(layout.records[1].vacant && layout.records[1].rows == 1);
            // Вакансія не поглинає чужий рядок: графи «2-й рядок» не з'являються.
            assert_eq!(second_line_fields(&layout), vec!["H+1"], "{surname}");
        }
        // Підпис цілим словом і далі не робить «N/M» номером.
        for signature in [
            "Командир",
            "Командир частини (синтетичний підпис)",
            "Начальник штабу",
            "Примітка: синтетична",
            "Штат",
            "Штат 25/18",
            "Підготовлено 3",
            "Мати підготовлених 5",
        ] {
            let mut grid = read_sheet(&bytes, "БР").unwrap();
            grid.cells.insert((11, 5), text_cell(signature));
            let layout = detect(&grid, None);
            assert_eq!(rows(&layout), vec![(8, 2), (10, 2), (13, 2)], "{signature}");
        }
        // З цілим числом у «№» прізвище й так читалося.
        let mut grid = read_sheet(&bytes, "БР").unwrap();
        grid.cells.insert((11, 1), text_cell("3"));
        grid.cells
            .insert((11, 5), text_cell("Штатський Степан Степанович"));
        assert_eq!(
            rows(&detect(&grid, None)),
            vec![(8, 2), (10, 1), (11, 2), (13, 2)]
        );
    }

    #[test]
    fn n_m_with_empty_key_is_not_a_record() {
        let mut grid = read_sheet(&roster_n_m_workbook(), "БР").unwrap();
        grid.cells.remove(&(10, 5));
        let layout = detect(&grid, None);
        assert_eq!(rows(&layout), vec![(8, 2), (12, 2)]);
    }

    #[test]
    fn n_m_out_of_range_or_three_parts_is_not_a_record() {
        let bytes = roster_n_m_workbook();
        for text in [
            "17/15/2026",
            "1/2/2026",
            "0/15",
            "17/0",
            "10001/2",
            "17/10001",
            "17/ab",
            "/15",
            "17/",
            "1 7/15",
            "-1/2",
            "1.5/2",
            "17\\15",
        ] {
            let mut grid = read_sheet(&bytes, "БР").unwrap();
            grid.cells.insert((10, 1), text_cell(text));
            assert_eq!(rows(&detect(&grid, None)), vec![(8, 2), (12, 2)], "{text}");
        }
        for text in ["10000/10000", " 17 / 15 ", "1/1"] {
            let mut grid = read_sheet(&bytes, "БР").unwrap();
            grid.cells.insert((10, 1), text_cell(text));
            assert_eq!(
                rows(&detect(&grid, None)),
                vec![(8, 2), (10, 2), (12, 2)],
                "{text}"
            );
        }
        assert_eq!(n_m_parts("17/15"), Some((17, 15)));
        assert_eq!(n_m_parts("17/15/1"), None);
    }

    /// Кожна синтетична книга, прочитана за правилами ревізій 1 і 2: записи й графи
    /// однакові, крім названих випадків «N/M» і значень під об'єднаннями.
    #[test]
    fn n_m_rule_changes_only_intended_fixtures() {
        for (name, bytes) in [
            ("roster", roster_workbook()),
            ("fuel", fuel_workbook()),
            ("training", training_workbook()),
        ] {
            for sheet in sheet_names(&bytes).unwrap() {
                let (old, new) = frames(&bytes, &sheet);
                assert_eq!(old.records, new.records, "{name}/{sheet}");
                assert_eq!(old.fields, new.fields, "{name}/{sheet}");
                assert_eq!(old.fingerprint, new.fingerprint, "{name}/{sheet}");
                assert_eq!(old.notes, new.notes, "{name}/{sheet}");
                assert_eq!(
                    (old.header_first_row, old.header_last_row),
                    (new.header_first_row, new.header_last_row),
                    "{name}/{sheet}"
                );
            }
        }
        let only_number_kind_differs = |old: &FormLayout, new: &FormLayout| {
            for field in &new.fields {
                let before = old.fields.iter().find(|f| f.id == field.id).unwrap();
                if field.id == "A" {
                    // У графі «№» тепер є текст «N/M».
                    assert_eq!(
                        (before.kind, field.kind),
                        (FieldKind::Number, FieldKind::Text)
                    );
                    assert_eq!(
                        FormField {
                            kind: field.kind,
                            ..before.clone()
                        },
                        *field
                    );
                } else {
                    assert_eq!(before, field, "{}", field.id);
                }
            }
        };

        // «17/15» серед записів: додано один запис, решта без змін.
        let (old, new) = frames(&roster_n_m_workbook(), "БР");
        let kept: Vec<_> = new
            .records
            .iter()
            .filter(|r| r.row != 10)
            .cloned()
            .collect();
        assert_eq!(old.records, kept);
        assert_eq!(old.fields.len(), new.fields.len());
        only_number_kind_differs(&old, &new);
        assert_eq!(old.fingerprint, new.fingerprint);

        // «17/15» після однорядкової вакансії: вакансія — один рядок, зайві «+1» зникли.
        let (old, new) = frames(&roster_n_m_after_vacant_workbook(), "БР");
        for row in [8, 13] {
            let pick = |layout: &FormLayout| {
                layout
                    .records
                    .iter()
                    .find(|r| r.row == row)
                    .cloned()
                    .unwrap()
            };
            assert_eq!(pick(&old), pick(&new), "запис у рядку {row}");
        }
        only_number_kind_differs(&old, &new);
        assert_eq!(old.fingerprint, new.fingerprint);

        // «1/2» одразу під шапкою: шапка не поглинає запис.
        let base = detect(&read_sheet(&training_workbook(), "ТрАЕ").unwrap(), None);
        let (_, new) = frames(&training_n_m_first_workbook(), "ТрАЕ");
        assert_eq!(new.records[1], base.records[1]);
        assert_eq!(new.fields.len(), base.fields.len());
        only_number_kind_differs(&base, &new);

        // Значення під об'єднаннями: фантомного запису немає, графи ті самі.
        let (old, new) = frames(&training_hidden_workbook(), "ТрАЕ");
        assert_eq!(rows(&old), vec![(8, 2), (10, 1), (11, 1)]);
        assert_eq!(old.records[2].key, "ЗАЛИШКОВИЙ З.З.");
        assert_eq!(rows(&new), vec![(8, 2), (10, 2)]);
        assert_eq!(old.records[0], new.records[0]);
        assert_eq!(old.fields, new.fields);
        assert_eq!(old.fingerprint, new.fingerprint);
        let hidden_notes: Vec<_> = new
            .notes
            .iter()
            .filter(|note| note.contains("приховані значення"))
            .collect();
        assert_eq!(hidden_notes.len(), 1);
        assert!(hidden_notes[0].contains("(3)"));
        assert!(!old
            .notes
            .iter()
            .any(|note| note.contains("приховані значення")));
    }

    #[test]
    fn reader_revision_is_serialized() {
        assert_eq!(crate::excel_forms::READER_REVISION, 2);
        let bytes = roster_workbook();
        for sheet in ["БР", "Лист1"] {
            let layout = detect(&read_sheet(&bytes, sheet).unwrap(), None);
            assert_eq!(layout.reader_revision, 2, "{sheet}");
            let json = serde_json::to_value(&layout).unwrap();
            assert_eq!(json["readerRevision"], 2, "{sheet}");
        }
    }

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
