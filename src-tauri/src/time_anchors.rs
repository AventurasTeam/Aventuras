//! Schema guarantees for `story_time_anchors`.
//!
//! No Rust code reads or writes this table -- the application does it through the SQL
//! plugin. What lives here are the two guarantees the migration makes and the TypeScript
//! side relies on without being able to test: that an anchor cannot outlive its entry, and
//! that an entry cannot carry two.

#[cfg(test)]
mod tests {
    use crate::test_db::{memory_pool, run_migrations};
    use sqlx::{Row, SqlitePool};

    /// The current schema, holding a story with two entries.
    async fn test_pool() -> SqlitePool {
        let pool = memory_pool().await;
        run_migrations(&pool, 0, i64::MAX).await;
        sqlx::raw_sql(
            "INSERT INTO stories (id, title, created_at, updated_at) VALUES ('s1', 'S', 0, 0);
             INSERT INTO story_entries (id, story_id, type, content, position, created_at) VALUES
               ('e1', 's1', 'narration', '', 0, 0),
               ('e2', 's1', 'narration', '', 1, 0);",
        )
        .execute(&pool)
        .await
        .unwrap();
        pool
    }

    async fn insert_anchor(pool: &SqlitePool, id: &str, entry: &str, minutes: i64) {
        sqlx::query(
            "INSERT INTO story_time_anchors (id, story_id, entry_id, asserted_time, note, created_at)
             VALUES (?, 's1', ?, ?, NULL, 1)
             ON CONFLICT(entry_id) DO UPDATE SET asserted_time = excluded.asserted_time",
        )
        .bind(id)
        .bind(entry)
        .bind(format!(
            "{{\"years\":0,\"days\":0,\"hours\":0,\"minutes\":{minutes}}}"
        ))
        .execute(pool)
        .await
        .unwrap();
    }

    async fn anchor_count(pool: &SqlitePool) -> i64 {
        sqlx::query("SELECT COUNT(*) as c FROM story_time_anchors")
            .fetch_one(pool)
            .await
            .unwrap()
            .get::<i64, _>("c")
    }

    #[tokio::test]
    async fn deleting_an_entry_takes_its_anchor_with_it() {
        let pool = test_pool().await;
        insert_anchor(&pool, "a1", "e1", 30).await;
        insert_anchor(&pool, "a2", "e2", 45).await;

        sqlx::query("DELETE FROM story_entries WHERE id = 'e1'")
            .execute(&pool)
            .await
            .unwrap();

        assert_eq!(anchor_count(&pool).await, 1, "e1's anchor should be gone");
        let remaining: String = sqlx::query("SELECT entry_id FROM story_time_anchors")
            .fetch_one(&pool)
            .await
            .unwrap()
            .get("entry_id");
        assert_eq!(remaining, "e2", "e2's anchor should be untouched");
    }

    #[tokio::test]
    async fn re_anchoring_replaces_rather_than_accumulates() {
        let pool = test_pool().await;
        insert_anchor(&pool, "a1", "e1", 30).await;
        insert_anchor(&pool, "a2", "e1", 90).await;

        assert_eq!(anchor_count(&pool).await, 1, "one anchor per entry");
        let asserted: String = sqlx::query("SELECT asserted_time FROM story_time_anchors")
            .fetch_one(&pool)
            .await
            .unwrap()
            .get("asserted_time");
        assert!(
            asserted.contains("\"minutes\":90"),
            "the newer assertion should win, got {asserted}"
        );
    }
}
