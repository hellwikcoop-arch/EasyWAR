//! Вбудований браузер для Delta: окреме вікно з веббраузером системи, ізольоване від EasyWAR.
//!
//! Модель загроз і межі — `docs/DELTA_BROWSER.md`. Коротко:
//! - вікно `delta-browser` не має жодної capability, тож сторінка не може викликати жодну
//!   команду EasyWAR (власні команди внесені в `AppManifest::commands`, див. `build.rs`);
//! - сесія одноразова (`incognito`): cookies, кеш і історія зникають разом із вікном;
//! - перехід верхнього рівня — лише HTTPS на домени зі списку користувача; нові вікна й
//!   завантаження файлів заборонені;
//! - за замовчуванням вимкнено: без увімкнення й списку доменів вікно не відкривається.
//!
//! У цьому файлі — чиста логіка (перевірка доменів і адрес, налаштування); вікно будує
//! `open_window`.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::Url;

/// Мітка вікна браузера. Жодна capability не називає це вікно, тож IPC для нього закритий.
pub const WINDOW_LABEL: &str = "delta-browser";
/// Файл налаштувань у теці конфігурації застосунку (не в профілі: це налаштування комп'ютера).
pub const SETTINGS_FILE: &str = "delta-browser.json";
/// Найбільше доменів у списку.
pub const MAX_HOSTS: usize = 16;

/// Налаштування браузера. Типове значення — вимкнено, без доменів.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    /// Чи ввімкнено браузер на цьому комп'ютері.
    #[serde(default)]
    pub enabled: bool,
    /// Дозволені домени: точний `host` або `*.host` (сам домен і всі піддомени).
    #[serde(default)]
    pub hosts: Vec<String>,
    /// Початкова сторінка; має бути HTTPS на дозволеному домені.
    #[serde(default)]
    pub start_url: String,
}

/// Перевіряє й нормалізує один запис списку доменів. Без схеми, шляху, порту й IP-адрес;
/// `localhost`, `.local` і `.localhost` заборонені, щоб сторінка не діставалася вузлів
/// цього комп'ютера чи локальної мережі.
pub fn normalize_host(raw: &str) -> Result<String, String> {
    let value = raw.trim().trim_end_matches('.').to_ascii_lowercase();
    if value.is_empty() {
        return Err("Порожній домен.".into());
    }
    let (wildcard, host) = match value.strip_prefix("*.") {
        Some(rest) => (true, rest),
        None => (false, value.as_str()),
    };
    if host.contains(['/', ':', '@', '?', '#', '*', ' ']) {
        return Err(format!(
            "«{raw}»: вкажіть лише домен, без схеми, шляху й порту."
        ));
    }
    if host.len() > 253 {
        return Err(format!("«{raw}»: задовгий домен."));
    }
    let labels: Vec<&str> = host.split('.').collect();
    if labels.len() < 2 {
        return Err(format!(
            "«{raw}»: потрібен повний домен, наприклад example.org."
        ));
    }
    let valid_label = |label: &&str| {
        !label.is_empty()
            && label.len() <= 63
            && !label.starts_with('-')
            && !label.ends_with('-')
            && label.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
    };
    if !labels.iter().all(valid_label) {
        return Err(format!(
            "«{raw}»: недопустимі символи (для кириличних доменів введіть запис xn--…)."
        ));
    }
    let tld = labels[labels.len() - 1];
    if matches!(tld, "localhost" | "local" | "internal" | "lan" | "home") {
        return Err(format!("«{raw}»: локальні імена не дозволені."));
    }
    // IPv4 (числовий останній сегмент) і IPv6 (двокрапки, вище) не проходять: лише домени.
    if tld.chars().all(|c| c.is_ascii_digit()) {
        return Err(format!("«{raw}»: IP-адреси не дозволені, лише домени."));
    }
    Ok(if wildcard {
        format!("*.{host}")
    } else {
        host.to_string()
    })
}

/// Нормалізує список доменів: без дублікатів, не більше `MAX_HOSTS`.
pub fn normalize_hosts(raw: &[String]) -> Result<Vec<String>, String> {
    let mut hosts: Vec<String> = Vec::new();
    for entry in raw {
        if entry.trim().is_empty() {
            continue;
        }
        let host = normalize_host(entry)?;
        if !hosts.contains(&host) {
            hosts.push(host);
        }
    }
    if hosts.len() > MAX_HOSTS {
        return Err(format!("Не більше {MAX_HOSTS} доменів."));
    }
    Ok(hosts)
}

fn host_matches(host: &str, pattern: &str) -> bool {
    match pattern.strip_prefix("*.") {
        Some(base) => host == base || host.ends_with(&format!(".{base}")),
        None => host == pattern,
    }
}

/// Чи можна відкрити адресу у вікні браузера: HTTPS, без логіна в адресі, стандартний порт,
/// домен зі списку.
pub fn is_allowed(url: &Url, hosts: &[String]) -> bool {
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    if url.port().is_some_and(|port| port != 443) {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    hosts.iter().any(|pattern| host_matches(&host, pattern))
}

/// Перевіряє налаштування перед збереженням і повертає нормалізовану копію.
pub fn validate(settings: &Settings) -> Result<Settings, String> {
    let hosts = normalize_hosts(&settings.hosts)?;
    let start_url = settings.start_url.trim().to_string();
    if !start_url.is_empty() {
        let url = Url::parse(&start_url)
            .map_err(|_| "Початкова сторінка: неправильна адреса.".to_string())?;
        if !is_allowed(&url, &hosts) {
            return Err(
                "Початкова сторінка має бути HTTPS-адресою на одному з дозволених доменів.".into(),
            );
        }
    }
    if settings.enabled && (hosts.is_empty() || start_url.is_empty()) {
        return Err("Щоб увімкнути браузер, вкажіть домени й початкову сторінку.".into());
    }
    Ok(Settings {
        enabled: settings.enabled,
        hosts,
        start_url,
    })
}

/// Адреса, з якої відкривається вікно, якщо браузер увімкнено й налаштування цілі.
pub fn start_url(settings: &Settings) -> Result<Url, String> {
    if !settings.enabled {
        return Err("Браузер для Delta вимкнено. Увімкніть його в налаштуваннях.".into());
    }
    let checked = validate(settings)?;
    let url = Url::parse(&checked.start_url)
        .map_err(|_| "Початкова сторінка: неправильна адреса.".to_string())?;
    Ok(url)
}

pub fn settings_path(config_dir: &Path) -> PathBuf {
    config_dir.join(SETTINGS_FILE)
}

/// Читає налаштування; немає файла або він зіпсований — вимкнено (fail closed).
pub fn load(config_dir: &Path) -> Settings {
    std::fs::read(settings_path(config_dir))
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Settings>(&bytes).ok())
        .and_then(|settings| validate(&settings).ok())
        .unwrap_or_default()
}

pub fn save(config_dir: &Path, settings: &Settings) -> Result<Settings, String> {
    let checked = validate(settings)?;
    std::fs::create_dir_all(config_dir)
        .map_err(|error| format!("Не вдалося створити теку налаштувань: {error}"))?;
    let json = serde_json::to_vec_pretty(&checked).map_err(|error| error.to_string())?;
    let path = settings_path(config_dir);
    let temp = path.with_extension("json.tmp");
    std::fs::write(&temp, json)
        .and_then(|_| std::fs::rename(&temp, &path))
        .map_err(|error| format!("Не вдалося зберегти налаштування браузера: {error}"))?;
    Ok(checked)
}

/// Відкриває (або виводить наперед) ізольоване вікно браузера.
pub fn open_window<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    settings: &Settings,
) -> Result<(), String> {
    use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        return window.set_focus().map_err(|error| error.to_string());
    }
    let url = start_url(settings)?;
    let hosts = validate(settings)?.hosts;
    let nav_hosts = hosts.clone();
    WebviewWindowBuilder::new(app, WINDOW_LABEL, WebviewUrl::External(url))
        .title("Delta — EasyWAR (окрема сесія)")
        .inner_size(1280.0, 860.0)
        .min_inner_size(800.0, 600.0)
        // Одноразова сесія: на macOS — неперсистентне сховище WKWebView, на Windows — InPrivate.
        .incognito(true)
        // Інструменти розробника лише в налагоджувальній збірці.
        .devtools(cfg!(debug_assertions))
        .on_navigation(move |url| is_allowed(url, &nav_hosts))
        .on_new_window(|_url, _features| tauri::webview::NewWindowResponse::Deny)
        // Завантаження файлів заборонені (рішення власника щодо дозволу — окремо).
        .on_download(|_webview, _event| false)
        .build()
        .map(|_| ())
        .map_err(|error| format!("Не вдалося відкрити браузер: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(value: &str) -> Url {
        Url::parse(value).unwrap()
    }

    fn hosts(values: &[&str]) -> Vec<String> {
        values.iter().map(|v| v.to_string()).collect()
    }

    #[test]
    fn normalizes_hosts() {
        assert_eq!(normalize_host(" Example.ORG. ").unwrap(), "example.org");
        assert_eq!(normalize_host("*.Example.org").unwrap(), "*.example.org");
        assert_eq!(
            normalize_host("xn--80ak6aa92e.com").unwrap(),
            "xn--80ak6aa92e.com"
        );
    }

    #[test]
    fn rejects_bad_hosts() {
        for bad in [
            "",
            "https://example.org",
            "example.org/path",
            "example.org:8443",
            "user@example.org",
            "192.168.1.10",
            "[::1]",
            "localhost",
            "nas.local",
            "app.localhost",
            "example",
            "*.*.example.org",
            "exa_mple.org",
            "-bad.example.org",
            "приклад.укр",
            "10.0.0.1.2",
        ] {
            assert!(normalize_host(bad).is_err(), "{bad} must be rejected");
        }
    }

    #[test]
    fn dedups_and_limits_hosts() {
        let list = hosts(&["a.example.org", "A.example.org", " "]);
        assert_eq!(normalize_hosts(&list).unwrap(), hosts(&["a.example.org"]));
        let many: Vec<String> = (0..=MAX_HOSTS)
            .map(|i| format!("h{i}.example.org"))
            .collect();
        assert!(normalize_hosts(&many).is_err());
    }

    #[test]
    fn allows_only_https_on_listed_hosts() {
        let list = hosts(&["portal.example.org", "*.files.example.org"]);
        assert!(is_allowed(&url("https://portal.example.org/x?y=1"), &list));
        assert!(is_allowed(&url("https://portal.example.org:443/"), &list));
        assert!(is_allowed(&url("https://files.example.org/"), &list));
        assert!(is_allowed(&url("https://a.b.files.example.org/"), &list));
        assert!(!is_allowed(&url("http://portal.example.org/"), &list));
        assert!(!is_allowed(&url("https://portal.example.org:8443/"), &list));
        assert!(!is_allowed(&url("https://evil.example.org/"), &list));
        assert!(!is_allowed(
            &url("https://portal.example.org.evil.test/"),
            &list
        ));
        assert!(!is_allowed(&url("https://xfiles.example.org/"), &list));
        assert!(!is_allowed(&url("https://u:p@portal.example.org/"), &list));
        assert!(!is_allowed(&url("file:///etc/passwd"), &list));
        assert!(!is_allowed(&url("data:text/html,hi"), &list));
        assert!(!is_allowed(&url("https://portal.example.org/"), &[]));
    }

    #[test]
    fn validate_requires_hosts_and_start_url_to_enable() {
        let off = Settings::default();
        assert_eq!(validate(&off).unwrap(), off);
        assert!(start_url(&off).is_err());

        let mut on = Settings {
            enabled: true,
            hosts: hosts(&["Portal.example.org"]),
            start_url: "https://portal.example.org/".into(),
        };
        let checked = validate(&on).unwrap();
        assert_eq!(checked.hosts, hosts(&["portal.example.org"]));
        assert_eq!(
            start_url(&on).unwrap().as_str(),
            "https://portal.example.org/"
        );

        on.start_url = "https://other.example.org/".into();
        assert!(validate(&on).is_err());
        on.start_url = String::new();
        assert!(validate(&on).is_err());
        on.enabled = false;
        assert!(validate(&on).is_ok());
    }

    #[test]
    fn load_fails_closed() {
        let dir = std::env::temp_dir().join(format!("ew-delta-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(load(&dir), Settings::default());
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(settings_path(&dir), b"{not json").unwrap();
        assert_eq!(load(&dir), Settings::default());
        // Ручна правка файла з чужим доменом у початковій сторінці теж вимикає браузер.
        std::fs::write(
            settings_path(&dir),
            br#"{"enabled":true,"hosts":["a.example.org"],"startUrl":"https://b.example.org/"}"#,
        )
        .unwrap();
        assert_eq!(load(&dir), Settings::default());

        let good = Settings {
            enabled: true,
            hosts: hosts(&["a.example.org"]),
            start_url: "https://a.example.org/".into(),
        };
        assert_eq!(save(&dir, &good).unwrap(), good);
        assert_eq!(load(&dir), good);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
