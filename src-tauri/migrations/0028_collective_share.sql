PRAGMA foreign_keys = ON;

-- EasyFLY → колектив, частина 2а (рішення власника 05.12.2026): дані EasyFLY ідуть самі лише
-- після згоди учасника в конкретному колективі.
-- `granted` = 1 — учасник погодився ділитися; 0 — відмовився (питання більше не ставиться
-- само). Немає рядка — ще не питали. `at` — час рішення (RFC 3339).
CREATE TABLE collective_share_consent (
    profile_id TEXT NOT NULL,
    collective_id BLOB NOT NULL,
    granted INTEGER NOT NULL CHECK (granted IN (0, 1)),
    at TEXT NOT NULL,
    PRIMARY KEY (profile_id, collective_id),
    FOREIGN KEY (profile_id, collective_id)
        REFERENCES collectives(profile_id, collective_id) ON DELETE CASCADE
);

-- Учасники, яких засновник позначив «Отримує дані колективу». Джерело — підписані засновником
-- рядки службової таблиці колективу «Одержувачі даних»; тут лише локальна копія останнього
-- перевіреного стану (засновник пише її сам, учасники — після перевірки рядків таблиці).
-- Засновник отримує дані завжди і тут не зберігається.
CREATE TABLE collective_share_recipients (
    profile_id TEXT NOT NULL,
    collective_id BLOB NOT NULL,
    member_id BLOB NOT NULL CHECK (length(member_id) = 32),
    at TEXT NOT NULL,
    PRIMARY KEY (profile_id, collective_id, member_id),
    FOREIGN KEY (profile_id, collective_id)
        REFERENCES collectives(profile_id, collective_id) ON DELETE CASCADE
);
