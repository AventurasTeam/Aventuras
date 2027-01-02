-- What each branch of a story sees. Main is NULL, so filter with `view_branch_id IS ?`.
--
-- A migration that drops and renames one of the tables they read has to drop both views first, and
-- create them again after.

-- One row for each branch a view sees into, with the last position it sees there. `depth` counts up
-- from the branch itself, at 0, to main. It comes from the array index because a counter in the
-- recursion would stop UNION from ending a loop of parents.
--
-- SQLite doesn't push a WHERE into a recursive query. Inside `json_each`, the walk only runs for the
-- branches the filter kept. DISTINCT stops SQLite repeating the walk for each row the caller joins.
CREATE VIEW story_branch_line AS
SELECT DISTINCT v.story_id, v.view_branch_id,
       j.value ->> 0 AS branch_id, j.value ->> 1 AS max_position, j.key AS depth
FROM (SELECT story_id, id AS view_branch_id FROM story_branches
      UNION ALL SELECT id, NULL FROM stories) v
CROSS JOIN json_each((
  WITH RECURSIVE line(branch_id, max_position) AS (
    SELECT v.view_branch_id, 9223372036854775807
    UNION
    SELECT p.id, coalesce((SELECT position FROM story_entries WHERE id = b.fork_entry_id),
                          9223372036854775807)
    FROM line JOIN story_branches b ON b.id = line.branch_id
    LEFT JOIN story_branches p ON p.id = b.parent_branch_id)
  SELECT json_group_array(json_array(branch_id, max_position)) FROM line)) j;

-- One row for each entry and branch that sees it. Sort by `position, depth DESC` for story order:
-- positions repeat when a fork entry is missing, and the ancestor's entry goes first.
CREATE VIEW story_branch_entries AS
SELECT se.id AS entry_id, se.story_id, se.position, l.view_branch_id, l.depth
FROM story_branch_line l JOIN story_entries se ON se.story_id = l.story_id
 AND se.branch_id IS l.branch_id AND se.position <= l.max_position;

CREATE INDEX ix_story_branches_fork ON story_branches(fork_entry_id);

-- Refuses to delete an entry that a branch forks from. Without the `stories` check, deleting a whole
-- story could be refused too: its row goes first, then its entries and branches in either order.
CREATE TRIGGER keep_fork_story_entries_del BEFORE DELETE ON story_entries
WHEN EXISTS (SELECT 1 FROM story_branches WHERE fork_entry_id = OLD.id AND story_id = OLD.story_id)
 AND EXISTS (SELECT 1 FROM stories WHERE id = OLD.story_id)
BEGIN
  SELECT RAISE(ABORT, 'Cannot delete an entry that a branch forks from');
END;
