//! The vec0 comparison: R0's vec0 semantics, and Options B1, B2 and B3 against Option A's exact
//! results on the same fixtures and query vectors.

use std::collections::{HashMap, HashSet};

use sqlx::Row;
use sqlx::sqlite::{Sqlite, SqliteArguments, SqliteRow};

use super::fixture::{self, Schema, Size, Story};
use super::r4::{self, Lore};
use super::r5;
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

/// A's R1 query vector seed (R4 uses it too) and R2's, so B ranks the vectors A ranked.
const R1_SEED: u64 = 0xD1B5_4A32_D192_ED03;
const R2_SEED: u64 = 0x2545_F491_4F6C_DD1D;
const R1_K: usize = 50;
const R2_K: usize = 60;
const R2_N: usize = 20;
const LORE_TOP: usize = 20;
const NEIGHBOURS: usize = 3;

fn mb(bytes: i128) -> String {
    format!("{:+.1}MB", bytes as f64 / 1e6)
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Layout {
    /// A story partition, with the branch and position as metadata.
    B1,
    /// Story and branch partitions, with the position as metadata.
    B2,
    /// A story partition holding one row per distinct key, keyed by it.
    B3,
}

/// The vec0 table an arm builds as `vb`, one at a time.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Table {
    pub(crate) layout: Layout,
    pub(crate) chunk_size: usize,
    /// The fixture's branch ids as they are, at most 12 bytes. Otherwise they're padded to a
    /// UUID's 36, as real branch ids are, which puts B1's metadata filter on vec0's long-text path.
    pub(crate) short_ids: bool,
}

impl Table {
    /// B1, B2 and B3 at each chunk size, plus B1 with short ids when `short` is set.
    pub(crate) fn all(chunk_sizes: &[usize], short: bool) -> Vec<Self> {
        let mut out = Vec::new();
        for &chunk_size in chunk_sizes {
            let table = |layout, short_ids| Self {
                layout,
                chunk_size,
                short_ids,
            };
            out.push(table(Layout::B1, false));
            if short {
                out.push(table(Layout::B1, true));
            }
            out.push(table(Layout::B2, false));
            out.push(table(Layout::B3, false));
        }
        out
    }

    fn label(&self) -> String {
        let short = if self.short_ids { "-short" } else { "" };
        format!("{:?}{short} chunk_size={}", self.layout, self.chunk_size)
    }

    fn columns(&self, positions: bool) -> String {
        let position = if positions { ", position integer" } else { "" };
        match self.layout {
            Layout::B1 => format!("story text partition key, branch text{position}"),
            Layout::B2 => {
                format!("story text partition key, branch text partition key{position}")
            }
            Layout::B3 => "story text partition key".into(),
        }
    }

    /// The table's branch value for the SQL expression `col`; main is `''`.
    fn branch_sql(&self, col: &str) -> String {
        if self.short_ids {
            format!("coalesce({col}, '')")
        } else {
            format!("CASE WHEN {col} IS NULL THEN '' ELSE printf('%-36s', {col}) END")
        }
    }

    fn branch_value(&self, branch: Option<&str>) -> String {
        match branch {
            None => String::new(),
            Some(b) if self.short_ids => b.to_owned(),
            Some(b) => format!("{b:<36}"),
        }
    }
}

struct Built {
    rows: i64,
    chunks: i64,
    time: Duration,
    file: i128,
    live: i128,
}

impl Built {
    fn describe(&self) -> String {
        format!(
            "rows={} chunks={} build={:.1?} file={} live={}",
            self.rows,
            self.chunks,
            self.time,
            mb(self.file),
            mb(self.live)
        )
    }
}

/// Creates `vb` for `table` and fills it with `fill`, which copies vectors out of the cache.
async fn build_table(
    pool: &SqlitePool,
    path: &Path,
    table: &Table,
    dims: usize,
    positions: bool,
    fill: &(String, Vec<Arg>),
) -> Result<Built, String> {
    let before = r5::disk(pool, path).await?;
    let start = Instant::now();
    let columns = table.columns(positions);
    exec(pool, &vec0_ddl("vb", &columns, dims, table.chunk_size), &[]).await?;
    exec(pool, &fill.0, &fill.1).await?;
    let time = start.elapsed();
    let after = r5::disk(pool, path).await?;
    Ok(Built {
        rows: count(pool, "SELECT count(*) FROM vb_rowids", &[]).await?,
        chunks: count(pool, "SELECT count(*) FROM vb_chunks", &[]).await?,
        time,
        file: after.file as i128 - before.file as i128,
        live: after.live as i128 - before.live as i128,
    })
}

async fn drop_table(pool: &SqlitePool) {
    let _ = exec(pool, "DROP TABLE IF EXISTS vb", &[]).await;
}

/// Copies `source`'s chunks out of the cache into `vb` under the story `target`, with `prefix`
/// before each branch id and `offset` added to each chunk id. B3 copies each distinct key once,
/// keyed by it.
fn story_fill(
    table: &Table,
    source: &str,
    target: &str,
    prefix: &str,
    offset: i64,
) -> (String, Vec<Arg>) {
    let join = Schema::S2.chunk_join();
    match table.layout {
        Layout::B1 | Layout::B2 => (
            format!(
                "INSERT INTO vb (rowid, story, branch, position, embedding)
                 SELECT c.id + ?5, ?3, {}, se.position, v.embedding
                 FROM {join} JOIN search_vectors v ON v.key_id = c.key_id AND v.space_id = ?2
                 WHERE se.story_id = ?1 ORDER BY c.id",
                table.branch_sql("?4 || se.branch_id")
            ),
            vec![
                Arg::Text(source.into()),
                Arg::Int(fixture::SPACE),
                Arg::Text(target.into()),
                Arg::Text(prefix.into()),
                Arg::Int(offset),
            ],
        ),
        Layout::B3 => (
            format!(
                "INSERT INTO vb (rowid, story, embedding)
                 SELECT k.key_id, ?3, v.embedding
                 FROM (SELECT DISTINCT c.key_id FROM {join} WHERE se.story_id = ?1) k
                 JOIN search_vectors v ON v.key_id = k.key_id AND v.space_id = ?2
                 ORDER BY k.key_id"
            ),
            vec![
                Arg::Text(source.into()),
                Arg::Int(fixture::SPACE),
                Arg::Text(target.into()),
            ],
        ),
    }
}

/// The rows `vb` should hold for the fixture's story: a chunk each, or a key each for B3.
async fn story_rows(pool: &SqlitePool, story: &Story, table: &Table) -> Result<i64, String> {
    match table.layout {
        Layout::B1 | Layout::B2 => Ok((story.visible_chunks + story.hidden_chunks) as i64),
        Layout::B3 => {
            count(
                pool,
                &format!(
                    "SELECT count(DISTINCT c.key_id) FROM {} WHERE se.story_id = ?1",
                    Schema::S2.chunk_join()
                ),
                &[Arg::Text(story.id.clone())],
            )
            .await
        }
    }
}

/// A chunk, its distance and its entry.
type Hit = (i64, f64, String);

fn ids_of(hits: &[Hit]) -> Vec<i64> {
    hits.iter().map(|h| h.0).collect()
}

/// B3's visibility: the visible chunks, their keys and entries, bound as ?3 (the story) and the
/// segments from ?4.
fn visible_keys(story: &Story) -> String {
    format!(
        "SELECT c.id AS id, c.key_id AS key_id, se.id AS entry FROM {}
         WHERE se.story_id = ?3 AND {}",
        Schema::S2.chunk_join_for(true, 3, 4, story.segments.len()),
        story.predicate(4)
    )
}

/// vec0's largest k.
const K_MAX: usize = 4096;

/// Fails unless the table admits exactly the visible chunks. B1's and B2's filters are read back
/// whole, one KNN per segment at vec0's largest k; every one of B3's visible keys needs a row.
async fn assert_visible(cx: &Cx<'_>, table: &Table) -> Result<(), String> {
    let story = cx.story;
    let q = f32_blob(&Rng(1).normal_vec(cx.dims));
    let knn = StoryKnn::new(table, story, &q, K_MAX);
    let mut ids: Vec<i64> = Vec::new();
    match table.layout {
        Layout::B1 | Layout::B2 => {
            for (sql, args) in &knn.statements {
                let got = rows(cx.pool, sql, args).await?;
                if got.len() >= K_MAX {
                    return Err(format!(
                        "a segment admits {K_MAX} chunks or more, past what one KNN reads back"
                    ));
                }
                ids.extend(got.iter().map(|r| r.get::<i64, _>(0)));
            }
        }
        Layout::B3 => {
            let sql = format!(
                "WITH vis AS ({}) SELECT id FROM vis WHERE key_id IN (SELECT rowid FROM vb_rowids)",
                visible_keys(story)
            );
            let rows = rows(cx.pool, &sql, &knn.statements[0].1).await?;
            ids = rows.iter().map(|r| r.get(0)).collect();
        }
    }
    ids.sort_unstable();
    if !ids.iter().copied().eq(story.visible_ids.clone()) {
        return Err(format!(
            "vb admits {} chunks ({:?}..={:?}), expected the {} visible ({:?})",
            ids.len(),
            ids.first(),
            ids.last(),
            story.visible_chunks,
            story.visible_ids
        ));
    }
    Ok(())
}

/// A top-`k` chunk query over the story's lineage: one KNN per segment, merged here, for B1 and
/// B2; one KNN over the visible keys for B3.
struct StoryKnn {
    statements: Vec<(String, Vec<Arg>)>,
    k: usize,
}

impl StoryKnn {
    fn new(table: &Table, story: &Story, q: &[u8], k: usize) -> Self {
        let head = [
            Arg::Blob(q.to_vec()),
            Arg::Int(k as i64),
            Arg::Text(story.id.clone()),
        ];
        let statements = match table.layout {
            Layout::B1 | Layout::B2 => story
                .segments
                .iter()
                .map(|s| {
                    let mut args = head.to_vec();
                    args.push(Arg::Text(table.branch_value(s.branch_id.as_deref())));
                    args.push(Arg::Int(s.max_position));
                    (
                        "WITH k AS MATERIALIZED (
                           SELECT rowid AS id, distance AS d FROM vb
                           WHERE embedding MATCH ?1 AND k = ?2 AND story = ?3 AND branch = ?4
                             AND position <= ?5)
                         SELECT k.id, k.d, src.entry_id FROM k
                         JOIN search_chunks c ON c.id = k.id
                         JOIN search_sources src ON src.id = c.source_id"
                            .to_owned(),
                        args,
                    )
                })
                .collect(),
            Layout::B3 => {
                let mut args = head.to_vec();
                for s in &story.segments {
                    args.push(s.branch_id.clone().map_or(Arg::Null, Arg::Text));
                    args.push(Arg::Int(s.max_position));
                }
                let sql = format!(
                    "WITH vis AS MATERIALIZED ({}),
                     k AS MATERIALIZED (
                       SELECT rowid AS key_id, distance AS d FROM vb
                       WHERE embedding MATCH ?1 AND k = ?2 AND story = ?3
                         AND rowid IN (SELECT key_id FROM vis))
                     SELECT vis.id, k.d, vis.entry FROM k JOIN vis ON vis.key_id = k.key_id",
                    visible_keys(story)
                );
                vec![(sql, args)]
            }
        };
        Self { statements, k }
    }

    async fn plan(&self, pool: &SqlitePool) -> Result<String, String> {
        let (sql, args) = &self.statements[0];
        plan(pool, sql, args).await
    }

    async fn run(&self, pool: &SqlitePool) -> Result<Vec<Hit>, String> {
        let mut hits: Vec<Hit> = Vec::new();
        for (sql, args) in &self.statements {
            for r in rows(pool, sql, args).await? {
                hits.push((r.get(0), r.get(1), r.get(2)));
            }
        }
        hits.sort_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(&b.0)));
        hits.truncate(self.k);
        Ok(hits)
    }
}

/// Option A's exact top `k`: the fixture's visible chunks are one id range.
async fn exact_top(
    pool: &SqlitePool,
    story: &Story,
    q: &[u8],
    k: usize,
) -> Result<Vec<i64>, String> {
    let rows = rows(
        pool,
        "SELECT c.id, vec_distance_cosine(v.embedding, ?1) AS d
         FROM search_chunks c JOIN search_vectors v ON v.key_id = c.key_id AND v.space_id = ?2
         WHERE c.id BETWEEN ?3 AND ?4 ORDER BY d, c.id LIMIT ?5",
        &[
            Arg::Blob(q.to_vec()),
            Arg::Int(fixture::SPACE),
            Arg::Int(*story.visible_ids.start()),
            Arg::Int(*story.visible_ids.end()),
            Arg::Int(k as i64),
        ],
    )
    .await?;
    Ok(rows.iter().map(|r| r.get(0)).collect())
}

/// The branched fixture one width runs on.
struct Cx<'a> {
    pool: &'a SqlitePool,
    path: &'a Path,
    story: &'a Story,
    dims: usize,
}

/// Runs `arm` on every table at every width, each width on a fresh S2 fixture. A failed table is
/// logged and fails the run after every table has run.
async fn story_arm<F>(
    log: &mut Log,
    tag: &str,
    dir: &Path,
    size: &Size,
    dims_list: &[usize],
    tables: &[Table],
    mut arm: F,
) -> Result<(), String>
where
    F: for<'a> AsyncFnMut(&'a mut Log, &'a Cx<'a>, &'a Table) -> Result<(), String>,
{
    let mut failures = 0;
    for &dims in dims_list {
        let path = dir.join(format!("vec0-{tag}-{dims}.db"));
        let fx = match fixture::build(&path, Schema::S2, size, Some(dims)).await {
            Ok(fx) => fx,
            Err(e) => {
                failures += 1;
                log.line(format!("{tag} dims={dims:4} vec0 ERROR {e}"));
                remove_db(&path);
                continue;
            }
        };
        let cx = Cx {
            pool: &fx.pool,
            path: &path,
            story: &fx.story,
            dims,
        };
        for table in tables {
            let res = arm(log, &cx, table).await;
            drop_table(cx.pool).await;
            if let Err(e) = res {
                failures += 1;
                log.line(format!("{tag} dims={dims:4} {} ERROR {e}", table.label()));
            }
        }
        fx.pool.close().await;
        remove_db(&path);
    }
    match failures {
        0 => Ok(()),
        n => Err(format!("{n} {tag} vec0 runs failed")),
    }
}

async fn build_story_table(cx: &Cx<'_>, table: &Table) -> Result<Built, String> {
    let id = &cx.story.id;
    let fill = story_fill(table, id, id, "", 0);
    let built = build_table(cx.pool, cx.path, table, cx.dims, true, &fill).await?;
    let want = story_rows(cx.pool, cx.story, table).await?;
    if built.rows != want {
        return Err(format!("vb holds {} rows, expected {want}", built.rows));
    }
    assert_visible(cx, table).await?;
    Ok(built)
}

/// R1's B arms: the top 50 chunks over the lineage, against A's exact top 50.
pub(crate) async fn r1_vec0(
    log: &mut Log,
    dir: &Path,
    size: &Size,
    dims_list: &[usize],
    chunk_sizes: &[usize],
) -> Result<(), String> {
    let tables = Table::all(chunk_sizes, true);
    story_arm(log, "R1", dir, size, dims_list, &tables, async |log, cx, table| {
        let q = f32_blob(&Rng(R1_SEED ^ cx.dims as u64).normal_vec(cx.dims));
        let expected = exact_top(cx.pool, cx.story, &q, R1_K).await?;
        cx.story.check_ids(&expected)?;
        let built = build_story_table(cx, table).await?;
        let knn = StoryKnn::new(table, cx.story, &q, R1_K);
        let plan = knn.plan(cx.pool).await?;
        let ids = ids_of(&knn.run(cx.pool).await?);
        cx.story.check_ids(&ids)?;
        let found = ids.iter().filter(|id| expected.contains(id)).count();
        let (first, med, max, _) = time_runs(|| async {
            let hits = knn.run(cx.pool).await?;
            cx.story.check_ids(&ids_of(&hits))?;
            Ok(hits.len())
        })
        .await?;
        log.line(format!(
            "R1 dims={:4} {} {} knns={} first={first:.1?} median={med:.1?} max={max:.1?} recall={found}/{}",
            cx.dims,
            table.label(),
            built.describe(),
            knn.statements.len(),
            expected.len()
        ));
        log.line(format!("   plan: {plan}"));
        if ids != expected {
            return Err(format!(
                "the top {R1_K} differs from A's exact top {R1_K}: recall {found}/{}",
                expected.len()
            ));
        }
        Ok(())
    })
    .await
}

/// The first `n` distinct entries in hit order.
fn top_entries(hits: &[Hit], n: usize) -> Vec<String> {
    let mut seen = HashSet::new();
    hits.iter()
        .filter(|h| seen.insert(h.2.as_str()))
        .take(n)
        .map(|h| h.2.clone())
        .collect()
}

/// R2's B arms: the top 60 chunks grouped into at most 20 entries, timing only. Every table must
/// return the same entries.
pub(crate) async fn r2_vec0(
    log: &mut Log,
    dir: &Path,
    size: &Size,
    dims_list: &[usize],
    chunk_sizes: &[usize],
) -> Result<(), String> {
    let tables = Table::all(chunk_sizes, false);
    let mut reference: Option<(usize, Vec<String>)> = None;
    story_arm(log, "R2", dir, size, dims_list, &tables, async |log, cx, table| {
        let q = f32_blob(&Rng(R2_SEED ^ cx.dims as u64).normal_vec(cx.dims));
        let built = build_story_table(cx, table).await?;
        let visible: HashSet<&str> = cx.story.visible_entries.iter().map(String::as_str).collect();
        let knn = StoryKnn::new(table, cx.story, &q, R2_K);
        let check = |hits: &[Hit], entries: &[String]| -> Result<(), String> {
            cx.story.check_ids(&ids_of(hits))?;
            match entries.iter().find(|e| !visible.contains(e.as_str())) {
                Some(e) => Err(format!("entry {e} is not visible")),
                None => Ok(()),
            }
        };
        let plan = knn.plan(cx.pool).await?;
        let hits = knn.run(cx.pool).await?;
        let entries = top_entries(&hits, R2_N);
        check(&hits, &entries)?;
        let (first, med, max, _) = time_runs(|| async {
            let hits = knn.run(cx.pool).await?;
            let entries = top_entries(&hits, R2_N);
            check(&hits, &entries)?;
            Ok(entries.len())
        })
        .await?;
        log.line(format!(
            "R2 dims={:4} {} k={R2_K} knns={} n={R2_N} entries={} {} first={first:.1?} median={med:.1?} max={max:.1?}",
            cx.dims,
            table.label(),
            knn.statements.len(),
            entries.len(),
            built.describe()
        ));
        log.line(format!("   plan: {plan}"));
        match &reference {
            Some((dims, r)) if *dims == cx.dims && *r != entries => {
                Err("the top entries differ from the first table's".into())
            }
            Some((dims, _)) if *dims == cx.dims => Ok(()),
            _ => {
                reference = Some((cx.dims, entries));
                Ok(())
            }
        }
    })
    .await
}

const LORE_JOIN: &str = "entries e
     JOIN search_sources src ON src.lore_id = e.id
     JOIN search_chunks c ON c.source_id = src.id";

/// Every branch's lore: a row per chunk for B1 and B2, per key for B3.
fn lore_fill(table: &Table, story: &str) -> (String, Vec<Arg>) {
    let sql = match table.layout {
        Layout::B1 | Layout::B2 => format!(
            "INSERT INTO vb (rowid, story, branch, embedding)
             SELECT c.id, e.story_id, {}, v.embedding
             FROM {LORE_JOIN} JOIN search_vectors v ON v.key_id = c.key_id AND v.space_id = ?2
             WHERE e.story_id = ?1 ORDER BY c.id",
            table.branch_sql("e.branch_id")
        ),
        Layout::B3 => format!(
            "INSERT INTO vb (rowid, story, embedding)
             SELECT k.key_id, ?1, v.embedding
             FROM (SELECT DISTINCT c.key_id FROM {LORE_JOIN} WHERE e.story_id = ?1) k
             JOIN search_vectors v ON v.key_id = k.key_id AND v.space_id = ?2
             ORDER BY k.key_id"
        ),
    };
    (sql, vec![Arg::Text(story.into()), Arg::Int(fixture::SPACE)])
}

/// R4's lore fixture, with the measured branch's chunk ids and keys mapped to its lore ids.
struct LoreCx<'a> {
    pool: &'a SqlitePool,
    path: &'a Path,
    story: &'a str,
    branch: &'a str,
    docs: &'a [String],
    dims: usize,
    by_chunk: HashMap<i64, String>,
    by_key: HashMap<i64, String>,
}

/// The top 20 docs in the measured branch: scoped by the branch for B1 and B2, by doc ids for B3.
fn lore_knn(table: &Table, cx: &LoreCx<'_>, q: &[u8]) -> Result<(String, Vec<Arg>), String> {
    let mut args = vec![
        Arg::Blob(q.to_vec()),
        Arg::Int(LORE_TOP as i64),
        Arg::Text(cx.story.into()),
    ];
    let sql = match table.layout {
        Layout::B1 | Layout::B2 => {
            args.push(Arg::Text(table.branch_value(Some(cx.branch))));
            "WITH k AS MATERIALIZED (
               SELECT rowid AS id, distance AS d FROM vb
               WHERE embedding MATCH ?1 AND k = ?2 AND story = ?3 AND branch = ?4)
             SELECT src.lore_id, k.d FROM k
             JOIN search_chunks c ON c.id = k.id
             JOIN search_sources src ON src.id = c.source_id
             ORDER BY k.d, src.lore_id"
        }
        Layout::B3 => {
            args.push(Arg::Text(serde_json::to_string(cx.docs).map_err(err)?));
            "WITH vis AS MATERIALIZED (
               SELECT src.lore_id AS lore, c.key_id AS key_id FROM json_each(?4) j
               JOIN search_sources src ON src.lore_id = j.value
               JOIN search_chunks c ON c.source_id = src.id),
             k AS MATERIALIZED (
               SELECT rowid AS key_id, distance AS d FROM vb
               WHERE embedding MATCH ?1 AND k = ?2 AND story = ?3
                 AND rowid IN (SELECT key_id FROM vis))
             SELECT vis.lore, k.d FROM k JOIN vis ON vis.key_id = k.key_id
             ORDER BY k.d, vis.lore"
        }
    };
    Ok((sql.to_owned(), args))
}

/// Near-duplicates as one statement: each of the branch's docs drives a KNN of 4, itself
/// included, within the branch.
fn near_dup_sql(table: &Table, cx: &LoreCx<'_>) -> (String, Vec<Arg>) {
    let mut args = vec![
        Arg::Int(fixture::SPACE),
        Arg::Text(cx.story.into()),
        Arg::Text(cx.branch.into()),
    ];
    let (id, filter) = match table.layout {
        Layout::B1 | Layout::B2 => {
            args.push(Arg::Text(table.branch_value(Some(cx.branch))));
            ("c.id", "n.branch = ?4")
        }
        Layout::B3 => ("c.key_id", "n.rowid IN (SELECT id FROM a)"),
    };
    let sql = format!(
        "WITH a AS MATERIALIZED (
           SELECT {id} AS id, v.embedding AS emb FROM {LORE_JOIN}
           JOIN search_vectors v ON v.key_id = c.key_id AND v.space_id = ?1
           WHERE e.story_id = ?2 AND e.branch_id = ?3)
         SELECT a.id, n.rowid, n.distance FROM a CROSS JOIN vb n
         WHERE n.embedding MATCH a.emb AND n.k = {} AND n.story = ?2 AND {filter}",
        NEIGHBOURS + 1
    );
    (sql, args)
}

type Neighbours = HashMap<String, Vec<String>>;

/// Each doc's nearest 3 others, by lore id; fails on an id outside the branch.
fn neighbours(rows: &[SqliteRow], names: &HashMap<i64, String>) -> Result<Neighbours, String> {
    let mut by: HashMap<i64, Vec<(f64, i64)>> = HashMap::new();
    for r in rows {
        let (a, n, d): (i64, i64, f64) = (r.get(0), r.get(1), r.get(2));
        let found = by.entry(a).or_default();
        if a != n {
            found.push((d, n));
        }
    }
    let name = |id: i64| {
        names
            .get(&id)
            .cloned()
            .ok_or_else(|| format!("{id} is outside the branch: the filter leaks"))
    };
    by.into_iter()
        .map(|(a, mut v)| {
            v.sort_by(|x, y| x.0.total_cmp(&y.0).then(x.1.cmp(&y.1)));
            v.truncate(NEIGHBOURS);
            Ok((
                name(a)?,
                v.into_iter().map(|x| name(x.1)).collect::<Result<_, _>>()?,
            ))
        })
        .collect()
}

/// R4's B arms on the lorebook fixture: the partitioned top 20, against A's, and near-duplicates
/// in SQL. Every table must find the same neighbours.
pub(crate) async fn r4_vec0(
    log: &mut Log,
    dir: &Path,
    size: &Size,
    lore: &Lore,
    dims_list: &[usize],
    chunk_sizes: &[usize],
) -> Result<(), String> {
    let mut failures = 0;
    for &dims in dims_list {
        let path = dir.join(format!("vec0-R4-{dims}.db"));
        let res = match r4::build(&path, size, lore, dims).await {
            Ok(fx) => {
                let res = r4_width(log, &fx, &path, lore, dims, chunk_sizes).await;
                fx.pool.close().await;
                res
            }
            Err(e) => Err(e),
        };
        remove_db(&path);
        match res {
            Ok(n) => failures += n,
            Err(e) => {
                failures += 1;
                log.line(format!("R4 dims={dims:4} vec0 ERROR {e}"));
            }
        }
    }
    match failures {
        0 => Ok(()),
        n => Err(format!("{n} R4 vec0 runs failed")),
    }
}

/// Returns the number of tables that failed.
async fn r4_width(
    log: &mut Log,
    fx: &r4::Fixture,
    path: &Path,
    lore: &Lore,
    dims: usize,
    chunk_sizes: &[usize],
) -> Result<usize, String> {
    let pool = &fx.pool;
    let story = fx.story.id.as_str();
    let q = f32_blob(&Rng(R1_SEED ^ dims as u64).normal_vec(dims));
    let expected: Vec<String> = rows(
        pool,
        &format!(
            "SELECT e.id FROM {LORE_JOIN}
             JOIN search_vectors v ON v.key_id = c.key_id AND v.space_id = ?2
             WHERE e.story_id = ?3 AND e.branch_id = ?4
             ORDER BY vec_distance_cosine(v.embedding, ?1), e.id LIMIT ?5"
        ),
        &[
            Arg::Blob(q.clone()),
            Arg::Int(fixture::SPACE),
            Arg::Text(story.into()),
            Arg::Text(fx.branch.clone()),
            Arg::Int(LORE_TOP as i64),
        ],
    )
    .await?
    .iter()
    .map(|r| r.get(0))
    .collect();
    let ids = rows(
        pool,
        &format!(
            "SELECT c.id, c.key_id, e.id FROM {LORE_JOIN} WHERE e.story_id = ?1 AND e.branch_id = ?2"
        ),
        &[Arg::Text(story.into()), Arg::Text(fx.branch.clone())],
    )
    .await?;
    let cx = LoreCx {
        pool,
        path,
        story,
        branch: &fx.branch,
        docs: &fx.branch_docs,
        dims,
        by_chunk: ids.iter().map(|r| (r.get(0), r.get(2))).collect(),
        by_key: ids.iter().map(|r| (r.get(1), r.get(2))).collect(),
    };
    log.line(format!(
        "R4 dims={dims:4} vec0 lore_docs={} copies={} lore_chunks={} A's lore vectors={} (one per key)",
        lore.docs,
        lore.copies,
        lore.docs * (lore.copies + 1),
        mb((lore.docs * dims * 4) as i128)
    ));
    let mut failures = 0;
    let mut reference: Option<Neighbours> = None;
    for table in Table::all(chunk_sizes, false) {
        let res = r4_table(log, &cx, &table, lore, &q, &expected, &mut reference).await;
        drop_table(pool).await;
        if let Err(e) = res {
            failures += 1;
            log.line(format!("R4 dims={dims:4} {} ERROR {e}", table.label()));
        }
    }
    Ok(failures)
}

async fn r4_table(
    log: &mut Log,
    cx: &LoreCx<'_>,
    table: &Table,
    lore: &Lore,
    q: &[u8],
    expected: &[String],
    reference: &mut Option<Neighbours>,
) -> Result<(), String> {
    let label = format!("R4 dims={:4} {}", cx.dims, table.label());
    let built = build_table(
        cx.pool,
        cx.path,
        table,
        cx.dims,
        false,
        &lore_fill(table, cx.story),
    )
    .await?;
    let want = match table.layout {
        Layout::B3 => lore.docs,
        Layout::B1 | Layout::B2 => lore.docs * (lore.copies + 1),
    };
    if built.rows != want as i64 {
        return Err(format!("vb holds {} rows, expected {want}", built.rows));
    }
    log.line(format!("{label} {}", built.describe()));

    let (sql, args) = lore_knn(table, cx, q)?;
    let fetch = || async {
        let got: Vec<String> = rows(cx.pool, &sql, &args)
            .await?
            .iter()
            .map(|r| r.get(0))
            .collect();
        match got == expected {
            true => Ok(got.len()),
            false => Err(format!(
                "top {LORE_TOP} {got:?} differs from A's {expected:?}"
            )),
        }
    };
    let plan_knn = plan(cx.pool, &sql, &args).await?;
    fetch().await?;
    let (first, med, max, n) = time_runs(fetch).await?;
    let scope = match table.layout {
        Layout::B3 => "docIds",
        Layout::B1 | Layout::B2 => "branch",
    };
    log.line(format!(
        "{label} semantic scope={scope} rows={n} first={first:.1?} median={med:.1?} max={max:.1?} (same top {LORE_TOP} as A)"
    ));
    log.line(format!("   plan: {plan_knn}"));

    let (sql, args) = near_dup_sql(table, cx);
    let names = match table.layout {
        Layout::B3 => &cx.by_key,
        Layout::B1 | Layout::B2 => &cx.by_chunk,
    };
    let plan_dup = plan(cx.pool, &sql, &args).await?;
    let found = neighbours(&rows(cx.pool, &sql, &args).await?, names)?;
    if found.len() != cx.docs.len() || found.values().any(|v| v.len() != NEIGHBOURS) {
        return Err(format!(
            "near-dup: {} docs with neighbours, expected {} with {NEIGHBOURS} each",
            found.len(),
            cx.docs.len()
        ));
    }
    for k in 0..r4::PLANTED {
        let (doc, twin) = (&cx.docs[2 * k], &cx.docs[2 * k + 1]);
        if found[doc].first() != Some(twin) {
            return Err(format!(
                "near-dup: planted pair {doc} found {:?} as nearest",
                found[doc].first()
            ));
        }
    }
    let (first, med, max, _) =
        time_runs(|| async { Ok(neighbours(&rows(cx.pool, &sql, &args).await?, names)?.len()) })
            .await?;
    let n = cx.docs.len();
    log.line(format!(
        "{label} near-dup sql knns={n} k={} pairs={} first={first:.1?} median={med:.1?} max={max:.1?} planted={}/{}",
        NEIGHBOURS + 1,
        n * n,
        r4::PLANTED,
        r4::PLANTED
    ));
    log.line(format!("   plan: {plan_dup}"));
    match reference {
        Some(r) if *r != found => Err("near-dup: neighbours differ from the first table's".into()),
        Some(_) => Ok(()),
        None => {
            *reference = Some(found);
            Ok(())
        }
    }
}

/// Re-ids per table, as in A's R5: the second moves the first's copy.
const ROUNDS: usize = 2;
const OFFSET: i64 = 10_000_000;

/// R5's B arm: the vec0 rows a sync replace moves. Each round copies the story's rows out of the
/// cache under a new story id, branch ids and chunk ids, and deletes the old partition's rows,
/// in one transaction.
pub(crate) async fn r5_vec0(
    log: &mut Log,
    dir: &Path,
    size: &Size,
    dims_list: &[usize],
    chunk_sizes: &[usize],
) -> Result<(), String> {
    let tables = Table::all(chunk_sizes, false);
    story_arm(log, "R5", dir, size, dims_list, &tables, async |log, cx, table| {
        let label = format!("R5 dims={:4} {}", cx.dims, table.label());
        let built = build_story_table(cx, table).await?;
        let want = built.rows;
        log.line(format!("{label} first copy {}", built.describe()));
        let source = cx.story.id.clone();
        let mut current = source.clone();
        for round in 1..=ROUNDS {
            let target = format!("r{round}-{source}");
            let fill = story_fill(
                table,
                &source,
                &target,
                &format!("r{round}-"),
                round as i64 * OFFSET,
            );
            let delete = (
                "DELETE FROM vb WHERE story = ?1".to_owned(),
                vec![Arg::Text(current.clone())],
            );
            // B3's rowids are its keys, which the copy keeps, so its old rows go first.
            let (steps, copy_first) = match table.layout {
                Layout::B3 => ([&delete, &fill], false),
                Layout::B1 | Layout::B2 => ([&fill, &delete], true),
            };
            let before = r5::disk(cx.pool, cx.path).await?;
            let start = Instant::now();
            let mut tx = cx.pool.begin().await.map_err(err)?;
            let mut at = Vec::new();
            for (sql, args) in steps {
                query(sql, args).execute(&mut *tx).await.map_err(err)?;
                at.push(start.elapsed());
            }
            tx.commit().await.map_err(err)?;
            let total = start.elapsed();
            let after = r5::disk(cx.pool, cx.path).await?;
            let (copy, delete) = match copy_first {
                true => (at[0], at[1] - at[0]),
                false => (at[1] - at[0], at[0]),
            };
            let in_story = async |s: String| {
                count(cx.pool, "SELECT count(*) FROM vb WHERE story = ?1", &[Arg::Text(s)]).await
            };
            let got = (
                in_story(target.clone()).await?,
                in_story(current.clone()).await?,
                count(cx.pool, "SELECT count(*) FROM vb_rowids", &[]).await?,
            );
            if got != (want, 0, want) {
                return Err(format!(
                    "round {round}: (new, old, all) rows {got:?}, expected ({want}, 0, {want})"
                ));
            }
            log.line(format!(
                "{label} round={round} rows={want} time={total:.1?} copy={copy:.1?} delete={delete:.1?} \
                 commit={:.1?} file={} live={} free={:.1}MB",
                total - at[1],
                mb(after.file as i128 - before.file as i128),
                mb(after.live as i128 - before.live as i128),
                after.free as f64 / 1e6,
            ));
            current = target;
        }
        Ok(())
    })
    .await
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

    fn dir(name: &str) -> std::path::PathBuf {
        let dir = super::super::tests::scratch_dir().join(name);
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    // chunk_size 8 puts several chunks in every partition, so the merges cross chunk boundaries.
    const SMALL_CHUNKS: [usize; 2] = [8, 64];
    const FULL_CHUNKS: [usize; 2] = [64, 256];

    #[tokio::test]
    async fn r1_vec0_small() {
        register();
        let dir = dir("aventura-spike-vec0-r1-small");
        r1_vec0(&mut stderr_log(), &dir, &Size::SMALL, &[8], &SMALL_CHUNKS)
            .await
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    // `cargo test --release search_spike::vec0::tests::r1_vec0_full -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn r1_vec0_full() {
        register();
        let dir = dir("aventura-spike-vec0-r1");
        r1_vec0(
            &mut stderr_log(),
            &dir,
            &Size::FULL,
            &[256, 1024, 3072],
            &FULL_CHUNKS,
        )
        .await
        .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn r2_vec0_small() {
        register();
        let dir = dir("aventura-spike-vec0-r2-small");
        r2_vec0(&mut stderr_log(), &dir, &Size::SMALL, &[8], &SMALL_CHUNKS)
            .await
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    // `cargo test --release search_spike::vec0::tests::r2_vec0_full -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn r2_vec0_full() {
        register();
        let dir = dir("aventura-spike-vec0-r2");
        r2_vec0(
            &mut stderr_log(),
            &dir,
            &Size::FULL,
            &[256, 1024, 3072],
            &FULL_CHUNKS,
        )
        .await
        .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn r4_vec0_small() {
        register();
        let dir = dir("aventura-spike-vec0-r4-small");
        r4_vec0(
            &mut stderr_log(),
            &dir,
            &Size::SMALL,
            &Lore::SMALL,
            &[8],
            &SMALL_CHUNKS,
        )
        .await
        .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    // `cargo test --release search_spike::vec0::tests::r4_vec0_full -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn r4_vec0_full() {
        register();
        let dir = dir("aventura-spike-vec0-r4");
        r4_vec0(
            &mut stderr_log(),
            &dir,
            &Size::FULL,
            &Lore::FULL,
            &[256, 1024],
            &FULL_CHUNKS,
        )
        .await
        .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn r5_vec0_small() {
        register();
        let dir = dir("aventura-spike-vec0-r5-small");
        r5_vec0(&mut stderr_log(), &dir, &Size::SMALL, &[8], &SMALL_CHUNKS)
            .await
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    // `cargo test --release search_spike::vec0::tests::r5_vec0_full -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn r5_vec0_full() {
        register();
        let dir = dir("aventura-spike-vec0-r5");
        r5_vec0(
            &mut stderr_log(),
            &dir,
            &Size::FULL,
            &[1024, 3072],
            &FULL_CHUNKS,
        )
        .await
        .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
