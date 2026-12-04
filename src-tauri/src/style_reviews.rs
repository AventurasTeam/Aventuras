//! Schema guarantees for `style_reviews`, which the application reads and writes through the SQL
//! plugin: a review cannot outlive its entry or its story, and an entry carries at most one.

#[cfg(test)]
mod tests {
    use sqlx::sqlite::SqlitePoolOptions;
    use sqlx::{Row, SqlitePool};

    /// The reviews table and the two parents it references. Foreign keys are on, as `database.ts`
    /// sets them on every connection; SQLite leaves them off and the cascade would never fire.
    async fn test_pool() -> SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();

        sqlx::query("PRAGMA foreign_keys = ON")
            .execute(&pool)
            .await
            .unwrap();
        // The column the migration drops.
        sqlx::query("CREATE TABLE stories (id TEXT PRIMARY KEY, style_review_state TEXT)")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "CREATE TABLE story_entries (
                id TEXT PRIMARY KEY,
                story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE
            )",
        )
        .execute(&pool)
        .await
        .unwrap();

        sqlx::raw_sql(include_str!("../migrations/049_style_reviews.sql"))
            .execute(&pool)
            .await
            .unwrap();

        sqlx::query("INSERT INTO stories (id) VALUES ('s1')")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO story_entries (id, story_id) VALUES ('e1', 's1'), ('e2', 's1')")
            .execute(&pool)
            .await
            .unwrap();

        pool
    }

    async fn insert_review(pool: &SqlitePool, id: &str, entry: &str) -> Result<(), sqlx::Error> {
        sqlx::query(
            "INSERT INTO style_reviews
                (id, story_id, entry_id, phrases, overall_assessment, reviewed_entry_count,
                 failure, created_at)
             VALUES (?, 's1', ?, '[]', 'Clean.', 32, NULL, 1)",
        )
        .bind(id)
        .bind(entry)
        .execute(pool)
        .await
        .map(|_| ())
    }

    async fn review_entries(pool: &SqlitePool) -> Vec<String> {
        sqlx::query("SELECT entry_id FROM style_reviews ORDER BY entry_id")
            .fetch_all(pool)
            .await
            .unwrap()
            .iter()
            .map(|row| row.get("entry_id"))
            .collect()
    }

    #[tokio::test]
    async fn deleting_an_entry_takes_its_review_with_it() {
        let pool = test_pool().await;
        insert_review(&pool, "r1", "e1").await.unwrap();
        insert_review(&pool, "r2", "e2").await.unwrap();

        sqlx::query("DELETE FROM story_entries WHERE id = 'e1'")
            .execute(&pool)
            .await
            .unwrap();

        assert_eq!(review_entries(&pool).await, ["e2"]);
    }

    #[tokio::test]
    async fn an_entry_carries_one_review() {
        let pool = test_pool().await;
        insert_review(&pool, "r1", "e1").await.unwrap();

        assert!(insert_review(&pool, "r2", "e1").await.is_err());
        assert_eq!(review_entries(&pool).await, ["e1"]);
    }

    #[tokio::test]
    async fn a_review_needs_its_entry() {
        let pool = test_pool().await;

        assert!(insert_review(&pool, "r1", "gone").await.is_err());
    }

    #[tokio::test]
    async fn deleting_the_story_deletes_its_reviews() {
        let pool = test_pool().await;
        insert_review(&pool, "r1", "e1").await.unwrap();

        sqlx::query("DELETE FROM stories WHERE id = 's1'")
            .execute(&pool)
            .await
            .unwrap();

        assert!(review_entries(&pool).await.is_empty());
    }

    #[tokio::test]
    async fn the_old_column_is_gone() {
        let pool = test_pool().await;
        let columns: Vec<String> = sqlx::query("SELECT name FROM pragma_table_info('stories')")
            .fetch_all(&pool)
            .await
            .unwrap()
            .iter()
            .map(|row| row.get("name"))
            .collect();

        assert_eq!(columns, ["id"]);
    }
}
