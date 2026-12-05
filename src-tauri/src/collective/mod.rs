//! Колективи: крипто- й релейне ядро живе в крейті `collective-core` (щоб збиратися й для
//! `wasm32-unknown-unknown`), тут воно реекспортується під старими шляхами
//! `crate::collective::…`. У крейті Tauri лишається лише сховище секретів профілю.

pub use collective_core::*;
pub mod secret_store;
