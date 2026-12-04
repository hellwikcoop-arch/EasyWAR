PRAGMA foreign_keys = ON;

-- Репозиторій таблиць у «Робочому середовищі» (вкладка «Таблиці»).
--
-- Тека — посилання на звичайну теку користувача з його Excel/Word-файлами. Файли не
-- копіюються й не шифруються: EasyWAR читає їх на місці і, за явною дією
-- користувача, записує значення у клітинки записів (з копією до запису в
-- `<назва>.easywar-history/` поруч із файлом).
CREATE TABLE table_repository_folders (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(id) BETWEEN 8 AND 64),
    profile_id TEXT NOT NULL,
    path TEXT NOT NULL CHECK (length(path) BETWEEN 1 AND 4096),
    label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 200),
    created_at TEXT NOT NULL,
    UNIQUE (profile_id, path),
    FOREIGN KEY (profile_id) REFERENCES local_profiles(id) ON DELETE CASCADE
);

-- Журнал записів у файли: хто (профіль), коли, який файл, аркуш, запис і клітинки.
-- Значень тут немає: «було» лежить у копії файла в теці історії.
CREATE TABLE table_repository_writes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    profile_id TEXT NOT NULL,
    folder_id TEXT NOT NULL,
    file_name TEXT NOT NULL CHECK (length(file_name) BETWEEN 1 AND 512),
    sheet TEXT NOT NULL CHECK (length(sheet) <= 256),
    record_key TEXT NOT NULL CHECK (length(record_key) <= 512),
    cells TEXT NOT NULL CHECK (json_valid(cells) AND json_type(cells) = 'array'),
    digest_before TEXT NOT NULL,
    digest_after TEXT NOT NULL,
    history_copy TEXT,
    written_at TEXT NOT NULL,
    FOREIGN KEY (profile_id) REFERENCES local_profiles(id) ON DELETE CASCADE,
    FOREIGN KEY (folder_id) REFERENCES table_repository_folders(id) ON DELETE CASCADE
);

CREATE INDEX table_repository_writes_by_file
    ON table_repository_writes(profile_id, folder_id, file_name, written_at);
