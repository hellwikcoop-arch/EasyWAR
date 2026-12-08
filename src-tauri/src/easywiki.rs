//! Окремий пакет easyWIKI (ангар і гараж, `hangar/`). Інсталятор його не містить: моделі в
//! base64-JS важать близько 330 МБ. Користувач сам завантажує `EasyWAR-easyWIKI-<версія>.zip`
//! зі сторінки випуску й обирає файл у застосунку; тут пакет перевіряється за маніфестом
//! `easywiki.json` (список файлів, розмір і SHA-256 кожного) і розпаковується в
//! локальну папку даних застосунку. Мережі цей модуль не торкається.

use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use zip::ZipArchive;

/// Папка пакета всередині локальних даних застосунку.
pub const DIR_NAME: &str = "easywiki";
/// Тимчасова папка розпакування; стає `DIR_NAME` лише після повної перевірки.
const PARTIAL_DIR_NAME: &str = "easywiki.partial";
pub const MANIFEST_FILE: &str = "easywiki.json";
pub const PAGE: &str = "hangar/EasyWAR_hangar.html";
pub const ONBOARDING: &str = "onboarding-hangar.js";
pub const CREDITS: &str = "hangar/CREDITS.md";
const PACKAGE_NAME: &str = "easyWIKI";
/// Захист від роздутого архіву: сума розмірів у маніфесті не може перевищити цю межу.
const MAX_TOTAL_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const MAX_FILES: usize = 2000;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("не вдалося прочитати файл: {0}")]
    Io(#[from] io::Error),
    #[error("файл не є zip-архівом easyWIKI: {0}")]
    Zip(#[from] zip::result::ZipError),
    #[error("у пакеті немає маніфесту {MANIFEST_FILE}")]
    NoManifest,
    #[error("маніфест пакета пошкоджено: {0}")]
    Manifest(String),
    #[error("у пакеті є недозволений файл: {0}")]
    ForbiddenEntry(String),
    #[error("файл {0} не збігається з маніфестом (розмір або SHA-256)")]
    Mismatch(String),
    #[error("у пакеті бракує файла {0}")]
    Missing(String),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ManifestFile {
    pub path: String,
    pub size: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub built_at: String,
    #[serde(default)]
    pub total_bytes: u64,
    pub files: Vec<ManifestFile>,
}

/// Відповідь команди `get_easywiki_status`.
#[derive(Debug, Clone, Serialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub installed: bool,
    pub version: Option<String>,
    pub dir: String,
    pub file_count: usize,
    pub size_bytes: u64,
    /// Збігаються перші два числа версії пакета й застосунку.
    pub compatible: bool,
    /// Версія застосунку: з неї сторінка складає ім'я й адресу потрібного пакета.
    pub app_version: String,
    /// Адреса, з якої вікно відкриває сторінку ангара; `None`, поки застосунок її не віддає.
    pub base_url: Option<String>,
    pub message: Option<String>,
}

/// Контур моделі для картки вибору: `hangar/cards/<id>.webp`.
pub fn is_card_file(path: &str) -> bool {
    path.strip_prefix("hangar/cards/")
        .and_then(|name| name.strip_suffix(".webp"))
        .is_some_and(|stem| {
            !stem.is_empty()
                && stem
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
        })
}

/// Зовнішня GLB-модель, яку сторінка читає поряд із собою: `hangar/aircraft-3d/<name>.glb`.
pub fn is_glb_file(path: &str) -> bool {
    path.strip_prefix("hangar/aircraft-3d/")
        .and_then(|name| name.strip_suffix(".glb"))
        .is_some_and(|stem| {
            !stem.is_empty() && stem.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        })
}

pub fn is_model_file(path: &str) -> bool {
    let Some(name) = path.strip_prefix("hangar/models/g_") else {
        return false;
    };
    let Some(stem) = name.strip_suffix(".js") else {
        return false;
    };
    !stem.is_empty()
        && stem
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
}

/// Шлях у пакеті: лише відомі файли, без абсолютних шляхів, `..` і зворотних скісних рисок.
pub fn allowed_path(path: &str) -> bool {
    if path.is_empty() || path.starts_with('/') || path.contains('\\') {
        return false;
    }
    if path
        .split('/')
        .any(|part| part.is_empty() || part == "." || part == "..")
    {
        return false;
    }
    path == MANIFEST_FILE
        || path == PAGE
        || path == CREDITS
        || path == ONBOARDING
        || is_model_file(path)
        || is_card_file(path)
        || is_glb_file(path)
}

fn version_ok(version: &str) -> bool {
    let parts: Vec<&str> = version.split('.').collect();
    parts.len() == 3
        && parts
            .iter()
            .all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))
}

pub fn compatible(package_version: &str, app_version: &str) -> bool {
    let a: Vec<&str> = package_version.split('.').collect();
    let b: Vec<&str> = app_version.split('.').collect();
    a.len() >= 2 && b.len() >= 2 && a[0] == b[0] && a[1] == b[1]
}

fn parse_manifest(bytes: &[u8]) -> Result<Manifest, Error> {
    let manifest: Manifest =
        serde_json::from_slice(bytes).map_err(|error| Error::Manifest(error.to_string()))?;
    if manifest.name != PACKAGE_NAME {
        return Err(Error::Manifest(format!("назва пакета «{}»", manifest.name)));
    }
    if !version_ok(&manifest.version) {
        return Err(Error::Manifest(format!("версія «{}»", manifest.version)));
    }
    if manifest.files.is_empty() || manifest.files.len() > MAX_FILES {
        return Err(Error::Manifest(format!(
            "кількість файлів {}",
            manifest.files.len()
        )));
    }
    let mut total: u64 = 0;
    let mut seen = std::collections::BTreeSet::new();
    for file in &manifest.files {
        if file.path == MANIFEST_FILE || !allowed_path(&file.path) {
            return Err(Error::ForbiddenEntry(file.path.clone()));
        }
        if file.sha256.len() != 64 || !file.sha256.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(Error::Manifest(format!("sha256 файла {}", file.path)));
        }
        if !seen.insert(file.path.as_str()) {
            return Err(Error::Manifest(format!("файл {} двічі", file.path)));
        }
        total = total.saturating_add(file.size);
    }
    if total > MAX_TOTAL_BYTES {
        return Err(Error::Manifest(format!("загальний розмір {total} байтів")));
    }
    for required in [PAGE, ONBOARDING] {
        if !seen.contains(required) {
            return Err(Error::Missing(required.to_owned()));
        }
    }
    Ok(manifest)
}

/// Назва запису архіву як шлях пакета: лише звичайні відносні компоненти.
fn entry_path(raw: &str) -> Option<String> {
    let path = Path::new(raw);
    let mut parts = Vec::new();
    for component in path.components() {
        match component {
            Component::Normal(part) => parts.push(part.to_str()?.to_owned()),
            _ => return None,
        }
    }
    let joined = parts.join("/");
    allowed_path(&joined).then_some(joined)
}

fn copy_hashed<R: Read>(mut from: R, to: &Path) -> Result<(u64, String), Error> {
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut out = File::create(to)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 1 << 16];
    let mut size: u64 = 0;
    loop {
        let read = from.read(&mut buffer)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
        out.write_all(&buffer[..read])?;
        size += read as u64;
    }
    out.flush()?;
    Ok((size, hex(&hasher.finalize())))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Розпаковує архів у `root/easywiki`, замінюючи попередній пакет лише після повної перевірки.
pub fn install_from_zip(zip_path: &Path, root: &Path) -> Result<Manifest, Error> {
    let mut archive = ZipArchive::new(File::open(zip_path)?)?;
    let manifest = {
        let entry = archive
            .by_name(MANIFEST_FILE)
            .map_err(|_| Error::NoManifest)?;
        let mut bytes = Vec::new();
        entry.take(1 << 20).read_to_end(&mut bytes)?;
        parse_manifest(&bytes)?
    };
    let expected: BTreeMap<&str, &ManifestFile> = manifest
        .files
        .iter()
        .map(|file| (file.path.as_str(), file))
        .collect();

    let partial = root.join(PARTIAL_DIR_NAME);
    if partial.exists() {
        fs::remove_dir_all(&partial)?;
    }
    fs::create_dir_all(&partial)?;
    let result = extract_all(&mut archive, &expected, &partial);
    if let Err(error) = result {
        let _ = fs::remove_dir_all(&partial);
        return Err(error);
    }
    fs::write(
        partial.join(MANIFEST_FILE),
        serde_json::to_vec_pretty(&manifest).map_err(|error| Error::Manifest(error.to_string()))?,
    )?;
    let target = root.join(DIR_NAME);
    if target.exists() {
        fs::remove_dir_all(&target)?;
    }
    fs::rename(&partial, &target)?;
    Ok(manifest)
}

fn extract_all(
    archive: &mut ZipArchive<File>,
    expected: &BTreeMap<&str, &ManifestFile>,
    partial: &Path,
) -> Result<(), Error> {
    let mut done = std::collections::BTreeSet::new();
    for index in 0..archive.len() {
        let entry = archive.by_index(index)?;
        if entry.is_dir() {
            continue;
        }
        let raw = entry.name()?.into_owned();
        let Some(path) = entry_path(&raw) else {
            return Err(Error::ForbiddenEntry(raw));
        };
        if path == MANIFEST_FILE {
            continue;
        }
        let Some(wanted) = expected.get(path.as_str()) else {
            return Err(Error::ForbiddenEntry(path));
        };
        if entry.size() != wanted.size {
            return Err(Error::Mismatch(path));
        }
        let (size, sha256) = copy_hashed(entry.take(wanted.size + 1), &partial.join(&path))?;
        if size != wanted.size || !sha256.eq_ignore_ascii_case(&wanted.sha256) {
            return Err(Error::Mismatch(path));
        }
        done.insert(path);
    }
    for path in expected.keys() {
        if !done.contains(*path) {
            return Err(Error::Missing((*path).to_owned()));
        }
    }
    Ok(())
}

pub fn package_dir(root: &Path) -> PathBuf {
    root.join(DIR_NAME)
}

/// Стан встановленого пакета без перевірки хешів (вона виконується при встановленні).
pub fn status(root: &Path, app_version: &str) -> Status {
    let dir = package_dir(root);
    let mut status = Status {
        dir: dir.to_string_lossy().into_owned(),
        app_version: app_version.to_owned(),
        ..Status::default()
    };
    let manifest = match fs::read(dir.join(MANIFEST_FILE)) {
        Ok(bytes) => match parse_manifest(&bytes) {
            Ok(manifest) => manifest,
            Err(error) => {
                status.message = Some(error.to_string());
                return status;
            }
        },
        Err(_) => return status,
    };
    let mut size: u64 = 0;
    for file in &manifest.files {
        match fs::metadata(dir.join(&file.path)) {
            Ok(meta) if meta.len() == file.size => size += meta.len(),
            _ => {
                status.message = Some(format!(
                    "Пакет пошкоджено: файла {} немає або він іншого розміру. Оберіть пакет ще раз.",
                    file.path
                ));
                return status;
            }
        }
    }
    status.installed = true;
    status.compatible = compatible(&manifest.version, app_version);
    status.version = Some(manifest.version);
    status.file_count = manifest.files.len();
    status.size_bytes = size;
    status
}

/// Назва власної схеми, з якої головне вікно відкриває сторінку встановленого пакета.
pub const SCHEME: &str = "easywiki";

/// Адреса кореня пакета у вікні: WebView2 (Windows) показує власні схеми як
/// `http://<схема>.localhost/`, WebKit (macOS) і WebKitGTK — як `<схема>://localhost/`.
pub fn base_url() -> String {
    if cfg!(windows) {
        format!("http://{SCHEME}.localhost/")
    } else {
        format!("{SCHEME}://localhost/")
    }
}

/// Файл пакета за шляхом запиту схеми: лише файли, дозволені маніфестом, без `..`, `%`-кодування
/// й запитів поза папкою пакета. Маніфест сам не віддається.
pub fn resolve_request(root: &Path, request_path: &str) -> Option<PathBuf> {
    let relative = request_path.trim_start_matches('/');
    if relative.contains('%') || relative == MANIFEST_FILE || !allowed_path(relative) {
        return None;
    }
    let file = package_dir(root).join(relative);
    file.is_file().then_some(file)
}

pub fn content_type(path: &str) -> &'static str {
    if path.ends_with(".html") {
        "text/html; charset=utf-8"
    } else if path.ends_with(".js") {
        "text/javascript; charset=utf-8"
    } else if path.ends_with(".md") {
        "text/markdown; charset=utf-8"
    } else if path.ends_with(".webp") {
        "image/webp"
    } else if path.ends_with(".glb") {
        "model/gltf-binary"
    } else {
        "application/octet-stream"
    }
}

/// CSP сторінки ангара: вбудовані скрипти й blob-URL моделей потрібні самій сторінці;
/// мережа, кадри й об'єкти заборонені. Застосунок цей заголовок не змінює.
/// `'wasm-unsafe-eval'` обов'язковий: сторінка розпаковує meshopt-моделі через WebAssembly,
/// без нього CSP блокує декодер і моделі не з'являються. `'unsafe-eval'` не дозволено.
pub const PAGE_CSP: &str = "default-src 'self' 'unsafe-inline' blob: data:; \
     script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; img-src 'self' data: blob:; \
     connect-src 'self' blob: data:; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'none'";

pub fn remove(root: &Path) -> Result<(), Error> {
    for name in [DIR_NAME, PARTIAL_DIR_NAME] {
        let dir = root.join(name);
        if dir.exists() {
            fs::remove_dir_all(dir)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn sha(bytes: &[u8]) -> String {
        hex(&Sha256::digest(bytes))
    }

    fn manifest_json(files: &[(&str, &[u8])], version: &str) -> Vec<u8> {
        let list: Vec<serde_json::Value> = files
            .iter()
            .map(|(path, bytes)| {
                serde_json::json!({ "path": path, "size": bytes.len(), "sha256": sha(bytes) })
            })
            .collect();
        serde_json::to_vec(&serde_json::json!({
            "name": "easyWIKI", "version": version, "builtAt": "2026-12-04T00:00:00Z",
            "totalBytes": 0, "files": list
        }))
        .unwrap()
    }

    fn write_zip(dir: &Path, entries: &[(&str, &[u8])]) -> PathBuf {
        let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, bytes) in entries {
            zip.start_file(*name, SimpleFileOptions::default()).unwrap();
            zip.write_all(bytes).unwrap();
        }
        let bytes = zip.finish().unwrap().into_inner();
        let path = dir.join("pkg.zip");
        fs::write(&path, bytes).unwrap();
        path
    }

    const PAGE_BODY: &[u8] = b"<!doctype html><title>hangar</title>";
    const ONB_BODY: &[u8] = b"// tour";
    const MODEL_BODY: &[u8] = b"window.__GLBD={g_test:'QUJD'}";

    fn good_files() -> Vec<(&'static str, &'static [u8])> {
        vec![
            (PAGE, PAGE_BODY),
            (ONBOARDING, ONB_BODY),
            ("hangar/models/g_test.js", MODEL_BODY),
        ]
    }

    #[test]
    fn allowed_paths_are_only_package_files() {
        assert!(allowed_path(PAGE));
        assert!(allowed_path("hangar/models/g_t-72b3.js"));
        assert!(allowed_path(ONBOARDING));
        assert!(allowed_path("hangar/cards/a-ka52.webp"));
        assert!(allowed_path("hangar/aircraft-3d/ka52.glb"));
        assert!(!allowed_path("hangar/cards/evil.js"));
        assert!(!allowed_path("hangar/aircraft-3d/x.bin"));
        assert!(!allowed_path("hangar/models/evil.js"));
        assert!(!allowed_path("../onboarding-hangar.js"));
        assert!(!allowed_path("/hangar/EasyWAR_hangar.html"));
        assert!(!allowed_path("hangar\\models\\g_x.js"));
        assert!(!allowed_path("hangar/models/g_.js"));
        assert!(!allowed_path("hangar/PROGRESS.md"));
        assert!(!allowed_path(""));
        assert!(compatible("2.3.2", "2.3.1"));
        assert!(!compatible("2.4.0", "2.3.1"));
    }

    #[test]
    fn installs_a_verified_package_and_reports_status() {
        let tmp = tempfile::tempdir().unwrap();
        let files = good_files();
        let mut entries: Vec<(&str, Vec<u8>)> =
            files.iter().map(|(p, b)| (*p, b.to_vec())).collect();
        entries.push((MANIFEST_FILE, manifest_json(&files, "2.3.2")));
        let borrowed: Vec<(&str, &[u8])> =
            entries.iter().map(|(p, b)| (*p, b.as_slice())).collect();
        let zip = write_zip(tmp.path(), &borrowed);
        let root = tmp.path().join("data");
        fs::create_dir_all(&root).unwrap();

        assert!(!status(&root, "2.3.2").installed);
        let manifest = install_from_zip(&zip, &root).unwrap();
        assert_eq!(manifest.version, "2.3.2");
        assert_eq!(fs::read(root.join(DIR_NAME).join(PAGE)).unwrap(), PAGE_BODY);
        assert!(!root.join(PARTIAL_DIR_NAME).exists());

        let st = status(&root, "2.3.2");
        assert!(st.installed && st.compatible);
        assert_eq!(st.version.as_deref(), Some("2.3.2"));
        assert_eq!(st.file_count, 3);
        assert_eq!(
            st.size_bytes,
            (PAGE_BODY.len() + ONB_BODY.len() + MODEL_BODY.len()) as u64
        );
        assert!(!status(&root, "2.4.0").compatible);

        // Повторне встановлення замінює старий пакет, а не додає до нього.
        fs::write(root.join(DIR_NAME).join("stale.txt"), b"x").unwrap();
        install_from_zip(&zip, &root).unwrap();
        assert!(!root.join(DIR_NAME).join("stale.txt").exists());

        remove(&root).unwrap();
        assert!(!status(&root, "2.3.2").installed);
    }

    #[test]
    fn rejects_tampered_or_foreign_entries() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("data");
        fs::create_dir_all(&root).unwrap();
        let files = good_files();
        let manifest = manifest_json(&files, "2.3.2");

        // Вміст не збігається з хешем.
        let zip = write_zip(
            tmp.path(),
            &[
                (PAGE, b"<!doctype html><title>other</title>"),
                (ONBOARDING, ONB_BODY),
                ("hangar/models/g_test.js", MODEL_BODY),
                (MANIFEST_FILE, &manifest),
            ],
        );
        assert!(matches!(
            install_from_zip(&zip, &root),
            Err(Error::Mismatch(_))
        ));
        assert!(!root.join(DIR_NAME).exists() && !root.join(PARTIAL_DIR_NAME).exists());

        // Файл, якого немає в маніфесті, і спроба вийти за межі папки.
        for extra in [
            "hangar/models/g_test.js.bak",
            "../escape.js",
            "hangar/tools/x.js",
        ] {
            let zip = write_zip(
                tmp.path(),
                &[
                    (PAGE, PAGE_BODY),
                    (ONBOARDING, ONB_BODY),
                    ("hangar/models/g_test.js", MODEL_BODY),
                    (extra, b"x"),
                    (MANIFEST_FILE, &manifest),
                ],
            );
            assert!(
                matches!(install_from_zip(&zip, &root), Err(Error::ForbiddenEntry(_))),
                "{extra}"
            );
        }

        // Бракує файла з маніфесту.
        let zip = write_zip(
            tmp.path(),
            &[
                (PAGE, PAGE_BODY),
                (ONBOARDING, ONB_BODY),
                (MANIFEST_FILE, &manifest),
            ],
        );
        assert!(matches!(
            install_from_zip(&zip, &root),
            Err(Error::Missing(_))
        ));

        // Без маніфесту або з чужою назвою.
        let zip = write_zip(tmp.path(), &[(PAGE, PAGE_BODY)]);
        assert!(matches!(
            install_from_zip(&zip, &root),
            Err(Error::NoManifest)
        ));
        let foreign = manifest_json(&files, "2.3.2").replace_name();
        let zip = write_zip(
            tmp.path(),
            &[
                (PAGE, PAGE_BODY),
                (ONBOARDING, ONB_BODY),
                ("hangar/models/g_test.js", MODEL_BODY),
                (MANIFEST_FILE, &foreign),
            ],
        );
        assert!(matches!(
            install_from_zip(&zip, &root),
            Err(Error::Manifest(_))
        ));
        assert!(!root.join(DIR_NAME).exists());
    }

    #[test]
    fn serves_only_package_files_from_the_scheme() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let dir = package_dir(root);
        fs::create_dir_all(dir.join("hangar/models")).unwrap();
        fs::write(dir.join(PAGE), PAGE_BODY).unwrap();
        fs::write(dir.join("hangar/models/g_test.js"), MODEL_BODY).unwrap();
        fs::write(dir.join(MANIFEST_FILE), b"{}").unwrap();
        fs::write(dir.join("hangar/secret.txt"), b"x").unwrap();

        assert_eq!(
            resolve_request(root, &format!("/{PAGE}")),
            Some(dir.join(PAGE))
        );
        assert!(resolve_request(root, "/hangar/models/g_test.js").is_some());
        for bad in [
            "/hangar/models/g_missing.js",
            "/hangar/secret.txt",
            &format!("/{MANIFEST_FILE}"),
            "/../easywiki/hangar/EasyWAR_hangar.html",
            "/hangar/%2e%2e/EasyWAR_hangar.html",
            "/",
            "",
        ] {
            assert!(resolve_request(root, bad).is_none(), "{bad}");
        }
        assert_eq!(content_type(PAGE), "text/html; charset=utf-8");
        assert_eq!(content_type(ONBOARDING), "text/javascript; charset=utf-8");
        assert_eq!(content_type("hangar/cards/a-ka52.webp"), "image/webp");
        assert_eq!(
            content_type("hangar/aircraft-3d/ka52.glb"),
            "model/gltf-binary"
        );
        assert!(base_url().ends_with("localhost/"));
        assert!(PAGE_CSP.contains("frame-src 'none'") && !PAGE_CSP.contains("https:"));
        assert!(PAGE_CSP.contains("'wasm-unsafe-eval'") && !PAGE_CSP.contains("'unsafe-eval'"));
    }

    trait ReplaceName {
        fn replace_name(self) -> Vec<u8>;
    }
    impl ReplaceName for Vec<u8> {
        fn replace_name(self) -> Vec<u8> {
            String::from_utf8(self)
                .unwrap()
                .replace("\"easyWIKI\"", "\"other\"")
                .into_bytes()
        }
    }
}
