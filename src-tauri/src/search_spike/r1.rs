//! R1, Option A's arms on S1 and S2: the exact branched scan over `search_vectors`, and the
//! story-scoped FTS leg over a library that holds the branched story.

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
    let sql_for = |pinned: bool| {
        format!(
            "SELECT c.id, vec_distance_cosine(v.embedding, ?1) AS d
             FROM {}
             {} search_vectors v ON v.key_id = c.key_id AND v.space_id = ?2
             WHERE se.story_id = ?3 AND {}
             ORDER BY d LIMIT 50",
            schema.chunk_join_for(pinned, 3, 4, story.segments.len()),
            fixture::vec_join(pinned),
            story.predicate(4)
        )
    };
    let query = |sql: String| {
        story.bind(
            sqlx::query(AssertSqlSafe(sql))
                .bind(q.clone())
                .bind(fixture::SPACE)
                .bind(story.id.clone()),
        )
    };
    let mut reference: Option<Vec<i64>> = None;
    for (stats, pinned) in fixture::SEMANTIC_RUNS {
        let sql = sql_for(pinned);
        let fetch = || async {
            let rows = query(sql.clone()).fetch_all(pool).await.map_err(err)?;
            Ok::<Vec<i64>, String>(rows.iter().map(|r| r.get(0)).collect())
        };
        let run = fixture::run_name(stats, pinned);
        let setup = match stats {
            Stats::None if pinned => String::new(),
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
            return Err(format!("{run} changed the top 50"));
        }
        let (first, med, max, _) = time_runs(|| async {
            let ids = fetch().await?;
            story.check_ids(&ids)?;
            Ok(ids.len())
        })
        .await?;
        log.line(format!(
            "R1 dims={dims:4} {name} {run} {setup} first={first:.1?} median={med:.1?} max={max:.1?}"
        ));
        log.line(format!("   plan: {plan}"));
        reference.get_or_insert(ids);
    }
    fx.pool.close().await;
    reference.ok_or_else(|| "no runs".into())
}

/// Slice 0's lexical library: `stories` unbranched stories of `entries` entries, 3 chunks of
/// `words` words each.
#[derive(Clone, Copy)]
pub(crate) struct Library {
    pub(crate) stories: usize,
    pub(crate) entries: usize,
    pub(crate) words: usize,
}

impl Library {
    pub(crate) const FULL: Self = Self {
        stories: 50,
        entries: 3_334,
        words: 120,
    };
}

/// R1's lexical arm: the library with story 17 of 50 replaced by the branched story, on S1 and
/// S2. Every word's top 50 must equal the visible-range oracle's, under both stats and on both
/// schemas; a failure is logged and fails the run after both schemas have run.
#[cfg(test)]
pub(crate) async fn r1_lexical(
    log: &mut Log,
    dir: &Path,
    size: &Size,
    lib: &Library,
) -> Result<(), String> {
    let mut failures = 0;
    let mut reference: Option<Vec<Vec<i64>>> = None;
    for schema in [Schema::S1, Schema::S2] {
        let name = schema.name();
        let path = dir.join(format!("r1-lexical-{name}.db"));
        let res = match fresh_pool(&path).await {
            Ok(pool) => {
                let res = r1_lexical_runs(log, &pool, &path, schema, size, lib).await;
                pool.close().await;
                res
            }
            Err(e) => Err(e),
        };
        remove_db(&path);
        match res {
            Ok(ids) => match &reference {
                None => reference = Some(ids),
                Some(r) if *r != ids => {
                    failures += 1;
                    log.line(format!(
                        "R1 lexical {name} MISMATCH: a top 50 differs from S1"
                    ));
                }
                Some(_) => {}
            },
            Err(e) => {
                failures += 1;
                log.line(format!("R1 lexical {name} ERROR {e}"));
            }
        }
    }
    match failures {
        0 => Ok(()),
        n => Err(format!("{n} R1 lexical runs failed")),
    }
}

/// A seeded [`Library`]: its branched story, the rare, mid and rank-1 words with their MATCH
/// strings, and each word's top 50 read from the visible id range alone.
pub(crate) struct Seeded {
    pub(crate) story: fixture::Story,
    pub(crate) words: Vec<LexicalWord>,
}

pub(crate) struct LexicalWord {
    pub(crate) label: &'static str,
    pub(crate) matched: String,
    pub(crate) expected: Vec<i64>,
}

/// Story-scoped FTS, bm25 and the segment predicate: binds (MATCH, story, segments...).
pub(crate) fn lexical_sql(schema: Schema, story: &fixture::Story) -> String {
    format!(
        "SELECT c.id, bm25(search_chunks_fts, 1.0, 0.0) AS s
         FROM {}
         WHERE search_chunks_fts MATCH ?1 AND se.story_id = ?2 AND {}
         ORDER BY s, c.id LIMIT 50",
        schema.fts_join(),
        story.predicate(3)
    )
}

/// Seeds `lib` on `pool` (with `schema` already created) with the branched story in story 17's
/// place, and logs its size and each word's document frequencies after `tag`.
pub(crate) async fn seed_library(
    log: &mut Log,
    tag: &str,
    pool: &SqlitePool,
    path: &Path,
    schema: Schema,
    size: &Size,
    lib: &Library,
) -> Result<Seeded, String> {
    let zipf = Zipf::new(&mut Rng(42));
    let mut rng = Rng(7);
    let target = lib.stories * 17 / 50;
    let t = Instant::now();
    let mut story = None;
    for s in 0..lib.stories {
        let sid = format!("s{s}");
        if s == target {
            story = Some(fixture::seed_story(pool, schema, &sid, size, &zipf, &mut rng).await?);
        } else {
            fixture::seed_flat_story(pool, schema, &sid, lib.entries, lib.words, &zipf, &mut rng)
                .await?;
        }
        if s % 10 == 9 {
            log.line(format!(
                "  seeded {} of {} stories, {:.0?}",
                s + 1,
                lib.stories,
                t.elapsed()
            ));
        }
    }
    let story = story.ok_or("the library has no branched story")?;
    let build = t.elapsed();
    sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(pool)
        .await
        .map_err(err)?;
    let db_mb = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0) as f64 / 1e6;
    story.assert_visible(pool, schema, None).await?;
    let chunks: i64 = sqlx::query_scalar("SELECT count(*) FROM search_chunks")
        .fetch_one(pool)
        .await
        .map_err(err)?;
    log.line(format!(
        "{tag} stories={} chunks={chunks} story={} story_chunks={} visible={} build={build:.1?} db={db_mb:.0}MB",
        lib.stories,
        story.id,
        story.visible_chunks + story.hidden_chunks,
        story.visible_chunks,
    ));

    let (rank, mid, share) = fixture::mid_frequency_word(&zipf, lib.words);
    log.line(format!(
        "{tag} mid word '{mid}' is rank {rank}, expected in {:.1}% of chunks",
        share * 100.0
    ));
    let words = [
        ("rare", RARE_WORD.to_string()),
        ("mid", mid),
        ("rank1", zipf.vocab[0].clone()),
    ];
    let count = |m: String| async move {
        sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM search_chunks_fts WHERE search_chunks_fts MATCH ?",
        )
        .bind(m)
        .fetch_one(pool)
        .await
        .map_err(err)
    };
    let (lo, hi) = (*story.visible_ids.start(), *story.visible_ids.end());
    let oracle = "SELECT rowid, bm25(search_chunks_fts, 1.0, 0.0) AS s FROM search_chunks_fts
         WHERE search_chunks_fts MATCH ?1 AND rowid BETWEEN ?2 AND ?3
         ORDER BY s, rowid LIMIT 50";
    let matched = |w: &str| format!("scope:\"{}\" AND text:(\"{w}\")", story.scope);
    let mut seeded = Vec::new();
    for (label, w) in words {
        let visible: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM search_chunks_fts
             WHERE search_chunks_fts MATCH ?1 AND rowid BETWEEN ?2 AND ?3",
        )
        .bind(matched(&w))
        .bind(lo)
        .bind(hi)
        .fetch_one(pool)
        .await
        .map_err(err)?;
        log.line(format!(
            "{tag} word={label:5} '{w}' df library={} story={} visible={visible}",
            count(format!("text:\"{w}\"")).await?,
            count(matched(&w)).await?,
        ));
        let rows = sqlx::query(oracle)
            .bind(matched(&w))
            .bind(lo)
            .bind(hi)
            .fetch_all(pool)
            .await
            .map_err(err)?;
        seeded.push(LexicalWord {
            label,
            matched: matched(&w),
            expected: rows.iter().map(|r| r.get(0)).collect(),
        });
    }
    if seeded[2].expected.is_empty() {
        return Err("the rank-1 word matched no visible chunk".into());
    }
    Ok(Seeded {
        story,
        words: seeded,
    })
}

/// Returns each word's top 50 chunk ids, rare, mid and rank-1 in that order.
#[cfg(test)]
async fn r1_lexical_runs(
    log: &mut Log,
    pool: &SqlitePool,
    path: &Path,
    schema: Schema,
    size: &Size,
    lib: &Library,
) -> Result<Vec<Vec<i64>>, String> {
    let name = schema.name();
    fixture::create_schema(pool, schema).await?;
    let tag = format!("R1 lexical {name}");
    let seeded = seed_library(log, &tag, pool, path, schema, size, lib).await?;
    for stats in Stats::BOTH {
        if stats == Stats::Analyze {
            let t = fixture::analyze(pool).await?;
            log.line(format!("R1 lexical {name} analyze={t:.1?}"));
        }
        lexical_runs(log, pool, schema, &seeded, stats).await?;
    }
    Ok(seeded.words.into_iter().map(|w| w.expected).collect())
}

/// Checks every word's top 50 against its oracle and times it, under the stats `pool` has now.
pub(crate) async fn lexical_runs(
    log: &mut Log,
    pool: &SqlitePool,
    schema: Schema,
    seeded: &Seeded,
    stats: Stats,
) -> Result<(), String> {
    let name = schema.name();
    let Seeded { story, words } = seeded;
    let sql = lexical_sql(schema, story);
    let mut last_plan = String::new();
    for LexicalWord {
        label,
        matched,
        expected,
    } in words
    {
        let query = |sql: String| {
            story.bind(
                sqlx::query(AssertSqlSafe(sql))
                    .bind(matched.clone())
                    .bind(story.id.clone()),
            )
        };
        let plan = fixture::plan(pool, query(format!("EXPLAIN QUERY PLAN {sql}"))).await?;
        let fetch = || async {
            let rows = query(sql.clone()).fetch_all(pool).await.map_err(err)?;
            Ok::<Vec<i64>, String>(rows.iter().map(|r| r.get(0)).collect())
        };
        let ids = fetch().await?;
        story.check_ids(&ids)?;
        if ids != *expected {
            return Err(format!(
                "{} word={label}: {} rows differ from the oracle's {}",
                stats.name(),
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
        log.line(format!(
                "R1 lexical {name} {} word={label:5} rows={rows:2} first={first:.1?} median={med:.1?} max={max:.1?}",
                stats.name()
            ));
        if plan != last_plan {
            log.line(format!("   plan: {plan}"));
            last_plan = plan;
        }
    }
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

    #[tokio::test(flavor = "multi_thread")]
    async fn r1_lexical_small() {
        register();
        let dir = dir("aventura-spike-r1-lexical-small");
        let mut log = Log {
            app: None,
            file: None,
        };
        let lib = Library {
            stories: 4,
            entries: 40,
            words: Size::SMALL.words,
        };
        r1_lexical(&mut log, &dir, &Size::SMALL, &lib)
            .await
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    // R1's lexical arm on slice 0's 50-story library. `cargo test --release search_spike::r1 -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn r1_lexical_full() {
        register();
        let dir = dir("aventura-spike-r1-lexical");
        let mut log = Log {
            app: None,
            file: None,
        };
        r1_lexical(&mut log, &dir, &Size::FULL, &Library::FULL)
            .await
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
