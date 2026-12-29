//! Rules for every index in the schema, and a check that migration 051 recreated the triggers intact.

#[cfg(test)]
mod tests {
    use crate::test_db::{memory_pool, run_migrations};
    use sqlx::SqlitePool;

    /// Left with their old names, because rebuilding them is slow.
    const OLD_NAMES: [&str; 2] = ["idx_embedded_images_in_progress", "idx_checkpoints_created"];

    struct Index {
        table: String,
        name: String,
        unique: bool,
        filter: Option<String>,
        /// Made by a PRIMARY KEY or UNIQUE constraint, so it has no name of its own.
        automatic: bool,
        columns: Vec<String>,
    }

    async fn migrated(through: i64) -> SqlitePool {
        let pool = memory_pool().await;
        run_migrations(&pool, 0, through).await;
        pool
    }

    async fn indexes(pool: &SqlitePool) -> Vec<Index> {
        let rows: Vec<(String, String, bool, String, String, Option<String>)> = sqlx::query_as(
            "SELECT t.name, i.name, i.\"unique\", i.origin,
               (SELECT group_concat(c.name) FROM pragma_index_info(i.name) c),
               (SELECT m.sql FROM sqlite_master m WHERE m.name = i.name AND i.partial)
             FROM sqlite_master t JOIN pragma_index_list(t.name) i
             WHERE t.type = 'table' AND t.name NOT LIKE 'sqlite_%' AND t.name NOT LIKE '_sqlx_%'",
        )
        .fetch_all(pool)
        .await
        .unwrap();
        rows.into_iter()
            .map(|(table, name, unique, origin, columns, filtered)| Index {
                table,
                name,
                unique,
                automatic: origin != "c",
                columns: columns.split(',').map(String::from).collect(),
                filter: filtered.and_then(|sql| Some(sql.split_once("WHERE ")?.1.to_string())),
            })
            .collect()
    }

    #[tokio::test]
    async fn each_name_says_what_kind_of_index_it_is_and_its_table() {
        let pool = migrated(i64::MAX).await;
        for index in indexes(&pool).await {
            if index.automatic || OLD_NAMES.contains(&index.name.as_str()) {
                continue;
            }
            let filter = if index.filter.is_some() { "f" } else { "" };
            let kind = if index.unique { "ux" } else { "ix" };
            let start = format!("{filter}{kind}_{}_", index.table);
            assert!(
                index.name.starts_with(&start),
                "{} should start with {start}",
                index.name
            );
        }
    }

    /// Without one, deleting a row reads the whole of every table that points at it.
    #[tokio::test]
    async fn every_foreign_key_has_an_index() {
        let pool = migrated(i64::MAX).await;
        let indexes = indexes(&pool).await;
        let keys: Vec<(String, String)> = sqlx::query_as(
            "SELECT t.name, k.\"from\" FROM sqlite_master t JOIN pragma_foreign_key_list(t.name) k
             WHERE t.type = 'table'",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        assert!(!keys.is_empty());
        for (table, column) in keys {
            let not_null = format!("{column} IS NOT NULL");
            let covered = indexes.iter().any(|i| {
                i.table == table
                    && i.columns[0] == column
                    && i.filter.as_ref().is_none_or(|f| *f == not_null)
            });
            assert!(covered, "no index on {table} starts with {column}");
        }
    }

    #[tokio::test]
    async fn no_index_is_only_the_start_of_another() {
        let pool = migrated(i64::MAX).await;
        let indexes = indexes(&pool).await;
        for index in indexes.iter().filter(|i| !i.unique && i.filter.is_none()) {
            let longer = indexes.iter().find(|other| {
                other.table == index.table
                    && other.name != index.name
                    && other.filter.is_none()
                    && other.columns.starts_with(&index.columns)
            });
            if let Some(longer) = longer {
                panic!("{} covers {}", longer.name, index.name);
            }
        }
    }

    #[tokio::test]
    async fn migration_051_changes_only_the_names_of_triggers() {
        /// Each trigger's SQL without its name or quotes, which a table rename adds.
        async fn triggers(pool: &SqlitePool) -> Vec<String> {
            let rows: Vec<(String, String)> =
                sqlx::query_as("SELECT name, sql FROM sqlite_master WHERE type = 'trigger'")
                    .fetch_all(pool)
                    .await
                    .unwrap();
            let mut sql: Vec<_> = rows
                .into_iter()
                .map(|(name, sql)| sql.replacen(&name, "", 1).replace('"', ""))
                .collect();
            sql.sort();
            sql
        }
        let pool = migrated(50).await;
        let before = triggers(&pool).await;
        run_migrations(&pool, 50, 51).await;
        assert_eq!(before, triggers(&pool).await);

        let misnamed: Vec<String> = sqlx::query_scalar(
            "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name NOT LIKE 'wsc_mark_%'
               AND name NOT LIKE 'sync_edit_' || tbl_name || '%'
               AND name NOT LIKE 'sync_delete_' || tbl_name || '%'",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(misnamed, Vec::<String>::new());
    }
}
