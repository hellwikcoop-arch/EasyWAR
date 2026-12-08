//! Команди Tauri для вкладки «Таблиці» в «Робочому середовищі».
//!
//! Лише головне вікно. Тека користувача не копіюється й не шифрується: у базі
//! зберігається тільки шлях до неї, а файли читаються й змінюються на місці.
//! Імена файлів приходять з інтерфейсу й перевіряються `resolve_file`
//! (один компонент, без розділювачів і `~$`, відоме розширення).

use std::path::PathBuf;

use serde::Serialize;
use tauri_plugin_dialog::DialogExt;

use super::files::{list_history, HistoryEntry};
use super::journal::{append_journal, JournalOutcome, JournalRow};
use super::store::{NewWrite, RepositoryFolder, TableRepositoryStore, WriteJournalEntry};
use super::{
    check_extras, copy_for_date, document_convert, document_snapshot, docx::DocCellEdit,
    inspect_book, plan::parse_date, preview_write, read_document, read_form, resolve_file,
    scan_folder, write_form_by, BookSummary, CheckExtras, DocSnapshotOutcome, DocView, FormView,
    RepoFile, WriteOutcome, WritePreview, WriteRequest,
};
use crate::{active_profile_id, desktop_shell, ProfileSession};

const MAIN_WINDOW_ONLY: &str = "репозиторій таблиць доступний лише в головному вікні";
const INVALID_DATE: &str = "дату потрібно ввести у форматі дд.мм.рррр";
const JOURNAL_LIMIT: i64 = 50;
/// Журнал усієї теки: типово 100 останніх записів, не більше 500.
const FOLDER_JOURNAL_DEFAULT: i64 = 100;
const FOLDER_JOURNAL_MAX: i64 = 500;

fn main_window_label(label: &str) -> Result<(), String> {
    if label == desktop_shell::MAIN_WINDOW_LABEL {
        Ok(())
    } else {
        Err(MAIN_WINDOW_ONLY.to_owned())
    }
}

fn main_window(window: &tauri::WebviewWindow) -> Result<(), String> {
    main_window_label(window.label())
}

fn folder_journal_limit(limit: Option<i64>) -> i64 {
    limit
        .unwrap_or(FOLDER_JOURNAL_DEFAULT)
        .clamp(1, FOLDER_JOURNAL_MAX)
}

async fn folder_dir(
    store: &TableRepositoryStore,
    profile_id: &str,
    folder_id: &str,
) -> Result<PathBuf, String> {
    let folder = store
        .folder(profile_id, folder_id)
        .await
        .map_err(|error| error.to_string())?;
    Ok(PathBuf::from(folder.path))
}

async fn file_in_folder(
    store: &TableRepositoryStore,
    session: &ProfileSession,
    folder_id: &str,
    file_name: &str,
) -> Result<(String, PathBuf), String> {
    let profile_id = active_profile_id(session)?;
    let dir = folder_dir(store, &profile_id, folder_id).await?;
    let path = resolve_file(&dir, file_name).map_err(|error| error.to_string())?;
    Ok((profile_id, path))
}

async fn blocking<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, super::ExcelFormError> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) async fn table_repo_list_folders(
    window: tauri::WebviewWindow,
    store: tauri::State<'_, TableRepositoryStore>,
    session: tauri::State<'_, ProfileSession>,
) -> Result<Vec<RepositoryFolder>, String> {
    main_window(&window)?;
    store
        .list_folders(&active_profile_id(&session)?)
        .await
        .map_err(|error| error.to_string())
}

/// Тека обирається системним діалогом; `None` — користувач закрив діалог.
#[tauri::command]
pub(crate) async fn table_repo_add_folder(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    store: tauri::State<'_, TableRepositoryStore>,
    session: tauri::State<'_, ProfileSession>,
) -> Result<Option<RepositoryFolder>, String> {
    main_window(&window)?;
    let profile_id = active_profile_id(&session)?;
    let selected = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("Оберіть теку з таблицями")
            .blocking_pick_folder()
    })
    .await
    .map_err(|error| error.to_string())?;
    let Some(selected) = selected else {
        return Ok(None);
    };
    let path = selected.into_path().map_err(|error| error.to_string())?;
    let label = path
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned());
    store
        .add_folder(&profile_id, &path.to_string_lossy(), &label)
        .await
        .map(Some)
        .map_err(|error| error.to_string())
}

/// Прибирає теку з репозиторію; самі файли не чіпаються.
#[tauri::command]
pub(crate) async fn table_repo_remove_folder(
    window: tauri::WebviewWindow,
    store: tauri::State<'_, TableRepositoryStore>,
    session: tauri::State<'_, ProfileSession>,
    folder_id: String,
) -> Result<(), String> {
    main_window(&window)?;
    store
        .remove_folder(&active_profile_id(&session)?, &folder_id)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) async fn table_repo_scan(
    window: tauri::WebviewWindow,
    store: tauri::State<'_, TableRepositoryStore>,
    session: tauri::State<'_, ProfileSession>,
    folder_id: String,
) -> Result<Vec<RepoFile>, String> {
    main_window(&window)?;
    let dir = folder_dir(&store, &active_profile_id(&session)?, &folder_id).await?;
    blocking(move || scan_folder(&dir)).await
}

/// Дописує рядки в `Журнал оновлень.xlsx` теки (створює книгу з шапкою за потреби).
#[tauri::command]
pub(crate) async fn table_repo_journal_append(
    window: tauri::WebviewWindow,
    store: tauri::State<'_, TableRepositoryStore>,
    session: tauri::State<'_, ProfileSession>,
    folder_id: String,
    rows: Vec<JournalRow>,
) -> Result<JournalOutcome, String> {
    main_window(&window)?;
    let dir = folder_dir(&store, &active_profile_id(&session)?, &folder_id).await?;
    blocking(move || append_journal(&dir, &rows)).await
}

#[tauri::command]
pub(crate) async fn excel_form_inspect(
    window: tauri::WebviewWindow,
    store: tauri::State<'_, TableRepositoryStore>,
    session: tauri::State<'_, ProfileSession>,
    folder_id: String,
    file_name: String,
) -> Result<BookSummary, String> {
    main_window(&window)?;
    let (_, path) = file_in_folder(&store, &session, &folder_id, &file_name).await?;
    blocking(move || inspect_book(&path)).await
}

#[tauri::command]
pub(crate) async fn excel_form_read(
    window: tauri::WebviewWindow,
    store: tauri::State<'_, TableRepositoryStore>,
    session: tauri::State<'_, ProfileSession>,
    folder_id: String,
    file_name: String,
    sheet: String,
) -> Result<FormView, String> {
    main_window(&window)?;
    let (_, path) = file_in_folder(&store, &session, &folder_id, &file_name).await?;
    blocking(move || read_form(&path, &sheet)).await
}

/// «Було → стане» без запису у файл.
#[tauri::command]
pub(crate) async fn excel_form_preview(
    window: tauri::WebviewWindow,
    store: tauri::State<'_, TableRepositoryStore>,
    session: tauri::State<'_, ProfileSession>,
    folder_id: String,
    file_name: String,
    request: WriteRequest,
) -> Result<WritePreview, String> {
    main_window(&window)?;
    let (_, path) = file_in_folder(&store, &session, &folder_id, &file_name).await?;
    blocking(move || preview_write(&path, &request)).await
}

/// Запис у файл користувача: резервна копія, перевірка після запису, рядок у журналі.
#[tauri::command]
pub(crate) async fn excel_form_write(
    window: tauri::WebviewWindow,
    store: tauri::State<'_, TableRepositoryStore>,
    session: tauri::State<'_, ProfileSession>,
    folder_id: String,
    file_name: String,
    request: WriteRequest,
) -> Result<WriteOutcome, String> {
    main_window(&window)?;
    let (profile_id, path) = file_in_folder(&store, &session, &folder_id, &file_name).await?;
    let sheet = request.sheet.clone();
    let record_key = if !request.restore.is_empty() {
        format!("Повернуто з історії: {}", request.restore)
    } else if !request.undelete.is_empty() {
        format!("Повернуто з кошика: {}", request.record_key)
    } else if request.batch.is_empty() {
        request.record_key.clone()
    } else {
        format!("Масове внесення: записів {}", request.batch.len())
    };
    let author = store.profile_display_name(&profile_id).await;
    let outcome = blocking(move || write_form_by(&path, &request, &author)).await?;
    let cells: Vec<String> = outcome
        .cells
        .iter()
        .map(|cell| cell.reference.clone())
        .collect();
    // Файл уже змінено й перевірено; збій журналу не скасовує запис, тому лише повідомляємо.
    if let Err(error) = store
        .record_write(
            &profile_id,
            NewWrite {
                folder_id: &folder_id,
                file_name: &file_name,
                sheet: &sheet,
                record_key: &record_key,
                cells: &cells,
                digest_before: &outcome.digest_before,
                digest_after: &outcome.digest_after,
                history_copy: Some(&outcome.history_copy),
            },
        )
        .await
    {
        eprintln!("EasyWAR: журнал записів таблиць не оновлено: {error}");
    }
    Ok(outcome)
}

/// Копія файлу на нову дату поруч з оригіналом; повертає ім'я нового файлу.
#[tauri::command]
pub(crate) async fn excel_form_copy_for_date(
    window: tauri::WebviewWindow,
    store: tauri::State<'_, TableRepositoryStore>,
    session: tauri::State<'_, ProfileSession>,
    folder_id: String,
    file_name: String,
    date: String,
) -> Result<String, String> {
    main_window(&window)?;
    let date = parse_date(&date).ok_or_else(|| INVALID_DATE.to_owned())?;
    let (_, path) = file_in_folder(&store, &session, &folder_id, &file_name).await?;
    blocking(move || copy_for_date(&path, date)).await
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileHistory {
    pub copies: Vec<HistoryEntry>,
    pub journal: Vec<WriteJournalEntry>,
}

#[tauri::command]
pub(crate) async fn excel_form_history(
    window: tauri::WebviewWindow,
    store: tauri::State<'_, TableRepositoryStore>,
    session: tauri::State<'_, ProfileSession>,
    folder_id: String,
    file_name: String,
) -> Result<FileHistory, String> {
    main_window(&window)?;
    let (profile_id, path) = file_in_folder(&store, &session, &folder_id, &file_name).await?;
    let copies = blocking(move || list_history(&path)).await?;
    let journal = store
        .journal(&profile_id, &folder_id, Some(&file_name), JOURNAL_LIMIT)
        .await
        .map_err(|error| error.to_string())?;
    Ok(FileHistory { copies, journal })
}

/// Журнал записів EasyWAR у файли всієї теки, новіші першими (без значень клітинок).
#[tauri::command]
pub(crate) async fn excel_form_folder_journal(
    window: tauri::WebviewWindow,
    store: tauri::State<'_, TableRepositoryStore>,
    session: tauri::State<'_, ProfileSession>,
    folder_id: String,
    limit: Option<i64>,
) -> Result<Vec<WriteJournalEntry>, String> {
    main_window(&window)?;
    let profile_id = active_profile_id(&session)?;
    folder_dir(&store, &profile_id, &folder_id).await?;
    store
        .journal(&profile_id, &folder_id, None, folder_journal_limit(limit))
        .await
        .map_err(|error| error.to_string())
}

/// Клітинки аркуша для «Перевірки заповнення» понад записи форми: приховані значення під
/// об'єднаннями, рядки над шапкою й під записами, текст у числових графах, формули.
/// Лише читання, з межами (`EXTRAS_CAPS`).
#[tauri::command]
pub(crate) async fn excel_form_check_extras(
    window: tauri::WebviewWindow,
    store: tauri::State<'_, TableRepositoryStore>,
    session: tauri::State<'_, ProfileSession>,
    folder_id: String,
    file_name: String,
    sheet: String,
) -> Result<CheckExtras, String> {
    main_window(&window)?;
    let (_, path) = file_in_folder(&store, &session, &folder_id, &file_name).await?;
    blocking(move || check_extras(&path, &sheet)).await
}

#[tauri::command]
pub(crate) async fn doc_table_read(
    window: tauri::WebviewWindow,
    store: tauri::State<'_, TableRepositoryStore>,
    session: tauri::State<'_, ProfileSession>,
    folder_id: String,
    file_name: String,
) -> Result<DocView, String> {
    main_window(&window)?;
    let (_, path) = file_in_folder(&store, &session, &folder_id, &file_name).await?;
    blocking(move || read_document(&path)).await
}

/// Новий .docx на дату з правками клітинок; шаблон не змінюється.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub(crate) async fn doc_table_snapshot(
    window: tauri::WebviewWindow,
    store: tauri::State<'_, TableRepositoryStore>,
    session: tauri::State<'_, ProfileSession>,
    folder_id: String,
    file_name: String,
    date: String,
    edits: Vec<DocCellEdit>,
    convert_only: Option<bool>,
) -> Result<DocSnapshotOutcome, String> {
    main_window(&window)?;
    let (_, path) = file_in_folder(&store, &session, &folder_id, &file_name).await?;
    if convert_only.unwrap_or(false) {
        // Копія .doc → .docx поруч з оригіналом: та сама команда, без дати й правок.
        return blocking(move || document_convert(&path)).await;
    }
    let date = parse_date(&date).ok_or_else(|| INVALID_DATE.to_owned())?;
    blocking(move || document_snapshot(&path, date, &edits)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn table_commands_refuse_every_window_but_main() {
        assert!(main_window_label(desktop_shell::MAIN_WINDOW_LABEL).is_ok());
        for label in [
            crate::office_files::EDITOR_WINDOW_LABEL,
            "Main",
            "main-2",
            "",
        ] {
            assert_eq!(
                main_window_label(label),
                Err(MAIN_WINDOW_ONLY.to_owned()),
                "{label:?}"
            );
        }
    }

    #[test]
    fn folder_journal_limit_has_a_default_and_bounds() {
        assert_eq!(folder_journal_limit(None), FOLDER_JOURNAL_DEFAULT);
        assert_eq!(folder_journal_limit(Some(0)), 1);
        assert_eq!(folder_journal_limit(Some(-5)), 1);
        assert_eq!(folder_journal_limit(Some(30)), 30);
        assert_eq!(folder_journal_limit(Some(10_000)), FOLDER_JOURNAL_MAX);
    }
}
