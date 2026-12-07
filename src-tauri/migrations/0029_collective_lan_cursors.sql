PRAGMA foreign_keys = ON;

-- Обмін колективу в локальній мережі (рішення власника 07.12.2026): застосунки учасників
-- знаходять одне одного самі й забирають конверти з вузлів одне одного. Тут лише курсори:
-- до якого місця черги іншого вузла (його відкритий ключ — `node_key`) цей профіль уже дочитав
-- свій адресат (`cursor_member`) і «усіх» (`cursor_collective`). Ні адрес, ні конвертів, ні
-- паролів таблиця не зберігає; адреси сусідів живуть лише в пам'яті.
CREATE TABLE collective_lan_cursors (
    profile_id TEXT NOT NULL,
    collective_id BLOB NOT NULL,
    node_key BLOB NOT NULL CHECK (length(node_key) = 32),
    cursor_member INTEGER NOT NULL DEFAULT 0,
    cursor_collective INTEGER NOT NULL DEFAULT 0,
    last_seen_at TEXT NOT NULL,
    PRIMARY KEY (profile_id, collective_id, node_key),
    FOREIGN KEY (profile_id, collective_id)
        REFERENCES collectives(profile_id, collective_id) ON DELETE CASCADE
);
