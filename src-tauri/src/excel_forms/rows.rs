//! Вставка нового запису (рядків) в аркуш `.xlsx` користувача.
//!
//! Як «Вставити рядки» в Excel: рядки нижче місця вставки зсуваються, разом із ними —
//! посилання у формулах (і з інших аркушів), об'єднання, область друку та інші
//! іменовані діапазони, розриви сторінок, умовне форматування й перевірка даних.
//! Нові рядки — копія рядків запису-зразка: висота, стилі клітинок, об'єднання й
//! формули (зі зсувом відносних посилань), без значень.
//!
//! Аркуші з малюнками, примітками, «розумними» таблицями, спільними чи масивними
//! формулами EasyWAR не зсуває: такий рядок додається в самому Excel.

use super::xlsx_patch::{
    attributes, cells_of, column_letters, drop_calc_chain, element_end, find_tag, read_entries,
    rows_of, set_full_calc_on_load, sheet_data_bounds, sheet_part_path, sheet_prefix, unescape,
    workbook_has_formulas, write_entries,
};
use super::ExcelFormError;
use regex::{Captures, Regex};
use std::cell::Cell;
use std::sync::OnceLock;

const MAX_ROW: u32 = 1_048_576;

/// Що вставити: `count` рядків одразу після рядка `after`, за зразком рядків
/// `template_first..template_first + count` (зразок лежить вище місця вставки).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RowInsert {
    pub after: u32,
    pub count: u32,
    pub template_first: u32,
}

impl RowInsert {
    fn shift(&self, row: u32) -> u32 {
        if row > self.after {
            row + self.count
        } else {
            row
        }
    }

    /// Зсув від рядка зразка до нового рядка.
    fn delta(&self) -> u32 {
        self.after + 1 - self.template_first
    }
}

/// Що видалити: `count` рядків, починаючи з `first`; нижчі рядки зсуваються вгору.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RowDelete {
    pub first: u32,
    pub count: u32,
}

impl RowDelete {
    fn last(&self) -> u32 {
        self.first + self.count - 1
    }

    /// Новий номер рядка; `None` — рядок видалено.
    fn row(&self, row: u32) -> Option<u32> {
        if row < self.first {
            Some(row)
        } else if row > self.last() {
            Some(row - self.count)
        } else {
            None
        }
    }

    /// Діапазон рядків після видалення, як у Excel; `None` — увесь діапазон видалено.
    fn range(&self, a: u32, b: u32) -> Option<(u32, u32)> {
        let (low, high) = (a.min(b), a.max(b));
        if low >= self.first && high <= self.last() {
            return None;
        }
        let low = if low < self.first {
            low
        } else if low <= self.last() {
            self.first
        } else {
            low - self.count
        };
        let high = if high > self.last() {
            high - self.count
        } else if high >= self.first {
            self.first - 1
        } else {
            high
        };
        Some((low, high))
    }
}

fn reference_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r#"(?P<sheet>(?:'(?:[^']|'')+'|[^\s!'"(),:;=+\-*/^&<>{}\[\]]+)!)?(?P<c1>\$?[A-Za-z]{1,3})(?P<r1>\$?[0-9]+)(?::(?P<c2>\$?[A-Za-z]{1,3})(?P<r2>\$?[0-9]+))?"#,
        )
        .unwrap()
    })
}

fn column_ok(letters: &str) -> bool {
    let letters = letters.trim_start_matches('$');
    let mut value: u32 = 0;
    for ch in letters.chars() {
        value = value * 26 + (ch.to_ascii_uppercase() as u32 - 'A' as u32 + 1);
    }
    (1..=16_384).contains(&value)
}

/// Перетворення одного посилання: `(рядок, абсолютний)` і, для діапазону, другий кінець.
/// `None` — посилання зникає (його рядки видалено).
type RangeMap<'a> = dyn Fn((u32, bool), Option<(u32, bool)>) -> Option<(u32, Option<u32>)> + 'a;

/// Застосовує `map(row, absolute)` до кожного номера рядка в посиланнях тексту.
/// `own_sheet` — чи належать посилання без імені аркуша цільовому аркушу; посилання
/// з іменем аркуша змінюються, лише якщо це ім'я `target`. Рядки в лапках не чіпаються.
pub(crate) fn map_references(
    text: &str,
    target: &str,
    own_sheet: bool,
    map: &dyn Fn(u32, bool) -> u32,
) -> String {
    let lost = Cell::new(false);
    map_text(
        text,
        target,
        own_sheet,
        &|first, second| {
            Some((
                map(first.0, first.1),
                second.map(|(row, abs)| map(row, abs)),
            ))
        },
        &lost,
    )
}

/// Посилання після видалення рядків, як у Excel: діапазон, що перетинає видалені рядки,
/// звужується. `None` — якщо хоч одне посилання вказувало лише на видалені рядки
/// (Excel поставив би там #REF!).
fn delete_references(
    text: &str,
    target: &str,
    own_sheet: bool,
    delete: &RowDelete,
) -> Option<String> {
    let lost = Cell::new(false);
    let out = map_text(
        text,
        target,
        own_sheet,
        &|first, second| match second {
            None => delete.row(first.0).map(|row| (row, None)),
            Some(second) => delete
                .range(first.0, second.0)
                .map(|(low, high)| (low, Some(high))),
        },
        &lost,
    );
    (!lost.get()).then_some(out)
}

fn map_text(
    text: &str,
    target: &str,
    own_sheet: bool,
    map: &RangeMap,
    lost: &Cell<bool>,
) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while !rest.is_empty() {
        let (plain, quoted) = match rest.find('"') {
            Some(start) => {
                let mut end = start + 1;
                loop {
                    match rest[end..].find('"') {
                        Some(found) => {
                            end += found + 1;
                            if rest[end..].starts_with('"') {
                                end += 1;
                                continue;
                            }
                            break;
                        }
                        None => {
                            end = rest.len();
                            break;
                        }
                    }
                }
                (&rest[..start], &rest[start..end])
            }
            None => (rest, ""),
        };
        out.push_str(&map_plain(plain, target, own_sheet, map, lost));
        out.push_str(quoted);
        rest = &rest[plain.len() + quoted.len()..];
    }
    out
}

fn map_plain(
    text: &str,
    target: &str,
    own_sheet: bool,
    map: &RangeMap,
    lost: &Cell<bool>,
) -> String {
    reference_regex()
        .replace_all(text, |caps: &Captures| {
            let whole = caps.get(0).unwrap();
            let before = text[..whole.start()].chars().next_back();
            let after = text[whole.end()..].chars().next();
            let joined =
                |ch: Option<char>| ch.is_some_and(|c| c.is_alphanumeric() || c == '_' || c == '.');
            if joined(before) && caps.name("sheet").is_none()
                || joined(after)
                || after == Some('(')
                || !column_ok(&caps["c1"])
                || caps.name("c2").is_some_and(|c| !column_ok(c.as_str()))
            {
                return whole.as_str().to_owned();
            }
            let applies = match caps.name("sheet") {
                Some(sheet) => {
                    let name = sheet.as_str().trim_end_matches('!');
                    let name = name
                        .strip_prefix('\'')
                        .and_then(|n| n.strip_suffix('\''))
                        .map(|n| n.replace("''", "'"))
                        .unwrap_or_else(|| name.to_owned());
                    name == target
                }
                None => own_sheet,
            };
            if !applies {
                return whole.as_str().to_owned();
            }
            let parse = |raw: &str| -> Option<(u32, bool)> {
                let number: u32 = raw.trim_start_matches('$').parse().ok()?;
                (1..=MAX_ROW)
                    .contains(&number)
                    .then_some((number, raw.starts_with('$')))
            };
            let (Some(first), second) = (
                parse(&caps["r1"]),
                caps.name("r2").map(|r2| parse(r2.as_str())),
            ) else {
                return whole.as_str().to_owned();
            };
            if second == Some(None) {
                return whole.as_str().to_owned();
            }
            let second = second.flatten();
            let Some((row1, row2)) = map(first, second) else {
                lost.set(true);
                return whole.as_str().to_owned();
            };
            let dollar = |abs: bool| if abs { "$" } else { "" };
            let mut result = String::new();
            if let Some(sheet) = caps.name("sheet") {
                result.push_str(sheet.as_str());
            }
            result.push_str(&caps["c1"]);
            result.push_str(&format!("{}{}", dollar(first.1), row1.min(MAX_ROW)));
            if let (Some(c2), Some(second), Some(row2)) = (caps.name("c2"), second, row2) {
                result.push(':');
                result.push_str(c2.as_str());
                result.push_str(&format!("{}{}", dollar(second.1), row2.min(MAX_ROW)));
            }
            result
        })
        .into_owned()
}

/// Замінює вміст усіх елементів `<prefix:name>…</prefix:name>` через `edit`.
fn map_elements(xml: &str, prefix: &str, name: &str, edit: &dyn Fn(&str) -> String) -> String {
    let mut out = String::with_capacity(xml.len());
    let mut cursor = 0;
    while let Some((start, tag_end)) = find_tag(xml, cursor, prefix, name) {
        let Some(end) = element_end(xml, start, tag_end, prefix, name) else {
            break;
        };
        out.push_str(&xml[cursor..tag_end]);
        if end > tag_end {
            let close = format!("</{prefix}{name}>");
            let inner_end = end - close.len();
            out.push_str(&edit(&xml[tag_end..inner_end]));
            out.push_str(&close);
        }
        cursor = end;
    }
    out.push_str(&xml[cursor..]);
    out
}

/// Замінює значення атрибута `name` у всіх тегах `<prefix:tag …>`.
fn map_attribute(
    xml: &str,
    prefix: &str,
    tag: &str,
    name: &str,
    edit: &dyn Fn(&str) -> String,
) -> String {
    let re = Regex::new(&format!(
        r#"(<{}{}\b[^>]*?\s{}=")([^"]*)(")"#,
        regex::escape(prefix),
        tag,
        name
    ))
    .unwrap();
    re.replace_all(xml, |caps: &Captures| {
        format!("{}{}{}", &caps[1], edit(&caps[2]), &caps[3])
    })
    .into_owned()
}

fn refuse(reason: &str) -> ExcelFormError {
    ExcelFormError::ProtectedCell(format!(
        "{reason} — EasyWAR не додає й не видаляє рядки такого аркуша, зробіть це в Excel"
    ))
}

fn check_supported(xml: &str, prefix: &str) -> Result<(), ExcelFormError> {
    if find_tag(xml, 0, prefix, "drawing").is_some() {
        return Err(refuse("на аркуші є малюнки чи діаграми"));
    }
    if find_tag(xml, 0, prefix, "legacyDrawing").is_some() {
        return Err(refuse("на аркуші є примітки"));
    }
    if find_tag(xml, 0, prefix, "tablePart").is_some() {
        return Err(refuse(
            "на аркуші є таблиця Excel («Форматувати як таблицю»)",
        ));
    }
    let formula = Regex::new(&format!(
        r#"<{}f\b[^>]*\bt="(shared|array|dataTable)""#,
        regex::escape(prefix)
    ))
    .unwrap();
    if formula.is_match(xml) {
        return Err(refuse("на аркуші є спільні або масивні формули"));
    }
    Ok(())
}

/// Новий рядок `<row>` за зразком: номер, адреси клітинок, без значень; формули зі зсувом.
fn template_row(
    xml: &str,
    prefix: &str,
    row: &super::xlsx_patch::RowSpan,
    new_number: u32,
    target: &str,
    insert: &RowInsert,
) -> String {
    let delta = insert.delta();
    let mut tag = String::new();
    tag.push_str(&format!("<{prefix}row r=\"{new_number}\""));
    for (key, raw) in attributes(&xml[row.start..row.tag_end]) {
        if key == "r" {
            continue;
        }
        tag.push_str(&format!(" {key}=\"{raw}\""));
    }
    let cells = cells_of(xml, prefix, row);
    if cells.is_empty() {
        tag.push_str("/>");
        return tag;
    }
    tag.push('>');
    for cell in cells {
        let cell_tag = &xml[cell.start..cell.tag_end];
        let mut attrs = format!(" r=\"{}{new_number}\"", column_letters(cell.col));
        for (key, raw) in attributes(cell_tag) {
            if matches!(key.as_str(), "r" | "t" | "cm" | "vm") {
                continue;
            }
            attrs.push_str(&format!(" {key}=\"{raw}\""));
        }
        let body = &xml[cell.tag_end..cell.end];
        let formula = find_tag(body, 0, prefix, "f").and_then(|(start, tag_end)| {
            let end = element_end(body, start, tag_end, prefix, "f")?;
            let close = format!("</{prefix}f>");
            (end > tag_end).then(|| unescape(&body[tag_end..end - close.len()]))
        });
        match formula {
            Some(text) => {
                // Копія формули, як у Excel: відносні посилання йдуть за рядком.
                let copied = map_references(&text, target, true, &|number, absolute| {
                    if absolute {
                        number
                    } else {
                        number + delta
                    }
                });
                tag.push_str(&format!(
                    "<{prefix}c{attrs}><{prefix}f>{}</{prefix}f></{prefix}c>",
                    super::xlsx_patch::escape_xml(&copied)
                ));
            }
            None => tag.push_str(&format!("<{prefix}c{attrs}/>")),
        }
    }
    tag.push_str(&format!("</{prefix}row>"));
    tag
}

fn renumber_row(row_xml: &str, prefix: &str, number: u32) -> String {
    let row_re = Regex::new(&format!(
        r#"^(<{}row\b[^>]*?\sr=")[0-9]+(")"#,
        regex::escape(prefix)
    ))
    .unwrap();
    let cell_re = Regex::new(&format!(
        r#"(<{}c\b[^>]*?\sr="[A-Za-z]+)[0-9]+(")"#,
        regex::escape(prefix)
    ))
    .unwrap();
    let row_xml = row_re.replace(row_xml, |caps: &Captures| {
        format!("{}{number}{}", &caps[1], &caps[2])
    });
    cell_re
        .replace_all(&row_xml, |caps: &Captures| {
            format!("{}{number}{}", &caps[1], &caps[2])
        })
        .into_owned()
}

fn insert_into_sheet(
    xml: &str,
    target: &str,
    insert: &RowInsert,
) -> Result<String, ExcelFormError> {
    let prefix = sheet_prefix(xml);
    check_supported(xml, &prefix)?;
    let shift = |number: u32, _absolute: bool| insert.shift(number);
    let shift_refs = |text: &str| map_references(text, target, true, &shift);
    let shift_escaped = |text: &str| super::xlsx_patch::escape_xml(&shift_refs(&unescape(text)));
    // 1. Посилання у формулах, умовному форматуванні й перевірці даних.
    let xml = map_elements(xml, &prefix, "f", &shift_escaped);
    let xml = map_elements(&xml, &prefix, "formula", &shift_escaped);
    let xml = map_elements(&xml, &prefix, "formula1", &shift_escaped);
    let xml = map_elements(&xml, &prefix, "formula2", &shift_escaped);
    let xml = map_elements(&xml, "xm:", "f", &shift_escaped);
    let xml = map_elements(&xml, "xm:", "sqref", &shift_refs);
    // 2. Рядки: зсув нижчих, вставка копії зразка.
    let (data_start, data_end) = sheet_data_bounds(&xml, &prefix)?;
    let rows = rows_of(&xml, &prefix, data_start, data_end);
    if rows.iter().any(|row| row.number + insert.count > MAX_ROW) {
        return Err(refuse("аркуш доходить до останнього рядка Excel"));
    }
    let template: Vec<String> = rows
        .iter()
        .filter(|row| {
            (insert.template_first..insert.template_first + insert.count).contains(&row.number)
        })
        .map(|row| {
            template_row(
                &xml,
                &prefix,
                row,
                row.number + insert.delta(),
                target,
                insert,
            )
        })
        .collect();
    let mut data = String::new();
    let mut cursor = data_start;
    let mut inserted = false;
    for row in &rows {
        data.push_str(&xml[cursor..row.start]);
        if !inserted && row.number > insert.after {
            data.extend(template.iter().cloned());
            inserted = true;
        }
        let row_xml = &xml[row.start..row.end];
        if row.number > insert.after {
            data.push_str(&renumber_row(row_xml, &prefix, row.number + insert.count));
        } else {
            data.push_str(row_xml);
        }
        cursor = row.end;
    }
    data.push_str(&xml[cursor..data_end]);
    if !inserted {
        data.extend(template.iter().cloned());
    }
    let mut xml = format!("{}{}{}", &xml[..data_start], data, &xml[data_end..]);
    // 3. Об'єднання: зсув і копії об'єднань зразка.
    let template_merges: Vec<String> = Regex::new(&format!(
        r#"<{}mergeCell\b[^>]*\sref="([^"]*)""#,
        regex::escape(&prefix)
    ))
    .unwrap()
    .captures_iter(&xml)
    .filter_map(|caps| {
        let range = caps[1].to_owned();
        let (first, last) = range.split_once(':').unwrap_or((&range, &range));
        let first = super::xlsx_patch::parse_reference(first)?;
        let last = super::xlsx_patch::parse_reference(last)?;
        let end = insert.template_first + insert.count;
        ((insert.template_first..end).contains(&first.0)
            && (insert.template_first..end).contains(&last.0))
        .then(|| map_references(&range, target, true, &|number, _| number + insert.delta()))
    })
    .collect();
    xml = map_attribute(&xml, &prefix, "mergeCell", "ref", &shift_refs);
    if !template_merges.is_empty() {
        let close = format!("</{prefix}mergeCells>");
        if let Some(position) = xml.find(&close) {
            let added: String = template_merges
                .iter()
                .map(|range| format!("<{prefix}mergeCell ref=\"{range}\"/>"))
                .collect();
            xml.insert_str(position, &added);
            let total = Regex::new(&format!(r#"<{}mergeCell\b"#, regex::escape(&prefix)))
                .unwrap()
                .find_iter(&xml)
                .count();
            xml = Regex::new(&format!(
                r#"(<{}mergeCells\b[^>]*?\scount=")[0-9]+(")"#,
                regex::escape(&prefix)
            ))
            .unwrap()
            .replace(&xml, |caps: &Captures| {
                format!("{}{total}{}", &caps[1], &caps[2])
            })
            .into_owned();
        }
    }
    // 4. Інші діапазони аркуша.
    xml = map_attribute(&xml, &prefix, "dimension", "ref", &shift_refs);
    xml = map_attribute(&xml, &prefix, "autoFilter", "ref", &shift_refs);
    xml = map_attribute(&xml, &prefix, "hyperlink", "ref", &shift_refs);
    for tag in [
        "conditionalFormatting",
        "dataValidation",
        "selection",
        "ignoredError",
        "protectedRange",
    ] {
        xml = map_attribute(&xml, &prefix, tag, "sqref", &shift_refs);
    }
    xml = map_attribute(&xml, &prefix, "selection", "activeCell", &shift_refs);
    xml = map_attribute(&xml, &prefix, "pane", "topLeftCell", &shift_refs);
    // 5. Розриви сторінок (лише рядкові).
    xml = map_elements(&xml, &prefix, "rowBreaks", &|inner| {
        map_attribute(inner, &prefix, "brk", "id", &|id| {
            id.parse::<u32>()
                .map_or_else(|_| id.to_owned(), |number| insert.shift(number).to_string())
        })
    });
    Ok(xml)
}

/// Вставляє рядки в аркуш `sheet` і повертає нові байти книги.
pub fn insert_rows(
    bytes: &[u8],
    sheet: &str,
    insert: &RowInsert,
) -> Result<Vec<u8>, ExcelFormError> {
    if insert.count == 0
        || insert.count > 10
        || insert.template_first == 0
        || insert.template_first + insert.count > insert.after + 1
    {
        return Err(ExcelFormError::InvalidValue(
            "недопустима вставка рядків".to_owned(),
        ));
    }
    let mut entries = read_entries(bytes)?;
    let path = sheet_part_path(&entries, sheet)?;
    for entry in entries.iter_mut() {
        if !(entry.name.starts_with("xl/worksheets/") && entry.name.ends_with(".xml")) {
            continue;
        }
        let xml = String::from_utf8(entry.bytes.clone())
            .map_err(|_| ExcelFormError::InvalidWorkbook("аркуш не в UTF-8".to_owned()))?;
        entry.bytes = if entry.name == path {
            insert_into_sheet(&xml, sheet, insert)?
        } else {
            // Інші аркуші: лише посилання на цей аркуш у формулах.
            let prefix = sheet_prefix(&xml);
            map_elements(&xml, &prefix, "f", &|text| {
                super::xlsx_patch::escape_xml(&map_references(
                    &unescape(text),
                    sheet,
                    false,
                    &|number, _| insert.shift(number),
                ))
            })
        }
        .into_bytes();
    }
    if let Some(workbook) = entries
        .iter_mut()
        .find(|entry| entry.name == "xl/workbook.xml")
    {
        let xml = String::from_utf8(workbook.bytes.clone())
            .map_err(|_| ExcelFormError::InvalidWorkbook("workbook.xml не в UTF-8".to_owned()))?;
        let prefix = Regex::new(r"<(\w+:)?workbook\b")
            .unwrap()
            .captures(&xml)
            .and_then(|caps| caps.get(1).map(|m| m.as_str().to_owned()))
            .unwrap_or_default();
        // Область друку й інші імена: посилання завжди з іменем аркуша.
        let xml = map_elements(&xml, &prefix, "definedName", &|text| {
            super::xlsx_patch::escape_xml(&map_references(
                &unescape(text),
                sheet,
                false,
                &|number, _| insert.shift(number),
            ))
        });
        workbook.bytes = xml.into_bytes();
    }
    if workbook_has_formulas(&entries) {
        if let Some(workbook) = entries
            .iter_mut()
            .find(|entry| entry.name == "xl/workbook.xml")
        {
            let xml = String::from_utf8_lossy(&workbook.bytes).into_owned();
            workbook.bytes = set_full_calc_on_load(&xml).into_bytes();
        }
        drop_calc_chain(&mut entries);
    }
    write_entries(&entries)
}

fn refuse_reference(place: &str) -> ExcelFormError {
    ExcelFormError::ProtectedCell(format!(
        "{place} посилається на рядки цього запису — після видалення там була б помилка #REF!, \
         видаліть запис у Excel"
    ))
}

/// Змінює атрибут `name` у кожному елементі `<prefix:tag>`; `None` від `edit` прибирає
/// весь елемент (разом із вмістом).
fn edit_or_remove(
    xml: &str,
    prefix: &str,
    tag: &str,
    name: &str,
    edit: &dyn Fn(&str) -> Option<String>,
) -> String {
    let attr = Regex::new(&format!(r#"(\s{name}=")([^"]*)(")"#)).unwrap();
    let mut out = String::with_capacity(xml.len());
    let mut cursor = 0;
    while let Some((start, tag_end)) = find_tag(xml, cursor, prefix, tag) {
        let Some(end) = element_end(xml, start, tag_end, prefix, tag) else {
            break;
        };
        out.push_str(&xml[cursor..start]);
        let open = &xml[start..tag_end];
        match attr.captures(open) {
            Some(caps) => {
                // `None` від `edit` — елемент прибирається цілком.
                if let Some(value) = edit(&caps[2]) {
                    let whole = caps.get(0).unwrap();
                    out.push_str(&open[..whole.start()]);
                    out.push_str(&format!("{}{value}{}", &caps[1], &caps[3]));
                    out.push_str(&open[whole.end()..]);
                    out.push_str(&xml[tag_end..end]);
                }
            }
            None => out.push_str(&xml[start..end]),
        }
        cursor = end;
    }
    out.push_str(&xml[cursor..]);
    out
}

/// Список діапазонів через пробіл (`sqref`): видалені прибираються, решта звужується.
fn delete_in_list(list: &str, delete: &RowDelete) -> Option<String> {
    let kept: Vec<String> = list
        .split_whitespace()
        .filter_map(|item| delete_references(item, "", true, delete))
        .collect();
    (!kept.is_empty()).then(|| kept.join(" "))
}

/// Оновлює атрибут `count` контейнера за кількістю його дочірніх елементів.
fn recount(xml: &str, prefix: &str, container: &str, child: &str, attrs: &[&str]) -> String {
    let mut xml = xml.to_owned();
    let Some((start, tag_end)) = find_tag(&xml, 0, prefix, container) else {
        return xml;
    };
    let Some(end) = element_end(&xml, start, tag_end, prefix, container) else {
        return xml;
    };
    let mut total = 0;
    let mut cursor = tag_end;
    while let Some((_, found_end)) = find_tag(&xml[..end], cursor, prefix, child) {
        total += 1;
        cursor = found_end;
    }
    if total == 0 {
        xml.replace_range(start..end, "");
        return xml;
    }
    let mut open = xml[start..tag_end].to_owned();
    for name in attrs {
        open = Regex::new(&format!(r#"(\s{name}=")[0-9]+(")"#))
            .unwrap()
            .replace(&open, |caps: &Captures| {
                format!("{}{total}{}", &caps[1], &caps[2])
            })
            .into_owned();
    }
    xml.replace_range(start..tag_end, &open);
    xml
}

fn delete_from_sheet(
    xml: &str,
    target: &str,
    delete: &RowDelete,
) -> Result<String, ExcelFormError> {
    let prefix = sheet_prefix(xml);
    check_supported(xml, &prefix)?;
    // 1. Рядки: видалені прибираються, нижчі — з новими номерами.
    let (data_start, data_end) = sheet_data_bounds(xml, &prefix)?;
    let rows = rows_of(xml, &prefix, data_start, data_end);
    let mut data = String::new();
    let mut cursor = data_start;
    for row in &rows {
        data.push_str(&xml[cursor..row.start]);
        let row_xml = &xml[row.start..row.end];
        match delete.row(row.number) {
            None => {}
            Some(number) if number == row.number => data.push_str(row_xml),
            Some(number) => data.push_str(&renumber_row(row_xml, &prefix, number)),
        }
        cursor = row.end;
    }
    data.push_str(&xml[cursor..data_end]);
    let xml = format!("{}{}{}", &xml[..data_start], data, &xml[data_end..]);
    // 2. Формули решти клітинок: відмова, якщо посилаються лише на видалені рядки.
    let failed = Cell::new(false);
    let shift_formula = |text: &str| match delete_references(&unescape(text), target, true, delete)
    {
        Some(mapped) => super::xlsx_patch::escape_xml(&mapped),
        None => {
            failed.set(true);
            text.to_owned()
        }
    };
    let mut xml = map_elements(&xml, &prefix, "f", &shift_formula);
    if failed.get() {
        return Err(refuse_reference("формула на аркуші"));
    }
    for (pre, tag) in [
        (prefix.as_str(), "formula"),
        (prefix.as_str(), "formula1"),
        (prefix.as_str(), "formula2"),
        ("xm:", "f"),
    ] {
        xml = map_elements(&xml, pre, tag, &shift_formula);
    }
    if failed.get() {
        return Err(refuse_reference("умовне форматування чи перевірка даних"));
    }
    xml = map_elements(&xml, "xm:", "sqref", &|text| {
        delete_in_list(text, delete).unwrap_or_else(|| text.to_owned())
    });
    // 3. Об'єднання: у видалених рядках — прибрати, решта — зсув або звуження.
    xml = edit_or_remove(&xml, &prefix, "mergeCell", "ref", &|range| {
        let mapped = delete_references(range, "", true, delete)?;
        let (first, last) = mapped.split_once(':')?;
        (first != last).then(|| mapped.clone())
    });
    xml = recount(&xml, &prefix, "mergeCells", "mergeCell", &["count"]);
    // 4. Інші діапазони аркуша.
    xml = map_attribute(&xml, &prefix, "dimension", "ref", &|range| {
        delete_references(range, "", true, delete).unwrap_or_else(|| range.to_owned())
    });
    for tag in ["autoFilter", "hyperlink"] {
        xml = edit_or_remove(&xml, &prefix, tag, "ref", &|range| {
            delete_references(range, "", true, delete)
        });
    }
    for tag in [
        "conditionalFormatting",
        "dataValidation",
        "ignoredError",
        "protectedRange",
    ] {
        xml = edit_or_remove(&xml, &prefix, tag, "sqref", &|list| {
            delete_in_list(list, delete)
        });
    }
    xml = recount(
        &xml,
        &prefix,
        "dataValidations",
        "dataValidation",
        &["count"],
    );
    xml = recount(&xml, &prefix, "hyperlinks", "hyperlink", &[]);
    let first_row = |reference: &str| {
        delete_references(reference, "", true, delete).unwrap_or_else(|| {
            let column: String = reference
                .chars()
                .take_while(|ch| ch.is_ascii_alphabetic() || *ch == '$')
                .collect();
            format!("{column}{}", delete.first.max(1))
        })
    };
    xml = map_attribute(&xml, &prefix, "selection", "sqref", &|list| {
        delete_in_list(list, delete)
            .unwrap_or_else(|| first_row(list.split(':').next().unwrap_or("A1")))
    });
    xml = map_attribute(&xml, &prefix, "selection", "activeCell", &first_row);
    xml = map_attribute(&xml, &prefix, "pane", "topLeftCell", &first_row);
    // 5. Розриви сторінок: у видалених рядках — прибрати, нижчі — зсунути.
    xml = map_elements(&xml, &prefix, "rowBreaks", &|inner| {
        edit_or_remove(inner, &prefix, "brk", "id", &|id| match id.parse::<u32>() {
            Ok(number) => delete.row(number).map(|row| row.to_string()),
            Err(_) => Some(id.to_owned()),
        })
    });
    xml = recount(
        &xml,
        &prefix,
        "rowBreaks",
        "brk",
        &["count", "manualBreakCount"],
    );
    Ok(xml)
}

/// Видаляє рядки з аркуша `sheet` (зсув угору, як «Видалити рядки» в Excel) і повертає
/// нові байти книги. Якщо щось у книзі посилається лише на видалені рядки — відмова.
pub fn delete_rows(
    bytes: &[u8],
    sheet: &str,
    delete: &RowDelete,
) -> Result<Vec<u8>, ExcelFormError> {
    if delete.count == 0 || delete.count > 10 || delete.first == 0 || delete.last() > MAX_ROW {
        return Err(ExcelFormError::InvalidValue(
            "недопустиме видалення рядків".to_owned(),
        ));
    }
    let mut entries = read_entries(bytes)?;
    let path = sheet_part_path(&entries, sheet)?;
    for entry in entries.iter_mut() {
        if !(entry.name.starts_with("xl/worksheets/") && entry.name.ends_with(".xml")) {
            continue;
        }
        let xml = String::from_utf8(entry.bytes.clone())
            .map_err(|_| ExcelFormError::InvalidWorkbook("аркуш не в UTF-8".to_owned()))?;
        entry.bytes = if entry.name == path {
            delete_from_sheet(&xml, sheet, delete)?
        } else {
            let prefix = sheet_prefix(&xml);
            let failed = Cell::new(false);
            let out = map_elements(&xml, &prefix, "f", &|text| match delete_references(
                &unescape(text),
                sheet,
                false,
                delete,
            ) {
                Some(mapped) => super::xlsx_patch::escape_xml(&mapped),
                None => {
                    failed.set(true);
                    text.to_owned()
                }
            });
            if failed.get() {
                return Err(refuse_reference("формула на іншому аркуші"));
            }
            out
        }
        .into_bytes();
    }
    if let Some(workbook) = entries
        .iter_mut()
        .find(|entry| entry.name == "xl/workbook.xml")
    {
        let xml = String::from_utf8(workbook.bytes.clone())
            .map_err(|_| ExcelFormError::InvalidWorkbook("workbook.xml не в UTF-8".to_owned()))?;
        let prefix = Regex::new(r"<(\w+:)?workbook\b")
            .unwrap()
            .captures(&xml)
            .and_then(|caps| caps.get(1).map(|m| m.as_str().to_owned()))
            .unwrap_or_default();
        let failed = Cell::new(false);
        let xml = map_elements(
            &xml,
            &prefix,
            "definedName",
            &|text| match delete_references(&unescape(text), sheet, false, delete) {
                Some(mapped) => super::xlsx_patch::escape_xml(&mapped),
                None => {
                    failed.set(true);
                    text.to_owned()
                }
            },
        );
        if failed.get() {
            return Err(refuse_reference("іменований діапазон (область друку)"));
        }
        workbook.bytes = xml.into_bytes();
    }
    if workbook_has_formulas(&entries) {
        if let Some(workbook) = entries
            .iter_mut()
            .find(|entry| entry.name == "xl/workbook.xml")
        {
            let xml = String::from_utf8_lossy(&workbook.bytes).into_owned();
            workbook.bytes = set_full_calc_on_load(&xml).into_bytes();
        }
        drop_calc_chain(&mut entries);
    }
    write_entries(&entries)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::excel_forms::synthetic::{roster_workbook, workbook, SynthCell, SynthSheet};
    use crate::excel_forms::workbook::read_sheet;
    use crate::excel_forms::xlsx_patch::{print_area_last_row, text_of};

    fn shift_after(after: u32, count: u32) -> impl Fn(u32, bool) -> u32 {
        move |row, _| if row > after { row + count } else { row }
    }

    #[test]
    fn formula_references_shift_like_excel() {
        let map = shift_after(9, 2);
        assert_eq!(
            map_references("SUM(I8:I20)+$B$12-A3", "БР", true, &map),
            "SUM(I8:I22)+$B$14-A3"
        );
        // Імена функцій і рядки в лапках не чіпаються; посилання на інший аркуш — ні.
        assert_eq!(
            map_references("LOG10(A12)&\"A12\"", "БР", true, &map),
            "LOG10(A14)&\"A12\""
        );
        assert_eq!(
            map_references("Інший!A12+A12", "БР", true, &map),
            "Інший!A12+A14"
        );
        assert_eq!(
            map_references("'БР'!$A$1:$AO$124", "БР", false, &map),
            "'БР'!$A$1:$AO$126"
        );
        assert_eq!(map_references("БР!A12", "БР", false, &map), "БР!A14");
        assert_eq!(map_references("A12", "БР", false, &map), "A12");
    }

    #[test]
    fn inserts_a_two_row_record_and_shifts_everything_below() {
        let bytes = roster_workbook();
        let before = read_sheet(&bytes, "БР").unwrap();
        // Зразок — записи з двох рядків; беремо перший запис і вставляємо після нього.
        let grid_rows = before.max_row;
        let layout = crate::excel_forms::layout::detect(&before, print_area_last_row(&bytes, "БР"));
        let first = &layout.records[0];
        let insert = RowInsert {
            after: first.row + first.rows - 1,
            count: first.rows,
            template_first: first.row,
        };
        let out = insert_rows(&bytes, "БР", &insert).unwrap();
        let after = read_sheet(&out, "БР").unwrap();
        assert_eq!(after.max_row, grid_rows + first.rows);
        let second = &layout.records[1];
        let key_col = layout.fields.iter().find(|field| field.key).unwrap().column;
        assert_eq!(
            after.text(second.row + first.rows, key_col),
            before.text(second.row, key_col)
        );
        // Нові рядки порожні, але з тими самими об'єднаннями, що в зразка.
        assert!(after.text(insert.after + 1, key_col).trim().is_empty());
        let merges_in = |grid: &crate::excel_forms::workbook::SheetGrid, from: u32| {
            grid.merges
                .iter()
                .filter(|m| m.first_row >= from && m.last_row < from + first.rows)
                .count()
        };
        assert_eq!(
            merges_in(&after, insert.after + 1),
            merges_in(&before, first.row)
        );
        if let Some(last) = print_area_last_row(&bytes, "БР") {
            assert_eq!(print_area_last_row(&out, "БР"), Some(last + first.rows));
        }
    }

    #[test]
    fn formulas_breaks_and_names_follow_the_insert() {
        let sheet = SynthSheet {
            name: "Лист",
            cells: vec![
                SynthCell::text("A1", "№"),
                SynthCell::number("A2", 1.0),
                SynthCell::number("B2", 5.0),
                SynthCell::formula("C2", "B2*2", 10.0),
                SynthCell::number("A3", 2.0),
                SynthCell::number("B3", 7.0),
                SynthCell::formula("C3", "B3*2", 14.0),
                SynthCell::formula("C5", "SUM(C2:C3)+$B$3", 31.0),
            ],
            merges: vec!["D3:E3"],
            print_area: Some("$A$1:$E$5"),
        };
        let other = SynthSheet {
            name: "Зведення",
            cells: vec![SynthCell::formula("A1", "Лист!C5", 31.0)],
            merges: vec![],
            print_area: None,
        };
        let bytes = workbook(&[sheet, other]);
        let out = insert_rows(
            &bytes,
            "Лист",
            &RowInsert {
                after: 3,
                count: 1,
                template_first: 3,
            },
        )
        .unwrap();
        let grid = read_sheet(&out, "Лист").unwrap();
        assert_eq!(
            grid.formulas.get(&(6, 3)).map(String::as_str),
            Some("SUM(C2:C3)+$B$3")
        );
        // Копія формули зразка йде за рядком; підсумок нижче зсунуто.
        assert_eq!(grid.formulas.get(&(4, 3)).map(String::as_str), Some("B4*2"));
        assert!(grid
            .merges
            .iter()
            .any(|m| (m.first_row, m.first_col, m.last_col) == (4, 4, 5)));
        assert_eq!(print_area_last_row(&out, "Лист"), Some(6));
        let other = read_sheet(&out, "Зведення").unwrap();
        assert_eq!(
            other.formulas.get(&(1, 1)).map(String::as_str),
            Some("Лист!C6")
        );
        let entries = read_entries(&out).unwrap();
        let workbook_xml = text_of(&entries, "xl/workbook.xml").unwrap().unwrap();
        assert!(workbook_xml.contains("fullCalcOnLoad=\"1\""));
    }

    #[test]
    fn deleted_ranges_shrink_like_excel() {
        let delete = RowDelete {
            first: 10,
            count: 2,
        };
        assert_eq!(
            delete_references("SUM(I8:I20)+$B$12-A3", "БР", true, &delete).as_deref(),
            Some("SUM(I8:I18)+$B$10-A3")
        );
        assert_eq!(
            delete_references("SUM(A10:A15)+SUM(A5:A11)", "БР", true, &delete).as_deref(),
            Some("SUM(A10:A13)+SUM(A5:A9)")
        );
        // Посилання лише на видалені рядки — це #REF!, тому відмова.
        assert_eq!(delete_references("A10+A11", "БР", true, &delete), None);
        assert_eq!(delete_references("SUM(A10:A11)", "БР", true, &delete), None);
        assert_eq!(
            delete_references("Інший!A12", "БР", true, &delete).as_deref(),
            Some("Інший!A12")
        );
        assert_eq!(
            delete_in_list("A10:C11 A12:C20", &delete).as_deref(),
            Some("A10:C18")
        );
    }

    #[test]
    fn deletes_a_record_and_shifts_everything_up() {
        let bytes = roster_workbook();
        let before = read_sheet(&bytes, "БР").unwrap();
        let layout = crate::excel_forms::layout::detect(&before, print_area_last_row(&bytes, "БР"));
        // Перший запис потрібен прихованій формулі LEN(I8) — його не видалити.
        let first = &layout.records[0];
        assert!(matches!(
            delete_rows(
                &bytes,
                "БР",
                &RowDelete {
                    first: first.row,
                    count: first.rows,
                },
            ),
            Err(ExcelFormError::ProtectedCell(_))
        ));
        let gone = &layout.records[1];
        let out = delete_rows(
            &bytes,
            "БР",
            &RowDelete {
                first: gone.row,
                count: gone.rows,
            },
        )
        .unwrap();
        let after = read_sheet(&out, "БР").unwrap();
        let fresh = crate::excel_forms::layout::detect(&after, print_area_last_row(&out, "БР"));
        assert_eq!(fresh.fingerprint, layout.fingerprint);
        assert_eq!(fresh.records.len(), layout.records.len() - 1);
        assert_eq!(fresh.records[0].key, first.key);
        for (old, new) in layout.records[2..].iter().zip(&fresh.records[1..]) {
            assert_eq!(new.key, old.key);
            assert_eq!(new.row, old.row - gone.rows);
            assert_eq!(new.values, old.values);
        }
        // Об'єднання видаленого запису зникли, решта зсунулась.
        let merges_from = |grid: &crate::excel_forms::workbook::SheetGrid, row: u32| {
            grid.merges.iter().filter(|m| m.first_row >= row).count()
        };
        assert_eq!(
            merges_from(&after, gone.row),
            merges_from(&before, gone.row + gone.rows)
        );
        assert_eq!(
            after
                .formulas
                .values()
                .filter(|f| f.as_str() == "LEN(I8)")
                .count(),
            1
        );
        if let Some(last) = print_area_last_row(&bytes, "БР") {
            assert_eq!(print_area_last_row(&out, "БР"), Some(last - gone.rows));
        }
    }

    #[test]
    fn delete_refuses_rows_that_formulas_need() {
        let sheet = SynthSheet {
            name: "Лист",
            cells: vec![
                SynthCell::text("A1", "№"),
                SynthCell::number("A2", 1.0),
                SynthCell::number("B2", 5.0),
                SynthCell::number("A3", 2.0),
                SynthCell::number("B3", 7.0),
                SynthCell::number("A4", 3.0),
                SynthCell::number("B4", 9.0),
                SynthCell::formula("C6", "SUM(B2:B4)", 21.0),
            ],
            merges: vec!["D3:E3", "D4:E4"],
            print_area: Some("$A$1:$E$6"),
        };
        let other = SynthSheet {
            name: "Зведення",
            cells: vec![SynthCell::formula("A1", "Лист!B3", 7.0)],
            merges: vec![],
            print_area: None,
        };
        let bytes = workbook(&[sheet.clone(), other]);
        // Рядок 3 потрібен формулі на іншому аркуші.
        assert!(matches!(
            delete_rows(&bytes, "Лист", &RowDelete { first: 3, count: 1 }),
            Err(ExcelFormError::ProtectedCell(_))
        ));
        let bytes = workbook(&[sheet]);
        let out = delete_rows(&bytes, "Лист", &RowDelete { first: 3, count: 1 }).unwrap();
        let grid = read_sheet(&out, "Лист").unwrap();
        assert_eq!(
            grid.formulas.get(&(5, 3)).map(String::as_str),
            Some("SUM(B2:B3)")
        );
        assert_eq!(grid.text(3, 2), "9");
        assert_eq!(grid.merges.len(), 1);
        assert_eq!(grid.merges[0].first_row, 3);
        assert_eq!(print_area_last_row(&out, "Лист"), Some(5));
    }
}
