//! Робота з файлом користувача: блокування Excel, історія, атомарний запис.

use super::ExcelFormError;
use chrono::{Local, NaiveDate};
use fs2::FileExt;
use regex::Regex;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

/// Скільки копій історії тримати для одного файла.
pub const HISTORY_LIMIT: usize = 60;

pub fn sha256_hex(bytes: &[u8]) -> String {
    crate::office_library::to_hex(&Sha256::digest(bytes))
}

/// Маркер `~$назва`, який Excel лишає поруч із відкритим файлом.
pub fn excel_lock_marker(path: &Path) -> Option<PathBuf> {
    let parent = path.parent()?;
    let name = path.file_name()?.to_string_lossy().into_owned();
    let mut candidates = vec![format!("~${name}")];
    let chars: Vec<char> = name.chars().collect();
    if chars.len() > 2 {
        candidates.push(format!("~${}", chars[2..].iter().collect::<String>()));
    }
    candidates
        .into_iter()
        .map(|candidate| parent.join(candidate))
        .find(|candidate| candidate.exists())
}

/// Відмова, якщо файл відкрито в Excel (маркер або блокування Windows).
pub fn ensure_not_open(path: &Path) -> Result<(), ExcelFormError> {
    if excel_lock_marker(path).is_some() {
        return Err(ExcelFormError::FileOpenInExcel);
    }
    match OpenOptions::new().read(true).write(true).open(path) {
        Ok(_) => Ok(()),
        Err(error) if matches!(error.raw_os_error(), Some(32) | Some(33)) => {
            Err(ExcelFormError::FileOpenInExcel)
        }
        Err(error) if error.kind() == std::io::ErrorKind::PermissionDenied => {
            Err(ExcelFormError::ReadOnlyFile)
        }
        Err(error) => Err(ExcelFormError::Io(error.to_string())),
    }
}

pub fn history_dir(path: &Path) -> Result<PathBuf, ExcelFormError> {
    let parent = path
        .parent()
        .ok_or_else(|| ExcelFormError::Io("файл без теки".to_owned()))?;
    let stem = path
        .file_stem()
        .ok_or_else(|| ExcelFormError::Io("файл без назви".to_owned()))?
        .to_string_lossy();
    Ok(parent.join(format!("{stem}.easywar-history")))
}

/// Ексклюзивне блокування на час запису: два вікна EasyWAR не пишуть одночасно.
pub struct WriteLock(File);

impl Drop for WriteLock {
    fn drop(&mut self) {
        let _ = FileExt::unlock(&self.0);
    }
}

pub fn lock_for_write(path: &Path) -> Result<WriteLock, ExcelFormError> {
    let dir = history_dir(path)?;
    fs::create_dir_all(&dir).map_err(|error| ExcelFormError::Io(error.to_string()))?;
    let file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(dir.join(".lock"))
        .map_err(|error| ExcelFormError::Io(error.to_string()))?;
    file.try_lock_exclusive()
        .map_err(|_| ExcelFormError::Busy)?;
    Ok(WriteLock(file))
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub file_name: String,
    pub saved_at: String,
    pub size: u64,
    /// Що зробив запис, після якого лишилася ця копія (`edit`, `delete`, `restore`…);
    /// порожньо для копій без запису в `manifest.jsonl`.
    pub action: String,
    /// Назва профілю, який записував; порожньо для старих копій.
    pub author: String,
    /// Ключ запису (ПІБ), якого стосувалася зміна.
    pub record: String,
    pub sheet: String,
    /// Змінені клітинки «було → стало» (перші `HISTORY_NOTE_CELLS`).
    pub changes: Vec<HistoryChange>,
    pub change_count: usize,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HistoryChange {
    pub reference: String,
    pub label: String,
    pub before: String,
    pub after: String,
}

/// Рядок `manifest.jsonl`; поля, яких немає (старі копії, журнал, «Офіс»), — порожні.
#[derive(Clone, Debug, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct ManifestLine {
    copy: String,
    action: String,
    author: String,
    record: String,
    sheet: String,
    changes: Vec<HistoryChange>,
    change_count: usize,
}

const MANIFEST: &str = "manifest.jsonl";

fn read_manifest(dir: &Path) -> Vec<(String, ManifestLine)> {
    fs::read_to_string(dir.join(MANIFEST))
        .unwrap_or_default()
        .lines()
        .filter_map(|line| {
            let parsed: ManifestLine = serde_json::from_str(line).ok()?;
            (!parsed.copy.is_empty()).then(|| (line.to_owned(), parsed))
        })
        .collect()
}

/// Копія файла до запису в `<назва>.easywar-history/`; старі копії понад межу видаляються.
pub fn save_history_copy(
    path: &Path,
    bytes: &[u8],
    note: &serde_json::Value,
) -> Result<PathBuf, ExcelFormError> {
    let dir = history_dir(path)?;
    fs::create_dir_all(&dir).map_err(|error| ExcelFormError::Io(error.to_string()))?;
    let extension = path
        .extension()
        .map(|ext| ext.to_string_lossy().into_owned())
        .unwrap_or_else(|| "xlsx".into());
    let stamp = Local::now().format("%Y-%m-%d_%H%M%S").to_string();
    let mut target = dir.join(format!("{stamp}.{extension}"));
    let mut counter = 1;
    while target.exists() {
        target = dir.join(format!("{stamp}-{counter}.{extension}"));
        counter += 1;
    }
    fs::write(&target, bytes).map_err(|error| ExcelFormError::Io(error.to_string()))?;
    let mut manifest = OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join(MANIFEST))
        .map_err(|error| ExcelFormError::Io(error.to_string()))?;
    let mut line = note.clone();
    if let Some(object) = line.as_object_mut() {
        object.insert(
            "copy".into(),
            target
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .into(),
        );
        object.insert("savedAt".into(), Local::now().to_rfc3339().into());
    }
    writeln!(manifest, "{line}").map_err(|error| ExcelFormError::Io(error.to_string()))?;
    prune_history(&dir, &extension)?;
    Ok(target)
}

fn prune_history(dir: &Path, extension: &str) -> Result<(), ExcelFormError> {
    let mut copies: Vec<PathBuf> = fs::read_dir(dir)
        .map_err(|error| ExcelFormError::Io(error.to_string()))?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| {
            path.extension()
                .is_some_and(|ext| ext.to_string_lossy() == extension)
        })
        .collect();
    if copies.len() <= HISTORY_LIMIT {
        return Ok(());
    }
    copies.sort_by_key(|path| copy_order(&path.file_name().unwrap_or_default().to_string_lossy()));
    for old in &copies[..copies.len() - HISTORY_LIMIT] {
        let _ = fs::remove_file(old);
    }
    // Опис видаленої копії теж прибираємо: кошик і версії живуть рівно стільки, скільки копія.
    let kept: Vec<String> = read_manifest(dir)
        .into_iter()
        .filter(|(_, line)| dir.join(&line.copy).is_file())
        .map(|(raw, _)| raw + "\n")
        .collect();
    fs::write(dir.join(MANIFEST), kept.concat())
        .map_err(|error| ExcelFormError::Io(error.to_string()))?;
    Ok(())
}

/// Копія до відкриття файла в редакторі «Офісу»: як `save_history_copy`, але нічого не
/// пише, якщо найновіша копія в історії вже має ті самі байти (повторний перегляд не
/// витісняє старіші копії). → шлях нової копії або `None`.
pub fn save_history_copy_if_changed(
    path: &Path,
    bytes: &[u8],
    note: &serde_json::Value,
) -> Result<Option<PathBuf>, ExcelFormError> {
    if let Some(latest) = list_history(path)?.first() {
        let latest = history_copy_path(path, &latest.file_name)?;
        if fs::read(&latest).is_ok_and(|previous| previous == bytes) {
            return Ok(None);
        }
    }
    save_history_copy(path, bytes, note).map(Some)
}

pub fn list_history(path: &Path) -> Result<Vec<HistoryEntry>, ExcelFormError> {
    let dir = history_dir(path)?;
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let notes: std::collections::HashMap<String, ManifestLine> = read_manifest(&dir)
        .into_iter()
        .map(|(_, line)| (line.copy.clone(), line))
        .collect();
    let mut entries: Vec<HistoryEntry> = fs::read_dir(&dir)
        .map_err(|error| ExcelFormError::Io(error.to_string()))?
        .filter_map(Result::ok)
        .filter(|entry| entry.path().is_file())
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || name == MANIFEST {
                return None;
            }
            let size = entry.metadata().ok()?.len();
            let saved_at = name.split('.').next().unwrap_or_default().to_owned();
            let note = notes.get(&name).cloned().unwrap_or_default();
            Some(HistoryEntry {
                file_name: name,
                saved_at,
                size,
                action: note.action,
                author: note.author,
                record: note.record,
                sheet: note.sheet,
                changes: note.changes,
                change_count: note.change_count,
            })
        })
        .collect();
    entries.sort_by_key(|entry| std::cmp::Reverse(copy_order(&entry.file_name)));
    Ok(entries)
}

/// Порядок копій: мітка часу, потім лічильник `-N` для кількох копій за одну секунду
/// (`…_120000.xlsx` < `…_120000-1.xlsx` < `…_120000-2.xlsx`).
fn copy_order(name: &str) -> (String, u32) {
    let stem = name.split('.').next().unwrap_or_default();
    match stem.rsplit_once('-') {
        Some((stamp, counter))
            if counter.chars().all(|c| c.is_ascii_digit()) && !counter.is_empty() =>
        {
            (stamp.to_owned(), counter.parse().unwrap_or(0))
        }
        _ => (stem.to_owned(), 0),
    }
}

/// Шлях до копії з теки історії файла: лише назва зі списку `list_history`, без тек і `..`.
pub fn history_copy_path(path: &Path, name: &str) -> Result<PathBuf, ExcelFormError> {
    let extension = path
        .extension()
        .map(|ext| ext.to_string_lossy().into_owned())
        .unwrap_or_default();
    let valid = !name.is_empty()
        && !name.starts_with('.')
        && !name.contains(['/', '\\'])
        && !name.contains("..")
        && Path::new(name)
            .extension()
            .is_some_and(|ext| ext.to_string_lossy() == extension);
    if !valid {
        return Err(ExcelFormError::InvalidFileName);
    }
    let target = history_dir(path)?.join(name);
    if !target.is_file() {
        return Err(ExcelFormError::HistoryCopyMissing(name.to_owned()));
    }
    Ok(target)
}

/// Записує байти через тимчасовий файл у тій самій теці: оригінал або старий, або новий.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), ExcelFormError> {
    let parent = path
        .parent()
        .ok_or_else(|| ExcelFormError::Io("файл без теки".to_owned()))?;
    let mut temp = tempfile::Builder::new()
        .prefix(".easywar-")
        .suffix(".tmp")
        .tempfile_in(parent)
        .map_err(|error| ExcelFormError::Io(error.to_string()))?;
    temp.write_all(bytes)
        .map_err(|error| ExcelFormError::Io(error.to_string()))?;
    temp.as_file()
        .sync_all()
        .map_err(|error| ExcelFormError::Io(error.to_string()))?;
    temp.persist(path).map_err(|error| {
        if matches!(error.error.raw_os_error(), Some(32) | Some(33) | Some(5)) {
            ExcelFormError::FileOpenInExcel
        } else {
            ExcelFormError::Io(error.error.to_string())
        }
    })?;
    Ok(())
}

/// Нова назва файла за дату: дата в назві замінюється (у тому самому вигляді),
/// а якщо дати немає — дописується в кінці.
pub fn dated_file_name(file_name: &str, date: NaiveDate) -> String {
    let (stem, extension) = match file_name.rfind('.') {
        Some(dot) if dot > 0 => (&file_name[..dot], &file_name[dot..]),
        _ => (file_name, ""),
    };
    let patterns: [(&str, &str); 4] = [
        (r"\d{2}\.\d{2}\.\d{4}", "%d.%m.%Y"),
        (r"\d{4}-\d{2}-\d{2}", "%Y-%m-%d"),
        (r"\d{2}\.\d{2}\.\d{2}", "%d.%m.%y"),
        (r"\d{2}_\d{2}_\d{4}", "%d_%m_%Y"),
    ];
    for (pattern, format) in patterns {
        let re = Regex::new(&format!(r"(^|[^\d]){pattern}($|[^\d])")).expect("шаблон дати");
        if let Some(found) = re.find(stem) {
            let inner = Regex::new(pattern).expect("шаблон дати");
            let replaced = inner.replace(found.as_str(), date.format(format).to_string().as_str());
            return format!(
                "{}{}{}{}",
                &stem[..found.start()],
                replaced,
                &stem[found.end()..],
                extension
            );
        }
    }
    format!("{stem} {}{extension}", date.format("%d.%m.%Y"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_of_the_same_second_keep_their_order() {
        let mut names = vec![
            "2026-12-08_120000-2.xlsx",
            "2026-12-08_115959.xlsx",
            "2026-12-08_120000.xlsx",
            "2026-12-08_120000-10.xlsx",
            "2026-12-08_120000-1.xlsx",
        ];
        names.sort_by_key(|name| copy_order(name));
        assert_eq!(
            names,
            [
                "2026-12-08_115959.xlsx",
                "2026-12-08_120000.xlsx",
                "2026-12-08_120000-1.xlsx",
                "2026-12-08_120000-2.xlsx",
                "2026-12-08_120000-10.xlsx",
            ]
        );
    }

    #[test]
    fn history_copy_before_editor_is_not_repeated() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Синтетична.xlsx");
        fs::write(&path, b"one").unwrap();
        let note = serde_json::json!({ "action": "editor" });
        assert!(save_history_copy_if_changed(&path, b"one", &note)
            .unwrap()
            .is_some());
        assert!(save_history_copy_if_changed(&path, b"one", &note)
            .unwrap()
            .is_none());
        assert!(save_history_copy_if_changed(&path, b"two", &note)
            .unwrap()
            .is_some());
        assert_eq!(list_history(&path).unwrap().len(), 2);
    }

    #[test]
    fn dated_names() {
        let date = NaiveDate::from_ymd_opt(2026, 12, 5).unwrap();
        assert_eq!(
            dated_file_name("Додаток ПММ 04.12.2026.xlsx", date),
            "Додаток ПММ 05.12.2026.xlsx"
        );
        assert_eq!(
            dated_file_name("ПММ_04.12.26.xlsx", date),
            "ПММ_05.12.26.xlsx"
        );
        assert_eq!(
            dated_file_name("pmm-2026-12-04.xlsx", date),
            "pmm-2026-12-05.xlsx"
        );
        assert_eq!(
            dated_file_name("Додаток ПММ.xlsx", date),
            "Додаток ПММ 05.12.2026.xlsx"
        );
    }

    #[test]
    fn lock_marker_history_and_atomic_write() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Форма.xlsx");
        fs::write(&path, b"old").unwrap();
        assert!(ensure_not_open(&path).is_ok());
        fs::write(dir.path().join("~$Форма.xlsx"), b"").unwrap();
        assert!(matches!(
            ensure_not_open(&path),
            Err(ExcelFormError::FileOpenInExcel)
        ));
        fs::remove_file(dir.path().join("~$Форма.xlsx")).unwrap();

        let lock = lock_for_write(&path).unwrap();
        assert!(matches!(lock_for_write(&path), Err(ExcelFormError::Busy)));
        drop(lock);
        let copy =
            save_history_copy(&path, b"old", &serde_json::json!({"sheet": "Лист1"})).unwrap();
        assert_eq!(fs::read(&copy).unwrap(), b"old");
        atomic_write(&path, b"new").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"new");
        let history = list_history(&path).unwrap();
        assert_eq!(history.len(), 1);
        let manifest =
            fs::read_to_string(history_dir(&path).unwrap().join("manifest.jsonl")).unwrap();
        assert!(manifest.contains("\"sheet\":\"Лист1\""));
        assert!(!fs::read_dir(dir.path()).unwrap().any(|e| e
            .unwrap()
            .file_name()
            .to_string_lossy()
            .ends_with(".tmp")));
    }
}
