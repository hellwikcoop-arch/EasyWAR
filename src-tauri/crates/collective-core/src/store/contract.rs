//! Контракт [`MailboxStore`]: один сценарій для кожної реалізації. Перевіряє, що сховище
//! саме зберігає й шукає так, як очікує [`Mailbox`](crate::relay::Mailbox): номери
//! монотонні й без повторів і пропусків, читання фільтрують прострочене, сторінки йдуть за
//! номером, а `insert` з чужим номером нічого не змінює (захист від втраченого оновлення).

use super::{MailboxStore, StoredEntry};
use crate::relay::MailboxError;
use crate::{ID_LEN, KEY_LEN};

fn entry(seq: u64, expires_at: i64, scope: u8, id: u8, len: usize) -> StoredEntry {
    StoredEntry {
        seq,
        expires_at,
        scope: [scope; ID_LEN],
        id: [id; ID_LEN],
        digest: [id ^ 0x5a; KEY_LEN],
        bytes: vec![id; len],
    }
}

/// Прогнати сценарій над порожнім сховищем `store` (паніка — порушення контракту).
pub fn mailbox_store<S: MailboxStore>(mut store: S) {
    let now = 1_000;
    assert_eq!(store.next_seq().unwrap(), 1, "порожнє сховище починає з 1");
    assert_eq!(store.live_usage(now).unwrap(), (0, 0));

    // Номер лише той, що видало сховище: повтор і пропуск відхиляються без змін.
    for wrong in [0, 2, 7] {
        assert!(
            matches!(
                store.insert(entry(wrong, now + 10, 1, 9, 3)),
                Err(MailboxError::Corrupt)
            ),
            "insert із номером {wrong} замість 1"
        );
    }
    assert_eq!(store.next_seq().unwrap(), 1);
    assert_eq!(store.live_usage(now).unwrap(), (0, 0));

    store.insert(entry(1, now + 10, 1, 1, 3)).unwrap();
    store.insert(entry(2, now + 100, 2, 2, 5)).unwrap();
    store.insert(entry(3, now + 100, 1, 3, 7)).unwrap();
    assert_eq!(store.next_seq().unwrap(), 4);
    assert!(matches!(
        store.insert(entry(3, now + 100, 1, 4, 1)),
        Err(MailboxError::Corrupt)
    ));
    assert!(matches!(
        store.insert(entry(5, now + 100, 1, 4, 1)),
        Err(MailboxError::Corrupt)
    ));
    assert_eq!(store.next_seq().unwrap(), 4);
    assert_eq!(store.live_usage(now).unwrap(), (3, 15));

    // Пошук чинного запису за адресатом і номером конверта.
    assert_eq!(
        store.find_live([1; ID_LEN], [3; ID_LEN], now).unwrap(),
        Some((3, [3 ^ 0x5a; KEY_LEN]))
    );
    assert_eq!(
        store.find_live([2; ID_LEN], [3; ID_LEN], now).unwrap(),
        None
    );

    // Сторінки: лише свій адресат, за номером, з курсором і ознакою продовження.
    let page = store.page([1; ID_LEN], 0, 1, now).unwrap();
    assert_eq!(
        (page.envelopes, page.next_cursor, page.has_more),
        (vec![vec![1; 3]], 1, true)
    );
    let page = store.page([1; ID_LEN], 1, 10, now).unwrap();
    assert_eq!(
        (page.envelopes, page.next_cursor, page.has_more),
        (vec![vec![3; 7]], 3, false)
    );
    let page = store.page([1; ID_LEN], u64::MAX, 10, now).unwrap();
    assert_eq!(
        (page.envelopes.len(), page.next_cursor, page.has_more),
        (0, u64::MAX, false)
    );

    // Прострочене невидиме ще до прибирання.
    let later = now + 50;
    assert_eq!(
        store.find_live([1; ID_LEN], [1; ID_LEN], later).unwrap(),
        None
    );
    assert_eq!(store.live_usage(later).unwrap(), (2, 12));
    let page = store.page([1; ID_LEN], 0, 10, later).unwrap();
    assert_eq!(page.envelopes, vec![vec![3; 7]]);
    store.purge_expired(later).unwrap();
    assert_eq!(store.live_usage(now).unwrap(), (2, 12));

    // Видалення не повертає номер у обіг: наступний запис — 4, а не 3.
    store.delete(3).unwrap();
    store.delete(3).unwrap();
    assert_eq!(
        store.find_live([1; ID_LEN], [3; ID_LEN], now).unwrap(),
        None
    );
    assert_eq!(store.next_seq().unwrap(), 4);
    store.insert(entry(4, now + 100, 1, 4, 2)).unwrap();
    assert_eq!(store.next_seq().unwrap(), 5);
    assert_eq!(store.live_usage(now).unwrap(), (2, 7));
}
