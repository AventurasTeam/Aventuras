//! R5, Option A's copy cost: re-id a whole branched story the way a sync replace does, on S1 and
//! S2. The new chunks point at the old chunks' vector keys, so no vector is written.

use sqlx::Row;

use super::fixture::{self, Schema, Segment, Size};
use super::*;

/// Prepended to every id the copy gets, the story's and its branches' and entries' alike.
const PREFIX: &str = "r-";
/// Replaces per database: the second re-ids the first's copy, reusing the pages it freed.
const ROUNDS: usize = 2;

struct StoryRef {
    id: String,
    scope: String,
    segments: Vec<Segment>,
}

impl StoryRef {
    fn of(story: &fixture::Story) -> Self {
        Self {
            id: story.id.clone(),
            scope: story.scope.clone(),
            segments: story.segments.clone(),
        }
    }

    /// The same story under the ids a replace gives it.
    fn reided(&self) -> Self {
        let id = format!("{PREFIX}{}", self.id);
        Self {
            scope: fixture::scope_token(&id),
            id,
            segments: self
                .segments
                .iter()
                .map(|s| Segment {
                    branch_id: s.branch_id.as_ref().map(|b| format!("{PREFIX}{b}")),
                    max_position: s.max_position,
                })
                .collect(),
        }
    }
}

// ?1 is the old story id and ?2 the id prefix; a null parent or branch stays null through `||`.
const COPY_ROWS: [&str; 3] = [
    "INSERT INTO stories (id, title, created_at, updated_at)
     SELECT ?2 || id, title, created_at, updated_at FROM stories WHERE id = ?1",
    "INSERT INTO branches (id, story_id, name, parent_branch_id, fork_entry_id, created_at)
     SELECT ?2 || id, ?2 || story_id, name, ?2 || parent_branch_id, ?2 || fork_entry_id, created_at
     FROM branches WHERE story_id = ?1",
    "INSERT INTO story_entries (id, story_id, type, content, position, created_at, branch_id)
     SELECT ?2 || id, ?2 || story_id, type, content, position, created_at, ?2 || branch_id
     FROM story_entries WHERE story_id = ?1",
];

/// The index rows, then the chunks, which keep their `key_id`s. ?3 is the copy's scope token.
fn copy_index(schema: Schema) -> [&'static str; 2] {
    match schema {
        Schema::S1 => [
            "INSERT INTO search_entries (entry_id, index_version)
             SELECT ?2 || e.entry_id, e.index_version
             FROM story_entries se JOIN search_entries e ON e.entry_id = se.id
             WHERE se.story_id = ?1",
            "INSERT INTO search_chunks (entry_id, ordinal, text, key_id, scope)
             SELECT ?2 || c.entry_id, c.ordinal, c.text, c.key_id, ?3
             FROM story_entries se JOIN search_chunks c ON c.entry_id = se.id
             WHERE se.story_id = ?1",
        ],
        Schema::S2 => [
            "INSERT INTO search_sources (entry_id, index_version)
             SELECT ?2 || s.entry_id, s.index_version
             FROM story_entries se JOIN search_sources s ON s.entry_id = se.id
             WHERE se.story_id = ?1",
            "INSERT INTO search_chunks (source_id, ordinal, text, key_id, scope)
             SELECT n.id, c.ordinal, c.text, c.key_id, ?3
             FROM story_entries se
             JOIN search_sources s ON s.entry_id = se.id
             JOIN search_chunks c ON c.source_id = s.id
             JOIN search_sources n ON n.entry_id = ?2 || s.entry_id
             WHERE se.story_id = ?1",
        ],
    }
}

#[derive(PartialEq, Debug)]
struct Counts {
    entries: i64,
    chunks: i64,
    visible_chunks: i64,
}

async fn counts(pool: &SqlitePool, schema: Schema, story: &StoryRef) -> Result<Counts, String> {
    let by_story = |sql: String| async move {
        sqlx::query_scalar::<_, i64>(AssertSqlSafe(sql))
            .bind(&story.id)
            .fetch_one(pool)
            .await
            .map_err(err)
    };
    let join = schema.chunk_join();
    let visible = format!(
        "SELECT count(*) FROM {join} WHERE se.story_id = ?1 AND {}",
        fixture::segment_predicate(2, story.segments.len())
    );
    Ok(Counts {
        entries: by_story("SELECT count(*) FROM story_entries WHERE story_id = ?1".into()).await?,
        chunks: by_story(format!(
            "SELECT count(*) FROM {join} WHERE se.story_id = ?1"
        ))
        .await?,
        visible_chunks: fixture::bind_segments(
            sqlx::query(AssertSqlSafe(visible)).bind(&story.id),
            &story.segments,
        )
        .fetch_one(pool)
        .await
        .map_err(err)?
        .get(0),
    })
}

pub(crate) struct Disk {
    pub(crate) file: u64,
    pub(crate) live: u64,
    pub(crate) free: u64,
}

/// Checkpoints the WAL, so the file holds everything, then sizes it. `live` leaves out the pages
/// on the freelist, which a delete leaves behind in the file.
pub(crate) async fn disk(pool: &SqlitePool, path: &Path) -> Result<Disk, String> {
    sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(pool)
        .await
        .map_err(err)?;
    let pragma = |name: &'static str| async move {
        sqlx::query_scalar::<_, i64>(AssertSqlSafe(format!("PRAGMA {name}")))
            .fetch_one(pool)
            .await
            .map(|n| n as u64)
            .map_err(err)
    };
    let (size, pages, free) = (
        pragma("page_size").await?,
        pragma("page_count").await?,
        pragma("freelist_count").await?,
    );
    Ok(Disk {
        file: std::fs::metadata(path).map_err(err)?.len(),
        live: (pages - free) * size,
        free: free * size,
    })
}

fn mb(bytes: i128) -> String {
    format!("{:+.1}MB", bytes as f64 / 1e6)
}

async fn scalar(pool: &SqlitePool, sql: &str) -> Result<i64, String> {
    sqlx::query_scalar(AssertSqlSafe(sql.to_owned()))
        .fetch_one(pool)
        .await
        .map_err(err)
}

/// For each width, builds the fixture on S1 and S2 and re-ids its story [`ROUNDS`] times. A failed
/// assertion is logged and fails the run after every width has run.
pub(crate) async fn r5(
    log: &mut Log,
    dir: &Path,
    size: &Size,
    dims_list: &[usize],
) -> Result<(), String> {
    let mut failures = 0;
    for &dims in dims_list {
        for schema in [Schema::S1, Schema::S2] {
            let name = schema.name();
            let path = dir.join(format!("r5-{dims}-{name}.db"));
            if let Err(e) = r5_replace(log, &path, schema, size, dims).await {
                failures += 1;
                log.line(format!("R5 dims={dims:4} {name} ERROR {e}"));
            }
            remove_db(&path);
        }
    }
    match failures {
        0 => Ok(()),
        n => Err(format!("{n} R5 runs failed")),
    }
}

async fn r5_replace(
    log: &mut Log,
    path: &Path,
    schema: Schema,
    size: &Size,
    dims: usize,
) -> Result<(), String> {
    let name = schema.name();
    let fx = fixture::build(path, schema, size, Some(dims)).await?;
    let pool = &fx.pool;
    let mut story = StoryRef::of(&fx.story);
    let index = copy_index(schema);

    let plan = sqlx::query(AssertSqlSafe(format!("EXPLAIN QUERY PLAN {}", index[1])))
        .bind(&story.id)
        .bind(PREFIX)
        .bind(&story.reided().scope)
        .fetch_all(pool)
        .await
        .map_err(err)?
        .iter()
        .map(|r| r.get::<String, _>(3))
        .collect::<Vec<_>>()
        .join(" | ");
    log.line(format!("   plan (chunk copy): {plan}"));

    let expected = Counts {
        entries: (size.lineage_entries
            + 2 * size.tail_entries
            + size.siblings * size.sibling_entries) as i64,
        chunks: (size.visible_chunks() + size.hidden_chunks()) as i64,
        visible_chunks: size.visible_chunks() as i64,
    };
    for round in 1..=ROUNDS {
        let next = story.reided();
        let before = counts(pool, schema, &story).await?;
        if before != expected {
            return Err(format!(
                "before round {round}: {before:?}, expected {expected:?}"
            ));
        }
        let keys = scalar(pool, "SELECT count(*) FROM search_vector_keys").await?;
        let vectors = scalar(pool, "SELECT count(*) FROM search_vectors").await?;
        let disk_before = disk(pool, path).await?;

        let t = Instant::now();
        let mut tx = pool.begin().await.map_err(err)?;
        for sql in COPY_ROWS {
            sqlx::query(sql)
                .bind(&story.id)
                .bind(PREFIX)
                .execute(&mut *tx)
                .await
                .map_err(err)?;
        }
        let t_rows = t.elapsed();
        for sql in index {
            sqlx::query(sql)
                .bind(&story.id)
                .bind(PREFIX)
                .bind(&next.scope)
                .execute(&mut *tx)
                .await
                .map_err(err)?;
        }
        let t_index = t.elapsed();
        sqlx::query("DELETE FROM stories WHERE id = ?1")
            .bind(&story.id)
            .execute(&mut *tx)
            .await
            .map_err(err)?;
        let t_delete = t.elapsed();
        tx.commit().await.map_err(err)?;
        let total = t.elapsed();

        let t = Instant::now();
        let disk_after = disk(pool, path).await?;
        let checkpoint = t.elapsed();

        let after = counts(pool, schema, &next).await?;
        if after != expected {
            return Err(format!(
                "after round {round}: {after:?}, expected {expected:?}"
            ));
        }
        let gone = counts(pool, schema, &story).await?;
        if (gone.entries, gone.chunks) != (0, 0) {
            return Err(format!("the old story still has {gone:?}"));
        }
        let check = |ok: bool, what: &str| ok.then_some(()).ok_or_else(|| what.to_owned());
        check(
            scalar(pool, "SELECT count(*) FROM search_vectors").await? == vectors,
            "search_vectors changed",
        )?;
        check(
            scalar(pool, "SELECT count(*) FROM search_vector_keys").await? == keys,
            "search_vector_keys changed",
        )?;
        check(
            scalar(
                pool,
                "SELECT count(*) FROM search_vector_keys WHERE orphaned_at IS NOT NULL",
            )
            .await?
                == 0,
            "a key was marked orphaned",
        )?;
        check(
            scalar(pool, "SELECT count(*) FROM search_chunks").await? == expected.chunks,
            "chunks outside the copy",
        )?;
        check(
            scalar(pool, "SELECT count(*) FROM pragma_foreign_key_check").await? == 0,
            "foreign key violations",
        )?;
        check(
            scalar(
                pool,
                &format!(
                    "SELECT count(*) FROM search_chunks c WHERE NOT EXISTS
                       (SELECT 1 FROM search_vectors v WHERE v.key_id = c.key_id AND v.space_id = {})",
                    fixture::SPACE
                ),
            )
            .await?
                == 0,
            "a new chunk's key has no vector",
        )?;
        let fts = |scope: &str| {
            let scope = scope.to_owned();
            async move {
                sqlx::query_scalar::<_, i64>(
                    "SELECT count(*) FROM search_chunks_fts WHERE search_chunks_fts MATCH ?",
                )
                .bind(format!("scope:\"{scope}\""))
                .fetch_one(pool)
                .await
                .map_err(err)
            }
        };
        check(
            fts(&next.scope).await? == expected.chunks,
            "the copy's chunks are not all in the FTS",
        )?;
        check(
            fts(&story.scope).await? == 0,
            "the old scope is still in the FTS",
        )?;

        log.line(format!(
            "R5 dims={dims:4} {name} round={round} entries={} chunks={} visible={} vectors={vectors} (+0) \
             time={total:.1?} rows={t_rows:.1?} index={:.1?} delete={:.1?} commit={:.1?} checkpoint={checkpoint:.1?} \
             file={} live={} free={:.1}MB",
            expected.entries,
            expected.chunks,
            expected.visible_chunks,
            t_index - t_rows,
            t_delete - t_index,
            total - t_delete,
            mb(disk_after.file as i128 - disk_before.file as i128),
            mb(disk_after.live as i128 - disk_before.live as i128),
            disk_after.free as f64 / 1e6,
        ));
        story = next;
    }

    sqlx::query(
        "INSERT INTO search_chunks_fts (search_chunks_fts, rank) VALUES ('integrity-check', 1)",
    )
    .execute(pool)
    .await
    .map_err(|e| format!("FTS integrity check: {e}"))?;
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

    #[tokio::test]
    async fn r5_small() {
        register();
        let dir = dir("aventura-spike-r5-small");
        let mut log = Log {
            app: None,
            file: None,
        };
        r5(&mut log, &dir, &Size::SMALL, &[8]).await.unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    // R5 on desktop, through the bench's own code. `cargo test --release search_spike::r5 -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn r5_full() {
        register();
        let dir = dir("aventura-spike-r5");
        let mut log = Log {
            app: None,
            file: None,
        };
        r5(&mut log, &dir, &Size::FULL, &[1024, 3072])
            .await
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
