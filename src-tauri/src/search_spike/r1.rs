//! R1, Option A's semantic arm: the exact branched scan over `search_vectors`, on S1 and S2.

use sqlx::Row;

use super::fixture::{self, Schema, Size, Stats};
use super::*;

/// For each width, builds the fixture on S1 and S2 and times the top-50 scan. A leak, a wrong
/// visible count or an S1/S2 mismatch is logged and fails the run after every width has run.
pub(crate) async fn r1_semantic(
    log: &mut Log,
    dir: &Path,
    size: &Size,
    dims_list: &[usize],
) -> Result<(), String> {
    let mut failures = 0;
    for &dims in dims_list {
        let mut reference: Option<Vec<i64>> = None;
        for schema in [Schema::S1, Schema::S2] {
            let name = schema.name();
            let path = dir.join(format!("r1-{dims}-{name}.db"));
            let res = r1_scan(log, &path, schema, size, dims).await;
            remove_db(&path);
            match res {
                Ok(ids) => match &reference {
                    None => reference = Some(ids),
                    Some(r) if *r != ids => {
                        failures += 1;
                        log.line(format!(
                            "R1 dims={dims:4} {name} MISMATCH: top 50 differs from S1"
                        ));
                    }
                    Some(_) => {}
                },
                Err(e) => {
                    failures += 1;
                    log.line(format!("R1 dims={dims:4} {name} ERROR {e}"));
                }
            }
        }
    }
    match failures {
        0 => Ok(()),
        n => Err(format!("{n} R1 runs failed")),
    }
}

async fn r1_scan(
    log: &mut Log,
    path: &Path,
    schema: Schema,
    size: &Size,
    dims: usize,
) -> Result<Vec<i64>, String> {
    let name = schema.name();
    let t = Instant::now();
    let fx = fixture::build(path, schema, size, Some(dims)).await?;
    let build = t.elapsed();
    let pool = &fx.pool;
    let story = &fx.story;
    sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(pool)
        .await
        .map_err(err)?;
    let db_mb = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0) as f64 / 1e6;
    story
        .assert_visible(pool, schema, Some(fixture::SPACE))
        .await?;
    if *size == Size::FULL && story.visible_chunks != 10_000 {
        return Err(format!(
            "{} visible chunks at full size, expected 10000",
            story.visible_chunks
        ));
    }

    let q = f32_blob(&Rng(0xD1B5_4A32_D192_ED03 ^ dims as u64).normal_vec(dims));
    let sql = format!(
        "SELECT c.id, vec_distance_cosine(v.embedding, ?1) AS d
         FROM {}
         JOIN search_vectors v ON v.key_id = c.key_id AND v.space_id = ?2
         WHERE se.story_id = ?3 AND {}
         ORDER BY d LIMIT 50",
        schema.chunk_join(),
        story.predicate(4)
    );
    let query = |sql: String| {
        story.bind(
            sqlx::query(AssertSqlSafe(sql))
                .bind(q.clone())
                .bind(fixture::SPACE)
                .bind(story.id.clone()),
        )
    };
    let fetch = || async {
        let rows = query(sql.clone()).fetch_all(pool).await.map_err(err)?;
        Ok::<Vec<i64>, String>(rows.iter().map(|r| r.get(0)).collect())
    };
    let mut reference: Option<Vec<i64>> = None;
    for stats in Stats::BOTH {
        let setup = match stats {
            Stats::None => format!(
                "chunks={} visible={} build={build:.1?} db={db_mb:.0}MB",
                story.visible_chunks + story.hidden_chunks,
                story.visible_chunks,
            ),
            Stats::Analyze => format!("analyze={:.1?}", fixture::analyze(pool).await?),
        };
        let plan = fixture::plan(pool, query(format!("EXPLAIN QUERY PLAN {sql}"))).await?;
        let ids = fetch().await?;
        if ids.len() != story.visible_chunks.min(50) {
            return Err(format!("expected 50 rows, got {}", ids.len()));
        }
        story.check_ids(&ids)?;
        if reference.as_ref().is_some_and(|r| *r != ids) {
            return Err(format!("{} changed the top 50", stats.name()));
        }
        let (first, med, max, _) = time_runs(|| async {
            let ids = fetch().await?;
            story.check_ids(&ids)?;
            Ok(ids.len())
        })
        .await?;
        log.line(format!(
            "R1 dims={dims:4} {name} {} {setup} first={first:.1?} median={med:.1?} max={max:.1?}",
            stats.name()
        ));
        log.line(format!("   plan: {plan}"));
        reference.get_or_insert(ids);
    }
    fx.pool.close().await;
    reference.ok_or_else(|| "no runs".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> std::path::PathBuf {
        let dir = super::super::tests::scratch_dir().join(name);
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[tokio::test]
    async fn r1_semantic_small() {
        register();
        let dir = dir("aventura-spike-r1-small");
        let mut log = Log {
            app: None,
            file: None,
        };
        r1_semantic(&mut log, &dir, &Size::SMALL, &[8])
            .await
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    // R1 on desktop, through the bench's own code. `cargo test --release search_spike::r1 -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn r1_semantic_full() {
        register();
        let dir = dir("aventura-spike-r1");
        let mut log = Log {
            app: None,
            file: None,
        };
        r1_semantic(&mut log, &dir, &Size::FULL, &[256, 1024, 3072])
            .await
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
