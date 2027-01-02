//! Every way tried to work out what a branch sees, checked against the app's logic and timed on a
//! cut-down search schema with one chunk per entry. ../../README.md explains the forms.

mod common;

use std::collections::HashMap;
use std::time::{Duration, Instant};

use sqlx::{AssertSqlSafe, Row, SqlitePool};

/// The recursion, starting from the SQL expression `$start`.
macro_rules! line {
    ($start:literal) => {
        concat!(
            "WITH RECURSIVE line(branch_id, max_position) AS (
               SELECT ", $start, ", 9223372036854775807
               UNION
               SELECT p.id, coalesce((SELECT position FROM story_entries WHERE id = b.fork_entry_id),
                                     9223372036854775807)
               FROM line JOIN story_branches b ON b.id = line.branch_id
               LEFT JOIN story_branches p ON p.id = b.parent_branch_id)"
        )
    };
}

const CTE: &str = line!("?2");

/// `seen_*` views list (entry, branch that sees it). Each is a different way to get the same rows.
const VIEWS: &str = concat!(
    "
-- A plain recursive view: it walks every branch in the library, then filters.
CREATE VIEW line_recursive AS
WITH RECURSIVE line(story_id, view_branch_id, branch_id, max_position) AS (
  SELECT story_id, id, id, 9223372036854775807 FROM story_branches
  UNION
  SELECT line.story_id, line.view_branch_id, p.id,
         coalesce((SELECT position FROM story_entries WHERE id = b.fork_entry_id), 9223372036854775807)
  FROM line JOIN story_branches b ON b.id = line.branch_id
  LEFT JOIN story_branches p ON p.id = b.parent_branch_id)
SELECT * FROM line UNION ALL SELECT id, NULL, NULL, 9223372036854775807 FROM stories;

-- The parents walked again for each (entry, branch) pair.
CREATE VIEW seen_walk AS
SELECT se.id AS entry_id, se.story_id, se.position, v.id AS view_branch_id
FROM story_branches v JOIN story_entries se ON se.story_id = v.story_id
WHERE EXISTS (", line!("v.id"), "
  SELECT 1 FROM line WHERE line.branch_id IS se.branch_id AND se.position <= line.max_position)
UNION ALL SELECT id, story_id, position, NULL FROM story_entries WHERE branch_id IS NULL;

-- The lines kept in a table.
CREATE TABLE line_stored (story_id TEXT, view_branch_id TEXT, branch_id TEXT, max_position INTEGER);
CREATE INDEX line_stored_view ON line_stored(story_id, view_branch_id, branch_id, max_position);

CREATE VIEW viewers AS SELECT story_id, id AS view_branch_id FROM story_branches
                       UNION ALL SELECT id, NULL FROM stories;

-- The chosen view, first without DISTINCT.
CREATE VIEW line_json AS
SELECT v.story_id, v.view_branch_id, j.value ->> 0 AS branch_id, j.value ->> 1 AS max_position
FROM viewers v CROSS JOIN json_each((", line!("v.view_branch_id"), "
  SELECT json_group_array(json_array(branch_id, max_position)) FROM line)) j;
CREATE VIEW line_json_distinct AS
SELECT DISTINCT v.story_id, v.view_branch_id,
       j.value ->> 0 AS branch_id, j.value ->> 1 AS max_position, j.key AS depth
FROM viewers v CROSS JOIN json_each((", line!("v.view_branch_id"), "
  SELECT json_group_array(json_array(branch_id, max_position)) FROM line)) j;
"
);

fn seen_view(line: &str) -> String {
    format!(
        "CREATE VIEW seen_{line} AS
         SELECT se.id AS entry_id, se.story_id, se.position, l.view_branch_id
         FROM line_{line} l JOIN story_entries se ON se.story_id = l.story_id
          AND se.branch_id IS l.branch_id AND se.position <= l.max_position;"
    )
}

const SEEN: [&str; 5] = ["recursive", "walk", "stored", "json", "json_distinct"];

async fn database() -> SqlitePool {
    let pool = common::migrated().await;
    let mut sql = VIEWS.to_owned();
    for line in SEEN.iter().filter(|l| **l != "walk") {
        sql += &seen_view(line);
    }
    sqlx::raw_sql(AssertSqlSafe(sql))
        .execute(&pool)
        .await
        .unwrap();
    pool
}

async fn fill_stored(pool: &SqlitePool) {
    sqlx::raw_sql("DELETE FROM line_stored; INSERT INTO line_stored SELECT * FROM line_recursive;")
        .execute(pool)
        .await
        .unwrap();
}

struct Entry {
    id: String,
    branch: Option<String>,
    position: i64,
}

struct Branch {
    id: String,
    parent: Option<String>,
    fork: String,
}

fn add(entries: &mut Vec<Entry>, story: &str, branch: Option<String>, from: i64, n: i64) {
    for position in from..from + n {
        let id = format!("{story}-0000-4000-8000-{:012}", entries.len());
        entries.push(Entry {
            id,
            branch: branch.clone(),
            position,
        });
    }
}

async fn insert(pool: &SqlitePool, story: &str, entries: &[Entry], branches: &[Branch]) {
    let mut tx = pool.begin().await.unwrap();
    sqlx::query("INSERT INTO stories (id, title, created_at, updated_at) VALUES (?, 't', 0, 0)")
        .bind(story)
        .execute(&mut *tx)
        .await
        .unwrap();
    for b in branches {
        sqlx::query(
            "INSERT INTO story_branches (id, story_id, name, parent_branch_id, fork_entry_id, created_at)
             VALUES (?, ?, 'b', ?, ?, 0)",
        )
        .bind(&b.id)
        .bind(story)
        .bind(&b.parent)
        .bind(&b.fork)
        .execute(&mut *tx)
        .await
        .unwrap();
    }
    for e in entries {
        sqlx::query(
            "INSERT INTO story_entries (id, story_id, type, content, position, created_at, branch_id)
             VALUES (?, ?, 'narration', 'x', ?, 0, ?)",
        )
        .bind(&e.id).bind(story).bind(e.position).bind(&e.branch).execute(&mut *tx).await.unwrap();
    }
    tx.commit().await.unwrap();
}

/// The rule as the story store had it before the views.
fn app_visible(entries: &[Entry], branches: &[Branch], current: Option<&str>) -> Vec<String> {
    let find = |id: &str| branches.iter().find(|b| b.id == id);
    let mut lineage: Vec<&Branch> = Vec::new();
    let mut next = current.and_then(find);
    while let Some(b) = next {
        if lineage.iter().any(|x| x.id == b.id) {
            break;
        }
        lineage.insert(0, b);
        next = b.parent.as_deref().and_then(find);
    }
    let positions: HashMap<&str, i64> = entries
        .iter()
        .map(|e| (e.id.as_str(), e.position))
        .collect();
    let fork = |b: &&Branch| positions.get(b.fork.as_str()).copied();
    let mut segments = vec![(None, lineage.first().and_then(fork))];
    for (i, b) in lineage.iter().enumerate() {
        segments.push((Some(b.id.as_str()), lineage.get(i + 1).and_then(fork)));
    }
    let sees = |e: &&Entry| {
        segments.iter().any(|(branch, max)| {
            e.branch.as_deref() == *branch && max.is_none_or(|m| e.position <= m)
        })
    };
    let mut ids: Vec<String> = entries.iter().filter(sees).map(|e| e.id.clone()).collect();
    ids.sort();
    ids
}

struct Rng(u64);

impl Rng {
    fn below(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % n as u64) as usize
    }
}

#[tokio::test]
async fn every_form_matches_the_app() {
    let pool = database().await;
    let mut rng = Rng(0x9E37_79B9_7F4A_7C15);
    let (mut views, mut nested, mut lost_forks) = (0, 0, 0);
    for s in 0..100 {
        let story = format!("{s:08}");
        let (mut entries, mut branches) = (Vec::new(), Vec::<Branch>::new());
        add(&mut entries, &story, None, 0, 3 + rng.below(20) as i64);
        for b in 0..rng.below(8) {
            let parent = match branches.len() {
                0 => None,
                _ if rng.below(3) == 0 => None,
                n => Some(branches[rng.below(n)].id.clone()),
            };
            let own: Vec<&Entry> = entries.iter().filter(|e| e.branch == parent).collect();
            if own.is_empty() {
                continue;
            }
            let fork = own[rng.below(own.len())];
            let (fork, from) = (fork.id.clone(), fork.position + 1);
            let id = format!("{story}-b{b}");
            branches.push(Branch {
                id: id.clone(),
                parent,
                fork,
            });
            add(&mut entries, &story, Some(id), from, rng.below(12) as i64);
        }
        if !branches.is_empty() && rng.below(4) == 0 {
            let lost = branches[rng.below(branches.len())].fork.clone();
            entries.retain(|e| e.id != lost);
            lost_forks += 1;
        }
        insert(&pool, &story, &entries, &branches).await;
        fill_stored(&pool).await;
        for current in std::iter::once(None).chain(branches.iter().map(Some)) {
            let id = current.map(|b| b.id.as_str());
            let want = app_visible(&entries, &branches, id);
            let mut forms = vec![format!(
                "{CTE} SELECT se.id FROM line l JOIN story_entries se ON se.story_id = ?1
                 AND se.branch_id IS l.branch_id AND se.position <= l.max_position ORDER BY se.id"
            )];
            forms.extend(SEEN.map(|v| {
                format!(
                    "SELECT entry_id FROM seen_{v} WHERE story_id = ?1 AND view_branch_id IS ?2
                     ORDER BY entry_id"
                )
            }));
            for sql in forms {
                let got: Vec<String> = sqlx::query_scalar(AssertSqlSafe(sql.clone()))
                    .bind(&story)
                    .bind(id)
                    .fetch_all(&pool)
                    .await
                    .unwrap();
                assert_eq!(got, want, "{story} {id:?} {sql}");
            }
            views += 1;
            nested += usize::from(current.is_some_and(|b| b.parent.is_some()));
        }
    }
    assert!(views > 250 && nested > 50 && lost_forks > 5);
    println!("{views} branch views match, {nested} nested, {lost_forks} stories with a lost fork");
}

/// The median of up to 9 runs, or a single run when it takes over 2 seconds.
async fn time(pool: &SqlitePool, sql: &str, binds: &[&str]) -> (Duration, Vec<i64>) {
    let mut times = Vec::new();
    loop {
        let t = Instant::now();
        let mut q = sqlx::query_scalar(AssertSqlSafe(sql.to_owned()));
        for b in binds {
            q = q.bind(b.to_string());
        }
        let rows = q.fetch_all(pool).await.unwrap();
        times.push(t.elapsed());
        if times.len() == 9 || times[0] > Duration::from_secs(2) {
            times.sort();
            return (times[times.len() / 2], rows);
        }
    }
}

/// 50 stories with 5 nested branches each. The measured one sees 4,250 entries from its last branch.
#[tokio::test]
async fn timings() {
    let pool = database().await;
    sqlx::raw_sql(
        "CREATE TABLE chunks (id INTEGER PRIMARY KEY, entry_id TEXT NOT NULL UNIQUE, text TEXT, scope TEXT);
         CREATE VIRTUAL TABLE fts USING fts5(text, scope, content = 'chunks', content_rowid = 'id');",
    )
    .execute(&pool).await.unwrap();
    let mut seen = Vec::new();
    for s in 0..50 {
        let story = format!("{s:08}");
        let k = if s == 17 { 5 } else { 1 };
        let (mut entries, mut branches) = (Vec::new(), Vec::new());
        add(&mut entries, &story, None, 0, 500 * k);
        for b in 0..5 {
            let parent = (b > 0).then(|| format!("{story}-b{}", b - 1));
            let from = (250 + b * 100) * k;
            let at_fork = |e: &&Entry| e.branch == parent && e.position == from - 1;
            let fork = entries.iter().find(at_fork).unwrap().id.clone();
            let id = format!("{story}-b{b}");
            branches.push(Branch {
                id: id.clone(),
                parent,
                fork,
            });
            add(&mut entries, &story, Some(id), from, 200 * k);
        }
        insert(&pool, &story, &entries, &branches).await;
        if s == 17 {
            seen = app_visible(&entries, &branches, Some("00000017-b4"));
        }
    }
    sqlx::raw_sql(
        "INSERT INTO chunks (entry_id, text, scope)
           SELECT id, CASE WHEN position % 97 = 0 THEN 'rare common words' ELSE 'common words here' END,
                  's' || story_id FROM story_entries;
         INSERT INTO fts (rowid, text, scope) SELECT id, text, scope FROM chunks;",
    )
    .execute(&pool).await.unwrap();
    let (story, branch) = ("00000017", "00000017-b4");
    let json = format!("[\"{}\"]", seen.join("\",\""));

    for grown in [false, true] {
        if grown {
            for s in 100..300 {
                let story = format!("{s:08}");
                let (mut entries, mut branches) = (Vec::new(), Vec::new());
                add(&mut entries, &story, None, 0, 20);
                for b in 0..10 {
                    branches.push(Branch {
                        id: format!("{story}-b{b}"),
                        parent: (b > 0).then(|| format!("{story}-b{}", b - 1)),
                        fork: entries[b].id.clone(),
                    });
                }
                insert(&pool, &story, &entries, &branches).await;
            }
        }
        fill_stored(&pool).await;
        let count: i64 = sqlx::query_scalar("SELECT count(*) FROM story_branches")
            .fetch_one(&pool)
            .await
            .unwrap();
        println!(
            "\n{} visible entries, {count} branches in the library",
            seen.len()
        );

        let words = "SELECT c.id FROM fts JOIN chunks c ON c.id = fts.rowid";
        let tail = "ORDER BY bm25(fts, 1.0, 0.0), c.id LIMIT 50";
        let entry = "JOIN story_entries se ON se.id = c.entry_id";
        let id_list = |ids: &str| {
            format!(
                "{words} {entry} WHERE fts MATCH ?3 AND se.story_id = ?1 AND se.id IN ({ids}) {tail}"
            )
        };
        let on_line = "se.branch_id IS l.branch_id AND se.position <= l.max_position";
        let mut forms = vec![
            (
                "recursion in the query, joined".to_owned(),
                format!(
                    "{CTE} {words} {entry} JOIN line l ON {on_line}
                         WHERE fts MATCH ?3 AND se.story_id = ?1 {tail}"
                ),
                Some(format!(
                    "{CTE} SELECT se.position FROM line l JOIN story_entries se
                              ON se.story_id = ?1 AND {on_line} ORDER BY se.position"
                )),
            ),
            (
                "recursion in the query, id IN (...)".to_owned(),
                format!(
                    "{CTE} {}",
                    id_list(&format!(
                        "SELECT se.id FROM line l CROSS JOIN story_entries se ON se.story_id = ?1 AND {on_line}"
                    ))
                ),
                None,
            ),
            (
                "JSON id list".to_owned(),
                id_list("SELECT value FROM json_each(?2)"),
                None,
            ),
        ];
        for view in SEEN {
            let load = format!(
                "SELECT position FROM seen_{view} WHERE story_id = ?1 AND view_branch_id IS ?2 ORDER BY position"
            );
            let search = |join: &str| {
                format!(
                    "SELECT c.id FROM fts {join} chunks c ON c.id = fts.rowid
                     {join} seen_{view} s ON s.entry_id = c.entry_id
                     WHERE fts MATCH ?3 AND s.story_id = ?1 AND s.view_branch_id IS ?2 {tail}"
                )
            };
            forms.push((format!("{view} view, JOIN"), search("JOIN"), Some(load)));
            forms.push((
                format!("{view} view, CROSS JOIN"),
                search("CROSS JOIN"),
                None,
            ));
        }

        let mut want: HashMap<&str, Vec<i64>> = HashMap::new();
        for (name, search, load) in &forms {
            let second = if name == "JSON id list" {
                json.as_str()
            } else {
                branch
            };
            let mut line = format!("{name:36}");
            for word in ["rare", "common"] {
                let matched = format!("scope:\"s{story}\" AND text:({word})");
                let (t, rows) = time(&pool, search, &[story, second, &matched]).await;
                line += &format!(" | {word} {:8.1} ms", t.as_secs_f64() * 1e3);
                assert_eq!(
                    want.entry(word).or_insert_with(|| rows.clone()),
                    &rows,
                    "{name}"
                );
                // Seconds per run, and more branches elsewhere don't change it: one size is enough.
                if grown && word == "rare" && t > Duration::from_millis(100) {
                    line += " | common not rerun";
                    break;
                }
            }
            if let Some(load) = load {
                let (t, rows) = time(&pool, load, &[story, branch]).await;
                line += &format!(" | load {:5.1} ms", t.as_secs_f64() * 1e3);
                assert_eq!(rows.len(), seen.len(), "{name}");
            }
            println!("{line}");
        }
    }
    let version = sqlx::query("SELECT sqlite_version()")
        .fetch_one(&pool)
        .await
        .unwrap();
    println!("\nSQLite {}", version.get::<String, _>(0));
}
