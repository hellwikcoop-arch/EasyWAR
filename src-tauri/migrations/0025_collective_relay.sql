PRAGMA foreign_keys = ON;

-- Ретранслятор колективу (Cloudflare Relay, рішення власника 05.12.2026): адреса вузла
-- EasyWAR Relay і його закріплений ключ. Ключ вузла (`node_key`, 32 байти) підписує
-- квитанції про прийом; він потрапляє сюди лише після звірки відбитка з оператором
-- (засновник) або з тексту `EWRELAY1.` від засновника (інші учасники), а не з відповіді
-- вузла. Курсори — що вже забрано з вузла (особисті конверти й конверти всього колективу);
-- `last_sync_at` і `last_code` — останній обмін (завдання синхронізації). Секретів і
-- відкритих даних тут немає: на вузлі лежить лише шифротекст.
CREATE TABLE collective_relays (
    profile_id TEXT NOT NULL,
    collective_id BLOB NOT NULL,
    url TEXT NOT NULL CHECK (length(url) BETWEEN 1 AND 512),
    node_key BLOB NOT NULL CHECK (length(node_key) = 32),
    cursor_member INTEGER NOT NULL DEFAULT 0 CHECK (cursor_member >= 0),
    cursor_collective INTEGER NOT NULL DEFAULT 0 CHECK (cursor_collective >= 0),
    last_sync_at TEXT,
    last_code TEXT,
    PRIMARY KEY (profile_id, collective_id),
    FOREIGN KEY (profile_id, collective_id)
        REFERENCES collectives(profile_id, collective_id) ON DELETE CASCADE
);
