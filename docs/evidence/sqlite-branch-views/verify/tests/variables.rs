//! How many variables one statement takes, and the one-variable alternative for id lists.

mod common;

use std::time::Instant;

use sqlx::{AssertSqlSafe, SqlitePool};

const IDS: usize = 200_000;

fn id(i: usize) -> String {
    format!("00000000-0000-4000-8000-{i:012}")
}

async fn with_variables(pool: &SqlitePool, n: usize) -> Result<i64, sqlx::Error> {
    let marks = vec!["?"; n].join(",");
    let sql = format!("SELECT count(*) FROM t WHERE id IN ({marks})");
    let mut q = sqlx::query_scalar(AssertSqlSafe(sql));
    for i in 0..n {
        q = q.bind(id(i));
    }
    q.fetch_one(pool).await
}

#[tokio::test]
async fn variable_limit_and_json_list() {
    let pool = common::migrated().await;
    let version: String = sqlx::query_scalar("SELECT sqlite_version()")
        .fetch_one(&pool)
        .await
        .unwrap();
    println!("SQLite {version}");
    sqlx::raw_sql(AssertSqlSafe(format!(
        "CREATE TABLE t (id TEXT PRIMARY KEY);
         WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < {IDS} - 1)
         INSERT INTO t SELECT printf('00000000-0000-4000-8000-%012d', i) FROM n;"
    )))
    .execute(&pool)
    .await
    .unwrap();

    assert_eq!(with_variables(&pool, 32_766).await.unwrap(), 32_766);
    let e = with_variables(&pool, 32_767).await.unwrap_err().to_string();
    assert!(e.contains("too many SQL variables"), "{e}");

    for n in [3_000, 32_767, 100_000, IDS] {
        let ids: Vec<String> = (0..n).map(|i| format!("\"{}\"", id(i))).collect();
        let json = format!("[{}]", ids.join(","));
        let mut ms = Vec::new();
        for _ in 0..5 {
            let t = Instant::now();
            let got: i64 = sqlx::query_scalar(
                "SELECT count(*) FROM t WHERE id IN (SELECT value FROM json_each(?))",
            )
            .bind(json.clone())
            .fetch_one(&pool)
            .await
            .unwrap();
            ms.push(t.elapsed().as_secs_f64() * 1e3);
            assert_eq!(got as usize, n);
        }
        ms.sort_by(f64::total_cmp);
        println!(
            "{n} ids as one JSON variable, {} KB: {:.1} ms",
            json.len() / 1000,
            ms[2]
        );
    }
}
