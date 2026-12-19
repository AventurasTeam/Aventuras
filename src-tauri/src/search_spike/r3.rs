//! R3: agent-shaped lexical queries. Throwaway.
//!
//! An agent's query text is 30 to 300 words of narration, which the lexical leg turns into quoted
//! OR terms under a story-scoped MATCH. This times that against the multi-story fixture of slice 0's
//! lexical check, then against reduced term sets, and times both IDF sources that pick the terms.

use std::collections::{HashMap, HashSet};

use sqlx::Row;

use super::fixture::{self, Stats, segment_predicate};
use super::*;

const WORDS_PER_CHUNK: usize = 120;
const CHUNKS_PER_ENTRY: usize = 3;
const QUERY_WORDS: [usize; 3] = [30, 100, 300];
const TOP_M: [usize; 2] = [8, 16];
/// The most frequent vocabulary words treated as stopwords. Zipf rank 1..=100 covers a little over
/// half of all tokens, close to what an English stopword list does.
const STOPWORDS: usize = 100;

/// One segment, the main branch unbounded: binds (MATCH, story, NULL, `i64::MAX`).
fn query() -> String {
    format!(
        "SELECT c.entry_id, c.ordinal, bm25(search_chunks_fts, 1.0, 0.0) AS s
         FROM search_chunks_fts
         JOIN search_chunks c ON c.id = search_chunks_fts.rowid
         JOIN story_entries se ON se.id = c.entry_id
         WHERE search_chunks_fts MATCH ?1 AND se.story_id = ?2 AND {}
         ORDER BY s LIMIT 50",
        segment_predicate(3, 1)
    )
}

/// IDF source (a): fts5vocab `row` counts, library-wide.
const IDF_LIBRARY: &str = "SELECT v.term, v.doc FROM json_each(?1) j
     JOIN search_chunks_vocab v ON v.term = j.value";

/// IDF source (b), one term: how many chunks of the story contain it.
const IDF_STORY: &str = "SELECT count(*) FROM search_chunks_fts WHERE search_chunks_fts MATCH ?1";

struct Zipf {
    vocab: Vec<String>,
    cdf: Vec<f64>,
}

impl Zipf {
    fn new() -> Self {
        let vocab = vocabulary(&mut Rng(42), 30_000);
        let mut acc = 0.0;
        let cdf = (1..=vocab.len())
            .map(|r| {
                acc += 1.0 / (r as f64).powf(1.07);
                acc
            })
            .collect();
        Self { vocab, cdf }
    }

    fn word(&self, rng: &mut Rng) -> &str {
        let x = rng.unit() * self.cdf[self.cdf.len() - 1];
        let i = self
            .cdf
            .partition_point(|c| *c < x)
            .min(self.vocab.len() - 1);
        &self.vocab[i]
    }

    /// Distinct words of `n` drawn words, in first-seen order.
    fn query_terms(&self, rng: &mut Rng, n: usize) -> Vec<String> {
        let mut seen = HashSet::new();
        (0..n)
            .map(|_| self.word(rng).to_string())
            .filter(|w| seen.insert(w.clone()))
            .collect()
    }
}

struct Fixture {
    pool: SqlitePool,
    sid: String,
    scope: String,
    chunks: i64,
    sql: String,
}

async fn build(
    log: &mut Log,
    path: &Path,
    zipf: &Zipf,
    stories: usize,
    entries: usize,
) -> Result<Fixture, String> {
    let pool = fresh_pool(path).await?;
    sqlx::raw_sql(AssertSqlSafe(ddl_049_scoped(Some("3"))))
        .execute(&pool)
        .await
        .map_err(err)?;
    let mut rng = Rng(7);
    let t = Instant::now();
    let mut key = 0i64;
    for s in 0..stories {
        let sid = format!("s{s}");
        let scope = format!("st{s:032x}");
        let mut tx = pool.begin().await.map_err(err)?;
        sqlx::query(
            "INSERT INTO stories (id, title, created_at, updated_at) VALUES (?, 't', 0, 0)",
        )
        .bind(&sid)
        .execute(&mut *tx)
        .await
        .map_err(err)?;
        for e in 0..entries {
            let eid = format!("{sid}-e{e}");
            sqlx::query(
                "INSERT INTO story_entries (id, story_id, type, content, position, created_at)
                 VALUES (?, ?, 'narration', 'x', ?, 0)",
            )
            .bind(&eid)
            .bind(&sid)
            .bind(e as i64)
            .execute(&mut *tx)
            .await
            .map_err(err)?;
            sqlx::query("INSERT INTO search_entries VALUES (?, 1)")
                .bind(&eid)
                .execute(&mut *tx)
                .await
                .map_err(err)?;
            for o in 0..CHUNKS_PER_ENTRY {
                let mut text = String::with_capacity(WORDS_PER_CHUNK * 7);
                for w in 0..WORDS_PER_CHUNK {
                    if w > 0 {
                        text.push_str(if rng.below(12) == 0 { ". " } else { " " });
                    }
                    text.push_str(zipf.word(&mut rng));
                }
                key += 1;
                sqlx::query("INSERT INTO search_vector_keys (id, hash) VALUES (?, ?)")
                    .bind(key)
                    .bind(key.to_le_bytes().to_vec())
                    .execute(&mut *tx)
                    .await
                    .map_err(err)?;
                sqlx::query("INSERT INTO search_chunks (entry_id, ordinal, text, key_id, scope) VALUES (?, ?, ?, ?, ?)")
                    .bind(&eid)
                    .bind(o as i64)
                    .bind(&text)
                    .bind(key)
                    .bind(&scope)
                    .execute(&mut *tx)
                    .await
                    .map_err(err)?;
            }
        }
        tx.commit().await.map_err(err)?;
        if s % 10 == 9 {
            log.line(format!(
                "  seeded {} of {stories} stories, {:.0?}",
                s + 1,
                t.elapsed()
            ));
        }
    }
    let build = t.elapsed();
    sqlx::raw_sql(
        "CREATE VIRTUAL TABLE search_chunks_vocab USING fts5vocab(search_chunks_fts, 'row');",
    )
    .execute(&pool)
    .await
    .map_err(err)?;
    sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(&pool)
        .await
        .map_err(err)?;
    let db_mb = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0) as f64 / 1e6;
    let target = stories * 17 / 50;
    log.line(format!(
        "R3 fixture stories={stories} chunks={key} story_chunks={} build={build:.1?} db={db_mb:.0}MB",
        entries * CHUNKS_PER_ENTRY
    ));
    Ok(Fixture {
        pool,
        sid: format!("s{target}"),
        scope: format!("st{target:032x}"),
        chunks: key,
        sql: query(),
    })
}

fn quoted_or(terms: &[String]) -> String {
    terms
        .iter()
        .map(|t| format!("\"{t}\""))
        .collect::<Vec<_>>()
        .join(" OR ")
}

fn matched(scope: &str, terms: &[String]) -> String {
    format!("scope:\"{scope}\" AND text:({})", quoted_or(terms))
}

fn bind_query<'q>(
    fx: &Fixture,
    sql: String,
    terms: &[String],
) -> sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments> {
    sqlx::query(AssertSqlSafe(sql))
        .bind(matched(&fx.scope, terms))
        .bind(fx.sid.clone())
        .bind(None::<String>)
        .bind(i64::MAX)
}

/// One scoped query. Errors if a row belongs to another story.
async fn run_query(fx: &Fixture, terms: &[String]) -> Result<usize, String> {
    let rows = bind_query(fx, fx.sql.clone(), terms)
        .fetch_all(&fx.pool)
        .await
        .map_err(err)?;
    let prefix = format!("{}-", fx.sid);
    for r in &rows {
        let id: String = r.get(0);
        if !id.starts_with(&prefix) {
            return Err(format!("scope leak: {id} is not in story {}", fx.sid));
        }
    }
    Ok(rows.len())
}

async fn library_df(fx: &Fixture, terms: &[String]) -> Result<HashMap<String, i64>, String> {
    let json = format!(
        "[{}]",
        terms
            .iter()
            .map(|t| format!("\"{t}\""))
            .collect::<Vec<_>>()
            .join(",")
    );
    let rows = sqlx::query(IDF_LIBRARY)
        .bind(json)
        .fetch_all(&fx.pool)
        .await
        .map_err(err)?;
    Ok(rows
        .iter()
        .map(|r| (r.get::<String, _>(0), r.get::<i64, _>(1)))
        .collect())
}

async fn story_df(fx: &Fixture, terms: &[String]) -> Result<HashMap<String, i64>, String> {
    let mut out = HashMap::new();
    for t in terms {
        let n: i64 = sqlx::query_scalar(IDF_STORY)
            .bind(format!("scope:\"{}\" AND text:\"{t}\"", fx.scope))
            .fetch_one(&fx.pool)
            .await
            .map_err(err)?;
        out.insert(t.clone(), n);
    }
    Ok(out)
}

/// The `m` rarest terms by document frequency. Terms with no match are dropped: they add nothing
/// to the query and would take a slot.
fn rarest(terms: &[String], df: &HashMap<String, i64>, m: usize) -> Vec<String> {
    let mut hits: Vec<&String> = terms
        .iter()
        .filter(|t| df.get(*t).is_some_and(|n| *n > 0))
        .collect();
    hits.sort_by_key(|t| df[*t]);
    hits.into_iter().take(m).cloned().collect()
}

/// A timed shape's outcome: label, rows returned, and whether the result must be non-empty.
type Outcome = (String, usize, bool);

#[allow(clippy::too_many_arguments)]
async fn time_shape(
    log: &mut Log,
    fx: &Fixture,
    stats: Stats,
    words: usize,
    name: &str,
    terms: &[String],
    must_match: bool,
    out: &mut Vec<Outcome>,
) -> Result<(), String> {
    if terms.is_empty() {
        log.line(format!(
            "R3 {} words={words:3} {name:30} no terms",
            stats.name()
        ));
        return Ok(());
    }
    let (first, med, max, rows) = time_runs(|| async { run_query(fx, terms).await }).await?;
    log.line(format!(
        "R3 {} words={words:3} {name:30} terms={:3} rows={rows:2} first={first:.1?} median={med:.1?} max={max:.1?}",
        stats.name(),
        terms.len()
    ));
    out.push((
        format!("{} words={words} {name}", stats.name()),
        rows,
        must_match,
    ));
    Ok(())
}

async fn time_idf(
    log: &mut Log,
    fx: &Fixture,
    stats: Stats,
    words: usize,
    source: &str,
    candidates: &str,
    terms: &[String],
) -> Result<(), String> {
    let story = source == "story";
    let (first, med, max, _) = time_runs(|| async {
        let df = if story {
            story_df(fx, terms).await?
        } else {
            library_df(fx, terms).await?
        };
        Ok(df.len())
    })
    .await?;
    log.line(format!(
        "R3 {} idf words={words:3} source={source:7} {candidates:9} terms={:3} first={first:.1?} median={med:.1?} max={max:.1?}",
        stats.name(),
        terms.len()
    ));
    Ok(())
}

/// R3 as the bench runs it. Returns every timed shape, so a test can check the rows.
async fn run(
    log: &mut Log,
    dir: &Path,
    stories: usize,
    entries: usize,
) -> Result<Vec<Outcome>, String> {
    let zipf = Zipf::new();
    let path = dir.join("r3.db");
    let built = build(log, &path, &zipf, stories, entries).await;
    let result = match &built {
        Ok(fx) => both_stats(log, fx, &zipf).await,
        Err(e) => Err(e.clone()),
    };
    if let Ok(fx) = built {
        fx.pool.close().await;
    }
    remove_db(&path);
    result
}

/// Every shape as built, then again after `ANALYZE`.
async fn both_stats(log: &mut Log, fx: &Fixture, zipf: &Zipf) -> Result<Vec<Outcome>, String> {
    log.line(format!(
        "R3 stopwords: the {STOPWORDS} most frequent vocabulary words, {:.0}% of tokens",
        zipf.cdf[STOPWORDS - 1] / zipf.cdf[zipf.cdf.len() - 1] * 100.0
    ));
    let mut out = Vec::new();
    for stats in Stats::BOTH {
        if stats == Stats::Analyze {
            let t = fixture::analyze(&fx.pool).await?;
            log.line(format!("R3 analyze={t:.1?}"));
        }
        shapes(log, fx, zipf, stats, &mut out).await?;
    }
    Ok(out)
}

async fn shapes(
    log: &mut Log,
    fx: &Fixture,
    zipf: &Zipf,
    stats: Stats,
    out: &mut Vec<Outcome>,
) -> Result<(), String> {
    let stop: HashSet<&str> = zipf.vocab[..STOPWORDS].iter().map(String::as_str).collect();
    let mut rng = Rng(99);
    for words in QUERY_WORDS {
        let terms = zipf.query_terms(&mut rng, words);
        let kept: Vec<String> = terms
            .iter()
            .filter(|t| !stop.contains(t.as_str()))
            .cloned()
            .collect();
        log.line(format!(
            "R3 {} words={words:3} distinct={} after_stopwords={}",
            stats.name(),
            terms.len(),
            kept.len()
        ));

        time_idf(log, fx, stats, words, "library", "all", &terms).await?;
        time_idf(log, fx, stats, words, "library", "no-stop", &kept).await?;
        time_idf(log, fx, stats, words, "story", "all", &terms).await?;
        time_idf(log, fx, stats, words, "story", "no-stop", &kept).await?;

        time_shape(log, fx, stats, words, "full", &terms, true, out).await?;
        time_shape(log, fx, stats, words, "stopwords dropped", &kept, true, out).await?;

        let sources = [
            ("library", library_df(fx, &terms).await?),
            ("story", story_df(fx, &terms).await?),
        ];
        for (source, df) in &sources {
            for m in TOP_M {
                // Library counts can select terms the story lacks, so only the story's own
                // counts guarantee a match.
                let guaranteed = *source == "story";
                let name = format!("idf={source} m={m}");
                let top = rarest(&terms, df, m);
                time_shape(log, fx, stats, words, &name, &top, guaranteed, out).await?;
                let name = format!("idf={source} m={m} +stopwords");
                let top = rarest(&kept, df, m);
                time_shape(log, fx, stats, words, &name, &top, guaranteed, out).await?;
            }
        }
        if words == QUERY_WORDS[QUERY_WORDS.len() - 1] {
            let sql = format!("EXPLAIN QUERY PLAN {}", fx.sql);
            let plan = fixture::plan(&fx.pool, bind_query(fx, sql, &terms)).await?;
            log.line(format!("R3 {} plan: {plan}", stats.name()));
        }
    }
    if stats == Stats::None {
        log.line(format!(
            "R3 reduced shapes: idf=library uses fts5vocab row counts over {} chunks, idf=story \
             uses a scoped count per term; each is listed separately",
            fx.chunks
        ));
    }
    Ok(())
}

pub(super) async fn r3(
    log: &mut Log,
    dir: &Path,
    stories: usize,
    entries: usize,
) -> Result<(), String> {
    run(log, dir, stories, entries).await.map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch_dir(name: &str) -> PathBuf {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target/spike-tmp")
            .join(name);
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn stderr_log() -> Log {
        Log {
            app: None,
            file: None,
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn r3_scoped_agent_queries_return_only_the_story() {
        register();
        let dir = scratch_dir("aventura-spike-r3-small");
        let outcomes = run(&mut stderr_log(), &dir, 4, 40).await.unwrap();
        assert!(outcomes.len() >= 2 * 3 * 2);
        for (label, rows, must_match) in &outcomes {
            if *must_match {
                assert!(*rows > 0, "{label} returned no rows");
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    // R3 at slice 0's lexical fixture size (50 stories, 500k chunks). Time it on a quiet machine:
    // `cargo test --release search_spike::r3 -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn r3_agent_queries() {
        register();
        let dir = scratch_dir("aventura-spike-r3");
        r3(&mut stderr_log(), &dir, 50, 3_334).await.unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
