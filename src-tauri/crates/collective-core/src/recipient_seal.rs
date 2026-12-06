//! Запечатування значення для окремих учасників (рішення власника 06.12.2026, EasyFLY): поверх
//! конверта колективу (ключ епохи бачать усі учасники) значення шифрується так, що відкрити
//! його можуть лише названі учасники. Так учасник із ключем епохи, діставши чужий конверт
//! (з ретранслятора чи пакета), бачить підпис і службові поля, але не дані.
//!
//! Формат (`v = 1`): `v ‖ n ‖ eph_pub ‖ nonce ‖ n × (member_id ‖ wrapped) ‖ ciphertext`.
//! Ключ вмісту `ck` — 32 випадкові байти. Для кожного учасника
//! `shared = X25519(eph_priv, exchange_pub)` (лише контрибутивний, RFC 7748, 6.1),
//! `kek = HKDF-SHA256(shared, salt = collective_id, info = мітка ‖ eph_pub ‖ exchange_pub ‖
//! member_id)`, `wrapped = XChaCha20-Poly1305(kek, nonce, ck, aad = заголовок)`, де заголовок —
//! `v ‖ n ‖ eph_pub ‖ nonce ‖ усі member_id ‖ collective_id`. `ciphertext =
//! XChaCha20-Poly1305(ck, nonce, значення, aad = заголовок ‖ усі wrapped)`: прибрати, додати чи
//! переставити адресата не можна, не зламавши тег. Кожен ключ (`kek` кожного учасника, `ck`)
//! використовується один раз, тож спільний nonce безпечний. Ефемерний секрет затирається.

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{Key, XChaCha20Poly1305, XNonce};
use rand_core::OsRng;
use x25519_dalek::{PublicKey, StaticSecret};
use zeroize::Zeroizing;

use super::epoch::CollectiveId;
use super::identity::{BoundMember, MemberId, MemberIdentity};
use super::{hkdf, labels, random_array, Reason, KEY_LEN, NONCE_LEN, TAG_LEN};

/// Версія формату.
pub const VERSION: u8 = 1;
/// Найбільше адресатів одного значення.
pub const MAX_RECIPIENTS: usize = 8;
const WRAPPED_LEN: usize = KEY_LEN + TAG_LEN;
const ENTRY_LEN: usize = KEY_LEN + WRAPPED_LEN;
const FIXED_LEN: usize = 2 + KEY_LEN + NONCE_LEN;

/// Скільки байтів займе запечатане значення довжини `plain_len` для `recipients` адресатів.
pub const fn sealed_len(plain_len: usize, recipients: usize) -> usize {
    FIXED_LEN + recipients * ENTRY_LEN + plain_len + TAG_LEN
}

fn header(
    count: u8,
    eph_pub: &[u8; KEY_LEN],
    nonce: &[u8; NONCE_LEN],
    members: &[MemberId],
    collective_id: &CollectiveId,
) -> Vec<u8> {
    let mut out = Vec::with_capacity(FIXED_LEN + members.len() * KEY_LEN + collective_id.len());
    out.push(VERSION);
    out.push(count);
    out.extend_from_slice(eph_pub);
    out.extend_from_slice(nonce);
    for member in members {
        out.extend_from_slice(member);
    }
    out.extend_from_slice(collective_id);
    out
}

fn kek(
    shared: &[u8; KEY_LEN],
    collective_id: &CollectiveId,
    eph_pub: &[u8; KEY_LEN],
    exchange_pub: &[u8; KEY_LEN],
    member_id: &MemberId,
) -> Zeroizing<[u8; KEY_LEN]> {
    let mut info = Vec::with_capacity(labels::RECIPIENT_SEAL.len() + 3 * KEY_LEN);
    info.extend_from_slice(labels::RECIPIENT_SEAL);
    info.extend_from_slice(eph_pub);
    info.extend_from_slice(exchange_pub);
    info.extend_from_slice(member_id);
    hkdf(shared, collective_id, &info)
}

/// Запечатує `plain` для учасників із перевіреним зв'язуванням ключа обміну в цьому колективі.
/// Порожній список, більше [`MAX_RECIPIENTS`], повтор учасника чи учасник іншого колективу —
/// [`Reason::Malformed`]; слабкий ключ обміну — [`Reason::WeakExchangeKey`].
pub fn seal_for(
    collective_id: &CollectiveId,
    recipients: &[&BoundMember],
    plain: &[u8],
) -> Result<Vec<u8>, Reason> {
    if recipients.is_empty() || recipients.len() > MAX_RECIPIENTS {
        return Err(Reason::Malformed);
    }
    let members: Vec<MemberId> = recipients.iter().map(|r| r.member_id()).collect();
    for (i, member) in members.iter().enumerate() {
        if members[..i].contains(member) || recipients[i].collective_id() != collective_id {
            return Err(Reason::Malformed);
        }
    }
    // Один ефемерний секрет на всіх адресатів значення; затирається при знищенні.
    let eph = StaticSecret::random_from_rng(OsRng);
    let eph_pub = PublicKey::from(&eph).to_bytes();
    let nonce: [u8; NONCE_LEN] = random_array();
    let content = Zeroizing::new(random_array::<KEY_LEN>());
    let count = recipients.len() as u8;
    let head = header(count, &eph_pub, &nonce, &members, collective_id);
    let mut wraps = Vec::with_capacity(recipients.len() * WRAPPED_LEN);
    for (recipient, member) in recipients.iter().zip(&members) {
        let exchange = recipient.public().exchange;
        let shared = eph.diffie_hellman(&PublicKey::from(exchange));
        if !shared.was_contributory() {
            return Err(Reason::WeakExchangeKey);
        }
        let kek = kek(
            shared.as_bytes(),
            collective_id,
            &eph_pub,
            &exchange,
            member,
        );
        let wrapped = XChaCha20Poly1305::new(&Key::from(*kek))
            .encrypt(
                &XNonce::from(nonce),
                Payload {
                    msg: content.as_slice(),
                    aad: &head,
                },
            )
            .expect("XChaCha20-Poly1305 не відмовляє на 32 байтах");
        wraps.extend_from_slice(&wrapped);
    }
    let mut aad = head;
    aad.extend_from_slice(&wraps);
    let ciphertext = XChaCha20Poly1305::new(&Key::from(*content))
        .encrypt(
            &XNonce::from(nonce),
            Payload {
                msg: plain,
                aad: &aad,
            },
        )
        .map_err(|_| Reason::Malformed)?;
    let mut out = Vec::with_capacity(sealed_len(plain.len(), recipients.len()));
    out.push(VERSION);
    out.push(count);
    out.extend_from_slice(&eph_pub);
    out.extend_from_slice(&nonce);
    for (member, wrapped) in members.iter().zip(wraps.chunks(WRAPPED_LEN)) {
        out.extend_from_slice(member);
        out.extend_from_slice(wrapped);
    }
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

/// Відкриває значення секретом X25519 учасника. Не адресоване йому — [`Reason::WrongRecipient`];
/// підмінене — [`Reason::AuthenticationFailed`]; інша версія — [`Reason::UnsupportedVersion`].
pub fn open_for(
    collective_id: &CollectiveId,
    member: &MemberIdentity,
    sealed: &[u8],
) -> Result<Zeroizing<Vec<u8>>, Reason> {
    if sealed.len() < FIXED_LEN {
        return Err(Reason::Malformed);
    }
    if sealed[0] != VERSION {
        return Err(Reason::UnsupportedVersion);
    }
    let count = sealed[1] as usize;
    if count == 0
        || count > MAX_RECIPIENTS
        || sealed.len() < FIXED_LEN + count * ENTRY_LEN + TAG_LEN
    {
        return Err(Reason::Malformed);
    }
    let eph_pub: [u8; KEY_LEN] = sealed[2..2 + KEY_LEN].try_into().expect("довжина стала");
    let nonce: [u8; NONCE_LEN] = sealed[2 + KEY_LEN..FIXED_LEN]
        .try_into()
        .expect("довжина стала");
    let entries = &sealed[FIXED_LEN..FIXED_LEN + count * ENTRY_LEN];
    let ciphertext = &sealed[FIXED_LEN + count * ENTRY_LEN..];
    let members: Vec<MemberId> = entries
        .chunks(ENTRY_LEN)
        .map(|entry| entry[..KEY_LEN].try_into().expect("довжина стала"))
        .collect();
    let me = member.member_id();
    let mine = members
        .iter()
        .position(|id| *id == me)
        .ok_or(Reason::WrongRecipient)?;
    let head = header(count as u8, &eph_pub, &nonce, &members, collective_id);
    let secret = member.exchange_secret();
    let shared = secret.diffie_hellman(&PublicKey::from(eph_pub));
    if !shared.was_contributory() {
        return Err(Reason::WeakExchangeKey);
    }
    let exchange = PublicKey::from(secret).to_bytes();
    let kek = kek(shared.as_bytes(), collective_id, &eph_pub, &exchange, &me);
    let wrapped = &entries[mine * ENTRY_LEN + KEY_LEN..(mine + 1) * ENTRY_LEN];
    let content = Zeroizing::new(
        XChaCha20Poly1305::new(&Key::from(*kek))
            .decrypt(
                &XNonce::from(nonce),
                Payload {
                    msg: wrapped,
                    aad: &head,
                },
            )
            .map_err(|_| Reason::AuthenticationFailed)?,
    );
    let content: [u8; KEY_LEN] = content
        .as_slice()
        .try_into()
        .map_err(|_| Reason::Malformed)?;
    let content = Zeroizing::new(content);
    let mut aad = head;
    for entry in entries.chunks(ENTRY_LEN) {
        aad.extend_from_slice(&entry[KEY_LEN..]);
    }
    XChaCha20Poly1305::new(&Key::from(*content))
        .decrypt(
            &XNonce::from(nonce),
            Payload {
                msg: ciphertext,
                aad: &aad,
            },
        )
        .map(Zeroizing::new)
        .map_err(|_| Reason::AuthenticationFailed)
}

#[cfg(test)]
mod tests {
    use super::*;

    const COLLECTIVE: CollectiveId = [7; 16];

    fn bound(member: &MemberIdentity, collective: CollectiveId) -> BoundMember {
        member
            .bind_exchange(collective, 1)
            .verify(&collective)
            .unwrap()
    }

    #[test]
    fn only_named_members_open_the_value() {
        let (pilot, founder, other) = (
            MemberIdentity::generate(),
            MemberIdentity::generate(),
            MemberIdentity::generate(),
        );
        let to = [bound(&founder, COLLECTIVE), bound(&pilot, COLLECTIVE)];
        let sealed = seal_for(&COLLECTIVE, &[&to[0], &to[1]], "390:05".as_bytes()).unwrap();
        assert_eq!(sealed.len(), sealed_len(6, 2));
        for member in [&founder, &pilot] {
            assert_eq!(
                open_for(&COLLECTIVE, member, &sealed).unwrap().as_slice(),
                b"390:05"
            );
        }
        assert_eq!(
            open_for(&COLLECTIVE, &other, &sealed).unwrap_err(),
            Reason::WrongRecipient
        );
        assert_eq!(
            open_for(&[8; 16], &founder, &sealed).unwrap_err(),
            Reason::AuthenticationFailed,
            "інший колектив"
        );
    }

    #[test]
    fn tampering_and_recipient_swaps_are_refused() {
        let (pilot, founder, other) = (
            MemberIdentity::generate(),
            MemberIdentity::generate(),
            MemberIdentity::generate(),
        );
        let to = [bound(&founder, COLLECTIVE), bound(&pilot, COLLECTIVE)];
        let sealed = seal_for(&COLLECTIVE, &[&to[0], &to[1]], b"value").unwrap();
        for at in [
            1,
            5,
            40,
            FIXED_LEN + 3,
            FIXED_LEN + KEY_LEN + 2,
            sealed.len() - 1,
        ] {
            let mut bad = sealed.clone();
            bad[at] ^= 1;
            assert!(open_for(&COLLECTIVE, &founder, &bad).is_err(), "байт {at}");
        }
        // Чужий member_id на місці другого адресата: ні пілот, ні підставлений не відкриють.
        let mut swapped = sealed.clone();
        let at = FIXED_LEN + ENTRY_LEN;
        swapped[at..at + KEY_LEN].copy_from_slice(&other.member_id());
        assert!(open_for(&COLLECTIVE, &other, &swapped).is_err());
        assert!(open_for(&COLLECTIVE, &founder, &swapped).is_err());
        // Обрізано одного адресата.
        let mut cut = sealed[..FIXED_LEN].to_vec();
        cut[1] = 1;
        cut.extend_from_slice(&sealed[FIXED_LEN..FIXED_LEN + ENTRY_LEN]);
        cut.extend_from_slice(&sealed[FIXED_LEN + 2 * ENTRY_LEN..]);
        assert!(open_for(&COLLECTIVE, &founder, &cut).is_err());
        assert!(open_for(&COLLECTIVE, &founder, &sealed[..10]).is_err());
    }

    #[test]
    fn bad_recipient_lists_are_refused() {
        let member = MemberIdentity::generate();
        let here = bound(&member, COLLECTIVE);
        let elsewhere = bound(&member, [9; 16]);
        assert_eq!(seal_for(&COLLECTIVE, &[], b"x"), Err(Reason::Malformed));
        assert_eq!(
            seal_for(&COLLECTIVE, &[&here, &here], b"x"),
            Err(Reason::Malformed)
        );
        assert_eq!(
            seal_for(&COLLECTIVE, &[&elsewhere], b"x"),
            Err(Reason::Malformed)
        );
        let many: Vec<MemberIdentity> = (0..=MAX_RECIPIENTS)
            .map(|_| MemberIdentity::generate())
            .collect();
        let bound_many: Vec<BoundMember> = many.iter().map(|m| bound(m, COLLECTIVE)).collect();
        let refs: Vec<&BoundMember> = bound_many.iter().collect();
        assert_eq!(seal_for(&COLLECTIVE, &refs, b"x"), Err(Reason::Malformed));
    }
}
