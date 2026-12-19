//! SPIKE(search-index): feasibility checks for the search-index spike plan. Throwaway.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Once;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteSynchronous};
use sqlx::{AssertSqlSafe, SqlitePool};
use tauri::{AppHandle, Emitter, Manager};

mod fixture;
mod r1;
mod r2;
mod r3;
mod r4;
mod r5;
mod r6;
#[cfg(test)]
mod vec0;

static REGISTER: Once = Once::new();

pub fn register() {
    REGISTER.call_once(|| unsafe {
        #[allow(clippy::missing_transmute_annotations)]
        let init = std::mem::transmute(sqlite_vec::sqlite3_vec_init as *const ());
        libsqlite3_sys::sqlite3_auto_extension(Some(init));
    });
}

#[derive(Clone, Copy, PartialEq)]
enum Scale {
    Quick,
    Full,
    Retrieval,
    Library,
}

impl Scale {
    fn parse(s: &str) -> Result<Self, String> {
        match s {
            "quick" => Ok(Self::Quick),
            "full" => Ok(Self::Full),
            "retrieval" => Ok(Self::Retrieval),
            "library" => Ok(Self::Library),
            _ => Err(format!("unknown scale {s}")),
        }
    }

    fn name(self) -> &'static str {
        match self {
            Self::Quick => "quick",
            Self::Full => "full",
            Self::Retrieval => "retrieval",
            Self::Library => "library",
        }
    }
}

/// One file per scale, so a run doesn't erase another scale's results.
fn results_path(app: &AppHandle, scale: Scale) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_cache_dir()
        .map_err(err)?
        .join(format!("spike-results-{}.txt", scale.name())))
}

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

static RUNNING: AtomicBool = AtomicBool::new(false);

/// Every line goes to the results file as it is written, so a run the OS kills keeps its lines.
/// Without an app (the `#[ignore]` tests) lines go to stderr.
struct Log {
    app: Option<AppHandle>,
    file: Option<std::fs::File>,
}

impl Log {
    fn line(&mut self, l: impl Into<String>) {
        let l = l.into();
        if let Some(file) = &mut self.file {
            let _ = writeln!(file, "{l}");
            let _ = file.flush();
        }
        match &self.app {
            Some(app) => {
                let _ = app.emit("spike://progress", &l);
            }
            None => eprintln!("{l}"),
        }
    }
}

#[tauri::command]
pub fn spike_results(app: AppHandle, scale: String) -> Result<String, String> {
    std::fs::read_to_string(results_path(&app, Scale::parse(&scale)?)?).map_err(err)
}

/// Seeds throwaway databases under the cache dir, runs the scale's checks there, and appends
/// every result to the results file. `header` is the frontend's plugin-pool probe.
#[tauri::command]
pub async fn spike_bench(app: AppHandle, scale: String, header: Vec<String>) -> Result<(), String> {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Err("a bench is already running".into());
    }
    let result = match Scale::parse(&scale) {
        Ok(scale) => bench(app, scale, header).await,
        Err(e) => Err(e),
    };
    RUNNING.store(false, Ordering::SeqCst);
    result
}

async fn bench(app: AppHandle, scale: Scale, header: Vec<String>) -> Result<(), String> {
    let dir = app.path().app_cache_dir().map_err(err)?.join("spike-bench");
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).map_err(err)?;
    let file = std::fs::File::create(results_path(&app, scale)?).map_err(err)?;
    let mut log = Log {
        app: Some(app),
        file: Some(file),
    };

    log.line(format!(
        "spike bench, scale={} arch={} os={} cpus={} model={}",
        scale.name(),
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

    match scale {
        Scale::Quick | Scale::Full => timing(&mut log, &dir, scale == Scale::Full).await,
        Scale::Retrieval => retrieval(&mut log, &dir).await,
        Scale::Library => library(&mut log, &dir).await,
    }
    let _ = std::fs::remove_dir_all(&dir);
    log.line("done");
    Ok(())
}

/// Logs a check's error and clears `dir`, so the next check starts with only its own databases.
fn finish(log: &mut Log, dir: &Path, check: &str, res: Result<(), String>) {
    if let Err(e) = res {
        log.line(format!("{check} ERROR {e}"));
    }
    let _ = std::fs::remove_dir_all(dir);
    let _ = std::fs::create_dir_all(dir);
}

async fn retrieval(log: &mut Log, dir: &Path) {
    use fixture::Size;
    let dims = [256, 1024, 3072];
    log.line("== R8");
    let res = r8(log, dir, 10_000, &[256, 512, 1024, 1536, 3072]).await;
    finish(log, dir, "R8", res);
    log.line("== R1 semantic");
    let res = r1::r1_semantic(log, dir, &Size::FULL, &dims).await;
    finish(log, dir, "R1", res);
    log.line("== R2");
    let res = r2::r2(log, dir, &Size::FULL, &dims).await;
    finish(log, dir, "R2", res);
    log.line("== R5");
    let res = r5::r5(log, dir, &Size::FULL, &[1024, 3072]).await;
    finish(log, dir, "R5", res);
    log.line("== R6 semantic");
    let res = r6::r6_semantic(log, dir, &Size::FULL, &dims).await;
    finish(log, dir, "R6", res);
    log.line("== R4");
    let res = r4::r4(log, dir, &Size::FULL, &r4::Lore::FULL, &[256, 1024], false).await;
    finish(log, dir, "R4", res);
}

/// The checks that build the 50-story library, one database at a time.
async fn library(log: &mut Log, dir: &Path) {
    log.line("== R1 + R6 lexical");
    let res = r6::r1_r6_lexical(log, dir, &fixture::Size::FULL, &r1::Library::FULL).await;
    finish(log, dir, "R1+R6 lexical", res);
    log.line("== R3");
    let res = r3::r3(log, dir, 50, 3_334).await;
    finish(log, dir, "R3", res);
}

/// Checks 5b and 6b.
async fn timing(log: &mut Log, dir: &Path, full: bool) {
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
            let res = semantic(log, &path, dims, story_chunks, label, body).await;
            if let Err(e) = res {
                log.line(format!("check5b dims={dims:4} {label:18} ERROR {e}"));
            }
            remove_db(&path);
        }
    }

    let stories = if full { 50 } else { 5 };
    let path = dir.join("fts.db");
    if let Err(e) = lexical(log, &path, stories).await {
        log.line(format!("check6b ERROR {e}"));
    }
    remove_db(&path);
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
    let zipf = Zipf::new(&mut Rng(42));
    let rare = RARE_WORD;
    let common = zipf.vocab[0].clone();
    let mid = zipf.mid_word();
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
                let text = zipf.chunk(&mut rng, WORDS);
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

/// S2: one chunk table for every corpus, reached through `search_sources`, with one nullable FK
/// per corpus so deletes cascade. `scope` is the story token for every corpus here; R4 decides it.
/// Lore and chapter text columns are placeholders until D6.
pub(crate) fn ddl_049_sources(prefix: Option<&str>) -> String {
    let prefix = prefix
        .map(|p| format!(", prefix = '{p}'"))
        .unwrap_or_default();
    format!(
        r#"
CREATE TABLE search_sources (
  id INTEGER PRIMARY KEY,
  entry_id   TEXT REFERENCES story_entries(id) ON DELETE CASCADE,
  lore_id    TEXT REFERENCES entries(id)       ON DELETE CASCADE,
  chapter_id TEXT REFERENCES chapters(id)      ON DELETE CASCADE,
  index_version INTEGER NOT NULL,
  CHECK ((entry_id IS NOT NULL) + (lore_id IS NOT NULL) + (chapter_id IS NOT NULL) = 1)
);
CREATE UNIQUE INDEX idx_search_sources_entry ON search_sources(entry_id) WHERE entry_id IS NOT NULL;
CREATE UNIQUE INDEX idx_search_sources_lore ON search_sources(lore_id) WHERE lore_id IS NOT NULL;
CREATE UNIQUE INDEX idx_search_sources_chapter ON search_sources(chapter_id) WHERE chapter_id IS NOT NULL;
CREATE TABLE search_vector_keys (
  id INTEGER PRIMARY KEY,
  hash BLOB NOT NULL UNIQUE,
  orphaned_at INTEGER
);
CREATE TABLE search_chunks (
  id INTEGER PRIMARY KEY,
  source_id INTEGER NOT NULL REFERENCES search_sources(id) ON DELETE CASCADE,
  ordinal INTEGER NOT NULL,
  text TEXT NOT NULL,
  key_id INTEGER NOT NULL REFERENCES search_vector_keys(id),
  scope TEXT NOT NULL,
  UNIQUE (source_id, ordinal)
);
CREATE INDEX idx_search_chunks_key ON search_chunks(key_id);
CREATE VIRTUAL TABLE search_chunks_fts USING fts5(
  text, scope, content = 'search_chunks', content_rowid = 'id',
  tokenize = 'unicode61 remove_diacritics 2'{prefix}
);
CREATE TRIGGER search_chunks_ai AFTER INSERT ON search_chunks BEGIN
  INSERT INTO search_chunks_fts (rowid, text, scope) VALUES (new.id, new.text, new.scope);
  UPDATE search_vector_keys SET orphaned_at = NULL WHERE id = new.key_id;
END;
CREATE TRIGGER search_chunks_ad AFTER DELETE ON search_chunks BEGIN
  INSERT INTO search_chunks_fts (search_chunks_fts, rowid, text, scope) VALUES ('delete', old.id, old.text, old.scope);
  UPDATE search_vector_keys SET orphaned_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
  WHERE id = old.key_id AND NOT EXISTS (SELECT 1 FROM search_chunks WHERE key_id = old.key_id);
END;
CREATE TRIGGER search_sources_entry_stale AFTER UPDATE OF content ON story_entries
WHEN old.content IS NOT new.content
BEGIN
  DELETE FROM search_sources WHERE entry_id = new.id;
END;
CREATE TRIGGER search_sources_lore_stale AFTER UPDATE OF name, aliases, description, hidden_info ON entries
WHEN old.name IS NOT new.name OR old.aliases IS NOT new.aliases
  OR old.description IS NOT new.description OR old.hidden_info IS NOT new.hidden_info
BEGIN
  DELETE FROM search_sources WHERE lore_id = new.id;
END;
CREATE TRIGGER search_sources_chapter_stale AFTER UPDATE OF summary, keywords ON chapters
WHEN old.summary IS NOT new.summary OR old.keywords IS NOT new.keywords
BEGIN
  DELETE FROM search_sources WHERE chapter_id = new.id;
END;
"#
    )
}

#[cfg(test)]
/// S2 with the one-FK rule in triggers instead of the CHECK, so a later corpus column only needs
/// the triggers recreated. `cols` lists every corpus FK column.
pub(crate) fn one_fk_triggers(cols: &[&str]) -> String {
    let sum = cols
        .iter()
        .map(|c| format!("(new.{c} IS NOT NULL)"))
        .collect::<Vec<_>>()
        .join(" + ");
    format!(
        "DROP TRIGGER IF EXISTS search_sources_one_fk_ins;
DROP TRIGGER IF EXISTS search_sources_one_fk_upd;
CREATE TRIGGER search_sources_one_fk_ins BEFORE INSERT ON search_sources
WHEN {sum} != 1
BEGIN SELECT RAISE(ABORT, 'search_sources: exactly one source column'); END;
CREATE TRIGGER search_sources_one_fk_upd BEFORE UPDATE ON search_sources
WHEN {sum} != 1
BEGIN SELECT RAISE(ABORT, 'search_sources: exactly one source column'); END;"
    )
}

#[cfg(test)]
pub(crate) fn ddl_049_sources_trigger_rule(prefix: Option<&str>) -> String {
    let ddl = ddl_049_sources(prefix).replace(
        "  index_version INTEGER NOT NULL,\n  CHECK ((entry_id IS NOT NULL) + (lore_id IS NOT NULL) + (chapter_id IS NOT NULL) = 1)\n",
        "  index_version INTEGER NOT NULL\n",
    );
    format!(
        "{ddl}\n{}",
        one_fk_triggers(&["entry_id", "lore_id", "chapter_id"])
    )
}

/// 050 as specified in 02: every space's vectors in one rowid table.
pub(crate) fn ddl_050() -> &'static str {
    "
CREATE TABLE embedding_spaces (
  id INTEGER PRIMARY KEY,
  provider TEXT NOT NULL, model TEXT NOT NULL, revision TEXT NOT NULL,
  dims INTEGER NOT NULL CHECK (dims BETWEEN 1 AND 8192),
  created_at INTEGER NOT NULL,
  UNIQUE (provider, model, revision, dims)
);
CREATE TABLE search_vectors (
  key_id   INTEGER NOT NULL REFERENCES search_vector_keys(id) ON DELETE CASCADE,
  space_id INTEGER NOT NULL REFERENCES embedding_spaces(id) ON DELETE CASCADE,
  embedding BLOB NOT NULL,
  PRIMARY KEY (key_id, space_id)
);
"
}

/// R8 vector layouts. `PerSpace` is the spike's `key_id INTEGER PRIMARY KEY` table, one per space.
#[derive(Clone, Copy, PartialEq)]
enum VecLayout {
    PerSpace,
    Composite,
}

/// The space R8's second, always-present space uses: a local model2vec space.
const R8_SECOND_DIMS: usize = 256;
/// Vectors written per space before switching to the other, as a background fill would.
const R8_BATCH: usize = 64;

/// R8: 02's `search_vectors` against the spike's per-space table, in one run and harness. Both
/// layouts hold two spaces, filled alternately per batch after the chunks are written, and must
/// return the same top 50.
async fn r8(
    log: &mut Log,
    dir: &Path,
    story_chunks: usize,
    dims_list: &[usize],
) -> Result<(), String> {
    for &dims in dims_list {
        let mut reference: Option<Vec<i64>> = None;
        for layout in [VecLayout::PerSpace, VecLayout::Composite] {
            let name = match layout {
                VecLayout::PerSpace => "per-space",
                VecLayout::Composite => "search_vectors",
            };
            let path = dir.join(format!("r8-{dims}-{name}.db"));
            let res = r8_layout(log, &path, dims, story_chunks, layout, name).await;
            remove_db(&path);
            match res {
                Ok(ids) => match &reference {
                    None => reference = Some(ids),
                    Some(r) if *r != ids => {
                        log.line(format!(
                            "R8 dims={dims:4} {name:14} MISMATCH: top 50 differs from per-space"
                        ));
                    }
                    Some(_) => {}
                },
                Err(e) => log.line(format!("R8 dims={dims:4} {name:14} ERROR {e}")),
            }
        }
    }
    Ok(())
}

async fn r8_layout(
    log: &mut Log,
    path: &Path,
    dims: usize,
    story_chunks: usize,
    layout: VecLayout,
    name: &str,
) -> Result<Vec<i64>, String> {
    let pool = fresh_pool(path).await?;
    sqlx::raw_sql(AssertSqlSafe(ddl_049(None)))
        .execute(&pool)
        .await
        .map_err(err)?;
    let space_ddl = match layout {
        VecLayout::PerSpace => {
            "CREATE TABLE vec_space_1 (key_id INTEGER PRIMARY KEY, embedding BLOB NOT NULL);
             CREATE TABLE vec_space_2 (key_id INTEGER PRIMARY KEY, embedding BLOB NOT NULL);"
                .to_string()
        }
        VecLayout::Composite => format!(
            "{}
             INSERT INTO embedding_spaces VALUES (1, 'bench', 'wide', '1', {dims}, 0);
             INSERT INTO embedding_spaces VALUES (2, 'bench', 'local', '1', {R8_SECOND_DIMS}, 0);",
            ddl_050()
        ),
    };
    sqlx::raw_sql(AssertSqlSafe(space_ddl))
        .execute(&pool)
        .await
        .map_err(err)?;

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
        }
    }
    tx.commit().await.map_err(err)?;

    // Same seed and order in both layouts, so both hold identical vectors.
    let mut rng = Rng(0x9E37_79B9_7F4A_7C15 ^ dims as u64);
    let mut tx = pool.begin().await.map_err(err)?;
    let keys: Vec<i64> = (1..=key).collect();
    for batch in keys.chunks(R8_BATCH) {
        for (space, width) in [(1i64, dims), (2, R8_SECOND_DIMS)] {
            for &k in batch {
                let blob = f32_blob(&rng.normal_vec(width));
                let q = match layout {
                    VecLayout::PerSpace => sqlx::query(AssertSqlSafe(format!(
                        "INSERT INTO vec_space_{space} (key_id, embedding) VALUES (?, ?)"
                    )))
                    .bind(k)
                    .bind(blob),
                    VecLayout::Composite => sqlx::query(
                        "INSERT INTO search_vectors (key_id, space_id, embedding) VALUES (?, ?, ?)",
                    )
                    .bind(k)
                    .bind(space)
                    .bind(blob),
                };
                q.execute(&mut *tx).await.map_err(err)?;
            }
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
    // 01's segment form: one fixed predicate per segment, with an unbounded leaf bound to MAX.
    let sql = match layout {
        VecLayout::PerSpace => {
            "SELECT c.id, vec_distance_cosine(v.embedding, ?1) AS d
             FROM story_entries se
             JOIN search_chunks c ON c.entry_id = se.id
             JOIN vec_space_1 v ON v.key_id = c.key_id
             WHERE se.story_id = ?2 AND (se.branch_id IS NULL AND se.position <= ?3)
               AND ?4 = 1
             ORDER BY d LIMIT 50"
        }
        VecLayout::Composite => {
            "SELECT c.id, vec_distance_cosine(v.embedding, ?1) AS d
             FROM story_entries se
             JOIN search_chunks c ON c.entry_id = se.id
             JOIN search_vectors v ON v.key_id = c.key_id AND v.space_id = ?4
             WHERE se.story_id = ?2 AND (se.branch_id IS NULL AND se.position <= ?3)
             ORDER BY d LIMIT 50"
        }
    };
    let plan = query_plan(&pool, sql, &q, 1).await?;
    let (first, med, max, ids) = timed_ids(&pool, sql, &q, 1).await?;
    log.line(format!(
        "R8 dims={dims:4} {name:14} chunks={key} build={build:.1?} db={db_mb:.0}MB first={first:.1?} median={med:.1?} max={max:.1?}"
    ));
    log.line(format!("   plan: {plan}"));

    if layout == VecLayout::Composite {
        r8_shortlists(log, &pool, dims, &q).await?;
    }
    pool.close().await;
    Ok(ids)
}

async fn query_plan(pool: &SqlitePool, sql: &str, q: &[u8], space: i64) -> Result<String, String> {
    let rows = sqlx::query(AssertSqlSafe(format!("EXPLAIN QUERY PLAN {sql}")))
        .bind(q)
        .bind("s0")
        .bind(i64::MAX)
        .bind(space)
        .fetch_all(pool)
        .await
        .map_err(err)?;
    Ok(rows
        .iter()
        .map(|r| sqlx::Row::get::<String, _>(r, 3))
        .collect::<Vec<_>>()
        .join(" | "))
}

/// Times an R8 query (binds: query vector, story, max position, space) and returns its ids.
async fn timed_ids(
    pool: &SqlitePool,
    sql: &str,
    q: &[u8],
    space: i64,
) -> Result<(Duration, Duration, Duration, Vec<i64>), String> {
    let fetch = || async {
        let rows = sqlx::query(AssertSqlSafe(sql.to_owned()))
            .bind(q)
            .bind("s0")
            .bind(i64::MAX)
            .bind(space)
            .fetch_all(pool)
            .await
            .map_err(err)?;
        Ok::<Vec<i64>, String>(rows.iter().map(|r| sqlx::Row::get(r, 0)).collect())
    };
    let ids = fetch().await?;
    if ids.len() != 50 {
        return Err(format!("expected 50 rows, got {}", ids.len()));
    }
    let (first, med, max, _) = time_runs(|| async { fetch().await.map(|r| r.len()) }).await?;
    Ok((first, med, max, ids))
}

/// R8's shortlist arm: a separate table per cheap vector, scanned for 200 keys, then those reranked
/// against `search_vectors`. Filled after the main timing, so each table is contiguous.
async fn r8_shortlists(
    log: &mut Log,
    pool: &SqlitePool,
    dims: usize,
    q: &[u8],
) -> Result<(), String> {
    let kinds: &[(&str, &str, &str, &str)] = &[
        (
            "int8",
            "vec_quantize_int8(embedding, 'unit')",
            "vec_quantize_int8(?, 'unit')",
            "vec_distance_cosine(vec_int8(s.embedding), vec_int8(?1))",
        ),
        (
            "binary",
            "vec_quantize_binary(embedding)",
            "vec_quantize_binary(?)",
            "vec_distance_hamming(vec_bit(s.embedding), vec_bit(?1))",
        ),
        (
            "prefix256",
            "vec_normalize(vec_slice(embedding, 0, 256))",
            "vec_normalize(vec_slice(?, 0, 256))",
            "vec_distance_cosine(s.embedding, ?1)",
        ),
    ];
    for &(kind, fill, quantize, distance) in kinds {
        if kind == "prefix256" && dims <= 256 {
            continue;
        }
        let table = format!("search_shortlist_{kind}");
        let t = Instant::now();
        sqlx::raw_sql(AssertSqlSafe(format!(
            "CREATE TABLE {table} (
               key_id   INTEGER NOT NULL REFERENCES search_vector_keys(id) ON DELETE CASCADE,
               space_id INTEGER NOT NULL REFERENCES embedding_spaces(id) ON DELETE CASCADE,
               embedding BLOB NOT NULL,
               PRIMARY KEY (key_id, space_id)
             );
             INSERT INTO {table} SELECT key_id, space_id, {fill} FROM search_vectors WHERE space_id = 1;"
        )))
        .execute(pool)
        .await
        .map_err(err)?;
        let fill_time = t.elapsed();
        let bytes: i64 = sqlx::query_scalar(AssertSqlSafe(format!(
            "SELECT sum(length(embedding)) FROM {table}"
        )))
        .fetch_one(pool)
        .await
        .map_err(err)?;
        let short_q: Vec<u8> = sqlx::query_scalar(AssertSqlSafe(format!("SELECT {quantize}")))
            .bind(q)
            .fetch_one(pool)
            .await
            .map_err(err)?;
        let stage1 = format!(
            "SELECT c.id, c.key_id, {distance} AS d
             FROM story_entries se
             JOIN search_chunks c ON c.entry_id = se.id
             JOIN {table} s ON s.key_id = c.key_id AND s.space_id = ?4
             WHERE se.story_id = ?2 AND (se.branch_id IS NULL AND se.position <= ?3)
             ORDER BY d LIMIT 200"
        );
        let (s_first, s_med, s_max, _) = time_runs(|| async {
            let rows = sqlx::query(AssertSqlSafe(stage1.clone()))
                .bind(&short_q)
                .bind("s0")
                .bind(i64::MAX)
                .bind(1i64)
                .fetch_all(pool)
                .await
                .map_err(err)?;
            Ok(rows.len())
        })
        .await?;
        let both = format!(
            "WITH short AS ({stage1})
             SELECT short.id, vec_distance_cosine(v.embedding, ?5) AS d
             FROM short JOIN search_vectors v ON v.key_id = short.key_id AND v.space_id = ?4
             ORDER BY d LIMIT 50"
        );
        let (first, med, max, rows) = time_runs(|| async {
            let rows = sqlx::query(AssertSqlSafe(both.clone()))
                .bind(&short_q)
                .bind("s0")
                .bind(i64::MAX)
                .bind(1i64)
                .bind(q)
                .fetch_all(pool)
                .await
                .map_err(err)?;
            Ok(rows.len())
        })
        .await?;
        log.line(format!(
            "R8 dims={dims:4} shortlist {kind:9} bytes={:.1}MB fill={fill_time:.1?} scan200 median={s_med:.1?} (first={s_first:.1?} max={s_max:.1?}) +rerank rows={rows} first={first:.1?} median={med:.1?} max={max:.1?}",
            bytes as f64 / 1e6
        ));
    }
    Ok(())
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

/// Planted in about one chunk in 670, as a rare name.
pub(crate) const RARE_WORD: &str = "Zhaelindra";

/// Chunk text drawn from a 30k-word vocabulary by rank^-1.07.
pub(crate) struct Zipf {
    pub(crate) vocab: Vec<String>,
    cdf: Vec<f64>,
}

impl Zipf {
    pub(crate) fn new(rng: &mut Rng) -> Self {
        let vocab = vocabulary(rng, 30_000);
        let mut cdf = Vec::with_capacity(vocab.len());
        let mut acc = 0.0;
        for r in 1..=vocab.len() {
            acc += 1.0 / (r as f64).powf(1.07);
            cdf.push(acc);
        }
        Self { vocab, cdf }
    }

    /// A mid-frequency word of at least 4 letters.
    pub(crate) fn mid_word(&self) -> String {
        self.vocab
            .iter()
            .skip(4)
            .find(|w| w.len() >= 4)
            .cloned()
            .unwrap_or_else(|| self.vocab[4].clone())
    }

    pub(crate) fn chunk(&self, rng: &mut Rng, words: usize) -> String {
        let total = self.cdf[self.cdf.len() - 1];
        let mut text = String::with_capacity(words * 7);
        for w in 0..words {
            let x = rng.unit() * total;
            let i = self
                .cdf
                .partition_point(|c| *c < x)
                .min(self.vocab.len() - 1);
            if w > 0 {
                text.push_str(if rng.below(12) == 0 { ". " } else { " " });
            }
            text.push_str(&self.vocab[i]);
        }
        if rng.below(670) == 0 {
            text.push(' ');
            text.push_str(RARE_WORD);
        }
        text
    }
}

#[cfg(test)]
mod tests {
    use sqlx::Row;

    use super::*;
    use crate::test_db::{memory_pool, run_migrations};

    /// Under `target/`, not `%TEMP%`, so the bench files sit on the repo's drive (a Dev Drive
    /// here, which Defender scans asynchronously).
    pub(super) fn scratch_dir() -> std::path::PathBuf {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("target/spike-tmp");
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    async fn migrated_file_pool(name: &str, conns: u32) -> (SqlitePool, std::path::PathBuf) {
        let path = scratch_dir().join(format!("aventura-spike-{name}.db"));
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
        let path = scratch_dir().join("aventura-spike-pool.db");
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

    async fn exec_sql(pool: &SqlitePool, sql: &str) {
        sqlx::raw_sql(AssertSqlSafe(sql.to_owned()))
            .execute(pool)
            .await
            .unwrap();
    }

    async fn try_sql(pool: &SqlitePool, sql: &str) -> Result<(), String> {
        sqlx::raw_sql(AssertSqlSafe(sql.to_owned()))
            .execute(pool)
            .await
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    async fn eqp(pool: &SqlitePool, sql: &str) -> String {
        sqlx::query(AssertSqlSafe(format!("EXPLAIN QUERY PLAN {sql}")))
            .fetch_all(pool)
            .await
            .unwrap()
            .iter()
            .map(|r| r.get::<String, _>(3))
            .collect::<Vec<_>>()
            .join(" | ")
    }

    async fn seed_lore(pool: &SqlitePool, story: &str, id: &str, name: &str, description: &str) {
        sqlx::query(
            "INSERT INTO entries (id, story_id, name, type, description, created_at, updated_at)
             VALUES (?, ?, ?, 'character', ?, 0, 0)",
        )
        .bind(id)
        .bind(story)
        .bind(name)
        .bind(description)
        .execute(pool)
        .await
        .unwrap();
    }

    async fn seed_chapter(pool: &SqlitePool, story: &str, id: &str, entry: &str, summary: &str) {
        sqlx::query(
            "INSERT INTO chapters (id, story_id, number, start_entry_id, end_entry_id, entry_count, summary, created_at)
             VALUES (?, ?, 1, ?, ?, 1, ?, 0)",
        )
        .bind(id)
        .bind(story)
        .bind(entry)
        .bind(entry)
        .bind(summary)
        .execute(pool)
        .await
        .unwrap();
    }

    /// One `search_sources` row for `col = id`, one chunk per text, keys shared by text.
    async fn index_source(pool: &SqlitePool, col: &str, id: &str, texts: &[&str]) -> i64 {
        let source: i64 = sqlx::query_scalar(AssertSqlSafe(format!(
            "INSERT INTO search_sources ({col}, index_version) VALUES (?, 1) RETURNING id"
        )))
        .bind(id)
        .fetch_one(pool)
        .await
        .unwrap();
        for (i, text) in texts.iter().enumerate() {
            sqlx::query(
                "INSERT INTO search_vector_keys (hash) VALUES (?) ON CONFLICT (hash) DO NOTHING",
            )
            .bind(text.as_bytes())
            .execute(pool)
            .await
            .unwrap();
            sqlx::query(
                "INSERT INTO search_chunks (source_id, ordinal, text, key_id, scope)
                 VALUES (?, ?, ?, (SELECT id FROM search_vector_keys WHERE hash = ?), 'st-s')",
            )
            .bind(source)
            .bind(i as i64)
            .bind(*text)
            .bind(text.as_bytes())
            .execute(pool)
            .await
            .unwrap();
        }
        source
    }

    async fn sources_for(pool: &SqlitePool, col: &str, id: &str) -> i64 {
        sqlx::query_scalar(AssertSqlSafe(format!(
            "SELECT count(*) FROM search_sources WHERE {col} = ?"
        )))
        .bind(id)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    /// The query behind sync/device.rs's `every_story_and_pack_table_is_counted_or_excluded`.
    async fn uncovered_sync_tables(pool: &SqlitePool) -> Vec<String> {
        const NOT_COUNTED: &[&str] = &[
            "world_state_changes",
            "world_state_snapshots",
            "background_images",
            "kept_separate",
            "style_reviews",
            "pack_runtime_variables",
        ];
        let tables: Vec<String> = sqlx::query_scalar(
            "SELECT DISTINCT m.name FROM sqlite_master m, pragma_table_info(m.name) c
             WHERE m.type = 'table' AND c.name IN ('story_id', 'pack_id') AND m.name != 'stories'",
        )
        .fetch_all(pool)
        .await
        .unwrap();
        let triggers: Vec<String> =
            sqlx::query_scalar("SELECT name FROM sqlite_master WHERE type = 'trigger'")
                .fetch_all(pool)
                .await
                .unwrap();
        tables
            .into_iter()
            .filter(|t| !NOT_COUNTED.contains(&t.as_str()))
            .filter(|t| {
                !["ins", "upd", "del"]
                    .iter()
                    .all(|op| triggers.contains(&format!("sync_edit_{t}_{op}")))
            })
            .collect()
    }

    // R9: S2 (`search_sources`) cascades, staleness triggers, plans and the CHECK form of the
    // one-FK rule. `cargo test search_spike::tests::r9 -- --nocapture`.
    #[tokio::test]
    async fn r9_search_sources_functional() {
        register();
        let pool = memory_pool().await;
        run_migrations(&pool, 0, i64::MAX).await;
        assert_eq!(one_i64(&pool, "PRAGMA foreign_keys").await, 1);
        exec_sql(&pool, &ddl_049_sources(Some("3"))).await;
        exec_sql(&pool, ddl_050()).await;
        exec_sql(
            &pool,
            "INSERT INTO embedding_spaces VALUES (1, 'test', 'm', '1', 4, 0)",
        )
        .await;
        assert_eq!(uncovered_sync_tables(&pool).await, Vec::<String>::new());

        seed_story(&pool, "s").await;
        seed_entry(&pool, "s", "e1", 1, "raw one").await;
        seed_entry(&pool, "s", "e2", 2, "raw two").await;
        seed_entry(&pool, "s", "e3", 3, "raw three").await;
        seed_lore(&pool, "s", "l1", "Zhaelindra", "a sellsword").await;
        seed_lore(&pool, "s", "l2", "Lantern", "an old lantern").await;
        seed_chapter(&pool, "s", "c1", "e1", "the first chapter").await;
        index_source(
            &pool,
            "entry_id",
            "e1",
            &["Zhaelindra drew her blade", "shared chunk"],
        )
        .await;
        index_source(&pool, "entry_id", "e2", &["the lantern flickered"]).await;
        index_source(&pool, "entry_id", "e3", &["a third entry"]).await;
        index_source(&pool, "lore_id", "l1", &["Zhaelindra a sellsword"]).await;
        // A lore copy's text matches a story chunk: one key, one vector.
        index_source(&pool, "lore_id", "l2", &["shared chunk"]).await;
        index_source(&pool, "chapter_id", "c1", &["the first chapter"]).await;
        exec_sql(
            &pool,
            "INSERT INTO search_vectors SELECT id, 1, vec_f32('[1,0,0,0]') FROM search_vector_keys",
        )
        .await;
        assert_eq!(
            one_i64(&pool, "SELECT count(*) FROM search_sources").await,
            6
        );
        assert_eq!(
            one_i64(&pool, "SELECT count(*) FROM search_vectors").await,
            6
        );

        // The child lookups a cascade or a staleness trigger runs must use the partial indexes.
        for (col, idx) in [
            ("entry_id", "idx_search_sources_entry"),
            ("lore_id", "idx_search_sources_lore"),
            ("chapter_id", "idx_search_sources_chapter"),
        ] {
            for sql in [
                format!("SELECT id FROM search_sources WHERE {col} = ?"),
                format!("DELETE FROM search_sources WHERE {col} = ?"),
            ] {
                let plan = eqp(&pool, &sql).await;
                eprintln!("R9 plan: {sql} => {plan}");
                assert!(plan.contains(idx), "{sql} => {plan}");
            }
        }
        let story_join = "SELECT c.id FROM story_entries se
             JOIN search_sources src ON src.entry_id = se.id
             JOIN search_chunks c ON c.source_id = src.id
             WHERE se.story_id = ?1 AND ((se.branch_id IS NULL AND se.position <= ?2)
                OR (se.branch_id = ?3 AND se.position <= ?4))";
        let lore_join = "SELECT c.id FROM entries e
             JOIN search_sources src ON src.lore_id = e.id
             JOIN search_chunks c ON c.source_id = src.id
             WHERE e.story_id = ?1 AND e.branch_id IS ?2";
        let fts_join = "SELECT c.id FROM search_chunks_fts
             JOIN search_chunks c ON c.id = search_chunks_fts.rowid
             JOIN search_sources src ON src.id = c.source_id
             JOIN story_entries se ON se.id = src.entry_id
             WHERE search_chunks_fts MATCH ?1 AND se.story_id = ?2
               AND ((se.branch_id IS NULL AND se.position <= ?3))";
        for (name, sql) in [
            ("story join", story_join),
            ("lore join", lore_join),
            ("fts story join", fts_join),
        ] {
            let plan = eqp(&pool, sql).await;
            eprintln!("R9 plan: {name} => {plan}");
            assert!(!plan.contains("SCAN src"), "{name} => {plan}");
        }

        // No-op writes and writes to other columns keep every source.
        for sql in [
            "UPDATE story_entries SET content = content WHERE id = 'e1'",
            "UPDATE entries SET name = name, description = description WHERE id = 'l1'",
            "UPDATE entries SET state = '{}', mention_count = 3 WHERE id = 'l1'",
            "UPDATE chapters SET summary = summary WHERE id = 'c1'",
            "UPDATE chapters SET title = 'T' WHERE id = 'c1'",
        ] {
            exec_sql(&pool, sql).await;
            assert_eq!(
                one_i64(&pool, "SELECT count(*) FROM search_sources").await,
                6,
                "{sql}"
            );
        }

        // A text edit in each corpus drops its source, chunks and FTS rows.
        let zhael =
            "SELECT count(*) FROM search_chunks_fts WHERE search_chunks_fts MATCH 'zhaelindra'";
        assert_eq!(one_i64(&pool, zhael).await, 2);
        exec_sql(
            &pool,
            "UPDATE entries SET description = 'a retired sellsword' WHERE id = 'l1'",
        )
        .await;
        assert_eq!(sources_for(&pool, "lore_id", "l1").await, 0);
        assert_eq!(one_i64(&pool, zhael).await, 1);
        exec_sql(
            &pool,
            "UPDATE chapters SET keywords = '[\"blade\"]' WHERE id = 'c1'",
        )
        .await;
        assert_eq!(sources_for(&pool, "chapter_id", "c1").await, 0);
        exec_sql(
            &pool,
            "UPDATE story_entries SET content = 'edited' WHERE id = 'e2'",
        )
        .await;
        assert_eq!(sources_for(&pool, "entry_id", "e2").await, 0);
        assert_eq!(
            one_i64(
                &pool,
                "SELECT count(*) FROM search_chunks_fts WHERE search_chunks_fts MATCH 'lantern'"
            )
            .await,
            0
        );

        // Deletes cascade; the key the lore copy shared with e1 stays live.
        exec_sql(&pool, "DELETE FROM entries WHERE id = 'l2'").await;
        assert_eq!(sources_for(&pool, "lore_id", "l2").await, 0);
        assert_eq!(
            one_i64(
                &pool,
                "SELECT orphaned_at IS NULL FROM search_vector_keys WHERE hash = CAST('shared chunk' AS BLOB)"
            )
            .await,
            1
        );
        exec_sql(&pool, "DELETE FROM story_entries WHERE id = 'e3'").await;
        assert_eq!(sources_for(&pool, "entry_id", "e3").await, 0);
        index_source(&pool, "chapter_id", "c1", &["the first chapter"]).await;
        exec_sql(&pool, "DELETE FROM chapters WHERE id = 'c1'").await;
        assert_eq!(sources_for(&pool, "chapter_id", "c1").await, 0);

        // Rollback restores lore rows with INSERT OR REPLACE (rollbackService → addEntryStatement).
        index_source(&pool, "lore_id", "l1", &["Zhaelindra a retired sellsword"]).await;
        exec_sql(
            &pool,
            "INSERT OR REPLACE INTO entries (id, story_id, name, type, description, created_at, updated_at)
             VALUES ('l1', 's', 'Zhaelindra', 'character', 'a retired sellsword', 0, 0)",
        )
        .await;
        // REPLACE deletes the old row first, and the FK cascade fires, so the row is re-indexed
        // even though its text is unchanged. Its keys survive, so no vector is lost.
        assert_eq!(sources_for(&pool, "lore_id", "l1").await, 0);
        assert_eq!(
            one_i64(
                &pool,
                "SELECT count(*) FROM search_vector_keys WHERE hash = CAST('Zhaelindra a retired sellsword' AS BLOB)"
            )
            .await,
            1
        );

        // GC deletes orphaned keys; their vectors go by cascade.
        exec_sql(
            &pool,
            "DELETE FROM search_vector_keys WHERE orphaned_at IS NOT NULL",
        )
        .await;
        assert_eq!(
            one_i64(&pool, "SELECT count(*) FROM search_vectors").await,
            one_i64(&pool, "SELECT count(*) FROM search_vector_keys WHERE id IN (SELECT key_id FROM search_vectors)").await
        );
        assert_eq!(
            one_i64(
                &pool,
                "SELECT count(*) FROM search_vectors WHERE key_id NOT IN (SELECT id FROM search_vector_keys)"
            )
            .await,
            0
        );

        // The story delete path (sync replace) cascades through every corpus.
        seed_lore(&pool, "s", "l3", "Ash", "ash").await;
        index_source(&pool, "lore_id", "l3", &["ash"]).await;
        exec_sql(&pool, "DELETE FROM stories WHERE id = 's'").await;
        for table in ["search_sources", "search_chunks", "search_chunks_fts"] {
            assert_eq!(
                one_i64(&pool, &format!("SELECT count(*) FROM {table}")).await,
                0,
                "{table}"
            );
        }
        exec_sql(&pool, "DELETE FROM embedding_spaces").await;
        assert_eq!(
            one_i64(&pool, "SELECT count(*) FROM search_vectors").await,
            0
        );

        // The CHECK form: zero or two source columns are refused.
        seed_story(&pool, "t").await;
        seed_entry(&pool, "t", "te", 1, "x").await;
        seed_lore(&pool, "t", "tl", "X", "x").await;
        assert!(
            try_sql(
                &pool,
                "INSERT INTO search_sources (index_version) VALUES (1)"
            )
            .await
            .is_err()
        );
        assert!(try_sql(
            &pool,
            "INSERT INTO search_sources (entry_id, lore_id, index_version) VALUES ('te', 'tl', 1)"
        )
        .await
        .is_err());
        // A fourth corpus column can be added, but the CHECK can't learn about it.
        exec_sql(
            &pool,
            "ALTER TABLE search_sources ADD COLUMN beat_id TEXT REFERENCES story_beats(id) ON DELETE CASCADE",
        )
        .await;
        exec_sql(
            &pool,
            "INSERT INTO story_beats (id, story_id, title) VALUES ('b1', 't', 'Beat')",
        )
        .await;
        let beat = try_sql(
            &pool,
            "INSERT INTO search_sources (beat_id, index_version) VALUES ('b1', 1)",
        )
        .await;
        eprintln!("R9 CHECK form, beat-only row after ADD COLUMN: {beat:?}");
        assert!(beat.is_err());
        assert_eq!(uncovered_sync_tables(&pool).await, Vec::<String>::new());
    }

    // R9: the one-FK rule as triggers, which a later corpus column can extend without a rebuild.
    #[tokio::test]
    async fn r9_one_fk_rule_as_triggers() {
        register();
        let pool = memory_pool().await;
        run_migrations(&pool, 0, i64::MAX).await;
        exec_sql(&pool, &ddl_049_sources_trigger_rule(Some("3"))).await;
        assert_eq!(
            one_i64(
                &pool,
                "SELECT count(*) FROM sqlite_master WHERE name = 'search_sources' AND sql LIKE '%CHECK%'"
            )
            .await,
            0
        );
        seed_story(&pool, "s").await;
        seed_entry(&pool, "s", "e1", 1, "x").await;
        seed_lore(&pool, "s", "l1", "X", "x").await;

        let none = try_sql(
            &pool,
            "INSERT INTO search_sources (index_version) VALUES (1)",
        )
        .await;
        assert!(none.unwrap_err().contains("exactly one source column"));
        assert!(try_sql(
            &pool,
            "INSERT INTO search_sources (entry_id, lore_id, index_version) VALUES ('e1', 'l1', 1)"
        )
        .await
        .is_err());
        exec_sql(
            &pool,
            "INSERT INTO search_sources (entry_id, index_version) VALUES ('e1', 1)",
        )
        .await;
        assert!(
            try_sql(
                &pool,
                "UPDATE search_sources SET lore_id = 'l1' WHERE entry_id = 'e1'"
            )
            .await
            .is_err()
        );

        exec_sql(
            &pool,
            &format!(
                "ALTER TABLE search_sources ADD COLUMN beat_id TEXT REFERENCES story_beats(id) ON DELETE CASCADE;
                 CREATE UNIQUE INDEX idx_search_sources_beat ON search_sources(beat_id) WHERE beat_id IS NOT NULL;
                 {}",
                one_fk_triggers(&["entry_id", "lore_id", "chapter_id", "beat_id"])
            ),
        )
        .await;
        exec_sql(
            &pool,
            "INSERT INTO story_beats (id, story_id, title) VALUES ('b1', 's', 'Beat')",
        )
        .await;
        exec_sql(
            &pool,
            "INSERT INTO search_sources (beat_id, index_version) VALUES ('b1', 1)",
        )
        .await;
        assert!(try_sql(
            &pool,
            "INSERT INTO search_sources (beat_id, lore_id, index_version) VALUES ('b1', 'l1', 1)"
        )
        .await
        .is_err());
        let plan = eqp(&pool, "SELECT id FROM search_sources WHERE beat_id = ?").await;
        assert!(plan.contains("idx_search_sources_beat"), "{plan}");
        exec_sql(&pool, "DELETE FROM story_beats WHERE id = 'b1'").await;
        assert_eq!(sources_for(&pool, "beat_id", "b1").await, 0);
        assert_eq!(uncovered_sync_tables(&pool).await, Vec::<String>::new());
    }

    // R9: does a cascade's child lookup use the partial index? Time lore deletes with it and
    // without it. `cargo test --release search_spike::tests::r9b -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn r9b_cascade_lookup_timing() {
        register();
        const ROWS: usize = 20_000;
        const DELETES: usize = 500;
        let (pool, path) = migrated_file_pool("r9b", 1).await;
        exec_sql(&pool, &ddl_049_sources(None)).await;
        let mut tx = pool.begin().await.unwrap();
        sqlx::query(
            "INSERT INTO stories (id, title, created_at, updated_at) VALUES ('s', 't', 0, 0)",
        )
        .execute(&mut *tx)
        .await
        .unwrap();
        let mut key = 0i64;
        for i in 0..ROWS {
            for (corpus, col) in [("e", "entry_id"), ("l", "lore_id")] {
                let id = format!("{corpus}{i}");
                let insert = if corpus == "e" {
                    "INSERT INTO story_entries (id, story_id, type, content, position, created_at)
                     VALUES (?, 's', 'narration', 'x', ?, 0)"
                } else {
                    "INSERT INTO entries (id, story_id, name, type, created_at, updated_at)
                     VALUES (?, 's', ?, 'character', 0, 0)"
                };
                sqlx::query(insert)
                    .bind(&id)
                    .bind(i as i64)
                    .execute(&mut *tx)
                    .await
                    .unwrap();
                let source: i64 = sqlx::query_scalar(AssertSqlSafe(format!(
                    "INSERT INTO search_sources ({col}, index_version) VALUES (?, 1) RETURNING id"
                )))
                .bind(&id)
                .fetch_one(&mut *tx)
                .await
                .unwrap();
                key += 1;
                sqlx::query("INSERT INTO search_vector_keys (id, hash) VALUES (?, ?)")
                    .bind(key)
                    .bind(key.to_le_bytes().to_vec())
                    .execute(&mut *tx)
                    .await
                    .unwrap();
                sqlx::query(
                    "INSERT INTO search_chunks (source_id, ordinal, text, key_id, scope) VALUES (?, 0, 'x', ?, 'st-s')",
                )
                .bind(source)
                .bind(key)
                .execute(&mut *tx)
                .await
                .unwrap();
            }
        }
        tx.commit().await.unwrap();
        sqlx::query("ANALYZE").execute(&pool).await.unwrap();

        let mut next = 0usize;
        for label in ["with partial index", "index dropped"] {
            if label == "index dropped" {
                exec_sql(&pool, "DROP INDEX idx_search_sources_lore").await;
            }
            let mut times = Vec::new();
            for _ in 0..DELETES {
                let t = Instant::now();
                sqlx::query("DELETE FROM entries WHERE id = ?")
                    .bind(format!("l{next}"))
                    .execute(&pool)
                    .await
                    .unwrap();
                times.push(t.elapsed());
                next += 1;
            }
            let left = one_i64(
                &pool,
                "SELECT count(*) FROM search_sources WHERE lore_id IS NOT NULL",
            )
            .await;
            eprintln!(
                "R9b lore delete, {label:18} sources={} lore_left={left} median={:?} max={:?}",
                ROWS * 2,
                median(times.clone()),
                times.iter().max().unwrap()
            );
            assert_eq!(left as usize, ROWS - next);
        }
        pool.close().await;
        for suffix in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(format!("{}{suffix}", path.display()));
        }
    }

    // R8 on desktop, through the bench's own code. `cargo test --release search_spike::tests::r8 -- --ignored --nocapture`.
    #[tokio::test(flavor = "multi_thread")]
    #[ignore]
    async fn r8_search_vectors() {
        register();
        let dir = scratch_dir().join("aventura-spike-r8");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let mut log = Log {
            app: None,
            file: None,
        };
        r8(&mut log, &dir, 10_000, &[256, 512, 1024, 1536, 3072])
            .await
            .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }
}
