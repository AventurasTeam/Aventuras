//! Migration 052: its views, checked against the rule written out in Rust on generated stories, and
//! the trigger that keeps fork entries.

#[cfg(test)]
mod tests {
    use crate::test_db::migrated;
    use sqlx::SqlitePool;
    use std::collections::HashMap;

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

    /// A branch's own entries, and its ancestors' up to each fork, each with how far up its branch
    /// is. A fork whose entry is gone limits nothing.
    fn seen(entries: &[Entry], branches: &[Branch], view: Option<&str>) -> Vec<(String, i64)> {
        let positions: HashMap<&str, i64> = entries
            .iter()
            .map(|e| (e.id.as_str(), e.position))
            .collect();
        let mut line = vec![(view, None)];
        while let Some(id) = line.last().unwrap().0 {
            let branch = branches.iter().find(|b| b.id == id).unwrap();
            let fork = positions.get(branch.fork.as_str()).copied();
            line.push((branch.parent.as_deref(), fork));
        }
        let mut ids: Vec<(String, i64)> = entries
            .iter()
            .filter_map(|e| {
                let depth = line.iter().position(|(branch, max)| {
                    e.branch.as_deref() == *branch && max.is_none_or(|m| e.position <= m)
                })?;
                Some((e.id.clone(), depth as i64))
            })
            .collect();
        ids.sort();
        ids
    }

    /// The same sequence on every run.
    struct Rng(u64);

    impl Rng {
        fn below(&mut self, n: usize) -> usize {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            (self.0 % n as u64) as usize
        }
    }

    fn add(entries: &mut Vec<Entry>, story: &str, branch: Option<&str>, from: i64, n: usize) {
        for position in (from..).take(n) {
            entries.push(Entry {
                id: format!("{story}-e{}", entries.len()),
                branch: branch.map(String::from),
                position,
            });
        }
    }

    /// Up to seven branches, off main or each other. Siblings reuse positions.
    fn story(rng: &mut Rng, story: &str) -> (Vec<Entry>, Vec<Branch>) {
        let (mut entries, mut branches) = (Vec::new(), Vec::<Branch>::new());
        add(&mut entries, story, None, 0, 3 + rng.below(20));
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
            add(&mut entries, story, Some(&id), from, rng.below(12));
            branches.push(Branch { id, parent, fork });
        }
        (entries, branches)
    }

    async fn insert(pool: &SqlitePool, story: &str, entries: &[Entry], branches: &[Branch]) {
        let mut tx = pool.begin().await.unwrap();
        sqlx::query(
            "INSERT INTO stories (id, title, created_at, updated_at) VALUES (?, 't', 0, 0)",
        )
        .bind(story)
        .execute(&mut *tx)
        .await
        .unwrap();
        for b in branches {
            sqlx::query(
                "INSERT INTO story_branches
                   (id, story_id, name, parent_branch_id, fork_entry_id, created_at)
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
                "INSERT INTO story_entries
                   (id, story_id, type, content, position, created_at, branch_id)
                 VALUES (?, ?, 'narration', 'x', ?, 0, ?)",
            )
            .bind(&e.id)
            .bind(story)
            .bind(e.position)
            .bind(&e.branch)
            .execute(&mut *tx)
            .await
            .unwrap();
        }
        tx.commit().await.unwrap();
    }

    #[tokio::test]
    async fn each_branch_sees_its_own_entries_and_its_ancestors_up_to_each_fork() {
        let pool = migrated(i64::MAX).await;
        let mut rng = Rng(0x9E37_79B9_7F4A_7C15);
        let (mut nested, mut lost_forks) = (0, 0);
        for s in 0..150 {
            let id = format!("s{s}");
            let (mut entries, branches) = story(&mut rng, &id);
            if !branches.is_empty() && rng.below(4) == 0 {
                let lost = &branches[rng.below(branches.len())].fork;
                entries.retain(|e| e.id != *lost);
                lost_forks += 1;
            }
            insert(&pool, &id, &entries, &branches).await;

            let views = branches.iter().map(|b| Some(b.id.as_str()));
            for view in std::iter::once(None).chain(views) {
                let got: Vec<(String, i64)> = sqlx::query_as(
                    "SELECT entry_id, depth FROM story_branch_entries
                     WHERE story_id = ? AND view_branch_id IS ? ORDER BY entry_id",
                )
                .bind(&id)
                .bind(view)
                .fetch_all(&pool)
                .await
                .unwrap();
                assert_eq!(got, seen(&entries, &branches, view), "{id} {view:?}");
            }
            nested += branches.iter().filter(|b| b.parent.is_some()).count();
        }
        assert!(nested > 100 && lost_forks > 10);
    }

    #[tokio::test]
    async fn a_loop_of_parents_ends() {
        let pool = migrated(i64::MAX).await;
        let mut entries = Vec::new();
        add(&mut entries, "s", None, 0, 2);
        let branch = |id: &str, parent: Option<&str>| Branch {
            id: id.into(),
            parent: parent.map(String::from),
            fork: "s-e0".into(),
        };
        insert(
            &pool,
            "s",
            &entries,
            &[branch("a", None), branch("b", Some("a"))],
        )
        .await;
        sqlx::raw_sql("UPDATE story_branches SET parent_branch_id = 'b' WHERE id = 'a'")
            .execute(&pool)
            .await
            .unwrap();

        let seen: i64 = sqlx::query_scalar("SELECT count(*) FROM story_branch_entries")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(seen, 2, "only main's own view sees main's entries");
    }

    /// Main has three entries, and a branch with one of its own forks from the second.
    async fn forked() -> SqlitePool {
        let pool = migrated(i64::MAX).await;
        let mut entries = Vec::new();
        add(&mut entries, "s", None, 0, 3);
        add(&mut entries, "s", Some("b"), 2, 1);
        let branch = Branch {
            id: "b".into(),
            parent: None,
            fork: "s-e1".into(),
        };
        insert(&pool, "s", &entries, &[branch]).await;
        pool
    }

    async fn left(pool: &SqlitePool) -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM story_entries")
            .fetch_one(pool)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn a_fork_entry_can_only_be_deleted_once_its_branch_is_gone() {
        let pool = forked().await;
        let error = sqlx::raw_sql("DELETE FROM story_entries WHERE branch_id IS NULL")
            .execute(&pool)
            .await
            .unwrap_err();
        assert!(error.to_string().contains("a branch forks from"), "{error}");
        assert_eq!(left(&pool).await, 4);

        sqlx::raw_sql(
            "DELETE FROM story_entries WHERE branch_id = 'b';
             DELETE FROM story_branches WHERE id = 'b';
             DELETE FROM story_entries WHERE id = 's-e1';",
        )
        .execute(&pool)
        .await
        .unwrap();
        assert_eq!(left(&pool).await, 2);
    }

    #[tokio::test]
    async fn deleting_a_story_deletes_its_fork_entries() {
        let pool = forked().await;
        sqlx::raw_sql("DELETE FROM stories WHERE id = 's'")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(left(&pool).await, 0);

        // The cascade may reach the entries while the branches are still there.
        let pool = forked().await;
        let mut conn = pool.acquire().await.unwrap();
        sqlx::raw_sql(
            "PRAGMA foreign_keys = OFF;
             DELETE FROM stories WHERE id = 's';
             DELETE FROM story_entries WHERE story_id = 's';
             PRAGMA foreign_keys = ON;",
        )
        .execute(&mut *conn)
        .await
        .unwrap();
        drop(conn);
        assert_eq!(left(&pool).await, 0);
    }
}
