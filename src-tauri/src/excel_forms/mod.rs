//! Внесення даних у власні Excel/Word-файли користувача через форми EasyWAR.
//!
//! Файли лишаються в теці користувача (вкладка «Таблиці» в «Робочому середовищі»).
//! EasyWAR розпізнає паперову форму (шапку, розділи, записи), показує «було → стане»
//! і записує лише змінені клітинки записів. Перед кожним записом — копія файла в
//! `<назва>.easywar-history/`; файл, відкритий в Excel, змінена структура або
//! запис, що «поїхав», — відмова без запису.

pub mod commands;
pub mod doc_binary;
pub mod docx;
pub mod files;
pub mod journal;
pub mod layout;
pub mod plan;
pub mod rows;
pub mod store;
pub mod workbook;
pub mod xlsx_patch;

#[cfg(test)]
pub(crate) mod synthetic;

use chrono::NaiveDate;
use serde::Serialize;
use std::fs;
use std::path::{Component, Path, PathBuf};

pub use layout::{FieldKind, FormField, FormKind, FormLayout, FormRecord};
pub use plan::{FieldChange, PlannedCell};

/// Ревізія правил розпізнавання форм; кожен `FormLayout` несе її як `readerRevision`.
///
/// Правило: будь-яка зміна читача, після якої наявні файли кадруються інакше (інші записи,
/// межі записів, графи, ключі чи значення), збільшує це число на 1. За ним інтерфейс
/// відрізняє зміну читання від зміни у файлі: після нової ревізії EasyFLY лише запам'ятовує
/// таблиці й нічого не надсилає (`src/workspace/tables-easyfly-core.js`).
///
/// 1 — перше розпізнавання. 2 — рядок із «№» виду «N/M» (і заповненим П.І.Б.) починає запис;
/// значення під об'єднаними клітинками (не в якорі) не читаються як дані.
pub const READER_REVISION: u32 = 2;

#[derive(Debug, thiserror::Error, PartialEq)]
pub enum ExcelFormError {
    #[error("файл не читається як книга Excel: {0}")]
    InvalidWorkbook(String),
    #[error("файл не читається як документ Word: {0}")]
    InvalidDocument(String),
    #[error("аркуш «{0}» не знайдено")]
    SheetNotFound(String),
    #[error("файл відкрито в Excel. Закрийте його й повторіть")]
    FileOpenInExcel,
    #[error("файл лише для читання")]
    ReadOnlyFile,
    #[error("файл уже записується в іншому вікні EasyWAR")]
    Busy,
    #[error("файл змінився після того, як його прочитали. Перечитайте форму й перевірте значення")]
    FileChanged,
    #[error("структура таблиці змінилася (шапка, графи або аркуш). Перечитайте форму")]
    StructureChanged,
    #[error("запис «{0}» не знайдено")]
    RecordNotFound(String),
    #[error(
        "у рядку тепер інший запис: очікували «{expected}», знайшли «{found}». Перечитайте форму"
    )]
    RecordMoved { expected: String, found: String },
    #[error("клітинка {0} містить формулу — EasyWAR її не змінює")]
    FormulaCell(String),
    #[error("сюди писати не можна: {0}")]
    ProtectedCell(String),
    #[error("некоректне значення: {0}")]
    InvalidValue(String),
    #[error("нічого не змінено")]
    NothingToWrite,
    #[error("{0}")]
    ReadOnlyFormat(String),
    #[error("після запису значення не збіглися — файл відновлено з копії: {0}")]
    VerificationFailed(String),
    #[error("запис не повернути з кошика: {0}")]
    Undelete(String),
    #[error("недопустима назва файла")]
    InvalidFileName,
    #[error("копії «{0}» немає в історії файла (її могли видалити як застарілу)")]
    HistoryCopyMissing(String),
    #[error("файл уже існує: {0}")]
    AlreadyExists(String),
    #[error("помилка файлу: {0}")]
    Io(String),
}

/// Формат файла в репозиторії таблиць.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RepoFormat {
    Xlsx,
    Xls,
    Docx,
    Doc,
}

const XLS_HINT: &str = "Файл у форматі Excel 97–2003 (.xls): EasyWAR може лише показати його. Щоб вносити дані, відкрийте його в Excel і збережіть як «Книга Excel (.xlsx)» у цій самій теці.";
const DOC_HINT: &str = "Документ Word 97–2003 (.doc): EasyWAR читає його текст і таблиці, а знімок за дату чи копію зберігає новим файлом .docx (лише текст і таблиці, без оформлення). Сам .doc не змінюється.";

impl RepoFormat {
    pub fn from_name(name: &str) -> Option<Self> {
        let lower = name.to_lowercase();
        let extension = lower.rsplit('.').next()?;
        match extension {
            "xlsx" | "xlsm" => Some(RepoFormat::Xlsx),
            "xls" => Some(RepoFormat::Xls),
            "docx" => Some(RepoFormat::Docx),
            "doc" => Some(RepoFormat::Doc),
            _ => None,
        }
    }

    pub fn read_only_reason(self) -> Option<&'static str> {
        match self {
            RepoFormat::Xls => Some(XLS_HINT),
            RepoFormat::Doc => Some(DOC_HINT),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoFile {
    pub name: String,
    pub size: u64,
    pub modified: Option<String>,
    pub format: RepoFormat,
    pub writable: bool,
    pub read_only_reason: Option<String>,
}

/// Файли Excel/Word у теці (без вкладених тек, тимчасових `~$` і тек історії).
pub fn scan_folder(dir: &Path) -> Result<Vec<RepoFile>, ExcelFormError> {
    let entries = fs::read_dir(dir).map_err(|error| ExcelFormError::Io(error.to_string()))?;
    let mut files: Vec<RepoFile> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with("~$") || name.starts_with('.') || name == journal::JOURNAL_FILE_NAME
            {
                return None;
            }
            let metadata = entry.metadata().ok()?;
            if !metadata.is_file() {
                return None;
            }
            let format = RepoFormat::from_name(&name)?;
            let modified = metadata.modified().ok().map(|time| {
                chrono::DateTime::<chrono::Local>::from(time)
                    .to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
            });
            Some(RepoFile {
                name,
                size: metadata.len(),
                modified,
                format,
                writable: format.read_only_reason().is_none() && !metadata.permissions().readonly(),
                read_only_reason: format.read_only_reason().map(str::to_owned),
            })
        })
        .collect();
    files.sort_by_key(|file| file.name.to_lowercase());
    Ok(files)
}

/// Шлях до файла в теці репозиторію; назва не може виходити за межі теки.
pub fn resolve_file(dir: &Path, name: &str) -> Result<PathBuf, ExcelFormError> {
    let candidate = Path::new(name);
    let mut components = candidate.components();
    let valid =
        matches!(components.next(), Some(Component::Normal(_))) && components.next().is_none();
    if !valid
        || name.contains(['/', '\\'])
        || name.starts_with("~$")
        || RepoFormat::from_name(name).is_none()
    {
        return Err(ExcelFormError::InvalidFileName);
    }
    Ok(dir.join(candidate))
}

fn read_bytes(path: &Path) -> Result<Vec<u8>, ExcelFormError> {
    fs::read(path).map_err(|error| ExcelFormError::Io(error.to_string()))
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetSummary {
    pub name: String,
    pub kind: FormKind,
    pub kind_label: String,
    pub records: usize,
    pub vacant: usize,
    pub editable_fields: usize,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookSummary {
    pub file_name: String,
    pub format: RepoFormat,
    pub digest: String,
    pub writable: bool,
    pub read_only_reason: Option<String>,
    pub sheets: Vec<SheetSummary>,
}

fn print_limit(bytes: &[u8], format: RepoFormat, sheet: &str) -> Option<u32> {
    (format == RepoFormat::Xlsx)
        .then(|| xlsx_patch::print_area_last_row(bytes, sheet))
        .flatten()
}

fn detect_sheet(
    bytes: &[u8],
    format: RepoFormat,
    sheet: &str,
) -> Result<(workbook::SheetGrid, FormLayout), ExcelFormError> {
    let grid = workbook::read_sheet(bytes, sheet)?;
    let layout = layout::detect(&grid, print_limit(bytes, format, sheet));
    Ok((grid, layout))
}

/// Огляд книги: аркуші й розпізнані форми.
pub fn inspect_book(path: &Path) -> Result<BookSummary, ExcelFormError> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let format = RepoFormat::from_name(&name).ok_or(ExcelFormError::InvalidFileName)?;
    if matches!(format, RepoFormat::Docx | RepoFormat::Doc) {
        return Err(ExcelFormError::ReadOnlyFormat(
            "це документ Word, а не книга Excel".to_owned(),
        ));
    }
    let bytes = read_bytes(path)?;
    let mut sheets = Vec::new();
    for sheet in workbook::sheet_names(&bytes)? {
        let (_, layout) = detect_sheet(&bytes, format, &sheet)?;
        sheets.push(SheetSummary {
            name: sheet,
            kind: layout.kind,
            kind_label: layout.kind_label.clone(),
            records: layout
                .records
                .iter()
                .filter(|record| !record.vacant)
                .count(),
            vacant: layout.records.iter().filter(|record| record.vacant).count(),
            editable_fields: layout.fields.iter().filter(|field| field.editable).count(),
        });
    }
    Ok(BookSummary {
        file_name: name,
        format,
        digest: files::sha256_hex(&bytes),
        writable: format == RepoFormat::Xlsx,
        read_only_reason: format.read_only_reason().map(str::to_owned),
        sheets,
    })
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormView {
    pub file_name: String,
    pub digest: String,
    pub writable: bool,
    pub read_only_reason: Option<String>,
    pub layout: FormLayout,
}

/// Форма одного аркуша з записами.
pub fn read_form(path: &Path, sheet: &str) -> Result<FormView, ExcelFormError> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let format = RepoFormat::from_name(&name).ok_or(ExcelFormError::InvalidFileName)?;
    if matches!(format, RepoFormat::Docx | RepoFormat::Doc) {
        return Err(ExcelFormError::ReadOnlyFormat(
            "це документ Word, а не книга Excel".to_owned(),
        ));
    }
    let bytes = read_bytes(path)?;
    let (_, layout) = detect_sheet(&bytes, format, sheet)?;
    Ok(FormView {
        file_name: name,
        digest: files::sha256_hex(&bytes),
        writable: format == RepoFormat::Xlsx && layout.kind != FormKind::Unknown,
        read_only_reason: format.read_only_reason().map(str::to_owned),
        layout,
    })
}

/// Межі відповіді [`check_extras`]: вона лишається малою за будь-якої книги.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtrasCaps {
    pub hidden_values: usize,
    pub title_lines: usize,
    pub tail_lines: usize,
    /// Клітинок в одному рядку `titleLines`/`tailLines`.
    pub line_cells: usize,
    pub text_in_number_cells: usize,
    pub formula_cells: usize,
    /// Символів тексту однієї клітинки чи формули (довші обрізаються з «…»).
    pub text_chars: usize,
}

pub const EXTRAS_CAPS: ExtrasCaps = ExtrasCaps {
    hidden_values: 200,
    title_lines: 20,
    tail_lines: 30,
    line_cells: 40,
    text_in_number_cells: 500,
    formula_cells: 500,
    text_chars: 512,
};

/// Значення під об'єднаною клітинкою (Excel його не показує, у записи воно не йде).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HiddenValue {
    pub reference: String,
    pub row: u32,
    pub column: u32,
    pub text: String,
    /// Об'єднання, під яким лежить значення, напр. `A10:A11`.
    pub merge: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LineCell {
    pub reference: String,
    pub column: u32,
    pub text: String,
}

/// Рядок аркуша поза записами (над шапкою чи під останнім записом): непорожні клітинки.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetLine {
    pub row: u32,
    pub cells: Vec<LineCell>,
}

/// Текст у графі, де решта значень — числа (напр. «55т», «17/15» у «№»).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextInNumberCell {
    pub reference: String,
    pub row: u32,
    pub column: u32,
    pub record_row: u32,
    pub field_id: String,
    pub label: String,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormulaCell {
    pub reference: String,
    pub row: u32,
    pub column: u32,
    pub formula: String,
}

/// Клітинки аркуша, потрібні «Перевірці заповнення» понад записи `excel_form_read`.
/// Лише читання; кожен перелік обмежено [`EXTRAS_CAPS`], а `…Total` — скільки було всього.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckExtras {
    pub file_name: String,
    pub sheet: String,
    pub kind: FormKind,
    pub reader_revision: u32,
    pub header_first_row: u32,
    pub header_last_row: u32,
    pub hidden_values: Vec<HiddenValue>,
    pub hidden_total: usize,
    pub title_lines: Vec<SheetLine>,
    pub title_total: usize,
    pub tail_lines: Vec<SheetLine>,
    pub tail_total: usize,
    pub text_in_number_cells: Vec<TextInNumberCell>,
    pub text_in_number_total: usize,
    pub formula_cells: Vec<FormulaCell>,
    pub formula_total: usize,
}

/// Текст клітинки для відповіді: без країв і не довший за `max` символів.
fn clip(text: &str, max: usize) -> String {
    let text = text.trim();
    if text.chars().count() <= max {
        return text.to_owned();
    }
    let mut out: String = text.chars().take(max.saturating_sub(1)).collect();
    out.push('…');
    out
}

/// Непорожні рядки `rows` (без прихованих значень), не більше `caps.line_cells` клітинок у рядку.
fn sheet_lines(
    grid: &workbook::SheetGrid,
    rows: impl Iterator<Item = u32>,
    caps: &ExtrasCaps,
) -> Vec<SheetLine> {
    rows.filter_map(|row| {
        let cells: Vec<LineCell> = grid
            .row_filled_columns(row)
            .into_iter()
            .take(caps.line_cells)
            .map(|column| LineCell {
                reference: xlsx_patch::cell_reference(row, column),
                column,
                text: clip(grid.text(row, column), caps.text_chars),
            })
            .collect();
        (!cells.is_empty()).then_some(SheetLine { row, cells })
    })
    .collect()
}

/// «-», «–», «—» у числовій графі — звичний запис порожнього значення, не текст у числі.
fn is_placeholder(text: &str) -> bool {
    matches!(text.trim(), "-" | "–" | "—")
}

fn collect_extras(
    file_name: &str,
    grid: &workbook::SheetGrid,
    layout: &FormLayout,
    limit: u32,
    caps: &ExtrasCaps,
) -> CheckExtras {
    let hidden: Vec<HiddenValue> = grid
        .hidden
        .iter()
        .filter(|(_, cell)| !cell.text.trim().is_empty())
        .map(|(&(row, column), cell)| HiddenValue {
            reference: xlsx_patch::cell_reference(row, column),
            row,
            column,
            text: clip(&cell.text, caps.text_chars),
            merge: grid
                .merge_at(row, column)
                .map(|merge| {
                    format!(
                        "{}:{}",
                        xlsx_patch::cell_reference(merge.first_row, merge.first_col),
                        xlsx_patch::cell_reference(merge.last_row, merge.last_col)
                    )
                })
                .unwrap_or_default(),
        })
        .collect();
    let recognized = layout.kind != FormKind::Unknown;
    let title = if recognized {
        sheet_lines(grid, 1..layout.header_first_row, caps)
    } else {
        Vec::new()
    };
    let tail_first = layout
        .records
        .iter()
        .map(|record| record.row + record.rows.max(1))
        .max()
        .unwrap_or(layout.header_last_row + 1);
    let tail = if recognized {
        sheet_lines(grid, tail_first..=limit, caps)
    } else {
        Vec::new()
    };
    let mut text_in_number = Vec::new();
    for field in &layout.fields {
        let cells: Vec<(u32, u32)> = layout
            .records
            .iter()
            .filter(|record| field.row_offset < record.rows)
            .map(|record| (record.row, record.row + field.row_offset))
            .collect();
        let mut numbers = 0;
        let mut texts = Vec::new();
        for &(record_row, row) in &cells {
            let Some(cell) = grid.cell(row, field.column) else {
                continue;
            };
            match cell.kind {
                workbook::CellKind::Number => numbers += 1,
                workbook::CellKind::Text
                    if cell.number.is_none()
                        && !cell.text.trim().is_empty()
                        && !is_placeholder(&cell.text) =>
                {
                    texts.push((record_row, row, cell));
                }
                _ => {}
            }
        }
        if field.kind != FieldKind::Number && (numbers == 0 || numbers < texts.len()) {
            continue;
        }
        text_in_number.extend(
            texts
                .into_iter()
                .map(|(record_row, row, cell)| TextInNumberCell {
                    reference: xlsx_patch::cell_reference(row, field.column),
                    row,
                    column: field.column,
                    record_row,
                    field_id: field.id.clone(),
                    label: field.label.clone(),
                    text: clip(&cell.text, caps.text_chars),
                }),
        );
    }
    text_in_number.sort_by_key(|cell| (cell.row, cell.column));
    let formulas: Vec<FormulaCell> = grid
        .formulas
        .iter()
        .map(|(&(row, column), formula)| FormulaCell {
            reference: xlsx_patch::cell_reference(row, column),
            row,
            column,
            formula: clip(formula, caps.text_chars),
        })
        .collect();
    CheckExtras {
        file_name: file_name.to_owned(),
        sheet: layout.sheet.clone(),
        kind: layout.kind,
        reader_revision: layout.reader_revision,
        header_first_row: layout.header_first_row,
        header_last_row: layout.header_last_row,
        hidden_total: hidden.len(),
        hidden_values: hidden.into_iter().take(caps.hidden_values).collect(),
        title_total: title.len(),
        title_lines: title.into_iter().take(caps.title_lines).collect(),
        tail_total: tail.len(),
        tail_lines: tail.into_iter().take(caps.tail_lines).collect(),
        text_in_number_total: text_in_number.len(),
        text_in_number_cells: text_in_number
            .into_iter()
            .take(caps.text_in_number_cells)
            .collect(),
        formula_total: formulas.len(),
        formula_cells: formulas.into_iter().take(caps.formula_cells).collect(),
    }
}

/// Додаткові клітинки одного аркуша для «Перевірки заповнення» (лише читання).
pub fn check_extras(path: &Path, sheet: &str) -> Result<CheckExtras, ExcelFormError> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let format = RepoFormat::from_name(&name).ok_or(ExcelFormError::InvalidFileName)?;
    if matches!(format, RepoFormat::Docx | RepoFormat::Doc) {
        return Err(ExcelFormError::ReadOnlyFormat(
            "це документ Word, а не книга Excel".to_owned(),
        ));
    }
    let bytes = read_bytes(path)?;
    let (grid, layout) = detect_sheet(&bytes, format, sheet)?;
    let limit = print_limit(&bytes, format, sheet)
        .unwrap_or(grid.max_row)
        .min(grid.max_row.max(1));
    Ok(collect_extras(&name, &grid, &layout, limit, &EXTRAS_CAPS))
}

/// Запит на запис у один запис форми.
#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteRequest {
    pub sheet: String,
    pub row: u32,
    pub record_key: String,
    pub expected_digest: String,
    pub expected_fingerprint: String,
    pub changes: Vec<FieldChange>,
    /// Новий запис: вставити рядки одразу після запису `row` (він — зразок оформлення)
    /// і заповнити їх `changes`. Ключові графи (ПІБ) обов'язкові.
    #[serde(default)]
    pub new_record: bool,
    /// Дія над записом: звичайна правка, «Звільнити посаду» чи «Видалити запис».
    #[serde(default)]
    pub action: RecordAction,
    /// Масове внесення: ті самі перевірки для кожного запису, один запис у файл і одна
    /// копія в історії. Коли не порожній, `row`/`recordKey`/`changes` ігноруються.
    #[serde(default)]
    pub batch: Vec<BatchItem>,
    /// «Повернути з історії»: назва копії з `<назва>.easywar-history/`. Файл стає таким, як
    /// копія (уся книга); поточний вміст спершу ляже в історію, тож повернення теж можна відкотити.
    #[serde(default)]
    pub restore: String,
    /// «Кошик»: повернути видалений запис `recordKey` з копії історії, збереженої перед
    /// видаленням. Запис вставляється після свого колишнього сусіда зверху з тими самими
    /// значеннями; решта файла не змінюється.
    #[serde(default)]
    pub undelete: String,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchItem {
    pub row: u32,
    pub record_key: String,
    pub changes: Vec<FieldChange>,
}

/// Найбільше записів в одному масовому внесенні.
pub const BATCH_LIMIT: usize = 200;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RecordAction {
    #[default]
    Edit,
    /// ПІБ → «вакант», особисті графи порожні; «Посада» й «№ з/п» лишаються.
    Vacate,
    /// Рядки запису видаляються зі зсувом угору, «№ з/п» нижчих записів — на 1 менше.
    Delete,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WritePreview {
    pub cells: Vec<PlannedCell>,
}

struct Prepared {
    bytes: Vec<u8>,
    /// Що латати правками: вихідна книга або книга з уже вставленими рядками нового запису.
    base: Vec<u8>,
    planned: Vec<PlannedCell>,
    edits: Vec<xlsx_patch::CellEdit>,
    layout: FormLayout,
    /// Запис змінює рядки чи ключ сам по собі — порожні `edits` не означають «нічого».
    new_record: bool,
    /// Повернення з історії: ці байти записуються замість латання `base`.
    replacement: Option<Vec<u8>>,
}

fn prepare(path: &Path, request: &WriteRequest) -> Result<Prepared, ExcelFormError> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let format = RepoFormat::from_name(&name).ok_or(ExcelFormError::InvalidFileName)?;
    if let Some(reason) = format.read_only_reason() {
        return Err(ExcelFormError::ReadOnlyFormat(reason.to_owned()));
    }
    if format != RepoFormat::Xlsx {
        return Err(ExcelFormError::ReadOnlyFormat(
            "це не книга Excel".to_owned(),
        ));
    }
    let bytes = read_bytes(path)?;
    if files::sha256_hex(&bytes) != request.expected_digest {
        return Err(ExcelFormError::FileChanged);
    }
    if !request.restore.is_empty() {
        return prepare_restore(path, bytes, format, request);
    }
    let (grid, layout) = detect_sheet(&bytes, format, &request.sheet)?;
    if layout.kind == FormKind::Unknown || layout.fingerprint != request.expected_fingerprint {
        return Err(ExcelFormError::StructureChanged);
    }
    if !request.undelete.is_empty() {
        return prepare_undelete(path, bytes, format, request, &layout);
    }
    if request.new_record {
        return prepare_new_record(bytes, format, request, &layout);
    }
    if !request.batch.is_empty() {
        return prepare_batch(bytes, request, layout, &grid);
    }
    match request.action {
        RecordAction::Edit => {}
        RecordAction::Vacate => return prepare_vacate(bytes, format, request, &layout, &grid),
        RecordAction::Delete => return prepare_delete(bytes, format, request, &layout, &grid),
    }
    let raw = xlsx_patch::sheet_raw_cells(&bytes, &request.sheet)?;
    let (planned, edits) = plan::plan_changes(
        &layout,
        &grid,
        &raw,
        request.row,
        &request.record_key,
        &request.changes,
    )?;
    Ok(Prepared {
        base: bytes.clone(),
        bytes,
        planned,
        edits,
        layout,
        new_record: false,
        replacement: None,
    })
}

/// Найбільше клітинок у «було → стане» повернення; решта — одним рядком «ще клітинок».
const RESTORE_PREVIEW_LIMIT: usize = 300;

/// Підпис клітинки: запис і графа форми, якщо клітинка в записі, інакше номер рядка.
fn cell_label(layout: &FormLayout, row: u32, col: u32) -> String {
    let record = layout
        .records
        .iter()
        .find(|record| (record.row..record.row + record.rows.max(1)).contains(&row));
    let field = record.and_then(|record| {
        layout
            .fields
            .iter()
            .find(|field| field.column == col && record.row + field.row_offset == row)
    });
    match (record, field) {
        (Some(record), Some(field)) if !record.key.is_empty() => {
            format!("{} · {}", record.key, field.label)
        }
        (_, Some(field)) => field.label.clone(),
        _ => format!("Рядок {row}"),
    }
}

/// Повернення з історії: уся книга стає такою, як копія; «було → стане» — по аркушу форми.
fn prepare_restore(
    path: &Path,
    bytes: Vec<u8>,
    format: RepoFormat,
    request: &WriteRequest,
) -> Result<Prepared, ExcelFormError> {
    let copy = read_bytes(&files::history_copy_path(path, &request.restore)?)?;
    if workbook::detect_format(&copy) != workbook::detect_format(&bytes) {
        return Err(ExcelFormError::InvalidWorkbook(
            "копія в історії не є книгою Excel".to_owned(),
        ));
    }
    if files::sha256_hex(&copy) == files::sha256_hex(&bytes) {
        return Err(ExcelFormError::NothingToWrite);
    }
    let (current, layout_now) = detect_sheet(&bytes, format, &request.sheet)?;
    let (restored, layout_then) = detect_sheet(&copy, format, &request.sheet)?;
    let mut keys: Vec<(u32, u32)> = current
        .cells
        .keys()
        .chain(restored.cells.keys())
        .copied()
        .collect();
    keys.sort_unstable();
    keys.dedup();
    let changed: Vec<(u32, u32)> = keys
        .into_iter()
        .filter(|&(row, col)| current.text(row, col).trim() != restored.text(row, col).trim())
        .collect();
    let mut planned = Vec::new();
    if layout_now.records.len() != layout_then.records.len() || current.max_row != restored.max_row
    {
        planned.push(PlannedCell {
            reference: "рядки".to_owned(),
            field_id: String::new(),
            label: "Записів у формі · рядків на аркуші".to_owned(),
            before: format!("{} · {}", layout_now.records.len(), current.max_row),
            after: format!("{} · {}", layout_then.records.len(), restored.max_row),
            written_as: "row".to_owned(),
            warning: None,
        });
    }
    for &(row, col) in changed.iter().take(RESTORE_PREVIEW_LIMIT) {
        planned.push(PlannedCell {
            reference: xlsx_patch::cell_reference(row, col),
            field_id: String::new(),
            label: cell_label(&layout_then, row, col),
            before: current.text(row, col).trim().to_owned(),
            after: restored.text(row, col).trim().to_owned(),
            written_as: "restore".to_owned(),
            warning: None,
        });
    }
    if changed.len() > RESTORE_PREVIEW_LIMIT {
        planned.push(PlannedCell {
            reference: "…".to_owned(),
            field_id: String::new(),
            label: format!("Ще клітинок: {}", changed.len() - RESTORE_PREVIEW_LIMIT),
            before: String::new(),
            after: String::new(),
            written_as: "row".to_owned(),
            warning: None,
        });
    }
    if planned.is_empty() {
        planned.push(PlannedCell {
            reference: "книга".to_owned(),
            field_id: String::new(),
            label: "Інші аркуші або оформлення".to_owned(),
            before: "як зараз".to_owned(),
            after: "як у копії".to_owned(),
            written_as: "row".to_owned(),
            warning: None,
        });
    }
    Ok(Prepared {
        base: bytes.clone(),
        bytes,
        planned,
        edits: Vec::new(),
        layout: layout_then,
        new_record: true,
        replacement: Some(copy),
    })
}

fn int_of(text: &str) -> Option<i64> {
    let value: f64 = text.trim().replace(',', ".").parse().ok()?;
    (value.fract() == 0.0 && value.abs() < 1e9).then_some(value as i64)
}

/// Номер зразка для нового запису: ціле «N» або N із «N/M».
fn leading_number(text: &str) -> Option<i64> {
    int_of(text).or_else(|| layout::n_m_parts(text).map(|(number, _)| number))
}

/// Новий запис після запису-зразка: вставка рядків, «№ з/п» (з перенумерацією
/// наступних записів, якщо нумерація суцільна), ключові графи, далі — звичайний план.
/// «Кошик»: видалений запис береться з копії до видалення й вставляється після запису,
/// що стояв над ним, — нумерація зсувається так само, як при додаванні нового.
fn prepare_undelete(
    path: &Path,
    bytes: Vec<u8>,
    format: RepoFormat,
    request: &WriteRequest,
    layout: &FormLayout,
) -> Result<Prepared, ExcelFormError> {
    let copy = read_bytes(&files::history_copy_path(path, &request.undelete)?)?;
    let (_, copy_layout) = detect_sheet(&copy, format, &request.sheet)?;
    if copy_layout.fingerprint != layout.fingerprint {
        return Err(ExcelFormError::Undelete(
            "шапка аркуша змінилася після видалення — поверніть файл цілком з історії".to_owned(),
        ));
    }
    let wanted = layout::normalize_key(&request.record_key);
    let same = |record: &&layout::FormRecord| layout::normalize_key(&record.key) == wanted;
    let index = copy_layout
        .records
        .iter()
        .position(|record| same(&record))
        .ok_or_else(|| ExcelFormError::RecordNotFound(request.record_key.clone()))?;
    if layout.records.iter().any(|record| same(&record)) {
        return Err(ExcelFormError::Undelete(format!(
            "«{}» уже є у файлі",
            request.record_key
        )));
    }
    let deleted = &copy_layout.records[index];
    let above = index
        .checked_sub(1)
        .map(|above| &copy_layout.records[above])
        .ok_or_else(|| {
            ExcelFormError::Undelete(
                "це перший запис аркуша — поверніть файл цілком з історії".to_owned(),
            )
        })?;
    // Однакові ключі (кілька «вакант») розрізняємо порядковим номером: видалення інших
    // записів з тим самим ключем не прибирало, тож n-й у копії — це n-й і у файлі.
    let above_key = layout::normalize_key(&above.key);
    let same_above = |record: &&layout::FormRecord| layout::normalize_key(&record.key) == above_key;
    let nth = copy_layout.records[..index - 1]
        .iter()
        .filter(|record| same_above(record))
        .count();
    let in_copy = copy_layout
        .records
        .iter()
        .filter(|record| same_above(record))
        .count();
    let in_file: Vec<&layout::FormRecord> = layout
        .records
        .iter()
        .filter(|record| same_above(record))
        .collect();
    let anchor = match in_file.get(nth) {
        Some(anchor) if in_file.len() == in_copy => *anchor,
        _ => {
            return Err(ExcelFormError::Undelete(format!(
                "не знайдено однозначно запис «{}», що стояв над видаленим",
                above.key
            )))
        }
    };
    let raw = xlsx_patch::sheet_raw_cells(&copy, &request.sheet)?;
    let changes = copy_layout
        .fields
        .iter()
        .filter(|field| field.editable || field.key)
        .filter(|field| Some(field.column) != copy_layout.number_column)
        .filter(|field| {
            !raw.get(&(deleted.row + field.row_offset, field.column))
                .is_some_and(|cell| cell.has_formula)
        })
        .filter_map(|field| {
            let value = deleted.values.get(&field.id)?.trim();
            (!value.is_empty()).then(|| FieldChange {
                field_id: field.id.clone(),
                value: value.to_owned(),
            })
        })
        .collect();
    let insert = WriteRequest {
        row: anchor.row,
        record_key: anchor.key.clone(),
        changes,
        new_record: true,
        undelete: String::new(),
        ..request.clone()
    };
    let mut prepared = prepare_new_record(bytes, format, &insert, layout)?;
    if let Some(first) = prepared.planned.first_mut() {
        first.label = "Повернутий запис".to_owned();
        first.after = format!("повернуто з кошика після «{}»", anchor.key);
    }
    Ok(prepared)
}

fn prepare_new_record(
    bytes: Vec<u8>,
    format: RepoFormat,
    request: &WriteRequest,
    layout: &FormLayout,
) -> Result<Prepared, ExcelFormError> {
    let index = layout
        .records
        .iter()
        .position(|record| record.row == request.row)
        .ok_or_else(|| ExcelFormError::RecordNotFound(request.record_key.clone()))?;
    let template = &layout.records[index];
    if layout::normalize_key(&template.key) != layout::normalize_key(&request.record_key) {
        return Err(ExcelFormError::RecordMoved {
            expected: request.record_key.clone(),
            found: template.key.clone(),
        });
    }
    let key_fields: Vec<&FormField> = layout.fields.iter().filter(|field| field.key).collect();
    let mut key_edits = Vec::new();
    for field in &key_fields {
        let value = request
            .changes
            .iter()
            .find(|change| change.field_id == field.id)
            .map(|change| change.value.trim().to_owned())
            .unwrap_or_default();
        if value.is_empty() {
            return Err(ExcelFormError::InvalidValue(format!(
                "для нового запису заповніть «{}»",
                field.label
            )));
        }
        key_edits.push((*field, value));
    }
    let insert = rows::RowInsert {
        after: template.row + template.rows - 1,
        count: template.rows,
        template_first: template.row,
    };
    let new_row = insert.after + 1;
    let inserted = rows::insert_rows(&bytes, &request.sheet, &insert)?;
    let mut planned = vec![PlannedCell {
        reference: if insert.count > 1 {
            format!("рядки {}–{}", new_row, new_row + insert.count - 1)
        } else {
            format!("рядок {new_row}")
        },
        field_id: String::new(),
        label: "Новий запис".to_owned(),
        before: String::new(),
        after: format!("вставлено після «{}», оформлення як у нього", template.key),
        written_as: "row".to_owned(),
        warning: None,
    }];
    let mut first_edits = Vec::new();
    if let Some(num_col) = layout.number_column {
        let grid = workbook::read_sheet(&bytes, &request.sheet)?;
        // Зразок «N/M»: новий запис отримує N + 1, частина «/M» не переноситься
        // (питання власника Q1, типове рішення).
        let mut number = leading_number(grid.text(template.row, num_col)).unwrap_or(0) + 1;
        first_edits.push((new_row, num_col, number, String::new()));
        // Суцільна нумерація: наступні записи з тим самим номером зсуваються на +1.
        for record in &layout.records[index + 1..] {
            let current = grid.text(record.row, num_col).trim().to_owned();
            if int_of(&current) != Some(number) {
                break;
            }
            number += 1;
            first_edits.push((record.row + insert.count, num_col, number, current));
        }
    }
    let mut edits: Vec<xlsx_patch::CellEdit> = Vec::new();
    for (row, col, number, before) in &first_edits {
        edits.push(xlsx_patch::CellEdit {
            row: *row,
            col: *col,
            value: xlsx_patch::CellWrite::Number(*number as f64),
        });
        planned.push(PlannedCell {
            reference: xlsx_patch::cell_reference(*row, *col),
            field_id: String::new(),
            label: "№ з/п".to_owned(),
            before: before.clone(),
            after: number.to_string(),
            written_as: "number".to_owned(),
            warning: None,
        });
    }
    for (field, value) in &key_edits {
        let row = new_row + field.row_offset;
        edits.push(xlsx_patch::CellEdit {
            row,
            col: field.column,
            value: xlsx_patch::CellWrite::Text(value.clone()),
        });
        planned.push(PlannedCell {
            reference: xlsx_patch::cell_reference(row, field.column),
            field_id: field.id.clone(),
            label: field.label.clone(),
            before: String::new(),
            after: value.clone(),
            written_as: "text".to_owned(),
            warning: None,
        });
    }
    let base = xlsx_patch::patch_xlsx(&inserted, &request.sheet, &edits)?;
    let (grid, new_layout) = detect_sheet(&base, format, &request.sheet)?;
    let key = key_edits
        .iter()
        .map(|(_, value)| value.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect::<Vec<_>>()
        .join(" — ");
    let found = new_layout
        .records
        .iter()
        .find(|record| record.row == new_row);
    if new_layout.fingerprint != layout.fingerprint
        || new_layout.records.len() != layout.records.len() + 1
        || found
            .is_none_or(|record| layout::normalize_key(&record.key) != layout::normalize_key(&key))
    {
        return Err(ExcelFormError::VerificationFailed(
            "після вставки рядків форма розпізнається інакше — нічого не записано".to_owned(),
        ));
    }
    let rest: Vec<FieldChange> = request
        .changes
        .iter()
        .filter(|change| !key_fields.iter().any(|field| field.id == change.field_id))
        .cloned()
        .collect();
    let raw = xlsx_patch::sheet_raw_cells(&base, &request.sheet)?;
    let (more_planned, more_edits) =
        plan::plan_changes(&new_layout, &grid, &raw, new_row, &key, &rest)?;
    planned.extend(more_planned);
    Ok(Prepared {
        bytes,
        base,
        planned,
        edits: more_edits,
        layout: new_layout,
        new_record: true,
        replacement: None,
    })
}

/// Масове внесення: кожен запис плануюється звичайним `plan_changes`, правки — разом.
fn prepare_batch(
    bytes: Vec<u8>,
    request: &WriteRequest,
    layout: FormLayout,
    grid: &workbook::SheetGrid,
) -> Result<Prepared, ExcelFormError> {
    if request.batch.len() > BATCH_LIMIT {
        return Err(ExcelFormError::InvalidValue(format!(
            "за раз — не більше {BATCH_LIMIT} записів"
        )));
    }
    if request.new_record || request.action != RecordAction::Edit {
        return Err(ExcelFormError::InvalidValue(
            "масово можна лише вносити значення".to_owned(),
        ));
    }
    let raw = xlsx_patch::sheet_raw_cells(&bytes, &request.sheet)?;
    let mut planned = Vec::new();
    let mut edits: Vec<xlsx_patch::CellEdit> = Vec::new();
    let mut seen = std::collections::BTreeSet::new();
    for item in &request.batch {
        let (item_planned, item_edits) = plan::plan_changes(
            &layout,
            grid,
            &raw,
            item.row,
            &item.record_key,
            &item.changes,
        )?;
        for edit in &item_edits {
            if !seen.insert((edit.row, edit.col)) {
                return Err(ExcelFormError::InvalidValue(format!(
                    "клітинка {} у пакеті двічі",
                    xlsx_patch::cell_reference(edit.row, edit.col)
                )));
            }
        }
        let name = item
            .record_key
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        planned.extend(item_planned.into_iter().map(|mut cell| {
            cell.label = format!("{name} · {}", cell.label);
            cell
        }));
        edits.extend(item_edits);
    }
    Ok(Prepared {
        base: bytes.clone(),
        bytes,
        planned,
        edits,
        layout,
        new_record: false,
        replacement: None,
    })
}

/// Запис за рядком і ключем, як його бачить користувач (захист від зсуву рядків).
fn locate_record<'a>(
    layout: &'a FormLayout,
    request: &WriteRequest,
) -> Result<(usize, &'a layout::FormRecord), ExcelFormError> {
    let index = layout
        .records
        .iter()
        .position(|record| record.row == request.row)
        .ok_or_else(|| ExcelFormError::RecordNotFound(request.record_key.clone()))?;
    let record = &layout.records[index];
    if layout::normalize_key(&record.key) != layout::normalize_key(&request.record_key) {
        return Err(ExcelFormError::RecordMoved {
            expected: request.record_key.clone(),
            found: record.key.clone(),
        });
    }
    Ok((index, record))
}

/// Графа описує посаду, а не людину: лишається при звільненні посади.
fn describes_post(field: &FormField) -> bool {
    let label = field.label.to_lowercase();
    let label = label.trim();
    label.starts_with("посада") || label.starts_with("штатн")
}

/// «Звільнити посаду»: ПІБ → «вакант», особисті графи запису очищаються.
fn prepare_vacate(
    bytes: Vec<u8>,
    format: RepoFormat,
    request: &WriteRequest,
    layout: &FormLayout,
    grid: &workbook::SheetGrid,
) -> Result<Prepared, ExcelFormError> {
    if layout.number_column.is_none() {
        return Err(ExcelFormError::InvalidValue(
            "у цій формі немає посад — запис можна лише видалити".to_owned(),
        ));
    }
    let (_, record) = locate_record(layout, request)?;
    if record.vacant {
        return Err(ExcelFormError::NothingToWrite);
    }
    let key_fields: Vec<&FormField> = layout.fields.iter().filter(|field| field.key).collect();
    let mut planned = Vec::new();
    let mut edits = Vec::new();
    for (position, field) in key_fields.iter().enumerate() {
        let row = record.row + field.row_offset;
        if field.row_offset >= record.rows || grid.is_formula(row, field.column) {
            continue;
        }
        let after = if position == 0 { "вакант" } else { "" };
        let before = grid.text(row, field.column).trim().to_owned();
        if before == after {
            continue;
        }
        edits.push(xlsx_patch::CellEdit {
            row,
            col: field.column,
            value: if after.is_empty() {
                xlsx_patch::CellWrite::Empty
            } else {
                xlsx_patch::CellWrite::Text(after.to_owned())
            },
        });
        planned.push(PlannedCell {
            reference: xlsx_patch::cell_reference(row, field.column),
            field_id: field.id.clone(),
            label: field.label.clone(),
            before,
            after: after.to_owned(),
            written_as: if after.is_empty() { "empty" } else { "text" }.to_owned(),
            warning: None,
        });
    }
    let clear: Vec<FieldChange> = layout
        .fields
        .iter()
        .filter(|field| field.editable && !describes_post(field) && field.row_offset < record.rows)
        .filter(|field| {
            let row = record.row + field.row_offset;
            !grid.text(row, field.column).trim().is_empty() && !grid.is_formula(row, field.column)
        })
        .map(|field| FieldChange {
            field_id: field.id.clone(),
            value: String::new(),
        })
        .collect();
    let raw = xlsx_patch::sheet_raw_cells(&bytes, &request.sheet)?;
    let (more_planned, more_edits) =
        plan::plan_changes(layout, grid, &raw, request.row, &request.record_key, &clear)?;
    planned.extend(more_planned);
    edits.extend(more_edits);
    let patched = xlsx_patch::patch_xlsx(&bytes, &request.sheet, &edits)?;
    let (_, new_layout) = detect_sheet(&patched, format, &request.sheet)?;
    if new_layout.fingerprint != layout.fingerprint
        || new_layout.records.len() != layout.records.len()
        || !new_layout
            .records
            .iter()
            .any(|found| found.row == record.row && found.vacant)
    {
        return Err(ExcelFormError::VerificationFailed(
            "після звільнення посади форма розпізнається інакше — нічого не записано".to_owned(),
        ));
    }
    Ok(Prepared {
        base: bytes.clone(),
        bytes,
        planned,
        edits,
        layout: new_layout,
        new_record: true,
        replacement: None,
    })
}

/// «Видалити запис»: рядки запису видаляються, «№ з/п» нижчих записів — на 1 менше.
fn prepare_delete(
    bytes: Vec<u8>,
    format: RepoFormat,
    request: &WriteRequest,
    layout: &FormLayout,
    grid: &workbook::SheetGrid,
) -> Result<Prepared, ExcelFormError> {
    let (index, record) = locate_record(layout, request)?;
    let delete = rows::RowDelete {
        first: record.row,
        count: record.rows,
    };
    let removed = rows::delete_rows(&bytes, &request.sheet, &delete)?;
    let mut planned = vec![PlannedCell {
        reference: if record.rows > 1 {
            format!("рядки {}–{}", record.row, record.row + record.rows - 1)
        } else {
            format!("рядок {}", record.row)
        },
        field_id: String::new(),
        label: "Видалений запис".to_owned(),
        before: record.key.clone(),
        after: "рядки видалено, нижчі записи піднято".to_owned(),
        written_as: "row".to_owned(),
        warning: None,
    }];
    let mut edits = Vec::new();
    if let Some(num_col) = layout.number_column {
        // Суцільна нумерація: наступні записи з номером на 1 більшим зсуваються на −1.
        if let Some(mut number) = int_of(grid.text(record.row, num_col)) {
            for next in &layout.records[index + 1..] {
                let current = grid.text(next.row, num_col).trim().to_owned();
                if int_of(&current) != Some(number + 1) {
                    break;
                }
                let row = next.row - record.rows;
                edits.push(xlsx_patch::CellEdit {
                    row,
                    col: num_col,
                    value: xlsx_patch::CellWrite::Number(number as f64),
                });
                planned.push(PlannedCell {
                    reference: xlsx_patch::cell_reference(row, num_col),
                    field_id: String::new(),
                    label: "№ з/п".to_owned(),
                    before: current,
                    after: number.to_string(),
                    written_as: "number".to_owned(),
                    warning: None,
                });
                number += 1;
            }
        }
    }
    let (_, new_layout) = detect_sheet(&removed, format, &request.sheet)?;
    let shifted_ok = layout.records[index + 1..]
        .iter()
        .zip(&new_layout.records[index..])
        .all(|(old, new)| {
            new.row == old.row - record.rows
                && layout::normalize_key(&new.key) == layout::normalize_key(&old.key)
        });
    if new_layout.fingerprint != layout.fingerprint
        || new_layout.records.len() + 1 != layout.records.len()
        || !shifted_ok
    {
        return Err(ExcelFormError::VerificationFailed(
            "після видалення рядків форма розпізнається інакше — нічого не записано".to_owned(),
        ));
    }
    Ok(Prepared {
        bytes,
        base: removed,
        planned,
        edits,
        layout: new_layout,
        new_record: true,
        replacement: None,
    })
}

/// «Було → стане» без запису.
pub fn preview_write(path: &Path, request: &WriteRequest) -> Result<WritePreview, ExcelFormError> {
    let prepared = prepare(path, request)?;
    Ok(WritePreview {
        cells: prepared.planned,
    })
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteOutcome {
    pub cells: Vec<PlannedCell>,
    pub digest_before: String,
    pub digest_after: String,
    pub history_copy: String,
}

fn verify_written(
    bytes: &[u8],
    request: &WriteRequest,
    prepared: &Prepared,
) -> Result<(), ExcelFormError> {
    let grid = workbook::read_sheet(bytes, &request.sheet)?;
    let layout = layout::detect(
        &grid,
        xlsx_patch::print_area_last_row(bytes, &request.sheet),
    );
    if layout.fingerprint != prepared.layout.fingerprint
        || layout.records.len() != prepared.layout.records.len()
    {
        return Err(ExcelFormError::VerificationFailed(
            "змінилася шапка або кількість записів".to_owned(),
        ));
    }
    for cell in prepared
        .planned
        .iter()
        .filter(|cell| cell.written_as != "row")
    {
        let (row, col) = xlsx_patch::parse_reference(&cell.reference)
            .ok_or_else(|| ExcelFormError::VerificationFailed(cell.reference.clone()))?;
        if grid.text(row, col).trim() != cell.after {
            return Err(ExcelFormError::VerificationFailed(format!(
                "{}: прочитано «{}», очікували «{}»",
                cell.reference,
                grid.text(row, col),
                cell.after
            )));
        }
    }
    Ok(())
}

/// Записує зміни у файл: перевірки, копія в історію, атомарний запис, перечитування.
pub fn write_form(path: &Path, request: &WriteRequest) -> Result<WriteOutcome, ExcelFormError> {
    write_form_by(path, request, "")
}

/// Скільки змінених клітинок описувати в записі історії; решта — лише лічильником.
const HISTORY_NOTE_CELLS: usize = 30;
/// Найдовше значення «було/стало» в записі історії, символів.
const HISTORY_NOTE_VALUE: usize = 120;

/// Дія запиту для списку версій: що саме зробили з файлом.
pub fn request_action(request: &WriteRequest) -> &'static str {
    if !request.restore.is_empty() {
        "restore"
    } else if !request.undelete.is_empty() {
        "undelete"
    } else if request.new_record {
        "add"
    } else if !request.batch.is_empty() {
        "batch"
    } else {
        match request.action {
            RecordAction::Edit => "edit",
            RecordAction::Vacate => "vacate",
            RecordAction::Delete => "delete",
        }
    }
}

fn short(value: &str) -> String {
    let mut chars = value.chars();
    let head: String = chars.by_ref().take(HISTORY_NOTE_VALUE).collect();
    if chars.next().is_some() {
        format!("{head}…")
    } else {
        head
    }
}

/// Як `write_form`, з підписом автора (назва профілю) у записі історії файла.
pub fn write_form_by(
    path: &Path,
    request: &WriteRequest,
    author: &str,
) -> Result<WriteOutcome, ExcelFormError> {
    files::ensure_not_open(path)?;
    let _lock = files::lock_for_write(path)?;
    let prepared = prepare(path, request)?;
    if prepared.edits.is_empty() && !prepared.new_record {
        return Err(ExcelFormError::NothingToWrite);
    }
    let new_bytes = match &prepared.replacement {
        Some(copy) => copy.clone(),
        None => {
            let patched = xlsx_patch::patch_xlsx(&prepared.base, &request.sheet, &prepared.edits)?;
            verify_written(&patched, request, &prepared)?;
            patched
        }
    };
    let digest_before = files::sha256_hex(&prepared.bytes);
    let digest_after = files::sha256_hex(&new_bytes);
    let note = serde_json::json!({
        "sheet": request.sheet,
        "row": request.row,
        "record": request.record_key,
        "cells": prepared.planned.iter().map(|cell| cell.reference.clone()).collect::<Vec<_>>(),
        "digestBefore": digest_before,
        "digestAfter": digest_after,
        "restoredFrom": request.restore,
        "action": request_action(request),
        "author": author.trim(),
        "changes": prepared.planned.iter().take(HISTORY_NOTE_CELLS).map(|cell| serde_json::json!({
            "reference": cell.reference,
            "label": cell.label,
            "before": short(&cell.before),
            "after": short(&cell.after),
        })).collect::<Vec<_>>(),
        "changeCount": prepared.planned.len(),
        "undeletedFrom": request.undelete,
    });
    let copy = files::save_history_copy(path, &prepared.bytes, &note)?;
    files::ensure_not_open(path)?;
    files::atomic_write(path, &new_bytes)?;
    let on_disk = read_bytes(path)?;
    if files::sha256_hex(&on_disk) != digest_after {
        let _ = files::atomic_write(path, &prepared.bytes);
        return Err(ExcelFormError::VerificationFailed(
            "файл на диску не збігся із записаним".to_owned(),
        ));
    }
    Ok(WriteOutcome {
        cells: prepared.planned,
        digest_before,
        digest_after,
        history_copy: copy
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
    })
}

/// Копія файла за дату (щоденне донесення): нова назва з датою, вміст — як у джерелі.
pub fn copy_for_date(path: &Path, date: NaiveDate) -> Result<String, ExcelFormError> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let format = RepoFormat::from_name(&name).ok_or(ExcelFormError::InvalidFileName)?;
    if format != RepoFormat::Xlsx {
        return Err(ExcelFormError::ReadOnlyFormat(
            format
                .read_only_reason()
                .unwrap_or("копію за дату EasyWAR робить лише для .xlsx")
                .to_owned(),
        ));
    }
    let target_name = files::dated_file_name(&name, date);
    let parent = path.parent().ok_or(ExcelFormError::InvalidFileName)?;
    let target = parent.join(&target_name);
    if target.exists() {
        return Err(ExcelFormError::AlreadyExists(target_name));
    }
    let bytes = read_bytes(path)?;
    workbook::sheet_names(&bytes)?;
    files::atomic_write(&target, &bytes)?;
    Ok(target_name)
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocView {
    pub file_name: String,
    pub digest: String,
    pub table: docx::DocTable,
    /// Прочитано з Word 97–2003 (`.doc`): знімки й копії стають файлами `.docx`.
    pub from_doc: bool,
}

/// Байти `.docx` для читання й знімків: `.docx` як є, `.doc` — перетворений у пам'яті.
/// Повертає (байти оригіналу, байти `.docx`, чи це `.doc`).
fn document_bytes(path: &Path, name: &str) -> Result<(Vec<u8>, Vec<u8>, bool), ExcelFormError> {
    let original = read_bytes(path)?;
    match RepoFormat::from_name(name) {
        Some(RepoFormat::Docx) => Ok((original.clone(), original, false)),
        Some(RepoFormat::Doc) => {
            let converted = doc_binary::doc_to_docx(&original)?;
            Ok((original, converted, true))
        }
        _ => Err(ExcelFormError::InvalidFileName),
    }
}

/// Назва файла з розширенням `.docx` замість `.doc`.
fn docx_name(name: &str) -> String {
    match name.rfind('.') {
        Some(dot) if dot > 0 && name[dot..].eq_ignore_ascii_case(".doc") => {
            format!("{}.docx", &name[..dot])
        }
        _ => name.to_owned(),
    }
}

pub fn read_document(path: &Path) -> Result<DocView, ExcelFormError> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let (original, bytes, from_doc) = document_bytes(path, &name)?;
    Ok(DocView {
        file_name: name,
        digest: files::sha256_hex(&original),
        table: docx::read_table(&bytes)?,
        from_doc,
    })
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocSnapshotOutcome {
    pub file_name: String,
    pub date_replaced: bool,
}

/// Знімок документа за дату: новий файл поруч із шаблоном, шаблон не змінюється.
pub fn document_snapshot(
    path: &Path,
    date: NaiveDate,
    edits: &[docx::DocCellEdit],
) -> Result<DocSnapshotOutcome, ExcelFormError> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let (_, bytes, _) = document_bytes(path, &name)?;
    docx::read_table(&bytes)?;
    let (out, date_replaced) = docx::snapshot(&bytes, Some(date), edits)?;
    let target_name = docx_name(&files::dated_file_name(&name, date));
    write_new_document(path, &target_name, &out)?;
    Ok(DocSnapshotOutcome {
        file_name: target_name,
        date_replaced,
    })
}

/// Копія `.doc` у форматі `.docx` поруч з оригіналом (текст і таблиці); `.doc` не змінюється.
pub fn document_convert(path: &Path) -> Result<DocSnapshotOutcome, ExcelFormError> {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    if RepoFormat::from_name(&name) != Some(RepoFormat::Doc) {
        return Err(ExcelFormError::ReadOnlyFormat(
            "у .docx перетворюється лише документ Word 97–2003 (.doc)".to_owned(),
        ));
    }
    let (_, bytes, _) = document_bytes(path, &name)?;
    let target_name = docx_name(&name);
    write_new_document(path, &target_name, &bytes)?;
    Ok(DocSnapshotOutcome {
        file_name: target_name,
        date_replaced: false,
    })
}

fn write_new_document(path: &Path, target_name: &str, bytes: &[u8]) -> Result<(), ExcelFormError> {
    let target = path
        .parent()
        .ok_or(ExcelFormError::InvalidFileName)?
        .join(target_name);
    if target.exists() {
        return Err(ExcelFormError::AlreadyExists(target_name.to_owned()));
    }
    files::atomic_write(&target, bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(
        layout: &FormLayout,
        digest: &str,
        row: u32,
        key: &str,
        changes: &[(&str, &str)],
    ) -> WriteRequest {
        WriteRequest {
            sheet: layout.sheet.clone(),
            row,
            record_key: key.into(),
            expected_digest: digest.into(),
            expected_fingerprint: layout.fingerprint.clone(),
            changes: changes
                .iter()
                .map(|(id, value)| FieldChange {
                    field_id: (*id).into(),
                    value: (*value).into(),
                })
                .collect(),
            new_record: false,
            action: RecordAction::Edit,
            batch: vec![],
            restore: String::new(),
            undelete: String::new(),
        }
    }

    #[test]
    fn new_person_gets_rows_number_and_key_after_the_template() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("БР.xlsx");
        fs::write(&path, synthetic::roster_workbook()).unwrap();
        let view = read_form(&path, "БР").unwrap();
        let template = view.layout.records[0].clone();
        let key_field = view
            .layout
            .fields
            .iter()
            .find(|field| field.key)
            .unwrap()
            .id
            .clone();
        let mut add = request(
            &view.layout,
            &view.digest,
            template.row,
            &template.key,
            &[(key_field.as_str(), "Новенко Олег Олегович"), ("G", "12")],
        );
        add.new_record = true;
        let preview = preview_write(&path, &add).unwrap();
        assert_eq!(preview.cells[0].written_as, "row");
        assert_eq!(files::sha256_hex(&fs::read(&path).unwrap()), view.digest);
        write_form(&path, &add).unwrap();
        let after = read_form(&path, "БР").unwrap();
        assert_eq!(after.layout.fingerprint, view.layout.fingerprint);
        assert_eq!(after.layout.records.len(), view.layout.records.len() + 1);
        let added = &after.layout.records[1];
        assert_eq!(added.row, template.row + template.rows);
        assert_eq!(added.key, "Новенко Олег Олегович");
        assert_eq!(added.section, template.section);
        assert_eq!(added.values["G"], "12");
        // Записи нижче зсунулися й не загубилися.
        for (old, new) in view.layout.records[1..]
            .iter()
            .zip(&after.layout.records[2..])
        {
            assert_eq!(new.key, old.key);
            assert_eq!(new.row, old.row + template.rows);
        }
        // Без ПІБ новий запис не створюється.
        let fresh = read_form(&path, "БР").unwrap();
        let mut empty = request(
            &fresh.layout,
            &fresh.digest,
            template.row,
            &template.key,
            &[("G", "1")],
        );
        empty.new_record = true;
        assert!(matches!(
            preview_write(&path, &empty),
            Err(ExcelFormError::InvalidValue(_))
        ));
    }

    #[test]
    fn vacate_keeps_the_post_and_clears_the_person() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("БР.xlsx");
        fs::write(&path, synthetic::roster_workbook()).unwrap();
        let view = read_form(&path, "БР").unwrap();
        let person = view.layout.records[1].clone();
        let mut vacate = request(&view.layout, &view.digest, person.row, &person.key, &[]);
        vacate.action = RecordAction::Vacate;
        let preview = preview_write(&path, &vacate).unwrap();
        assert!(preview
            .cells
            .iter()
            .any(|cell| cell.after == "вакант" && cell.before == "Пробний Петро"));
        write_form(&path, &vacate).unwrap();
        let after = read_form(&path, "БР").unwrap();
        let record = &after.layout.records[1];
        assert!(record.vacant);
        assert_eq!(record.key, "вакант");
        assert_eq!(after.layout.records.len(), view.layout.records.len());
        let grid = workbook::read_sheet(&fs::read(&path).unwrap(), "БР").unwrap();
        assert_eq!(grid.text(person.row, 2), "Штурман");
        assert_eq!(grid.text(person.row, 1), "2");
        assert!(grid.text(person.row, 4).trim().is_empty());
        assert!(grid.text(person.row, 7).trim().is_empty());
        // Вже вакантну посаду звільняти нічого.
        let fresh = read_form(&path, "БР").unwrap();
        let mut again = request(&fresh.layout, &fresh.digest, person.row, "вакант", &[]);
        again.action = RecordAction::Vacate;
        assert!(matches!(
            preview_write(&path, &again),
            Err(ExcelFormError::NothingToWrite)
        ));
    }

    #[test]
    fn delete_removes_rows_and_renumbers_the_section() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("БР.xlsx");
        fs::write(&path, synthetic::roster_workbook()).unwrap();
        let view = read_form(&path, "БР").unwrap();
        let vacant = view
            .layout
            .records
            .iter()
            .find(|record| record.vacant)
            .unwrap()
            .clone();
        let below = view
            .layout
            .records
            .iter()
            .find(|record| record.row > vacant.row)
            .unwrap()
            .clone();
        let mut delete = request(&view.layout, &view.digest, vacant.row, &vacant.key, &[]);
        delete.action = RecordAction::Delete;
        let preview = preview_write(&path, &delete).unwrap();
        assert_eq!(preview.cells[0].written_as, "row");
        assert!(preview
            .cells
            .iter()
            .any(|cell| cell.label == "№ з/п" && cell.before == "2" && cell.after == "1"));
        write_form(&path, &delete).unwrap();
        let after = read_form(&path, "БР").unwrap();
        assert_eq!(after.layout.records.len(), view.layout.records.len() - 1);
        assert!(after.layout.records.iter().all(|record| !record.vacant));
        let moved = after
            .layout
            .records
            .iter()
            .find(|record| record.key == below.key && record.row == below.row - vacant.rows)
            .unwrap();
        assert_eq!(moved.values["E"], below.values["E"]);
        assert_eq!(moved.values["G"], below.values["G"]);
        let grid = workbook::read_sheet(&fs::read(&path).unwrap(), "БР").unwrap();
        assert_eq!(grid.text(moved.row, 1), "1");
        // Запис, потрібний формулі, не видаляється, файл не змінюється.
        let fresh = read_form(&path, "БР").unwrap();
        let first = fresh.layout.records[0].clone();
        let mut refused = request(&fresh.layout, &fresh.digest, first.row, &first.key, &[]);
        refused.action = RecordAction::Delete;
        assert!(matches!(
            write_form(&path, &refused),
            Err(ExcelFormError::ProtectedCell(_))
        ));
        assert_eq!(files::sha256_hex(&fs::read(&path).unwrap()), fresh.digest);
    }

    #[test]
    fn trash_returns_deleted_record_and_history_names_who_and_what() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("БР.xlsx");
        let original = synthetic::roster_workbook();
        fs::write(&path, &original).unwrap();
        let view = read_form(&path, "БР").unwrap();
        // Перший запис, який можна видалити: не вакант і не потрібний формулі.
        let target = view.layout.records[1..]
            .iter()
            .find(|record| {
                let mut probe = request(&view.layout, &view.digest, record.row, &record.key, &[]);
                probe.action = RecordAction::Delete;
                !record.vacant && preview_write(&path, &probe).is_ok()
            })
            .expect("запис для видалення")
            .clone();
        let mut delete = request(&view.layout, &view.digest, target.row, &target.key, &[]);
        delete.action = RecordAction::Delete;
        let removed = write_form_by(&path, &delete, "Синтетичний профіль").unwrap();

        let history = files::list_history(&path).unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].action, "delete");
        assert_eq!(history[0].author, "Синтетичний профіль");
        assert_eq!(history[0].record, target.key);
        assert_eq!(history[0].changes[0].label, "Видалений запис");

        let after = read_form(&path, "БР").unwrap();
        let mut undelete = request(&after.layout, &after.digest, 0, &target.key, &[]);
        undelete.undelete = removed.history_copy.clone();
        let preview = preview_write(&path, &undelete).unwrap();
        assert_eq!(preview.cells[0].label, "Повернутий запис");
        write_form_by(&path, &undelete, "Синтетичний профіль").unwrap();
        let back = read_form(&path, "БР").unwrap();
        assert_eq!(back.layout.records.len(), view.layout.records.len());
        let returned = back
            .layout
            .records
            .iter()
            .find(|record| record.key == target.key)
            .expect("запис повернуто");
        assert_eq!(returned.row, target.row);
        assert_eq!(returned.values, target.values);
        let grid_before = workbook::read_sheet(&original, "БР").unwrap();
        let grid_after = workbook::read_sheet(&fs::read(&path).unwrap(), "БР").unwrap();
        for record in &view.layout.records {
            assert_eq!(
                grid_after.text(record.row, 1),
                grid_before.text(record.row, 1)
            );
        }
        let history = files::list_history(&path).unwrap();
        assert_eq!(history[0].action, "undelete");

        // Запис уже у файлі — удруге не вставляється, файл не змінюється.
        let now = read_form(&path, "БР").unwrap();
        let mut twice = request(&now.layout, &now.digest, 0, &target.key, &[]);
        twice.undelete = removed.history_copy;
        assert!(matches!(
            write_form(&path, &twice),
            Err(ExcelFormError::Undelete(_))
        ));
        assert_eq!(files::sha256_hex(&fs::read(&path).unwrap()), now.digest);
    }

    #[test]
    fn restore_brings_back_history_copy_and_keeps_current_in_history() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("БР.xlsx");
        let original = synthetic::roster_workbook();
        fs::write(&path, &original).unwrap();
        let view = read_form(&path, "БР").unwrap();
        let person = view
            .layout
            .records
            .iter()
            .find(|record| !record.vacant)
            .unwrap()
            .clone();
        let edit = request(
            &view.layout,
            &view.digest,
            person.row,
            &person.key,
            &[("G", "777")],
        );
        let outcome = write_form(&path, &edit).unwrap();
        let after = read_form(&path, "БР").unwrap();

        // Чужі назви копій не приймаються.
        for bad in ["../БР.xlsx", ".lock", "manifest.jsonl", "немає.xlsx"] {
            let mut wrong = request(&after.layout, &after.digest, 0, "", &[]);
            wrong.restore = bad.into();
            assert!(preview_write(&path, &wrong).is_err(), "{bad}");
        }

        let mut back = request(&after.layout, &after.digest, 0, "", &[]);
        back.restore = outcome.history_copy.clone();
        let preview = preview_write(&path, &back).unwrap();
        let cell = preview
            .cells
            .iter()
            .find(|cell| cell.before == "777")
            .expect("клітинка наліту в «було → стане»");
        assert!(cell.label.contains("Наліт за 2026"));
        write_form(&path, &back).unwrap();
        assert_eq!(fs::read(&path).unwrap(), original);
        assert_eq!(files::list_history(&path).unwrap().len(), 2);

        // Файл змінився після перегляду — нічого не записується.
        let mut stale = request(&after.layout, &after.digest, 0, "", &[]);
        stale.restore = outcome.history_copy;
        assert!(matches!(
            write_form(&path, &stale),
            Err(ExcelFormError::FileChanged)
        ));
    }

    #[test]
    fn batch_writes_one_field_for_several_people_at_once() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("БР.xlsx");
        fs::write(&path, synthetic::roster_workbook()).unwrap();
        let view = read_form(&path, "БР").unwrap();
        let people: Vec<_> = view
            .layout
            .records
            .iter()
            .filter(|record| !record.vacant)
            .cloned()
            .collect();
        assert!(people.len() >= 2);
        let mut bulk = request(&view.layout, &view.digest, 0, "", &[]);
        bulk.batch = people
            .iter()
            .enumerate()
            .map(|(index, record)| BatchItem {
                row: record.row,
                record_key: record.key.clone(),
                changes: vec![FieldChange {
                    field_id: "G".into(),
                    value: format!("{}", 50 + index),
                }],
            })
            .collect();
        let preview = preview_write(&path, &bulk).unwrap();
        assert_eq!(preview.cells.len(), people.len());
        assert!(preview.cells[0].label.ends_with("· Наліт за 2026"));
        let outcome = write_form(&path, &bulk).unwrap();
        assert_eq!(outcome.cells.len(), people.len());
        let after = read_form(&path, "БР").unwrap();
        for (index, record) in people.iter().enumerate() {
            let fresh = after
                .layout
                .records
                .iter()
                .find(|found| found.row == record.row)
                .unwrap();
            assert_eq!(fresh.values["G"], format!("{}", 50 + index));
        }
        assert_eq!(files::list_history(&path).unwrap().len(), 1);
        // Один застарілий ключ — нічого не записується.
        let fresh = read_form(&path, "БР").unwrap();
        let mut stale = request(&fresh.layout, &fresh.digest, 0, "", &[]);
        stale.batch = vec![
            BatchItem {
                row: people[0].row,
                record_key: people[0].key.clone(),
                changes: vec![FieldChange {
                    field_id: "G".into(),
                    value: "1".into(),
                }],
            },
            BatchItem {
                row: people[1].row,
                record_key: "Інша Особа".into(),
                changes: vec![FieldChange {
                    field_id: "G".into(),
                    value: "1".into(),
                }],
            },
        ];
        assert!(matches!(
            write_form(&path, &stale),
            Err(ExcelFormError::RecordMoved { .. })
        ));
        assert_eq!(files::sha256_hex(&fs::read(&path).unwrap()), fresh.digest);
    }

    #[test]
    fn end_to_end_write_with_history_and_guards() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("БР помічників.xlsx");
        fs::write(&path, synthetic::roster_workbook()).unwrap();
        fs::write(dir.path().join("Рівень.xls"), b"\xD0\xCF\x11\xE0").unwrap();
        fs::write(dir.path().join("~$Інший.xlsx"), b"").unwrap();
        fs::write(dir.path().join("нотатки.txt"), b"").unwrap();

        let listed = scan_folder(dir.path()).unwrap();
        assert_eq!(
            listed.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(),
            vec!["БР помічників.xlsx", "Рівень.xls"]
        );
        assert!(listed[0].writable && !listed[1].writable);
        assert!(listed[1]
            .read_only_reason
            .as_deref()
            .unwrap()
            .contains(".xlsx"));

        let book = inspect_book(&path).unwrap();
        assert_eq!(book.sheets[0].kind, FormKind::Roster);
        assert_eq!(book.sheets[0].records, 3);
        assert_eq!(book.sheets[0].vacant, 1);
        assert_eq!(book.sheets[1].kind, FormKind::Unknown);

        let view = read_form(&path, "БР").unwrap();
        let ok = request(
            &view.layout,
            &view.digest,
            8,
            "Тестенко Іван Іванович",
            &[("G", "50"), ("K", "+")],
        );
        let preview = preview_write(&path, &ok).unwrap();
        assert_eq!(preview.cells.len(), 2);
        assert_eq!(
            files::sha256_hex(&fs::read(&path).unwrap()),
            view.digest,
            "попередній перегляд не пише"
        );

        let outcome = write_form(&path, &ok).unwrap();
        assert_eq!(outcome.digest_before, view.digest);
        let after = read_form(&path, "БР").unwrap();
        assert_eq!(after.digest, outcome.digest_after);
        assert_eq!(after.layout.records[0].values["G"], "50");
        assert_eq!(after.layout.records[0].values["K"], "+");
        let history = files::list_history(&path).unwrap();
        assert_eq!(history.len(), 1);
        let copy = fs::read(
            files::history_dir(&path)
                .unwrap()
                .join(&history[0].file_name),
        )
        .unwrap();
        assert_eq!(
            files::sha256_hex(&copy),
            view.digest,
            "в історії — файл до запису"
        );

        // Старий відбиток файла: відмова.
        assert_eq!(write_form(&path, &ok), Err(ExcelFormError::FileChanged));
        // Те саме значення ще раз — нічого записувати.
        let same = request(
            &after.layout,
            &after.digest,
            8,
            "Тестенко Іван Іванович",
            &[("G", "50")],
        );
        assert_eq!(
            write_form(&path, &same),
            Err(ExcelFormError::NothingToWrite)
        );
        // Файл відкрито в Excel.
        fs::write(dir.path().join("~$БР помічників.xlsx"), b"").unwrap();
        let fresh = request(
            &after.layout,
            &after.digest,
            8,
            "Тестенко Іван Іванович",
            &[("G", "51")],
        );
        assert_eq!(
            write_form(&path, &fresh),
            Err(ExcelFormError::FileOpenInExcel)
        );
        fs::remove_file(dir.path().join("~$БР помічників.xlsx")).unwrap();
        // Інший відбиток шапки.
        let mut wrong = fresh.clone();
        wrong.expected_fingerprint = "0".repeat(64);
        assert_eq!(
            write_form(&path, &wrong),
            Err(ExcelFormError::StructureChanged)
        );
        // Ключ з тим самим ПІБ в іншому рядку пишеться лише за своїм рядком.
        let second = request(
            &after.layout,
            &after.digest,
            15,
            "Тестенко Іван Іванович",
            &[("G", "13")],
        );
        write_form(&path, &second).unwrap();
        let last = read_form(&path, "БР").unwrap();
        assert_eq!(last.layout.records[0].values["G"], "50");
        assert_eq!(last.layout.records[3].values["G"], "13");
    }

    #[test]
    fn copy_for_date_and_read_only_formats() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Додаток ПММ 04.12.2026.xlsx");
        fs::write(&path, synthetic::fuel_workbook()).unwrap();
        let name = copy_for_date(&path, NaiveDate::from_ymd_opt(2026, 12, 5).unwrap()).unwrap();
        assert_eq!(name, "Додаток ПММ 05.12.2026.xlsx");
        assert_eq!(
            fs::read(dir.path().join(&name)).unwrap(),
            fs::read(&path).unwrap()
        );
        assert!(matches!(
            copy_for_date(&path, NaiveDate::from_ymd_opt(2026, 12, 5).unwrap()),
            Err(ExcelFormError::AlreadyExists(_))
        ));
        let xls = dir.path().join("Рівень.xls");
        fs::write(&xls, b"\xD0\xCF\x11\xE0").unwrap();
        let request = WriteRequest {
            sheet: "x".into(),
            row: 1,
            record_key: "x".into(),
            expected_digest: String::new(),
            expected_fingerprint: String::new(),
            changes: vec![],
            new_record: false,
            action: RecordAction::Edit,
            batch: vec![],
            restore: String::new(),
            undelete: String::new(),
        };
        assert!(matches!(
            write_form(&xls, &request),
            Err(ExcelFormError::ReadOnlyFormat(_))
        ));
        // Не CFB-файл з розширенням .doc не читається (помилку показує інтерфейс).
        assert!(read_document(&dir.path().join("Комісування.doc")).is_err());
    }

    #[test]
    fn document_snapshot_writes_new_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Комісування.docx");
        fs::write(&path, docx::synthetic_docx()).unwrap();
        let outcome = document_snapshot(
            &path,
            NaiveDate::from_ymd_opt(2026, 12, 5).unwrap(),
            &[docx::DocCellEdit {
                row: 2,
                cell: 2,
                text: "КрП: 05.12.2026".into(),
            }],
        )
        .unwrap();
        assert_eq!(outcome.file_name, "Комісування 05.12.2026.docx");
        assert!(outcome.date_replaced);
        let view = read_document(&dir.path().join(&outcome.file_name)).unwrap();
        assert_eq!(view.table.rows[2][2], "КрП: 05.12.2026");
        assert_eq!(
            read_document(&path).unwrap().table.rows[2][2],
            "",
            "шаблон не змінено"
        );
    }

    #[test]
    fn file_names_cannot_escape_folder() {
        let dir = Path::new("/synthetic");
        assert!(resolve_file(dir, "Форма.xlsx").is_ok());
        for bad in [
            "../Форма.xlsx",
            "sub/Форма.xlsx",
            "..\\Форма.xlsx",
            "~$Форма.xlsx",
            "Форма.exe",
            "/etc/passwd.xlsx",
            "",
        ] {
            assert_eq!(
                resolve_file(dir, bad),
                Err(ExcelFormError::InvalidFileName),
                "{bad}"
            );
        }
    }

    fn frame_rows(layout: &FormLayout) -> Vec<(u32, u32)> {
        layout
            .records
            .iter()
            .map(|record| (record.row, record.rows))
            .collect()
    }

    #[test]
    fn new_record_after_n_m_template() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("БР.xlsx");
        fs::write(&path, synthetic::roster_n_m_workbook()).unwrap();
        let view = read_form(&path, "БР").unwrap();
        let template = view
            .layout
            .records
            .iter()
            .find(|record| record.row == 10)
            .unwrap()
            .clone();
        assert_eq!(template.values["A"], "17/15");
        let mut add = request(
            &view.layout,
            &view.digest,
            template.row,
            &template.key,
            &[("E", "Новенко Олег Олегович"), ("G", "5")],
        );
        add.new_record = true;
        let preview = preview_write(&path, &add).unwrap();
        let numbers: Vec<_> = preview
            .cells
            .iter()
            .filter(|cell| cell.label == "№ з/п")
            .collect();
        // N + 1 після «17/15»; «/15» не переноситься (Q1), а «3» нижче не перенумеровується.
        assert_eq!(numbers.len(), 1);
        assert_eq!(numbers[0].reference, "A12");
        assert_eq!(numbers[0].after, "18");
        assert_eq!(numbers[0].written_as, "number");
        write_form(&path, &add).unwrap();
        let after = read_form(&path, "БР").unwrap();
        let rows: Vec<_> = after
            .layout
            .records
            .iter()
            .map(|record| (record.row, record.key.as_str(), record.values["A"].as_str()))
            .collect();
        assert_eq!(
            rows,
            vec![
                (8, "Зразковий Захар Захарович", "1"),
                (10, "Умовний Устим Устимович", "17/15"),
                (12, "Новенко Олег Олегович", "18"),
                (14, "Вигаданий Віктор Вікторович", "3"),
            ]
        );
        assert_eq!(after.layout.records[2].section, template.section);
        assert_eq!(after.layout.records[2].values["G"], "5");
        assert_eq!(after.layout.fingerprint, view.layout.fingerprint);
    }

    #[test]
    fn n_m_record_edit_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("БР.xlsx");
        fs::write(&path, synthetic::roster_n_m_workbook()).unwrap();
        let view = read_form(&path, "БР").unwrap();
        let person = view.layout.records[1].clone();
        assert_eq!((person.row, person.values["A"].as_str()), (10, "17/15"));
        let edit = request(
            &view.layout,
            &view.digest,
            10,
            &person.key,
            &[("G", "21"), ("F", "01.02.1991")],
        );
        let preview = preview_write(&path, &edit).unwrap();
        let references: Vec<_> = preview
            .cells
            .iter()
            .map(|cell| cell.reference.as_str())
            .collect();
        assert_eq!(references, vec!["G10", "F10"]);
        write_form(&path, &edit).unwrap();
        let after = read_form(&path, "БР").unwrap();
        assert_ne!(after.digest, view.digest);
        assert_eq!(frame_rows(&after.layout), vec![(8, 2), (10, 2), (12, 2)]);
        let edited = &after.layout.records[1];
        assert_eq!(edited.key, person.key);
        assert_eq!(edited.values["A"], "17/15");
        assert_eq!(edited.values["G"], "21");
        assert_eq!(edited.values["F"], "01.02.1991");
        for index in [0, 2] {
            assert_eq!(after.layout.records[index], view.layout.records[index]);
        }
        // Наступний запис у той самий рядок — за новим дайджестом.
        let again = request(
            &after.layout,
            &after.digest,
            10,
            &person.key,
            &[("G", "22")],
        );
        write_form(&path, &again).unwrap();
        let last = read_form(&path, "БР").unwrap();
        assert_eq!(last.layout.records[1].values["G"], "22");
        assert_eq!(last.layout.records[1].values["A"], "17/15");
    }

    #[test]
    fn merged_record_round_trip_after_hidden_fix() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ТрАЕ.xlsx");
        fs::write(&path, synthetic::training_hidden_workbook()).unwrap();
        let view = read_form(&path, "ТрАЕ").unwrap();
        assert_eq!(frame_rows(&view.layout), vec![(8, 2), (10, 2)]);
        assert!(view
            .layout
            .notes
            .iter()
            .any(|note| note.contains("приховані значення (3)")));
        let edit = request(
            &view.layout,
            &view.digest,
            10,
            "ПРОБНИЙ П.П.",
            &[("F", "21"), ("B", "Заст.")],
        );
        write_form(&path, &edit).unwrap();
        let after = read_form(&path, "ТрАЕ").unwrap();
        assert_eq!(frame_rows(&after.layout), vec![(8, 2), (10, 2)]);
        assert_eq!(after.layout.records[0], view.layout.records[0]);
        assert_eq!(after.layout.records[1].values["F"], "21");
        assert_eq!(after.layout.records[1].values["B"], "Заст.");
        assert_eq!(after.layout.fingerprint, view.layout.fingerprint);
        // Значення під об'єднаннями лишилися у файлі як були: EasyWAR їх не змінює.
        let grid = workbook::read_sheet(&fs::read(&path).unwrap(), "ТрАЕ").unwrap();
        assert_eq!(grid.hidden[&(11, 1)].number, Some(6.0));
        assert_eq!(grid.hidden[&(11, 4)].text, "ЗАЛИШКОВИЙ З.З.");
        assert_eq!(grid.hidden[&(11, 6)].number, Some(7.0));
        let hidden_write = request(
            &after.layout,
            &after.digest,
            10,
            "ПРОБНИЙ П.П.",
            &[("F+1", "1")],
        );
        assert!(matches!(
            preview_write(&path, &hidden_write),
            Err(ExcelFormError::ProtectedCell(_))
        ));
    }

    #[test]
    fn check_extras_caps_and_content() {
        let caps = &EXTRAS_CAPS;
        assert_eq!(
            (
                caps.hidden_values,
                caps.title_lines,
                caps.tail_lines,
                caps.line_cells,
                caps.text_in_number_cells,
                caps.formula_cells,
                caps.text_chars,
            ),
            (200, 20, 30, 40, 500, 500, 512)
        );
        let dir = tempfile::tempdir().unwrap();
        let line = |line: &SheetLine| -> (u32, Vec<String>) {
            (
                line.row,
                line.cells
                    .iter()
                    .map(|cell| format!("{}={}", cell.reference, cell.text))
                    .collect(),
            )
        };

        // Значення під об'єднаннями, рядки над шапкою й під записами, формули.
        let path = dir.path().join("ТрАЕ.xlsx");
        fs::write(&path, synthetic::training_hidden_workbook()).unwrap();
        let extras = check_extras(&path, "ТрАЕ").unwrap();
        assert_eq!(
            (extras.file_name.as_str(), extras.sheet.as_str()),
            ("ТрАЕ.xlsx", "ТрАЕ")
        );
        assert_eq!(extras.reader_revision, READER_REVISION);
        assert_eq!((extras.header_first_row, extras.header_last_row), (2, 4));
        let hidden: Vec<_> = extras
            .hidden_values
            .iter()
            .map(|value| {
                (
                    value.reference.as_str(),
                    value.text.as_str(),
                    value.merge.as_str(),
                )
            })
            .collect();
        assert_eq!(
            hidden,
            vec![
                ("A11", "6", "A10:A11"),
                ("D11", "ЗАЛИШКОВИЙ З.З.", "D10:D11"),
                ("F11", "7", "F10:F11"),
            ]
        );
        assert_eq!(extras.hidden_total, 3);
        assert_eq!(
            extras.title_lines.iter().map(line).collect::<Vec<_>>(),
            vec![(
                1,
                vec!["A1=Досягнутий рівень підготовки (синтетичний)".to_owned()]
            )]
        );
        assert_eq!(
            extras.tail_lines.iter().map(line).collect::<Vec<_>>(),
            vec![
                (
                    12,
                    vec![
                        "A12=Підготовлено до початку року".to_owned(),
                        "G12=1".to_owned()
                    ]
                ),
                (13, vec!["G13=2".to_owned()]),
                (14, vec!["A14=ПРИМІТКА: синтетичні дані".to_owned()]),
            ]
        );
        assert_eq!((extras.title_total, extras.tail_total), (1, 3));
        assert_eq!(extras.formula_total, 1);
        assert_eq!(extras.formula_cells[0].reference, "G13");
        assert!(
            extras.formula_cells[0].formula.contains("SUM(G12,1)"),
            "{}",
            extras.formula_cells[0].formula
        );
        assert!(extras.text_in_number_cells.is_empty());
        let json = serde_json::to_value(&extras).unwrap();
        assert_eq!(json["readerRevision"], 2);
        assert_eq!(json["kind"], serde_json::to_value(extras.kind).unwrap());
        assert_eq!(json["hiddenValues"][0]["merge"], "A10:A11");
        assert_eq!(json["tailLines"][0]["cells"][0]["reference"], "A12");
        assert_eq!(json["textInNumberTotal"], 0);
        assert_eq!(
            json["formulaCells"][0]["formula"],
            extras.formula_cells[0].formula
        );

        // Текст у числовій графі: «55т» серед тонн пального, «17/15» у «№».
        let fuel = dir.path().join("Пальне.xlsx");
        fs::write(&fuel, synthetic::fuel_workbook()).unwrap();
        let extras = check_extras(&fuel, "Лист1").unwrap();
        let texts: Vec<_> = extras
            .text_in_number_cells
            .iter()
            .map(|cell| {
                (
                    cell.reference.as_str(),
                    cell.record_row,
                    cell.field_id.as_str(),
                    cell.text.as_str(),
                )
            })
            .collect();
        assert_eq!(texts, vec![("D8", 8, "D", "55т")]);
        assert!(extras.text_in_number_cells[0].label.contains("Отримано"));
        assert_eq!(
            extras.tail_lines.iter().map(line).collect::<Vec<_>>(),
            vec![(
                11,
                vec!["B11=Командир частини (синтетичний підпис)".to_owned()]
            )]
        );
        let roster = dir.path().join("БР.xlsx");
        fs::write(&roster, synthetic::roster_n_m_workbook()).unwrap();
        let extras = check_extras(&roster, "БР").unwrap();
        let texts: Vec<_> = extras
            .text_in_number_cells
            .iter()
            .map(|cell| {
                (
                    cell.reference.as_str(),
                    cell.field_id.as_str(),
                    cell.text.as_str(),
                )
            })
            .collect();
        assert_eq!(texts, vec![("A10", "A", "17/15")]);
        assert!(extras.hidden_values.is_empty());

        // Обмеження: перелік урізано, а `…Total` — повна кількість.
        let small = ExtrasCaps {
            hidden_values: 2,
            title_lines: 0,
            tail_lines: 2,
            line_cells: 1,
            text_in_number_cells: 1,
            formula_cells: 0,
            text_chars: 6,
        };
        let bytes = synthetic::training_hidden_workbook();
        let grid = workbook::read_sheet(&bytes, "ТрАЕ").unwrap();
        let form = layout::detect(&grid, None);
        let capped = collect_extras("ТрАЕ.xlsx", &grid, &form, grid.max_row, &small);
        let hidden: Vec<_> = capped
            .hidden_values
            .iter()
            .map(|value| (value.reference.as_str(), value.text.as_str()))
            .collect();
        assert_eq!(hidden, vec![("A11", "6"), ("D11", "ЗАЛИШ…")]);
        assert_eq!(capped.hidden_total, 3);
        assert!(capped.title_lines.is_empty());
        assert_eq!(capped.title_total, 1);
        assert_eq!(
            capped.tail_lines.iter().map(line).collect::<Vec<_>>(),
            vec![
                (12, vec!["A12=Підго…".to_owned()]),
                (13, vec!["G13=2".to_owned()]),
            ]
        );
        assert_eq!(capped.tail_total, 3);
        assert!(capped.formula_cells.is_empty());
        assert_eq!(capped.formula_total, 1);
        let bytes = synthetic::fuel_workbook();
        let mut grid = workbook::read_sheet(&bytes, "Лист1").unwrap();
        let text = |text: &str| workbook::GridCell {
            text: text.to_owned(),
            kind: workbook::CellKind::Text,
            number: None,
        };
        grid.cells.insert((10, 4), text("2т"));
        // «-» у числовій графі — звичний запис порожнього значення, не текст.
        grid.cells.insert((8, 5), text("-"));
        let form = layout::detect(&grid, None);
        let capped = collect_extras("Пальне.xlsx", &grid, &form, grid.max_row, &small);
        assert_eq!(capped.text_in_number_total, 2);
        assert_eq!(capped.text_in_number_cells.len(), 1);
        assert_eq!(capped.text_in_number_cells[0].reference, "D8");

        // Справжнє обмеження: 250 клітинок під одним об'єднанням — у відповіді 200.
        let mut cells = Vec::new();
        for row in 1..=25 {
            for col in 'A'..='J' {
                cells.push(synthetic::SynthCell::text(
                    &format!("{col}{row}"),
                    &format!("Значення {col}{row}"),
                ));
            }
        }
        let path = dir.path().join("Багато.xlsx");
        fs::write(
            &path,
            synthetic::workbook(&[synthetic::SynthSheet {
                name: "Аркуш",
                cells,
                merges: vec!["A1:J25"],
                print_area: None,
            }]),
        )
        .unwrap();
        let extras = check_extras(&path, "Аркуш").unwrap();
        assert_eq!(extras.hidden_total, 249);
        assert_eq!(extras.hidden_values.len(), 200);
        assert_eq!(extras.hidden_values[0].reference, "B1");
        assert!(extras
            .hidden_values
            .iter()
            .all(|value| value.merge == "A1:J25"));

        // Документ Word перевірці таблиць не підлягає.
        let word = dir.path().join("Довідка.docx");
        fs::write(&word, b"not a docx").unwrap();
        assert!(matches!(
            check_extras(&word, "Документ"),
            Err(ExcelFormError::ReadOnlyFormat(_))
        ));
    }
}
