//! SPIKE(search-index): feasibility checks for docs/plans/search-index/00-spike.md. Throwaway.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Once;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{AssertSqlSafe, SqlitePool};
use tauri::{AppHandle, Emitter, Manager};

static REGISTER: Once = Once::new();

pub fn register() {
    REGISTER.call_once(|| unsafe {
        #[allow(clippy::missing_transmute_annotations)]
        let init = std::mem::transmute(sqlite_vec::sqlite3_vec_init as *const ());
        libsqlite3_sys::sqlite3_auto_extension(Some(init));
    });
}

fn results_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_cache_dir()
        .map_err(err)?
        .join("spike-results.txt"))
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

static RUNNING: AtomicBool = AtomicBool::new(false);

/// Every line goes to the results file as it is written, so a run the OS kills keeps its lines.
struct Log {
    app: AppHandle,
    file: std::fs::File,
}

impl Log {
    fn line(&mut self, l: impl Into<String>) {
        let l = l.into();
        let _ = writeln!(self.file, "{l}");
        let _ = self.file.flush();
        let _ = self.app.emit("spike://progress", &l);
    }
}

#[tauri::command]
pub fn spike_results(app: AppHandle) -> Result<String, String> {
    std::fs::read_to_string(results_path(&app)?).map_err(err)
}

/// Seeds throwaway databases under the cache dir, times checks 5b and 6b there, and appends
/// every result to the results file. `header` is the frontend's plugin-pool probe.
#[tauri::command]
pub async fn spike_bench(app: AppHandle, scale: String, header: Vec<String>) -> Result<(), String> {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Err("a bench is already running".into());
    }
    let result = bench(app, scale == "full", header).await;
    RUNNING.store(false, Ordering::SeqCst);
    result
}

async fn bench(app: AppHandle, full: bool, header: Vec<String>) -> Result<(), String> {
    let dir = app.path().app_cache_dir().map_err(err)?.join("spike-bench");
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(err)?;
    let file = std::fs::File::create(results_path(&app)?).map_err(err)?;
    let mut log = Log { app, file };

    log.line(format!(
        "spike bench, scale={} arch={} os={} cpus={} model={}",
        if full { "full" } else { "quick" },
        std::env::consts::ARCH,
        std::env::consts::OS,
        std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(0),
        device_model(),
    ));
    for l in header {
        log.line(format!("probe: {l}"));
    }
    log.line(format!("model2vec: {}", model2vec_probe(&dir)));

    let story_chunks = if full { 10_000 } else { 2_000 };
    let dims_list: &[usize] = if full {
        &[256, 512, 1024, 1536, 3072]
    } else {
        &[256, 1024]
    };
    for &dims in dims_list {
        for (label, body) in [
            (
                "vec0 default",
                "USING vec0(key_id INTEGER PRIMARY KEY, embedding float[{dims}])",
            ),
            (
                "vec0 chunk_size=8",
                "USING vec0(key_id INTEGER PRIMARY KEY, embedding float[{dims}], chunk_size=8)",
            ),
            (
                "plain table",
                "(key_id INTEGER PRIMARY KEY, embedding BLOB NOT NULL)",
            ),
        ] {
            // Already ruled out above 512 on desktop, and seconds per query on a phone.
            if label == "vec0 default" && dims > 512 {
                continue;
            }
            let path = dir.join(format!("sem-{dims}.db"));
            let res = semantic(&mut log, &path, dims, story_chunks, label, body).await;
            if let Err(e) = res {
                log.line(format!("check5b dims={dims:4} {label:18} ERROR {e}"));
            }
            remove_db(&path);
        }
    }

    let stories = if full { 50 } else { 5 };
    let path = dir.join("fts.db");
    if let Err(e) = lexical(&mut log, &path, stories).await {
        log.line(format!("check6b ERROR {e}"));
    }
    remove_db(&path);
    let _ = std::fs::remove_dir_all(&dir);
    log.line("done");
    Ok(())
}

fn device_model() -> String {
    std::process::Command::new("getprop")
        .arg("ro.product.model")
        .output()
        .ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "?".into())
}

/// Check 7: a call into model2vec, so the mobile build has to link it. There is no model, so it
/// fails; the error proves the code ran.
fn model2vec_probe(dir: &Path) -> String {
    match model2vec_rs::model::StaticModel::from_pretrained(dir.join("no-model"), None, None, None)
    {
        Ok(_) => "loaded (unexpected)".into(),
        Err(e) => format!("linked; expected error: {e}"),
    }
}

fn remove_db(path: &Path) {
    for suffix in ["", "-wal", "-shm"] {
        let _ = std::fs::remove_file(format!("{}{suffix}", path.display()));
    }
}

async fn fresh_pool(path: &Path) -> Result<SqlitePool, String> {
    remove_db(path);
    let opts = SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .synchronous(SqliteSynchronous::Normal);
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(opts)
        .await
        .map_err(err)?;
    for m in crate::migrations() {
        sqlx::raw_sql(m.sql)
            .execute(&pool)
            .await
            .map_err(|e| format!("migration {}: {e}", m.version))?;
    }
    Ok(pool)
}

/// Times `run` until 10 samples or a 30 s budget, at least 3. Returns (first, median, max).
async fn time_runs<F, Fut>(mut run: F) -> Result<(Duration, Duration, Duration, usize), String>
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = Result<usize, String>>,
{
    let start = Instant::now();
    let t = Instant::now();
    let rows = run().await?;
    let first = t.elapsed();
    let mut times = Vec::new();
    while times.len() < 10 && (times.len() < 3 || start.elapsed() < Duration::from_secs(30)) {
        let t = Instant::now();
        run().await?;
        times.push(t.elapsed());
    }
    let max = *times.iter().max().unwrap_or(&first);
    Ok((first, median(times), max, rows))
}

async fn semantic(
    log: &mut Log,
    path: &Path,
    dims: usize,
    story_chunks: usize,
    label: &str,
    body: &str,
) -> Result<(), String> {
    let pool = fresh_pool(path).await?;
    sqlx::raw_sql(AssertSqlSafe(ddl_049(None)))
        .execute(&pool)
        .await
        .map_err(err)?;
    let body = body.replace("{dims}", &dims.to_string());
    let create = if body.starts_with("USING") {
        format!("CREATE VIRTUAL TABLE vec_space_1 {body}")
    } else {
        format!("CREATE TABLE vec_space_1 {body}")
    };
    sqlx::raw_sql(AssertSqlSafe(create))
        .execute(&pool)
        .await
        .map_err(err)?;
    let mut rng = Rng(0x9E37_79B9_7F4A_7C15 ^ dims as u64);
    let t = Instant::now();
    let mut tx = pool.begin().await.map_err(err)?;
    sqlx::query("INSERT INTO stories (id, title, created_at, updated_at) VALUES ('s0', 't', 0, 0)")
        .execute(&mut *tx)
        .await
        .map_err(err)?;
    let mut key = 0i64;
    for e in 0..story_chunks.div_ceil(3) {
        let eid = format!("s0-e{e}");
        sqlx::query(
            "INSERT INTO story_entries (id, story_id, type, content, position, created_at)
             VALUES (?, 's0', 'narration', 'x', ?, 0)",
        )
        .bind(&eid)
        .bind(e as i64)
        .execute(&mut *tx)
        .await
        .map_err(err)?;
        sqlx::query("INSERT INTO search_entries VALUES (?, 1)")
            .bind(&eid)
            .execute(&mut *tx)
            .await
            .map_err(err)?;
        for o in 0..3 {
            key += 1;
            sqlx::query("INSERT INTO search_vector_keys (id, hash) VALUES (?, ?)")
                .bind(key)
                .bind(key.to_le_bytes().to_vec())
                .execute(&mut *tx)
                .await
                .map_err(err)?;
            sqlx::query(
                "INSERT INTO search_chunks (entry_id, ordinal, text, key_id) VALUES (?, ?, 'x', ?)",
            )
            .bind(&eid)
            .bind(o)
            .bind(key)
            .execute(&mut *tx)
            .await
            .map_err(err)?;
            sqlx::query("INSERT INTO vec_space_1 (key_id, embedding) VALUES (?, ?)")
                .bind(key)
                .bind(f32_blob(&rng.normal_vec(dims)))
                .execute(&mut *tx)
                .await
                .map_err(err)?;
        }
    }
    tx.commit().await.map_err(err)?;
    let build = t.elapsed();
    sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(&pool)
        .await
        .map_err(err)?;
    let db_mb = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0) as f64 / 1e6;
    let q = f32_blob(&rng.normal_vec(dims));
    let sql = "SELECT c.id, vec_distance_cosine(v.embedding, ?1) AS d
         FROM story_entries se
         JOIN search_chunks c ON c.entry_id = se.id
         JOIN vec_space_1 v ON v.key_id = c.key_id
         WHERE se.story_id = ?2 AND ((se.branch_id IS NULL AND (?3 IS NULL OR se.position <= ?3)))
         ORDER BY d LIMIT 50";
    let (first, med, max, rows) = time_runs(|| async {
        let rows = sqlx::query(sql)
            .bind(&q)
            .bind("s0")
            .bind(None::<i64>)
            .fetch_all(&pool)
            .await
            .map_err(err)?;
        Ok(rows.len())
    })
    .await?;
    log.line(format!(
        "check5b dims={dims:4} {label:18} chunks={key} rows={rows} build={build:.1?} db={db_mb:.0}MB first={first:.1?} median={med:.1?} max={max:.1?}"
    ));
    pool.close().await;
    Ok(())
}

/// Check 6b on one index: FTS with a story `scope` column and `prefix = '3'`, queried both
/// scoped and unscoped, so the unscoped baseline needs no second build.
async fn lexical(log: &mut Log, path: &Path, stories: usize) -> Result<(), String> {
    const ENTRIES: usize = 3_334;
    const WORDS: usize = 120;
    let pool = fresh_pool(path).await?;
    sqlx::raw_sql(AssertSqlSafe(ddl_049_scoped(Some("3"))))
        .execute(&pool)
        .await
        .map_err(err)?;
    let mut vrng = Rng(42);
    let vocab = vocabulary(&mut vrng, 30_000);
    let mut cdf = Vec::with_capacity(vocab.len());
    let mut acc = 0.0;
    for r in 1..=vocab.len() {
        acc += 1.0 / (r as f64).powf(1.07);
        cdf.push(acc);
    }
    let rare = "Zhaelindra";
    let common = vocab[0].clone();
    let mid = vocab
        .iter()
        .skip(4)
        .find(|w| w.len() >= 4)
        .cloned()
        .unwrap_or_else(|| vocab[4].clone());
    let p3 = mid[..3].to_string();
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
        for e in 0..ENTRIES {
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
            for o in 0..3 {
                let mut text = String::with_capacity(WORDS * 7);
                for w in 0..WORDS {
                    let x = rng.unit() * acc;
                    let i = cdf.partition_point(|c| *c < x).min(vocab.len() - 1);
                    if w > 0 {
                        text.push_str(if rng.below(12) == 0 { ". " } else { " " });
                    }
                    text.push_str(&vocab[i]);
                }
                if rng.below(670) == 0 {
                    text.push(' ');
                    text.push_str(rare);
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
                    .bind(o)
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
    sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(&pool)
        .await
        .map_err(err)?;
    let db_mb = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0) as f64 / 1e6;
    let fts_mb: i64 =
        sqlx::query_scalar("SELECT coalesce(sum(length(block)), 0) FROM search_chunks_fts_data")
            .fetch_one(&pool)
            .await
            .map_err(err)?;
    log.line(format!(
        "check6b prefix=3 stories={stories} chunks={key} build={build:.1?} db={db_mb:.0}MB fts_data={:.0}MB",
        fts_mb as f64 / 1e6
    ));
    let sql = "SELECT c.entry_id, c.ordinal, bm25(search_chunks_fts, 1.0, 0.0) AS s,
                snippet(search_chunks_fts, 0, '[', ']', '…', 12) AS snip
         FROM search_chunks_fts
         JOIN search_chunks c ON c.id = search_chunks_fts.rowid
         JOIN story_entries se ON se.id = c.entry_id
         WHERE search_chunks_fts MATCH ?1 AND se.story_id = ?2
           AND ((se.branch_id IS NULL AND (?3 IS NULL OR se.position <= ?3)))
         ORDER BY s LIMIT 50";
    let target = stories * 17 / 50;
    let sid = format!("s{target}");
    let scope = format!("st{target:032x}");
    let queries = [
        ("rare name", format!("\"{rare}\"")),
        ("common word", format!("\"{common}\"")),
        ("3-char prefix", format!("\"{p3}\"*")),
        ("rare prefix", "\"zha\"*".to_string()),
        ("two words", format!("\"{common}\" \"{mid}\"")),
    ];
    for scoped in [false, true] {
        for (name, m) in &queries {
            let matched = if scoped {
                format!("scope:\"{scope}\" AND text:({m})")
            } else {
                format!("text:({m})")
            };
            let (first, med, max, rows) = time_runs(|| async {
                let rows = sqlx::query(sql)
                    .bind(&matched)
                    .bind(&sid)
                    .bind(None::<i64>)
                    .fetch_all(&pool)
                    .await
                    .map_err(err)?;
                Ok(rows.len())
            })
            .await?;
            log.line(format!(
                "  {:8} {name:14} rows={rows:2} first={first:.1?} median={med:.1?} max={max:.1?}",
                if scoped { "scoped" } else { "unscoped" }
            ));
        }
    }
    pool.close().await;
    Ok(())
}

pub(crate) fn ddl_049(prefix: Option<&str>) -> String {
    let prefix = prefix
        .map(|p| format!(", prefix = '{p}'"))
        .unwrap_or_default();
    format!(
        r#"
CREATE TABLE search_entries (
  entry_id TEXT PRIMARY KEY REFERENCES story_entries(id) ON DELETE CASCADE,
  index_version INTEGER NOT NULL
);
CREATE TABLE search_vector_keys (
  id INTEGER PRIMARY KEY,
  hash BLOB NOT NULL UNIQUE,
  orphaned_at INTEGER
);
CREATE TABLE search_chunks (
  id INTEGER PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES search_entries(entry_id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  text TEXT NOT NULL,
  key_id INTEGER NOT NULL REFERENCES search_vector_keys(id),
  UNIQUE (entry_id, ordinal)
);
CREATE INDEX idx_search_chunks_key ON search_chunks(key_id);
CREATE VIRTUAL TABLE search_chunks_fts USING fts5(
  text, content = 'search_chunks', content_rowid = 'id',
  tokenize = 'unicode61 remove_diacritics 2'{prefix}
);
CREATE TRIGGER search_chunks_ai AFTER INSERT ON search_chunks BEGIN
  INSERT INTO search_chunks_fts (rowid, text) VALUES (new.id, new.text);
  UPDATE search_vector_keys SET orphaned_at = NULL WHERE id = new.key_id;
END;
CREATE TRIGGER search_chunks_ad AFTER DELETE ON search_chunks BEGIN
  INSERT INTO search_chunks_fts (search_chunks_fts, rowid, text) VALUES ('delete', old.id, old.text);
  UPDATE search_vector_keys SET orphaned_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
  WHERE id = old.key_id AND NOT EXISTS (SELECT 1 FROM search_chunks WHERE key_id = old.key_id);
END;
CREATE TRIGGER search_entries_stale AFTER UPDATE OF content ON story_entries
WHEN old.content IS NOT new.content
BEGIN
  DELETE FROM search_entries WHERE entry_id = new.id;
END;
"#
    )
}

/// 049 with the FTS scoped by story: a `scope` column on the chunks, indexed beside the text.
pub(crate) fn ddl_049_scoped(prefix: Option<&str>) -> String {
    ddl_049(prefix)
        .replace(
            "  key_id INTEGER NOT NULL REFERENCES search_vector_keys(id),",
            "  key_id INTEGER NOT NULL REFERENCES search_vector_keys(id),\n  scope TEXT NOT NULL,",
        )
        .replace("USING fts5(\n  text,", "USING fts5(\n  text, scope,")
        .replace(
            "INSERT INTO search_chunks_fts (rowid, text) VALUES (new.id, new.text);",
            "INSERT INTO search_chunks_fts (rowid, text, scope) VALUES (new.id, new.text, new.scope);",
        )
        .replace(
            "INSERT INTO search_chunks_fts (search_chunks_fts, rowid, text) VALUES ('delete', old.id, old.text);",
            "INSERT INTO search_chunks_fts (search_chunks_fts, rowid, text, scope) VALUES ('delete', old.id, old.text, old.scope);",
        )
}

#[cfg(test)]
pub(crate) fn space_ddl(id: i64, dims: i64) -> String {
    format!(
        "CREATE VIRTUAL TABLE vec_space_{id} USING vec0(key_id INTEGER PRIMARY KEY, embedding float[{dims}]);
CREATE TRIGGER vec_space_{id}_key_del AFTER DELETE ON search_vector_keys
BEGIN DELETE FROM vec_space_{id} WHERE key_id = old.id; END;"
    )
}

pub(crate) fn f32_blob(v: &[f32]) -> Vec<u8> {
    v.iter().flat_map(|x| x.to_le_bytes()).collect()
}

/// xorshift64*, so fixtures are deterministic without a rand dependency.
pub(crate) struct Rng(u64);
impl Rng {
    pub(crate) fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    pub(crate) fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    pub(crate) fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    pub(crate) fn normal_vec(&mut self, dims: usize) -> Vec<f32> {
        let mut v: Vec<f32> = (0..dims)
            .map(|_| (self.unit() * 2.0 - 1.0) as f32)
            .collect();
        let n = v.iter().map(|x| x * x).sum::<f32>().sqrt();
        v.iter_mut().for_each(|x| *x /= n);
        v
    }
}

pub(crate) fn median(mut v: Vec<Duration>) -> Duration {
    v.sort();
    v[v.len() / 2]
}

pub(crate) fn vocabulary(rng: &mut Rng, n: usize) -> Vec<String> {
    const SYL: &[&str] = &[
        "ka", "lo", "ren", "th", "an", "mi", "sor", "el", "dra", "vi", "na", "tor", "is", "ber",
        "qu", "ash", "ol", "fen", "gar", "wy", "us", "ri", "mor", "ae", "lin", "ost", "pe", "ha",
    ];
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::with_capacity(n);
    while out.len() < n {
        // Short words dominate the head, like real text.
        let parts = 1 + if out.len() < 200 {
            rng.below(2)
        } else {
            1 + rng.below(3)
        };
        let w: String = (0..parts).map(|_| SYL[rng.below(SYL.len())]).collect();
        if seen.insert(w.clone()) {
            out.push(w);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use sqlx::Row;

    use super::*;
    use crate::test_db::{memory_pool, run_migrations};

    async fn migrated_file_pool(name: &str, conns: u32) -> (SqlitePool, std::path::PathBuf) {
        let path = std::env::temp_dir().join(format!("aventura-spike-{name}.db"));
        for suffix in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(format!("{}{suffix}", path.display()));
        }
        let opts = SqliteConnectOptions::new()
            .filename(&path)
            .create_if_missing(true)
            .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
            .synchronous(sqlx::sqlite::SqliteSynchronous::Normal);
        let pool = SqlitePoolOptions::new()
            .max_connections(conns)
            .connect_with(opts)
            .await
            .unwrap();
        run_migrations(&pool, 0, i64::MAX).await;
        (pool, path)
    }

    async fn one_i64(pool: &SqlitePool, sql: &str) -> i64 {
        sqlx::query_scalar::<_, i64>(AssertSqlSafe(sql.to_owned()))
            .fetch_one(pool)
            .await
            .unwrap()
    }

    // Check 1 (runtime half) and 3 on sqlx 0.9 pools: every connection has the module and FKs on.
    #[tokio::test(flavor = "multi_thread")]
    async fn check1_every_pooled_connection_loads_vec() {
        register();
        let path = std::env::temp_dir().join("aventura-spike-pool.db");
        let _ = std::fs::remove_file(&path);
        let pool = SqlitePoolOptions::new()
            .max_connections(8)
            .min_connections(8)
            .connect_with(
                SqliteConnectOptions::new()
                    .filename(&path)
                    .create_if_missing(true),
            )
            .await
            .unwrap();
        let mut conns = Vec::new();
        for _ in 0..8 {
            conns.push(pool.acquire().await.unwrap());
        }
        for c in conns.iter_mut() {
            let v: String = sqlx::query_scalar("SELECT vec_version()")
                .fetch_one(&mut **c)
                .await
                .unwrap();
            let fk: i64 = sqlx::query_scalar("PRAGMA foreign_keys")
                .fetch_one(&mut **c)
                .await
                .unwrap();
            let sv: String = sqlx::query_scalar("SELECT sqlite_version()")
                .fetch_one(&mut **c)
                .await
                .unwrap();
            eprintln!("vec {v}, foreign_keys {fk}, sqlite {sv}");
            assert_eq!(v, "v0.1.9");
            assert_eq!(fk, 1);
        }
        drop(conns);
        let fts: i64 = sqlx::query_scalar("SELECT sqlite_compileoption_used('ENABLE_FTS5')")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(fts, 1);
    }

    // Check 4: vec0 lifecycle, trigger-driven delete and the cosine join under 0.1.9.
    #[tokio::test]
    async fn check4_vec0_basics() {
        register();
        let pool = memory_pool().await;
        sqlx::raw_sql(
            "CREATE TABLE keys (id INTEGER PRIMARY KEY);
             CREATE TABLE chunks (id INTEGER PRIMARY KEY, key_id INTEGER NOT NULL);",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::raw_sql(AssertSqlSafe(
            space_ddl(7, 4).replace("search_vector_keys", "keys"),
        ))
        .execute(&pool)
        .await
        .unwrap();
        for (id, v) in [
            (1i64, [1.0f32, 0.0, 0.0, 0.0]),
            (2, [0.0, 1.0, 0.0, 0.0]),
            (3, [0.7, 0.7, 0.0, 0.0]),
        ] {
            sqlx::query("INSERT INTO keys (id) VALUES (?)")
                .bind(id)
                .execute(&pool)
                .await
                .unwrap();
            sqlx::query("INSERT INTO chunks (id, key_id) VALUES (?, ?)")
                .bind(id * 10)
                .bind(id)
                .execute(&pool)
                .await
                .unwrap();
            sqlx::query("INSERT INTO vec_space_7 (key_id, embedding) VALUES (?, ?)")
                .bind(id)
                .bind(f32_blob(&v))
                .execute(&pool)
                .await
                .unwrap();
        }
        let rows = sqlx::query(
            "SELECT c.id, vec_distance_cosine(v.embedding, ?) AS d
             FROM chunks c JOIN vec_space_7 v ON v.key_id = c.key_id ORDER BY d LIMIT 2",
        )
        .bind(f32_blob(&[1.0, 0.1, 0.0, 0.0]))
        .fetch_all(&pool)
        .await
        .unwrap();
        let ids: Vec<i64> = rows.iter().map(|r| r.get(0)).collect();
        assert_eq!(ids, [10, 30]);

        sqlx::query("DELETE FROM keys WHERE id = 2")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(one_i64(&pool, "SELECT count(*) FROM vec_space_7").await, 2);
        sqlx::query("DELETE FROM vec_space_7 WHERE key_id = 1")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(one_i64(&pool, "SELECT count(*) FROM vec_space_7").await, 1);
        sqlx::raw_sql("DROP TRIGGER vec_space_7_key_del; DROP TABLE vec_space_7;")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(
            one_i64(
                &pool,
                "SELECT count(*) FROM sqlite_master WHERE name LIKE 'vec_space_7%'"
            )
            .await,
            0
        );
    }

    async fn seed_story(pool: &SqlitePool, story: &str) {
        sqlx::query(
            "INSERT INTO stories (id, title, created_at, updated_at) VALUES (?, 't', 0, 0)",
        )
        .bind(story)
        .execute(pool)
        .await
        .unwrap();
    }

    async fn seed_entry(pool: &SqlitePool, story: &str, id: &str, pos: i64, content: &str) {
        sqlx::query(
            "INSERT INTO story_entries (id, story_id, type, content, position, created_at)
             VALUES (?, ?, 'narration', ?, ?, 0)",
        )
        .bind(id)
        .bind(story)
        .bind(content)
        .bind(pos)
        .execute(pool)
        .await
        .unwrap();
    }

    async fn index_entry(pool: &SqlitePool, entry: &str, chunks: &[(&str, &[u8])]) {
        sqlx::query("INSERT INTO search_entries (entry_id, index_version) VALUES (?, 1)")
            .bind(entry)
            .execute(pool)
            .await
            .unwrap();
        for (i, (text, hash)) in chunks.iter().enumerate() {
            sqlx::query(
                "INSERT INTO search_vector_keys (hash) VALUES (?) ON CONFLICT (hash) DO NOTHING",
            )
            .bind(*hash)
            .execute(pool)
            .await
            .unwrap();
            sqlx::query(
                "INSERT INTO search_chunks (entry_id, ordinal, text, key_id)
                 VALUES (?, ?, ?, (SELECT id FROM search_vector_keys WHERE hash = ?))",
            )
            .bind(entry)
            .bind(i as i64)
            .bind(*text)
            .bind(*hash)
            .execute(pool)
            .await
            .unwrap();
        }
    }

    // Check 9: deletes and content edits cascade through every child trigger; FTS, orphaning and
    // vec0 all follow. Also: highlight()/snippet() through external content (check 6's last item).
    #[tokio::test]
    async fn check9_cascades_fire_child_triggers() {
        register();
        let pool = memory_pool().await;
        run_migrations(&pool, 0, i64::MAX).await;
        assert_eq!(one_i64(&pool, "PRAGMA foreign_keys").await, 1);
        sqlx::raw_sql(AssertSqlSafe(ddl_049(Some("3"))))
            .execute(&pool)
            .await
            .unwrap();
        sqlx::raw_sql(AssertSqlSafe(space_ddl(1, 4)))
            .execute(&pool)
            .await
            .unwrap();

        seed_story(&pool, "s").await;
        seed_entry(&pool, "s", "e1", 1, "raw one").await;
        seed_entry(&pool, "s", "e2", 2, "raw two").await;
        index_entry(
            &pool,
            "e1",
            &[
                ("Zhaelindra drew her blade", b"k1"),
                ("shared chunk", b"ks"),
            ],
        )
        .await;
        index_entry(
            &pool,
            "e2",
            &[("the lantern flickered", b"k2"), ("shared chunk", b"ks")],
        )
        .await;
        sqlx::raw_sql(
            "INSERT INTO vec_space_1 (key_id, embedding) SELECT id, vec_f32('[1,0,0,0]') FROM search_vector_keys",
        )
        .execute(&pool)
        .await
        .unwrap();

        let fts_count =
            "SELECT count(*) FROM search_chunks_fts WHERE search_chunks_fts MATCH 'zhaelindra'";
        assert_eq!(one_i64(&pool, fts_count).await, 1);
        let snip: String = sqlx::query_scalar(
            "SELECT snippet(search_chunks_fts, 0, '[', ']', '…', 4) FROM search_chunks_fts
             WHERE search_chunks_fts MATCH 'zhael*'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        let hl: String = sqlx::query_scalar(
            "SELECT highlight(search_chunks_fts, 0, '<', '>') FROM search_chunks_fts
             WHERE search_chunks_fts MATCH 'blade'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        eprintln!("snippet: {snip} | highlight: {hl}");
        assert!(snip.contains("[Zhaelindra]"));
        assert!(hl.contains("<blade>"));

        // A no-op content update keeps the index row.
        sqlx::query("UPDATE story_entries SET content = content WHERE id = 'e1'")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(
            one_i64(&pool, "SELECT count(*) FROM search_entries").await,
            2
        );

        // A content edit cascades: entry row, chunks, FTS; k1 orphaned, the shared key not.
        sqlx::query("UPDATE story_entries SET content = 'edited' WHERE id = 'e1'")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(
            one_i64(&pool, "SELECT count(*) FROM search_entries").await,
            1
        );
        assert_eq!(
            one_i64(&pool, "SELECT count(*) FROM search_chunks").await,
            2
        );
        assert_eq!(one_i64(&pool, fts_count).await, 0);
        assert_eq!(
            one_i64(
                &pool,
                "SELECT count(*) FROM search_vector_keys WHERE orphaned_at IS NOT NULL"
            )
            .await,
            1
        );
        assert_eq!(
            one_i64(
                &pool,
                "SELECT orphaned_at IS NULL FROM search_vector_keys WHERE hash = X'6B73'"
            )
            .await,
            1
        );

        // An entry delete cascades too, and now orphans the shared key.
        sqlx::query("DELETE FROM story_entries WHERE id = 'e2'")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(
            one_i64(&pool, "SELECT count(*) FROM search_entries").await,
            0
        );
        assert_eq!(
            one_i64(&pool, "SELECT count(*) FROM search_chunks").await,
            0
        );
        assert_eq!(
            one_i64(&pool, "SELECT count(*) FROM search_chunks_fts").await,
            0
        );
        assert_eq!(
            one_i64(
                &pool,
                "SELECT count(*) FROM search_vector_keys WHERE orphaned_at IS NULL"
            )
            .await,
            0
        );

        // Re-indexing with the same text re-uses the key and clears orphaned_at.
        seed_entry(&pool, "s", "e3", 3, "again").await;
        index_entry(&pool, "e3", &[("shared chunk", b"ks")]).await;
        assert_eq!(
            one_i64(
                &pool,
                "SELECT orphaned_at IS NULL FROM search_vector_keys WHERE hash = X'6B73'"
            )
            .await,
            1
        );

        // GC: deleting keys fires the vec0 trigger.
        sqlx::query("DELETE FROM search_vector_keys WHERE orphaned_at IS NOT NULL")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(one_i64(&pool, "SELECT count(*) FROM vec_space_1").await, 1);

        // The story delete path (sync replace) cascades all the way.
        sqlx::query("DELETE FROM stories WHERE id = 's'")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(
            one_i64(&pool, "SELECT count(*) FROM search_chunks").await,
            0
        );
        assert_eq!(
            one_i64(&pool, "SELECT count(*) FROM search_chunks_fts").await,
            0
        );
    }

    // Check 5. Run with --release: `cargo test --release search_spike::tests::check5 -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn check5_semantic_join_timing() {
        register();
        const STORY_CHUNKS: usize = 10_000;
        for &dims in &[256usize, 512] {
            for &total in &[STORY_CHUNKS, 100_000] {
                let (pool, _) = migrated_file_pool(&format!("vec-{dims}-{total}"), 1).await;
                sqlx::raw_sql(AssertSqlSafe(ddl_049(None)))
                    .execute(&pool)
                    .await
                    .unwrap();
                sqlx::raw_sql(AssertSqlSafe(space_ddl(1, dims as i64)))
                    .execute(&pool)
                    .await
                    .unwrap();
                let mut rng = Rng(0x9E37_79B9_7F4A_7C15 ^ dims as u64);
                let stories = total / STORY_CHUNKS;
                let t = Instant::now();
                let mut tx = pool.begin().await.unwrap();
                let mut key = 0i64;
                for s in 0..stories {
                    let sid = format!("s{s}");
                    sqlx::query("INSERT INTO stories (id, title, created_at, updated_at) VALUES (?, 't', 0, 0)")
                        .bind(&sid)
                        .execute(&mut *tx)
                        .await
                        .unwrap();
                    for e in 0..STORY_CHUNKS / 3 + 1 {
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
                        .unwrap();
                        sqlx::query("INSERT INTO search_entries VALUES (?, 1)")
                            .bind(&eid)
                            .execute(&mut *tx)
                            .await
                            .unwrap();
                        for o in 0..3 {
                            key += 1;
                            sqlx::query("INSERT INTO search_vector_keys (id, hash) VALUES (?, ?)")
                                .bind(key)
                                .bind(key.to_le_bytes().to_vec())
                                .execute(&mut *tx)
                                .await
                                .unwrap();
                            sqlx::query("INSERT INTO search_chunks (entry_id, ordinal, text, key_id) VALUES (?, ?, 'x', ?)")
                                .bind(&eid)
                                .bind(o)
                                .bind(key)
                                .execute(&mut *tx)
                                .await
                                .unwrap();
                            sqlx::query(
                                "INSERT INTO vec_space_1 (key_id, embedding) VALUES (?, ?)",
                            )
                            .bind(key)
                            .bind(f32_blob(&rng.normal_vec(dims)))
                            .execute(&mut *tx)
                            .await
                            .unwrap();
                        }
                    }
                }
                tx.commit().await.unwrap();
                let build = t.elapsed();
                let n_story = one_i64(
                    &pool,
                    "SELECT count(*) FROM search_chunks c JOIN story_entries se ON se.id = c.entry_id WHERE se.story_id = 's0'",
                )
                .await;
                let q = f32_blob(&rng.normal_vec(dims));
                let sql = "SELECT c.id, vec_distance_cosine(v.embedding, ?1) AS d
                     FROM story_entries se
                     JOIN search_chunks c ON c.entry_id = se.id
                     JOIN vec_space_1 v ON v.key_id = c.key_id
                     WHERE se.story_id = ?2 AND ((se.branch_id IS NULL AND (?3 IS NULL OR se.position <= ?3)))
                     ORDER BY d LIMIT 50";
                let plan: Vec<String> =
                    sqlx::query(AssertSqlSafe(format!("EXPLAIN QUERY PLAN {sql}")))
                        .bind(&q)
                        .bind("s0")
                        .bind(None::<i64>)
                        .fetch_all(&pool)
                        .await
                        .unwrap()
                        .iter()
                        .map(|r| r.get::<String, _>(3))
                        .collect();
                let mut times = Vec::new();
                for i in 0..12 {
                    let t = Instant::now();
                    let rows = sqlx::query(sql)
                        .bind(&q)
                        .bind("s0")
                        .bind(None::<i64>)
                        .fetch_all(&pool)
                        .await
                        .unwrap();
                    assert_eq!(rows.len(), 50);
                    if i >= 2 {
                        times.push(t.elapsed());
                    }
                }
                eprintln!(
                    "check5 dims={dims} vectors_total={key} story_chunks={n_story} build={build:?} median={:?} max={:?} plan={plan:?}",
                    median(times.clone()),
                    times.iter().max().unwrap()
                );
                pool.close().await;
            }
        }
    }

    // Check 5b: the vec0 point lookup opens its whole chunk blob, so compare layouts.
    // `cargo test --release search_spike::tests::check5b -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn check5b_semantic_layouts() {
        register();
        const STORY_CHUNKS: usize = 10_000;
        const TOTAL: usize = 100_000;
        let variants: [(&str, &str, Option<i64>); 5] = [
            (
                "vec0 default",
                "USING vec0(key_id INTEGER PRIMARY KEY, embedding float[{dims}])",
                None,
            ),
            (
                "vec0 default, cache 64MB",
                "USING vec0(key_id INTEGER PRIMARY KEY, embedding float[{dims}])",
                Some(-65536),
            ),
            (
                "vec0 chunk_size=64",
                "USING vec0(key_id INTEGER PRIMARY KEY, embedding float[{dims}], chunk_size=64)",
                None,
            ),
            (
                "vec0 chunk_size=8",
                "USING vec0(key_id INTEGER PRIMARY KEY, embedding float[{dims}], chunk_size=8)",
                None,
            ),
            (
                "plain table",
                "(key_id INTEGER PRIMARY KEY, embedding BLOB NOT NULL)",
                None,
            ),
        ];
        for &dims in &[256usize, 512, 1024, 1536, 3072] {
            // Lookup cost does not depend on the total, so keep the big fixtures to one story.
            let total = if dims >= 1536 { STORY_CHUNKS } else { TOTAL };
            for (label, body, cache) in variants {
                let (pool, path) = migrated_file_pool(
                    &format!("vecb-{dims}-{}", label.replace([' ', ',', '='], "_")),
                    1,
                )
                .await;
                if let Some(c) = cache {
                    sqlx::query(AssertSqlSafe(format!("PRAGMA cache_size = {c}")))
                        .execute(&pool)
                        .await
                        .unwrap();
                }
                sqlx::raw_sql(AssertSqlSafe(ddl_049(None)))
                    .execute(&pool)
                    .await
                    .unwrap();
                let body = body.replace("{dims}", &dims.to_string());
                let create = if body.starts_with("USING") {
                    format!("CREATE VIRTUAL TABLE vec_space_1 {body}")
                } else {
                    format!("CREATE TABLE vec_space_1 {body}")
                };
                sqlx::raw_sql(AssertSqlSafe(create))
                    .execute(&pool)
                    .await
                    .unwrap();
                let mut rng = Rng(0x9E37_79B9_7F4A_7C15 ^ dims as u64);
                let mut tx = pool.begin().await.unwrap();
                let mut key = 0i64;
                for s in 0..total / STORY_CHUNKS {
                    let sid = format!("s{s}");
                    sqlx::query("INSERT INTO stories (id, title, created_at, updated_at) VALUES (?, 't', 0, 0)")
                        .bind(&sid).execute(&mut *tx).await.unwrap();
                    for e in 0..STORY_CHUNKS / 3 + 1 {
                        let eid = format!("{sid}-e{e}");
                        sqlx::query("INSERT INTO story_entries (id, story_id, type, content, position, created_at) VALUES (?, ?, 'narration', 'x', ?, 0)")
                            .bind(&eid).bind(&sid).bind(e as i64).execute(&mut *tx).await.unwrap();
                        sqlx::query("INSERT INTO search_entries VALUES (?, 1)")
                            .bind(&eid)
                            .execute(&mut *tx)
                            .await
                            .unwrap();
                        for o in 0..3 {
                            key += 1;
                            sqlx::query("INSERT INTO search_vector_keys (id, hash) VALUES (?, ?)")
                                .bind(key)
                                .bind(key.to_le_bytes().to_vec())
                                .execute(&mut *tx)
                                .await
                                .unwrap();
                            sqlx::query("INSERT INTO search_chunks (entry_id, ordinal, text, key_id) VALUES (?, ?, 'x', ?)")
                                .bind(&eid).bind(o).bind(key).execute(&mut *tx).await.unwrap();
                            sqlx::query(
                                "INSERT INTO vec_space_1 (key_id, embedding) VALUES (?, ?)",
                            )
                            .bind(key)
                            .bind(f32_blob(&rng.normal_vec(dims)))
                            .execute(&mut *tx)
                            .await
                            .unwrap();
                        }
                    }
                }
                tx.commit().await.unwrap();
                sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
                    .execute(&pool)
                    .await
                    .unwrap();
                let db_mb = std::fs::metadata(&path).unwrap().len() as f64 / 1e6;
                let q = f32_blob(&rng.normal_vec(dims));
                let sql = "SELECT c.id, vec_distance_cosine(v.embedding, ?1) AS d
                     FROM story_entries se
                     JOIN search_chunks c ON c.entry_id = se.id
                     JOIN vec_space_1 v ON v.key_id = c.key_id
                     WHERE se.story_id = ?2 AND ((se.branch_id IS NULL AND (?3 IS NULL OR se.position <= ?3)))
                     ORDER BY d LIMIT 50";
                let mut times = Vec::new();
                let mut first = None;
                for i in 0..12 {
                    let t = Instant::now();
                    let rows = sqlx::query(sql)
                        .bind(&q)
                        .bind(if total == TOTAL { "s3" } else { "s0" })
                        .bind(None::<i64>)
                        .fetch_all(&pool)
                        .await
                        .unwrap();
                    assert_eq!(rows.len(), 50);
                    if i == 0 {
                        first = Some(t.elapsed());
                    } else if i >= 2 {
                        times.push(t.elapsed());
                    }
                }
                eprintln!(
                    "check5b dims={dims:4} {label:26} db={db_mb:4.0}MB first={:?} median={:?} max={:?}",
                    first.unwrap(),
                    median(times.clone()),
                    times.iter().max().unwrap()
                );
                pool.close().await;
                for suffix in ["", "-wal", "-shm"] {
                    let _ = std::fs::remove_file(format!("{}{suffix}", path.display()));
                }
            }
        }
    }

    // Check 6b: scope the FTS to a story with an indexed `scope` column, so MATCH intersects the
    // story's doclist instead of ranking every story's hits.
    // `cargo test --release search_spike::tests::check6b -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn check6b_story_scoped_fts() {
        const STORIES: usize = 50;
        const ENTRIES: usize = 3_334;
        const WORDS: usize = 120;
        let mut vrng = Rng(42);
        let vocab = vocabulary(&mut vrng, 30_000);
        let mut cdf = Vec::with_capacity(vocab.len());
        let mut acc = 0.0;
        for r in 1..=vocab.len() {
            acc += 1.0 / (r as f64).powf(1.07);
            cdf.push(acc);
        }
        let total_w = acc;
        let rare = "Zhaelindra";
        let common = vocab[0].clone();
        let mid = vocab.iter().skip(4).find(|w| w.len() >= 4).unwrap().clone();
        let p3 = mid[..3].to_string();
        for prefix in [None, Some("3")] {
            let label = prefix.unwrap_or("none");
            let (pool, path) = migrated_file_pool(&format!("fts-scoped-{label}"), 1).await;
            let ddl = ddl_049_scoped(prefix);
            assert!(
                ddl.contains("text, scope")
                    && ddl.contains("new.scope")
                    && ddl.contains("old.scope")
            );
            sqlx::raw_sql(AssertSqlSafe(ddl))
                .execute(&pool)
                .await
                .unwrap();
            let mut rng = Rng(7);
            let t = Instant::now();
            let mut key = 0i64;
            for s in 0..STORIES {
                let sid = format!("s{s}");
                let scope = format!("st{s:032x}");
                let mut tx = pool.begin().await.unwrap();
                sqlx::query(
                    "INSERT INTO stories (id, title, created_at, updated_at) VALUES (?, 't', 0, 0)",
                )
                .bind(&sid)
                .execute(&mut *tx)
                .await
                .unwrap();
                for e in 0..ENTRIES {
                    let eid = format!("{sid}-e{e}");
                    sqlx::query("INSERT INTO story_entries (id, story_id, type, content, position, created_at) VALUES (?, ?, 'narration', 'x', ?, 0)")
                        .bind(&eid).bind(&sid).bind(e as i64).execute(&mut *tx).await.unwrap();
                    sqlx::query("INSERT INTO search_entries VALUES (?, 1)")
                        .bind(&eid)
                        .execute(&mut *tx)
                        .await
                        .unwrap();
                    for o in 0..3 {
                        let mut text = String::with_capacity(WORDS * 7);
                        for w in 0..WORDS {
                            let x = rng.unit() * total_w;
                            let i = cdf.partition_point(|c| *c < x).min(vocab.len() - 1);
                            if w > 0 {
                                text.push_str(if rng.below(12) == 0 { ". " } else { " " });
                            }
                            text.push_str(&vocab[i]);
                        }
                        if rng.below(670) == 0 {
                            text.push(' ');
                            text.push_str(rare);
                        }
                        key += 1;
                        sqlx::query("INSERT INTO search_vector_keys (id, hash) VALUES (?, ?)")
                            .bind(key)
                            .bind(key.to_le_bytes().to_vec())
                            .execute(&mut *tx)
                            .await
                            .unwrap();
                        sqlx::query("INSERT INTO search_chunks (entry_id, ordinal, text, key_id, scope) VALUES (?, ?, ?, ?, ?)")
                            .bind(&eid).bind(o).bind(&text).bind(key).bind(&scope).execute(&mut *tx).await.unwrap();
                    }
                }
                tx.commit().await.unwrap();
            }
            let build = t.elapsed();
            sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
                .execute(&pool)
                .await
                .unwrap();
            let db_mb = std::fs::metadata(&path).unwrap().len() as f64 / 1e6;
            let fts_mb = one_i64(
                &pool,
                "SELECT coalesce(sum(length(block)), 0) FROM search_chunks_fts_data",
            )
            .await as f64
                / 1e6;
            eprintln!(
                "check6b scoped prefix={label} chunks={key} build={build:?} db={db_mb:.0}MB fts_data={fts_mb:.0}MB"
            );
            let sql = "SELECT c.entry_id, c.ordinal, bm25(search_chunks_fts, 1.0, 0.0) AS s,
                        snippet(search_chunks_fts, 0, '[', ']', '…', 12) AS snip
                 FROM search_chunks_fts
                 JOIN search_chunks c ON c.id = search_chunks_fts.rowid
                 JOIN story_entries se ON se.id = c.entry_id
                 WHERE search_chunks_fts MATCH ?1 AND se.story_id = ?2
                   AND ((se.branch_id IS NULL AND (?3 IS NULL OR se.position <= ?3)))
                 ORDER BY s LIMIT 50";
            let scope = format!("st{:032x}", 17);
            let queries = [
                ("rare name", format!("\"{rare}\"")),
                ("common word", format!("\"{common}\"")),
                ("3-char prefix", format!("\"{p3}\"*")),
                ("rare prefix", "\"zha\"*".to_string()),
                ("two words", format!("\"{common}\" \"{mid}\"")),
            ];
            for (name, m) in &queries {
                let scoped = format!("scope:\"{scope}\" AND text:({m})");
                let mut times = Vec::new();
                let mut got = 0;
                for i in 0..7 {
                    let t = Instant::now();
                    let rows = sqlx::query(sql)
                        .bind(&scoped)
                        .bind("s17")
                        .bind(None::<i64>)
                        .fetch_all(&pool)
                        .await
                        .unwrap();
                    got = rows.len();
                    if i >= 2 {
                        times.push(t.elapsed());
                    }
                }
                eprintln!(
                    "  scoped {name:14} match={scoped:60} story_rows={got:2} median={:?} max={:?}",
                    median(times.clone()),
                    times.iter().max().unwrap()
                );
            }
            pool.close().await;
            for suffix in ["", "-wal", "-shm"] {
                let _ = std::fs::remove_file(format!("{}{suffix}", path.display()));
            }
        }
    }

    // Check 6. Run with --release: `cargo test --release search_spike::tests::check6 -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn check6_lexical_timing() {
        const STORIES: usize = 50;
        const ENTRIES: usize = 3_334; // x3 chunks ≈ 10k chunks per story, ≈ 500k in all
        const WORDS: usize = 120;
        let mut vrng = Rng(42);
        let vocab = vocabulary(&mut vrng, 30_000);
        // Zipf(s=1.07) CDF over the vocabulary.
        let mut cdf = Vec::with_capacity(vocab.len());
        let mut acc = 0.0;
        for r in 1..=vocab.len() {
            acc += 1.0 / (r as f64).powf(1.07);
            cdf.push(acc);
        }
        let total_w = acc;
        let rare = "Zhaelindra";
        let common = vocab[0].clone();
        let mid = vocab.iter().skip(4).find(|w| w.len() >= 4).unwrap().clone();
        let p2 = mid[..2].to_string();
        let p3 = mid[..3].to_string();

        for prefix in [None, Some("3"), Some("2 3")] {
            let label = prefix.unwrap_or("none").replace(' ', "_");
            let (pool, path) = migrated_file_pool(&format!("fts-{label}"), 1).await;
            sqlx::raw_sql(AssertSqlSafe(ddl_049(prefix)))
                .execute(&pool)
                .await
                .unwrap();
            let mut rng = Rng(7);
            let t = Instant::now();
            let mut key = 0i64;
            for s in 0..STORIES {
                let sid = format!("s{s}");
                let mut tx = pool.begin().await.unwrap();
                sqlx::query(
                    "INSERT INTO stories (id, title, created_at, updated_at) VALUES (?, 't', 0, 0)",
                )
                .bind(&sid)
                .execute(&mut *tx)
                .await
                .unwrap();
                for e in 0..ENTRIES {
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
                    .unwrap();
                    sqlx::query("INSERT INTO search_entries VALUES (?, 1)")
                        .bind(&eid)
                        .execute(&mut *tx)
                        .await
                        .unwrap();
                    for o in 0..3 {
                        let mut text = String::with_capacity(WORDS * 7);
                        for w in 0..WORDS {
                            let x = rng.unit() * total_w;
                            let i = cdf.partition_point(|c| *c < x).min(vocab.len() - 1);
                            if w > 0 {
                                text.push_str(if rng.below(12) == 0 { ". " } else { " " });
                            }
                            text.push_str(&vocab[i]);
                        }
                        // A rare name in ~15 chunks of every story.
                        if rng.below(670) == 0 {
                            text.push(' ');
                            text.push_str(rare);
                        }
                        key += 1;
                        sqlx::query("INSERT INTO search_vector_keys (id, hash) VALUES (?, ?)")
                            .bind(key)
                            .bind(key.to_le_bytes().to_vec())
                            .execute(&mut *tx)
                            .await
                            .unwrap();
                        sqlx::query("INSERT INTO search_chunks (entry_id, ordinal, text, key_id) VALUES (?, ?, ?, ?)")
                            .bind(&eid)
                            .bind(o)
                            .bind(&text)
                            .bind(key)
                            .execute(&mut *tx)
                            .await
                            .unwrap();
                    }
                }
                tx.commit().await.unwrap();
            }
            let build = t.elapsed();
            sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
                .execute(&pool)
                .await
                .unwrap();
            let db_mb = std::fs::metadata(&path).unwrap().len() as f64 / 1e6;
            let fts_mb = one_i64(
                &pool,
                "SELECT coalesce(sum(length(block)), 0) FROM search_chunks_fts_data",
            )
            .await as f64
                / 1e6;

            let sql = "SELECT c.entry_id, c.ordinal, bm25(search_chunks_fts) AS s,
                        snippet(search_chunks_fts, 0, '[', ']', '…', 12) AS snip
                 FROM search_chunks_fts
                 JOIN search_chunks c ON c.id = search_chunks_fts.rowid
                 JOIN story_entries se ON se.id = c.entry_id
                 WHERE search_chunks_fts MATCH ?1 AND se.story_id = ?2
                   AND ((se.branch_id IS NULL AND (?3 IS NULL OR se.position <= ?3)))
                 ORDER BY s LIMIT 50";
            let queries = [
                ("rare name", format!("\"{rare}\"")),
                ("common word", format!("\"{common}\"")),
                ("2-char prefix", format!("\"{p2}\"*")),
                ("3-char prefix", format!("\"{p3}\"*")),
                ("two words", format!("\"{common}\" \"{mid}\"")),
            ];
            eprintln!(
                "check6 prefix={label} chunks={key} build={build:?} db={db_mb:.0}MB fts_data={fts_mb:.0}MB"
            );
            for (name, m) in &queries {
                let total_hits = one_i64(
                    &pool,
                    &format!(
                        "SELECT count(*) FROM search_chunks_fts WHERE search_chunks_fts MATCH '{}'",
                        m.replace('\'', "''")
                    ),
                )
                .await;
                let mut times = Vec::new();
                let mut got = 0;
                for i in 0..7 {
                    let t = Instant::now();
                    let rows = sqlx::query(sql)
                        .bind(m)
                        .bind("s17")
                        .bind(None::<i64>)
                        .fetch_all(&pool)
                        .await
                        .unwrap();
                    got = rows.len();
                    if i >= 2 {
                        times.push(t.elapsed());
                    }
                }
                eprintln!(
                    "  {name:14} match={m:24} hits_all_stories={total_hits:7} story_rows={got:2} median={:?} max={:?}",
                    median(times.clone()),
                    times.iter().max().unwrap()
                );
            }
            pool.close().await;
        }
    }
}
