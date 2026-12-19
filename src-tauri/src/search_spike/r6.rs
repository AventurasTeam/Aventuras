//! R6: the story's visible entry ids through `json_each(?)` as the scope, against the segment
//! predicate, for the lexical and semantic legs on S1 and S2.

use sqlx::Row;
use sqlx::sqlite::{Sqlite, SqliteArguments};

use super::fixture::{self, Schema, Size, Stats, Story};
use super::r1::{self, LexicalWord, Library, Seeded};
use super::*;

type Query = sqlx::query::Query<'static, Sqlite, SqliteArguments>;

/// The chunks `c` reachable from a doc id, without `story_entries`.
fn doc_join(schema: Schema) -> &'static str {
    match schema {
        Schema::S1 => "search_chunks c",
        Schema::S2 => "search_sources src JOIN search_chunks c ON c.source_id = src.id",
    }
}

fn doc_column(schema: Schema) -> &'static str {
    match schema {
        Schema::S1 => "c.entry_id",
        Schema::S2 => "src.entry_id",
    }
}

/// The lexical leg on [`Library`] and the semantic leg on the branched fixture at each width,
/// each scope checked against the visible-range oracle. A failure is logged and fails the run
/// after every schema has run.
#[cfg(test)]
pub(crate) async fn r6(
    log: &mut Log,
    dir: &Path,
    size: &Size,
    lib: &Library,
    dims_list: &[usize],
) -> Result<(), String> {
    let mut failures = 0;
    for schema in [Schema::S1, Schema::S2] {
        let name = schema.name();
        let path = dir.join(format!("r6-lexical-{name}.db"));
        let res = match fresh_pool(&path).await {
            Ok(pool) => {
                let res = lexical(log, &pool, &path, schema, size, lib).await;
                pool.close().await;
                res
            }
            Err(e) => Err(e),
        };
        remove_db(&path);
        if let Err(e) = res {
            failures += 1;
            log.line(format!("R6 lexical {name} ERROR {e}"));
        }
        failures += semantic_widths(log, dir, schema, size, dims_list).await;
    }
    match failures {
        0 => Ok(()),
        n => Err(format!("{n} R6 runs failed")),
    }
}

/// R6's semantic leg alone, on S1 then S2.
pub(crate) async fn r6_semantic(
    log: &mut Log,
    dir: &Path,
    size: &Size,
    dims_list: &[usize],
) -> Result<(), String> {
    let mut failures = 0;
    for schema in [Schema::S1, Schema::S2] {
        failures += semantic_widths(log, dir, schema, size, dims_list).await;
    }
    match failures {
        0 => Ok(()),
        n => Err(format!("{n} R6 runs failed")),
    }
}

/// Returns the number of widths that failed.
async fn semantic_widths(
    log: &mut Log,
    dir: &Path,
    schema: Schema,
    size: &Size,
    dims_list: &[usize],
) -> usize {
    let name = schema.name();
    let mut failures = 0;
    for &dims in dims_list {
        let path = dir.join(format!("r6-{dims}-{name}.db"));
        let res = semantic(log, &path, schema, size, dims).await;
        remove_db(&path);
        if let Err(e) = res {
            failures += 1;
            log.line(format!("R6 dims={dims:4} {name} ERROR {e}"));
        }
    }
    failures
}

/// R1's and R6's lexical arms on one [`Library`] per schema, since both seed it identically.
/// Both arms run before `ANALYZE` and again after it. A failure or an S1/S2 mismatch is logged
/// and fails the run after both schemas have run.
pub(crate) async fn r1_r6_lexical(
    log: &mut Log,
    dir: &Path,
    size: &Size,
    lib: &Library,
) -> Result<(), String> {
    let mut failures = 0;
    let mut reference: Option<Vec<Vec<i64>>> = None;
    for schema in [Schema::S1, Schema::S2] {
        let name = schema.name();
        let path = dir.join(format!("lexical-{name}.db"));
        let res = match fresh_pool(&path).await {
            Ok(pool) => {
                let res = shared_library(log, &pool, &path, schema, size, lib).await;
                pool.close().await;
                res
            }
            Err(e) => Err(e),
        };
        remove_db(&path);
        match res {
            Ok((ids, arm_failures)) => {
                failures += arm_failures;
                match &reference {
                    None => reference = Some(ids),
                    Some(r) if *r != ids => {
                        failures += 1;
                        log.line(format!(
                            "R1 lexical {name} MISMATCH: a top 50 differs from S1"
                        ));
                    }
                    Some(_) => {}
                }
            }
            Err(e) => {
                failures += 1;
                log.line(format!("R1+R6 lexical {name} ERROR {e}"));
            }
        }
    }
    match failures {
        0 => Ok(()),
        n => Err(format!("{n} R1/R6 lexical runs failed")),
    }
}

/// Seeds the library, then runs both arms under each stats. Returns each word's oracle top 50
/// and the number of arm runs that failed.
async fn shared_library(
    log: &mut Log,
    pool: &SqlitePool,
    path: &Path,
    schema: Schema,
    size: &Size,
    lib: &Library,
) -> Result<(Vec<Vec<i64>>, usize), String> {
    let name = schema.name();
    fixture::create_schema(pool, schema).await?;
    let tag = format!("R1+R6 lexical {name}");
    let seeded = r1::seed_library(log, &tag, pool, path, schema, size, lib).await?;
    let mut failures = 0;
    for stats in Stats::BOTH {
        if stats == Stats::Analyze {
            let t = fixture::analyze(pool).await?;
            log.line(format!("{tag} analyze={t:.1?}"));
        }
        if let Err(e) = r1::lexical_runs(log, pool, schema, &seeded, stats).await {
            failures += 1;
            log.line(format!("R1 lexical {name} ERROR {e}"));
        }
        if let Err(e) = lexical_runs(log, pool, schema, &seeded, stats).await {
            failures += 1;
            log.line(format!("R6 lexical {name} ERROR {e}"));
        }
    }
    let ids = seeded.words.into_iter().map(|w| w.expected).collect();
    Ok((ids, failures))
}

fn doc_ids(story: &Story) -> Result<String, String> {
    serde_json::to_string(&story.visible_entries).map_err(err)
}

/// Plans, checks against `expected` and times one scope's query. Returns its timings and plan.
async fn run_scope(
    pool: &SqlitePool,
    story: &Story,
    sql: &str,
    bind: impl Fn(String) -> Query,
    expected: &[i64],
) -> Result<(String, String), String> {
    let plan = fixture::plan(pool, bind(format!("EXPLAIN QUERY PLAN {sql}"))).await?;
    let fetch = || async {
        let rows = bind(sql.to_owned()).fetch_all(pool).await.map_err(err)?;
        Ok::<Vec<i64>, String>(rows.iter().map(|r| r.get(0)).collect())
    };
    let ids = fetch().await?;
    story.check_ids(&ids)?;
    if ids != expected {
        return Err(format!(
            "{} rows differ from the oracle's {}",
            ids.len(),
            expected.len()
        ));
    }
    let (first, med, max, rows) = time_runs(|| async {
        let ids = fetch().await?;
        story.check_ids(&ids)?;
        Ok(ids.len())
    })
    .await?;
    Ok((
        format!("rows={rows:2} first={first:.1?} median={med:.1?} max={max:.1?}"),
        plan,
    ))
}

#[cfg(test)]
async fn lexical(
    log: &mut Log,
    pool: &SqlitePool,
    path: &Path,
    schema: Schema,
    size: &Size,
    lib: &Library,
) -> Result<(), String> {
    fixture::create_schema(pool, schema).await?;
    let tag = format!("R6 lexical {}", schema.name());
    let seeded = r1::seed_library(log, &tag, pool, path, schema, size, lib).await?;
    for stats in Stats::BOTH {
        if stats == Stats::Analyze {
            let t = fixture::analyze(pool).await?;
            log.line(format!("{tag} analyze={t:.1?}"));
        }
        lexical_runs(log, pool, schema, &seeded, stats).await?;
    }
    Ok(())
}

/// Checks both scopes of every word against its oracle and times them, under the stats `pool`
/// has now.
async fn lexical_runs(
    log: &mut Log,
    pool: &SqlitePool,
    schema: Schema,
    seeded: &Seeded,
    stats: Stats,
) -> Result<(), String> {
    let tag = format!("R6 lexical {}", schema.name());
    let Seeded { story, words } = seeded;
    let ids = doc_ids(story)?;
    if stats == Stats::None {
        log.line(format!(
            "{tag} doc ids={} json={}B",
            story.visible_entries.len(),
            ids.len()
        ));
    }
    let segments = r1::lexical_sql(schema, story);
    let docs = format!(
        "SELECT c.id, bm25(search_chunks_fts, 1.0, 0.0) AS s
         FROM search_chunks_fts, {}
         WHERE c.id = search_chunks_fts.rowid AND search_chunks_fts MATCH ?1
           AND {} IN (SELECT value FROM json_each(?2))
         ORDER BY s, c.id LIMIT 50",
        doc_join(schema),
        doc_column(schema)
    );
    for LexicalWord {
        label,
        matched,
        expected,
    } in words
    {
        let by_segments = |sql: String| {
            story.bind(
                sqlx::query(AssertSqlSafe(sql))
                    .bind(matched.clone())
                    .bind(story.id.clone()),
            )
        };
        let by_docs = |sql: String| {
            sqlx::query(AssertSqlSafe(sql))
                .bind(matched.clone())
                .bind(ids.clone())
        };
        let scopes = [
            (
                "segments",
                run_scope(pool, story, &segments, by_segments, expected).await,
            ),
            (
                "docids",
                run_scope(pool, story, &docs, by_docs, expected).await,
            ),
        ];
        for (scope, res) in scopes {
            let (times, plan) =
                res.map_err(|e| format!("{} word={label} scope={scope}: {e}", stats.name()))?;
            log.line(format!(
                "{tag} {} word={label:5} scope={scope:8} {times}",
                stats.name()
            ));
            log.line(format!("   plan: {plan}"));
        }
    }
    Ok(())
}

async fn semantic(
    log: &mut Log,
    path: &Path,
    schema: Schema,
    size: &Size,
    dims: usize,
) -> Result<(), String> {
    let name = schema.name();
    let tag = format!("R6 dims={dims:4} {name}");
    let t = Instant::now();
    let fx = fixture::build(path, schema, size, Some(dims)).await?;
    let build = t.elapsed();
    let pool = &fx.pool;
    let story = &fx.story;
    sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(pool)
        .await
        .map_err(err)?;
    story
        .assert_visible(pool, schema, Some(fixture::SPACE))
        .await?;
    let ids = doc_ids(story)?;
    log.line(format!(
        "{tag} chunks={} visible={} doc ids={} json={}B build={build:.1?}",
        story.visible_chunks + story.hidden_chunks,
        story.visible_chunks,
        story.visible_entries.len(),
        ids.len()
    ));

    let q = f32_blob(&Rng(0xD1B5_4A32_D192_ED03 ^ dims as u64).normal_vec(dims));
    let scan_with = |from: &str, vjoin: &str, scope: &str| {
        format!(
            "SELECT c.id, vec_distance_cosine(v.embedding, ?1) AS d
             FROM {from}
             {vjoin} search_vectors v ON v.key_id = c.key_id AND v.space_id = ?2
             WHERE {scope}
             ORDER BY d, c.id LIMIT 50"
        )
    };
    let scan = |from: &str, scope: &str| scan_with(from, "JOIN", scope);
    let expected: Vec<i64> = sqlx::query(AssertSqlSafe(scan(
        "search_chunks c",
        "c.id BETWEEN ?3 AND ?4",
    )))
    .bind(q.clone())
    .bind(fixture::SPACE)
    .bind(*story.visible_ids.start())
    .bind(*story.visible_ids.end())
    .fetch_all(pool)
    .await
    .map_err(err)?
    .iter()
    .map(|r| r.get(0))
    .collect();
    if expected.len() != story.visible_chunks.min(50) {
        return Err(format!("the oracle returned {} rows", expected.len()));
    }
    let segment_scope = format!("se.story_id = ?3 AND {}", story.predicate(4));
    let segments = scan(schema.chunk_join(), &segment_scope);
    let segments_pinned = scan_with(
        &schema.chunk_join_for(true, 3, 4, story.segments.len()),
        fixture::vec_join(true),
        &segment_scope,
    );
    let docs = scan(
        doc_join(schema),
        &format!(
            "{} IN (SELECT value FROM json_each(?3))",
            doc_column(schema)
        ),
    );
    let by_segments = |sql: String| {
        story.bind(
            sqlx::query(AssertSqlSafe(sql))
                .bind(q.clone())
                .bind(fixture::SPACE)
                .bind(story.id.clone()),
        )
    };
    let by_docs = |sql: String| {
        sqlx::query(AssertSqlSafe(sql))
            .bind(q.clone())
            .bind(fixture::SPACE)
            .bind(ids.clone())
    };
    for (stats, pinned) in fixture::SEMANTIC_RUNS {
        if stats == Stats::Analyze {
            let t = fixture::analyze(pool).await?;
            log.line(format!("{tag} analyze={t:.1?}"));
        }
        let run = fixture::run_name(stats, pinned);
        let scopes = if pinned {
            vec![(
                "segments",
                run_scope(pool, story, &segments_pinned, by_segments, &expected).await,
            )]
        } else {
            vec![
                (
                    "segments",
                    run_scope(pool, story, &segments, by_segments, &expected).await,
                ),
                (
                    "docids",
                    run_scope(pool, story, &docs, by_docs, &expected).await,
                ),
            ]
        };
        for (scope, res) in scopes {
            let (times, plan) = res.map_err(|e| format!("{run} scope={scope}: {e}"))?;
            log.line(format!("{tag} {run} semantic scope={scope:8} {times}"));
            log.line(format!("   plan: {plan}"));
        }
    }
    fx.pool.close().await;
    Ok(())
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

    #[tokio::test(flavor = "multi_thread")]
    async fn r6_doc_id_scope_small() {
        register();
        let dir = dir("aventura-spike-r6-small");
        let mut log = Log {
            app: None,
            file: None,
        };
        let lib = Library {
            stories: 4,
            entries: 40,
            words: Size::SMALL.words,
        };
        r6(&mut log, &dir, &Size::SMALL, &lib, &[8]).await.unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn bench_arms_small() {
        register();
        let dir = dir("aventura-spike-r6-bench-small");
        let mut log = Log {
            app: None,
            file: None,
        };
        let lib = Library {
            stories: 4,
            entries: 40,
            words: Size::SMALL.words,
        };
        r1_r6_lexical(&mut log, &dir, &Size::SMALL, &lib)
            .await
            .unwrap();
        r6_semantic(&mut log, &dir, &Size::SMALL, &[8])
            .await
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    // R6 on desktop. `cargo test --release search_spike::r6 -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn r6_doc_id_scope_full() {
        register();
        let dir = dir("aventura-spike-r6");
        let mut log = Log {
            app: None,
            file: None,
        };
        r6(
            &mut log,
            &dir,
            &Size::FULL,
            &Library::FULL,
            &[256, 1024, 3072],
        )
        .await
        .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
