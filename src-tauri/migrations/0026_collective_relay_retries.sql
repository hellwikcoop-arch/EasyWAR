PRAGMA foreign_keys = ON;

-- Відкладені конверти ретранслятора (рішення власника 05.12.2026): конверт, який ще не можна
-- перевірити (автор або таблиця з журналу, що ще не дійшов, невідома епоха), тримає курсор
-- обміну й забирається повторно. `attempts` — скільки обмінів його вже відкладено; після
-- межі (`RELAY_RETRY_LIMIT` у `collective_sync::relay`) курсор іде далі, а конверт
-- пропускається: історію таблиці приносить пакет оновлення. `first_seen_at` (Unix-час) —
-- для прибирання записів, старших за строк конверта на вузлі. Вмісту конвертів тут немає.
CREATE TABLE collective_relay_retries (
    profile_id TEXT NOT NULL,
    collective_id BLOB NOT NULL,
    envelope_id BLOB NOT NULL CHECK (length(envelope_id) = 16),
    attempts INTEGER NOT NULL CHECK (attempts >= 1),
    first_seen_at INTEGER NOT NULL,
    PRIMARY KEY (profile_id, collective_id, envelope_id),
    FOREIGN KEY (profile_id, collective_id)
        REFERENCES collective_relays(profile_id, collective_id) ON DELETE CASCADE
);
