//! R2, Option A's arm: the exact top `n` entries over `search_vectors`, each ranked by its best
//! chunk, on S1 and S2.

use std::collections::HashSet;

use sqlx::Row;

use super::fixture::{self, Schema, Size, Stats};
use super::*;

const N: usize = 20;

/// An entry and its best chunk.
type Hit = (String, i64);

/// For each width, builds the fixture on S1 and S2 and times the grouped top-`N` scan. A wrong
/// result or an S1/S2 mismatch is logged and fails the run after every width has run.
pub(crate) async fn r2(
    log: &mut Log,
    dir: &Path,
    size: &Size,
    dims_list: &[usize],
) -> Result<(), String> {
    let mut failures = 0;
    for &dims in dims_list {
        let mut reference: Option<Vec<Hit>> = None;
        for schema in [Schema::S1, Schema::S2] {
            let name = schema.name();
            let path = dir.join(format!("r2-{dims}-{name}.db"));
            let res = r2_top_entries(log, &path, schema, size, dims).await;
            remove_db(&path);
            match res {
                Ok(hits) => match &reference {
                    None => reference = Some(hits),
                    Some(r) if *r != hits => {
                        failures += 1;
                        log.line(format!(
                            "R2 dims={dims:4} {name} MISMATCH: top {N} differs from S1"
                        ));
                    }
                    Some(_) => {}
                },
                Err(e) => {
                    failures += 1;
                    log.line(format!("R2 dims={dims:4} {name} ERROR {e}"));
                }
            }
        }
    }
    match failures {
        0 => Ok(()),
        n => Err(format!("{n} R2 runs failed")),
    }
}

async fn r2_top_entries(
    log: &mut Log,
    path: &Path,
    schema: Schema,
    size: &Size,
    dims: usize,
) -> Result<Vec<Hit>, String> {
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

    let q = f32_blob(&Rng(0x2545_F491_4F6C_DD1D ^ dims as u64).normal_vec(dims));
    // A bare column beside a lone min() comes from the row holding the minimum: the best chunk.
    let grouped = |scope: &str, pinned: bool| {
        format!(
            "SELECT se.id, c.id, min(vec_distance_cosine(v.embedding, ?1)) AS d
             FROM {}
             {} search_vectors v ON v.key_id = c.key_id AND v.space_id = ?2
             WHERE {scope}
             GROUP BY se.id ORDER BY d, se.id LIMIT {N}",
            schema.chunk_join_for(pinned, 3, 4, story.segments.len()),
            fixture::vec_join(pinned)
        )
    };
    let scope = format!("se.story_id = ?3 AND {}", story.predicate(4));
    // The grouped form's sorter carries each row's embedding to the aggregate; this one sorts
    // only (entry, chunk, distance).
    let distances_first = format!(
        "WITH dist AS MATERIALIZED (
             SELECT se.id AS e, c.id AS c, vec_distance_cosine(v.embedding, ?1) AS dd
             FROM {}
             JOIN search_vectors v ON v.key_id = c.key_id AND v.space_id = ?2
             WHERE {scope})
         SELECT e, c, min(dd) AS dd FROM dist GROUP BY e ORDER BY dd, e LIMIT {N}",
        schema.chunk_join()
    );
    let hits = |rows: Vec<sqlx::sqlite::SqliteRow>| -> Vec<Hit> {
        rows.iter().map(|r| (r.get(0), r.get(1))).collect()
    };
    // The visible chunks are one id range, so this needs no visibility predicate.
    let expected = hits(
        sqlx::query(AssertSqlSafe(grouped("c.id BETWEEN ?3 AND ?4", false)))
            .bind(q.clone())
            .bind(fixture::SPACE)
            .bind(*story.visible_ids.start())
            .bind(*story.visible_ids.end())
            .fetch_all(pool)
            .await
            .map_err(err)?,
    );
    let visible: HashSet<&str> = story.visible_entries.iter().map(String::as_str).collect();
    let check = |got: &[Hit]| -> Result<(), String> {
        if got.len() != N.min(visible.len()) {
            return Err(format!("expected {N} entries, got {}", got.len()));
        }
        let distinct: HashSet<&str> = got.iter().map(|(e, _)| e.as_str()).collect();
        if distinct.len() != got.len() {
            return Err("an entry appears twice".into());
        }
        if let Some((e, _)) = got.iter().find(|(e, _)| !visible.contains(e.as_str())) {
            return Err(format!("entry {e} is not visible: the predicate leaks"));
        }
        story.check_ids(&got.iter().map(|(_, c)| *c).collect::<Vec<_>>())
    };
    check(&expected)?;

    let query = |sql: String| {
        story.bind(
            sqlx::query(AssertSqlSafe(sql))
                .bind(q.clone())
                .bind(fixture::SPACE)
                .bind(story.id.clone()),
        )
    };
    let runs = [
        (Stats::None, false, false),
        (Stats::None, true, false),
        (Stats::None, false, true),
        (Stats::Analyze, false, false),
    ];
    for (stats, pinned, first) in runs {
        let sql = if first {
            distances_first.clone()
        } else {
            grouped(&scope, pinned)
        };
        let fetch = || async {
            Ok::<_, String>(hits(query(sql.clone()).fetch_all(pool).await.map_err(err)?))
        };
        let run = if first {
            "stats=none distances-first"
        } else {
            fixture::run_name(stats, pinned)
        };
        let setup = match stats {
            Stats::None if pinned || first => String::new(),
            Stats::None => format!(
                "entries={} chunks={} visible={} build={build:.1?} db={db_mb:.0}MB",
                story.visible_entries.len(),
                story.visible_chunks + story.hidden_chunks,
                story.visible_chunks,
            ),
            Stats::Analyze => format!("analyze={:.1?}", fixture::analyze(pool).await?),
        };
        let plan = fixture::plan(pool, query(format!("EXPLAIN QUERY PLAN {sql}"))).await?;
        let got = fetch().await?;
        check(&got)?;
        if got != expected {
            return Err(format!(
                "{run}: top {N} differs from the visible-range oracle"
            ));
        }
        let (first, med, max, _) = time_runs(|| async {
            let got = fetch().await?;
            check(&got)?;
            Ok(got.len())
        })
        .await?;
        log.line(format!(
            "R2 dims={dims:4} {name} {run} n={N} {setup} first={first:.1?} median={med:.1?} max={max:.1?}"
        ));
        log.line(format!("   plan: {plan}"));
    }
    fx.pool.close().await;
    Ok(expected)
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
    async fn r2_top_entries_small() {
        register();
        let dir = dir("aventura-spike-r2-small");
        let mut log = Log {
            app: None,
            file: None,
        };
        r2(&mut log, &dir, &Size::SMALL, &[8]).await.unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    // R2 on desktop. `cargo test --release search_spike::r2 -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn r2_top_entries_full() {
        register();
        let dir = dir("aventura-spike-r2");
        let mut log = Log {
            app: None,
            file: None,
        };
        r2(&mut log, &dir, &Size::FULL, &[256, 1024, 3072])
            .await
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
