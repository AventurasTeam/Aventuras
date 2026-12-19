//! R4, Option A on a lorebook-shaped corpus: one-chunk lore docs copied into every branch, on S2
//! beside a branched story's text. Times the semantic scan scoped by doc ids and by branch,
//! near-duplicate detection in SQL and in Rust, and the lexical leg under three FTS layouts.

use std::collections::{HashMap, HashSet};

use sqlx::Row;
use sqlx::sqlite::{Sqlite, SqliteArguments, SqliteRow};

use super::fixture::{self, Schema, Size, Story};
use super::*;

#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) struct Lore {
    /// Docs per branch, one chunk each.
    pub(crate) docs: usize,
    /// Full-copy branches beside main's original.
    pub(crate) copies: usize,
    pub(crate) words: usize,
}

impl Lore {
    pub(crate) const FULL: Self = Self {
        docs: 2_500,
        copies: 5,
        words: 69,
    };

    #[cfg(test)]
    pub(crate) const SMALL: Self = Self {
        docs: 100,
        copies: 5,
        words: 16,
    };
}

const TOP: usize = 20;
const NEIGHBOURS: usize = 3;
/// Docs 2k and 2k+1 get near-identical vectors for k below this, so each must be the other's
/// nearest neighbour.
pub(crate) const PLANTED: usize = 5;
/// Lore names are two vocabulary words from this rank on, frequent enough that story text
/// mentions them.
const NAME_RANK: usize = 1_000;
const AGENT_WORDS: usize = 100;
/// The copy branch every query is scoped to.
const MEASURED: usize = 3;

#[derive(Clone)]
enum Arg {
    Int(i64),
    Text(String),
    Blob(Vec<u8>),
}

/// Not cached: a statement prepared before `ANALYZE` would keep its old plan.
fn query(sql: &str, args: &[Arg]) -> sqlx::query::Query<'static, Sqlite, SqliteArguments> {
    let mut q = sqlx::query(AssertSqlSafe(sql.to_owned())).persistent(false);
    for a in args {
        q = match a {
            Arg::Int(v) => q.bind(*v),
            Arg::Text(v) => q.bind(v.clone()),
            Arg::Blob(v) => q.bind(v.clone()),
        };
    }
    q
}

async fn plan(pool: &SqlitePool, sql: &str, args: &[Arg]) -> Result<String, String> {
    Ok(query(&format!("EXPLAIN QUERY PLAN {sql}"), args)
        .fetch_all(pool)
        .await
        .map_err(err)?
        .iter()
        .map(|r| r.get::<String, _>(3))
        .collect::<Vec<_>>()
        .join(" | "))
}

/// Logs the plan and times `sql`, running `check` on every result. Returns the first result.
async fn timed(
    log: &mut Log,
    pool: &SqlitePool,
    label: &str,
    sql: &str,
    args: &[Arg],
    check: impl Fn(&[SqliteRow]) -> Result<(), String>,
) -> Result<Vec<SqliteRow>, String> {
    let plan = plan(pool, sql, args).await?;
    let rows = query(sql, args).fetch_all(pool).await.map_err(err)?;
    check(&rows).map_err(|e| format!("{label}: {e}"))?;
    let (first, med, max, n) = time_runs(|| async {
        let rows = query(sql, args).fetch_all(pool).await.map_err(err)?;
        check(&rows)?;
        Ok(rows.len())
    })
    .await?;
    log.line(format!(
        "R4 {label} rows={n} first={first:.1?} median={med:.1?} max={max:.1?}"
    ));
    log.line(format!("   plan: {plan}"));
    Ok(rows)
}

pub(crate) struct Fixture {
    pub(crate) pool: SqlitePool,
    pub(crate) story: Story,
    zipf: Zipf,
    names: Vec<[String; 2]>,
    /// The measured branch's lore ids, in doc order.
    pub(crate) branch_docs: Vec<String>,
    pub(crate) branch: String,
}

fn lore_id(story: &str, copy: usize, doc: usize) -> String {
    format!("{story}-l{copy}-{doc}")
}

/// Main's lore, then `copies` branches holding the same text under new ids. A copy shares its
/// original's key, as content-addressed keys would give it.
async fn seed_lore(
    pool: &SqlitePool,
    story: &Story,
    lore: &Lore,
    zipf: &Zipf,
    rng: &mut Rng,
) -> Result<Vec<[String; 2]>, String> {
    let first_key: i64 =
        sqlx::query_scalar("SELECT coalesce(max(id), 0) + 1 FROM search_vector_keys")
            .fetch_one(pool)
            .await
            .map_err(err)?;
    let names: Vec<[String; 2]> = (0..lore.docs)
        .map(|i| {
            [
                zipf.vocab[NAME_RANK + 2 * i].clone(),
                zipf.vocab[NAME_RANK + 2 * i + 1].clone(),
            ]
        })
        .collect();
    let descriptions: Vec<String> = (0..lore.docs)
        .map(|_| zipf.chunk(rng, lore.words - 2))
        .collect();
    // Both tokens, so one FTS serves the story-token and story+corpus layouts: each layout's
    // query reads only its own token's doclist, which holds the same rows it would on its own.
    let scope = format!("{0} {0}lore", story.scope);
    let mut tx = pool.begin().await.map_err(err)?;
    for i in 0..lore.docs {
        let key = first_key + i as i64;
        sqlx::query("INSERT INTO search_vector_keys (id, hash) VALUES (?, ?)")
            .bind(key)
            .bind(key.to_le_bytes().to_vec())
            .execute(&mut *tx)
            .await
            .map_err(err)?;
    }
    for copy in 0..=lore.copies {
        let branch = (copy > 0).then(|| format!("{}-L{copy}", story.id));
        if let Some(branch) = &branch {
            sqlx::query(
                "INSERT INTO branches (id, story_id, name, parent_branch_id, fork_entry_id, created_at)
                 VALUES (?, ?, ?, NULL, ?, 0)",
            )
            .bind(branch)
            .bind(&story.id)
            .bind(branch)
            .bind(&story.visible_entries[0])
            .execute(&mut *tx)
            .await
            .map_err(err)?;
        }
        for i in 0..lore.docs {
            let id = lore_id(&story.id, copy, i);
            let name = names[i].join(" ");
            sqlx::query(
                "INSERT INTO entries (id, story_id, name, type, description, created_at, updated_at, branch_id)
                 VALUES (?, ?, ?, 'character', ?, 0, 0, ?)",
            )
            .bind(&id)
            .bind(&story.id)
            .bind(&name)
            .bind(&descriptions[i])
            .bind(branch.as_deref())
            .execute(&mut *tx)
            .await
            .map_err(err)?;
            let source: i64 = sqlx::query_scalar(
                "INSERT INTO search_sources (lore_id, index_version) VALUES (?, 1) RETURNING id",
            )
            .bind(&id)
            .fetch_one(&mut *tx)
            .await
            .map_err(err)?;
            sqlx::query(
                "INSERT INTO search_chunks (source_id, ordinal, text, key_id, scope)
                 VALUES (?, 0, ?, ?, ?)",
            )
            .bind(source)
            .bind(format!("{name}. {}", descriptions[i]))
            .bind(first_key + i as i64)
            .bind(&scope)
            .execute(&mut *tx)
            .await
            .map_err(err)?;
        }
    }
    // The per-corpus option: an FTS over the lore chunks alone.
    sqlx::raw_sql(
        "CREATE VIRTUAL TABLE search_lore_fts USING fts5(
           text, scope, content = 'search_chunks', content_rowid = 'id',
           tokenize = 'unicode61 remove_diacritics 2', prefix = '3'
         );
         INSERT INTO search_lore_fts (rowid, text, scope)
         SELECT c.id, c.text, c.scope FROM search_chunks c
         JOIN search_sources src ON src.id = c.source_id WHERE src.lore_id IS NOT NULL;",
    )
    .execute(&mut *tx)
    .await
    .map_err(err)?;
    tx.commit().await.map_err(err)?;
    Ok(names)
}

fn floats(blob: &[u8]) -> Vec<f32> {
    blob.as_chunks::<4>()
        .0
        .iter()
        .map(|x| f32::from_le_bytes(*x))
        .collect()
}

/// Gives doc 2k+1's key a small perturbation of doc 2k's vector in the measured space.
async fn plant_near_dups(pool: &SqlitePool, story: &Story, dims: usize) -> Result<(), String> {
    let key_of = |doc: usize| {
        sqlx::query_scalar::<_, i64>(
            "SELECT c.key_id FROM search_sources src JOIN search_chunks c ON c.source_id = src.id
             WHERE src.lore_id = ?",
        )
        .bind(lore_id(&story.id, 0, doc))
        .fetch_one(pool)
    };
    let mut rng = Rng(0xA076_1D64_78BD_642F);
    for k in 0..PLANTED {
        let (a, b) = (
            key_of(2 * k).await.map_err(err)?,
            key_of(2 * k + 1).await.map_err(err)?,
        );
        let blob: Vec<u8> = sqlx::query_scalar(
            "SELECT embedding FROM search_vectors WHERE key_id = ? AND space_id = ?",
        )
        .bind(a)
        .bind(fixture::SPACE)
        .fetch_one(pool)
        .await
        .map_err(err)?;
        let noise = rng.normal_vec(dims);
        let mut v: Vec<f32> = floats(&blob)
            .iter()
            .zip(&noise)
            .map(|(x, n)| x + 0.05 * n)
            .collect();
        let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
        v.iter_mut().for_each(|x| *x /= norm);
        sqlx::query("UPDATE search_vectors SET embedding = ? WHERE key_id = ? AND space_id = ?")
            .bind(f32_blob(&v))
            .bind(b)
            .bind(fixture::SPACE)
            .execute(pool)
            .await
            .map_err(err)?;
    }
    Ok(())
}

pub(crate) async fn build(
    path: &Path,
    size: &Size,
    lore: &Lore,
    dims: usize,
) -> Result<Fixture, String> {
    if lore.copies < MEASURED || lore.docs < 2 * PLANTED || lore.words < 3 {
        return Err(format!("lore size too small: {lore:?}"));
    }
    let pool = fresh_pool(path).await?;
    fixture::create_schema(&pool, Schema::S2).await?;
    let zipf = Zipf::new(&mut Rng(42));
    let story = fixture::seed_story(&pool, Schema::S2, "s0", size, &zipf, &mut Rng(7)).await?;
    let names = seed_lore(&pool, &story, lore, &zipf, &mut Rng(11)).await?;
    fixture::fill_vectors(&pool, dims, Some(R8_SECOND_DIMS)).await?;
    plant_near_dups(&pool, &story, dims).await?;
    let branch_docs = (0..lore.docs)
        .map(|i| lore_id(&story.id, MEASURED, i))
        .collect();
    let branch = format!("{}-L{MEASURED}", story.id);
    Ok(Fixture {
        pool,
        story,
        zipf,
        names,
        branch_docs,
        branch,
    })
}

/// Every lore copy shares its original's key and vector.
async fn assert_dedup(pool: &SqlitePool, lore: &Lore) -> Result<(), String> {
    let row = sqlx::query(
        "SELECT count(*), count(DISTINCT c.key_id) FROM search_chunks c
         JOIN search_sources src ON src.id = c.source_id WHERE src.lore_id IS NOT NULL",
    )
    .fetch_one(pool)
    .await
    .map_err(err)?;
    let (chunks, keys): (i64, i64) = (row.get(0), row.get(1));
    let vectors: i64 = sqlx::query_scalar(
        "SELECT (SELECT count(*) FROM search_vectors WHERE space_id = ?)
              - (SELECT count(*) FROM search_vector_keys)",
    )
    .bind(fixture::SPACE)
    .fetch_one(pool)
    .await
    .map_err(err)?;
    let expected = lore.docs * (lore.copies + 1);
    if chunks as usize != expected || keys as usize != lore.docs || vectors != 0 {
        return Err(format!(
            "lore chunks={chunks} (expected {expected}) keys={keys} (expected {}) \
             vectors-minus-keys={vectors}",
            lore.docs
        ));
    }
    Ok(())
}

struct Phase<'a> {
    fx: &'a Fixture,
    in_branch: HashSet<String>,
    dims: usize,
    stats: &'static str,
    /// Run the SQL self-join beside the Rust near-dup pass and check they agree.
    sql_near_dups: bool,
}

impl Phase<'_> {
    fn label(&self, what: &str) -> String {
        format!("dims={:4} stats={:7} {what}", self.dims, self.stats)
    }

    fn check_in_branch(&self, ids: &[String]) -> Result<(), String> {
        match ids.iter().find(|id| !self.in_branch.contains(*id)) {
            Some(id) => Err(format!(
                "{id} is outside {}: the scope leaks",
                self.fx.branch
            )),
            None => Ok(()),
        }
    }
}

const SEMANTIC_DOC_IDS: &str = "SELECT src.lore_id, vec_distance_cosine(v.embedding, ?1) AS d
     FROM json_each(?3) j
     JOIN search_sources src ON src.lore_id = j.value
     JOIN search_chunks c ON c.source_id = src.id
     JOIN search_vectors v ON v.key_id = c.key_id AND v.space_id = ?2
     ORDER BY d LIMIT 20";

const SEMANTIC_BRANCH: &str = "SELECT e.id, vec_distance_cosine(v.embedding, ?1) AS d
     FROM entries e
     JOIN search_sources src ON src.lore_id = e.id
     JOIN search_chunks c ON c.source_id = src.id
     JOIN search_vectors v ON v.key_id = c.key_id AND v.space_id = ?2
     WHERE e.story_id = ?3 AND e.branch_id = ?4
     ORDER BY d LIMIT 20";

async fn semantic(log: &mut Log, p: &Phase<'_>) -> Result<(), String> {
    let fx = p.fx;
    let q = f32_blob(&Rng(0xD1B5_4A32_D192_ED03 ^ p.dims as u64).normal_vec(p.dims));
    let doc_ids = serde_json::to_string(&fx.branch_docs).map_err(err)?;
    let want = fx.branch_docs.len().min(TOP);
    let check = |rows: &[SqliteRow]| {
        if rows.len() != want {
            return Err(format!("{} rows, expected {want}", rows.len()));
        }
        p.check_in_branch(&rows.iter().map(|r| r.get(0)).collect::<Vec<_>>())
    };
    let ids = |rows: Vec<SqliteRow>| rows.iter().map(|r| r.get(0)).collect::<Vec<String>>();
    let by_ids = timed(
        log,
        &fx.pool,
        &p.label("semantic scope=docIds"),
        SEMANTIC_DOC_IDS,
        &[
            Arg::Blob(q.clone()),
            Arg::Int(fixture::SPACE),
            Arg::Text(doc_ids),
        ],
        check,
    )
    .await?;
    let by_branch = timed(
        log,
        &fx.pool,
        &p.label("semantic scope=branch"),
        SEMANTIC_BRANCH,
        &[
            Arg::Blob(q),
            Arg::Int(fixture::SPACE),
            Arg::Text(fx.story.id.clone()),
            Arg::Text(fx.branch.clone()),
        ],
        check,
    )
    .await?;
    if ids(by_ids) != ids(by_branch) {
        return Err(p.label("semantic: docIds and branch scopes return different top 20"));
    }
    Ok(())
}

/// The measured branch's docs and vectors: `(source id, lore id, embedding)`.
const BRANCH_VECTORS: &str = "SELECT src.id AS id, e.id AS lore, v.embedding AS emb
     FROM entries e
     JOIN search_sources src ON src.lore_id = e.id
     JOIN search_chunks c ON c.source_id = src.id
     JOIN search_vectors v ON v.key_id = c.key_id AND v.space_id = ?1
     WHERE e.story_id = ?2 AND e.branch_id = ?3";

/// Top 3 neighbours of every doc in the branch, as a self-join of all pairs ranked by a window
/// function. `MATERIALIZED` runs the branch join once instead of per pair.
fn near_dup_sql() -> String {
    format!(
        "WITH b AS MATERIALIZED ({BRANCH_VECTORS})
         SELECT id, nb, d FROM (
           SELECT id, nb, d, row_number() OVER (PARTITION BY id ORDER BY d, nb) AS rn
           FROM (SELECT a.id AS id, x.id AS nb, vec_distance_cosine(a.emb, x.emb) AS d
                 FROM b a JOIN b x ON x.id != a.id)
         ) WHERE rn <= {NEIGHBOURS} ORDER BY id, rn"
    )
}

/// sqlite-vec's `distance_cosine_float`: f32 sums in order, then the division in double.
pub(crate) fn cosine(a: &[f32], b: &[f32]) -> f32 {
    let (mut dot, mut aa, mut bb) = (0f32, 0f32, 0f32);
    for (x, y) in a.iter().zip(b) {
        dot += x * y;
        aa += x * x;
        bb += y * y;
    }
    (1.0 - dot as f64 / ((aa as f64).sqrt() * (bb as f64).sqrt())) as f32
}

type Neighbours = HashMap<i64, Vec<(i64, f32)>>;

fn rust_near_dups(docs: &[(i64, Vec<f32>)]) -> Neighbours {
    docs.iter()
        .map(|(id, a)| {
            let mut best: Vec<(i64, f32)> = Vec::with_capacity(NEIGHBOURS + 1);
            for (nb, b) in docs {
                if nb == id {
                    continue;
                }
                let d = cosine(a, b);
                if best.len() == NEIGHBOURS
                    && (d, *nb) >= (best[NEIGHBOURS - 1].1, best[NEIGHBOURS - 1].0)
                {
                    continue;
                }
                let at = best.partition_point(|&(n, e)| (e, n) < (d, *nb));
                best.insert(at, (*nb, d));
                best.truncate(NEIGHBOURS);
            }
            (*id, best)
        })
        .collect()
}

/// Same neighbours per doc, except where the boundary distances tie within `EPS`. Returns the
/// number of such near ties.
fn compare(sql: &Neighbours, rust: &Neighbours) -> Result<usize, String> {
    const EPS: f32 = 1e-5;
    if sql.len() != rust.len() {
        return Err(format!("SQL has {} docs, Rust {}", sql.len(), rust.len()));
    }
    let mut ties = 0;
    for (id, r) in rust {
        let s = sql.get(id).ok_or(format!("doc {id} missing from SQL"))?;
        let ids = |v: &[(i64, f32)]| v.iter().map(|x| x.0).collect::<Vec<_>>();
        if ids(s) == ids(r) {
            continue;
        }
        let close = s.len() == r.len() && s.iter().zip(r).all(|(a, b)| (a.1 - b.1).abs() < EPS);
        if !close {
            return Err(format!("doc {id}: SQL {s:?} vs Rust {r:?}"));
        }
        ties += 1;
    }
    Ok(ties)
}

async fn near_dups(log: &mut Log, p: &Phase<'_>) -> Result<(), String> {
    let fx = p.fx;
    let n = fx.branch_docs.len();
    let args = [
        Arg::Int(fixture::SPACE),
        Arg::Text(fx.story.id.clone()),
        Arg::Text(fx.branch.clone()),
    ];
    let want = n * NEIGHBOURS.min(n - 1);
    let mut sql: Option<Neighbours> = None;
    if p.sql_near_dups {
        let rows = timed(
            log,
            &fx.pool,
            &p.label(&format!("near-dup sql pairs={}", n * (n - 1))),
            &near_dup_sql(),
            &args,
            |rows| match rows.len() {
                r if r == want => Ok(()),
                r => Err(format!("{r} rows, expected {want}")),
            },
        )
        .await?;
        let neighbours = sql.insert(HashMap::new());
        for r in &rows {
            neighbours
                .entry(r.get(0))
                .or_default()
                .push((r.get(1), r.get::<f64, _>(2) as f32));
        }
    }

    let loaded = timed(
        log,
        &fx.pool,
        &p.label("near-dup rust load"),
        BRANCH_VECTORS,
        &args,
        |rows| match rows.len() {
            r if r == n => Ok(()),
            r => Err(format!("{r} rows, expected {n}")),
        },
    )
    .await?;
    let lore_of: HashMap<i64, String> = loaded.iter().map(|r| (r.get(0), r.get(1))).collect();
    let docs: Vec<(i64, Vec<f32>)> = loaded
        .iter()
        .map(|r| {
            let blob: Vec<u8> = r.get(2);
            (r.get(0), floats(&blob))
        })
        .collect();
    let (first, med, max, _) = time_runs(|| async { Ok(rust_near_dups(&docs).len()) }).await?;
    log.line(format!(
        "R4 {} first={first:.1?} median={med:.1?} max={max:.1?}",
        p.label(&format!("near-dup rust compute pairs={}", n * (n - 1)))
    ));
    let rust = rust_near_dups(&docs);

    let ties = match &sql {
        Some(sql) => Some(compare(sql, &rust).map_err(|e| p.label(&format!("near-dup: {e}")))?),
        None => None,
    };
    let closest = rust
        .values()
        .flat_map(|v| v.iter().map(|x| x.1))
        .fold(f32::INFINITY, f32::min);
    if closest < 1e-6 {
        return Err(p.label(&format!(
            "near-dup: a neighbour at distance {closest}, a copy from another branch"
        )));
    }
    for k in 0..PLANTED {
        let doc = &fx.branch_docs[2 * k];
        let id = lore_of.iter().find(|(_, l)| *l == doc).map(|(i, _)| *i);
        let top = id.and_then(|i| rust.get(&i)).and_then(|v| v.first());
        let found = top.map(|(nb, _)| lore_of[nb].as_str());
        if found != Some(fx.branch_docs[2 * k + 1].as_str()) {
            return Err(p.label(&format!(
                "near-dup: planted pair {doc} found {found:?} as nearest"
            )));
        }
    }
    let (what, agreement) = match ties {
        Some(ties) => ("near-dup agree", format!("sql=rust near_ties={ties}")),
        None => ("near-dup rust-only", "sql=skipped".into()),
    };
    log.line(format!(
        "R4 {} docs={n} {agreement} closest={closest:.4} planted={PLANTED}/{PLANTED}",
        p.label(what)
    ));
    Ok(())
}

fn quoted_or<S: AsRef<str>>(terms: &[S]) -> String {
    terms
        .iter()
        .map(|t| format!("\"{}\"", t.as_ref()))
        .collect::<Vec<_>>()
        .join(" OR ")
}

/// Distinct words of `n` Zipf words, in first-seen order.
fn agent_terms(zipf: &Zipf, n: usize) -> Vec<String> {
    let text = zipf.chunk(&mut Rng(99), n);
    let mut seen = HashSet::new();
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty() && seen.insert(w.to_lowercase()))
        .map(str::to_owned)
        .collect()
}

fn lexical_sql(fts: &str) -> String {
    format!(
        "SELECT e.id, bm25({fts}, 1.0, 0.0) AS s
         FROM {fts}
         JOIN search_chunks c ON c.id = {fts}.rowid
         JOIN search_sources src ON src.id = c.source_id
         JOIN entries e ON e.id = src.lore_id
         WHERE {fts} MATCH ?1 AND e.story_id = ?2 AND e.branch_id = ?3
         ORDER BY s LIMIT 20"
    )
}

/// Every FTS match, split into story text, lore on other branches, and lore on the measured one.
fn breakdown_sql(fts: &str) -> String {
    format!(
        "SELECT count(*), coalesce(sum(src.entry_id IS NOT NULL), 0),
                coalesce(sum(e.branch_id IS ?2), 0)
         FROM {fts}
         JOIN search_chunks c ON c.id = {fts}.rowid
         JOIN search_sources src ON src.id = c.source_id
         LEFT JOIN entries e ON e.id = src.lore_id
         WHERE {fts} MATCH ?1"
    )
}

async fn lexical(log: &mut Log, p: &Phase<'_>) -> Result<(), String> {
    let fx = p.fx;
    let story_token = fx.story.scope.clone();
    let lore_token = format!("{}lore", fx.story.scope);
    let shapes = [
        (
            format!("agent words={AGENT_WORDS}"),
            agent_terms(&fx.zipf, AGENT_WORDS),
        ),
        ("name".to_owned(), fx.names[0].to_vec()),
    ];
    let variants = [
        ("story-token", "search_chunks_fts", &story_token),
        ("story+corpus", "search_chunks_fts", &lore_token),
        ("lore-only-fts", "search_lore_fts", &story_token),
    ];
    for (shape, terms) in &shapes {
        let mut results: Vec<Vec<String>> = Vec::new();
        for (variant, fts, token) in variants {
            let matched = format!("scope:\"{token}\" AND text:({})", quoted_or(terms));
            let label = p.label(&format!(
                "lexical {shape} terms={} scope={variant}",
                terms.len()
            ));
            let rows = timed(
                log,
                &fx.pool,
                &label,
                &lexical_sql(fts),
                &[
                    Arg::Text(matched.clone()),
                    Arg::Text(fx.story.id.clone()),
                    Arg::Text(fx.branch.clone()),
                ],
                |rows| {
                    if rows.is_empty() {
                        return Err("no rows".into());
                    }
                    p.check_in_branch(&rows.iter().map(|r| r.get(0)).collect::<Vec<_>>())
                },
            )
            .await?;
            let ids: Vec<String> = rows.iter().map(|r| r.get(0)).collect();
            if shape == "name" && !ids.contains(&fx.branch_docs[0]) {
                return Err(format!("{label}: the named doc is missing"));
            }
            let row = query(
                &breakdown_sql(fts),
                &[Arg::Text(matched), Arg::Text(fx.branch.clone())],
            )
            .fetch_one(&fx.pool)
            .await
            .map_err(err)?;
            let (matches, story, kept): (i64, i64, i64) = (row.get(0), row.get(1), row.get(2));
            log.line(format!(
                "   matched={matches} dropped_story={story} dropped_other_branches={} kept={kept}",
                matches - story - kept
            ));
            if variant == "story-token" && shape != "name" && story == 0 {
                return Err(format!("{label}: matched no story text to drop"));
            }
            if variant != "story-token" && story != 0 {
                return Err(format!("{label}: matched {story} story chunks"));
            }
            results.push(ids);
        }
        if results[0] != results[1] {
            return Err(p.label(&format!(
                "lexical {shape}: the story and story+corpus tokens rank differently"
            )));
        }
        let overlap = results[2]
            .iter()
            .filter(|id| results[0].contains(id))
            .count();
        log.line(format!(
            "R4 {} lore-only-fts shares {overlap} of its {} with the shared FTS's top {TOP}",
            p.label(&format!("lexical {shape}")),
            results[2].len()
        ));
    }
    Ok(())
}

async fn phase(log: &mut Log, p: &Phase<'_>, lexical_arm: bool) -> Result<(), String> {
    semantic(log, p).await?;
    near_dups(log, p).await?;
    if lexical_arm {
        lexical(log, p).await?;
    }
    Ok(())
}

async fn r4_width(
    log: &mut Log,
    path: &Path,
    size: &Size,
    lore: &Lore,
    dims: usize,
    lexical_arm: bool,
    sql_near_dups: bool,
) -> Result<(), String> {
    let t = Instant::now();
    let fx = build(path, size, lore, dims).await?;
    let build = t.elapsed();
    let pool = &fx.pool;
    assert_dedup(pool, lore).await?;
    sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(pool)
        .await
        .map_err(err)?;
    let db_mb = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0) as f64 / 1e6;
    log.line(format!(
        "R4 dims={dims:4} story_chunks={} lore_docs={} copies={} lore_chunks={} lore_keys={} build={build:.1?} db={db_mb:.0}MB",
        fx.story.visible_chunks + fx.story.hidden_chunks,
        lore.docs,
        lore.copies,
        lore.docs * (lore.copies + 1),
        lore.docs,
    ));
    let stat1: i64 =
        sqlx::query_scalar("SELECT count(*) FROM sqlite_master WHERE name = 'sqlite_stat1'")
            .fetch_one(pool)
            .await
            .map_err(err)?;
    if stat1 != 0 {
        return Err("sqlite_stat1 exists before ANALYZE".into());
    }
    let in_branch: HashSet<String> = fx.branch_docs.iter().cloned().collect();
    for stats in ["none", "analyze"] {
        if stats == "analyze" {
            sqlx::query("ANALYZE").execute(pool).await.map_err(err)?;
        }
        let p = Phase {
            fx: &fx,
            in_branch: in_branch.clone(),
            dims,
            stats,
            sql_near_dups,
        };
        phase(log, &p, lexical_arm).await?;
    }
    fx.pool.close().await;
    Ok(())
}

/// R4 at each width, each on its own database; the lexical arm runs on the first only, since
/// it doesn't depend on the vectors, and so does the SQL near-dup self-join unless
/// `sql_near_dups_every_width`. Failures are logged and fail the run after every width.
pub(crate) async fn r4(
    log: &mut Log,
    dir: &Path,
    size: &Size,
    lore: &Lore,
    dims_list: &[usize],
    sql_near_dups_every_width: bool,
) -> Result<(), String> {
    let mut failures = 0;
    for (i, &dims) in dims_list.iter().enumerate() {
        let path = dir.join(format!("r4-{dims}.db"));
        let sql_near_dups = i == 0 || sql_near_dups_every_width;
        let res = r4_width(log, &path, size, lore, dims, i == 0, sql_near_dups).await;
        remove_db(&path);
        if let Err(e) = res {
            failures += 1;
            log.line(format!("R4 dims={dims:4} ERROR {e}"));
        }
    }
    match failures {
        0 => Ok(()),
        n => Err(format!("{n} R4 widths failed")),
    }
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

    fn stderr_log() -> Log {
        Log {
            app: None,
            file: None,
        }
    }

    #[test]
    fn rust_near_dups_keep_the_closest_three() {
        let docs: Vec<(i64, Vec<f32>)> =
            [[1.0, 0.0], [1.0, 0.1], [1.0, 0.3], [0.0, 1.0], [1.0, -0.2]]
                .iter()
                .enumerate()
                .map(|(i, v)| (i as i64, v.to_vec()))
                .collect();
        let nb = rust_near_dups(&docs);
        let ids = |id| nb[&id].iter().map(|x| x.0).collect::<Vec<_>>();
        assert_eq!(ids(0), vec![1, 4, 2]);
        assert_eq!(ids(3), vec![2, 1, 0]);
    }

    #[tokio::test]
    async fn r4_small() {
        register();
        let dir = dir("aventura-spike-r4-small");
        r4(
            &mut stderr_log(),
            &dir,
            &Size::SMALL,
            &Lore::SMALL,
            &[8, 16],
            true,
        )
        .await
        .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn r4_small_sql_near_dups_first_width_only() {
        register();
        let dir = dir("aventura-spike-r4-small-bench");
        r4(
            &mut stderr_log(),
            &dir,
            &Size::SMALL,
            &Lore::SMALL,
            &[8, 16],
            false,
        )
        .await
        .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    // R4 on desktop. `cargo test --release search_spike::r4 -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn r4_full() {
        register();
        let dir = dir("aventura-spike-r4");
        r4(
            &mut stderr_log(),
            &dir,
            &Size::FULL,
            &Lore::FULL,
            &[256, 1024],
            true,
        )
        .await
        .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
