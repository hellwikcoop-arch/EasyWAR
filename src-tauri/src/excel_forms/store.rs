//! Теки репозиторію таблиць і журнал записів у локальній базі профілю.

use serde::Serialize;
use sqlx::SqlitePool;

#[derive(Debug, thiserror::Error)]
pub enum TableRepositoryError {
    #[error("теку не знайдено в репозиторії таблиць")]
    FolderNotFound,
    #[error("ця тека вже є в репозиторії")]
    DuplicateFolder,
    #[error("помилка локальної бази: {0}")]
    Database(#[from] sqlx::Error),
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryFolder {
    pub id: String,
    pub path: String,
    pub label: String,
    pub created_at: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct WriteJournalEntry {
    pub id: i64,
    pub file_name: String,
    pub sheet: String,
    pub record_key: String,
    pub cells: String,
    pub digest_before: String,
    pub digest_after: String,
    pub history_copy: Option<String>,
    pub written_at: String,
}

#[derive(Clone, Debug)]
pub struct NewWrite<'a> {
    pub folder_id: &'a str,
    pub file_name: &'a str,
    pub sheet: &'a str,
    pub record_key: &'a str,
    pub cells: &'a [String],
    pub digest_before: &'a str,
    pub digest_after: &'a str,
    pub history_copy: Option<&'a str>,
}

#[derive(Clone)]
pub struct TableRepositoryStore {
    pool: SqlitePool,
}

fn now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

impl TableRepositoryStore {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }

    pub async fn list_folders(
        &self,
        profile_id: &str,
    ) -> Result<Vec<RepositoryFolder>, TableRepositoryError> {
        Ok(sqlx::query_as::<_, RepositoryFolder>(
            "SELECT id, path, label, created_at FROM table_repository_folders
             WHERE profile_id = ? ORDER BY label COLLATE NOCASE, created_at",
        )
        .bind(profile_id)
        .fetch_all(&self.pool)
        .await?)
    }

    pub async fn folder(
        &self,
        profile_id: &str,
        folder_id: &str,
    ) -> Result<RepositoryFolder, TableRepositoryError> {
        sqlx::query_as::<_, RepositoryFolder>(
            "SELECT id, path, label, created_at FROM table_repository_folders WHERE profile_id = ? AND id = ?",
        )
        .bind(profile_id)
        .bind(folder_id)
        .fetch_optional(&self.pool)
        .await?
        .ok_or(TableRepositoryError::FolderNotFound)
    }

    pub async fn add_folder(
        &self,
        profile_id: &str,
        path: &str,
        label: &str,
    ) -> Result<RepositoryFolder, TableRepositoryError> {
        let mut random = [0u8; 12];
        argon2::password_hash::rand_core::RngCore::fill_bytes(
            &mut argon2::password_hash::rand_core::OsRng,
            &mut random,
        );
        let id = format!("folder-{}", crate::office_library::to_hex(&random));
        let created_at = now();
        let label: String = label.chars().take(200).collect();
        let result = sqlx::query(
            "INSERT INTO table_repository_folders (id, profile_id, path, label, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(profile_id)
        .bind(path)
        .bind(&label)
        .bind(&created_at)
        .execute(&self.pool)
        .await;
        match result {
            Ok(_) => Ok(RepositoryFolder {
                id,
                path: path.to_owned(),
                label,
                created_at,
            }),
            Err(sqlx::Error::Database(error)) if error.is_unique_violation() => {
                Err(TableRepositoryError::DuplicateFolder)
            }
            Err(error) => Err(error.into()),
        }
    }

    /// Прибирає теку з репозиторію; файли в ній не чіпаються.
    pub async fn remove_folder(
        &self,
        profile_id: &str,
        folder_id: &str,
    ) -> Result<(), TableRepositoryError> {
        let done =
            sqlx::query("DELETE FROM table_repository_folders WHERE profile_id = ? AND id = ?")
                .bind(profile_id)
                .bind(folder_id)
                .execute(&self.pool)
                .await?;
        if done.rows_affected() == 0 {
            return Err(TableRepositoryError::FolderNotFound);
        }
        Ok(())
    }

    pub async fn record_write(
        &self,
        profile_id: &str,
        write: NewWrite<'_>,
    ) -> Result<(), TableRepositoryError> {
        let cells = serde_json::to_string(write.cells).unwrap_or_else(|_| "[]".to_owned());
        sqlx::query(
            "INSERT INTO table_repository_writes
             (profile_id, folder_id, file_name, sheet, record_key, cells, digest_before, digest_after, history_copy, written_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(profile_id)
        .bind(write.folder_id)
        .bind(write.file_name)
        .bind(write.sheet)
        .bind(write.record_key.chars().take(512).collect::<String>())
        .bind(cells)
        .bind(write.digest_before)
        .bind(write.digest_after)
        .bind(write.history_copy)
        .bind(now())
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn journal(
        &self,
        profile_id: &str,
        folder_id: &str,
        file_name: Option<&str>,
        limit: i64,
    ) -> Result<Vec<WriteJournalEntry>, TableRepositoryError> {
        Ok(sqlx::query_as::<_, WriteJournalEntry>(
            "SELECT id, file_name, sheet, record_key, cells, digest_before, digest_after, history_copy, written_at
             FROM table_repository_writes
             WHERE profile_id = ? AND folder_id = ? AND (? IS NULL OR file_name = ?)
             ORDER BY id DESC LIMIT ?",
        )
        .bind(profile_id)
        .bind(folder_id)
        .bind(file_name)
        .bind(file_name)
        .bind(limit.clamp(1, 500))
        .fetch_all(&self.pool)
        .await?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::{LOCAL_PROFILES_SQL, TABLE_REPOSITORY_SQL};
    use sqlx::sqlite::SqlitePoolOptions;

    const PROFILE: &str = "profile-111111111111111111111111";
    const OTHER: &str = "profile-222222222222222222222222";

    async fn store() -> TableRepositoryStore {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        for sql in [LOCAL_PROFILES_SQL, TABLE_REPOSITORY_SQL] {
            sqlx::raw_sql(sql).execute(&pool).await.unwrap();
        }
        for id in [PROFILE, OTHER] {
            sqlx::query("INSERT INTO local_profiles (id, display_name, name_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
                .bind(id)
                .bind(id)
                .bind(id)
                .bind("2026-12-04T00:00:00Z")
                .bind("2026-12-04T00:00:00Z")
                .execute(&pool)
                .await
                .unwrap();
        }
        TableRepositoryStore::new(pool)
    }

    #[tokio::test]
    async fn folders_are_per_profile_and_journal_cascades() {
        let store = store().await;
        let folder = store
            .add_folder(PROFILE, "/synthetic/tables", "Таблиці")
            .await
            .unwrap();
        assert!(matches!(
            store
                .add_folder(PROFILE, "/synthetic/tables", "Ще раз")
                .await,
            Err(TableRepositoryError::DuplicateFolder)
        ));
        store
            .add_folder(OTHER, "/synthetic/tables", "Чужа")
            .await
            .unwrap();
        assert_eq!(
            store.list_folders(PROFILE).await.unwrap(),
            vec![folder.clone()]
        );
        assert!(matches!(
            store.folder(OTHER, &folder.id).await,
            Err(TableRepositoryError::FolderNotFound)
        ));
        let cells = vec!["G8".to_owned(), "K8".to_owned()];
        store
            .record_write(
                PROFILE,
                NewWrite {
                    folder_id: &folder.id,
                    file_name: "БР.xlsx",
                    sheet: "БР",
                    record_key: "Тестенко Іван Іванович",
                    cells: &cells,
                    digest_before: "a",
                    digest_after: "b",
                    history_copy: Some("2026-12-04_220000.xlsx"),
                },
            )
            .await
            .unwrap();
        let journal = store
            .journal(PROFILE, &folder.id, Some("БР.xlsx"), 10)
            .await
            .unwrap();
        assert_eq!(journal.len(), 1);
        assert_eq!(journal[0].cells, "[\"G8\",\"K8\"]");
        assert!(store
            .journal(PROFILE, &folder.id, Some("Інший.xlsx"), 10)
            .await
            .unwrap()
            .is_empty());
        store.remove_folder(PROFILE, &folder.id).await.unwrap();
        assert!(store.list_folders(PROFILE).await.unwrap().is_empty());
        assert!(store
            .journal(PROFILE, &folder.id, None, 10)
            .await
            .unwrap()
            .is_empty());
    }
}
