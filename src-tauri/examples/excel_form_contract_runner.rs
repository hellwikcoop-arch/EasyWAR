//! Контракт читача форм для JS-тестів і браузерного макета easyBASE.
//!
//! stdin: `{"cases":[{"name":"БР.xlsx","bytes":[80,75,…]}]}` — синтетичні книги, зібрані тестом.
//! stdout: один JSON `{readerRevision, caps, files, books, views, extras, errors}` у тій самій
//! формі, що повертають `table_repo_scan`, `excel_form_inspect`, `excel_form_read` і
//! `excel_form_check_extras`. Файли пишуться лише в тимчасову теку й після запуску зникають.
use easywar_lib::excel_forms::{
    check_extras, inspect_book, read_form, resolve_file, scan_folder, BookSummary, CheckExtras,
    ExtrasCaps, FormView, RepoFile, RepoFormat, EXTRAS_CAPS, READER_REVISION,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeSet,
    error::Error,
    fs,
    io::{self, Read},
    process::ExitCode,
};

const MAX_CASES: usize = 32;
const MAX_TOTAL_BYTES: usize = 32 * 1024 * 1024;

#[derive(Deserialize)]
struct ContractRequest {
    cases: Vec<ContractCase>,
}

#[derive(Deserialize)]
struct ContractCase {
    name: String,
    bytes: Vec<u8>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ContractCaps {
    max_cases: usize,
    max_total_bytes: usize,
    extras: ExtrasCaps,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ContractError {
    file_name: String,
    sheet: Option<String>,
    error: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ContractOutput {
    reader_revision: u32,
    caps: ContractCaps,
    /// `table_repo_scan` по теці з усіма випадками (поле `modified` — час запуску).
    files: Vec<RepoFile>,
    /// `excel_form_inspect` для кожної книги Excel.
    books: Vec<BookSummary>,
    /// `excel_form_read` для кожного аркуша із записами.
    views: Vec<FormView>,
    /// `excel_form_check_extras` для тих самих аркушів.
    extras: Vec<CheckExtras>,
    /// Книги чи аркуші, які читач відхилив, з текстом помилки.
    errors: Vec<ContractError>,
}

fn run() -> Result<(), Box<dyn Error>> {
    let mut input = Vec::new();
    io::stdin().read_to_end(&mut input)?;
    let request: ContractRequest = serde_json::from_slice(&input)?;
    if request.cases.len() > MAX_CASES {
        return Err(format!("too many excel form cases: {}", request.cases.len()).into());
    }
    let total_bytes = request
        .cases
        .iter()
        .try_fold(0usize, |total, case| total.checked_add(case.bytes.len()))
        .ok_or("excel form contract input size overflow")?;
    if total_bytes > MAX_TOTAL_BYTES {
        return Err(format!("excel form contract input exceeds {MAX_TOTAL_BYTES} bytes").into());
    }

    let dir = tempfile::tempdir()?;
    let mut names = BTreeSet::new();
    for case in &request.cases {
        let path = resolve_file(dir.path(), &case.name)
            .map_err(|_| format!("invalid case name: {:?}", case.name))?;
        if !names.insert(case.name.to_lowercase()) {
            return Err(format!("duplicate case name: {:?}", case.name).into());
        }
        fs::write(path, &case.bytes)?;
    }

    let files = scan_folder(dir.path())?;
    let mut output = ContractOutput {
        reader_revision: READER_REVISION,
        caps: ContractCaps {
            max_cases: MAX_CASES,
            max_total_bytes: MAX_TOTAL_BYTES,
            extras: EXTRAS_CAPS,
        },
        files: Vec::new(),
        books: Vec::new(),
        views: Vec::new(),
        extras: Vec::new(),
        errors: Vec::new(),
    };
    for file in &files {
        if matches!(file.format, RepoFormat::Docx | RepoFormat::Doc) {
            continue;
        }
        let path = dir.path().join(&file.name);
        let book = match inspect_book(&path) {
            Ok(book) => book,
            Err(error) => {
                output.errors.push(ContractError {
                    file_name: file.name.clone(),
                    sheet: None,
                    error: error.to_string(),
                });
                continue;
            }
        };
        for sheet in book
            .sheets
            .iter()
            .filter(|sheet| sheet.records + sheet.vacant > 0)
        {
            let sheet_error = |error: &dyn std::fmt::Display| ContractError {
                file_name: file.name.clone(),
                sheet: Some(sheet.name.clone()),
                error: error.to_string(),
            };
            match read_form(&path, &sheet.name) {
                Ok(view) => output.views.push(view),
                Err(error) => output.errors.push(sheet_error(&error)),
            }
            match check_extras(&path, &sheet.name) {
                Ok(extras) => output.extras.push(extras),
                Err(error) => output.errors.push(sheet_error(&error)),
            }
        }
        output.books.push(book);
    }
    output.files = files;
    serde_json::to_writer(io::stdout().lock(), &output)?;
    Ok(())
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("Excel form contract runner failed: {error}");
            ExitCode::FAILURE
        }
    }
}
