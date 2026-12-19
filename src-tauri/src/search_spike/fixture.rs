//! The branched story the retrieval checks share: a lineage of main, A (forked from main) and B
//! (forked from A), hidden tails on main and A past their forks, and sibling branches that reuse
//! the lineage's positions.

use std::ops::RangeInclusive;

use sqlx::Row;
use sqlx::sqlite::{Sqlite, SqliteArguments};

use super::*;

#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Schema {
    /// 01's `search_entries` → `search_chunks.entry_id`.
    S1,
    /// `search_sources` → `search_chunks.source_id`.
    S2,
}

impl Schema {
    pub(crate) fn name(self) -> &'static str {
        match self {
            Self::S1 => "S1",
            Self::S2 => "S2",
        }
    }

    /// 049 with the story `scope` column and `prefix = '3'` in both forms, plus 050.
    pub(crate) fn ddl(self) -> String {
        let ddl_049 = match self {
            Self::S1 => ddl_049_scoped(Some("3")),
            Self::S2 => ddl_049_sources(Some("3")),
        };
        format!("{ddl_049}\n{}", ddl_050())
    }

    /// `story_entries se` joined to its chunks `c`.
    pub(crate) fn chunk_join(self) -> &'static str {
        match self {
            Self::S1 => "story_entries se JOIN search_chunks c ON c.entry_id = se.id",
            Self::S2 => {
                "story_entries se
                 JOIN search_sources src ON src.entry_id = se.id
                 JOIN search_chunks c ON c.source_id = src.id"
            }
        }
    }

    /// [`Self::chunk_join`], or with `pinned` the visible entries as one `UNION ALL` range scan
    /// per segment (`story` and segment binds as in the ORed predicate), joined in that order.
    /// It doesn't depend on the planner choosing the OR optimization.
    pub(crate) fn chunk_join_for(
        self,
        pinned: bool,
        story: usize,
        first: usize,
        segments: usize,
    ) -> String {
        if !pinned {
            return self.chunk_join().to_owned();
        }
        let union = (0..segments)
            .map(|i| {
                let b = first + 2 * i;
                format!(
                    "SELECT id, story_id, branch_id, position FROM story_entries
                     WHERE story_id = ?{story} AND branch_id IS ?{b} AND position <= ?{}",
                    b + 1
                )
            })
            .collect::<Vec<_>>()
            .join(" UNION ALL ");
        match self {
            Self::S1 => format!("({union}) se CROSS JOIN search_chunks c ON c.entry_id = se.id"),
            Self::S2 => format!(
                "({union}) se
                 CROSS JOIN search_sources src ON src.entry_id = se.id
                 CROSS JOIN search_chunks c ON c.source_id = src.id"
            ),
        }
    }

    /// `search_chunks_fts` joined to its chunks `c` and their `story_entries se`.
    pub(crate) fn fts_join(self) -> &'static str {
        match self {
            Self::S1 => {
                "search_chunks_fts
                 JOIN search_chunks c ON c.id = search_chunks_fts.rowid
                 JOIN story_entries se ON se.id = c.entry_id"
            }
            Self::S2 => {
                "search_chunks_fts
                 JOIN search_chunks c ON c.id = search_chunks_fts.rowid
                 JOIN search_sources src ON src.id = c.source_id
                 JOIN story_entries se ON se.id = src.entry_id"
            }
        }
    }
}

/// Entry counts; chunks follow a 3, 3, 4 pattern per segment, so 3,000 entries are 10,000 chunks.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) struct Size {
    /// Visible entries, split 40/30/30 over main, A and B.
    pub(crate) lineage_entries: usize,
    /// Hidden entries on main past A's fork, and on A past B's.
    pub(crate) tail_entries: usize,
    pub(crate) siblings: usize,
    pub(crate) sibling_entries: usize,
    pub(crate) words: usize,
}

impl Size {
    pub(crate) const FULL: Self = Self {
        lineage_entries: 3_000,
        tail_entries: 300,
        siblings: 10,
        sibling_entries: 300,
        words: 120,
    };

    #[cfg(test)]
    pub(crate) const SMALL: Self = Self {
        lineage_entries: 60,
        tail_entries: 15,
        siblings: 3,
        sibling_entries: 30,
        words: 12,
    };

    fn split(&self) -> [usize; 3] {
        let main = self.lineage_entries * 2 / 5;
        let a = self.lineage_entries * 3 / 10;
        [main, a, self.lineage_entries - main - a]
    }

    pub(crate) fn visible_chunks(&self) -> usize {
        self.split().iter().map(|&n| chunks_for(n)).sum()
    }

    pub(crate) fn hidden_chunks(&self) -> usize {
        2 * chunks_for(self.tail_entries) + self.siblings * chunks_for(self.sibling_entries)
    }
}

fn chunks_per_entry(i: usize) -> usize {
    if i % 3 == 2 { 4 } else { 3 }
}

fn chunks_for(entries: usize) -> usize {
    (0..entries).map(chunks_per_entry).sum()
}

/// One lineage segment: `branch_id IS ? AND position <= ?`, inclusive. Main is `None`; the leaf's
/// bound is `i64::MAX`.
#[derive(Clone, Debug)]
pub(crate) struct Segment {
    pub(crate) branch_id: Option<String>,
    pub(crate) max_position: i64,
}

/// 01's visibility form for `segments` segments: one fixed, parameter-bound predicate per segment,
/// ORed, numbered from `?{first}`. Binds go in with [`bind_segments`].
pub(crate) fn segment_predicate(first: usize, segments: usize) -> String {
    let terms: Vec<String> = (0..segments)
        .map(|i| {
            let b = first + 2 * i;
            format!("(se.branch_id IS ?{b} AND se.position <= ?{})", b + 1)
        })
        .collect();
    format!("({})", terms.join(" OR "))
}

pub(crate) fn bind_segments<'q>(
    mut q: sqlx::query::Query<'q, Sqlite, SqliteArguments>,
    segments: &[Segment],
) -> sqlx::query::Query<'q, Sqlite, SqliteArguments> {
    for s in segments {
        q = q.bind(s.branch_id.clone()).bind(s.max_position);
    }
    q
}

/// Planner statistics a timed query runs under. The app never runs `ANALYZE`, so `None` is what
/// ships; `Analyze` shows what statistics would change.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Stats {
    None,
    Analyze,
}

impl Stats {
    /// In run order: `ANALYZE` can't be undone on a database.
    pub(crate) const BOTH: [Self; 2] = [Self::None, Self::Analyze];

    pub(crate) fn name(self) -> &'static str {
        match self {
            Self::None => "stats=none",
            Self::Analyze => "stats=analyze",
        }
    }
}

/// The semantic arms' runs, in order: as built, as built with the segment scans written out in SQL
/// ([`Schema::chunk_join_for`]), then after `ANALYZE`. Single-story fixtures give `ANALYZE`
/// unrealistic statistics, so the second run is the one that shows the intended plan's cost.
pub(crate) const SEMANTIC_RUNS: [(Stats, bool); 3] = [
    (Stats::None, false),
    (Stats::None, true),
    (Stats::Analyze, false),
];

pub(crate) fn run_name(stats: Stats, pinned: bool) -> &'static str {
    if pinned {
        "stats=none union"
    } else {
        stats.name()
    }
}

/// The join to `search_vectors`, which the union form keeps innermost.
pub(crate) fn vec_join(pinned: bool) -> &'static str {
    if pinned { "CROSS JOIN" } else { "JOIN" }
}

/// Runs `ANALYZE` and returns how long it took. It expires prepared statements, so cached
/// queries re-plan on their next run.
pub(crate) async fn analyze(pool: &SqlitePool) -> Result<Duration, String> {
    let t = Instant::now();
    sqlx::query("ANALYZE").execute(pool).await.map_err(err)?;
    Ok(t.elapsed())
}

/// The EXPLAIN QUERY PLAN details of `q`, whose SQL must start with `EXPLAIN QUERY PLAN`.
pub(crate) async fn plan(
    pool: &SqlitePool,
    q: sqlx::query::Query<'_, Sqlite, SqliteArguments>,
) -> Result<String, String> {
    Ok(q.fetch_all(pool)
        .await
        .map_err(err)?
        .iter()
        .map(|r| r.get::<String, _>(3))
        .collect::<Vec<_>>()
        .join(" | "))
}

#[cfg(test)]
pub(crate) struct Words {
    pub(crate) rare: &'static str,
    pub(crate) common: String,
    pub(crate) mid: String,
}

pub(crate) struct Story {
    pub(crate) id: String,
    pub(crate) scope: String,
    /// Main, A, B, in lineage order.
    pub(crate) segments: Vec<Segment>,
    pub(crate) visible_chunks: usize,
    /// Visible entries in position order.
    pub(crate) visible_entries: Vec<String>,
    /// Visible chunks are inserted first, so their ids are exactly this range.
    pub(crate) visible_ids: RangeInclusive<i64>,
    pub(crate) hidden_chunks: usize,
}

impl Story {
    pub(crate) fn predicate(&self, first: usize) -> String {
        segment_predicate(first, self.segments.len())
    }

    pub(crate) fn bind<'q>(
        &self,
        q: sqlx::query::Query<'q, Sqlite, SqliteArguments>,
    ) -> sqlx::query::Query<'q, Sqlite, SqliteArguments> {
        bind_segments(q, &self.segments)
    }

    /// Fails on any chunk id outside the visible set (a sibling's or a tail's).
    pub(crate) fn check_ids(&self, ids: &[i64]) -> Result<(), String> {
        match ids.iter().find(|id| !self.visible_ids.contains(id)) {
            Some(id) => Err(format!(
                "chunk {id} is not visible (visible ids {:?}): the predicate leaks",
                self.visible_ids
            )),
            None => Ok(()),
        }
    }

    /// Counts the chunks the predicate admits through `schema`'s join, and through
    /// `search_vectors` too when `space` is given, and fails unless it is exactly the visible set.
    pub(crate) async fn assert_visible(
        &self,
        pool: &SqlitePool,
        schema: Schema,
        space: Option<i64>,
    ) -> Result<(), String> {
        let (vectors, first) = match space {
            Some(_) => (
                "JOIN search_vectors v ON v.key_id = c.key_id AND v.space_id = ?2",
                3,
            ),
            None => ("", 2),
        };
        let sql = format!(
            "SELECT count(*), min(c.id), max(c.id) FROM {} {vectors}
             WHERE se.story_id = ?1 AND {}",
            schema.chunk_join(),
            self.predicate(first)
        );
        let mut q = sqlx::query(AssertSqlSafe(sql)).bind(&self.id);
        if let Some(space) = space {
            q = q.bind(space);
        }
        let row = self.bind(q).fetch_one(pool).await.map_err(err)?;
        let (n, lo, hi): (i64, Option<i64>, Option<i64>) = (row.get(0), row.get(1), row.get(2));
        if n as usize != self.visible_chunks
            || lo.zip(hi).map(|(lo, hi)| lo..=hi) != Some(self.visible_ids.clone())
        {
            return Err(format!(
                "predicate admits {n} chunks ({lo:?}..={hi:?}), expected {} ({:?})",
                self.visible_chunks, self.visible_ids
            ));
        }
        Ok(())
    }
}

pub(crate) async fn create_schema(pool: &SqlitePool, schema: Schema) -> Result<(), String> {
    sqlx::raw_sql(AssertSqlSafe(schema.ddl()))
        .execute(pool)
        .await
        .map_err(err)?;
    Ok(())
}

async fn next_id(pool: &SqlitePool, table: &str) -> Result<i64, String> {
    sqlx::query_scalar(AssertSqlSafe(format!(
        "SELECT coalesce(max(id), 0) + 1 FROM {table}"
    )))
    .fetch_one(pool)
    .await
    .map_err(err)
}

/// Seeds one branched story with chunk text but no vectors; see [`fill_vectors`]. Callable more
/// than once on a pool, for a library of stories.
pub(crate) async fn seed_story(
    pool: &SqlitePool,
    schema: Schema,
    story: &str,
    size: &Size,
    zipf: &Zipf,
    rng: &mut Rng,
) -> Result<Story, String> {
    let [main_n, a_n, b_n] = size.split();
    let branch_a = format!("{story}-A");
    let branch_b = format!("{story}-B");
    let scope = scope_token(story);
    let fork_a = main_n as i64 - 1;
    let fork_b = fork_a + a_n as i64;
    let lineage_end = fork_b + b_n as i64;
    // The lineage entry at a position: main up to A's fork, then A up to B's, then B.
    let lineage_at = |p: i64| -> (Option<&str>, String) {
        if p <= fork_a {
            (None, format!("{story}-m{p}"))
        } else if p <= fork_b {
            (Some(branch_a.as_str()), format!("{story}-a{p}"))
        } else {
            (Some(branch_b.as_str()), format!("{story}-b{p}"))
        }
    };

    let mut writer = Writer {
        schema,
        story,
        scope: &scope,
        zipf,
        words: size.words,
        chunk: next_id(pool, "search_chunks").await?,
        key: next_id(pool, "search_vector_keys").await?,
    };
    let first_visible = writer.chunk;
    let mut tx = pool.begin().await.map_err(err)?;
    sqlx::query(
        "INSERT OR IGNORE INTO stories (id, title, created_at, updated_at) VALUES (?, 't', 0, 0)",
    )
    .bind(story)
    .execute(&mut *tx)
    .await
    .map_err(err)?;
    let mut branches = vec![
        (branch_a.clone(), None, lineage_at(fork_a).1),
        (
            branch_b.clone(),
            Some(branch_a.clone()),
            lineage_at(fork_b).1,
        ),
    ];
    // Sibling i forks from the lineage at a spread of positions, so siblings overlap every
    // segment's position range.
    let sibling_forks: Vec<i64> = (0..size.siblings)
        .map(|i| (i as i64 * lineage_end) / size.siblings.max(1) as i64)
        .collect();
    for (i, &p) in sibling_forks.iter().enumerate() {
        let (parent, fork_entry) = lineage_at(p);
        branches.push((
            format!("{story}-S{i}"),
            parent.map(str::to_owned),
            fork_entry,
        ));
    }
    for (id, parent, fork_entry) in &branches {
        sqlx::query(
            "INSERT INTO branches (id, story_id, name, parent_branch_id, fork_entry_id, created_at)
             VALUES (?, ?, ?, ?, ?, 0)",
        )
        .bind(id)
        .bind(story)
        .bind(id)
        .bind(parent)
        .bind(fork_entry)
        .execute(&mut *tx)
        .await
        .map_err(err)?;
    }

    let mut visible_entries = Vec::with_capacity(size.lineage_entries);
    for (start, n) in [(0, main_n), (fork_a + 1, a_n), (fork_b + 1, b_n)] {
        for i in 0..n {
            let p = start + i as i64;
            let (branch, id) = lineage_at(p);
            writer
                .entry(&mut tx, rng, &id, branch, p, chunks_per_entry(i))
                .await?;
            visible_entries.push(id);
        }
    }
    let visible_chunks = (writer.chunk - first_visible) as usize;
    if visible_chunks != size.visible_chunks() {
        return Err(format!(
            "seeded {visible_chunks} visible chunks, expected {}",
            size.visible_chunks()
        ));
    }
    let visible_ids = first_visible..=writer.chunk - 1;

    for (branch, start, tag) in [
        (None, fork_a + 1, "mt"),
        (Some(branch_a.as_str()), fork_b + 1, "at"),
    ] {
        for i in 0..size.tail_entries {
            let p = start + i as i64;
            let id = format!("{story}-{tag}{p}");
            writer
                .entry(&mut tx, rng, &id, branch, p, chunks_per_entry(i))
                .await?;
        }
    }
    for (s, &fork) in sibling_forks.iter().enumerate() {
        let branch = format!("{story}-S{s}");
        for i in 0..size.sibling_entries {
            let p = fork + 1 + i as i64;
            let id = format!("{story}-s{s}-{p}");
            writer
                .entry(&mut tx, rng, &id, Some(&branch), p, chunks_per_entry(i))
                .await?;
        }
    }
    tx.commit().await.map_err(err)?;
    let hidden_chunks = (writer.chunk - 1 - *visible_ids.end()) as usize;
    if hidden_chunks != size.hidden_chunks() {
        return Err(format!(
            "seeded {hidden_chunks} hidden chunks, expected {}",
            size.hidden_chunks()
        ));
    }

    Ok(Story {
        id: story.to_owned(),
        scope,
        segments: vec![
            Segment {
                branch_id: None,
                max_position: fork_a,
            },
            Segment {
                branch_id: Some(branch_a),
                max_position: fork_b,
            },
            Segment {
                branch_id: Some(branch_b),
                max_position: i64::MAX,
            },
        ],
        visible_chunks,
        visible_entries,
        visible_ids,
        hidden_chunks,
    })
}

/// The story's `scope` value in the chunk table and its FTS.
pub(crate) fn scope_token(story: &str) -> String {
    format!("st{:032x}", story_hash(story))
}

/// Seeds one story with no branches: `entries` entries on main, 3 chunks each, as slice 0's
/// lexical library does. Its scope token is derived from `story` as [`seed_story`]'s is.
pub(crate) async fn seed_flat_story(
    pool: &SqlitePool,
    schema: Schema,
    story: &str,
    entries: usize,
    words: usize,
    zipf: &Zipf,
    rng: &mut Rng,
) -> Result<(), String> {
    let scope = scope_token(story);
    let mut writer = Writer {
        schema,
        story,
        scope: &scope,
        zipf,
        words,
        chunk: next_id(pool, "search_chunks").await?,
        key: next_id(pool, "search_vector_keys").await?,
    };
    let mut tx = pool.begin().await.map_err(err)?;
    sqlx::query("INSERT INTO stories (id, title, created_at, updated_at) VALUES (?, 't', 0, 0)")
        .bind(story)
        .execute(&mut *tx)
        .await
        .map_err(err)?;
    for e in 0..entries {
        let id = format!("{story}-e{e}");
        writer.entry(&mut tx, rng, &id, None, e as i64, 3).await?;
    }
    tx.commit().await.map_err(err)
}

/// A word near the log-midpoint of the Zipf ranks: its rank, the word, and the share of
/// `words`-word chunks expected to hold it. The middle rank itself is rarer than [`RARE_WORD`].
pub(crate) fn mid_frequency_word(zipf: &Zipf, words: usize) -> (usize, String, f64) {
    let rank = (zipf.vocab.len() as f64).sqrt().round() as usize;
    let p = (zipf.cdf[rank - 1] - zipf.cdf[rank - 2]) / zipf.cdf[zipf.cdf.len() - 1];
    let share = 1.0 - (1.0 - p).powi(words as i32);
    (rank, zipf.vocab[rank - 1].clone(), share)
}

fn story_hash(story: &str) -> u128 {
    story.bytes().fold(0xcbf2_9ce4_8422_2325u128, |h, b| {
        (h ^ b as u128).wrapping_mul(0x0100_0000_01b3)
    })
}

struct Writer<'a> {
    schema: Schema,
    story: &'a str,
    scope: &'a str,
    zipf: &'a Zipf,
    words: usize,
    chunk: i64,
    key: i64,
}

impl Writer<'_> {
    /// One entry, its index row and `chunks` chunks, each with its own key.
    async fn entry(
        &mut self,
        tx: &mut sqlx::SqliteConnection,
        rng: &mut Rng,
        id: &str,
        branch: Option<&str>,
        position: i64,
        chunks: usize,
    ) -> Result<(), String> {
        sqlx::query(
            "INSERT INTO story_entries (id, story_id, type, content, position, created_at, branch_id)
             VALUES (?, ?, 'narration', 'x', ?, 0, ?)",
        )
        .bind(id)
        .bind(self.story)
        .bind(position)
        .bind(branch)
        .execute(&mut *tx)
        .await
        .map_err(err)?;
        let source: Option<i64> = match self.schema {
            Schema::S1 => {
                sqlx::query("INSERT INTO search_entries (entry_id, index_version) VALUES (?, 1)")
                    .bind(id)
                    .execute(&mut *tx)
                    .await
                    .map_err(err)?;
                None
            }
            Schema::S2 => Some(
                sqlx::query_scalar(
                    "INSERT INTO search_sources (entry_id, index_version) VALUES (?, 1) RETURNING id",
                )
                .bind(id)
                .fetch_one(&mut *tx)
                .await
                .map_err(err)?,
            ),
        };
        let column = if source.is_some() {
            "source_id"
        } else {
            "entry_id"
        };
        for ordinal in 0..chunks {
            let text = self.zipf.chunk(rng, self.words);
            sqlx::query("INSERT INTO search_vector_keys (id, hash) VALUES (?, ?)")
                .bind(self.key)
                .bind(self.key.to_le_bytes().to_vec())
                .execute(&mut *tx)
                .await
                .map_err(err)?;
            let q = sqlx::query(AssertSqlSafe(format!(
                "INSERT INTO search_chunks (id, {column}, ordinal, text, key_id, scope)
                 VALUES (?, ?, ?, ?, ?, ?)"
            )))
            .bind(self.chunk);
            let q = match source {
                Some(source) => q.bind(source),
                None => q.bind(id),
            };
            q.bind(ordinal as i64)
                .bind(text)
                .bind(self.key)
                .bind(self.scope)
                .execute(&mut *tx)
                .await
                .map_err(err)?;
            self.chunk += 1;
            self.key += 1;
        }
        Ok(())
    }
}

/// The measured space's id in `search_vectors`; [`fill_vectors`]'s second space is 2.
pub(crate) const SPACE: i64 = 1;

/// Writes a `dims`-wide vector for every key into space 1 and, when `second` is given, one of that
/// width into space 2, alternating per batch of keys as a background fill would. Seeded by `dims`,
/// so S1 and S2 fixtures built alike hold identical vectors.
pub(crate) async fn fill_vectors(
    pool: &SqlitePool,
    dims: usize,
    second: Option<usize>,
) -> Result<(), String> {
    sqlx::query("INSERT INTO embedding_spaces VALUES (1, 'bench', 'wide', '1', ?, 0)")
        .bind(dims as i64)
        .execute(pool)
        .await
        .map_err(err)?;
    let mut spaces = vec![(SPACE, dims)];
    if let Some(width) = second {
        sqlx::query("INSERT INTO embedding_spaces VALUES (2, 'bench', 'local', '1', ?, 0)")
            .bind(width as i64)
            .execute(pool)
            .await
            .map_err(err)?;
        spaces.push((2, width));
    }
    let keys: Vec<i64> = sqlx::query_scalar("SELECT id FROM search_vector_keys ORDER BY id")
        .fetch_all(pool)
        .await
        .map_err(err)?;
    let mut rng = Rng(0x9E37_79B9_7F4A_7C15 ^ dims as u64);
    let mut tx = pool.begin().await.map_err(err)?;
    for batch in keys.chunks(R8_BATCH) {
        for &(space, width) in &spaces {
            for &k in batch {
                sqlx::query(
                    "INSERT INTO search_vectors (key_id, space_id, embedding) VALUES (?, ?, ?)",
                )
                .bind(k)
                .bind(space)
                .bind(f32_blob(&rng.normal_vec(width)))
                .execute(&mut *tx)
                .await
                .map_err(err)?;
            }
        }
    }
    tx.commit().await.map_err(err)?;
    Ok(())
}

pub(crate) struct Fixture {
    pub(crate) pool: SqlitePool,
    pub(crate) story: Story,
    #[cfg(test)]
    pub(crate) words: Words,
}

/// A fresh database at `path` holding one branched story `s0` on `schema`, with vectors in space 1
/// at `dims` (and R8's 256-dim second space) when `dims` is given.
pub(crate) async fn build(
    path: &Path,
    schema: Schema,
    size: &Size,
    dims: Option<usize>,
) -> Result<Fixture, String> {
    let pool = fresh_pool(path).await?;
    create_schema(&pool, schema).await?;
    let zipf = Zipf::new(&mut Rng(42));
    let story = seed_story(&pool, schema, "s0", size, &zipf, &mut Rng(7)).await?;
    if let Some(dims) = dims {
        fill_vectors(&pool, dims, Some(R8_SECOND_DIMS)).await?;
    }
    Ok(Fixture {
        pool,
        story,
        #[cfg(test)]
        words: Words {
            rare: RARE_WORD,
            common: zipf.vocab[0].clone(),
            mid: zipf.mid_word(),
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn full_size_is_ten_thousand_visible_chunks() {
        assert_eq!(Size::FULL.visible_chunks(), 10_000);
        assert_eq!(Size::FULL.hidden_chunks(), 12_000);
        assert_eq!(
            segment_predicate(4, 2),
            "((se.branch_id IS ?4 AND se.position <= ?5) OR (se.branch_id IS ?6 AND se.position <= ?7))"
        );
    }

    // The fixture admits exactly the lineage, and each term of the predicate is load-bearing.
    #[tokio::test]
    async fn fixture_visibility() {
        register();
        let dir = super::super::tests::scratch_dir().join("aventura-spike-fixture");
        std::fs::create_dir_all(&dir).unwrap();
        for schema in [Schema::S1, Schema::S2] {
            let path = dir.join(format!("fixture-{}.db", schema.name()));
            let fx = build(&path, schema, &Size::SMALL, Some(8)).await.unwrap();
            let story = &fx.story;
            assert_eq!(story.visible_chunks, Size::SMALL.visible_chunks());
            assert_eq!(story.visible_entries.len(), Size::SMALL.lineage_entries);
            assert_eq!(story.hidden_chunks, Size::SMALL.hidden_chunks());
            story.assert_visible(&fx.pool, schema, None).await.unwrap();
            story
                .assert_visible(&fx.pool, schema, Some(SPACE))
                .await
                .unwrap();

            let count = |pred: &str| {
                format!(
                    "SELECT count(*) FROM {} WHERE se.story_id = 's0' AND {pred}",
                    schema.chunk_join()
                )
            };
            let all = Size::SMALL.visible_chunks() + Size::SMALL.hidden_chunks();
            let story_only: i64 = sqlx::query_scalar(AssertSqlSafe(count("1")))
                .fetch_one(&fx.pool)
                .await
                .unwrap();
            assert_eq!(story_only as usize, all);
            // Without the position bounds the tails leak; without branch_id the siblings do.
            let no_bounds = "(se.branch_id IS NULL OR se.branch_id IN ('s0-A', 's0-B'))";
            let unbounded: i64 = sqlx::query_scalar(AssertSqlSafe(count(no_bounds)))
                .fetch_one(&fx.pool)
                .await
                .unwrap();
            assert_eq!(
                unbounded as usize,
                story.visible_chunks + 2 * chunks_for(Size::SMALL.tail_entries)
            );
            let max = story.segments[1].max_position;
            let positions_only: i64 =
                sqlx::query_scalar(AssertSqlSafe(count(&format!("se.position <= {max}"))))
                    .fetch_one(&fx.pool)
                    .await
                    .unwrap();
            let [main_n, a_n, _] = Size::SMALL.split();
            assert!(positions_only as usize > chunks_for(main_n) + chunks_for(a_n));
            assert!(story.check_ids(&[*story.visible_ids.end() + 1]).is_err());
            assert!(story.check_ids(&[*story.visible_ids.start()]).is_ok());

            // The scope token and the exposed words reach the FTS.
            for word in [
                fx.words.common.as_str(),
                fx.words.mid.as_str(),
                fx.words.rare,
            ] {
                let matched = format!("scope:\"{}\" AND text:\"{word}\"", story.scope);
                let fts: i64 = sqlx::query_scalar(
                    "SELECT count(*) FROM search_chunks_fts WHERE search_chunks_fts MATCH ?",
                )
                .bind(&matched)
                .fetch_one(&fx.pool)
                .await
                .unwrap();
                let planted: i64 = sqlx::query_scalar(
                    "SELECT count(*) FROM search_chunks WHERE (' ' || replace(text, '.', ' ') || ' ') LIKE ?",
                )
                .bind(format!("% {word} %"))
                .fetch_one(&fx.pool)
                .await
                .unwrap();
                assert_eq!(fts, planted, "{word}");
                assert!(word == fx.words.rare || fts > 0, "{word}");
            }
            fx.pool.close().await;
            remove_db(&path);
        }
    }
}
