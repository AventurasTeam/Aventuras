//! Migration 050 renames tables that hold rows, foreign keys and the sync triggers.

#[cfg(test)]
mod tests {
    use crate::test_db::{memory_pool, run_migrations};
    use sqlx::{AssertSqlSafe, SqlitePool};

    const RENAMED: &[(&str, &str)] = &[
        ("entries", "story_lorebook_entries"),
        ("characters", "story_characters"),
        ("locations", "story_locations"),
        ("items", "story_items"),
        ("chapters", "story_chapters"),
        ("branches", "story_branches"),
        ("checkpoints", "story_checkpoints"),
        ("time_anchors", "story_time_anchors"),
        ("style_reviews", "story_style_reviews"),
        ("world_state_changes", "story_world_state_changes"),
        ("world_state_snapshots", "story_world_state_snapshots"),
        ("kept_separate", "story_duplicate_dismissals"),
        ("embedded_images", "story_entry_images"),
        ("background_images", "story_backgrounds"),
        ("character_vault", "vault_characters"),
        ("lorebook_vault", "vault_lorebooks"),
        ("scenario_vault", "vault_scenarios"),
        ("preset_packs", "packs"),
    ];

    async fn exec(pool: &SqlitePool, sql: &'static str) {
        sqlx::raw_sql(sql).execute(pool).await.unwrap();
    }

    async fn number(pool: &SqlitePool, sql: String) -> i64 {
        sqlx::query_scalar(AssertSqlSafe(sql))
            .fetch_one(pool)
            .await
            .unwrap()
    }

    async fn rows(pool: &SqlitePool, table: &str) -> i64 {
        number(pool, format!("SELECT COUNT(*) FROM {table}")).await
    }

    async fn counter(pool: &SqlitePool, sync_id: &str) -> i64 {
        number(
            pool,
            format!(
                "SELECT COALESCE(SUM(counter), 0) FROM sync_vector WHERE sync_id = '{sync_id}'"
            ),
        )
        .await
    }

    /// Migration 049's schema with a row in every table to be renamed, some of them synced.
    async fn filled() -> SqlitePool {
        let pool = memory_pool().await;
        run_migrations(&pool, 0, 49).await;
        exec(
            &pool,
            "INSERT INTO stories (id, title, created_at, updated_at) VALUES ('s', 'S', 0, 0);
             INSERT INTO story_entries (id, story_id, type, content, position, created_at)
               VALUES ('e', 's', 'narration', '', 0, 0);
             INSERT INTO checkpoints
               (id, story_id, name, last_entry_id, entry_count, entries_snapshot,
                characters_snapshot, locations_snapshot, items_snapshot, story_beats_snapshot,
                chapters_snapshot, created_at)
               VALUES ('cp', 's', 'C', 'e', 1, '[]', '[]', '[]', '[]', '[]', '[]', 0);
             INSERT INTO branches (id, story_id, name, fork_entry_id, checkpoint_id, created_at)
               VALUES ('b', 's', 'B', 'e', 'cp', 0);
             INSERT INTO entries (id, story_id, name, type, branch_id, created_at, updated_at)
               VALUES ('l', 's', 'L', 'concept', 'b', 0, 0);
             INSERT INTO characters (id, story_id, name) VALUES ('c', 's', 'C');
             INSERT INTO locations (id, story_id, name) VALUES ('lo', 's', 'L');
             INSERT INTO items (id, story_id, name) VALUES ('i', 's', 'I');
             INSERT INTO chapters
               (id, story_id, number, start_entry_id, end_entry_id, entry_count, summary, created_at)
               VALUES ('ch', 's', 1, 'e', 'e', 1, '', 0);
             INSERT INTO time_anchors (id, story_id, entry_id, asserted_time, created_at)
               VALUES ('a', 's', 'e', '{}', 0);
             INSERT INTO style_reviews
               (id, story_id, entry_id, overall_assessment, reviewed_entry_count, created_at)
               VALUES ('r', 's', 'e', '', 1, 0);
             INSERT INTO world_state_changes (id, story_id, entry_id, seq, kind, created_at)
               VALUES ('w', 's', 'e', 1, 'break', 0);
             INSERT INTO world_state_snapshots
               (id, story_id, entry_id, entry_position, characters_snapshot, locations_snapshot,
                items_snapshot, story_beats_snapshot, created_at)
               VALUES ('ws', 's', 'e', 0, '[]', '[]', '[]', '[]', 0);
             INSERT INTO kept_separate (story_id, pool, pair_key, created_at)
               VALUES ('s', 'item', 'a|b', 0);
             INSERT INTO embedded_images
               (id, story_id, entry_id, source_text, prompt, style_id, model, created_at)
               VALUES ('im', 's', 'e', '', '', '', '', 0);
             INSERT INTO background_images (id, story_id, checkpoint_id, image_data, created_at)
               VALUES ('bg', 's', 'cp', '', 0);
             INSERT INTO character_vault (id, name, created_at, updated_at) VALUES ('vc', 'V', 0, 0);
             INSERT INTO lorebook_vault (id, name, created_at, updated_at) VALUES ('vl', 'V', 0, 0);
             INSERT INTO scenario_vault (id, name, setting_seed, created_at, updated_at)
               VALUES ('vs', 'V', '', 0, 0);
             INSERT INTO preset_packs (id, name, created_at, updated_at) VALUES ('p', 'P', 0, 0);
             INSERT INTO sync_identity VALUES
               ('story', 's', 'ss'), ('character', 'vc', 'sc'), ('pack', 'p', 'sp');",
        )
        .await;
        pool
    }

    /// Runs the renames as the app does, releasing the hold on sync counting after them.
    async fn upgrade(pool: &SqlitePool) {
        run_migrations(pool, 49, 50).await;
        exec(pool, "DELETE FROM sync_suspend").await;
    }

    async fn upgraded() -> SqlitePool {
        let pool = filled().await;
        upgrade(&pool).await;
        pool
    }

    #[tokio::test]
    async fn every_table_keeps_its_rows_under_the_new_name() {
        let pool = filled().await;
        let mut before = Vec::new();
        for (old, _) in RENAMED {
            before.push(rows(&pool, old).await);
        }
        upgrade(&pool).await;

        for ((old, new), before) in RENAMED.iter().zip(before) {
            assert!(before > 0, "{old} needs a row to carry over");
            assert_eq!(rows(&pool, new).await, before, "{new}");
            let left = format!("SELECT COUNT(*) FROM sqlite_master WHERE tbl_name = '{old}'");
            assert_eq!(number(&pool, left).await, 0, "{old}");
        }
    }

    #[tokio::test]
    async fn the_unused_templates_table_is_gone() {
        let pool = upgraded().await;
        let left = "SELECT COUNT(*) FROM sqlite_master WHERE tbl_name = 'templates'";
        assert_eq!(number(&pool, left.to_string()).await, 0);
    }

    #[tokio::test]
    async fn foreign_keys_still_hold() {
        let pool = upgraded().await;
        assert_eq!(rows(&pool, "pragma_foreign_key_check").await, 0);

        let orphan =
            "INSERT INTO story_time_anchors (id, story_id, entry_id, asserted_time, created_at)
                      VALUES ('x', 's', 'missing', '{}', 0)";
        assert!(sqlx::raw_sql(orphan).execute(&pool).await.is_err());
    }

    #[tokio::test]
    async fn deleting_a_story_still_takes_everything_in_it() {
        let pool = upgraded().await;
        exec(&pool, "DELETE FROM stories WHERE id = 's'").await;
        for (_, new) in RENAMED.iter().filter(|(_, new)| new.starts_with("story_")) {
            assert_eq!(rows(&pool, new).await, 0, "{new}");
        }
    }

    #[tokio::test]
    async fn the_sync_triggers_still_count_edits() {
        let pool = upgraded().await;
        // One write per trigger set: a story's table, a vault item, a pack.
        for (sync_id, edit) in [
            ("ss", "UPDATE story_characters SET name = 'D'"),
            ("ss", "UPDATE story_lorebook_entries SET name = 'D'"),
            (
                "ss",
                "INSERT INTO story_items (id, story_id, name) VALUES ('i2', 's', 'J')",
            ),
            ("ss", "DELETE FROM story_locations"),
            ("sc", "UPDATE vault_characters SET name = 'D'"),
            ("sp", "UPDATE packs SET description = 'D' WHERE id = 'p'"),
        ] {
            let before = counter(&pool, sync_id).await;
            exec(&pool, edit).await;
            assert_eq!(counter(&pool, sync_id).await, before + 1, "{edit}");
        }
    }

    #[tokio::test]
    async fn deleting_a_vault_item_still_clears_its_sync_rows() {
        let pool = upgraded().await;
        exec(&pool, "DELETE FROM vault_characters").await;
        let left = "SELECT COUNT(*) FROM sync_identity WHERE sync_id = 'sc'";
        assert_eq!(number(&pool, left.to_string()).await, 0);
    }

    #[tokio::test]
    async fn deleting_a_marked_row_still_removes_its_mark() {
        let pool = upgraded().await;
        exec(
            &pool,
            "INSERT INTO story_world_state_changes
               (id, story_id, entry_id, seq, kind, entity_type, entity_id, created_at) VALUES
               ('mark:snapshot:ws', 's', 'e', 2, 'mark', 'snapshot', 'ws', 0),
               ('mark:checkpoint:cp', 's', 'e', 3, 'mark', 'checkpoint', 'cp', 0),
               ('mark:chapter:ch', 's', 'e', 4, 'mark', 'chapter', 'ch', 0);
             DELETE FROM story_world_state_snapshots;
             DELETE FROM story_chapters;
             DELETE FROM story_checkpoints;",
        )
        .await;
        let marks = "SELECT COUNT(*) FROM story_world_state_changes WHERE kind = 'mark'";
        assert_eq!(number(&pool, marks.to_string()).await, 0);
    }
}
