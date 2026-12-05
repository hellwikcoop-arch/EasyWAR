PRAGMA foreign_keys = ON;

-- Вбудований сервер EasyWAR (рішення власника 05.12.2026, «вший це все в застосунок»).
-- `origin` — хто ввімкнув ретранслятор колективу на цьому вузлі: `user` — сам користувач
-- (перемикач засновника, власна адреса чи рядок `EWRELAY1.`), `founder` — автоперевірка під
-- час дії учасника знайшла колектив на вбудованому вузлі, бо його ввімкнув засновник.
-- Наявні рядки — `user` (їх налаштовував користувач).
ALTER TABLE collective_relays
    ADD COLUMN origin TEXT NOT NULL DEFAULT 'user' CHECK (origin IN ('user', 'founder'));

-- Користувач сам вимкнув ретранслятор колективу (sticky): автоперевірка його більше не
-- вмикає. Знімається, коли користувач знову вмикає обмін сам. `at` — Unix-час вимкнення.
CREATE TABLE collective_relay_optout (
    profile_id TEXT NOT NULL,
    collective_id BLOB NOT NULL,
    at INTEGER NOT NULL,
    PRIMARY KEY (profile_id, collective_id),
    FOREIGN KEY (profile_id, collective_id)
        REFERENCES collectives(profile_id, collective_id) ON DELETE CASCADE
);
