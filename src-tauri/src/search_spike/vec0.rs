//! The vec0 comparison: R0's vec0 semantics, and Options B1, B2 and B3 against Option A's exact
//! results on the same fixtures and query vectors.

use sqlx::Row;
use sqlx::sqlite::{Sqlite, SqliteArguments, SqliteRow};

use super::*;

#[derive(Clone, Debug)]
pub(crate) enum Arg {
    Null,
    Int(i64),
    Text(String),
    Blob(Vec<u8>),
}

/// Not cached: a statement prepared before `ANALYZE` or a `DROP TABLE` would keep its old plan.
pub(crate) fn query(
    sql: &str,
    args: &[Arg],
) -> sqlx::query::Query<'static, Sqlite, SqliteArguments> {
    let mut q = sqlx::query(AssertSqlSafe(sql.to_owned())).persistent(false);
    for a in args {
        q = match a {
            Arg::Null => q.bind(None::<i64>),
            Arg::Int(v) => q.bind(*v),
            Arg::Text(v) => q.bind(v.clone()),
            Arg::Blob(v) => q.bind(v.clone()),
        };
    }
    q
}

pub(crate) async fn rows(
    pool: &SqlitePool,
    sql: &str,
    args: &[Arg],
) -> Result<Vec<SqliteRow>, String> {
    query(sql, args).fetch_all(pool).await.map_err(err)
}

pub(crate) async fn exec(pool: &SqlitePool, sql: &str, args: &[Arg]) -> Result<(), String> {
    query(sql, args)
        .execute(pool)
        .await
        .map(|_| ())
        .map_err(err)
}

pub(crate) async fn count(pool: &SqlitePool, sql: &str, args: &[Arg]) -> Result<i64, String> {
    query(sql, args)
        .fetch_one(pool)
        .await
        .map(|r| r.get(0))
        .map_err(err)
}

pub(crate) async fn plan(pool: &SqlitePool, sql: &str, args: &[Arg]) -> Result<String, String> {
    Ok(rows(pool, &format!("EXPLAIN QUERY PLAN {sql}"), args)
        .await?
        .iter()
        .map(|r| r.get::<String, _>(3))
        .collect::<Vec<_>>()
        .join(" | "))
}

/// A vec0 table named `table` with `columns` before a cosine `embedding` column.
pub(crate) fn vec0_ddl(table: &str, columns: &str, dims: usize, chunk_size: usize) -> String {
    let columns = if columns.is_empty() {
        String::new()
    } else {
        format!("{columns}, ")
    };
    format!(
        "CREATE VIRTUAL TABLE {table} USING vec0({columns}embedding float[{dims}] distance_metric=cosine, chunk_size={chunk_size})"
    )
}

#[cfg(test)]
mod tests {
    use super::super::r4::cosine;
    use super::*;
    use crate::test_db::memory_pool;

    fn stderr_log() -> Log {
        Log {
            app: None,
            file: None,
        }
    }

    fn ids(rows: &[SqliteRow]) -> Vec<i64> {
        rows.iter().map(|r| r.get(0)).collect()
    }

    async fn insert(pool: &SqlitePool, sql: &str, args: &[Arg]) {
        exec(pool, sql, args).await.unwrap();
    }

    // R0: a NULL partition key can't be selected with `=`, and a NULL-keyed row never shares a
    // chunk, because the insert's latest-chunk lookup is `partitionNN = ?` too. `''` works.
    #[tokio::test]
    async fn r0_partition_key_null_and_sentinel() {
        register();
        let mut log = stderr_log();
        let pool = memory_pool().await;
        exec(&pool, &vec0_ddl("t", "story text partition key", 4, 8), &[])
            .await
            .unwrap();
        // The NULL rows point away from the query vector, the others toward it.
        let groups: [(Option<&str>, [f32; 4]); 3] = [
            (None, [0.0, 0.0, 1.0, 0.0]),
            (Some(""), [1.0, 0.0, 0.0, 0.0]),
            (Some("s"), [1.0, 0.1, 0.0, 0.0]),
        ];
        let mut rowid = 0;
        for (story, v) in groups {
            for i in 0..10 {
                rowid += 1;
                let mut v = v;
                v[3] = i as f32 * 0.01;
                let story = story.map_or(Arg::Null, |s| Arg::Text(s.into()));
                insert(
                    &pool,
                    "INSERT INTO t (rowid, story, embedding) VALUES (?, ?, ?)",
                    &[Arg::Int(rowid), story, Arg::Blob(f32_blob(&v))],
                )
                .await;
            }
        }
        let chunks = |pred: &'static str| {
            let pool = pool.clone();
            async move {
                count(
                    &pool,
                    &format!("SELECT count(*) FROM t_chunks WHERE {pred}"),
                    &[],
                )
                .await
                .unwrap()
            }
        };
        let (null_chunks, empty_chunks) = (
            chunks("partition00 IS NULL").await,
            chunks("partition00 = ''").await,
        );
        log.line(format!(
            "R0 partition NULL: 10 rows took {null_chunks} chunks of 8; '' took {empty_chunks}"
        ));
        assert_eq!(
            null_chunks, 10,
            "each NULL-keyed row allocates its own chunk"
        );
        assert_eq!(empty_chunks, 2);

        let q = Arg::Blob(f32_blob(&[1.0, 0.0, 0.0, 0.0]));
        let knn = |pred: &'static str, k: i64, story: Arg| {
            let (pool, q) = (pool.clone(), q.clone());
            async move {
                let sql = format!(
                    "SELECT rowid FROM t WHERE embedding MATCH ?1 AND k = ?2 AND story {pred} ORDER BY distance"
                );
                rows(&pool, &sql, &[q, Arg::Int(k), story])
                    .await
                    .map(|r| ids(&r))
            }
        };
        let eq_null = knn("= ?3", 20, Arg::Null).await.unwrap();
        let eq_empty = knn("= ?3", 20, Arg::Text(String::new())).await.unwrap();
        let eq_s = knn("= ?3", 20, Arg::Text("s".into())).await.unwrap();
        // `IS` isn't an operator vec0 takes, so SQLite filters the unpartitioned top k afterwards.
        let is_null = knn("IS ?3", 5, Arg::Null).await;
        log.line(format!(
            "R0 partition KNN k=20: story = NULL -> {} rows, = '' -> {} rows, = 's' -> {} rows; \
             k=5 story IS NULL -> {is_null:?}",
            eq_null.len(),
            eq_empty.len(),
            eq_s.len()
        ));
        assert!(eq_null.is_empty());
        assert_eq!(eq_empty.len(), 10);
        assert!(eq_empty.iter().all(|id| (11..=20).contains(id)));
        assert_eq!(eq_s.len(), 10);
        assert!(eq_s.iter().all(|id| (21..=30).contains(id)));
        assert!(
            is_null.as_ref().is_ok_and(|r| r.len() < 5) || is_null.is_err(),
            "IS NULL returned a full k: {is_null:?}"
        );
    }

    // R0: metadata columns reject NULL on insert, whatever the type.
    #[tokio::test]
    async fn r0_metadata_null_errors() {
        register();
        let mut log = stderr_log();
        let pool = memory_pool().await;
        exec(
            &pool,
            &vec0_ddl(
                "t",
                "story text partition key, branch text, position integer",
                4,
                8,
            ),
            &[],
        )
        .await
        .unwrap();
        let v = Arg::Blob(f32_blob(&[1.0, 0.0, 0.0, 0.0]));
        let sql =
            "INSERT INTO t (rowid, story, branch, position, embedding) VALUES (?, 's', ?, ?, ?)";
        let null_text = exec(
            &pool,
            sql,
            &[Arg::Int(1), Arg::Null, Arg::Int(1), v.clone()],
        )
        .await;
        let null_int = exec(
            &pool,
            sql,
            &[Arg::Int(2), Arg::Text(String::new()), Arg::Null, v.clone()],
        )
        .await;
        let ok = exec(
            &pool,
            sql,
            &[Arg::Int(3), Arg::Text(String::new()), Arg::Int(1), v],
        )
        .await;
        log.line(format!(
            "R0 metadata NULL: text -> {null_text:?}; integer -> {null_int:?}; '' and 1 -> {ok:?}"
        ));
        assert!(null_text.is_err_and(|e| e.contains("Expected text")));
        assert!(null_int.is_err_and(|e| e.contains("Expected integer")));
        ok.unwrap();
    }

    // R0: every partition allocates whole chunks, `chunk_size × dims × 4` bytes of vectors each.
    #[tokio::test]
    async fn r0_chunk_size_file_size() {
        register();
        let mut log = stderr_log();
        let dir = super::super::tests::scratch_dir().join("aventura-spike-r0");
        std::fs::create_dir_all(&dir).unwrap();
        const DIMS: usize = 256;
        const PARTITIONS: i64 = 50;
        const ROWS: i64 = 10;
        let mut live = Vec::new();
        for chunk_size in [1024, 64] {
            let path = dir.join(format!("r0-chunk-{chunk_size}.db"));
            let pool = fresh_pool(&path).await.unwrap();
            let before = super::super::r5::disk(&pool, &path).await.unwrap();
            exec(
                &pool,
                &vec0_ddl("t", "story text partition key", DIMS, chunk_size),
                &[],
            )
            .await
            .unwrap();
            let mut rng = Rng(5);
            let mut tx = pool.begin().await.unwrap();
            for p in 0..PARTITIONS {
                for r in 0..ROWS {
                    sqlx::query("INSERT INTO t (rowid, story, embedding) VALUES (?, ?, ?)")
                        .bind(p * ROWS + r + 1)
                        .bind(format!("story-{p}"))
                        .bind(f32_blob(&rng.normal_vec(DIMS)))
                        .execute(&mut *tx)
                        .await
                        .unwrap();
                }
            }
            tx.commit().await.unwrap();
            let after = super::super::r5::disk(&pool, &path).await.unwrap();
            let chunks = count(&pool, "SELECT count(*) FROM t_chunks", &[])
                .await
                .unwrap();
            let vectors = PARTITIONS as usize * chunk_size * DIMS * 4;
            let added = after.live - before.live;
            log.line(format!(
                "R0 chunk_size={chunk_size:4} dims={DIMS} partitions={PARTITIONS} rows={} chunks={chunks} \
                 file=+{:.1}MB live=+{:.1}MB (vector chunks {:.1}MB); one partition's chunk at 1024 dims \
                 {:.2}MB, at 3072 {:.2}MB",
                PARTITIONS * ROWS,
                (after.file - before.file) as f64 / 1e6,
                added as f64 / 1e6,
                vectors as f64 / 1e6,
                (chunk_size * 1024 * 4) as f64 / 1e6,
                (chunk_size * 3072 * 4) as f64 / 1e6,
            ));
            assert_eq!(chunks, PARTITIONS);
            assert!(added as usize >= vectors);
            live.push(added);
            pool.close().await;
            remove_db(&path);
        }
        assert!(live[0] > 8 * live[1], "{live:?}");
    }

    // R0: `rowid IN (…)` reaches the KNN as a list, from a literal, a subquery or `json_each`.
    // Unconsumed, SQLite would filter the unrestricted top k afterwards and return fewer rows.
    #[tokio::test]
    async fn r0_rowid_in_subquery() {
        register();
        let mut log = stderr_log();
        let pool = memory_pool().await;
        const DIMS: usize = 8;
        const K: usize = 5;
        exec(
            &pool,
            &vec0_ddl("t", "story text partition key", DIMS, 8),
            &[],
        )
        .await
        .unwrap();
        exec(&pool, "CREATE TABLE allow (id INTEGER PRIMARY KEY)", &[])
            .await
            .unwrap();
        let mut rng = Rng(3);
        let mut vectors = Vec::new();
        for id in 1..=40i64 {
            let v = rng.normal_vec(DIMS);
            insert(
                &pool,
                "INSERT INTO t (rowid, story, embedding) VALUES (?, 's', ?)",
                &[Arg::Int(id), Arg::Blob(f32_blob(&v))],
            )
            .await;
            if id % 3 == 0 {
                insert(&pool, "INSERT INTO allow (id) VALUES (?)", &[Arg::Int(id)]).await;
                vectors.push((id, v));
            }
        }
        let q = rng.normal_vec(DIMS);
        let mut oracle: Vec<(f32, i64)> =
            vectors.iter().map(|(id, v)| (cosine(&q, v), *id)).collect();
        oracle.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let expected: Vec<i64> = oracle.iter().take(K).map(|x| x.1).collect();
        let allowed: Vec<i64> = vectors.iter().map(|x| x.0).collect();
        let literal = allowed
            .iter()
            .map(i64::to_string)
            .collect::<Vec<_>>()
            .join(", ");
        let json = serde_json::to_string(&allowed).unwrap();
        for (form, list) in [
            ("literal", literal.as_str()),
            ("subquery", "SELECT id FROM allow"),
            ("json_each", "SELECT value FROM json_each(?3)"),
        ] {
            let sql = format!(
                "SELECT rowid FROM t WHERE embedding MATCH ?1 AND k = ?2 AND story = 's'
                 AND rowid IN ({list}) ORDER BY distance"
            );
            let args = [
                Arg::Blob(f32_blob(&q)),
                Arg::Int(K as i64),
                Arg::Text(json.clone()),
            ];
            let plan = plan(&pool, &sql, &args).await.unwrap();
            let got = rows(&pool, &sql, &args).await.map(|r| ids(&r));
            log.line(format!(
                "R0 rowid IN ({form}) k={K}: {got:?}, expected {expected:?}; plan: {plan}"
            ));
            assert_eq!(got.unwrap(), expected, "{form}");
            // `[` in vec0's idxStr marks the rowid-IN list as consumed by the KNN.
            assert!(plan.contains('['), "{form}: {plan}");
        }
    }
}
